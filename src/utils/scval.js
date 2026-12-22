/**
 * ScVal XDR codec for Soroban contract values.
 *
 * `POST /utils/decode-xdr` covers transaction envelopes, but contract
 * arguments, return values and event topics are `ScVal` XDR — developers
 * otherwise have to decode those by hand. This module implements the `ScVal`
 * union from Stellar protocol 21 (stellar-xdr v21.x, the encoding used by
 * `@stellar/stellar-sdk` v12.x) with no external dependencies so the wire
 * format can be reasoned about — and tested — in isolation.
 *
 * Two entry points mirror the HTTP endpoints:
 *
 *   decodeScVal(xdr)   ->  { xdr, type, tree, value }
 *   encodeScVal(tree)  ->  { xdr }
 *
 * `tree` is the lossless typed representation: every node carries its `type`
 * name and its exact value, so `encodeScVal(decodeScVal(x).tree).xdr === x`
 * holds for every supported type. `value` is a JSON-friendly convenience view:
 *
 *   - integers outside the safe range become decimal strings
 *   - bytes become lowercase hex, strings stay UTF-8
 *   - addresses become StrKey strings (`G…` accounts, `C…` contracts)
 *   - `void` and `ledger-key-contract-instance` become `null`
 *   - `vec` becomes an array, `map` an object keyed by `String(key)`
 *
 * Two limits are enforced here and mirrored by the route-scoped body parser:
 *
 *   - MAX_BODY_BYTES (64 KB) — the serialized payload / base64 XDR size
 *   - MAX_DEPTH (20)         — ScVal tree nesting depth, root counted as 1
 *
 * Every rejection is a `400 InvalidScVal` error built by `invalidScVal()`.
 */
"use strict";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_DEPTH = 20;

/* ── Errors ────────────────────────────────────────────────────────────────── */

/**
 * Builds the error every invalid input in this module produces.
 *
 * Deliberately *not* flagged `isValidation`: the central error handler maps
 * that flag to `ValidationError`, whereas these failures must surface as
 * `400 InvalidScVal` through the handler's generic `statusCode`/`type` path.
 *
 * @param {string} message - Human-readable reason the input was rejected.
 * @returns {Error} Error carrying `statusCode: 400` and `type: "InvalidScVal"`.
 */
function invalidScVal(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.type = "InvalidScVal";
  return err;
}

/**
 * Body parser error handler for the two ScVal endpoints.
 *
 * Mounted next to the route-scoped 64 KB JSON parser so a body that is too
 * large or malformed reports `InvalidScVal` instead of the global
 * `PayloadTooLargeError`/parse error.
 *
 * @param {Error} err - Error raised by `express.json`.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {Function} next
 */
function scvalBodyErrorHandler(err, req, res, next) {
  if (!err) return next();
  return res.status(400).json({
    success: false,
    error: {
      type: "InvalidScVal",
      message: "Request body must be valid JSON no larger than 64 KB.",
    },
  });
}

/* ── ScValType (protocol 21) ───────────────────────────────────────────────── */

/**
 * Canonical type name -> `ScValType` discriminator.
 *
 * Built with a null prototype so names inherited from `Object.prototype`
 * (`constructor`, `toString`, …) cannot be mistaken for real type names.
 */
const SCVAL_TYPE_CODES = Object.assign(Object.create(null), {
  bool: 0,
  void: 1,
  error: 2,
  u32: 3,
  i32: 4,
  u64: 5,
  i64: 6,
  timepoint: 7,
  duration: 8,
  u128: 9,
  i128: 10,
  u256: 11,
  i256: 12,
  bytes: 13,
  string: 14,
  symbol: 15,
  vec: 16,
  map: 17,
  address: 18,
  "contract-instance": 19,
  "ledger-key-contract-instance": 20,
  "ledger-key-nonce": 21,
});

/** `ScValType` discriminator -> canonical type name. */
const SCVAL_TYPE_NAMES = Object.assign(
  Object.create(null),
  Object.fromEntries(
    Object.entries(SCVAL_TYPE_CODES).map(([name, code]) => [code, name])
  )
);

/** `SCErrorType` values in declaration order (protocol 21). */
const SC_ERROR_KINDS = [
  "contract",
  "wasmVm",
  "context",
  "storage",
  "object",
  "crypto",
  "events",
  "budget",
  "value",
  "auth",
];

/** Number of members in the `SCErrorCode` enum (0..9). */
const SC_ERROR_CODE_COUNT = 10;

/** StrKey version byte for `G…` accounts (`ED25519_PUBLIC_KEY = 6 << 3`). */
const STRKEY_ACCOUNT_VERSION = 6 << 3;

/** StrKey version byte for `C…` contracts (`CONTRACT = 2 << 3`). */
const STRKEY_CONTRACT_VERSION = 2 << 3;

const TWO_64 = 1n << 64n;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);

