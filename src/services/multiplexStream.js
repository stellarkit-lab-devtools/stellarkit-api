const { StrKey } = require("@stellar/stellar-sdk");

function positive(value, fallback) {
  return /^\d+$/.test(value || "") && Number(value) > 0 ? Number(value) : fallback;
}

// One registry per WebSocket server; each entry owns exactly one Horizon stream.
function createMultiplexer(server) {
  const streams = new Map();
  const maxSubscriptions = positive(process.env.WS_MAX_SUBSCRIPTIONS, 10);
  const subscribeLimit = positive(process.env.WS_SUBSCRIBE_RATE_LIMIT, 30);

  return function connect(ws) {
    const subscriptions = new Map();
    let closed = false;
    let windowStart = Date.now();
    let attempts = 0;
    const send = (message) => {
      if (!closed && ws.readyState === ws.OPEN) {
        try { ws.send(JSON.stringify(message)); } catch { cleanup(); }
      }
    };
    const error = (id, type, message) => send({ op: "error", id: id ?? null, type, message });
    const release = (id) => {
      const subscription = subscriptions.get(id);
      if (!subscription) return false;
      subscriptions.delete(id);
      const { entry, listener } = subscription;
      entry.listeners.delete(listener);
      if (entry.listeners.size === 0) {
        streams.delete(entry.key);
        if (typeof entry.close === "function") {
          try { entry.close(); } catch { /* Continue releasing the other subscriptions. */ }
        }
      }
      return true;
    };
    const cleanup = () => {
      if (closed) return;
      closed = true;
      for (const id of subscriptions.keys()) release(id);
    };
    ws.on("close", cleanup);
    ws.on("error", cleanup);
    ws.on("message", (data, isBinary) => {
      if (closed) return;
      if (Buffer.byteLength(data) > 4096) {
        error(null, "MessageTooLarge", "Messages must be at most 4096 bytes.");
        return;
      }
      let message;
      try {
        if (isBinary) throw new Error("Binary message");
        message = JSON.parse(data.toString());
        if (!message || typeof message !== "object" || Array.isArray(message)) throw new Error("Invalid message");
      } catch {
        error(null, "InvalidMessage", "Expected a JSON object.");
        return;
      }
      const { op, id, topic, account } = message;
      const validId = typeof id === "string" && id.length > 0 && id.length <= 128;
      const responseId = validId ? id : null;
      if (op === "ping") { send({ op: "pong", id: responseId }); return; }
      if (op === "unsubscribe") {
        if (!validId || !release(id)) error(responseId, "UnknownSubscription", "Subscription does not exist.");
        else send({ op: "unsubscribed", id });
        return;
      }
      if (op !== "subscribe") { error(responseId, "UnknownOperation", "Unknown operation."); return; }
      if (Date.now() - windowStart >= 60000) { windowStart = Date.now(); attempts = 0; }
      if (++attempts > subscribeLimit) { error(responseId, "RateLimitExceeded", "Too many subscribe operations; retry after one minute."); return; }
      if (!validId) { error(null, "InvalidSubscription", "A nonempty string id of at most 128 characters is required."); return; }
      if (!["ledgers", "payments", "transactions"].includes(topic) ||
          (account !== undefined && (typeof account !== "string" || !StrKey.isValidEd25519PublicKey(account))) ||
          (topic === "ledgers" && account !== undefined)) {
        error(id, "InvalidSubscription", "Use ledgers, payments, or transactions with an optional valid account for payments or transactions.");
        return;
      }
      if (subscriptions.has(id)) { error(id, "DuplicateSubscription", "Subscription id already exists."); return; }
      if (subscriptions.size >= maxSubscriptions) { error(id, "SubscriptionLimitExceeded", "Maximum subscriptions reached."); return; }
      const key = `${topic}:${account || ""}`;
      let entry = streams.get(key);
      const listener = (payload) => send({ ...payload, ...(payload.op === "error" ? { id } : {}), subscriptionId: id });
      if (!entry) {
        entry = { key, listeners: new Set(), close: null };
        streams.set(key, entry);
        try {
          let query = server[topic]();
          if (account) query = query.forAccount(account);
          entry.close = query.cursor("now").stream({
            onmessage: (event) => {
              for (const notify of entry.listeners) notify({ op: "event", topic, data: event });
            },
            onerror: () => {
              for (const notify of entry.listeners) notify({ op: "error", id: null, type: "UpstreamError", message: "Upstream stream interrupted; reconnecting." });
            },
          });
        } catch {
          streams.delete(key);
          error(id, "UpstreamError", "Unable to subscribe to upstream stream.");
          return;
        }
      }
      entry.listeners.add(listener);
      subscriptions.set(id, { entry, listener });
      send({ op: "subscribed", id, subscriptionId: id, topic, ...(account ? { account } : {}) });
    });
  };
}

module.exports = { createMultiplexer };
