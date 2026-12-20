/**
 * Stability Middleware
 *
 * Adds the `X-StellarKit-Stability` response header on routes whose
 * stability level is NOT "stable".  Stable routes receive no header so the
 * absence of the header is itself a signal that the consumer can rely on
 * the route's shape.
 *
 * Header values:
 *   X-StellarKit-Stability: beta
 *   X-StellarKit-Stability: experimental
 *
 * The header is set on `res.on("finish")` so it is emitted even when the
 * response is sent by a downstream error handler, and so it never interferes
 * with headers already committed.
 *
 * Usage — mount globally after route registration so req.path is known:
 *
 *   const stabilityMiddleware = require("./middleware/stability");
 *   app.use(stabilityMiddleware);
 */

"use strict";

const { getStability } = require("../config/stability");

/**
 * Express middleware.
 *
 * Reads the matched request path from req.originalUrl (falling back to
 * req.path) and sets X-StellarKit-Stability when the route is non-stable.
 *
 * @type {import("express").RequestHandler}
 */
const stabilityMiddleware = (req, res, next) => {
  // Defer header emission until the response is about to be sent.
  // This keeps the hot path free and avoids header-already-sent errors.
  const setHeader = () => {
    if (res.headersSent) return;

    const path = req.originalUrl || req.path || "/";
    const level = getStability(path);

    if (level !== "stable") {
      // res.set() is safe to call before headers are written
      res.set("X-StellarKit-Stability", level);
    }
  };

  // Run before the response is sent so the header is included in the first
  // (and only) write.  Express calls both finish and close; using `once`
  // avoids running setHeader twice on the same response.
  res.once("finish", setHeader);

  // Also run on `close` for aborted requests where `finish` may not fire.
  res.once("close", setHeader);

  next();
};

module.exports = stabilityMiddleware;
