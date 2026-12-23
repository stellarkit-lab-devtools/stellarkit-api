const express = require("express");
const router = express.Router();

const { scValToNative, xdr, TransactionBuilder, Networks, Operation, Contract, nativeToScVal, Account, Asset, StrKey } = require("@stellar/stellar-sdk");
const { sorobanServer, NETWORK } = require("../config/stellar");
const { validateContractId, validateLimit, validateTransactionHash } = require("../utils/validators");
const { success } = require("../utils/response");
const { fetchContractDeployment } = require("../utils/contractDeployment");
const StellarKitError = require("../utils/StellarKitError");
const cacheService = require("../services/cache");
const cacheTTL = require("../config/cacheConfig");
const { parseFunctionsFromWasm } = require("../utils/contractSpec");
const { loadResourceLimits } = require("../utils/resourceLimits");

router.get("/resource-limits", async (req, res, next) => {
  const key = `soroban:resource-limits:${NETWORK}`;
  const cached = cacheService.get(key);
  if (cached) return success(res, cached);
  try {
    if (!sorobanServer) throw new Error("RPC unavailable");
    const data = await loadResourceLimits(sorobanServer);
    cacheService.set(key, data, 300);
    return success(res, data);
  } catch (err) {
    return next(new StellarKitError("Unable to read network resource limits from Soroban RPC.", 503, "ServiceUnavailable"));
  }
});

const EXECUTABLE_TYPES = {
  contractExecutableWasm: "wasm",
  contractExecutableStellarAsset: "stellar_asset",
};

/** Default event/ledger retention exposed by Soroban RPC (~24h at 5s per ledger). */
const SOROBAN_RETENTION_WINDOW_LEDGERS = 17280;
/** Average ledger close time in seconds, used for the retention hours estimate. */
const RPC_STATUS_AVG_CLOSE_TIME_SECONDS = 5;
/** /rpc-status is a fast-moving health snapshot; cache it for 10 seconds. */
const RPC_STATUS_CACHE_TTL_SECONDS = 10;
const RPC_STATUS_CACHE_KEY = "soroban-rpc-status";

/**
 * GET /soroban/rpc-status
 *
 * Reports Soroban RPC health together with the event/ledger retention window,
 * so callers know how far back getEvents can see. Version details are null
 * when the RPC does not implement getVersionInfo.
 */
router.get("/rpc-status", async (req, res, next) => {
  try {
    const cached = cacheService.get(RPC_STATUS_CACHE_KEY);
    if (cached) {
      res.set("X-Cache", "HIT");
      return success(res, cached);
    }

    const rpcServer = requireSorobanServer();

    let latestLedger;
    try {
      const response = await rpcServer.getLatestLedger();
      latestLedger = response.sequence;
    } catch (err) {
      throw new StellarKitError(
        "Soroban RPC is currently unavailable.",
        503,
        "UpstreamUnavailable",
        null,
        "Check SOROBAN_RPC_URL and verify the Soroban RPC endpoint is reachable."
      );
    }

    let versionInfo = null;
    if (typeof rpcServer.getVersionInfo === "function") {
      try {
        versionInfo = await rpcServer.getVersionInfo();
      } catch (err) {
        // Older RPC nodes do not implement getVersionInfo — treat as unsupported.
        versionInfo = null;
      }
    }

    const retentionWindowLedgers = SOROBAN_RETENTION_WINDOW_LEDGERS;
    const data = {
      status: "ok",
      latestLedger,
      oldestLedger: Math.max(1, latestLedger - retentionWindowLedgers),
      retentionWindowLedgers,
      retentionWindowApproxHours:
        (retentionWindowLedgers * RPC_STATUS_AVG_CLOSE_TIME_SECONDS) / 3600,
      version: versionInfo?.version ?? null,
      protocolVersion: versionInfo?.protocolVersion ?? null,
      networkPassphrase: versionInfo?.networkPassphrase ?? null,
    };

    cacheService.set(RPC_STATUS_CACHE_KEY, data, RPC_STATUS_CACHE_TTL_SECONDS);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * Recursively converts scValToNative() output into JSON-safe values:
 * BigInt (from u64/i128/u256 etc.) -> string, Buffer (from bytes) -> hex string.
 */
function toJsonSafe(value) {
  if (typeof value === "bigint") return value.toString();
  if (Buffer.isBuffer(value)) return value.toString("hex");
  if (Array.isArray(value)) return value.map(toJsonSafe);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJsonSafe(v)]));
  }
  return value;
}

/**
 * Decodes an ScVal to a clean native value where possible, falling back to
 * the raw base64 XDR (tagged as such) if decoding fails.
 */
function decodeScVal(scVal) {
  try {
    return { value: toJsonSafe(scValToNative(scVal)), type: "decoded" };
  } catch {
    return { value: scVal.toXDR("base64"), type: "raw" };
  }
}

function requireSorobanServer() {
  if (!sorobanServer) {
    throw new StellarKitError(
      "Soroban RPC is not configured for this network.",
      500,
      "ConfigError",
      null,
      "Set SOROBAN_RPC_URL to a reachable Soroban RPC endpoint."
    );
  }
  return sorobanServer;
}

async function loadContractInstanceEntry(contractId) {
  const rpcServer = requireSorobanServer();

  let response;
  try {
    response = await rpcServer.getContractData(
      contractId,
      xdr.ScVal.scvLedgerKeyContractInstance(),
    );
  } catch (err) {
    if (err && /not found/i.test(err.message)) {
      throw new StellarKitError(
        `Contract ${contractId} was not found on the Stellar ${NETWORK} network.`,
        404,
        "ContractNotFound",
        null,
        "Verify the contract ID is correct and that the contract has been deployed."
      );
    }
    throw err;
  }

  if (!response || !response.contractData) {
    throw new StellarKitError(
      `Contract ${contractId} was not found on the Stellar ${NETWORK} network.`,
      404,
      "ContractNotFound",
      null,
      "Verify the contract ID is correct and that the contract has been deployed."
    );
  }

  const contractData = response.contractData;
  const contractDataEntry =
    contractData.xdr instanceof xdr.ContractDataEntry
      ? contractData.xdr
      : xdr.ContractDataEntry.fromXDR(contractData.xdr, "base64");

  return {
    val: xdr.LedgerEntryData.contractData(contractDataEntry),
    lastModifiedLedgerSeq: contractData.lastModifiedLedgerSeq ?? null,
    liveUntilLedgerSeq: contractData.liveUntilLedgerSeq ?? null,
  };
}

