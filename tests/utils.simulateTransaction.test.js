"use strict";

/**
 * tests/utils.simulateTransaction.test.js
 *
 * Tests for POST /utils/simulate-transaction
 *
 * Covers (per acceptance criteria):
 *   1. Valid payment transaction          → valid: true, no errors
 *   2. Bad sequence number                → error: bad_sequence
 *   3. Insufficient fee                   → error: insufficient_fee
 *   4. Expired time bounds                → error: time_bounds
 *   5. Missing trustline on destination   → error: trustline_present
 *   6. create_account to existing account → error: destination_must_not_exist
 *   7. Unchecked operation type           → warning: unchecked_operation
 *   8. Invalid XDR                        → HTTP 400
 */

const request = require("supertest");
const {
  Keypair,
  TransactionBuilder,
  Transaction,
  Networks,
  Asset,
  Operation,
  Account,
} = require("@stellar/stellar-sdk");

jest.mock("../src/config/stellar", () => {
  const original = jest.requireActual("../src/config/stellar");
  return {
    ...original,
    server: {
      loadAccount: jest.fn(),
      feeStats: jest.fn(),
    },
  };
});

const app = require("../src/index");
const { server } = require("../src/config/stellar");

// ── Key material ──────────────────────────────────────────────────────────────
const SOURCE_KP = Keypair.random();
const DEST_KP = Keypair.random();
const ISSUER_KP = Keypair.random();
const SOURCE = SOURCE_KP.publicKey();
const DEST = DEST_KP.publicKey();
const ISSUER = ISSUER_KP.publicKey();

const TESTNET = Networks.TESTNET;
const BASE_FEE = 100; // stroops

// ── XDR helpers ───────────────────────────────────────────────────────────────

/**
 * Build a minimal payment transaction XDR with controllable fields.
 */
function buildPaymentXdr({
  sourceId = SOURCE,
  sequenceStr = "10",          // the tx sequence number (string)
  fee = BASE_FEE,
  asset = Asset.native(),
  amount = "10",
  destination = DEST,
  timeBounds = null,           // { minTime, maxTime } in Unix seconds (numbers)
} = {}) {
  const account = new Account(sourceId, String(BigInt(sequenceStr) - 1n));
  const options = {
    fee: String(fee),
    networkPassphrase: TESTNET,
  };
  if (timeBounds) {
    options.timebounds = {
      minTime: String(timeBounds.minTime || 0),
      maxTime: String(timeBounds.maxTime || 0),
    };
  }

  const builder = new TransactionBuilder(account, options);
  if (!timeBounds) {
    builder.setTimeout(0);
  }

  builder.addOperation(
    Operation.payment({ destination, asset, amount })
  );

  const tx = builder.build();
  return tx.toEnvelope().toXDR("base64");
}

/**
 * Build a create_account XDR.
 */
function buildCreateAccountXdr({
  sourceId = SOURCE,
  sequenceStr = "10",
  fee = BASE_FEE,
  destination = DEST,
  startingBalance = "1",
} = {}) {
  const account = new Account(sourceId, String(BigInt(sequenceStr) - 1n));
  const builder = new TransactionBuilder(account, {
    fee: String(fee),
    networkPassphrase: TESTNET,
  });
  builder.setTimeout(0);
  builder.addOperation(
    Operation.createAccount({ destination, startingBalance })
  );
  return builder.build().toEnvelope().toXDR("base64");
}

/**
 * Build a setOptions XDR (an "unchecked" operation type).
 */
function buildSetOptionsXdr({
  sourceId = SOURCE,
  sequenceStr = "10",
  fee = BASE_FEE,
} = {}) {
  const account = new Account(sourceId, String(BigInt(sequenceStr) - 1n));
  const builder = new TransactionBuilder(account, {
    fee: String(fee),
    networkPassphrase: TESTNET,
  });
  builder.setTimeout(0);
  builder.addOperation(Operation.setOptions({}));
  return builder.build().toEnvelope().toXDR("base64");
}

// ── Mock helpers ──────────────────────────────────────────────────────────────

function mockFeeStats(baseFee = BASE_FEE) {
  server.feeStats.mockResolvedValue({
    last_ledger_base_fee: String(baseFee),
    fee_charged: { p50: String(baseFee), min: String(baseFee) },
  });
}

function mockAccounts(map) {
  server.loadAccount.mockImplementation(async (id) => {
    if (!map[id]) {
      const err = new Error("Not Found");
      err.response = { status: 404 };
      throw err;
    }
    return { id, subentry_count: 0, num_sponsoring: 0, num_sponsored: 0, sequence: "9", ...map[id] };
  });
}

