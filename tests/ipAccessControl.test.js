const express = require("express");
const request = require("supertest");

const { MAX_IP_LIST_ENTRIES, parseIpList } = require("../src/utils/ipCidr");
const { createIpBlocklistMiddleware } = require("../src/middleware/ipBlocklist");
const { createLimiter } = require("../src/middleware/rateLimiter");

function buildTestApp({ blockedIps = "", allowlist = "", max = 1, trustProxy = 1, onLog } = {}) {
  const app = express();
  if (trustProxy !== false) {
    app.set("trust proxy", trustProxy);
  }

  // Request logger runs before blocklist & rate limiter so allow-listed requests are logged
  app.use((req, res, next) => {
    res.on("finish", () => {
      if (onLog) onLog({ ip: req.ip, path: req.path, status: res.statusCode });
    });
    next();
  });

  app.use(createIpBlocklistMiddleware(blockedIps));
  app.use(
    createLimiter({
      max,
      message: "Too many requests",
      allowlist: parseIpList(allowlist, "RATE_LIMIT_ALLOWLIST"),
    }),
  );

  app.get("/ping", (req, res) => {
    res.json({ ok: true, ip: req.ip });
  });

  return app;
}

describe("IP CIDR parsing and validation (parseIpList)", () => {
  test("matches exact IPv4 address and rejects non-matching address", () => {
    const list = parseIpList("198.51.100.10", "RATE_LIMIT_ALLOWLIST");
    expect(list.size).toBe(1);
    expect(list.matches("198.51.100.10")).toBe(true);
    expect(list.matches("198.51.100.11")).toBe(false);
  });

  test("matches IPv4 CIDR hit and miss", () => {
    const list = parseIpList("10.20.0.0/16, 192.168.1.0/24", "BLOCKED_IPS");
    expect(list.matches("10.20.0.1")).toBe(true);
    expect(list.matches("10.20.255.254")).toBe(true);
    expect(list.matches("10.21.0.1")).toBe(false);
    expect(list.matches("192.168.1.42")).toBe(true);
    expect(list.matches("192.168.2.42")).toBe(false);
  });

  test("matches IPv6 exact, compressed/expanded equivalence, and CIDR hit/miss", () => {
    const list = parseIpList("::1, 2001:db8:abcd::/48", "RATE_LIMIT_ALLOWLIST");
    expect(list.matches("::1")).toBe(true);
    expect(list.matches("0:0:0:0:0:0:0:1")).toBe(true);
    expect(list.matches("2001:0DB8:ABCD:0001::1")).toBe(true);
    expect(list.matches("2001:db8:abce::1")).toBe(false);
  });

  test("matches IPv4-mapped IPv6 addresses against both IPv4 and mapped rules", () => {
    const ipv4Rules = parseIpList("203.0.113.5, 198.51.100.0/24", "BLOCKED_IPS");
    expect(ipv4Rules.matches("::ffff:203.0.113.5")).toBe(true);
    expect(ipv4Rules.matches("::FFFF:198.51.100.77")).toBe(true);
    expect(ipv4Rules.matches("0:0:0:0:0:ffff:c633:644d")).toBe(true);
    expect(ipv4Rules.matches("::ffff:198.51.101.1")).toBe(false);

    const mappedRules = parseIpList("::ffff:192.0.2.0/120, ::ffff:203.0.113.9", "RATE_LIMIT_ALLOWLIST");
    expect(mappedRules.matches("192.0.2.88")).toBe(true);
    expect(mappedRules.matches("::ffff:192.0.2.88")).toBe(true);
    expect(mappedRules.matches("203.0.113.9")).toBe(true);
    expect(mappedRules.matches("192.0.3.1")).toBe(false);
  });

  test("throws clear startup error on invalid entries", () => {
    const invalidInputs = [
      "not-an-ip",
      "192.168.1.999",
      "10.0.0.0/33",
      "2001:db8::/129",
      "10.0.0.0/abc",
      "10.0.0.0/8/16",
      ":::::",
      "fe80::1%eth0",
    ];

    for (const bad of invalidInputs) {
      expect(() => parseIpList(bad, "BLOCKED_IPS")).toThrow(/Invalid BLOCKED_IPS/);
      expect(() => parseIpList(`10.0.0.1,${bad}`, "RATE_LIMIT_ALLOWLIST")).toThrow(
        /Invalid RATE_LIMIT_ALLOWLIST/,
      );
    }
  });

  test("enforces the 1,000-entry cap at startup", () => {
    const exactlyCap = Array.from(
      { length: MAX_IP_LIST_ENTRIES },
      (_, i) => `10.${Math.floor(i / 256)}.${i % 256}.1`,
    ).join(",");
    const parsed = parseIpList(exactlyCap, "RATE_LIMIT_ALLOWLIST");
    expect(parsed.size).toBe(MAX_IP_LIST_ENTRIES);
    expect(parsed.matches("10.0.0.1")).toBe(true);

    const overCap = `${exactlyCap},192.0.2.1`;
    expect(() => parseIpList(overCap, "BLOCKED_IPS")).toThrow(
      /exceeding the maximum of 1000/,
    );
  });
});

