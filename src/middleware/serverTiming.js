/**
 * serverTiming.js — Express middleware for Server-Timing headers.
 *
 * Emits a Server-Timing response header after every request:
 *   Server-Timing: total;dur=<ms>, upstream;dur=<ms>;desc="horizon", cache;desc="HIT|MISS|BYPASS"
 *
 * Also sets Timing-Allow-Origin so cross-origin pages can read the header
 * in browser dev tools.
 *
 * Disabled when SERVER_TIMING=false.
 */

const {
  runWithTimingContext,
  getTimingContext,
} = require("../utils/serverTiming");

function roundTenth(ms) {
  return Math.round(ms * 10) / 10;
}

/**
 * @param {object} [options]
 * @param {boolean} [options.enabled=true]          - Set false to skip the header.
 * @param {string[]} [options.timingAllowOrigin=[]] - Origins for Timing-Allow-Origin.
 */
function serverTiming({ enabled = true, timingAllowOrigin = [] } = {}) {
  return function serverTimingMiddleware(req, res, next) {
    if (!enabled) return next();

    const startedAt = process.hrtime.bigint();

    runWithTimingContext(() => {
      // Patch res.end so we can inject the header just before the response flushes.
      const originalEnd = res.end.bind(res);
      res.end = function patchedEnd(...args) {
        const totalMs = roundTenth(
          Number(process.hrtime.bigint() - startedAt) / 1e6
        );
        const ctx = getTimingContext();
        const upstreamMs = roundTenth((ctx && ctx.upstreamMs) || 0);
        const cacheStatus = (ctx && ctx.cacheStatus) || "BYPASS";

        if (!res.headersSent) {
          res.setHeader(
            "Server-Timing",
            `total;dur=${totalMs}, upstream;dur=${upstreamMs};desc="horizon", cache;desc="${cacheStatus}"`
          );
          if (timingAllowOrigin && timingAllowOrigin.length > 0) {
            res.setHeader("Timing-Allow-Origin", timingAllowOrigin.join(", "));
          }
        }

        return originalEnd(...args);
      };

      next();
    });
  };
}

module.exports = serverTiming;
