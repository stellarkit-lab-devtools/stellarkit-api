"use strict";

/**
 * Normalises a client IP address into a stable rate-limit bucket key.
 *
 * Rules applied in order:
 *  1. IPv4-mapped IPv6 (::ffff:a.b.c.d) is unwrapped to the plain IPv4 address
 *     so it shares a bucket with the same address connected over IPv4.
 *  2. IPv6 addresses are masked to their /RATE_LIMIT_IPV6_PREFIX prefix
 *     (default 64, allowed range 48–128) so every address in the same
 *     allocation shares one bucket — an attacker with an entire /64 cannot
 *     mint fresh buckets by cycling through individual addresses.
 *  3. Plain IPv4 addresses are returned as-is.
 *  4. An undefined, null, or unparseable value falls back to the fixed string
 *     "unknown" without throwing.
 *
 * @param {string|null|undefined} ip - Raw IP from req.ip (may be IPv4 or IPv6).
 * @returns {string} Stable bucket key for the rate limiter.
 */

const DEFAULT_PREFIX = 64;
const MIN_PREFIX = 48;
const MAX_PREFIX = 128;

/** Parse and clamp the configured prefix length. */
function resolvePrefix() {
  const raw = parseInt(process.env.RATE_LIMIT_IPV6_PREFIX, 10);
  if (!Number.isInteger(raw) || raw < MIN_PREFIX || raw > MAX_PREFIX) {
    return DEFAULT_PREFIX;
  }
  return raw;
}

/**
 * Expand an IPv6 address into its eight 16-bit groups as an array of numbers.
 * Returns null when the string is not a valid IPv6 address.
 *
 * @param {string} address
 * @returns {number[]|null}
 */
function expandIPv6(address) {
  const str = address.toLowerCase().replace(/^\[|\]$/g, "");
  if (!str.includes(":")) return null;

  // Split on "::" to find the compressed section.
  const halves = str.split("::");
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;

  if (missing < 0) return null;
  const groups = [...left, ...Array(missing).fill("0"), ...right];
  if (groups.length !== 8) return null;

  const nums = groups.map((g) => parseInt(g, 16));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return null;
  return nums;
}

/**
 * Mask an expanded IPv6 address to `prefix` bits and return the
 * canonical lowercased hex representation (groups joined by ":").
 *
 * @param {number[]} groups - Eight 16-bit integers.
 * @param {number} prefix   - Number of bits to retain (48–128).
 * @returns {string}
 */
function maskIPv6Groups(groups, prefix) {
  const result = [...groups];
  let bitsLeft = prefix;

  for (let i = 0; i < 8; i++) {
    if (bitsLeft >= 16) {
      bitsLeft -= 16;
      // keep group as-is
    } else if (bitsLeft > 0) {
      const keepMask = 0xffff & (0xffff << (16 - bitsLeft));
      result[i] = result[i] & keepMask;
      bitsLeft = 0;
    } else {
      result[i] = 0;
    }
  }

  return result.map((n) => n.toString(16).padStart(4, "0")).join(":");
}

/**
 * Detect and unwrap an IPv4-mapped IPv6 address (::ffff:a.b.c.d).
 * Returns the bare IPv4 string, or null if not a mapped address.
 *
 * @param {string} address
 * @returns {string|null}
 */
function unwrapMappedIPv4(address) {
  const str = address.toLowerCase().replace(/^\[|\]$/g, "");
  // Text form: ::ffff:1.2.3.4
  const textMatch = str.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (textMatch) return textMatch[1];

  // Expanded groups: 0000:0000:0000:0000:0000:ffff:aabb:ccdd
  const groups = expandIPv6(str);
  if (!groups) return null;
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    const a = (groups[6] >> 8) & 0xff;
    const b = groups[6] & 0xff;
    const c = (groups[7] >> 8) & 0xff;
    const d = groups[7] & 0xff;
    return `${a}.${b}.${c}.${d}`;
  }
  return null;
}

/**
 * Returns true when the string looks like a plain IPv4 address.
 *
 * @param {string} address
 * @returns {boolean}
 */
function isIPv4(address) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(address);
}

/**
 * Compute the rate-limit bucket key for a client IP.
 *
 * @param {string|null|undefined} ip
 * @returns {string}
 */
function clientKey(ip) {
  if (!ip || typeof ip !== "string") return "unknown";

  const trimmed = ip.trim();
  if (!trimmed) return "unknown";

  // Unwrap IPv4-mapped IPv6 first.
  const mapped = unwrapMappedIPv4(trimmed);
  if (mapped) return mapped;

  // Plain IPv4 — keep as-is.
  if (isIPv4(trimmed)) return trimmed;

  // IPv6 — mask to prefix.
  const groups = expandIPv6(trimmed);
  if (!groups) return "unknown";

  const prefix = resolvePrefix();
  return maskIPv6Groups(groups, prefix);
}

module.exports = { clientKey, resolvePrefix, expandIPv6, maskIPv6Groups, unwrapMappedIPv4 };