describe("IP blocklist and rate-limit allowlist middleware behavior", () => {
  test("rejects blocked IPv4, CIDR, IPv6, and IPv4-mapped clients with 403 before routing", async () => {
    const app = buildTestApp({
      blockedIps: "203.0.113.10, 198.51.100.0/24, 2001:db8:bad::/48",
    });

    for (const ip of [
      "203.0.113.10",
      "::ffff:203.0.113.10",
      "198.51.100.55",
      "2001:db8:bad::42",
    ]) {
      const res = await request(app).get("/ping").set("X-Forwarded-For", ip);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        success: false,
        error: { type: "Forbidden", message: "Access denied." },
      });
    }

    const allowed = await request(app).get("/ping").set("X-Forwarded-For", "198.51.101.5");
    expect(allowed.status).toBe(200);
    expect(allowed.body.ok).toBe(true);
  });

  test("exempts allow-listed callers from rate limiting while still logging every request", async () => {
    const logs = [];
    const app = buildTestApp({
      allowlist: "10.0.0.0/8, ::ffff:192.0.2.50, 2001:db8:cafe::/48",
      max: 1,
      onLog: (entry) => logs.push(entry),
    });

    // Non-allowlisted client hits rate limit on second request
    const r1 = await request(app).get("/ping").set("X-Forwarded-For", "203.0.113.99");
    const r2 = await request(app).get("/ping").set("X-Forwarded-For", "203.0.113.99");
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(429);

    // Allow-listed IPv4 CIDR, mapped IPv4, and IPv6 clients never hit 429 and are logged
    for (const ip of ["10.5.6.7", "192.0.2.50", "::ffff:192.0.2.50", "2001:db8:cafe::1"]) {
      for (let i = 0; i < 3; i++) {
        const res = await request(app).get("/ping").set("X-Forwarded-For", ip);
        expect(res.status).toBe(200);
      }
    }

    const loggedAllowlisted = logs.filter((entry) => entry.status === 200 && entry.ip !== "203.0.113.99");
    expect(loggedAllowlisted.length).toBe(12);
  });

  test("block wins when a client IP matches both RATE_LIMIT_ALLOWLIST and BLOCKED_IPS", async () => {
    const app = buildTestApp({
      allowlist: "10.0.0.0/8, 2001:db8::/32",
      blockedIps: "10.0.0.5, 2001:db8:dead::/48",
      max: 1,
    });

    const v4Blocked = await request(app).get("/ping").set("X-Forwarded-For", "10.0.0.5");
    expect(v4Blocked.status).toBe(403);

    const mappedBlocked = await request(app).get("/ping").set("X-Forwarded-For", "::ffff:10.0.0.5");
    expect(mappedBlocked.status).toBe(403);

    const v6Blocked = await request(app).get("/ping").set("X-Forwarded-For", "2001:db8:dead::1");
    expect(v6Blocked.status).toBe(403);

    // Sibling IP on allowlist only still passes without rate-limiting
    const sibling1 = await request(app).get("/ping").set("X-Forwarded-For", "10.0.0.6");
    const sibling2 = await request(app).get("/ping").set("X-Forwarded-For", "10.0.0.6");
    expect(sibling1.status).toBe(200);
    expect(sibling2.status).toBe(200);
  });
});
