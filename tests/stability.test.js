/**
 * Route Stability Tests
 *
 * Covers every acceptance criterion:
 *
 *   1. Pattern matching with parameters — :id, :code/:issuer, :hash, etc.
 *      all resolve correctly.
 *   2. Header appears only for non-stable routes — stable routes emit no
 *      X-StellarKit-Stability header; beta and experimental routes do.
 *   3. Unknown routes default to stable — the absence of a matching pattern
 *      returns "stable" and therefore no header.
 *
 * Test structure
 * ──────────────
 * Unit tests run against the registry module directly (no HTTP overhead).
 * Integration tests spin up the app via supertest to verify the middleware
 * actually sets the header on real HTTP responses.
 */

const request = require("supertest");

// ── Mock Stellar config so the app boots without real Horizon ────────────────
jest.mock("../src/config/stellar", () => {
  const actual = jest.requireActual("../src/config/stellar");
  return {
    ...actual,
    server: {
      loadAccount:       jest.fn().mockResolvedValue({ id: "GFAKE", balances: [], signers: [], thresholds: {}, flags: {}, data_attr: {}, subentry_count: 0, sequence: "1" }),
      feeStats:          jest.fn().mockResolvedValue({ fee_charged: { p50: "100", p95: "200", min: "100", max: "500", p10: "100", p99: "500" }, last_ledger_base_fee: "100", ledger_capacity_usage: "0.5" }),
      ledgers:           jest.fn().mockReturnValue({ order: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(), call: jest.fn().mockResolvedValue({ records: [] }) }),
    },
    horizonUrl: "https://horizon-testnet.stellar.org",
    NETWORK: "testnet",
    getActiveHorizonHost: jest.fn().mockReturnValue("horizon-testnet.stellar.org"),
  };
});

const { getStability, getRegistry } = require("../src/config/stability");
const cacheService = require("../src/services/cache");

beforeEach(() => cacheService.flush());

// ─────────────────────────────────────────────────────────────────────────────
// Unit — registry module
// ─────────────────────────────────────────────────────────────────────────────

describe("getStability — pattern matching with parameters", () => {
  // Stable routes (not in registry → default)
  it("returns stable for /health", () => {
    expect(getStability("/health")).toBe("stable");
  });

  it("returns stable for /account/:id (concrete)", () => {
    expect(getStability("/account/GABC1234")).toBe("stable");
  });

  it("returns stable for /account/:id/payments (concrete)", () => {
    expect(getStability("/account/GABC1234/payments")).toBe("stable");
  });

  it("returns stable for /transactions/:id", () => {
    expect(getStability("/transactions/GABC1234")).toBe("stable");
  });

  it("returns stable for /fee-estimate", () => {
    expect(getStability("/fee-estimate")).toBe("stable");
  });

  it("returns stable for /network-status", () => {
    expect(getStability("/network-status")).toBe("stable");
  });

  it("returns stable for /asset/:code/:issuer (concrete)", () => {
    expect(getStability("/asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN")).toBe("stable");
  });

  // Beta routes
  it("returns beta for /soroban/contract/:id", () => {
    expect(getStability("/soroban/contract/CXYZ123")).toBe("beta");
  });

  it("returns beta for /soroban/contract/:id/storage with real-looking id", () => {
    expect(getStability("/soroban/contract/CA7QYNF7SOWQ3GLR2BGMZEHXR4RN2GM7VD7MYB7LMCQ4LFUOL4LQHCC/storage")).toBe("beta");
  });

  it("returns beta for /liquidity-pools/:id/trades", () => {
    expect(getStability("/liquidity-pools/a1b2c3/trades")).toBe("beta");
  });

  it("returns beta for /dex/spread/:sellAsset/:buyAsset", () => {
    expect(getStability("/dex/spread/XLM/USDC:GA5Z")).toBe("beta");
  });

  it("returns beta for /network/validators", () => {
    expect(getStability("/network/validators")).toBe("beta");
  });

  it("returns beta for /webhooks", () => {
    expect(getStability("/webhooks")).toBe("beta");
  });

  it("returns beta for /webhooks/:webhookId", () => {
    expect(getStability("/webhooks/abc-123")).toBe("beta");
  });

  it("returns beta for /metrics", () => {
    expect(getStability("/metrics")).toBe("beta");
  });

  it("returns beta for /assets-overview", () => {
    expect(getStability("/assets-overview")).toBe("beta");
  });

  it("returns beta for /transaction/:hash/effects", () => {
    expect(getStability("/transaction/abcdef1234567890/effects")).toBe("beta");
  });

  it("returns beta for /stream/ledgers", () => {
    expect(getStability("/stream/ledgers")).toBe("beta");
  });

  it("returns beta for /stream/transactions/:id", () => {
    expect(getStability("/stream/transactions/GABC")).toBe("beta");
  });

  it("returns beta for /fee-estimate/surge-status", () => {
    expect(getStability("/fee-estimate/surge-status")).toBe("beta");
  });

  it("returns beta for /fee-estimate/trends", () => {
    expect(getStability("/fee-estimate/trends")).toBe("beta");
  });

  it("returns beta for /asset/:code/:issuer/holders", () => {
    expect(getStability("/asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/holders")).toBe("beta");
  });

  it("returns beta for /asset/search", () => {
    expect(getStability("/asset/search")).toBe("beta");
  });

  it("returns beta for /cache/stats", () => {
    expect(getStability("/cache/stats")).toBe("beta");
  });

  // Experimental routes
  it("returns experimental for /auth/stream-token", () => {
    expect(getStability("/auth/stream-token")).toBe("experimental");
  });

  it("returns experimental for /events", () => {
    expect(getStability("/events")).toBe("experimental");
  });

  it("returns experimental for /events/:id", () => {
    expect(getStability("/events/abc123")).toBe("experimental");
  });

  it("returns experimental for /endpoints", () => {
    expect(getStability("/endpoints")).toBe("experimental");
  });

  it("returns experimental for /account/:id/recurring-payments", () => {
    expect(getStability("/account/GABC/recurring-payments")).toBe("experimental");
  });

  // Unknown/unlisted → stable default
  it("returns stable for a completely unknown route", () => {
    expect(getStability("/totally/unknown/route")).toBe("stable");
  });

  it("returns stable for empty string", () => {
    expect(getStability("")).toBe("stable");
  });

  it("returns stable for null", () => {
    expect(getStability(null)).toBe("stable");
  });

  it("strips query string before matching", () => {
    // /asset/search is beta; the query string must not break matching
    expect(getStability("/asset/search?code=USDC")).toBe("beta");
  });

  it("strips trailing slash before matching", () => {
    expect(getStability("/metrics/")).toBe("beta");
  });
});

