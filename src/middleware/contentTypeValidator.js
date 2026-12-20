/**
 * Content-Type validation middleware.
 *
 * All state-changing requests (POST and PATCH) must declare
 * `Content-Type: application/json`. Requests that omit the header or supply
 * a different media type are rejected with HTTP 415 Unsupported Media Type
 * before the body is parsed or any route handler runs.
 *
 * GET, DELETE, and other non-mutating methods are unaffected.
 *
 * The rejection uses the standard error envelope (with docsUrl and requestId)
 * so clients receive the same shape as every other typed error. Messages are
 * static: request headers are client-controlled and are never echoed back in
 * full.
 */

const { withDocsUrl } = require("../utils/errorTypes");
const metrics = require("../services/metrics");

const BODY_METHODS = new Set(["POST", "PATCH"]);

/** Shorten a client-supplied media type so it cannot flood the message. */
function clipMediaType(value) {
  const text = String(value).trim();
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

function contentTypeValidator(req, res, next) {
  if (!BODY_METHODS.has(req.method)) {
    return next();
  }

  if (req.is("application/json")) {
    return next();
  }

  const rawHeader = req.headers["content-type"];
  const hasHeader = rawHeader !== undefined && String(rawHeader).trim() !== "";
  const message = hasHeader
    ? `Content-Type "${clipMediaType(rawHeader)}" is not supported. Send Content-Type: application/json.`
    : "Content-Type header is missing. POST and PATCH requests must send Content-Type: application/json.";

  const error = {
    type: "UnsupportedMediaType",
    message,
    suggestion: "Send the JSON body with Content-Type: application/json.",
  };
  withDocsUrl(error);

  metrics.incrementError(415);

  return res.status(415).json({
    success: false,
    error,
    requestId: req.requestId || null,
  });
}

module.exports = contentTypeValidator;