/* ── base32 (RFC 4648, uppercase, unpadded — the StrKey alphabet) ──────────── */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/**
 * Encodes bytes as unpadded, uppercase base32.
 *
 * @param {Buffer} buf
 * @returns {string}
 */
function encodeBase32(buf) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (let i = 0; i < buf.length; i++) {
    value = ((value << 8) | buf[i]) >>> 0;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

/**
 * Decodes unpadded, uppercase base32.
 *
 * @param {string} str
 * @param {string} what - Field name used in error messages.
 * @returns {Buffer}
 */
function decodeBase32(str, what) {
  if (typeof str !== "string" || str.length === 0) {
    throw invalidScVal(`\`${what}\` must be a non-empty base32 string.`);
  }
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < str.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(str[i]);
    if (idx === -1) {
      throw invalidScVal(
        `\`${what}\` contains an invalid base32 character at position ${i}.`
      );
    }
    value = ((value << 5) | idx) >>> 0;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  // Leftover bits are zero padding; anything else means the string is corrupt.
  if (bits > 0 && (value & ((1 << bits) - 1)) !== 0) {
    throw invalidScVal(`\`${what}\` has non-zero base32 padding bits.`);
  }
  return Buffer.from(out);
}

/* ── CRC16-XModem (poly 0x1021, init 0, no reflect, no xorout) ─────────────── */

/**
 * CRC16-XModem over `buf`.
 *
 * @param {Buffer} buf
 * @returns {number} 16-bit checksum.
 */
function crc16xmodem(buf) {
  let crc = 0;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i] << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

/* ── StrKey (version byte + payload + CRC16, base32) ───────────────────────── */

/**
 * Encodes a 32-byte payload as a StrKey string.
 *
 * @param {number} version - StrKey version byte (48 for `G`, 16 for `C`).
 * @param {Buffer} payload - Exactly 32 bytes.
 * @param {string} what - Field name used in error messages.
 * @returns {string} 56-character StrKey.
 */
function encodeStrKey(version, payload, what) {
  if (!Buffer.isBuffer(payload) || payload.length !== 32) {
    throw invalidScVal(`\`${what}\` must be a 32-byte key.`);
  }
  const body = Buffer.concat([Buffer.from([version]), payload]);
  const sum = crc16xmodem(body);
  const raw = Buffer.concat([body, Buffer.from([sum & 0xff, (sum >> 8) & 0xff])]);
  return encodeBase32(raw);
}

/**
 * Decodes a StrKey string into its 32-byte payload, verifying both the
 * version byte and the CRC16 checksum.
 *
 * @param {string} str
 * @param {number} version - Expected StrKey version byte.
 * @param {string} what - Field name used in error messages.
 * @returns {Buffer} 32 bytes.
 */
function decodeStrKey(str, version, what) {
  if (typeof str !== "string" || str.length !== 56) {
    throw invalidScVal(
      `\`${what}\` must be a 56-character StrKey (got ${
        typeof str === "string" ? str.length : typeof str
      }).`
    );
  }
  const raw = decodeBase32(str, what);
  if (raw.length !== 35) {
    throw invalidScVal(`\`${what}\` does not decode to 35 bytes.`);
  }
  if (raw[0] !== version) {
    const expected = version === STRKEY_ACCOUNT_VERSION ? "G" : "C";
    throw invalidScVal(
      `\`${what}\` is not a valid ${expected}-prefixed StrKey (wrong version byte).`
    );
  }
  const checksum = raw[33] | (raw[34] << 8);
  if (crc16xmodem(raw.subarray(0, 33)) !== checksum) {
    throw invalidScVal(`\`${what}\` has an invalid StrKey checksum.`);
  }
  return raw.subarray(1, 33);
}

/** Encodes 32 bytes as a `G…` account public key. */
function encodeAccountKey(payload, what = "address") {
  return encodeStrKey(STRKEY_ACCOUNT_VERSION, payload, what);
}

/** Decodes a `G…` account public key into 32 bytes. */
function decodeAccountKey(str, what = "address") {
  return decodeStrKey(str, STRKEY_ACCOUNT_VERSION, what);
}

/** Encodes 32 bytes as a `C…` contract id. */
function encodeContractKey(payload, what = "address") {
  return encodeStrKey(STRKEY_CONTRACT_VERSION, payload, what);
}

/** Decodes a `C…` contract id into 32 bytes. */
function decodeContractKey(str, what = "address") {
  return decodeStrKey(str, STRKEY_CONTRACT_VERSION, what);
}

/* ── Base64 ────────────────────────────────────────────────────────────────── */

/**
 * Strictly decodes canonical, padded base64.
 *
 * Node's decoder silently drops invalid characters, so the round trip back to
 * base64 is used to prove the input was canonical in the first place.
 *
 * @param {string} str
 * @param {string} what - Field name used in error messages.
 * @returns {Buffer}
 */
function decodeBase64(str, what) {
  if (typeof str !== "string") {
    throw invalidScVal(`\`${what}\` must be a base64-encoded string.`);
  }
  if (str.length === 0) {
    throw invalidScVal(`\`${what}\` must not be empty.`);
  }
  if (str.length % 4 !== 0) {
    throw invalidScVal(
      `\`${what}\` is not valid base64: its length must be a multiple of 4 (padding required).`
    );
  }
  const buf = Buffer.from(str, "base64");
  if (buf.length === 0 || buf.toString("base64") !== str) {
    throw invalidScVal(`\`${what}\` is not valid base64.`);
  }
  return buf;
}

/* ── UTF-8 ─────────────────────────────────────────────────────────────────── */

/**
 * Validates that `buf` is well-formed UTF-8 (no overlong forms, surrogates or
 * out-of-range code points), so string round trips stay byte-exact.
 *
 * @param {Buffer} buf
 * @returns {boolean}
 */
function isValidUtf8(buf) {
  let i = 0;
  const n = buf.length;
  while (i < n) {
    const b0 = buf[i];
    if (b0 <= 0x7f) {
      i += 1;
      continue;
    }
    let extra;
    let cp;
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      extra = 1;
      cp = b0 & 0x1f;
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      extra = 2;
      cp = b0 & 0x0f;
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      extra = 3;
      cp = b0 & 0x07;
    } else {
      return false;
    }
    if (i + extra >= n) return false;
    for (let k = 1; k <= extra; k++) {
      const bk = buf[i + k];
      if ((bk & 0xc0) !== 0x80) return false;
      cp = (cp << 6) | (bk & 0x3f);
    }
    if (extra === 2 && cp < 0x800) return false;
    if (extra === 3 && cp < 0x10000) return false;
    if (cp > 0x10ffff) return false;
    if (cp >= 0xd800 && cp <= 0xdfff) return false;
    i += extra + 1;
  }
  return true;
}

