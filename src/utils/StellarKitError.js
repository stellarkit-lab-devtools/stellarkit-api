/**
 * Custom error class for consistent error handling across the StellarKit API.
 *
 * Extends the native Error class with additional fields for HTTP status,
 * machine-readable type, optional detail, and an optional suggestion.
 *
 * @example
 * throw new StellarKitError("Account not found", 404, "NotFound", "The requested Stellar account does not exist.", "Check the public key and try again.");
 */
const ERROR_BRAND = Symbol.for("stellarkit.error");

class StellarKitError extends Error {
  /**
   * @param {string} message - Human-readable error message.
   * @param {number} statusCode - HTTP status code (e.g. 400, 404, 500).
   * @param {string} type - Machine-readable error type (e.g. "ValidationError", "NotFound").
   * @param {string} [detail] - Optional detailed explanation of the error.
   * @param {string} [suggestion] - Optional suggestion for how to resolve the error.
   * @param {object} [options] - Optional extra fields.
   * @param {unknown} [options.cause] - Original error that caused this one.
   * @param {string} [options.requestId] - Request identifier associated with the error.
   * @param {number} [options.retryAfter] - Seconds to wait before retrying.
   */
  constructor(message, statusCode, type, detail, suggestion, options = {}) {
    const { cause, requestId, retryAfter } = options || {};
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "StellarKitError";
    this.statusCode = statusCode;
    this.type = type;
    this.detail = detail || null;
    this.suggestion = suggestion || null;
    if (requestId !== undefined) this.requestId = requestId;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
    if (cause !== undefined) this.cause = cause;

    Object.defineProperty(this, ERROR_BRAND, {
      value: true,
      enumerable: false,
      writable: false,
      configurable: false,
    });
  }

  /**
   * Serialize the error to a plain object suitable for JSON responses.
   *
   * Only fields that exist are included. The stack and cause are excluded
   * unless explicitly requested via options.
   *
   * @param {object} [options]
   * @param {boolean} [options.includeStack=false] - Include the stack trace.
   * @param {boolean} [options.includeCause=false] - Include the serialized cause.
   * @returns {{ name?: string, type?: string, message?: string, status?: number, requestId?: string, retryAfter?: number, stack?: string, cause?: unknown }}
   */
  toJSON(options = {}) {
    const { includeStack = false, includeCause = false } = options || {};
    const obj = {};
    if (this.name !== undefined) obj.name = this.name;
    if (this.type !== undefined) obj.type = this.type;
    if (this.message !== undefined) obj.message = this.message;
    if (this.statusCode !== undefined) obj.status = this.statusCode;
    if (this.requestId !== undefined) obj.requestId = this.requestId;
    if (this.retryAfter !== undefined) obj.retryAfter = this.retryAfter;
    if (includeStack && this.stack !== undefined) obj.stack = this.stack;
    if (includeCause && this.cause !== undefined) {
      obj.cause =
        this.cause && typeof this.cause.toJSON === "function"
          ? this.cause.toJSON(options)
          : this.cause;
    }
    return obj;
  }
}

/**
 * Type guard that identifies StellarKitError instances across module copies
 * and realms by checking a globally registered symbol brand.
 *
 * @param {unknown} x - Value to test.
 * @returns {x is StellarKitError}
 */
function isStellarKitError(x) {
  return (
    x !== null &&
    (typeof x === "object" || typeof x === "function") &&
    x[ERROR_BRAND] === true
  );
}

StellarKitError.ERROR_BRAND = ERROR_BRAND;
StellarKitError.isStellarKitError = isStellarKitError;

module.exports = StellarKitError;
module.exports.isStellarKitError = isStellarKitError;
module.exports.ERROR_BRAND = ERROR_BRAND;
