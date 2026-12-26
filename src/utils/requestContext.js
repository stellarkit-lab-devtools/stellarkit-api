/**
 * Request-scoped logging context backed by Node's AsyncLocalStorage.
 *
 * Services and utilities can log without receiving `req`: any code running
 * inside a request (including after awaits, setTimeout and promise chains)
 * can read the current { requestId, method, route } via getRequestContext().
 * The shared logger merges this context into every log entry automatically.
 *
 * The same store also carries request-scoped timing state used by the
 * Server-Timing header: an accumulator for upstream call durations and the
 * cache status (HIT | MISS | BYPASS). Because the store is created per request
 * inside AsyncLocalStorage, concurrent requests never share timing state.
 */
const { AsyncLocalStorage } = require("async_hooks");

const storage = new AsyncLocalStorage();
const MAX_UPSTREAM_CALLS = 50;
const SENSITIVE_QUERY_PARAM = /^(?:api[_-]?key|access[_-]?token|token|secret|password|authorization|auth|signature|client[_-]?secret|credential)$/i;

function isDebugParamEnabled() {
  return String(process.env.DEBUG_PARAM || "").trim().toLowerCase() === "true";
}

function isDebugRequest(req) {
  if (!isDebugParamEnabled()) return false;
  const value = req && req.query && req.query.debug;
  return value === true || (typeof value === "string" && value.toLowerCase() === "true");
}

function isRequestDebugEnabled() {
  const store = storage.getStore();
  return Boolean(store && store.debugEnabled);
}

function sanitizeUpstreamPath(value) {
  if (typeof value !== "string" || !value) return "/";
  let url;
  try {
    url = new URL(value, "http://local.invalid");
  } catch {
    return "/";
  }
  const params = new URLSearchParams(url.search);
  for (const key of [...params.keys()]) {
    if (SENSITIVE_QUERY_PARAM.test(key)) params.set(key, "[REDACTED]");
  }
  const query = params.toString();
  return `${url.pathname}${query ? `?${query}` : ""}`;
}

/** Create a fresh per-request store with timing state initialised. */
function createStore(context) {
  return {
    ...(context || {}),
    upstreamDurationMs: 0,
    cacheStatus: null,
    debugEnabled: Boolean(context && context.debugEnabled),
    upstreamCalls: [],
    totalUpstreamMs: 0,
  };
}

/** Run `callback` with a request context attached to the async execution tree. */
function runWithRequestContext(context, callback) {
  return storage.run(createStore(context), callback);
}

/** @returns {object|undefined} The context for the current async resource. */
function getRequestContext() {
  return storage.getStore();
}

/**
 * Add `ms` to the current request's upstream duration accumulator.
 * No-op when called outside a request context.
 */
function addUpstreamDuration(ms) {
  const store = storage.getStore();
  if (!store) return;
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return;
  store.upstreamDurationMs = (store.upstreamDurationMs || 0) + value;
}

/** @returns {number} Total upstream duration (ms) for the current request. */
function getUpstreamDuration() {
  const store = storage.getStore();
  return store && typeof store.upstreamDurationMs === "number" ? store.upstreamDurationMs : 0;
}

/**
 * Record the cache status for the current request.
 * Accepts 'HIT', 'MISS' or 'BYPASS' (case-insensitive); other values are ignored.
 */
function setCacheStatus(status) {
  const store = storage.getStore();
  if (!store || store.cacheStatus) return;
  const normalized = typeof status === "string" ? status.toUpperCase() : "";
  if (normalized === "HIT" || normalized === "MISS" || normalized === "BYPASS" || normalized === "STALE") {
    store.cacheStatus = normalized;
  }
}

/** @returns {string|null} The cache status for the current request, if set. */
function getCacheStatus() {
  const store = storage.getStore();
  return store && store.cacheStatus ? store.cacheStatus : null;
}

function recordUpstreamCall({ method, path, status, durationMs }) {
  const store = storage.getStore();
  if (!store || !store.debugEnabled) return;

  const duration = Number(durationMs);
  const safeDuration = Number.isFinite(duration) && duration >= 0 ? Math.round(duration * 10) / 10 : 0;
  store.totalUpstreamMs += safeDuration;
  if (store.upstreamCalls.length >= MAX_UPSTREAM_CALLS) return;

  store.upstreamCalls.push({
    method: typeof method === "string" ? method.toUpperCase() : "GET",
    path: sanitizeUpstreamPath(path),
    status: Number.isInteger(status) ? status : null,
    durationMs: safeDuration,
  });
}

function getDebugMeta(req, res) {
  const store = storage.getStore();
  if (!store || !store.debugEnabled) return null;

  const responseCache = res && typeof res.getHeader === "function" ? res.getHeader("X-Cache") : null;
  const routePath = req && req.route && req.route.path;
  const route = `${(req && req.baseUrl) || ""}${typeof routePath === "string" ? routePath : (req && req.path) || "/"}`;
  return {
    route,
    cache: responseCache ? String(responseCache).toUpperCase() : store.cacheStatus || "BYPASS",
    totalUpstreamMs: Math.round(store.totalUpstreamMs * 10) / 10,
    upstreamCalls: store.upstreamCalls.slice(),
  };
}

function addDebugMeta(res, payload) {
  const store = storage.getStore();
  if (!store || !store.debugEnabled || !payload || typeof payload !== "object" || Array.isArray(payload)) {
    return payload;
  }
  const existingMeta = payload.meta && typeof payload.meta === "object" && !Array.isArray(payload.meta)
    ? payload.meta
    : {};
  res.set("Cache-Control", "no-store");
  return {
    ...payload,
    meta: {
      ...existingMeta,
      debug: getDebugMeta(res.req, res),
    },
  };
}

function warnIfDebugParamEnabledInProduction(logger) {
  if (process.env.NODE_ENV === "production" && isDebugParamEnabled()) {
    logger.warn("DEBUG_PARAM is enabled in production; ?debug=true exposes upstream call details");
  }
}

/**
 * Express middleware: stores { requestId, method, route } for the request.
 * Place it immediately after the request-ID middleware.
 */
function requestContextMiddleware(req, res, next) {
  const context = {
    ...req.trace,
    requestId: req.requestId,
    method: req.method,
    route: (req.baseUrl || "") + (req.route && req.route.path ? req.route.path : (req.path || req.originalUrl || "")),
    debugEnabled: isDebugRequest(req),
  };
  const store = createStore(context);
  storage.run(store, () => {
    if (store.debugEnabled) res.set("Cache-Control", "no-store");
    const originalJson = res.json.bind(res);
    res.json = (payload) => originalJson(addDebugMeta(res, payload));
    next();
  });
}

module.exports = {
  runWithRequestContext,
  getRequestContext,
  requestContextMiddleware,
  addUpstreamDuration,
  getUpstreamDuration,
  setCacheStatus,
  getCacheStatus,
  isDebugParamEnabled,
  isDebugRequest,
  isRequestDebugEnabled,
  recordUpstreamCall,
  getDebugMeta,
  addDebugMeta,
  warnIfDebugParamEnabledInProduction,
};