/**
 * Converts a JS string to UTF-8 bytes, rejecting lone surrogates that would
 * otherwise be silently replaced with U+FFFD and break the round trip.
 *
 * @param {string} value
 * @param {string} what - Field name used in error messages.
 * @returns {Buffer}
 */
function utf8ToBuffer(value, what) {
  if (typeof value !== "string") {
    throw invalidScVal(`\`${what}\` must be a string.`);
  }
  const buf = Buffer.from(value, "utf8");
  if (buf.toString("utf8") !== value) {
    throw invalidScVal(`\`${what}\` contains an unpaired surrogate code unit.`);
  }
  return buf;
}

/* ── Integer helpers ───────────────────────────────────────────────────────── */

/**
 * Normalises a JSON-safe integer (number, decimal string or BigInt) to BigInt.
 *
 * Numbers must be safe integers: anything above `2^53` must be supplied as a
 * decimal string, which is exactly how `decodeScVal` reports it.
 *
 * @param {unknown} value
 * @param {string} what - Field name used in error messages.
 * @returns {bigint}
 */
function toBigInt(value, what) {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      throw invalidScVal(`\`${what}\` must be an integer (got ${value}).`);
    }
    if (!Number.isSafeInteger(value)) {
      throw invalidScVal(
        `\`${what}\` exceeds the safe integer range; pass it as a decimal string.`
      );
    }
    return BigInt(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw invalidScVal(
        `\`${what}\` must be a decimal integer string (got ${JSON.stringify(value)}).`
      );
    }
    return BigInt(trimmed);
  }
  throw invalidScVal(
    `\`${what}\` must be a number or a decimal string (got ${
      value === null ? "null" : typeof value
    }).`
  );
}

/**
 * Parses `value` and asserts it fits the signed/unsigned range of `bits`.
 *
 * @param {unknown} value
 * @param {number} bits - 32, 64, 128 or 256.
 * @param {boolean} signed
 * @param {string} what - Field name used in error messages.
 * @returns {bigint}
 */
function parseBits(value, bits, signed, what) {
  const v = toBigInt(value, what);
  const min = signed ? -(1n << BigInt(bits - 1)) : 0n;
  const max = signed ? (1n << BigInt(bits - 1)) - 1n : (1n << BigInt(bits)) - 1n;
  if (v < min || v > max) {
    throw invalidScVal(
      `\`${what}\` is out of range for ${signed ? "i" : "u"}${bits} (${v} is not between ${min} and ${max}).`
    );
  }
  return v;
}

/** Floored BigInt division (JS `/` truncates toward zero). */
function floorDiv(a, b) {
  let q = a / b;
  if (a % b !== 0n && (a < 0n) !== (b < 0n)) q -= 1n;
  return q;
}

/** `value mod 2^64`, always in `[0, 2^64)`. */
function mod64(value) {
  const r = value % TWO_64;
  return r < 0n ? r + TWO_64 : r;
}

