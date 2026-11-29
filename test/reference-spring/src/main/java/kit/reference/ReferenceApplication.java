package kit.reference;

import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@SpringBootApplication
@RestController
public class ReferenceApplication {
    private final JdbcTemplate database;
    public final AtomicInteger queryCount = new AtomicInteger();
    public ReferenceApplication(JdbcTemplate database) { this.database = database; }
    public static void main(String[] args) { SpringApplication.run(ReferenceApplication.class, args); }
    @GetMapping("/orders")
    public List<Map<String, Object>> orders(@RequestHeader(value="X-Reference-User", required=false) String user,
                                           @RequestParam String customer) {
        if (!"local-fixture".equals(user)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        if ("unsafe-sql".equals(System.getProperty("aak.seed"))) {
            queryCount.incrementAndGet();
            return database.queryForList("SELECT id,total FROM orders WHERE customer_id=" + customer);
        }
        long customerId;
        try { customerId = Long.parseLong(customer); if (customerId < 1) throw new NumberFormatException(); }
        catch (NumberFormatException error) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST); }
        queryCount.incrementAndGet();
        var rows = database.queryForList("SELECT id,total FROM orders WHERE customer_id=? ORDER BY id", customerId);
        if ("n-plus-one".equals(System.getProperty("aak.seed"))) {
            for (var row : rows) { queryCount.incrementAndGet(); database.queryForObject("SELECT total FROM orders WHERE id=?", Integer.class, row.get("id")); }
        }
        return rows;
    }
}
