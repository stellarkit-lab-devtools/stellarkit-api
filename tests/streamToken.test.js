/**
 * Stream Token Tests
 *
 * Covers every acceptance criterion:
 *   1. Issue-and-use — a freshly issued token is consumed successfully
 *   2. Second use fails — single-use guarantee
 *   3. Expiry — an expired token is rejected
 *   4. IP binding — token bound to one IP is rejected from another
 *   5. Missing key at issuance — REQUIRE_API_KEY=true, no X-API-Key → 401
 *   6. Log redaction — ?token= never appears in logged paths
 *   7. Per-key cap — 51st token over the limit returns 429
 *   8. SSE route accepts a valid ?token= (REQUIRE_API_KEY=true)
 *   9. POST /auth/stream-token returns 201 with token + expiresAt
 *
 * The streamToken service module is imported directly for unit cases;
 * supertest is used for HTTP-level integration cases.
 */

const request = require("supertest");
const crypto = require("crypto");

// ── Mock heavy deps so the app boots without real Horizon ──────────────────
jest.mock("../src/config/stellar", () => {
  const { Keypair } = require("@stellar/stellar-sdk");
  const ACCOUNT = Keypair.random().publicKey();
  return {
    server: {
      loadAccount: jest.fn().mockResolvedValue({ id: ACCOUNT }),
      transactions: jest.fn().mockReturnValue({
        forAccount: jest.fn().mockReturnThis(),
        cursor: jest.fn().mockReturnThis(),
        stream: jest.fn().mockReturnValue(jest.fn()),
      }),
      payments: jest.fn().mockReturnValue({
        forAccount: jest.fn().mockReturnThis(),
        cursor: jest.fn().mockReturnThis(),
        stream: jest.fn().mockReturnValue(jest.fn()),
      }),
      ledgers: jest.fn().mockReturnValue({
        cursor: jest.fn().mockReturnThis(),
        stream: jest.fn().mockReturnValue(jest.fn()),
      }),
    },
    streamingServer: {
      loadAccount: jest.fn().mockResolvedValue({ id: ACCOUNT }),
      transactions: jest.fn().mockReturnValue({
        forAccount: jest.fn().mockReturnThis(),
        cursor: jest.fn().mockReturnThis(),
        stream: jest.fn().mockReturnValue(jest.fn()),
      }),
      payments: jest.fn().mockReturnValue({
        forAccount: jest.fn().mockReturnThis(),
        cursor: jest.fn().mockReturnThis(),
        stream: jest.fn().mockReturnValue(jest.fn()),
      }),
      ledgers: jest.fn().mockReturnValue({
        cursor: jest.fn().mockReturnThis(),
        stream: jest.fn().mockReturnValue(jest.fn()),
      }),
    },
    horizonUrl: "https://horizon-testnet.stellar.org",
    NETWORK: "testnet",
    getActiveHorizonHost: jest.fn().mockReturnValue("horizon-testnet.stellar.org"),
  };
});

const st = require("../src/services/streamToken");

// ── Helpers ────────────────────────────────────────────────────────────────

const KEY = "super-secret-test-key";
const KEY_HASH = crypto.createHash("sha256").update(KEY).digest("hex");

function makeApp() {
  // Fresh module instance with env already set so apiKeyAuth picks it up
  jest.resetModules();
  return require("../src/index");
}

// ─────────────────────────────────────────────────────────────────────────────
// Unit tests — service layer
// ─────────────────────────────────────────────────────────────────────────────

