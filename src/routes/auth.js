/**
 * POST /auth/stream-token
 *
 * Issues a short-lived, single-use stream token for browser clients that
 * cannot send X-API-Key on EventSource or WebSocket connections.
 *
 * Authentication: requires a valid X-API-Key header (enforced by the global
 * apiKeyMiddleware, which runs before this route is reached when
 * REQUIRE_API_KEY=true; when REQUIRE_API_KEY=false the endpoint is still
 * mounted and callable, but no API key is required).
 *
 * Response:
 *   201 { success: true, data: { token, expiresAt } }
 *   429 when the per-key cap (50 unexpired tokens) is reached
 */

const express = require("express");
const crypto = require("crypto");
const router = express.Router();
const streamToken = require("../services/streamToken");
const logger = require("../utils/logger");

/**
 * Derive the client IP, respecting Express's trust-proxy setting.
 * Falls back to the socket address when req.ip is unavailable.
 *
 * @param {import("express").Request} req
 * @returns {string|null}
 */
function clientIp(req) {
  return req.ip || (req.socket && req.socket.remoteAddress) || null;
}

/**
 * Derive a stable key hash from the request so issued tokens are bucketed
 * per API key. When no key was presented (REQUIRE_API_KEY=false) we fall
 * back to the client IP as the bucket identifier.
 *
 * The global apiKeyMiddleware already validated and stored the raw key hash
 * on req.apiKeyHash when REQUIRE_API_KEY=true; we reuse it here to avoid
 * re-hashing. When it is absent we hash the IP.
 *
 * @param {import("express").Request} req
 * @returns {string} hex SHA-256 hash
 */
function resolveKeyHash(req) {
  if (req.apiKeyHash) return req.apiKeyHash;
  // Fallback: bucket by IP when auth is off
  const ip = clientIp(req) || "unknown";
  return crypto.createHash("sha256").update(ip).digest("hex");
}

/**
 * Whether IP binding is enabled.
 * Disabled only when STREAM_TOKEN_BIND_IP is explicitly "false".
 */
function ipBindingEnabled() {
  return process.env.STREAM_TOKEN_BIND_IP !== "false";
}

// POST /auth/stream-token
router.post("/stream-token", (req, res) => {
  try {
    const keyHash = resolveKeyHash(req);
    const ip = ipBindingEnabled() ? clientIp(req) : null;

    const { token, expiresAt } = streamToken.issue({ keyHash, ip });

    logger.info(
      { keyHash: keyHash.slice(0, 8) + "…", ip: ip || "unbound" },
      "Stream token issued"
    );

    return res.status(201).json({
      success: true,
      data: { token, expiresAt },
    });
  } catch (err) {
    if (err.code === "TOKEN_CAP_EXCEEDED") {
      return res.status(429).json({
        success: false,
        error: {
          type: "TokenCapExceeded",
          message: err.message,
        },
      });
    }
    logger.error({ err }, "Failed to issue stream token");
    return res.status(500).json({
      success: false,
      error: { type: "InternalError", message: "Failed to issue stream token." },
    });
  }
});

module.exports = router;
