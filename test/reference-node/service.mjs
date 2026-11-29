import http from "node:http";

// Isolated reference service: bounded queue/cache, atomic updates, abort-safe ownership.
export function referenceService({ seed = "none" } = {}) {
  const cache = new Map(); const queue = [];
  let active = 0; let peak = 0; let count = 0; let requests = 0; let rejected = 0;
  const acquire = () => new Promise((resolve, reject) => {
    if (active < 4) { active++; peak = Math.max(peak, active); resolve(); }
    else if (queue.length < 16) queue.push(resolve);
    else { rejected++; reject(new Error("saturated")); }
  });
  const release = () => { const next = queue.shift(); if (next) next(); else active--; };
  const server = http.createServer(async (req, res) => {
    requests++;
    if (seed !== "authorization" && req.headers["x-reference-user"] !== "local-fixture") { res.writeHead(403).end(); return; }
    const url = new URL(req.url, "http://127.0.0.1");
    const id = url.searchParams.get("id");
    if (!id || !/^[a-z0-9-]{1,48}$/.test(id)) { res.writeHead(400).end(); return; }
    try { await acquire(); } catch { res.writeHead(503).end(); return; }
    const old = count;
    try {
      await new Promise(resolve => setTimeout(resolve, seed === "latency" ? 35 : url.pathname === "/slow" ? 100 : 2));
      if (seed === "race") count = old + 1; else count++;
      cache.set(id, Buffer.alloc(4096, 1));
      if (seed !== "retention" && cache.size > 32) cache.delete(cache.keys().next().value);
      if (!res.destroyed) res.setHeader("content-type", "application/json").end(JSON.stringify({ id, count }));
    } finally { if (seed !== "cleanup" || !res.destroyed) release(); }
  });
  return { server, metrics: () => ({ active, pending: queue.length, peak_active: peak, count, requests, rejected, retained_cache_entries: cache.size, retained_payload_bytes: cache.size * 4096 }), clear: () => cache.clear() };
}
