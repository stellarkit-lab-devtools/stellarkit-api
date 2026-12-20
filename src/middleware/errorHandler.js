/**
 * Centralised error handler middleware.
 * Formats Horizon / Stellar SDK errors into consistent JSON responses.
 * All non-Horizon errors are wrapped in StellarKitError for consistency.
 */
const redactSeeds = require("../utils/redactSeeds");
const logger = require("../utils/logger");
const i18n = require("./i18n");
const { translateHorizonError } = require("../utils/horizonErrors");
const { mapHorizonErrorToStatus } = require("../utils/horizonStatusMapper");
const StellarKitError = require("../utils/StellarKitError");
const {
  HORIZON_TIMEOUT_MESSAGE,
  HORIZON_TIMEOUT_SUGGESTION,
  isHorizonTimeoutError,
  makeHorizonTimeoutError,
} = require("../utils/errors");
const { NETWORK } = require("../config/stellar");
const metrics = require("../services/metrics");
const { withDocsUrl } = require("../utils/errorTypes");

/**
 * Returns true when the application is running in production mode.
 * Used to gate whether internal error details are included in responses.
 */
function isProduction() {
  return process.env.NODE_ENV === "production";
}

/**
 * Strips internal implementation details from a message string when running
 * in production.
 *
 * Removes Windows/POSIX absolute file paths and V8 stack-frame lines; when
 * either is present the generic fallback is returned instead. In
 * non-production environments the message is returned unchanged.
 *
 * @param {string} message - Raw error message that may contain internals.
 * @param {string} [fallback="An unexpected error occurred."] - Safe fallback for production.
 * @returns {string} Sanitised message.
 */
function sanitizeMessage(message, fallback = "An unexpected error occurred.") {
  if (!isProduction()) return message;
  if (!message || typeof message !== "string") return fallback;

  const hasFilePath = /([A-Za-z]:\\[^\s]+|\/[^\s]*\/[^\s]+)/.test(message);
  const hasStackFrame = /^\s+at\s+/m.test(message);

  if (hasFilePath || hasStackFrame) return fallback;
  return message;
}

/**
 * Logs 4xx and 5xx responses using the structured logger.
 * Suppressed when NODE_ENV=test to keep test output clean.
 *
 * @param {number} status - HTTP status code
 * @param {import('express').Request} req - Express request object
 * @param {string} message - Human-readable error message
 */
function logError(status, req, message) {
  if (process.env.NODE_ENV === "test") return;
  if (status >= 400) {
    const requestId = req.requestId || "-";
    const logLevel = status >= 500 ? "error" : "warn";
    logger[logLevel](
      {
        requestId,
        method: req.method,
        path: redactSeeds(req.path),
        status,
      },
      message
    );
  }
}

/**
 * Send an error response AND record the status code in the metrics service.
 * Also tracks the error per-endpoint (route + method combination).
 *
 * @param {import('express').Response} res
 * @param {number} status
 * @param {object} body
 */
function errorResponse(res, status, body) {
  // Every error body gets a docs link; all other fields remain unchanged.
  withDocsUrl(body && body.error);

  metrics.incrementError(status);

  // Track error per endpoint (route + method combination)
  const req = res.req;
  if (req) {
    const method = req.method;
    // Use the Express matched route pattern when available so dynamic segments
    // like /account/:id are grouped together rather than tracked per unique ID.
    const routePattern = (req.route && req.route.path)
      ? (req.baseUrl || "") + req.route.path
      : req.path;
    metrics.incrementErrorByEndpoint(method, routePattern, status);
  }

  // Apply i18n translations to error messages
  const translatedBody = req ? withTranslations(body, req) : body;

  return res.status(status).json(translatedBody);
}

