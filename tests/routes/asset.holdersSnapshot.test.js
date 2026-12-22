/**
 * Tests for GET /asset/:code/:issuer/holders/snapshot (issue #1391).
 *
 * Covers:
 *   1. Multi-page NDJSON export — every holder streamed, issuer excluded,
 *      balances as seven-decimal strings, isAuthorized surfaced, never cached.
 *   2. CSV export — header row, escaping per RFC 4180 and formula
 *      neutralisation for leading =, +, - and @.
 *   3. ?minBalance= filtering.
 *   4. Truncation at SNAPSHOT_MAX_ROWS for both formats, with the NDJSON
 *      {"_meta":…} tail line and the CSV X-Next-Cursor header.
 *   5. Upstream fetching stops when the client disconnects.
 *   6. SNAPSHOT_MAX_CONCURRENT_PER_IP caps concurrent exports per IP.
 *
 * The Horizon account queries are mocked so no real network calls are made.
 */

const request = require("supertest");

const ASSET_CODE = "USDC";
const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

const mockAccountsCall = jest.fn();
const capturedCursors = [];

jest.mock("../../src/config/stellar", () => {
  function makeChain() {
    const chain = {};
    chain.forAsset = jest.fn().mockReturnValue(chain);
    chain.limit = jest.fn().mockReturnValue(chain);
    chain.order = jest.fn().mockReturnValue(chain);
    chain.cursor = jest.fn((cursor) => {
      capturedCursors.push(cursor);
      return chain;
    });
    chain.call = mockAccountsCall;
    return chain;
  }
  return {
    server: {
      accounts: jest.fn(() => makeChain()),
    },
    horizonUrl: "https://horizon-testnet.stellar.org",
    NETWORK: "testnet",
    NETWORKS: {
      testnet: "https://horizon-testnet.stellar.org",
      mainnet: "https://horizon.stellar.org",
    },
  };
});

const app = require("../../src/index");
const cacheService = require("../../src/services/cache");

const SNAPSHOT_PATH = `/asset/${ASSET_CODE}/${ISSUER}/holders/snapshot`;

/** Builds a Horizon account record holding the target asset. */
function holderRecord(address, balance, authorized = true) {
  return {
    id: address,
    paging_token: `pt-${address}`,
    balances: [
      {
        asset_code: ASSET_CODE,
        asset_issuer: ISSUER,
        balance,
        is_authorized: authorized,
      },
    ],
  };
}

function holderPage(records) {
  return { records };
}

/** A full 200-record page (triggers the next upstream fetch). */
function fullHolderPage(seed = 0) {
  const records = Array.from({ length: 200 }, (_, index) =>
    holderRecord(`HOLDER-${seed}-${String(index).padStart(4, "0")}`, "1.0000000")
  );
  return holderPage(records);
}

function lastCursorOf(page) {
  const records = page.records;
  return records[records.length - 1].paging_token;
}

function ndjsonLines(body) {
  return String(body).split("\n").filter((line) => line !== "");
}