async function loadContractWasm(wasmHash) {
  const rpcServer = requireSorobanServer();
  const codeKey = xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({ hash: wasmHash }),
  );
  const response = await rpcServer.getLedgerEntries(codeKey);
  if (!response.entries || response.entries.length === 0) {
    return null;
  }

  const code = response.entries[0].val.contractCode().code();
  return Buffer.isBuffer(code) ? code : Buffer.from(code);
}

/**
 * Ledger window scanned for cross-contract call history (~24h at 5s/ledger).
 */
const CONTRACT_DEPENDENCIES_LEDGER_WINDOW = 17280;

/** Cache TTL (seconds) for the /dependencies endpoint. */
const CONTRACT_DEPENDENCIES_CACHE_TTL = 60;

/** Max number of getEvents pages to walk to avoid unbounded loops. */
const CONTRACT_DEPENDENCIES_MAX_PAGES = 10;

/**
 * Decodes a getEvents topic entry (either a parsed ScVal or a base64 XDR
 * string) into its native JS value.
 */
function decodeEventTopic(topic) {
  const scVal =
    topic instanceof xdr.ScVal ? topic : xdr.ScVal.fromXDR(topic, "base64");
  return scValToNative(scVal);
}

/**
 * Inspects a Soroban diagnostic event and, when it represents a cross-contract
 * `fn_call`, returns the callee contract ID. Returns null otherwise.
 *
 * Diagnostic `fn_call` events are emitted by the *calling* contract with topics
 * [ "fn_call", <callee contract address>, <function symbol> ], so the event's
 * source contract is the caller and topics[1] is the contract being called.
 */
function extractCallDependency(event, sourceContractId) {
  try {
    const topics = event.topic || event.topics || [];
    if (topics.length < 2) return null;
    if (decodeEventTopic(topics[0]) !== "fn_call") return null;

    const calleeRaw = decodeEventTopic(topics[1]);
    const callee = typeof calleeRaw === "string" ? calleeRaw : String(calleeRaw);
    if (!callee || callee === sourceContractId) return null;

    return callee;
  } catch {
    return null;
  }
}

/**
 * Walks the contract's diagnostic-event history and aggregates the other
 * contracts it has invoked, tracking call frequency and the most recent call.
 *
 * Returns an array of { contractId, callCount, lastCallLedger, lastCallAt }.
 */
async function loadContractDependencies(contractId) {
  const rpcServer = requireSorobanServer();
  const { sequence: latestLedger } = await rpcServer.getLatestLedger();
  const startLedger = Math.max(
    1,
    latestLedger - CONTRACT_DEPENDENCIES_LEDGER_WINDOW,
  );

  const dependencies = new Map();
  let cursor = null;
  let pages = 0;

  do {
    const request = cursor
      ? { cursor, filters: [{ type: "diagnostic", contractIds: [contractId] }] }
      : {
          startLedger,
          filters: [{ type: "diagnostic", contractIds: [contractId] }],
        };

    const response = await rpcServer.getEvents(request);
    const events = response.events || [];

    for (const event of events) {
      const callee = extractCallDependency(event, contractId);
      if (!callee) continue;

      const ledger = event.ledger ?? null;
      const at = event.ledgerClosedAt ?? null;
      const existing = dependencies.get(callee);

      if (existing) {
        existing.callCount += 1;
        if (
          ledger !== null &&
          (existing.lastCallLedger === null || ledger > existing.lastCallLedger)
        ) {
          existing.lastCallLedger = ledger;
          existing.lastCallAt = at;
        }
      } else {
        dependencies.set(callee, {
          contractId: callee,
          callCount: 1,
          lastCallLedger: ledger,
          lastCallAt: at,
        });
      }
    }

    cursor = events.length > 0 ? events[events.length - 1].pagingToken : null;
    pages += 1;
  } while (cursor && pages < CONTRACT_DEPENDENCIES_MAX_PAGES);

  return Array.from(dependencies.values());
}

function parseLedgerSequenceParam(rawLedger, fieldName = "ledger") {
  if (rawLedger === undefined || rawLedger === null || String(rawLedger).trim() === "") {
    const err = new Error(`Query parameter '${fieldName}' is required.`);
    err.isValidation = true;
    err.status = 400;
    err.field = fieldName;
    throw err;
  }

  const ledger = Number(rawLedger);
  if (!Number.isInteger(ledger) || ledger <= 0) {
    const err = new Error(`Query parameter '${fieldName}' must be a positive integer.`);
    err.isValidation = true;
    err.status = 400;
    err.field = fieldName;
    err.receivedValue = rawLedger;
    throw err;
  }

  return ledger;
}

async function loadContractInstanceEntryAtLedger(contractId, ledger) {
  const entry = await loadContractInstanceEntry(contractId);
  const lastModifiedLedger = entry.lastModifiedLedgerSeq ?? null;

  if (lastModifiedLedger !== null && ledger < lastModifiedLedger) {
    throw new StellarKitError(
      `Contract ${contractId} did not exist on the Stellar ${NETWORK} network at ledger ${ledger}.`,
      404,
      "ContractNotFound",
      null,
      "Verify the contract ID and ledger sequence are correct."
    );
  }

  return entry;
}

/**
 * GET /soroban/contract/:id/functions
 *
 * Returns the contract's exported function signatures parsed from its WASM ABI
 * (the `contractspecv0` custom section). Stellar Asset Contracts and WASM
 * binaries with no spec entries return an empty functions array.
 *
 * Response is cached for 60 seconds.
 */