describe("getRegistry", () => {
  it("returns an array of { pattern, level } objects with no _regex field", () => {
    const reg = getRegistry();
    expect(Array.isArray(reg)).toBe(true);
    expect(reg.length).toBeGreaterThan(0);
    for (const entry of reg) {
      expect(typeof entry.pattern).toBe("string");
      expect(["stable", "beta", "experimental"]).toContain(entry.level);
      expect(entry._regex).toBeUndefined();
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Integration — middleware sets header on HTTP responses
// ─────────────────────────────────────────────────────────────────────────────

describe("X-StellarKit-Stability header — integration", () => {
  let app;

  beforeAll(() => {
    app = require("../src/index");
  });

  // Header absent on stable routes
  it("GET /health — no stability header (stable)", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.headers["x-stellarkit-stability"]).toBeUndefined();
  });

  it("GET / — no stability header (stable)", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.headers["x-stellarkit-stability"]).toBeUndefined();
  });

  it("GET /network-status — no stability header (stable)", async () => {
    // network-status is not in the registry so defaults to stable
    const res = await request(app).get("/network-status");
    // May hit Horizon mock — just check the header
    expect(res.headers["x-stellarkit-stability"]).toBeUndefined();
  });

  // Header present on beta routes
  it("GET /metrics — header is 'beta'", async () => {
    const res = await request(app).get("/metrics").set("X-API-Key", "").catch(() => ({ headers: {} }));
    // Even a 401/403 response should carry the header because stabilityMiddleware
    // runs before the error handler
    expect(res.headers["x-stellarkit-stability"]).toBe("beta");
  });

  it("GET /assets-overview — header is 'beta'", async () => {
    const res = await request(app).get("/assets-overview");
    expect(res.headers["x-stellarkit-stability"]).toBe("beta");
  });

  it("GET /stream/ledgers — header is 'beta'", async () => {
    // SSE opens a streaming connection; we just need the header check
    const res = await request(app)
      .get("/stream/ledgers")
      .buffer(false)
      .timeout({ response: 300 })
      .catch((err) => err.response || { headers: {}, status: 0 });
    expect(res.headers["x-stellarkit-stability"]).toBe("beta");
  });

  // Header present on experimental routes
  it("POST /auth/stream-token — header is 'experimental'", async () => {
    const res = await request(app).post("/auth/stream-token");
    expect(res.headers["x-stellarkit-stability"]).toBe("experimental");
  });

  it("GET /events — header is 'experimental' (even on 404)", async () => {
    // /events may not have a handler; a 404 still runs the middleware
    const res = await request(app).get("/events");
    expect(res.headers["x-stellarkit-stability"]).toBe("experimental");
  });

  it("GET /endpoints — header is 'experimental'", async () => {
    const res = await request(app).get("/endpoints");
    expect(res.headers["x-stellarkit-stability"]).toBe("experimental");
  });

  // Unknown route — 404, but still no stability header (stable default)
  it("GET /totally/unknown/route — no stability header (default stable)", async () => {
    const res = await request(app).get("/totally/unknown/route");
    expect(res.status).toBe(404);
    expect(res.headers["x-stellarkit-stability"]).toBeUndefined();
  });
});
