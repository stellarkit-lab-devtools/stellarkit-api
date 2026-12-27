const request = require("supertest");
const app = require("../src/index");
const { server } = require("../src/config/stellar");

jest.mock("../src/config/stellar", () => {
  const actual = jest.requireActual("../src/config/stellar");
  return {
    ...actual,
    server: {
      tradeAggregations: jest.fn(),
    },
  };
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe("GET /dex/candles", () => {
  it("returns valid candles for a reversed pair", async () => {
    const mockCandles = {
      records: [
        {
          timestamp: "2024-01-15T00:00:00Z",
          open: "0.5000000",
          high: "0.5500000",
          low: "0.4900000",
          close: "0.5200000",
          base_volume: "1000.0000000",
          counter_volume: "520.0000000",
          trade_count: 42,
        },
        {
          timestamp: "2024-01-15T01:00:00Z",
          open: "0.5200000",
          high: "0.5300000",
          low: "0.5100000",
          close: "0.5250000",
          base_volume: "900.0000000",
          counter_volume: "472.5000000",
          trade_count: 38,
        },
      ],
    };

    server.tradeAggregations.mockReturnValue({
      resolution: jest.fn().mockReturnThis(),
      startTime: jest.fn().mockReturnThis(),
      endTime: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      call: jest.fn().resolveValue(mockCandles),
    });

    const res = await request(app)
      .get("/dex/candles/XLM:native/USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN")
      .query({ resolution: "1h" });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.candleCount).toBe(2);
    expect(res.body.data.candles[0]).toEqual({
      timestamp: "2024-01-15T00:00:00Z",
      open: 0.5,
      high: 0.55,
      low: 0.49,
      close: 0.52,
      baseVolume: 1000,
      counterVolume: 520,
      tradeCount: 42,
    });
  });

  it("returns empty candles for an empty time range", async () => {
    server.tradeAggregations.mockReturnValue({
      resolution: jest.fn().mockReturnThis(),
      startTime: jest.fn().mockReturnThis(),
      endTime: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      call: jest.fn().resolveValue({ records: [] }),
    });

    const res = await request(app)
      .get("/dex/candles/XLM:native/EUR:GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2")
      .query({ resolution: "1d", startTime: "2000-01-01T00:00:00Z", endTime: "2000-01-02T00:00:00Z" });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.candleCount).toBe(0);
    expect(res.body.data.candles).toEqual([]);
  });

  it("rejects invalid resolution", async () => {
    const res = await request(app)
      .get("/dex/candles/XLM:native/USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN")
      .query({ resolution: "invalid" });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.type).toBe("ValidationError");
  });

  it("rejects invalid time range", async () => {
    const res = await request(app)
      .get("/dex/candles/XLM:native/USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN")
      .query({ resolution: "1h", startTime: "invalid-date" });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("rejects invalid limit", async () => {
    const res = await request(app)
      .get("/dex/candles/XLM:native/USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN")
      .query({ resolution: "1h", limit: 500 });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});
