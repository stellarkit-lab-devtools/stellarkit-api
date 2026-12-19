const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const { parseIpList } = require("../utils/ipCidr");

const DEFAULT_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const GLOBAL_RATE_LIMIT_MAX = 100;
const ACCOUNT_SUMMARY_RATE_LIMIT_MAX = 20;
const ASSET_HOLDERS_RATE_LIMIT_MAX = 10;
const DEFAULT_ACCOUNT_RATE_LIMIT_MAX = 500;
const DEFAULT_API_KEY_RATE_LIMIT_MAX = 600;

const rateLimitAllowlist = parseIpList(
  process.env.RATE_LIMIT_ALLOWLIST,
  "RATE_LIMIT_ALLOWLIST",
);

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

const RATE_LIMIT_WINDOW_MS = parsePositiveInteger(
  process.env.RATE_LIMIT_WINDOW_MS,
  DEFAULT_RATE_LIMIT_WINDOW_MS,
);

/**
 * Custom handler for rate limit exceeded.
 * Sets proper headers (Retry-After, X-RateLimit-*) and returns structured error response.
 *
 * @param {import('express').Request} req - Express request
 * @param {import('express').Response} res - Express response
 * @param {*} options - Rate limiter options
 */
function rateLimitHandler(req, res, options) {
  const retryAfterSeconds = Math.ceil(RATE_LIMIT_WINDOW_MS / 1000);

  res.set("Retry-After", String(retryAfterSeconds));
  res.set("X-RateLimit-Limit", String(options.max));
  res.set("X-RateLimit-Remaining", "0");
  res.set(
    "X-RateLimit-Reset",
    new Date(Date.now() + RATE_LIMIT_WINDOW_MS).toISOString(),
  );

  res.status(429).json({
    success: false,
    error: {
      type: "RateLimitExceeded",
      message: "Too many requests, please try again later.",
      retryAfter: retryAfterSeconds,
      resetAt: new Date(Date.now() + RATE_LIMIT_WINDOW_MS).toISOString(),
    },
  });
}

/**
 * Create a rate limiter with proper error handling and headers.
 *
 * @param {Object} config - Configuration object
 * @param {number} config.max - Maximum requests per window
 * @param {string} config.message - User-friendly error message
 * @param {Function} [config.keyGenerator] - Custom key generator for rate limit key
 * @returns {Function} Express middleware
 */
function createLimiter({ max, message, keyGenerator, allowlist = rateLimitAllowlist }) {
  const store = new rateLimit.MemoryStore();
  const limiterHandler = (req, res, _next, _options) => {
    const retryAfterSeconds = Math.ceil(RATE_LIMIT_WINDOW_MS / 1000);

    res.set("Retry-After", String(retryAfterSeconds));
    res.set("X-RateLimit-Limit", String(max));
    res.set("X-RateLimit-Remaining", "0");
    res.set(
      "X-RateLimit-Reset",
      new Date(Date.now() + RATE_LIMIT_WINDOW_MS).toISOString(),
    );

    res.status(429).json({
      success: false,
      error: {
        type: "RateLimitExceeded",
        message: "Too many requests, please try again later.",
        retryAfter: retryAfterSeconds,
        resetAt: new Date(Date.now() + RATE_LIMIT_WINDOW_MS).toISOString(),
      },
    });
  };

  const limiter = rateLimit({
    store,
    windowMs: RATE_LIMIT_WINDOW_MS,
    max,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: keyGenerator || undefined,
    handler: limiterHandler,
    skip: (req) => {
      if (allowlist && allowlist.size > 0 && allowlist.matches(req.ip)) {
        return true;
      }
      const path = req.path.toLowerCase().replace(/\/$/, "");
      return path === "/usage" || path === "/health" || path === "/health/live" || path === "/health/ready";
    },
  });
  limiter.readUsage = async (req) => {
    const key = keyGenerator ? keyGenerator(req) : req.ip;
    const entry = await store.get(key);
    const active = entry && entry.resetTime.getTime() > Date.now();
    const used = active ? entry.totalHits : 0;
    return {
      limit: max,
      used,
      remaining: Math.max(0, max - used),
      resetsAt: (active ? entry.resetTime : new Date(Date.now() + RATE_LIMIT_WINDOW_MS)).toISOString(),
    };
  };
  return limiter;
}

