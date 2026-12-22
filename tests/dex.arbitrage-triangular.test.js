"use strict";

const request = require("supertest");
const cacheService = require("../src/services/cache");

const ISSUER_A = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const ISSUER_B = "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA";
const A = `AAA:${ISSUER_A}`;
const B = `BBB:${ISSUER_B}`;

let app;
let server;

function trade(baseAssetType, baseCode, baseIssuer, counterAssetType, counterCode, counterIssuer, baseAmount) {
  return {
    ledger_close_time: new Date().toISOString(),
    base_asset_type: baseAssetType,
    base_asset_code: baseCode,
    base_asset_issuer: baseIssuer,
    counter_asset_type: counterAssetType,
    counter_asset_code: counterCode,
    counter_asset_issuer: counterIssuer,
    base_amount: baseAmount,
    counter_amount: "1000",
  };
}

function mockTrades() {
  return {
    order: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    call: jest.fn().mockResolvedValue({
      records: [
        trade("native", undefined, undefined, "credit_alphanum4", "AAA", ISSUER_A, "5000"),
        trade("native", undefined, undefined, "credit_alphanum4", "BBB", ISSUER_B, "2000"),
      ],
    }),
  };
}

function orderbookReply(asks, bids = []) {
  return {
    limit: jest.fn().mockReturnThis(),
    call: jest.fn().mockResolvedValue({ asks, bids }),
  };
}

function ask(price, amount) {
  return { price: String(price), amount: String(amount) };
}

function label(asset) {
  return asset.isNative() ? "XLM:native" : `${asset.getCode()}:${asset.getIssuer()}`;
}

beforeEach(() => {
  jest.resetModules();
  jest.doMock("../src/config/stellar", () => {
    const original = jest.requireActual("../src/config/stellar");
    return {
      ...original,
      server: {
        trades: jest.fn(),
        orderbook: jest.fn(),
      },
    };
  });
  ({ server } = require("../src/config/stellar"));
  app = require("../src/index");
  server.trades.mockImplementation(mockTrades);
  cacheService.flush();
});