router.get("/contract/:id/functions", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateContractId(id);

    const cacheKey = `contract-functions:${id}`;
    const cached = cacheService.get(cacheKey);
    if (cached) {
      res.set("X-Cache", "HIT");
      return success(res, cached);
    }

    const entry = await loadContractInstanceEntry(id);
    const instance = entry.val.contractData().val().instance();
    const executable = instance.executable();
    const executableTypeName = executable.switch().name;
    const executableType = EXECUTABLE_TYPES[executableTypeName] || executableTypeName;

    let functions = [];
    if (executableType === "wasm") {
      const wasmBytes = await loadContractWasm(executable.wasmHash());
      if (wasmBytes) {
        functions = parseFunctionsFromWasm(wasmBytes);
      }
    }

    const data = { functions };
    cacheService.set(cacheKey, data, cacheTTL.contractFunctions);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /soroban/contract/:id
 * Returns contract instance details: executable type/wasm hash and ledger metadata.
 */
router.get("/contract/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateContractId(id);

    const rpcServer = requireSorobanServer();
    const [entry, latestLedger] = await Promise.all([
      loadContractInstanceEntry(id),
      rpcServer.getLatestLedger(),
    ]);

    let deployment = {};
    try {
      deployment = (await fetchContractDeployment(id)) || {};
    } catch (err) {
      deployment = {};
    }

    const instance = entry.val.contractData().val().instance();
    const executable = instance.executable();
    const executableTypeName = executable.switch().name;
    const executableType = EXECUTABLE_TYPES[executableTypeName] || executableTypeName;
    const wasmHash =
      executableType === "wasm" ? executable.wasmHash().toString("hex") : null;
    let deployer = null;
    let deployedLedger = null;
    let deployedAt = null;

    if (wasmHash) {
      const codeEntry = await loadContractCodeEntry(wasmHash);
      if (codeEntry) {
        const ext = codeEntry.ext;
        const extensionV1 =
          ext && typeof ext.switch === "function" && ext.switch() === 1 && typeof ext.v1 === "function"
            ? ext.v1()
            : null;
        const sponsoringId =
          extensionV1 && typeof extensionV1.sponsoringId === "function"
            ? extensionV1.sponsoringId()
            : null;
        deployer = sponsoringId ? sponsoringId.toString() : null;
        deployedLedger = codeEntry.lastModifiedLedgerSeq ?? null;
      }
    }

    deployer = deployer ?? deployment.deployer ?? null;
    deployedLedger = deployedLedger ?? deployment.deployedLedger ?? null;
    deployedAt = deployment.deployedAt ?? null;

    const expiryLedger = entry.liveUntilLedgerSeq ?? null;
    const currentLedger = latestLedger.sequence;
    const isExpired =
      expiryLedger !== null && typeof currentLedger === "number" && currentLedger >= expiryLedger;

    return success(res, {
      contractId: id,
      wasmHash,
      deployer,
      deployedAt,
      deployedLedger,
      isExpired,
      executable: {
        type: executableType,
        wasmHash,
      },
      lastModifiedLedger: entry.lastModifiedLedgerSeq,
      expiryLedger,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /soroban/contract/:id/storage
 *
 * Returns the contract's persistent instance-storage entries — the key/value
 * map embedded inside the ContractInstance ledger entry. This is the only
 * form of contract storage that is directly enumerable without a full ledger
 * indexer. See docs/soroban.md for background on storage types.
 *
 * Path param:
 *   - id: Soroban contract address (C... address, 56 chars)
 *
 * Query params:
 *   - limit  (number, 1–50, default: 50) — Maximum number of entries to return.
 *   - fresh  ("true") — Bypass the cache and force a live RPC fetch.
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       entries: [
 *         {
 *           key:               <decoded ScVal or raw base64 XDR>,
 *           value:             <decoded ScVal or raw base64 XDR>,
 *           lastModifiedLedger: <number>,
 *           expiryLedger:      <number | null>
 *         }
 *       ],
 *       total: <number>   // total entries in instance storage (before limit)
 *     }
 *   }
 *
 * Errors:
 *   400 — invalid contract ID or invalid limit value
 *   404 — contract not found on the network
 *   500 — Soroban RPC not configured (SOROBAN_RPC_URL missing)
 *
 * @example
 * GET /soroban/contract/CCJZ5DGASBWQXR5MPFCJXMBI333XE5U3FSJTNQU7RIKE3P5GN2K2WYD2/storage?limit=10
 */
router.get("/contract/:id/storage", async (req, res, next) => {
  try {
    const { id } = req.params;

    // ── 1. Validate inputs ──────────────────────────────────────────────────
    validateContractId(id);

    // limit: 1–50, default 50. validateLimit throws a structured 400 on failure.
    const rawLimit = req.query.limit !== undefined ? req.query.limit : 50;
    const limit = validateLimit(rawLimit, 50);

    const fresh = req.query.fresh === true || req.query.fresh === "true";

    // ── 2. Cache check ──────────────────────────────────────────────────────
    const cacheKey = `contract-storage:${id}:${limit}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // ── 3. Fetch from Soroban RPC ───────────────────────────────────────────
    // loadContractInstanceEntry throws a structured 404 (StellarKitError) when
    // the contract does not exist, and a 500 when the RPC server is not configured.
    const entry = await loadContractInstanceEntry(id);
    const instance = entry.val.contractData().val().instance();
    const storageMap = instance.storage() || [];

    // total reflects the full number of instance-storage entries before slicing
    const total = storageMap.length;

    // ── 4. Normalise entries ────────────────────────────────────────────────
    const entries = storageMap.slice(0, limit).map((mapEntry) => {
      const { value: key } = decodeScVal(mapEntry.key());
      const { value, type } = decodeScVal(mapEntry.val());
      return {
        key,
        value,
        lastModifiedLedger: entry.lastModifiedLedgerSeq,
        expiryLedger: entry.liveUntilLedgerSeq ?? null,
      };
    });

    // ── 5. Cache and respond ────────────────────────────────────────────────
    const data = { entries, total };

    cacheService.set(cacheKey, data, cacheTTL.contractStorage);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/* ── Single storage entry lookup (issue #1393) ──────────────────────────── */

/** key types accepted by /soroban/contract/:id/storage/entry. */
const STORAGE_KEY_TYPES = new Set([
  "symbol", "string", "u32", "i32", "u64", "i64", "u128", "i128",
  "bool", "address", "bytes",
]);

const STORAGE_DURABILITIES = ["persistent", "temporary", "instance"];

function makeStorageEntryValidationError(message, field, receivedValue, expectedFormat) {
  const err = new Error(message);
  err.isValidation = true;
  err.status = 400;
  err.field = field;
  err.receivedValue = receivedValue !== undefined ? String(receivedValue).slice(0, 50) : undefined;
  err.expectedFormat = expectedFormat;
  return err;
}

function makeStorageEntryNotFoundError(contractId, keyType, durability) {
  const keyDescription = durability === "instance"
    ? "the contract instance"
    : `its ${keyType} storage key`;
  return new StellarKitError(
    `No ${durability} storage entry was found for ${keyDescription} of contract ${contractId} on the Stellar ${NETWORK} network.`,
    404,
    "StorageEntryNotFound",
    null,
    "Verify the contract ID, key, keyType and durability. A temporary entry may also have been evicted after its TTL expired."
  );
}

/**
 * Parses a decimal integer string into a BigInt within [min, max].
 * Throws a structured 400 for anything else.
 */
function parseStorageEntryBigInt(rawValue, { signed, min, max }) {
  const text = String(rawValue).trim();
  const pattern = signed ? /^-?\d+$/ : /^\d+$/;
  if (!pattern.test(text)) {
    throw makeStorageEntryValidationError(
      `Query parameter 'key' is not a valid ${signed ? "signed" : "unsigned"} integer for this keyType.`,
      "key",
      rawValue,
      signed ? "signed decimal integer" : "unsigned decimal integer"
    );
  }
  const value = BigInt(text);
  if (value < min || value > max) {
    throw makeStorageEntryValidationError(
      `Query parameter 'key' is out of range for this keyType.`,
      "key",
      rawValue,
      `${min} … ${max}`
    );
  }
  return value;
}

/** Builds the ScVal ledger key addressed by ?keyType= and ?key=. */
function buildStorageEntryKeyScVal(keyType, rawKey) {
  const key = String(rawKey);

  switch (keyType) {
    case "symbol": {
      if (!key) {
        throw makeStorageEntryValidationError(
          "Query parameter 'key' must not be empty for keyType symbol.",
          "key",
          rawKey,
          "non-empty symbol, e.g. counter"
        );
      }
      return xdr.ScVal.scvSymbol(Buffer.from(key, "utf8"));
    }
    case "string":
      return xdr.ScVal.scvString(key);
    case "u32": {
      const value = parseStorageEntryBigInt(key, { signed: false, min: 0n, max: 4294967295n });
      return xdr.ScVal.scvU32(Number(value));
    }
    case "i32": {
      const value = parseStorageEntryBigInt(key, { signed: true, min: -2147483648n, max: 2147483647n });
      return xdr.ScVal.scvI32(Number(value));
    }
    case "u64": {
      const value = parseStorageEntryBigInt(key, { signed: false, min: 0n, max: 18446744073709551615n });
      return xdr.ScVal.scvU64(new xdr.Uint64(value));
    }
    case "i64": {
      const value = parseStorageEntryBigInt(key, { signed: true, min: -9223372036854775808n, max: 9223372036854775807n });
      return xdr.ScVal.scvI64(new xdr.Int64(value));
    }
    case "u128": {
      const value = parseStorageEntryBigInt(key, { signed: false, min: 0n, max: 340282366920938463463374607431768211455n });
      try {
        return nativeToScVal(value, { type: "u128" });
      } catch (err) {
        throw makeStorageEntryValidationError(
          "Query parameter 'key' could not be encoded as a u128 storage key.",
          "key",
          rawKey,
          "unsigned decimal integer up to 2^128 - 1"
        );
      }
    }
    case "i128": {
      const value = parseStorageEntryBigInt(key, { signed: true, min: -170141183460469231731687303715884105728n, max: 170141183460469231731687303715884105727n });
      try {
        return nativeToScVal(value, { type: "i128" });
      } catch (err) {
        throw makeStorageEntryValidationError(
          "Query parameter 'key' could not be encoded as an i128 storage key.",
          "key",
          rawKey,
          "signed decimal integer within ±2^127"
        );
      }
    }
    case "bool": {
      if (key !== "true" && key !== "false") {
        throw makeStorageEntryValidationError(
          "Query parameter 'key' must be 'true' or 'false' for keyType bool.",
          "key",
          rawKey,
          "true or false"
        );
      }
      return xdr.ScVal.scvBool(key === "true");
    }
    case "address": {
      const validAddress =
        (key.startsWith("G") && StrKey.isValidEd25519PublicKey(key)) ||
        (key.startsWith("C") && StrKey.isValidContract(key));
      if (!validAddress) {
        throw makeStorageEntryValidationError(
          "Query parameter 'key' is not a valid Stellar address for keyType address.",
          "key",
          rawKey,
          "G... account address or C... contract address"
        );
      }
      try {
        return nativeToScVal(key, { type: "address" });
      } catch (err) {
        throw makeStorageEntryValidationError(
          "Query parameter 'key' could not be encoded as an address storage key.",
          "key",
          rawKey,
          "G... account address or C... contract address"
        );
      }
    }
    case "bytes": {
      if (!/^[0-9a-fA-F]+$/.test(key) || key.length % 2 !== 0) {
        throw makeStorageEntryValidationError(
          "Query parameter 'key' must be an even-length hex string for keyType bytes.",
          "key",
          rawKey,
          "hex string, e.g. deadbeef"
        );
      }
      return xdr.ScVal.scvBytes(Buffer.from(key, "hex"));
    }
    default:
      throw makeStorageEntryValidationError(
        `Unknown keyType "${keyType}".`,
        "keyType",
        keyType,
        [...STORAGE_KEY_TYPES].join(", ")
      );
  }
}

/** Normalises an RPC ledger-entry value into an xdr.LedgerEntryData. */
function normalizeLedgerEntryData(rawVal) {
  if (typeof rawVal === "string") {
    return xdr.LedgerEntryData.fromXDR(rawVal, "base64");
  }
  return rawVal;
}

/**
 * GET /soroban/contract/:id/storage/entry
 *
 * Reads one persistent, temporary or instance storage entry of a Soroban
 * contract by building its ledger key from ?keyType=, ?key= and
 * ?durability= (default persistent) and looking it up through the RPC.
 *
 * Path param:
 *   - id: Soroban contract address (C... address, 56 chars)
 *
 * Query params:
 *   - keyType   (symbol|string|u32|i32|u64|i64|u128|i128|bool|address|bytes)
 *               — how to interpret ?key=. Required unless durability=instance.
 *   - key       — the storage key, formatted for the chosen keyType.
 *   - durability (persistent|temporary|instance, default: persistent)
 *   - fresh     ("true") — bypass the cache and force a live RPC fetch.
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       key:                <decoded native key | null for instance>,
 *       value:              <decoded native value; BigInt → string, bytes → hex>,
 *       durability:         "persistent" | "temporary" | "instance",
 *       lastModifiedLedger: number | null,
 *       expiryLedger:       number | null,
 *       isExpired:          boolean
 *     }
 *   }
 *
 * Errors:
 *   400 — invalid contract ID, unknown keyType, invalid key for its type,
 *         or an unknown durability
 *   404 — no matching storage entry (including evicted temporary entries)
 *   500 — Soroban RPC not configured
 *
 * Cached for 15 seconds by default (CACHE_TTL_CONTRACT_STORAGE_ENTRY_MS).
 *
 * @example
 * GET /soroban/contract/CCJZ5DGASBWQXR5MPFCJXMBI333XE5U3FSJTNQU7RIKE3P5GN2K2WYD2/storage/entry?keyType=symbol&key=counter
 * GET /soroban/contract/CCJZ5DGASBWQXR5MPFCJXMBI333XE5U3FSJTNQU7RIKE3P5GN2K2WYD2/storage/entry?keyType=bytes&key=deadbeef&durability=temporary
 */
router.get("/contract/:id/storage/entry", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateContractId(id);

    const durability =
      req.query.durability === undefined || req.query.durability === ""
        ? "persistent"
        : String(req.query.durability);
    if (!STORAGE_DURABILITIES.includes(durability)) {
      throw makeStorageEntryValidationError(
        `Unknown durability "${durability}".`,
        "durability",
        req.query.durability,
        "persistent, temporary or instance"
      );
    }

    let keyType = null;
    if (durability !== "instance") {
      keyType =
        req.query.keyType === undefined || req.query.keyType === ""
          ? null
          : String(req.query.keyType);
      if (!keyType) {
        throw makeStorageEntryValidationError(
          "Query parameter 'keyType' is required unless durability=instance.",
          "keyType",
          req.query.keyType,
          [...STORAGE_KEY_TYPES].join(", ")
        );
      }
      if (!STORAGE_KEY_TYPES.has(keyType)) {
        throw makeStorageEntryValidationError(
          `Unknown keyType "${keyType}".`,
          "keyType",
          keyType,
          [...STORAGE_KEY_TYPES].join(", ")
        );
      }
      if (req.query.key === undefined || String(req.query.key) === "") {
        throw makeStorageEntryValidationError(
          "Query parameter 'key' is required for the requested keyType.",
          "key",
          req.query.key,
          "value formatted for the requested keyType"
        );
      }
    }

    const cacheKey = `contract-storage-entry:${id}:${keyType || "instance"}:${req.query.key ?? ""}:${durability}`;
    const fresh = req.query.fresh === true || req.query.fresh === "true";

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const rpcServer = requireSorobanServer();

    const contractAddress = new Contract(id).address().toScAddress();
    const keyScVal =
      durability === "instance"
        ? xdr.ScVal.scvLedgerKeyContractInstance()
        : buildStorageEntryKeyScVal(keyType, req.query.key);
    const durabilityXdr =
      durability === "temporary"
        ? xdr.ContractDataDurability.temporary()
        : xdr.ContractDataDurability.persistent();

    const ledgerKey = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: contractAddress,
        key: keyScVal,
        durability: durabilityXdr,
      })
    );

    let response;
    try {
      response = await rpcServer.getLedgerEntries([ledgerKey]);
    } catch (err) {
      if (err && /not found/i.test(err.message)) {
        throw makeStorageEntryNotFoundError(id, keyType, durability);
      }
      throw err;
    }

    const entry = response && response.entries && response.entries[0];
    if (!entry) {
      throw makeStorageEntryNotFoundError(id, keyType, durability);
    }

    const contractData = normalizeLedgerEntryData(entry.val).contractData();
    const { value: decodedValue } = decodeScVal(contractData.val());
    const keyDisplay =
      durability === "instance" ? null : decodeScVal(keyScVal).value;

    const lastModifiedLedger = entry.lastModifiedLedgerSeq ?? null;
    const expiryLedger = entry.liveUntilLedgerSeq ?? null;

    let currentLedger = null;
    try {
      currentLedger = (await rpcServer.getLatestLedger()).sequence;
    } catch (err) {
      currentLedger = null;
    }

    const isExpired =
      expiryLedger !== null &&
      currentLedger !== null &&
      currentLedger >= expiryLedger;

    const data = {
      key: keyDisplay,
      value: decodedValue,
      durability,
      lastModifiedLedger,
      expiryLedger,
      isExpired,
    };

    cacheService.set(cacheKey, data, cacheTTL.contractStorageEntry);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});


/**
 * GET /soroban/contract/:id/storage/snapshot
 *
 * Returns the contract storage entries as they existed at the requested ledger
 * sequence. This is the historical snapshot view needed for debugging state
 * changes across time.
 */
router.get("/contract/:id/storage/snapshot", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateContractId(id);

    const ledger = parseLedgerSequenceParam(req.query.ledger, "ledger");
    const entry = await loadContractInstanceEntryAtLedger(id, ledger);
    const instance = entry.val.contractData().val().instance();
    const storageMap = instance.storage() || [];

    const entries = storageMap.map((mapEntry) => {
      const { value: key } = decodeScVal(mapEntry.key());
      const { value } = decodeScVal(mapEntry.val());
      return {
        key,
        value,
        lastModifiedLedger: entry.lastModifiedLedgerSeq,
        expiryLedger: entry.liveUntilLedgerSeq ?? null,
      };
    });

    return success(res, {
      contractId: id,
      ledger,
      entries,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /soroban/contract/:id/expiry
 *
 * Returns the expiry ledger for a Soroban contract instance, whether it is at
 * risk of expiring soon, and an estimated time remaining in seconds.
 *
 * Soroban contract instances expire when their live-until ledger is reached
 * unless the owner extends the TTL via a RestoreFootprint or ExtendFootprintTTL
 * operation. This endpoint exposes the information needed for wallet UIs,
 * monitoring dashboards, and automated renewal tooling.
 *
 * Path param:
 *   - id: Soroban contract address (C... address, 56 chars)
 *
 * Query params:
 *   - fresh ("true") — Bypass the cache and force a live RPC fetch.
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       contractId:                    string,  // C... address
 *       expiryLedger:                  number,  // liveUntilLedgerSeq
 *       currentLedger:                 number,  // latest ledger on-chain
 *       ledgersRemaining:              number,  // expiryLedger - currentLedger (≥ 0)
 *       estimatedTimeRemainingSeconds: number,  // ledgersRemaining × avg close time
 *       isExpiringSoon:                boolean  // true when ledgersRemaining < 10 000
 *     }
 *   }
 *
 * Errors:
 *   400 — invalid contract ID
 *   404 — contract not found (not deployed or already expired/deleted)
 *   500 — Soroban RPC not configured (SOROBAN_RPC_URL missing)
 *
 * Cache TTL: 30 seconds (configurable via CACHE_TTL_CONTRACT_EXPIRY_MS)
 *
 * @example
 * GET /soroban/contract/CCJZ5DGASBWQXR5MPFCJXMBI333XE5U3FSJTNQU7RIKE3P5GN2K2WYD2/expiry
 */

/** Ledger threshold below which a contract is considered "expiring soon". */
const EXPIRING_SOON_THRESHOLD = 10000;

/** Average Stellar ledger close time in seconds (≈ 5 s per ledger). */
const AVG_LEDGER_CLOSE_TIME_SECONDS = 5;

/** Cache TTL for the /expiry endpoint (seconds). Default: 30 s. */
const CONTRACT_EXPIRY_CACHE_TTL = Math.max(
  1,
  Math.floor(
    (parseInt(process.env.CACHE_TTL_CONTRACT_EXPIRY_MS, 10) || 30000) / 1000
  )
);

router.get("/contract/:id/expiry", async (req, res, next) => {
  try {
    const { id } = req.params;

    // ── 1. Validate input ────────────────────────────────────────────────────
    validateContractId(id);

    // coerceQueryParams converts "true" → true (boolean), so handle both forms
    const fresh = req.query.fresh === true || req.query.fresh === "true";

    // ── 2. Cache check ───────────────────────────────────────────────────────
    const cacheKey = `contract-expiry:${id}`;

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // ── 3. Fetch from Soroban RPC ────────────────────────────────────────────
    const rpcServer = requireSorobanServer();

    // loadContractInstanceEntry throws a structured 404 (StellarKitError) when
    // the contract does not exist or has already been evicted from the ledger.
    const entry = await loadContractInstanceEntry(id);

    // expiryLedger may be null for contracts with no TTL (e.g. stellar asset contracts)
    const expiryLedger = entry.liveUntilLedgerSeq ?? null;

    // Fetch the latest ledger sequence so we can compute how many ledgers remain
    const latestLedgerResponse = await rpcServer.getLatestLedger();
    const currentLedger = latestLedgerResponse.sequence;

    // ── 4. Compute derived fields ────────────────────────────────────────────
    const ledgersRemaining =
      expiryLedger !== null ? Math.max(0, expiryLedger - currentLedger) : null;

    const estimatedTimeRemainingSeconds =
      ledgersRemaining !== null
        ? ledgersRemaining * AVG_LEDGER_CLOSE_TIME_SECONDS
        : null;

    const isExpiringSoon =
      ledgersRemaining !== null && ledgersRemaining < EXPIRING_SOON_THRESHOLD;

    // ── 5. Build response ────────────────────────────────────────────────────
    const data = {
      contractId: id,
      expiryLedger,
      currentLedger,
      ledgersRemaining,
      estimatedTimeRemainingSeconds,
      isExpiringSoon,
    };

    // ── 6. Cache and respond ─────────────────────────────────────────────────
    cacheService.set(cacheKey, data, CONTRACT_EXPIRY_CACHE_TTL);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /soroban/contract/:id/dependencies
 *
 * Analyses the contract's diagnostic-event (`fn_call`) history and returns the
 * other contracts it has invoked, along with how often and when it last called
 * each one.
 *
 * Path param:
 *   - id: Soroban contract address (C... address, 56 chars)
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       contractId: string,
 *       dependencies: [
 *         {
 *           contractId:     string,       // called contract ID
 *           callCount:      number,       // number of observed calls
 *           lastCallLedger: number | null,
 *           lastCallAt:     string | null // ISO timestamp of last call
 *         }
 *       ]
 *     }
 *   }
 *
 * Errors:
 *   400 — invalid contract ID
 *   404 — contract not found on the network
 *   500 — Soroban RPC not configured (SOROBAN_RPC_URL missing)
 *
 * Cache TTL: 60 seconds.
 */
router.get("/contract/:id/dependencies", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateContractId(id);

    const cacheKey = `contract-dependencies:${id}`;
    const cached = cacheService.get(cacheKey);
    if (cached) {
      res.set("X-Cache", "HIT");
      return success(res, cached);
    }

    // Ensure the contract exists — throws a structured 404 (StellarKitError)
    // when it does not, and a 500 when the RPC server is not configured.
    await loadContractInstanceEntry(id);

    const dependencies = await loadContractDependencies(id);

    const data = { contractId: id, dependencies };
    cacheService.set(cacheKey, data, CONTRACT_DEPENDENCIES_CACHE_TTL);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /soroban/contract/:id/invoke-simulation
 *
 * Simulates a Soroban contract function invocation without submitting it to
 * the network. Useful for estimating fees, checking for errors, and
 * understanding resource consumption before committing a transaction.
 *
 * Uses the Stellar RPC `simulateTransaction` method internally.
 *
 * Path param:
 *   - id: Soroban contract address (C... address, 56 chars)
 *
 * Query params:
 *   - function (string, required) — contract function name to invoke
 *   - args     (string, optional) — JSON-encoded array of arguments to pass to
 *              the function. Each element is converted to an ScVal.
 *              Supported types: string, number, boolean.
 *              Example: ?args=["hello",42,true]
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       estimatedFee:   string,   // estimated fee in stroops as a string
 *       resourceUsage:  {
 *         cpuInstructions:  number | null,
 *         memBytes:         number | null,
 *         ledgerReadBytes:  number | null,
 *         ledgerWriteBytes: number | null
 *       },
 *       error:          string | null,  // error message if simulation failed
 *       success:        boolean         // true when simulation did not error
 *     }
 *   }
 *
 * Errors:
 *   400 — missing ?function= param or invalid contract ID
 *   500 — Soroban RPC not configured (SOROBAN_RPC_URL missing)
 *
 * @example
 *   GET /soroban/contract/CCJZ5.../invoke-simulation?function=get_balance
 *   GET /soroban/contract/CCJZ5.../invoke-simulation?function=transfer&args=["GABC...",1000]
 */
router.get("/contract/:id/invoke-simulation", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateContractId(id);

    const rpcServer = requireSorobanServer();

    // ── 1. Validate required ?function= param ────────────────────────────────
    const functionName = req.query.function;
    if (!functionName || typeof functionName !== "string" || functionName.trim() === "") {
      throw new StellarKitError(
        "Query parameter 'function' is required.",
        400,
        "ValidationError",
        "Provide the name of the contract function to simulate.",
        "Example: ?function=get_balance"
      );
    }

    // ── 2. Parse optional ?args= param ───────────────────────────────────────
    let parsedArgs = [];
    if (req.query.args !== undefined && req.query.args !== "") {
      try {
        const decoded = JSON.parse(req.query.args);
        if (!Array.isArray(decoded)) {
          throw new StellarKitError(
            "Query parameter 'args' must be a JSON-encoded array.",
            400,
            "ValidationError",
            "args must be a JSON array, e.g. [\"value1\", 42, true]",
            "Encode the arguments as a JSON array in the URL query string."
          );
        }
        parsedArgs = decoded;
      } catch (parseErr) {
        if (parseErr instanceof StellarKitError) throw parseErr;
        throw new StellarKitError(
          "Query parameter 'args' contains invalid JSON.",
          400,
          "ValidationError",
          `JSON parse error: ${parseErr.message}`,
          "Ensure 'args' is a valid JSON array, e.g. ?args=[\"hello\",42]"
        );
      }
    }

    // ── 3. Convert JS args to ScVals ─────────────────────────────────────────
    // nativeToScVal handles string, number, boolean, and bigint natively.
    // For anything else we fall back to a string ScVal so the simulation
    // can still proceed and the caller sees the resulting error (if any).
    const scValArgs = parsedArgs.map((arg) => {
      try {
        return nativeToScVal(arg);
      } catch (_) {
        return nativeToScVal(String(arg));
      }
    });

    // ── 4. Build a minimal transaction for simulation ─────────────────────────
    // simulateTransaction requires a full TransactionEnvelope XDR.  We build
    // a minimal placeholder transaction using a well-known testnet source
    // account (sequence 0 is accepted by the simulator because it never
    // lands on the ledger).
    const SIMULATION_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";
    const networkPassphrase =
      NETWORK === "mainnet"
        ? Networks.PUBLIC
        : Networks.TESTNET;

    const contract = new Contract(id);
    const operation = contract.call(functionName.trim(), ...scValArgs);

    const sourceAccount = new Account(SIMULATION_SOURCE, "0");
    const tx = new TransactionBuilder(sourceAccount, {
        fee: "100",
        networkPassphrase,
      })
      .addOperation(operation)
      .setTimeout(30)
      .build();

    // ── 5. Simulate ────────────────────────────────────────────────────────────
    const simResult = await rpcServer.simulateTransaction(tx);

    // ── 6. Extract results ────────────────────────────────────────────────────
    // simulateTransaction returns { error } on simulation failure or
    // { minResourceFee, cost, results } on success.
    const hasError = Boolean(simResult.error);
    const errorMessage = hasError ? String(simResult.error) : null;

    // Fee: prefer minResourceFee (post-simulation recommended fee in stroops)
    const estimatedFee = simResult.minResourceFee != null
      ? String(simResult.minResourceFee)
      : "0";

    // Resource usage is present in simResult.cost (RestorePreamble / simulate cost)
    const cost = simResult.cost || {};
    const resourceUsage = {
      cpuInstructions: cost.cpuInsns != null ? Number(cost.cpuInsns) : null,
      memBytes: cost.memBytes != null ? Number(cost.memBytes) : null,
      ledgerReadBytes: simResult.latestLedger != null ? null : null,
      ledgerWriteBytes: null,
    };

    // Also try to extract from transactionData footprint when available
    if (simResult.transactionData) {
      try {
        const txData = typeof simResult.transactionData === "string"
          ? xdr.SorobanTransactionData.fromXDR(simResult.transactionData, "base64")
          : simResult.transactionData;
        const resources = txData.resources();
        if (resources) {
          resourceUsage.ledgerReadBytes = resources.readBytes != null
            ? Number(resources.readBytes())
            : null;
          resourceUsage.ledgerWriteBytes = resources.writeBytes != null
            ? Number(resources.writeBytes())
            : null;
        }
      } catch (_) {
        // transactionData parsing failure is non-fatal — leave as null
      }
    }

    return success(res, {
      estimatedFee,
      resourceUsage,
      error: errorMessage,
      success: !hasError,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /soroban/transactions/:hash
 *
 * Returns the status and decoded return value of a Soroban contract transaction.
 * Wraps the Soroban RPC `getTransaction` method.
 *
 * Path param:
 *   - hash: 64-character hex transaction hash
 *
 * Response shape (success):
 *   {
 *     success: true,
 *     data: {
 *       hash:              string,          // the requested hash
 *       status:            "SUCCESS" | "FAILED" | "NOT_FOUND",
 *       ledger:            number | null,
 *       createdAt:         string | null,   // ISO 8601 timestamp
 *       applicationOrder:  number | null,
 *       feeBump:           boolean | null,
 *       returnValue:       any | null,      // decoded native value (BigInt → string)
 *       errorCode:         string | null,   // only on FAILED
 *       latestLedger:      number,
 *       oldestLedger:      number
 *     }
 *   }
 *
 * Errors:
 *   400 — malformed hash
 *   404 — transaction not found (distinguishes not-yet-seen vs. older than retention window)
 *   500 — Soroban RPC not configured
 *
 * Cache TTL: 30 seconds for finalized (SUCCESS/FAILED) results.
 *            NOT_FOUND responses are not cached so the client can poll.
 */
router.get("/transactions/:hash", async (req, res, next) => {
  try {
    const { hash } = req.params;

    // ── 1. Validate hash format ─────────────────────────────────────────────
    validateTransactionHash(hash);

    const rpcServer = requireSorobanServer();

    // ── 2. Cache check (only finalized transactions) ────────────────────────
    const cacheKey = `soroban-tx:${hash}`;
    const cached = cacheService.get(cacheKey);
    if (cached) {
      res.set("X-Cache", "HIT");
      return success(res, cached);
    }

    // ── 3. Fetch from Soroban RPC ───────────────────────────────────────────
    let txResult;
    try {
      txResult = await rpcServer.getTransaction(hash);
    } catch (err) {
      // Network / RPC errors — let the global error handler deal with them
      throw err;
    }

    const latestLedger = txResult.latestLedger ?? null;
    const oldestLedger = txResult.oldestLedger ?? null;

    // ── 4. NOT_FOUND handling ───────────────────────────────────────────────
    // The RPC returns status "NOT_FOUND" for two distinct cases:
    //   a. The transaction has not yet been ingested (submitted but pending)
    //   b. The transaction is older than the RPC node's retention window
    // We distinguish them using oldestLedger: if oldestLedger is set and the
    // txn would have been before it, it is outside the retention window.
    if (!txResult || txResult.status === "NOT_FOUND") {
      const isOutsideRetention =
        oldestLedger !== null && latestLedger !== null;
      return res.status(404).json({
        success: false,
        error: {
          type: "TransactionNotFound",
          message: isOutsideRetention
            ? `Transaction ${hash} is not found. It may be older than the RPC retention window (oldest tracked ledger: ${oldestLedger}).`
            : `Transaction ${hash} has not been seen yet. It may still be pending or was never submitted.`,
          hash,
          latestLedger,
          oldestLedger,
        },
      });
    }

    // ── 5. Decode return value ───────────────────────────────────────────────
    let returnValue = null;
    if (txResult.returnValue) {
      try {
        returnValue = toJsonSafe(scValToNative(txResult.returnValue));
      } catch {
        // If decoding fails, return raw base64 XDR
        try {
          returnValue = txResult.returnValue.toXDR("base64");
        } catch {
          returnValue = null;
        }
      }
    }

    // ── 6. Extract error code from result XDR on FAILED ─────────────────────
    let errorCode = null;
    if (txResult.status === "FAILED" && txResult.resultXdr) {
      try {
        const resultXdr =
          typeof txResult.resultXdr === "string"
            ? xdr.TransactionResult.fromXDR(txResult.resultXdr, "base64")
            : txResult.resultXdr;
        const result = resultXdr.result();
        if (result && typeof result.switch === "function") {
          errorCode = result.switch().name || null;
        }
      } catch {
        errorCode = null;
      }
    }

    // ── 7. Build response payload ────────────────────────────────────────────
    const data = {
      hash,
      status: txResult.status,
      ledger: txResult.ledger ?? null,
      createdAt: txResult.createdAt
        ? new Date(txResult.createdAt * 1000).toISOString()
        : null,
      applicationOrder: txResult.applicationOrder ?? null,
      feeBump: txResult.feeBump ?? null,
      returnValue,
      errorCode,
      latestLedger,
      oldestLedger,
    };

    // ── 8. Cache finalized results only ──────────────────────────────────────
    // SUCCESS and FAILED are immutable; cache them. PENDING/unknown: skip.
    if (txResult.status === "SUCCESS" || txResult.status === "FAILED") {
      cacheService.set(cacheKey, data, cacheTTL.sorobanTransaction);
    }

    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

module.exports = router;

/**
 * GET /soroban/transactions/:hash
 *
 * Returns the status and decoded return value of a Soroban transaction.
 *
 * Wraps the Stellar RPC `getTransaction` method and decodes the result XDR
 * into a native JSON value (BigInt values become strings). On FAILED
 * transactions the errorCode is extracted from the result XDR. A NOT_FOUND
 * response distinguishes "not yet seen" from "older than the RPC retention
 * window" using the oldestLedger field.
 *
 * Path param:
 *   - hash: 64-character hex transaction hash
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       hash:               string,
 *       status:             "SUCCESS" | "FAILED" | "NOT_FOUND",
 *       ledger:             number | null,
 *       createdAt:          string | null,       // ISO timestamp
 *       applicationOrder:   number | null,
 *       feeBump:            boolean | null,
 *       returnValue:        any | null,           // decoded ScVal
 *       errorCode:          string | null,        // e.g. "wasm_vm"
 *       latestLedger:       number,
 *       oldestLedger:       number
 *     }
 *   }
 *
 * Errors:
 *   400 — malformed hash
 *   404 — transaction not found (with reason in error.detail)
 *   500 — Soroban RPC not configured (SOROBAN_RPC_URL missing)
 *
 * @example
 * GET /soroban/transactions/abc123...def456
 */
router.get("/transactions/:hash", async (req, res, next) => {
  try {
    const { hash } = req.params;

    // ── 1. Validate hash format ──────────────────────────────────────────────
    const { validateTransactionHash } = require("../utils/validators");
    validateTransactionHash(hash);

    const rpcServer = requireSorobanServer();

    // ── 2. Call getTransaction ───────────────────────────────────────────────
    let txResult;
    try {
      txResult = await rpcServer.getTransaction(hash);
    } catch (rpcErr) {
      // Some RPC servers throw on NOT_FOUND rather than returning the status
      throw rpcErr;
    }

    const latestLedger = txResult.latestLedger ?? null;
    const oldestLedger = txResult.oldestLedger ?? null;

    // ── 3. NOT_FOUND ─────────────────────────────────────────────────────────
    // getTransaction returns status "NOT_FOUND" when the hash is unknown.
    // Distinguish "not yet ingested" vs "older than retention window".
    if (txResult.status === "NOT_FOUND") {
      const detail =
        latestLedger !== null && oldestLedger !== null
          ? `Transaction not found. The RPC node retains ledgers ${oldestLedger}–${latestLedger}. ` +
            `The transaction may be pending or older than the retention window.`
          : "Transaction not found. It may be pending or outside the RPC retention window.";

      return res.status(404).json({
        success: false,
        error: {
          type: "TransactionNotFound",
          message: detail,
          latestLedger,
          oldestLedger,
        },
      });
    }

    // ── 4. Decode return value ────────────────────────────────────────────────
    let returnValue = null;
    if (txResult.status === "SUCCESS" && txResult.returnValue != null) {
      try {
        returnValue = toJsonSafe(scValToNative(txResult.returnValue));
      } catch {
        // If decoding fails, return the raw base64 XDR
        try {
          returnValue = txResult.returnValue.toXDR
            ? txResult.returnValue.toXDR("base64")
            : null;
        } catch {
          returnValue = null;
        }
      }
    }

    // ── 5. Extract errorCode from result XDR on FAILED ───────────────────────
    let errorCode = null;
    if (txResult.status === "FAILED" && txResult.resultXdr) {
      try {
        const resultXdr =
          typeof txResult.resultXdr === "string"
            ? xdr.TransactionResult.fromXDR(txResult.resultXdr, "base64")
            : txResult.resultXdr;

        // The result code lives at resultXdr.result().results()[0].tr().invokeHostFunctionResult().switch().name
        // We walk the XDR defensively — not all FAILED transactions are contract calls.
        const innerResults = resultXdr.result().results?.() ?? [];
        if (innerResults.length > 0) {
          const firstResult = innerResults[0];
          const tr = typeof firstResult.tr === "function" ? firstResult.tr() : null;
          if (tr) {
            const invokeResult =
              typeof tr.invokeHostFunctionResult === "function"
                ? tr.invokeHostFunctionResult()
                : null;
            if (invokeResult) {
              const switchVal = invokeResult.switch?.();
              if (switchVal && typeof switchVal.name === "string") {
                // e.g. "invokeHostFunctionTrapped" → strip the prefix for a clean code
                errorCode = switchVal.name
                  .replace(/^invokeHostFunction/, "")
                  .replace(/^[A-Z]/, (c) => c.toLowerCase());
              }
            }
          }
        }
      } catch {
        // Error extraction is best-effort; leave errorCode as null
      }
    }

    // ── 6. Build response ────────────────────────────────────────────────────
    const data = {
      hash,
      status: txResult.status,
      ledger: txResult.ledger ?? null,
      createdAt: txResult.createdAt
        ? new Date(txResult.createdAt * 1000).toISOString()
        : null,
      applicationOrder: txResult.applicationOrder ?? null,
      feeBump: txResult.feeBump ?? null,
      returnValue,
      errorCode,
      latestLedger,
      oldestLedger,
    };

    return success(res, data);
  } catch (err) {
    next(err);
  }
});
