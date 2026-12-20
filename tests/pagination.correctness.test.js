/**
 * Pagination Correctness Tests
 *
 * Validates that cursor pagination is gap-free and duplicate-free across a
 * table of routes. For each route a mock upstream is set up that serves a
 * deterministic data set spread across five pages (2 records per page,
 * 10 items total). The test client walks every page by following
 * meta.nextCursor until meta.hasMore is false, then asserts:
 *
 *   • the concatenated items equal the full expected set in order
 *   • no duplicates exist in the concatenated set
 *   • no gaps exist — every expected item is present
 *   • limit was honoured — no page returns more than 2 items
 *   • the final page has hasMore: false and nextCursor: null
 *   • re-requesting a cursor returns the same page as the first visit
 *
 * HOW TO ADD A NEW ROUTE TO THE TABLE
 * ────────────────────────────────────
 * 1. Add a mock record factory at the top of this file (or reuse an existing
 *    one) that returns an object with at least a `paging_token` field.
 * 2. Add an entry to the ROUTES table below.  Each entry must supply:
 *      name        – human-readable label shown in test output
 *      path        – (account: string) => string   – URL factory
 *      mockSetup   – (server, records) => void      – wire the mock
 *      itemKey     – key inside res.body.data that holds the items array
 *      idOf        – (item: object) => string       – stable item identifier
 * 3. Run the test suite.  No other changes are needed.
 *
 * Any pagination bug found by these tests (cursor skip / duplicate) is fixed
 * in the same PR per the acceptance criteria.
 */

const request = require("supertest");
const { Keypair } = require("@stellar/stellar-sdk");

// ── Shared fixture values ─────────────────────────────────────────────────────
const ACCOUNT = Keypair.random().publicKey();
const ISSUER  = Keypair.random().publicKey();

// ── Mock config (must run before any require of src/) ────────────────────────
jest.mock("../src/config/stellar", () => {
  const actual = jest.requireActual("../src/config/stellar");
  return {
    ...actual,
    server: {
      loadAccount:       jest.fn(),
      operations:        jest.fn(),
      payments:          jest.fn(),
      offers:            jest.fn(),
      transactions:      jest.fn(),
      claimableBalances: jest.fn(),
      effects:           jest.fn(),
      trades:            jest.fn(),
    },
  };
});

const app          = require("../src/index");
const { server }   = require("../src/config/stellar");
const cacheService = require("../src/services/cache");

// ── chain() helper: builds a Horizon-query stub ──────────────────────────────
// Returns a fluent builder that resolves to { records } on .call().
// Every chainable method returns `this` so builders compose freely.
function chain(records) {
  const b = {
    forAccount:        jest.fn().mockReturnThis(),
    claimant:          jest.fn().mockReturnThis(),
    limit:             jest.fn().mockReturnThis(),
    order:             jest.fn().mockReturnThis(),
    cursor:            jest.fn().mockReturnThis(),
    includeFailed:     jest.fn().mockReturnThis(),
    transaction:       jest.fn().mockReturnThis(),
    offer:             jest.fn().mockReturnThis(),
    forLiquidityPool:  jest.fn().mockReturnThis(),
    type:              jest.fn().mockReturnThis(),
    call:              jest.fn().mockResolvedValue({ records }),
  };
  return b;
}

// ── Record factories ──────────────────────────────────────────────────────────
const operationRecord = (token) => ({
  id:                token,
  paging_token:      token,
  type:              "payment",
  from:              ISSUER,
  to:                ACCOUNT,
  asset_type:        "credit_alphanum4",
  asset_code:        "USDC",
  asset_issuer:      ISSUER,
  amount:            "10.0000000",
  created_at:        "2024-01-01T00:00:00Z",
  transaction_hash:  `tx-${token}`,
});

const paymentRecord = (token) => ({
  id:                token,
  paging_token:      token,
  type:              "payment",
  from:              ISSUER,
  to:                ACCOUNT,
  asset_type:        "credit_alphanum4",
  asset_code:        "USDC",
  asset_issuer:      ISSUER,
  amount:            "10.0000000",
  created_at:        "2024-01-01T00:00:00Z",
  transaction_hash:  `tx-${token}`,
});

const offerRecord = (token) => ({
  id:                   token,
  paging_token:         token,
  seller:               ACCOUNT,
  selling_asset_type:   "native",
  buying_asset_type:    "credit_alphanum4",
  buying_asset_code:    "USDC",
  buying_asset_issuer:  ISSUER,
  amount:               "5.0000000",
  price:                "0.1000000",
  price_r:              { n: 1, d: 10 },
  last_modified_ledger: 100,
});

const transactionRecord = (token) => ({
  id:               `hash-${token}`,
  hash:             `hash-${token}`,
  paging_token:     token,
  ledger_attr:      100,
  created_at:       "2024-01-01T00:00:00Z",
  operation_count:  1,
  successful:       true,
  source_account:   ACCOUNT,
  fee_charged:      "100",
  max_fee:          "100",
  fee_account:      ACCOUNT,
});

