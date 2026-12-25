const express = require("express");
const { validateBody } = require("../middleware/validateBody");
const schemas = require("../middleware/bodySchemas");
const router = express.Router();
const { server, NETWORK, fetchAccountCreation } = require("../config/stellar");
const { success, toISOTimestamp } = require("../utils/response");
const {
  makeAccountNotFoundError,
  makeTrustlineNotFoundError,
} = require("../utils/errors");
const cacheService = require("../services/cache");
const watchlistService = require("../services/watchlistService");
const cacheTTL = require("../config/cacheConfig");
const { singleFlight } = require("../utils/singleFlight");
const {
  validateAccountId,
  validateAssetCode,
  validateLimit,
  validateOrder,
  validateISODate,
} = require("../utils/validators");
const { validateEffectType } = require("../utils/effectTypes");
const { accountSummaryRateLimiter } = require("../middleware/rateLimiter");
const registerParamValidation = require("../middleware/validateRouteParams");
const minResponseTime = require("../middleware/minResponseTime");
const { startHorizonTimer, stopHorizonTimer } = require("../middleware/requestLogger");
registerParamValidation(router);
// Pad synchronous format-validation 400s so they cannot be distinguished from
// Horizon-backed rejections by response time (account-enumeration hardening).
router.use(minResponseTime);

/**
 * Calls a Horizon-backed async function and records the duration on req
 * so the request logger can include horizonResponseTimeMs in the log entry.
 *
 * @template T
 * @param {import('express').Request} req
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function withHorizonTiming(req, fn) {
  startHorizonTimer(req);
  try {
    return await fn();
  } finally {
    stopHorizonTimer(req);
  }
}

const { buildAccountAgeResponse } = require("../utils/accountAge");
const { parsePaginationParams } = require("../utils/pagination");
const { selectFields } = require("../utils/selectFields");
const { cacheKey: buildCacheKey, isFresh } = require("../utils/cacheKey");
const { formatLedgerSequence } = require("../utils/formatLedgerSequence");


const axios = require("axios");
const { Asset, StrKey } = require("@stellar/stellar-sdk");
const { requireAccount } = require("../utils/accountLoader");
const { normalizeAsset, normalizeAssetFromString } = require("../utils/asset");
const { isNativeAsset, isNonNativeAsset } = require("../utils/assetHelpers");
const {
  getAssetMetadataFromToml,
  fetchStellarToml,
  fetchStellarTomlResult,
  normaliseStellarToml,
} = require("../utils/tomlResolver");
const { formatBalance } = require("../utils/formatBalance");
const { parseStellarAmount } = require("../utils/parseStellarAmount");
const { formatAmount } = require("../utils/formatAmount");
const { mapAccountTrade } = require("../utils/mapAccountTrade");
const { toCsv, parseExportFormat, csvAmount } = require("../utils/csv");

// Cache TTL for account endpoint responses (in seconds)
const CACHE_TTL_ACCOUNT = parseInt(process.env.CACHE_TTL_ACCOUNT_MS, 10) / 1000 || 10;

/**
 * All Stellar Horizon operation types that can appear inside a transaction.
 * Used to validate the optional ?type= query parameter on the transactions endpoint.
 * Source: https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/operations/object
 */
const VALID_OPERATION_TYPES = new Set([
  "create_account",
  "payment",
  "path_payment_strict_receive",
  "path_payment_strict_send",
  "manage_sell_offer",
  "manage_buy_offer",
  "create_passive_sell_offer",
  "set_options",
  "change_trust",
  "allow_trust",
  "account_merge",
  "inflation",
  "manage_data",
  "bump_sequence",
  "create_claimable_balance",
  "claim_claimable_balance",
  "begin_sponsoring_future_reserves",
  "end_sponsoring_future_reserves",
  "revoke_sponsorship",
  "clawback",
  "clawback_claimable_balance",
  "set_trust_line_flags",
  "liquidity_pool_deposit",
  "liquidity_pool_withdraw",
  "invoke_host_function",
  "bump_footprint_expiration",
  "restore_footprint",
  "extend_footprint_ttl",
]);

function normalizeSignerType(type) {
  const normalized = String(type || "").toLowerCase();

  if (
    normalized === "ed25519_public_key" ||
    normalized === "ed25519" ||
    normalized === "signer_key_type_ed25519"
  ) {
    return "ed25519_public_key";
  }

  if (
    normalized === "sha256_hash" ||
    normalized === "hash_x" ||
    normalized === "signer_key_type_hash_x"
  ) {
    return "hash_x";
  }

  if (
    normalized === "preauth_tx" ||
    normalized === "pre_auth_tx" ||
    normalized === "signer_key_type_pre_auth_tx"
  ) {
    return "pre_auth_tx";
  }

  return type || "unknown";
}

const LOW_THRESHOLD_OPERATIONS = new Set([
  "allow_trust",
  "bump_sequence",
  "set_trust_line_flags",
]);
const KNOWN_OPERATION_TYPES = new Set([
  ...LOW_THRESHOLD_OPERATIONS,
  "account_merge",
  "begin_sponsoring_future_reserves",
  "change_trust",
  "claim_claimable_balance",
  "clawback",
  "clawback_claimable_balance",
  "create_account",
  "create_claimable_balance",
  "create_passive_sell_offer",
  "end_sponsoring_future_reserves",
  "extend_footprint_ttl",
  "inflation",
  "invoke_host_function",
  "liquidity_pool_deposit",
  "liquidity_pool_withdraw",
  "manage_buy_offer",
  "manage_data",
  "manage_sell_offer",
  "path_payment_strict_receive",
  "path_payment_strict_send",
  "payment",
  "restore_footprint",
  "revoke_sponsorship",
  "set_options",
]);
const HIGH_THRESHOLD_SET_OPTIONS = new Set([
  "masterWeight",
  "master_weight",
  "lowThreshold",
  "low_threshold",
  "medThreshold",
  "med_threshold",
  "mediumThreshold",
  "medium_threshold",
  "highThreshold",
  "high_threshold",
  "signer",
]);

function normalizeOperationType(type) {
  return type
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/-/g, "_")
    .toLowerCase();
}

function operationThresholdLevel(operation) {
  const type = normalizeOperationType(operation.type);
  if (!KNOWN_OPERATION_TYPES.has(type)) return null;
  if (LOW_THRESHOLD_OPERATIONS.has(type)) return "low";
  if (type === "account_merge") return "high";
  if (type === "set_options") {
    const options = operation.options && typeof operation.options === "object"
      ? { ...operation, ...operation.options }
      : operation;
    if (
      [...HIGH_THRESHOLD_SET_OPTIONS].some(
        (key) =>
          Object.prototype.hasOwnProperty.call(options, key) &&
          options[key] !== null &&
          options[key] !== undefined,
      )
    ) {
      return "high";
    }
  }
  return "medium";
}

function containsSecretOrSignature(value) {
  if (typeof value === "string") {
    return StrKey.isValidEd25519SecretSeed(value);
  }
  if (Array.isArray(value)) {
    return value.some(containsSecretOrSignature);
  }
  if (value && typeof value === "object") {
    return Object.entries(value).some(
      ([key, entry]) => /secret|signature/i.test(key) || containsSecretOrSignature(entry),
    );
  }
  return false;
}

function sendAuthorizationCheckError(res, type, message) {
  return res.status(400).json({
    success: false,
    error: { type, message },
  });
}

function normalizeSigningKeysResponse(account) {
  const signers = (account.signers || []).map((signer) => ({
    key: signer.key,
    weight: Number(signer.weight) || 0,
    type: normalizeSignerType(signer.type),
    sponsoredBy: signer.sponsor || signer.sponsored_by || null,
  }));

  const masterSigner = signers.find(
    (signer) =>
      signer.key === account.id && signer.type === "ed25519_public_key",
  );

  return {
    signers,
    masterWeight: masterSigner ? masterSigner.weight : 0,
    thresholds: {
      lowThreshold: account.thresholds?.low_threshold ?? 0,
      medThreshold: account.thresholds?.med_threshold ?? 0,
      highThreshold: account.thresholds?.high_threshold ?? 0,
    },
  };
}

function handleAccountNotFound(err, next, accountId) {
  if (err && err.response && err.response.status === 404) {
    return next(makeAccountNotFoundError(accountId, NETWORK));
  }
  if (err && err.isAccountNotFound) {
    return next(err);
  }
  next(err);
}

function formatAccountBalances(account) {
  const xlmBalance = (account.balances || []).find((b) => isNativeAsset(b));
  const assets = (account.balances || [])
    .filter((b) => isNonNativeAsset(b))
    .map((b) => ({
      asset: normalizeAsset(b.asset_code, b.asset_issuer, b.asset_type),
      balance: b.balance,
      limit: b.limit,
      buyingLiabilities: b.buying_liabilities,
      sellingLiabilities: b.selling_liabilities,
      isAuthorized: b.is_authorized,
      isClawbackEnabled: b.is_clawback_enabled,
    }));

  return {
    xlm: {
      balance: xlmBalance
        ? formatBalance(xlmBalance.balance)
        : formatBalance("0.0000000"),
      buyingLiabilities: xlmBalance
        ? formatBalance(xlmBalance.buying_liabilities)
        : formatBalance("0"),
      sellingLiabilities: xlmBalance
        ? formatBalance(xlmBalance.selling_liabilities)
        : formatBalance("0"),
    },
    assets,
  };
}

function toSevenDecimalString(value) {
  const parsed = Number(value ?? 0);
  if (!Number.isFinite(parsed)) return "0.0000000";
  return parsed.toFixed(7);
}

function normalizeAssetShape(asset) {
  if (!asset) return { code: null, issuer: null, type: "credit_alphanum4" };

  if (asset === "native" || isNativeAsset(asset)) {
    return { code: "XLM", issuer: null, type: "native" };
  }

  if (typeof asset === "string") {
    const [code, issuer] = asset.split(":");
    if (code && issuer) {
      return {
        code,
        issuer,
        type: code.length > 4 ? "credit_alphanum12" : "credit_alphanum4",
      };
    }
    return { code: asset, issuer: null, type: "credit_alphanum4" };
  }

  const code = asset.code || asset.asset_code || asset.assetCode || null;
  const issuer = asset.issuer || asset.asset_issuer || asset.assetIssuer || null;
  const type = asset.type || asset.asset_type || asset.assetType || (code && code.length > 4 ? "credit_alphanum12" : "credit_alphanum4");

  return { code, issuer, type };
}

function normalizeClaimableBalance(balanceRecord) {
  return {
    balanceId: balanceRecord.id || balanceRecord.balance_id || null,
    asset: normalizeAssetShape(balanceRecord.asset),
    amount: toSevenDecimalString(balanceRecord.amount),
    sponsor: balanceRecord.sponsor || null,
    createdAt: balanceRecord.created_at || null,
    claimants: Array.isArray(balanceRecord.claimants) ? balanceRecord.claimants : [],
  };
}

async function resolveTrustlineToml(balance, issuerCache, tomlCache, includeMetadata) {
  const assetIssuer = balance.asset_issuer;
  const assetCode = balance.asset_code;

  if (!includeMetadata) {
    return {
      asset: {
        code: assetCode,
        issuer: assetIssuer,
        type: balance.asset_type,
      },
      balance: balance.balance,
      limit: balance.limit,
      isAuthorized: balance.is_authorized,
      isAuthorizedToMaintainLiabilities:
        balance.is_authorized_to_maintain_liabilities,
    };
  }

  if (!issuerCache.has(assetIssuer)) {
    issuerCache.set(
      assetIssuer,
      server
        .loadAccount(assetIssuer)
        .then((a) => a.home_domain || null)
        .catch(() => null),
    );
  }

  const homeDomain = await issuerCache.get(assetIssuer);

  let toml = null;
  if (homeDomain) {
    if (!tomlCache.has(homeDomain)) {
      tomlCache.set(homeDomain, homeDomain);
    }
    try {
      toml = await getAssetMetadataFromToml(homeDomain, assetCode);
    } catch (_) {
      toml = null;
    }
  }

  return {
    asset: {
      code: assetCode,
      issuer: assetIssuer,
      type: balance.asset_type,
    },
    balance: balance.balance,
    limit: balance.limit,
    isAuthorized: balance.is_authorized,
    isAuthorizedToMaintainLiabilities:
      balance.is_authorized_to_maintain_liabilities,
    metadata: toml,
  };
}

/**
 * GET /account/:id/trustlines
 *
 * Query params:
 *   - assetCode (string, optional): filters trustlines to a single asset code
 *   - sponsored (boolean, optional): when "true", returns only trustlines
 *     where sponsoredBy is not null; when "false", returns only trustlines
 *     where sponsoredBy is null. Omitted returns all trustlines.
 */
