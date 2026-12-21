const express = require("express");
const request = require("supertest");
const limiter = require("../src/middleware/rateLimiter");

function appForTest() {
  const app = express();
  app.use(limiter);
  app.get("/usage", async (req, res) => res.json(await limiter.getUsage(req)));
  app.get("/work", (_req, res) => res.json({ ok: true }));
  return app;
}

describe("GET /usage", () => {
  test("remains readable after budget exhaustion", async () => {
    const small = limiter.createLimiter({ max: 1 });
    const app = express();
    app.use(small);
    app.get("/work", (_req, res) => res.sendStatus(200));
    app.get("/usage", async (req, res) => res.json(await small.readUsage(req)));
    await request(app).get("/work").expect(200);
    await request(app).get("/work").expect(429);
    const response = await request(app).get("/usage").expect(200);
    expect(response.body).toMatchObject({ used: 2, remaining: 0, limit: 1 });
    expect((await request(app).get("/usage")).body).toEqual(response.body);
  });

  test("reads the IP bucket without consuming it, and reports its reset", async () => {
    const app = appForTest();
    const before = (await request(app).get("/usage")).body;
    expect(before.identifiedBy).toBe("ip");
    await request(app).get("/work");
    const usage = (await request(app).get("/usage")).body;
    expect(usage.used).toBe(before.used + 1);
    expect(usage.remaining).toBe(usage.limit - usage.used);
    const again = (await request(app).get("/usage")).body;
    expect(again).toEqual(usage);
    expect((await request(app).get("/USAGE/")).body).toEqual(usage);
    expect(new Date(usage.resetsAt).toISOString()).toBe(usage.resetsAt);
    expect(Date.parse(usage.resetsAt)).toBeGreaterThan(Date.now());
    expect(Date.parse(usage.resetsAt)).toBeLessThanOrEqual(Date.now() + limiter.RATE_LIMIT_WINDOW_MS);
  });

  test("uses isolated hashed key buckets and never returns the key", async () => {
    const app = appForTest();
    const key = "usage-test-secret";
    await request(app).get("/work").set("X-API-Key", key);
    const response = await request(app).get("/usage").set("X-API-Key", key);
    expect(response.body).toMatchObject({ identifiedBy: "key", used: 1, limit: limiter.API_KEY_RATE_LIMIT_MAX });
    expect(response.text).not.toContain(key);
    const other = await request(app).get("/usage").set("X-API-Key", "another-key");
    expect(other.body.used).toBe(0);
    expect((await request(app).get("/usage").set("X-API-Key", key)).body).toEqual(response.body);
  });

  test("expired counts read as zero without consuming a new window", async () => {
    const app = appForTest();
    const key = "expired-key";
    await request(app).get("/work").set("X-API-Key", key);
    const clock = jest.spyOn(Date, "now").mockReturnValue(Date.now() + limiter.RATE_LIMIT_WINDOW_MS + 1000);
    try {
      const usage = (await request(app).get("/usage").set("X-API-Key", key)).body;
      expect(usage.used).toBe(0);
      expect(usage.remaining).toBe(usage.limit);
    } finally { clock.mockRestore(); }
  });
});
