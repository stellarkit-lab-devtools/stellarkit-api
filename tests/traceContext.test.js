const express = require("express");
const request = require("supertest");
const trace = require("../src/middleware/traceContext");
const { requestContextMiddleware } = require("../src/utils/requestContext");
const { childHeaders, instrumentAgent } = require("../src/utils/tracePropagation");
const logger = require("../src/utils/logger");
const requestLogger = require("../src/middleware/requestLogger");

const traceId = "1234567890abcdef1234567890abcdef";
const parent = `00-${traceId}-1234567890abcdef-01`;

function buildApp() {
  const app = express();
  app.use(trace, requestContextMiddleware, requestLogger);
  app.get("/", (req, res) => {
    const headers = {};
    const agent = instrumentAgent({ addRequest() {} });
    agent.addRequest({ setHeader(name, value) { headers[name] = value; } });
    res.json({ trace: req.trace, upstream: childHeaders(), agent: headers });
  });
  return app;
}

describe("W3C trace context", () => {
  test.each([
    "", "01" + parent.slice(2), parent.toUpperCase(), `${parent}\n`, ` ${parent}`,
    parent + "-extra", parent.replace(traceId, "0".repeat(32)),
    parent.replace("-1234567890abcdef-", `-${"0".repeat(16)}-`),
    parent.replace(traceId, "a".repeat(31)), parent.replace("-01", "-zz"),
    parent.replace("-1234567890abcdef-", "-1234-"), null, [parent],
  ])("rejects invalid header %p", (value) => {
    expect(trace.parseTraceparent(value)).toBeNull();
  });

  test("returns the inbound trace ID with a new span, forwards children, and logs both IDs", async () => {
    const info = jest.spyOn(logger, "info").mockImplementation(() => {});
    const response = await request(buildApp()).get("/").set("traceparent", parent).set("tracestate", "vendor=value");
    const { trace: context, upstream, agent } = response.body;
    expect(context.traceId).toBe(traceId);
    expect(context.spanId).not.toBe("1234567890abcdef");
    expect(response.headers.traceparent).toBe(`00-${traceId}-${context.spanId}-01`);
    expect(response.headers.tracestate).toBe("vendor=value");
    for (const headers of [upstream, agent]) {
      const parsed = trace.parseTraceparent(headers.traceparent);
      expect(parsed.traceId).toBe(traceId);
      expect(parsed.parentSpanId).not.toBe(context.spanId);
      expect(headers.tracestate).toBe("vendor=value");
    }
    expect(info).toHaveBeenCalledWith(expect.objectContaining({ traceId, spanId: context.spanId }), expect.any(String));
  });

  test.each([undefined, "invalid"])("generates a trace for missing or invalid input %p", async (header) => {
    const call = request(buildApp()).get("/");
    if (header) call.set("traceparent", header);
    const response = await call;
    expect(trace.parseTraceparent(response.headers.traceparent)).not.toBeNull();
    expect(response.body.trace.traceId).not.toBe(traceId);
  });

  test.each([512, 513])("bounds tracestate at 512 characters (%s)", async (length) => {
    const response = await request(buildApp()).get("/").set("traceparent", parent).set("tracestate", "a".repeat(length));
    expect(response.body.upstream.tracestate).toBe(length === 512 ? "a".repeat(length) : undefined);
  });

  test("can disable propagation while retaining local log IDs", async () => {
    const previous = process.env.TRACE_PROPAGATION;
    process.env.TRACE_PROPAGATION = "false";
    try {
      const response = await request(buildApp()).get("/").set("traceparent", parent);
      expect(response.headers.traceparent).toBeUndefined();
      expect(response.body.upstream).toEqual({});
      expect(response.body.agent).toEqual({});
      expect(response.body.trace.traceId).not.toBe(traceId);
    } finally {
      if (previous === undefined) delete process.env.TRACE_PROPAGATION;
      else process.env.TRACE_PROPAGATION = previous;
    }
  });
});