const nativeBal = (bal) => ({ asset_type: "native", balance: bal, selling_liabilities: "0.0000000" });
const usdcBal = (bal, authorized = true) => ({
  asset_type: "credit_alphanum4",
  asset_code: "USDC",
  asset_issuer: ISSUER,
  balance: bal,
  selling_liabilities: "0.0000000",
  is_authorized: authorized,
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("POST /utils/simulate-transaction", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // 1. Valid payment ─────────────────────────────────────────────────────────
  it("returns valid:true for a well-formed native payment", async () => {
    mockFeeStats();
    mockAccounts({
      [SOURCE]: { balances: [nativeBal("100.0000000")], sequence: "9" },
      [DEST]: { balances: [nativeBal("10.0000000")], sequence: "5" },
    });

    const xdr = buildPaymentXdr({
      sequenceStr: "10",   // = account.sequence + 1
      fee: 100,
      asset: Asset.native(),
      amount: "10",
      destination: DEST,
    });

    const res = await request(app)
      .post("/utils/simulate-transaction")
      .send({ xdr });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.valid).toBe(true);
    expect(res.body.data.errors).toEqual([]);
    expect(res.body.data.checks.source_account_exists.result).toBe(true);
    expect(res.body.data.checks.bad_sequence.result).toBe(true);
    expect(res.body.data.checks.insufficient_fee.result).toBe(true);
  });

  // 2. Bad sequence ──────────────────────────────────────────────────────────
  it("returns bad_sequence error when tx seq != account seq + 1", async () => {
    mockFeeStats();
    mockAccounts({
      [SOURCE]: { balances: [nativeBal("100.0000000")], sequence: "20" }, // expects seq 21
      [DEST]: { balances: [nativeBal("10.0000000")], sequence: "5" },
    });

    // Build with seq=10 but account is at 20 → mismatch
    const xdr = buildPaymentXdr({
      sequenceStr: "10",
      fee: 100,
      destination: DEST,
    });

    const res = await request(app)
      .post("/utils/simulate-transaction")
      .send({ xdr });

    expect(res.status).toBe(200);
    expect(res.body.data.valid).toBe(false);
    const errorTypes = res.body.data.errors.map((e) => e.split(":")[0]);
    expect(errorTypes).toContain("bad_sequence");
    expect(res.body.data.checks.bad_sequence.result).toBe(false);
  });

  // 3. Insufficient fee ──────────────────────────────────────────────────────
  it("returns insufficient_fee error when fee < baseFee × opCount", async () => {
    mockFeeStats(500); // base fee = 500 stroops → min for 1 op = 500
    mockAccounts({
      [SOURCE]: { balances: [nativeBal("100.0000000")], sequence: "9" },
      [DEST]: { balances: [nativeBal("10.0000000")], sequence: "5" },
    });

    const xdr = buildPaymentXdr({
      sequenceStr: "10",
      fee: 50, // less than 500
      destination: DEST,
    });

    const res = await request(app)
      .post("/utils/simulate-transaction")
      .send({ xdr });

    expect(res.status).toBe(200);
    expect(res.body.data.valid).toBe(false);
    const errorTypes = res.body.data.errors.map((e) => e.split(":")[0]);
    expect(errorTypes).toContain("insufficient_fee");
    expect(res.body.data.checks.insufficient_fee.result).toBe(false);
    expect(res.body.data.checks.insufficient_fee.minRequired).toBe(500);
  });

  // 4. Expired time bounds ───────────────────────────────────────────────────
  it("returns time_bounds error when maxTime is in the past", async () => {
    mockFeeStats();
    mockAccounts({
      [SOURCE]: { balances: [nativeBal("100.0000000")], sequence: "9" },
      [DEST]: { balances: [nativeBal("10.0000000")], sequence: "5" },
    });

    const pastTime = Math.floor(Date.now() / 1000) - 3600; // 1 hour ago
    const xdr = buildPaymentXdr({
      sequenceStr: "10",
      fee: 100,
      destination: DEST,
      timeBounds: { minTime: 0, maxTime: pastTime },
    });

    const res = await request(app)
      .post("/utils/simulate-transaction")
      .send({ xdr });

    expect(res.status).toBe(200);
    expect(res.body.data.valid).toBe(false);
    const errorTypes = res.body.data.errors.map((e) => e.split(":")[0]);
    expect(errorTypes).toContain("time_bounds");
    expect(res.body.data.checks.time_bounds.result).toBe("expired");
  });

  // 5. Missing trustline ─────────────────────────────────────────────────────
  it("returns trustline_present error when destination has no trustline", async () => {
    mockFeeStats();
    mockAccounts({
      [SOURCE]: { balances: [nativeBal("100.0000000"), usdcBal("500.0000000")], sequence: "9" },
      [DEST]: { balances: [nativeBal("10.0000000")], sequence: "5" }, // no USDC trustline
      [ISSUER]: { balances: [nativeBal("1.0000000")], sequence: "1" },
    });

    const xdr = buildPaymentXdr({
      sequenceStr: "10",
      fee: 100,
      asset: new Asset("USDC", ISSUER),
      amount: "50",
      destination: DEST,
    });

    const res = await request(app)
      .post("/utils/simulate-transaction")
      .send({ xdr });

    expect(res.status).toBe(200);
    expect(res.body.data.valid).toBe(false);
    const allErrors = res.body.data.errors.join(" ");
    expect(allErrors).toMatch(/trustline_present/);
  });

  // 6. create_account to existing destination ────────────────────────────────
  it("returns destination_must_not_exist error when create_account destination already exists", async () => {
    mockFeeStats();
    mockAccounts({
      [SOURCE]: {
        balances: [nativeBal("1000.0000000")],
        sequence: "9",
        subentry_count: 0,
      },
      [DEST]: { balances: [nativeBal("10.0000000")], sequence: "5" }, // already exists
    });

    const xdr = buildCreateAccountXdr({
      sequenceStr: "10",
      fee: 100,
      destination: DEST,
      startingBalance: "1",
    });

    const res = await request(app)
      .post("/utils/simulate-transaction")
      .send({ xdr });

    expect(res.status).toBe(200);
    expect(res.body.data.valid).toBe(false);
    const allErrors = res.body.data.errors.join(" ");
    expect(allErrors).toMatch(/destination_must_not_exist/);
  });

  // 7. Unchecked operation type ──────────────────────────────────────────────
  it("returns unchecked_operation warning for set_options", async () => {
    mockFeeStats();
    mockAccounts({
      [SOURCE]: { balances: [nativeBal("100.0000000")], sequence: "9" },
    });

    const xdr = buildSetOptionsXdr({ sequenceStr: "10", fee: 100 });

    const res = await request(app)
      .post("/utils/simulate-transaction")
      .send({ xdr });

    expect(res.status).toBe(200);
    // valid may be true (no errors) but warnings should contain unchecked_operation
    const allWarnings = res.body.data.warnings.join(" ");
    expect(allWarnings).toMatch(/unchecked_operation/);
  });

  // 8. Invalid XDR ───────────────────────────────────────────────────────────
  it("returns HTTP 400 for invalid XDR", async () => {
    const res = await request(app)
      .post("/utils/simulate-transaction")
      .send({ xdr: "this-is-not-valid-xdr====" });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(server.loadAccount).not.toHaveBeenCalled();
  });

  // 9. Missing xdr field ─────────────────────────────────────────────────────
  it("returns HTTP 400 when xdr field is omitted", async () => {
    const res = await request(app)
      .post("/utils/simulate-transaction")
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  // 10. Not-yet-valid time bounds → warning, not error ─────────────────────
  it("returns time_bounds warning (not error) for a future minTime", async () => {
    mockFeeStats();
    mockAccounts({
      [SOURCE]: { balances: [nativeBal("100.0000000")], sequence: "9" },
      [DEST]: { balances: [nativeBal("10.0000000")], sequence: "5" },
    });

    const futureMin = Math.floor(Date.now() / 1000) + 3600; // 1 hour from now
    const futureMax = futureMin + 7200;
    const xdr = buildPaymentXdr({
      sequenceStr: "10",
      fee: 100,
      destination: DEST,
      timeBounds: { minTime: futureMin, maxTime: futureMax },
    });

    const res = await request(app)
      .post("/utils/simulate-transaction")
      .send({ xdr });

    expect(res.status).toBe(200);
    // Should NOT be an error (not expired), but should be a warning
    const errorTypes = res.body.data.errors.map((e) => e.split(":")[0]);
    expect(errorTypes).not.toContain("time_bounds");
    const allWarnings = res.body.data.warnings.join(" ");
    expect(allWarnings).toMatch(/time_bounds/);
  });
});
