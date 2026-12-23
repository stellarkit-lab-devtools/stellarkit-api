const express = require("express");
const request = require("supertest");
const { createLimiter } = require("../src/middleware/rateLimiter");

function parseDraft7RateLimit(value) {
  return Object.fromEntries(value.split(", ").map((entry) => entry.split("=")));
}

describe("rate-limit response headers", () => {
  it("reports matching draft-7 and legacy values on normal and limited responses", async () => {
    const app = express();
    app.use(createLimiter({ max: 2 }));
    app.get("/", (_req, res) => res.status(200).send("ok"));

    const normalResponse = await request(app).get("/");
    const normalRateLimit = parseDraft7RateLimit(normalResponse.headers.ratelimit);

    expect(normalResponse.statusCode).toBe(200);
    expect(normalResponse.headers["ratelimit-policy"]).toBe("2;w=900");
    expect(normalRateLimit.limit).toBe("2");
    expect(normalRateLimit.remaining).toBe("1");
    expect(normalResponse.headers["x-ratelimit-limit"]).toBe(normalRateLimit.limit);
    expect(normalResponse.headers["x-ratelimit-remaining"]).toBe(normalRateLimit.remaining);
    expect(normalResponse.headers["x-ratelimit-reset"]).toBe(normalRateLimit.reset);

    await request(app).get("/");
    const limitedResponse = await request(app).get("/");
    const limitedRateLimit = parseDraft7RateLimit(limitedResponse.headers.ratelimit);

    expect(limitedResponse.statusCode).toBe(429);
    expect(limitedResponse.headers["ratelimit-policy"]).toBe("2;w=900");
    expect(limitedRateLimit.limit).toBe("2");
    expect(limitedRateLimit.remaining).toBe("0");
    expect(limitedResponse.headers["x-ratelimit-limit"]).toBe(limitedRateLimit.limit);
    expect(limitedResponse.headers["x-ratelimit-remaining"]).toBe(limitedRateLimit.remaining);
    expect(limitedResponse.headers["x-ratelimit-reset"]).toBe(limitedRateLimit.reset);
    expect(limitedResponse.headers["retry-after"]).toBe(limitedRateLimit.reset);
  });
});
