"use strict";

const request = require("supertest");
const app = require("../src/index");
const cacheService = require("../src/services/cache");

jest.mock("../src/utils/safeFetch", () => {
  const actual = jest.requireActual("../src/utils/safeFetch");
  return { ...actual, safeFetchToml: jest.fn() };
});

const { safeFetchToml, SafeFetchError } = require("../src/utils/safeFetch");
const tomlResolver = require("../src/utils/tomlResolver");

// ── Shared fixture ────────────────────────────────────────────────────────────

const SAMPLE_TOML = `
VERSION="1.0.0"
NETWORK_PASSPHRASE="Public Global Stellar Network ; September 2015"

[DOCUMENTATION]
ORG_NAME="Example Org"
ORG_URL="https://example.com"
ORG_LOGO="https://example.com/logo.png"
ORG_DESCRIPTION="Example issuer"

[[CURRENCIES]]
code="TEST"
issuer="GTESTISSUER"
status="live"
name="Test Token"
desc="A sample currency"
anchor_asset_type="credit_alphanum4"

[[VALIDATORS]]
alias="validator1"
host="validator1.example.com"
network_passphrase="Test SDF Network ; September 2015"
history="https://history.example.com"

[[ACCOUNTS]]
name="sample"
description="Sample account"
`;

function okBody(body) {
  return { status: 200, body: body !== undefined ? body : SAMPLE_TOML, etag: null, lastModified: null };
}