describe("GET /dex/arbitrage/triangular", () => {
  it("returns a profitable three-leg cycle marked informational", async () => {
    server.orderbook.mockImplementation((selling, buying) => {
      const pair = `${label(selling)}>${label(buying)}`;
      if (pair === `XLM:native>${A}`) return orderbookReply([ask("1.0000000", "2000")]);
      if (pair === `${A}>${B}`) return orderbookReply([ask("1.0000000", "2000")]);
      if (pair === `${B}>XLM:native`) return orderbookReply([ask("1.0200000", "2000")]);
      return orderbookReply([]);
    });

    const res = await request(app).get("/dex/arbitrage/triangular?base=XLM");

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.informational).toBe(true);
    expect(res.body.data.note).toMatch(/fees/i);
    expect(res.body.data.note).toMatch(/latency/i);
    expect(res.body.data.note).toMatch(/competition/i);
    expect(res.body.data.total).toBe(res.body.data.cycles.length);
    expect(res.body.data.cycles).toHaveLength(1);

    const cycle = res.body.data.cycles[0];
    expect(cycle.legs).toHaveLength(3);
    expect(cycle.legs).toEqual([
      { sell: "XLM:native", buy: A, price: "1.0000000" },
      { sell: A, buy: B, price: "1.0000000" },
      { sell: B, buy: "XLM:native", price: "1.0200000" },
    ]);
    expect(cycle.profitPercent).toBe("2.0000000");
    expect(cycle.maxSize).toBe("2000.0000000");
    expect(cycle.confidence).toBe("high");
  });

  it("returns no cycles when books have no asks", async () => {
    server.orderbook.mockImplementation(() => orderbookReply([]));

    const res = await request(app).get("/dex/arbitrage/triangular?base=XLM");

    expect(res.statusCode).toBe(200);
    expect(res.body.data.cycles).toEqual([]);
    expect(res.body.data.total).toBe(0);
  });

  it("filters cycles below minProfit", async () => {
    server.orderbook.mockImplementation((selling, buying) => {
      const pair = `${label(selling)}>${label(buying)}`;
      if (pair === `XLM:native>${A}`) return orderbookReply([ask("1.0000000", "500")]);
      if (pair === `${A}>${B}`) return orderbookReply([ask("1.0000000", "500")]);
      if (pair === `${B}>XLM:native`) return orderbookReply([ask("1.0200000", "500")]);
      return orderbookReply([]);
    });

    const above = await request(app).get("/dex/arbitrage/triangular?base=XLM&minProfit=1");
    expect(above.body.data.cycles).toHaveLength(1);

    cacheService.flush();
    const below = await request(app).get("/dex/arbitrage/triangular?base=XLM&minProfit=5");
    expect(below.body.data.cycles).toEqual([]);
  });

  it("caps maxSize by top-of-book depth on every leg", async () => {
    server.orderbook.mockImplementation((selling, buying) => {
      const pair = `${label(selling)}>${label(buying)}`;
      if (pair === `XLM:native>${A}`) return orderbookReply([ask("1.0000000", "1000")]);
      if (pair === `${A}>${B}`) return orderbookReply([ask("1.0000000", "250")]);
      if (pair === `${B}>XLM:native`) return orderbookReply([ask("1.0200000", "3000")]);
      return orderbookReply([]);
    });

    const res = await request(app).get("/dex/arbitrage/triangular?base=XLM");

    expect(res.body.data.cycles[0].maxSize).toBe("250.0000000");
  });

  it("assigns low confidence to thin books", async () => {
    server.orderbook.mockImplementation((selling, buying) => {
      const pair = `${label(selling)}>${label(buying)}`;
      if (pair === `XLM:native>${A}`) return orderbookReply([ask("1.0000000", "10")]);
      if (pair === `${A}>${B}`) return orderbookReply([ask("1.0000000", "10")]);
      if (pair === `${B}>XLM:native`) return orderbookReply([ask("1.0200000", "10")]);
      return orderbookReply([]);
    });

    const res = await request(app).get("/dex/arbitrage/triangular?base=XLM");

    expect(res.body.data.cycles[0].confidence).toBe("low");
    expect(res.body.data.cycles[0].maxSize).toBe("10.0000000");
  });

  it("bounds order book concurrency and caches books for 5 seconds", async () => {
    let active = 0;
    let peak = 0;
    server.orderbook.mockImplementation((selling, buying) => {
      const pair = `${label(selling)}>${label(buying)}`;
      return {
        limit: jest.fn().mockReturnThis(),
        call: jest.fn(() => {
          active += 1;
          peak = Math.max(peak, active);
          return new Promise((resolve) => {
            setTimeout(() => {
              active -= 1;
              resolve(
                pair === `XLM:native>${A}` || pair === `${A}>${B}` || pair === `${B}>XLM:native`
                  ? { asks: [ask("1.0000000", "2000")], bids: [] }
                  : { asks: [], bids: [] },
              );
            }, 2);
          });
        }),
      };
    });

    const first = await request(app).get("/dex/arbitrage/triangular?base=XLM&assets=4");
    expect(first.statusCode).toBe(200);
    expect(peak).toBeLessThanOrEqual(5);
    const callsAfterFirst = server.orderbook.mock.calls.length;

    const second = await request(app).get("/dex/arbitrage/triangular?base=XLM&assets=4");
    expect(second.statusCode).toBe(200);
    expect(server.orderbook.mock.calls.length).toBe(callsAfterFirst);
    expect(server.trades).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid bases, assets and minProfit with 400", async () => {
    for (const query of [
      "base=BOGUS",
      "base=USDC",
      `base=USDC:INVALID_ISSUER`,
      "base=XLM&assets=0",
      "base=XLM&assets=21",
      "base=XLM&assets=abc",
      "base=XLM&minProfit=-1",
      "base=XLM&minProfit=abc",
    ]) {
      const res = await request(app).get(`/dex/arbitrage/triangular?${query}`);
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    }
    expect(server.orderbook).not.toHaveBeenCalled();
  });
});
