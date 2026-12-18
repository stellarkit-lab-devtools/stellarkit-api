const { EventEmitter } = require("events");
const { createMultiplexer } = require("../../src/services/multiplexStream");

function socket(connect) {
  const ws = new EventEmitter();
  ws.OPEN = 1;
  ws.readyState = 1;
  ws.send = jest.fn();
  ws.message = (value) => ws.emit("message", Buffer.from(JSON.stringify(value)), false);
  ws.last = () => JSON.parse(ws.send.mock.calls.at(-1)[0]);
  connect(ws);
  return ws;
}

describe("multiplexed streams", () => {
  let upstream, close, callbacks, connect;
  beforeEach(() => {
    close = jest.fn();
    callbacks = [];
    const builder = {
      forAccount: jest.fn().mockReturnThis(),
      cursor: jest.fn().mockReturnThis(),
      stream: jest.fn((options) => { callbacks.push(options); return close; }),
    };
    upstream = {
      ledgers: jest.fn(() => builder),
      payments: jest.fn(() => builder),
      transactions: jest.fn(() => builder),
    };
    connect = createMultiplexer(upstream);
  });

  test("acknowledges subscriptions, routes events, and unsubscribes", () => {
    const ws = socket(connect);
    ws.message({ op: "subscribe", id: "l", topic: "ledgers" });
    expect(ws.last()).toMatchObject({ op: "subscribed", id: "l" });
    callbacks[0].onmessage({ sequence: 12 });
    expect(ws.last()).toEqual({ op: "event", subscriptionId: "l", topic: "ledgers", data: { sequence: 12 } });
    ws.message({ op: "unsubscribe", id: "l" });
    expect(ws.last()).toEqual({ op: "unsubscribed", id: "l" });
    expect(close).toHaveBeenCalledTimes(1);
    ws.emit("close");
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("shares one upstream across clients and closes at zero references", () => {
    const a = socket(connect), b = socket(connect);
    a.message({ op: "subscribe", id: "a", topic: "transactions" });
    b.message({ op: "subscribe", id: "b", topic: "transactions" });
    expect(upstream.transactions).toHaveBeenCalledTimes(1);
    callbacks[0].onmessage({ hash: "abc" });
    expect(a.last().subscriptionId).toBe("a");
    expect(b.last().subscriptionId).toBe("b");
    a.emit("close");
    expect(close).not.toHaveBeenCalled();
    b.emit("error", new Error("closed"));
    b.emit("close");
    expect(close).toHaveBeenCalledTimes(1);
    const c = socket(connect);
    c.message({ op: "subscribe", id: "c", topic: "transactions" });
    expect(upstream.transactions).toHaveBeenCalledTimes(2);
    c.emit("close");
  });

  test("enforces the default subscription limit and rejects duplicate IDs", () => {
    const ws = socket(connect);
    for (let i = 0; i < 10; i++) ws.message({ op: "subscribe", id: String(i), topic: "ledgers" });
    ws.message({ op: "subscribe", id: "extra", topic: "ledgers" });
    expect(ws.last().type).toBe("SubscriptionLimitExceeded");
    ws.message({ op: "subscribe", id: "0", topic: "ledgers" });
    expect(ws.last().type).toBe("DuplicateSubscription");
    ws.emit("close");
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("handles malformed JSON, unknown operations, binary and oversized messages", () => {
    const ws = socket(connect);
    for (const input of ["{", "null", "[]"]) {
      ws.emit("message", Buffer.from(input), false);
      expect(ws.last().type).toBe("InvalidMessage");
    }
    ws.message({ op: "unknown", id: "bad" });
    expect(ws.last()).toMatchObject({ op: "error", id: "bad", type: "UnknownOperation" });
    ws.emit("message", Buffer.from("{}"), true);
    expect(ws.last().type).toBe("InvalidMessage");
    ws.emit("message", Buffer.alloc(4097), false);
    expect(ws.last().type).toBe("MessageTooLarge");
    ws.message({ op: "ping", id: "p" });
    expect(ws.last()).toEqual({ op: "pong", id: "p" });
  });

  test("rate limits subscribe attempts per connection", () => {
    const ws = socket(connect);
    for (let i = 0; i < 31; i++) ws.message({ op: "subscribe", id: String(i), topic: "bad" });
    expect(ws.last().type).toBe("RateLimitExceeded");
    const other = socket(connect);
    other.message({ op: "subscribe", id: "ok", topic: "payments" });
    expect(other.last().op).toBe("subscribed");
    other.emit("close");
  });

  test("validates accounts and shares only identical topic/account pairs", () => {
    const ws = socket(connect);
    const account = "GBB67CMSCMGPROSFIVENXMRQ3KJWELDIUYITQI7YCKMSOPR2SNZB5NQ5";
    ws.message({ op: "subscribe", id: "invalid", topic: "payments", account: "bad" });
    expect(ws.last().type).toBe("InvalidSubscription");
    ws.message({ op: "subscribe", id: "a", topic: "payments", account });
    ws.message({ op: "subscribe", id: "b", topic: "payments", account });
    ws.message({ op: "subscribe", id: "c", topic: "payments" });
    expect(upstream.payments).toHaveBeenCalledTimes(2);
    expect(upstream.payments().forAccount).toHaveBeenCalledWith(account);
    ws.emit("close");
    expect(close).toHaveBeenCalledTimes(2);
  });

  test("a failed upstream setup leaves capacity available for retries", () => {
    const ws = socket(connect);
    upstream.ledgers.mockImplementationOnce(() => { throw new Error("unavailable"); });
    ws.message({ op: "subscribe", id: "l", topic: "ledgers" });
    expect(ws.last().type).toBe("UpstreamError");
    ws.message({ op: "subscribe", id: "l", topic: "ledgers" });
    expect(ws.last().op).toBe("subscribed");
    ws.emit("close");
  });
});
