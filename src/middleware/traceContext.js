const { randomBytes } = require("crypto");

function parseTraceparent(value) {
  if (typeof value !== "string" || value.length !== 55) return null;
  const match = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/.exec(value);
  if (!match || /^0+$/.test(match[1]) || /^0+$/.test(match[2])) return null;
  return { traceId: match[1], parentSpanId: match[2], flags: match[3] };
}

function newId(bytes) {
  let id;
  do { id = randomBytes(bytes).toString("hex"); } while (/^0+$/.test(id));
  return id;
}

function traceContext(req, res, next) {
  const enabled = process.env.TRACE_PROPAGATION !== "false";
  const incoming = enabled ? parseTraceparent(req.headers.traceparent) : null;
  req.trace = {
    traceId: incoming ? incoming.traceId : newId(16),
    spanId: newId(8),
    flags: incoming ? incoming.flags : "01",
    propagation: enabled,
  };
  const state = req.headers.tracestate;
  if (enabled && incoming && typeof state === "string" && state.length <= 512) {
    req.trace.tracestate = state;
    res.setHeader("tracestate", state);
  }
  if (enabled) res.setHeader("traceparent", `00-${req.trace.traceId}-${req.trace.spanId}-${req.trace.flags}`);
  next();
}

module.exports = traceContext;
module.exports.parseTraceparent = parseTraceparent;
module.exports.newId = newId;