/** Wide integers stay exact: a number inside the safe range, else a decimal string. */
function wideValue(v) {
  if (v >= MIN_SAFE && v <= MAX_SAFE) return Number(v);
  return v.toString();
}

/* ── Reader ────────────────────────────────────────────────────────────────── */

/** Bounds-checked big-endian XDR reader. */
class Reader {
  constructor(buf) {
    this.buf = buf;
    this.pos = 0;
  }

  get remaining() {
    return this.buf.length - this.pos;
  }

  need(n, what) {
    if (this.remaining < n) {
      throw invalidScVal(
        `XDR payload is truncated: ${what} needs ${n} more byte(s) but only ${this.remaining} remain.`
      );
    }
  }

  u32(what) {
    this.need(4, what);
    const v = this.buf.readUInt32BE(this.pos);
    this.pos += 4;
    return v;
  }

  i32(what) {
    this.need(4, what);
    const v = this.buf.readInt32BE(this.pos);
    this.pos += 4;
    return v;
  }

  u64(what) {
    this.need(8, what);
    const v = this.buf.readBigUInt64BE(this.pos);
    this.pos += 8;
    return v;
  }

  i64(what) {
    this.need(8, what);
    const v = this.buf.readBigInt64BE(this.pos);
    this.pos += 8;
    return v;
  }

  bool(what) {
    const v = this.u32(what);
    if (v !== 0 && v !== 1) {
      throw invalidScVal(`Invalid boolean for ${what}: expected 0 or 1, got ${v}.`);
    }
    return v === 1;
  }

  raw(n, what) {
    this.need(n, what);
    const slice = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return slice;
  }

  varBytes(what, maxLen) {
    const len = this.u32(what);
    if (len > this.remaining) {
      throw invalidScVal(
        `XDR payload is truncated: ${what} declares ${len} byte(s) but only ${this.remaining} remain.`
      );
    }
    if (maxLen !== undefined && len > maxLen) {
      throw invalidScVal(`${what} is ${len} byte(s) long but is limited to ${maxLen}.`);
    }
    return this.raw(len, what);
  }

  arrayHeader(what) {
    const count = this.u32(what);
    // Every element needs at least 4 bytes, so this bounds any allocation.
    if (count > this.remaining) {
      throw invalidScVal(
        `XDR payload is truncated: ${what} declares ${count} element(s) but only ${this.remaining} byte(s) remain.`
      );
    }
    return count;
  }
}

/* ── Writer ────────────────────────────────────────────────────────────────── */

/** Growable big-endian XDR writer. */
class Writer {
  constructor() {
    this.parts = [];
    this.length = 0;
  }

  push(buf) {
    this.parts.push(buf);
    this.length += buf.length;
  }

  u32(v) {
    const b = Buffer.allocUnsafe(4);
    b.writeUInt32BE(v, 0);
    this.push(b);
  }

  i32(v) {
    const b = Buffer.allocUnsafe(4);
    b.writeInt32BE(v, 0);
    this.push(b);
  }

  u64(v) {
    const b = Buffer.allocUnsafe(8);
    b.writeBigUInt64BE(v, 0);
    this.push(b);
  }

  i64(v) {
    const b = Buffer.allocUnsafe(8);
    b.writeBigInt64BE(v, 0);
    this.push(b);
  }

  bool(v) {
    this.u32(v ? 1 : 0);
  }

  raw(buf) {
    this.push(buf);
  }

  varBytes(buf) {
    this.u32(buf.length);
    this.push(buf);
  }

  arrayHeader(count) {
    this.u32(count);
  }

  toBuffer() {
    return Buffer.concat(this.parts, this.length);
  }
}

/* ── Decode ────────────────────────────────────────────────────────────────── */

function readScAddress(reader) {
  const kind = reader.u32("ScAddressType");
  if (kind === 0) {
    const keyType = reader.u32("PublicKeyType");
    if (keyType !== 0) {
      throw invalidScVal(`Unknown PublicKeyType value ${keyType}.`);
    }
    return encodeAccountKey(reader.raw(32, "ed25519 public key"));
  }
  if (kind === 1) {
    return encodeContractKey(reader.raw(32, "contract id"));
  }
  throw invalidScVal(`Unknown ScAddressType value ${kind}.`);
}

function readScError(reader) {
  const typeCode = reader.u32("SCErrorType");
  const kind = SC_ERROR_KINDS[typeCode];
  if (!kind) {
    throw invalidScVal(`Unknown SCErrorType value ${typeCode}.`);
  }
  if (kind === "contract") {
    return { kind, code: reader.u32("contractCode") };
  }
  const code = reader.i32("SCErrorCode");
  if (code < 0 || code >= SC_ERROR_CODE_COUNT) {
    throw invalidScVal(`Unknown SCErrorCode value ${code}.`);
  }
  return { kind, code };
}

