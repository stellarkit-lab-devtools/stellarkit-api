"use strict";

/**
 * Response-timing configuration.
 *
 * `MIN_RESPONSE_TIME_MS` sets a floor (in milliseconds) on how quickly
 * account-format validation rejections are returned. A malformed account ID
 * fails synchronously inside `validateAccountId` (before any Horizon call),
 * so without a floor the 400 it produces arrives noticeably faster than the
 * 404 for a well-formed but non-existent account, which requires a Horizon
 * round trip. That timing gap can be used to enumerate valid account formats,
 * so the targeted validation 400s are padded up to this floor.
 */

const DEFAULT_MIN_RESPONSE_TIME_MS = 200;

/**
 * Parse a raw `MIN_RESPONSE_TIME_MS` value into a usable millisecond delay.
 *
 * Missing, empty/whitespace-only, non-numeric, negative, or non-finite values
 * fall back to `fallback` (default 200). `"0"` (or `0`) is a valid value that
 * disables padding entirely.
 *
 * @param {*} raw - Raw value, typically read from `process.env`.
 * @param {number} [fallback=DEFAULT_MIN_RESPONSE_TIME_MS] - Value used when raw is invalid.
 * @returns {number} A non-negative integer number of milliseconds.
 */
function parseMinResponseTimeMs(raw, fallback = DEFAULT_MIN_RESPONSE_TIME_MS) {
  if (raw === undefined || raw === null) {
    return fallback;
  }

  const normalized = typeof raw === "number" ? raw : String(raw).trim();
  if (normalized === "") {
    return fallback;
  }

  const parsed = typeof normalized === "number" ? normalized : Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }

  return Math.floor(parsed);
}

const MIN_RESPONSE_TIME_MS = parseMinResponseTimeMs(process.env.MIN_RESPONSE_TIME_MS);

/**
 * Parse a raw `SERVER_TIMING` value into a boolean.
 *
 * Server-Timing is enabled by default. Only an explicit `"false"` (case
 * insensitive, surrounding whitespace ignored) or boolean `false` disables it;
 * any other value (including missing/empty) leaves it enabled.
 *
 * @param {*} raw - Raw value, typically read from `process.env`.
 * @returns {boolean} Whether Server-Timing headers should be emitted.
 */
function parseServerTimingEnabled(raw) {
  if (raw === undefined || raw === null) {
    return true;
  }

  if (typeof raw === "boolean") {
    return raw;
  }

  const normalized = String(raw).trim().toLowerCase();
  if (normalized === "") {
    return true;
  }

  return normalized !== "false";
}

const SERVER_TIMING_ENABLED = parseServerTimingEnabled(process.env.SERVER_TIMING);

/**
 * Whether Server-Timing headers should be emitted for responses.
 *
 * @returns {boolean}
 */
function isServerTimingEnabled() {
  return SERVER_TIMING_ENABLED;
}

/**
 * Parse a raw CORS origins value (comma-separated string or array) into a
 * de-duplicated list of origin strings. Wildcard `"*"` is preserved as-is.
 *
 * @param {*} raw - Raw value, typically read from `process.env`.
 * @returns {string[]} Configured origins.
 */
function parseCorsOrigins(raw) {
  if (raw === undefined || raw === null) {
    return [];
  }

  const parts = Array.isArray(raw) ? raw : String(raw).split(",");
  const origins = [];

  for (const part of parts) {
    if (part === undefined || part === null) {
      continue;
    }
    const origin = String(part).trim();
    if (origin !== "" && !origins.includes(origin)) {
      origins.push(origin);
    }
  }

  return origins;
}

const CORS_ORIGINS = parseCorsOrigins(
  process.env.CORS_ORIGIN !== undefined && String(process.env.CORS_ORIGIN).trim() !== ""
    ? process.env.CORS_ORIGIN
    : process.env.CORS_ORIGINS
);

/**
 * Configured CORS origins, used to populate the `Timing-Allow-Origin` header so
 * cross-origin pages can read Server-Timing data.
 *
 * @returns {string[]}
 */
function getCorsOrigins() {
  return CORS_ORIGINS.slice();
}

module.exports = {
  DEFAULT_MIN_RESPONSE_TIME_MS,
  parseMinResponseTimeMs,
  MIN_RESPONSE_TIME_MS,
  parseServerTimingEnabled,
  SERVER_TIMING_ENABLED,
  isServerTimingEnabled,
  parseCorsOrigins,
  CORS_ORIGINS,
  getCorsOrigins,
};
