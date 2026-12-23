/**
 * Optional HMAC-based anonymisation of Stellar addresses in log output.
 *
 * When LOG_HASH_ACCOUNTS=true, every G..., M... or C... address in logged
 * strings (paths, parameters, messages) is replaced by `acct_<8 hex>`, derived
 * from HMAC-SHA256 under a key that combines LOG_HASH_SECRET with the UTC date.
 * Tokens are therefore stable within a UTC day and change across days.
 *
 * Logging is transformed only; HTTP responses and application data are never
 * modified.
 */

const crypto = require("crypto");

// Public keys (G), muxed accounts (M) and Soroban contract IDs (C) are
// 56 Base32 characters (A-Z, 2-7). Word boundaries avoid matching substrings
// of longer tokens.
const ACCOUNT_ADDRESS_RE = /\b[GMCA][A-Z2-7]{55}\b/g;

function utcDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 10);
}

function isEnabled(env = process.env) {
  return String(env.LOG_HASH_ACCOUNTS || "").toLowerCase() === "true";
}

/** Throws on startup when hashing is enabled without a secret. */
function assertLogHashConfig(env = process.env) {
  if (isEnabled(env) && !env.LOG_HASH_SECRET) {
    throw new Error("LOG_HASH_ACCOUNTS=true requires LOG_HASH_SECRET to be set");
  }
}

/**
 * Create a stateful hasher that caches the per-UTC-day HMAC key.
 * Returns null when hashing is disabled or no secret is configured.
 *
 * @param {{ secret?: string, date?: string|Date, enabled?: boolean }} [options]
 * @returns {((value: unknown) => unknown) | null}
 */
function createAccountHasher(options = {}) {
  const secret = options.secret ?? process.env.LOG_HASH_SECRET;
  const enabled = options.enabled ?? isEnabled();
  if (!enabled || !secret) return null;

  let cachedDate = null;
  let cachedKey = null;

  function keyForDate(date) {
    const day = utcDate(date);
    if (day !== cachedDate) {
      cachedDate = day;
      cachedKey = crypto.createHmac("sha256", secret).update(`log-hash-accounts:${day}`).digest();
    }
    return cachedKey;
  }

  function hashString(text, key) {
    return text.replace(ACCOUNT_ADDRESS_RE, (address) =>
      `acct_${crypto.createHmac("sha256", key).update(address).digest("hex").slice(0, 8)}`
    );
  }

  function hashValue(value) {
    const key = keyForDate(options.date);
    return transform(value, key);
  }

  function transform(value, key) {
    if (typeof value === "string") return hashString(value, key);
    if (Array.isArray(value)) return value.map((item) => transform(item, key));
    if (value instanceof Error) {
      const copy = new Error(hashString(value.message, key));
      copy.name = value.name;
      if (typeof value.stack === "string") copy.stack = hashString(value.stack, key);
      for (const [k, v] of Object.entries(value)) copy[k] = transform(v, key);
      return copy;
    }
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, transform(v, key)])
      );
    }
    return value;
  }

  return hashValue;
}

/** Convenience one-shot transform for an arbitrary log argument. */
function hashAccounts(value, options = {}) {
  const hasher = createAccountHasher({ ...options, enabled: options.enabled ?? true });
  return hasher ? hasher(value) : value;
}

module.exports = {
  ACCOUNT_ADDRESS_RE,
  utcDate,
  isEnabled,
  assertLogHashConfig,
  createAccountHasher,
  hashAccounts,
};