function readScContractInstance(reader, depth) {
  const execType = reader.u32("ContractExecutableType");
  let executable;
  if (execType === 0) {
    executable = { type: "wasm", hash: reader.raw(32, "wasm hash").toString("hex") };
  } else if (execType === 1) {
    executable = { type: "stellar-asset" };
  } else {
    throw invalidScVal(`Unknown ContractExecutableType value ${execType}.`);
  }

  let storage = null;
  if (reader.bool("contract instance storage")) {
    storage = readScMapEntries(reader, depth);
  }
  return { executable, storage };
}

function readScVec(reader, depth) {
  if (!reader.bool("vec")) return null;
  const count = reader.arrayHeader("vec");
  const items = [];
  for (let i = 0; i < count; i++) {
    items.push(readScVal(reader, depth + 1));
  }
  return items;
}

function readScMap(reader, depth) {
  if (!reader.bool("map")) return null;
  return readScMapEntries(reader, depth);
}

function readScMapEntries(reader, depth) {
  const count = reader.arrayHeader("map");
  const entries = [];
  for (let i = 0; i < count; i++) {
    const key = readScVal(reader, depth + 1);
    const value = readScVal(reader, depth + 1);
    entries.push({ key, value });
  }
  return entries;
}

/**
 * Reads one `ScVal` from `reader`.
 *
 * @param {Reader} reader
 * @param {number} depth - 1 for the root node.
 * @returns {{type: string, value: unknown}}
 */
function readScVal(reader, depth) {
  if (depth > MAX_DEPTH) {
    throw invalidScVal(
      `ScVal nesting depth exceeds the maximum of ${MAX_DEPTH}.`
    );
  }

  const code = reader.u32("ScVal type");
  const type = SCVAL_TYPE_NAMES[code];
  if (!type) {
    throw invalidScVal(`Unknown ScVal type discriminator ${code}.`);
  }

  switch (code) {
    case SCVAL_TYPE_CODES.bool:
      return { type, value: reader.bool("bool") };
    case SCVAL_TYPE_CODES.void:
      return { type, value: null };
    case SCVAL_TYPE_CODES.error:
      return { type, value: readScError(reader) };
    case SCVAL_TYPE_CODES.u32:
      return { type, value: reader.u32("u32") };
    case SCVAL_TYPE_CODES.i32:
      return { type, value: reader.i32("i32") };
    case SCVAL_TYPE_CODES.u64:
      return { type, value: wideValue(reader.u64("u64")) };
    case SCVAL_TYPE_CODES.i64:
      return { type, value: wideValue(reader.i64("i64")) };
    case SCVAL_TYPE_CODES.timepoint:
      return { type, value: wideValue(reader.u64("timepoint")) };
    case SCVAL_TYPE_CODES.duration:
      return { type, value: wideValue(reader.u64("duration")) };
    case SCVAL_TYPE_CODES.u128: {
      const hi = reader.u64("u128.hi");
      const lo = reader.u64("u128.lo");
      return { type, value: wideValue(hi * TWO_64 + lo) };
    }
    case SCVAL_TYPE_CODES.i128: {
      const hi = reader.i64("i128.hi");
      const lo = reader.u64("i128.lo");
      return { type, value: wideValue(hi * TWO_64 + lo) };
    }
    case SCVAL_TYPE_CODES.u256:
    case SCVAL_TYPE_CODES.i256: {
      const signed = code === SCVAL_TYPE_CODES.i256;
      const limbs = [];
      for (let i = 0; i < 4; i++) {
        limbs.push(signed ? reader.i64("i256") : reader.u64("u256"));
      }
      const value =
        limbs[0] * (1n << 192n) + limbs[1] * (1n << 128n) + limbs[2] * TWO_64 + limbs[3];
      return { type, value: wideValue(value) };
    }
    case SCVAL_TYPE_CODES.bytes:
      return { type, value: reader.varBytes("bytes").toString("hex") };
    case SCVAL_TYPE_CODES.string: {
      const buf = reader.varBytes("string");
      if (!isValidUtf8(buf)) {
        throw invalidScVal("`string` payload is not valid UTF-8.");
      }
      return { type, value: buf.toString("utf8") };
    }
    case SCVAL_TYPE_CODES.symbol: {
      const buf = reader.varBytes("symbol", 32);
      if (!isValidUtf8(buf)) {
        throw invalidScVal("`symbol` payload is not valid UTF-8.");
      }
      return { type, value: buf.toString("utf8") };
    }
    case SCVAL_TYPE_CODES.vec:
      return { type, value: readScVec(reader, depth) };
    case SCVAL_TYPE_CODES.map:
      return { type, value: readScMap(reader, depth) };
    case SCVAL_TYPE_CODES.address:
      return { type, value: readScAddress(reader) };
    case SCVAL_TYPE_CODES["contract-instance"]:
      return { type, value: readScContractInstance(reader, depth) };
    case SCVAL_TYPE_CODES["ledger-key-contract-instance"]:
      return { type, value: null };
    case SCVAL_TYPE_CODES["ledger-key-nonce"]:
      return { type, value: wideValue(reader.i64("nonce")) };
    default:
      throw invalidScVal(`Unhandled ScVal type ${code}.`);
  }
}

