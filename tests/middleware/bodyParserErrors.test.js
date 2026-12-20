/**
 * Body-parser error mapping tests (malformed JSON, oversized bodies,
 * unsupported charset/encoding/media type, empty bodies, valid passthrough,
 * and aborted requests).
 *
 * Acceptance criteria:
 *   - Malformed JSON → 400 InvalidJson envelope
 *   - Oversized body → 413 PayloadTooLarge envelope
 *   - Unsupported charset or encoding → 415 UnsupportedMediaType envelope
 *   - POST without / with a wrong Content-Type → 415 with a clear message
 *   - Empty body with the right Content-Type reaches the route (400
 *     ValidationError from the route's own schema validation)
 *   - Valid body passes through to the route handler
 *   - Responses never echo the raw body or parser position text, and never
 *     include stack traces
 *   - Aborted requests produce no response and a debug-level log only
 */

const request = require("supertest");
const express = require("express");
const app = require("../../src/index");
const errorHandler = require("../../src/middleware/errorHandler");
const logger = require("../../src/utils/logger");
const requestIdMiddleware = require("../../src/middleware/requestId");
const contentTypeValidator = require("../../src/middleware/contentTypeValidator");
const bodySizeLimit = require("../../src/middleware/bodySizeLimit");
const { success } = require("../../src/utils/response");
const { getDocsUrl } = require("../../src/utils/errorTypes");

const POST_ROUTE = "/transactions/batch-status";
const VALID_MEMO_ROUTE = "/utils/validate-memo";

// Isolated body-parsing pipeline (request id → content type → body parser →
// error handler) mirroring the global chain. Charset, encoding and missing
// header cases are asserted here so unrelated global middleware (CORS,
// rate limits) cannot mask the body-parser status codes.
function buildParsingApp() {
  const parsingApp = express();
  parsingApp.use(requestIdMiddleware);
  parsingApp.use(contentTypeValidator);
  parsingApp.use(bodySizeLimit);
  parsingApp.use(errorHandler);
  parsingApp.post("/echo", (req, res) => success(res, { ok: true, body: req.body ?? null }));
  return parsingApp;
}

function expectErrorEnvelope(res, status, type) {
  expect(res.statusCode).toBe(status);
  expect(res.body.success).toBe(false);
  expect(res.body.error.type).toBe(type);
  expect(typeof res.body.error.message).toBe("string");
  expect(res.body.error.message.length).toBeGreaterThan(0);
  expect(res.body.error.docsUrl).toBe(getDocsUrl(type));
  // Request ID is present in the body and mirrored in the response header.
  expect(typeof res.body.requestId).toBe("string");
  expect(res.headers["x-request-id"]).toBe(res.body.requestId);
}

