"use strict";

/**
 * tests/account.offerPosition.test.js
 *
 * Tests for GET /account/:id/offer-position
 *
 * Acceptance criteria coverage:
 *   1. Best-priced offer  → rank 1, isBestPrice true, zero volume ahead.
 *   2. Mid-book offer     → correct rank and volume ahead of it.
 *   3. Ties              → offers at an identical price share a rank.
 *   4. Empty order book  → null fields plus a reason.
 *   5. No open offers    → empty list.
 *   6. Unknown account   → HTTP 404.
 *
 * The route caches fetched order books per pair for 10 seconds at module
 * level, so each test uses a distinct asset issuer to avoid cross-test
 * cache collisions.
 */

const request = require("supertest");
const { Keypair } = require("@stellar/stellar-sdk");

jest.mock("../src/config/stellar", () => {
  const original = jest.requireActual("../src/config/stellar");
  return {
    ...original,
    server: {
      loadAccount: jest.fn(),
      offers: jest.fn(),
      orderbook: jest.fn(),
    },
  };
});

const app = require("../src/index");
const { server } = require("../src/config/stellar");

const ACCOUNT = Keypair.random().publicKey();
const OTHER_ACCOUNT = Keypair.random().publicKey();

// ── Mock shapers ─────────────────────────────────────────────────────────────

function mockAccountNotFound() {
  server.loadAccount.mockImplementation(async () => {
    const err = new Error("Not Found");
    err.response = { status: 404 };
    throw err;
  });
}

function mockAccountExists() {
  server.loadAccount.mockResolvedValue({ id: ACCOUNT });
}

/** Horizon offer record shape. */
function offerRecord({ id, sellIssuer, priceN, priceD, amount }) {
  return {
    id,
    seller: ACCOUNT,
    selling_asset_type: sellIssuer ? "credit_alphanum4" : "native",
    selling_asset_code: sellIssuer ? "USDC" : undefined,
    selling_asset_issuer: sellIssuer || undefined,
    buying_asset_type: "native",
    buying_asset_code: undefined,
    buying_asset_issuer: undefined,
    price_r: { n: String(priceN), d: String(priceD) },
    price: String(priceN / priceD),
    amount: String(amount),
    last_modified_ledger: 1234,
    paging_token: String(id),
  };
}

function mockOffersPage(records) {
  server.offers.mockReturnValue({
    forAccount: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    call: jest.fn().mockResolvedValue({ records }),
  });
}

/**
 * Order-book mock. Our account's offers SELL the selling asset, so they
 * compete on the ASKS side of orderbook(selling, buying).
 */
function mockOrderBook(asks) {
  server.orderbook.mockReturnValue({
    limit: jest.fn().mockReturnThis(),
    call: jest.fn().mockResolvedValue({
      bids: [],
      asks: (asks || []).map((a) => ({ price: String(a.price), amount: String(a.amount) })),
    }),
  });
}

function mockOrderBookFailure() {
  server.orderbook.mockReturnValue({
    limit: jest.fn().mockReturnThis(),
    call: jest.fn().mockRejectedValue(new Error("upstream error")),
  });
}