// Counter used to give every test its own unique domain so the resolver
// cache does not cross-contaminate between tests.
let domainCounter = 0;
function freshDomain() {
  return `test${++domainCounter}.example.com`;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("GET /stellar-toml", () => {
  beforeEach(() => {
    safeFetchToml.mockReset();
    cacheService.flush();
    tomlResolver.resetForTests();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ── Validation ──────────────────────────────────────────────────────────

  it("returns 400 when domain is missing", async () => {
    const res = await request(app).get("/stellar-toml");
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.type).toBe("ValidationError");
  });

  it("returns 400 for an invalid domain", async () => {
    const res = await request(app).get("/stellar-toml/invalid_domain!");
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.type).toBe("ValidationError");
  });

  it("returns 404 when stellar.toml is not found", async () => {
    safeFetchToml.mockRejectedValueOnce(new SafeFetchError());
    const domain = freshDomain();
    const res = await request(app).get(`/stellar-toml/${domain}`);
    expect(res.statusCode).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toContain("stellar.toml not found");
  });

  // ── Normalised shape ────────────────────────────────────────────────────

  it("returns HTTP 200 with success:true on a valid domain", async () => {
    safeFetchToml.mockResolvedValueOnce(okBody());
    const domain = freshDomain();
    const res = await request(app).get(`/stellar-toml/${domain}`);
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it("no snake_case or SCREAMING_SNAKE field names in the response", async () => {
    safeFetchToml.mockResolvedValueOnce(okBody());
    const domain = freshDomain();
    const res = await request(app).get(`/stellar-toml/${domain}`);
    const json = JSON.stringify(res.body.data);

    expect(json).not.toMatch(/"DOCUMENTATION":/);
    expect(json).not.toMatch(/"CURRENCIES":/);
    expect(json).not.toMatch(/"VALIDATORS":/);
    expect(json).not.toMatch(/"ACCOUNTS":/);
    expect(json).not.toMatch(/"anchor_asset_type":/);
    expect(json).not.toMatch(/"network_passphrase":/);
    expect(json).not.toMatch(/"ORG_NAME":/);
  });

  it("documentation section is camelCase", async () => {
    safeFetchToml.mockResolvedValueOnce(okBody());
    const domain = freshDomain();
    const res = await request(app).get(`/stellar-toml/${domain}`);
    const { documentation } = res.body.data;

    expect(documentation).not.toBeNull();
    expect(documentation).toHaveProperty("orgName", "Example Org");
    expect(documentation).toHaveProperty("orgUrl", "https://example.com");
    expect(documentation).toHaveProperty("orgLogo", "https://example.com/logo.png");
    expect(documentation).toHaveProperty("orgDescription", "Example issuer");
  });

  it("currencies array contains camelCase entries with a normalised asset field", async () => {
    safeFetchToml.mockResolvedValueOnce(okBody());
    const domain = freshDomain();
    const res = await request(app).get(`/stellar-toml/${domain}`);
    const { currencies } = res.body.data;

    expect(Array.isArray(currencies)).toBe(true);
    expect(currencies).toHaveLength(1);

    const currency = currencies[0];
    expect(currency).toHaveProperty("code", "TEST");
    expect(currency).toHaveProperty("issuer", "GTESTISSUER");
    expect(currency).toHaveProperty("status", "live");
    expect(currency).toHaveProperty("name", "Test Token");
    expect(currency).not.toHaveProperty("anchorAssetType");
    expect(currency).not.toHaveProperty("anchor_asset_type");
  });

  it("each currency has a standard asset { code, issuer, type } field", async () => {
    safeFetchToml.mockResolvedValueOnce(okBody());
    const domain = freshDomain();
    const res = await request(app).get(`/stellar-toml/${domain}`);
    const currency = res.body.data.currencies[0];

    expect(currency.asset).toEqual({
      code: "TEST",
      issuer: "GTESTISSUER",
      type: "credit_alphanum4",
    });
  });

  it("validators array is camelCase", async () => {
    safeFetchToml.mockResolvedValueOnce(okBody());
    const domain = freshDomain();
    const res = await request(app).get(`/stellar-toml/${domain}`);
    const { validators } = res.body.data;

    expect(Array.isArray(validators)).toBe(true);
    expect(validators[0]).toHaveProperty("alias", "validator1");
    expect(validators[0]).toHaveProperty("host", "validator1.example.com");
    expect(validators[0]).toHaveProperty("networkPassphrase");
    expect(validators[0]).toHaveProperty("history");
  });

  it("optional sections absent from TOML are returned as null", async () => {
    safeFetchToml.mockResolvedValueOnce(okBody("VERSION=\"1.0.0\"\n"));
    const domain = freshDomain();
    const res = await request(app).get(`/stellar-toml/${domain}`);
    const data = res.body.data;

    expect(data).toHaveProperty("documentation", null);
    expect(data).toHaveProperty("currencies", null);
    expect(data).toHaveProperty("validators", null);
    expect(data).toHaveProperty("accounts", null);
    expect(data).toHaveProperty("principals", null);
  });

  it("safeFetchToml is called with the correct domain", async () => {
    safeFetchToml.mockResolvedValueOnce(okBody());
    const domain = freshDomain();
    await request(app).get(`/stellar-toml/${domain}`);

    expect(safeFetchToml).toHaveBeenCalledTimes(1);
    expect(safeFetchToml.mock.calls[0][0]).toBe(domain);
  });

  // ── Caching ─────────────────────────────────────────────────────────────

  it("sets X-Cache: MISS on first request", async () => {
    safeFetchToml.mockResolvedValueOnce(okBody());
    const domain = freshDomain();
    const res = await request(app).get(`/stellar-toml/${domain}`);
    expect(res.headers["x-cache"]).toBe("MISS");
  });

  it("sets X-Cache: HIT on the second request for the same domain", async () => {
    safeFetchToml.mockResolvedValueOnce(okBody());
    const domain = freshDomain();

    await request(app).get(`/stellar-toml/${domain}`);
    const res = await request(app).get(`/stellar-toml/${domain}`);

    expect(res.headers["x-cache"]).toBe("HIT");
    // safeFetchToml must only have been called once — second served from cache.
    expect(safeFetchToml).toHaveBeenCalledTimes(1);
  });

  it("?fresh=true bypasses the cache and returns X-Cache: MISS", async () => {
    safeFetchToml.mockResolvedValue(okBody());
    const domain = freshDomain();

    // Prime the cache.
    await request(app).get(`/stellar-toml/${domain}`);
    expect(safeFetchToml).toHaveBeenCalledTimes(1);

    // Fresh request bypasses cache.
    const res = await request(app).get(`/stellar-toml/${domain}?fresh=true`);
    expect(res.headers["x-cache"]).toBe("MISS");
    expect(safeFetchToml).toHaveBeenCalledTimes(2);
  });

  it("X-Cache header is always present (both HIT and MISS)", async () => {
    safeFetchToml.mockResolvedValue(okBody());
    const domain = freshDomain();

    const res1 = await request(app).get(`/stellar-toml/${domain}`);
    const res2 = await request(app).get(`/stellar-toml/${domain}`);

    expect(res1.headers).toHaveProperty("x-cache");
    expect(res2.headers).toHaveProperty("x-cache");
  });

  it("different domains are cached independently", async () => {
    safeFetchToml.mockResolvedValue(okBody());
    const domainA = freshDomain();
    const domainB = freshDomain();

    await request(app).get(`/stellar-toml/${domainA}`);
    const resB = await request(app).get(`/stellar-toml/${domainB}`);

    // Both should be MISS because they are different cache keys.
    expect(resB.headers["x-cache"]).toBe("MISS");
    expect(safeFetchToml).toHaveBeenCalledTimes(2);
  });
});