/**
 * Decodes a base64-encoded `ScVal`.
 *
 * @param {string} input - Canonical, padded base64 XDR.
 * @returns {{xdr: string, type: string, tree: object, value: unknown}}
 */
function decodeScVal(input) {
  if (typeof input !== "string") {
    throw invalidScVal("`xdr` must be a base64-encoded string.");
  }
  if (Buffer.byteLength(input) > MAX_BODY_BYTES) {
    throw invalidScVal(
      `Field \`xdr\` exceeds the ${MAX_BODY_BYTES}-byte request body limit.`
    );
  }
  const buf = decodeBase64(input, "xdr");
  const reader = new Reader(buf);
  const tree = readScVal(reader, 1);
  if (reader.remaining !== 0) {
    throw invalidScVal(
      `XDR payload has ${reader.remaining} trailing byte(s) after the ScVal.`
    );
  }
  return { xdr: buf.toString("base64"), type: tree.type, tree, value: nativeValue(tree) };
}

/* ── Native convenience values ─────────────────────────────────────────────── */

function mapToObject(entries) {
  const out = {};
  for (const entry of entries) {
    out[String(nativeValue(entry.key))] = nativeValue(entry.value);
  }
  return out;
}

/**
 * Flattens a tree node into its JSON-friendly convenience value.
 *
 * The tree stays authoritative: map key collisions (two entries whose keys
 * stringify alike) are resolved last-wins here but preserved in `tree`.
 *
 * @param {{type: string, value: unknown}} node
 * @returns {unknown}
 */
function nativeValue(node) {
  switch (node.type) {
    case "void":
    case "ledger-key-contract-instance":
      return null;
    case "vec":
      return node.value === null ? null : node.value.map(nativeValue);
    case "map":
      return node.value === null ? null : mapToObject(node.value);
    case "contract-instance":
      return {
        executable: { ...node.value.executable },
        storage:
          node.value.storage === null ? null : mapToObject(node.value.storage),
      };
    case "error":
      return { ...node.value };
    default:
      return node.value;
  }
}

/* ── Encode ────────────────────────────────────────────────────────────────── */

function expectNode(node, what) {
  if (node === null || typeof node !== "object" || Array.isArray(node)) {
    throw invalidScVal(
      `${what} must be an object with \`type\` and \`value\` fields.`
    );
  }
  if (typeof node.type !== "string") {
    throw invalidScVal(`${what} is missing a string \`type\` field.`);
  }
  return node;
}

function writeHexBytes(writer, value, what) {
  if (typeof value !== "string" || value.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(value)) {
    throw invalidScVal(`\`${what}\` must be an even-length hexadecimal string.`);
  }
  writer.varBytes(Buffer.from(value, "hex"));
}

/**
 * Writes a fixed-width `opaque(n)` (e.g. the 32-byte `Hash`), which carries
 * no length prefix unlike `opaque<>`.
 */
function writeFixedHexBytes(writer, value, length, what) {
  if (typeof value !== "string" || value.length !== length * 2 || !/^[0-9a-fA-F]*$/.test(value)) {
    throw invalidScVal(
      `\`${what}\` must be a ${length}-byte hexadecimal string (${length * 2} hex characters).`
    );
  }
  writer.raw(Buffer.from(value, "hex"));
}

function writeUtf8(writer, value, what, maxLen) {
  const buf = utf8ToBuffer(value, what);
  if (maxLen !== undefined && buf.length > maxLen) {
    throw invalidScVal(
      `\`${what}\` is ${buf.length} byte(s) long but is limited to ${maxLen}.`
    );
  }
  writer.varBytes(buf);
}

function writeWide(writer, value, bits, signed, what) {
  const v = parseBits(value, bits, signed, what);
  const limbCount = bits / 64;
  const limbs = new Array(limbCount);
  let rest = v;
  // Low limbs are unsigned 64-bit words; the leftover most-significant limb
  // keeps its sign so a signed wide integer round trips exactly.
  for (let i = limbCount - 1; i >= 1; i--) {
    limbs[i] = mod64(rest);
    rest = floorDiv(rest, TWO_64);
  }
  limbs[0] = rest;
  if (signed) writer.i64(limbs[0]);
  else writer.u64(limbs[0]);
  for (let i = 1; i < limbs.length; i++) {
    writer.u64(limbs[i]);
  }
}

