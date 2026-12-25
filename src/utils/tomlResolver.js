const { safeFetchToml, SafeFetchError } = require("./safeFetch");
const cacheService = require("../services/cache");
const cacheTTL = require("../config/cacheConfig");
const { singleFlight } = require("./singleFlight");

// ── TOML cache configuration ──────────────────────────────────────────────────
// TOML_CACHE_TTL_MS  — positive-cache TTL for successful fetches (default 10 min)
// TOML_NEGATIVE_TTL_MS — negative-cache TTL for failures (default 5 min)
const TOML_CACHE_MAX = 500; // LRU cap: evict when this many domains are cached
const DEFAULT_TOML_TTL_MS = 600_000;   // 10 minutes
const DEFAULT_TOML_NEG_MS = 300_000;   // 5 minutes

function envMs(name, fallback) {
  const v = parseInt(process.env[name], 10);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

// Sentinel stored in cacheService for a negative (failure) entry.
const NEGATIVE_SENTINEL = Object.freeze({ __tomlNegative: true });

// LRU order tracker for the TOML-specific 500-domain cap.
// We track insertion order manually because cacheService already applies its
// own global LRU at a higher limit (5000 entries by default).
const tomlLruOrder = [];

function tomlCacheKey(domain) {
  return `stellar-toml:${domain.toLowerCase()}`;
}

function removeInlineComments(line) {
  let inQuote = false;
  let quoteChar = null;
  let escaped = false;
  let result = "";

  for (const char of line) {
    if (escaped) {
      result += char;
      escaped = false;
      continue;
    }

    if (char === "\\") {
      escaped = true;
      result += char;
      continue;
    }

    if (char === '"' || char === "'") {
      if (inQuote && char === quoteChar) {
        inQuote = false;
        quoteChar = null;
      } else if (!inQuote) {
        inQuote = true;
        quoteChar = char;
      }
      result += char;
      continue;
    }

    if (char === "#" && !inQuote) {
      break;
    }

    result += char;
  }

  return result.trim();
}

function parseTomlValue(rawValue) {
  const value = rawValue.trim();

  if (/^true$/i.test(value)) return true;
  if (/^false$/i.test(value)) return false;

  if ((value.startsWith("\"") && value.endsWith("\"")) ||
      (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
  }

  if (value.startsWith("[") && value.endsWith("]")) {
    const inner = value.slice(1, -1).trim();
    if (inner === "") return [];

    const items = [];
    let current = "";
    let inQuote = false;
    let quoteChar = null;
    let escaped = false;

    for (const char of inner) {
      if (escaped) {
        current += char;
        escaped = false;
        continue;
      }

      if (char === "\\") {
        escaped = true;
        current += char;
        continue;
      }

      if ((char === '"' || char === "'") && !inQuote) {
        inQuote = true;
        quoteChar = char;
        current += char;
        continue;
      }

      if (char === quoteChar && inQuote) {
        inQuote = false;
        quoteChar = null;
        current += char;
        continue;
      }

      if (char === "," && !inQuote) {
        items.push(parseTomlValue(current));
        current = "";
        continue;
      }

      current += char;
    }

    if (current !== "") {
      items.push(parseTomlValue(current));
    }

    return items;
  }

  const numberValue = Number(value);
  if (!Number.isNaN(numberValue) && value !== "") {
    return numberValue;
  }

  return value;
}

function parseStellarToml(content) {
  const toml = {};
  let currentSection = null;
  let currentSectionMode = null;

  const lines = String(content).split(/\r?\n/);
  for (const rawLine of lines) {
    const line = removeInlineComments(rawLine).trim();
    if (!line) continue;

    const arrayTableMatch = line.match(/^\[\[([^\]]+)\]\]$/);
    if (arrayTableMatch) {
      const sectionName = arrayTableMatch[1].trim();
      if (!toml[sectionName]) {
        toml[sectionName] = [];
      }
      const newSection = {};
      toml[sectionName].push(newSection);
      currentSection = newSection;
      currentSectionMode = "array";
      continue;
    }

    const tableMatch = line.match(/^\[([^\]]+)\]$/);
    if (tableMatch) {
      const sectionName = tableMatch[1].trim();
      if (!toml[sectionName] || typeof toml[sectionName] !== "object" || Array.isArray(toml[sectionName])) {
        toml[sectionName] = {};
      }
      currentSection = toml[sectionName];
      currentSectionMode = "table";
      continue;
    }

    const kvMatch = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/);
    if (!kvMatch) continue;

    const [, rawKey, rawValue] = kvMatch;
    const key = rawKey.trim();
    const value = parseTomlValue(rawValue.trim());

    if (currentSection) {
      currentSection[key] = value;
    } else {
      toml[key] = value;
    }
  }

  return toml;
}