router.get("/:id/trustlines", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const includeMetadata = req.query.includeMetadata === "true";
    const { assetCode } = req.query;
    const sponsored = req.query.sponsored;
    const hasSponsoredFilter = typeof sponsored === "boolean";
    const cacheKey = `trustlines:${id}`;

    // Only read from cache for unfiltered requests; filtered results are subsets
    // of the full list and must not be served from the full-list cache entry.
    if (!fresh && !assetCode && !hasSponsoredFilter) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const issuerCache = new Map();
    const tomlCache = new Map();

    const trustlineBalances = (account.balances || []).filter(
      (b) => isNonNativeAsset(b),
    );

    let trustlines = await Promise.all(
      trustlineBalances.map((b) =>
        resolveTrustlineToml(b, issuerCache, tomlCache, includeMetadata),
      ),
    );

    if (assetCode) {
      const filterLower = assetCode.toLowerCase();
      trustlines = trustlines.filter(
        (t) => t.asset.code.toLowerCase() === filterLower,
      );
    }

    if (hasSponsoredFilter) {
      trustlines = trustlines.filter((t) =>
        sponsored ? t.sponsoredBy !== null : t.sponsoredBy === null,
      );
    }

    return success(res, {
      accountId: account.id,
      trustlines,
      count: trustlines.length,
      assets: trustlines,
      assetCount: trustlines.length,
      items: trustlines,
      total: trustlines.length,
      limit: null,
      cursor: null,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/trustline-limits
 *
 * Returns trustline limit information for an account, including capacity
 * utilization and whether each trustline is near its limit.
 *
 * Query params:
 *   - fresh (boolean, default: false) — bypasses the cache when set to "true"
 *
 * Response headers:
 *   - X-Cache: HIT  — served from cache
 *   - X-Cache: MISS — fetched live from Horizon and cached
 *
 * Returns:
 *   { success: true, data: { accountId, trustlines: [{ asset, balance, limit, usedPercent, nearLimit }] } }
 *   - usedPercent: percentage of the limit that is currently used (0-100)
 *   - nearLimit: true if usedPercent >= 95
 */
router.get("/:id/trustline-limits", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const cacheKey = `trustline-limits:${id}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const trustlineBalances = (account.balances || []).filter(
      (b) => isNonNativeAsset(b),
    );

    const trustlines = trustlineBalances.map((b) => {
      const balance = parseFloat(b.balance);
      const limit = parseFloat(b.limit);
      const usedPercent = limit > 0 ? (balance / limit) * 100 : 0;
      const nearLimit = usedPercent >= 95;

      return {
        asset: {
          code: b.asset_code,
          issuer: b.asset_issuer,
          type: b.asset_type,
        },
        balance: b.balance,
        limit: b.limit,
        usedPercent,
        nearLimit,
      };
    });

    const data = {
      accountId: id,
      trustlines,
    };

    cacheService.set(cacheKey, data, cacheTTL.trustlines);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/balances
 *
 * Returns XLM and asset balances for an account.
 *
 * Query params:
 *   - assets (string, optional) — comma-separated asset identifiers to filter by.
 *     Format: "XLM" for native, "CODE:ISSUER" for issued assets.
 *     Invalid identifiers are ignored. Example: ?assets=XLM,USDC:GA...
 *   - native (boolean, optional) — when "true", returns only the native XLM balance.
 *     Works independently of the assets filter.
 */
router.get("/:id/balances", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const formatted = formatAccountBalances(account);

    const nativeOnly = req.query.native === "true" || req.query.native === true;

    if (nativeOnly) {
      // Return only native XLM balance
      return success(res, {
        xlm: formatted.xlm,
        assets: [],
      });
    }

    const assetsFilter = req.query.assets;
    if (assetsFilter) {
      const requested = assetsFilter.split(",").map((s) => s.trim()).filter(Boolean);
      const matches = [];

      for (const identifier of requested) {
        if (identifier.toUpperCase() === "XLM") {
          matches.push("__xlm__");
          continue;
        }
        const colonIdx = identifier.indexOf(":");
        if (colonIdx === -1) continue; // invalid, ignore
        const code = identifier.slice(0, colonIdx).toUpperCase();
        const issuer = identifier.slice(colonIdx + 1);
        if (!code || !issuer) continue;
        matches.push(`${code}:${issuer}`);
      }

      const matchSet = new Set(matches);

      // Filter xlm
      if (!matchSet.has("__xlm__")) {
        formatted.xlm = {
          balance: "0.0000000",
          buyingLiabilities: "0.0000000",
          sellingLiabilities: "0.0000000",
        };
      }

      // Filter assets
      formatted.assets = formatted.assets.filter((a) => {
        const key = `${a.asset.code}:${a.asset.issuer}`;
        return matchSet.has(key);
      });
    }

    return success(res, formatted);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/native-balance
 */
router.get("/:id/native-balance", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const xlmBalance = (account.balances || []).find(
      (b) => isNativeAsset(b),
    );

    if (!xlmBalance) {
      return success(res, {
        balance: formatBalance("0.0000000"),
        buyingLiabilities: formatBalance("0.0000000"),
        sellingLiabilities: formatBalance("0.0000000"),
      });
    }

    return success(res, {
      balance: formatBalance(xlmBalance.balance),
      buyingLiabilities: formatBalance(xlmBalance.buying_liabilities),
      sellingLiabilities: formatBalance(xlmBalance.selling_liabilities),
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/asset-balance/:assetCode/:assetIssuer
 *
 * Returns the balance for a specific asset trustline without fetching all balances.
 *
 * Path params:
 *   - id (string, required) — Stellar account public key (G...)
 *   - assetCode (string, required) — Asset code (e.g., USDC)
 *   - assetIssuer (string, required) — Issuer public key (G...)
 *
 * Query params:
 *   - fresh (boolean, default: false) — bypasses the cache when set to "true"
 *
 * Response headers:
 *   - X-Cache: HIT  — served from cache
 *   - X-Cache: MISS — fetched live from Horizon and cached
 *
 * Returns:
 *   - 200: { success: true, data: { asset, balance, limit, buyingLiabilities, sellingLiabilities, isAuthorized } }
 *   - 404: Asset trustline not found on the account
 */
router.get("/:id/asset-balance/:assetCode/:assetIssuer", async (req, res, next) => {
  try {
    const { id, assetCode, assetIssuer } = req.params;
    validateAccountId(id);
    validateAccountId(assetIssuer);
    validateAssetCode(assetCode);

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const cacheKey = `asset-balance:${id}:${assetCode.toUpperCase()}:${assetIssuer}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const normalizedAssetCode = assetCode.toUpperCase();
    const trustline = (account.balances || []).find(
      (b) =>
        isNonNativeAsset(b) &&
        b.asset_code === normalizedAssetCode &&
        b.asset_issuer === assetIssuer
    );

    if (!trustline) {
      return next(makeTrustlineNotFoundError(id, normalizedAssetCode, assetIssuer));
    }

    const assetType = normalizedAssetCode.length > 4 ? "credit_alphanum12" : "credit_alphanum4";

    const data = {
      asset: {
        code: normalizedAssetCode,
        issuer: assetIssuer,
        type: assetType,
      },
      balance: toSevenDecimalString(trustline.balance),
      limit: toSevenDecimalString(trustline.limit),
      buyingLiabilities: toSevenDecimalString(trustline.buying_liabilities || "0"),
      sellingLiabilities: toSevenDecimalString(trustline.selling_liabilities || "0"),
      isAuthorized: trustline.is_authorized === true,
      isAuthorizedToMaintainLiabilities: trustline.is_authorized_to_maintain_liabilities === true,
    };

    cacheService.set(cacheKey, data, cacheTTL.assetBalance);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/sequence
 *
 * Returns the current sequence number for an account.
 *
 * Sequence numbers only change when a transaction submitted by the account is
 * applied to the ledger, making short-term caching effective. Responses are
 * cached per account ID.
 *
 * Query params:
 *   - fresh (boolean, default: false) — bypasses the cache when set to "true"
 *
 * Response headers:
 *   - X-Cache: HIT  — served from cache
 *   - X-Cache: MISS — fetched live from Horizon and cached
 *
 * Cache TTL is configurable via the CACHE_TTL_SEQUENCE_MS environment variable
 * (default: 20 000 ms / 20 seconds).
 */
router.get("/:id/sequence", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const cacheKey = `sequence:${id}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached !== undefined) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const data = {
      accountId: account.id,
      sequence: account.sequence,
      lastModifiedLedger: formatLedgerSequence(account.last_modified_ledger),
    };

    cacheService.set(cacheKey, data, cacheTTL.sequence);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/signing-keys
 */
router.get("/:id/signing-keys", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    return success(res, normalizeSigningKeysResponse(account));
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/delegated-signers
 * Returns additional account signers and whether each signer account is multisig.
 */
router.get("/:id/delegated-signers", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await server.loadAccount(id);
    const delegatedSigners = (account.signers || []).filter(
      (signer) =>
        signer.key !== account.id &&
        (!signer.type || normalizeSignerType(signer.type) === "ed25519_public_key"),
    );

    const resolvedSigners = await Promise.all(
      delegatedSigners.map(async (signer) => {
        const signerAccount = await server.loadAccount(signer.key);
        const signerEntries = signerAccount.signers || [];
        const masterSigner = signerEntries.find(
          (entry) => entry.key === signerAccount.id,
        );
        const masterWeight = Number(
          masterSigner?.weight ?? signerAccount.master_weight ?? 0,
        );
        const thresholds = signerAccount.thresholds || {};
        const isMultisig =
          signerEntries.length > 1 ||
          Number(thresholds.low_threshold ?? 0) > masterWeight ||
          Number(thresholds.med_threshold ?? 0) > masterWeight ||
          Number(thresholds.high_threshold ?? 0) > masterWeight;

        return {
          key: signer.key,
          weight: Number(signer.weight) || 0,
          type: normalizeSignerType(signer.type),
          isMultisig,
        };
      }),
    );

    return success(res, {
      accountId: account.id,
      delegatedSigners: resolvedSigners,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/multisig-info
 *
 * Returns a human-readable summary of an account's multisig configuration,
 * including whether the account is multisig-enabled, all three threshold
 * levels, the master-key weight, and each signer with its key, weight, and type.
 *
 * An account is considered "multisig" when it has more than one signer OR
 * when any threshold is greater than 1 (i.e. no single signer can unilaterally
 * authorise every operation class).
 *
 * @example
 *   GET /account/GABC.../multisig-info
 */
router.get("/:id/multisig-info", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    // Normalise every signer: camelCase fields, human-readable type,
    // and sponsoredBy always present (string or null — never omitted).
    const signers = (account.signers || []).map((s) => ({
      key: s.key,
      weight: Number(s.weight) || 0,
      type: normalizeSignerType(s.type),
      sponsoredBy: s.sponsor || s.sponsored_by || null,
    }));

    const thresholds = {
      low: account.thresholds?.low_threshold ?? 0,
      medium: account.thresholds?.med_threshold ?? 0,
      high: account.thresholds?.high_threshold ?? 0,
    };

    // Master key is the signer whose key matches the account ID itself.
    const masterSigner = signers.find((s) => s.key === account.id);
    const masterWeight = masterSigner ? masterSigner.weight : 0;

    // The account is "multisig" when it requires more than one party to sign,
    // which is true if there is more than one registered signer OR any
    // threshold exceeds the weight of the master key alone.
    // Cast to boolean explicitly so the field is always true/false, never truthy.
    const isMultisig = Boolean(
      signers.length > 1 ||
      thresholds.low > masterWeight ||
      thresholds.medium > masterWeight ||
      thresholds.high > masterWeight,
    );

    return success(res, {
      accountId: account.id,
      isMultisig,
      masterWeight,
      thresholds,
      signers,
      signerCount: signers.length,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});



/**
 * GET /account/:id/operations
 *
 * Returns a paginated list of operations for the specified account.
 * Each operation includes its ID, type, creation timestamp, transaction hash,
 * and type-specific fields (e.g. amount, asset for payments).
 *
 * Query params:
 *   - limit  (number, default: 20, max: 200)
 *   - cursor (string, optional pagination cursor)
 *   - type   (string, optional) — filter to operations of a specific type
 *            e.g. ?type=payment, ?type=change_trust, ?type=create_account
 *
 * Returns 400 if an unrecognised operation type is supplied.
 * Returns 404 if the account does not exist.
 *
 * @example
 *   GET /account/:id/operations?type=payment&limit=50
 *   GET /account/:id/operations?cursor=123456789
 */
router.get("/:id/operations", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // --- ?type= validation ---
    const rawType = req.query.type;
    if (rawType !== undefined) {
      const normalizedType = String(rawType).toLowerCase().trim();
      if (!VALID_OPERATION_TYPES.has(normalizedType)) {
        const err = new Error(
          `Unknown operation type "${rawType}". Valid types are: ${[...VALID_OPERATION_TYPES].sort().join(", ")}.`
        );
        err.isValidation = true;
        err.field = "type";
        err.receivedValue = rawType;
        err.expectedFormat = [...VALID_OPERATION_TYPES].sort().join(", ");
        return next(err);
      }
    }

    const { limit, cursor } = parsePaginationParams(req.query, 200);

    // Ensure account exists for proper 404s
    await withHorizonTiming(req, () => server.loadAccount(id));

    let query = server.operations().forAccount(id).limit(limit).order("desc");
    if (cursor) query = query.cursor(cursor);

    const operationsResponse = await query.call();
    const records = operationsResponse.records || [];

    // Filter by type if requested
    const filteredRecords = rawType
      ? records.filter((op) => op.type === String(rawType).toLowerCase().trim())
      : records;

    const operations = filteredRecords.map((op) => {
      const operationId = op.id;
      const type = op.type;
      const createdAt = toISOTimestamp(op.created_at);
      const transactionHash = op.transaction_hash;

      // Build base operation object
      const operation = {
        operationId,
        type,
        createdAt,
        transactionHash,
      };

      // Add type-specific fields
      // Payment operations
      if (type === "payment") {
        const assetType = op.asset_type || "native";
        operation.amount = op.amount;
        operation.asset = isNativeAsset({ type: assetType })
          ? { code: "XLM", issuer: null, type: "native" }
          : {
            code: op.asset_code || null,
            issuer: op.asset_issuer || null,
            type: assetType,
          };
        operation.from = op.from;
        operation.to = op.to;
      }

      // Create account operations
      if (type === "create_account") {
        operation.startingBalance = op.starting_balance;
        operation.funder = op.funder;
        operation.account = op.account;
      }

      // Path payment operations
      if (type === "path_payment_strict_receive" || type === "path_payment_strict_send") {
        operation.amount = op.amount;
        operation.sourceAmount = op.source_amount;
        operation.sourceMax = op.source_max;
        operation.from = op.from;
        operation.to = op.to;

        const sourceAssetType = op.source_asset_type || "native";
        operation.sourceAsset = isNativeAsset({ type: sourceAssetType })
          ? { code: "XLM", issuer: null, type: "native" }
          : {
            code: op.source_asset_code || null,
            issuer: op.source_asset_issuer || null,
            type: sourceAssetType,
          };

        const assetType = op.asset_type || "native";
        operation.asset = isNativeAsset({ type: assetType })
          ? { code: "XLM", issuer: null, type: "native" }
          : {
            code: op.asset_code || null,
            issuer: op.asset_issuer || null,
            type: assetType,
          };
      }

      // Change trust operations
      if (type === "change_trust") {
        const assetType = op.asset_type || "credit_alphanum4";
        operation.asset = {
          code: op.asset_code || null,
          issuer: op.asset_issuer || null,
          type: assetType,
        };
        operation.limit = op.limit;
        operation.trustor = op.trustor;
      }

      // Manage offer operations
      if (
        type === "manage_sell_offer" ||
        type === "manage_buy_offer" ||
        type === "create_passive_sell_offer"
      ) {
        operation.amount = op.amount;
        operation.price = op.price;
        operation.offerId = op.offer_id;

        const buyingAssetType = op.buying_asset_type || "native";
        operation.buyingAsset = isNativeAsset({ type: buyingAssetType })
          ? { code: "XLM", issuer: null, type: "native" }
          : {
            code: op.buying_asset_code || null,
            issuer: op.buying_asset_issuer || null,
            type: buyingAssetType,
          };

        const sellingAssetType = op.selling_asset_type || "native";
        operation.sellingAsset = isNativeAsset({ type: sellingAssetType })
          ? { code: "XLM", issuer: null, type: "native" }
          : {
            code: op.selling_asset_code || null,
            issuer: op.selling_asset_issuer || null,
            type: sellingAssetType,
          };
      }

      // Account merge operations
      if (type === "account_merge") {
        operation.account = op.account;
        operation.into = op.into;
      }

      // Set options operations
      if (type === "set_options") {
        if (op.home_domain !== undefined) operation.homeDomain = op.home_domain;
        if (op.signer_key !== undefined) {
          operation.signer = {
            key: op.signer_key,
            weight: op.signer_weight,
          };
        }
        if (op.master_key_weight !== undefined)
          operation.masterKeyWeight = op.master_key_weight;
        if (op.low_threshold !== undefined)
          operation.lowThreshold = op.low_threshold;
        if (op.med_threshold !== undefined)
          operation.medThreshold = op.med_threshold;
        if (op.high_threshold !== undefined)
          operation.highThreshold = op.high_threshold;
      }

      // Claimable balance operations
      if (type === "create_claimable_balance") {
        const assetType = op.asset_type || "native";
        operation.amount = op.amount;
        operation.asset = isNativeAsset({ type: assetType })
          ? { code: "XLM", issuer: null, type: "native" }
          : {
            code: op.asset_code || null,
            issuer: op.asset_issuer || null,
            type: assetType,
          };
      }

      if (type === "claim_claimable_balance") {
        operation.balanceId = op.balance_id;
        operation.claimant = op.claimant;
      }

      // Liquidity pool operations
      if (type === "liquidity_pool_deposit" || type === "liquidity_pool_withdraw") {
        operation.liquidityPoolId = op.liquidity_pool_id;
        if (op.reserves_max) operation.reservesMax = op.reserves_max;
        if (op.reserves_min) operation.reservesMin = op.reserves_min;
        if (op.reserves_deposited) operation.reservesDeposited = op.reserves_deposited;
        if (op.reserves_received) operation.reservesReceived = op.reserves_received;
        if (op.shares) operation.shares = op.shares;
      }

      return operation;
    });

    const nextCursor =
      filteredRecords.length > 0
        ? filteredRecords[filteredRecords.length - 1].paging_token || null
        : null;

    return success(res, {
      operations,
    }, {
      meta: {
        count: operations.length,
        limit,
        order: "desc",
        nextCursor: operations.length ? nextCursor : null,
        hasMore: nextCursor !== null,
      },
    });
  } catch (err) {
    if (err && err.response && err.response.status === 404) {
      return next(makeAccountNotFoundError(req.params.id, NETWORK));
    }
    if (err && err.isAccountNotFound) return next(err);
    next(err);
  }
});

/**
 * GET /account/:id/payments
 *
 * Returns payment operations for an account by calling
 * `server.payments().forAccount(id)` — the Horizon payments stream — and
 * normalising each record into the StellarKit shape.
 *
 * Covered operation types:
 *   - payment                    → direct XLM or asset transfer
 *   - path_payment_strict_send   → cross-asset path payment (exact send amount)
 *   - path_payment_strict_receive→ cross-asset path payment (exact receive amount)
 *   - create_account             → initial account funding (treated as XLM payment)
 *
 * Query params:
 *   - limit       (number,  default: 10, max: 200)
 *   - cursor      (string,  pagination cursor from previous response)
 *   - order       ("asc"|"desc", default: "desc")
 *   - assetCode   (string,  optional) — filter to payments involving this asset code
 *   - assetIssuer (string,  optional) — narrow assetCode filter to a specific issuer
 *   - startDate   (ISO 8601 string, optional) — exclude records before this date
 *   - endDate     (ISO 8601 string, optional) — exclude records after this date
 *
 * Response shape (each item):
 *   {
 *     paymentId:     string,
 *     type:          "payment"|"path_payment_strict_send"|"path_payment_strict_receive"|"create_account",
 *     from:          string,   // sender public key
 *     to:            string,   // receiver public key
 *     asset:         { code, issuer, type },  // destination asset
 *     amount:        string,   // destination amount (7 decimals)
 *     sourceAsset:   { code, issuer, type } | undefined,  // path payments only
 *     sourceAmount:  string | undefined,                  // path payments only
 *     createdAt:     string,
 *     transactionHash: string,
 *   }
 */
router.get("/:id/payments", async (req, res, next) => {
  // Define allowed fields for sparse fieldset selection
  const ALLOWED_FIELDS = [
    'paymentId',
    'type',
    'from',
    'to',
    'asset',
    'asset.code',
    'asset.issuer',
    'asset.type',
    'amount',
    'sourceAsset',
    'sourceAsset.code',
    'sourceAsset.issuer',
    'sourceAsset.type',
    'sourceAmount',
    'createdAt',
    'transactionHash'
  ];

  try {
    const { id } = req.params;
    if (req.originalUrl && req.originalUrl.includes("//")) {
      validateAccountId("");
    }
    const reservedWords = [
      "sequence", "home-domain", "min-balance", "flags", "signers",
      "trustlines", "analytics", "balances", "summary", "sponsorship",
      "subentry-health", "merge-eligibility", "offers", "payments",
      "operation-breakdown", "offer-history", "timeline", "data",
      "pool-positions", "risk-score", "trustline-health", "age", "volume",
      "payment-summary", "net-flow", "operations",
    ];
    if (reservedWords.includes(id)) {
      return next();
    }
    validateAccountId(id);
    const format = parseExportFormat(req.query.format);

    const { limit, order, cursor } = parsePaginationParams(req.query);

    // ── Optional filters ──────────────────────────────────────────────────
    // assetCode / assetIssuer are applied after fetching so that the Horizon
    // page size matches the requested limit exactly even when some records are
    // filtered out.  This is consistent with how other filtered endpoints in
    // the project work (e.g. /trustlines).
    const filterCode = req.query.assetCode ? String(req.query.assetCode).toUpperCase() : null;
    const filterIssuer = req.query.assetIssuer ? String(req.query.assetIssuer) : null;

    // Date filters — ISO 8601, validated below
    let startDate = null;
    let endDate = null;
    if (req.query.startDate !== undefined) {
      startDate = validateISODate(req.query.startDate, "startDate");
    }
    if (req.query.endDate !== undefined) {
      endDate = validateISODate(req.query.endDate, "endDate");
    }
    if (startDate && endDate && startDate >= endDate) {
      const err = new Error("Query param 'startDate' must be before 'endDate'.");
      err.isValidation = true;
      err.field = "startDate";
      err.receivedValue = req.query.startDate;
      err.expectedFormat = "ISO 8601 date earlier than endDate";
      err.status = 400;
      throw err;
    }

    const cacheKey = buildCacheKey(req, {
      namespace: `account-payments:${id}`,
      allowedParams: ["limit", "order", "cursor", "assetCode", "assetIssuer", "startDate", "endDate"],
      defaults: { limit: 20, order: "desc" },
    });
    if (!isFresh(req)) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");

        // Apply field selection to cached data
        const filteredData = selectFields(
          cached.data,
          req.query.fields,
          ALLOWED_FIELDS
        );

        return success(res, filteredData, { meta: cached.meta });
      }
    }

    let query = server.payments().forAccount(id).limit(limit).order(order);
    if (cursor) query = query.cursor(cursor);

    const response = await query.call();
    const rawRecords = response.records || [];
    await requireAccount(id, { records: rawRecords, fresh: isFresh(req) });

    // ── Normalise each record ─────────────────────────────────────────────
    const PAYMENT_TYPES = new Set([
      "payment",
      "path_payment_strict_send",
      "path_payment_strict_receive",
      "create_account",
    ]);

    const payments = [];

    for (const op of rawRecords) {
      if (!PAYMENT_TYPES.has(op.type)) continue;

      // ── Date filtering ──────────────────────────────────────────────────
      if (startDate || endDate) {
        const createdAtDate = new Date(op.created_at);
        if (startDate && createdAtDate < startDate) continue;
        if (endDate && createdAtDate > endDate) continue;
      }

      // ── Resolve destination asset and amounts by operation type ──────────
      let destAssetCode, destAssetIssuer, destAssetType, amount;
      let sourceAsset = undefined;
      let sourceAmount = undefined;
      let from, to;

      if (op.type === "create_account") {
        destAssetCode = "XLM";
        destAssetIssuer = null;
        destAssetType = "native";
        amount = op.starting_balance;
        from = op.funder;
        to = op.account;
      } else if (op.type === "payment") {
        destAssetCode = op.asset_type === "native" ? "XLM" : (op.asset_code || "XLM");
        destAssetIssuer = op.asset_type === "native" ? null : (op.asset_issuer || null);
        destAssetType = op.asset_type || "native";
        amount = op.amount;
        from = op.from;
        to = op.to;
      } else {
        // path_payment_strict_send / path_payment_strict_receive
        destAssetCode = op.asset_type === "native" ? "XLM" : (op.asset_code || "XLM");
        destAssetIssuer = op.asset_type === "native" ? null : (op.asset_issuer || null);
        destAssetType = op.asset_type || "native";
        amount = op.amount;
        from = op.from;
        to = op.to;

        const srcType = op.source_asset_type || "native";
        sourceAsset = normalizeAsset(
          srcType === "native" ? "XLM" : (op.source_asset_code || "XLM"),
          srcType === "native" ? null : (op.source_asset_issuer || null),
          srcType,
        );
        sourceAmount = op.source_amount || op.source_max || null;
      }

      // ── Asset code / issuer filter ────────────────────────────────────
      if (filterCode) {
        // Check both destination and source asset (for path payments)
        const destMatch = destAssetCode === filterCode;
        const srcMatch = sourceAsset && sourceAsset.code === filterCode;
        if (!destMatch && !srcMatch) continue;

        // If assetIssuer is also specified, narrow further
        if (filterIssuer) {
          const destIssuerMatch = destMatch && destAssetIssuer === filterIssuer;
          const srcIssuerMatch = srcMatch && sourceAsset.issuer === filterIssuer;
          if (!destIssuerMatch && !srcIssuerMatch) continue;
        }
      }

      const item = {
        paymentId: op.id,
        type: op.type,
        from,
        to,
        asset: normalizeAsset(destAssetCode, destAssetIssuer, destAssetType),
        amount,
        createdAt: toISOTimestamp(op.created_at),
        transactionHash: op.transaction_hash,
      };

      if (sourceAsset !== undefined) {
        item.sourceAsset = sourceAsset;
        item.sourceAmount = sourceAmount;
      }

      payments.push(item);
    }

    const lastRecord = rawRecords[rawRecords.length - 1];
    const nextCursor = lastRecord ? lastRecord.paging_token : null;

    const payload = {
      data: { payments },
      meta: {
        count: payments.length,
        limit,
        order,
        nextCursor: payments.length ? nextCursor : null,
        hasMore: nextCursor !== null,
      },
    };
    cacheService.set(cacheKey, payload, cacheTTL.payments);

    res.set("X-Cache", "MISS");

    // Apply field selection if requested
    const filteredPayments = selectFields(
      payments,
      req.query.fields,
      ALLOWED_FIELDS
    );

    return success(res, { payments: filteredPayments }, { meta: payload.meta });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/funded-accounts
 * Returns accounts created by this account, scanning up to 10 Horizon pages.
 */
router.get("/:id/funded-accounts", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);
    const { limit, order, cursor } = parsePaginationParams(req.query);

    // Account operations cannot be filtered by type, so scan bounded pages.
    await server.loadAccount(id);

    const HORIZON_PAGE_SIZE = 200;
    const MAX_PAGES = 10;
    const fundedAccounts = [];
    let totalStartingBalance = 0;
    let nextCursor = cursor || null;
    let partial = false;

    for (let pageNumber = 0; pageNumber < MAX_PAGES; pageNumber++) {
      let query = server
        .operations()
        .forAccount(id)
        .limit(HORIZON_PAGE_SIZE)
        .order(order);
      if (nextCursor) query = query.cursor(nextCursor);

      const response = await query.call();
      const records = response.records || [];
      let reachedLimit = false;

      for (const operation of records) {
        if (operation.type === "create_account" && operation.funder === id) {
          const startingBalance = Number(operation.starting_balance || 0);
          fundedAccounts.push({
            address: operation.account,
            startingBalanceXLM: startingBalance.toFixed(7),
            createdAt: toISOTimestamp(operation.created_at),
            transactionHash: operation.transaction_hash,
          });
          totalStartingBalance += startingBalance;
          if (fundedAccounts.length === limit) {
            nextCursor = operation.paging_token || nextCursor;
            reachedLimit = true;
            break;
          }
        }

        nextCursor = operation.paging_token || nextCursor;
      }

      if (reachedLimit) break;
      if (records.length < HORIZON_PAGE_SIZE) {
        nextCursor = records.length
          ? records[records.length - 1].paging_token || nextCursor
          : null;
        break;
      }
      if (pageNumber === MAX_PAGES - 1) partial = true;
    }

    return success(
      res,
      {
        items: fundedAccounts,
        total: fundedAccounts.length,
        totalStartingBalanceXLM: totalStartingBalance.toFixed(7),
        limit,
        cursor: nextCursor,
      },
      { meta: { partial } },
    );
  } catch (err) {
    if (err && err.response && err.response.status === 404) {
      const notFound = makeAccountNotFoundError(req.params.id, NETWORK);
      return res.status(404).json({
        success: false,
        error: {
          type: "AccountNotFound",
          message: notFound.message,
          suggestion:
            "Verify the account address is correct and that the account has been funded.",
        },
      });
    }
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/trades
 *
 * Returns a normalised, paginated list of trades executed by the account.
 *
 * Query params:
 *   - limit, order, cursor       — standard pagination
 *   - startDate, endDate         — optional ISO 8601 range filter on ledgerCloseTime
 *   - fresh (boolean)            — bypasses the cache when set to "true"
 *
 * Each entry includes tradeId, ledgerCloseTime, selling, buying, soldAmount,
 * boughtAmount, price, and offerId (per the account's side of the trade),
 * alongside the raw base/counter fields for backward compatibility.
 * Asset fields follow the standard { code, issuer, type } shape, and
 * soldAmount/boughtAmount/price are seven-decimal strings.
 *
 * Returns:
 *   - 200: { success: true, data: { trades, items, total, limit, cursor } }
 *   - 404: Account does not exist
 */
router.get("/:id/trades", async (req, res, next) => {
  // Define allowed fields for sparse fieldset selection
  const ALLOWED_FIELDS = [
    'id',
    'tradeId',
    'ledgerCloseTime',
    'baseAsset',
    'baseAsset.code',
    'baseAsset.issuer',
    'baseAsset.type',
    'counterAsset',
    'counterAsset.code',
    'counterAsset.issuer',
    'counterAsset.type',
    'baseAmount',
    'counterAmount',
    'price',
    'tradeType',
    'offerId',
    'selling',
    'selling.code',
    'selling.issuer',
    'selling.type',
    'buying',
    'buying.code',
    'buying.issuer',
    'buying.type',
    'soldAmount',
    'boughtAmount'
  ];

  try {
    const { id } = req.params;
    validateAccountId(id);
    const format = parseExportFormat(req.query.format);

    const { limit, order, cursor } = parsePaginationParams(req.query);
    const fresh = req.query.fresh === true;

    // --- ?startDate / ?endDate validation ---
    let startDate;
    let endDate;
    if (req.query.startDate !== undefined) {
      startDate = validateISODate(req.query.startDate, "startDate");
    }
    if (req.query.endDate !== undefined) {
      endDate = validateISODate(req.query.endDate, "endDate");
    }
    if (startDate && endDate && startDate >= endDate) {
      const err = new Error(
        "Query param 'startDate' must be before 'endDate'.",
      );
      err.isValidation = true;
      err.field = "startDate";
      err.receivedValue = req.query.startDate;
      err.expectedFormat = "ISO 8601 date earlier than endDate";
      err.status = 400;
      throw err;
    }

    const normalizedCursor = cursor || "";
    const startKey = startDate ? startDate.toISOString() : "";
    const endKey = endDate ? endDate.toISOString() : "";
    const cacheKey = `account-trades:${id}:${limit}:${order}:${normalizedCursor}:${startKey}:${endKey}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");

        // Apply field selection to cached data
        const filteredData = selectFields(
          cached,
          req.query.fields,
          ALLOWED_FIELDS
        );

        return success(res, filteredData);
      }
    }

    let query = server.trades().forAccount(id).limit(limit).order(order);
    if (cursor) query = query.cursor(cursor);

    const tradeResponse = await query.call();
    const records = tradeResponse.records || [];
    await requireAccount(id, { records: records, fresh: isFresh(req) });

    const trades = records
      .filter((trade) => {
        if (!startDate && !endDate) return true;
        const t = new Date(trade.ledger_close_time);
        if (startDate && t < startDate) return false;
        if (endDate && t > endDate) return false;
        return true;
      })
      .map((trade) => mapAccountTrade(trade, id));

    const nextCursor = records.length
      ? records[records.length - 1].paging_token || null
      : null;

    const data = {
      trades,
    };

    const metadata = {
      meta: {
        count: trades.length,
        limit,
        order,
        nextCursor: trades.length ? nextCursor : null,
        hasMore: nextCursor !== null,
      },
    };

    if (format === "csv") {
      const headers = [
        "tradeId", "ledgerCloseTime", "sellingAssetCode", "sellingAssetIssuer",
        "sellingAssetType", "buyingAssetCode", "buyingAssetIssuer",
        "buyingAssetType", "soldAmount", "boughtAmount", "price", "tradeType",
        "offerId", "transactionHash",
      ];
      const rows = trades.map((t) => [
        t.tradeId, t.ledgerCloseTime,
        t.selling?.code ?? "", t.selling?.issuer ?? "", t.selling?.type ?? "",
        t.buying?.code ?? "", t.buying?.issuer ?? "", t.buying?.type ?? "",
        csvAmount(t.soldAmount), csvAmount(t.boughtAmount), csvAmount(t.price),
        t.tradeType, t.offerId, t.transactionHash ?? "",
      ]);
      res.set("Content-Type", "text/csv; charset=utf-8");
      res.set("Content-Disposition", 'attachment; filename="trades-.csv"');
      if (trades.length && nextCursor) res.set("X-Next-Cursor", nextCursor);
      return res.send(toCsv(headers, rows));
    }

    cacheService.set(cacheKey, { ...data, ...metadata }, cacheTTL.trades);
    res.set("X-Cache", "MISS");

    // Apply field selection if requested
    const filteredData = selectFields(
      data,
      req.query.fields,
      ALLOWED_FIELDS
    );

    return success(res, filteredData, metadata);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/cross-asset-trades
 * Returns path payments with at least one intermediate asset, including the
 * full source-to-destination conversion path and effective exchange rate.
 */
router.get("/:id/cross-asset-trades", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);
    const { limit, order, cursor } = parsePaginationParams(req.query, 200);

    await withHorizonTiming(req, () => server.loadAccount(id));

    let query = server.payments().forAccount(id).limit(limit).order(order);
    if (cursor) query = query.cursor(cursor);

    const response = await withHorizonTiming(req, () => query.call());
    const records = response.records || [];
    const pathPaymentTypes = new Set([
      "path_payment_strict_send",
      "path_payment_strict_receive",
    ]);
    const trades = records
      .filter((operation) => pathPaymentTypes.has(operation.type) && (operation.path || []).length > 0)
      .map((operation) => {
        const sourceType = operation.source_asset_type || "native";
        const exitType = operation.asset_type || "native";
        const entryAsset = normalizeAsset(
          sourceType === "native" ? "XLM" : operation.source_asset_code,
          sourceType === "native" ? null : operation.source_asset_issuer,
          sourceType,
        );
        const exitAsset = normalizeAsset(
          exitType === "native" ? "XLM" : operation.asset_code,
          exitType === "native" ? null : operation.asset_issuer,
          exitType,
        );
        const entryValue = Number(operation.source_amount ?? operation.source_max ?? 0);
        const exitValue = Number(operation.amount || 0);
        const intermediateAssets = operation.path.map((asset) => {
          const type = asset.asset_type || "native";
          return normalizeAsset(
            type === "native" ? "XLM" : asset.asset_code,
            type === "native" ? null : asset.asset_issuer,
            type,
          );
        });

        return {
          tradeId: operation.id,
          path: [entryAsset, ...intermediateAssets, exitAsset],
          entryAsset,
          exitAsset,
          entryAmount: entryValue.toFixed(7),
          exitAmount: exitValue.toFixed(7),
          effectiveRate: (entryValue > 0 ? exitValue / entryValue : 0).toFixed(7),
          timestamp: toISOTimestamp(operation.created_at),
        };
      });

    const lastRecord = records[records.length - 1];
    return success(res, {
      trades,
      total: trades.length,
      limit,
      cursor: lastRecord ? lastRecord.paging_token || null : null,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * Maps a raw Horizon offer record onto the StellarKit normalised shape:
 *   offerId, selling, buying, amount, price, lastModifiedLedger
 *
 * All amounts are formatted as seven-decimal strings (Stellar precision).
 *
 * Asset fields are controlled by the expandAssets option:
 *   - expandAssets=false (default): asset code/issuer/type are spread directly
 *     onto selling/buying (backward-compatible simplified shape), e.g.
 *     `selling: { code, issuer, type, amount }`.
 *   - expandAssets=true: full { code, issuer, type } asset objects are embedded
 *     under selling.asset / buying.asset, e.g.
 *     `selling: { asset: { code, issuer, type }, amount }`.
 *
 * @param {Object} offer - Raw Horizon offer record.
 * @param {Object} [options]
 * @param {boolean} [options.expandAssets=false] - Embed full asset objects.
 * @returns {Object} Normalised camelCase offer.
 */
function mapOffer(offer, { expandAssets = false } = {}) {
  // Derive a single decimal price string from price_r (n/d fraction) when
  // available, falling back to the pre-computed price string from Horizon.
  // Always format to 7 decimal places for consistency with other amounts.
  let priceDecimal;
  if (offer.price_r && offer.price_r.d && Number(offer.price_r.d) !== 0) {
    priceDecimal = (Number(offer.price_r.n) / Number(offer.price_r.d)).toFixed(7);
  } else {
    priceDecimal = parseFloat(offer.price || "0").toFixed(7);
  }

  const sellingAsset = normalizeAsset(
    offer.selling_asset_code,
    offer.selling_asset_issuer,
    offer.selling_asset_type,
  );
  const buyingAsset = normalizeAsset(
    offer.buying_asset_code,
    offer.buying_asset_issuer,
    offer.buying_asset_type,
  );
  const amount = toSevenDecimalString(offer.amount);

  return {
    offerId: offer.id,
    seller: offer.seller,
    selling: expandAssets
      ? { asset: sellingAsset, amount }
      : { ...sellingAsset, amount },
    buying: expandAssets ? { asset: buyingAsset } : buyingAsset,
    amount,
    price: priceDecimal,
    lastModifiedLedger: formatLedgerSequence(offer.last_modified_ledger),
  };
}

/**
 * GET /account/:id/offers
 *
 * Returns live open DEX offers for an account by calling
 * `server.offers().forAccount(id)` on the Stellar Horizon SDK.
 * Each offer is mapped to the StellarKit normalised shape:
 *   offerId, selling, buying, amount, price, lastModifiedLedger
 *
 * All amounts are formatted as seven-decimal strings (Stellar precision).
 *
 * Query params:
 *   - limit, cursor   — standard pagination
 *   - offerId         — fetch a single offer by its numeric ID
 *
 * @example
 *   GET /account/:id/offers
 *   GET /account/:id/offers?limit=50&cursor=12345
 */
router.get("/:id/offers", async (req, res, next) => {
  try {
    const { id } = req.params;
    const { offerId } = req.query;
    const expandAssets = req.query.expandAssets === "true";

    validateAccountId(id);

    if (offerId) {
      try {
        const offer = await server.offers().offer(offerId).call();
        // An offer sold by this account already proves the account exists.
        await requireAccount(id, {
          records: offer.seller === id ? [offer] : [],
          fresh: isFresh(req),
        });
        return success(res, mapOffer(offer, { expandAssets }));
      } catch (err) {
        if (err.response && err.response.status === 404) {
          const notFound = new Error(
            `Offer '${offerId}' was not found on the Stellar ${NETWORK} network.`,
          );
          notFound.isOfferNotFound = true;
          notFound.suggestion =
            "The offer may have already been filled, cancelled, or the offer ID may be incorrect.";
          throw notFound;
        }
        throw err;
      }
    }

    const { limit, cursor } = parsePaginationParams(req.query);

    let query = server.offers().forAccount(id).limit(limit).order("desc");
    if (cursor) query = query.cursor(cursor);

    const offerResponse = await query.call();
    const records = offerResponse.records || [];
    await requireAccount(id, { records: records, fresh: isFresh(req) });
    const offers = records.map((offer) => mapOffer(offer, { expandAssets }));

    const nextCursor =
      offers.length > 0 ? records[records.length - 1].paging_token || null : null;

    return success(res, {
      offers,
      items: offers,
    }, {
      meta: {
        count: offers.length,
        limit,
        order: "desc",
        nextCursor: nextCursor || null,
        hasMore: nextCursor !== null,
      },
    });
  } catch (err) {
    if (req.query.offerId) {
      next(err);
    } else {
      handleAccountNotFound(err, next, req.params.id);
    }
  }
});

// Order-book cache: keyed by "<selling>/<buying>" asset pair.
// Shared across all concurrent offer-position requests within the same 10-second window.
const OFFER_POSITION_OB_TTL_MS = 10_000;
const offerPositionObCache = new Map(); // key → { asks: [], fetchedAt: number }

async function fetchOrderBookCached(selling, buying, concurrencyMap) {
  const key =
    (selling.isNative() ? "XLM:native" : `${selling.getCode()}:${selling.getIssuer()}`) +
    "/" +
    (buying.isNative() ? "XLM:native" : `${buying.getCode()}:${buying.getIssuer()}`);

  const now = Date.now();
  const cached = offerPositionObCache.get(key);
  if (cached && now - cached.fetchedAt < OFFER_POSITION_OB_TTL_MS) {
    return cached.asks;
  }

  // Single-flight per pair so concurrent requests share one upstream call.
  if (concurrencyMap.has(key)) {
    return concurrencyMap.get(key);
  }

  const promise = server.orderbook(selling, buying).limit(200).call().then((ob) => {
    // Our account's offers SELL the selling asset, so they compete with the
    // ASKS side of this book: every ask is an offer selling `selling` for
    // `buying`. Horizon returns asks sorted best (lowest price) first.
    const asks = (ob.asks || []).map((a) => ({
      price: parseFloat(a.price),
      amount: parseFloat(a.amount),
    }));
    offerPositionObCache.set(key, { asks, fetchedAt: Date.now() });
    concurrencyMap.delete(key);
    return asks;
  }).catch((err) => {
    concurrencyMap.delete(key);
    throw err;
  });

  concurrencyMap.set(key, promise);
  return promise;
}

/**
 * GET /account/:id/offer-position
 *
 * For each open offer on the account, returns its position in the order book
 * for that trading pair — rank, volume ahead of it at strictly better prices,
 * and how far its price sits from the best available price.
 *
 * Acceptance Criteria:
 *   Returns { offerId, selling, buying, price, amount, rank, volumeAhead,
 *             priceVsBestPercent, isBestPrice } for every open offer.
 *   Offers are ranked lowest-price-first within the same selling/buying pair;
 *   ties share the same rank. volumeAhead is total amount at strictly better
 *   prices. Order books are fetched once per distinct pair, cached 10 s, with
 *   bounded concurrency. A pair with no order book returns null fields plus a
 *   reason. ?limit= defaults to 20 and is capped at 50. Unknown accounts
 *   return 404; no offers returns an empty list. Amounts and prices are
 *   seven-decimal strings.
 *
 * @example
 *   GET /account/GABC.../offer-position
 *   GET /account/GABC.../offer-position?limit=50
 */
router.get("/:id/offer-position", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // Validate and clamp limit
    const rawLimit = req.query.limit === undefined ? 20 : parseInt(req.query.limit, 10);
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 50) {
      const err = new Error("Query parameter 'limit' must be an integer between 1 and 50.");
      err.isValidation = true;
      err.field = "limit";
      err.receivedValue = String(req.query.limit);
      err.expectedFormat = "1–50";
      throw err;
    }

    // Verify account exists (throws AccountNotFound → 404 if not).
    await withHorizonTiming(req, () => server.loadAccount(id));

    // Fetch the account's open offers (up to `limit`).
    const offerResponse = await server
      .offers()
      .forAccount(id)
      .limit(rawLimit)
      .order("asc")
      .call();
    const offerRecords = offerResponse.records || [];

    if (offerRecords.length === 0) {
      return success(res, { items: [], total: 0 });
    }

    // Bounded concurrency map: prevents N simultaneous identical order-book
    // fetches for the same pair when this endpoint is hit concurrently.
    const concurrencyMap = new Map();

    // Collect distinct pairs and fetch their order books (single call per pair).
    const pairKeys = new Set();
    for (const offer of offerRecords) {
      const sellingCode = offer.selling_asset_type === "native" ? "XLM" : offer.selling_asset_code;
      const sellingIssuer = offer.selling_asset_type === "native" ? null : offer.selling_asset_issuer;
      const buyingCode = offer.buying_asset_type === "native" ? "XLM" : offer.buying_asset_code;
      const buyingIssuer = offer.buying_asset_type === "native" ? null : offer.buying_asset_issuer;
      pairKeys.add(`${sellingCode}:${sellingIssuer || "native"}/${buyingCode}:${buyingIssuer || "native"}`);
    }

    // Fire all order-book fetches in parallel (deduplicated by fetchOrderBookCached).
    const pairResults = new Map();
    await Promise.all(
      [...pairKeys].map(async (pairKey) => {
        const [sellingPart, buyingPart] = pairKey.split("/");
        const [sCode, sIssuer] = sellingPart.split(":");
        const [bCode, bIssuer] = buyingPart.split(":");

        const selling = sCode === "XLM" && sIssuer === "native"
          ? Asset.native()
          : new Asset(sCode, sIssuer);
        const buying = bCode === "XLM" && bIssuer === "native"
          ? Asset.native()
          : new Asset(bCode, bIssuer);

        try {
          const asks = await fetchOrderBookCached(selling, buying, concurrencyMap);
          pairResults.set(pairKey, { asks, error: null });
        } catch (_) {
          pairResults.set(pairKey, { asks: [], error: "order_book_unavailable" });
        }
      })
    );

    // Build the position result for each offer.
    const items = offerRecords.map((offer) => {
      const sellingCode = offer.selling_asset_type === "native" ? "XLM" : offer.selling_asset_code;
      const sellingIssuer = offer.selling_asset_type === "native" ? null : offer.selling_asset_issuer;
      const buyingCode = offer.buying_asset_type === "native" ? "XLM" : offer.buying_asset_code;
      const buyingIssuer = offer.buying_asset_type === "native" ? null : offer.buying_asset_issuer;
      const pairKey = `${sellingCode}:${sellingIssuer || "native"}/${buyingCode}:${buyingIssuer || "native"}`;

      // Derive offer price (units of buying per unit of selling).
      let offerPrice;
      if (offer.price_r && Number(offer.price_r.d) !== 0) {
        offerPrice = Number(offer.price_r.n) / Number(offer.price_r.d);
      } else {
        offerPrice = parseFloat(offer.price || "0");
      }

      const offerAmount = parseFloat(offer.amount || "0");

      const base = {
        offerId: offer.id,
        selling: normalizeAsset(sellingCode, sellingIssuer, offer.selling_asset_type),
        buying: normalizeAsset(buyingCode, buyingIssuer, offer.buying_asset_type),
        price: offerPrice.toFixed(7),
        amount: offerAmount.toFixed(7),
      };

      const { asks, error } = pairResults.get(pairKey) || { asks: [], error: "order_book_unavailable" };

      if (error || asks.length === 0) {
        return {
          ...base,
          rank: null,
          volumeAhead: null,
          priceVsBestPercent: null,
          isBestPrice: null,
          reason: error || "empty_order_book",
        };
      }

      // Our offer sells `selling` for `buying`, so it competes with the asks
      // side of the order book. Lower ask prices rank first (they fill first);
      // offers at an identical price share a rank.
      const bestPrice = Math.min(...asks.map((a) => a.price));

      // Strictly better = strictly lower price.
      const betterAsks = asks.filter((a) => a.price < offerPrice - 1e-10);
      const distinctBetterPrices = new Set(betterAsks.map((a) => a.price.toFixed(7)));
      const rank = distinctBetterPrices.size + 1;

      // volumeAhead: total amount offered at strictly better (lower) prices.
      const volumeAhead = betterAsks.reduce((sum, a) => sum + a.amount, 0);

      // priceVsBestPercent: how much worse the offer's price is versus the
      // best (lowest) ask — positive means further from best.
      const priceVsBestPercent = bestPrice > 0
        ? ((offerPrice - bestPrice) / bestPrice) * 100
        : 0;

      return {
        ...base,
        rank,
        volumeAhead: volumeAhead.toFixed(7),
        priceVsBestPercent: priceVsBestPercent.toFixed(4),
        isBestPrice: rank === 1,
      };
    });

    return success(res, { items, total: items.length });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});


const SIGNER_CHANGE_EFFECT_TYPES = new Set([
  "signer_created",
  "signer_removed",
  "signer_updated",
  "account_thresholds_updated",
]);

/**
 * GET /account/:id/signer-changes
 *
 * Lists recent signer and threshold effects for takeover monitoring. A newly
 * created signer whose weight meets the account's current high threshold is
 * flagged with `controlCapable: true`.
 */
router.get("/:id/signer-changes", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const rawDays = req.query.days === undefined ? 30 : Number(req.query.days);
    if (!Number.isFinite(rawDays) || rawDays < 1) {
      const err = new Error("Query param 'days' must be a positive number.");
      err.isValidation = true;
      err.field = "days";
      err.status = 400;
      throw err;
    }
    const days = Math.min(Math.floor(rawDays), 365);
    const { limit, order, cursor } = parsePaginationParams(req.query);
    const cutoff = Date.now() - days * MS_PER_DAY;

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const currentThresholds = {
      low: Number(account.thresholds?.low_threshold ?? 0),
      med: Number(account.thresholds?.med_threshold ?? 0),
      high: Number(account.thresholds?.high_threshold ?? 0),
    };

    let query = server.effects().forAccount(id).limit(limit).order(order);
    if (cursor) query = query.cursor(cursor);
    const effectResponse = await query.call();
    const effects = (effectResponse.records || []).filter((effect) => {
      const type = effect.type === "account_thresholds_updated" ? "thresholds_updated" : effect.type;
      if (!SIGNER_CHANGE_EFFECT_TYPES.has(effect.type)) return false;
      const timestamp = Date.parse(effect.created_at);
      return Number.isNaN(timestamp) || timestamp >= cutoff;
    });

    const changes = effects.map((effect) => {
      const type = effect.type === "account_thresholds_updated" ? "thresholds_updated" : effect.type;
      const weight = effect.weight != null ? Number(effect.weight) : null;
      const thresholds =
        type === "thresholds_updated"
          ? {
            low: Number(effect.low_threshold ?? currentThresholds.low),
            med: Number(effect.med_threshold ?? currentThresholds.med),
            high: Number(effect.high_threshold ?? currentThresholds.high),
          }
          : currentThresholds;

      return {
        type,
        signerKey: effect.public_key || effect.key || effect.signer?.key || null,
        weight,
        thresholds,
        controlCapable:
          type === "signer_created" &&
          weight !== null &&
          currentThresholds.high > 0 &&
          weight >= currentThresholds.high,
        ledger: effect.ledger_sequence ?? effect.ledger ?? null,
        timestamp: toISOTimestamp(effect.created_at),
        transactionHash: effect.transaction_hash || null,
      };
    });

    return success(res, {
      accountId: id,
      changes,
      total: changes.length,
    }, {
      meta: {
        limit,
        order,
        days,
        cursor: cursor || null,
      },
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/history
 * Returns a unified account activity feed combining recent operations and effects.
 *
 * Query params:
 *   - limit (default 20, max 100)
 *   - order (asc|desc, default desc)
 */
router.get("/:id/history", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const limit = validateLimit(req.query.limit ?? 20, 100);
    const order = (req.query.order || "desc").toLowerCase();
    if (order !== "asc" && order !== "desc") {
      const err = new Error("Query parameter 'order' must be either 'asc' or 'desc'.");
      err.isValidation = true;
      err.field = "order";
      err.receivedValue = String(req.query.order);
      err.expectedFormat = "asc or desc";
      throw err;
    }

    const operationQuery = server
      .operations()
      .forAccount(id)
      .limit(limit)
      .order(order);

    const effectQuery = server
      .effects()
      .forAccount(id)
      .limit(limit)
      .order(order);

    const [operationsResponse, effectsResponse] = await Promise.all([
      operationQuery.call(),
      effectQuery.call(),
    ]);

    await requireAccount(id, {
      records: [...(operationsResponse.records || []), ...(effectsResponse.records || [])],
      fresh: isFresh(req),
    });

    const operationItems = (operationsResponse.records || []).map((op) => ({
      id: op.id || `${op.paging_token || op.transaction_hash || "op"}`,
      type: op.type,
      category: "operation",
      account: op.source_account || id,
      createdAt: toISOTimestamp(op.created_at),
      transactionHash: op.transaction_hash || null,
      sourceAccount: op.source_account || null,
      asset: op.asset_code || op.asset || null,
      amount: op.amount || op.starting_balance || null,
      from: op.from || null,
      to: op.to || null,
      pagingToken: op.paging_token || null,
      raw: op,
    }));

    const effectItems = (effectsResponse.records || []).map((effect) => ({
      id: effect.id || effect.paging_token || effect.transaction_hash || "effect",
      type: effect.type,
      category: "effect",
      account: effect.account || id,
      createdAt: toISOTimestamp(effect.created_at),
      transactionHash: effect.transaction_hash || null,
      asset: effect.asset || null,
      amount: effect.amount || effect.starting_balance || null,
      balance: effect.balance || null,
      limit: effect.limit || null,
      seller: effect.seller || null,
      offerId: effect.offer_id || null,
      trustor: effect.trustor || null,
      trustee: effect.trustee || null,
      pagingToken: effect.paging_token || null,
      raw: effect,
    }));

    const merged = [...operationItems, ...effectItems].sort((a, b) => {
      const left = new Date(a.createdAt || 0).getTime();
      const right = new Date(b.createdAt || 0).getTime();
      return order === "asc" ? left - right : right - left;
    });

    const items = merged.slice(0, limit);

    return success(res, {
      items,
      total: merged.length,
      limit,
      order,
      cursor: null,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * Builds a normalized { code, issuer, type } asset shape from a raw Horizon
 * effect record. Returns null when the effect carries no asset information.
 *
 * @param {Object} eff - Raw Horizon effect record
 * @returns {{ code: string|null, issuer: string|null, type: string }|null}
 */
function normalizeEffectAsset(eff) {
  if (!eff) return null;

  // Some effect types carry a pre-composed asset string (e.g. "native")
  if (typeof eff.asset === "string") {
    if (eff.asset === "native") return { code: "XLM", issuer: null, type: "native" };
    const parts = eff.asset.split(":");
    if (parts.length === 2) {
      const [code, issuer] = parts;
      return normalizeAsset(code, issuer, code.length > 4 ? "credit_alphanum12" : "credit_alphanum4");
    }
  }

  // Explicit asset_type field on the record
  if (eff.asset_type) {
    return normalizeAsset(eff.asset_code || null, eff.asset_issuer || null, eff.asset_type);
  }

  return null;
}

/**
 * Normalizes a raw Horizon effect record into the StellarKit camelCase shape.
 *
 * All common effect types are mapped explicitly so every field uses camelCase
 * and amounts are formatted to seven decimal places. Unknown / future effect
 * types fall back to a minimal shape that always includes `type` and `createdAt`.
 *
 * @param {Object} eff - Raw Horizon effect record
 * @returns {Object} Normalised effect
 */
function normalizeEffect(eff) {
  const type = eff.type || "unknown";
  const base = {
    id: eff.id || null,
    type,
    account: eff.account || null,
    createdAt: toISOTimestamp(eff.created_at),
    pagingToken: eff.paging_token || null,
    transactionHash: eff.transaction_hash || null,
  };

  // ── Account effects ───────────────────────────────────────────────────────
  if (type === "account_created") {
    return {
      ...base,
      startingBalance: toSevenDecimalString(eff.starting_balance),
    };
  }

  if (type === "account_credited" || type === "account_debited") {
    return {
      ...base,
      asset: normalizeEffectAsset(eff) || normalizeAsset(eff.asset_code, eff.asset_issuer, eff.asset_type),
      amount: toSevenDecimalString(eff.amount),
    };
  }

  if (type === "account_removed") {
    return { ...base };
  }

  if (type === "account_thresholds_updated") {
    return {
      ...base,
      lowThreshold: eff.low_threshold != null ? Number(eff.low_threshold) : null,
      medThreshold: eff.med_threshold != null ? Number(eff.med_threshold) : null,
      highThreshold: eff.high_threshold != null ? Number(eff.high_threshold) : null,
    };
  }

  if (type === "account_home_domain_updated") {
    return {
      ...base,
      homeDomain: eff.home_domain || null,
    };
  }

  if (type === "account_flags_updated") {
    return {
      ...base,
      authRequired: eff.auth_required_flag != null ? Boolean(eff.auth_required_flag) : null,
      authRevocable: eff.auth_revocable_flag != null ? Boolean(eff.auth_revocable_flag) : null,
      authImmutable: eff.auth_immutable_flag != null ? Boolean(eff.auth_immutable_flag) : null,
      clawbackEnabled: eff.auth_clawback_enabled_flag != null ? Boolean(eff.auth_clawback_enabled_flag) : null,
    };
  }

  if (type === "account_inflation_destination_updated") {
    return {
      ...base,
      inflationDestination: eff.inflation_destination || null,
    };
  }

  // ── Signer effects ────────────────────────────────────────────────────────
  if (type === "signer_created" || type === "signer_removed" || type === "signer_updated") {
    return {
      ...base,
      weight: eff.weight != null ? Number(eff.weight) : null,
      publicKey: eff.public_key || null,
      key: eff.key || eff.public_key || null,
    };
  }

  if (
    type === "signer_sponsorship_created" ||
    type === "signer_sponsorship_updated" ||
    type === "signer_sponsorship_removed"
  ) {
    return {
      ...base,
      signer: eff.signer || null,
      sponsor: eff.sponsor || null,
      formerSponsor: eff.former_sponsor || null,
    };
  }

  // ── Trustline effects ─────────────────────────────────────────────────────
  if (
    type === "trustline_created" ||
    type === "trustline_removed" ||
    type === "trustline_updated"
  ) {
    return {
      ...base,
      asset: normalizeEffectAsset(eff),
      limit: eff.limit != null ? toSevenDecimalString(eff.limit) : null,
      liquidityPoolId: eff.liquidity_pool_id || null,
    };
  }

  if (type === "trustline_authorized" || type === "trustline_deauthorized") {
    return {
      ...base,
      trustor: eff.trustor || null,
      asset: normalizeEffectAsset(eff),
    };
  }

  if (type === "trustline_authorized_to_maintain_liabilities") {
    return {
      ...base,
      trustor: eff.trustor || null,
      asset: normalizeEffectAsset(eff),
    };
  }

  if (type === "trustline_flags_updated") {
    return {
      ...base,
      asset: normalizeEffectAsset(eff),
      trustor: eff.trustor || null,
      authorizedFlag: eff.authorized_flag != null ? Boolean(eff.authorized_flag) : null,
      authorizedToMaintainLiabilitiesFlag:
        eff.authorized_to_maintain_liabilities_flag != null
          ? Boolean(eff.authorized_to_maintain_liabilities_flag)
          : null,
      clawbackEnabledFlag: eff.clawback_enabled_flag != null ? Boolean(eff.clawback_enabled_flag) : null,
    };
  }

  if (
    type === "trustline_sponsorship_created" ||
    type === "trustline_sponsorship_updated" ||
    type === "trustline_sponsorship_removed"
  ) {
    return {
      ...base,
      asset: normalizeEffectAsset(eff),
      sponsor: eff.sponsor || null,
      formerSponsor: eff.former_sponsor || null,
    };
  }

  // ── Offer effects ─────────────────────────────────────────────────────────
  if (type === "offer_created" || type === "offer_removed" || type === "offer_updated") {
    return {
      ...base,
      offerId: eff.offer_id != null ? String(eff.offer_id) : null,
    };
  }

  // ── Trade effects ─────────────────────────────────────────────────────────
  if (type === "trade") {
    const soldAsset = eff.sold_asset_type
      ? normalizeAsset(eff.sold_asset_code, eff.sold_asset_issuer, eff.sold_asset_type)
      : normalizeEffectAsset(eff);

    const boughtAsset = eff.bought_asset_type
      ? normalizeAsset(eff.bought_asset_code, eff.bought_asset_issuer, eff.bought_asset_type)
      : null;

    return {
      ...base,
      seller: eff.seller || null,
      offerId: eff.offer_id != null ? String(eff.offer_id) : null,
      soldAmount: toSevenDecimalString(eff.sold_amount),
      soldAsset,
      boughtAmount: toSevenDecimalString(eff.bought_amount),
      boughtAsset,
    };
  }

  // ── Data effects ─────────────────────────────────────────────────────────
  if (type === "data_created" || type === "data_removed" || type === "data_updated") {
    return {
      ...base,
      name: eff.name || null,
      value: eff.value || null,
    };
  }

  if (
    type === "data_sponsorship_created" ||
    type === "data_sponsorship_updated" ||
    type === "data_sponsorship_removed"
  ) {
    return {
      ...base,
      name: eff.name || null,
      sponsor: eff.sponsor || null,
      formerSponsor: eff.former_sponsor || null,
    };
  }

  // ── Sequence effects ──────────────────────────────────────────────────────
  if (type === "sequence_bumped") {
    return {
      ...base,
      newSequence: eff.new_seq != null ? String(eff.new_seq) : null,
    };
  }

  // ── Claimable balance effects ─────────────────────────────────────────────
  if (type === "claimable_balance_created" || type === "claimable_balance_clawed_back") {
    return {
      ...base,
      balanceId: eff.balance_id || null,
      asset: normalizeEffectAsset(eff),
      amount: toSevenDecimalString(eff.amount),
    };
  }

  if (type === "claimable_balance_claimant_created") {
    return {
      ...base,
      balanceId: eff.balance_id || null,
      asset: normalizeEffectAsset(eff),
      amount: toSevenDecimalString(eff.amount),
      predicate: eff.predicate || null,
    };
  }

  if (type === "claimable_balance_claimed") {
    return {
      ...base,
      balanceId: eff.balance_id || null,
      asset: normalizeEffectAsset(eff),
      amount: toSevenDecimalString(eff.amount),
    };
  }

  if (
    type === "claimable_balance_sponsorship_created" ||
    type === "claimable_balance_sponsorship_updated" ||
    type === "claimable_balance_sponsorship_removed"
  ) {
    return {
      ...base,
      balanceId: eff.balance_id || null,
      sponsor: eff.sponsor || null,
      formerSponsor: eff.former_sponsor || null,
    };
  }

  // ── Account sponsorship effects ───────────────────────────────────────────
  if (
    type === "account_sponsorship_created" ||
    type === "account_sponsorship_updated" ||
    type === "account_sponsorship_removed"
  ) {
    return {
      ...base,
      sponsor: eff.sponsor || null,
      formerSponsor: eff.former_sponsor || null,
    };
  }

  // ── Liquidity pool effects ────────────────────────────────────────────────
  if (
    type === "liquidity_pool_deposited" ||
    type === "liquidity_pool_withdrew" ||
    type === "liquidity_pool_revoked"
  ) {
    return {
      ...base,
      liquidityPoolId: eff.liquidity_pool_id || null,
      sharesReceived: eff.shares_received != null ? toSevenDecimalString(eff.shares_received) : null,
      sharesRedeemed: eff.shares_redeemed != null ? toSevenDecimalString(eff.shares_redeemed) : null,
      reservesReceived: Array.isArray(eff.reserves_received)
        ? eff.reserves_received.map((r) => ({
          asset: normalizeEffectAsset(r),
          amount: toSevenDecimalString(r.amount),
        }))
        : null,
      reservesDeposited: Array.isArray(eff.reserves_deposited)
        ? eff.reserves_deposited.map((r) => ({
          asset: normalizeEffectAsset(r),
          amount: toSevenDecimalString(r.amount),
        }))
        : null,
    };
  }

  if (type === "liquidity_pool_trade") {
    return {
      ...base,
      liquidityPoolId: eff.liquidity_pool_id || null,
      sold: eff.sold
        ? { asset: normalizeEffectAsset(eff.sold), amount: toSevenDecimalString(eff.sold.amount) }
        : null,
      bought: eff.bought
        ? { asset: normalizeEffectAsset(eff.bought), amount: toSevenDecimalString(eff.bought.amount) }
        : null,
    };
  }

  if (type === "liquidity_pool_created" || type === "liquidity_pool_removed") {
    return {
      ...base,
      liquidityPoolId: eff.liquidity_pool_id || null,
    };
  }

  // ── Contract / Soroban effects ────────────────────────────────────────────
  if (type === "contract_credited" || type === "contract_debited") {
    return {
      ...base,
      contract: eff.contract || null,
      asset: normalizeEffectAsset(eff),
      amount: toSevenDecimalString(eff.amount),
    };
  }

  // ── Fallback: unsupported / future effect types ───────────────────────────
  // Always include the minimum guaranteed fields so consumers can rely on a
  // consistent base shape regardless of the effect type.
  return { ...base };
}

router.normalizeEffect = normalizeEffect;

/**
 * GET /account/:id/effects
 *
 * Returns a fully normalised, paginated list of ledger effects for the given
 * Stellar account. All field names use camelCase, amounts are seven-decimal
 * strings, and timestamps are ISO 8601.
 *
 * Query params:
 *   - limit  (number, default: 20, max: 200)
 *   - order  ("asc"|"desc", default: "desc")
 *   - cursor (string, optional)
 *   - type   (string, optional) — filter to a specific effect type;
 *            returns 400 with the full list of valid types on mismatch
 *   - fresh  (boolean, default: false) — bypasses the cache when set to "true"
 *
 * Response headers:
 *   - X-Cache: HIT  — served from cache
 *   - X-Cache: MISS — fetched live from Horizon and cached
 *
 * Returns:
 *   - 200: { success: true, data: { items, total, limit, order, cursor } }
 *   - 400: unrecognised ?type= value
 *   - 404: account not found
 */
router.get("/:id/effects", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // Validate optional effect type filter before hitting Horizon
    const effectType = req.query.type != null ? String(req.query.type) : null;
    if (effectType) {
      validateEffectType(effectType);
    }

    const { limit, order, cursor } = parsePaginationParams(req.query);
    const fresh = req.query.fresh === "true";

    const cacheKey = `effects:${id}:${limit}:${order}:${cursor || ""}:${effectType || ""}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    let query = server.effects().forAccount(id).limit(limit).order(order);
    if (cursor) query = query.cursor(cursor);
    if (effectType) query = query.type(effectType);

    const response = await withHorizonTiming(req, () => query.call());
    const records = response.records || [];
    await requireAccount(id, { records: records, fresh: isFresh(req) });

    const items = records.map(normalizeEffect);

    const nextCursor =
      records.length > 0 ? records[records.length - 1].paging_token || null : null;

    const data = {
      items,
      total: items.length,
      limit,
      order,
      cursor: nextCursor,
    };

    cacheService.set(cacheKey, data, cacheTTL.effects);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/claimable-balance-summary
 *
 * Returns a compact summary of an account's claimable balances without
 * fetching the full paginated list. Categorises balances by eligibility:
 *   - eligibleNow  — predicates are satisfied at the current time
 *   - pending      — predicates exist but are not yet satisfied (time-locked)
 *   - expired      — past their not_after predicate; can no longer be claimed
 *
 * totalValueXLM is computed from eligible balances only, treating every
 * native XLM balance at face value. Non-XLM balances contribute 0 to the
 * total (no cross-asset pricing is performed).
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       accountId:     string,
 *       totalBalances: number,   // integer count of all claimable balances
 *       eligibleNow:   number,   // integer
 *       pending:       number,   // integer
 *       expired:       number,   // integer
 *       totalValueXLM: string    // seven-decimal string, eligible XLM only
 *     }
 *   }
 *
 * Returns 404 when the account does not exist.
 * Response is cached with a 15 second TTL. Pass ?fresh=true to bypass.
 *
 * @example
 *   GET /account/GABC.../claimable-balance-summary
 */
router.get("/:id/claimable-balance-summary", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const fresh = req.query.fresh === "true";
    const cacheKey = `claimable-balance-summary:${id}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // Ensure the account exists — raises 404 for unknown accounts.
    await withHorizonTiming(req, () => server.loadAccount(id));

    // Fetch all claimable balances for this claimant (up to 200 per page).
    // For summary purposes a single page is sufficient; most accounts hold
    // far fewer than 200 pending claimable balances.
    const response = await server
      .claimableBalances()
      .claimant(id)
      .limit(200)
      .order("desc")
      .call();

    const records = response.records || [];
    const now = Date.now();

    let eligibleNow = 0;
    let pending = 0;
    let expired = 0;
    let totalValueXLMRaw = 0;

    for (const balance of records) {
      // Find the predicate for this specific claimant.
      const claimantEntry = (balance.claimants || []).find(
        (c) => c.destination === id
      );

      const predicate = claimantEntry ? claimantEntry.predicate : null;
      const eligibility = evaluateClaimPredicate(predicate, now);

      if (eligibility === "eligible") {
        eligibleNow++;
        // Accumulate XLM value from eligible native balances only.
        if (balance.asset === "native" || balance.asset_type === "native") {
          totalValueXLMRaw += parseFloat(balance.amount || "0");
        }
      } else if (eligibility === "expired") {
        expired++;
      } else {
        pending++;
      }
    }

    const data = {
      accountId: id,
      totalBalances: records.length,
      eligibleNow,
      pending,
      expired,
      totalValueXLM: totalValueXLMRaw.toFixed(7),
    };

    cacheService.set(cacheKey, data, cacheTTL.claimableBalanceSummary);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * Evaluates a Horizon claimable balance predicate against the current time.
 *
 * Horizon predicates can be:
 *   - null / { unconditional: true }   → always eligible
 *   - { not: { unconditional: true } } → never eligible (treat as expired)
 *   - { abs_before: "<ISO>" }          → eligible before that time (expired if past)
 *   - { rel_before: "<seconds>" }      → treated as pending (relative to creation,
 *                                        which we don't have here without extra fetch)
 *   - { and: [...] } / { or: [...] }   → compound predicates
 *
 * Returns "eligible", "pending", or "expired".
 *
 * @param {object|null} predicate - Raw Horizon predicate object
 * @param {number} nowMs - Current time in milliseconds
 * @returns {"eligible"|"pending"|"expired"}
 */
function evaluateClaimPredicate(predicate, nowMs) {
  // Null or missing predicate — unconditionally claimable
  if (!predicate || predicate.unconditional === true) {
    return "eligible";
  }

  // { not: { unconditional: true } } — permanently unclaimable
  if (
    predicate.not &&
    predicate.not.unconditional === true
  ) {
    return "expired";
  }

  // Absolute time-lock: claimable only before this timestamp
  if (predicate.abs_before) {
    const deadline = new Date(predicate.abs_before).getTime();
    if (Number.isFinite(deadline)) {
      return nowMs < deadline ? "eligible" : "expired";
    }
  }

  // Absolute time-lock as epoch seconds (abs_before_epoch)
  if (predicate.abs_before_epoch != null) {
    const deadline = Number(predicate.abs_before_epoch) * 1000;
    if (Number.isFinite(deadline)) {
      return nowMs < deadline ? "eligible" : "expired";
    }
  }

  // Relative time-lock — requires creation time to evaluate; treat as pending
  if (predicate.rel_before != null) {
    return "pending";
  }

  // Compound AND — all sub-predicates must be eligible
  if (Array.isArray(predicate.and)) {
    const results = predicate.and.map((p) => evaluateClaimPredicate(p, nowMs));
    if (results.every((r) => r === "eligible")) return "eligible";
    if (results.some((r) => r === "expired")) return "expired";
    return "pending";
  }

  // Compound OR — at least one sub-predicate must be eligible
  if (Array.isArray(predicate.or)) {
    const results = predicate.or.map((p) => evaluateClaimPredicate(p, nowMs));
    if (results.some((r) => r === "eligible")) return "eligible";
    if (results.every((r) => r === "expired")) return "expired";
    return "pending";
  }

  // Unknown predicate shape — treat as pending (conservative)
  return "pending";
}

/**
 * GET /account/:id/claimable-balances
 * Returns claimable balances for an account, categorized by claimability.
 *
 * Query params:
 *   - fresh (boolean, default: false) — bypasses cache when set to "true"
 */
router.get("/:id/claimable-balances", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const { limit, order, cursor } = parsePaginationParams(req.query, 200);
    const fresh = req.query.fresh === "true";
    const cacheKey = `claimable-balances:${id}:${limit}:${cursor || ""}:${order}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached.balances, { meta: cached.meta });
      }
    }

    let query = server.claimableBalances().claimant(id).limit(limit).order(order);
    if (cursor) query = query.cursor(cursor);

    const response = await query.call();
    const records = response.records || [];
    // Balances can name a claimant that was never created, so records alone do
    // not prove that this account exists.
    await requireAccount(id, { fresh: isFresh(req) });

    // Normalize each balance using the standard shape
    const balances = records.map(normalizeClaimableBalance);

    const lastRecord = records[records.length - 1];
    const nextCursor = lastRecord ? lastRecord.paging_token : null;
    const hasMore = records.length > limit;

    const meta = {
      count: balances.length,
      limit,
      order,
      nextCursor,
      hasMore,
    };

    cacheService.set(cacheKey, { balances, meta }, cacheTTL.claimableBalances);

    res.set("X-Cache", "MISS");
    return success(res, balances, { meta });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/analytics (optional in tests; keep simple)
 */
router.get("/:id/analytics", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    let transactions = [];
    try {
      const response = await server
        .transactions()
        .forAccount(id)
        .limit(200)
        .order("asc")
        .call();
      transactions = response.records || [];
      await requireAccount(id, { records: transactions, fresh: isFresh(req) });
    } catch (fetchErr) {
      if (fetchErr && (fetchErr.isAccountNotFound || fetchErr.response?.status === 404)) {
        throw fetchErr;
      }
      transactions = [];
    }

    const successfulTransactions = transactions.filter(
      (t) => t.successful !== false,
    );

    const firstSeen = successfulTransactions[0]
      ? toISOTimestamp(successfulTransactions[0].created_at)
      : null;
    const lastSeen = successfulTransactions[successfulTransactions.length - 1]
      ? toISOTimestamp(
        successfulTransactions[successfulTransactions.length - 1].created_at,
      )
      : null;

    const activeDays =
      firstSeen && lastSeen
        ? Math.max(
          1,
          Math.ceil(
            (new Date(lastSeen).getTime() - new Date(firstSeen).getTime()) /
            86400000,
          ),
        )
        : 0;

    return success(res, {
      totalSent: 0,
      totalReceived: 0,
      topAssets: [],
      avgTransactionsPerDay:
        activeDays > 0
          ? Number((successfulTransactions.length / activeDays).toFixed(2))
          : 0,
      firstSeen,
      lastSeen,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/stale-offers
 *
 * Returns all open DEX offers for an account with staleness analysis.
 * Each offer's price is compared against the current mid-market price from
 * the Horizon order book. Offers where the price deviation exceeds the
 * configured threshold are flagged as stale.
 *
 * Query params:
 *   - threshold (number, default: 5) — deviation % above which an offer is stale
 *
 * Returns 404 when the account does not exist.
 */
router.get("/:id/stale-offers", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const rawThreshold = req.query.threshold !== undefined ? parseFloat(req.query.threshold) : 5;
    const threshold = Number.isFinite(rawThreshold) && rawThreshold >= 0 ? rawThreshold : 5;

    await withHorizonTiming(req, () => server.loadAccount(id));

    const offersResponse = await server.offers().forAccount(id).limit(200).order("desc").call();
    const offerRecords = offersResponse.records || [];

    const offers = await Promise.all(offerRecords.map(async (offer) => {
      const sellingAsset = offer.selling_asset_type === "native"
        ? Asset.native()
        : new Asset(offer.selling_asset_code, offer.selling_asset_issuer);
      const buyingAsset = offer.buying_asset_type === "native"
        ? Asset.native()
        : new Asset(offer.buying_asset_code, offer.buying_asset_issuer);

      let offerPrice;
      if (offer.price_r && offer.price_r.d && Number(offer.price_r.d) !== 0) {
        offerPrice = Number(offer.price_r.n) / Number(offer.price_r.d);
      } else {
        offerPrice = parseFloat(offer.price || "0");
      }

      let marketPrice = null;
      let priceDeviation = 0;
      let stale = false;

      try {
        const ob = await server.orderbook(sellingAsset, buyingAsset).limit(1).call();
        const bids = ob.bids || [];
        const asks = ob.asks || [];
        const bid = bids.length > 0 ? parseFloat(bids[0].price) : null;
        const ask = asks.length > 0 ? parseFloat(asks[0].price) : null;

        if (bid !== null && ask !== null) {
          marketPrice = (bid + ask) / 2;
        } else if (bid !== null) {
          marketPrice = bid;
        } else if (ask !== null) {
          marketPrice = ask;
        }

        if (marketPrice !== null && marketPrice > 0) {
          priceDeviation = Math.abs(offerPrice - marketPrice) / marketPrice * 100;
          stale = priceDeviation > threshold;
        }
      } catch (_) {
        // order book unavailable — staleness undetermined
      }

      return {
        offerId: offer.id,
        selling: normalizeAsset(offer.selling_asset_code, offer.selling_asset_issuer, offer.selling_asset_type),
        buying: normalizeAsset(offer.buying_asset_code, offer.buying_asset_issuer, offer.buying_asset_type),
        offerPrice: offerPrice.toFixed(7),
        marketPrice: marketPrice !== null ? marketPrice.toFixed(7) : null,
        priceDeviation: parseFloat(priceDeviation.toFixed(2)),
        stale,
      };
    }));

    return success(res, {
      offers,
      staleCount: offers.filter(o => o.stale).length,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/portfolio
 *
 * Returns a full financial snapshot for an account: native XLM balance,
 * all asset balances with current DEX prices, total portfolio value in XLM,
 * open DEX offers, and liquidity pool positions.
 *
 * Returns 404 when the account does not exist.
 */
router.get("/:id/portfolio", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const nativeEntry = (account.balances || []).find(b => isNativeAsset(b));
    const nativeBalance = toSevenDecimalString(nativeEntry ? nativeEntry.balance : "0");
    let totalValueXLM = parseFloat(nativeEntry ? nativeEntry.balance : "0");

    // Asset balances with prices from DEX order book
    const assetEntries = (account.balances || []).filter(b => isNonNativeAsset(b));
    const assetBalances = await Promise.all(assetEntries.map(async (b) => {
      const balance = parseFloat(b.balance);
      let priceInXLM = null;
      try {
        const asset = new Asset(b.asset_code, b.asset_issuer);
        const ob = await server.orderbook(asset, Asset.native()).limit(1).call();
        const bids = ob.bids || [];
        const asks = ob.asks || [];
        const bid = bids.length > 0 ? parseFloat(bids[0].price) : null;
        const ask = asks.length > 0 ? parseFloat(asks[0].price) : null;
        if (bid !== null && ask !== null) priceInXLM = (bid + ask) / 2;
        else if (bid !== null) priceInXLM = bid;
        else if (ask !== null) priceInXLM = ask;
      } catch (_) {
        // order book unavailable
      }
      const valueInXLM = priceInXLM !== null ? balance * priceInXLM : null;
      if (valueInXLM !== null) totalValueXLM += valueInXLM;

      return {
        asset: normalizeAsset(b.asset_code, b.asset_issuer, b.asset_type),
        balance: toSevenDecimalString(b.balance),
        priceInXLM: priceInXLM !== null ? priceInXLM.toFixed(7) : null,
        valueInXLM: valueInXLM !== null ? valueInXLM.toFixed(7) : null,
      };
    }));

    // Open DEX offers
    const offersResponse = await server.offers().forAccount(id).limit(200).order("desc").call();
    const openOffers = (offersResponse.records || []).map(offer => {
      let priceDecimal;
      if (offer.price_r && offer.price_r.d && Number(offer.price_r.d) !== 0) {
        priceDecimal = (Number(offer.price_r.n) / Number(offer.price_r.d)).toFixed(7);
      } else {
        priceDecimal = parseFloat(offer.price || "0").toFixed(7);
      }
      return {
        offerId: offer.id,
        selling: {
          asset: normalizeAsset(offer.selling_asset_code, offer.selling_asset_issuer, offer.selling_asset_type),
          amount: parseFloat(offer.amount || "0").toFixed(7),
        },
        buying: {
          asset: normalizeAsset(offer.buying_asset_code, offer.buying_asset_issuer, offer.buying_asset_type),
        },
        price: priceDecimal,
      };
    });

    // Liquidity pool positions
    const poolShareTrustlines = (account.balances || []).filter(
      b => b.asset_type === "liquidity_pool_shares"
    );
    const poolPositions = [];
    if (poolShareTrustlines.length > 0) {
      const poolDetails = await Promise.all(
        poolShareTrustlines.map(tl =>
          server.liquidityPools().liquidityPoolId(tl.liquidity_pool_id).call()
            .catch(err => (err && err.response && err.response.status === 404 ? null : Promise.reject(err)))
        )
      );
      for (let i = 0; i < poolShareTrustlines.length; i++) {
        const tl = poolShareTrustlines[i];
        const pool = poolDetails[i];
        if (!pool) continue;
        const accountShares = parseFloat(tl.balance);
        const totalShares = parseFloat(pool.total_shares);
        const sharePercent = totalShares > 0 ? (accountShares / totalShares) * 100 : 0;
        const reserveA = pool.reserves[0];
        const reserveB = pool.reserves[1];
        poolPositions.push({
          poolId: pool.id,
          shares: toSevenDecimalString(accountShares),
          sharePercent: toSevenDecimalString(sharePercent),
          reserveA: {
            asset: normalizeAssetFromString(reserveA.asset),
            equivalentAmount: ((parseFloat(reserveA.amount) * accountShares) / totalShares).toFixed(7),
          },
          reserveB: {
            asset: normalizeAssetFromString(reserveB.asset),
            equivalentAmount: ((parseFloat(reserveB.amount) * accountShares) / totalShares).toFixed(7),
          },
        });
      }
    }

    return success(res, {
      nativeBalance,
      assetBalances,
      totalValueXLM: totalValueXLM.toFixed(7),
      openOffers,
      poolPositions,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/asset-exposure
 * Returns the account's priced portfolio allocation across asset categories.
 */
router.get("/:id/asset-exposure", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const balances = (account.balances || []).filter(
      (balance) => isNativeAsset(balance) || isNonNativeAsset(balance),
    );
    const issuerDomains = new Map();
    const tomlByDomain = new Map();

    const breakdown = await Promise.all(balances.map(async (balance) => {
      const native = isNativeAsset(balance);
      const assetCode = native ? "XLM" : balance.asset_code;
      const assetIssuer = native ? null : balance.asset_issuer;
      const amount = parseFloat(balance.balance || "0");
      let category = "native";
      let priceInXLM = native ? 1 : null;

      if (!native) {
        if (!issuerDomains.has(assetIssuer)) {
          issuerDomains.set(
            assetIssuer,
            server.loadAccount(assetIssuer)
              .then((issuerAccount) => issuerAccount.home_domain || null)
              .catch(() => null),
          );
        }
        const homeDomain = await issuerDomains.get(assetIssuer);
        let currency = null;
        if (homeDomain) {
          if (!tomlByDomain.has(homeDomain)) {
            tomlByDomain.set(homeDomain, fetchStellarToml(homeDomain));
          }
          const toml = await tomlByDomain.get(homeDomain);
          currency = (toml?.CURRENCIES || []).find(
            (entry) => entry.code === assetCode && (!entry.issuer || entry.issuer === assetIssuer),
          );
        }

        const metadataText = [currency?.name, currency?.desc, currency?.description, currency?.conditions]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        const anchorAssetType = String(currency?.anchor_asset_type || currency?.anchorAssetType || "").toLowerCase();
        if (/\b(wrapped|bridged)\b/.test(metadataText) || ["wrapped", "wrapped_crypto"].includes(anchorAssetType)) {
          category = "wrapped";
        } else if (anchorAssetType === "fiat" || ["USDC", "USDT", "DAI", "BUSD", "EURC", "EURT"].includes(String(assetCode).toUpperCase())) {
          category = "stablecoins";
        } else {
          category = "community";
        }

        try {
          const asset = new Asset(assetCode, assetIssuer);
          const orderBook = await server.orderbook(asset, Asset.native()).limit(1).call();
          const bids = orderBook.bids || [];
          const asks = orderBook.asks || [];
          const bid = bids.length ? parseFloat(bids[0].price) : null;
          const ask = asks.length ? parseFloat(asks[0].price) : null;
          if (bid !== null && ask !== null) priceInXLM = (bid + ask) / 2;
          else if (bid !== null) priceInXLM = bid;
          else if (ask !== null) priceInXLM = ask;
        } catch (_) {
          // Assets without an available XLM order book remain unpriced.
        }
      }

      const valueInXLM = priceInXLM === null ? null : amount * priceInXLM;
      return {
        asset: normalizeAsset(balance.asset_code, balance.asset_issuer, balance.asset_type),
        balance: toSevenDecimalString(balance.balance),
        category,
        priceInXLM: priceInXLM === null ? null : priceInXLM.toFixed(7),
        valueInXLM: valueInXLM === null ? null : valueInXLM.toFixed(7),
        percentage: null,
        _value: valueInXLM,
      };
    }));

    const totalValueXLM = breakdown.reduce((total, entry) => total + (entry._value || 0), 0);
    const categoryValues = { native: 0, stablecoins: 0, wrapped: 0, community: 0 };
    for (const entry of breakdown) {
      if (entry._value !== null) categoryValues[entry.category] += entry._value;
      entry.percentage = entry._value === null || totalValueXLM === 0
        ? null
        : Number(((entry._value / totalValueXLM) * 100).toFixed(2));
      delete entry._value;
    }

    const exposure = Object.fromEntries(
      Object.entries(categoryValues).map(([category, value]) => [
        category,
        totalValueXLM === 0 ? 0 : Number(((value / totalValueXLM) * 100).toFixed(2)),
      ]),
    );

    return success(res, {
      accountId: id,
      totalValueXLM: totalValueXLM.toFixed(7),
      exposure,
      breakdown,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/asset-diversity
 *
 * Computes the Herfindahl-Hirschman Index (HHI) for the account's portfolio
 * based on DEX order-book prices converted to XLM.
 *
 * HHI = Σ (portfolioPercent_i)²  where percent is on a 0–100 scale.
 *   - HHI = 10000  → 100% in one asset (fully concentrated)
 *   - HHI ≤ 1500   → well diversified
 *   - 1500 < HHI ≤ 2500 → moderately diversified
 *   - HHI > 2500   → concentrated
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       accountId:      string,
 *       hhi:            number,   // integer 0–10000
 *       diversityLevel: "diversified" | "moderate" | "concentrated",
 *       breakdown: [
 *         {
 *           asset:            { code, issuer, type },
 *           balance:          string,
 *           valueInXLM:       string | null,
 *           portfolioPercent: number | null   // 0–100 (two decimal places)
 *         }
 *       ]
 *     }
 *   }
 *
 * Returns 404 when the account does not exist.
 *
 * @example
 *   GET /account/GABC.../asset-diversity
 */
router.get("/:id/asset-diversity", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    // Gather all balances (native XLM + non-native assets)
    const allBalances = (account.balances || []).filter(
      (b) => isNativeAsset(b) || isNonNativeAsset(b)
    );

    // Price each asset in XLM via the DEX order book
    const priced = await Promise.all(
      allBalances.map(async (b) => {
        const native = isNativeAsset(b);
        const assetCode = native ? "XLM" : b.asset_code;
        const assetIssuer = native ? null : b.asset_issuer;
        const assetType = b.asset_type;
        const balance = parseFloat(b.balance || "0");

        let priceInXLM = native ? 1 : null;

        if (!native) {
          try {
            const asset = new Asset(assetCode, assetIssuer);
            const ob = await server
              .orderbook(asset, Asset.native())
              .limit(1)
              .call();
            const bids = ob.bids || [];
            const asks = ob.asks || [];
            const bid = bids.length ? parseFloat(bids[0].price) : null;
            const ask = asks.length ? parseFloat(asks[0].price) : null;
            if (bid !== null && ask !== null) priceInXLM = (bid + ask) / 2;
            else if (bid !== null) priceInXLM = bid;
            else if (ask !== null) priceInXLM = ask;
          } catch (_) {
            // No order book available — asset remains unpriced
          }
        }

        const valueInXLM = priceInXLM !== null ? balance * priceInXLM : null;

        return {
          asset: normalizeAsset(assetCode, assetIssuer, assetType),
          balance: toSevenDecimalString(balance),
          valueInXLM,
          _raw: valueInXLM,
        };
      })
    );

    // Compute total portfolio value in XLM (priced assets only)
    const totalValueXLM = priced.reduce(
      (sum, entry) => sum + (entry._raw !== null ? entry._raw : 0),
      0
    );

    // Assign portfolio percentages and compute HHI
    let hhi = 0;
    const breakdown = priced.map((entry) => {
      let portfolioPercent = null;
      if (entry._raw !== null && totalValueXLM > 0) {
        portfolioPercent = Number(
          ((entry._raw / totalValueXLM) * 100).toFixed(2)
        );
        hhi += portfolioPercent * portfolioPercent;
      }
      return {
        asset: entry.asset,
        balance: entry.balance,
        valueInXLM:
          entry._raw !== null ? toSevenDecimalString(entry._raw) : null,
        portfolioPercent,
      };
    });

    // Round HHI to nearest integer (consistent with standard HHI reporting)
    hhi = Math.round(hhi);

    let diversityLevel;
    if (hhi > 2500) diversityLevel = "concentrated";
    else if (hhi > 1500) diversityLevel = "moderate";
    else diversityLevel = "diversified";

    return success(res, {
      accountId: id,
      hhi,
      diversityLevel,
      breakdown,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id — full account details
 *
 * Fetches live account data from Horizon via server.loadAccount(id) and maps
 * the raw response to the StellarKit normalised shape, including:
 *   - balances (xlm + non-native assets)
 *   - signers with normalised type strings
 *   - camelCase thresholds and boolean flags
 *   - sequence number and subentry count
 *   - reserve breakdown in both XLM and stroops
 *
 * Returns 404 when the account does not exist on the configured network.
 *
 * Query params:
 *   - fresh (boolean, default: false) — bypasses the cache when set to "true"
 *
 * Response headers:
 *   - X-Cache: HIT  — served from cache
 *   - X-Cache: MISS — fetched live from Horizon and cached
 */
router.get("/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // No query params change this response, so unknown params are dropped
    // from the key and every variant shares the "account:<id>" entry.
    const cacheKey = buildCacheKey(req, { namespace: `account:${id}`, allowedParams: [] });
    const fresh = isFresh(req);

    // Serve from cache unless caller requests a fresh fetch. A fresh request
    // still repopulates the normal key below.
    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // Fetch live account data from Horizon. Concurrent misses (or ?fresh=true
    // requests) for the same account share a single upstream call.
    const data = await singleFlight(cacheKey, async () => {
      const account = await withHorizonTiming(req, () => server.loadAccount(id));

      // --- Balances -----------------------------------------------------------
      // formatAccountBalances splits balances into the native XLM entry and
      // all non-native asset trustlines, applying formatBalance() to each amount.
      const { xlm, assets } = formatAccountBalances(account);

      // Raw XLM balance string needed for the spendable reserve calculation.
      const xlmNativeEntry = (account.balances || []).find((b) => isNativeAsset(b));
      const rawXlmBalance = parseFloat(xlmNativeEntry?.balance || "0");

      // --- Reserve breakdown --------------------------------------------------
      const baseReserve = 0.5; // 0.5 XLM per base reserve unit (protocol constant)
      const STROOPS_PER_XLM = 10_000_000;
      const accountReserve = 2 * baseReserve;
      const subentryReserve = (account.subentry_count || 0) * baseReserve;
      const totalLocked = accountReserve + subentryReserve;

      const toXLM = (xlmVal) => xlmVal.toFixed(7);
      const toStroops = (xlmVal) => Math.round(xlmVal * STROOPS_PER_XLM);

      // --- Signers ------------------------------------------------------------
      // Normalise every signer type to a canonical string value and always
      // include sponsoredBy (null when absent) for a consistent shape.
      const signers = (account.signers || []).map((s) => ({
        key: s.key,
        weight: Number(s.weight) || 0,
        type: normalizeSignerType(s.type),
        sponsoredBy: s.sponsor || s.sponsored_by || null,
      }));

      // --- Thresholds ---------------------------------------------------------
      // Map Horizon snake_case threshold keys to camelCase for consistency with
      // the rest of the StellarKit response surface.
      const thresholds = {
        lowThreshold: account.thresholds?.low_threshold ?? 0,
        medThreshold: account.thresholds?.med_threshold ?? 0,
        highThreshold: account.thresholds?.high_threshold ?? 0,
      };

      // --- Flags --------------------------------------------------------------
      // Horizon returns booleans under snake_case keys; map to camelCase and
      // ensure every flag is always present (false when absent from Horizon).
      const rawFlags = account.flags || {};
      const flags = {
        authRequired: rawFlags.auth_required === true,
        authRevocable: rawFlags.auth_revocable === true,
        authImmutable: rawFlags.auth_immutable === true,
        clawbackEnabled: rawFlags.auth_clawback_enabled === true,
      };

      const accountData = {
        accountId: account.id,
        sequence: account.sequence,
        subentryCount: account.subentry_count,
        xlm,
        assets,
        assetCount: assets.length,
        signers,
        thresholds,
        flags,
        homeDomain: account.home_domain || null,
        lastModifiedLedger: account.last_modified_ledger,
        reserveBreakdown: {
          baseReserve: {
            xlm: toXLM(baseReserve),
            stroops: toStroops(baseReserve),
          },
          accountReserve: {
            xlm: toXLM(accountReserve),
            stroops: toStroops(accountReserve),
          },
          subentryReserve: {
            xlm: toXLM(subentryReserve),
            stroops: toStroops(subentryReserve),
          },
          totalLocked: {
            xlm: toXLM(totalLocked),
            stroops: toStroops(totalLocked),
          },
          spendable: {
            xlm: toXLM(rawXlmBalance - totalLocked),
            stroops: toStroops(rawXlmBalance - totalLocked),
          },
        },
      };

      // Cache the normalised response
      cacheService.set(cacheKey, accountData, CACHE_TTL_ACCOUNT);
      return accountData;
    });

    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/risk-score
 */
router.get("/:id/risk-score", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    // Get first operation to calculate account age
    const firstOpResponse = await server
      .operations()
      .forAccount(id)
      .order("asc")
      .limit(1)
      .call();
    const firstOp = firstOpResponse.records[0];

    // Get recent transactions
    const recentTxResponse = await server
      .transactions()
      .forAccount(id)
      .order("desc")
      .limit(60)
      .call();
    const recentTxs = recentTxResponse.records;

    const factors = [];
    let score = 50;

    // Factor 1: Account age
    if (firstOp) {
      const createdAt = new Date(firstOp.created_at);
      const now = new Date();
      const daysOld = Math.floor((now - createdAt) / (1000 * 60 * 60 * 24));

      if (daysOld > 365) {
        score += 15;
        factors.push({
          name: "Account Age",
          value: `${daysOld} days`,
          impact: "positive",
          detail: "Account is over 1 year old, established reputation",
        });
      } else if (daysOld > 30) {
        score += 10;
        factors.push({
          name: "Account Age",
          value: `${daysOld} days`,
          impact: "positive",
          detail: "Account is over 1 month old",
        });
      } else {
        score -= 15;
        factors.push({
          name: "Account Age",
          value: `${daysOld} days`,
          impact: "negative",
          detail: "Account is very new (less than 1 month)",
        });
      }
    } else {
      score -= 10;
      factors.push({
        name: "Account Age",
        value: "No operations found",
        impact: "neutral",
        detail: "No operations history found for account",
      });
    }

    // Factor 2: Home domain
    if (account.home_domain) {
      score += 10;
      factors.push({
        name: "Home Domain",
        value: account.home_domain,
        impact: "positive",
        detail: "Account has a home domain set",
      });
    } else {
      score -= 5;
      factors.push({
        name: "Home Domain",
        value: "Not set",
        impact: "neutral",
        detail: "No home domain configured",
      });
    }

    // Factor 3: Multi-sig
    if (account.signers.length > 1) {
      score += 10;
      factors.push({
        name: "Multi-signature",
        value: `${account.signers.length} signers`,
        impact: "positive",
        detail: "Account uses multi-signature security",
      });
    } else {
      factors.push({
        name: "Multi-signature",
        value: "Single signer",
        impact: "neutral",
        detail: "Account uses single signature",
      });
    }

    // Factor 4: Number of trustlines
    const trustlineCount = (account.balances || []).filter(
      (b) => isNonNativeAsset(b),
    ).length;
    if (trustlineCount > 30) {
      score -= 15;
      factors.push({
        name: "Trustline Count",
        value: `${trustlineCount} trustlines`,
        impact: "negative",
        detail: "High number of trustlines may indicate risky behavior",
      });
    } else if (trustlineCount > 10) {
      score -= 5;
      factors.push({
        name: "Trustline Count",
        value: `${trustlineCount} trustlines`,
        impact: "neutral",
        detail: "Moderate number of trustlines",
      });
    } else {
      score += 5;
      factors.push({
        name: "Trustline Count",
        value: `${trustlineCount} trustlines`,
        impact: "positive",
        detail: "Low number of trustlines",
      });
    }

    // Factor 5: Recent activity
    if (recentTxs.length > 50) {
      score -= 10;
      factors.push({
        name: "Recent Activity",
        value: `${recentTxs.length} transactions in last limit`,
        impact: "negative",
        detail: "Very high recent transaction activity",
      });
    } else if (recentTxs.length > 20) {
      score -= 5;
      factors.push({
        name: "Recent Activity",
        value: `${recentTxs.length} transactions in last limit`,
        impact: "neutral",
        detail: "Moderate recent transaction activity",
      });
    } else {
      score += 5;
      factors.push({
        name: "Recent Activity",
        value: `${recentTxs.length} transactions in last limit`,
        impact: "positive",
        detail: "Low recent transaction activity",
      });
    }

    // Clamp score between 0 and 100
    score = Math.max(0, Math.min(100, score));

    // Determine rating
    let rating;
    if (score >= 70) rating = "low";
    else if (score >= 40) rating = "medium";
    else rating = "high";

    return success(res, {
      accountId: account.id,
      score,
      label: rating, // For backwards compatibility with tests
      rating,
      factors,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/compliance-check
 * Runs a multi-factor compliance check on an account and returns a `passed`
 * boolean and a `recommendation` of "allow", "review", or "deny".
 *
 * The check combines:
 *   1. Risk score — high risk (rating "high") triggers "review" or "deny"
 *   2. Freeze flags — any frozen trustline triggers passed: false and "deny"
 *   3. Account existence — missing account returns 404
 *
 * Response shape:
 *   {
 *     accountId:      string,
 *     passed:         boolean,
 *     recommendation: "allow" | "review" | "deny",
 *     riskScore:      number,
 *     riskRating:     "low" | "medium" | "high",
 *     checks: {
 *       riskScore: { passed: boolean, detail: string },
 *       freezeFlags: { passed: boolean, frozenAssets: string[] }
 *     }
 *   }
 *
 * @example
 * GET /account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/compliance-check
 */
router.get("/:id/compliance-check", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    // ── Risk score computation (reuse same logic as /risk-score) ───────────
    const firstOpResponse = await server
      .operations()
      .forAccount(id)
      .order("asc")
      .limit(1)
      .call();
    const firstOp = firstOpResponse.records[0];

    const recentTxResponse = await server
      .transactions()
      .forAccount(id)
      .order("desc")
      .limit(60)
      .call();
    const recentTxs = recentTxResponse.records;

    let score = 50;

    // Factor: account age
    if (firstOp) {
      const daysOld = Math.floor(
        (Date.now() - new Date(firstOp.created_at).getTime()) / (1000 * 60 * 60 * 24)
      );
      if (daysOld > 365) score += 15;
      else if (daysOld > 30) score += 10;
      else score -= 15;
    } else {
      score -= 10;
    }

    // Factor: home domain
    if (account.home_domain) score += 10;
    else score -= 5;

    // Factor: multi-sig
    if (account.signers.length > 1) score += 10;

    // Factor: trustline count
    const trustlineCount = (account.balances || []).filter(
      (b) => isNonNativeAsset(b)
    ).length;
    if (trustlineCount > 30) score -= 15;
    else if (trustlineCount > 10) score -= 5;
    else score += 5;

    // Factor: recent activity
    if (recentTxs.length > 50) score -= 10;
    else if (recentTxs.length > 20) score -= 5;
    else score += 5;

    score = Math.max(0, Math.min(100, score));

    let riskRating;
    if (score >= 70) riskRating = "low";
    else if (score >= 40) riskRating = "medium";
    else riskRating = "high";

    // ── Freeze flag check ───────────────────────────────────────────────────
    const frozenAssets = (account.balances || [])
      .filter((b) => isNonNativeAsset(b) && !b.is_authorized)
      .map((b) => `${b.asset_code}:${b.asset_issuer}`);

    const hasFreezeFlag = frozenAssets.length > 0;

    // ── Determine overall outcome ───────────────────────────────────────────
    let passed = true;
    let recommendation = "allow";

    if (hasFreezeFlag) {
      passed = false;
      recommendation = "deny";
    } else if (riskRating === "high") {
      passed = false;
      recommendation = "deny";
    } else if (riskRating === "medium") {
      // Medium risk does not automatically fail — flag for manual review
      recommendation = "review";
    }

    return success(res, {
      accountId: account.id,
      passed,
      recommendation,
      riskScore: score,
      riskRating,
      checks: {
        riskScore: {
          passed: riskRating !== "high",
          detail: `Risk rating is "${riskRating}" (score: ${score})`,
        },
        freezeFlags: {
          passed: !hasFreezeFlag,
          frozenAssets,
        },
      },
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/payments
 * Returns only payment and create_account operations for an account,
 * filtered from the full operations list.
 *
 * Query params:
 *   - limit   (number, default: 10, max: 200)
 *   - cursor  (string, pagination cursor from previous response)
 *   - order   ("asc" | "desc", default: "desc")
 *
 * @param {string} id - Stellar account public key (G...)
 *
 * @example
 * GET /account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/payments
 * GET /account/GAAZI4.../payments?limit=20&order=asc
 * GET /account/:id/subentry-health
 */
router.get("/:id/subentry-health", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const MAX_SUBENTRIES = 1000;
    const totalSubentries = account.subentry_count;
    const remainingSlots = Math.max(0, MAX_SUBENTRIES - totalSubentries);
    const usagePercentRaw = (totalSubentries / MAX_SUBENTRIES) * 100;
    const usagePercent = Math.round(usagePercentRaw * 100) / 100;

    let warning = null;
    if (usagePercentRaw > 95) warning = "critical";
    else if (usagePercentRaw > 80) warning = "approaching_limit";

    const trustlines = (account.balances || []).filter(
      (b) => isNonNativeAsset(b),
    ).length;
    const dataEntries = Object.keys(account.data_attr || {}).length;
    const additionalSigners = Math.max(0, (account.signers || []).length - 1);
    const inferredOffers = Math.max(
      0,
      totalSubentries - trustlines - dataEntries - additionalSigners,
    );

    return success(res, {
      totalSubentries,
      maxSubentries: MAX_SUBENTRIES,
      remainingSlots,
      usagePercent,
      warning,
      breakdown: {
        trustlines,
        offers: inferredOffers,
        dataEntries,
        additionalSigners,
      },
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/reserve-breakdown
 *
 * Returns a detailed breakdown of an account's minimum XLM reserve
 * requirement so wallet UIs can clearly explain why funds are locked.
 *
 * Each Stellar account must hold at least `(2 + subentry_count) * base_reserve`
 * XLM. This endpoint returns the base reserve, the subentry count, a per-type
 * breakdown of every subentry contributing to the reserve, the total minimum
 * reserve, and the spendable (available) balance after subtracting the
 * minimum reserve from the native XLM balance.
 *
 * All monetary amounts are seven-decimal strings (e.g. "0.5000000") to match
 * Stellar on-ledger precision and the format used by other endpoints.
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       baseReserve:         "0.5000000",
 *       subentryCount:       5,
 *       subentries: [
 *         { type, count, reservePerSubentry, totalReserve }, ...
 *       ],
 *       totalMinimumReserve: "3.5000000",
 *       availableBalance:    "96.5000000"
 *     }
 *   }
 *
 * Returns 404 when the account does not exist on the configured network.
 *
 * @example
 *   GET /account/GABC.../reserve-breakdown
 */
router.get("/:id/reserve-breakdown", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    // BASE_RESERVE matches the existing /account/:id handler and the rest of
    // the codebase, which use 0.5 XLM (5 000 000 stroops) as the protocol-wide
    // base reserve. The on-ledger base reserve is rarely changed by validator
    // voting; when it is, update this constant globally.
    const BASE_RESERVE = 0.5;
    const reservePerSubentry = formatAmount(BASE_RESERVE.toFixed(7));

    // Per-type subentry counts. Trustlines, data entries and additional
    // signers are counted directly from Horizon payload fields; offers are
    // inferred from any remaining subentries, mirroring the established
    // /account/:id/subentry-health breakdown logic.
    const trustlines = (account.balances || []).filter(
      (b) => isNonNativeAsset(b),
    ).length;
    const dataEntries = Object.keys(account.data_attr || {}).length;
    const additionalSigners = Math.max(
      0,
      (account.signers || []).length - 1,
    );
    const totalSubentries = account.subentry_count || 0;
    const inferredOffers = Math.max(
      0,
      totalSubentries - trustlines - dataEntries - additionalSigners,
    );

    const buildSubentryEntry = (type, count) => ({
      type,
      count,
      reservePerSubentry,
      totalReserve: formatAmount((count * BASE_RESERVE).toFixed(7)),
    });

    const subentries = [
      buildSubentryEntry("trustlines", trustlines),
      buildSubentryEntry("offers", inferredOffers),
      buildSubentryEntry("dataEntries", dataEntries),
      buildSubentryEntry("signers", additionalSigners),
    ];

    // Total minimum reserve = (2 + subentryCount) * baseReserve.
    // Computed once and reused for totalMinimumReserve and availableBalance
    // so the two fields always stay in lock-step.
    const totalLockedXLM = (2 + totalSubentries) * BASE_RESERVE;
    const totalMinimumReserve = formatAmount(totalLockedXLM.toFixed(7));

    // spendableBalance = XLM balance - total minimum reserve. parseFloat is
    // safe here because Horizon always returns a decimal string for the
    // native balance and `(2 + n) * 0.5` is exact in IEEE-754.
    const xlmBalanceEntry = (account.balances || []).find((b) =>
      isNativeAsset(b),
    );
    const xlmBalanceNumber = parseFloat(xlmBalanceEntry?.balance || "0");
    const availableBalance = formatAmount(
      (xlmBalanceNumber - totalLockedXLM).toFixed(7),
    );

    return success(res, {
      baseReserve: reservePerSubentry,
      subentryCount: totalSubentries,
      subentries,
      totalMinimumReserve,
      availableBalance,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/sponsorship
 */
/**
 * GET /account/:id/sponsorship (DEPRECATED)
 *
 * This endpoint has been consolidated into GET /account/:id/sponsorships.
 * Please use that endpoint instead.
 */
router.get("/:id/sponsorship", async (req, res, next) => {
  try {
    validateAccountId(req.params.id);
    await requireAccount(req.params.id, { fresh: isFresh(req) });
  } catch (err) {
    return handleAccountNotFound(err, next, req.params.id);
  }
  return res.status(410).json({
    success: false,
    error: {
      type: "Gone",
      message: "GET /account/:id/sponsorship has been deprecated and consolidated into GET /account/:id/sponsorships. Please use that endpoint instead.",
      deprecated: true,
      replacementEndpoint: "/account/:id/sponsorships",
    },
  });
});

/**
 * GET /account/:id/sponsorships
 *
 * Returns comprehensive sponsorship information for an account including:
 * - Entries the account is sponsoring for (balances, signers, data entries, offers)
 * - Accounts this account is sponsoring
 */
router.get("/:id/sponsorships", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const [account, sponsoringResponse, offersResponse] = await Promise.all([
      server.loadAccount(id),
      server.accounts().sponsor(id).call(),
      server.offers().forAccount(id).call(),
    ]);

    const BASE_RESERVE_XLM = 0.5;
    const reserveAmount = BASE_RESERVE_XLM.toFixed(7);
    const sponsoredEntries = [];

    // Collect trustlines sponsored by this account
    (account.balances || []).forEach((b) => {
      if (b.sponsor) {
        sponsoredEntries.push({
          type: "trustline",
          asset: normalizeAsset(b.asset_code, b.asset_issuer, b.asset_type),
          sponsor: b.sponsor,
          reserveAmount,
        });
      }
    });

    // Collect signers sponsored by this account
    (account.signers || []).forEach((s) => {
      if (s.sponsor) {
        sponsoredEntries.push({
          type: "signer",
          key: s.key,
          sponsor: s.sponsor,
          reserveAmount,
        });
      }
    });

    // Collect data entries sponsored by this account
    if (account.data_attr) {
      const dataSponsors = account.data_sponsors || {};
      Object.keys(account.data_attr).forEach((key) => {
        if (dataSponsors[key]) {
          sponsoredEntries.push({
            type: "data_entry",
            key,
            sponsor: dataSponsors[key],
            reserveAmount,
          });
        }
      });
    }

    // Collect offers sponsored by this account
    (offersResponse.records || []).forEach((offer) => {
      if (offer.sponsor) {
        sponsoredEntries.push({
          type: "offer",
          offerId: offer.id,
          sponsor: offer.sponsor,
          reserveAmount,
        });
      }
    });

    const accountsSponsoring = (sponsoringResponse.records || []).map(
      (acc) => acc.id,
    );

    return success(res, {
      accountId: account.id,
      accountSponsor: account.sponsor || null,
      sponsoredEntries,
      accountsSponsoring,
      total: sponsoredEntries.length,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/freeze-status/:assetCode/:assetIssuer
 *
 * Checks authorization (freeze) status for a specific asset trustline.
 *
 * Responses are cached per account ID, asset code, and asset issuer to avoid
 * redundant Horizon calls. Freeze status only changes when the issuer explicitly
 * modifies authorization flags, making a short TTL appropriate.
 *
 * Cache TTL is configurable via CACHE_TTL_FREEZE_CHECK_MS (default: 30 000 ms).
 *
 * Query params:
 *   - fresh (boolean, default: false) — bypasses the cache when set to "true"
 *
 * Response headers:
 *   - X-Cache: HIT  — response served from cache
 *   - X-Cache: MISS — fetched live from Horizon and stored in cache
 */
router.get(
  "/:id/freeze-status/:assetCode/:assetIssuer",
  async (req, res, next) => {
    try {
      const { id, assetCode, assetIssuer } = req.params;
      validateAccountId(id);
      validateAssetCode(assetCode);

      const normalizedAssetCode = assetCode.toUpperCase();
      const normalizedAssetIssuer =
        normalizedAssetCode === "XLM" ? assetIssuer.toLowerCase() : assetIssuer;

      if (normalizedAssetCode !== "XLM") {
        validateAccountId(assetIssuer);
      }

      const fresh = req.query.fresh === "true" || req.query.fresh === true;
      const cacheKey = `freeze-status:${id}:${normalizedAssetCode}:${assetIssuer}`;

      if (!fresh) {
        const cached = cacheService.get(cacheKey);
        if (cached !== undefined) {
          res.set("X-Cache", "HIT");
          return success(res, cached);
        }
      }

      const account = await withHorizonTiming(req, () => server.loadAccount(id));

      const trustline =
        normalizedAssetCode === "XLM"
          ? (account.balances || []).find((b) => isNativeAsset(b))
          : (account.balances || []).find(
            (b) =>
              isNonNativeAsset(b) &&
              b.asset_code === normalizedAssetCode &&
              b.asset_issuer === assetIssuer,
          );

      if (!trustline) {
        return next(makeTrustlineNotFoundError(id, normalizedAssetCode, assetIssuer));
      }

      const isAuthorized = trustline.is_authorized !== false;
      const isAuthorizedToMaintainLiabilities =
        trustline.is_authorized_to_maintain_liabilities === true;

      const isFrozen =
        normalizedAssetCode === "XLM"
          ? false
          : !isAuthorized && !isAuthorizedToMaintainLiabilities;

      const isPartiallyFrozen =
        normalizedAssetCode !== "XLM" &&
        !isAuthorized &&
        isAuthorizedToMaintainLiabilities;

      const canReceive = normalizedAssetCode === "XLM" ? true : isAuthorized;
      const canSend =
        normalizedAssetCode === "XLM"
          ? true
          : isAuthorized || isAuthorizedToMaintainLiabilities;

      const detail = (() => {
        if (normalizedAssetCode === "XLM") {
          return "Native XLM is not subject to issuer freeze authorization.";
        }
        if (!isAuthorized && isAuthorizedToMaintainLiabilities) {
          return "The issuer has revoked authorization for this trustline but allows the account to maintain liabilities.";
        }
        if (!isAuthorized) {
          return "The issuer has revoked authorization for this trustline.";
        }
        return "The trustline is authorized and the account can send and receive this asset normally.";
      })();

      const data = {
        accountId: account.id,
        asset: normalizeAsset(
          normalizedAssetCode,
          normalizedAssetCode === "XLM" ? null : assetIssuer,
          normalizedAssetCode === "XLM" ? "native" : undefined,
        ),
        isFrozen,
        isPartiallyFrozen,
        canSend,
        canReceive,
        detail,
      };

      cacheService.set(cacheKey, data, cacheTTL.freezeCheck);
      res.set("X-Cache", "MISS");
      return success(res, data);
    } catch (err) {
      handleAccountNotFound(err, next, req.params.id);
    }
  },
);

/**
 * GET /account/:id/age
 */
router.get("/:id/age", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);
    const creation = await fetchAccountCreation(id).catch(async (err) => {
      // An empty history also surfaces as a 404: tell a missing account apart.
      if (err && err.status === 404 && !err.isAccountNotFound) {
        await requireAccount(id, { fresh: isFresh(req) });
      }
      throw err;
    });
    return success(
      res,
      buildAccountAgeResponse({
        publicKey: id,
        createdAtLedger: creation.ledger,
        createdAt: creation.timestamp,
      }),
    );
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/transaction-velocity
 *
 * Returns transaction counts per hour for the last 24 hours, the peak hour,
 * and a velocityScore (0–100) indicating how unusual the current rate is
 * relative to the account's historical average.
 *
 * Response shape:
 *   {
 *     accountId,
 *     hourlyBreakdown: [{ hour, timestamp, count }],  // 24 entries, oldest first
 *     peakHour,        // ISO timestamp of the busiest hour, or null when inactive
 *     peakCount,
 *     averagePerHour,
 *     velocityScore    // 0–100, 0 for inactive accounts
 *   }
 *
 * @example
 * GET /account/GABC.../transaction-velocity
 */
router.get("/:id/transaction-velocity", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    await withHorizonTiming(req, () => server.loadAccount(id));

    const HOUR_MS = 60 * 60 * 1000;
    const WINDOW_HOURS = 24;

    // Align the window to the start of the current hour so buckets are stable.
    const now = Date.now();
    const currentHourStart = Math.floor(now / HOUR_MS) * HOUR_MS;
    const windowStart = currentHourStart - (WINDOW_HOURS - 1) * HOUR_MS;

    const hourlyBreakdown = [];
    for (let i = 0; i < WINDOW_HOURS; i++) {
      const bucketStart = windowStart + i * HOUR_MS;
      hourlyBreakdown.push({
        hour: new Date(bucketStart).toISOString(),
        timestamp: new Date(bucketStart).toISOString(),
        count: 0,
      });
    }

    const txResponse = await server
      .transactions()
      .forAccount(id)
      .order("desc")
      .limit(200)
      .call();
    const records = txResponse.records || [];

    let totalInWindow = 0;
    let oldestSeen = null;
    for (const tx of records) {
      const createdAt = new Date(tx.created_at).getTime();
      if (!Number.isFinite(createdAt)) continue;
      if (oldestSeen === null || createdAt < oldestSeen) oldestSeen = createdAt;
      if (createdAt < windowStart || createdAt > now) continue;
      const bucketIndex = Math.floor((createdAt - windowStart) / HOUR_MS);
      if (bucketIndex < 0 || bucketIndex >= WINDOW_HOURS) continue;
      hourlyBreakdown[bucketIndex].count += 1;
      totalInWindow += 1;
    }

    let peakHour = null;
    let peakCount = 0;
    for (const bucket of hourlyBreakdown) {
      if (bucket.count > peakCount) {
        peakCount = bucket.count;
        peakHour = bucket.hour;
      }
    }

    const averagePerHour = totalInWindow / WINDOW_HOURS;

    // Historical average hourly rate: spread the fetched transactions over the
    // span from the oldest fetched record to now. When the account has no
    // activity at all, the velocity score is 0.
    let velocityScore = 0;
    if (totalInWindow > 0 && oldestSeen !== null) {
      const spanHours = Math.max(1, (now - oldestSeen) / HOUR_MS);
      const historicalAveragePerHour = records.length / spanHours;
      const ratio =
        historicalAveragePerHour > 0
          ? averagePerHour / historicalAveragePerHour
          : 0;
      // A ratio of 1 (current rate matches history) maps to 50; higher ratios
      // push the score toward 100, lower ratios toward 0.
      velocityScore = Math.round(Math.max(0, Math.min(100, ratio * 50)));
    }

    return success(res, {
      accountId: id,
      hourlyBreakdown,
      peakHour,
      peakCount,
      averagePerHour,
      velocityScore,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/largest-transactions
 *
 * Returns the top N transactions by total operation value for an account,
 * sorted by value descending.
 *
 * Query params:
 *   - direction (string, default: "both") — "sent", "received", or "both"
 *   - limit (number, default: 10, max: 50) — number of transactions to return
 *
 * Response:
 *   {
 *     success: true,
 *     data: {
 *       accountId,
 *       transactions: [
 *         {
 *           hash,
 *           totalValueXLM,
 *           operationCount,
 *           direction,
 *           timestamp
 *         }
 *       ],
 *       period: { from, to }
 *     }
 *   }
 *
 * Returns 404 if the account does not exist.
 */
router.get("/:id/largest-transactions", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // Validate account exists
    await withHorizonTiming(req, () => server.loadAccount(id));

    // Validate direction parameter
    let direction = (req.query.direction || "both").toLowerCase();
    if (!["sent", "received", "both"].includes(direction)) {
      const err = new Error(`Invalid direction "${req.query.direction}". Must be "sent", "received", or "both".`);
      err.isValidation = true;
      err.field = "direction";
      err.receivedValue = req.query.direction;
      err.expectedFormat = "sent|received|both";
      return next(err);
    }

    // Validate limit parameter
    const rawLimit = req.query.limit || "10";
    const limitNum = parseInt(rawLimit, 10);
    if (!Number.isInteger(limitNum) || limitNum < 1 || limitNum > 50) {
      const err = new Error("Query parameter 'limit': must be an integer between 1 and 50.");
      err.isValidation = true;
      err.field = "limit";
      err.receivedValue = String(rawLimit);
      err.expectedFormat = "1–50";
      return next(err);
    }

    // Fetch payments for the account
    const paymentsResponse = await withHorizonTiming(req, () =>
      server.payments().forAccount(id).limit(200).order("desc").call()
    );
    const payments = paymentsResponse.records || [];

    // Group payments by transaction hash and sum values
    const txMap = new Map();
    for (const payment of payments) {
      if (payment.transaction_successful === false) continue;

      const txHash = payment.transaction_hash;
      const amount = parseFloat(payment.amount || "0");
      const isNative = payment.asset_type === "native";

      // Determine direction
      let paymentDirection = "both";
      if (payment.from === id) paymentDirection = "sent";
      else if (payment.to === id) paymentDirection = "received";

      // Filter by direction
      if (direction === "sent" && paymentDirection !== "sent") continue;
      if (direction === "received" && paymentDirection !== "received") continue;

      if (!txMap.has(txHash)) {
        txMap.set(txHash, {
          hash: txHash,
          totalValueXLM: 0,
          operationCount: 0,
          direction: paymentDirection,
          timestamp: payment.created_at,
        });
      }

      const txRecord = txMap.get(txHash);
      if (isNative) {
        txRecord.totalValueXLM += amount;
      }
      txRecord.operationCount += 1;
    }

    // Sort by total value descending and take top limit
    const sorted = Array.from(txMap.values())
      .sort((a, b) => b.totalValueXLM - a.totalValueXLM)
      .slice(0, limitNum);

    // Convert values to 7-decimal strings
    const transactions = sorted.map((tx) => ({
      ...tx,
      totalValueXLM: toSevenDecimalString(tx.totalValueXLM),
    }));

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    return success(res, {
      accountId: id,
      transactions,
      period: {
        from: thirtyDaysAgo.toISOString(),
        to: now.toISOString(),
      },
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/transaction-count?since=<ISO8601>
 * Counts transactions for an account.
 *
 * Without `since`, paginates through the account's entire transaction history
 * to produce an exact count. With `since`, walks records newest-first and
 * stops as soon as a transaction older than the cutoff is reached, avoiding a
 * full history scan.
 *
 * Response: { count, firstTransactionAt, lastTransactionAt, since }
 *   - count              number of transactions (after the `since` cutoff)
 *   - firstTransactionAt timestamp of the oldest counted transaction
 *   - lastTransactionAt  timestamp of the newest counted transaction
 *   - since              normalized cutoff, or null when not provided
 */
router.get("/:id/transaction-count", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    await withHorizonTiming(req, () => server.loadAccount(id));

    const hasSince = req.query.since !== undefined;
    const sinceDate = hasSince
      ? validateISODate(req.query.since, "since")
      : null;
    const since = sinceDate ? sinceDate.toISOString() : null;

    let count = 0;
    let firstTransactionAt = null;
    let lastTransactionAt = null;

    if (sinceDate) {
      // Walk newest-first and stop at the first record older than the cutoff.
      let cursor;
      let done = false;
      while (!done) {
        let query = server
          .transactions()
          .forAccount(id)
          .limit(200)
          .order("desc");
        if (cursor) query = query.cursor(cursor);

        const page = await query.call();
        const records = page.records || [];
        if (records.length === 0) break;

        for (const tx of records) {
          if (new Date(tx.created_at).getTime() < sinceDate.getTime()) {
            done = true;
            break;
          }
          if (lastTransactionAt === null) {
            lastTransactionAt = toISOTimestamp(tx.created_at);
          }
          firstTransactionAt = toISOTimestamp(tx.created_at);
          count += 1;
        }

        if (records.length < 200) break;
        if (!done) cursor = records[records.length - 1].paging_token;
      }
    } else {
      // No cutoff: paginate through the full history counting every record.
      let cursor;
      let done = false;
      while (!done) {
        let query = server
          .transactions()
          .forAccount(id)
          .limit(200)
          .order("asc");
        if (cursor) query = query.cursor(cursor);

        const page = await query.call();
        const records = page.records || [];
        if (records.length === 0) break;

        if (firstTransactionAt === null) {
          firstTransactionAt = toISOTimestamp(records[0].created_at);
        }
        lastTransactionAt = toISOTimestamp(records[records.length - 1].created_at);
        count += records.length;
        cursor = records[records.length - 1].paging_token;

        if (records.length < 200) done = true;
      }
    }

    return success(res, { count, firstTransactionAt, lastTransactionAt, since });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/inactivity
 */
router.get("/:id/inactivity", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const txResponse = await server
      .transactions()
      .forAccount(id)
      .order("desc")
      .limit(1)
      .call();

    if (!txResponse.records || txResponse.records.length === 0) {
      await requireAccount(id, { fresh: isFresh(req) });
      return success(res, { status: "no_transactions" });
    }

    const lastTx = txResponse.records[0];
    const lastTransactionAt = toISOTimestamp(lastTx.created_at);
    const lastTransactionHash = lastTx.hash;

    const daysSinceLastTransaction = Math.floor(
      (Date.now() - new Date(lastTransactionAt).getTime()) / 86400000,
    );

    let status;
    if (daysSinceLastTransaction < 30) status = "active";
    else if (daysSinceLastTransaction <= 180) status = "idle";
    else status = "dormant";

    return success(res, {
      lastTransactionAt,
      lastTransactionHash,
      daysSinceLastTransaction,
      status,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/can-receive/:assetCode/:assetIssuer
 *
 * Checks whether an account can receive a specific asset (trustline, authorization, capacity).
 * Returns { canReceive, reason } where reason is null when canReceive is true.
 */
router.get(
  "/:id/can-receive/:assetCode/:assetIssuer",
  async (req, res, next) => {
    try {
      const { id, assetCode, assetIssuer } = req.params;
      validateAccountId(id);
      validateAssetCode(assetCode);

      const normalizedAssetCode = assetCode.toUpperCase();

      if (normalizedAssetCode === "XLM") {
        if (assetIssuer.toLowerCase() !== "native") {
          const err = new Error(
            'Invalid asset issuer for XLM. Use "native" as the issuer.',
          );
          err.isValidation = true;
          err.status = 400;
          throw err;
        }
        await withHorizonTiming(req, () => server.loadAccount(id));
        return success(res, { canReceive: true, reason: null });
      }

      validateAccountId(assetIssuer);
      const account = await withHorizonTiming(req, () => server.loadAccount(id));

      const trustline = (account.balances || []).find(
        (b) =>
          isNonNativeAsset(b) &&
          b.asset_code === normalizedAssetCode &&
          b.asset_issuer === assetIssuer,
      );

      if (!trustline) {
        return success(res, { canReceive: false, reason: "no_trustline" });
      }

      if (trustline.is_authorized !== true) {
        return success(res, { canReceive: false, reason: "not_authorized" });
      }

      const currentBalance = parseFloat(trustline.balance || "0");
      const limit = parseFloat(trustline.limit || "0");
      const buyingLiabilities = parseFloat(trustline.buying_liabilities || "0");
      const availableCapacity = Math.max(
        0,
        limit - currentBalance - buyingLiabilities,
      );

      if (availableCapacity <= 0) {
        return success(res, { canReceive: false, reason: "limit_reached" });
      }

      return success(res, { canReceive: true, reason: null });
    } catch (err) {
      handleAccountNotFound(err, next, req.params.id);
    }
  },
);

/** Largest amount a Stellar balance can hold: INT64_MAX stroops. */
const MAX_BALANCE_STROOPS = 9223372036854775807n;
const STROOPS_PER_UNIT = 10_000_000n;

/**
 * Builds one receive-capacity entry. Incoming amounts are bounded by
 * `limit - balance - buyingLiabilities`, because open buy offers reserve
 * room under the limit just like a settled balance does.
 */
function buildCapacityEntry(asset, limitStroops, balanceStroops, buyingStroops) {
  const used = balanceStroops + buyingStroops;
  const remaining = limitStroops > used ? limitStroops - used : 0n;
  // Two-decimal percentage computed in integer basis points to avoid float drift.
  const basisPoints = limitStroops > 0n ? (remaining * 10000n) / limitStroops : 0n;
  return {
    asset,
    limit: stroopsToAmount(limitStroops),
    balance: stroopsToAmount(balanceStroops),
    remaining: stroopsToAmount(remaining),
    remainingPercent: `${basisPoints / 100n}.${(basisPoints % 100n).toString().padStart(2, "0")}`,
  };
}

/**
 * GET /account/:id/receive-capacity
 *
 * Reports how much more of each held asset the account can receive before
 * hitting its trustline limit, so wallets can warn a sender up front.
 *
 * Native XLM has no trustline, so its limit is the protocol ceiling
 * (INT64_MAX stroops). Its entry also carries `spendableBalance` — the
 * balance above the minimum reserve and selling liabilities.
 *
 * Returns:
 *   - 200: { success: true, data: { accountId, capacity: [{ asset, limit, balance, remaining, remainingPercent }] } }
 *   - 400: InvalidAccountId — malformed account address
 *   - 404: AccountNotFound — account does not exist on the network
 */
router.get("/:id/receive-capacity", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const balances = account.balances || [];

    const capacity = [];

    const native = balances.find((b) => isNativeAsset(b));
    if (native) {
      const BASE_RESERVE_STROOPS = 5_000_000n;
      const subentries = BigInt(account.subentry_count || 0);
      const sponsoring = BigInt(account.num_sponsoring || 0);
      const sponsored = BigInt(account.num_sponsored || 0);
      const minimumBalance =
        (2n + subentries + sponsoring - sponsored) * BASE_RESERVE_STROOPS;

      const balance = amountToStroops(native.balance);
      const spendable = balance - minimumBalance - amountToStroops(native.selling_liabilities);

      capacity.push({
        ...buildCapacityEntry(
          normalizeAsset("XLM", null, "native"),
          MAX_BALANCE_STROOPS,
          balance,
          amountToStroops(native.buying_liabilities),
        ),
        spendableBalance: stroopsToAmount(spendable > 0n ? spendable : 0n),
      });
    }

    for (const b of balances) {
      // Pool shares cannot be received via payments, so they are excluded.
      if (isNativeAsset(b) || b.asset_type === "liquidity_pool_shares") continue;
      capacity.push(
        buildCapacityEntry(
          normalizeAsset(b.asset_code, b.asset_issuer, b.asset_type),
          amountToStroops(b.limit),
          amountToStroops(b.balance),
          amountToStroops(b.buying_liabilities),
        ),
      );
    }

    return success(res, { accountId: id, capacity });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

const DAY_MS = 24 * 60 * 60 * 1000;
const VELOCITY_LOOKBACK_DAYS = 30;
/** Minimum completed days of history needed before a baseline is trusted. */
const VELOCITY_MIN_BASELINE_DAYS = 7;
const VELOCITY_STDDEV_THRESHOLD = 2;
const PATH_PAYMENT_TYPES = new Set([
  "path_payment_strict_receive",
  "path_payment_strict_send",
]);

/**
 * Returns the signed change (in stroops) a payment-stream record applied to
 * the account's native XLM balance, or 0n if it did not touch native XLM.
 *
 * @param {Object} op - Horizon payments-endpoint record.
 * @param {string} accountId
 * @returns {bigint}
 */
function nativeBalanceDelta(op, accountId) {
  if (op.type === "create_account") {
    if (op.account === accountId) return amountToStroops(op.starting_balance);
    if (op.funder === accountId) return -amountToStroops(op.starting_balance);
    return 0n;
  }

  if (op.type !== "payment" && !PATH_PAYMENT_TYPES.has(op.type)) return 0n;
  if (op.from === accountId && op.to === accountId) return 0n;

  let delta = 0n;
  if (op.to === accountId && op.asset_type === "native") {
    delta += amountToStroops(op.amount);
  }
  if (op.from === accountId) {
    const sentNative = PATH_PAYMENT_TYPES.has(op.type)
      ? op.source_asset_type === "native"
      : op.asset_type === "native";
    if (sentNative) {
      delta -= amountToStroops(PATH_PAYMENT_TYPES.has(op.type) ? op.source_amount : op.amount);
    }
  }
  return delta;
}

/**
 * GET /account/:id/balance-velocity
 *
 * Measures how fast the account's native XLM balance is moving and flags
 * unusual activity. Payments from the last 30 days are bucketed into
 * 24-hour windows ending now. The most recent bucket's absolute net change
 * is the current rate; the older buckets form the historical baseline.
 *
 * `velocityFlag` is true when the current rate exceeds the baseline mean by
 * more than two standard deviations. Accounts with fewer than seven days of
 * history have no trustworthy baseline and always report `false`.
 *
 * Returns:
 *   - 200: { success: true, data: { accountId, asset, windows: { change24h, change7d, change30d },
 *          currentRate, baseline: { sampleDays, average, standardDeviation, threshold }, velocityFlag } }
 *   - 400: InvalidAccountId — malformed account address
 *   - 404: AccountNotFound — account does not exist on the network
 */
router.get("/:id/balance-velocity", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);
    await withHorizonTiming(req, () => server.loadAccount(id));

    const now = Date.now();
    const windowStart = now - VELOCITY_LOOKBACK_DAYS * DAY_MS;
    const dailyNet = new Array(VELOCITY_LOOKBACK_DAYS).fill(0n);
    let earliestSeen = null;
    let reachedOlderHistory = false;
    let cursor;

    for (; ;) {
      let query = server.payments().forAccount(id).limit(200).order("desc");
      if (cursor) query = query.cursor(cursor);

      const page = await withHorizonTiming(req, () => query.call());
      const records = page.records || [];

      for (const op of records) {
        cursor = op.paging_token;
        const createdAt = new Date(op.created_at).getTime();
        if (Number.isNaN(createdAt)) continue;
        if (createdAt < windowStart) {
          reachedOlderHistory = true;
          break;
        }
        if (earliestSeen === null || createdAt < earliestSeen) earliestSeen = createdAt;
        if (op.transaction_successful === false) continue;

        const dayIndex = Math.min(
          VELOCITY_LOOKBACK_DAYS - 1,
          Math.max(0, Math.floor((now - createdAt) / DAY_MS)),
        );
        dailyNet[dayIndex] += nativeBalanceDelta(op, id);
      }

      if (reachedOlderHistory || records.length < 200) break;
    }

    const sumDays = (days) => dailyNet.slice(0, days).reduce((acc, v) => acc + v, 0n);
    const windows = {
      change24h: stroopsToAmount(sumDays(1)),
      change7d: stroopsToAmount(sumDays(7)),
      change30d: stroopsToAmount(sumDays(VELOCITY_LOOKBACK_DAYS)),
    };

    // Completed days of history available before the current 24h bucket.
    // If Horizon returned anything older than the lookback window, every
    // bucket is real data (zero-activity days included).
    let historyDays = 0;
    if (reachedOlderHistory) {
      historyDays = VELOCITY_LOOKBACK_DAYS - 1;
    } else if (earliestSeen !== null) {
      historyDays = Math.min(
        VELOCITY_LOOKBACK_DAYS - 1,
        Math.floor((now - earliestSeen) / DAY_MS),
      );
    }

    const toUnits = (stroops) => Number(stroops < 0n ? -stroops : stroops) / Number(STROOPS_PER_UNIT);
    const currentRate = toUnits(dailyNet[0]);

    let baseline = {
      sampleDays: historyDays,
      average: null,
      standardDeviation: null,
      threshold: null,
    };
    let velocityFlag = false;

    if (historyDays >= VELOCITY_MIN_BASELINE_DAYS) {
      const samples = dailyNet.slice(1, historyDays + 1).map(toUnits);
      const average = samples.reduce((acc, v) => acc + v, 0) / samples.length;
      const variance =
        samples.reduce((acc, v) => acc + (v - average) ** 2, 0) / samples.length;
      const standardDeviation = Math.sqrt(variance);
      const threshold = average + VELOCITY_STDDEV_THRESHOLD * standardDeviation;

      baseline = {
        sampleDays: samples.length,
        average: average.toFixed(7),
        standardDeviation: standardDeviation.toFixed(7),
        threshold: threshold.toFixed(7),
      };
      velocityFlag = currentRate > threshold;
    }

    return success(res, {
      accountId: id,
      asset: normalizeAsset("XLM", null, "native"),
      windows,
      currentRate: currentRate.toFixed(7),
      baseline,
      velocityFlag,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/volume?days=30
 */
router.get("/:id/volume", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const days = parseInt(req.query.days || "30", 10);
    if (isNaN(days) || days < 1 || days > 90) {
      const err = new Error(
        "Query parameter 'days': must be an integer between 1 and 90.",
      );
      err.isValidation = true;
      err.field = "days";
      err.receivedValue = String(req.query.days);
      err.expectedFormat = "1–90";
      throw err;
    }

    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const volumeMap = {};
    let totalTransactions = 0;
    let cursor;
    let done = false;

    while (!done) {
      let query = server.payments().forAccount(id).limit(200).order("asc");
      if (cursor) query = query.cursor(cursor);

      const page = await query.call();
      const records = page.records || [];
      if (!cursor) await requireAccount(id, { records, fresh: isFresh(req) });

      if (records.length === 0) break;

      for (const op of records) {
        const createdAt = new Date(op.created_at);
        if (createdAt < since) {
          cursor = op.paging_token;
          continue;
        }
        if (!op.transaction_successful) {
          cursor = op.paging_token;
          continue;
        }

        const assetCode = op.asset_code || "XLM";
        const assetIssuer = op.asset_issuer || null;
        const assetKey = assetIssuer
          ? `${assetCode}:${assetIssuer}`
          : assetCode;
        const amount = parseFloat(op.amount || op.starting_balance || "0");

        if (!volumeMap[assetKey]) {
          volumeMap[assetKey] = {
            asset: normalizeAsset(assetCode, assetIssuer, op.asset_type || undefined),
            totalSent: 0,
            totalReceived: 0,
          };
        }

        const isSent =
          (op.type === "payment" && op.from === id) ||
          (op.type === "create_account" && op.funder === id);
        if (isSent) volumeMap[assetKey].totalSent += amount;
        else volumeMap[assetKey].totalReceived += amount;

        totalTransactions++;
        cursor = op.paging_token;
      }

      if (records.length < 200) done = true;
    }

    const volumeByAsset = Object.values(volumeMap).map((v) => ({
      asset: v.asset,
      totalSent: v.totalSent.toFixed(7),
      totalReceived: v.totalReceived.toFixed(7),
    }));

    return success(res, {
      period: { days, from: since.toISOString(), to: new Date().toISOString() },
      totalTransactions,
      volumeByAsset,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/net-flow?days=30
 *
 * Computes inbound and outbound payment volume per asset over the last
 * `days` days (1–90, default 30). `net` = inbound − outbound, so a positive
 * value means the account received more of that asset than it sent.
 */
router.get("/:id/net-flow", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const days = parseInt(req.query.days || "30", 10);
    if (isNaN(days) || days < 1 || days > 90) {
      const err = new Error(
        "Query parameter 'days': must be an integer between 1 and 90.",
      );
      err.isValidation = true;
      err.field = "days";
      err.receivedValue = String(req.query.days);
      err.expectedFormat = "1–90";
      throw err;
    }

    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const flowMap = {};
    let cursor;

    for (; ;) {
      let query = server.payments().forAccount(id).limit(200).order("asc");
      if (cursor) query = query.cursor(cursor);

      const page = await withHorizonTiming(req, () => query.call());
      const records = page.records || [];
      if (!cursor) await requireAccount(id, { records, fresh: isFresh(req) });

      for (const op of records) {
        cursor = op.paging_token;
        if (new Date(op.created_at) < since) continue;
        if (op.transaction_successful === false) continue;

        let isOutbound;
        if (op.type === "create_account") {
          isOutbound = op.funder === id;
        } else if (op.from === id || op.to === id) {
          isOutbound = op.from === id;
        } else {
          continue;
        }
        // Self-payments do not move value in or out.
        if (op.from === id && op.to === id) continue;

        const assetCode = op.asset_code || "XLM";
        const assetIssuer = op.asset_issuer || null;
        const assetKey = assetIssuer ? `${assetCode}:${assetIssuer}` : assetCode;
        const amount = parseFloat(op.amount || op.starting_balance || "0");

        if (!flowMap[assetKey]) {
          flowMap[assetKey] = {
            asset: normalizeAsset(assetCode, assetIssuer, op.asset_type || undefined),
            inbound: 0,
            outbound: 0,
          };
        }
        if (isOutbound) flowMap[assetKey].outbound += amount;
        else flowMap[assetKey].inbound += amount;
      }

      if (records.length < 200) break;
    }

    const flows = Object.values(flowMap).map((f) => ({
      asset: f.asset,
      inbound: f.inbound.toFixed(7),
      outbound: f.outbound.toFixed(7),
      net: (f.inbound - f.outbound).toFixed(7),
    }));

    return success(res, {
      accountId: id,
      period: { days, from: since.toISOString(), to: new Date().toISOString() },
      flows,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/payment-summary
 *
 * Returns a summary of an account's payment activity, including:
 *   - totalSent:       Number of payments sent
 *   - totalReceived:   Number of payments received
 *   - volumeSent:      Total volume sent (7-decimal string)
 *   - volumeReceived:  Total volume received (7-decimal string)
 *   - topCounterparty: Most frequent counterparty (public key or null)
 *   - topAsset:        Most used asset object { code, issuer, type } or null
 *
 * Paginates through the entire payment history via the Horizon payments
 * endpoint. Returns zeroed values for accounts with no payment history
 * rather than a 404.
 *
 * @example
 *   GET /account/GABC.../payment-summary
 */
router.get("/:id/payment-summary", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // Ensure account exists (404 for non-existent accounts)
    await withHorizonTiming(req, () => server.loadAccount(id));

    let totalSent = 0;
    let totalReceived = 0;
    let volumeSent = 0;
    let volumeReceived = 0;
    const counterpartyCounts = {};
    const assetCounts = {};

    let cursor;
    let done = false;

    while (!done) {
      let query = server.payments().forAccount(id).limit(200).order("asc");
      if (cursor) query = query.cursor(cursor);

      const page = await query.call();
      const records = page.records || [];

      if (records.length === 0) break;

      for (const op of records) {
        if (op.type !== "payment" && op.type !== "create_account") continue;

        const isSent =
          (op.type === "payment" && op.from === id) ||
          (op.type === "create_account" && op.funder === id);

        const counterparty = isSent
          ? op.type === "payment"
            ? op.to
            : op.account
          : op.type === "payment"
            ? op.from
            : op.funder;

        const amount = parseFloat(op.amount || op.starting_balance || "0");

        if (isSent) {
          totalSent++;
          volumeSent += amount;
        } else {
          totalReceived++;
          volumeReceived += amount;
        }

        // Track counterparty frequency
        if (counterparty) {
          counterpartyCounts[counterparty] = (counterpartyCounts[counterparty] || 0) + 1;
        }

        // Track asset frequency
        const assetCode = op.asset_code || "XLM";
        const assetIssuer = op.asset_issuer || null;
        const assetType = op.asset_type || (assetCode === "XLM" ? "native" : null);
        const assetKey = assetIssuer ? `${assetCode}:${assetIssuer}` : assetCode;
        if (!assetCounts[assetKey]) {
          assetCounts[assetKey] = {
            count: 0,
            asset: normalizeAsset(assetCode, assetIssuer, assetType),
          };
        }
        assetCounts[assetKey].count++;

        cursor = op.paging_token;
      }

      if (records.length < 200) done = true;
    }

    // Find top counterparty
    let topCounterparty = null;
    let maxCounterpartyCount = 0;
    for (const [key, count] of Object.entries(counterpartyCounts)) {
      if (count > maxCounterpartyCount) {
        maxCounterpartyCount = count;
        topCounterparty = key;
      }
    }

    // Find top asset
    let topAsset = null;
    let maxAssetCount = 0;
    for (const entry of Object.values(assetCounts)) {
      if (entry.count > maxAssetCount) {
        maxAssetCount = entry.count;
        topAsset = entry.asset;
      }
    }

    return success(res, {
      totalSent,
      totalReceived,
      volumeSent: volumeSent.toFixed(7),
      volumeReceived: volumeReceived.toFixed(7),
      topCounterparty,
      topAsset,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/asset-received-summary
 *
 * Aggregates lifetime inbound payment volume by asset, including the number
 * of distinct senders and the first/last received timestamps.
 */
router.get("/:id/asset-received-summary", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);
    await withHorizonTiming(req, () => server.loadAccount(id));

    const receivedByAsset = new Map();
    let cursor;

    for (; ;) {
      let query = server.payments().forAccount(id).limit(200).order("asc");
      if (cursor) query = query.cursor(cursor);

      const page = await withHorizonTiming(req, () => query.call());
      const records = page.records || [];
      if (records.length === 0) break;

      for (const op of records) {
        cursor = op.paging_token;
        if (op.transaction_successful === false) continue;

        const isCreateAccount = op.type === "create_account";
        const isPayment = [
          "payment",
          "path_payment_strict_receive",
          "path_payment_strict_send",
        ].includes(op.type);
        if (!isCreateAccount && !isPayment) continue;

        const sender = isCreateAccount ? op.funder : op.from;
        const recipient = isCreateAccount ? op.account : op.to;
        if (recipient !== id || !sender || sender === id) continue;

        const amount = Number(op.amount || op.starting_balance || 0);
        if (!Number.isFinite(amount) || amount <= 0) continue;

        const assetCode = isCreateAccount ? "XLM" : op.asset_code || "XLM";
        const assetIssuer = isCreateAccount ? null : op.asset_issuer || null;
        const assetType = isCreateAccount
          ? "native"
          : op.asset_type || (assetCode === "XLM" ? "native" : null);
        const assetKey = assetIssuer ? `${assetCode}:${assetIssuer}` : assetCode;
        const timestamp = new Date(op.created_at);
        if (Number.isNaN(timestamp.getTime())) continue;

        let summary = receivedByAsset.get(assetKey);
        if (!summary) {
          summary = {
            asset: normalizeAsset(assetCode, assetIssuer, assetType),
            totalReceived: 0,
            senders: new Set(),
            firstReceivedAt: timestamp,
            lastReceivedAt: timestamp,
          };
          receivedByAsset.set(assetKey, summary);
        }

        summary.totalReceived += amount;
        summary.senders.add(sender);
        if (timestamp < summary.firstReceivedAt) summary.firstReceivedAt = timestamp;
        if (timestamp > summary.lastReceivedAt) summary.lastReceivedAt = timestamp;
      }

      if (records.length < 200) break;
    }

    const summary = Array.from(receivedByAsset.values())
      .filter((entry) => entry.totalReceived > 0)
      .map((entry) => ({
        asset: entry.asset,
        totalReceived: entry.totalReceived.toFixed(7),
        senderCount: entry.senders.size,
        firstReceivedAt: entry.firstReceivedAt.toISOString(),
        lastReceivedAt: entry.lastReceivedAt.toISOString(),
      }))
      .sort((a, b) => Number(b.totalReceived) - Number(a.totalReceived));

    return success(res, { accountId: id, summary });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/asset-sent-summary
 *
 * Aggregates lifetime outbound payment volume by asset, including the number
 * of distinct recipients and the first/last sent timestamps. Results are
 * cached with X-Cache headers and ?fresh=true bypass.
 *
 * Query params:
 *   - fresh (boolean, default: false) — bypass cache when "true"
 *
 * Response headers:
 *   - X-Cache: HIT  — served from cache
 *   - X-Cache: MISS — fetched live from Horizon and cached
 */
router.get("/:id/asset-sent-summary", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const cacheKey = `asset-sent-summary:${id}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    await withHorizonTiming(req, () => server.loadAccount(id));

    const sentByAsset = new Map();
    let cursor;

    for (; ;) {
      let query = server.payments().forAccount(id).limit(200).order("asc");
      if (cursor) query = query.cursor(cursor);

      const page = await withHorizonTiming(req, () => query.call());
      const records = page.records || [];
      if (records.length === 0) break;

      for (const op of records) {
        cursor = op.paging_token;
        if (op.transaction_successful === false) continue;

        const isCreateAccount = op.type === "create_account";
        const isPayment = [
          "payment",
          "path_payment_strict_receive",
          "path_payment_strict_send",
        ].includes(op.type);
        if (!isCreateAccount && !isPayment) continue;

        const sender = isCreateAccount ? op.funder : op.from;
        const recipient = isCreateAccount ? op.account : op.to;
        if (sender !== id || !recipient || recipient === id) continue;

        const amount = Number(op.amount || op.starting_balance || 0);
        if (!Number.isFinite(amount) || amount <= 0) continue;

        const assetCode = isCreateAccount ? "XLM" : op.asset_code || "XLM";
        const assetIssuer = isCreateAccount ? null : op.asset_issuer || null;
        const assetType = isCreateAccount
          ? "native"
          : op.asset_type || (assetCode === "XLM" ? "native" : null);
        const assetKey = assetIssuer ? `${assetCode}:${assetIssuer}` : assetCode;
        const timestamp = new Date(op.created_at);
        if (Number.isNaN(timestamp.getTime())) continue;

        let summary = sentByAsset.get(assetKey);
        if (!summary) {
          summary = {
            asset: normalizeAsset(assetCode, assetIssuer, assetType),
            totalSent: 0,
            recipients: new Set(),
            firstSentAt: timestamp,
            lastSentAt: timestamp,
          };
          sentByAsset.set(assetKey, summary);
        }

        summary.totalSent += amount;
        summary.recipients.add(recipient);
        if (timestamp < summary.firstSentAt) summary.firstSentAt = timestamp;
        if (timestamp > summary.lastSentAt) summary.lastSentAt = timestamp;
      }

      if (records.length < 200) break;
    }

    const summary = Array.from(sentByAsset.values())
      .filter((entry) => entry.totalSent > 0)
      .map((entry) => ({
        asset: entry.asset,
        totalSent: entry.totalSent.toFixed(7),
        recipientCount: entry.recipients.size,
        firstSentAt: entry.firstSentAt.toISOString(),
        lastSentAt: entry.lastSentAt.toISOString(),
      }))
      .sort((a, b) => Number(b.totalSent) - Number(a.totalSent));

    res.set("X-Cache", "MISS");
    const response = { accountId: id, summary };
    cacheService.set(cacheKey, response, cacheTTL.CACHE_TTL_ACCOUNT);
    return success(res, response);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/summary
 *
 * Returns a compact, aggregated account summary suitable for dashboards
 * and quick views. Combines four parallel Horizon calls into a single
 * response:
 *
 *   - accountInfo   — from server.loadAccount (id, sequence, flags, thresholds)
 *   - balances      — XLM and non-native asset balances
 *   - recentTransactions — up to 10 most recent transactions (newest first)
 *   - openOffers    — up to 20 open DEX offers
 *   - claimableBalances — claimable balances where the account is a claimant
 *
 * Query params:
 *   - fresh (boolean, default: false) — bypasses the cache when set to "true"
 *
 * Response headers:
 *   - X-Cache: HIT  — served from cache
 *   - X-Cache: MISS — fetched live from Horizon and cached
 *
 * Returns:
 *   - 200: { success: true, data: { accountInfo, balances, recentTransactions, openOffers, claimableBalances } }
 *   - 400: InvalidAccountId — malformed account address
 *   - 404: AccountNotFound — account does not exist on the network
 */
router.get("/:id/summary", accountSummaryRateLimiter, async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const cacheKey = `account-summary:${id}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // Fetch all four data sources in parallel for minimum latency.
    // loadAccount must succeed first; if it throws 404 we short-circuit.
    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const [txResponse, offersResponse, claimableResponse] = await Promise.all([
      server
        .transactions()
        .forAccount(id)
        .limit(10)
        .order("desc")
        .call()
        .catch(() => ({ records: [] })),
      server
        .offers()
        .forAccount(id)
        .limit(20)
        .order("desc")
        .call()
        .catch(() => ({ records: [] })),
      server
        .claimableBalances()
        .claimant(id)
        .limit(20)
        .order("desc")
        .call()
        .catch(() => ({ records: [] })),
    ]);

    // ── accountInfo ────────────────────────────────────────────────────────
    const rawFlags = account.flags || {};
    const accountInfo = {
      accountId: account.id,
      sequence: account.sequence,
      subentryCount: account.subentry_count || 0,
      homeDomain: account.home_domain || null,
      lastModifiedLedger: account.last_modified_ledger,
      thresholds: {
        lowThreshold: account.thresholds?.low_threshold ?? 0,
        medThreshold: account.thresholds?.med_threshold ?? 0,
        highThreshold: account.thresholds?.high_threshold ?? 0,
      },
      flags: {
        authRequired: rawFlags.auth_required === true,
        authRevocable: rawFlags.auth_revocable === true,
        authImmutable: rawFlags.auth_immutable === true,
        clawbackEnabled: rawFlags.auth_clawback_enabled === true,
      },
    };

    // ── balances ───────────────────────────────────────────────────────────
    const { xlm, assets } = formatAccountBalances(account);
    const balances = { xlm, assets };

    // ── recentTransactions ─────────────────────────────────────────────────
    const recentTransactions = (txResponse.records || []).map((tx) => ({
      hash: tx.hash,
      ledger: tx.ledger_attr ?? tx.ledger,
      createdAt: toISOTimestamp(tx.created_at),
      operationCount: tx.operation_count,
      successful: tx.successful,
      memoType: tx.memo_type || null,
      memo: tx.memo || null,
    }));

    // ── openOffers ─────────────────────────────────────────────────────────
    const openOffers = (offersResponse.records || []).map((offer) => {
      let priceDecimal;
      if (offer.price_r && offer.price_r.d && Number(offer.price_r.d) !== 0) {
        priceDecimal = (Number(offer.price_r.n) / Number(offer.price_r.d)).toFixed(7);
      } else {
        priceDecimal = parseFloat(offer.price || "0").toFixed(7);
      }
      return {
        offerId: offer.id,
        selling: {
          asset: normalizeAsset(
            offer.selling_asset_code,
            offer.selling_asset_issuer,
            offer.selling_asset_type,
          ),
          amount: parseFloat(offer.amount || "0").toFixed(7),
        },
        buying: {
          asset: normalizeAsset(
            offer.buying_asset_code,
            offer.buying_asset_issuer,
            offer.buying_asset_type,
          ),
        },
        price: priceDecimal,
        lastModifiedLedger: offer.last_modified_ledger,
      };
    });

    // ── claimableBalances ──────────────────────────────────────────────────
    const claimableBalances = (claimableResponse.records || []).map(
      normalizeClaimableBalance,
    );

    const data = {
      accountInfo,
      balances,
      recentTransactions,
      openOffers,
      claimableBalances,
    };

    cacheService.set(cacheKey, data, cacheTTL.accountSummary || 15);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/offer-history
 */
router.get("/:id/offer-history", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const { limit, order, cursor } = parsePaginationParams(req.query);

    let query = server.operations().forAccount(id).limit(limit).order(order);
    if (cursor) query = query.cursor(cursor);

    const opResponse = await query.call();
    const records = opResponse.records || [];
    await requireAccount(id, { records: records, fresh: isFresh(req) });

    const offerOps = records
      .filter((op) =>
        [
          "manage_sell_offer",
          "manage_buy_offer",
          "create_passive_sell_offer",
        ].includes(op.type),
      )
      .map((op) => {
        let offerType = "updated";
        if (op.type === "create_passive_sell_offer") offerType = "created";
        else if (parseFloat(op.amount) === 0) offerType = "deleted";
        else offerType = op.offer_id === "0" ? "created" : "updated";

        return {
          offerId: op.offer_id,
          type: offerType,
          sellingAsset: normalizeAsset(
            op.selling_asset_code,
            op.selling_asset_issuer,
            op.selling_asset_type,
          ),
          buyingAsset: normalizeAsset(
            op.buying_asset_code,
            op.buying_asset_issuer,
            op.buying_asset_type,
          ),
          amount: op.amount,
          price: op.price,
          timestamp: toISOTimestamp(op.created_at),
          transactionHash: op.transaction_hash,
        };
      });

    const nextCursor =
      records.length > 0 ? records[records.length - 1].paging_token : null;

    return success(res, {
      items: offerOps,
      total: offerOps.length,
      limit,
      cursor: nextCursor,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/pool-positions
 */
router.get("/:id/pool-positions", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const cacheKey = `pool-positions:${id}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const poolShareTrustlines = (account.balances || []).filter(
      (balance) => balance.asset_type === "liquidity_pool_shares",
    );

    if (poolShareTrustlines.length === 0) {
      const data = {
        items: [],
        total: 0,
        limit: null,
        cursor: null,
      };
      cacheService.set(cacheKey, data, cacheTTL.poolPositions);
      res.set("X-Cache", "MISS");
      return success(res, data);
    }

    const poolDetailsPromises = poolShareTrustlines.map((trustline) =>
      server
        .liquidityPools()
        .liquidityPoolId(trustline.liquidity_pool_id)
        .call()
        .catch((err) => {
          if (err && err.response && err.response.status === 404) return null;
          throw err;
        }),
    );

    const poolDetails = await Promise.all(poolDetailsPromises);

    const positions = [];

    for (let i = 0; i < poolShareTrustlines.length; i++) {
      const trustline = poolShareTrustlines[i];
      const pool = poolDetails[i];
      if (!pool) continue;

      const accountShares = parseFloat(trustline.balance);
      const totalShares = parseFloat(pool.total_shares);

      const sharePercent =
        totalShares > 0 ? (accountShares / totalShares) * 100 : 0;

      const reserveA = pool.reserves[0];
      const reserveB = pool.reserves[1];

      const equivalentReserveA =
        (parseFloat(reserveA.amount) * accountShares) / totalShares;
      const equivalentReserveB =
        (parseFloat(reserveB.amount) * accountShares) / totalShares;

      positions.push({
        poolId: pool.id,
        shares: toSevenDecimalString(accountShares),
        sharePercent: toSevenDecimalString(sharePercent),
        totalPoolShares: toSevenDecimalString(totalShares),
        reserveA: {
          asset: normalizeAssetFromString(reserveA.asset),
          totalAmount: parseFloat(reserveA.amount).toFixed(7),
          equivalentAmount: equivalentReserveA.toFixed(7),
        },
        reserveB: {
          asset: normalizeAssetFromString(reserveB.asset),
          totalAmount: parseFloat(reserveB.amount).toFixed(7),
          equivalentAmount: equivalentReserveB.toFixed(7),
        },
        feeBp: pool.fee_bp || 30,
        totalTrustlines: pool.total_trustlines,
        lastModifiedLedger: pool.last_modified_ledger,
      });
    }

    const data = {
      items: positions,
      total: positions.length,
      limit: null,
      cursor: null,
    };

    cacheService.set(cacheKey, data, cacheTTL.poolPositions);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/liquidity-contribution
 *
 * Aggregates the account's liquidity pool positions into a comprehensive LP summary:
 * total deposited value, current value, fees earned, and impermanent loss estimate.
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       accountId:              <string>,
 *       totalPositions:         <number>,  // number of pools the account is in
 *       totalDepositedXLM:      <string>,  // seven-decimal string
 *       currentValueXLM:        <string>,  // seven-decimal string
 *       estimatedFeesEarnedXLM: <string>,  // seven-decimal string
 *       impermanentLossPercent: <string>,  // seven-decimal string (-100 to 0)
 *       positions:              [{ poolId, depositedValue, currentValue, feesEarned }]
 *     }
 *   }
 *
 * Each position has:
 *   - poolId: <string>
 *   - depositedValue: <string> (seven-decimal XLM)
 *   - currentValue: <string> (seven-decimal XLM)
 *   - feesEarned: <string> (seven-decimal XLM)
 *
 * Cached per account for `cacheTTL.liquidityContribution` seconds.
 * Pass ?fresh=true to bypass the cache.
 * Returns 404 if the account does not exist.
 */
router.get("/:id/liquidity-contribution", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const cacheKey = `liquidity-contribution:${id}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const poolShareTrustlines = (account.balances || []).filter(
      (balance) => balance.asset_type === "liquidity_pool_shares",
    );

    const poolDetails = await Promise.all(
      poolShareTrustlines.map((trustline) =>
        server
          .liquidityPools()
          .liquidityPoolId(trustline.liquidity_pool_id)
          .call()
          .catch((err) => {
            if (err && err.response && err.response.status === 404) return null;
            throw err;
          }),
      ),
    );

    // Calculate position summaries
    const positions = [];
    let totalDepositedStroops = 0;
    let totalCurrentValueStroops = 0;
    let totalFeesEarnedStroops = 0;

    poolShareTrustlines.forEach((trustline, i) => {
      const pool = poolDetails[i];
      if (!pool) return;

      const accountShares = parseFloat(trustline.balance);
      const totalShares = parseFloat(pool.total_shares);
      const ratio = totalShares > 0 ? accountShares / totalShares : 0;

      // For now, assume deposited value equals current value (no price data available)
      // In a production implementation, you would fetch real-time prices for the reserves
      const reserves = (pool.reserves || []).map((reserve) => {
        // Assume 1 XLM = 1 XLM for other assets as placeholder
        // In reality, you'd normalize to XLM using current prices
        return parseFloat(reserve.amount) * ratio;
      });

      const positionCurrentValue = reserves.reduce((sum, amount) => sum + amount, 0);
      const positionDepositedValue = positionCurrentValue; // Placeholder: assume no impermanent loss for now
      const positionFeesEarned = 0; // Would require transaction history analysis

      positions.push({
        poolId: pool.id,
        depositedValue: toSevenDecimalString(positionDepositedValue),
        currentValue: toSevenDecimalString(positionCurrentValue),
        feesEarned: toSevenDecimalString(positionFeesEarned),
      });

      totalDepositedStroops += positionDepositedValue * 10_000_000;
      totalCurrentValueStroops += positionCurrentValue * 10_000_000;
      totalFeesEarnedStroops += positionFeesEarned * 10_000_000;
    });

    // Calculate impermanent loss percentage
    const totalDepositedXLM = parseStellarAmount(Math.round(totalDepositedStroops));
    const totalCurrentValueXLM = parseStellarAmount(Math.round(totalCurrentValueStroops));
    const impermanentLossPercent =
      parseFloat(totalDepositedXLM) > 0
        ? ((parseFloat(totalCurrentValueXLM) - parseFloat(totalDepositedXLM)) / parseFloat(totalDepositedXLM) * 100)
        : 0;

    const data = {
      accountId: id,
      totalPositions: positions.length,
      totalDepositedXLM: toSevenDecimalString(parseFloat(totalDepositedXLM)),
      currentValueXLM: toSevenDecimalString(parseFloat(totalCurrentValueXLM)),
      estimatedFeesEarnedXLM: parseStellarAmount(Math.round(totalFeesEarnedStroops)),
      impermanentLossPercent: toSevenDecimalString(impermanentLossPercent),
      positions,
    };

    cacheService.set(cacheKey, data, cacheTTL.liquidityContribution);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/token-holdings
 *
 * Returns the account's non-native asset balances (token holdings) with
 * issuer metadata resolved from stellar.toml where available.  This is the
 * asset-only view that a portfolio tracker needs — native XLM is excluded.
 *
 * Each entry includes:
 *   asset        — { code, issuer, type }
 *   balance      — seven-decimal string
 *   limit        — trustline limit (seven-decimal string)
 *   isAuthorized — boolean | null
 *   toml         — resolved TOML metadata (name, desc, image) or null
 *
 * Cached for CACHE_TTL_ASSET_MS (default 30 s). ?fresh=true bypasses cache.
 * Returns 404 when the account does not exist.
 */
router.get("/:id/token-holdings", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const cacheKey = `token-holdings:${id}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const formatted = formatAccountBalances(account);

    const holdings = await Promise.all(
      (formatted.assets || []).map(async (a) => {
        let toml = null;
        try {
          if (a.asset.issuer) {
            const result = await fetchStellarTomlResult(a.asset.issuer);
            if (result && result.parsed) {
              const t = normaliseStellarToml(result.parsed);
              toml = {
                name: t?.name || null,
                desc: t?.desc || null,
                image: t?.image || null,
              };
            }
          }
        } catch (_) {
          // TOML resolution is best-effort.
        }
        return {
          asset: {
            code: a.asset.code,
            issuer: a.asset.issuer,
            type: a.asset.type,
          },
          balance: a.balance,
          limit: a.limit,
          isAuthorized: a.isAuthorized,
          toml,
        };
      }),
    );

    const data = { accountId: id, holdings, count: holdings.length };
    cacheService.set(cacheKey, data, cacheTTL.asset);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * Extracts the ledger sequence encoded in a Horizon operation ID.
 * Horizon operation IDs are TOIDs: the ledger sequence occupies the high 32 bits.
 *
 * @param {string} operationId
 * @returns {number|null}
 */
function ledgerFromOperationId(operationId) {
  try {
    return Number(BigInt(operationId) >> 32n);
  } catch (_) {
    return null;
  }
}

/**
 * GET /account/:id/pending-effects
 *
 * Returns operations the account has submitted that have not yet produced
 * confirmed effects. Effects are emitted in ledger order, so any successful
 * operation newer than the account's most recent effect is still pending.
 *
 * Response shape:
 *   {
 *     accountId: string,
 *     pendingEffects: [{ operationId, operationType, transactionHash, estimatedLedger, submittedAt }],
 *     count: number
 *   }
 *
 * Never cached — pending state changes every few seconds. The response is sent
 * with `Cache-Control: no-store` and is not stored in the cache service.
 */
router.get("/:id/pending-effects", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    res.set("Cache-Control", "no-store");

    await withHorizonTiming(req, () => server.loadAccount(id));

    const [latestLedgerPage, operationsPage, effectsPage] = await withHorizonTiming(
      req,
      () =>
        Promise.all([
          server.ledgers().order("desc").limit(1).call(),
          server.operations().forAccount(id).order("desc").limit(50).call(),
          server.effects().forAccount(id).order("desc").limit(1).call(),
        ]),
    );

    const latestLedger = (latestLedgerPage.records || [])[0];
    const nextLedger = latestLedger ? Number(latestLedger.sequence) + 1 : null;

    // Effect paging tokens are "<operationId>-<index>".
    const latestEffect = (effectsPage.records || [])[0];
    let latestEffectOpId = null;
    if (latestEffect && latestEffect.paging_token) {
      try {
        latestEffectOpId = BigInt(String(latestEffect.paging_token).split("-")[0]);
      } catch (_) {
        latestEffectOpId = null;
      }
    }

    const pendingEffects = [];
    for (const op of operationsPage.records || []) {
      // Failed operations never produce effects, so they are not pending.
      if (op.transaction_successful === false) continue;

      let opId;
      try {
        opId = BigInt(op.id);
      } catch (_) {
        continue;
      }
      if (latestEffectOpId !== null && opId <= latestEffectOpId) break;

      pendingEffects.push({
        operationId: op.id,
        operationType: op.type,
        transactionHash: op.transaction_hash || null,
        estimatedLedger: ledgerFromOperationId(op.id) || nextLedger,
        submittedAt: op.created_at ? toISOTimestamp(op.created_at) : null,
      });
    }

    return success(res, {
      accountId: id,
      pendingEffects,
      count: pendingEffects.length,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

const HISTORICAL_BALANCE_RESOLUTIONS = { "7d": 7, "30d": 30 };
const HISTORICAL_BALANCE_SNAPSHOTS = 12;
const HISTORICAL_BALANCE_MAX_PAGES = 10;

/**
 * Parses the ?asset= query param for /historical-balances.
 * Accepts "native", "XLM" or "CODE:ISSUER". Defaults to native XLM.
 *
 * @param {string|undefined} raw
 * @returns {{ code: string, issuer: string|null, type: string }}
 */
function parseHistoricalBalanceAsset(raw) {
  if (raw === undefined || raw === "") {
    return { code: "XLM", issuer: null, type: "native" };
  }
  const value = String(raw);
  if (value.toLowerCase() === "native" || value.toUpperCase() === "XLM") {
    return { code: "XLM", issuer: null, type: "native" };
  }
  const parts = value.split(":");
  if (parts.length !== 2) {
    const err = new Error(
      "Query parameter 'asset': must be 'native' or in the format CODE:ISSUER.",
    );
    err.isValidation = true;
    err.status = 400;
    err.field = "asset";
    err.receivedValue = value;
    err.expectedFormat = "CODE:ISSUER";
    throw err;
  }
  const [code, issuer] = parts;
  if (code.toUpperCase() === "XLM" && issuer.toLowerCase() === "native") {
    return { code: "XLM", issuer: null, type: "native" };
  }
  validateAssetCode(code);
  validateAccountId(issuer);
  return normalizeAsset(code.toUpperCase(), issuer);
}

function sameAsset(a, b) {
  if (a.type === "native" || b.type === "native") {
    return a.type === "native" && b.type === "native";
  }
  return a.code === b.code && a.issuer === b.issuer;
}

/**
 * Pages through a Horizon collection (newest first) until records older than
 * `since` are reached, or HISTORICAL_BALANCE_MAX_PAGES pages have been read.
 */
async function fetchRecordsSince(buildQuery, since, timeField) {
  const records = [];
  let cursor;
  for (let page = 0; page < HISTORICAL_BALANCE_MAX_PAGES; page++) {
    let query = buildQuery().limit(200).order("desc");
    if (cursor) query = query.cursor(cursor);
    const response = await query.call();
    const pageRecords = response.records || [];
    let reachedEnd = false;
    for (const record of pageRecords) {
      cursor = record.paging_token;
      if (new Date(record[timeField]) < since) {
        reachedEnd = true;
        break;
      }
      records.push(record);
    }
    if (reachedEnd || pageRecords.length < 200) break;
  }
  return records;
}

/**
 * Returns the signed balance change (in asset units) a payment-type
 * operation applied to `accountId` for `asset`.
 */
function paymentDelta(op, accountId, asset) {
  if (op.transaction_successful === false) return 0;

  if (op.type === "create_account") {
    if (asset.type !== "native") return 0;
    const amount = parseFloat(op.starting_balance || "0");
    if (op.account === accountId) return amount;
    if (op.funder === accountId) return -amount;
    return 0;
  }

  if (
    op.type !== "payment" &&
    op.type !== "path_payment_strict_send" &&
    op.type !== "path_payment_strict_receive"
  ) {
    return 0;
  }

  let delta = 0;
  const destAsset = normalizeAsset(op.asset_code, op.asset_issuer, op.asset_type);
  if (op.to === accountId && sameAsset(destAsset, asset)) {
    delta += parseFloat(op.amount || "0");
  }
  if (op.from === accountId) {
    const isPath = op.type !== "payment";
    const sentAsset = isPath
      ? normalizeAsset(op.source_asset_code, op.source_asset_issuer, op.source_asset_type)
      : destAsset;
    if (sameAsset(sentAsset, asset)) {
      delta -= parseFloat((isPath ? op.source_amount : op.amount) || "0");
    }
  }
  return delta;
}

/**
 * Returns the signed balance change (in asset units) a trade applied to
 * `accountId` for `asset`.
 */
function tradeDelta(trade, accountId, asset) {
  if (trade.base_account !== accountId && trade.counter_account !== accountId) {
    return 0;
  }
  const mapped = mapAccountTrade(trade, accountId);
  let delta = 0;
  if (sameAsset(mapped.buying, asset)) delta += parseFloat(mapped.boughtAmount);
  if (sameAsset(mapped.selling, asset)) delta -= parseFloat(mapped.soldAmount);
  return delta;
}

/**
 * GET /account/:id/historical-balances
 *
 * Reconstructs balance snapshots at regular intervals by starting from the
 * account's current balance and replaying its payment and trade history
 * backwards in time.
 *
 * Query params:
 *   - asset      ("native" | "CODE:ISSUER", default: native XLM)
 *   - resolution ("7d" | "30d", default: "7d") — interval between snapshots
 *
 * Response shape:
 *   {
 *     accountId: string,
 *     asset: { code, issuer, type },
 *     resolution: "7d" | "30d",
 *     snapshots: [{ timestamp: string, balance: string }]  // oldest first
 *   }
 *
 * Snapshots are approximations: transaction fees and balance changes from
 * operations other than payments and trades (e.g. claimable balances, pool
 * deposits) are not replayed.
 */
router.get("/:id/historical-balances", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const resolution = req.query.resolution === undefined
      ? "7d"
      : String(req.query.resolution);
    if (!Object.prototype.hasOwnProperty.call(HISTORICAL_BALANCE_RESOLUTIONS, resolution)) {
      const err = new Error(
        "Query parameter 'resolution': must be one of 7d, 30d.",
      );
      err.isValidation = true;
      err.status = 400;
      err.field = "resolution";
      err.receivedValue = resolution;
      err.expectedFormat = "7d | 30d";
      throw err;
    }

    const asset = parseHistoricalBalanceAsset(req.query.asset);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const holding = (account.balances || []).find((b) =>
      asset.type === "native"
        ? isNativeAsset(b)
        : b.asset_code === asset.code && b.asset_issuer === asset.issuer,
    );
    const currentBalance = holding ? parseFloat(holding.balance) : 0;

    const intervalMs = HISTORICAL_BALANCE_RESOLUTIONS[resolution] * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const since = new Date(now - intervalMs * (HISTORICAL_BALANCE_SNAPSHOTS - 1));

    const [payments, trades] = await withHorizonTiming(req, () =>
      Promise.all([
        fetchRecordsSince(() => server.payments().forAccount(id), since, "created_at"),
        fetchRecordsSince(() => server.trades().forAccount(id), since, "ledger_close_time"),
      ]),
    );

    const changes = [
      ...payments.map((op) => ({
        time: new Date(op.created_at).getTime(),
        delta: paymentDelta(op, id, asset),
      })),
      ...trades.map((trade) => ({
        time: new Date(trade.ledger_close_time).getTime(),
        delta: tradeDelta(trade, id, asset),
      })),
    ]
      .filter((c) => c.delta !== 0 && Number.isFinite(c.time))
      .sort((a, b) => b.time - a.time);

    // Walk backwards from now, undoing every change newer than each snapshot.
    const snapshots = [];
    let balance = currentBalance;
    let idx = 0;
    for (let i = 0; i < HISTORICAL_BALANCE_SNAPSHOTS; i++) {
      const timestamp = now - intervalMs * i;
      while (idx < changes.length && changes[idx].time > timestamp) {
        balance -= changes[idx].delta;
        idx++;
      }
      snapshots.push({
        timestamp: new Date(timestamp).toISOString(),
        balance: toSevenDecimalString(Math.max(balance, 0)),
      });
    }
    snapshots.reverse();

    return success(res, {
      accountId: id,
      asset,
      resolution,
      snapshots,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * POST /account/:id/multisig-plan
 */
// GET /account/:id/transaction-stats
// Summarises recent transactions for the account (success/failure counts and basic per-asset volume).
router.get("/:id/transaction-stats", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const limitRaw = req.query.limit;
    const limit = limitRaw === undefined ? 20 : validateLimit(limitRaw);

    const txResponse = await server
      .transactions()
      .forAccount(id)
      .limit(limit)
      .order("desc")
      .includeFailed(true)
      .call();

    const records = txResponse.records || [];
    await requireAccount(id, { records: records, fresh: isFresh(req) });

    const perAsset = new Map();

    for (const tx of records) {
      const successful = tx.successful === true;

      for (const op of tx.operations || []) {
        // Horizon transaction record does not always include operations.
        // We fall back to payments-based approximation only if operation data exists.
        if (!op) continue;
      }

      // Use Horizon-fee charged as a lightweight signal; for volume we do best-effort using tx.memo-less fields.
      // Since Horizon tx record does not directly expose sent/received amounts, we keep a minimal stats surface.
      const feeChargedStroops = parseInt(tx.fee_charged || 0, 10);
      const feeChargedXlm = parseStellarAmount(feeChargedStroops);

      const key = tx.type || "unknown";
      if (!perAsset.has(key)) {
        perAsset.set(key, {
          category: key,
          successfulCount: 0,
          failedCount: 0,
          txCount: 0,
          totalFeeChargedStroops: 0,
          totalFeeChargedXlm: "0",
        });
      }
      const bucket = perAsset.get(key);
      bucket.txCount += 1;
      if (successful) bucket.successfulCount += 1;
      else bucket.failedCount += 1;
      bucket.totalFeeChargedStroops += feeChargedStroops;
      bucket.totalFeeChargedXlm = parseStellarAmount(
        bucket.totalFeeChargedStroops
      );
    }

    const successfulCount = records.filter((t) => t.successful === true).length;
    const failedCount = records.length - successfulCount;

    return success(res, {
      accountId: id,
      limit,
      counts: {
        total: records.length,
        successful: successfulCount,
        failed: failedCount,
      },
      firstSeenAt: records.length
        ? toISOTimestamp(records[records.length - 1].created_at)
        : null,
      lastSeenAt: records.length ? toISOTimestamp(records[0].created_at) : null,
      byType: Array.from(perAsset.values()),
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

router.post("/:id/multisig-plan", validateBody(schemas.multisigPlan), async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const { availableSigners } = req.body;
    if (!availableSigners || !Array.isArray(availableSigners)) {
      const err = new Error(
        "availableSigners must be an array of public keys.",
      );
      err.status = 400;
      return next(err);
    }

    for (const signerKey of availableSigners) {
      validateAccountId(signerKey);
    }

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const thresholds = account.thresholds;

    const accountSigners = account.signers || [];
    const availableMatches = availableSigners
      .map((key) => accountSigners.find((s) => s.key === key))
      .filter(Boolean);

    const signerWeights = availableMatches.map((s) => ({
      key: s.key,
      weight: s.weight,
      type: s.type,
    }));

    const findMinimalCombinations = (signers, threshold) => {
      if (threshold <= 0) return [[]];

      const allCombinations = [];
      const n = signers.length;

      for (let mask = 0; mask < 1 << n; mask++) {
        const combination = [];
        let totalWeight = 0;

        for (let i = 0; i < n; i++) {
          if (mask & (1 << i)) {
            combination.push(signers[i]);
            totalWeight += signers[i].weight;
          }
        }

        if (totalWeight >= threshold && combination.length > 0) {
          allCombinations.push(combination);
        }
      }

      if (allCombinations.length === 0) return [];

      const minSize = Math.min(...allCombinations.map((c) => c.length));
      const minimal = allCombinations
        .filter((c) => c.length === minSize)
        .map((c) =>
          c.map((s) => ({ key: s.key, weight: s.weight, type: s.type })),
        );

      const unique = [];
      const seen = new Set();
      for (const combo of minimal) {
        const sorted = combo.slice().sort((a, b) => a.key.localeCompare(b.key));
        const key = sorted.map((s) => s.key).join("|");
        if (!seen.has(key)) {
          seen.add(key);
          unique.push(combo);
        }
      }

      return unique;
    };

    const validCombinations = {
      low: findMinimalCombinations(availableMatches, thresholds.low_threshold),
      med: findMinimalCombinations(availableMatches, thresholds.med_threshold),
      high: findMinimalCombinations(
        availableMatches,
        thresholds.high_threshold,
      ),
    };

    return success(res, {
      accountId: account.id,
      lowThreshold: thresholds.low_threshold,
      medThreshold: thresholds.med_threshold,
      highThreshold: thresholds.high_threshold,
      signerWeights,
      validCombinations,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/data
 */
router.get("/:id/data", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const dataEntries = Object.entries(account.data || {}).map(
      ([key, value]) => ({
        key,
        value,
      }),
    );

    return success(res, {
      items: dataEntries,
      total: dataEntries.length,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/signing-keys
 *
 * Returns all signers for an account, each normalised with key, weight, type,
 * and sponsoredBy where applicable.  Also returns the master key weight and
 * the three signing thresholds.
 *
 * Query params:
 *   - weight  (positive integer, optional) — return only signers with weight >= value
 *   - fresh   (boolean, default: false)    — bypass cache when set to "true"
 *
 * Cache:
 *   Keyed by account ID. TTL defaults to 20 s, configurable via
 *   CACHE_TTL_SIGNING_KEYS_MS. X-Cache header is always present.
 */
router.get("/:id/signing-keys", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // --- ?weight validation ---
    const rawWeight = req.query.weight;
    let minWeight = null;
    if (rawWeight !== undefined) {
      const parsed = Number(rawWeight);
      if (!Number.isInteger(parsed) || parsed < 1) {
        const err = new Error(
          "Query parameter 'weight': must be a positive integer.",
        );
        err.isValidation = true;
        err.field = "weight";
        err.receivedValue = String(rawWeight);
        err.expectedFormat = "positive integer (e.g. 1, 2, 3)";
        throw err;
      }
      minWeight = parsed;
    }

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const cacheKey = `signing-keys:${id}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        // Apply weight filter to the cached payload before responding
        const data =
          minWeight !== null
            ? {
              ...cached,
              signers: cached.signers.filter((s) => s.weight >= minWeight),
            }
            : cached;
        return success(res, data);
      }
    }

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    // Normalise every signer entry from Horizon into a clean shape
    const signers = (account.signers || []).map((s) => ({
      key: s.key,
      weight: Number(s.weight),
      type: s.type || "ed25519_public_key",
      ...(s.sponsor ? { sponsoredBy: s.sponsor } : {}),
    }));

    // Master weight is the weight of the account's own key in the signers list.
    // Horizon always includes the master key; fall back to thresholds.master_weight
    // if the SDK exposes it differently.
    const masterSigner = signers.find((s) => s.key === account.id);
    const masterWeight =
      masterSigner !== undefined
        ? masterSigner.weight
        : Number(account.master_weight ?? 0);

    const thresholds = {
      low: Number(account.thresholds?.low_threshold ?? 0),
      medium: Number(account.thresholds?.med_threshold ?? 0),
      high: Number(account.thresholds?.high_threshold ?? 0),
    };

    const payload = { signers, masterWeight, thresholds };

    cacheService.set(cacheKey, payload, cacheTTL.signingKeys);
    res.set("X-Cache", "MISS");

    // Apply weight filter after caching the full payload so the cache always
    // stores the complete list and each weight threshold is a view over it.
    const data =
      minWeight !== null
        ? { ...payload, signers: signers.filter((s) => s.weight >= minWeight) }
        : payload;

    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/sponsorships
 *
 * Returns a typed sponsorship summary for the account.
 * Includes all entries sponsored by other accounts (sponsoredBy) and
 * accounts that this account is currently sponsoring (sponsoring).
 *
 * Each sponsoredBy entry contains:
 *   - type: "trustline" | "signer" | "data_entry"
 *   - address: asset string for trustlines, key for signers/data entries
 *   - sponsor: the account paying the reserve
 *   - reserveAmount: "0.5000000" (base reserve per subentry)
 *
 * @example
 * GET /account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/sponsorships
 */
router.get("/:id/sponsorships", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const [account, sponsoringResponse] = await Promise.all([
      server.loadAccount(id),
      server.accounts().sponsor(id).call(),
    ]);

    // Base reserve per sponsored subentry on Stellar (0.5 XLM)
    const RESERVE_PER_SUBENTRY = "0.5000000";

    const sponsoredBy = [];

    (account.balances || []).forEach((b) => {
      if (b.sponsor) {
        sponsoredBy.push({
          type: "trustline",
          address:
            isNativeAsset(b)
              ? "XLM"
              : `${b.asset_code}:${b.asset_issuer}`,
          sponsor: b.sponsor,
          reserveAmount: RESERVE_PER_SUBENTRY,
        });
      }
    });

    (account.signers || []).forEach((s) => {
      if (s.sponsor) {
        sponsoredBy.push({
          type: "signer",
          address: s.key,
          sponsor: s.sponsor,
          reserveAmount: RESERVE_PER_SUBENTRY,
        });
      }
    });

    if (account.data_attr) {
      const dataSponsors = account.data_sponsors || {};
      Object.keys(account.data_attr).forEach((key) => {
        if (dataSponsors[key]) {
          sponsoredBy.push({
            type: "data_entry",
            address: key,
            sponsor: dataSponsors[key],
            reserveAmount: RESERVE_PER_SUBENTRY,
          });
        }
      });
    }

    const sponsoring = (sponsoringResponse.records || []).map((acc) => acc.id);

    return success(res, {
      accountId: account.id,
      sponsoredBy,
      sponsoring,
      count: sponsoredBy.length,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/home-domain
 * Returns the home_domain for a Stellar account.
 */
router.get("/:id/home-domain", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    return success(res, {
      accountId: account.id,
      homeDomain: account.home_domain || null,
      lastModifiedLedger: account.last_modified_ledger,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/home-domain-check
 *
 * Verifies that an account and the stellar.toml at its own home domain
 * vouch for each other: the TOML must list the account in [[ACCOUNTS]].
 * Currencies issued by this account are returned in the standard shape.
 * Cached for five minutes; TOML failures are reported in `reason`, never 500.
 */
const HOME_DOMAIN_CHECK_TTL_SECONDS = 300;
router.get("/:id/home-domain-check", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const cacheKey = `account-home-domain-check:${id}`;
    const cached = cacheService.get(cacheKey);
    if (cached) {
      res.set("X-Cache", "HIT");
      return success(res, cached);
    }

    // Unknown accounts must still 404 before any TOML lookup is attempted.
    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const homeDomain = account.home_domain || null;

    let tomlFound = false;
    let accountListedInToml = false;
    let currencies = [];
    let reason = null;

    if (!homeDomain) {
      reason = "no_home_domain";
    } else {
      const { toml, reason: fetchReason } = await fetchStellarTomlResult(homeDomain);
      if (fetchReason) {
        reason = fetchReason;
      } else {
        tomlFound = true;
        const rawCurrencies = toml.CURRENCIES || toml.currencies || [];
        const matched = (Array.isArray(rawCurrencies) ? rawCurrencies : [])
          .filter((currency) => currency && currency.issuer === id);
        currencies = matched.length
          ? normaliseStellarToml({ CURRENCIES: matched }).currencies || []
          : [];

        const rawAccounts = toml.ACCOUNTS || toml.accounts || [];
        accountListedInToml = (Array.isArray(rawAccounts) ? rawAccounts : [])
          .some((entry) => entry && (entry.account === id || entry.key === id || entry.id === id));
        reason = accountListedInToml ? null : "account_not_listed";
      }
    }

    const data = {
      accountId: id,
      homeDomain,
      tomlFound,
      accountListedInToml,
      currencies,
      reason,
      checkedAt: new Date().toISOString(),
    };

    cacheService.set(cacheKey, data, HOME_DOMAIN_CHECK_TTL_SECONDS);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/min-balance
 * Returns the calculated minimum balance and reserve breakdown for a Stellar account.
 */
router.get("/:id/min-balance", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const subentryCount = account.subentry_count || 0;
    const baseReserveStroops = 5000000;
    const baseReserveXLM = "0.5000000";

    const accountReserveStroops = baseReserveStroops * 2;
    const subentryReserveStroops = baseReserveStroops * subentryCount;
    const minimumBalanceStroops = accountReserveStroops + subentryReserveStroops;

    return success(res, {
      accountId: account.id,
      subentryCount,
      baseReserve: {
        xlm: baseReserveXLM,
        stroops: baseReserveStroops,
      },
      minimumBalance: {
        xlm: parseStellarAmount(minimumBalanceStroops),
        stroops: minimumBalanceStroops,
      },
      reserveBreakdown: {
        accountReserve: {
          xlm: parseStellarAmount(accountReserveStroops),
          stroops: accountReserveStroops,
        },
        subentryReserve: {
          xlm: parseStellarAmount(subentryReserveStroops),
          stroops: subentryReserveStroops,
        },
      },
      lastModifiedLedger: account.last_modified_ledger,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/flags
 * Returns the flags of a Stellar account.
 */
router.get("/:id/flags", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const rawFlags = account.flags || {};

    return success(res, {
      accountId: account.id,
      flags: {
        authRequired: !!rawFlags.auth_required,
        authRevocable: !!rawFlags.auth_revocable,
        authImmutable: !!rawFlags.auth_immutable,
        authClawbackEnabled: !!rawFlags.auth_clawback_enabled,
      },
      lastModifiedLedger: account.last_modified_ledger,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/signers
 * Returns the signers and thresholds of a Stellar account.
 */
router.get("/:id/signers", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const rawThresholds = account.thresholds || {};

    const signers = (account.signers || []).map((signer) => ({
      key: signer.key,
      weight: signer.weight,
      type: signer.type,
      sponsor: signer.sponsor || null,
    }));

    return success(res, {
      accountId: account.id,
      signers,
      thresholds: {
        lowThreshold: rawThresholds.low_threshold || 0,
        medThreshold: rawThresholds.med_threshold || 0,
        highThreshold: rawThresholds.high_threshold || 0,
      },
      lastModifiedLedger: account.last_modified_ledger,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/operation-breakdown
 * Analyzes the last 200 operations and returns a breakdown by operation type.
 * Useful for understanding how an account is being used.
 *
 * @param {string} id - Stellar account public key (G...)
 */
router.get("/:id/operation-breakdown", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // Fetch last 200 operations
    const opResponse = await server
      .operations()
      .forAccount(id)
      .limit(200)
      .order("desc")
      .call();

    const records = opResponse.records;
    await requireAccount(id, { records: records, fresh: isFresh(req) });
    const total = records.length;

    if (total === 0) {
      return success(res, {
        total: 0,
        breakdown: [],
        mostUsedOperation: null,
        leastUsedOperation: null,
      });
    }

    const counts = {};
    records.forEach((op) => {
      counts[op.type] = (counts[op.type] || 0) + 1;
    });

    const breakdown = Object.entries(counts)
      .map(([type, count]) => ({
        type,
        count,
        percentage: parseFloat(((count / total) * 100).toFixed(2)),
      }))
      .sort((a, b) => b.count - a.count);

    return success(res, {
      total,
      breakdown,
      mostUsedOperation: breakdown[0].type,
      leastUsedOperation: breakdown[breakdown.length - 1].type,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

router.get("/:id/timeline", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const { limit, cursor } = parsePaginationParams(req.query, 50);

    let query = server.operations().forAccount(id).limit(limit).order("desc");

    if (cursor) query = query.cursor(cursor);

    const opResponse = await query.call();
    const records = opResponse.records;
    await requireAccount(id, { records: records, fresh: isFresh(req) });

    const timeline = records.map((op) => {
      const base = {
        id: op.id,
        timestamp: op.created_at,
        transactionHash: op.transaction_hash,
      };

      switch (op.type) {
        case "create_account":
          if (op.account === id) {
            return {
              ...base,
              type: "account_created",
              description: `Account created with ${op.starting_balance} XLM by ${op.funder}`,
              amount: op.starting_balance,
              asset: "XLM",
              counterparty: op.funder,
            };
          } else {
            return {
              ...base,
              type: "payment_sent",
              description: `Sent ${op.starting_balance} XLM to create account ${op.account}`,
              amount: op.starting_balance,
              asset: "XLM",
              counterparty: op.account,
            };
          }

        case "payment":
          const isSent = op.from === id;
          const assetCode = isNativeAsset(op) ? "XLM" : op.asset_code;
          return {
            ...base,
            type: isSent ? "payment_sent" : "payment_received",
            description: isSent
              ? `Sent ${op.amount} ${assetCode} to ${op.to}`
              : `Received ${op.amount} ${assetCode} from ${op.from}`,
            amount: op.amount,
            asset: assetCode,
            counterparty: isSent ? op.to : op.from,
          };

        case "path_payment_strict_receive":
        case "path_payment_strict_send":
          const isPathSent = op.from === id;
          const sentAsset =
            isNativeAsset({ asset_type: op.source_asset_type }) ? "XLM" : op.source_asset_code;
          const receivedAsset =
            isNativeAsset(op) ? "XLM" : op.asset_code;

          if (isPathSent) {
            return {
              ...base,
              type: "payment_sent",
              description: `Sent ${op.source_amount} ${sentAsset} (converted to ${op.amount} ${receivedAsset}) to ${op.to}`,
              amount: op.source_amount,
              asset: sentAsset,
              counterparty: op.to,
            };
          } else {
            return {
              ...base,
              type: "payment_received",
              description: `Received ${op.amount} ${receivedAsset} (converted from ${op.source_amount} ${sentAsset}) from ${op.from}`,
              amount: op.amount,
              asset: receivedAsset,
              counterparty: op.from,
            };
          }

        case "change_trust":
          const isAdded = parseFloat(op.limit) > 0;
          return {
            ...base,
            type: isAdded ? "trustline_added" : "trustline_removed",
            description: isAdded
              ? `Added trustline for ${op.asset_code}`
              : `Removed trustline for ${op.asset_code}`,
            amount: op.limit,
            asset: op.asset_code,
            counterparty: op.asset_issuer,
          };

        case "manage_sell_offer":
        case "manage_buy_offer":
        case "create_passive_sell_offer":
          const isRemove =
            op.type !== "create_passive_sell_offer" &&
            parseFloat(op.amount) === 0 &&
            op.offer_id !== "0";
          const sellAsset =
            isNativeAsset({ asset_type: op.selling_asset_type }) ? "XLM" : op.selling_asset_code;
          const buyAsset =
            isNativeAsset({ asset_type: op.buying_asset_type }) ? "XLM" : op.buying_asset_code;

          if (isRemove) {
            return {
              ...base,
              type: "offer_removed",
              description: `Cancelled offer #${op.offer_id}`,
              amount: null,
              asset: null,
              counterparty: null,
            };
          } else {
            return {
              ...base,
              type: "offer_created",
              description: `Created offer to sell ${op.amount} ${sellAsset} for ${buyAsset}`,
              amount: op.amount,
              asset: sellAsset,
              counterparty: null,
            };
          }

        default:
          return {
            ...base,
            type: op.type,
            description: `Operation of type ${op.type}`,
            amount: null,
            asset: null,
            counterparty: null,
          };
      }
    });

    const lastRecord = records[records.length - 1];
    const nextCursor = lastRecord ? lastRecord.paging_token : null;

    return success(res, timeline, {
      meta: {
        count: timeline.length,
        limit,
        nextCursor,
        hasMore: records.length === limit,
      },
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

// ── Trustline history ─────────────────────────────────────────────────────────

/** Maximum number of Horizon effect pages scanned per trustline-history request. */
const TRUSTLINE_HISTORY_MAX_PAGES = 10;
/** Horizon page size used while scanning effects (Horizon's maximum). */
const TRUSTLINE_HISTORY_PAGE_SIZE = 200;

/** Event types exposed by GET /account/:id/trustline-history. */
const TRUSTLINE_HISTORY_TYPES = [
  "created",
  "removed",
  "limit_updated",
  "authorized",
  "deauthorized",
  "authorized_to_maintain_liabilities",
];

/** Direct mapping from Horizon trustline effect types to history event types. */
const TRUSTLINE_EFFECT_TO_EVENT = {
  trustline_created: "created",
  trustline_removed: "removed",
  trustline_updated: "limit_updated",
  trustline_authorized: "authorized",
  trustline_deauthorized: "deauthorized",
  trustline_authorized_to_maintain_liabilities: "authorized_to_maintain_liabilities",
};

/**
 * Classifies a Horizon effect as a trustline history event type.
 *
 * Since protocol 17 Horizon reports authorisation changes as a single
 * `trustline_flags_updated` effect, so the resulting authorisation state is
 * derived from its flags. Horizon spells the maintain-liabilities flag
 * `authorized_to_maintain_liabilites_flag`; both spellings are accepted.
 *
 * @param {Object} effect - Raw Horizon effect record.
 * @returns {string|null} History event type, or null when not a trustline lifecycle event.
 */
function classifyTrustlineEffect(effect) {
  if (!effect) return null;

  if (effect.type === "trustline_flags_updated") {
    const authorized = effect.authorized_flag;
    const maintain =
      effect.authorized_to_maintain_liabilities_flag !== undefined
        ? effect.authorized_to_maintain_liabilities_flag
        : effect.authorized_to_maintain_liabilites_flag;

    if (authorized === true) return "authorized";
    if (maintain === true) return "authorized_to_maintain_liabilities";
    if (authorized === false || maintain === false) return "deauthorized";
    // Only the clawback flag changed — not an authorisation lifecycle event.
    return null;
  }

  return TRUSTLINE_EFFECT_TO_EVENT[effect.type] || null;
}

/**
 * Maps a raw Horizon effect to a trustline history event.
 *
 * Authorisation effects omit asset_issuer because they are recorded on the
 * issuer's own account, so the effect's account is used as the issuer then.
 * Liquidity-pool share trustlines have no asset code/issuer and are skipped.
 *
 * @param {Object} effect - Raw Horizon effect record.
 * @returns {Object|null} { type, asset, limit, timestamp, transactionHash } or null.
 */
function toTrustlineHistoryEvent(effect) {
  const type = classifyTrustlineEffect(effect);
  if (!type) return null;
  if (effect.asset_type === "liquidity_pool_shares" || !effect.asset_code) return null;

  const issuer = effect.asset_issuer || effect.account || null;

  return {
    type,
    asset: normalizeAsset(effect.asset_code, issuer, effect.asset_type),
    limit:
      effect.limit !== undefined && effect.limit !== null
        ? formatAmount(effect.limit)
        : null,
    timestamp: toISOTimestamp(effect.created_at),
    transactionHash: effect.transaction_hash || null,
  };
}

/**
 * Parses the optional ?asset=CODE:ISSUER filter.
 *
 * @param {string} raw
 * @returns {{ code: string, issuer: string }}
 */
function parseTrustlineAssetFilter(raw) {
  const value = String(raw);
  const parts = value.split(":");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    const err = new Error(
      "Query parameter 'asset': must be in the format CODE:ISSUER (e.g. USDC:GA5Z...).",
    );
    err.isValidation = true;
    err.field = "asset";
    err.receivedValue = value.slice(0, 80);
    err.expectedFormat = "CODE:ISSUER";
    err.status = 400;
    throw err;
  }
  const [code, issuer] = parts;
  validateAssetCode(code);
  validateAccountId(issuer);
  return { code: code.toUpperCase(), issuer };
}

/**
 * Fills in transactionHash for events whose Horizon effect did not carry one,
 * by looking up the parent operation (the effect paging token is
 * "<operationId>-<index>"). Each operation is fetched once; failures leave
 * transactionHash as null rather than failing the request.
 *
 * @param {Array<{ event: Object, pagingToken: string }>} entries
 * @returns {Promise<void>}
 */
async function resolveTrustlineEventHashes(entries) {
  const missing = entries.filter((entry) => !entry.event.transactionHash && entry.pagingToken);
  if (missing.length === 0 || typeof server.operations !== "function") return;

  const operationIds = [...new Set(missing.map((entry) => String(entry.pagingToken).split("-")[0]))];
  const hashes = new Map();

  await Promise.all(
    operationIds.map(async (operationId) => {
      try {
        const operation = await server.operations().operation(operationId).call();
        if (operation && operation.transaction_hash) {
          hashes.set(operationId, operation.transaction_hash);
        }
      } catch {
        // Leave the hash unresolved; the event itself is still accurate.
      }
    }),
  );

  for (const entry of missing) {
    const operationId = String(entry.pagingToken).split("-")[0];
    entry.event.transactionHash = hashes.get(operationId) || null;
  }
}

/**
 * GET /account/:id/trustline-history
 *
 * Returns the lifecycle of an account's trustlines — when each was created,
 * removed, had its limit changed, or had its authorisation changed.
 *
 * Each event:
 *   {
 *     type:            "created" | "removed" | "limit_updated" | "authorized"
 *                      | "deauthorized" | "authorized_to_maintain_liabilities",
 *     asset:           { code, issuer, type },
 *     limit:           string | null,   // seven-decimal string when Horizon reports one
 *     timestamp:       string,          // ISO 8601
 *     transactionHash: string | null,
 *   }
 *
 * Query params:
 *   - type   (optional) — one of the event types above
 *   - asset  (optional) — CODE:ISSUER
 *   - limit, order, cursor — standard pagination
 *
 * Horizon cannot filter effects by type, so up to 10 pages of 200 effects are
 * scanned. When that cap is reached before `limit` matching events are found,
 * meta.partial is true and meta.nextCursor resumes the scan where it stopped.
 *
 * Returns:
 *   - 200: { success: true, meta: { count, limit, order, nextCursor, hasMore, partial, pagesScanned }, data: [...] }
 *   - 400: invalid ?type=, ?asset= or pagination params
 *   - 404: account not found
 *
 * @example
 *   GET /account/GABC.../trustline-history?type=created&asset=USDC:GA5Z...
 */
router.get("/:id/trustline-history", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    let typeFilter = null;
    if (req.query.type !== undefined) {
      typeFilter = String(req.query.type).toLowerCase().trim();
      if (!TRUSTLINE_HISTORY_TYPES.includes(typeFilter)) {
        const err = new Error(
          `Unknown trustline event type "${req.query.type}". Valid types are: ${TRUSTLINE_HISTORY_TYPES.join(", ")}.`,
        );
        err.isValidation = true;
        err.field = "type";
        err.receivedValue = String(req.query.type).slice(0, 80);
        err.expectedFormat = TRUSTLINE_HISTORY_TYPES.join(", ");
        err.status = 400;
        throw err;
      }
    }

    const assetFilter =
      req.query.asset !== undefined ? parseTrustlineAssetFilter(req.query.asset) : null;

    const { limit, order, cursor } = parsePaginationParams(req.query);

    // Ensure the account exists — raises 404 for unknown accounts.
    await withHorizonTiming(req, () => server.loadAccount(id));

    const matches = [];
    let scanCursor = cursor;
    let lastScannedToken = cursor || null;
    let pagesScanned = 0;
    let exhausted = false;

    while (pagesScanned < TRUSTLINE_HISTORY_MAX_PAGES && matches.length <= limit) {
      let query = server
        .effects()
        .forAccount(id)
        .limit(TRUSTLINE_HISTORY_PAGE_SIZE)
        .order(order);
      if (scanCursor) query = query.cursor(scanCursor);

      const response = await withHorizonTiming(req, () => query.call());
      const records = (response && response.records) || [];
      pagesScanned += 1;

      for (const record of records) {
        if (record.paging_token) lastScannedToken = record.paging_token;

        const event = toTrustlineHistoryEvent(record);
        if (!event) continue;
        if (typeFilter && event.type !== typeFilter) continue;
        if (
          assetFilter &&
          (String(event.asset.code).toUpperCase() !== assetFilter.code ||
            event.asset.issuer !== assetFilter.issuer)
        ) {
          continue;
        }

        matches.push({ event, pagingToken: record.paging_token || null });
        // One extra match tells us whether another page exists.
        if (matches.length > limit) break;
      }

      if (matches.length > limit) break;

      const lastRecord = records[records.length - 1];
      if (records.length < TRUSTLINE_HISTORY_PAGE_SIZE || !lastRecord || !lastRecord.paging_token) {
        exhausted = true;
        break;
      }
      scanCursor = lastRecord.paging_token;
    }

    const page = matches.slice(0, limit);
    let hasMore = false;
    let partial = false;
    let nextCursor = null;

    if (matches.length > limit) {
      hasMore = true;
      nextCursor = page[page.length - 1].pagingToken;
    } else if (!exhausted) {
      // Scan cap reached before Horizon ran out of effects.
      hasMore = Boolean(lastScannedToken);
      partial = page.length < limit;
      nextCursor = lastScannedToken;
    }

    await resolveTrustlineEventHashes(page);
    const events = page.map((entry) => entry.event);

    return success(res, events, {
      meta: {
        count: events.length,
        limit,
        order,
        nextCursor,
        hasMore,
        partial,
        pagesScanned,
      },
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 AccountTrustlineHealthDasboardEndpoint
 * GET /account/:id/trustline-health
 * Returns a complete health overview of all trustlines on an account,
 * including authorization status, liability usage, available capacity,
 * and warnings for trustlines near their limits.

 * GET /account/:id/age
 * Returns account age and longevity metrics for trust and reputation systems.
 *
 * Fetches the account's first funding transaction from Horizon and calculates:
 * - ageInDays: Complete days since account creation
 * - ageInMonths: Floored months (ageInDays / 30.4375)
 * - ageInYears: Floored years (ageInDays / 365.25)
 * - maturity: 'new' (<30 days), 'established' (30–364 days), or 'veteran' (≥365 days)
 * - createdAt: ISO 8601 timestamp of account creation
 * - createdAtLedger: Ledger sequence number of first funding transaction
 *
 * @param {string} id - Stellar account public key (G...)
 *
 * @example
 AccountTrustlineHealthDasboardEndpoint
 * GET /account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/trustline-health
 */
router.get("/:id/trustline-health", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    // Filter out native XLM and extract trustline health data
    const trustlines = account.balances
      .filter((b) => isNonNativeAsset(b))
      .map((trustline) => {
        const balance = parseFloat(trustline.balance || "0");
        const limit = parseFloat(trustline.limit || "0");
        const buyingLiabilities = parseFloat(
          trustline.buying_liabilities || "0",
        );
        const sellingLiabilities = parseFloat(
          trustline.selling_liabilities || "0",
        );

        // Calculate usage percentage
        // Usage = (balance + buying liabilities) / limit * 100
        const usageAmount = balance + buyingLiabilities;
        const usagePercent = limit > 0 ? (usageAmount / limit) * 100 : 0;

        // Calculate available capacity
        // Available = limit - balance - buying liabilities
        const availableCapacity = Math.max(0, limit - usageAmount);

        // Flag as warning if usage exceeds 90%
        const warning = usagePercent > 90 ? "near_limit" : null;

        return {
          assetCode: trustline.asset_code,
          assetIssuer: trustline.asset_issuer,
          balance: balance.toString(),
          limit: limit.toString(),
          buyingLiabilities: buyingLiabilities.toString(),
          sellingLiabilities: sellingLiabilities.toString(),
          usagePercent: Math.round(usagePercent * 100) / 100, // Round to 2 decimals
          availableCapacity: availableCapacity.toString(),
          isAuthorized: trustline.is_authorized === true,
          isClawbackEnabled: trustline.is_clawback_enabled || false,
          warning: warning,
        };
      });

    // Count warnings
    const warningCount = trustlines.filter((t) => t.warning !== null).length;

    return success(res, {
      accountId: account.id,
      trustlineCount: trustlines.length,
      warningCount: warningCount,
      trustlines: trustlines,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});





/**
 * GET /account/:id/transactions
 *
 * Returns paginated transaction history for a Stellar account, with an optional
 * ?type= filter to restrict results to transactions containing a specific operation type.
 *
 * Query params:
 *   - limit  (number, default: 20, max: 200)
 *   - cursor (string, optional pagination cursor)
 *   - order  ("asc" | "desc", default: "desc")
 *   - type   (string, optional) — filter to transactions containing the given operation type
 *            e.g. ?type=payment, ?type=change_trust, ?type=create_account
 *   - fields (string, optional) — comma-separated list of fields to return (e.g., "hash,createdAt,fee.charged")
 *
 * Returns 400 if an unrecognised operation type is supplied, along with a list of valid types.
 * Omitting the param returns all transactions.
 *
 * @example
 *   GET /account/:id/transactions?type=payment&limit=20
 *   GET /account/:id/transactions?type=change_trust&order=asc
 *   GET /account/:id/transactions?fields=hash,createdAt,ledger
 */
router.get("/:id/transactions", async (req, res, next) => {
  // Define allowed fields for sparse fieldset selection
  const ALLOWED_FIELDS = [
    'id',
    'hash',
    'ledger',
    'createdAt',
    'sourceAccount',
    'fee',
    'fee.charged',
    'fee.chargedInXLM',
    'fee.max',
    'fee.maxInXLM',
    'fee.account',
    'feeSummary',
    'feeSummary.chargedInStroops',
    'feeSummary.chargedInXLM',
    'feeSummary.perOperationInStroops',
    'feeSummary.perOperationInXLM',
    'operationCount',
    'memoType',
    'memo',
    'successful',
    'envelopeXdr',
    'operations'
  ];
  try {
    const { id } = req.params;
    validateAccountId(id);

    // --- ?type= validation ---
    const rawType = req.query.type;
    if (rawType !== undefined) {
      const normalizedType = String(rawType).toLowerCase().trim();
      if (!VALID_OPERATION_TYPES.has(normalizedType)) {
        const err = new Error(
          `Unknown operation type "${rawType}". Valid types are: ${[...VALID_OPERATION_TYPES].sort().join(", ")}.`
        );
        err.isValidation = true;
        err.field = "type";
        err.receivedValue = rawType;
        err.expectedFormat = [...VALID_OPERATION_TYPES].sort().join(", ");
        return next(err);
      }
    }

    const includeOperations = req.query.includeOperations === true;
    const { limit, order, cursor } = parsePaginationParams(req.query, 200);

    const cacheKey = buildCacheKey(req, {
      namespace: `account-transactions:${id}`,
      allowedParams: ["limit", "order", "cursor", "type", "includeOperations"],
      defaults: { limit: 20, order: "desc", includeOperations: false },
    });
    if (!isFresh(req)) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");

        // Apply field selection to cached data
        const filteredData = selectFields(
          { items: cached.items },
          req.query.fields,
          ALLOWED_FIELDS
        );

        return success(res, { ...cached, items: filteredData.items });
      }
    }

    // Helper to shape a Horizon transaction record into the API response format
    async function formatTx(tx) {
      const chargedInStroops = parseInt(tx.fee_charged, 10);
      const opCount = tx.operation_count || 1;
      const perOpStroops = Math.floor(chargedInStroops / opCount);
      const formatted = {
        id: tx.id,
        hash: tx.hash,
        ledger: typeof tx.ledger === "number" ? tx.ledger : tx.ledger_attr,
        createdAt: toISOTimestamp(tx.created_at),
        sourceAccount: tx.source_account,
        fee: {
          charged: tx.fee_charged,
          chargedInXLM: parseStellarAmount(chargedInStroops),
          max: tx.max_fee,
          maxInXLM: parseStellarAmount(parseInt(tx.max_fee, 10)),
          account: tx.fee_account,
        },
        feeSummary: {
          chargedInStroops,
          chargedInXLM: parseStellarAmount(chargedInStroops),
          perOperationInStroops: perOpStroops,
          perOperationInXLM: parseStellarAmount(perOpStroops),
        },
        operationCount: tx.operation_count,
        memoType: tx.memo_type,
        memo: tx.memo || null,
        successful: tx.successful,
        envelopeXdr: tx.envelope_xdr,
      };

      if (includeOperations) {
        try {
          const opResponse = await server
            .operations()
            .forTransaction(tx.hash)
            .call();
          formatted.operations = (opResponse.records || []).map(normalizeOperation);
        } catch (_) {
          formatted.operations = [];
        }
      }

      return formatted;
    }

    // When a ?type= filter is requested, fetch from the operations endpoint
    // (which supports per-type Horizon-side filtering) then resolve unique
    // transaction records in parallel.
    if (rawType !== undefined) {
      const normalizedType = String(rawType).toLowerCase().trim();

      // Ensure the account exists (produce clean 404 for unknown accounts).
      await withHorizonTiming(req, () => server.loadAccount(id)).catch((loadErr) => {
        if (loadErr && loadErr.response && loadErr.response.status === 404) {
          throw makeAccountNotFoundError(id, NETWORK);
        }
        throw loadErr;
      });

      let opsQuery = server
        .operations()
        .forAccount(id)
        .limit(limit)
        .order(order);
      if (cursor) opsQuery = opsQuery.cursor(cursor);

      const opsResponse = await opsQuery.call();
      const opRecords = opsResponse.records || [];

      // Keep only operations of the requested type, deduplicated by tx hash
      const seen = new Set();
      const matchingOps = opRecords.filter((op) => {
        if (op.type !== normalizedType) return false;
        if (seen.has(op.transaction_hash)) return false;
        seen.add(op.transaction_hash);
        return true;
      });

      // Resolve full transaction detail for each matched operation
      const transactions = (
        await Promise.all(
          matchingOps.map(async (op) => {
            try {
              const tx = await server
                .transactions()
                .transaction(op.transaction_hash)
                .call();
              return await formatTx(tx);
            } catch (_) {
              return null; // skip on individual lookup failure
            }
          })
        )
      ).filter(Boolean);

      const lastOp = opRecords[opRecords.length - 1];
      const nextCursor = lastOp ? lastOp.paging_token : null;

      const typedData = {
        items: transactions,
        total: transactions.length,
        limit,
        cursor: opRecords.length > 0 ? nextCursor : null,
        filter: { type: normalizedType },
      };
      cacheService.set(cacheKey, typedData, cacheTTL.accountTransactions);

      res.set("X-Cache", "MISS");

      // Apply field selection if requested
      const filteredData = selectFields(
        { items: typedData.items },
        req.query.fields,
        ALLOWED_FIELDS
      );

      return success(res, { ...typedData, items: filteredData.items });
    }

    // No ?type= filter — standard paginated transaction history
    let txQuery = server
      .transactions()
      .forAccount(id)
      .limit(limit)
      .order(order)
      .includeFailed(false);
    if (cursor) txQuery = txQuery.cursor(cursor);

    const txResponse = await txQuery.call();
    const records = txResponse.records || [];
    await requireAccount(id, { records: records, fresh: isFresh(req) });

    const data = {
      items: await Promise.all(records.map(formatTx)),
      total: records.length,
      limit,
      cursor: records.length > 0 ? records[records.length - 1].paging_token : null,
    };
    cacheService.set(cacheKey, data, cacheTTL.accountTransactions);

    res.set("X-Cache", "MISS");

    // Apply field selection if requested
    const filteredData = selectFields(
      { items: data.items },
      req.query.fields,
      ALLOWED_FIELDS
    );

    return success(res, { ...data, items: filteredData.items });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * POST /account/freeze-status
 *
 * Batch freeze-status check — returns authorization state for up to 20
 * Stellar accounts against a single asset in one request.
 *
 * Request body:
 *   {
 *     addresses: ["G...", "G..."],   // 1–20 Stellar public keys
 *     asset: { code: "USDC", issuer: "GA5Z..." }
 *   }
 *
 * Response:
 *   {
 *     success: true,
 *     data: {
 *       results: {
 *         "G...": { status, isAuthorized, isAuthorizedToMaintainLiabilities }
 *       }
 *     }
 *   }
 *
 * Error entries (non-existent accounts or missing trustlines) are included in
 * the results map with status "error" and an error message rather than causing
 * the entire request to fail.
 *
 * Returns 400 when addresses array exceeds 20 entries or input is invalid.
 */
router.post("/freeze-status", validateBody(schemas.accountFreezeStatus), async (req, res, next) => {
  try {
    const { addresses, asset } = req.body || {};

    // --- Input validation ---
    if (!Array.isArray(addresses) || addresses.length === 0) {
      const err = new Error("Request body must include a non-empty 'addresses' array.");
      err.isValidation = true;
      err.field = "addresses";
      err.status = 400;
      return next(err);
    }

    if (addresses.length > 20) {
      const err = new Error(
        `Too many addresses: received ${addresses.length}, maximum is 20.`
      );
      err.isValidation = true;
      err.field = "addresses";
      err.receivedValue = String(addresses.length);
      err.expectedFormat = "array of up to 20 Stellar public keys";
      err.status = 400;
      return next(err);
    }

    if (!asset || typeof asset !== "object") {
      const err = new Error("Request body must include an 'asset' object with 'code' and 'issuer'.");
      err.isValidation = true;
      err.field = "asset";
      err.status = 400;
      return next(err);
    }

    const { code: assetCode, issuer: assetIssuer } = asset;
    if (!assetCode || typeof assetCode !== "string") {
      const err = new Error("'asset.code' is required and must be a string.");
      err.isValidation = true;
      err.field = "asset.code";
      err.status = 400;
      return next(err);
    }
    if (!assetIssuer || typeof assetIssuer !== "string") {
      const err = new Error("'asset.issuer' is required and must be a string.");
      err.isValidation = true;
      err.field = "asset.issuer";
      err.status = 400;
      return next(err);
    }

    // Validate each address format
    for (const addr of addresses) {
      validateAccountId(addr);
    }
    validateAssetCode(assetCode);
    validateAccountId(assetIssuer);

    const normalizedCode = assetCode.toUpperCase();

    // Fetch all accounts in parallel, recording timing for the whole batch
    startHorizonTimer(req);
    const accountResults = await Promise.allSettled(
      addresses.map((addr) => server.loadAccount(addr))
    );
    stopHorizonTimer(req);

    const results = {};

    for (let i = 0; i < addresses.length; i++) {
      const addr = addresses[i];
      const outcome = accountResults[i];

      if (outcome.status === "rejected") {
        const err = outcome.reason;
        const isNotFound =
          (err && err.response && err.response.status === 404) ||
          (err && err.isAccountNotFound);
        results[addr] = {
          status: "error",
          error: isNotFound
            ? `Account ${addr} was not found on the Stellar ${NETWORK} network.`
            : (err && err.message) || "Failed to fetch account.",
          isAuthorized: null,
          isAuthorizedToMaintainLiabilities: null,
        };
        continue;
      }

      const account = outcome.value;
      const trustline = (account.balances || []).find(
        (b) =>
          isNonNativeAsset(b) &&
          b.asset_code === normalizedCode &&
          b.asset_issuer === assetIssuer
      );

      if (!trustline) {
        results[addr] = {
          status: "error",
          error: `Account does not hold asset ${normalizedCode}:${assetIssuer}.`,
          isAuthorized: null,
          isAuthorizedToMaintainLiabilities: null,
        };
        continue;
      }

      const isAuthorized = trustline.is_authorized !== false;
      const isAuthorizedToMaintainLiabilities =
        trustline.is_authorized_to_maintain_liabilities === true;

      let status;
      if (isAuthorized) {
        status = "authorized";
      } else if (isAuthorizedToMaintainLiabilities) {
        status = "frozen_maintain_liabilities";
      } else {
        status = "frozen";
      }

      results[addr] = {
        status,
        isAuthorized,
        isAuthorizedToMaintainLiabilities,
      };
    }

    return success(res, { results });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /account/:id/portfolio
 *
 * Aggregates an account's native balance, asset balances, total value in XLM,
 * open DEX offers, and liquidity pool positions into a single response.
 */
router.get("/:id/portfolio", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const cacheKey = `portfolio:${id}`;
    const fresh = req.query.fresh === true || req.query.fresh === "true";

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const offersResponse = await server
      .offers()
      .forAccount(id)
      .limit(200)
      .order("desc")
      .call()
      .catch(() => ({ records: [] }));

    const xlmBalance = (account.balances || []).find((b) => isNativeAsset(b));
    const nativeXLM = xlmBalance ? parseFloat(xlmBalance.balance) : 0;

    const assetBalances = (account.balances || [])
      .filter((b) => isNonNativeAsset(b))
      .map((b) => ({
        asset: normalizeAsset(b.asset_code, b.asset_issuer, b.asset_type),
        balance: b.balance,
      }));

    const poolPositions = (account.balances || [])
      .filter((b) => b.asset_type === "liquidity_pool_shares")
      .map((b) => ({
        poolId: b.liquidity_pool_id,
        shares: parseFloat(b.balance).toFixed(7),
      }));

    const openOffers = (offersResponse.records || []).map((offer) => ({
      offerId: offer.id,
      selling: normalizeAsset(
        offer.selling_asset_code,
        offer.selling_asset_issuer,
        offer.selling_asset_type,
      ),
      buying: normalizeAsset(
        offer.buying_asset_code,
        offer.buying_asset_issuer,
        offer.buying_asset_type,
      ),
      amount: parseFloat(offer.amount || "0").toFixed(7),
      price: parseFloat(offer.price || "0").toFixed(7),
    }));

    const data = {
      accountId: id,
      nativeBalance: nativeXLM.toFixed(7),
      assetBalances,
      totalValueXLM: nativeXLM.toFixed(7),
      openOffers,
      poolPositions,
    };

    cacheService.set(cacheKey, data, CACHE_TTL_ACCOUNT);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * Runs a lightweight risk assessment on a single payment counterparty.
 * Uses the same signals as /risk-score (age, home domain, trustline count)
 * plus frozen-trustline and missing-account checks.
 *
 * @param {string} address - Counterparty public key.
 * @returns {Promise<{ riskLevel: "low"|"medium"|"high", riskFactors: string[] }>}
 */
async function assessCounterpartyRisk(address) {
  let account;
  try {
    account = await server.loadAccount(address);
  } catch (err) {
    if (err && err.response && err.response.status === 404) {
      return {
        riskLevel: "high",
        riskFactors: ["Counterparty account does not exist or has been merged"],
      };
    }
    throw err;
  }

  const riskFactors = [];
  let score = 50;

  let firstOp = null;
  try {
    const firstOpResponse = await server
      .operations()
      .forAccount(address)
      .order("asc")
      .limit(1)
      .call();
    firstOp = (firstOpResponse.records || [])[0] || null;
  } catch (_) {
    firstOp = null;
  }

  if (firstOp && firstOp.created_at) {
    const daysOld = Math.floor(
      (Date.now() - new Date(firstOp.created_at).getTime()) / (1000 * 60 * 60 * 24)
    );
    if (daysOld > 365) score += 15;
    else if (daysOld > 30) score += 10;
    else {
      score -= 15;
      riskFactors.push(`Account is very new (${daysOld} days old)`);
    }
  } else {
    score -= 10;
    riskFactors.push("No operation history found");
  }

  if (account.home_domain) score += 10;
  else {
    score -= 5;
    riskFactors.push("No home domain configured");
  }

  const trustlines = (account.balances || []).filter((b) => isNonNativeAsset(b));
  if (trustlines.length > 30) {
    score -= 15;
    riskFactors.push(`High number of trustlines (${trustlines.length})`);
  } else if (trustlines.length > 10) {
    score -= 5;
  } else {
    score += 5;
  }

  const frozenCount = trustlines.filter((b) => b.is_authorized === false).length;
  if (frozenCount > 0) {
    score -= 20;
    riskFactors.push(`${frozenCount} frozen trustline(s)`);
  }

  score = Math.max(0, Math.min(100, score));

  let riskLevel;
  if (score >= 70) riskLevel = "low";
  else if (score >= 40) riskLevel = "medium";
  else riskLevel = "high";

  return { riskLevel, riskFactors };
}

/**
 * Returns the counterparty address of a payment-like operation relative to
 * `accountId`, or null when the operation has no external counterparty.
 */
function getPaymentCounterparty(op, accountId) {
  let counterparty = null;
  if (op.type === "create_account") {
    counterparty = op.funder === accountId ? op.account : op.funder;
  } else if (op.type === "account_merge") {
    counterparty = op.account === accountId ? op.into : op.account;
  } else if (op.from || op.to) {
    counterparty = op.from === accountId ? op.to : op.from;
  }
  return counterparty && counterparty !== accountId ? counterparty : null;
}

/**
 * GET /account/:id/payment-counterparty-risk
 *
 * Fetches the account's most frequent payment counterparties and runs a
 * risk assessment on each one.
 *
 * Query params:
 *   - limit (number, default: 10, capped at 20)
 *
 * Response shape:
 *   {
 *     accountId: string,
 *     counterparties: [{ address, txCount, riskLevel, riskFactors }]
 *   }
 *
 * Counterparties are sorted by txCount descending. Returns 404 when the
 * account does not exist.
 *
 * @example
 * GET /account/GABC.../payment-counterparty-risk?limit=5
 */
router.get("/:id/payment-counterparty-risk", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const MAX_LIMIT = 20;
    const DEFAULT_LIMIT = 10;
    let limit = DEFAULT_LIMIT;
    if (req.query.limit !== undefined) {
      const parsed = parseInt(req.query.limit, 10);
      if (isNaN(parsed) || parsed < 1) {
        validateLimit(req.query.limit, MAX_LIMIT);
      }
      limit = Math.min(parsed, MAX_LIMIT);
    }

    await withHorizonTiming(req, () => server.loadAccount(id));

    const paymentsResponse = await server
      .payments()
      .forAccount(id)
      .order("desc")
      .limit(200)
      .call();

    const counts = new Map();
    for (const op of paymentsResponse.records || []) {
      const counterparty = getPaymentCounterparty(op, id);
      if (!counterparty) continue;
      counts.set(counterparty, (counts.get(counterparty) || 0) + 1);
    }

    const top = Array.from(counts.entries())
      .map(([address, txCount]) => ({ address, txCount }))
      .sort((a, b) => b.txCount - a.txCount)
      .slice(0, limit);

    const counterparties = await Promise.all(
      top.map(async ({ address, txCount }) => {
        const { riskLevel, riskFactors } = await assessCounterpartyRisk(address);
        return { address, txCount, riskLevel, riskFactors };
      }),
    );

    return success(res, {
      accountId: id,
      counterparties,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

const PAYMENT_HISTORY_PAGE_SIZE = 200;
// Bounds the history scan for payment aggregation endpoints (2,000 records).
const PAYMENT_HISTORY_MAX_PAGES = 10;

/**
 * Formats signed integer stroops as a seven-decimal amount string, keeping
 * the sign for negative values (e.g. -15000000n → "-1.5000000").
 *
 * @param {bigint} stroops
 * @returns {string}
 */
function signedStroopsToAmount(stroops) {
  return stroops < 0n ? `-${stroopsToAmount(-stroops)}` : stroopsToAmount(stroops);
}

/**
 * Classifies a payment-like operation relative to `accountId`.
 *
 * @param {object} op - Horizon payment record
 * @param {string} accountId
 * @returns {{ counterparty: string|null, isOutbound: boolean, stroops: bigint }}
 */
function classifyPayment(op, accountId) {
  let isOutbound;
  if (op.type === "create_account") {
    isOutbound = op.funder === accountId;
  } else if (op.type === "account_merge") {
    isOutbound = op.account === accountId;
  } else {
    isOutbound = op.from === accountId;
  }
  return {
    counterparty: getPaymentCounterparty(op, accountId),
    isOutbound,
    stroops: amountToStroops(op.amount ?? op.starting_balance),
  };
}

/**
 * Pages through an account's payment history (oldest first) and calls
 * `onRecord` for every successful payment-like operation.
 *
 * @param {import('express').Request} req
 * @param {string} accountId
 * @param {(op: object) => void} onRecord
 */
async function scanPaymentHistory(req, accountId, onRecord) {
  let cursor;
  for (let page = 0; page < PAYMENT_HISTORY_MAX_PAGES; page++) {
    let query = server
      .payments()
      .forAccount(accountId)
      .limit(PAYMENT_HISTORY_PAGE_SIZE)
      .order("asc");
    if (cursor) query = query.cursor(cursor);

    const response = await withHorizonTiming(req, () => query.call());
    const records = (response && response.records) || [];

    for (const op of records) {
      cursor = op.paging_token;
      if (op.transaction_successful === false) continue;
      onRecord(op);
    }

    if (records.length < PAYMENT_HISTORY_PAGE_SIZE) break;
  }
}

/**
 * GET /account/:id/counterparty-summary?limit=20
 *
 * Groups the account's payment history by counterparty and returns the
 * relationship summary for each one.
 *
 * Query params:
 *   - limit (integer, 1–100, default: 20) — maximum counterparties to return
 *
 * Response:
 *   {
 *     accountId,
 *     counterparties: [{
 *       address,
 *       totalSent,          // seven-decimal string
 *       totalReceived,      // seven-decimal string
 *       netPosition,        // totalReceived − totalSent, seven-decimal string
 *       firstInteractionAt, // ISO 8601 timestamp
 *       lastInteractionAt,  // ISO 8601 timestamp
 *       txCount
 *     }]
 *   }
 *
 * Counterparties are sorted by txCount descending. Amounts are summed across
 * all assets as reported by Horizon. Returns 404 when the account does not
 * exist.
 *
 * @example
 * GET /account/GABC.../counterparty-summary?limit=10
 */
router.get("/:id/counterparty-summary", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const MAX_LIMIT = 100;
    const DEFAULT_LIMIT = 20;
    let limit = DEFAULT_LIMIT;
    if (req.query.limit !== undefined) {
      const parsed = parseInt(req.query.limit, 10);
      if (isNaN(parsed) || parsed < 1) {
        validateLimit(req.query.limit, MAX_LIMIT);
      }
      limit = Math.min(parsed, MAX_LIMIT);
    }

    await withHorizonTiming(req, () => server.loadAccount(id));

    const summaries = new Map();
    await scanPaymentHistory(req, id, (op) => {
      const { counterparty, isOutbound, stroops } = classifyPayment(op, id);
      if (!counterparty) return;

      let entry = summaries.get(counterparty);
      if (!entry) {
        entry = {
          address: counterparty,
          sent: 0n,
          received: 0n,
          firstInteractionAt: op.created_at,
          lastInteractionAt: op.created_at,
          txCount: 0,
        };
        summaries.set(counterparty, entry);
      }

      if (isOutbound) entry.sent += stroops;
      else entry.received += stroops;
      entry.txCount += 1;
      if (op.created_at < entry.firstInteractionAt) entry.firstInteractionAt = op.created_at;
      if (op.created_at > entry.lastInteractionAt) entry.lastInteractionAt = op.created_at;
    });

    const counterparties = Array.from(summaries.values())
      .sort((a, b) => b.txCount - a.txCount)
      .slice(0, limit)
      .map((entry) => ({
        address: entry.address,
        totalSent: stroopsToAmount(entry.sent),
        totalReceived: stroopsToAmount(entry.received),
        netPosition: signedStroopsToAmount(entry.received - entry.sent),
        firstInteractionAt: toISOTimestamp(entry.firstInteractionAt),
        lastInteractionAt: toISOTimestamp(entry.lastInteractionAt),
        txCount: entry.txCount,
      }));

    return success(res, {
      accountId: id,
      counterparties,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

const LARGEST_TRANSACTION_DIRECTIONS = new Set(["sent", "received", "both"]);

/**
 * GET /account/:id/largest-transactions?direction=both&limit=10
 *
 * Groups the account's XLM payment operations by transaction and returns the
 * transactions that moved the most XLM, largest first.
 *
 * Query params:
 *   - direction ("sent" | "received" | "both", default: "both")
 *       sent     — only XLM sent by the account (the account is the source)
 *       received — only XLM received by the account
 *       both     — XLM moved in either direction
 *   - limit (integer, 1–50, default: 10) — maximum transactions to return
 *
 * Response:
 *   {
 *     accountId,
 *     direction,
 *     transactions: [{
 *       transactionHash,
 *       direction,       // "sent", "received" or "mixed" for this transaction
 *       totalValueXLM,   // seven-decimal string for the requested direction
 *       operationCount,
 *       createdAt
 *     }]
 *   }
 *
 * Only native XLM amounts count towards totalValueXLM. Returns 404 when the
 * account does not exist.
 *
 * @example
 * GET /account/GABC.../largest-transactions?direction=sent&limit=5
 */
router.get("/:id/largest-transactions", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const direction =
      req.query.direction === undefined
        ? "both"
        : String(req.query.direction).toLowerCase();
    if (!LARGEST_TRANSACTION_DIRECTIONS.has(direction)) {
      const err = new Error(
        "Query parameter 'direction': must be one of sent, received, both.",
      );
      err.isValidation = true;
      err.field = "direction";
      err.receivedValue = String(req.query.direction);
      err.expectedFormat = "sent | received | both";
      throw err;
    }

    const limit =
      req.query.limit !== undefined ? validateLimit(req.query.limit, 50) : 10;

    await withHorizonTiming(req, () => server.loadAccount(id));

    const byTransaction = new Map();
    await scanPaymentHistory(req, id, (op) => {
      const isNativeXlm =
        op.type === "create_account" || op.asset_type === "native";
      if (!isNativeXlm || !op.transaction_hash) return;

      const { isOutbound, stroops } = classifyPayment(op, id);
      const isInbound =
        !isOutbound &&
        (op.to === id || op.account === id || op.into === id);
      if (!isOutbound && !isInbound) return;
      // Self-payments do not move value in or out.
      if (op.from === id && op.to === id) return;

      let entry = byTransaction.get(op.transaction_hash);
      if (!entry) {
        entry = {
          transactionHash: op.transaction_hash,
          sent: 0n,
          received: 0n,
          operationCount: 0,
          createdAt: op.created_at,
        };
        byTransaction.set(op.transaction_hash, entry);
      }

      if (isOutbound) entry.sent += stroops;
      else entry.received += stroops;
      entry.operationCount += 1;
    });

    const transactions = Array.from(byTransaction.values())
      .map((entry) => {
        let value;
        if (direction === "sent") value = entry.sent;
        else if (direction === "received") value = entry.received;
        else value = entry.sent + entry.received;

        let txDirection = "mixed";
        if (entry.received === 0n) txDirection = "sent";
        else if (entry.sent === 0n) txDirection = "received";

        return { entry, value, txDirection };
      })
      .filter(({ value }) => value > 0n)
      .sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : 0))
      .slice(0, limit)
      .map(({ entry, value, txDirection }) => ({
        transactionHash: entry.transactionHash,
        direction: txDirection,
        totalValueXLM: stroopsToAmount(value),
        operationCount: entry.operationCount,
        createdAt: toISOTimestamp(entry.createdAt),
      }));

    return success(res, {
      accountId: id,
      direction,
      transactions,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

const OFFERS_SUMMARY_PAGE_SIZE = 200;
// An account holds at most 1,000 subentries, so five full pages always cover
// every open offer.
const OFFERS_SUMMARY_MAX_PAGES = 5;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Returns an offer's price (units of buying asset per unit of selling asset)
 * as an exact ratio, preferring Horizon's `price_r` over the rounded decimal
 * `price` string.
 *
 * @param {object} offer - Horizon offer record
 * @returns {{ n: bigint, d: bigint }}
 */
function offerPriceRatio(offer) {
  const ratio = offer.price_r;
  if (ratio && Number(ratio.d) > 0) {
    return { n: BigInt(ratio.n), d: BigInt(ratio.d) };
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(offer.price ?? "").trim());
  if (!match) return { n: 0n, d: 1n };
  const [, whole, fraction = ""] = match;
  return { n: BigInt(whole + fraction), d: 10n ** BigInt(fraction.length) };
}

/**
 * Adds `stroops` to the running total for `asset`, keyed by code and issuer.
 *
 * @param {Map<string, { asset: object, stroops: bigint }>} totals
 * @param {{ code: string, issuer: string|null }} asset
 * @param {bigint} stroops
 */
function addAssetTotal(totals, asset, stroops) {
  const key = `${asset.code}:${asset.issuer}`;
  const entry = totals.get(key);
  if (entry) {
    entry.stroops += stroops;
  } else {
    totals.set(key, { asset, stroops });
  }
}

/**
 * Converts per-asset stroop totals to response entries, largest first.
 *
 * @param {Map<string, { asset: object, stroops: bigint }>} totals
 * @returns {Array<{ asset: object, totalAmount: string }>}
 */
function formatAssetTotals(totals) {
  return Array.from(totals.values())
    .sort((a, b) => (a.stroops === b.stroops ? 0 : a.stroops > b.stroops ? -1 : 1))
    .map(({ asset, stroops }) => ({ asset, totalAmount: stroopsToAmount(stroops) }));
}

/**
 * Fetches every open offer for an account, following Horizon pagination.
 *
 * @param {import('express').Request} req
 * @param {string} accountId
 * @returns {Promise<object[]>}
 */
async function fetchAllOffers(req, accountId) {
  const offers = [];
  let cursor;

  for (let page = 0; page < OFFERS_SUMMARY_MAX_PAGES; page++) {
    let query = server
      .offers()
      .forAccount(accountId)
      .limit(OFFERS_SUMMARY_PAGE_SIZE)
      .order("asc");
    if (cursor) query = query.cursor(cursor);

    const response = await withHorizonTiming(req, () => query.call());
    const records = response.records || [];
    offers.push(...records);

    if (records.length < OFFERS_SUMMARY_PAGE_SIZE) break;
    cursor = records[records.length - 1].paging_token;
  }

  return offers;
}

/**
 * GET /account/:id/offers-summary
 *
 * A quick overview of an account's DEX position without fetching and parsing
 * the full offers list:
 *   - sellLocked:   per selling asset, the total amount offered for sale
 *   - buyCommitted: per buying asset, the total amount the account will
 *                   receive if every offer fills (amount × price)
 *
 * oldestOfferAgeDays is measured from each offer's `last_modified_time`;
 * Horizon does not expose a creation time, so updating an offer resets its
 * age. It is null when the account has no open offers.
 *
 * Responses are cached per account (X-Cache: HIT | MISS). Pass ?fresh=true
 * to bypass the cache.
 *
 * Response shape:
 *   {
 *     accountId: string,
 *     totalOffers: number,
 *     sellLocked:   [{ asset, totalAmount }],  // seven-decimal strings, largest first
 *     buyCommitted: [{ asset, totalAmount }],  // seven-decimal strings, largest first
 *     oldestOfferAgeDays: number | null
 *   }
 *
 * Errors:
 *   400 — invalid account ID
 *   404 — account does not exist
 *
 * @example
 * GET /account/GABC.../offers-summary
 */
router.get("/:id/offers-summary", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const cacheKey = `offers-summary:${id}`;
    const fresh = req.query.fresh === true || req.query.fresh === "true";

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // loadAccount rejects with a Horizon 404 for unknown accounts, which
    // handleAccountNotFound turns into a structured AccountNotFound error.
    const [, offers] = await Promise.all([
      withHorizonTiming(req, () => server.loadAccount(id)),
      fetchAllOffers(req, id),
    ]);

    const sellTotals = new Map();
    const buyTotals = new Map();
    let oldestOfferTime = null;

    for (const offer of offers) {
      const amountStroops = amountToStroops(offer.amount);
      const { n, d } = offerPriceRatio(offer);
      // amount × n / d, rounded half-up to the nearest stroop
      const committedStroops = (amountStroops * n * 2n + d) / (2n * d);

      addAssetTotal(
        sellTotals,
        normalizeAsset(offer.selling_asset_code, offer.selling_asset_issuer, offer.selling_asset_type),
        amountStroops,
      );
      addAssetTotal(
        buyTotals,
        normalizeAsset(offer.buying_asset_code, offer.buying_asset_issuer, offer.buying_asset_type),
        committedStroops,
      );

      // new Date(null) is the epoch, not NaN, so a missing time must be skipped explicitly.
      const modified = offer.last_modified_time
        ? new Date(offer.last_modified_time).getTime()
        : NaN;
      if (Number.isFinite(modified) && (oldestOfferTime === null || modified < oldestOfferTime)) {
        oldestOfferTime = modified;
      }
    }

    const data = {
      accountId: id,
      totalOffers: offers.length,
      sellLocked: formatAssetTotals(sellTotals),
      buyCommitted: formatAssetTotals(buyTotals),
      oldestOfferAgeDays:
        oldestOfferTime === null
          ? null
          : Math.floor((Date.now() - oldestOfferTime) / MS_PER_DAY),
    };

    cacheService.set(cacheKey, data, CACHE_TTL_ACCOUNT);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

router.post("/:id/authorization-check", async (req, res, next) => {
  const { id } = req.params;
  const body = req.body;

  if (
    StrKey.isValidEd25519SecretSeed(id) ||
    containsSecretOrSignature(body)
  ) {
    return sendAuthorizationCheckError(
      res,
      "SensitiveInputNotAccepted",
      "Provide public keys only; secret keys and signatures are not accepted.",
    );
  }

  try {
    validateAccountId(id);
  } catch {
    return sendAuthorizationCheckError(
      res,
      "InvalidAccountId",
      "The account ID must be a valid Stellar public key.",
    );
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !Array.isArray(body.signers) ||
    !Array.isArray(body.operations) ||
    body.operations.length === 0
  ) {
    return sendAuthorizationCheckError(
      res,
      "InvalidAuthorizationCheck",
      "Request body must include signers and at least one operation.",
    );
  }

  const uniqueSigners = [];
  const seenSigners = new Set();
  for (const key of body.signers) {
    if (typeof key !== "string" || !StrKey.isValidEd25519PublicKey(key)) {
      return sendAuthorizationCheckError(
        res,
        "InvalidPublicKey",
        "signers must contain only valid Stellar public keys.",
      );
    }
    if (!seenSigners.has(key)) {
      uniqueSigners.push(key);
      seenSigners.add(key);
    }
  }

  const operationInputs = [];
  for (const operation of body.operations) {
    if (
      !operation ||
      typeof operation !== "object" ||
      Array.isArray(operation) ||
      typeof operation.type !== "string"
    ) {
      return sendAuthorizationCheckError(
        res,
        "InvalidOperation",
        "Each operation must be an object with a supported type.",
      );
    }
    if (
      operation.options !== undefined &&
      (!operation.options || typeof operation.options !== "object" || Array.isArray(operation.options))
    ) {
      return sendAuthorizationCheckError(
        res,
        "InvalidOperation",
        "set_options options must be an object.",
      );
    }

    const operationSources = [
      operation.source,
      operation.sourceAccount,
      operation.source_account,
    ].filter((source) => source !== undefined && source !== null);
    if (operationSources.some((source) => source !== id)) {
      return sendAuthorizationCheckError(
        res,
        "DifferentOperationSource",
        "Operations with a different source account are not supported; use the authorization-check endpoint for that source account.",
      );
    }

    const thresholdLevel = operationThresholdLevel(operation);
    if (!thresholdLevel) {
      return sendAuthorizationCheckError(
        res,
        "UnsupportedOperation",
        "An operation has an unsupported Stellar operation type.",
      );
    }
    operationInputs.push({
      type: normalizeOperationType(operation.type),
      sourceAccount: id,
      thresholdLevel,
    });
  }

  try {
    const account = await server.loadAccount(id);
    const signersByKey = new Map(
      (account.signers || []).map((signer) => [signer.key, Number(signer.weight) || 0]),
    );
    const matchedSigners = [];
    const ignoredKeys = [];
    for (const key of uniqueSigners) {
      if (signersByKey.has(key)) {
        matchedSigners.push({ key, weight: signersByKey.get(key) });
      } else {
        ignoredKeys.push(key);
      }
    }

    const thresholds = {
      low: Number(account.thresholds?.low_threshold ?? 0),
      medium: Number(account.thresholds?.med_threshold ?? 0),
      high: Number(account.thresholds?.high_threshold ?? 0),
    };
    const suppliedWeight = matchedSigners.reduce(
      (total, signer) => total + signer.weight,
      0,
    );
    const hasNonZeroSigner = matchedSigners.some((signer) => signer.weight > 0);
    const evaluatedOperations = operationInputs.map((operation) => {
      const requiredWeight = thresholds[operation.thresholdLevel];
      return {
        ...operation,
        requiredWeight,
        suppliedWeight,
        authorized: suppliedWeight >= requiredWeight && hasNonZeroSigner,
      };
    });
    const requiredWeight = Math.max(
      ...evaluatedOperations.map((operation) => operation.requiredWeight),
    );

    return success(res, {
      accountId: id,
      authorized: suppliedWeight >= requiredWeight && hasNonZeroSigner,
      requiredWeight,
      suppliedWeight,
      thresholds,
      operations: evaluatedOperations,
      matchedSigners,
      ignoredKeys,
    });
  } catch (err) {
    handleAccountNotFound(err, next, id);
  }
});

router.post("/:id/multisig-plan", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const DEFAULT_DAYS = 30;
    let days = DEFAULT_DAYS;
    if (req.query.days !== undefined) {
      const parsed = parseInt(req.query.days, 10);
      if (isNaN(parsed) || parsed < 1 || String(parsed) !== String(req.query.days).trim()) {
        const err = new Error(
          "Query parameter 'days': must be a positive integer.",
        );
        err.isValidation = true;
        err.field = "days";
        err.receivedValue = String(req.query.days);
        err.expectedFormat = "positive integer";
        throw err;
      }
      days = parsed;
    }

    await withHorizonTiming(req, () => server.loadAccount(id));

    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const heatmap = {};
    for (const dayName of HEATMAP_DAY_NAMES) {
      heatmap[dayName] = new Array(24).fill(0);
    }

    let totalAnalysed = 0;
    let cursor;
    let reachedEnd = false;

    for (
      let page = 0;
      page < ACTIVITY_HEATMAP_MAX_PAGES && !reachedEnd;
      page++
    ) {
      let query = server
        .transactions()
        .forAccount(id)
        .order("desc")
        .limit(ACTIVITY_HEATMAP_PAGE_SIZE);
      if (cursor) query = query.cursor(cursor);

      const response = await withHorizonTiming(req, () => query.call());
      const records = response.records || [];

      for (const tx of records) {
        cursor = tx.paging_token;
        const createdAt = new Date(tx.created_at).getTime();
        if (!Number.isFinite(createdAt) || createdAt < since) {
          reachedEnd = true;
          break;
        }
        const date = new Date(createdAt);
        const dayName = HEATMAP_DAY_NAMES[date.getUTCDay()];
        const hour = date.getUTCHours();
        heatmap[dayName][hour] += 1;
        totalAnalysed += 1;
      }

      if (records.length < ACTIVITY_HEATMAP_PAGE_SIZE) reachedEnd = true;
    }

    let peakDay = null;
    let peakHour = null;
    let peakCount = 0;
    for (const dayName of HEATMAP_DAY_NAMES) {
      const hours = heatmap[dayName];
      for (let hour = 0; hour < 24; hour++) {
        if (hours[hour] > peakCount) {
          peakCount = hours[hour];
          peakDay = dayName;
          peakHour = hour;
        }
      }
    }

    return success(res, {
      accountId: id,
      heatmap,
      peakDay,
      peakHour,
      totalAnalysed,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/asset-diversity
 *
 * Measures how diversified an account's asset holdings are using the
 * Herfindahl-Hirschman Index (HHI) of portfolio weights.
 *
 * diversityLevel:
 *   - "concentrated" when HHI > 2500
 *   - "moderate"     when 1000 <= HHI <= 2500
 *   - "diversified"  when HHI < 1000
 *
 * Response shape:
 *   {
 *     accountId,
 *     assetCount,
 *     hhi,
 *     diversityLevel,
 *     breakdown: [{ asset, portfolioPercent }]
 *   }
 *
 * Returns 404 when the account does not exist.
 *
 * @example
 * GET /account/GABC.../asset-diversity
 */
router.get("/:id/asset-diversity", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    const holdings = [];
    for (const balance of account.balances || []) {
      const value = parseFloat(balance.balance || "0");
      if (!Number.isFinite(value) || value <= 0) continue;
      holdings.push({
        asset: normalizeAssetShape(balance),
        value,
      });
    }

    const totalValue = holdings.reduce((sum, h) => sum + h.value, 0);

    const breakdown = holdings.map((h) => ({
      asset: h.asset,
      portfolioPercent:
        totalValue > 0
          ? Math.round((h.value / totalValue) * 10000) / 100
          : 0,
    }));

    let hhi = 0;
    for (const entry of breakdown) {
      hhi += entry.portfolioPercent * entry.portfolioPercent;
    }
    hhi = Math.round(hhi * 100) / 100;

    let diversityLevel;
    if (hhi > 2500) diversityLevel = "concentrated";
    else if (hhi >= 1000) diversityLevel = "moderate";
    else diversityLevel = "diversified";

    return success(res, {
      accountId: id,
      assetCount: breakdown.length,
      hhi,
      diversityLevel,
      breakdown,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/watchlist-status
 *
 * Checks whether an account appears on any community-maintained Stellar
 * watchlists or has been flagged for suspicious activity.
 * Response is cached for 60 seconds.
 */
router.get("/:id/watchlist-status", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const cacheKey = `watchlist-status:${id}`;
    const fresh = req.query.fresh === true || req.query.fresh === "true";

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    await withHorizonTiming(req, () => server.loadAccount(id));

    const result = (await watchlistService.checkWatchlist(id)) || {};

    const data = {
      accountId: id,
      onWatchlist: Boolean(result.onWatchlist),
      sources: Array.isArray(result.sources) ? result.sources : [],
      reason: result.reason ?? null,
      checkedAt: new Date().toISOString(),
    };

    cacheService.set(cacheKey, data, 60);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/funding-history
 *
 * Returns the account's earliest payment operations to show how the account
 * was funded. Fetches inbound payments and create_account operations and
 * returns the top funding sources sorted by amount descending.
 *
 * Returns 404 when the account does not exist.
 * Returns the initial funding sources for an account, sorted by amount descending.
 * Identifies where an account's initial XLM came from.
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       accountId: string,
 *       sources: [{ from: string, amount: string, timestamp: string, transactionHash: string }],
 *       firstFundedAt: string,
 *       totalSources: number
 *     }
 *   }
 *
 * @example
 * GET /account/GABC.../funding-history
 */
router.get("/:id/funding-history", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    await withHorizonTiming(req, () => server.loadAccount(id));

    const paymentsResponse = await server
      .payments()
      .forAccount(id)
      .order("asc")
      .limit(200)
      .call();

    const operations = paymentsResponse.records || [];

    const fundingSources = [];
    let firstFundedAt = null;

    for (const op of operations) {
      let sender = null;
      let amount = null;
      let asset = null;

      if (op.type === "create_account" && op.account === id) {
        sender = op.funder;
        amount = parseFloat(op.starting_balance || "0");
        asset = { code: "XLM", issuer: null, type: "native" };
        if (!firstFundedAt) firstFundedAt = op.created_at;
      } else if (op.type === "payment" && op.to === id) {
        sender = op.from;
        amount = parseFloat(op.amount || "0");
        const assetType = op.asset_type || "native";
        asset = isNativeAsset({ type: assetType })
          ? { code: "XLM", issuer: null, type: "native" }
          : {
            code: op.asset_code || null,
            issuer: op.asset_issuer || null,
            type: assetType,
          };
        if (!firstFundedAt) firstFundedAt = op.created_at;
      } else if (
        (op.type === "path_payment_strict_receive" || op.type === "path_payment_strict_send") &&
        op.to === id
      ) {
        sender = op.from;
        amount = parseFloat(op.amount || "0");
        const assetType = op.asset_type || "native";
        asset = isNativeAsset({ type: assetType })
          ? { code: "XLM", issuer: null, type: "native" }
          : {
            code: op.asset_code || null,
            issuer: op.asset_issuer || null,
            type: assetType,
          };
        if (!firstFundedAt) firstFundedAt = op.created_at;
      }

      if (sender && amount > 0 && asset) {
        fundingSources.push({
          sender,
          amount: amount.toFixed(7),
          asset,
          timestamp: op.created_at,
        });
      }
    }

    fundingSources.sort((a, b) => parseFloat(b.amount) - parseFloat(a.amount));

    const totalFundingAmount = fundingSources.reduce(
      (sum, source) => sum + parseFloat(source.amount),
      0
    ).toFixed(7);

    return success(res, {
      accountId: id,
      fundingSources,
      firstFundedAt,
      totalFundingAmount,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

const FEE_SPENDING_PAGE_SIZE = 200;
const FEE_SPENDING_MAX_PAGES = 10;

/**
 * GET /account/:id/fee-spending?days=30
 *
 * Aggregates the network fees an account has paid over the last `days` days,
 * broken down by operation type.
 *
 * Only transactions whose fee was paid by this account (fee_account, falling
 * back to source_account) are counted. Each transaction's charged fee is split
 * evenly across its operations so that multi-operation transactions are
 * attributed proportionally to each operation type.
 *
 * Query params:
 *   - days (integer, 1–90, default: 30)
 *
 * Response:
 *   {
 *     accountId,
 *     period: { days, from, to },
 *     transactionCount,
 *     totalFeesXLM,       // sum of fee_charged across counted transactions
 *     averageFeeXLM,      // totalFeesXLM / transactionCount
 *     breakdown: [{ type, count, transactionCount, totalFeesXLM, averageFeeXLM }]
 *   }
 *
 * @example
 * GET /account/GABC.../fee-spending?days=7
 */
router.get("/:id/fee-spending", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const days = parseInt(req.query.days || "30", 10);
    if (isNaN(days) || days < 1 || days > 90) {
      const err = new Error(
        "Query parameter 'days': must be an integer between 1 and 90.",
      );
      err.isValidation = true;
      err.field = "days";
      err.receivedValue = String(req.query.days);
      err.expectedFormat = "1–90";
      throw err;
    }

    await withHorizonTiming(req, () => server.loadAccount(id));

    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const transactions = new Map();
    const byType = new Map();
    let cursor;
    let reachedEnd = false;

    for (let page = 0; page < FEE_SPENDING_MAX_PAGES && !reachedEnd; page++) {
      let query = server
        .operations()
        .forAccount(id)
        .join("transactions")
        .limit(FEE_SPENDING_PAGE_SIZE)
        .order("desc")
        .includeFailed(true);
      if (cursor) query = query.cursor(cursor);

      const response = await withHorizonTiming(req, () => query.call());
      const records = response.records || [];

      for (const op of records) {
        cursor = op.paging_token;
        if (new Date(op.created_at) < since) {
          reachedEnd = true;
          break;
        }

        const tx = op.transaction;
        if (!tx || typeof tx !== "object") continue;
        const payer = tx.fee_account || tx.source_account;
        if (payer !== id) continue;

        const txHash = tx.hash || op.transaction_hash;
        const feeStroops = parseInt(tx.fee_charged || 0, 10) || 0;
        const opCount = parseInt(tx.operation_count, 10) || 1;
        if (!transactions.has(txHash)) {
          transactions.set(txHash, { feeStroops, types: new Set() });
        }
        const txEntry = transactions.get(txHash);

        const type = op.type || "unknown";
        if (!byType.has(type)) {
          byType.set(type, { type, count: 0, transactionCount: 0, feesStroops: 0 });
        }
        const bucket = byType.get(type);
        bucket.count += 1;
        bucket.feesStroops += feeStroops / opCount;
        if (!txEntry.types.has(type)) {
          bucket.transactionCount += 1;
          txEntry.types.add(type);
        }
      }

      if (records.length < FEE_SPENDING_PAGE_SIZE) reachedEnd = true;
    }

    let totalFeesStroops = 0;
    for (const { feeStroops } of transactions.values()) totalFeesStroops += feeStroops;

    const transactionCount = transactions.size;
    const breakdown = [...byType.values()]
      .map((bucket) => ({
        type: bucket.type,
        count: bucket.count,
        transactionCount: bucket.transactionCount,
        totalFeesXLM: parseStellarAmount(Math.round(bucket.feesStroops)),
        averageFeeXLM: parseStellarAmount(bucket.feesStroops / bucket.transactionCount),
      }))
      .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));

    return success(res, {
      accountId: id,
      period: { days, from: since.toISOString(), to: new Date().toISOString() },
      transactionCount,
      totalFeesXLM: parseStellarAmount(totalFeesStroops),
      averageFeeXLM: parseStellarAmount(
        transactionCount > 0 ? totalFeesStroops / transactionCount : 0,
      ),
      breakdown,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * Decodes a base64 ScVal parameter from a Horizon invoke_host_function
 * operation record into a native JS value, or null when it cannot be decoded.
 *
 * @param {{ value?: string }|undefined} param
 * @returns {*}
 */
function decodeHostFunctionParam(param) {
  if (!param || typeof param.value !== "string") return null;
  try {
    const native = scValToNative(xdr.ScVal.fromXDR(param.value, "base64"));
    if (native === undefined || native === null) return null;
    return typeof native === "string" ? native : native.toString();
  } catch (_) {
    return null;
  }
}

/**
 * Shapes a Horizon invoke_host_function operation record into a contract
 * interaction summary.
 *
 * For contract invocations Horizon exposes the call as `parameters`, where the
 * first entry is the contract address and the second is the function symbol.
 * Other host functions (contract upload / creation) have no function symbol,
 * so the host function type is reported instead.
 *
 * @param {object} op - Raw Horizon operation record
 * @returns {{ contractId: string|null, function: string|null, timestamp: string|null,
 *   success: boolean, transactionHash: string, hostFunctionType: string|null }}
 */
function mapContractInteraction(op) {
  const hostFunctionType = op.function
    ? String(op.function).replace(/^HostFunctionType(HostFunctionType)?/, "")
    : null;
  const params = Array.isArray(op.parameters) ? op.parameters : [];
  const isInvoke = hostFunctionType === null || /InvokeContract/i.test(hostFunctionType);

  const contractId = isInvoke ? decodeHostFunctionParam(params[0]) : null;
  const fnName = isInvoke ? decodeHostFunctionParam(params[1]) : null;

  return {
    contractId,
    function: fnName || hostFunctionType,
    timestamp: toISOTimestamp(op.created_at),
    success: op.transaction_successful !== false,
    transactionHash: op.transaction_hash,
    hostFunctionType,
  };
}

const CONTRACT_INTERACTIONS_PAGE_SIZE = 200;
const CONTRACT_INTERACTIONS_MAX_PAGES = 10;

/**
 * GET /account/:id/smart-contract-interactions?limit=20&cursor=...
 *
 * Filters the account's operation history for `invoke_host_function`
 * operations and returns a summarised list of Soroban contract interactions,
 * newest first.
 *
 * Query params:
 *   - limit  (integer, 1–200, default: 20) — maximum interactions to return
 *   - cursor (Horizon paging token)        — continue from a previous response
 *
 * Response:
 *   {
 *     accountId,
 *     interactions: [{ contractId, function, timestamp, success, transactionHash }],
 *     total,   // number of interactions in this page
 *     limit,
 *     cursor   // pass back as ?cursor= for the next page; null when history is exhausted
 *   }
 *
 * @example
 * GET /account/GABC.../smart-contract-interactions?limit=10
 */
router.get("/:id/smart-contract-interactions", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    const { limit, cursor: startCursor } = parsePaginationParams(req.query, 200);

    await withHorizonTiming(req, () => server.loadAccount(id));

    const interactions = [];
    let cursor = startCursor;
    let nextCursor = null;

    for (let page = 0; page < CONTRACT_INTERACTIONS_MAX_PAGES; page++) {
      let query = server
        .operations()
        .forAccount(id)
        .limit(CONTRACT_INTERACTIONS_PAGE_SIZE)
        .order("desc")
        .includeFailed(true);
      if (cursor) query = query.cursor(cursor);

      const response = await withHorizonTiming(req, () => query.call());
      const records = response.records || [];

      for (const op of records) {
        cursor = op.paging_token;
        if (op.type !== "invoke_host_function") continue;
        interactions.push(mapContractInteraction(op));
        if (interactions.length >= limit) break;
      }

      if (interactions.length >= limit) {
        nextCursor = cursor;
        break;
      }
      if (records.length < CONTRACT_INTERACTIONS_PAGE_SIZE) {
        nextCursor = null;
        break;
      }
      // Scan budget exhausted: let the caller resume from where we stopped.
      nextCursor = cursor;
    }

    return success(res, {
      accountId: id,
      interactions,
      total: interactions.length,
      limit,
      cursor: nextCursor || null,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/fee-spending
 *
 * Aggregates network fees paid by an account over a specified time period.
 * Returns total fees in stroops and XLM, average fee per transaction, and a
 * breakdown by operation type.
 *
 * Query params:
 *   - days (integer, 1–90, default: 30) — how many days of history to analyze
 *
 * Response:
 *   {
 *     success: true,
 *     data: {
 *       accountId,
 *       period: { days, startDate, endDate },
 *       totalFeesStroops: "123456",
 *       totalFeesXLM: "0.0123456",
 *       averageFeeXLM: "0.0001000",
 *       transactionCount: 123,
 *       breakdown: [
 *         { operationType: "payment", count: 50, totalFeesXLM: "0.0050000" },
 *         { operationType: "manage_offer", count: 30, totalFeesXLM: "0.0030000" },
 *         ...
 *       ]
 *     }
 *   }
 *
 * Errors:
 *   - 400: InvalidParameter — days is not a valid integer or out of range
 *   - 404: AccountNotFound — account does not exist on the network
 *
 * @example
 * GET /account/GABC.../fee-spending?days=7
 */
router.get("/:id/fee-spending", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // Validate days parameter
    const rawDays = req.query.days;
    let days = 30;
    if (rawDays !== undefined) {
      const parsed = Number(rawDays);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 90) {
        const err = new Error("Parameter 'days' must be an integer between 1 and 90.");
        err.isValidation = true;
        err.status = 400;
        err.field = "days";
        err.receivedValue = rawDays;
        throw err;
      }
      days = parsed;
    }

    // Verify account exists
    await withHorizonTiming(req, () => server.loadAccount(id));

    const now = Date.now();
    const windowStart = now - (days * 24 * 60 * 60 * 1000);
    const startDate = new Date(windowStart).toISOString();
    const endDate = new Date(now).toISOString();

    let totalFeesStroops = 0n;
    let transactionCount = 0;
    const breakdownMap = new Map(); // operationType -> { count, totalFees }
    let cursor;

    // Paginate through transactions
    for (; ;) {
      let query = server
        .transactions()
        .forAccount(id)
        .limit(200)
        .order("desc");

      if (cursor) query = query.cursor(cursor);

      const page = await withHorizonTiming(req, () => query.call());
      const records = page.records || [];

      if (records.length === 0) break;

      for (const tx of records) {
        const createdAt = new Date(tx.created_at).getTime();
        if (Number.isNaN(createdAt)) continue;

        // Stop if we've gone past the time window
        if (createdAt < windowStart) {
          cursor = null; // Signal we're done
          break;
        }

        cursor = tx.paging_token;

        // Only count successful transactions
        if (tx.successful !== true) continue;

        const fee = BigInt(tx.fee_charged || tx.max_fee || 0);
        totalFeesStroops += fee;
        transactionCount++;

        // Get operation details for this transaction
        try {
          const opResponse = await withHorizonTiming(req, () =>
            server.operations().forTransaction(tx.id).limit(200).call()
          );

          for (const op of opResponse.records || []) {
            const opType = op.type || "unknown";
            const existing = breakdownMap.get(opType) || { count: 0, totalFees: 0n };
            existing.count++;
            // Distribute the transaction fee evenly across operations
            existing.totalFees += fee / BigInt(tx.operation_count || 1);
            breakdownMap.set(opType, existing);
          }
        } catch (opErr) {
          // If we can't get operations, just continue (edge case)
          console.error(`Failed to fetch operations for tx ${tx.id}:`, opErr.message);
        }
      }

      // If cursor is null, we've processed all relevant transactions
      if (!cursor || records.length < 200) break;
    }

    // Convert breakdown map to array
    const breakdown = Array.from(breakdownMap.entries())
      .map(([operationType, data]) => ({
        operationType,
        count: data.count,
        totalFeesXLM: stroopsToAmount(data.totalFees),
      }))
      .sort((a, b) => b.count - a.count); // Sort by count descending

    const totalFeesXLM = stroopsToAmount(totalFeesStroops);
    const averageFeeXLM = transactionCount > 0
      ? stroopsToAmount(totalFeesStroops / BigInt(transactionCount))
      : "0.0000000";

    return success(res, {
      accountId: id,
      period: {
        days,
        startDate,
        endDate,
      },
      totalFeesStroops: totalFeesStroops.toString(),
      totalFeesXLM,
      averageFeeXLM,
      transactionCount,
      breakdown,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/self-payment-detection
 *
 * Analyses recent payment history and flags:
 *   - "direct_self"   : sender and recipient share at least one signing key
 *   - "circular_chain": a payment chain that returns value to the originating
 *                       account within 10 hops
 *
 * Response:
 *   { success: true, data: { accountId, selfPaymentsDetected, patterns: [{ type, txHash, amount, asset, timestamp }] } }
 */
router.get("/:id/self-payment-detection", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // Verify account exists and get its signers
    const account = await withHorizonTiming(req, () => server.loadAccount(id));
    const accountSigners = new Set((account.signers || []).map((s) => s.key));

    // Fetch recent payments (up to 200)
    const paymentsResponse = await withHorizonTiming(req, () =>
      server.payments().forAccount(id).limit(200).order("desc").call()
    );
    const payments = paymentsResponse.records || [];

    const patterns = [];

    // Build a map of visited accounts for circular chain detection
    for (const op of payments) {
      if (op.transaction_successful === false) continue;
      if (op.type !== "payment" && op.type !== "path_payment_strict_send" && op.type !== "path_payment_strict_receive") continue;

      const from = op.from || op.funder;
      const to = op.to || op.account;
      if (!from || !to) continue;

      const assetType = op.asset_type || "native";
      const asset = isNativeAsset({ type: assetType })
        ? { code: "XLM", issuer: null, type: "native" }
        : { code: op.asset_code || null, issuer: op.asset_issuer || null, type: assetType };
      const amount = op.amount || op.starting_balance || "0";

      // Direct self-payment: sender and recipient share signing keys
      if (from !== to) {
        try {
          const counterparty = from === id ? to : from;
          const counterpartyAccount = await server.loadAccount(counterparty);
          const counterpartySigners = new Set((counterpartyAccount.signers || []).map((s) => s.key));
          const sharedKeys = [...accountSigners].filter((k) => counterpartySigners.has(k));
          if (sharedKeys.length > 0) {
            patterns.push({
              type: "direct_self",
              txHash: op.transaction_hash,
              amount,
              asset,
              timestamp: op.created_at,
            });
            continue;
          }
        } catch (_) {
          // counterparty not found or unreachable — skip
        }
      }

      // Direct self-payment: sender === recipient
      if (from === id && to === id) {
        patterns.push({
          type: "direct_self",
          txHash: op.transaction_hash,
          amount,
          asset,
          timestamp: op.created_at,
        });
        continue;
      }

      // Circular chain detection: trace payment path up to 10 hops
      if (from === id) {
        // Walk the chain: id → to → ... → id?
        const visited = new Set([id]);
        let current = to;
        let hops = 0;
        let isCircular = false;
        while (hops < 10 && current && !visited.has(current)) {
          visited.add(current);
          hops++;
          // Find an outbound payment from `current` to another account in our payments list
          const next = payments.find(
            (p) =>
              p.transaction_successful !== false &&
              (p.from === current || p.funder === current) &&
              p.transaction_hash !== op.transaction_hash
          );
          if (!next) break;
          const nextTo = next.to || next.account;
          if (nextTo === id) {
            isCircular = true;
            break;
          }
          current = nextTo;
        }
        if (isCircular) {
          patterns.push({
            type: "circular_chain",
            txHash: op.transaction_hash,
            amount,
            asset,
            timestamp: op.created_at,
          });
        }
      }
    }

    return success(res, {
      accountId: id,
      selfPaymentsDetected: patterns.length > 0,
      patterns,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/operation-type-breakdown
 *
 * Returns a breakdown of all operations by type with count and percentage of total.
 * Sorted by count descending.
 *
 * Query params:
 *   - days (integer, 1–90, default: 30) — how many days of history to analyse
 *
 * Response:
 *   { success: true, data: { accountId, totalOperations, breakdown: [{ type, count, percent }] } }
 */
router.get("/:id/operation-type-breakdown", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // Validate ?days= param
    const rawDays = req.query.days;
    let days = 30;
    if (rawDays !== undefined) {
      const parsed = Number(rawDays);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 90) {
        const err = new Error("Query parameter 'days': must be an integer between 1 and 90.");
        err.isValidation = true;
        err.status = 400;
        err.field = "days";
        err.receivedValue = String(rawDays);
        err.expectedFormat = "1–90";
        throw err;
      }
      days = parsed;
    }

    // Verify account exists
    await withHorizonTiming(req, () => server.loadAccount(id));

    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const typeCounts = new Map();
    let cursor;
    const MAX_PAGES = 10;

    for (let page = 0; page < MAX_PAGES; page++) {
      let query = server.operations().forAccount(id).limit(200).order("desc");
      if (cursor) query = query.cursor(cursor);
      const response = await withHorizonTiming(req, () => query.call());
      const records = response.records || [];
      let reachedEnd = false;
      for (const op of records) {
        cursor = op.paging_token;
        if (new Date(op.created_at) < since) {
          reachedEnd = true;
          break;
        }
        const type = op.type || "unknown";
        typeCounts.set(type, (typeCounts.get(type) || 0) + 1);
      }
      if (reachedEnd || records.length < 200) break;
    }

    const totalOperations = [...typeCounts.values()].reduce((s, c) => s + c, 0);

    const breakdown = [...typeCounts.entries()]
      .map(([type, count]) => ({
        type,
        count,
        percent: totalOperations > 0 ? parseFloat(((count / totalOperations) * 100).toFixed(2)) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    return success(res, {
      accountId: id,
      totalOperations,
      breakdown,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

const DATA_ENTRY_HISTORY_PAGE_SIZE = 200;
const DATA_ENTRY_HISTORY_MAX_PAGES = 10;
const DATA_ENTRY_HISTORY_CACHE_TTL = 60; // seconds

/**
 * GET /account/:id/data-entry-history
 *
 * Returns how an account's data entries changed over time, including creation,
 * updates, and removals. Each event shows the entry key, value, operation type,
 * ledger sequence, timestamp, and transaction hash.
 *
 * Query parameters:
 *   - limit (number, 1–200, default: 50) — Maximum number of events to return
 *   - cursor (string, optional) — Pagination cursor
 *   - order (asc|desc, default: desc) — Sort direction
 *   - key (string, optional) — Filter to a specific data entry key
 *   - decoded (boolean, default: true) — Return values UTF-8 decoded (false → base64)
 *
 * Response shape:
 *   {
 *     entries: [
 *       {
 *         type: "created|updated|removed",
 *         key: "setting-name",
 *         value: "decoded_value or base64",
 *         valueEncoding: "utf8|base64",
 *         ledger: 12345,
 *         timestamp: "2024-01-15T10:30:00Z",
 *         transactionHash: "...",
 *       },
 *       ...
 *     ],
 *     meta: {
 *       total: <number>,
 *       partial: <boolean>,  // true if we hit the page limit
 *       nextCursor: <string|null>,
 *     }
 *   }
 *
 * Notes:
 *   - Scans up to 10 pages of effects (200 per page = 2000 max effects checked)
 *   - partial: true means we stopped early; call again with nextCursor to continue
 *   - Invalid account returns 404
 *   - Values are UTF-8 decoded by default; non-UTF-8 values fall back to base64
 *
 * @example
 *   GET /account/GABC.../data-entry-history
 *   GET /account/GABC.../data-entry-history?key=settings&limit=100
 *   GET /account/GABC.../data-entry-history?decoded=false
 */
// ---------------------------------------------------------------------------
// Long-poll change feed (GET /account/:id/changes)
// ---------------------------------------------------------------------------

const LONGPOLL_DEFAULT_POLL_INTERVAL_MS = 2000;
const LONGPOLL_JITTER_RATIO = 0.2;

function parseLongPollPositiveInt(raw, fallback) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
}

function getLongPollConfig() {
  const maxWaitRaw = parseLongPollPositiveInt(
    process.env.LONGPOLL_MAX_WAIT_SECONDS,
    25,
  );
  const maxPerIpRaw = parseLongPollPositiveInt(
    process.env.LONGPOLL_MAX_PER_IP,
    5,
  );
  const maxTotalRaw = parseLongPollPositiveInt(
    process.env.LONGPOLL_MAX_TOTAL,
    200,
  );
  return {
    maxWaitSeconds: maxWaitRaw === null ? 25 : maxWaitRaw,
    maxPerIp: maxPerIpRaw === null ? 5 : maxPerIpRaw,
    maxTotal: maxTotalRaw === null ? 200 : maxTotalRaw,
  };
}

// In-process counters for concurrent long-poll requests.
const longPollActiveByIp = new Map();
let longPollActiveTotal = 0;

function longPollClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
}

function acquireLongPollSlot(ip, config) {
  const currentForIp = longPollActiveByIp.get(ip) || 0;
  if (currentForIp >= config.maxPerIp || longPollActiveTotal >= config.maxTotal) {
    return false;
  }
  longPollActiveByIp.set(ip, currentForIp + 1);
  longPollActiveTotal += 1;
  return true;
}

function releaseLongPollSlot(ip) {
  const currentForIp = longPollActiveByIp.get(ip) || 0;
  if (currentForIp <= 1) {
    longPollActiveByIp.delete(ip);
  } else {
    longPollActiveByIp.set(ip, currentForIp - 1);
  }
  if (longPollActiveTotal > 0) longPollActiveTotal -= 1;
}

function longPollSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      resolve();
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function longPollJitteredInterval() {
  const jitter =
    LONGPOLL_DEFAULT_POLL_INTERVAL_MS * LONGPOLL_JITTER_RATIO * (Math.random() * 2 - 1);
  return Math.max(250, Math.round(LONGPOLL_DEFAULT_POLL_INTERVAL_MS + jitter));
}

/**
 * GET /account/:id/changes
 *
 * Long-poll change feed. Returns effects for the account that occurred after
 * ?cursor=, in ascending order, normalised like the effects endpoint.
 *
 * Query params:
 *   - cursor (string, optional) — effect paging token to resume from; "now"
 *     returns an empty change list plus the latest cursor.
 *   - wait   (integer seconds, default 0, capped by LONGPOLL_MAX_WAIT_SECONDS)
 *
 * Response: { changes, nextCursor, waited }
 */
router.get("/:id/changes", async (req, res, next) => {
  const { id } = req.params;
  let slotAcquired = false;
  let clientIp = null;

  try {
    validateAccountId(id);

    // Long-polls must never be served from cache and must not be cut short by
    // the global request-timeout middleware.
    res.set("Cache-Control", "no-store, no-cache, must-revalidate");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");
    req.skipRequestTimeout = true;
    req.isLongPoll = true;

    const config = getLongPollConfig();

    const rawWait = req.query.wait;
    let waitSeconds = 0;
    if (rawWait !== undefined && rawWait !== "") {
      const parsedWait = Number(rawWait);
      if (!Number.isFinite(parsedWait) || parsedWait < 0) {
        const err = new Error(
          "Query parameter 'wait': must be a non-negative number of seconds.",
        );
        err.isValidation = true;
        err.status = 400;
        err.field = "wait";
        err.receivedValue = String(rawWait);
        err.expectedFormat = "non-negative integer (seconds)";
        throw err;
      }
      waitSeconds = Math.min(Math.floor(parsedWait), config.maxWaitSeconds);
    }

    const rawCursor = req.query.cursor;
    let cursor = null;
    let cursorIsNow = false;
    if (rawCursor !== undefined && rawCursor !== "") {
      const cursorStr = String(rawCursor);
      if (cursorStr.toLowerCase() === "now") {
        cursorIsNow = true;
      } else if (!/^[0-9]+(-[0-9]+)?$/.test(cursorStr)) {
        const err = new Error(
          "Query parameter 'cursor': must be a valid effect paging token or 'now'.",
        );
        err.isValidation = true;
        err.status = 400;
        err.field = "cursor";
        err.receivedValue = cursorStr;
        err.expectedFormat = "effect paging token or 'now'";
        throw err;
      } else {
        cursor = cursorStr;
      }
    }

    clientIp = longPollClientIp(req);
    if (!acquireLongPollSlot(clientIp, config)) {
      const err = new Error("Too many concurrent long-poll requests.");
      err.status = 429;
      err.type = "TooManyLongPolls";
      err.code = "TooManyLongPolls";
      return res.status(429).json({
        success: false,
        error: {
          type: "TooManyLongPolls",
          code: "TooManyLongPolls",
          message: err.message,
        },
      });
    }
    slotAcquired = true;

    // Verify the account exists before waiting.
    await withHorizonTiming(req, () => server.loadAccount(id));

    const startedAt = Date.now();
    const deadline = startedAt + waitSeconds * 1000;

    const abortController = new AbortController();
    let disconnected = false;
    const onClose = () => {
      if (!res.writableEnded) {
        disconnected = true;
        abortController.abort();
      }
    };
    req.on("aborted", onClose);
    res.on("close", onClose);

    const fetchLatestCursor = async () => {
      const page = await withHorizonTiming(req, () =>
        server.effects().forAccount(id).order("desc").limit(1).call(),
      );
      const latest = (page.records || [])[0];
      return latest ? latest.paging_token : null;
    };

    if (cursorIsNow) {
      const latestCursor = await fetchLatestCursor();
      req.off("aborted", onClose);
      res.off("close", onClose);
      return success(res, {
        changes: [],
        nextCursor: latestCursor,
        waited: Date.now() - startedAt,
      });
    }

    let changes = [];
    let nextCursor = cursor;

    const pollOnce = async () => {
      let query = server.effects().forAccount(id).order("asc").limit(200);
      if (cursor) query = query.cursor(cursor);
      const page = await withHorizonTiming(req, () => query.call());
      const records = page.records || [];
      if (records.length > 0) {
        changes = records.map((effect) => normalizeEffect(effect));
        nextCursor = records[records.length - 1].paging_token;
      }
      return records.length > 0;
    };

    // Immediate first poll so changes already present are returned without delay.
    let found = await pollOnce();

    while (!found && !disconnected && Date.now() < deadline) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const sleepMs = Math.min(longPollJitteredInterval(), remaining);
      await longPollSleep(sleepMs, abortController.signal);
      if (disconnected || abortController.signal.aborted) break;
      if (Date.now() >= deadline) break;
      found = await pollOnce();
    }

    req.off("aborted", onClose);
    res.off("close", onClose);

    if (disconnected) {
      return;
    }

    return success(res, {
      changes,
      nextCursor,
      waited: Date.now() - startedAt,
    });
  } catch (err) {
    if (err && err.isValidation) {
      return res.status(400).json({
        success: false,
        error: {
          type: err.type || "ValidationError",
          message: err.message,
        },
      });
    }
    handleAccountNotFound(err, next, id);
  } finally {
    if (slotAcquired && clientIp !== null) {
      releaseLongPollSlot(clientIp);
    }
  }
});

router.get("/:id/data-entry-history", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);

    // Parse pagination parameters
    const rawLimit = req.query.limit || 50;
    const parsed = parseInt(rawLimit, 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: "limit must be an integer between 1 and 200.",
        },
      });
    }
    const limit = parsed;

    const order = validateOrder(req.query.order) || "desc";
    const cursor = req.query.cursor || undefined;
    const keyFilter = req.query.key || undefined;
    const decoded = req.query.decoded !== "false"; // default true

    // Build cache key
    const cacheKey = `account:${id}:data-entry-history:${limit}:${order}:${keyFilter || "all"}`;
    const cached = cacheService.get(cacheKey);
    if (cached !== undefined) {
      res.set("X-Cache", "HIT");
      return success(res, cached);
    }

    // Verify account exists
    try {
      await withHorizonTiming(req, () => server.loadAccount(id));
    } catch (err) {
      if (err && err.response && err.response.status === 404) {
        return handleAccountNotFound(err, next, id);
      }
      throw err;
    }

    // Fetch effects for data_created, data_updated, data_removed
    const entries = [];
    let effectsCursor = cursor;
    let pagesScanned = 0;
    let partial = false;

    while (pagesScanned < DATA_ENTRY_HISTORY_MAX_PAGES && entries.length < limit) {
      let query = server
        .effects()
        .forAccount(id)
        .limit(DATA_ENTRY_HISTORY_PAGE_SIZE)
        .order(order);

      if (effectsCursor) {
        query = query.cursor(effectsCursor);
      }

      const response = await withHorizonTiming(req, () => query.call());
      const records = response.records || [];

      if (records.length === 0) {
        break;
      }

      for (const effect of records) {
        const type = effect.type;

        // Filter for data-related effects
        if (type === "data_created" || type === "data_updated" || type === "data_removed") {
          const entryKey = effect.name || effect.key || null;
          if (!entryKey) continue;

          // Apply key filter if provided
          if (keyFilter && entryKey !== keyFilter) {
            continue;
          }

          // Decode value
          let value = null;
          let valueEncoding = "utf8";

          if (effect.value && (type === "data_created" || type === "data_updated")) {
            try {
              // Try to decode base64 value as UTF-8
              const buffer = Buffer.from(effect.value, "base64");
              const decoded_text = buffer.toString("utf8");

              // Check if it's valid UTF-8 by round-tripping
              if (Buffer.from(decoded_text, "utf8").toString("base64") === effect.value) {
                value = decoded ? decoded_text : effect.value;
                valueEncoding = decoded ? "utf8" : "base64";
              } else {
                // Not valid UTF-8, return as base64
                value = effect.value;
                valueEncoding = "base64";
              }
            } catch (e) {
              // Fall back to base64
              value = effect.value;
              valueEncoding = "base64";
            }
          }

          entries.push({
            type: type === "data_created" ? "created" : type === "data_updated" ? "updated" : "removed",
            key: entryKey,
            value,
            valueEncoding,
            ledger: effect.ledger_sequence || null,
            timestamp: effect.created_at ? toISOTimestamp(effect.created_at) : null,
            transactionHash: effect.transaction_hash || null,
          });

          if (entries.length >= limit) {
            partial = true;
            break;
          }
        }
      }

      // Update cursor for next page
      if (records.length > 0) {
        const lastRecord = records[records.length - 1];
        effectsCursor = lastRecord.paging_token;
      }

      pagesScanned++;

      // If we got fewer records than requested, we've hit the end
      if (records.length < DATA_ENTRY_HISTORY_PAGE_SIZE) {
        break;
      }

      if (partial) {
        break;
      }
    }

    // If we scanned the max pages and still have entries to fetch, mark as partial
    if (pagesScanned >= DATA_ENTRY_HISTORY_MAX_PAGES && entries.length >= limit) {
      partial = true;
    }

    const result = {
      entries: entries.slice(0, limit),
      meta: {
        total: entries.length,
        partial,
        nextCursor: partial && effectsCursor ? effectsCursor : null,
      },
    };

    cacheService.set(cacheKey, result, DATA_ENTRY_HISTORY_CACHE_TTL);
    res.set("X-Cache", "MISS");
    return success(res, result);
  } catch (err) {
    if (err && err.isAccountNotFound) {
      return handleAccountNotFound(err, next, id);
    }
    if (err && err.isValidation) {
      return res.status(400).json({
        success: false,
        error: {
          type: err.type || "ValidationError",
          message: err.message,
        },
      });
    }
    next(err);
  }
});

module.exports = router;

// SHELL_SYNC_MARKER

/**
 * Evaluates claimable balance predicate conditions
 * @param {object} predicate - Predicate object from Horizon
 * @param {number} currentTimeMs - Current time in milliseconds
 * @returns {object} { predicatesMet: string[], predicatesNotMet: string[], claimableAt: string|null }
 */
function evaluateClaimablePredicate(predicate, currentTimeMs) {
  const predicatesMet = [];
  const predicatesNotMet = [];
  let claimableAt = null;

  if (!predicate) {
    predicatesMet.push("unconditional");
    return { predicatesMet, predicatesNotMet, claimableAt };
  }

  const type = predicate.predicate_type;

  if (type === "unconditional" || type === "predicate_unconditional") {
    predicatesMet.push("unconditional");
    return { predicatesMet, predicatesNotMet, claimableAt };
  }

  // Handle time-based predicates
  if (type === "predicate_left_greater" || type === "predicate_left_greater_or_equal") {
    const timestamp = parseInt(predicate.time_bounds?.min_time || 0, 10) * 1000;
    if (currentTimeMs > timestamp || (type === "predicate_left_greater_or_equal" && currentTimeMs >= timestamp)) {
      predicatesMet.push(`time_lock (after ${new Date(timestamp).toISOString()})`);
    } else {
      predicatesNotMet.push(`time_lock (before ${new Date(timestamp).toISOString()})`);
      claimableAt = new Date(timestamp).toISOString();
    }
  }

  if (type === "predicate_right_less" || type === "predicate_right_less_or_equal") {
    const timestamp = parseInt(predicate.time_bounds?.max_time || 0, 10) * 1000;
    if (currentTimeMs < timestamp || (type === "predicate_right_less_or_equal" && currentTimeMs <= timestamp)) {
      predicatesMet.push(`time_window_open (until ${new Date(timestamp).toISOString()})`);
    } else {
      predicatesNotMet.push(`time_window_closed (expired at ${new Date(timestamp).toISOString()})`);
    }
  }

  // Handle composite predicates (and/or)
  if (type === "predicate_and") {
    const left = evaluateClaimablePredicate(predicate.left_predicate, currentTimeMs);
    const right = evaluateClaimablePredicate(predicate.right_predicate, currentTimeMs);
    predicatesMet.push(...left.predicatesMet, ...right.predicatesMet);
    predicatesNotMet.push(...left.predicatesNotMet, ...right.predicatesNotMet);
    if (left.claimableAt || right.claimableAt) {
      claimableAt = new Date(Math.max(
        new Date(left.claimableAt || 0).getTime(),
        new Date(right.claimableAt || 0).getTime()
      )).toISOString();
    }
  }

  if (type === "predicate_or") {
    const left = evaluateClaimablePredicate(predicate.left_predicate, currentTimeMs);
    const right = evaluateClaimablePredicate(predicate.right_predicate, currentTimeMs);
    // For OR, if either side is eligible, it's eligible
    const leftEligible = left.predicatesNotMet.length === 0;
    const rightEligible = right.predicatesNotMet.length === 0;
    if (leftEligible || rightEligible) {
      predicatesMet.push(...(leftEligible ? left.predicatesMet : right.predicatesMet));
    } else {
      predicatesNotMet.push(...left.predicatesNotMet, ...right.predicatesNotMet);
      claimableAt = new Date(Math.min(
        new Date(left.claimableAt || Date.now()).getTime(),
        new Date(right.claimableAt || Date.now()).getTime()
      )).toISOString();
    }
  }

  return { predicatesMet, predicatesNotMet, claimableAt };
}

/**
 * GET /account/:id/claimable-balance-eligibility
 *
 * Returns detailed eligibility breakdown for each claimable balance sponsored to the account.
 * For each balance, explains which predicate conditions are met, which are not, and when
 * a time-locked balance becomes claimable.
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       accountId: <string>,
 *       balances: [
 *         {
 *           balanceId: <string>,
 *           asset: <string>,
 *           amount: <string>,
 *           isEligible: <boolean>,
 *           predicatesMet: <string[]>,
 *           predicatesNotMet: <string[]>,
 *           claimableAt: <ISO8601 string or null>
 *         }
 *       ]
 *     }
 *   }
 *
 * Returns 404 if the account does not exist.
 *
 * @example
 * GET /account/GBRPYHIL2CI3WHZDTOOQFC6EB4CGQG5N3KBI5DOMMZMDBESIOXW32DT/claimable-balance-eligibility
 */
router.get("/:id/claimable-balance-eligibility", async (req, res, next) => {
  try {
    const { id } = req.params;

    // Validate account ID
    const accountIdError = validateAccountId(id);
    if (accountIdError) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: accountIdError,
        },
      });
    }

    // Check if account exists
    await withHorizonTiming(req, () => server.accounts().accountId(id).call());

    // Fetch claimable balances sponsored to this account
    const cbResponse = await withHorizonTiming(req, () =>
      server
        .claimableBalances()
        .claimant(id)
        .order("desc")
        .limit(200)
        .call()
    );

    const balances = (cbResponse.records || []).map((cb) => {
      const currentTimeMs = Date.now();
      const { predicatesMet, predicatesNotMet, claimableAt } = evaluateClaimablePredicate(
        cb.predicate,
        currentTimeMs
      );

      // Determine if eligible (no unsatisfied predicates)
      const isEligible = predicatesNotMet.length === 0;

      // Format asset
      let assetString;
      if (cb.asset === "native") {
        assetString = "XLM";
      } else {
        const [code, issuer] = cb.asset.split(":");
        assetString = `${code}:${issuer}`;
      }

      return {
        balanceId: cb.id,
        asset: assetString,
        amount: cb.amount,
        isEligible,
        predicatesMet,
        predicatesNotMet,
        claimableAt: isEligible ? null : claimableAt,
      };
    });

    const data = {
      accountId: id,
      balances,
    };

    return success(res, data);
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/can-trust/:assetCode/:assetIssuer
 *
 * Answers whether an account can open a trustline for a given asset right now,
 * and what would happen next (issuer authorisation, revocability, clawback).
 *
 * Blockers:
 *   - issuer_missing       — the issuer account does not exist on the network
 *   - already_trusted      — the account already holds a trustline for the asset
 *   - insufficient_reserve — spendable XLM is below one base reserve plus the fee
 *   - subentry_limit       — the account already has 1000 subentries
 *
 * Warnings:
 *   - issuer_must_authorize — the issuer has AUTH_REQUIRED set
 *   - issuer_can_revoke     — the issuer has AUTH_REVOCABLE set
 *   - clawback_enabled      — the issuer has AUTH_CLAWBACK_ENABLED set
 *
 * Returns 400 for a native asset or an invalid asset code/issuer, and 404 when
 * the account does not exist.
 *
 * @example
 *   GET /account/GABC.../can-trust/USDC/GA5Z...
 */
const MAX_SUBENTRIES = 1000;

router.get("/:id/can-trust/:assetCode/:assetIssuer", async (req, res, next) => {
  try {
    const { id, assetCode, assetIssuer } = req.params;
    validateAccountId(id);

    const code = String(assetCode || "").trim();
    const issuer = String(assetIssuer || "").trim();

    if (
      code.toLowerCase() === "xlm" ||
      code.toLowerCase() === "native" ||
      issuer.toLowerCase() === "native"
    ) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: "Native assets cannot be trusted; a trustline is not required for XLM.",
        },
      });
    }

    validateAssetCode(code);
    validateAccountId(issuer);

    const account = await withHorizonTiming(req, () => server.loadAccount(id));

    // Latest ledger supplies the current base reserve.
    let baseReserveStroops = 5000000;
    try {
      const ledgers = await withHorizonTiming(req, () =>
        server.ledgers().order("desc").limit(1).call(),
      );
      const latest = ledgers && ledgers.records && ledgers.records[0];
      if (latest && latest.base_reserve_in_stroops !== undefined) {
        baseReserveStroops = Number(latest.base_reserve_in_stroops);
      } else if (latest && latest.base_reserve !== undefined) {
        baseReserveStroops = Math.round(Number(latest.base_reserve) * 1e7);
      }
    } catch (_) {
      // Fall back to the protocol default base reserve.
    }

    // Base fee (in stroops) for the change_trust operation.
    let baseFeeStroops = 100;
    try {
      const feeStats = await withHorizonTiming(req, () => server.feeStats());
      const fee = Number(
        feeStats && feeStats.last_ledger_base_fee !== undefined
          ? feeStats.last_ledger_base_fee
          : feeStats && feeStats.base_fee,
      );
      if (Number.isFinite(fee) && fee > 0) baseFeeStroops = fee;
    } catch (_) {
      // Fall back to the protocol default base fee.
    }

    const nativeBalance = (account.balances || []).find((b) => isNativeAsset(b));
    const totalXlmStroops = nativeBalance
      ? Math.round(Number(nativeBalance.balance || 0) * 1e7)
      : 0;
    const sellingLiabilitiesStroops = nativeBalance
      ? Math.round(Number(nativeBalance.selling_liabilities || 0) * 1e7)
      : 0;

    const subentryCount = Number(account.subentry_count || 0);
    // An account holds two base reserves (itself + the account entry).
    const minimumReserveStroops =
      baseReserveStroops * 2 + baseReserveStroops * subentryCount;
    const spendableStroops = Math.max(
      0,
      totalXlmStroops - sellingLiabilitiesStroops - minimumReserveStroops,
    );

    const requiredStroops = baseReserveStroops + baseFeeStroops;

    const blockers = [];

    // Issuer must exist.
    let issuerAccount = null;
    try {
      issuerAccount = await withHorizonTiming(req, () => server.loadAccount(issuer));
    } catch (err) {
      if (err && err.response && err.response.status === 404) {
        issuerAccount = null;
      } else if (err && err.isAccountNotFound) {
        issuerAccount = null;
      } else {
        throw err;
      }
    }
    if (!issuerAccount) blockers.push("issuer_missing");

    // Already trusted?
    const alreadyTrusted = (account.balances || []).some(
      (b) =>
        isNonNativeAsset(b) &&
        String(b.asset_code || "").toUpperCase() === code.toUpperCase() &&
        b.asset_issuer === issuer,
    );
    if (alreadyTrusted) blockers.push("already_trusted");

    if (spendableStroops < requiredStroops) blockers.push("insufficient_reserve");
    if (subentryCount >= MAX_SUBENTRIES) blockers.push("subentry_limit");

    const warnings = [];
    const issuerFlags = (issuerAccount && issuerAccount.flags) || {};
    if (issuerFlags.auth_required) warnings.push("issuer_must_authorize");
    if (issuerFlags.auth_revocable) warnings.push("issuer_can_revoke");
    if (issuerFlags.auth_clawback_enabled) warnings.push("clawback_enabled");

    return success(res, {
      canTrust: blockers.length === 0,
      blockers,
      warnings,
      requiredXLM: parseStellarAmount(requiredStroops),
      spendableXLM: parseStellarAmount(spendableStroops),
      issuerRequiresAuthorization: !!issuerFlags.auth_required,
    });
  } catch (err) {
    handleAccountNotFound(err, next, req.params.id);
  }
});

/**
 * GET /account/:id/balance-velocity
 *
 * Analyzes the rate of change in an account's balances over rolling time windows.
 * Tracks how much each asset balance has changed in the last hour, 24 hours, and 7 days.
 * Sets a velocityFlag when the change rate exceeds two standard deviations from the
 * account's historical average (indicating unusual activity).
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       accountId: <string>,
 *       balanceChanges: [
 *         {
 *           asset: <string>,
 *           change1h: <string (7 decimals)>,
 *           change24h: <string (7 decimals)>,
 *           change7d: <string (7 decimals)>,
 *           velocityFlag: <boolean>
 *         }
 *       ]
 *     }
 *   }
 *
 * All change values are formatted as seven-decimal strings and can be negative.
 * velocityFlag is true when |change| > μ + 2σ from historical daily changes.
 * Returns 404 if the account does not exist.
 *
 * @example
 * GET /account/GBRPYHIL2CI3WHZDTOOQFC6EB4CGQG5N3KBI5DOMMZMDBESIOXW32DT/balance-velocity
 */
router.get("/:id/balance-velocity", async (req, res, next) => {
  try {
    const { id } = req.params;

    // Validate account ID
    const accountIdError = validateAccountId(id);
    if (accountIdError) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: accountIdError,
        },
      });
    }

    const cacheKey = `balance-velocity:${id}`;
    const fresh = req.query.fresh === true || req.query.fresh === "true";

    // Check cache first (unless fresh=true)
    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // Check if account exists and get current balances
    let account;
    try {
      account = await withHorizonTiming(req, () => server.accounts().accountId(id).call());
    } catch (err) {
      if (err.status === 404) {
        return res.status(404).json(makeAccountNotFoundError(id));
      }
      throw err;
    }

    const currentBalances = {};

    // Build map of current balances
    account.balances.forEach((balance) => {
      if (balance.asset_type === "native") {
        currentBalances["XLM"] = parseFloat(balance.balance);
      } else {
        const key = `${balance.asset_code}:${balance.asset_issuer}`;
        currentBalances[key] = parseFloat(balance.balance);
      }
    });

    // Fetch payment operations to analyze balance changes
    const now = Date.now();
    const timeWindows = {
      "1h": now - 60 * 60 * 1000,
      "24h": now - 24 * 60 * 60 * 1000,
      "7d": now - 7 * 24 * 60 * 60 * 1000,
    };

    // Fetch payment and path_payment operations
    const paymentsResponse = await withHorizonTiming(req, () =>
      server
        .payments()
        .forAccount(id)
        .order("desc")
        .limit(200)
        .call()
    );

    const payments = paymentsResponse.records || [];
    const balanceChanges = {};

    // Calculate balance changes by asset
    payments.forEach((payment) => {
      const operationTimestamp = new Date(payment.created_at).getTime();

      // Determine asset key
      let assetKey;
      if (payment.asset_type === "native" || payment.asset_code === "XLM") {
        assetKey = "XLM";
      } else {
        assetKey = `${payment.asset_code}:${payment.asset_issuer}`;
      }

      // Initialize asset tracking if needed
      if (!balanceChanges[assetKey]) {
        balanceChanges[assetKey] = {
          change1h: 0,
          change24h: 0,
          change7d: 0,
          dailyChanges: [],
        };
      }

      const amount = parseFloat(payment.amount);
      const isReceived = payment.to === id;
      const change = isReceived ? amount : -amount;

      // Record by time window
      if (operationTimestamp > timeWindows["1h"]) {
        balanceChanges[assetKey].change1h += change;
      }
      if (operationTimestamp > timeWindows["24h"]) {
        balanceChanges[assetKey].change24h += change;
      }
      if (operationTimestamp > timeWindows["7d"]) {
        balanceChanges[assetKey].change7d += change;

        // Track daily change for velocity calculation
        const dayIndex = Math.floor((now - operationTimestamp) / (24 * 60 * 60 * 1000));
        if (!balanceChanges[assetKey].dailyChanges[dayIndex]) {
          balanceChanges[assetKey].dailyChanges[dayIndex] = 0;
        }
        balanceChanges[assetKey].dailyChanges[dayIndex] += change;
      }
    });

    // Calculate velocity flags
    const result = Object.entries(balanceChanges).map(([asset, changes]) => {
      // Compute historical statistics
      const dailyChanges = changes.dailyChanges.filter((c) => c !== undefined);
      let velocityFlag = false;

      if (dailyChanges.length > 1) {
        const mean = dailyChanges.reduce((a, b) => a + b, 0) / dailyChanges.length;
        const variance = dailyChanges.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / dailyChanges.length;
        const stdDev = Math.sqrt(variance);

        // Check if any recent change exceeds mean + 2σ
        const recentChange = changes.change24h;
        velocityFlag = Math.abs(recentChange - mean) > 2 * stdDev;
      }

      return {
        asset,
        change1h: changes.change1h.toFixed(7),
        change24h: changes.change24h.toFixed(7),
        change7d: changes.change7d.toFixed(7),
        velocityFlag,
      };
    });

    const data = {
      accountId: id,
      balanceChanges: result,
    };

    // Cache the result
    cacheService.set(cacheKey, data, cacheTTL.balanceVelocity);
    res.set("X-Cache", "MISS");

    return success(res, data);
  } catch (err) {
    next(err);
  }
});
