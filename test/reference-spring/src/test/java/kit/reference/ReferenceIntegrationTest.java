package kit.reference;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zaxxer.hikari.HikariDataSource;
import jdk.jfr.Recording;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class ReferenceIntegrationTest {
    @Autowired JdbcTemplate db;
    @Autowired HikariDataSource pool;
    @Autowired ReferenceApplication app;
    @Autowired TestRestTemplate http;
    final List<String> plan = new ArrayList<>();
    final Map<String,Object> observations = new LinkedHashMap<>();
    @BeforeAll void seed() {
        db.execute("DROP TABLE IF EXISTS orders");
        db.execute("CREATE TABLE orders(id bigint PRIMARY KEY, customer_id bigint NOT NULL, total integer NOT NULL CHECK(total>=0))");
        db.execute("INSERT INTO orders SELECT x, (x%1000)+1, 100 FROM generate_series(1,10000) x");
        if (!"missing-index".equals(System.getProperty("aak.seed"))) db.execute("CREATE INDEX orders_customer ON orders(customer_id)");
        db.execute("ANALYZE orders");
    }
    HttpEntity<Void> authorized() { var headers = new HttpHeaders(); headers.set("X-Reference-User", "local-fixture"); return new HttpEntity<>(headers); }
    @Test void authorizationParameterizationAndQueryBudget() {
        assertEquals(403, http.getForEntity("/orders?customer=1", String.class).getStatusCode().value());
        assertEquals(400, http.exchange("/orders?customer={customer}", HttpMethod.GET, authorized(), String.class, "1 OR 1=1").getStatusCode().value());
        app.queryCount.set(0);
        var response = http.exchange("/orders?customer=1", HttpMethod.GET, authorized(), List.class);
        assertEquals(200, response.getStatusCode().value()); assertEquals(10, response.getBody().size());
        assertEquals(1, app.queryCount.get(), "One parameterized batch query; N+1 is a regression");
    }
    @Test void actualPostgresPlanMigrationAndInvariants() throws Exception {
        plan.addAll(db.queryForList("EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT id,total FROM orders WHERE customer_id=1", String.class));
        assertTrue(plan.stream().anyMatch(line -> line.contains("Index")), String.join("\n", plan));
        long oldTotal = db.queryForObject("SELECT sum(total) FROM orders", Long.class);
        db.execute("ALTER TABLE orders ADD COLUMN IF NOT EXISTS note text");
        assertEquals(oldTotal, db.queryForObject("SELECT sum(total) FROM orders", Long.class));
        assertEquals(100, db.queryForObject("SELECT total FROM orders WHERE id=1", Integer.class)); // old consumer contract
        assertThrows(Exception.class, () -> db.update("INSERT INTO orders(id,customer_id,total) VALUES (20001,1,-1)"));
        try (Connection connection = pool.getConnection()) {
            connection.setAutoCommit(false); connection.createStatement().execute("UPDATE orders SET total=0 WHERE id=1"); connection.rollback();
        }
        assertEquals(100, db.queryForObject("SELECT total FROM orders WHERE id=1", Integer.class));
    }
    @Test void saturationLockTimeoutAndErrorPathRelease() throws Exception {
        try (Connection first = pool.getConnection(); Connection second = pool.getConnection()) {
            long begin = System.nanoTime(); assertThrows(SQLException.class, () -> pool.getConnection());
            observations.put("acquisition_timeout_ms", (System.nanoTime()-begin)/1_000_000.0);
            first.setAutoCommit(false); second.setAutoCommit(false);
            first.createStatement().execute("UPDATE orders SET total=total WHERE id=1");
            second.createStatement().execute("SET LOCAL lock_timeout='100ms'");
            assertThrows(SQLException.class, () -> second.createStatement().execute("UPDATE orders SET total=total WHERE id=1"));
            second.rollback(); first.rollback();
        }
        assertEquals(0, pool.getHikariPoolMXBean().getActiveConnections());
        assertEquals(0, pool.getHikariPoolMXBean().getThreadsAwaitingConnection());
        observations.put("pool_active_after", pool.getHikariPoolMXBean().getActiveConnections());
        observations.put("pool_idle_after", pool.getHikariPoolMXBean().getIdleConnections());
        observations.put("pool_pending_after", pool.getHikariPoolMXBean().getThreadsAwaitingConnection());
    }
    @Test void boundedExecutorCancellationAndShutdown() throws Exception {
        var executor = new ThreadPoolExecutor(1,1,0,TimeUnit.MILLISECONDS,new ArrayBlockingQueue<>(1));
        var latch = new CountDownLatch(1);
        try {
            var running = executor.submit(() -> { latch.countDown(); try { Thread.sleep(5000); } catch (InterruptedException expected) { Thread.currentThread().interrupt(); } });
            assertTrue(latch.await(1,TimeUnit.SECONDS)); executor.submit(() -> {});
            assertThrows(RejectedExecutionException.class, () -> executor.submit(() -> {}));
            assertTrue(running.cancel(true));
        } finally { executor.shutdownNow(); assertTrue(executor.awaitTermination(2,TimeUnit.SECONDS)); }
        assertEquals(0, executor.getActiveCount());
    }
    @Test void measuredQueryWorkloadAndJfr() throws Exception {
        var times = new ArrayList<Double>();
        Path output = Path.of(System.getProperty("aak.output")); Files.createDirectories(output);
        try (Recording recording = new Recording()) {
            recording.enable("jdk.JavaMonitorEnter").withThreshold(Duration.ofMillis(1));
            recording.enable("jdk.ThreadPark").withThreshold(Duration.ofMillis(1));
            recording.enable("jdk.GCHeapSummary"); recording.start();
            for(int i=0;i<10;i++) db.queryForList("SELECT total FROM orders WHERE customer_id=?", i+1);
            long begin=System.nanoTime();
            for(int i=0;i<100;i++) { long start=System.nanoTime(); db.queryForList("SELECT total FROM orders WHERE customer_id=?", (i%1000)+1); times.add((System.nanoTime()-start)/1_000_000.0); }
            double seconds=(System.nanoTime()-begin)/1_000_000_000.0;
            times.sort(Double::compare); observations.put("latency_p50_ms",times.get(50)); observations.put("latency_p95_ms",times.get(95)); observations.put("latency_p99_ms",times.get(99)); observations.put("throughput_queries_per_second",100/seconds);
            observations.put("measured_queries",100); observations.put("warmup_queries",10); observations.put("dataset_rows",10000);
            observations.put("heap_used_bytes",Runtime.getRuntime().totalMemory()-Runtime.getRuntime().freeMemory());
            observations.put("database_version",db.queryForObject("SELECT version()",String.class));
            observations.put("jdk_version",System.getProperty("java.version"));
            observations.put("plan",db.queryForList("EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT id,total FROM orders WHERE customer_id=1", String.class));
            recording.stop(); recording.dump(output.resolve("reference.jfr"));
        }
    }
    @AfterAll void writeAllMeasurements() throws Exception {
        new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(Path.of(System.getProperty("aak.output"), "spring-measurements.json").toFile(),observations);
    }
}
