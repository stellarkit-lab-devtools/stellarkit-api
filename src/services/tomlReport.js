const cacheService = require("./cache");
const cacheTTL = require("../config/cacheConfig");

/**
 * stellar.toml compliance report service.
 *
 * Issuers usually discover a broken stellar.toml only when wallet
 * verification fails. `buildTomlReport(domain)` fetches the document through
 * the shared hardened helper (src/utils/safeFetch.js) and evaluates every
 * requirement the Stellar ecosystem actually checks, returning
 *   { domain, reachable, checks: [{ id, status, message }], summary }
 * where status is one of "pass" | "warn" | "fail".
 *
 * Failure messages are static strings: the upstream response (headers, body)
 * is attacker-controlled home-domain data, so neither internal error text nor
 * raw document content is ever echoed into a response.
 */

const tomlParser = require("toml");
const { StrKey } = require("@stellar/stellar-sdk");

const NETWORK_PASSPHRASES = {
  testnet: "Test SDF Network ; September 2015",
  mainnet: "Public Global Stellar Network ; September 2015",
};

const MAX_TOML_BYTES = 100 * 1024;
const ALLOWED_CONTENT_TYPES = ["text/plain", "application/toml"];

function pass(id, message) {
  return { id, status: "pass", message };
}

function warn(id, message) {
  return { id, status: "warn", message };
}

function fail(id, message) {
  return { id, status: "fail", message };
}

/** Case-insensitive header lookup for raw node response headers. */
function headerValue(headers, name) {
  if (!headers || typeof headers !== "object") return undefined;
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (String(key).toLowerCase() === target) return Array.isArray(value) ? value[0] : value;
  }
  return undefined;
}

function currentNetwork() {
  const config = require("../config/stellar");
  return process.env.STELLAR_NETWORK || config.NETWORK || "testnet";
}

function configuredPassphrase(network) {
  return NETWORK_PASSPHRASES[network] || null;
}

function isValidIssuer(value) {
  return typeof value === "string" && StrKey.isValidEd25519PublicKey(value);
}

function isValidAssetCode(value) {
  return typeof value === "string" && /^[A-Za-z0-9]{1,12}$/.test(value);
}

function isTruthyFlag(value) {
  return value === true || value === "true";
}

/** Raw [[ACCOUNTS]] entries may be bare strkeys or tables with an address field. */
function accountEntryKey(entry) {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object") {
    const candidate = entry.address || entry.id || entry.public_key || entry.account_id;
    if (typeof candidate === "string") return candidate;
  }
  return null;
}

function currencyEntries(parsed) {
  const raw = parsed && parsed.CURRENCIES;
  return Array.isArray(raw) ? raw : [];
}

function accountEntries(parsed) {
  const raw = parsed && parsed.ACCOUNTS;
  return Array.isArray(raw) ? raw : [];
}

/**
 * Evaluate every check for a successfully fetched document.
 *
 * @param {object} meta - { status, headers, body, byteLength, truncated }
 * @returns {{ checks: Array<{id,status,message}> }}
 */
