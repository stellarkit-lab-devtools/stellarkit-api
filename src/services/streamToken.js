/**
 * Stream Token Service
 *
 * Implements single-use, short-lived tokens that allow browser clients
 * (EventSource / WebSocket) to authenticate stream routes without being
 * able to send an X-API-Key header.
 *
 * Design
 * ──────
 * • POST /auth/stream-token (requires a valid API key) issues a token.
 * • The token is 32 random bytes encoded as base64url.
 * • Only a SHA-256 hash of the token is stored in memory — the plaintext
 *   never persists beyond the response.
 * • TTL is STREAM_TOKEN_TTL_SECONDS (default 60, max 300).
 * • Tokens are optionally bound to the issuing IP (STREAM_TOKEN_BIND_IP,
 *   default true). An IP-bound token is rejected when presented from a
 *   different address.
 * • At most MAX_TOKENS_PER_KEY (50) unexpired tokens may exist per API-key
 *   hash at any time.
 * • consume() marks a token used. Used tokens are never valid again.
 */

const crypto = require("crypto");

const TTL_DEFAULT = 60;
const TTL_MAX = 300;
const MAX_TOKENS_PER_KEY = 50;

/**
 * Read the configured TTL in seconds (clamped to [1, TTL_MAX]).
 * @returns {number}
 */
function getTtlSeconds() {
  const raw = parseInt(process.env.STREAM_TOKEN_TTL_SECONDS, 10);
  if (!Number.isFinite(raw) || raw < 1) return TTL_DEFAULT;
  return Math.min(raw, TTL_MAX);
}

/**
 * Encode a Buffer as base64url (no padding, URL-safe alphabet).
 * @param {Buffer} buf
 * @returns {string}
 */
function toBase64url(buf) {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * SHA-256 hash of a base64url token string.
 * @param {string} token
 * @returns {string} hex digest
 */
function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// In-memory store: Map<tokenHash, Entry>
// Entry: { keyHash, ip, expiresAt, used }
const _store = new Map();

// Count of unexpired tokens per key hash for the per-key cap.
// Map<keyHash, number>
const _countByKey = new Map();

/**
 * Remove all expired entries from _store and repair _countByKey.
 * Called lazily before each issue/consume to bound memory growth.
 */
function _evictExpired() {
  const now = Date.now();
  for (const [hash, entry] of _store) {
    if (entry.expiresAt <= now) {
      _store.delete(hash);
      _countByKey.set(entry.keyHash, Math.max(0, (_countByKey.get(entry.keyHash) || 0) - 1));
    }
  }
}

/**
 * Issue a new stream token.
 *
 * @param {object} opts
 * @param {string}      opts.keyHash   - SHA-256 hex of the API key that requested the token.
 * @param {string|null} opts.ip        - Client IP, or null when IP binding is disabled.
 * @returns {{ token: string, expiresAt: string }} token is base64url, expiresAt is ISO 8601.
 * @throws {Error} with .code === "TOKEN_CAP_EXCEEDED" when the per-key cap is reached.
 */
function issue({ keyHash, ip }) {
  _evictExpired();

  const currentCount = _countByKey.get(keyHash) || 0;
  if (currentCount >= MAX_TOKENS_PER_KEY) {
    const err = new Error(
      `Stream token limit reached: at most ${MAX_TOKENS_PER_KEY} unexpired tokens per API key.`
    );
    err.code = "TOKEN_CAP_EXCEEDED";
    err.status = 429;
    throw err;
  }

  const ttl = getTtlSeconds();
  const plaintext = toBase64url(crypto.randomBytes(32));
  const hash = hashToken(plaintext);
  const expiresAt = new Date(Date.now() + ttl * 1000);

  _store.set(hash, {
    keyHash,
    ip: ip || null,
    expiresAt: expiresAt.getTime(),
    used: false,
  });
  _countByKey.set(keyHash, currentCount + 1);

  return { token: plaintext, expiresAt: expiresAt.toISOString() };
}

/**
 * Consume a stream token, returning the stored entry if valid.
 *
 * A token is valid when:
 *   1. It exists in the store.
 *   2. It has not expired.
 *   3. It has not been used before.
 *   4. Its bound IP matches the caller's IP (when IP binding is active).
 *
 * On success the token is immediately marked used so it cannot be replayed.
 *
 * @param {string}      token - base64url plaintext token from the query string.
 * @param {string|null} ip    - Caller's IP, or null when IP binding is disabled.
 * @returns {boolean} true when valid and consumed, false otherwise.
 */
function consume(token, ip) {
  _evictExpired();

  if (!token || typeof token !== "string") return false;

  const hash = hashToken(token);
  const entry = _store.get(hash);

  if (!entry) return false;
  if (entry.used) return false;
  if (entry.expiresAt <= Date.now()) return false;

  // IP binding check — only when the entry was issued with an IP.
  if (entry.ip !== null && ip !== null && entry.ip !== ip) return false;

  // Mark used immediately (single-use guarantee).
  entry.used = true;
  _countByKey.set(entry.keyHash, Math.max(0, (_countByKey.get(entry.keyHash) || 0) - 1));

  return true;
}

/**
 * Flush all tokens — used in tests to reset state between cases.
 */
function flush() {
  _store.clear();
  _countByKey.clear();
}

/**
 * Returns the current number of live (unexpired, unused) tokens for a key.
 * Primarily for tests and /cache/stats extensions.
 * @param {string} keyHash
 * @returns {number}
 */
function countForKey(keyHash) {
  _evictExpired();
  return _countByKey.get(keyHash) || 0;
}

module.exports = { issue, consume, flush, countForKey, hashToken, getTtlSeconds, MAX_TOKENS_PER_KEY };
