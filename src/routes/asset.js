const express = require("express");
const router = express.Router();
const registerParamValidation = require("../middleware/validateRouteParams");
registerParamValidation(router);
const { Asset } = require("@stellar/stellar-sdk");
const { server, NETWORK } = require("../config/stellar");
const cacheService = require("../services/cache");
const { success } = require("../utils/response");
const { assetHoldersRateLimiter } = require("../middleware/rateLimiter");
const normalizeAssetCode = require("../middleware/normalizeAssetCode");
const { validateAccountId, validateAssetCode, validateAsset, validateLimit } = require("../utils/validators");
const { parsePaginationParams } = require("../utils/pagination");
const {
  makeAssetNotFoundError,
  makeAccountNotFoundError,
  makeTomlFetchFailedError,
  makeOrderBookEmptyError,
} = require("../utils/errors");
const cacheTTL = require("../config/cacheConfig");
const { normalizeAsset, normalizeAssetFromString } = require("../utils/asset");
const { fetchNormalisedToml } = require("../utils/tomlResolver");
const { isNativeAsset } = require("../utils/assetHelpers");
const { escapeCsvCell } = require("../utils/csv");
router.use(normalizeAssetCode);

const DEFAULT_ASSET_HOLDERS_CACHE_TTL_MS = 30000;

function toSevenDecimalString(value) {
  const parsed = Number(value ?? 0);
  if (!Number.isFinite(parsed)) return "0.0000000";
  const truncated = Math.floor(parsed * 1e7) / 1e7;
  return truncated.toFixed(7);
}

const BASE_RESERVE = 0.5;

function isFreshRequest(query) {
  return query.fresh === true || query.fresh === "true";
}

function getAssetHoldersCacheTtlSeconds() {
  const parsed = Number.parseInt(process.env.CACHE_TTL_ASSET_HOLDERS_MS, 10);
  const ttlMs = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_ASSET_HOLDERS_CACHE_TTL_MS;
  return ttlMs / 1000;
}

function findAssetBalance(account, assetCode, issuer) {
  return (account.balances || []).find(
    (balance) =>
      balance.asset_code === assetCode && balance.asset_issuer === issuer,
  );
}

function formatAssetHolder(account, assetCode, issuer) {
  const balance = findAssetBalance(account, assetCode, issuer);

  return {
    address: account.id || account.account_id,
    balance: toSevenDecimalString(balance ? balance.balance : "0.0000000"),
  };
}

function getNativeBalance(account) {
  const native = (account.balances || []).find((b) => isNativeAsset(b));
  return native ? parseFloat(native.balance) : 0;
}

function isValidNonNegativeDecimal(value) {
  if (value === undefined || value === null) return false;
  const normalized = String(value).trim();
  return /^\d+(?:\.\d+)?$/.test(normalized);
}

function parseNonNegativeDecimalQueryParam(rawValue, fieldName) {
  if (rawValue === undefined) return null;
  const value = String(rawValue).trim();

  if (value === "" || !isValidNonNegativeDecimal(value)) {
    const err = new Error(
      `Query parameter '${fieldName}': must be a non-negative decimal number.`,
    );
    err.isValidation = true;
    err.status = 400;
    err.field = fieldName;
    err.receivedValue = rawValue !== undefined ? String(rawValue) : rawValue;
    err.expectedFormat = "non-negative decimal string, e.g. 123.45";
    throw err;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    const err = new Error(
      `Query parameter '${fieldName}': must be a non-negative decimal number.`,
    );
    err.isValidation = true;
    err.status = 400;
    err.field = fieldName;
    err.receivedValue = rawValue !== undefined ? String(rawValue) : rawValue;
    err.expectedFormat = "non-negative decimal string, e.g. 123.45";
    throw err;
  }

  return parsed;
}

/**
 * @route GET /asset/:code/:issuer/holders
 * @desc Returns paginated accounts that hold a trustline for a specific asset.
 * @param {string} code - Asset code, e.g. USDC
 * @param {string} issuer - Asset issuer account ID, e.g. GA5ZSEJYB...
 * @param {number} [limit=10] - Maximum number of holders to return.
 * @param {string} [cursor] - Horizon paging cursor for pagination.
 * @param {string} [order=desc] - Sort direction for holders.
 * @param {string} [minBalance] - Optional minimum holder balance filter.
 * @param {string} [maxBalance] - Optional maximum holder balance filter.
 * @param {string} [verified] - If "true", filters to holders with XLM balance above base reserve.
 * @returns {Object[]} List of holders and pagination metadata.
 * @example
 * curl "http://localhost:3000/asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/holders?minBalance=10&maxBalance=100"
 * @example
 * curl "http://localhost:3000/asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/holders?verified=true"
 */
router.get(
  "/:code/:issuer/holders",
  assetHoldersRateLimiter,
  async (req, res, next) => {
    try {
      const { code, issuer } = req.params;
      validateAsset(code, issuer);

      const assetCode = code.toUpperCase();
      const { limit, order, cursor } = parsePaginationParams(req.query);

      const fresh = req.query.fresh === true || req.query.fresh === "true";
      const minBalance = parseNonNegativeDecimalQueryParam(
        req.query.minBalance,
        "minBalance",
      );
      const maxBalance = parseNonNegativeDecimalQueryParam(
        req.query.maxBalance,
        "maxBalance",
      );

      const verified = req.query.verified;
      const isVerifiedFilter = verified === "true";

      if (verified !== undefined && verified !== "true" && verified !== "false") {
        const err = new Error(
          "Query parameter 'verified': must be 'true' or 'false'.",
        );
        err.isValidation = true;
        err.status = 400;
        err.field = "verified";
        err.receivedValue = String(verified);
        err.expectedFormat = "'true' or 'false'";
        throw err;
      }

      if (minBalance !== null && maxBalance !== null && minBalance > maxBalance) {
        const err = new Error(
          "Query parameter 'minBalance' must not be greater than 'maxBalance'.",
        );
        err.isValidation = true;
        err.status = 400;
        err.field = "minBalance";
        err.receivedValue = `${req.query.minBalance}`;
        throw err;
      }

      const skipCache = minBalance !== null || maxBalance !== null || isVerifiedFilter;
      const cacheKey = `asset-holders:${assetCode}:${issuer}:${limit}:${order}:${cursor || ""}`;

      if (!fresh && !skipCache) {
        const cached = cacheService.get(cacheKey);
        if (cached) {
          res.set("X-Cache", "HIT");
          return success(res, cached.holders, { meta: cached.meta });
        }
      }

      let query = server
        .accounts()
        .forAsset(new Asset(assetCode, issuer))
        .limit(limit)
        .order(order);

      if (cursor) query = query.cursor(cursor);

      const accountsResponse = await query.call();
      const records = accountsResponse.records || [];
      const holders = records.map((account) =>
        formatAssetHolder(account, assetCode, issuer),
      );

      const filteredHolders = holders.filter((holder, index) => {
        const balanceValue = Number(holder.balance);
        if (minBalance !== null && balanceValue < minBalance) return false;
        if (maxBalance !== null && balanceValue > maxBalance) return false;
        if (isVerifiedFilter) {
          const nativeBalance = getNativeBalance(records[index]);
          if (nativeBalance <= BASE_RESERVE) return false;
        }
        return true;
      });

      const lastRecord = records[records.length - 1];
      const nextCursor = lastRecord ? lastRecord.paging_token : null;

      const meta = {
        total: filteredHolders.length,
        limit,
        order,
        nextCursor,
        hasMore: filteredHolders.length === limit,
      };

      if (!skipCache) {
        cacheService.set(cacheKey, { holders: filteredHolders, meta }, getAssetHoldersCacheTtlSeconds());
      }

      res.set("X-Cache", "MISS");
      return success(res, filteredHolders, { meta });
    } catch (err) {
      next(err);
    }
  },
);

