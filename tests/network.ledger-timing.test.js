const request = require("supertest");
let app;
let mockServer;

beforeEach(() => {
  jest.resetModules();
  jest.doMock("../src/config/stellar", () => ({
    server: { ledgers: jest.fn() },
    streamingServer: { ledgers: jest.fn() },
    fetchHorizon: jest.fn(),
  }));
  jest.doMock("../src/services/cache", () => ({
    get: jest.fn(),
    set: jest.fn(),
    flush: jest.fn(),
  }));
  mockServer = require("../src/config/stellar").server;
  app = require("../src/index");
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  jest.unmock("../src/config/stellar");
  jest.unmock("../src/services/cache");
});

function mockLedgers(records) {
  mockServer.ledgers.mockReturnValue({
    order: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    call: jest.fn().mockResolvedValue({ records }),
  });
}

describe("GET /network/ledger-timing", () => {
  it("uses fixed timestamps to calculate average, median, p95 and maximum", async () => {
    jest.spyOn(Date, "now").mockReturnValue(
      new Date("2024-06-01T00:00:24Z").getTime()
    );
    const intervals = [4, 5, 6, 5, 4];
    let time = new Date("2024-06-01T00:00:00Z").getTime();
    const records = [];
    intervals.forEach((interval, index) => {
      time += interval * 1000;
      records.push({
        sequence: String(1000 + index),
        closed_at: new Date(time).toISOString(),
      });
    });
    records.reverse();
    mockLedgers(records);

    const response = await request(app)
      .get("/network/ledger-timing?window=10")
      .expect(200);

    expect(response.body.data.window).toBe(10);
    expect(response.body.data.average).toBe(4.8);
    expect(response.body.data.median).toBe(5);
    expect(response.body.data.p95).toBe(6);
    expect(response.body.data.maximum).toBe(6);
    expect(response.body.data.firstSequence).toBe(1000);
    expect(response.body.data.lastSequence).toBe(1004);
    expect(response.body.data.sampleCount).toBe(4);
    expect(response.body.data.latestLedgerAgeSeconds).toBe(0);
  });

  it("returns a clear insufficient-data result for fewer than two ledgers", async () => {
    mockLedgers([{ sequence: "100", closed_at: "2024-06-01T00:00:00Z" }]);

    const response = await request(app)
      .get("/network/ledger-timing")
      .expect(200);

    expect(response.body.data.insufficientData).toBe(true);
    expect(response.body.data.sampleCount).toBe(0);
    expect(response.body.data.average).toBeNull();
    expect(response.body.data.median).toBeNull();
    expect(response.body.data.p95).toBeNull();
    expect(response.body.data.maximum).toBeNull();
  });

  it("rejects window values above the maximum", async () => {
    const response = await request(app)
      .get("/network/ledger-timing?window=201")
      .expect(400);

    expect(response.body.error.type).toBe("ValidationError");
  });

  it("rejects non-integer window values", async () => {
    await request(app)
      .get("/network/ledger-timing?window=100abc")
      .expect(400);
  });
});
