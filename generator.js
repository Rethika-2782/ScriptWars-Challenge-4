// generator.js — LogStream 50K starter generator
// Exposes window.LogGenerator used by app.js.
//   generateInitial(count) -> Array<Log>
//   startStream(onLog, ratePerSec) -> stopFn
(function () {
  "use strict";

  const LEVELS = ["INFO", "INFO", "INFO", "INFO", "WARN", "WARN", "ERROR", "DEBUG"];
  const SOURCES = ["api", "worker", "db", "cache", "auth", "queue", "cron", "proxy"];
  const TEMPLATES = [
    "request {method} {path} completed in {ms} ms",
    "connection from {ip} accepted",
    "cache {result} for key {key}",
    "retry attempt {n} of 3 for {svc}",
    "timeout after {ms} ms waiting for {svc}",
    "user {uid} authenticated via {auth}",
    "job {job} enqueued on {queue}",
    "disk usage at {pct}%",
    "memory pressure: {mb} MB used",
    "heartbeat ok from {host}",
    "query took {ms} ms, rows={rows}",
    "rate limit hit for client {ip}",
  ];

  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function ip() { return `${8 + Math.floor(Math.random() * 220)}.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`; }

  function fill(tpl) {
    return tpl.replace(/\{(\w+)\}/g, function (_, key) {
      switch (key) {
        case "method": return pick(["GET", "POST", "PUT", "DELETE"]);
        case "path": return pick(["/api/users", "/api/orders", "/health", "/metrics", "/auth/login"]);
        case "ms": return String(2 + Math.floor(Math.random() * 1498));
        case "ip": return ip();
        case "result": return pick(["hit", "miss", "stale"]);
        case "key": return "k:" + Math.floor(Math.random() * 100000);
        case "n": return String(1 + Math.floor(Math.random() * 3));
        case "svc": return pick(["db", "cache", "auth", "queue"]);
        case "uid": return String(Math.floor(Math.random() * 100000));
        case "auth": return pick(["password", "token", "sso"]);
        case "job": return "job-" + Math.floor(Math.random() * 100000);
        case "queue": return pick(["default", "high", "low"]);
        case "pct": return String(40 + Math.floor(Math.random() * 59));
        case "mb": return String(256 + Math.floor(Math.random() * 3840));
        case "host": return "node-" + (1 + Math.floor(Math.random() * 12));
        case "rows": return String(Math.floor(Math.random() * 5000));
        default: return "?";
      }
    });
  }

  let counter = 1;

  function makeLog(ts) {
    return {
      id: counter++,
      ts: ts,
      level: pick(LEVELS),
      source: pick(SOURCES),
      message: fill(pick(TEMPLATES)),
    };
  }

  function generateInitial(count) {
    const out = new Array(count);
    const base = Date.now() - count * 40;
    for (let i = 0; i < count; i++) {
      out[i] = makeLog(base + i * 40);
    }
    return out;
  }

  function startStream(onLog, ratePerSec) {
    const interval = 1000 / (ratePerSec || 25);
    const timer = setInterval(function () {
      onLog(makeLog(Date.now()));
    }, interval);
    return function stop() {
      clearInterval(timer);
    };
  }

  window.LogGenerator = {
    generateInitial: generateInitial,
    startStream: startStream,
  };
})();
