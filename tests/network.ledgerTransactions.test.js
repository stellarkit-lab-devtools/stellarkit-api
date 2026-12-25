const mockServer = { transactions: jest.fn(), ledgers: jest.fn() };
jest.mock("../src/config/stellar", () => ({
  ...jest.requireActual("../src/config/stellar"),
  server: mockServer,
}));

const request = require("supertest");
const app = require("../src/index");
const cacheService = require("../src/services/cache");

const HORIZON_404 = { response: { status: 404, data: { title: "Resource Missing", status: 404 } } };
const URL = "/network/ledgers/500/transactions";

const tx = (n, extra = {}) => ({
  hash: `hash${n}`,
  source_account: "GSOURCE",
  fee_account: "GFEE",
  operation_count: 2,
  fee_charged: "200",
  successful: true,
  created_at: "2024-03-15T10:30:00Z",
  memo_type: "text",
  memo: `memo ${n}`,
  paging_token: `${n}`,
  ...extra,
});

let query;
let ledgerCall;
beforeEach(() => {
  query = {};
  for (const name of ["forLedger", "includeFailed", "limit", "order", "cursor"]) {
    query[name] = jest.fn(() => query);
  }
  query.call = jest.fn(async () => ({ records: [tx(1), tx(2, { memo_type: "none", memo: undefined })] }));
  ledgerCall = jest.fn(async () => ({ sequence: 500 }));
  mockServer.transactions.mockImplementation(() => query);
  mockServer.ledgers.mockImplementation(() => ({ ledger: () => ({ call: ledgerCall }) }));
});

describe("GET /network/ledgers/:sequence/transactions", () => {
  it("returns a normal page without failed transactions", async () => {
    const res = await request(app).get(URL);

    expect(res.status).toBe(200);
    expect(res.body.data.items[0]).toEqual({
      hash: "hash1",
      sourceAccount: "GSOURCE",
      feeAccount: "GFEE",
      operationCount: 2,
      feeChargedStroops: 200,
      successful: true,
      createdAt: "2024-03-15T10:30:00.000Z",
      memoType: "text",
      memo: "memo 1",
    });
    expect(res.body.data.items[1].memo).toBeNull();
    expect(res.body.meta).toEqual({ count: 2, limit: 20, order: "desc", nextCursor: null, hasMore: false });
    expect(query.forLedger).toHaveBeenCalledWith(500);
    expect(query.includeFailed).toHaveBeenCalledWith(false);
    expect(ledgerCall).not.toHaveBeenCalled();
  });

  it("paginates with limit, order and cursor", async () => {
    const res = await request(app).get(`${URL}?limit=2&order=asc&cursor=99`);

    expect(query.limit).toHaveBeenCalledWith(2);
    expect(query.order).toHaveBeenCalledWith("asc");
    expect(query.cursor).toHaveBeenCalledWith("99");
    expect(res.body.meta).toMatchObject({ nextCursor: "2", hasMore: true });
    expect(res.headers.link).toContain("cursor=2");
  });

  it("includes failed transactions on request and caches them separately", async () => {
    await request(app).get(URL);
    const res = await request(app).get(`${URL}?includeFailed=true`);

    expect(res.headers["x-cache"]).toBe("MISS");
    expect(query.includeFailed).toHaveBeenLastCalledWith(true);
  });

  it.each(["0", "-1", "1.5", "abc", "1e3"])("rejects the sequence %s", async (sequence) => {
    const res = await request(app).get(`/network/ledgers/${sequence}/transactions`);
    expect([res.status, res.body.error.type]).toEqual([400, "ValidationError"]);
    expect(mockServer.transactions).not.toHaveBeenCalled();
  });

  it("returns 404 for a future ledger and does not cache it", async () => {
    query.call.mockImplementation(async () => ({ records: [] }));
    ledgerCall.mockImplementation(async () => { throw HORIZON_404; });
    const res = await request(app).get(URL);
    expect([res.status, res.body.error.type]).toEqual([404, "LedgerNotFound"]);

    ledgerCall.mockImplementation(async () => ({ sequence: 500 }));
    expect((await request(app).get(URL)).status).toBe(200);
  });

  it("returns 404 when Horizon rejects the ledger, or it exceeds Horizon's range", async () => {
    query.call.mockImplementation(async () => { throw HORIZON_404; });
    expect((await request(app).get(URL)).body.error.type).toBe("LedgerNotFound");
    expect((await request(app).get("/network/ledgers/99999999999/transactions")).status).toBe(404);
  });

  it("returns an empty list for a closed ledger with no transactions", async () => {
    query.call.mockImplementation(async () => ({ records: [] }));
    const res = await request(app).get(URL);
    expect(res.status).toBe(200);
    expect(res.body.data.items).toEqual([]);
  });

  it("caches for one hour", async () => {
    const set = jest.spyOn(cacheService, "set");
    const first = await request(app).get(URL);
    const second = await request(app).get(URL);

    expect(set).toHaveBeenCalledWith(expect.stringContaining("ledger-transactions:500"), expect.anything(), 3600);
    expect([first.headers["x-cache"], second.headers["x-cache"]]).toEqual(["MISS", "HIT"]);
    expect(second.body).toEqual(first.body);
    expect(query.call).toHaveBeenCalledTimes(1);
  });
});
