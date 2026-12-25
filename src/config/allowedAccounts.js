/**
 * Loads the optional account allowlist.
 *
 *   ALLOWED_ACCOUNTS       comma-separated G... addresses
 *   ALLOWED_ACCOUNTS_FILE  path to a file with one G... address per line
 *
 * Leaving both unset (or blank) keeps the API open. Anything else must be
 * fully valid: a typo stops startup instead of silently opening or narrowing
 * access.
 */

const fs = require("fs");
const { StrKey } = require("@stellar/stellar-sdk");

const MAX_ALLOWED_ACCOUNTS = 10_000;

/**
 * @param {Array<{ value: string, position: string }>} entries
 * @param {string} source - Variable name used in error messages.
 * @returns {Set<string>}
 */
function buildAllowlist(entries, source) {
  if (entries.length === 0) {
    throw new Error(`${source} is set but contains no account addresses.`);
  }
  if (entries.length > MAX_ALLOWED_ACCOUNTS) {
    throw new Error(
      `${source} has ${entries.length} entries; the maximum is ${MAX_ALLOWED_ACCOUNTS}.`,
    );
  }

  for (const { value, position } of entries) {
    if (!StrKey.isValidEd25519PublicKey(value)) {
      // Never echo the value: a pasted secret seed would end up in the logs.
      throw new Error(
        `${source} has an invalid entry at ${position}. Every entry must be a Stellar account address (G..., 56 characters).`,
      );
    }
  }
  return new Set(entries.map(({ value }) => value));
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Set<string>|null} Allowed addresses, or null when every account is allowed.
 * @throws {Error} When the configuration is ambiguous, unreadable or invalid.
 */
function loadAllowedAccounts(env = process.env) {
  const inline = (env.ALLOWED_ACCOUNTS || "").trim();
  const file = (env.ALLOWED_ACCOUNTS_FILE || "").trim();

  if (inline && file) {
    throw new Error("Set either ALLOWED_ACCOUNTS or ALLOWED_ACCOUNTS_FILE, not both.");
  }

  if (inline) {
    const entries = inline
      .split(",")
      .map((value, index) => ({ value: value.trim(), position: `position ${index + 1}` }))
      .filter(({ value }) => value);
    return buildAllowlist(entries, "ALLOWED_ACCOUNTS");
  }

  if (file) {
    let content;
    try {
      content = fs.readFileSync(file, "utf8");
    } catch (err) {
      const reason = /** @type {NodeJS.ErrnoException} */ (err).code || "unknown error";
      throw new Error(`ALLOWED_ACCOUNTS_FILE could not be read (${reason}): ${file}`);
    }
    const entries = content
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)
      .map((value, index) => ({ value: value.trim(), position: `line ${index + 1}` }))
      .filter(({ value }) => value);
    return buildAllowlist(entries, "ALLOWED_ACCOUNTS_FILE");
  }

  return null;
}

module.exports = { loadAllowedAccounts, MAX_ALLOWED_ACCOUNTS };