describe("streamToken service — unit", () => {
  beforeEach(() => st.flush());

  // 1. Issue-and-use
  it("issues a base64url token and consume() returns true on first use", () => {
    const { token, expiresAt } = st.issue({ keyHash: KEY_HASH, ip: "10.0.0.1" });

    // base64url: no +, /, or = chars
    expect(token).toMatch(/^[A-Za-z0-9\-_]+$/);
    expect(token.length).toBeGreaterThan(20);
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now());

    expect(st.consume(token, "10.0.0.1")).toBe(true);
  });

  // 2. Second use fails
  it("second consume() on the same token returns false", () => {
    const { token } = st.issue({ keyHash: KEY_HASH, ip: "10.0.0.1" });
    st.consume(token, "10.0.0.1");
    expect(st.consume(token, "10.0.0.1")).toBe(false);
  });

  // 3. Expiry
  it("an expired token is rejected", () => {
    const originalEnv = process.env.STREAM_TOKEN_TTL_SECONDS;
    process.env.STREAM_TOKEN_TTL_SECONDS = "1";
    const { token } = st.issue({ keyHash: KEY_HASH, ip: null });
    process.env.STREAM_TOKEN_TTL_SECONDS = originalEnv;

    // Fast-forward by manipulating the internal store via jest fake timers
    jest.useFakeTimers();
    jest.advanceTimersByTime(2000);
    expect(st.consume(token, null)).toBe(false);
    jest.useRealTimers();
  });

  // 4. IP binding
  it("rejects a token when presented from a different IP", () => {
    const { token } = st.issue({ keyHash: KEY_HASH, ip: "192.168.1.1" });
    expect(st.consume(token, "10.0.0.99")).toBe(false);
  });

  it("accepts a token from the bound IP", () => {
    const { token } = st.issue({ keyHash: KEY_HASH, ip: "192.168.1.1" });
    expect(st.consume(token, "192.168.1.1")).toBe(true);
  });

  it("accepts a token with no IP binding (ip=null)", () => {
    const { token } = st.issue({ keyHash: KEY_HASH, ip: null });
    expect(st.consume(token, "any-ip")).toBe(true);
  });

  // 7. Per-key cap
  it("throws TOKEN_CAP_EXCEEDED after the per-key limit is reached", () => {
    for (let i = 0; i < st.MAX_TOKENS_PER_KEY; i++) {
      st.issue({ keyHash: KEY_HASH, ip: null });
    }
    const err = (() => {
      try {
        st.issue({ keyHash: KEY_HASH, ip: null });
        return null;
      } catch (e) { return e; }
    })();
    expect(err).not.toBeNull();
    expect(err.code).toBe("TOKEN_CAP_EXCEEDED");
    expect(err.status).toBe(429);
  });

  it("countForKey reflects the live count", () => {
    expect(st.countForKey(KEY_HASH)).toBe(0);
    st.issue({ keyHash: KEY_HASH, ip: null });
    st.issue({ keyHash: KEY_HASH, ip: null });
    expect(st.countForKey(KEY_HASH)).toBe(2);
  });

  it("consuming a token decrements the per-key count", () => {
    const { token } = st.issue({ keyHash: KEY_HASH, ip: null });
    const before = st.countForKey(KEY_HASH);
    st.consume(token, null);
    expect(st.countForKey(KEY_HASH)).toBe(before - 1);
  });

  it("hashToken produces a consistent hex SHA-256", () => {
    const h = st.hashToken("abc");
    expect(h).toHaveLength(64);
    expect(h).toBe(st.hashToken("abc"));
    expect(h).not.toBe(st.hashToken("xyz"));
  });

  it("getTtlSeconds clamps to TTL_MAX (300)", () => {
    process.env.STREAM_TOKEN_TTL_SECONDS = "9999";
    expect(st.getTtlSeconds()).toBe(300);
    delete process.env.STREAM_TOKEN_TTL_SECONDS;
  });

  it("getTtlSeconds defaults to 60 when unset", () => {
    delete process.env.STREAM_TOKEN_TTL_SECONDS;
    expect(st.getTtlSeconds()).toBe(60);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// HTTP integration tests — POST /auth/stream-token
// ─────────────────────────────────────────────────────────────────────────────

describe("POST /auth/stream-token — HTTP", () => {
  let app;

  beforeAll(() => {
    // Auth off for most tests — only the "missing key" case turns it on
    delete process.env.REQUIRE_API_KEY;
    delete process.env.API_KEYS;
    app = require("../src/index");
  });

  beforeEach(() => st.flush());

  // 9. Returns 201 with token + expiresAt
  it("returns 201 with { token, expiresAt } when auth is off", async () => {
    const res = await request(app).post("/auth/stream-token");
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.data.token).toBe("string");
    expect(res.body.data.token.length).toBeGreaterThan(20);
    expect(new Date(res.body.data.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  // 7. Per-key cap via HTTP
  it("returns 429 TokenCapExceeded when cap is reached", async () => {
    // Fill the cap
    for (let i = 0; i < st.MAX_TOKENS_PER_KEY; i++) {
      st.issue({ keyHash: st.hashToken("test-ip-bucket"), ip: null });
    }

    // The route uses IP as the bucket key when no API key — route will also hit the cap
    // We need to overflow the same bucket the route uses.
    // Easiest: mock issue() to throw synchronously.
    const original = st.issue;
    jest.spyOn(st, "issue").mockImplementationOnce(() => {
      const e = new Error("cap");
      e.code = "TOKEN_CAP_EXCEEDED";
      e.status = 429;
      throw e;
    });

    const res = await request(app).post("/auth/stream-token");
    expect(res.status).toBe(429);
    expect(res.body.error.type).toBe("TokenCapExceeded");

    st.issue = original;
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// HTTP integration — REQUIRE_API_KEY=true
// ─────────────────────────────────────────────────────────────────────────────

describe("POST /auth/stream-token — REQUIRE_API_KEY=true", () => {
  let app;

  beforeAll(() => {
    jest.resetModules();
    process.env.REQUIRE_API_KEY = "true";
    process.env.API_KEYS = `${KEY}:read`;
    app = require("../src/index");
  });

  afterAll(() => {
    delete process.env.REQUIRE_API_KEY;
    delete process.env.API_KEYS;
  });

  beforeEach(() => st.flush());

  // 5. Missing key → 401
  it("returns 401 when no X-API-Key header is provided", async () => {
    const res = await request(app).post("/auth/stream-token");
    expect(res.status).toBe(401);
  });

  it("returns 201 when a valid X-API-Key is provided", async () => {
    const res = await request(app)
      .post("/auth/stream-token")
      .set("X-API-Key", KEY);
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.data.token).toBe("string");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Log redaction — ?token= never appears in logged paths
// ─────────────────────────────────────────────────────────────────────────────

describe("redactStreamToken — log path redaction", () => {
  // Load the function directly from the module export
  // It is not publicly exported, so we test it via behaviour: the logger must
  // never receive the raw token value.  We instrument logger.info and check
  // the logged path field.

  const logger = require("../src/utils/logger");

  it("?token= is replaced with [REDACTED] in logged path", () => {
    const spy = jest.spyOn(logger, "info").mockImplementation(() => {});

    const app = require("../src/index");
    // Trigger a real request so requestLogger fires
    return request(app)
      .get("/health?token=supersecretvalue123")
      .then(() => {
        const calls = spy.mock.calls;
        const anyContainsRawToken = calls.some((args) => {
          const str = JSON.stringify(args);
          return str.includes("supersecretvalue123");
        });
        expect(anyContainsRawToken).toBe(false);

        const anyContainsRedacted = calls.some((args) => {
          const str = JSON.stringify(args);
          return str.includes("[REDACTED]");
        });
        expect(anyContainsRedacted).toBe(true);
        spy.mockRestore();
      });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. SSE route accepts ?token= (REQUIRE_API_KEY=true)
// ─────────────────────────────────────────────────────────────────────────────

describe("SSE /stream/ledgers — ?token= accepted when REQUIRE_API_KEY=true", () => {
  const { Keypair } = require("@stellar/stellar-sdk");

  beforeAll(() => {
    jest.resetModules();
    process.env.REQUIRE_API_KEY = "true";
    process.env.API_KEYS = `${KEY}:read`;
    process.env.STREAM_TOKEN_BIND_IP = "false"; // disable IP binding for test isolation
  });

  afterAll(() => {
    delete process.env.REQUIRE_API_KEY;
    delete process.env.API_KEYS;
    delete process.env.STREAM_TOKEN_BIND_IP;
  });

  beforeEach(() => st.flush());

  it("rejects /stream/ledgers without key or token", async () => {
    const app = require("../src/index");
    const res = await request(app).get("/stream/ledgers").buffer(false);
    expect(res.status).toBe(401);
  });

  it("accepts /stream/ledgers with a valid single-use ?token=", async () => {
    const app = require("../src/index");

    // Issue a token using a known keyHash
    const { token } = st.issue({ keyHash: KEY_HASH, ip: null });

    // SSE opens a persistent connection; we just need to verify it doesn't 401.
    // Use a short timeout so the test doesn't hang.
    const res = await request(app)
      .get(`/stream/ledgers?token=${token}`)
      .buffer(false)
      .timeout({ response: 400 })
      .catch((err) => err.response || { status: err.status || 0 });

    // 200 (SSE started) is success; anything ≥ 400 would be a rejection
    expect(res.status).not.toBe(401);
  });

  it("rejects /stream/ledgers on second use of the same token", async () => {
    const app = require("../src/index");
    const { token } = st.issue({ keyHash: KEY_HASH, ip: null });

    // First use — consume the token
    st.consume(token, null);

    const res = await request(app).get(`/stream/ledgers?token=${token}`);
    expect(res.status).toBe(401);
  });
});
