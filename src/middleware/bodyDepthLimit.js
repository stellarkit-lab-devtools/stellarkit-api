const StellarKitError = require("../utils/StellarKitError");

/**
 * Body Structure Limits Middleware
 *
 * Protects body-accepting routes from small but deeply nested or very large structures.
 * Limits are configurable via environment variables with safe defaults.
 * The check itself is implemented iteratively to avoid stack overflow.
 */

// ── Constants ─────────────────────────────────────────────────────────────────

const DEFAULT_MAX_DEPTH = 20;
const DEFAULT_MAX_KEYS = 1000;

/**
 * Resolve configuration from environment.
 *
 * Priority:
 *   1. Environment variables (BODY_MAX_DEPTH, BODY_MAX_KEYS)
 *   2. Hard defaults (20 depth, 1000 keys)
 *
 * @returns {{ maxDepth: number, maxKeys: number }}
 */
function resolveLimits() {
  const maxDepthEnv = process.env.BODY_MAX_DEPTH;
  const maxKeysEnv = process.env.BODY_MAX_KEYS;

  const maxDepth = maxDepthEnv !== undefined && maxDepthEnv !== ""
    ? parseInt(maxDepthEnv, 10)
    : DEFAULT_MAX_DEPTH;

  const maxKeys = maxKeysEnv !== undefined && maxKeysEnv !== ""
    ? parseInt(maxKeysEnv, 10)
    : DEFAULT_MAX_KEYS;

  // Validate - use defaults if invalid
  return {
    maxDepth: Number.isFinite(maxDepth) && maxDepth > 0 ? maxDepth : DEFAULT_MAX_DEPTH,
    maxKeys: Number.isFinite(maxKeys) && maxKeys > 0 ? maxKeys : DEFAULT_MAX_KEYS,
  };
}

const { maxDepth: MAX_DEPTH, maxKeys: MAX_KEYS } = resolveLimits();

/**
 * Count keys and track maximum depth iteratively.
 * Uses a stack-based approach to avoid recursion and stack overflow.
 *
 * @param {any} value - The value to analyze
 * @param {number} maxDepth - Maximum allowed depth
 * @param {number} maxKeys - Maximum allowed total keys
 * @returns {{ depth: number, keyCount: number }} The measured depth and key count
 * @throws {StellarKitError} If limits are exceeded
 */
function analyzeStructureIterative(value, maxDepth, maxKeys) {
  let maxMeasuredDepth = 0;
  let totalKeyCount = 0;

  // Stack stores: [value, currentDepth]
  // Using array as a stack - push/pop for DFS traversal
  const stack = [[value, 0]];

  while (stack.length > 0) {
    // Check key limit before processing more
    if (totalKeyCount > maxKeys) {
      return { depth: maxMeasuredDepth, keyCount: totalKeyCount };
    }

    const [current, depth] = stack.pop();

    // Update statistics
    if (depth > maxMeasuredDepth) {
      maxMeasuredDepth = depth;
    }

    if (current === null || current === undefined) {
      continue;
    }

    if (Array.isArray(current)) {
      // Arrays contribute to depth but not to key count
      for (let i = 0; i < current.length; i++) {
        stack.push([current[i], depth + 1]);
      }
    } else if (typeof current === "object") {
      const keys = Object.keys(current);
      totalKeyCount += keys.length;

      for (const key of keys) {
        stack.push([current[key], depth + 1]);
      }
    }
    // Primitives don't contribute to depth or require processing
  }

  return { depth: maxMeasuredDepth, keyCount: totalKeyCount };
}

/**
 * Middleware factory for body structure validation.
 *
 * @param {object} options - Configuration options
 * @param {number} [options.maxDepth=MAX_DEPTH] - Maximum nesting depth
 * @param {number} [options.maxKeys=MAX_KEYS] - Maximum total object keys
 * @param {string} [options.limitName] - Name of the limit being exceeded (for error messages)
 * @returns {Function} Express middleware
 */
function bodyDepthLimit(options = {}) {
  const maxDepth = options.maxDepth ?? MAX_DEPTH;
  const maxKeys = options.maxKeys ?? MAX_KEYS;
  const limitName = options.limitName ?? "body structure";

  return (req, res, next) => {
    // Only validate JSON bodies
    if (!req.body || typeof req.body !== "object") {
      return next();
    }

    try {
      const { depth, keyCount } = analyzeStructureIterative(req.body, maxDepth, maxKeys);

      if (depth > maxDepth) {
        throw new StellarKitError(
          `Exceeded ${limitName} depth limit: ${depth} (max: ${maxDepth}).`,
          400
        );
      }

      if (keyCount > maxKeys) {
        throw new StellarKitError(
          `Exceeded ${limitName} key limit: ${keyCount} (max: ${maxKeys}).`,
          400
        );
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

// Export for testing and configuration
module.exports = bodyDepthLimit;
module.exports.MAX_DEPTH = MAX_DEPTH;
module.exports.MAX_KEYS = MAX_KEYS;
module.exports.analyzeStructureIterative = analyzeStructureIterative;
module.exports.resolveLimits = resolveLimits;