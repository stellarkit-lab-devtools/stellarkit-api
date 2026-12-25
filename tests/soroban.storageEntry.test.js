/**
 * Tests for GET /soroban/contract/:id/storage/entry (issue #1393).
 *
 * Covers:
 *   1. Response shape — key, value, durability, lastModifiedLedger,
 *      expiryLedger and isExpired.
 *   2. Every supported ?keyType= builds the matching ScVal ledger key.
 *   3. Each ?durability= (persistent, temporary, instance) builds the
 *      matching ledger key and is reported in the response.
 *   4. Value decoding — integers above 2^53 become strings and bytes become
 *      hex.
 *   5. 404 when the entry is not found; 400 for an invalid key for its type,
 *      an unknown keyType, a missing key/keyType, a bad durability and an
 *      invalid contract ID.
 *   6. Expiry flags derived from the RPC's latest ledger.
 *   7. 15-second response caching with ?fresh=true bypass.
 *
 * The Soroban RPC is mocked so no real network calls are made.
 */

const request = require("supertest");
const cacheService = require("../src/services/cache");

jest.mock("../src/config/stellar", () => {
  const originalModule = jest.requireActual("../src/config/stellar");
  return {
    ...originalModule,
    sorobanServer: {
      getLedgerEntries: jest.fn(),
      getLatestLedger: jest.fn(),
    },
  };
});

const { sorobanServer } = require("../src/config/stellar");
const { xdr, Contract, StrKey, Keypair } = require("@stellar/stellar-sdk");
const app = require("../src/index");

// ── Helpers ─────────────────────────────────────────────────────────────────

const CONTRACT_ID = StrKey.encodeContract(Buffer.alloc(32, 3));
const ACCOUNT_ADDRESS = Keypair.random().publicKey();

function storageEntry({
  contractId = CONTRACT_ID,
  key = xdr.ScVal.scvSymbol(Buffer.from("counter")),
  val,
  durability = xdr.ContractDataDurability.persistent(),
  lastModified = 42,
  liveUntil = 999,
}) {
  const address = new Contract(contractId).address().toScAddress();
  const contractData = new xdr.ContractDataEntry({
    ext: new xdr.ExtensionPoint(0),
    contract: address,
    key,
    durability,
    val,
  });

  return {
    lastModifiedLedgerSeq: lastModified,
    liveUntilLedgerSeq: liveUntil,
    val: xdr.LedgerEntryData.contractData(contractData),
  };
}

function instanceEntry({ contractId = CONTRACT_ID, lastModified = 42, liveUntil = 999 } = {}) {
  const executable = new xdr.ContractExecutable("contractExecutableWasm", Buffer.alloc(32, 1));
  const instance = new xdr.ScContractInstance({ executable, storage: null });
  return storageEntry({
    contractId,
    key: xdr.ScVal.scvLedgerKeyContractInstance(),
    val: xdr.ScVal.scvContractInstance(instance),
    lastModified,
    liveUntil,
  });
}

function entryPath(query = "") {
  return `/soroban/contract/${CONTRACT_ID}/storage/entry${query ? `?${query}` : ""}`;
}

