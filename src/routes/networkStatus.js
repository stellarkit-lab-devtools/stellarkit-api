const express = require("express");
const router = express.Router();
const { server, horizonUrl, NETWORK } = require("../config/stellar");
const { success, toISOTimestamp } = require("../utils/response");
const cacheService = require("../services/cache");
const cacheTTL = require("../config/cacheConfig");
const { fetchNetworkStatus } = require("../utils/mapNetworkStatus");
const { cacheKey: buildCacheKey, isFresh } = require("../utils/cacheKey");
const { singleFlight } = require("../utils/singleFlight");

// Closed ledgers are immutable, so they can be cached for an hour.
const LEDGER_CACHE_TTL = 60 * 60;

/**
 * GET /network-status
 * Returns live Horizon server info mapped to the StellarKit shape:
 * horizonVersion, coreVersion, networkPassphrase, currentLedger,
 * historyLatestLedger, isSynced, plus latest ledger / fee context.
 *
 * Query params:
 *   - fresh (boolean, default: false) — bypasses cache when set to "true"
 *
 * Cached for 10 seconds by default (CACHE_TTL_NETWORK_STATUS_MS).
 *
 * @example
 * GET /network-status
 * GET /network-status?fresh=true
 */
router.get("/", async (req, res, next) => {
  try {
    // No query params affect this response, so every variant (?x=1, ?x=2 ...)
    // collapses onto the single "network-status" entry.
    const cacheKey = buildCacheKey(req, { namespace: "network-status", allowedParams: [] });
    const fresh = isFresh(req);
    const refresh = () => fetchNetworkStatus(server, { network: NETWORK, horizonUrl });

    // Check cache first (unless fresh=true). A fresh request still repopulates
    // the normal key below.
    if (!fresh) {
      const cached = cacheService.getWithRevalidation(
        cacheKey,
        cacheTTL.networkStatus,
        refresh,
      );
      if (cached.value !== undefined) {
        res.set("X-Cache", cached.state);
        return success(res, cached.value);
      }
    }

    // Coalesce concurrent cache misses (and ?fresh=true requests) for the
    // same key into a single Horizon call.
    const data = await singleFlight(cacheKey, async () => {
      const fetched = await refresh();
      cacheService.set(cacheKey, fetched, cacheTTL.networkStatus);
      return fetched;
    });

    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /network-status/:sequence
 * Returns a normalized, immutable ledger record by sequence.
 */
router.get("/:sequence", async (req, res, next) => {
  const { sequence: rawSequence } = req.params;
  if (rawSequence === "ledger-timing") {
    return next();
  }
  if (!/^\d+$/.test(rawSequence) || !Number.isSafeInteger(Number(rawSequence)) || Number(rawSequence) <= 0) {
    return res.status(400).json({
      success: false,
      error: {
        type: "ValidationError",
        message: "Ledger sequence must be a positive integer.",
        field: "sequence",
        receivedValue: rawSequence,
        expectedFormat: "positive integer",
      },
    });
  }

  const sequence = Number(rawSequence);
  const cacheKey = `ledger:${sequence}`;
  const cached = cacheService.get(cacheKey);
  if (cached) {
    res.set("X-Cache", "HIT");
    return success(res, cached);
  }

  try {
    const ledgerResponse = await server.ledgers().ledger(sequence).call();
    const ledger = ledgerResponse.sequence ? ledgerResponse : ledgerResponse.records?.[0];
    if (!ledger) {
      return res.status(404).json({
        success: false,
        error: {
          type: "LedgerNotFound",
          message: `Ledger ${sequence} was not found.`,
        },
      });
    }

    const data = {
      sequence: Number(ledger.sequence),
      hash: ledger.hash,
      previousHash: ledger.prev_hash,
      closedAt: toISOTimestamp(ledger.closed_at),
      protocolVersion: Number(ledger.protocol_version),
      successfulTransactionCount: Number(ledger.successful_transaction_count),
      failedTransactionCount: Number(ledger.failed_transaction_count),
      operationCount: Number(ledger.operation_count),
      baseFeeStroops: Number(ledger.base_fee_in_stroops),
      baseReserveXLM: (Number(ledger.base_reserve_in_stroops) / 10_000_000).toFixed(7),
      maxTxSetSize: Number(ledger.max_tx_set_size),
    };

    cacheService.set(cacheKey, data, LEDGER_CACHE_TTL);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    if (err?.response?.status === 404) {
      return res.status(404).json({
        success: false,
        error: {
          type: "LedgerNotFound",
          message: `Ledger ${sequence} was not found.`,
        },
      });
    }
    return next(err);
  }
});


module.exports = router;