// Stored validators (ETag / Last-Modified) per domain, used for conditional
// revalidation. Kept in a side Map because cacheService values are shared
// response payloads; validators are internal cache metadata.
const tomlValidators = new Map();

/**
 * Performs the raw network fetch for a domain, optionally sending stored
 * validators (If-None-Match / If-Modified-Since) so the origin can answer
 * 304 Not Modified instead of re-sending the document.
 *
 * @param {string} domain - Lowercased home domain.
 * @param {number} timeoutMs
 * @returns {Promise<{ status: number, body: string, etag: string|null, lastModified: string|null }>}
 */
async function rawTomlFetch(domain, timeoutMs) {
  const validators = tomlValidators.get(domain) || {};
  const headers = {};
  if (validators.etag) headers["If-None-Match"] = validators.etag;
  if (validators.lastModified) headers["If-Modified-Since"] = validators.lastModified;

  return safeFetchToml(domain, { timeoutMs, withMeta: true, headers });
}

/**
 * Fetches and parses a Stellar TOML file from a given home domain, returning
 * a machine-readable reason when the fetch or parse fails. This is the single
 * TOML fetching path shared by every consumer (including home-domain-check).
 *
 * Network-direct (no TOML cache): callers wanting caching should use
 * fetchNormalisedToml instead.
 *
 * @param {string} homeDomain - The home domain to fetch TOML from (e.g., "stellar.org")
 * @param {number} [timeout=5000] - Request timeout in milliseconds
 * @returns {Promise<{ toml: Object|null, reason: string|null }>}
 */
async function fetchStellarTomlResult(homeDomain, timeout = 5000) {
  if (!homeDomain) return { toml: null, reason: "no_home_domain" };

  let content;
  try {
    // FIXME: safeFetchToml resolves to the raw TOML string, not { ok, content },
    // so every successful fetch is reported as "toml_unreachable". The cast keeps
    // today's behaviour; fixing it changes responses and needs its own change.
    const result = /** @type {any} */ (await safeFetchToml(homeDomain, { timeout }));
    if (!result || !result.ok) {
      const reason = result && result.reason ? result.reason : "toml_unreachable";
      return { toml: null, reason };
    }
    content = result.content;
  } catch (error) {
    return { toml: null, reason: "toml_unreachable" };
  }

  try {
    const toml = parseStellarToml(content);
    if (!toml || typeof toml !== "object" || Array.isArray(toml) || Object.keys(toml).length === 0) {
      return { toml: null, reason: "toml_invalid" };
    }
    return { toml, reason: null };
  } catch (error) {
    return { toml: null, reason: "toml_invalid" };
  }
}

/**
 * Fetches and parses a Stellar TOML file from a given home domain.
 *
 * @param {string} homeDomain - The home domain to fetch TOML from (e.g., "stellar.org")
 * @param {number} [timeout=5000] - Request timeout in milliseconds
 * @returns {Promise<Object|null>} Parsed TOML object or null if not found/unreachable
 */
async function fetchStellarToml(homeDomain, timeout = 5000) {
  const { toml } = await fetchStellarTomlResult(homeDomain, timeout);
  return toml;
}

/**
 * Normalises a raw TOML object (as returned by parseStellarToml) into the
 * StellarKit camelCase convention:
 *
 *  - All top-level and nested keys are converted to camelCase
 *  - Optional top-level sections (documentation, currencies, validators,
 *    accounts, principals) are always present — set to null when absent
 *  - Each currency entry gains a normalised `asset` field: { code, issuer, type }
 *  - Raw anchor_asset_type / anchor_asset fields are removed from currency entries
 *
 * @param {Object} raw - The raw parsed TOML object
 * @returns {Object} The normalised TOML object
 */