/** Extracts the ledger key the route sent to the RPC on its first call. */
function sentLedgerKey() {
  expect(sorobanServer.getLedgerEntries).toHaveBeenCalled();
  const keys = sorobanServer.getLedgerEntries.mock.calls[0][0];
  expect(Array.isArray(keys)).toBe(true);
  return keys[0].contractData();
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("GET /soroban/contract/:id/storage/entry", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cacheService.flush();
    sorobanServer.getLatestLedger.mockResolvedValue({ sequence: 100 });
  });

  // ── Response shape ────────────────────────────────────────────────────────

  it("returns key, value, durability, lastModifiedLedger, expiryLedger and isExpired", async () => {
    sorobanServer.getLedgerEntries.mockResolvedValue({
      entries: [
        storageEntry({
          val: xdr.ScVal.scvU32(7),
          lastModified: 42,
          liveUntil: 999,
        }),
      ],
    });

    const res = await request(app).get(entryPath("keyType=symbol&key=counter"));

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual({
      key: "counter",
      value: 7,
      durability: "persistent",
      lastModifiedLedger: 42,
      expiryLedger: 999,
      isExpired: false,
    });
  });

  // ── Key building per keyType ──────────────────────────────────────────────

  it.each([
    ["symbol", "counter", "scvSymbol"],
    ["string", "hello world", "scvString"],
    ["u32", "4294967295", "scvU32"],
    ["i32", "-2147483648", "scvI32"],
    ["u64", "18446744073709551615", "scvU64"],
    ["i64", "-9223372036854775808", "scvI64"],
    ["u128", "340282366920938463463374607431768211455", "scvU128"],
    ["i128", "-170141183460469231731687303715884105728", "scvI128"],
    ["bool", "true", "scvBool"],
    ["address", ACCOUNT_ADDRESS, "scvAddress"],
    ["bytes", "deadbeef", "scvBytes"],
  ])("builds the ledger key for keyType %s", async (keyType, key, expectedSwitch) => {
    sorobanServer.getLedgerEntries.mockResolvedValue({
      entries: [storageEntry({ val: xdr.ScVal.scvBool(true) })],
    });

    const res = await request(app).get(entryPath(`keyType=${keyType}&key=${encodeURIComponent(key)}`));

    expect(res.statusCode).toBe(200);
    expect(sentLedgerKey().key().switch().name).toBe(expectedSwitch);
    expect(sentLedgerKey().durability().switch().name).toBe("persistent");
    expect(res.body.data.durability).toBe("persistent");
  });

  it("echoes the decoded requested key for numeric keyTypes", async () => {
    sorobanServer.getLedgerEntries.mockResolvedValue({
      entries: [storageEntry({ val: xdr.ScVal.scvBool(false) })],
    });

    const res = await request(app).get(entryPath("keyType=u32&key=77"));

    expect(res.statusCode).toBe(200);
    expect(res.body.data.key).toBe(77);
  });

  // ── Durability handling ───────────────────────────────────────────────────

  it("builds a temporary ledger key for ?durability=temporary", async () => {
    sorobanServer.getLedgerEntries.mockResolvedValue({
      entries: [
        storageEntry({
          val: xdr.ScVal.scvU32(1),
          durability: xdr.ContractDataDurability.temporary(),
          liveUntil: 500,
        }),
      ],
    });

    const res = await request(app).get(entryPath("keyType=symbol&key=temp&durability=temporary"));

    expect(res.statusCode).toBe(200);
    expect(sentLedgerKey().durability().switch().name).toBe("temporary");
    expect(res.body.data.durability).toBe("temporary");
    expect(res.body.data.expiryLedger).toBe(500);
  });

  it("looks up the contract instance for ?durability=instance and reports key: null", async () => {
    sorobanServer.getLedgerEntries.mockResolvedValue({
      entries: [instanceEntry({ lastModified: 7, liveUntil: 999 })],
    });

    const res = await request(app).get(entryPath("durability=instance"));

    expect(res.statusCode).toBe(200);
    expect(sentLedgerKey().key().switch().name).toBe("scvLedgerKeyContractInstance");
    expect(res.body.data.key).toBeNull();
    expect(res.body.data.durability).toBe("instance");
    expect(res.body.data.lastModifiedLedger).toBe(7);
    expect(res.body.data.value).toEqual(expect.any(Object));
  });

  it("defaults to persistent durability when ?durability= is absent", async () => {
    sorobanServer.getLedgerEntries.mockResolvedValue({
      entries: [storageEntry({ val: xdr.ScVal.scvU32(2) })],
    });

    const res = await request(app).get(entryPath("keyType=symbol&key=counter"));

    expect(res.statusCode).toBe(200);
    expect(sentLedgerKey().durability().switch().name).toBe("persistent");
    expect(res.body.data.durability).toBe("persistent");
  });

  // ── Value decoding ────────────────────────────────────────────────────────

  it("returns integers above 2^53 as strings", async () => {
    sorobanServer.getLedgerEntries.mockResolvedValue({
      entries: [
        storageEntry({ val: xdr.ScVal.scvU64(new xdr.Uint64(9007199254740993n)) }),
      ],
    });

    const res = await request(app).get(entryPath("keyType=symbol&key=counter"));

    expect(res.statusCode).toBe(200);
    expect(res.body.data.value).toBe("9007199254740993");
  });

  it("returns bytes values as hex", async () => {
    sorobanServer.getLedgerEntries.mockResolvedValue({
      entries: [
        storageEntry({ val: xdr.ScVal.scvBytes(Buffer.from("dead", "hex")) }),
      ],
    });

    const res = await request(app).get(entryPath("keyType=symbol&key=counter"));

    expect(res.statusCode).toBe(200);
    expect(res.body.data.value).toBe("dead");
  });

  // ── Expiry flags ──────────────────────────────────────────────────────────

  it("flags an entry as expired once the latest ledger reaches its expiry ledger", async () => {
    sorobanServer.getLedgerEntries.mockResolvedValue({
      entries: [storageEntry({ val: xdr.ScVal.scvU32(3), liveUntil: 90 })],
    });

    const res = await request(app).get(entryPath("keyType=symbol&key=counter"));

    expect(res.statusCode).toBe(200);
    expect(res.body.data.expiryLedger).toBe(90);
    expect(res.body.data.isExpired).toBe(true);
  });

  it("reports isExpired false while the latest ledger is below the expiry ledger", async () => {
    sorobanServer.getLedgerEntries.mockResolvedValue({
      entries: [storageEntry({ val: xdr.ScVal.scvU32(3), liveUntil: 999 })],
    });

    const res = await request(app).get(entryPath("keyType=symbol&key=counter"));

    expect(res.body.data.isExpired).toBe(false);
  });

  // ── Not found ─────────────────────────────────────────────────────────────

  it("returns 404 when no matching entry exists", async () => {
    sorobanServer.getLedgerEntries.mockResolvedValue({ entries: [] });

    const res = await request(app).get(entryPath("keyType=symbol&key=missing"));

    expect(res.statusCode).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.type).toBe("StorageEntryNotFound");
  });

  it("maps RPC not-found failures to a 404", async () => {
    sorobanServer.getLedgerEntries.mockRejectedValue(new Error("entry not found"));

    const res = await request(app).get(entryPath("keyType=symbol&key=missing"));

    expect(res.statusCode).toBe(404);
    expect(res.body.error.type).toBe("StorageEntryNotFound");
  });

  // ── Validation errors ─────────────────────────────────────────────────────

  it.each([
    ["keyType=u32&key=abc", "key"],
    ["keyType=i32&key=notanumber", "key"],
    ["keyType=u64&key=-1", "key"],
    ["keyType=u64&key=18446744073709551616", "key"],
    ["keyType=i64&key=9223372036854775808", "key"],
    ["keyType=u128&key=-1", "key"],
    ["keyType=bool&key=yes", "key"],
    ["keyType=address&key=NOT_AN_ADDRESS", "key"],
    ["keyType=bytes&key=abc", "key"],
    ["keyType=symbol", "key"],
    ["keyType=vec&key=x", "keyType"],
    ["", "keyType"],
    ["keyType=symbol&key=counter&durability=archival", "durability"],
  ])("returns 400 for invalid input %p", async (query, expectedField) => {
    sorobanServer.getLedgerEntries.mockResolvedValue({ entries: [] });

    const res = await request(app).get(entryPath(query));

    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.type).toBe("ValidationError");
    expect(res.body.error.field).toBe(expectedField);
    expect(sorobanServer.getLedgerEntries).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid contract ID", async () => {
    const res = await request(app).get(
      `/soroban/contract/NOT_A_CONTRACT/storage/entry?keyType=symbol&key=counter`
    );

    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
  });

  // ── Caching ───────────────────────────────────────────────────────────────

  describe("caching", () => {
    beforeEach(() => {
      sorobanServer.getLedgerEntries.mockResolvedValue({
        entries: [storageEntry({ val: xdr.ScVal.scvU32(7) })],
      });
    });

    it("sets X-Cache: MISS on the first request", async () => {
      const res = await request(app).get(entryPath("keyType=symbol&key=counter"));
      expect(res.headers["x-cache"]).toBe("MISS");
    });

    it("sets X-Cache: HIT on a repeated request and skips the RPC", async () => {
      await request(app).get(entryPath("keyType=symbol&key=counter"));
      const res = await request(app).get(entryPath("keyType=symbol&key=counter"));
      expect(res.headers["x-cache"]).toBe("HIT");
      expect(sorobanServer.getLedgerEntries).toHaveBeenCalledTimes(1);
    });

    it("bypasses the cache when ?fresh=true", async () => {
      await request(app).get(entryPath("keyType=symbol&key=counter"));
      const res = await request(app).get(entryPath("keyType=symbol&key=counter&fresh=true"));
      expect(res.headers["x-cache"]).toBe("MISS");
      expect(sorobanServer.getLedgerEntries).toHaveBeenCalledTimes(2);
    });

    it("scopes cache keys per key, keyType and durability", async () => {
      await request(app).get(entryPath("keyType=symbol&key=counter"));
      const other = await request(app).get(entryPath("keyType=symbol&key=other"));
      expect(other.headers["x-cache"]).toBe("MISS");
      expect(sorobanServer.getLedgerEntries).toHaveBeenCalledTimes(2);
    });
  });
});
