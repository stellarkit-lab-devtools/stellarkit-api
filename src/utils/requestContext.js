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

/** Create a fresh per-request store with timing state initialised. */
function createStore(context) {
  return {
    ...(context || {}),
    upstreamDurationMs: 0,
    cacheStatus: null,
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
  if (!store) return;
  const normalized = typeof status === "string" ? status.toUpperCase() : "";
  if (normalized === "HIT" || normalized === "MISS" || normalized === "BYPASS") {
    store.cacheStatus = normalized;
  }
}

/** @returns {string|null} The cache status for the current request, if set. */
function getCacheStatus() {
  const store = storage.getStore();
  return store && store.cacheStatus ? store.cacheStatus : null;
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
  };
  storage.run(createStore(context), () => next());
}

module.exports = {
  runWithRequestContext,
  getRequestContext,
  requestContextMiddleware,
  addUpstreamDuration,
  getUpstreamDuration,
  setCacheStatus,
  getCacheStatus,
};