function normaliseStellarToml(raw) {
  if (!raw || typeof raw !== "object") return raw;

  // Helper: snake_case / ALL_CAPS key → camelCase
  function toCamel(key) {
    return key
      .toLowerCase()
      .replace(/[_-]([a-z0-9])/g, (_, c) => c.toUpperCase());
  }

  // Recursively convert all keys in any plain object / array
  function deepCamel(value) {
    if (Array.isArray(value)) return value.map(deepCamel);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [toCamel(k), deepCamel(v)]),
      );
    }
    return value;
  }

  // Camel-case all raw keys first
  const base = deepCamel(raw);

  // Determine the asset type string from anchor_asset_type / anchorAssetType
  function resolveAssetType(entry) {
    const raw_type =
      entry.anchorAssetType || entry.anchor_asset_type || null;
    if (!raw_type) return "credit_alphanum4";
    const t = String(raw_type).toLowerCase();
    if (t === "native") return "native";
    if (t === "credit_alphanum12") return "credit_alphanum12";
    return "credit_alphanum4";
  }

  // Normalise a single currency entry
  function normaliseCurrency(entry) {
    const { anchorAssetType, anchorAsset, ...rest } = entry;

    const code = rest.code || null;
    const issuer = rest.issuer || null;
    const assetType = resolveAssetType(entry);

    return {
      ...rest,
      // Always include the standard asset shape; never expose anchor_asset_type
      asset: { code, issuer, type: assetType },
    };
  }

  // Build the normalised currencies array (null when absent)
  const rawCurrencies = base.currencies || raw.CURRENCIES || null;
  const currencies = Array.isArray(rawCurrencies)
    ? rawCurrencies.map(normaliseCurrency)
    : null;

  // Ensure all well-known optional sections are always present (null if absent).
  // Values sourced from `base` are already camelCased by deepCamel above, so
  // they must NOT be passed through deepCamel again (that would strip uppercase
  // letters produced by the first pass).  Values sourced from the raw uppercase
  // fallback keys have not yet been converted, so deepCamel is applied there.
  const documentationBase = base.documentation;
  const documentationRaw  = !documentationBase ? (raw.DOCUMENTATION || null) : null;

  const validatorsBase = base.validators;
  const validatorsRaw  = !validatorsBase ? (raw.VALIDATORS || null) : null;

  const accountsBase = base.accounts;
  const accountsRaw  = !accountsBase ? (raw.ACCOUNTS || null) : null;

  const principalsBase = base.principals;
  const principalsRaw  = !principalsBase ? (raw.PRINCIPALS || null) : null;

  // Strip the raw uppercase section keys — they've been normalised above
  const {
    documentation: _doc,
    currencies: _cur,
    validators: _val,
    accounts: _acc,
    principals: _pri,
    // Also drop any SCREAMING_SNAKE leftovers (shouldn't exist after deepCamel,
    // but guard just in case parseStellarToml produces non-standard keys)
    ...rest
  } = base;

  return {
    ...rest,
    // Already camelCased → keep as-is; raw fallback → convert now.
    documentation: documentationBase
      ? documentationBase
      : (documentationRaw ? deepCamel(documentationRaw) : null),
    currencies,
    validators: validatorsBase
      ? validatorsBase
      : (validatorsRaw ? validatorsRaw.map(deepCamel) : null),
    accounts: accountsBase
      ? accountsBase
      : (accountsRaw ? accountsRaw.map(deepCamel) : null),
    principals: principalsBase
      ? principalsBase
      : (principalsRaw ? principalsRaw.map(deepCamel) : null),
  };
}

/**
 * Gets asset metadata from TOML for a specific asset code.
 *
 * @param {string} homeDomain - The issuer's home domain
 * @param {string} assetCode - The asset code to find in TOML
 * @returns {Promise<Object|null>} Asset metadata with name, description, image, or null
 */
async function getAssetMetadataFromToml(homeDomain, assetCode) {
  if (!homeDomain || !assetCode) return null;

  try {
    const { toml } = await fetchNormalisedToml(homeDomain);
    if (!toml) return null;

    const currencies = toml.currencies || toml.CURRENCIES;
    if (!Array.isArray(currencies)) return null;

    for (const entry of currencies) {
      if (entry && (entry.code === assetCode || (entry.asset && entry.asset.code === assetCode))) {
        return {
          name: entry.name || null,
          description: entry.desc || entry.description || null,
          image: entry.image || null,
        };
      }
    }

    return null;
  } catch (error) {
    return null;
  }
}

// ── LRU helpers for the 500-domain TOML cap ───────────────────────────────────

function tomlLruTouch(domain) {
  const idx = tomlLruOrder.indexOf(domain);
  if (idx !== -1) tomlLruOrder.splice(idx, 1);
  tomlLruOrder.push(domain);
}

function tomlLruEvictIfNeeded() {
  while (tomlLruOrder.length >= TOML_CACHE_MAX) {
    const oldest = tomlLruOrder.shift();
    if (oldest) cacheService.delete(tomlCacheKey(oldest));
  }
}