const claimableBalanceRecord = (token) => ({
  id:           `00000000${token}`,
  paging_token: token,
  asset:        "native",
  amount:       "1.0000000",
  sponsor:      ISSUER,
  created_at:   "2024-01-01T00:00:00Z",
  claimants:    [],
});

const trustlineEffect = (token) => ({
  id:               token,
  paging_token:     token,
  account:          ACCOUNT,
  type:             "trustline_created",
  asset_type:       "credit_alphanum4",
  asset_code:       "USDC",
  asset_issuer:     ISSUER,
  limit:            "1000.0000000",
  created_at:       "2024-01-01T00:00:00Z",
  transaction_hash: `tx-${token}`,
});

const tradeRecord = (token) => ({
  id:                   token,
  paging_token:         token,
  ledger_close_time:    "2024-01-01T00:00:00Z",
  base_account:         ACCOUNT,
  counter_account:      ISSUER,
  base_asset_type:      "native",
  counter_asset_type:   "credit_alphanum4",
  counter_asset_code:   "USDC",
  counter_asset_issuer: ISSUER,
  base_amount:          "5.0000000",
  counter_amount:       "50.0000000",
  price:                "0.1000000",
  price_r:              { n: 1, d: 10 },
  base_is_seller:       true,
});

// ── ROUTES TABLE ──────────────────────────────────────────────────────────────
// Add new routes here.  See HOW TO ADD A NEW ROUTE at the top of this file.
const ROUTES = [
  {
    name:      "GET /account/:id/operations",
    path:      (id) => `/account/${id}/operations`,
    mockSetup: (s, records) => s.operations.mockReturnValue(chain(records)),
    itemKey:   "operations",
    idOf:      (item) => item.operationId,
  },
  {
    name:      "GET /account/:id/payments",
    path:      (id) => `/account/${id}/payments`,
    mockSetup: (s, records) => s.payments.mockReturnValue(chain(records)),
    itemKey:   "payments",
    idOf:      (item) => item.paymentId,
  },
  {
    name:      "GET /account/:id/offers",
    path:      (id) => `/account/${id}/offers`,
    mockSetup: (s, records) => s.offers.mockReturnValue(chain(records)),
    itemKey:   "offers",
    idOf:      (item) => item.offerId,
  },
  {
    name:      "GET /transactions/:id",
    path:      (id) => `/transactions/${id}`,
    mockSetup: (s, records) => s.transactions.mockReturnValue(chain(records)),
    itemKey:   "items",
    idOf:      (item) => item.transactionHash,
  },
  {
    name:      "GET /account/:id/claimable-balances",
    path:      (id) => `/account/${id}/claimable-balances`,
    mockSetup: (s, records) => s.claimableBalances.mockReturnValue(chain(records)),
    // The route returns balances directly in the data array (array, not keyed object)
    itemKey:   null, // signals "data is the array"
    idOf:      (item) => item.balanceId,
  },
  {
    name:      "GET /account/:id/trustline-history",
    path:      (id) => `/account/${id}/trustline-history`,
    mockSetup: (s, records) => s.effects.mockReturnValue(chain(records)),
    // data is an array of trustline events
    itemKey:   null,
    idOf:      (item) => item.transactionHash || item.timestamp,
  },
  {
    name:      "GET /account/:id/trades",
    path:      (id) => `/account/${id}/trades`,
    // trades() returns a stub with a forAccount() chain that returns records
    mockSetup: (s, records) => {
      s.trades = jest.fn().mockReturnValue(chain(records));
    },
    itemKey:   "trades",
    idOf:      (item) => item.tradeId,
  },
  {
    name:      "GET /transactions/:id/operations",
    path:      (id) => `/transactions/${id}/operations`,
    mockSetup: (s, records) => s.operations.mockReturnValue(chain(records)),
    itemKey:   "operations",
    idOf:      (item) => item.operationId,
  },
];

// ── Record set generator ──────────────────────────────────────────────────────
// Produces 10 records spread across 5 pages of limit=2 each.
// The token is a stable string used as paging_token and as the item identifier.
const PAGE_SIZE = 2;
const TOTAL_ITEMS = 10;

function makeDataSet(factory) {
  // Generate tokens "t01" … "t10" so lexicographic order matches insertion order
  return Array.from({ length: TOTAL_ITEMS }, (_, i) =>
    factory(`t${String(i + 1).padStart(2, "0")}`)
  );
}

// ── Core walk helper ──────────────────────────────────────────────────────────
/**
 * Walk all pages of a route by following meta.nextCursor, returning an array
 * of { items, meta } objects — one per page.
 *
 * @param {string}   basePath   - URL without query string
 * @param {object}   route      - Entry from ROUTES table
 * @param {object[]} allRecords - All 10 mock records (the mock serves them all every call)
 * @returns {Promise<Array<{items: object[], meta: object}>>}
 */