function evaluateDocument(meta) {
  const checks = [];

  checks.push(pass("https", "stellar.toml is served over HTTPS through the hardened fetch helper."));

  const contentType = headerValue(meta.headers, "content-type");
  if (contentType === undefined) {
    checks.push(warn("content_type", "No Content-Type header was returned; stellar.toml should be served as text/plain or application/toml."));
  } else {
    const normalized = String(contentType).toLowerCase();
    const base = normalized.split(";")[0].trim();
    if (ALLOWED_CONTENT_TYPES.includes(base)) {
      checks.push(pass("content_type", `Content-Type is ${base}.`));
    } else {
      checks.push(warn("content_type", "Content-Type is neither text/plain nor application/toml; wallets expect one of the two."));
    }
  }

  const byteLength = typeof meta.byteLength === "number" ? meta.byteLength : 0;
  if (byteLength > MAX_TOML_BYTES) {
    checks.push(fail("size", "stellar.toml is larger than the 100 KB limit expected by wallet validators."));
  } else {
    checks.push(pass("size", `stellar.toml is ${byteLength} bytes, within the 100 KB limit.`));
  }

  const cors = headerValue(meta.headers, "access-control-allow-origin");
  if (cors === "*") {
    checks.push(pass("cors", "Access-Control-Allow-Origin: * is present."));
  } else {
    checks.push(fail("cors", "Access-Control-Allow-Origin: * is missing; browsers cannot read the file cross-origin."));
  }

  let parsed = null;
  if (meta.truncated || typeof meta.body !== "string") {
    checks.push(fail("toml_syntax", "stellar.toml could not be evaluated because it exceeds the 100 KB size limit."));
  } else {
    try {
      parsed = tomlParser.parse(meta.body);
      checks.push(pass("toml_syntax", "stellar.toml parses as valid TOML."));
    } catch {
      checks.push(fail("toml_syntax", "stellar.toml is not valid TOML syntax."));
    }
  }

  if (!parsed) {
    const skipped = "Skipped: the document could not be parsed.";
    checks.push(fail("version", skipped));
    checks.push(fail("network_passphrase", skipped));
    checks.push(fail("currencies", skipped));
    checks.push(fail("anchored_assets", skipped));
    checks.push(fail("documentation", skipped));
    checks.push(fail("accounts", skipped));
    return checks;
  }

  if (parsed.VERSION !== undefined && parsed.VERSION !== null && String(parsed.VERSION).trim() !== "") {
    checks.push(pass("version", "VERSION is present."));
  } else {
    checks.push(fail("version", "VERSION is missing; wallets rely on it to detect stale documents."));
  }

  const network = currentNetwork();
  const expected = configuredPassphrase(network);
  const declared = parsed.NETWORK_PASSPHRASE;
  if (declared === undefined || declared === null || String(declared).trim() === "") {
    checks.push(fail("network_passphrase", "NETWORK_PASSPHRASE is missing."));
  } else if (expected !== null && String(declared) === expected) {
    checks.push(pass("network_passphrase", `NETWORK_PASSPHRASE matches the configured ${network} network.`));
  } else {
    checks.push(warn("network_passphrase", `NETWORK_PASSPHRASE does not match the configured ${network} network.`));
  }

  const currencies = currencyEntries(parsed);
  if (currencies.length === 0) {
    checks.push(warn("currencies", "No [[CURRENCIES]] entries are declared."));
  } else {
    let invalid = 0;
    for (const entry of currencies) {
      if (!entry || typeof entry !== "object") {
        invalid += 1;
        continue;
      }
      if (!isValidIssuer(entry.issuer) || !isValidAssetCode(entry.code)) invalid += 1;
    }
    if (invalid === 0) {
      checks.push(pass("currencies", `Every [[CURRENCIES]] entry (${currencies.length}) declares a valid issuer and an asset code of at most 12 alphanumeric characters.`));
    } else {
      checks.push(fail("currencies", `${invalid} of ${currencies.length} [[CURRENCIES]] entries have an invalid issuer or an invalid asset code.`));
    }
  }

  const anchored = currencies.filter(
    (entry) => entry && typeof entry === "object" && isTruthyFlag(entry.is_asset_anchored),
  );
  if (anchored.length === 0) {
    checks.push(pass("anchored_assets", "No is_asset_anchored entries are declared."));
  } else {
    const missingType = anchored.filter(
      (entry) => entry.anchor_asset_type === undefined || entry.anchor_asset_type === null || String(entry.anchor_asset_type).trim() === "",
    );
    if (missingType.length === 0) {
      checks.push(pass("anchored_assets", `Every is_asset_anchored entry (${anchored.length}) declares anchor_asset_type.`));
    } else {
      checks.push(fail("anchored_assets", `${missingType.length} of ${anchored.length} is_asset_anchored entries are missing anchor_asset_type.`));
    }
  }

  const documentation = parsed.DOCUMENTATION;
  if (documentation && typeof documentation === "object" && documentation.ORG_NAME !== undefined && String(documentation.ORG_NAME).trim() !== "") {
    checks.push(pass("documentation", "DOCUMENTATION.ORG_NAME is present."));
  } else {
    checks.push(warn("documentation", "DOCUMENTATION.ORG_NAME is missing; wallets display it to users."));
  }

  const accounts = accountEntries(parsed);
  if (accounts.length === 0) {
    checks.push(warn("accounts", "No [[ACCOUNTS]] entries are declared."));
  } else {
    let invalid = 0;
    for (const entry of accounts) {
      const key = accountEntryKey(entry);
      if (!key || !isValidIssuer(key)) invalid += 1;
    }
    if (invalid === 0) {
      checks.push(pass("accounts", `Every [[ACCOUNTS]] entry (${accounts.length}) is a valid Stellar public key.`));
    } else {
      checks.push(fail("accounts", `${invalid} of ${accounts.length} [[ACCOUNTS]] entries are not valid Stellar public keys.`));
    }
  }

  return checks;
}