function writeScError(writer, value, what) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw invalidScVal(`\`${what}\` must be an object with \`kind\` and \`code\`.`);
  }
  const kindIndex = SC_ERROR_KINDS.indexOf(value.kind);
  if (kindIndex === -1) {
    throw invalidScVal(
      `\`${what}.kind\` must be one of: ${SC_ERROR_KINDS.join(", ")}.`
    );
  }
  writer.u32(kindIndex);
  if (value.kind === "contract") {
    writer.u32(Number(parseBits(value.code, 32, false, `${what}.code`)));
    return;
  }
  const code = toBigInt(value.code, `${what}.code`);
  if (code < 0n || code >= BigInt(SC_ERROR_CODE_COUNT)) {
    throw invalidScVal(
      `\`${what}.code\` must be between 0 and ${SC_ERROR_CODE_COUNT - 1} for a ${value.kind} error.`
    );
  }
  writer.i32(Number(code));
}

function writeScAddress(writer, value, what) {
  if (typeof value !== "string") {
    throw invalidScVal(`\`${what}\` must be a G… or C… StrKey string.`);
  }
  if (value.startsWith("G")) {
    writer.u32(0);
    writer.u32(0);
    writer.raw(decodeAccountKey(value, what));
    return;
  }
  if (value.startsWith("C")) {
    writer.u32(1);
    writer.raw(decodeContractKey(value, what));
    return;
  }
  throw invalidScVal(`\`${what}\` must be a G… or C… StrKey string.`);
}

function writeScContractInstance(writer, value, depth, what) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw invalidScVal(
      `\`${what}\` must be an object with \`executable\` and \`storage\`.`
    );
  }
  const executable = value.executable;
  if (executable === null || typeof executable !== "object" || Array.isArray(executable)) {
    throw invalidScVal(`\`${what}.executable\` must be an object.`);
  }
  if (executable.type === "wasm") {
    writer.u32(0);
    writeFixedHexBytes(writer, executable.hash, 32, `${what}.executable.hash`);
  } else if (executable.type === "stellar-asset") {
    writer.u32(1);
  } else {
    throw invalidScVal(
      `\`${what}.executable.type\` must be "wasm" or "stellar-asset".`
    );
  }

  if (value.storage === null || value.storage === undefined) {
    writer.bool(false);
    return;
  }
  if (!Array.isArray(value.storage)) {
    throw invalidScVal(
      `\`${what}.storage\` must be null or an array of { key, value } entries.`
    );
  }
  writer.bool(true);
  writeScMapEntries(writer, value.storage, depth, `${what}.storage`);
}

function writeScVec(writer, value, depth, what) {
  if (value === null || value === undefined) {
    writer.bool(false);
    return;
  }
  if (!Array.isArray(value)) {
    throw invalidScVal(`\`${what}\` must be null or an array of ScVal nodes.`);
  }
  writer.bool(true);
  writer.arrayHeader(value.length);
  for (let i = 0; i < value.length; i++) {
    writeScVal(writer, value[i], depth + 1, `${what}[${i}]`);
  }
}

function writeScMapEntries(writer, entries, depth, what) {
  if (entries.length > 0x7fffffff) {
    throw invalidScVal(`\`${what}\` has too many entries.`);
  }
  writer.arrayHeader(entries.length);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw invalidScVal(`\`${what}[${i}]\` must be an object with \`key\` and \`value\`.`);
    }
    writeScVal(writer, entry.key, depth + 1, `${what}[${i}].key`);
    writeScVal(writer, entry.value, depth + 1, `${what}[${i}].value`);
  }
}

/**
 * Writes one `ScVal` node, rejecting anything outside the supported shape.
 *
 * @param {Writer} writer
 * @param {unknown} node
 * @param {number} depth - 1 for the root node.
 * @param {string} what - Path used in error messages.
 */
