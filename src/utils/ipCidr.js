/**
 * IPv4, IPv6, and IPv4-mapped CIDR parsing and matching for IP access lists.
 *
 * All addresses are normalized into a unified 128-bit BigInt space where IPv4
 * addresses occupy the RFC 4291 IPv4-mapped prefix (`::ffff:0:0/96`). That lets
 * an IPv4 rule (e.g. `192.0.2.0/24`) transparently match dual-stack Node.js
 * `req.ip` values like `::ffff:192.0.2.42`, and vice versa.
 */

const MAX_IP_LIST_ENTRIES = 1000;

const IPV4_MAPPED_PREFIX = 0xffffn << 32n;
const IPV4_OCTET_RE = /^(?:0|[1-9]\d{0,2})$/;
const IPV6_HEXTET_RE = /^[0-9a-fA-F]{1,4}$/;
const PREFIX_BITS_RE = /^(?:0|[1-9]\d{0,2})$/;

function parseIpv4Int(raw) {
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!IPV4_OCTET_RE.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = (value << 8n) | BigInt(octet);
  }
  return value;
}

function parseIpv6Segments(segments, allowTrailingIpv4) {
  const hextets = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.includes(".")) {
      if (!allowTrailingIpv4 || i !== segments.length - 1) return null;
      const v4 = parseIpv4Int(seg);
      if (v4 === null) return null;
      hextets.push(Number((v4 >> 16n) & 0xffffn), Number(v4 & 0xffffn));
      continue;
    }
    if (!IPV6_HEXTET_RE.test(seg)) return null;
    hextets.push(Number.parseInt(seg, 16));
  }
  return hextets;
}

function parseIpv6Int(raw) {
  if (!raw.includes(":")) return null;
  if (raw.includes("%") || raw.includes("[") || raw.includes("]")) return null;

  const halves = raw.split("::");
  if (halves.length > 2) return null;

  let hextets;
  if (halves.length === 1) {
    hextets = parseIpv6Segments(halves[0].split(":"), true);
    if (!hextets || hextets.length !== 8) return null;
  } else {
    const [leftRaw, rightRaw] = halves;
    if (leftRaw.startsWith(":") || leftRaw.endsWith(":")) return null;
    if (rightRaw.startsWith(":") || rightRaw.endsWith(":")) return null;

    const left = parseIpv6Segments(leftRaw === "" ? [] : leftRaw.split(":"), false);
    const right = parseIpv6Segments(rightRaw === "" ? [] : rightRaw.split(":"), true);
    if (!left || !right) return null;

    const explicit = left.length + right.length;
    if (explicit >= 8) return null;

    hextets = [...left, ...new Array(8 - explicit).fill(0), ...right];
  }

  let value = 0n;
  for (const h of hextets) {
    value = (value << 16n) | BigInt(h);
  }
  return value;
}

/**
 * Parse an IPv4 or IPv6 address into a unified 128-bit BigInt representation.
 *
 * @param {string|null|undefined} raw
 * @returns {{ value: bigint, family: 4 | 6 } | null}
 */
function parseIp(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 45) return null;

  if (!trimmed.includes(":")) {
    const v4 = parseIpv4Int(trimmed);
    if (v4 === null) return null;
    return { value: IPV4_MAPPED_PREFIX | v4, family: 4 };
  }

  const v6 = parseIpv6Int(trimmed);
  if (v6 === null) return null;
  return { value: v6, family: 6 };
}

function buildMask128(prefixBits) {
  if (prefixBits === 0) return 0n;
  return ((1n << BigInt(prefixBits)) - 1n) << BigInt(128 - prefixBits);
}

function makeIpListError(envName, reason, code = "INVALID_IP_LIST") {
  const err = new Error(`[StellarKit] Invalid ${envName} configuration: ${reason}`);
  err.code = code;
  return err;
}

/**
 * Parse a single IP or CIDR entry into a 128-bit network/mask pair.
 *
 * @param {string} rawEntry
 * @param {string} envName
 */
function parseIpEntry(rawEntry, envName) {
  const entry = rawEntry.trim();
  const slashIndex = entry.indexOf("/");

  if (slashIndex === -1) {
    const parsed = parseIp(entry);
    if (!parsed) {
      throw makeIpListError(envName, `"${entry}" is not a valid IPv4 or IPv6 address.`);
    }
    const mask = buildMask128(128);
    return {
      raw: entry,
      family: parsed.family,
      prefixBits: 128,
      mask,
      network: parsed.value,
    };
  }

  // Reject multiple slashes (e.g. 10.0.0.0/8/16)
  if (entry.indexOf("/", slashIndex + 1) !== -1) {
    throw makeIpListError(envName, `"${entry}" is not a valid CIDR range.`);
  }

  const addrPart = entry.slice(0, slashIndex);
  const prefixPart = entry.slice(slashIndex + 1);
  const parsed = parseIp(addrPart);

  if (!parsed || !PREFIX_BITS_RE.test(prefixPart)) {
    throw makeIpListError(envName, `"${entry}" is not a valid IPv4 or IPv6 CIDR range.`);
  }

  const rawPrefix = Number(prefixPart);
  const maxPrefix = parsed.family === 4 ? 32 : 128;
  if (rawPrefix < 0 || rawPrefix > maxPrefix) {
    throw makeIpListError(
      envName,
      `"${entry}" has an out-of-range CIDR prefix (must be 0-${maxPrefix} for IPv${parsed.family}).`,
    );
  }

  const prefixBits = parsed.family === 4 ? 96 + rawPrefix : rawPrefix;
  const mask = buildMask128(prefixBits);
  return {
    raw: entry,
    family: parsed.family,
    prefixBits,
    mask,
    network: parsed.value & mask,
  };
}

/**
 * Parse a comma-separated IP/CIDR environment variable at startup.
 *
 * @param {string|undefined|null} raw
 * @param {string} envName
 * @param {{ maxEntries?: number }} [options]
 */
function parseIpList(raw, envName, { maxEntries = MAX_IP_LIST_ENTRIES } = {}) {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return {
      envName,
      entries: [],
      size: 0,
      matches: () => false,
    };
  }

  const tokens = String(raw)
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);

  if (tokens.length > maxEntries) {
    throw makeIpListError(
      envName,
      `contains ${tokens.length} entries, exceeding the maximum of ${maxEntries}.`,
      "IP_LIST_LIMIT_EXCEEDED",
    );
  }

  const entries = tokens.map((token) => parseIpEntry(token, envName));

  return {
    envName,
    entries,
    size: entries.length,
    matches(ip) {
      if (entries.length === 0) return false;
      const parsed = parseIp(ip);
      if (!parsed) return false;
      const candidate = parsed.value;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if ((candidate & entry.mask) === entry.network) {
          return true;
        }
      }
      return false;
    },
  };
}

module.exports = {
  MAX_IP_LIST_ENTRIES,
  parseIp,
  parseIpEntry,
  parseIpList,
};