function unreachableChecks() {
  const message = "Not evaluated: the document is unreachable.";
  return [
    fail("https", "stellar.toml could not be fetched over HTTPS within the timeout."),
    fail("content_type", message),
    fail("size", message),
    fail("cors", message),
    fail("toml_syntax", message),
    fail("version", message),
    fail("network_passphrase", message),
    fail("currencies", message),
    fail("anchored_assets", message),
    fail("documentation", message),
    fail("accounts", message),
  ];
}

function summarise(checks) {
  const summary = { pass: 0, warn: 0, fail: 0 };
  for (const check of checks) {
    if (summary[check.status] !== undefined) summary[check.status] += 1;
  }
  return summary;
}

/**
 * Build the compliance report for a domain's stellar.toml.
 *
 * @param {string} domain - Home domain (validated hostname, no scheme/path).
 * @param {object} [deps] - Test seam: fetchDocument(domain) returning the
 *   hardened helper's metadata shape, or throwing when unreachable.
 * @returns {Promise<{ domain: string, reachable: boolean, checks: Array<{id,status,message}>, summary: {pass:number,warn:number,fail:number} }>}
 */
async function buildTomlReport(domain, { fetchDocument } = {}) {
  let meta = null;
  try {
    if (typeof fetchDocument === "function") {
      meta = await fetchDocument(domain);
    } else {
      const { safeFetchTomlMeta } = require("../utils/safeFetch");
      meta = await safeFetchTomlMeta(domain, { timeoutMs: 5000 });
    }
  } catch {
    meta = null; // never surface upstream error text
  }

  if (!meta || typeof meta !== "object") meta = null;

  const checks = meta ? evaluateDocument(meta) : unreachableChecks();

  return {
    domain,
    reachable: meta !== null,
    checks,
    summary: summarise(checks),
  };
}

/**
 * Cached report accessor used by the route layer.
 *
 * Cache key: `stellar-toml-report:<domain>`; TTL: cacheTTL.toml;
 * `fresh=true` bypasses the read and repopulates the entry.
 *
 * @param {string} domain - Home domain.
 * @param {boolean} [fresh=false] - Bypass the cache read when true.
 * @param {object} [deps] - Test seam forwarded to buildTomlReport.
 * @returns {Promise<{ report: object, cacheHit: boolean }>}
 */
async function fetchTomlReport(domain, fresh = false, deps) {
  const key = `stellar-toml-report:${domain}`;

  if (!fresh) {
    const cached = cacheService.get(key);
    if (cached !== undefined) {
      return { report: cached, cacheHit: true };
    }
  }

  const report = await buildTomlReport(domain, deps);
  cacheService.set(key, report, cacheTTL.toml);
  return { report, cacheHit: false };
}

module.exports = {
  buildTomlReport,
  fetchTomlReport,
  NETWORK_PASSPHRASES,
  MAX_TOML_BYTES,
};
