/**
 * Stream Token Authentication Middleware
 *
 * Checks whether a request is authenticated via either:
 *   a) a standard X-API-Key header (delegated to the global apiKeyAuth layer,
 *      which already ran — req.apiKeyHash will be set when it succeeded), or
 *   b) a single-use ?token= query parameter consumed from the streamToken store.
 *
 * Usage: mount on individual stream routes AFTER the global apiKeyMiddleware.
 *
 *   router.get("/stream/transactions/:id", requireStreamAuth, handler);
 *
 * When REQUIRE_API_KEY is false the middleware is a no-op so non-authenticated
 * deployments are unaffected.
 */

const streamToken = require("../services/streamToken");

/**
 * Derive the client IP from the request.
 * @param {import("express").Request} req
 * @returns {string|null}
 */
function clientIp(req) {
  return req.ip || (req.socket && req.socket.remoteAddress) || null;
}

/**
 * Whether IP binding is enabled (mirrors the setting in auth.js).
 * @returns {boolean}
 */
function ipBindingEnabled() {
  return process.env.STREAM_TOKEN_BIND_IP !== "false";
}

/**
 * Express middleware. Passes when:
 *   - REQUIRE_API_KEY is not "true" (auth is off globally)
 *   - The request already has a valid API key (req.apiKeyHash is set by
 *     the global apiKeyMiddleware that ran earlier in the chain)
 *   - A valid, unexpired, unused ?token= is present and can be consumed
 *
 * Returns 401 otherwise.
 *
 * @type {import("express").RequestHandler}
 */
const requireStreamAuth = (req, res, next) => {
  // Auth is globally off — nothing to enforce.
  if (process.env.REQUIRE_API_KEY !== "true") return next();

  // A validated API key was already accepted by the global middleware.
  if (req.apiKeyHash) return next();

  // Try the single-use ?token= query parameter.
  const rawToken = req.query.token;
  if (rawToken && typeof rawToken === "string") {
    const ip = ipBindingEnabled() ? clientIp(req) : null;
    if (streamToken.consume(rawToken, ip)) {
      return next();
    }
  }

  return res.status(401).json({
    success: false,
    error: {
      type: "InvalidStreamToken",
      message:
        "A valid API key (X-API-Key header) or a single-use stream token " +
        "(?token=) is required to access this stream.",
    },
  });
};

module.exports = requireStreamAuth;
