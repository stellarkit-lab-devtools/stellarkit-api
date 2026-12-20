const express = require("express");

// ── Constants ─────────────────────────────────────────────────────────────────

const DEFAULT_MAX_KB = 10;

/**
 * Resolve the maximum allowed request body size in kilobytes.
 *
 * Priority:
 *   1. MAX_BODY_SIZE_KB  — numeric KB value (e.g. "10")
 *   2. MAX_BODY_SIZE     — legacy size string  (e.g. "10kb", "1mb")
 *   3. Hard default      — 10 KB
 *
 * @returns {{ kb: number, expressLimit: string }}
 */
function resolveLimit() {
  // MAX_BODY_SIZE_KB takes priority — plain kilobyte number
  const kbEnv = process.env.MAX_BODY_SIZE_KB;
  if (kbEnv !== undefined && kbEnv !== "") {
    const parsed = parseFloat(kbEnv);
    if (!isNaN(parsed) && parsed > 0) {
      return { kb: parsed, expressLimit: `${parsed}kb` };
    }
  }

  // Legacy MAX_BODY_SIZE string — parse unit to derive KB equivalent
  const legacyEnv = process.env.MAX_BODY_SIZE;
  if (legacyEnv !== undefined && legacyEnv !== "") {
    const normalized = String(legacyEnv).trim().toLowerCase();
    const mbMatch = normalized.match(/^([0-9]*\.?[0-9]+)mb$/);
    if (mbMatch) {
      const kb = parseFloat(mbMatch[1]) * 1024;
      return { kb, expressLimit: normalized };
    }
    const kbMatch = normalized.match(/^([0-9]*\.?[0-9]+)kb$/);
    if (kbMatch) {
      return { kb: parseFloat(kbMatch[1]), expressLimit: normalized };
    }
    const bMatch = normalized.match(/^([0-9]+)b?$/);
    if (bMatch) {
      const kb = parseInt(bMatch[1], 10) / 1024;
      return { kb, expressLimit: `${bMatch[1]}b` };
    }
  }

  return { kb: DEFAULT_MAX_KB, expressLimit: `${DEFAULT_MAX_KB}kb` };
}

const { kb: MAX_KB, expressLimit: EXPRESS_LIMIT } = resolveLimit();
const limit = resolveLimit();
const requestBodySizeLimit = limit.expressLimit;
const MAX_BODY_SIZE = limit.expressLimit;
const MAX_BODY_SIZE_KB = limit.kb;

// Capture raw body for webhook signature verification. The declared body
// encoding is client-controlled; decode defensively so an exotic charset or
// encoding fails in the parser's own typed error path instead of throwing
// inside this verify callback.
const jsonParser = express.json({
  limit: EXPRESS_LIMIT,
  verify: (req, res, buf, encoding) => {
    try {
      req.rawBody = buf.toString(encoding || "utf8");
    } catch (_) {
      req.rawBody = buf.toString("utf8");
    }
  },
});

/**
 * Pre-parse guard for declared charsets and content encodings.
 *
 * body-parser's charset/encoding rejection is not reachable for every
 * client-supplied header combination, so the guarantee is enforced here:
 * a JSON body declaring an unsupported charset, or a Content-Encoding the
 * server cannot inflate, is rejected with the parser's own typed error
 * shapes (charset.unsupported / encoding.unsupported at status 415) which
 * the central error handler maps to UnsupportedMediaType.
 */
const SUPPORTED_BODY_CHARSETS = new Set(["utf-8", "utf8", "utf-16", "utf-16le", "utf-16be"]);
const SUPPORTED_CONTENT_ENCODINGS = new Set(["", "identity", "gzip", "deflate"]);

function makeUnsupportedBodyError(type) {
  const err = new Error(
    type === "charset.unsupported"
      ? "The request declares a charset the JSON body parser does not support."
      : "The request declares a content encoding the body parser does not support."
  );
  err.type = type;
  err.status = 415;
  err.statusCode = 415;
  return err;
}

function guardDeclaredBodyEncoding(req, res, next) {
  const contentTypeHeader = req.headers["content-type"];
  if (typeof contentTypeHeader === "string" && contentTypeHeader.toLowerCase().includes("json")) {
    const charsetMatch = contentTypeHeader.match(/charset=([^;\s]+)/i);
    if (charsetMatch) {
      const charset = charsetMatch[1].replace(/^"|"$/g, "").toLowerCase();
      if (!SUPPORTED_BODY_CHARSETS.has(charset)) {
        return next(makeUnsupportedBodyError("charset.unsupported"));
      }
    }
  }

  const contentEncoding = req.headers["content-encoding"];
  if (typeof contentEncoding === "string") {
    const encoding = contentEncoding.trim().toLowerCase();
    if (!SUPPORTED_CONTENT_ENCODINGS.has(encoding)) {
      return next(makeUnsupportedBodyError("encoding.unsupported"));
    }
  }

  return next();
}

const bodySizeLimit = (req, res, next) => {
  guardDeclaredBodyEncoding(req, res, (guardError) => {
    if (guardError) return next(guardError);
    return jsonParser(req, res, next);
  });
};

module.exports = bodySizeLimit;

/**
 * The resolved Express-compatible limit string (e.g. "10kb").
 * Exported so tests can assert the correct value is in use.
 */
module.exports.MAX_BODY_SIZE = limit.expressLimit;

/**
 * The resolved limit in kilobytes as a number.
 * Exported for use in error messages and tests.
 */
module.exports.MAX_BODY_SIZE_KB = limit.kb;