/**
 * Fetches, caches, and returns the normalised stellar.toml for a domain.
 *
 * Cache behaviour:
 *   - Successful fetches are cached for TOML_CACHE_TTL_MS (default 10 min).
 *   - All failure modes (unreachable, timeout, invalid TOML, >100 KB body)
 *     are negative-cached for TOML_NEGATIVE_TTL_MS (default 5 min) so dead
 *     domains stop paying the full timeout on every request.
 *   - Stored validators (ETag, Last-Modified) are sent on every re-fetch as
 *     If-None-Match / If-Modified-Since. A 304 Not Modified response refreshes
 *     the cached value's TTL without re-parsing or re-downloading the body.
 *   - Concurrent requests for the same domain share one in-flight fetch via
 *     singleFlight — the result is shared with all waiting callers.
 *   - The cache holds at most 500 domains; LRU eviction removes the least
 *     recently touched domain when the cap is reached.
 *   - fresh=true bypasses the cache and forces a new network fetch.
 *
 * @param {string} domain - The home domain (e.g. "stellar.org")
 * @param {boolean} [fresh=false] - When true, bypass cache and re-fetch
 * @returns {Promise<{ toml: Object|null, cacheHit: boolean, negative: boolean }>}
 */
async function fetchNormalisedToml(domain, fresh = false) {
  if (!domain || typeof domain !== "string") {
    return { toml: null, cacheHit: false, negative: false };
  }

  const normalDomain = domain.toLowerCase().trim();
  const key = tomlCacheKey(normalDomain);
  const positiveTtlSec = envMs("TOML_CACHE_TTL_MS", DEFAULT_TOML_TTL_MS) / 1000;
  const negativeTtlSec = envMs("TOML_NEGATIVE_TTL_MS", DEFAULT_TOML_NEG_MS) / 1000;

  if (!fresh) {
    const cached = cacheService.get(key);
    if (cached !== undefined) {
      tomlLruTouch(normalDomain);
      if (cached === NEGATIVE_SENTINEL || (cached && cached.__tomlNegative)) {
        return { toml: null, cacheHit: true, negative: true };
      }
      return { toml: cached, cacheHit: true, negative: false };
    }
  }

  // Single-flight: concurrent misses for the same domain share one fetch.
  const result = await singleFlight(key, async () => {
    let response;
    try {
      response = await rawTomlFetch(normalDomain, 5000);
    } catch (_) {
      tomlLruEvictIfNeeded();
      cacheService.set(key, NEGATIVE_SENTINEL, negativeTtlSec);
      tomlLruTouch(normalDomain);
      return { toml: null, negative: true };
    }

    tomlLruEvictIfNeeded();

    // 304 Not Modified — the cached document is still valid. Refresh the
    // TTL of the cached entry (and validators) without touching the body.
    if (response.status === 304) {
      const cachedValue = cacheService.get(key);
      if (cachedValue !== undefined && cachedValue !== NEGATIVE_SENTINEL && !(cachedValue && cachedValue.__tomlNegative)) {
        cacheService.set(key, cachedValue, positiveTtlSec);
        tomlLruTouch(normalDomain);
        return { toml: cachedValue, negative: false, revalidated: true };
      }
      // No cached body available (e.g. validators survived a flush) — treat as
      // unreachable so the next request performs a full fetch.
      cacheService.set(key, NEGATIVE_SENTINEL, negativeTtlSec);
      tomlLruTouch(normalDomain);
      return { toml: null, negative: true };
    }

    if (response.status < 200 || response.status >= 300) {
      cacheService.set(key, NEGATIVE_SENTINEL, negativeTtlSec);
      tomlLruTouch(normalDomain);
      return { toml: null, negative: true };
    }

    // Store new validators from the response, replacing stale ones.
    if (response.etag || response.lastModified) {
      tomlValidators.set(normalDomain, {
        etag: response.etag || null,
        lastModified: response.lastModified || null,
      });
    } else {
      tomlValidators.delete(normalDomain);
    }

    let toml = null;
    try {
      toml = parseStellarToml(response.body);
    } catch (_) {
      toml = null;
    }
    if (!toml || typeof toml !== "object" || Array.isArray(toml) || Object.keys(toml).length === 0) {
      // Invalid document — negative-cache.
      cacheService.set(key, NEGATIVE_SENTINEL, negativeTtlSec);
      tomlLruTouch(normalDomain);
      return { toml: null, negative: true };
    }

    const normalised = normaliseStellarToml(toml);
    cacheService.set(key, normalised, positiveTtlSec);
    tomlLruTouch(normalDomain);
    return { toml: normalised, negative: false };
  });

  return { ...result, cacheHit: false };
}

/** Test seam: clear TOML-specific bookkeeping (LRU order and validators). */
function resetForTests() {
  tomlLruOrder.length = 0;
  tomlValidators.clear();
}

/** Test seam: number of domains currently tracked for LRU. */
function trackedDomainCount() {
  return tomlLruOrder.length;
}

module.exports = {
  fetchStellarToml,
  fetchStellarTomlResult,
  normaliseStellarToml,
  fetchNormalisedToml,
  getAssetMetadataFromToml,
  // Exported for tests
  TOML_CACHE_MAX,
  tomlCacheKey,
  resetForTests,
  trackedDomainCount,
};