describe("Body-parser error mapping", () => {
  describe("malformed JSON bodies", () => {
    it("returns 400 InvalidJson for syntactically broken JSON", async () => {
      const res = await request(app)
        .post(POST_ROUTE)
        .set("Content-Type", "application/json")
        .send('{"hashes": ' + "not json at all");

      expectErrorEnvelope(res, 400, "InvalidJson");
    });

    it("returns 400 InvalidJson for truncated JSON", async () => {
      const res = await request(app)
        .post(POST_ROUTE)
        .set("Content-Type", "application/json")
        .send('{"hashes": ["abc');

      expectErrorEnvelope(res, 400, "InvalidJson");
    });

    it("never echoes the raw body, parser position text, or a stack trace", async () => {
      const rawBody = "RAW_SENTINEL_VALUE";
      const res = await request(app)
        .post(POST_ROUTE)
        .set("Content-Type", "application/json")
        .send(`{"hashes": "${rawBody}"`);

      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain(rawBody);
      expect(serialized).not.toMatch(/position/i);
      expect(serialized).not.toMatch(/Unexpected token/i);
      expect(serialized).not.toMatch(/\bat /);
      expect(serialized).not.toMatch(/stack/i);
    });
  });

  describe("oversized bodies", () => {
    it("returns 413 PayloadTooLarge for a body above the limit", async () => {
      const res = await request(app)
        .post(POST_ROUTE)
        .set("Content-Type", "application/json")
        .send({ data: "x".repeat(11 * 1024) });

      expectErrorEnvelope(res, 413, "PayloadTooLarge");
      expect(res.body.error.message).toMatch(/\d+KB/);
    });
  });

  describe("unsupported charset, encoding and media type", () => {
    const parsingApp = buildParsingApp();

    it("returns 415 UnsupportedMediaType for an unsupported charset", async () => {
      const res = await request(parsingApp)
        .post("/echo")
        .set("Content-Type", "application/json; charset=utf-7")
        .send('{"hashes": []}');

      expectErrorEnvelope(res, 415, "UnsupportedMediaType");
    });

    it("returns 415 UnsupportedMediaType for an unsupported content encoding", async () => {
      const res = await request(parsingApp)
        .post("/echo")
        .set("Content-Type", "application/json")
        .set("Content-Encoding", "br")
        .send('{"hashes": []}');

      expectErrorEnvelope(res, 415, "UnsupportedMediaType");
    });

    it("returns 415 with a clear message for a missing Content-Type", () => {
      const status = jest.fn().mockReturnThis();
      const json = jest.fn();
      contentTypeValidator(
        { method: "POST", headers: {}, is: () => false, requestId: "req-bp-1" },
        { status, json },
        jest.fn()
      );

      expect(status).toHaveBeenCalledWith(415);
      const body = json.mock.calls[0][0];
      expect(body.success).toBe(false);
      expect(body.error.type).toBe("UnsupportedMediaType");
      expect(body.error.message).toContain("Content-Type header is missing");
      expect(body.requestId).toBe("req-bp-1");
    });

    it("returns 415 with a clear message for a wrong Content-Type", async () => {
      const res = await request(parsingApp)
        .post("/echo")
        .set("Content-Type", "text/plain")
        .send('{"hashes": []}');

      expectErrorEnvelope(res, 415, "UnsupportedMediaType");
      expect(res.body.error.message).toContain("application/json");
    });
  });

  describe("empty and valid bodies", () => {
    it("an empty JSON body reaches the route and fails its schema validation with 400 ValidationError", async () => {
      const res = await request(app)
        .post(POST_ROUTE)
        .set("Content-Type", "application/json")
        .send("");

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });

    it("a valid JSON body passes through to the route handler", async () => {
      const res = await request(app)
        .post("/utils/validate-memo")
        .set("Content-Type", "application/json")
        .send({ type: "text", value: "invoice-123" });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual(expect.objectContaining({ valid: true }));
    });
  });
});

describe("aborted requests in the error handler", () => {
  it("produces no response and logs only at debug level", () => {
    const debugSpy = jest.spyOn(logger, "debug").mockImplementation(() => {});
    const status = jest.fn().mockReturnThis();
    const json = jest.fn();
    const destroy = jest.fn();

    errorHandler(
      { type: "request.aborted", message: "request aborted" },
      { method: "POST", path: POST_ROUTE, requestId: "req-1", aborted: true },
      { headersSent: false, status, json, destroy },
      jest.fn()
    );

    expect(status).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalled();
    expect(debugSpy).toHaveBeenCalledTimes(1);
  });

  it("treats an ECONNRESET error as an aborted request (no 503 response)", () => {
    jest.spyOn(logger, "debug").mockImplementation(() => {});
    const status = jest.fn().mockReturnThis();
    const json = jest.fn();
    const destroy = jest.fn();

    errorHandler(
      Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }),
      { method: "POST", path: POST_ROUTE, requestId: "req-2" },
      { headersSent: false, status, json, destroy },
      jest.fn()
    );

    expect(status).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
  });
});