const ACCOUNT_MERGE_FAILURES = {
  op_does_not_exist: {
    message: "Account merge failed because the destination account does not exist.",
    suggestion:
      "Use an existing funded destination account (G...) before retrying the merge.",
  },
  op_malformed: {
    message: "Account merge failed because the operation payload is malformed.",
    suggestion:
      "Check source/destination values and rebuild the transaction with a valid accountMerge operation.",
  },
  op_dest_full: {
    message: "Account merge failed because the destination account cannot accept additional reserves or entries.",
    suggestion:
      "Free capacity on the destination account (remove subentries or use a different destination) and try again.",
  },
};

/**
 * Picks the most specific result code from Horizon's extras.result_codes.
 * Prefers the transaction code, falling back to the first operation code.
 */
function pickMostSpecificResultCode(result_codes) {
  if (!result_codes) return null;
  if (typeof result_codes.transaction === "string") {
    return result_codes.transaction;
  }
  if (Array.isArray(result_codes.operations) && result_codes.operations.length > 0) {
    return result_codes.operations[0];
  }
  return null;
}

/**
 * Returns true if the Horizon error is a transaction submission failure
 * (i.e. the network accepted the request but the transaction itself failed).
 */
function isTransactionSubmissionFailure(horizonError) {
  return (horizonError &&
    horizonError.type &&
    typeof horizonError.type === "string" &&
    horizonError.type.includes("transaction_failed")
  );
}

/**
 * Returns true when err is a network-level connection failure to Horizon.
 */
function isConnectionError(err) {
  if (!err) return false;
  const code = err.code || (err.cause && err.cause.code);
  if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "ECONNRESET") return true;
  const msg = (err.message || "").toLowerCase();
  return msg.includes("econnrefused") || msg.includes("enotfound");
}

/**
 * Returns true when a Horizon 404 is for an offer endpoint
 * (e.g. GET /offers/123 returned Not Found).
 */
function isOfferNotFoundError(err) {
  if (!err || !err.response) return false;
  const { status, config } = err.response;
  if (status !== 404) return false;
  const url = (config && config.url) || "";
  return url.includes("/offers/");
}

/**
 * Builds a normalised error body for a transaction submission failure.
 */
function buildTransactionSubmissionFailedError(horizonError) {
  const resultCodes = horizonError.extras && horizonError.extras.result_codes
    ? horizonError.extras.result_codes
    : {};
  const resultCode = pickMostSpecificResultCode(resultCodes);
  const humanMessage = resultCode ? translateHorizonError(resultCode) : null;

  return {
    type: "TransactionSubmissionFailed",
    title: horizonError.title || "Transaction Failed",
    detail: horizonError.detail || "The transaction was rejected by the Stellar network.",
    message: humanMessage || horizonError.detail || "The transaction was rejected by the Stellar network.",
    resultCodes,
    ...(resultCode ? { code: resultCode } : {}),
  };
}

/**
 * Injects requestId from the request into the response body.
 */
function withRequestId(body, req) {
  return { ...body, requestId: req.requestId || null };
}

/**
 * Add translated message and suggestion to error body if i18n is available.
 * Falls back to original values if translation fails or i18n not set.
 */
function withTranslations(body, req) {
  if (!req.i18n || !req.i18n.t) {
    return body;
  }

  const error = body && body.error;
  if (!error || !error.type) {
    return body;
  }

  const translated = req.i18n.t(error.type);
  if (translated && translated.message) {
    error.message = translated.message;
  }
  if (translated && translated.suggestion) {
    error.suggestion = translated.suggestion;
  }

  return body;
}

/**
 * Resolve the effective body-size limit in kilobytes for error messages.
 *
 * Mirrors src/middleware/bodySizeLimit.js resolution order:
 *   MAX_BODY_SIZE_KB (numeric) → MAX_BODY_SIZE (legacy string) → 10 KB.
 *
 * @returns {number}
 */
