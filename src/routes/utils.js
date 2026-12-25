const { declareParams } = require("../middleware/declareParams");
const express = require("express");
const { validateBody } = require("../middleware/validateBody");
const schemas = require("../middleware/bodySchemas");
const axios = require("axios");
const router = express.Router();
const registerParamValidation = require("../middleware/validateRouteParams");
registerParamValidation(router);
const { success } = require("../utils/response");
const { validateAccountId } = require("../utils/validators");
const {
  Account,
  MuxedAccount,
  Transaction,
  TransactionBuilder,
  FeeBumpTransaction,
  Networks,
  Keypair,
  Asset,
  LiquidityPoolAsset,
  Claimant,
  Address,
} = require("@stellar/stellar-sdk");
const { normalizeAsset } = require("../utils/asset");
const { server } = require("../config/stellar");
const { safeFetch } = require("../utils/safeFetch");
const { resolveToml } = require("../utils/tomlResolver");
const { StrKey } = require("@stellar/stellar-sdk");
const { invalidateNotFoundCache } = require("../utils/accountLoader");

router.post("/muxed-address", (req, res, next) => {
  try {
    const { baseAccount, id } = req.body || {};
    validateAccountId(baseAccount);
    if (typeof id !== "string" || !/^[0-9]+$/.test(id) || BigInt(id) > 18446744073709551615n) {
      throw createValidationError("id must be a string containing a uint64 from 0 to 18446744073709551615.");
    }
    const muxed = new MuxedAccount(new Account(baseAccount, "0"), BigInt(id).toString());
    return success(res, { muxedAddress: muxed.accountId(), baseAccount, id });
  } catch (err) {
    next(err);
  }
});

const FRIENDBOT_URL = "https://friendbot.stellar.org";
const STROOPS_PER_XLM = 10000000n;
const INT64_MAX = (1n << 63n) - 1n;
const { xlmToStroops } = require("../utils/parseStellarAmount");
const AVERAGE_LEDGER_CLOSE_SECONDS = 5;
const { decodeMemo, validateMemo } = require("../utils/memo");

function createValidationError(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.isValidation = true;
  return err;
}

function parseXlmToStroops(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw createValidationError("Query parameter 'xlm' must be a non-negative number.");
  }

  if (value.startsWith("-")) {
    throw createValidationError("Query parameter 'xlm' cannot be negative.");
  }

  if (!/^\d+(?:\.\d{1,7})?$/.test(value)) {
    throw createValidationError(
      "Query parameter 'xlm' must be a decimal with no more than 7 fractional digits."
    );
  }

  const stroops = xlmToStroops(value);

  if (stroops > INT64_MAX) {
    throw createValidationError("Converted stroop value exceeds the int64 range.");
  }

  return stroops;
}

function parseStroops(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw createValidationError("Query parameter 'stroops' must be a non-negative integer.");
  }

  if (value.startsWith("-")) {
    throw createValidationError("Query parameter 'stroops' cannot be negative.");
  }

  if (!/^\d+$/.test(value)) {
    throw createValidationError("Query parameter 'stroops' must be an integer.");
  }

  const stroops = BigInt(value);
  if (stroops > INT64_MAX) {
    throw createValidationError("Query parameter 'stroops' exceeds the int64 range.");
  }

  return stroops;
}

function formatStroopsToXlm(stroops) {
  const stroopValue = BigInt(stroops);
  const whole = stroopValue / STROOPS_PER_XLM;
  const fractional = (stroopValue % STROOPS_PER_XLM).toString().padStart(7, "0");
  return `${whole}.${fractional}`;
}

// Keep small values numeric for backwards compatibility; expose larger
// int64 values as strings so JSON clients never lose precision.
function serializeStroops(stroops) {
  return stroops <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(stroops) : stroops.toString();
}

/**
 * GET /utils/friendbot/:accountId
 * Calls Stellar Friendbot to fund a testnet account with 10,000 XLM.
 * Only available on testnet.
 *
 * @param {string} accountId - Stellar account public key (G...)
 *
 * @returns {Object} Success response with accountId and confirmation message
 * @throws {Error} 403 if not on testnet
 * @throws {Error} 400 if accountId is invalid
 * @throws {Error} 400 if Friendbot returns an error
 *
 * @example
 * GET /utils/friendbot/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN
 */
router.get("/friendbot/:accountId", async (req, res, next) => {
  try {
    const { accountId } = req.params;

    // Validate account ID format
    validateAccountId(accountId);

    // Check if running on testnet
    const network = process.env.STELLAR_NETWORK || "testnet";
    if (network !== "testnet") {
      const err = new Error(
        "Friendbot is only available on testnet. Current network: " + network
      );
      err.statusCode = 403;
      throw err;
    }

    // Call Friendbot
    const response = await axios.get(FRIENDBOT_URL, {
      params: { addr: accountId },
      timeout: 10000, // 10 second timeout
    });

    // Clear any negative-cache entry — the account now exists.
    invalidateNotFoundCache(accountId);

    // Friendbot returns transaction details on success
    return success(res, {
      accountId,
      message: "Account funded with 10,000 XLM on testnet",
      transaction: response.data,
    });
  } catch (err) {
    // Handle Friendbot-specific errors from axios
    if (err.response && err.response.data) {
      const friendbotError = err.response.data;
      const message = friendbotError.detail || friendbotError.message || "Friendbot error";
      const customErr = new Error(message);
      customErr.statusCode = err.response.status || 400;
      return next(customErr);
    }

    // Pass other errors to global handler
    next(err);
  }
});

/**
 * GET /utils/memo?type={type}&value={value}
 * Decode a raw Horizon memo into a human-friendly representation.
 */
router.get("/memo", declareParams(["type","value"]), (req, res, next) => {
  try {
    const { type, value } = req.query;
    const result = decodeMemo(type, value);
    return success(res, result);
  } catch (err) {
    if (!err.isValidation) {
      // Unexpected error - forward to global handler
      return next(err);
    }
    err.isValidation = true;
    return next(err);
  }
});

/**
 * POST /utils/validate-memo
 * Validate a memo value for its declared Stellar memo type without touching
 * Horizon. Mirrors GET /utils/validate-account and GET /utils/validate-hash,
 * but takes the declared type and raw value in the JSON body.
 *
 * @param {string} type - one of: none, text, id, hash, return
 * @param {string} [value] - the memo value to validate
 *
 * @returns {{ valid: boolean, type: string, value: string|null,
 *   byteLength: number|null, error: string|null }}
 * @throws {Error} 400 when `type` is missing
 *
 * @example
 * POST /utils/validate-memo
 * { "type": "text", "value": "invoice-123" }
 * Validate a memo value before it is attached to a transaction.
 */
