const request = require("supertest");
const app = require("../src/index");
const { server } = require("../src/config/stellar");
const cacheService = require("../src/services/cache");

// Mock Horizon server
jest.mock("../src/config/stellar", () => {
  const originalModule = jest.requireActual("../src/config/stellar");
  return {
    ...originalModule,
    server: {
      liquidityPools: jest.fn(),
      trades: jest.fn(),
    },
  };
});

describe("Liquidity Pool Trades API", () => {
  const poolId = "67339253ccd0390f4886b5952d7f8d68f70f61280d908e234190c609c95b6026";
  const issuerA = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
  const issuerC = issuerA;

  beforeEach(() => {
    jest.clearAllMocks();
    cacheService.flush();
  });

  function mockTradeQuery(records) {
    const query = {
      forLiquidityPool: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      cursor: jest.fn().mockReturnThis(),
      call: jest.fn().mockResolvedValue({ records }),
    };
    server.trades.mockReturnValue(query);
    return query;
  }

  describe("GET /liquidity-pools/:id/trades — response shape", () => {
    it("returns { success: true, data: { trades, total, limit, cursor } }", async () => {
      mockTradeQuery([
        {
          id: "trade-1",
          paging_token: "pt-1",
          base_asset_type: "native",
          base_amount: "10",
          counter_asset_type: "credit_alphanum4",
          counter_asset_code: "USDC",
          counter_asset_issuer: issuerA,
          counter_amount: "20.5",
          price_r: { n: 1, d: 8 },
          ledger_close_time: "2026-01-01T00:00:00Z",
        },
      ]);

      const res = await request(app).get(`/liquidity-pools/${poolId}/trades`);
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty("trades");
      expect(res.body.data).toHaveProperty("total");
      expect(res.body.data).toHaveProperty("limit");
      expect(res.body.data).toHaveProperty("cursor");
      expect(Array.isArray(res.body.data.trades)).toBe(true);
      // no 'items' key in the response
      expect(res.body.data).not.toHaveProperty("items");
    });

    it("each trade has tradeId, ledgerCloseTime, baseAsset, counterAsset, baseAmount, counterAmount, price", async () => {
      mockTradeQuery([
        {
          id: "trade-1",
          paging_token: "pt-1",
          ledger_close_time: "2026-01-01T00:00:00Z",
          base_asset_type: "native",
          base_amount: "10",
          counter_asset_type: "credit_alphanum4",
          counter_asset_code: "USDC",
          counter_asset_issuer: issuerA,
          counter_amount: "20.5",
          price_r: { n: 1, d: 8 },
        },
      ]);

      const res = await request(app).get(`/liquidity-pools/${poolId}/trades`);
      expect(res.statusCode).toBe(200);
      const trade = res.body.data.trades[0];

      expect(trade).toHaveProperty("tradeId", "trade-1");
      expect(trade).toHaveProperty("ledgerCloseTime");
      expect(trade).toHaveProperty("baseAsset");
      expect(trade).toHaveProperty("counterAsset");
      expect(trade).toHaveProperty("baseAmount");
      expect(trade).toHaveProperty("counterAmount");
      expect(trade).toHaveProperty("price");
    });

    it("does not expose raw Horizon snake_case fields", async () => {
      mockTradeQuery([
        {
          id: "trade-1",
          paging_token: "pt-1",
          ledger_close_time: "2026-01-01T00:00:00Z",
          base_is_seller: true,
          base_asset_type: "native",
          base_amount: "10",
          counter_asset_type: "credit_alphanum4",
          counter_asset_code: "USDC",
          counter_asset_issuer: issuerA,
          counter_amount: "20.5",
          price_r: { n: 1, d: 8 },
          offer_id: "0",
        },
      ]);

      const res = await request(app).get(`/liquidity-pools/${poolId}/trades`);
      const trade = res.body.data.trades[0];

      expect(trade).not.toHaveProperty("paging_token");
      expect(trade).not.toHaveProperty("base_asset_type");
      expect(trade).not.toHaveProperty("counter_asset_type");
      expect(trade).not.toHaveProperty("base_is_seller");
      expect(trade).not.toHaveProperty("offer_id");
      expect(trade).not.toHaveProperty("priceNumerator");
      expect(trade).not.toHaveProperty("priceDenominator");
      // no 'id' field — only tradeId
      expect(trade).not.toHaveProperty("id");
    });

    it("formats amounts as 7-decimal strings", async () => {
      mockTradeQuery([
        {
          id: "trade-1",
          paging_token: "pt-1",
          base_asset_type: "native",
          base_amount: "10",
          counter_asset_type: "credit_alphanum4",
          counter_asset_code: "USDC",
          counter_asset_issuer: issuerA,
          counter_amount: "20.5",
          price_r: { n: 1, d: 8 },
        },
      ]);

      const res = await request(app).get(`/liquidity-pools/${poolId}/trades`);
      const trade = res.body.data.trades[0];

      expect(trade.baseAmount).toBe("10.0000000");
      expect(trade.counterAmount).toBe("20.5000000");
    });

    it("converts price_r to a 7-decimal string", async () => {
      mockTradeQuery([
        {
          id: "trade-1",
          paging_token: "pt-1",
          base_asset_type: "native",
          base_amount: "10",
          counter_asset_type: "credit_alphanum4",
          counter_asset_code: "USDC",
          counter_asset_issuer: issuerA,
          counter_amount: "20.5",
          price_r: { n: 1, d: 8 },
        },
      ]);

      const res = await request(app).get(`/liquidity-pools/${poolId}/trades`);
      const trade = res.body.data.trades[0];

      expect(typeof trade.price).toBe("string");
      expect(trade.price).toBe("0.1250000");
    });

    it("normalizes asset objects to { code, issuer, type }", async () => {
      mockTradeQuery([
        {
          id: "trade-1",
          paging_token: "pt-1",
          base_asset_type: "native",
          base_amount: "10",
          counter_asset_type: "credit_alphanum4",
          counter_asset_code: "USDC",
          counter_asset_issuer: issuerA,
          counter_amount: "20.5",
          price_r: { n: 1, d: 8 },
        },
      ]);

      const res = await request(app).get(`/liquidity-pools/${poolId}/trades`);
      const trade = res.body.data.trades[0];

      expect(Object.keys(trade.baseAsset).sort()).toEqual(["code", "issuer", "type"]);
      expect(trade.baseAsset).toEqual({ code: "XLM", issuer: null, type: "native" });

      expect(Object.keys(trade.counterAsset).sort()).toEqual(["code", "issuer", "type"]);
      expect(trade.counterAsset).toEqual({
        code: "USDC",
        issuer: issuerA,
        type: "credit_alphanum4",
      });
    });

    it("returns total matching number of trades", async () => {
      mockTradeQuery([
        { id: "t1", paging_token: "pt-1", base_amount: "1", counter_amount: "2" },
        { id: "t2", paging_token: "pt-2", base_amount: "3", counter_amount: "4" },
      ]);

      const res = await request(app).get(`/liquidity-pools/${poolId}/trades`);
      expect(res.body.data.total).toBe(2);
    });

    it("returns the paging_token of the last record as cursor", async () => {
      mockTradeQuery([
        { id: "t1", paging_token: "pt-1", base_amount: "1", counter_amount: "2" },
        { id: "t2", paging_token: "pt-99", base_amount: "3", counter_amount: "4" },
      ]);

      const res = await request(app).get(`/liquidity-pools/${poolId}/trades`);
      expect(res.body.data.cursor).toBe("pt-99");
    });

    it("returns cursor null and empty trades array when no records", async () => {
      mockTradeQuery([]);

      const res = await request(app).get(`/liquidity-pools/${poolId}/trades`);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.trades).toEqual([]);
      expect(res.body.data.total).toBe(0);
      expect(res.body.data.cursor).toBeNull();
    });
  });

  describe("GET /liquidity-pools/:id/trades — pool ID validation", () => {
    it("returns 400 for a pool ID that is too short", async () => {
      const res = await request(app).get("/liquidity-pools/tooshort/trades");
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("returns 400 for a pool ID with invalid characters (uppercase hex)", async () => {
      const uppercaseId = "67339253CCD0390F4886B5952D7F8D68F70F61280D908E234190C609C95B6026";
      const res = await request(app).get(`/liquidity-pools/${uppercaseId}/trades`);
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("returns 400 when pool ID is not hex (contains non-hex chars)", async () => {
      const badId = "gggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggg";
      const res = await request(app).get(`/liquidity-pools/${badId}/trades`);
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("does not query Horizon when pool ID format is invalid", async () => {
      const res = await request(app).get("/liquidity-pools/invalid-id/trades");
      expect(res.statusCode).toBe(400);
      expect(server.trades).not.toHaveBeenCalled();
    });

    it("accepts a valid 64-char lowercase hex pool ID and queries Horizon", async () => {
      mockTradeQuery([]);
      const res = await request(app).get(`/liquidity-pools/${poolId}/trades`);
      expect(res.statusCode).toBe(200);
      expect(server.trades).toHaveBeenCalled();
    });
  });

  describe("GET /liquidity-pools/:id/trades — 404 handling", () => {
    it("returns 404 with LiquidityPoolNotFound type when pool does not exist", async () => {
      const error = new Error("Not Found");
      error.response = { status: 404 };
      server.trades.mockReturnValue({
        forLiquidityPool: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        cursor: jest.fn().mockReturnThis(),
        call: jest.fn().mockRejectedValue(error),
      });

      const res = await request(app).get(`/liquidity-pools/${poolId}/trades`);

      expect(res.statusCode).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("LiquidityPoolNotFound");
      expect(res.body.error.message).toMatch(/not found/i);
      expect(res.body.error.suggestion).toBeDefined();
    });
  });

  describe("GET /liquidity-pools/:id/trades — pagination", () => {
    it("caches responses by pool ID and pagination params", async () => {
      const firstQuery = mockTradeQuery([
        {
          id: "trade-1",
          paging_token: "pt-1",
          base_amount: "10.0000000",
          counter_amount: "20.0000000",
        },
      ]);

      const path = `/liquidity-pools/${poolId}/trades?limit=10&order=asc&cursor=pt-0`;
      const res1 = await request(app).get(path);
      expect(res1.statusCode).toBe(200);
      expect(res1.get("X-Cache")).toBe("MISS");
      expect(firstQuery.forLiquidityPool).toHaveBeenCalledWith(poolId);
      expect(firstQuery.limit).toHaveBeenCalledWith(10);
      expect(firstQuery.order).toHaveBeenCalledWith("asc");
      expect(firstQuery.cursor).toHaveBeenCalledWith("pt-0");
      expect(server.trades).toHaveBeenCalledTimes(1);

      const res2 = await request(app).get(path);
      expect(res2.statusCode).toBe(200);
      expect(res2.get("X-Cache")).toBe("HIT");
      expect(server.trades).toHaveBeenCalledTimes(1);

      const secondQuery = mockTradeQuery([]);
      const differentPagination = await request(app).get(
        `/liquidity-pools/${poolId}/trades?limit=20&order=asc&cursor=pt-0`,
      );
      expect(differentPagination.statusCode).toBe(200);
      expect(differentPagination.get("X-Cache")).toBe("MISS");
      expect(secondQuery.limit).toHaveBeenCalledWith(20);
      expect(server.trades).toHaveBeenCalledTimes(2);
    });

    it("supports ?fresh=true cache bypass", async () => {
      mockTradeQuery([{ id: "trade-1", paging_token: "pt-1" }]);

      const basePath = `/liquidity-pools/${poolId}/trades`;
      const res1 = await request(app).get(basePath);
      expect(res1.statusCode).toBe(200);
      expect(res1.get("X-Cache")).toBe("MISS");
      expect(server.trades).toHaveBeenCalledTimes(1);

      mockTradeQuery([{ id: "trade-2", paging_token: "pt-2" }]);
      const res2 = await request(app).get(`${basePath}?fresh=true`);
      expect(res2.statusCode).toBe(200);
      expect(res2.get("X-Cache")).toBe("MISS");
      expect(server.trades).toHaveBeenCalledTimes(2);
    });

    it("returns the limit value in the response", async () => {
      mockTradeQuery([]);
      const res = await request(app).get(`/liquidity-pools/${poolId}/trades?limit=5`);
      expect(res.body.data.limit).toBe(5);
    });
  });

  describe("GET /liquidity-pools/:id/trades — asset filtering", () => {
    it("filters by baseAsset only", async () => {
      mockTradeQuery([
        {
          id: "trade-1",
          paging_token: "pt-1",
          base_asset_type: "native",
          counter_asset_type: "credit_alphanum4",
          counter_asset_code: "USDC",
          counter_asset_issuer: issuerA,
        },
        {
          id: "trade-2",
          paging_token: "pt-2",
          base_asset_type: "credit_alphanum4",
          base_asset_code: "BTC",
          base_asset_issuer: issuerA,
          counter_asset_type: "native",
        },
      ]);

      const res = await request(app).get(
        `/liquidity-pools/${poolId}/trades?baseAsset=BTC:${issuerA}`,
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.data.trades).toHaveLength(1);
      expect(res.body.data.trades[0].tradeId).toBe("trade-2");
    });

    it("filters by counterAsset only (including XLM native value)", async () => {
      mockTradeQuery([
        {
          id: "trade-1",
          paging_token: "pt-1",
          base_asset_type: "native",
          counter_asset_type: "credit_alphanum4",
          counter_asset_code: "USDC",
          counter_asset_issuer: issuerA,
        },
        {
          id: "trade-2",
          paging_token: "pt-2",
          base_asset_type: "credit_alphanum4",
          base_asset_code: "BTC",
          base_asset_issuer: issuerA,
          counter_asset_type: "native",
        },
      ]);

      const res = await request(app).get(
        `/liquidity-pools/${poolId}/trades?counterAsset=XLM`,
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.data.trades).toHaveLength(1);
      expect(res.body.data.trades[0].tradeId).toBe("trade-2");
    });

    it("filters by baseAsset and counterAsset together", async () => {
      mockTradeQuery([
        {
          id: "trade-1",
          paging_token: "pt-1",
          base_asset_type: "native",
          counter_asset_type: "credit_alphanum4",
          counter_asset_code: "USDC",
          counter_asset_issuer: issuerA,
        },
        {
          id: "trade-2",
          paging_token: "pt-2",
          base_asset_type: "credit_alphanum4",
          base_asset_code: "USDC",
          base_asset_issuer: issuerA,
          counter_asset_type: "credit_alphanum4",
          counter_asset_code: "EURC",
          counter_asset_issuer: issuerC,
        },
      ]);

      const res = await request(app).get(
        `/liquidity-pools/${poolId}/trades?baseAsset=XLM&counterAsset=USDC:${issuerA}`,
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.data.trades).toHaveLength(1);
      expect(res.body.data.trades[0].tradeId).toBe("trade-1");
    });

    it("returns empty trades array when no trades match provided filters", async () => {
      mockTradeQuery([
        {
          id: "trade-1",
          paging_token: "pt-1",
          base_asset_type: "native",
          counter_asset_type: "credit_alphanum4",
          counter_asset_code: "USDC",
          counter_asset_issuer: issuerA,
        },
      ]);

      const res = await request(app).get(
        `/liquidity-pools/${poolId}/trades?baseAsset=BTC:${issuerA}&counterAsset=EURC:${issuerC}`,
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.data.trades).toEqual([]);
      expect(res.body.data.total).toBe(0);
      expect(res.body.data.cursor).toBeNull();
    });

    it("returns 400 for invalid baseAsset format", async () => {
      const res = await request(app).get(
        `/liquidity-pools/${poolId}/trades?baseAsset=INVALID_FORMAT`,
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
      expect(res.body.error.field).toBe("baseAsset");
    });

    it("returns 400 for invalid counterAsset format", async () => {
      const res = await request(app).get(
        `/liquidity-pools/${poolId}/trades?counterAsset=USDC:bad-issuer`,
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
      expect(res.body.error.field).toBe("counterAsset");
    });
  });
});

describe("Liquidity Pool List API", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cacheService.flush();
  });

  it("lists normalized pools with cursor pagination metadata", async () => {
    const query = {
      limit: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      cursor: jest.fn().mockReturnThis(),
      call: jest.fn().mockResolvedValue({
        records: [{
          id: "pool-1",
          fee_bp: 30,
          total_shares: "100.0000000",
          total_trustlines: 2,
          last_modified_ledger: 42,
          paging_token: "next-1",
          reserves: [
            { asset: "native", amount: "10" },
            { asset: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN", amount: "20" },
          ],
        }],
      }),
    };
    server.liquidityPools.mockReturnValue(query);

    const res = await request(app).get("/liquidity-pools?limit=10&order=asc");

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.pools[0]).toMatchObject({ poolId: "pool-1", totalTrustlines: 2 });
    expect(res.body.data).toMatchObject({ total: 1, limit: 10, order: "asc", cursor: "next-1" });
    expect(query.limit).toHaveBeenCalledWith(10);
    expect(query.order).toHaveBeenCalledWith("asc");
  });
});

describe("Liquidity Pool Profitability API", () => {
  const poolId = "67339253ccd0390f4886b5952d7f8d68f70f61280d908e234190c609c95b6026";

  beforeEach(() => {
    jest.clearAllMocks();
    cacheService.flush();
  });

  describe("GET /liquidity-pools/:id/profitability", () => {
    it("returns profitability estimates for a valid pool", async () => {
      const mockPool = {
        id: poolId,
        fee_bp: 30,
        reserves: [
          { asset: "XLM", amount: "10000.0000000" },
          {
            asset: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
            amount: "5000.0000000",
          },
        ],
        total_shares: "1000.0000000",
        total_trustlines: "50",
      };

      const now = new Date();
      const mockTrades = [
        { ledger_close_time: now.toISOString(), base_amount: "100.0000000" },
        {
          ledger_close_time: new Date(
            now.getTime() - 2 * 24 * 60 * 60 * 1000,
          ).toISOString(),
          base_amount: "200.0000000",
        },
        {
          // Older than 7 days — should be excluded
          ledger_close_time: new Date(
            now.getTime() - 10 * 24 * 60 * 60 * 1000,
          ).toISOString(),
          base_amount: "500.0000000",
        },
      ];

      server.liquidityPools.mockReturnValue({
        liquidityPoolId: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue(mockPool),
      });

      server.trades.mockReturnValue({
        forLiquidityPool: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue({ records: mockTrades }),
      });

      const res = await request(app).get(
        `/liquidity-pools/${poolId}/profitability`,
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.poolId).toBe(poolId);
      expect(res.body.data.feeRate).toBe("0.30%");
      expect(res.body.data.tradeVolume7d).toBe("300.0000000");
      expect(res.body.data.tradeCount7d).toBe(2);
      expect(parseFloat(res.body.data.estimatedDailyFeeIncome)).toBeCloseTo(
        0.1285714,
      );
      expect(parseFloat(res.body.data.estimatedAnnualFeeIncome)).toBeCloseTo(
        46.928561,
        2,
      );
    });

    it("returns 404 for unknown pool ID", async () => {
      const error = new Error("Not Found");
      error.response = { status: 404 };
      server.liquidityPools.mockReturnValue({
        liquidityPoolId: jest.fn().mockReturnThis(),
        call: jest.fn().mockRejectedValue(error),
      });
      server.trades.mockReturnValue({
        forLiquidityPool: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue({ records: [] }),
      });

      const res = await request(app).get(
        `/liquidity-pools/${poolId}/profitability`,
      );

      expect(res.statusCode).toBe(404);
      expect(res.body.error.type).toBe("LiquidityPoolNotFound");
      expect(res.body.error.message).toContain("not found");
    });
  });

  describe("GET /liquidity-pools/:id/reserve-ratio", () => {
    it("returns reserve analysis for a balanced pool", async () => {
      const mockPool = {
        id: poolId,
        reserves: [
          { asset: "XLM", amount: "5000.0000000" },
          { asset: "USDC", amount: "5000.0000000" },
        ],
      };

      server.liquidityPools.mockReturnValue({
        liquidityPoolId: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue(mockPool),
      });

      const res = await request(app).get(
        `/liquidity-pools/${poolId}/reserve-ratio`,
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.reserveA.amount).toBe("5000.0000000");
      expect(res.body.data.ratioA).toBe("50.00%");
      expect(res.body.data.ratioB).toBe("50.00%");
      expect(res.body.data.driftFromEqual).toBe("0.00%");
      expect(res.body.data.driftRating).toBe("balanced");
    });

    it("returns reserve analysis for a moderately imbalanced pool", async () => {
      const mockPool = {
        id: poolId,
        reserves: [
          { asset: "XLM", amount: "6000.0000000" },
          { asset: "USDC", amount: "4000.0000000" },
        ],
      };

      server.liquidityPools.mockReturnValue({
        liquidityPoolId: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue(mockPool),
      });

      const res = await request(app).get(
        `/liquidity-pools/${poolId}/reserve-ratio`,
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.data.ratioA).toBe("60.00%");
      expect(res.body.data.ratioB).toBe("40.00%");
      expect(res.body.data.driftFromEqual).toBe("10.00%");
      expect(res.body.data.driftRating).toBe("moderate");
    });

    it("returns reserve analysis for a highly imbalanced pool", async () => {
      const mockPool = {
        id: poolId,
        reserves: [
          { asset: "XLM", amount: "8000.0000000" },
          { asset: "USDC", amount: "2000.0000000" },
        ],
      };

      server.liquidityPools.mockReturnValue({
        liquidityPoolId: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue(mockPool),
      });

      const res = await request(app).get(
        `/liquidity-pools/${poolId}/reserve-ratio`,
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.data.ratioA).toBe("80.00%");
      expect(res.body.data.ratioB).toBe("20.00%");
      expect(res.body.data.driftFromEqual).toBe("30.00%");
      expect(res.body.data.driftRating).toBe("imbalanced");
    });

    it("returns 404 for unknown pool ID", async () => {
      const error = new Error("Not Found");
      error.response = { status: 404 };
      server.liquidityPools.mockReturnValue({
        liquidityPoolId: jest.fn().mockReturnThis(),
        call: jest.fn().mockRejectedValue(error),
      });

      const res = await request(app).get(
        `/liquidity-pools/${poolId}/reserve-ratio`,
      );

      expect(res.statusCode).toBe(404);
      expect(res.body.error.type).toBe("LiquidityPoolNotFound");
      expect(res.body.error.message).toContain("not found");
    });
  });
});