describe("GET /asset/:code/:issuer/holders/snapshot", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cacheService.flush();
    capturedCursors.length = 0;
    delete process.env.SNAPSHOT_MAX_ROWS;
    delete process.env.SNAPSHOT_MAX_CONCURRENT_PER_IP;
  });

  afterEach(() => {
    delete process.env.SNAPSHOT_MAX_ROWS;
    delete process.env.SNAPSHOT_MAX_CONCURRENT_PER_IP;
  });

  it("streams every holder across multiple pages as NDJSON, excluding the issuer", async () => {
    const page1 = fullHolderPage(1);
    page1.records[0] = holderRecord(ISSUER, "999999.0000000");
    page1.records[1] = holderRecord("HOLDER-A", "12.5000000", true);
    page1.records[2] = holderRecord("HOLDER-B", "0.0000001", false);
    const page2 = holderPage([
      holderRecord("HOLDER-C", "7.0000000", true),
      holderRecord("HOLDER-D", "0.0000000", false),
    ]);

    mockAccountsCall
      .mockResolvedValueOnce(page1)
      .mockResolvedValueOnce(page2);

    const res = await request(app).get(SNAPSHOT_PATH);

    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/x-ndjson; charset=utf-8/);
    expect(res.headers["cache-control"]).toContain("no-store");
    expect(res.headers["content-disposition"]).toBe('attachment; filename="holders-USDC.ndjson"');
    expect(res.headers["x-next-cursor"]).toBeUndefined();

    const lines = ndjsonLines(res.text);
    // 199 remaining holders from page 1 (issuer dropped) + 2 from page 2.
    expect(lines).toHaveLength(201);

    const rows = lines.map((line) => JSON.parse(line));
    expect(rows.some((row) => row.address === ISSUER)).toBe(false);
    expect(rows).toContainEqual(
      expect.objectContaining({ address: "HOLDER-A", balance: "12.5000000", isAuthorized: true })
    );
    expect(rows).toContainEqual(
      expect.objectContaining({ address: "HOLDER-B", balance: "0.0000001", isAuthorized: false })
    );
    expect(rows).toContainEqual(
      expect.objectContaining({ address: "HOLDER-C", balance: "7.0000000", isAuthorized: true })
    );
    for (const row of rows) {
      expect(row.balance).toMatch(/^\d+\.\d{7}$/);
      expect(typeof row.isAuthorized).toBe("boolean");
    }

    // Two pages fetched lazily, one after the other, with the paging cursor.
    expect(mockAccountsCall).toHaveBeenCalledTimes(2);
    expect(capturedCursors).toEqual([lastCursorOf(page1)]);
  });

  it("exports CSV with a header row, RFC 4180 quoting and formula neutralisation", async () => {
    const page = holderPage([
      holderRecord(ISSUER, "999999.0000000"),
      holderRecord("G,WITH,COMMAS", "3.0000000"),
      holderRecord('=SUM(1,2)', "4.0000000"),
      holderRecord("+cmd", "5.0000000"),
      holderRecord("-1", "6.0000000"),
      holderRecord("@import", "7.0000000"),
      holderRecord('Q"uoted', "8.0000000"),
    ]);
    mockAccountsCall.mockResolvedValueOnce(page);

    const res = await request(app).get(`${SNAPSHOT_PATH}?format=csv`);

    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^text\/csv; charset=utf-8/);
    expect(res.headers["content-disposition"]).toBe('attachment; filename="holders-USDC.csv"');
    expect(res.headers["x-next-cursor"]).toBeUndefined();

    const lines = res.text.trim().split("\r\n");
    expect(lines[0]).toBe("address,balance,isAuthorized");
    expect(lines).toHaveLength(7); // header + 6 exported holders
    expect(res.text).toContain('"G,WITH,COMMAS"');
    expect(res.text).toContain("'=SUM(1,2)");
    expect(res.text).toContain("'+cmd");
    expect(res.text).toContain("'-1");
    expect(res.text).toContain("'@import");
    expect(res.text).toContain('"Q""uoted"');
    expect(res.text).toContain("3.0000000,true");
    expect(res.text).not.toContain(ISSUER);
  });

  it("applies ?minBalance=", async () => {
    const page = holderPage([
      holderRecord("HOLDER-SMALL", "4.0000000"),
      holderRecord("HOLDER-BIG", "12.5000000"),
      holderRecord("HOLDER-EDGE", "10.0000000"),
    ]);
    mockAccountsCall.mockResolvedValueOnce(page);

    const res = await request(app).get(`${SNAPSHOT_PATH}?minBalance=10`);

    expect(res.statusCode).toBe(200);
    const rows = ndjsonLines(res.text).map((line) => JSON.parse(line));
    expect(rows.map((row) => row.address)).toEqual(["HOLDER-BIG", "HOLDER-EDGE"]);
  });

  it("rejects an unknown format and an invalid minBalance with a JSON 400", async () => {
    const badFormat = await request(app).get(`${SNAPSHOT_PATH}?format=xlsx`);
    expect(badFormat.statusCode).toBe(400);
    expect(badFormat.headers["content-type"]).toMatch(/application\/json/);
    expect(badFormat.body.success).toBe(false);
    expect(badFormat.body.error.field).toBe("format");

    const badMin = await request(app).get(`${SNAPSHOT_PATH}?minBalance=-5`);
    expect(badMin.statusCode).toBe(400);
    expect(badMin.body.success).toBe(false);
    expect(badMin.body.error.field).toBe("minBalance");

    expect(mockAccountsCall).not.toHaveBeenCalled();
  });

  it("truncates NDJSON at SNAPSHOT_MAX_ROWS and closes with a _meta line", async () => {
    process.env.SNAPSHOT_MAX_ROWS = "3";
    const page1 = fullHolderPage(2);

    mockAccountsCall.mockResolvedValueOnce(page1);

    const res = await request(app).get(SNAPSHOT_PATH);

    expect(res.statusCode).toBe(200);
    const lines = ndjsonLines(res.text);
    expect(lines).toHaveLength(4); // 3 rows + 1 _meta line

    const rows = lines.slice(0, 3).map((line) => JSON.parse(line));
    expect(rows.every((row) => row.address.startsWith("HOLDER-"))).toBe(true);

    const meta = JSON.parse(lines[3]);
    expect(meta._meta).toMatchObject({
      truncated: true,
      nextCursor: lastCursorOf(page1),
      rowsExported: 3,
      maxRows: 3,
    });

    // The cap stops upstream fetching before the next page.
    expect(mockAccountsCall).toHaveBeenCalledTimes(1);
    expect(capturedCursors).toEqual([]);
  });

  it("truncates CSV at SNAPSHOT_MAX_ROWS and reports the cursor in X-Next-Cursor", async () => {
    process.env.SNAPSHOT_MAX_ROWS = "2";
    const page1 = fullHolderPage(3);

    mockAccountsCall.mockResolvedValueOnce(page1);

    const res = await request(app).get(`${SNAPSHOT_PATH}?format=csv`);

    expect(res.statusCode).toBe(200);
    expect(res.headers["x-next-cursor"]).toBe(lastCursorOf(page1));

    const lines = res.text.trim().split("\r\n");
    expect(lines).toHaveLength(3); // header + 2 rows
    expect(lines[0]).toBe("address,balance,isAuthorized");
    expect(mockAccountsCall).toHaveBeenCalledTimes(1);
  });

  it("stops fetching upstream pages when the client disconnects", async () => {
    const page1 = fullHolderPage(4);
    const deferred = new Promise((resolve) => {
      setTimeout(() => resolve(page1), 120);
    });
    mockAccountsCall
      .mockImplementationOnce(() => deferred)
      .mockResolvedValueOnce(fullHolderPage(5))
      .mockResolvedValueOnce(holderPage([]));

    const test = request(app).get(SNAPSHOT_PATH);
    // Abort before the first upstream page resolves.
    test.abort();
    await test.catch(() => {});

    await new Promise((resolve) => setTimeout(resolve, 400));

    // Upstream fetching stopped at (or before) the first in-flight page and
    // never walked on to the remaining pages.
    expect(mockAccountsCall.mock.calls.length).toBeLessThanOrEqual(1);
    expect(capturedCursors).toEqual([]);
  });

  it("caps concurrent exports per client IP and releases the slot afterwards", async () => {
    let resolveFirstPage;
    const firstPage = new Promise((resolve) => {
      resolveFirstPage = resolve;
    });
    mockAccountsCall.mockImplementationOnce(() => firstPage);
    mockAccountsCall.mockResolvedValueOnce(holderPage([holderRecord("HOLDER-AFTER", "1.0000000")]));

    const first = request(app).get(SNAPSHOT_PATH);
    // Give the first request time to acquire its concurrency slot.
    await new Promise((resolve) => setTimeout(resolve, 100));

    const rejected = await request(app).get(SNAPSHOT_PATH);
    expect(rejected.statusCode).toBe(429);
    expect(rejected.headers["retry-after"]).toBe("1");
    expect(rejected.body.success).toBe(false);
    expect(rejected.body.error.type).toBe("SnapshotConcurrencyLimit");

    // Completing the first export frees the slot…
    resolveFirstPage(holderPage([]));
    const firstRes = await first;
    expect(firstRes.statusCode).toBe(200);
    expect(ndjsonLines(firstRes.text)).toHaveLength(0);

    // …so a third request is served normally.
    const third = await request(app).get(SNAPSHOT_PATH);
    expect(third.statusCode).toBe(200);
    expect(ndjsonLines(third.text).map((line) => JSON.parse(line).address)).toEqual(["HOLDER-AFTER"]);
  });
});