function resolveMaxBodyKb() {
  const kbEnv = process.env.MAX_BODY_SIZE_KB;
  if (kbEnv !== undefined && kbEnv !== "") {
    const parsed = parseFloat(kbEnv);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  const legacy = process.env.MAX_BODY_SIZE;
  if (legacy !== undefined && legacy !== "") {
    const normalized = String(legacy).trim().toLowerCase();
    const mb = normalized.match(/^([0-9]*\.?[0-9]+)mb$/);
    if (mb) return parseFloat(mb[1]) * 1024;
    const kb = normalized.match(/^([0-9]*\.?[0-9]+)kb$/);
    if (kb) return parseFloat(kb[1]);
  }
  return 10;
}

/**
 * True when the error was raised because the client disconnected before the
 * request finished (body-parser "request.aborted" or a socket reset). These
 * must never produce a response: the peer is gone.
 */
function isAbortedRequest(err, req) {
  if (req && req.aborted === true) return true;
  if (!err) return false;
  if (err.type === "request.aborted") return true;
  const code = err.code || (err.cause && err.cause.code);
  return code === "ECONNRESET";
}

/**
 * Classify body-parser / JSON body errors into the fixed envelope responses
 * mandated by the API contract.
 *
 * Messages are static strings: the parser's own message embeds raw body
 * fragments and byte positions, and the request body itself may contain
 * attacker-controlled content — neither may be echoed back to the client.
 *
 * @param {Error} err
 * @returns {{ status: number, type: string, message: string, suggestion: string } | null}
 */
function classifyBodyParserError(err) {
  if (!err) return null;

  const type = err.type;
  const status = err.status || err.statusCode;

  // Malformed / truncated JSON payloads.
  if (
    type === "entity.parse.failed" ||
    (err instanceof SyntaxError && status === 400)
  ) {
    return {
      status: 400,
      type: "InvalidJson",
      message: "Request body is not valid JSON.",
      suggestion: "Send a well-formed JSON document with Content-Type application/json.",
    };
  }

  // Unsupported charset or content encoding (body-parser 415s).
  if (type === "charset.unsupported" || type === "encoding.unsupported" || status === 415) {
    return {
      status: 415,
      type: "UnsupportedMediaType",
      message: "The request media type, charset, or content encoding is not supported.",
      suggestion: "Send Content-Type application/json with charset utf-8 and no Content-Encoding.",
    };
  }

  // Oversized request bodies.
  if (type === "entity.too.large" || status === 413) {
    const maxKb = resolveMaxBodyKb();
    return {
      status: 413,
      type: "PayloadTooLarge",
      message: `Request body exceeds the maximum allowed size of ${maxKb}KB.`,
      suggestion: `Reduce the request body to ${maxKb}KB or less.`,
    };
  }

  return null;
}

function errorHandler(err, req, res, next) {
  // Aborted requests: the client is gone, so no response is produced and the
  // event is only logged at debug level (never warn/error, never a stack).
  if (isAbortedRequest(err, req)) {
    logger.debug(
      {
        requestId: (req && req.requestId) || "-",
        method: req && req.method,
        path: req && redactSeeds(req.path),
      },
      "Client aborted the request before it completed."
    );
    if (res && !res.headersSent && typeof res.destroy === "function") {
      res.destroy();
    }
    return;
  }

  // Body-parser failures: malformed JSON, unsupported charset/encoding and
  // oversized bodies all map to typed envelope errors with fixed messages.
  const bodyParserFailure = classifyBodyParserError(err);
  if (bodyParserFailure) {
    logError(bodyParserFailure.status, req, bodyParserFailure.message);
    return errorResponse(res, bodyParserFailure.status, withRequestId({
      success: false,
      error: {
        type: bodyParserFailure.type,
        message: bodyParserFailure.message,
        suggestion: bodyParserFailure.suggestion,
      },
    }, req));
  }

  // Errors whose message clearly indicates an upstream timeout degrade to the
  // documented HorizonTimeout envelope rather than a generic 500/503. The
  // match is deliberately narrow ("network timeout" / explicit Horizon
  // timeouts) so unrelated messages containing the word "timeout" keep their
  // existing typed mappings.
  const rawMessage = err && typeof err.message === "string" ? err.message : "";
  if (
    /^network timeout$/i.test(rawMessage.trim()) ||
    /horizon.*(timeout|timed out)/i.test(rawMessage)
  ) {
    // Promote plain timeout-looking failures onto the typed HorizonTimeout
    // path below (which owns the canonical body shape and status).
    err.isHorizonTimeout = true;
  }

  if (isConnectionError(err)) {
    const ske = new StellarKitError(
      "Unable to connect to the Stellar Horizon node.",
      503,
      "HorizonUnavailable",
      null,
      "Check your HORIZON_URL and verify the node is reachable. See https://status.stellar.org for network status."
    );
    logError(503, req, ske.message);
    return errorResponse(res, 503, withRequestId({
      success: false,
      error: ske.toJSON(),
    }, req));
  }

  if (err?.isOfferNotFound || isOfferNotFoundError(err)) {
    const offerId = err?.offerId || "unknown";
    const message = `Offer '${offerId}' was not found on the Stellar ${NETWORK} network.`;
    const ske = new StellarKitError(
      message,
      404,
      "OfferNotFound",
      null,
      "The offer may have already been filled, cancelled, or the offer ID may be incorrect."
    );
    logError(404, req, ske.message);
    return errorResponse(res, 404, withRequestId({
      success: false,
      error: ske.toJSON(),
    }, req));
  }

  // Horizon errors returned from horizon-client / Stellar SDK
  if (err && err.response && err.response.data) {
    const horizonError = err.response.data;
    const extras = horizonError.extras !== undefined ? horizonError.extras : null;

    const resultCode = pickMostSpecificResultCode(horizonError?.extras?.result_codes);

    // Handle op_low_reserve as a specific InsufficientReserve error
    if (resultCode === "op_low_reserve") {
      const status = mapHorizonErrorToStatus(resultCode) ?? 422;
      const body = {
        success: false,
        error: {
          type: "InsufficientReserve",
          message: "Account does not have enough XLM to cover the minimum reserve requirement.",
          suggestion: "Fund the account with additional XLM. Each account requires a base reserve of 1 XLM plus 0.5 XLM per subentry.",
        },
      };
      logError(status, req, body.error.message);
      return errorResponse(res, status, withRequestId(body, req));
    }

    const mappedStatus = mapHorizonErrorToStatus(resultCode);
    const status = mappedStatus ?? err.response.status ?? 400;

    if (isTransactionSubmissionFailure(horizonError)) {
      const body = buildTransactionSubmissionFailedError(horizonError);
      logError(status, req, body.message);
      return errorResponse(res, status, withRequestId({ success: false, error: body }, req));
    }

    const message = horizonError.detail || horizonError.title || "Horizon Error";
    const code = resultCode;
    const humanMessage = code ? translateHorizonError(code) : null;
    logError(status, req, message);

    const body = {
      success: false,
      error: {
        type: "HorizonError",
        title: horizonError.title || "Horizon Error",
        detail: message,
        status: err.response.status,
        extras,
      },
    };

    if (code) {
      body.error.code = code;
      if (humanMessage && typeof humanMessage === "string" && humanMessage.length > 0) {
        body.error.message = humanMessage;
      }
    }

    return errorResponse(res, status, withRequestId(body, req));
  }

  // StellarKitError instances — already structured
  if (err instanceof StellarKitError) {
    logError(err.statusCode, req, err.message);
    return errorResponse(res, err.statusCode, withRequestId({
      success: false,
      error: err.toJSON(),
    }, req));
  }
  // ReferenceError and TypeError — catch runtime exceptions
  if (err instanceof ReferenceError || err instanceof TypeError) {
    logError(500, req, err.message);
    return errorResponse(res, 500, withRequestId({
      success: false,
      error: {
        type: "InternalError",
        title: "Internal Server Error",
        // Runtime exception text can embed internals; production always
        // substitutes the generic fallback detail.
        detail: isProduction() ? "An unexpected error occurred." : err.message,
      },
    }, req));
  }
// AccountNotFound errors (Horizon 404 on account lookup)
  // TransactionNotFound errors (Horizon 404 on transaction lookup)
  if (err.isTransactionNotFound) {
    logError(404, req, err.message);
    return errorResponse(res, 404, withRequestId({
      success: false,
      error: {
        type: "NotFound",
        message: err.message,
        suggestion: "Verify the transaction hash is correct and exists on the network.",
      },
    }, req));
  }

  // AccountNotFound errors (Horizon 404 on account lookup)
  if (err.isAccountNotFound) {
    logError(404, req, err.message);
    return errorResponse(res, 404, withRequestId({
      success: false,
      error: {
        type: "AccountNotFound",
        message: err.message,
        suggestion:
          "Verify the account address is correct and that the account has been funded.",
      },
    }, req));
  }

  // AssetNotFound errors (asset lookup returned no results)
  if (err.isAssetNotFound) {
    logError(404, req, err.message);
    return errorResponse(res, 404, withRequestId({
      success: false,
      error: {
        type: "AssetNotFound",
        message: err.message,
        suggestion:
          "Verify the asset code and issuer address are correct.",
      },
    }, req));
  }

  // TrustlineNotFound errors — specific asset trustline missing on an account
  if (err.isTrustlineNotFound) {
    logError(404, req, err.message);
    return errorResponse(res, 404, withRequestId({
      success: false,
      error: {
        type: "TrustlineNotFound",
        message: err.message,
        suggestion:
          "The account must establish a trustline before holding this asset.",
      },
    }, req));
  }

  // LiquidityPoolNotFound errors (Horizon 404 on pool lookup)
  if (err.isLiquidityPoolNotFound) {
    logError(404, req, err.message);
    return errorResponse(res, 404, withRequestId({
      success: false,
      error: {
        type: "LiquidityPoolNotFound",
        message: err.message,
        suggestion:
          "Verify the pool ID is correct and that the pool has not been dissolved.",
      },
    }, req));
  }

  // TomlFetchFailed errors — issuer's stellar.toml could not be fetched
  // (network error, missing file, or invalid format)
  if (err.isTomlFetchFailed) {
    logError(502, req, err.message);
    return errorResponse(res, 502, withRequestId({
      success: false,
      error: {
        type: "TomlFetchFailed",
        message: err.message,
        suggestion:
          "Verify the issuer has a valid stellar.toml at their home domain. See https://developers.stellar.org/docs/issuing-assets/publishing-asset-info for requirements.",
      },
    }, req));
  }

  // InvalidAsset errors — thrown by validateAsset(code, issuer)
  if (err.isInvalidAsset) {
    logError(400, req, err.message);
    const invalidAssetBody = {
      type: "InvalidAsset",
      message: err.message,
      suggestion: err.suggestion ?? null,
    };
    return errorResponse(res, 400, withRequestId({
      success: false,
      error: invalidAssetBody,
    }, req));
  }

  // InvalidAccountId errors — thrown by validateAccountId(id)
  if (err.isInvalidAccountId) {
    logError(400, req, err.message);
    return errorResponse(res, 400, withRequestId({
      success: false,
      error: {
        type: "InvalidAccountId",
        message: err.message,
        suggestion: err.suggestion,
        details: err.details,
      },
    }, req));
  }

  // InvalidTransactionHash errors — thrown by validateTransactionHash(hash)
  if (err.isInvalidTransactionHash) {
    logError(400, req, err.message);
    const invalidHashBody = {
      type: "InvalidTransactionHash",
      message: err.message,
    };
    if (err.suggestion !== undefined && err.suggestion !== null) {
      invalidHashBody.suggestion = err.suggestion;
    }
    return errorResponse(res, 400, withRequestId({
      success: false,
      error: invalidHashBody,
    }, req));
  }

  // InvalidCursor errors — thrown by validateCursor(cursor)
  if (err.isInvalidCursor) {
    logError(400, req, err.message);
    const invalidCursorBody = {
      type: "InvalidCursor",
      message: err.message,
      suggestion: err.suggestion || "Use the cursor returned in the previous response.",
    };
    return errorResponse(res, 400, withRequestId({
      success: false,
      error: invalidCursorBody,
    }, req));
  }

  // InvalidLimit errors — thrown by validateLimit(limit, max)
  if (err.isInvalidLimit) {
    const max = Number.isInteger(err.maxLimit) && err.maxLimit > 0 ? err.maxLimit : 100;
    const message = `limit must be a number between 1 and ${max}.`;
    logError(400, req, message);
    const invalidLimitBody = {
      type: "InvalidLimit",
      message,
      suggestion: err.suggestion || "Provide a valid integer for the limit parameter, e.g. ?limit=20",
      ...(err.receivedValue !== undefined ? { receivedValue: err.receivedValue } : {}),
    };
    return errorResponse(res, 400, withRequestId({
      success: false,
      error: invalidLimitBody,
    }, req));
  }

  // HorizonTimeout errors — Horizon did not respond in time
  if (isHorizonTimeoutError(err)) {
    logError(504, req, HORIZON_TIMEOUT_MESSAGE);
    return errorResponse(res, 504, withRequestId({
      success: false,
      error: {
        type: "HorizonTimeout",
        message: HORIZON_TIMEOUT_MESSAGE,
        suggestion: HORIZON_TIMEOUT_SUGGESTION,
      },
    }, req));
  }

  // ValidationError — duck-typed validation failures (isValidation flag)
  if (err.isValidation) {
    logError(400, req, err.message);
    const validationBody = {
      type: "ValidationError",
      message: err.message,
    };
    if (err.details !== undefined) validationBody.details = err.details;
    if (err.field !== undefined) validationBody.field = err.field;
    if (err.receivedValue !== undefined) validationBody.receivedValue = err.receivedValue;
    if (err.expectedFormat !== undefined) {
      validationBody.expectedFormat = err.expectedFormat;
      validationBody.suggestion = `Expected format: ${err.expectedFormat}`;
    }
    return errorResponse(res, 400, withRequestId({
      success: false,
      error: validationBody,
    }, req));
  }

  // InsufficientXLMReserve — account lacks required XLM reserve
  if (err.isInsufficientXLMReserve) {
    const body = {
      type: "ServerError",
      message: err.message,
    };
    if (err.suggestion) body.suggestion = err.suggestion;
    logError(500, req, err.message);
    return errorResponse(res, 500, withRequestId({
      success: false,
      error: body,
    }, req));
  }

  // Fallback for any other error — statusCode takes precedence over status.
  // Typed/status-carrying errors keep their (already safe) message in every
  // environment; untyped plain Errors degrade to the generic fallback in
  // production so arbitrary internals can never reach a client.
  const status = err.statusCode || err.status || 500;
  const typedError = Boolean(err.type || err.statusCode || err.status);
  const message = typedError
    ? err.message || "Internal Server Error"
    : sanitizeMessage(err.message || "Internal Server Error");
  logError(status, req, err.message || "Internal Server Error");
  const errorBody = {
    type: err.type || "ServerError",
    message,
  };
  if (err.suggestion !== undefined && err.suggestion !== null) {
    errorBody.suggestion = err.suggestion;
  }
  return errorResponse(res, status, withRequestId({
    success: false,
    error: errorBody,
  }, req));
}

// Export the middleware
module.exports = errorHandler;