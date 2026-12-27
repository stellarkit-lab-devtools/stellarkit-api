const EventEmitter = require("events");
const express = require("express");
const request = require("supertest");
const etagMiddleware = require("../src/middleware/etag");
const {
  getDebugMeta,
  recordUpstreamCall,
  requestContextMiddleware,
  runWithRequestContext,
  setCacheStatus,
  warnIfDebugParamEnabledInProduction,
} = require("../src/utils/requestContext");
const { success } = require("../src/utils/response");
const { instrumentAgent } = require("../src/utils/tracePropagation");

function createApp(handler) {
  const app = express();
  app.use(requestContextMiddleware);
  app.use(etagMiddleware);
  app.get("/items/:itemId", handler);
  return app;
}

describe("request debug details", () => {
  const originalDebugParam = process.env.DEBUG_PARAM;
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalDebugParam === undefined) delete process.env.DEBUG_PARAM;
    else process.env.DEBUG_PARAM = originalDebugParam;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    jest.restoreAllMocks();
  });

  it("adds sanitized call details and disables response caching when enabled", async () => {
    process.env.DEBUG_PARAM = "true";
    const app = createApp((req, res) => {
      res.set("X-Cache", "MISS");
      recordUpstreamCall({
        method: "get",
        path: "https://user:pass@upstream.example/private?token=secret&limit=2&api_key=credential",
        status: 200,
        durationMs: 12.34,
      });
      return res.json({
        success: true,
        data: { itemId: req.params.itemId },
        meta: { count: 1 },
      });
    });

    const response = await request(app).get("/items/abc?debug=true");

    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body.meta).toEqual({
      count: 1,
      debug: {
        route: "/items/:itemId",
        cache: "MISS",
        totalUpstreamMs: 12.3,
        upstreamCalls: [{
          method: "GET",
          path: "/private?token=%5BREDACTED%5D&limit=2&api_key=%5BREDACTED%5D",
          status: 200,
          durationMs: 12.3,
        }],
      },
    });
    expect(JSON.stringify(response.body.meta.debug)).not.toContain("upstream.example");
    expect(JSON.stringify(response.body.meta.debug)).not.toContain("credential");
    expect(JSON.stringify(response.body.meta.debug)).not.toContain("user:pass");
  });

  it("ignores ?debug=true and does not add metadata when the flag is disabled", async () => {
    process.env.DEBUG_PARAM = "false";
    const app = createApp((_req, res) => {
      recordUpstreamCall({ method: "GET", path: "/upstream", status: 200, durationMs: 5 });
      return success(res, { ok: true });
    });

    const response = await request(app).get("/items/abc?debug=true");

    expect(response.statusCode).toBe(200);
    expect(response.body.meta).toBeUndefined();
    expect(response.headers["cache-control"]).not.toBe("no-store");
  });

  it("caps call details at 50 while continuing to sum all upstream durations", async () => {
    process.env.DEBUG_PARAM = "true";
    const app = createApp((_req, res) => {
      for (let index = 0; index < 55; index += 1) {
        recordUpstreamCall({
          method: "GET",
          path: `/upstream/${index}`,
          status: 200,
          durationMs: 2,
        });
      }
      return success(res, { ok: true });
    });

    const response = await request(app).get("/items/abc?debug=true");

    expect(response.body.meta.debug.upstreamCalls).toHaveLength(50);
    expect(response.body.meta.debug.totalUpstreamMs).toBe(110);
    expect(response.body.meta.debug.upstreamCalls[49].path).toBe("/upstream/49");
  });

  it("keeps concurrent request call lists and cache statuses isolated", async () => {
    process.env.DEBUG_PARAM = "true";
    const app = createApp(async (req, res) => {
      await new Promise((resolve) => setTimeout(resolve, req.params.itemId === "slow" ? 20 : 2));
      setCacheStatus(req.params.itemId === "slow" ? "HIT" : "MISS");
      recordUpstreamCall({
        method: "GET",
        path: `/upstream/${req.params.itemId}`,
        status: 200,
        durationMs: req.params.itemId === "slow" ? 20 : 2,
      });
      return success(res, { itemId: req.params.itemId });
    });

    const [slow, fast] = await Promise.all([
      request(app).get("/items/slow?debug=true"),
      request(app).get("/items/fast?debug=true"),
    ]);

    expect(slow.body.meta.debug.cache).toBe("HIT");
    expect(slow.body.meta.debug.upstreamCalls.map((call) => call.path)).toEqual(["/upstream/slow"]);
    expect(fast.body.meta.debug.cache).toBe("MISS");
    expect(fast.body.meta.debug.upstreamCalls.map((call) => call.path)).toEqual(["/upstream/fast"]);
  });

  it("records actual response status and path from instrumented HTTP agents", async () => {
    const agent = instrumentAgent({
      addRequest: jest.fn(function (requestObject) {
        return requestObject;
      }),
    });
    const requestObject = new EventEmitter();
    requestObject.method = "POST";
    requestObject.path = "/tx/submit?api_key=secret";
    requestObject.setHeader = jest.fn();

    process.env.DEBUG_PARAM = "true";
    await runWithRequestContext({ debugEnabled: true }, async () => {
      agent.addRequest(requestObject);
      requestObject.emit("response", { statusCode: 202 });
      expect(getDebugMeta({ path: "/items/abc", route: { path: "/items/:itemId" } }, null))
        .toMatchObject({
          upstreamCalls: [{
            method: "POST",
            path: "/tx/submit?api_key=%5BREDACTED%5D",
            status: 202,
          }],
        });
    });
  });

  it("warns when enabled in production", () => {
    process.env.DEBUG_PARAM = "true";
    process.env.NODE_ENV = "production";
    const logger = { warn: jest.fn() };

    warnIfDebugParamEnabledInProduction(logger);

    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("DEBUG_PARAM is enabled in production"),
    );
  });
});
