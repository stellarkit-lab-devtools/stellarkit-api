/**
 * Tests for optional HMAC hashing of Stellar addresses in log output (#1394).
 */

const G_ADDRESS = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const M_ADDRESS = "MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
const C_ADDRESS = "C" + G_ADDRESS.slice(1);
const SECRET = "unit-test-log-hash-secret";
const isToken = (s) => /^acct_[0-9a-f]{8}$/.test(s);

const {
  hashAccounts,
  createAccountHasher,
  assertLogHashConfig,
  isEnabled,
} = require("../src/utils/hashAccounts");

describe("LOG_HASH_ACCOUNTS — address hashing", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.dontMock("pino");
    jest.dontMock("../src/utils/logger");
  });

  it("is disabled by default", () => {
    delete process.env.LOG_HASH_ACCOUNTS;
    expect(isEnabled()).toBe(false);
    expect(createAccountHasher({ secret: SECRET })).toBeNull();
    expect(hashAccounts(`/account/${G_ADDRESS}`, { secret: SECRET, enabled: false }))
      .toBe(`/account/${G_ADDRESS}`);
  });

  it("produces consistent tokens for the same address within a day", () => {
    const day = "2026-05-01T00:01:00Z";
    const a = hashAccounts(G_ADDRESS, { secret: SECRET, date: day });
    const b = hashAccounts(G_ADDRESS, { secret: SECRET, date: "2026-05-01T23:59:59Z" });
    expect(isToken(a)).toBe(true);
    expect(a).toBe(b);
    expect(hashAccounts(M_ADDRESS, { secret: SECRET, date: day }))
      .toBe(hashAccounts(M_ADDRESS, { secret: SECRET, date: "2026-05-01T12:00:00Z" }));
    expect(hashAccounts(C_ADDRESS, { secret: SECRET, date: day }))
      .toBe(hashAccounts(C_ADDRESS, { secret: SECRET, date: "2026-05-01T12:00:00Z" }));
  });

  it("changes tokens across UTC days", () => {
    const first = hashAccounts(G_ADDRESS, { secret: SECRET, date: "2026-05-01T23:59:59Z" });
    const second = hashAccounts(G_ADDRESS, { secret: SECRET, date: "2026-05-02T00:00:00Z" });
    expect(isToken(first)).toBe(true);
    expect(isToken(second)).toBe(true);
    expect(first).not.toBe(second);
  });

  it("hashes addresses in paths, parameters, messages and nested objects", () => {
    const expected = hashAccounts(G_ADDRESS, { secret: SECRET, date: "2026-05-01" });
    const input = {
      path: `/account/${G_ADDRESS}/transactions/search?signer=${M_ADDRESS}&limit=10`,
      msg: `Stream opened for ${C_ADDRESS}`,
      nested: { account: G_ADDRESS, items: [G_ADDRESS, "plain text"] },
    };
    const out = hashAccounts(input, { secret: SECRET, date: "2026-05-01" });

    expect(out.path).toBe(`/account/${expected}/transactions/search?signer=${hashAccounts(M_ADDRESS, { secret: SECRET, date: "2026-05-01" })}&limit=10`);
    expect(out.msg).toBe(`Stream opened for ${hashAccounts(C_ADDRESS, { secret: SECRET, date: "2026-05-01" })}`);
    expect(out.nested.account).toBe(expected);
    expect(out.nested.items[0]).toBe(expected);
    // Original inputs are untouched (responses / application data unaffected).
    expect(input.path).toContain(G_ADDRESS);
    expect(input.msg).toContain(C_ADDRESS);
  });

  it("leaves non-address text untouched", () => {
    const text = "GET /health 200 12.345ms requestId=abc-123 SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABCDEFG";
    expect(hashAccounts(text, { secret: SECRET, date: "2026-05-01" })).toBe(text);
    expect(hashAccounts("GTOOSHORT", { secret: SECRET, date: "2026-05-01" })).toBe("GTOOSHORT");
    expect(hashAccounts(`x${G_ADDRESS}y`, { secret: SECRET, date: "2026-05-01" })).toBe(`x${G_ADDRESS}y`);
  });

  it("throws a startup error when enabled without LOG_HASH_SECRET", () => {
    process.env.LOG_HASH_ACCOUNTS = "true";
    delete process.env.LOG_HASH_SECRET;
    expect(() => assertLogHashConfig()).toThrow(/LOG_HASH_SECRET/);
    jest.isolateModules(() => {
      expect(() => require("../src/utils/logger")).toThrow(/LOG_HASH_SECRET/);
    });
  });

  function capturePinoLogs() {
    const entries = [];
    jest.doMock("pino", () => {
      const realPino = jest.requireActual("pino");
      return (config) => realPino(config, { write: (chunk) => entries.push(JSON.parse(chunk)) });
    });
    return entries;
  }

  it("applies hashing through the pino logger hook when enabled", () => {
    process.env.LOG_HASH_ACCOUNTS = "true";
    process.env.LOG_HASH_SECRET = SECRET;
    process.env.NODE_ENV = "production";
    const entries = capturePinoLogs();
    let log;
    jest.isolateModules(() => {
      log = require("../src/utils/logger");
    });
    log.info({ path: `/account/${G_ADDRESS}`, detail: `check ${M_ADDRESS}` }, "message");
    expect(entries).toHaveLength(1);
    expect(entries[0].path).toMatch(/^\/account\/acct_[0-9a-f]{8}$/);
    expect(entries[0].detail).toMatch(/^check acct_[0-9a-f]{8}$/);
    expect(entries[0].detail).not.toContain(M_ADDRESS);
  });

  it("hashes the request logger's path and message but leaves req.originalUrl intact", () => {
    process.env.LOG_HASH_ACCOUNTS = "true";
    process.env.LOG_HASH_SECRET = SECRET;
    process.env.NODE_ENV = "production";
    const entries = capturePinoLogs();
    jest.isolateModules(() => {
      const requestLogger = require("../src/middleware/requestLogger");
      const req = {
        method: "GET",
        originalUrl: `/account/${G_ADDRESS}?limit=5`,
        requestId: "r1",
        once: jest.fn(),
        get: () => undefined,
        headers: {},
      };
      let onFinish;
      const res = { statusCode: 200, on: (event, cb) => { if (event === "finish") onFinish = cb; } };
      requestLogger(req, res, () => {});
      onFinish();
      expect(req.originalUrl).toBe(`/account/${G_ADDRESS}?limit=5`);
    });
    expect(entries).toHaveLength(1);
    expect(entries[0].path).toMatch(/^\/account\/acct_[0-9a-f]{8}\?limit=5$/);
    expect(entries[0].msg).toContain("acct_");
    expect(entries[0].msg).not.toContain(G_ADDRESS);
  });

  it("scales linearly with input size", () => {
    const hasher = createAccountHasher({ secret: SECRET, date: "2026-05-01", enabled: true });
    const make = (n) => Array.from({ length: n }, () => G_ADDRESS).join(" ");
    const small = make(100);
    const large = make(1000);
    hasher(small); // warm up

    const tSmall = process.hrtime.bigint();
    hasher(small);
    const dSmall = Number(process.hrtime.bigint() - tSmall);

    const tLarge = process.hrtime.bigint();
    hasher(large);
    const dLarge = Number(process.hrtime.bigint() - tLarge);

    // Linear hashing of 10x input should be well under 10x^2 (quadratic) time.
    expect(dLarge).toBeLessThan(Math.max(dSmall * 30, 10_000_000));
  });
});