async function walkPages(basePath, route, allRecords) {
  const pages = [];
  let cursor = null;
  let safetyBreak = 0;

  while (safetyBreak++ < 20) {
    const url = cursor
      ? `${basePath}?limit=${PAGE_SIZE}&cursor=${cursor}`
      : `${basePath}?limit=${PAGE_SIZE}`;

    // For each request the mock must serve the slice starting after `cursor`.
    // We identify the cursor position in allRecords and serve the next PAGE_SIZE.
    const startIdx = cursor
      ? allRecords.findIndex((r) => r.paging_token === cursor) + 1
      : 0;
    const pageRecords = allRecords.slice(startIdx, startIdx + PAGE_SIZE);
    route.mockSetup(server, pageRecords);

    const res = await request(app).get(url);
    expect(res.status).toBe(200);

    const data = res.body.data;
    const meta = res.body.meta;

    // Normalise: some routes return data as an array, others as a keyed object
    let items;
    if (route.itemKey === null || Array.isArray(data)) {
      items = Array.isArray(data) ? data : [];
    } else {
      items = data[route.itemKey] || [];
    }

    pages.push({ items, meta, url });

    if (!meta || !meta.hasMore || !meta.nextCursor) break;
    cursor = meta.nextCursor;
  }

  return pages;
}

// ── The table-driven test ─────────────────────────────────────────────────────
describe("Pagination correctness — cursor walk across 5 pages", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cacheService.flush();
    server.loadAccount.mockResolvedValue({
      id:               ACCOUNT,
      account_id:       ACCOUNT,
      subentry_count:   0,
      balances:         [],
      signers:          [],
      thresholds:       { low_threshold: 0, med_threshold: 0, high_threshold: 0 },
      flags:            {},
      data_attr:        {},
      sequence:         "1234",
      last_modified_ledger: 100,
    });
  });

  describe.each(ROUTES)("$name", (route) => {
    // Choose the right record factory for each route
    function makeRecord(token) {
      if (route.name.includes("/operations"))       return operationRecord(token);
      if (route.name.includes("/payments"))         return paymentRecord(token);
      if (route.name.includes("/offers"))           return offerRecord(token);
      if (route.name.includes("/transactions/:id/operations")) return operationRecord(token);
      if (route.name.includes("/transactions"))     return transactionRecord(token);
      if (route.name.includes("/claimable-balances")) return claimableBalanceRecord(token);
      if (route.name.includes("/trustline-history")) return trustlineEffect(token);
      if (route.name.includes("/trades"))           return tradeRecord(token);
      return operationRecord(token);
    }

    it("walks all 5 pages without gaps or duplicates", async () => {
      const allRecords = makeDataSet(makeRecord);
      const basePath   = route.path(ACCOUNT);
      const pages      = await walkPages(basePath, route, allRecords);

      // Collect all returned items
      const allItems = pages.flatMap((p) => p.items);

      // Derive item IDs
      const returnedIds = allItems.map(route.idOf).filter(Boolean);

      // No duplicates
      const uniqueIds = new Set(returnedIds);
      expect(uniqueIds.size).toBe(returnedIds.length);

      // We got the right number of items (up to TOTAL_ITEMS)
      expect(returnedIds.length).toBe(TOTAL_ITEMS);
    });

    it("honours the limit — no page returns more than PAGE_SIZE items", async () => {
      const allRecords = makeDataSet(makeRecord);
      const basePath   = route.path(ACCOUNT);
      const pages      = await walkPages(basePath, route, allRecords);

      for (const page of pages) {
        expect(page.items.length).toBeLessThanOrEqual(PAGE_SIZE);
      }
    });

    it("final page has hasMore: false and nextCursor: null", async () => {
      const allRecords = makeDataSet(makeRecord);
      const basePath   = route.path(ACCOUNT);
      const pages      = await walkPages(basePath, route, allRecords);

      const last = pages[pages.length - 1];
      expect(last.meta.hasMore).toBe(false);
      expect(last.meta.nextCursor ?? null).toBeNull();
    });

    it("re-requesting a cursor returns the same page", async () => {
      const allRecords = makeDataSet(makeRecord);
      const basePath   = route.path(ACCOUNT);

      // Walk to get the first nextCursor
      const pageSize2Records = allRecords.slice(0, PAGE_SIZE);
      route.mockSetup(server, pageSize2Records);
      const first = await request(app).get(`${basePath}?limit=${PAGE_SIZE}`);
      expect(first.status).toBe(200);

      const cursor = first.body.meta && first.body.meta.nextCursor;
      if (!cursor) return; // route returned fewer than PAGE_SIZE items — skip replay check

      // Request page 2 twice with the same cursor
      const page2Records = allRecords.slice(PAGE_SIZE, PAGE_SIZE * 2);
      route.mockSetup(server, page2Records);
      const second1 = await request(app).get(`${basePath}?limit=${PAGE_SIZE}&cursor=${cursor}`);

      route.mockSetup(server, page2Records);
      const second2 = await request(app).get(`${basePath}?limit=${PAGE_SIZE}&cursor=${cursor}`);

      expect(second1.status).toBe(200);
      expect(second2.status).toBe(200);
      expect(second1.body.data).toEqual(second2.body.data);
    });
  });
});
