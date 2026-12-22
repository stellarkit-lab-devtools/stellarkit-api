"use strict";

const request = require("supertest");
const cacheService = require("../src/services/cache");

let app;
let server;

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeTx({ feeAccount, sourceAccount, innerTransaction, feeCharged = "100", ledger = "12345678" } = {}) {
  const tx = {
    source_account: sourceAccount || "GABC1234567890",
    fee_charged: feeCharged,
    ledger_attr: ledger,
    ledger,
    paging_token: `${ledger}-1`,
  };
  if (feeAccount) tx.fee_account = feeAccount;
  if (innerTransaction) tx.inner_transaction = innerTransaction;
  return tx;
}

function makeFeeBumpTx({ feeAccount = "GFEEPAYER1234", sourceAccount = "GSOURCE1234", feeCharged = "200", ledger = "12345678" } = {}) {
  return makeTx({ feeAccount, sourceAccount, innerTransaction: { hash: "abc123" }, feeCharged, ledger });
}

function makeRegularTx({ feeCharged = "100", ledger = "12345678" } = {}) {
  return makeTx({ sourceAccount: "GSOURCE1234", feeCharged, ledger });
}

/** Returns a fluent Horizon builder mock that resolves with `records`. */
function mockBuilder(records) {
  return {
    includeFailed: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    cursor: jest.fn().mockReturnThis(),
    call: jest.fn().mockResolvedValue({ records }),
  };
}

function mockLedgers(ledgerSeq = "12345678") {
  server.ledgers.mockReturnValue(
    mockBuilder([{ sequence: ledgerSeq, closed_at: "2024-01-01T00:00:00Z" }])
  );
}

