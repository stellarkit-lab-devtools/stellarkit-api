/**
 * accountLoader.js — shared account-loading helper with negative-result caching.
 *
 * Wraps server.loadAccount() so that definite AccountNotFound (HTTP 404)
 * responses are cached per address for CACHE_TTL_NOT_FOUND_MS milliseconds.
 * This prevents bots from driving one upstream call per probe on addresses
 * that don't exist.
 *
 * Rules:
 *   - Only HTTP 404 responses are cached. 429, timeouts, and 5xx are never
 *     cached — those indicate transient upstream problems, not a stable fact.
 *   - fresh=true bypasses the negative cache for that single call.
 *   - Calling invalidateNotFoundCache(address) clears the entry immediately
 *     (used by the Friendbot route after successfully funding an account).
 */

const cacheService = require("../services/cache");
const { makeAccountNotFoundError } = require("./errors");

const DEFAULT_NOT_FOUND_TTL_MS = 10_000;

function getNotFoundTtlSeconds() {
  const parsed = parseInt(process.env.CACHE_TTL_NOT_FOUND_MS, 10);
  const ms =
    Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_NOT_FOUND_TTL_MS;
  return ms / 1000;
}

function notFoundCacheKey(address) {
  return `account:not-found:${address}`;
}

/**
 * Load a Stellar account with negative-result caching.
 *
 * @param {object} server  - Horizon server (from @stellar/stellar-sdk).
 * @param {string} address - Stellar account public key.
 * @param {object} [opts]
 * @param {boolean} [opts.fresh=false]      - Bypass the negative cache.
 * @param {string}  [opts.network="testnet"] - Network name for error messages.
 * @returns {Promise<object>} Horizon account object.
 * @throws On AccountNotFound or any other Horizon error.
 */
async function loadAccountWithCache(
  server,
  address,
  { fresh = false, network = "testnet" } = {}
) {
  const key = notFoundCacheKey(address);

  if (!fresh) {
    const cached = cacheService.get(key);
    if (cached !== undefined) {
      cacheService.negativeHits = (cacheService.negativeHits || 0) + 1;
      throw makeAccountNotFoundError(address, network);
    }
  }

  try {
    return await server.loadAccount(address);
  } catch (err) {
    // Only cache definite not-found answers.
    const is404 =
      err && err.response && err.response.status === 404;
    if (is404) {
      cacheService.set(key, true, getNotFoundTtlSeconds());
      // Always rethrow as a structured AccountNotFound error so callers
      // get a consistent error shape regardless of whether the result
      // came from the cache or from a live Horizon call.
      throw makeAccountNotFoundError(address, network);
    }
    throw err;
  }
}

/**
 * Evict the negative-cache entry for an address.
 * Call this after any operation that creates the account (e.g. Friendbot).
 *
 * @param {string} address
 */
function invalidateNotFoundCache(address) {
  cacheService.delete(notFoundCacheKey(address));
}

module.exports = { loadAccountWithCache, invalidateNotFoundCache, notFoundCacheKey };
