/**
 * Maintenance mode middleware.
 *
 * When MAINTENANCE_MODE=true every route except /health returns 503 with a
 * MaintenanceMode error body and a Retry-After header. /health still returns
 * 200 but gains a `maintenance: true` field so load balancers can distinguish
 * the state without a full probe.
 *
 * Environment variables:
 *   MAINTENANCE_MODE                 — "true" to enable. Default: false.
 *   MAINTENANCE_MESSAGE              — Human-readable message, truncated to
 *                                      200 chars and stripped of control chars.
 *   MAINTENANCE_RETRY_AFTER_SECONDS  — Retry-After header value in seconds.
 *                                      Default: 300.
 */

const DEFAULT_MESSAGE =
  "The service is temporarily unavailable for scheduled maintenance.";
const MAX_MESSAGE_LENGTH = 200;
const DEFAULT_RETRY_AFTER = 300;

/**
 * Strip control characters (code < 32 except \t, and 127) then truncate.
 *
 * @param {string} raw
 * @returns {string}
 */
function sanitizeMessage(raw) {
  if (!raw || typeof raw !== "string") return DEFAULT_MESSAGE;
  // Remove control chars except horizontal tab (\x09)
  const cleaned = raw.replace(/[\x00-\x08\x0A-\x1F\x7F]/g, "");
  return cleaned.slice(0, MAX_MESSAGE_LENGTH);
}

/** Re-reads env on each call so tests can toggle without restarting. */
function isMaintenanceMode() {
  return process.env.MAINTENANCE_MODE === "true";
}

function getMaintenanceMessage() {
  const msg = sanitizeMessage(process.env.MAINTENANCE_MESSAGE);
  return msg || DEFAULT_MESSAGE;
}

function getRetryAfter() {
  const parsed = parseInt(process.env.MAINTENANCE_RETRY_AFTER_SECONDS, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RETRY_AFTER;
}

/**
 * Express middleware.
 * /health passes through with req.maintenanceMode = true so the handler can
 * add the field to its response. All other paths receive 503.
 */
function maintenanceMiddleware(req, res, next) {
  if (!isMaintenanceMode()) return next();

  if (req.path === "/health") {
    req.maintenanceMode = true;
    return next();
  }

  const retryAfter = getRetryAfter();
  res.set("Retry-After", String(retryAfter));
  return res.status(503).json({
    success: false,
    error: {
      type: "MaintenanceMode",
      message: getMaintenanceMessage(),
    },
  });
}

module.exports = {
  maintenanceMiddleware,
  sanitizeMessage,
  isMaintenanceMode,
  getMaintenanceMessage,
  getRetryAfter,
};