function writeScVal(writer, node, depth, what) {
  if (depth > MAX_DEPTH) {
    throw invalidScVal(
      `ScVal nesting depth exceeds the maximum of ${MAX_DEPTH}.`
    );
  }
  const typed = expectNode(node, what);
  const code = SCVAL_TYPE_CODES[typed.type];
  if (code === undefined) {
    throw invalidScVal(
      `Unknown ScVal type ${JSON.stringify(typed.type)} at ${what}.`
    );
  }
  writer.u32(code);

  switch (typed.type) {
    case "bool":
      if (typeof typed.value !== "boolean") {
        throw invalidScVal(`\`${what}.value\` must be a boolean.`);
      }
      writer.bool(typed.value);
      return;
    case "void":
    case "ledger-key-contract-instance":
      return;
    case "error":
      writeScError(writer, typed.value, `${what}.value`);
      return;
    case "u32":
      writer.u32(Number(parseBits(typed.value, 32, false, `${what}.value`)));
      return;
    case "i32":
      writer.i32(Number(parseBits(typed.value, 32, true, `${what}.value`)));
      return;
    case "u64":
      writer.u64(parseBits(typed.value, 64, false, `${what}.value`));
      return;
    case "i64":
      writer.i64(parseBits(typed.value, 64, true, `${what}.value`));
      return;
    case "timepoint":
    case "duration":
      writer.u64(parseBits(typed.value, 64, false, `${what}.value`));
      return;
    case "u128":
    case "u256":
      writeWide(writer, typed.value, typed.type === "u128" ? 128 : 256, false, `${what}.value`);
      return;
    case "i128":
    case "i256":
      writeWide(writer, typed.value, typed.type === "i128" ? 128 : 256, true, `${what}.value`);
      return;
    case "bytes":
      writeHexBytes(writer, typed.value, `${what}.value`);
      return;
    case "string":
      writeUtf8(writer, typed.value, `${what}.value`);
      return;
    case "symbol":
      writeUtf8(writer, typed.value, `${what}.value`, 32);
      return;
    case "vec":
      writeScVec(writer, typed.value, depth, `${what}.value`);
      return;
    case "map":
      if (typed.value === null || typed.value === undefined) {
        writer.bool(false);
        return;
      }
      if (!Array.isArray(typed.value)) {
        throw invalidScVal(
          `\`${what}.value\` must be null or an array of { key, value } entries.`
        );
      }
      writer.bool(true);
      writeScMapEntries(writer, typed.value, depth, `${what}.value`);
      return;
    case "address":
      writeScAddress(writer, typed.value, `${what}.value`);
      return;
    case "contract-instance":
      writeScContractInstance(writer, typed.value, depth, `${what}.value`);
      return;
    case "ledger-key-nonce":
      writer.i64(parseBits(typed.value, 64, true, `${what}.value`));
      return;
    default:
      throw invalidScVal(`Unhandled ScVal type ${typed.type}.`);
  }
}

/**
 * Encodes a typed ScVal tree back to base64 XDR.
 *
 * @param {unknown} tree - The `tree` produced by {@link decodeScVal}.
 * @returns {{xdr: string}}
 */
function encodeScVal(tree) {
  const node = expectNode(tree, "Field `tree`");

  let json;
  try {
    json = JSON.stringify(node);
  } catch (err) {
    throw invalidScVal(
      `Field \`tree\` is not JSON-serializable: ${err && err.message ? err.message : "unsupported value"}.`
    );
  }
  if (json === undefined) {
    throw invalidScVal("Field `tree` must be a JSON object.");
  }
  if (Buffer.byteLength(json) > MAX_BODY_BYTES) {
    throw invalidScVal(
      `Field \`tree\` exceeds the ${MAX_BODY_BYTES}-byte request body limit.`
    );
  }

  const writer = new Writer();
  writeScVal(writer, node, 1, "tree");
  return { xdr: writer.toBuffer().toString("base64") };
}

/* ── Request-body entry points (used by the routes) ────────────────────────── */

function expectObjectBody(body, what) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw invalidScVal(`Request body must be a JSON object ${what}.`);
  }
  return body;
}

/**
 * Validates `POST /utils/decode-scval`'s request body and decodes it.
 *
 * @param {unknown} body - Parsed JSON request body.
 * @returns {{xdr: string, type: string, tree: object, value: unknown}}
 */
function decodeScValRequest(body) {
  const parsed = expectObjectBody(body, "with an `xdr` field");
  if (!Object.prototype.hasOwnProperty.call(parsed, "xdr")) {
    throw invalidScVal("Field `xdr` is required and must be a base64 ScVal.");
  }
  const { xdr } = parsed;
  if (typeof xdr !== "string") {
    throw invalidScVal("Field `xdr` must be a base64-encoded string.");
  }
  if (Buffer.byteLength(xdr) > MAX_BODY_BYTES) {
    throw invalidScVal(
      `Field \`xdr\` exceeds the ${MAX_BODY_BYTES}-byte request body limit.`
    );
  }
  return decodeScVal(xdr);
}

/**
 * Validates `POST /utils/encode-scval`'s request body and encodes it.
 *
 * @param {unknown} body - Parsed JSON request body containing `tree`.
 * @returns {{xdr: string}}
 */
function encodeScValRequest(body) {
  const parsed = expectObjectBody(body, "with a `tree` field");
  if (!Object.prototype.hasOwnProperty.call(parsed, "tree")) {
    throw invalidScVal("Field `tree` is required and must be an ScVal tree.");
  }
  if (parsed.tree === null || typeof parsed.tree !== "object" || Array.isArray(parsed.tree)) {
    throw invalidScVal("Field `tree` must be an ScVal tree object.");
  }
  return encodeScVal(parsed.tree);
}

module.exports = {
  MAX_BODY_BYTES,
  MAX_DEPTH,
  SCVAL_TYPE_CODES,
  SCVAL_TYPE_NAMES,
  SC_ERROR_KINDS,
  invalidScVal,
  scvalBodyErrorHandler,
  decodeScVal,
  encodeScVal,
  decodeScValRequest,
  encodeScValRequest,
  nativeValue,
  crc16xmodem,
  encodeBase32,
  decodeBase32,
  encodeAccountKey,
  decodeAccountKey,
  encodeContractKey,
  decodeContractKey,
};
