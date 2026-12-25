/**
 * serverTiming.js — AsyncLocalStorage-backed Server-Timing helpers.
 *
 * Provides two functions consumed across the request pipeline:
 *
 *   recordCacheStatus(status)   — called by the cache service to record
 *                                  "HIT", "MISS", or "BYPASS" for the
 *                                  cache;desc="..." metric.
 *
 *   addUpstreamDuration(ms)     — called by safeFetch after each upstream
 *                                  Horizon call to accumulate the upstream
 *                                  duration for upstream;dur=<ms>.
 *
 * Both functions are no-ops when there is no active timing context (e.g.
 * during startup or in tests that don't mount the serverTiming middleware).
 *
 * The timing context is set by src/middleware/serverTiming.js at the start
 * of each request and read when the response is finalised.
 */

const { AsyncLocalStorage } = require("async_hooks");
const { setCacheStatus } = require("./requestContext");

const timingStorage = new AsyncLocalStorage();

/**
 * Record the cache status for the current request.
 * Only the first call per request wins (first cache interaction is what
 * the middleware reports in the cache;desc metric).
 *
 * @param {"HIT"|"MISS"|"BYPASS"|"STALE"} status
 */
function recordCacheStatus(status) {
  setCacheStatus(status);
  const ctx = timingStorage.getStore();
  if (ctx && !ctx.cacheStatus) {
    ctx.cacheStatus = status;
  }
}

/**
 * Add a Horizon (upstream) call duration to the running total for this request.
 *
 * @param {number} ms - Duration in milliseconds.
 */
function addUpstreamDuration(ms) {
  const ctx = timingStorage.getStore();
  if (ctx) {
    ctx.upstreamMs = (ctx.upstreamMs || 0) + ms;
  }
}

/**
 * Run a callback inside a fresh timing context (used by the middleware).
 *
 * @param {() => any} fn - Synchronous or async callback.
 * @returns The return value of fn.
 */
function runWithTimingContext(fn) {
  return timingStorage.run({ upstreamMs: 0, cacheStatus: null }, fn);
}

/**
 * Read the current timing context (used by the middleware to build the header).
 *
 * @returns {{ upstreamMs: number, cacheStatus: string|null }|undefined}
 */
function getTimingContext() {
  return timingStorage.getStore();
}

module.exports = {
  recordCacheStatus,
  addUpstreamDuration,
  runWithTimingContext,
  getTimingContext,
};