const GLOBAL_MAX = parsePositiveInteger(
  process.env.RATE_LIMIT_MAX,
  GLOBAL_RATE_LIMIT_MAX,
);
const ACCOUNT_MAX = parsePositiveInteger(
  process.env.ACCOUNT_RATE_LIMIT_MAX,
  DEFAULT_ACCOUNT_RATE_LIMIT_MAX,
);
const API_KEY_MAX = parsePositiveInteger(
  process.env.API_KEY_RATE_LIMIT_MAX,
  DEFAULT_API_KEY_RATE_LIMIT_MAX,
);

/**
 * Hash an API key with SHA-256 so the raw key is never stored in the limiter
 * or emitted in logs.
 *
 * @param {string} key - Raw API key string.
 * @returns {string} 64-character lowercase hex digest.
 */
function hashApiKey(key) {
  return crypto.createHash("sha256").update(key).digest("hex");
}

const globalRateLimiter = createLimiter({
  max: GLOBAL_MAX,
  message: "Too many requests, please try again after 15 minutes.",
});

const accountRateLimiter = createLimiter({
  max: ACCOUNT_MAX,
  message: "Too many account requests, please try again after 15 minutes.",
  keyGenerator: (req) =>
    String(req.headers["x-account-id"] || req.ip),
});

const apiKeyRateLimiter = createLimiter({
  max: API_KEY_MAX,
  message: "Too many requests for this API key, please try again later.",
  keyGenerator: (req) => {
    const key = req.headers["x-api-key"];
    return key ? `apikey:${hashApiKey(String(key).trim())}` : req.ip;
  },
});

/**
 * Composite rate-limit middleware.
 * Requests with a valid X-API-Key header use the per-key limiter;
 * requests with a valid X-Account-ID header use the per-account limiter;
 * all others fall back to the global limiter.
 *
 * X-RateLimit-* headers reflect whichever bucket applied.
 */
function rateLimitMiddleware(req, res, next) {
  const apiKey = req.headers["x-api-key"];
  if (apiKey) {
    return apiKeyRateLimiter(req, res, next);
  }
  const accountId = req.headers["x-account-id"];
  if (accountId) {
    return accountRateLimiter(req, res, next);
  }
  return globalRateLimiter(req, res, next);
}

const accountSummaryRateLimiter = createLimiter({
  max: ACCOUNT_SUMMARY_RATE_LIMIT_MAX,
  message:
    "Too many account summary requests, please try again after 15 minutes.",
});

const assetHoldersRateLimiter = createLimiter({
  max: ASSET_HOLDERS_RATE_LIMIT_MAX,
  message:
    "Too many asset holder requests, please try again after 15 minutes.",
});

module.exports = rateLimitMiddleware;
module.exports.accountRateLimiter = accountRateLimiter;
module.exports.globalRateLimiter = globalRateLimiter;
module.exports.apiKeyRateLimiter = apiKeyRateLimiter;
module.exports.accountSummaryRateLimiter = accountSummaryRateLimiter;
module.exports.assetHoldersRateLimiter = assetHoldersRateLimiter;
module.exports.createLimiter = createLimiter;
module.exports.RATE_LIMIT_WINDOW_MS = RATE_LIMIT_WINDOW_MS;
module.exports.ACCOUNT_RATE_LIMIT_MAX = ACCOUNT_MAX;
module.exports.API_KEY_RATE_LIMIT_MAX = API_KEY_MAX;
module.exports.hashApiKey = hashApiKey;
module.exports.rateLimitAllowlist = rateLimitAllowlist;
module.exports.getUsage = async (req) => {
  const keyed = Boolean(req.headers["x-api-key"]);
  const limiter = keyed ? apiKeyRateLimiter
    : req.headers["x-account-id"] ? accountRateLimiter : globalRateLimiter;
  return { identifiedBy: keyed ? "key" : "ip", ...await limiter.readUsage(req) };
};
