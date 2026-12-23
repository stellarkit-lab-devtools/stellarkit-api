const { Horizon, rpc } = require("@stellar/stellar-sdk");
const stellar = require("../src/config/stellar");
const { runWithRequestContext } = require("../src/utils/requestContext");
const { parseTraceparent } = require("../src/middleware/traceContext");

const context = {
  traceId: "1234567890abcdef1234567890abcdef",
  spanId: "abcdef1234567890",
  flags: "01",
  propagation: true,
  tracestate: "vendor=test",
};

describe("SDK upstream trace propagation", () => {
  test.each(["Horizon", "RPC"])("forwards child context on actual %s SDK requests", async (kind) => {
    const client = kind === "Horizon" ? Horizon.AxiosClient : rpc.AxiosClient;
    const original = client.defaults.adapter;
    let captured;
    client.defaults.adapter = async (config) => {
      captured = config.headers;
      return {
        status: 200, statusText: "OK", headers: {}, config,
        data: kind === "Horizon" ? { _links: {} } : {
          jsonrpc: "2.0", id: 1,
          result: { id: "ledger", protocolVersion: 22, sequence: 123 },
        },
      };
    };
    try {
      await runWithRequestContext(context, () => kind === "Horizon"
        ? stellar.server.root()
        : stellar.sorobanServer.getLatestLedger());
      const parsed = parseTraceparent(captured.traceparent);
      expect(parsed.traceId).toBe(context.traceId);
      expect(parsed.parentSpanId).not.toBe(context.spanId);
      expect(captured.tracestate).toBe(context.tracestate);
    } finally { client.defaults.adapter = original; }
  });

  test("forwards context through the direct Horizon fetch helper", async () => {
    const fetch = jest.spyOn(global, "fetch").mockResolvedValue({ status: 200 });
    await runWithRequestContext(context, () => stellar.fetchHorizon("ledgers"));
    const headers = fetch.mock.calls[0][1].headers;
    expect(parseTraceparent(headers.traceparent).traceId).toBe(context.traceId);
    expect(headers.tracestate).toBe(context.tracestate);
  });
});