router.post("/validate-memo", validateBody(schemas.validateMemo), (req, res, next) => {
  try {
    const { type, value } = req.body || {};
    const result = validateMemo(type, value);
    return success(res, result);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /utils/base64
 * Encode or decode a string using Base64.
 *
 * @example
 * GET /utils/base64?encode=Hello
 * GET /utils/base64?decode=SGVsbG8=
 */
router.get("/base64", declareParams(["encode","decode"]), (req, res, next) => {
  try {
    const { encode, decode } = req.query;
    const hasEncode = typeof encode === "string";
    const hasDecode = typeof decode === "string";

    if (hasEncode && hasDecode) {
      const err = new Error("Provide only one of 'encode' or 'decode', not both");
      err.statusCode = 400;
      err.isValidation = true;
      throw err;
    }

    if (!hasEncode && !hasDecode) {
      const err = new Error("Provide either 'encode' or 'decode' query param");
      err.statusCode = 400;
      err.isValidation = true;
      throw err;
    }

    if (hasEncode) {
      return success(res, {
        input: encode,
        encoded: Buffer.from(encode, "utf8").toString("base64"),
        mode: "encode",
      });
    }

    const base64Pattern = /^[A-Za-z0-9+/]*={0,2}$/;
    if (!base64Pattern.test(decode) || decode.length % 4 !== 0) {
      const err = new Error("Invalid base64 string");
      err.statusCode = 400;
      err.isValidation = true;
      throw err;
    }

    return success(res, {
      input: decode,
      decoded: Buffer.from(decode, "base64").toString("utf8"),
      mode: "decode",
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /utils/convert?xlm={amount}
 * GET /utils/convert?stroops={amount}
 * Convert between XLM and stroops without hitting Horizon.
 */
router.get("/convert", declareParams(["xlm","stroops"]), (req, res, next) => {
  try {
    const { xlm, stroops } = req.query;
    const hasXlm = xlm !== undefined;
    const hasStroops = stroops !== undefined;

    if (hasXlm && hasStroops) {
      throw createValidationError("Provide only one of 'xlm' or 'stroops', not both.");
    }

    if (!hasXlm && !hasStroops) {
      throw createValidationError("Provide either 'xlm' or 'stroops' query param.");
    }

    if (hasXlm) {
      const convertedStroops = parseXlmToStroops(xlm);
      return success(res, {
        xlm: formatStroopsToXlm(convertedStroops),
        stroops: serializeStroops(convertedStroops),
      });
    }

    const convertedStroops = parseStroops(stroops);
    return success(res, {
      xlm: formatStroopsToXlm(convertedStroops),
      stroops: serializeStroops(convertedStroops),
    });
  } catch (err) {
    next(err);
  }
});

function parseLedgerSequence(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw createValidationError("Query parameter 'sequence' is required and must be a positive integer.");
  }

  if (!/^\d+$/.test(value)) {
    throw createValidationError("Query parameter 'sequence' must be a positive integer.");
  }

  const sequence = Number(value);
  if (sequence <= 0 || !Number.isSafeInteger(sequence)) {
    throw createValidationError("Query parameter 'sequence' must be a positive integer.");
  }

  return sequence;
}

/**
 * GET /utils/ledger-date?sequence={sequence}
 * Estimate the approximate date and time a Stellar ledger sequence was closed.
 */
router.get("/ledger-date", declareParams(["sequence"]), async (req, res, next) => {
  try {
    const sequence = parseLedgerSequence(req.query.sequence);
    const latestResponse = await server.ledgers().order("desc").limit(1).call();
    const latestLedger = latestResponse.records && latestResponse.records[0];

    if (!latestLedger || !latestLedger.closed_at || !latestLedger.sequence) {
      throw new Error("Unable to determine the latest ledger from Horizon.");
    }

    const latestSequence = Number(latestLedger.sequence);
    const latestClosedAt = new Date(latestLedger.closed_at);
    const sequenceDelta = latestSequence - sequence;
    const estimatedDate = new Date(
      latestClosedAt.getTime() - sequenceDelta * AVERAGE_LEDGER_CLOSE_SECONDS * 1000,
    );

    return success(res, {
      sequence,
      estimatedDate: estimatedDate.toISOString(),
      note: "This date is an approximation based on an average Stellar ledger close time of ~5 seconds.",
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /utils/validate-asset?code={code}
 * Validate whether a given string is a valid Stellar asset code.
 *
 * @example
 * GET /utils/validate-asset?code=USDC
 */
router.get("/validate-asset", declareParams(["code"]), (req, res, next) => {
  try {
    const { code } = req.query;
    if (code === undefined || code === null || code === "") {
      const err = new Error("Query parameter 'code' is required.");
      err.statusCode = 400;
      err.isValidation = true;
      throw err;
    }

    const input = code;
    let isValid = true;
    let assetType = null;
    let reason = null;

    const upperCode = code.toUpperCase();

    if (upperCode === "XLM") {
      assetType = "native";
    } else if (code.length >= 1 && code.length <= 4) {
      assetType = "credit_alphanum4";
    } else if (code.length >= 5 && code.length <= 12) {
      assetType = "credit_alphanum12";
    } else if (code.length > 12) {
      isValid = false;
      reason = "Asset code is too long (maximum 12 characters).";
    } else {
      // Empty code check
      isValid = false;
      reason = "Asset code cannot be empty.";
    }

    if (isValid && assetType !== "native") {
      const alphanumericPattern = /^[A-Za-z0-9]+$/;
      if (!alphanumericPattern.test(code)) {
        isValid = false;
        reason = "Asset code contains invalid characters. Only alphanumeric characters are allowed.";
      }
    }

    return success(res, {
      input,
      isValid,
      assetType,
      reason,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /utils/validate-account?id=GAAZI4...
 * Validate whether a string is a valid Stellar Ed25519 public key (account ID).
 * No Horizon call is made — validation is purely local via StrKey.
 *
 * @param {string} id - The string to validate.
 *
 * @returns {{ input, isValid, reason }} isValid is true when the key is valid;
 *   reason is null for valid keys and a human-readable explanation for invalid ones.
 *
 * @example
 * GET /utils/validate-account?id=GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN
 */
router.get("/validate-account", declareParams(["id"]), (req, res, next) => {
  try {
    const { id } = req.query;

    if (!id || id.trim() === "") {
      const err = new Error("Query parameter 'id' is required.");
      err.statusCode = 400;
      err.isValidation = true;
      throw err;
    }

    const { StrKey } = require("@stellar/stellar-sdk");

    let isValid = true;
    let reason = null;

    if (!id.startsWith("G")) {
      isValid = false;
      reason = "Invalid prefix: Stellar public keys must start with 'G'.";
    } else if (id.length !== 56) {
      isValid = false;
      reason = `Invalid length: expected 56 characters, got ${id.length}.`;
    } else if (!/^[A-Z2-7]+$/.test(id)) {
      isValid = false;
      reason = "Invalid characters: Stellar public keys use base32 encoding (A–Z and 2–7 only).";
    } else if (!StrKey.isValidEd25519PublicKey(id)) {
      // Catches checksum failures and any other structural issues
      isValid = false;
      reason = "Invalid key: checksum verification failed.";
    }

    return success(res, { input: id, isValid, reason });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /utils/validate-hash?hash=abc123...
 * Validate whether a string is a correctly formatted Stellar transaction hash.
 * No Horizon call is made — validation is purely local.
 *
 * A valid hash is exactly 64 lowercase hexadecimal characters.
 *
 * @param {string} hash - The string to validate.
 *
 * @returns {{ input, isValid, reason }} isValid is true when the hash is well-formed;
 *   reason is null for valid hashes and a human-readable explanation for invalid ones.
 *
 * @example
 * GET /utils/validate-hash?hash=3389e9f0f1a65f19736cacf544c2e825313e8447f569233bb8db39aa607c8889
 */
router.get("/validate-hash", declareParams(["hash"]), (req, res, next) => {
  try {
    const { hash } = req.query;

    if (hash === undefined || hash === null || hash === "") {
      const err = new Error("Query parameter 'hash' is required.");
      err.statusCode = 400;
      err.isValidation = true;
      throw err;
    }

    let isValid = true;
    let reason = null;

    if (hash.length !== 64) {
      isValid = false;
      reason = `Invalid length: expected 64 characters, got ${hash.length}.`;
    } else if (!/^[0-9a-f]{64}$/.test(hash)) {
      isValid = false;
      reason =
        "Invalid characters: a transaction hash must be 64 lowercase hexadecimal characters (0-9, a-f).";
    }

    return success(res, { input: hash, isValid, reason });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /utils/decode-xdr
 * Decode a base64-encoded Stellar transaction XDR envelope into JSON.
 *
 * @param {string} xdr - The base64-encoded transaction XDR envelope.
 *
 * @example
 * POST /utils/decode-xdr
 * { "xdr": "AAAAAgAAAAD..." }
 */
router.post("/decode-xdr", validateBody(schemas.decodeXdr), (req, res, next) => {
  try {
    const { xdr } = req.body;

    if (!xdr) {
      const err = new Error("XDR string is required in the request body.");
      err.statusCode = 400;
      err.isValidation = true;
      throw err;
    }

    let tx;
    try {
      // We use TESTNET as default network for decoding, but since we are not 
      // submitting, the network passphrase only affects the hash calculation.
      const networkPassphrase = process.env.STELLAR_NETWORK === "mainnet" 
        ? Networks.PUBLIC 
        : Networks.TESTNET;
      
      tx = new Transaction(xdr, networkPassphrase);
    } catch (e) {
      const err = new Error(`Invalid or malformed XDR: ${e.message}`);
      err.statusCode = 400;
      err.isValidation = true;
      throw err;
    }

    const decoded = {
      sourceAccount: tx.source,
      fee: tx.fee,
      sequenceNumber: tx.sequence,
      memo: tx.memo.value ? {
        type: tx.memo.type,
        value: tx.memo.value.toString()
      } : null,
      timeBounds: tx.timebounds ? {
        minTime: tx.timebounds.minTime,
        maxTime: tx.timebounds.maxTime
      } : null,
      operations: tx.operations.map((op) => {
        // The SDK operations are already fairly clean, but we ensure 
        // they are plain JSON objects.
        const formattedOp = { ...op };
        
        // Remove internal SDK properties if any (usually starting with _)
        Object.keys(formattedOp).forEach(key => {
          if (key.startsWith("_")) delete formattedOp[key];
        });

        return formattedOp;
      })
    };

    return success(res, decoded);
  } catch (err) {
    next(err);
  }
});

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Converts an SDK camelCase operation type (e.g. "pathPaymentStrictSend")
 * into the snake_case form Horizon uses (e.g. "path_payment_strict_send").
 */
function toSnakeCaseType(type) {
  return String(type).replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

function formatAssetLabel(asset) {
  if (!asset || typeof asset !== "object") return String(asset);
  if (asset.type === "native") return "XLM";
  if (asset.code) return `${asset.code}:${asset.issuer}`;
  if (asset.liquidityPoolId) return `liquidity pool ${asset.liquidityPoolId}`;
  return asset.type || "unknown asset";
}

/**
 * Recursively converts values found on SDK operation objects (Asset
 * instances, Claimants, Buffers, XDR structs, BigInts) into plain JSON with
 * camelCase keys.
 */
function toPlainValue(value) {
  if (value === null || value === undefined) return value;
  if (typeof value === "bigint") return value.toString();
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return Buffer.from(value).toString("base64");
  }
  if (Array.isArray(value)) return value.map(toPlainValue);
  if (value instanceof Asset) {
    return value.isNative()
      ? normalizeAsset("XLM", null, "native")
      : normalizeAsset(value.getCode(), value.getIssuer(), value.getAssetType());
  }
  if (value instanceof LiquidityPoolAsset) {
    const params = value.getLiquidityPoolParameters();
    return {
      type: "liquidity_pool_shares",
      assetA: toPlainValue(value.assetA),
      assetB: toPlainValue(value.assetB),
      fee: params.fee,
    };
  }
  if (value instanceof Claimant) {
    return {
      destination: value.destination,
      predicate: value.predicate.toXDR("base64"),
    };
  }
  if (typeof value === "object") {
    if (typeof value.toXDR === "function") return value.toXDR("base64");
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !key.startsWith("_"))
        .map(([key, v]) => [key.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), toPlainValue(v)]),
    );
  }
  return value;
}

/**
 * Extracts contract id / function name from an invokeHostFunction operation.
 */
function describeHostFunction(func) {
  try {
    const kind = func.switch().name;
    if (kind === "hostFunctionTypeInvokeContract") {
      const invoke = func.invokeContract();
      return {
        hostFunctionType: "invoke_contract",
        contractId: Address.fromScAddress(invoke.contractAddress()).toString(),
        function: invoke.functionName().toString(),
        argsCount: invoke.args().length,
      };
    }
    if (kind === "hostFunctionTypeCreateContract" || kind === "hostFunctionTypeCreateContractV2") {
      return { hostFunctionType: "create_contract" };
    }
    if (kind === "hostFunctionTypeUploadContractWasm") {
      return { hostFunctionType: "upload_contract_wasm" };
    }
    return { hostFunctionType: kind };
  } catch (_) {
    return { hostFunctionType: "unknown" };
  }
}

/**
 * Produces a short plain-language description of a decoded operation.
 */
function summarizeOperation(op, source) {
  const who = source || "the transaction source";
  switch (op.type) {
    case "create_account":
      return `${who} creates account ${op.destination} with a starting balance of ${op.startingBalance} XLM`;
    case "payment":
      return `${who} pays ${op.amount} ${formatAssetLabel(op.asset)} to ${op.destination}`;
    case "path_payment_strict_receive":
      return `${who} sends at most ${op.sendMax} ${formatAssetLabel(op.sendAsset)} so that ${op.destination} receives exactly ${op.destAmount} ${formatAssetLabel(op.destAsset)}`;
    case "path_payment_strict_send":
      return `${who} sends exactly ${op.sendAmount} ${formatAssetLabel(op.sendAsset)} so that ${op.destination} receives at least ${op.destMin} ${formatAssetLabel(op.destAsset)}`;
    case "manage_sell_offer":
      return `${who} offers to sell ${op.amount} ${formatAssetLabel(op.selling)} for ${formatAssetLabel(op.buying)} at price ${op.price}`;
    case "manage_buy_offer":
      return `${who} offers to buy ${op.buyAmount} ${formatAssetLabel(op.buying)} with ${formatAssetLabel(op.selling)} at price ${op.price}`;
    case "create_passive_sell_offer":
      return `${who} creates a passive offer to sell ${op.amount} ${formatAssetLabel(op.selling)} for ${formatAssetLabel(op.buying)} at price ${op.price}`;
    case "set_options":
      return `${who} updates account options`;
    case "change_trust":
      return `${who} sets a trustline for ${formatAssetLabel(op.line)} with limit ${op.limit}`;
    case "allow_trust":
      return `${who} ${op.authorize ? "authorizes" : "deauthorizes"} ${op.trustor} to hold ${op.assetCode}`;
    case "account_merge":
      return `${who} merges its account into ${op.destination}`;
    case "manage_data":
      return op.value === null || op.value === undefined
        ? `${who} deletes data entry "${op.name}"`
        : `${who} sets data entry "${op.name}"`;
    case "bump_sequence":
      return `${who} bumps its sequence number to ${op.bumpTo}`;
    case "create_claimable_balance":
      return `${who} creates a claimable balance of ${op.amount} ${formatAssetLabel(op.asset)}`;
    case "claim_claimable_balance":
      return `${who} claims claimable balance ${op.balanceId}`;
    case "begin_sponsoring_future_reserves":
      return `${who} begins sponsoring future reserves for ${op.sponsoredId}`;
    case "end_sponsoring_future_reserves":
      return `${who} ends sponsoring future reserves`;
    case "clawback":
      return `${who} claws back ${op.amount} ${formatAssetLabel(op.asset)} from ${op.from}`;
    case "invoke_host_function":
      return op.contractId
        ? `${who} invokes function "${op.function}" on contract ${op.contractId}`
        : `${who} invokes a Soroban host function (${op.hostFunctionType})`;
    default:
      return `${who} performs a ${op.type.replace(/_/g, " ")} operation`;
  }
}

/**
 * Formats a single SDK operation into a camelCase, JSON-safe breakdown.
 */
function formatDecodedOperation(op, index) {
  const { type, source, ...fields } = op;
  const formatted = {
    index,
    type: toSnakeCaseType(type),
    source: source || null,
  };

  const plainFields = toPlainValue(fields);
  if (type === "invokeHostFunction") {
    Object.assign(formatted, describeHostFunction(op.func));
    formatted.auth = plainFields.auth || [];
  } else {
    Object.assign(formatted, plainFields);
  }

  formatted.description = summarizeOperation(formatted, source);
  return formatted;
}

function formatTimeBound(value) {
  const seconds = Number(value || 0);
  return {
    unix: seconds,
    iso: seconds > 0 ? new Date(seconds * 1000).toISOString() : null,
  };
}

/**
 * POST /utils/decode-transaction
 * Decode a base64 transaction envelope XDR into a human-readable breakdown:
 * fee (stroops and XLM), source account, sequence number, time bounds, memo
 * and each operation with its type, source and type-specific fields in
 * camelCase plus a plain-language description.
 *
 * Fee-bump envelopes are supported: the outer fee and fee source are reported
 * and the inner transaction is decoded for the remaining fields.
 *
 * Body: { xdr: string }
 *
 * @returns {{ fee, feeXLM, sourceAccount, sequenceNumber, timeBounds, memo,
 *   operationCount, operations, envelopeType, feeBump }}
 * @throws {Error} 400 when xdr is missing, not valid base64, or not a valid
 *   transaction envelope
 *
 * @example
 * POST /utils/decode-transaction
 * { "xdr": "AAAAAgAAAAD..." }
 */
router.post("/decode-transaction", validateBody(schemas.decodeTransaction), (req, res, next) => {
  try {
    const { xdr: envelopeXdr } = req.body || {};

    if (typeof envelopeXdr !== "string" || envelopeXdr.trim() === "") {
      throw createValidationError("Field 'xdr' is required and must be a base64-encoded transaction envelope.");
    }

    const input = envelopeXdr.trim();
    if (!BASE64_PATTERN.test(input) || input.length % 4 !== 0) {
      throw createValidationError("Field 'xdr' is not valid base64.");
    }

    const networkPassphrase = process.env.STELLAR_NETWORK === "mainnet"
      ? Networks.PUBLIC
      : Networks.TESTNET;

    let envelope;
    try {
      envelope = TransactionBuilder.fromXDR(input, networkPassphrase);
    } catch (e) {
      throw createValidationError(
        `Field 'xdr' is valid base64 but could not be decoded as a Stellar transaction envelope: ${e.message}`,
      );
    }

    const isFeeBump = envelope instanceof FeeBumpTransaction;
    const tx = isFeeBump ? envelope.innerTransaction : envelope;
    const fee = String(envelope.fee);

    const memo = tx.memo && tx.memo.type !== "none"
      ? {
          type: tx.memo.type,
          value: Buffer.isBuffer(tx.memo.value)
            ? tx.memo.value.toString("hex")
            : String(tx.memo.value),
        }
      : null;

    const timeBounds = tx.timeBounds
      ? {
          minTime: formatTimeBound(tx.timeBounds.minTime),
          maxTime: formatTimeBound(tx.timeBounds.maxTime),
        }
      : null;

    const operations = tx.operations.map((op, index) => formatDecodedOperation(op, index));

    return success(res, {
      envelopeType: isFeeBump ? "fee_bump" : "transaction",
      fee,
      feeXLM: formatStroopsToXlm(fee),
      sourceAccount: tx.source,
      sequenceNumber: tx.sequence,
      timeBounds,
      memo,
      operationCount: operations.length,
      operations,
      feeBump: isFeeBump
        ? {
            feeSource: envelope.feeSource,
            innerFee: String(tx.fee),
            innerFeeXLM: formatStroopsToXlm(tx.fee),
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /utils/network-passphrase
 * Returns the Stellar network passphrase for the currently configured network.
 * Useful for developers building and signing transactions.
 *
 * The network is determined by the STELLAR_NETWORK env var (defaults to "testnet").
 *
 * @returns {{ network: string, passphrase: string }}
 *
 * @example
 * GET /utils/network-passphrase
 * { "network": "testnet", "passphrase": "Test SDF Network ; September 2015" }
 */
router.get("/network-passphrase", (req, res, next) => {
  try {
    const network = process.env.STELLAR_NETWORK || "testnet";
    const passphrase = network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;

    return success(res, { network, passphrase });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /utils/keypair
 * Generates a new random Stellar keypair for testnet use.
 * Only available when STELLAR_NETWORK=testnet.
 *
 * @returns {{ publicKey, secretKey, warning }}
 * @throws {Error} 403 if not on testnet
 */
router.get("/keypair", (req, res, next) => {
  try {
    const network = process.env.STELLAR_NETWORK || "testnet";
    if (network !== "testnet") {
      const err = new Error("Keypair generation is only available on testnet.");
      err.statusCode = 403;
      throw err;
    }

    const keypair = Keypair.random();
    return success(res, {
      publicKey: keypair.publicKey(),
      secretKey: keypair.secret(),
      warning: "Never share your secret key",
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /utils/simulate-payment
 * Dry-runs a payment against live account state without submitting anything.
 *
 * Body: { source, destination, amount, assetCode?, assetIssuer? }
 * Omit assetCode (or pass "XLM") for native payments.
 *
 * Checks performed:
 *   - sender exists and has enough spendable balance (XLM keeps the minimum reserve)
 *   - destination exists
 *   - destination holds an authorized trustline for non-native assets
 *
 * @returns {{ canSend: boolean, warnings: Array<{ type: string, message: string }> }}
 */
router.post("/simulate-payment", validateBody(schemas.simulatePayment), async (req, res, next) => {
  try {
    const { source, destination, amount, assetCode, assetIssuer } = req.body || {};
    validateAccountId(source);
    validateAccountId(destination);

    const amountNum = Number(amount);
    if (amount === undefined || amount === null || !Number.isFinite(amountNum) || amountNum <= 0) {
      throw createValidationError("Field 'amount' must be a positive number.");
    }

    const isNative = !assetCode || String(assetCode).toUpperCase() === "XLM";
    if (!isNative) validateAccountId(assetIssuer);
    const code = isNative ? "XLM" : String(assetCode).toUpperCase();

    const matchesAsset = (b) =>
      isNative
        ? b.asset_type === "native"
        : b.asset_code === code && b.asset_issuer === assetIssuer;

    const isNotFound = (err) =>
      (err && err.response && err.response.status === 404) || (err && err.name === "NotFoundError");

    const warnings = [];

    let sender = null;
    try {
      sender = await server.loadAccount(source);
    } catch (err) {
      if (!isNotFound(err)) throw err;
      warnings.push({ type: "sender_not_found", message: `Sender account ${source} does not exist.` });
    }

    if (sender) {
      const bal = (sender.balances || []).find(matchesAsset);
      if (!bal) {
        warnings.push({ type: "balance", message: `Sender does not hold ${code}.` });
      } else {
        let available = parseFloat(bal.balance) - parseFloat(bal.selling_liabilities || "0");
        if (isNative) {
          const subentries = Number(sender.subentry_count || 0);
          const sponsoring = Number(sender.num_sponsoring || 0);
          const sponsored = Number(sender.num_sponsored || 0);
          available -= (2 + subentries + sponsoring - sponsored) * 0.5;
        }
        if (available < amountNum) {
          warnings.push({
            type: "balance",
            message: `Insufficient ${code} balance: ${Math.max(available, 0).toFixed(7)} available, ${amountNum.toFixed(7)} required.`,
          });
        }
      }
    }

    let recipient = null;
    try {
      recipient = await server.loadAccount(destination);
    } catch (err) {
      if (!isNotFound(err)) throw err;
      warnings.push({
        type: "destination_not_found",
        message: `Destination account ${destination} does not exist.${isNative ? " Use create_account instead." : ""}`,
      });
    }

    if (recipient && !isNative) {
      const line = (recipient.balances || []).find(matchesAsset);
      if (!line) {
        warnings.push({ type: "trustline", message: `Recipient has no trustline for ${code}:${assetIssuer}.` });
      } else if (line.is_authorized === false) {
        warnings.push({ type: "trustline", message: `Recipient trustline for ${code} is not authorized.` });
      }
    }

    return success(res, {
      canSend: warnings.length === 0,
      source,
      destination,
      amount: amountNum.toFixed(7),
      asset: isNative ? { code: "XLM", issuer: null, type: "native" } : { code, issuer: assetIssuer, type: code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12" },
      warnings,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /utils/asset-contract-id
 * Derive the Soroban contract ID for any Stellar asset
 *
 * Query params:
 *   - asset: Asset string ("XLM" for native, or "CODE:ISSUER" for credit assets)
 *   - network: Optional network override ("testnet" or "mainnet")
 *
 * @returns {{ asset, contractId, network, networkPassphrase }}
 * @throws {Error} 400 for invalid assets or unknown networks
 *
 * @example
 * GET /utils/asset-contract-id?asset=XLM
 * GET /utils/asset-contract-id?asset=USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
 * GET /utils/asset-contract-id?asset=XLM&network=mainnet
 */
router.get("/asset-contract-id", (req, res, next) => {
  try {
    const { asset, network: networkOverride } = req.query;

    if (!asset || typeof asset !== "string" || asset.trim() === "") {
      const err = new Error("Query parameter 'asset' is required (e.g. 'XLM' or 'USDC:ISSUER').");
      err.statusCode = 400;
      err.isValidation = true;
      throw err;
    }

    const assetStr = asset.trim();
    let stellarAsset;
    let assetDisplay;

    // Parse asset string
    if (assetStr.toUpperCase() === "XLM") {
      stellarAsset = Asset.native();
      assetDisplay = "XLM";
    } else {
      const parts = assetStr.split(":");
      if (parts.length !== 2) {
        const err = new Error(
          `Invalid asset format. Use "XLM" for native or "CODE:ISSUER" for credit assets.`
        );
        err.statusCode = 400;
        err.isValidation = true;
        throw err;
      }

      const [code, issuer] = parts;

      // Validate asset code
      if (!code || code.length === 0 || code.length > 12) {
        const err = new Error(
          `Invalid asset code "${code}". Asset codes must be 1-12 alphanumeric characters.`
        );
        err.statusCode = 400;
        err.isValidation = true;
        throw err;
      }

      if (!/^[A-Za-z0-9]+$/.test(code)) {
        const err = new Error(
          `Invalid asset code "${code}". Only alphanumeric characters are allowed.`
        );
        err.statusCode = 400;
        err.isValidation = true;
        throw err;
      }

      // Validate issuer
      const { StrKey } = require("@stellar/stellar-sdk");
      if (!issuer || !StrKey.isValidEd25519PublicKey(issuer)) {
        const err = new Error(
          `Invalid issuer address "${issuer}". Must be a valid Stellar public key (G...).`
        );
        err.statusCode = 400;
        err.isValidation = true;
        throw err;
      }

      stellarAsset = new Asset(code, issuer);
      assetDisplay = `${code}:${issuer}`;
    }

    // Determine network
    let network, passphrase;
    if (networkOverride) {
      const lowerNetwork = networkOverride.toLowerCase();
      if (lowerNetwork === "testnet") {
        network = "testnet";
        passphrase = Networks.TESTNET;
      } else if (lowerNetwork === "mainnet") {
        network = "mainnet";
        passphrase = Networks.PUBLIC;
      } else {
        const err = new Error(
          `Unknown network "${networkOverride}". Valid values: "testnet", "mainnet".`
        );
        err.statusCode = 400;
        err.isValidation = true;
        throw err;
      }
    } else {
      // Use configured network
      const configuredNetwork = process.env.STELLAR_NETWORK || "testnet";
      network = configuredNetwork;
      passphrase = configuredNetwork === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
    }

    // Derive contract ID
    const contractId = stellarAsset.contractId(passphrase);

    return success(res, {
      asset: assetDisplay,
      contractId,
      network,
      networkPassphrase: passphrase,
    });
  } catch (err) {
    next(err);
  }
});

const FEDERATION_CACHE_TTL_MS = 5 * 60 * 1000;
const FEDERATION_FETCH_TIMEOUT_MS = 5000;
const FEDERATION_MAX_RESPONSE_BYTES = 100 * 1024;
const federationCache = new Map();

function createHttpError(statusCode, message, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function validateFederationDomain(rawDomain) {
  if (typeof rawDomain !== "string") {
    throw createValidationError("Query parameter 'domain' must be a DNS name.");
  }
  const domain = rawDomain.trim().toLowerCase();
  if (domain.length === 0 || domain.length > 253) {
    throw createValidationError("Query parameter 'domain' must be a valid DNS name (at most 253 characters).");
  }
  const labels = domain.split(".");
  if (labels.length < 2) {
    throw createValidationError("Query parameter 'domain' must be a valid DNS name.");
  }
  for (const label of labels) {
    if (label.length === 0 || label.length > 63) {
      throw createValidationError("Query parameter 'domain' must be a valid DNS name.");
    }
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) {
      throw createValidationError("Query parameter 'domain' must be a valid DNS name.");
    }
  }
  return domain;
}

function validateFederationName(rawName) {
  if (typeof rawName !== "string") {
    throw createValidationError("Query parameter 'q' must be a federation address of the form name*domain.");
  }
  const q = rawName.trim();
  const parts = q.split("*");
  if (parts.length !== 2) {
    throw createValidationError("Query parameter 'q' must be a federation address of the form name*domain.");
  }
  const [name, rawDomain] = parts;
  if (name.length === 0 || name.length > 64 || !/^[A-Za-z0-9._-]+$/.test(name)) {
    throw createValidationError("Federation address name is invalid.");
  }
  const domain = validateFederationDomain(rawDomain);
  return { name, domain };
}

function parseFederationServerUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.trim() === "") {
    throw createHttpError(404, "No FEDERATION_SERVER configured for this domain.", "FederationNotConfigured");
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch (_) {
    throw createHttpError(502, "FEDERATION_SERVER is not a valid URL.", "FederationLookupFailed");
  }
  if (parsed.protocol !== "https:") {
    throw createHttpError(502, "FEDERATION_SERVER must use https.", "FederationLookupFailed");
  }
  return parsed.toString();
}

async function fetchFederationServer(domain) {
  let toml;
  try {
    toml = await resolveToml(domain);
  } catch (_) {
    throw createHttpError(404, "No FEDERATION_SERVER configured for this domain.", "FederationNotConfigured");
  }
  const rawServer = toml && typeof toml === "object" ? toml.FEDERATION_SERVER : undefined;
  return parseFederationServerUrl(rawServer);
}

async function federationLookup(federationServer, params) {
  const url = new URL(federationServer);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  let response;
  try {
    response = await safeFetch(url.toString(), {
      timeoutMs: FEDERATION_FETCH_TIMEOUT_MS,
      maxBytes: FEDERATION_MAX_RESPONSE_BYTES,
      maxRedirects: 0,
    });
  } catch (err) {
    if (err && (err.code === "ResponseTooLarge" || /too large|maxBytes|size/i.test(err.message || ""))) {
      throw createHttpError(502, "Federation server response exceeded the size limit.", "FederationLookupFailed");
    }
    throw createHttpError(502, "Federation lookup failed.", "FederationLookupFailed");
  }
  if (!response || response.status === 404) {
    throw createHttpError(502, "Federation lookup failed.", "FederationLookupFailed");
  }
  if (response.status < 200 || response.status >= 300) {
    throw createHttpError(502, "Federation lookup failed.", "FederationLookupFailed");
  }
  let body = response.data !== undefined ? response.data : response.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch (_) {
      throw createHttpError(502, "Federation server returned invalid JSON.", "FederationLookupFailed");
    }
  }
  if (!body || typeof body !== "object") {
    throw createHttpError(502, "Federation server returned an invalid response.", "FederationLookupFailed");
  }
  return body;
}

function normalizeFederationResult(query, body, federationServer) {
  const accountId = body.account_id;
  if (typeof accountId !== "string" || !StrKey.isValidEd25519PublicKey(accountId)) {
    throw createHttpError(502, "Federation server returned an invalid account_id.", "FederationLookupFailed");
  }
  const memoType = body.memo_type === undefined || body.memo_type === null ? null : body.memo_type;
  if (memoType !== null && !["text", "id", "hash"].includes(memoType)) {
    throw createHttpError(502, "Federation server returned an invalid memo_type.", "FederationLookupFailed");
  }
  const memo = body.memo === undefined ? null : body.memo;
  return { query, accountId, memoType, memo, federationServer };
}

/**
 * GET /utils/federation/resolve
 * Resolve a SEP-2 federation address (forward) or account ID (reverse).
 *
 * Query params:
 *   - q: federation address ("alice*example.com") for type=name, or a G... account ID for type=id
 *   - type: "name" (default) or "id"
 *   - domain: required for type=id
 *
 * @returns {{ query, accountId, memoType, memo, federationServer }}
 * @throws {Error} 400 on malformed query, 404 FederationNotConfigured, 502 FederationLookupFailed
 */
router.get("/federation/resolve", async (req, res, next) => {
  try {
    const { q, type, domain: rawDomain } = req.query;
    const lookupType = type === undefined ? "name" : type;
    if (lookupType !== "name" && lookupType !== "id") {
      throw createValidationError("Query parameter 'type' must be 'name' or 'id'.");
    }
    if (typeof q !== "string" || q.trim() === "") {
      throw createValidationError("Query parameter 'q' is required.");
    }

    let domain;
    let lookupParams;
    let query;
    if (lookupType === "name") {
      const parsed = validateFederationName(q);
      domain = parsed.domain;
      query = `${parsed.name}*${domain}`;
      lookupParams = { type: "name", q: query };
    } else {
      const accountId = q.trim();
      if (!StrKey.isValidEd25519PublicKey(accountId)) {
        throw createValidationError("Query parameter 'q' must be a valid Stellar account ID (G...) for type=id.");
      }
      domain = validateFederationDomain(rawDomain);
      query = accountId;
      lookupParams = { type: "id", q: accountId, domain };
    }

    const cacheKey = `${lookupType}:${query}:${domain}`;
    const cached = federationCache.get(cacheKey);
    if (cached && Date.now() < cached.expires) {
      return success(res, cached.value);
    }

    const federationServer = await fetchFederationServer(domain);
    const body = await federationLookup(federationServer, lookupParams);
    const result = normalizeFederationResult(query, body, federationServer);

    federationCache.set(cacheKey, { value: result, expires: Date.now() + FEDERATION_CACHE_TTL_MS });
    return success(res, result);
  } catch (err) {
    return next(err);
  }
});

let reserveCache;
router.get("/reserve-calculator", declareParams(["subentries","trustlines","offers","signers","dataEntries","sponsoring","sponsored"]), async (req, res, next) => {
  try {
    const names = ["subentries", "trustlines", "offers", "signers", "dataEntries", "sponsoring", "sponsored"];
    const counts = {};
    for (const name of names) {
      const raw = req.query[name];
      if (raw !== undefined && (typeof raw !== "string" || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))) throw createValidationError(name + " must be a non-negative integer.");
      counts[name] = raw === undefined ? 0 : Number(raw);
    }
    const parts = ["trustlines", "offers", "signers", "dataEntries"];
    if (req.query.subentries !== undefined && parts.some(name => req.query[name] !== undefined)) throw createValidationError("Do not mix subentries and a breakdown.");
    const subentries = req.query.subentries === undefined ? parts.reduce((sum, name) => sum + counts[name], 0) : counts.subentries;
    if (subentries > 1000) throw createValidationError("Total subentries cannot exceed 1000.");
    if (counts.sponsored > 2 + subentries) throw createValidationError("sponsored exceeds 2 + subentries.");
    if (!reserveCache || Date.now() >= reserveCache.expires) {
      const result = await server.ledgers().order("desc").limit(1).call();
      const raw = result.records?.[0]?.base_reserve_in_stroops;
      if (!/^\d+$/.test(String(raw))) throw new Error("Latest ledger has no valid base reserve.");
      reserveCache = { value: BigInt(raw), expires: Date.now() + 300000 };
    }
    const minimum = (2n + BigInt(subentries) + BigInt(counts.sponsoring) - BigInt(counts.sponsored)) * reserveCache.value;
    return success(res, { baseReserveXLM: formatStroopsToXlm(reserveCache.value), subentries, sponsoring: counts.sponsoring, sponsored: counts.sponsored, minimumBalanceXLM: formatStroopsToXlm(minimum), minimumBalanceStroops: minimum.toString() });
  } catch (err) { next(err); }
});
/**
 * POST /utils/simulate-transaction
 * Dry-runs a signed or unsigned transaction XDR against live Horizon state
 * without ever submitting it.  Developers use this to catch bad sequence
 * numbers, expired time bounds, low fees and per-operation problems before
 * they waste a submission attempt.
 *
 * Body: { xdr: string }   — base64-encoded transaction envelope, up to 100 operations.
 *
 * Returns: { valid: boolean, errors: string[], warnings: string[], checks: object }
 *
 * Checks performed:
 *   TRANSACTION LEVEL
 *     source_account_exists — the source account must exist on-chain
 *     bad_sequence          — seq must equal account.sequence + 1
 *     insufficient_fee      — fee < baseFee × opCount  → error
 *                             fee > 100 × baseFee × opCount → warning (high_fee)
 *     time_bounds           — expired maxTime → error
 *                             not-yet-valid minTime → warning
 *                             missing bounds → warning
 *   OPERATION LEVEL (per op, by type)
 *     payment               — destination_exists, trustline_present, trustline_authorized
 *     create_account        — destination_must_not_exist, starting_balance_sufficient
 *     change_trust          — issuer_exists
 *     other types           — unchecked_operation warning
 */
router.post("/simulate-transaction", validateBody(schemas.simulateTransaction), async (req, res, next) => {
  try {
    const { xdr: envelopeXdr } = req.body || {};

    if (typeof envelopeXdr !== "string" || envelopeXdr.trim() === "") {
      const err = new Error("Field 'xdr' is required and must be a base64-encoded transaction envelope.");
      err.statusCode = 400;
      err.isValidation = true;
      throw err;
    }

    const input = envelopeXdr.trim();
    if (!BASE64_PATTERN.test(input) || input.length % 4 !== 0) {
      return res.status(400).json({
        success: false,
        error: { type: "InvalidXDR", message: "Field 'xdr' is not valid base64." },
      });
    }

    const networkPassphrase = process.env.STELLAR_NETWORK === "mainnet"
      ? Networks.PUBLIC
      : Networks.TESTNET;

    let tx;
    try {
      const envelope = TransactionBuilder.fromXDR(input, networkPassphrase);
      // Unwrap fee-bump to the inner transaction for all checks.
      tx = envelope instanceof FeeBumpTransaction ? envelope.innerTransaction : envelope;
    } catch (e) {
      return res.status(400).json({
        success: false,
        error: {
          type: "InvalidXDR",
          message: `Field 'xdr' could not be decoded as a Stellar transaction: ${e.message}`,
        },
      });
    }

    const MAX_OPS = 100;
    if (tx.operations.length > MAX_OPS) {
      return res.status(400).json({
        success: false,
        error: {
          type: "InvalidXDR",
          message: `Transaction has ${tx.operations.length} operations; maximum is ${MAX_OPS}.`,
        },
      });
    }

    const errors = [];
    const warnings = [];
    const checks = {};

    // ── Helpers ───────────────────────────────────────────────────────────────
    function isNotFound(err) {
      return (err && err.response && err.response.status === 404) ||
             (err && err.name === "NotFoundError");
    }

    async function tryLoadAccount(id) {
      try {
        return { account: await server.loadAccount(id), err: null };
      } catch (e) {
        if (isNotFound(e)) return { account: null, err: "not_found" };
        throw e;
      }
    }

    // ── 1. Source account ─────────────────────────────────────────────────────
    const sourceId = tx.source;
    const { account: sourceAccount, err: sourceErr } = await tryLoadAccount(sourceId);

    checks.source_account_exists = { result: !sourceErr, accountId: sourceId };
    if (sourceErr) {
      errors.push(`source_account_exists: Account ${sourceId} does not exist.`);
    }

    // ── 2. Sequence number ────────────────────────────────────────────────────
    if (sourceAccount) {
      const currentSeq = BigInt(sourceAccount.sequence);
      const txSeq = BigInt(tx.sequence);
      const expected = currentSeq + 1n;
      const seqOk = txSeq === expected;
      checks.bad_sequence = {
        result: seqOk,
        txSequence: tx.sequence,
        accountSequence: sourceAccount.sequence,
        expected: expected.toString(),
      };
      if (!seqOk) {
        errors.push(
          `bad_sequence: Transaction sequence ${tx.sequence} does not equal account sequence + 1 (expected ${expected}).`
        );
      }
    }

    // ── 3. Fee ────────────────────────────────────────────────────────────────
    let baseFeeStroops = 100; // protocol minimum
    try {
      const feeStats = await server.feeStats();
      baseFeeStroops = parseInt(feeStats.last_ledger_base_fee, 10) || 100;
    } catch (_) {
      // non-fatal: fall back to protocol minimum
    }
    const opCount = tx.operations.length || 1;
    const txFee = parseInt(tx.fee, 10) || 0;
    const minFee = baseFeeStroops * opCount;
    const highFeeThreshold = baseFeeStroops * opCount * 100;
    const feeOk = txFee >= minFee;
    checks.insufficient_fee = {
      result: feeOk,
      txFee,
      minRequired: minFee,
      baseFeePerOp: baseFeeStroops,
      operationCount: opCount,
    };
    if (!feeOk) {
      errors.push(
        `insufficient_fee: Fee ${txFee} stroops is less than minimum ${minFee} stroops (${baseFeeStroops} × ${opCount} ops).`
      );
    } else if (txFee > highFeeThreshold) {
      warnings.push(
        `high_fee: Fee ${txFee} stroops is more than 100× the minimum ${minFee} stroops — this is unusually high.`
      );
    }

    // ── 4. Time bounds ────────────────────────────────────────────────────────
    const now = Math.floor(Date.now() / 1000);
    const tb = tx.timeBounds || null;
    if (!tb) {
      checks.time_bounds = { result: "missing" };
      warnings.push("time_bounds: No time bounds set — the transaction never expires.");
    } else {
      const maxTime = tb.maxTime ? Number(tb.maxTime) : 0;
      const minTime = tb.minTime ? Number(tb.minTime) : 0;
      let timeBoundsOk = true;

      if (maxTime > 0 && now > maxTime) {
        timeBoundsOk = false;
        errors.push(
          `time_bounds: Transaction expired at ${new Date(maxTime * 1000).toISOString()} (now ${new Date(now * 1000).toISOString()}).`
        );
      }
      if (minTime > 0 && now < minTime) {
        warnings.push(
          `time_bounds: Transaction not yet valid — becomes valid at ${new Date(minTime * 1000).toISOString()}.`
        );
      }
      checks.time_bounds = {
        result: timeBoundsOk ? "ok" : "expired",
        minTime: minTime || null,
        maxTime: maxTime || null,
        nowUnix: now,
      };
    }

    // ── 5. Per-operation checks ───────────────────────────────────────────────
    const opChecks = [];

    // Cache account lookups within this request to avoid redundant Horizon calls.
    const acctCache = new Map();
    async function cachedLoadAccount(id) {
      if (acctCache.has(id)) return acctCache.get(id);
      const result = await tryLoadAccount(id);
      acctCache.set(id, result);
      return result;
    }

    for (let i = 0; i < tx.operations.length; i++) {
      const op = tx.operations[i];
      const opResult = { index: i, type: toSnakeCaseType(op.type), errors: [], warnings: [] };

      if (op.type === "payment") {
        const destId = op.destination;
        const { account: destAcct } = await cachedLoadAccount(destId);
        opResult.destination = destId;
        if (!destAcct) {
          opResult.errors.push(`destination_exists: Destination ${destId} does not exist.`);
        } else {
          // Check trustline for non-native assets.
          const isNativePayment = op.asset && op.asset.isNative ? op.asset.isNative() : (op.asset && op.asset.type === "native");
          if (!isNativePayment && op.asset) {
            const assetCode = op.asset.getCode ? op.asset.getCode() : op.asset.code;
            const assetIssuer = op.asset.getIssuer ? op.asset.getIssuer() : op.asset.issuer;
            const line = (destAcct.balances || []).find(
              (b) => b.asset_code === assetCode && b.asset_issuer === assetIssuer
            );
            if (!line) {
              opResult.errors.push(`trustline_present: Destination has no trustline for ${assetCode}:${assetIssuer}.`);
            } else if (line.is_authorized === false) {
              opResult.errors.push(`trustline_authorized: Destination trustline for ${assetCode} is not authorized.`);
            }
          }
        }

      } else if (op.type === "createAccount") {
        const destId = op.destination;
        const { account: destAcct } = await cachedLoadAccount(destId);
        opResult.destination = destId;
        if (destAcct) {
          opResult.errors.push(`destination_must_not_exist: Account ${destId} already exists; create_account would fail.`);
        }
        // Check the source has enough to fund.
        if (sourceAccount) {
          const startingBalance = parseFloat(op.startingBalance || "0");
          const sourceNative = (sourceAccount.balances || []).find((b) => b.asset_type === "native");
          const rawBalance = parseFloat(sourceNative ? sourceNative.balance : "0");
          const subentries = Number(sourceAccount.subentry_count || 0);
          const minReserve = (2 + subentries) * 0.5;
          const available = rawBalance - minReserve - parseFloat(sourceNative ? sourceNative.selling_liabilities || "0" : "0");
          if (startingBalance > available) {
            opResult.errors.push(
              `starting_balance_sufficient: Starting balance ${startingBalance.toFixed(7)} XLM exceeds available source balance ${Math.max(available, 0).toFixed(7)} XLM.`
            );
          }
        }

      } else if (op.type === "changeTrust") {
        // Verify the issuer exists (unless it's a pool share trustline).
        if (op.line && op.line.assetA === undefined) {
          // Regular asset trustline
          const issuerId = op.line.getIssuer ? op.line.getIssuer() : (op.line.issuer || null);
          if (issuerId) {
            const { account: issuerAcct } = await cachedLoadAccount(issuerId);
            opResult.issuer = issuerId;
            if (!issuerAcct) {
              opResult.errors.push(`issuer_exists: Asset issuer ${issuerId} does not exist.`);
            }
          }
        }

      } else {
        // All other operation types are not specifically checked.
        opResult.warnings.push(
          `unchecked_operation: Operation type '${toSnakeCaseType(op.type)}' has no specific checks.`
        );
      }

      opChecks.push(opResult);
    }

    checks.operations = opChecks;

    // Collect per-operation errors and warnings into the top-level arrays.
    for (const op of opChecks) {
      errors.push(...op.errors);
      warnings.push(...op.warnings);
    }

    return success(res, {
      valid: errors.length === 0,
      errors,
      warnings,
      checks,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
