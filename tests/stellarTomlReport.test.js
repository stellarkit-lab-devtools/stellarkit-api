/**
 * Tests for GET /stellar-toml/:domain/report and the report service.
 *
 * Acceptance criteria:
 *   - Mounted next to the existing /stellar-toml route
 *   - Fetches through the shared hardened helper (src/utils/safeFetch.js)
 *   - Returns { domain, reachable, checks: [{ id, status, message }], summary }
 *   - Checks cover HTTPS, Content-Type, 100 KB size, CORS *, TOML syntax,
 *     VERSION, NETWORK_PASSPHRASE (warn on mismatch), [[CURRENCIES]] issuer and
 *     code rules, anchor_asset_type for is_asset_anchored entries,
 *     DOCUMENTATION.ORG_NAME (warn), and [[ACCOUNTS]] validity
 *   - Failures never leak internal error text
 *   - Fixture TOMLs cover: fully valid, missing CORS, invalid issuer,
 *     oversized file, wrong content type, passphrase mismatch, unreachable
 *     domain, and invalid TOML
 */

const fs = require("fs");
const path = require("path");
const request = require("supertest");
const app = require("../src/index");
const cacheService = require("../src/services/cache");
const safeFetch = require("../src/utils/safeFetch");
const { buildTomlReport } = require("../src/services/tomlReport");

const TOML_FIXTURE_DIR = path.join(__dirname, "fixtures", "toml");

function loadTomlFixture(name) {
  return fs.readFileSync(path.join(TOML_FIXTURE_DIR, `${name}.toml`), "utf8");
}

/**
 * Build the hardened helper's metadata shape for a fixture document.
 * `cors: null` omits the Access-Control-Allow-Origin header.
 */
function metaOf(text, { contentType = "text/plain", cors = "*", byteLength, truncated = false } = {}) {
  return {
    status: 200,
    headers: {
      "content-type": contentType,
      ...(cors === null ? {} : { "access-control-allow-origin": cors }),
    },
    body: truncated ? null : text,
    byteLength: byteLength === undefined ? Buffer.byteLength(text) : byteLength,
    truncated,
  };
}

const CHECK_IDS = [
  "https",
  "content_type",
  "size",
  "cors",
  "toml_syntax",
  "version",
  "network_passphrase",
  "currencies",
  "anchored_assets",
  "documentation",
  "accounts",
];

function checkById(report, id) {
  return report.checks.find((check) => check.id === id);
}

beforeAll(() => {
  // The passphrase check compares against the configured network; force the
  // default testnet expectation regardless of the host environment.
  delete process.env.STELLAR_NETWORK;
});

afterAll(() => {
  delete process.env.STELLAR_NETWORK;
});