/* ── Holder snapshot export (issue #1391) ────────────────────────────────── */

/** Horizon page size used while walking the full holder list. */
const SNAPSHOT_PAGE_SIZE = 200;

/** Default cap on exported rows (SNAPSHOT_MAX_ROWS overrides at runtime). */
const SNAPSHOT_DEFAULT_MAX_ROWS = 100000;

/** Default concurrent snapshot exports per client IP. */
const SNAPSHOT_DEFAULT_MAX_CONCURRENT_PER_IP = 1;

/** In-flight snapshot exports keyed by client IP. */
const snapshotInFlightByIp = new Map();

function parseSnapshotPositiveInt(rawValue, fallback) {
  const parsed = Number.parseInt(rawValue, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function getSnapshotMaxRows() {
  return parseSnapshotPositiveInt(
    process.env.SNAPSHOT_MAX_ROWS,
    SNAPSHOT_DEFAULT_MAX_ROWS,
  );
}

function getSnapshotMaxConcurrentPerIp() {
  return parseSnapshotPositiveInt(
    process.env.SNAPSHOT_MAX_CONCURRENT_PER_IP,
    SNAPSHOT_DEFAULT_MAX_CONCURRENT_PER_IP,
  );
}

function parseSnapshotExportFormat(rawValue) {
  if (rawValue === undefined) return "ndjson";
  const format = String(rawValue).toLowerCase();
  if (format !== "ndjson" && format !== "csv") {
    const err = new Error(
      "Query parameter 'format' must be 'ndjson' or 'csv'.",
    );
    err.isValidation = true;
    err.status = 400;
    err.field = "format";
    err.receivedValue = String(rawValue).slice(0, 50);
    err.expectedFormat = "ndjson or csv";
    throw err;
  }
  return format;
}

function acquireSnapshotSlot(ip, maxConcurrent) {
  const inFlight = snapshotInFlightByIp.get(ip) || 0;
  if (inFlight >= maxConcurrent) return false;
  snapshotInFlightByIp.set(ip, inFlight + 1);
  return true;
}

function releaseSnapshotSlot(ip) {
  const inFlight = snapshotInFlightByIp.get(ip) || 0;
  if (inFlight <= 1) snapshotInFlightByIp.delete(ip);
  else snapshotInFlightByIp.set(ip, inFlight - 1);
}

function formatSnapshotHolder(account, assetCode, issuer) {
  const balance = findAssetBalance(account, assetCode, issuer);
  return {
    address: account.id || account.account_id,
    balance: toSevenDecimalString(balance ? balance.balance : "0.0000000"),
    isAuthorized: Boolean(balance && balance.is_authorized),
  };
}

/**
 * Writes one export chunk, honouring Node stream backpressure: when the
 * socket's buffer is full the promise only resolves once "drain" fires (or
 * the response closes, so a disconnect can never wedge the export loop).
 */
function writeSnapshotChunk(res, chunk) {
  return new Promise((resolve) => {
    if (res.destroyed || res.writableEnded) return resolve();
    const finish = () => {
      res.removeListener("drain", finish);
      res.removeListener("close", finish);
      resolve();
    };
    res.once("close", finish);
    if (res.write(chunk)) {
      res.removeListener("close", finish);
      return resolve();
    }
    res.once("drain", finish);
  });
}

function snapshotCsvLine(row) {
  return [row.address, row.balance, row.isAuthorized ? "true" : "false"]
    .map(escapeCsvCell)
    .join(",");
}

/**
 * GET /asset/:code/:issuer/holders/snapshot
 *
 * Streams every holder of an asset as NDJSON (default) or CSV for airdrop and
 * governance snapshots. The issuer's own trustline is excluded, balances are
 * emitted as seven-decimal strings and each row carries `isAuthorized`.
 *
 * Query params:
 *   format     (ndjson|csv, default: ndjson) — output format.
 *   minBalance (non-negative decimal) — drop holders below this balance.
 *   cursor     (paging token) — resume an export truncated at SNAPSHOT_MAX_ROWS.
 *
 * Behaviour:
 *   - Holder pages of 200 are fetched lazily, one at a time, and the loop
 *     stops as soon as the client disconnects.
 *   - Writes apply stream backpressure instead of buffering the whole export.
 *   - SNAPSHOT_MAX_ROWS (default 100000) caps the export; a truncated NDJSON
 *     export ends with a {"_meta":…} line carrying the resume cursor, and a
 *     truncated CSV export reports it in the X-Next-Cursor header.
 *   - CSV cells follow RFC 4180 and neutralise leading =, +, - and @.
 *   - SNAPSHOT_MAX_CONCURRENT_PER_IP (default 1) bounds concurrent exports.
 *   - Responses are never cached (Cache-Control: no-store).
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/holders/snapshot?format=csv&minBalance=10
 */
router.get(
  "/:code/:issuer/holders/snapshot",
  assetHoldersRateLimiter,
  async (req, res, next) => {
    const clientKey = req.ip || "unknown";
    let slotHeld = false;
    let clientGone = false;

    req.on("close", () => {
      clientGone = true;
    });

    const releaseSlot = () => {
      if (!slotHeld) return;
      slotHeld = false;
      releaseSnapshotSlot(clientKey);
    };
    res.on("close", releaseSlot);
    res.on("finish", releaseSlot);

    try {
      const { code, issuer } = req.params;
      validateAsset(code, issuer);

      const assetCode = code.toUpperCase();
      const format = parseSnapshotExportFormat(req.query.format);
      const minBalance = parseNonNegativeDecimalQueryParam(
        req.query.minBalance,
        "minBalance",
      );
      const maxRows = getSnapshotMaxRows();

      const maxConcurrent = getSnapshotMaxConcurrentPerIp();
      if (!acquireSnapshotSlot(clientKey, maxConcurrent)) {
        res.set("Retry-After", "1");
        return res.status(429).json({
          success: false,
          error: {
            type: "SnapshotConcurrencyLimit",
            message: `Only ${maxConcurrent} concurrent holder snapshot export(s) are allowed per client.`,
            retryAfter: 1,
          },
        });
      }
      slotHeld = true;

      const asset = new Asset(assetCode, issuer);
      const fetchPage = (cursor) => {
        let query = server
          .accounts()
          .forAsset(asset)
          .limit(SNAPSHOT_PAGE_SIZE)
          .order("desc");
        if (cursor) query = query.cursor(cursor);
        return query.call();
      };

      const collectPageRows = (records) => {
        const rows = [];
        for (const record of records || []) {
          const row = formatSnapshotHolder(record, assetCode, issuer);
          if (row.address === issuer) continue;
          if (minBalance !== null && Number(row.balance) < minBalance) continue;
          rows.push(row);
        }
        return rows;
      };

      const describePage = (records) => {
        const lastRecord = (records || [])[records ? records.length - 1 : -1];
        return {
          cursor: lastRecord ? lastRecord.paging_token : null,
          full: (records || []).length === SNAPSHOT_PAGE_SIZE,
        };
      };

      // The first page is fetched before headers are written so upstream
      // failures still surface as ordinary JSON errors.
      let page = await fetchPage(null);

      const headers = {
        "Content-Type":
          format === "csv"
            ? "text/csv; charset=utf-8"
            : "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "Content-Disposition": `attachment; filename="holders-${assetCode}.${format}"`,
        "X-Accel-Buffering": "no",
      };

      if (format === "csv") {
        // CSV headers must be final before the body starts, so rows are
        // collected until either the holder list is exhausted or the row cap
        // is reached; only then are head and rows written with backpressure.
        const rows = [];
        let truncated = false;
        let nextCursor = null;

        while (page && !clientGone) {
          const records = page.records || [];
          for (const row of collectPageRows(records)) {
            if (rows.length >= maxRows) break;
            rows.push(row);
          }
          const { cursor: pageCursor, full } = describePage(records);
          if (clientGone) break;
          if (rows.length >= maxRows) {
            if (full && pageCursor) {
              truncated = true;
              nextCursor = pageCursor;
            }
            break;
          }
          if (!full || !pageCursor) break;
          page = await fetchPage(pageCursor);
        }

        if (truncated) headers["X-Next-Cursor"] = nextCursor;
        res.writeHead(200, headers);
        await writeSnapshotChunk(res, "address,balance,isAuthorized\r\n");
        for (const row of rows) {
          if (clientGone) break;
          await writeSnapshotChunk(res, `${snapshotCsvLine(row)}\r\n`);
        }
        return res.end();
      }

      // NDJSON streams one page at a time so upstream fetching stays lazy and
      // stops the moment the client goes away.
      res.writeHead(200, headers);
      let exportedRows = 0;
      let truncated = false;
      let nextCursor = null;

      while (page && !clientGone) {
        const records = page.records || [];
        for (const record of records) {
          if (clientGone) break;
          if (exportedRows >= maxRows) break;
          const row = formatSnapshotHolder(record, assetCode, issuer);
          if (row.address === issuer) continue;
          if (minBalance !== null && Number(row.balance) < minBalance) continue;
          await writeSnapshotChunk(res, `${JSON.stringify(row)}\n`);
          exportedRows += 1;
        }
        if (clientGone) return res.end();

        const { cursor: pageCursor, full } = describePage(records);
        if (exportedRows >= maxRows) {
          if (full && pageCursor) {
            truncated = true;
            nextCursor = pageCursor;
          }
          break;
        }
        if (!full || !pageCursor) break;
        page = await fetchPage(pageCursor);
      }

      if (truncated) {
        await writeSnapshotChunk(
          res,
          `${JSON.stringify({
            _meta: { truncated: true, nextCursor, rowsExported: exportedRows, maxRows },
          })}\n`,
        );
      }
      return res.end();
    } catch (err) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      next(err);
    } finally {
      releaseSlot();
    }
  },
);


/**
 * GET /asset/:code/:issuer
 * Returns metadata and statistics for a Stellar asset.
 *
 * @param {string} code   - Asset code (e.g. USDC)
 * @param {string} issuer - Issuer account public key (G...)
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
 */
router.get("/:code/:issuer", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    validateAsset(code, issuer);

    const assetCode = code.toUpperCase();
    const cacheKey = `asset:${assetCode}:${issuer}`;
    const fresh = isFreshRequest(req.query);

    // Check cache first (unless fresh=true)
    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // OPTIMIZATION: Parallel Horizon calls - fetch asset info and issuer account simultaneously
    // Response time improvement: ~50% faster (from ~400ms to ~200ms)
    const [assetsResponse, issuerAccount] = await Promise.allSettled([
      server.assets().forCode(assetCode).forIssuer(issuer).call(),
      server.loadAccount(issuer),
    ]);

    // Check if asset was found
    if (
      assetsResponse.status === "rejected" ||
      !assetsResponse.value.records ||
      assetsResponse.value.records.length === 0
    ) {
      throw makeAssetNotFoundError(assetCode, issuer, NETWORK);
    }

    const asset = assetsResponse.value.records[0];

    // Extract issuer info if available
    let issuerInfo = null;
    if (issuerAccount.status === "fulfilled") {
      issuerInfo = {
        homeDomain: issuerAccount.value.home_domain || null,
        flags: issuerAccount.value.flags,
        thresholds: issuerAccount.value.thresholds,
      };
    }

    const data = {
      asset: normalizeAsset(asset.asset_code, asset.asset_issuer, asset.asset_type),
      amount: asset.amount,
      numAccounts: asset.num_accounts,
      numClaimableBalances: asset.num_claimable_balances,
      numLiquidityPools: asset.num_liquidity_pools,
      claimableBalancesAmount: asset.claimable_balances_amount,
      liquidityPoolsAmount: asset.liquidity_pools_amount,
      flags: asset.flags,
      issuer: issuerInfo,
    };

    // Cache the response
    cacheService.set(cacheKey, data, cacheTTL.asset);

    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /asset/:code/:issuer/distribution
 * Analyzes the distribution of holders for a Stellar asset.
 * Returns concentration metrics (Top 10/25) and Gini coefficient.
 *
 * @param {string} code   - Asset code (e.g. USDC)
 * @param {string} issuer - Issuer account public key (G...)
 */
router.get("/:code/:issuer/distribution", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    validateAsset(code, issuer);

    const assetCode = code.toUpperCase();
    const topLimit = req.query.limit !== undefined ? validateLimit(req.query.limit, 200) : 10;

    // 1. Verify asset exists and get total holder count
    const assetsResponse = await server
      .assets()
      .forCode(assetCode)
      .forIssuer(issuer)
      .call();

    if (!assetsResponse.records || assetsResponse.records.length === 0) {
      throw makeAssetNotFoundError(assetCode, issuer, NETWORK);
    }

    const asset = assetsResponse.records[0];
    const totalHolders = asset.num_accounts;

    // 2. Fetch top holders (up to 200)
    const accountsResponse = await server
      .accounts()
      .forAsset(new Asset(assetCode, issuer))
      .limit(200)
      .call();

    const records = accountsResponse.records || [];
    if (records.length === 0) {
      return success(res, {
        totalHolders: 0,
        topHolders: [],
        distributionStats: { top10HoldersPercent: 0, top25HoldersPercent: 0, largestHolder: null, smallestHolder: null },
        giniCoefficient: 0,
        top10HoldersPercent: 0,
        top25HoldersPercent: 0,
        largestHolder: null,
        smallestHolder: null,
      });
    }

    // Extract holders with balance, sort descending
    const holdersData = records.map(r => {
      const b = r.balances.find(bal => bal.asset_code === assetCode && bal.asset_issuer === issuer);
      return { address: r.id, balanceNum: parseFloat(b ? b.balance : "0") };
    }).sort((a, b) => b.balanceNum - a.balanceNum);

    const balances = holdersData.map(h => h.balanceNum);
    const totalInFetched = balances.reduce((sum, b) => sum + b, 0);
    const totalAssetSupply = parseFloat(asset.amount || "0");

    // topHolders array limited by ?limit=
    const topHolders = holdersData.slice(0, topLimit).map(h => ({
      address: h.address,
      balance: toSevenDecimalString(h.balanceNum),
    }));

    // Concentration metrics relative to total supply
    const top10Sum = balances.slice(0, 10).reduce((sum, b) => sum + b, 0);
    const top25Sum = balances.slice(0, 25).reduce((sum, b) => sum + b, 0);

    const top10HoldersPercent = totalAssetSupply > 0
      ? parseFloat(((top10Sum / totalAssetSupply) * 100).toFixed(2))
      : 0;
    const top25HoldersPercent = totalAssetSupply > 0
      ? parseFloat(((top25Sum / totalAssetSupply) * 100).toFixed(2))
      : 0;

    const largestHolder = holdersData[0]?.address || null;
    const smallestHolder = holdersData[holdersData.length - 1]?.address || null;

    // Gini Coefficient
    const n = balances.length;
    const sortedAsc = [...balances].sort((a, b) => a - b);
    let cumulativeSum = 0;
    for (let i = 0; i < n; i++) {
      cumulativeSum += (i + 1) * sortedAsc[i];
    }

    const G = totalInFetched > 0
      ? (2 * cumulativeSum) / (n * totalInFetched) - (n + 1) / n
      : 0;
    const giniCoefficient = parseFloat(Math.max(0, G).toFixed(4));

    return success(res, {
      totalHolders,
      topHolders,
      distributionStats: { top10HoldersPercent, top25HoldersPercent, largestHolder, smallestHolder },
      giniCoefficient,
      top10HoldersPercent,
      top25HoldersPercent,
      largestHolder,
      smallestHolder,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /asset/:code/:issuer/liquidity-pools
 * Lists the liquidity pools that contain the specified asset.
 *
 * Query params:
 *   limit  (number, 1–100, default: 20)
 *   cursor (string) — paging token from a previous response
 *
 * Use `XLM/native` for the native asset.
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/liquidity-pools?limit=10
 */
router.get("/:code/:issuer/liquidity-pools", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    const isNative = code.toUpperCase() === "XLM" && issuer.toLowerCase() === "native";
    if (!isNative) validateAsset(code, issuer);

    const assetCode = code.toUpperCase();
    const asset = isNative ? Asset.native() : new Asset(assetCode, issuer);
    const assetString = isNative ? "native" : `${assetCode}:${issuer}`;
    const { limit, cursor } = parsePaginationParams(req.query);

    let query = server.liquidityPools().forAssets(asset).limit(limit);
    if (cursor) query = query.cursor(cursor);
    const response = await query.call();
    const records = response.records || [];

    const formatReserve = (r) => ({
      asset: normalizeAssetFromString(r.asset),
      amount: toSevenDecimalString(r.amount),
    });

    const pools = records
      .filter((p) => (p.reserves || []).some((r) => r.asset === assetString))
      .map((p) => ({
        poolId: p.id,
        fee: p.fee_bp,
        totalShares: toSevenDecimalString(p.total_shares),
        reserveA: formatReserve(p.reserves[0]),
        reserveB: formatReserve(p.reserves[1]),
        totalTrustlines: parseInt(p.total_trustlines || "0", 10),
      }));

    const nextCursor = records.length > 0 ? records[records.length - 1].paging_token || null : null;

    return success(res, { pools, total: pools.length, limit, cursor: nextCursor });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /asset/:code/:issuer/supply
 * Returns full supply breakdown for a Stellar asset.
 *
 * Acceptance Criteria:
 * - Returns { totalSupply, circulatingSupply, lockedInPools, lockedInClaimableBalances, holderCount }
 * - circulatingSupply = totalSupply minus locked amounts (lockedInPools + lockedInClaimableBalances)
 * - Returns 404 if asset not found
 *
 * @param {string} code   - Asset code (e.g. USDC)
 * @param {string} issuer - Issuer account public key (G...)
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/supply
 */
router.get("/:code/:issuer/supply", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    validateAsset(code, issuer);

    const assetCode = code.toUpperCase();

    const assetsResponse = await server
      .assets()
      .forCode(assetCode)
      .forIssuer(issuer)
      .call();

    if (!assetsResponse.records || assetsResponse.records.length === 0) {
      throw makeAssetNotFoundError(assetCode, issuer, NETWORK);
    }

    const asset = assetsResponse.records[0];

    // In Horizon, 'amount' is the total held by all accounts (trustline balances).
    // 'liquidity_pools_amount' is the total held in liquidity pools.
    // 'claimable_balances_amount' is the total held in claimable balances.
    const amount = parseFloat(asset.amount || "0");
    const lockedInPools = parseFloat(asset.liquidity_pools_amount || "0");
    const lockedInClaimableBalances = parseFloat(asset.claimable_balances_amount || "0");

    // Total Supply includes trustline balances, liquidity pools, and claimable balances.
    const totalSupply = amount + lockedInPools + lockedInClaimableBalances;

    // Circulating Supply is what is currently available in accounts (not locked).
    // According to requirement: circulatingSupply = totalSupply - (lockedInPools + lockedInClaimableBalances)
    // which simplifies to 'amount'.
    const circulatingSupply = amount;

    return success(res, {
      totalSupply: totalSupply.toFixed(7),
      circulatingSupply: circulatingSupply.toFixed(7),
      lockedInPools: lockedInPools.toFixed(7),
      lockedInClaimableBalances: lockedInClaimableBalances.toFixed(7),
      holderCount: asset.num_accounts,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /asset/search?code=USDC
 * Searches for all assets matching a given code (across all issuers).
 *
 * Query params:
 *   - code  (string, required)
 *   - limit (number, default: 10)
 *
 * @example
 * GET /asset/search?code=USDC
 */
router.get("/search", async (req, res, next) => {
  try {
    const { code, limit: rawLimit } = req.query;

    if (!code) {
      const err = new Error("Query parameter 'code' is required.");
      err.isValidation = true;
      throw err;
    }

    validateAssetCode(code);
    const assetCode = code.toUpperCase();
    const limit = validateLimit(rawLimit ?? 20);

    const assetsResponse = await server
      .assets()
      .forCode(assetCode)
      .limit(limit)
      .call();

    const assets = assetsResponse.records.map((a) => ({
      asset: normalizeAsset(a.asset_code, a.asset_issuer, a.asset_type),
      amount: a.amount,
      numAccounts: a.num_accounts,
      flags: a.flags,
    }));

    return success(res, {
      items: assets,
      total: assets.length,
      limit,
      cursor: null,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /asset/:code/:issuer/verify
 * Fully verifies a Stellar asset issuer by checking account existence,
 * home_domain, stellar.toml reachability, and asset listing in CURRENCIES.
 *
 * Returns { verified, checks: { accountExists, hasHomeDomain, tomlReachable, listedInToml } }
 * Each check has { passed: boolean, detail: string }
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/verify
 */
router.get("/:code/:issuer/verify", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;

    validateAsset(code, issuer);

    const assetCode = code.toUpperCase();
    const { safeFetchToml } = require("../utils/safeFetch");

    const checks = {
      accountExists: { passed: false, detail: "Account not found on Stellar network." },
      hasHomeDomain: { passed: false, detail: "No home_domain set on issuer account." },
      tomlReachable: { passed: false, detail: "stellar.toml not fetched (home_domain required)." },
      listedInToml: { passed: false, detail: "Asset not listed in CURRENCIES (toml required)." },
    };

    // 1. Account exists
    let issuerAccount;
    try {
      issuerAccount = await server.loadAccount(issuer);
      checks.accountExists = { passed: true, detail: "Issuer account exists on the Stellar network." };
    } catch (err) {
      // All subsequent checks depend on account existing
      return success(res, { verified: false, checks });
    }

    // 2. Has home_domain
    const homeDomain = issuerAccount.home_domain;
    if (!homeDomain) {
      return success(res, { verified: false, checks });
    }
    checks.hasHomeDomain = { passed: true, detail: `home_domain is "${homeDomain}".` };

    // 3. stellar.toml reachable
    const tomlUrl = `https://${homeDomain}/.well-known/stellar.toml`;
    let tomlText;
    try {
      tomlText = await safeFetchToml(homeDomain);
      checks.tomlReachable = { passed: true, detail: `stellar.toml fetched from ${tomlUrl}.` };
    } catch (err) {
      return success(res, { verified: false, checks });
    }

    // 4. Asset listed in CURRENCIES section
    // Parse CURRENCIES entries: look for lines with code and issuer
    const codePattern = new RegExp(`code\\s*=\\s*["']?${assetCode}["']?`, "i");
    const issuerPattern = new RegExp(`issuer\\s*=\\s*["']?${issuer}["']?`, "i");

    // Split into [[CURRENCIES]] blocks and check each
    const blocks = tomlText.split(/\[\[CURRENCIES\]\]/i).slice(1);
    const listed = blocks.some(
      (block) => codePattern.test(block) && issuerPattern.test(block)
    );

    if (listed) {
      checks.listedInToml = { passed: true, detail: `${assetCode} is listed in the CURRENCIES section of stellar.toml.` };
    } else {
      checks.listedInToml = { passed: false, detail: `${assetCode} was not found in the CURRENCIES section of stellar.toml.` };
    }

    const verified = Object.values(checks).every((c) => c.passed);
    return success(res, { verified, checks });
  } catch (err) {
    next(err);
  }
});


/**
 * GET /asset/:code/:issuer/toml
 * Fetches the issuer's stellar.toml file, parses it, and returns the
 * relevant asset metadata in clean JSON format.
 *
 * Returns { code, issuer, name, description, image, anchorAssetType, conditions }
 * Missing optional fields are returned as null.
 * Response is cached with a 5 minute TTL.
 *
 * @param {string} code   - Asset code (e.g. USDC)
 * @param {string} issuer - Issuer account public key (G...)
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/toml
 */
router.get("/:code/:issuer/toml", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    validateAsset(code, issuer);

    const assetCode = code.toUpperCase();
    const cacheKey = `asset-toml:${assetCode}:${issuer}`;
    const fresh = isFreshRequest(req.query);

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    let issuerAccount;
    try {
      issuerAccount = await server.loadAccount(issuer);
    } catch (err) {
      throw makeAccountNotFoundError(issuer, NETWORK);
    }

    const homeDomain = issuerAccount.home_domain;
    if (!homeDomain) {
      throw makeTomlFetchFailedError(issuer);
    }

    let toml;
    try {
      ({ toml } = await fetchNormalisedToml(homeDomain));
    } catch (err) {
      throw makeTomlFetchFailedError(issuer);
    }

    if (!toml) {
      throw makeTomlFetchFailedError(issuer);
    }

    // Find the currency entry for this specific asset
    const currencies = toml.currencies || [];
    const assetEntry = currencies.find(
      (curr) => curr.code === assetCode && curr.issuer === issuer
    );

    // Build the response with asset-specific metadata
    const data = {
      code: assetCode,
      issuer: issuer,
      name: assetEntry?.name || null,
      description: assetEntry?.desc || assetEntry?.description || null,
      image: assetEntry?.image || null,
      anchorAssetType: assetEntry?.asset?.type || null,
      conditions: assetEntry?.conditions || null,
    };

    cacheService.set(cacheKey, data, cacheTTL.toml);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /asset/:code/:issuer/price
 * Returns the current DEX price for an asset quoted in XLM, derived from the
 * live Horizon order book for the ASSET/XLM pair.
 *
 * `bid` is the best price a buyer is currently offering, `ask` is the best
 * price a seller is asking, and `mid` is their midpoint. When only one side of
 * the book has offers, `mid` falls back to that side's price. All three are
 * seven-decimal strings so they can be fed straight back into Stellar
 * operations without precision loss.
 *
 * Responses are cached for 5 seconds by default (CACHE_TTL_ASSET_PRICE_MS).
 *
 * @param {string} code   - Asset code (e.g. USDC)
 * @param {string} issuer - Issuer account public key (G...)
 * @param {string} [fresh] - Query param; "true" bypasses the cache.
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/price
 * // {
 * //   "success": true,
 * //   "data": {
 * //     "asset": { "code": "USDC", "issuer": "GA5Z...", "type": "credit_alphanum4" },
 * //     "quoteAsset": "XLM",
 * //     "bid": "0.1284000",
 * //     "ask": "0.1291000",
 * //     "mid": "0.1287500",
 * //     "priceInXlm": "0.1287500"
 * //   }
 * // }
 */
router.get("/:code/:issuer/price", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    validateAsset(code, issuer);

    const assetCode = code.toUpperCase();
    const cacheKey = `asset-price:${assetCode}:${issuer}`;
    const fresh = isFreshRequest(req.query);

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const asset = new Asset(assetCode, issuer);

    const orderBookResponse = await server
      .orderbook(asset, Asset.native())
      .limit(200)
      .call();

    const bids = orderBookResponse.bids || [];
    const asks = orderBookResponse.asks || [];

    if (bids.length === 0 && asks.length === 0) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(assetCode, "XLM"),
      });
    }

    const bid = bids.length > 0 ? parseFloat(bids[0].price) : null;
    const ask = asks.length > 0 ? parseFloat(asks[0].price) : null;

    // With both sides quoted the mid is their midpoint; with only one side
    // quoted that side is the only price the market is offering.
    const mid = bid !== null && ask !== null ? (bid + ask) / 2 : (bid !== null ? bid : ask);

    const data = {
      asset: normalizeAsset(assetCode, issuer, "credit_alphanum4"),
      quoteAsset: "XLM",
      bid: bid !== null ? bid.toFixed(7) : null,
      ask: ask !== null ? ask.toFixed(7) : null,
      mid: mid.toFixed(7),
      // Retained for backwards compatibility with callers written against the
      // previous path-payment response; always mirrors `mid`.
      priceInXlm: mid.toFixed(7),
    };

    cacheService.set(cacheKey, data, cacheTTL.assetPrice);

    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    if (err.response && err.response.status === 404) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(String(req.params.code).toUpperCase(), "XLM"),
      });
    }
    next(err);
  }
});

/**
 * Resolution map for the holder-growth time series.
 */
const HOLDER_GROWTH_RESOLUTIONS = {
  "7d": { windowMs: 7 * 24 * 60 * 60 * 1000, bucketMs: 24 * 60 * 60 * 1000 },
  "30d": { windowMs: 30 * 24 * 60 * 60 * 1000, bucketMs: 7 * 24 * 60 * 60 * 1000 },
  "90d": { windowMs: 90 * 24 * 60 * 60 * 1000, bucketMs: 7 * 24 * 60 * 60 * 1000 },
};

function aggregateTrustlineGrowth(operations, windowStartMs, bucketMs) {
  const buckets = new Map();

  for (const op of operations) {
    const opTime = new Date(op.created_at).getTime();
    if (!Number.isFinite(opTime) || opTime < windowStartMs) {
      continue;
    }

    const bucketStart = Math.floor(opTime / bucketMs) * bucketMs;
    if (!buckets.has(bucketStart)) {
      buckets.set(bucketStart, {
        bucketStart,
        date: new Date(bucketStart).toISOString(),
        change: 0,
        added: 0,
        removed: 0,
      });
    }

    const bucket = buckets.get(bucketStart);
    if (parseFloat(op.limit) > 0) {
      bucket.change += 1;
      bucket.added += 1;
    } else {
      bucket.change -= 1;
      bucket.removed += 1;
    }
  }

  const sorted = Array.from(buckets.values()).sort(
    (a, b) => a.bucketStart - b.bucketStart,
  );

  let cumulativeHolders = 0;
  return sorted.map((bucket) => {
    cumulativeHolders += bucket.change;
    return {
      date: bucket.date,
      holders: cumulativeHolders,
      change: bucket.change,
      added: bucket.added,
      removed: bucket.removed,
    };
  });
}

/**
 * GET /asset/:code/:issuer/holder-growth
 */
router.get("/:code/:issuer/holder-growth", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    validateAsset(code, issuer);

    const assetCode = code.toUpperCase();
    const asset = new Asset(assetCode, issuer);
    const resolution = req.query.resolution || "30d";

    const resolutions = { "7d": 7, "30d": 30, "90d": 90 };
    const days = resolutions[resolution] || 30;
    const windowStartMs = Date.now() - days * 24 * 60 * 60 * 1000;

    let cursor;
    const growth = [];
    let cumulativeHolders = 0;
    const holderCounts = new Map();

    while (true) {
      let query = server
        .effects()
        .forAsset(asset)
        .order("asc")
        .limit(200);
      if (cursor) query = query.cursor(cursor);

      const response = await query.call();
      const records = response.records || [];
      if (records.length === 0) break;

      for (const effect of records) {
        cursor = effect.paging_token;
        if (effect.type !== "trustline_flags_updated") continue;
        if (effect.asset_issuer !== issuer || effect.asset_code !== assetCode)
          continue;

        const timestamp = new Date(effect.created_at).getTime();
        if (!Number.isFinite(timestamp)) continue;
        if (timestamp < windowStartMs) continue;

        const isAuthorized = effect.new_flags?.authorized === true;
        const isClawbackEnabled = effect.new_flags?.clawback_enabled === true;
        const flagsChanged =
          (effect.new_flags?.authorized !== effect.old_flags?.authorized ||
            effect.new_flags?.clawback_enabled !==
              effect.old_flags?.clawback_enabled) ??
          false;

        if (!isAuthorized && !isClawbackEnabled) cumulativeHolders--;
        else if (flagsChanged && isAuthorized && !holderCounts.has("add"))
          cumulativeHolders++;

        const bucketKey = Math.floor(timestamp / (days * 24 * 60 * 60 * 1000));
        if (!holderCounts.has(bucketKey)) {
          holderCounts.set(bucketKey, { added: 0, removed: 0 });
        }
        const bucket = holderCounts.get(bucketKey);
        if (!isAuthorized) bucket.removed++;
        else bucket.added++;
      }

      if (!response.records?.[response.records.length - 1]?.paging_token)
        break;
    }

    const sortedBuckets = Array.from(holderCounts.entries())
      .sort(([a], [b]) => a - b)
      .map(([bucket, data]) => ({
        timestamp: new Date(bucket * days * 24 * 60 * 60 * 1000).toISOString(),
        change: data.added - data.removed,
        holders: cumulativeHolders,
      }));

    return success(res, {
      asset: { code: assetCode, issuer, type: "credit_alphanum4" },
      resolution,
      growth: sortedBuckets,
    });
  } catch (err) {
    if (err.response?.status === 404) {
      return next(makeAssetNotFoundError(code, issuer, NETWORK));
    }
    next(err);
  }
});

/**
 * GET /asset/:code/:issuer/trading-volume
 *
 * Returns the asset's traded volume, trade count, and distinct traders over
 * the last 24 hours.
 *
 * @param {string} code   - Asset code (e.g. USDC)
 * @param {string} issuer - Issuer account public key (G...)
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/trading-volume
 */
router.get("/:code/:issuer/trading-volume", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    validateAsset(code, issuer);

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const cacheKey = `trading-volume:${code}:${issuer}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const assetCode = code.toUpperCase();
    const asset = new Asset(assetCode, issuer);
    const now = Date.now();
    const windowStart24hMs = now - 24 * 60 * 60 * 1000;
    const windowStart7dMs = now - 7 * 24 * 60 * 60 * 1000;

    const data24h = { volume: 0, tradeCount: 0, traders: new Set() };
    const data7d = { volume: 0, tradeCount: 0, traders: new Set() };

    let cursor;
    let done = false;

    while (!done) {
      let query = server.trades().forAsset(asset).order("desc").limit(200);
      if (cursor) query = query.cursor(cursor);

      const response = await query.call();
      const records = response.records || [];
      if (records.length === 0) break;

      for (const trade of records) {
        cursor = trade.paging_token;
        const timestamp = new Date(trade.ledger_close_time).getTime();
        if (!Number.isFinite(timestamp)) continue;
        if (timestamp < windowStart7dMs) {
          done = true;
          break;
        }

        const isBaseAsset =
          trade.base_asset_code?.toUpperCase() === assetCode &&
          trade.base_asset_issuer === issuer;
        const isCounterAsset =
          trade.counter_asset_code?.toUpperCase() === assetCode &&
          trade.counter_asset_issuer === issuer;
        if (!isBaseAsset && !isCounterAsset) continue;

        const amount = Number(
          isBaseAsset ? trade.base_amount : trade.counter_amount,
        );
        if (!Number.isFinite(amount)) continue;

        // Update 7d data
        data7d.volume += amount;
        data7d.tradeCount += 1;
        if (trade.base_account) data7d.traders.add(trade.base_account);
        if (trade.counter_account) data7d.traders.add(trade.counter_account);

        // Update 24h data if within 24h window
        if (timestamp >= windowStart24hMs) {
          data24h.volume += amount;
          data24h.tradeCount += 1;
          if (trade.base_account) data24h.traders.add(trade.base_account);
          if (trade.counter_account) data24h.traders.add(trade.counter_account);
        }
      }

      if (done || records.length < 200 || !cursor) break;
    }

    const response = {
      code: assetCode,
      issuer,
      volume24h: data24h.volume.toFixed(7),
      volume7d: data7d.volume.toFixed(7),
      tradeCount24h: data24h.tradeCount,
      tradeCount7d: data7d.tradeCount,
      uniqueTraders24h: data24h.traders.size,
    };

    res.set("X-Cache", "MISS");
    cacheService.set(cacheKey, response, cacheTTL.CACHE_TTL_ASSET_TRADING_VOLUME_MS / 1000 || 300);
    return success(res, response);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /asset/:code/:issuer/burn-history
 *
 * Returns a time series of burn events (payments sent to the issuer or burn
 * addresses) with timestamp, amount, burner address, and transaction hash.
 * Includes total lifetime burned amount and 7-day burn rate.
 *
 * Query params:
 *   limit (number, 1–200, default: 50) — maximum number of events to return.
 *   cursor (string, default: null)     — pagination cursor for next page.
 *
 * Response:
 *   {
 *     success: true,
 *     data: {
 *       code: string,
 *       issuer: string,
 *       totalBurned: string    // seven-decimal format
 *       burnRate7d: string     // average daily burn over last 7 days
 *       events: [
 *         {
 *           timestamp: string,
 *           amount: string,
 *           burnerAddress: string,
 *           txHash: string
 *         }
 *       ]
 *     }
 *   }
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/burn-history?limit=50
 */
router.get("/:code/:issuer/burn-history", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    validateAsset(code, issuer);

    const assetCode = code.toUpperCase();
    const rawLimit = req.query.limit;
    const limit = rawLimit !== undefined ? validateLimit(rawLimit, 200) : 50;
    const cursor = req.query.cursor || null;

    const asset = new Asset(assetCode, issuer);
    const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
    let allEvents = [];
    let allBurned = 0;
    let sevenDaysBurned = 0;

    // Query for payments involving this asset
    let query = server
      .payments()
      .forAsset(asset)
      .limit(200)
      .order("desc");
    if (cursor) query = query.cursor(cursor);

    const response = await query.call();
    const records = response.records || [];

    for (const op of records) {
      const isPayment = op.type === "payment";
      const isPathPayment = [
        "path_payment_strict_receive",
        "path_payment_strict_send",
      ].includes(op.type);
      if (!isPayment && !isPathPayment) continue;

      // Determine if this is a burn:
      // A burn happens when the asset is sent TO the issuer
      const to = op.to;
      const amount = op.amount;

      // Check if sent to issuer (self-burn)
      if (to !== issuer) continue;
      if (!amount || Number(amount) <= 0) continue;

      const timestamp = new Date(op.created_at);
      if (Number.isNaN(timestamp.getTime())) continue;

      const burntAmount = Number(amount);
      allBurned += burntAmount;

      if (timestamp.getTime() >= sevenDaysAgoMs) {
        sevenDaysBurned += burntAmount;
      }

      allEvents.push({
        timestamp: timestamp.toISOString(),
        amount: burntAmount.toFixed(7),
        burnerAddress: op.from,
        txHash: op.transaction_hash,
      });
    }

    // Calculate 7-day burn rate (average daily burn)
    const burnRate7d = (sevenDaysBurned / 7).toFixed(7);

    // Return paginated response
    const paginatedEvents = allEvents.slice(0, limit);
    const nextCursor = paginatedEvents.length < allEvents.length
      ? paginatedEvents[paginatedEvents.length - 1]?.txHash || null
      : null;

    const responseData = {
      code: assetCode,
      issuer,
      totalBurned: allBurned.toFixed(7),
      burnRate7d,
      events: paginatedEvents,
    };

    if (nextCursor) {
      res.set("X-Next-Cursor", nextCursor);
    }

    return success(res, responseData);
  } catch (err) {
    next(err);
  }
});

/**
 * Returns the accounts with the highest trading volume for the specified asset
 * in the last 24 hours. Each entry includes the account address, buy volume,
 * sell volume, net volume, and trade count. Traders are ranked by total volume
 * (buyVolume + sellVolume) descending.
 *
 * Query params:
 *   limit (number, 1–50, default: 10) — maximum number of traders to return.
 *   fresh (boolean, default: false)   — bypass the cache when "true".
 *
 * Response:
 *   {
 *     success: true,
 *     data: {
 *       code: string,
 *       issuer: string,
 *       traders: [{ address, buyVolume, sellVolume, netVolume, tradeCount }],
 *       period: string   // ISO 8601 interval: "<windowStart>/<windowEnd>"
 *     }
 *   }
 *
 * Cache TTL: 5 minutes (CACHE_TTL_ASSET_TOP_TRADERS_MS).
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/top-traders?limit=5
 */
router.get("/:code/:issuer/top-traders", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    validateAsset(code, issuer);

    const assetCode = code.toUpperCase();

    // Validate limit: 1–50, default 10
    const rawLimit = req.query.limit;
    const limit = rawLimit !== undefined ? validateLimit(rawLimit, 50) : 10;

    const fresh = isFreshRequest(req.query);
    const cacheKey = `asset-top-traders:${assetCode}:${issuer}:${limit}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const asset = new Asset(assetCode, issuer);
    const windowEndMs = Date.now();
    const windowStartMs = windowEndMs - 24 * 60 * 60 * 1000;

    // Map of accountId → { buyVolume, sellVolume, tradeCount }
    const traderMap = new Map();
    let cursor;
    let done = false;

    while (!done) {
      let query = server.trades().forAsset(asset).order("desc").limit(200);
      if (cursor) query = query.cursor(cursor);

      const response = await query.call();
      const records = response.records || [];
      if (records.length === 0) break;

      for (const trade of records) {
        cursor = trade.paging_token;
        const timestamp = new Date(trade.ledger_close_time).getTime();
        if (!Number.isFinite(timestamp)) continue;

        // Trades are ordered desc; stop once we fall outside the 24h window
        if (timestamp < windowStartMs) {
          done = true;
          break;
        }

        // Determine which side of the trade is our asset
        const isBaseAsset =
          trade.base_asset_code?.toUpperCase() === assetCode &&
          trade.base_asset_issuer === issuer;
        const isCounterAsset =
          trade.counter_asset_code?.toUpperCase() === assetCode &&
          trade.counter_asset_issuer === issuer;

        if (!isBaseAsset && !isCounterAsset) continue;

        // From the perspective of our asset:
        //   base side  → base_account is the seller  (offering the asset)
        //   counter side → counter_account is the buyer (receiving the asset)
        const tradeAmount = Number(
          isBaseAsset ? trade.base_amount : trade.counter_amount,
        );
        const amount = Number.isFinite(tradeAmount) ? tradeAmount : 0;

        const sellerAccount = isBaseAsset ? trade.base_account : trade.counter_account;
        const buyerAccount  = isBaseAsset ? trade.counter_account : trade.base_account;

        if (sellerAccount) {
          if (!traderMap.has(sellerAccount)) {
            traderMap.set(sellerAccount, { buyVolume: 0, sellVolume: 0, tradeCount: 0 });
          }
          const entry = traderMap.get(sellerAccount);
          entry.sellVolume += amount;
          entry.tradeCount += 1;
        }

        if (buyerAccount && buyerAccount !== sellerAccount) {
          if (!traderMap.has(buyerAccount)) {
            traderMap.set(buyerAccount, { buyVolume: 0, sellVolume: 0, tradeCount: 0 });
          }
          const entry = traderMap.get(buyerAccount);
          entry.buyVolume += amount;
          entry.tradeCount += 1;
        }
      }

      if (done || records.length < 200 || !cursor) break;
    }

    // Sort by total volume (buyVolume + sellVolume) descending, then take top `limit`
    const traders = Array.from(traderMap.entries())
      .map(([address, stats]) => ({
        address,
        buyVolume: toSevenDecimalString(stats.buyVolume),
        sellVolume: toSevenDecimalString(stats.sellVolume),
        netVolume: toSevenDecimalString(stats.buyVolume - stats.sellVolume),
        tradeCount: stats.tradeCount,
        // Internal sort key — not included in the response
        _totalVolume: stats.buyVolume + stats.sellVolume,
      }))
      .sort((a, b) => b._totalVolume - a._totalVolume)
      .slice(0, limit)
      .map(({ address, buyVolume, sellVolume, netVolume, tradeCount }) => ({
        address,
        buyVolume,
        sellVolume,
        netVolume,
        tradeCount,
      }));

    const period = `${new Date(windowStartMs).toISOString()}/${new Date(windowEndMs).toISOString()}`;

    const data = {
      code: assetCode,
      issuer,
      traders,
      period,
    };

    cacheService.set(cacheKey, data, cacheTTL.assetTopTraders);

    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /asset/:code/:issuer/holder-growth
 *
 * Returns a time series of unique holder counts at regular intervals, computed
 * from trustline creation and deletion (change_trust) operations. Shows whether
 * adoption is accelerating, stable, or declining.
 *
 * Query params:
 *   resolution (string, "7d" | "30d", default: "30d")
 *   fresh      (boolean, default: false) — bypass the cache when "true".
 *
 * Response:
 *   {
 *     success: true,
 *     data: {
 *       code: string,
 *       issuer: string,
 *       resolution: string,
 *       growth: [{ timestamp: string, holderCount: number, change: number }]
 *     }
 *   }
 *
 * Returns 404 if the asset does not exist on the network.
 * Cache TTL: 5 minutes (CACHE_TTL_ASSET_HOLDER_GROWTH_MS).
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/holder-growth?resolution=7d
 */
router.get("/:code/:issuer/issuance-history", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    validateAsset(code, issuer);

    const assetCode = code.toUpperCase();
    const resolution = req.query.resolution || "30d";

const validResolutions = ["7d", "30d", "90d"];
    if (!validResolutions.includes(resolution)) {
      const err = new Error(`Invalid resolution "${resolution}". Valid options are: ${validResolutions.join(", ")}.`);
      err.isValidation = true;
      err.status = 400;
      err.field = "resolution";
      err.receivedValue = resolution;
      err.expectedFormat = validResolutions.join(", ");
      throw err;
    }

    const cacheKey = `asset-issuance-history:${assetCode}:${issuer}:${resolution}`;
    const fresh = isFreshRequest(req.query);

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // Verify asset exists
    const assetsResponse = await server
      .assets()
      .forCode(assetCode)
      .forIssuer(issuer)
      .call();

    if (!assetsResponse.records || assetsResponse.records.length === 0) {
      throw makeAssetNotFoundError(assetCode, issuer, NETWORK);
    }

    const asset = assetsResponse.records[0];
    const currentSupply = asset.amount;

    const now = Date.now();
    const daysMap = { "7d": 7, "30d": 30, "90d": 90 };
    const days = daysMap[resolution];
    const startTime = now - (days * 24 * 60 * 60 * 1000);

    const effectsResponse = await server
      .effects()
      .forAccount(issuer)
      .order("desc")
      .limit(200)
      .call();

    // Aggregate issuance data
    const issuanceMap = new Map();
    
    for (const effect of effectsResponse.records || []) {
      const timestamp = new Date(effect.created_at).getTime();
      if (!Number.isFinite(timestamp) || timestamp < startTime) continue;
      
      const bucketKey = Math.floor(timestamp / (days * 24 * 60 * 60 * 1000));
      if (!issuanceMap.has(bucketKey)) {
        issuanceMap.set(bucketKey, { issued: 0, revoked: 0, transactions: 0 });
      }
      const bucket = issuanceMap.get(bucketKey);
      
      if (effect.type === "payment" && effect.to === issuer) {
        bucket.issued += parseFloat(effect.amount || 0);
        bucket.transactions += 1;
      } else if (effect.type === "clawback" && effect.from === issuer) {
        bucket.revoked += parseFloat(effect.amount || 0);
        bucket.transactions += 1;
      }
    }

    const sortedBuckets = Array.from(issuanceMap.entries())
      .sort(([a], [b]) => a - b)
      .map(([bucket, data]) => ({
        timestamp: new Date(bucket * days * 24 * 60 * 60 * 1000).toISOString(),
        issued: data.issued.toFixed(7),
        revoked: data.revoked.toFixed(7),
        transactions: data.transactions,
      }));

    const data = {
      issuance: sortedBuckets,
      currentSupply,
      asset: normalizeAsset(assetCode, issuer, "credit_alphanum4"),
      resolution,
      growth,
    };

    cacheService.set(cacheKey, data, cacheTTL.asset);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /asset/:code/:issuer/price-history
 *
 * Returns historical price data for an asset (quoted in XLM) as a time series
 * of OHLC (open-high-low-close) candles derived from DEX trades.
 *
 * Query params:
 *   - resolution (string, default: "24h") — candle interval: "1h", "24h", "7d"
 *   - limit (integer, 1–100, default: 50) — maximum number of candles to return
 *   - fresh (boolean, default: false) — bypass cache when set to "true"
 *
 * Response:
 *   {
 *     success: true,
 *     data: {
 *       asset: { code, issuer, type },
 *       quoteAsset: "XLM",
 *       resolution,
 *       candles: [
 *         {
 *           timestamp,
 *           open: "0.1234567",
 *           high: "0.1345678",
 *           low: "0.1123456",
 *           close: "0.1287654",
 *           volume: "1234.5678900",
 *           trades: 42
 *         },
 *         ...
 *       ]
 *     }
 *   }
 *
 * Errors:
 *   - 400: ValidationError — invalid asset format, resolution, or limit
 *   - 404: AssetNotFound — asset does not exist
 *
 * @example
 * GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/price-history?resolution=1h&limit=24
 */
router.get("/:code/:issuer/price-history", async (req, res, next) => {
  try {
    const { code, issuer } = req.params;
    validateAsset(code, issuer);

    const assetCode = code.toUpperCase();

    // Validate resolution parameter
    const validResolutions = ["1h", "24h", "7d"];
    const resolution = req.query.resolution || "24h";
    
    if (!validResolutions.includes(resolution)) {
      const err = new Error(
        `Invalid resolution "${resolution}". Valid options are: ${validResolutions.join(", ")}`
      );
      err.isValidation = true;
      err.status = 400;
      err.field = "resolution";
      err.receivedValue = resolution;
      err.expectedFormat = validResolutions.join(", ");
      throw err;
    }

    // Validate limit parameter
    const rawLimit = req.query.limit;
    let limit = 50;
    if (rawLimit !== undefined) {
      const parsed = Number(rawLimit);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        const err = new Error("Parameter 'limit' must be an integer between 1 and 100.");
        err.isValidation = true;
        err.status = 400;
        err.field = "limit";
        err.receivedValue = rawLimit;
        throw err;
      }
      limit = parsed;
    }

    const fresh = req.query.fresh === "true";
    const cacheKey = `asset:price-history:${assetCode}:${issuer}:${resolution}:${limit}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // Verify asset exists
    const assetsResponse = await server
      .assets()
      .forCode(assetCode)
      .forIssuer(issuer)
      .limit(1)
      .call();

    if (!assetsResponse.records || assetsResponse.records.length === 0) {
      throw makeAssetNotFoundError(assetCode, issuer, NETWORK);
    }

    // Resolution to milliseconds
    const resolutionMs = {
      "1h": 60 * 60 * 1000,
      "24h": 24 * 60 * 60 * 1000,
      "7d": 7 * 24 * 60 * 60 * 1000,
    };

    const bucketMs = resolutionMs[resolution];
    const now = Date.now();
    const windowStart = now - (limit * bucketMs);

    // Fetch trades for this asset pair
    const asset = new Asset(assetCode, issuer);
    const tradesResponse = await server
      .trades()
      .forAssetPair(asset, Asset.native())
      .order("desc")
      .limit(200)
      .call();

    const trades = tradesResponse.records || [];

    // If no trades, return empty candles array
    if (trades.length === 0) {
      const data = {
        asset: normalizeAsset(assetCode, issuer, "credit_alphanum4"),
        quoteAsset: "XLM",
        resolution,
        candles: [],
      };
      cacheService.set(cacheKey, data, cacheTTL.assetPrice);
      res.set("X-Cache", "MISS");
      return success(res, data);
    }

    // Group trades into buckets
    const buckets = new Map();

    for (const trade of trades) {
      const timestamp = new Date(trade.ledger_close_time).getTime();
      if (Number.isNaN(timestamp) || timestamp < windowStart) continue;

      const bucketKey = Math.floor(timestamp / bucketMs) * bucketMs;
      
      if (!buckets.has(bucketKey)) {
        buckets.set(bucketKey, {
          trades: [],
          volume: 0,
        });
      }

      const bucket = buckets.get(bucketKey);
      const price = parseFloat(trade.price?.n || 0) / parseFloat(trade.price?.d || 1);
      const amount = parseFloat(trade.base_amount || 0);

      bucket.trades.push(price);
      bucket.volume += amount;
    }

    // Convert buckets to OHLC candles
    const candles = Array.from(buckets.entries())
      .map(([timestamp, bucket]) => {
        const prices = bucket.trades;
        const open = prices[prices.length - 1]; // First trade in bucket (reversed)
        const close = prices[0]; // Last trade in bucket
        const high = Math.max(...prices);
        const low = Math.min(...prices);

        return {
          timestamp: new Date(timestamp).toISOString(),
          open: open.toFixed(7),
          high: high.toFixed(7),
          low: low.toFixed(7),
          close: close.toFixed(7),
          volume: bucket.volume.toFixed(7),
          trades: prices.length,
        };
      })
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
      .slice(-limit); // Take only the requested number of candles

    const data = {
      asset: normalizeAsset(assetCode, issuer, "credit_alphanum4"),
      quoteAsset: "XLM",
      resolution,
      candles,
    };

    cacheService.set(cacheKey, data, cacheTTL.assetPrice);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

module.exports = router;

