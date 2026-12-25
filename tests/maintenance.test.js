"use strict";

// Unit tests for the pure functions — no Express needed
describe("maintenance.sanitizeMessage", () => {
  let sanitizeMessage, getMaintenanceMessage, getRetryAfter;

  beforeEach(() => {
    jest.resetModules();
    ({ sanitizeMessage, getMaintenanceMessage, getRetryAfter } =
      require("../src/middleware/maintenance"));
  });

  afterEach(() => {
    delete process.env.MAINTENANCE_MESSAGE;
    delete process.env.MAINTENANCE_RETRY_AFTER_SECONDS;
  });

  it("strips NUL and other low control characters", () => {
    expect(sanitizeMessage("Hello\x00World")).toBe("HelloWorld");
    expect(sanitizeMessage("A\x01B\x08C")).toBe("ABC");
  });

  it("strips DEL (0x7F)", () => {
    expect(sanitizeMessage("Hello\x7FWorld")).toBe("HelloWorld");
  });

  it("strips newline (\\n) and carriage return (\\r)", () => {
    expect(sanitizeMessage("line1\nline2")).toBe("line1line2");
    expect(sanitizeMessage("line1\r\nline2")).toBe("line1line2");
  });

  it("preserves tab (\\t)", () => {
    expect(sanitizeMessage("col1\tcol2")).toBe("col1\tcol2");
  });

  it("truncates to 200 characters", () => {
    const long = "a".repeat(300);
    expect(sanitizeMessage(long).length).toBe(200);
  });

  it("returns default message for null/undefined/empty input", () => {
    expect(sanitizeMessage(null)).toContain("scheduled maintenance");
    expect(sanitizeMessage(undefined)).toContain("scheduled maintenance");
    expect(sanitizeMessage("")).toContain("scheduled maintenance");
  });

  it("getMaintenanceMessage falls back to default when env is unset", () => {
    delete process.env.MAINTENANCE_MESSAGE;
    expect(getMaintenanceMessage()).toContain("scheduled maintenance");
  });

  it("getRetryAfter returns default 300 when env is unset", () => {
    delete process.env.MAINTENANCE_RETRY_AFTER_SECONDS;
    expect(getRetryAfter()).toBe(300);
  });

  it("getRetryAfter uses MAINTENANCE_RETRY_AFTER_SECONDS when set", () => {
    process.env.MAINTENANCE_RETRY_AFTER_SECONDS = "120";
    jest.resetModules();
    ({ getRetryAfter } = require("../src/middleware/maintenance"));
    expect(getRetryAfter()).toBe(120);
  });
});

// Integration tests via supertest — test the middleware directly
// (we avoid loading src/index.js via jest/Babel since the full route
// tree has pre-existing duplicate-declaration issues in account.js
// that Babel rejects; Node.js accepts them fine at runtime)
describe("maintenance mode (integration)", () => {
  const request = require("supertest");
  const express = require("express");
  const { maintenanceMiddleware } = require("../src/middleware/maintenance");

  function makeApp({ healthHandler } = {}) {
    const app = express();
    app.use(maintenanceMiddleware);
    app.get("/health", healthHandler || ((req, res) => {
      res.json({
        success: true,
        data: {
          status: "ok",
          ...(req.maintenanceMode ? { maintenance: true } : {}),
        },
      });
    }));
    app.get("/network-status", (_req, res) => res.json({ success: true, data: {} }));
    app.get("/fee-estimate", (_req, res) => res.json({ success: true, data: {} }));
    return app;
  }

  afterEach(() => {
    delete process.env.MAINTENANCE_MODE;
    delete process.env.MAINTENANCE_MESSAGE;
    delete process.env.MAINTENANCE_RETRY_AFTER_SECONDS;
  });

  it("flag off — passes all requests through normally", async () => {
    delete process.env.MAINTENANCE_MODE;
    jest.resetModules();
    const app = makeApp();
    const res = await request(app).get("/health");
    expect(res.statusCode).toBe(200);
    expect(res.body.data).not.toHaveProperty("maintenance");
  });

  it("flag on — non-health routes return 503 MaintenanceMode", async () => {
    process.env.MAINTENANCE_MODE = "true";
    jest.resetModules();
    const { maintenanceMiddleware: mw } = require("../src/middleware/maintenance");
    const app = express();
    app.use(mw);
    app.get("/network-status", (_req, res) => res.json({ success: true }));
    const res = await request(app).get("/network-status");
    expect(res.statusCode).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error.type).toBe("MaintenanceMode");
  });

  it("flag on — /health still returns 200 with maintenance: true", async () => {
    process.env.MAINTENANCE_MODE = "true";
    const app = makeApp();
    const res = await request(app).get("/health");
    expect(res.statusCode).toBe(200);
    expect(res.body.data.maintenance).toBe(true);
  });

  it("Retry-After header uses MAINTENANCE_RETRY_AFTER_SECONDS", async () => {
    process.env.MAINTENANCE_MODE = "true";
    process.env.MAINTENANCE_RETRY_AFTER_SECONDS = "60";
    const app = makeApp();
    const res = await request(app).get("/fee-estimate");
    expect(res.statusCode).toBe(503);
    expect(res.headers["retry-after"]).toBe("60");
  });

  it("Retry-After defaults to 300 when env is unset", async () => {
    process.env.MAINTENANCE_MODE = "true";
    delete process.env.MAINTENANCE_RETRY_AFTER_SECONDS;
    const app = makeApp();
    const res = await request(app).get("/fee-estimate");
    expect(res.headers["retry-after"]).toBe("300");
  });

  it("message sanitizing — control characters stripped in response", async () => {
    process.env.MAINTENANCE_MODE = "true";
    process.env.MAINTENANCE_MESSAGE = "Down\x00for\x01maintenance";
    const app = makeApp();
    const res = await request(app).get("/network-status");
    expect(res.body.error.message).not.toMatch(/[\x00-\x08\x0A-\x1F\x7F]/);
    expect(res.body.error.message).toContain("Down");
    expect(res.body.error.message).toContain("maintenance");
  });
});