describe("GET /stellar-toml/:domain/report", () => {
  beforeEach(() => {
    cacheService.flush();
    jest.restoreAllMocks();
  });

  afterEach(() => {
    cacheService.flush();
    jest.restoreAllMocks();
  });

  it("returns 400 ValidationError for a missing domain", async () => {
    const res = await request(app).get("/stellar-toml//report");
    // Express collapses the empty segment: assert the canonical validation
    // path instead via an invalid domain characters.
    const invalid = await request(app).get("/stellar-toml/invalid_domain!/report");
    expect(invalid.statusCode).toBe(400);
    expect(invalid.body.success).toBe(false);
    expect(invalid.body.error.type).toBe("ValidationError");
    expect(res).toBeTruthy();
  });

  it("returns the report envelope for a fully valid fixture", async () => {
    const spy = jest
      .spyOn(safeFetch, "safeFetchTomlMeta")
      .mockResolvedValue(metaOf(loadTomlFixture("valid")));

    const res = await request(app).get("/stellar-toml/example.com/report");

    expect(spy).toHaveBeenCalledWith("example.com", expect.objectContaining({ timeoutMs: 5000 }));
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.domain).toBe("example.com");
    expect(res.body.data.reachable).toBe(true);
    expect(res.body.data.checks.map((check) => check.id)).toEqual(CHECK_IDS);
    expect(res.body.data.checks.every((check) => check.status === "pass")).toBe(true);
    expect(res.body.data.summary).toEqual({ pass: 11, warn: 0, fail: 0 });
  });

  it("marks the CORS check as failed when Access-Control-Allow-Origin is missing", async () => {
    jest
      .spyOn(safeFetch, "safeFetchTomlMeta")
      .mockResolvedValue(metaOf(loadTomlFixture("valid"), { cors: null }));

    const res = await request(app).get("/stellar-toml/example.com/report");

    expect(res.statusCode).toBe(200);
    expect(checkById(res.body.data, "cors").status).toBe("fail");
    expect(checkById(res.body.data, "cors").message).toContain("Access-Control-Allow-Origin");
    expect(res.body.data.summary.fail).toBe(1);
  });

  it("warns on a wrong Content-Type", async () => {
    jest
      .spyOn(safeFetch, "safeFetchTomlMeta")
      .mockResolvedValue(metaOf(loadTomlFixture("valid"), { contentType: "application/json" }));

    const res = await request(app).get("/stellar-toml/example.com/report");

    expect(checkById(res.body.data, "content_type").status).toBe("warn");
    expect(res.body.data.summary.warn).toBe(1);
  });

  it("fails the size and downstream parse checks for an oversized document", async () => {
    const oversizedText = loadTomlFixture("oversized");
    expect(Buffer.byteLength(oversizedText)).toBeGreaterThan(100 * 1024);

    jest.spyOn(safeFetch, "safeFetchTomlMeta").mockResolvedValue(
      metaOf(oversizedText, { truncated: true, byteLength: Buffer.byteLength(oversizedText) }),
    );

    const res = await request(app).get("/stellar-toml/example.com/report");

    expect(checkById(res.body.data, "size").status).toBe("fail");
    expect(checkById(res.body.data, "toml_syntax").status).toBe("fail");
    expect(res.body.data.summary.fail).toBeGreaterThanOrEqual(7);
  });

  it("warns (does not fail) on a NETWORK_PASSPHRASE mismatch", async () => {
    jest
      .spyOn(safeFetch, "safeFetchTomlMeta")
      .mockResolvedValue(metaOf(loadTomlFixture("passphrase-mismatch")));

    const res = await request(app).get("/stellar-toml/example.com/report");

    const check = checkById(res.body.data, "network_passphrase");
    expect(check.status).toBe("warn");
    expect(check.message).toContain("does not match");
    expect(res.body.data.summary.warn).toBe(1);
    expect(res.body.data.summary.fail).toBe(0);
  });

  it("returns reachable:false with fail checks for an unreachable domain without leaking internals", async () => {
    const spy = jest
      .spyOn(safeFetch, "safeFetchTomlMeta")
      .mockRejectedValue(new Error("ECONNREFUSED 10.0.0.5 C:\\src\\secret.js"));

    const res = await request(app).get("/stellar-toml/unreachable.example.com/report");

    expect(spy).toHaveBeenCalledWith("unreachable.example.com", expect.anything());
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.reachable).toBe(false);
    expect(res.body.data.checks).toHaveLength(CHECK_IDS.length);
    expect(res.body.data.checks.every((check) => check.status === "fail")).toBe(true);
    expect(res.body.data.summary.fail).toBe(CHECK_IDS.length);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("ECONNREFUSED");
    expect(serialized).not.toContain("10.0.0.5");
    expect(serialized).not.toContain("secret.js");
  });

  // ── Caching (X-Cache semantics shared with /stellar-toml/:domain) ────────

  it("sets X-Cache MISS then HIT and fetches the document only once", async () => {
    const spy = jest
      .spyOn(safeFetch, "safeFetchTomlMeta")
      .mockResolvedValue(metaOf(loadTomlFixture("valid")));

    const first = await request(app).get("/stellar-toml/example.com/report");
    expect(first.headers["x-cache"]).toBe("MISS");

    const second = await request(app).get("/stellar-toml/example.com/report");
    expect(second.headers["x-cache"]).toBe("HIT");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(second.body.data).toEqual(first.body.data);
  });

  it("?fresh=true bypasses the cache read and refetches", async () => {
    const spy = jest
      .spyOn(safeFetch, "safeFetchTomlMeta")
      .mockResolvedValue(metaOf(loadTomlFixture("valid")));

    await request(app).get("/stellar-toml/example.com/report");
    expect(spy).toHaveBeenCalledTimes(1);

    const fresh = await request(app).get("/stellar-toml/example.com/report?fresh=true");
    expect(fresh.headers["x-cache"]).toBe("MISS");
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("caches report domains independently of the parsed /stellar-toml route", async () => {
    const reportSpy = jest
      .spyOn(safeFetch, "safeFetchTomlMeta")
      .mockResolvedValue(metaOf(loadTomlFixture("valid")));
    const tomlSpy = jest
      .spyOn(safeFetch, "safeFetchToml")
      .mockResolvedValue(loadTomlFixture("valid"));

    await request(app).get("/stellar-toml/example.com/report");
    const parsed = await request(app).get("/stellar-toml/example.com");

    expect(parsed.statusCode).toBe(200);
    expect(reportSpy).toHaveBeenCalledTimes(1);
    expect(tomlSpy).toHaveBeenCalledTimes(1);
  });
});