describe("GET /account/:id/offer-position", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("ranks a best-priced offer first with zero volume ahead", async () => {
    const issuer = Keypair.random().publicKey(); // unique pair per test
    mockAccountExists();
    mockOffersPage([
      // Our offer sells USDC for XLM at price 1.0.
      offerRecord({ id: "1", sellIssuer: issuer, priceN: 100, priceD: 100, amount: 5 }),
    ]);
    // Competing asks: our own level at 1.0 plus a worse level at 1.1.
    // Horizon's order book includes the account's own ask, so the best price
    // matches the offer and priceVsBestPercent is exactly zero.
    mockOrderBook([
      { price: "1.0", amount: 5 },
      { price: "1.1", amount: 40 },
    ]);

    const res = await request(app).get(`/account/${ACCOUNT}/offer-position`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.total).toBe(1);

    const item = res.body.data.items[0];
    expect(item.rank).toBe(1);
    expect(item.volumeAhead).toBe("0.0000000");
    expect(item.isBestPrice).toBe(true);
    expect(item.priceVsBestPercent).toBe("0.0000");
    expect(item.price).toBe("1.0000000");
    expect(item.amount).toBe("5.0000000");
    expect(item.reason).toBeUndefined();
  });

  it("computes rank and volume ahead for a mid-book offer", async () => {
    const issuer = Keypair.random().publicKey();
    mockAccountExists();
    mockOffersPage([
      // Our offer sells USDC at 1.2.
      offerRecord({ id: "2", sellIssuer: issuer, priceN: 120, priceD: 100, amount: 7 }),
    ]);
    // Asks: our own level at 1.2, strictly better levels at 1.0 (10 units) and
    // 1.1 (20 units), and a worse level at 1.5 that must not count.
    mockOrderBook([
      { price: "1.0", amount: 10 },
      { price: "1.1", amount: 20 },
      { price: "1.2", amount: 7 },
      { price: "1.5", amount: 99 },
    ]);

    const res = await request(app).get(`/account/${ACCOUNT}/offer-position`);

    expect(res.status).toBe(200);
    const item = res.body.data.items[0];
    expect(item.rank).toBe(3); // two strictly-better price levels ahead
    expect(item.volumeAhead).toBe("30.0000000"); // 10 + 20 at better prices
    expect(item.isBestPrice).toBe(false);
    expect(item.priceVsBestPercent).toBe("20.0000"); // (1.2 - 1.0) / 1.0 × 100
  });

  it("gives offers at an identical price the same rank and shared volume ahead", async () => {
    const issuer = Keypair.random().publicKey();
    mockAccountExists();
    mockOffersPage([
      offerRecord({ id: "3", sellIssuer: issuer, priceN: 100, priceD: 100, amount: 3 }),
      offerRecord({ id: "4", sellIssuer: issuer, priceN: 200, priceD: 200, amount: 4 }),
    ]);
    // The book contains our own two levels at 1.0 plus one strictly better
    // level at 0.9 — both tied offers sit at rank 2 with 12 units ahead.
    mockOrderBook([
      { price: "0.9", amount: 12 },
      { price: "1.0", amount: 3 },
      { price: "1.0", amount: 4 },
    ]);

    const res = await request(app).get(`/account/${ACCOUNT}/offer-position`);

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(2);
    const [first, second] = res.body.data.items;
    expect(first.rank).toBe(second.rank); // identical prices share rank 2
    expect(first.rank).toBe(2);
    expect(first.volumeAhead).toBe("12.0000000");
    expect(second.volumeAhead).toBe("12.0000000");
  });

  it("returns null fields and a reason when the pair has no order book", async () => {
    const issuer = Keypair.random().publicKey();
    mockAccountExists();
    mockOffersPage([
      offerRecord({ id: "5", sellIssuer: issuer, priceN: 100, priceD: 100, amount: 1 }),
    ]);
    mockOrderBookFailure();

    const res = await request(app).get(`/account/${ACCOUNT}/offer-position`);

    expect(res.status).toBe(200);
    const item = res.body.data.items[0];
    expect(item.rank).toBe(null);
    expect(item.volumeAhead).toBe(null);
    expect(item.priceVsBestPercent).toBe(null);
    expect(item.isBestPrice).toBe(null);
    expect(item.reason).toBe("order_book_unavailable");
    // Base fields are still present.
    expect(item.offerId).toBe("5");
    expect(item.price).toBe("1.0000000");
  });

  it("returns an empty list when the account has no open offers", async () => {
    mockAccountExists();
    mockOffersPage([]);
    mockOrderBook([]);

    const res = await request(app).get(`/account/${ACCOUNT}/offer-position`);

    expect(res.status).toBe(200);
    expect(res.body.data.items).toEqual([]);
    expect(res.body.data.total).toBe(0);
    expect(server.orderbook).not.toHaveBeenCalled();
  });

  it("returns HTTP 404 for an unknown account", async () => {
    mockAccountNotFound();

    const res = await request(app).get(`/account/${OTHER_ACCOUNT}/offer-position`);

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.type).toBe("AccountNotFound");
    expect(server.offers).not.toHaveBeenCalled();
  });

  it("rejects limit values outside 1–50", async () => {
    mockAccountExists();

    const res = await request(app).get(`/account/${ACCOUNT}/offer-position?limit=51`);

    expect(res.status).toBe(400);
  });

  it("rejects an invalid account id", async () => {
    const res = await request(app).get("/account/not-an-account/offer-position");
    expect(res.status).toBe(400);
  });
});