// ── Setup ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.resetModules();
  jest.doMock("../src/config/stellar", () => {
    const original = jest.requireActual("../src/config/stellar");
    return {
      ...original,
      server: {
        ledgers: jest.fn(),
        transactions: jest.fn(),
      },
    };
  });
  ({ server } = require("../src/config/stellar"));
  app = require("../src/index");
  cacheService.flush();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("GET /network/fee-bump-stats", () => {
  // ── Response shape ────────────────────────────────────────────────────────

  it("returns 200 with correct top-level shape", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(
      mockBuilder([makeFeeBumpTx(), makeRegularTx()])
    );

    const res = await request(app).get("/network/fee-bump-stats");
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    const d = res.body.data;
    expect(d).toHaveProperty("sampledTransactions");
    expect(d).toHaveProperty("feeBumpCount");
    expect(d).toHaveProperty("feeBumpSharePercent");
    expect(d).toHaveProperty("topFeePayers");
    expect(d).toHaveProperty("avgFeeBumpFeeStroops");
    expect(d).toHaveProperty("avgRegularFeeStroops");
  });

  it("contains no snake_case field names", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(mockBuilder([makeFeeBumpTx()]));

    const res = await request(app).get("/network/fee-bump-stats");
    function collectKeys(value, keys = new Set()) {
      if (Array.isArray(value)) { value.forEach((i) => collectKeys(i, keys)); return keys; }
      if (value && typeof value === "object") {
        for (const [k, v] of Object.entries(value)) { keys.add(k); collectKeys(v, keys); }
      }
      return keys;
    }
    const keys = [...collectKeys(res.body.data)];
    for (const key of keys) expect(key).not.toMatch(/_/);
  });

  // ── Share and average maths ───────────────────────────────────────────────

  it("computes feeBumpSharePercent correctly", async () => {
    mockLedgers();
    // 2 fee bumps out of 4 → 50%
    server.transactions.mockReturnValue(
      mockBuilder([
        makeFeeBumpTx({ feeCharged: "200" }),
        makeFeeBumpTx({ feeCharged: "400" }),
        makeRegularTx({ feeCharged: "100" }),
        makeRegularTx({ feeCharged: "100" }),
      ])
    );

    const res = await request(app).get("/network/fee-bump-stats");
    expect(res.body.data.feeBumpSharePercent).toBe(50);
    expect(res.body.data.feeBumpCount).toBe(2);
    expect(res.body.data.sampledTransactions).toBe(4);
  });

  it("computes avgFeeBumpFeeStroops correctly", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(
      mockBuilder([
        makeFeeBumpTx({ feeCharged: "200" }),
        makeFeeBumpTx({ feeCharged: "400" }),
        makeRegularTx({ feeCharged: "100" }),
      ])
    );

    const res = await request(app).get("/network/fee-bump-stats");
    // avg fee bump = (200 + 400) / 2 = 300
    expect(res.body.data.avgFeeBumpFeeStroops).toBe(300);
  });

  it("computes avgRegularFeeStroops correctly", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(
      mockBuilder([
        makeFeeBumpTx({ feeCharged: "500" }),
        makeRegularTx({ feeCharged: "100" }),
        makeRegularTx({ feeCharged: "300" }),
      ])
    );

    const res = await request(app).get("/network/fee-bump-stats");
    // avg regular = (100 + 300) / 2 = 200
    expect(res.body.data.avgRegularFeeStroops).toBe(200);
  });

  it("feeBumpSharePercent has two decimal places precision", async () => {
    mockLedgers();
    // 1 out of 3 → 33.33%
    server.transactions.mockReturnValue(
      mockBuilder([
        makeFeeBumpTx(),
        makeRegularTx(),
        makeRegularTx(),
      ])
    );

    const res = await request(app).get("/network/fee-bump-stats");
    expect(res.body.data.feeBumpSharePercent).toBe(33.33);
  });

  // ── Top fee payers ────────────────────────────────────────────────────────

  it("topFeePayers lists address and count", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(
      mockBuilder([
        makeFeeBumpTx({ feeAccount: "GPAYER1" }),
        makeFeeBumpTx({ feeAccount: "GPAYER1" }),
        makeFeeBumpTx({ feeAccount: "GPAYER2" }),
      ])
    );

    const res = await request(app).get("/network/fee-bump-stats");
    const { topFeePayers } = res.body.data;
    expect(Array.isArray(topFeePayers)).toBe(true);
    expect(topFeePayers[0]).toHaveProperty("address");
    expect(topFeePayers[0]).toHaveProperty("count");
  });

  it("topFeePayers is sorted by count descending", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(
      mockBuilder([
        makeFeeBumpTx({ feeAccount: "GPAYER_A" }),
        makeFeeBumpTx({ feeAccount: "GPAYER_B" }),
        makeFeeBumpTx({ feeAccount: "GPAYER_B" }),
        makeFeeBumpTx({ feeAccount: "GPAYER_B" }),
      ])
    );

    const res = await request(app).get("/network/fee-bump-stats");
    const { topFeePayers } = res.body.data;
    expect(topFeePayers[0].address).toBe("GPAYER_B");
    expect(topFeePayers[0].count).toBe(3);
    expect(topFeePayers[1].address).toBe("GPAYER_A");
    expect(topFeePayers[1].count).toBe(1);
  });

  it("topFeePayers is capped at 10 entries", async () => {
    mockLedgers();
    // 12 distinct payers
    const txs = Array.from({ length: 12 }, (_, i) =>
      makeFeeBumpTx({ feeAccount: `GPAYER${String(i).padStart(10, "0")}` })
    );
    server.transactions.mockReturnValue(mockBuilder(txs));

    const res = await request(app).get("/network/fee-bump-stats");
    expect(res.body.data.topFeePayers.length).toBeLessThanOrEqual(10);
  });

  // ── Sample with no fee bumps ──────────────────────────────────────────────

  it("returns zeros when no fee-bump transactions exist", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(
      mockBuilder([makeRegularTx(), makeRegularTx(), makeRegularTx()])
    );

    const res = await request(app).get("/network/fee-bump-stats");
    const d = res.body.data;
    expect(d.feeBumpCount).toBe(0);
    expect(d.feeBumpSharePercent).toBe(0);
    expect(d.avgFeeBumpFeeStroops).toBe(0);
    expect(d.topFeePayers).toEqual([]);
  });

  it("returns zeros and 0% share when no transactions exist", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(mockBuilder([]));

    const res = await request(app).get("/network/fee-bump-stats");
    const d = res.body.data;
    expect(d.sampledTransactions).toBe(0);
    expect(d.feeBumpSharePercent).toBe(0);
    expect(d.feeBumpCount).toBe(0);
  });

  // ── Sample cap (meta.partial) ─────────────────────────────────────────────

  it("does not set meta.partial when under the sample cap", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(mockBuilder([makeRegularTx()]));

    const res = await request(app).get("/network/fee-bump-stats");
    expect(res.body.meta).toBeUndefined();
  });

  it("sets meta.partial: true when sample cap is hit", async () => {
    mockLedgers("99999999");
    // Return more than 5000 txs spread across two pages.
    // First call returns 200 records, we keep paging.
    // We simulate hitting the cap by returning txs with a ledger within range
    // across enough pages. For test simplicity, mock returns a full page then empty.
    const bigPage = Array.from({ length: 200 }, (_, i) =>
      makeRegularTx({ ledger: "99999999", feeCharged: "100" })
    );
    // The last record needs a paging_token for cursor
    bigPage.forEach((tx, i) => { tx.paging_token = `99999999-${i}`; });

    let callCount = 0;
    server.transactions.mockImplementation(() => ({
      includeFailed: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      cursor: jest.fn().mockReturnThis(),
      call: jest.fn().mockImplementation(() => {
        callCount++;
        // Return 200 records per page; after enough pages we hit 5000
        if (callCount <= 25) {
          return Promise.resolve({ records: bigPage });
        }
        return Promise.resolve({ records: [] });
      }),
    }));

    const res = await request(app).get("/network/fee-bump-stats");
    expect(res.body.meta).toBeDefined();
    expect(res.body.meta.partial).toBe(true);
  });

  // ── Validation ───────────────────────────────────────────────────────────

  it("returns 400 for ledgers=0", async () => {
    const res = await request(app).get("/network/fee-bump-stats?ledgers=0");
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.type).toBe("ValidationError");
  });

  it("returns 400 for ledgers=101", async () => {
    const res = await request(app).get("/network/fee-bump-stats?ledgers=101");
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("returns 400 for ledgers=abc", async () => {
    const res = await request(app).get("/network/fee-bump-stats?ledgers=abc");
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("accepts ledgers at the max boundary (100)", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(mockBuilder([makeRegularTx()]));

    const res = await request(app).get("/network/fee-bump-stats?ledgers=100");
    expect(res.statusCode).toBe(200);
  });

  // ── Caching ───────────────────────────────────────────────────────────────

  it("returns X-Cache: MISS on first request", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(mockBuilder([makeRegularTx()]));

    const res = await request(app).get("/network/fee-bump-stats");
    expect(res.headers["x-cache"]).toBe("MISS");
  });

  it("returns X-Cache: HIT on second request", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(mockBuilder([makeRegularTx()]));

    await request(app).get("/network/fee-bump-stats");
    const res = await request(app).get("/network/fee-bump-stats");
    expect(res.headers["x-cache"]).toBe("HIT");
  });

  it("bypasses cache when fresh=true", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(mockBuilder([makeRegularTx()]));

    await request(app).get("/network/fee-bump-stats");

    // Update mock to return different data
    server.ledgers.mockReturnValue(mockBuilder([{ sequence: "12345678", closed_at: "2024-01-01T00:00:00Z" }]));
    server.transactions.mockReturnValue(mockBuilder([makeFeeBumpTx(), makeRegularTx()]));

    const res = await request(app).get("/network/fee-bump-stats?fresh=true");
    expect(res.headers["x-cache"]).toBe("MISS");
    expect(res.body.data.feeBumpCount).toBe(1);
  });

  it("caches independently per ledger count", async () => {
    mockLedgers();
    server.transactions.mockReturnValue(mockBuilder([makeRegularTx()]));

    await request(app).get("/network/fee-bump-stats?ledgers=10");
    // Different ledger count should be a cache miss
    const res = await request(app).get("/network/fee-bump-stats?ledgers=20");
    expect(res.headers["x-cache"]).toBe("MISS");
  });

  // ── Horizon error propagation ─────────────────────────────────────────────

  it("propagates Horizon errors to the error handler", async () => {
    mockLedgers();
    server.transactions.mockReturnValue({
      includeFailed: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      cursor: jest.fn().mockReturnThis(),
      call: jest.fn().mockRejectedValue(new Error("Horizon connection refused")),
    });

    const res = await request(app).get("/network/fee-bump-stats");
    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    expect(res.body.success).toBe(false);
  });
});