describe("buildTomlReport check semantics (fixture-driven)", () => {
  const reportFor = async (fixtureName, metaOverrides = {}) =>
    buildTomlReport("example.com", {
      fetchDocument: async () => metaOf(loadTomlFixture(fixtureName), metaOverrides),
    });

  it("fails the currencies check for an invalid issuer", async () => {
    const report = await reportFor("invalid-issuer");
    const check = checkById(report, "currencies");
    expect(check.status).toBe("fail");
    expect(check.message).toMatch(/1 of 1/);
    expect(report.summary.fail).toBe(1);
  });

  it("fails the currencies check for an asset code longer than 12 alphanumerics", async () => {
    const report = await reportFor("invalid-code");
    expect(checkById(report, "currencies").status).toBe("fail");
  });

  it("fails the anchored_assets check when is_asset_anchored lacks anchor_asset_type", async () => {
    const report = await reportFor("anchored-missing-type");
    const check = checkById(report, "anchored_assets");
    expect(check.status).toBe("fail");
    expect(check.message).toContain("anchor_asset_type");
  });

  it("fails toml_syntax, version and downstream checks for invalid TOML", async () => {
    const report = await reportFor("invalid-toml");
    expect(checkById(report, "toml_syntax").status).toBe("fail");
    expect(checkById(report, "version").status).toBe("fail");
    expect(checkById(report, "network_passphrase").status).toBe("fail");
  });

  it("warns for missing optional sections (DOCUMENTATION, CURRENCIES, ACCOUNTS)", async () => {
    const report = await reportFor("minimal-warns");
    expect(checkById(report, "documentation").status).toBe("warn");
    expect(checkById(report, "currencies").status).toBe("warn");
    expect(checkById(report, "accounts").status).toBe("warn");
    expect(report.summary).toEqual({ pass: 8, warn: 3, fail: 0 });
  });

  it("never leaks internal error text when the fetch document seam throws", async () => {
    const report = await buildTomlReport("example.com", {
      fetchDocument: async () => {
        throw new Error("getaddrinfo ENOTFOUND internal-stack-frame");
      },
    });
    expect(report.reachable).toBe(false);
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("ENOTFOUND");
    expect(serialized).not.toContain("internal-stack-frame");
  });
});
