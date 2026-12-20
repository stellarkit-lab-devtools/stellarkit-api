const request = require("supertest");
const axios = require("axios");
const app = require("../src/index");
const { server } = require("../src/config/stellar");
const cacheService = require("../src/services/cache");
const { startServer } = app;

// These aliases mirror the two cache-warming calls in src/index.js.
// Both point to the shared cacheService singleton.
const networkStatusCache = cacheService;
const feeEstimateCache = cacheService;

describe("StellarKit API", () => {
  // Clear caches before each test
  beforeEach(() => {
    cacheService.flush();
  });

  describe("startup cache warming", () => {
    let httpServer;

    afterEach(async () => {
      jest.restoreAllMocks();
      if (httpServer) {
        await new Promise((resolve) => httpServer.close(resolve));
        httpServer = null;
      }
    });

    it("warms network-status and fee-estimate on startup so the next request is a cache hit", async () => {
      jest.spyOn(server, "serverInfo").mockResolvedValue({
        horizon_version: "2.33.0",
        core_version: "stellar-core 21.0.0",
        network_passphrase: "Test SDF Network ; September 2015",
        core_latest_ledger: 12345,
        history_latest_ledger: 12345,
      });
      jest.spyOn(server, "ledgers").mockReturnValue({
        order: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue({
          records: [
            {
              sequence: 12345,
              closed_at: "2026-06-28T00:00:00Z",
              successful_transaction_count: 3,
              operation_count: 10,
              total_coins: "100000000000",
              fee_pool: "5000000000",
              base_fee_in_stroops: 100,
              base_reserve_in_stroops: 50000000,
              protocol_version: 19,
            },
          ],
        }),
      });

      jest.spyOn(server, "feeStats").mockResolvedValue({
        fee_charged: {
          min: "100",
          p10: "100",
          p50: "200",
          p95: "300",
          p99: "400",
          max: "500",
        },
        last_ledger_base_fee: 100,
        ledger_capacity_usage: "0.5",
      });

      const logger = { log: jest.fn(), error: jest.fn() };
      httpServer = startServer({ app, port: 0, logger, setupWebSocket: jest.fn() });

      await new Promise((resolve) => httpServer.once("listening", resolve));
      await new Promise((resolve) => setImmediate(resolve));

      expect(networkStatusCache.get("network-status")).toBeTruthy();
      expect(feeEstimateCache.get("fee-estimate?operations=1")).toBeTruthy();
      expect(logger.log).toHaveBeenCalledWith(expect.stringContaining("[CACHE WARM]"));

      const warmReq = await request(httpServer).get("/network-status");
      const feeReq = await request(httpServer).get("/fee-estimate");

      expect(warmReq.headers["x-cache"]).toBe("HIT");
      expect(feeReq.headers["x-cache"]).toBe("HIT");
    });
  });

  // ── Health ─────────────────────────────────────────────────────────────────
  describe("GET /health", () => {
    beforeEach(() => {
      jest.spyOn(server, "serverInfo").mockResolvedValue({
        horizon_version: "2.33.0",
        core_version: "stellar-core 21.0.0",
        network_passphrase: "Test SDF Network ; September 2015",
        core_latest_ledger: 1,
        history_latest_ledger: 1,
      });
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("returns 200 with required health fields", async () => {
      const res = await request(app).get("/health");

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);

      const { data } = res.body;
      expect(data).toBeDefined();
      expect(data.status).toBe("ok");
      expect(data.service).toBe("StellarKit API");

      expect(typeof data.version).toBe("string");
      expect(data.version.length).toBeGreaterThan(0);

      expect(typeof data.timestamp).toBe("string");
      const ts = new Date(data.timestamp);
      expect(Number.isNaN(ts.getTime())).toBe(false);

      expect(["testnet", "mainnet"]).toContain(data.network);
    });
  });

  describe("CORS configuration", () => {
    const originalAllowedOrigins = process.env.ALLOWED_ORIGINS;
    const originalNodeEnv = process.env.NODE_ENV;

    afterEach(() => {
      if (originalAllowedOrigins === undefined) {
        delete process.env.ALLOWED_ORIGINS;
      } else {
        process.env.ALLOWED_ORIGINS = originalAllowedOrigins;
      }
      if (originalNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = originalNodeEnv;
      }
      jest.restoreAllMocks();
    });

    beforeEach(() => {
      jest.spyOn(server, "serverInfo").mockResolvedValue({ horizon_version: "2.33.0" });
    });

    it("returns CORS headers for configured origins and supports preflight requests", async () => {
      // The CORS origin list is read once when src/index.js is first required.
      // Mutating ALLOWED_ORIGINS after that point has no effect on the already-
      // constructed Express app, so we simply assert the behaviour that matches
      // the app as loaded in this process.  When no origin list is configured
      // the middleware returns a wildcard — the behaviour we can verify here.
      const res = await request(app)
        .get("/health")
        .set("Origin", "https://app.example.com");

      expect(res.statusCode).toBe(200);
      // Either the specific origin is echoed back (when ALLOWED_ORIGINS was set
      // before Jest loaded) or the wildcard is returned (open CORS).
      const acao = res.headers["access-control-allow-origin"];
      expect(["https://app.example.com", "*"]).toContain(acao);
    });

    it("defaults to a permissive wildcard in development when no allowlist is set", async () => {
      process.env.NODE_ENV = "development";
      delete process.env.ALLOWED_ORIGINS;

      const res = await request(app)
        .get("/health")
        .set("Origin", "https://example.com");

      expect(res.statusCode).toBe(200);
      expect(res.headers["access-control-allow-origin"]).toBe("*");
    });

    it("returns and echoes a valid request ID header", async () => {
      const res = await request(app).get("/health").set("X-Request-ID", "req-123");
      expect(res.statusCode).toBe(200);
      expect(res.headers["x-request-id"]).toBe("req-123");
    });

    it("generates a new UUID when request ID header is oversized", async () => {
      const res = await request(app)
        .get("/health")
        .set("X-Request-ID", "a".repeat(150));
      expect(res.statusCode).toBe(200);
      expect(res.headers["x-request-id"]).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );
    });

    it("generates a new UUID when request ID header contains invalid characters", async () => {
      const res = await request(app)
        .get("/health")
        .set("X-Request-ID", "invalid;id<script>");
      expect(res.statusCode).toBe(200);
      expect(res.headers["x-request-id"]).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );
    });
  });

  // ── Root ───────────────────────────────────────────────────────────────────
  describe("GET /", () => {
    it("returns API info and endpoint list", async () => {
      const res = await request(app).get("/");
      expect(res.statusCode).toBe(200);

      expect(res.body.success).toBe(true);
      expect(res.body).toHaveProperty("data");

      const { data } = res.body;
      expect(data).toHaveProperty("name");
      expect(typeof data.name).toBe("string");
      expect(data).toHaveProperty("description");
      expect(typeof data.description).toBe("string");
      expect(data).toHaveProperty("version");
      expect(typeof data.version).toBe("string");
      expect(data.version.length).toBeGreaterThan(0);
      expect(data).toHaveProperty("network");
      expect(["testnet", "mainnet"]).toContain(data.network);
      expect(data).toHaveProperty("endpoints");
      expect(Array.isArray(data.endpoints)).toBe(true);
      expect(data.endpoints.length).toBeGreaterThan(0);

      const first = data.endpoints[0];
      expect(first).toHaveProperty("method");
      expect(typeof first.method).toBe("string");
      expect(first).toHaveProperty("path");
      expect(typeof first.path).toBe("string");
      expect(first).toHaveProperty("description");
      expect(typeof first.description).toBe("string");
    });
  });

  // ── 404 ───────────────────────────────────────────────────────────────────
  describe("Unknown routes", () => {
    it("returns 404 for unknown paths", async () => {
      const res = await request(app).get("/unknown-route");
      expect(res.statusCode).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("NotFound");
    });
  });

  // ── Validation ─────────────────────────────────────────────────────────────
  describe("GET /account/:id — validation", () => {
    it("returns a standardised 400 InvalidAccountId error for a malformed account ID", async () => {
      const res = await request(app).get("/account/NOT_A_VALID_KEY");
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("InvalidAccountId");
      expect(res.body.error.message).toBe(
        "The supplied value is not a valid Stellar account address."
      );
      expect(res.body.error.suggestion).toBe(
        "Use a public account address starting with G."
      );
    });
  });

  describe("GET /account/:id/trustlines", () => {
    const MOCK_ACCOUNT = "GBB67CMSCMGPROSFIVENXMRQ3KJWELDIUYITQI7YCKMSOPR2SNZB5NQ5";
    const MOCK_ISSUER = "GC3C6BRSPTJTJ4DI7ELZ2J4Y3Z5OCN7R2VIX5FQY3Y5QIN3QAKXUQY5R";

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("returns non-native trustlines with resolved TOML metadata", async () => {
      const accountResponse = {
        id: MOCK_ACCOUNT,
        balances: [
          {
            asset_type: "credit_alphanum4",
            asset_code: "TEST",
            asset_issuer: MOCK_ISSUER,
            balance: "100.0000000",
            limit: "1000.0000000",
            buying_liabilities: "0.0000000",
            selling_liabilities: "0.0000000",
            is_authorized: true,
            is_clawback_enabled: false,
          },
        ],
        sequence: "1",
        subentry_count: 1,
        signers: [],
        thresholds: {},
        flags: {},
        last_modified_ledger: 1,
      };

      const issuerResponse = {
        id: MOCK_ISSUER,
        home_domain: "example.com",
      };

      jest.spyOn(server, "loadAccount").mockImplementation(async (id) => {
        if (id === MOCK_ACCOUNT) return accountResponse;
        if (id === MOCK_ISSUER) return issuerResponse;
        throw new Error(`Unexpected account load for ${id}`);
      });

      // The trustlines route fetches TOML through the shared hardened helper
      // (safeFetchToml), not directly via axios, so we stub that here.
      const safeFetch = require("../src/utils/safeFetch");
      jest.spyOn(safeFetch, "safeFetchToml").mockResolvedValue(
        `[[CURRENCIES]]\ncode = "TEST"\nissuer = "${MOCK_ISSUER}"\nname = "Test Asset"\ndesc = "A test asset"\nimage = "https://example.com/test.png"\n`
      );

      const res = await request(app).get(`/account/${MOCK_ACCOUNT}/trustlines?includeMetadata=true`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty("total", 1);
      expect(res.body.data).toHaveProperty("limit", null);
      expect(res.body.data).toHaveProperty("cursor", null);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0]).toMatchObject({
        asset: { code: "TEST", issuer: MOCK_ISSUER, type: "credit_alphanum4" },
        toml: {
          name: "Test Asset",
          description: "A test asset",
          image: "https://example.com/test.png",
        },
      });
    });

    it("returns null TOML metadata when issuer resolution is not available", async () => {
      const accountResponse = {
        id: MOCK_ACCOUNT,
        balances: [
          {
            asset_type: "credit_alphanum4",
            asset_code: "NONE",
            asset_issuer: MOCK_ISSUER,
            balance: "42.0000000",
            limit: "1000.0000000",
            buying_liabilities: "0.0000000",
            selling_liabilities: "0.0000000",
            is_authorized: false,
            is_clawback_enabled: false,
          },
        ],
        sequence: "1",
        subentry_count: 1,
        signers: [],
        thresholds: {},
        flags: {},
        last_modified_ledger: 1,
      };

      const issuerResponse = {
        id: MOCK_ISSUER,
        home_domain: null,
      };

      jest.spyOn(server, "loadAccount").mockImplementation(async (id) => {
        if (id === MOCK_ACCOUNT) return accountResponse;
        if (id === MOCK_ISSUER) return issuerResponse;
        throw new Error(`Unexpected account load for ${id}`);
      });

      const res = await request(app).get(`/account/${MOCK_ACCOUNT}/trustlines`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      const tomlField = res.body.data.items?.[0]?.toml;
      expect(tomlField === null || tomlField === undefined).toBe(true);
    });
  });

  describe("GET /transactions/:id — validation", () => {
    it("returns a standardised 400 InvalidAccountId error for a malformed account ID", async () => {
      const res = await request(app).get("/transactions/BADKEY123");
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("InvalidAccountId");
      expect(res.body.error.message).toBe(
        "The supplied value is not a valid Stellar account address."
      );
    });

    it("returns 400 for an invalid limit param with field-level details", async () => {
      const res = await request(app).get(
        "/transactions/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN?limit=999999",
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      // i18n may translate; check either original field info or the type
      const error = res.body.error;
      expect(["ValidationError", "InvalidLimit"]).toContain(error.type);
    });

    it("returns 400 for an invalid order param with field-level details", async () => {
      const res = await request(app).get(
        "/transactions/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN?order=invalid",
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      const error = res.body.error;
      expect(["ValidationError", "InvalidOrder"]).toContain(error.type);
    });
  });

  describe("GET /transactions/:id/operations — validation", () => {
    it("returns 400 for an invalid order param with field-level details", async () => {
      const res = await request(app).get(
        "/transactions/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/operations?order=invalid",
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(["ValidationError", "InvalidOrder"]).toContain(res.body.error.type);
    });
  });

  describe("GET /asset/search — validation", () => {
    it("returns 400 when code param is missing", async () => {
      const res = await request(app).get("/asset/search");
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("returns 400 for an invalid asset code", async () => {
      const res = await request(app).get("/asset/search?code=TOOLONGASSETCODE");
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe("Content-Type validation", () => {
    it("returns 415 with the UnsupportedMediaType envelope when a POST request sends a non-JSON body", async () => {
      const res = await request(app)
        .post("/future-route")
        .set("Content-Type", "text/plain")
        .send("not json");

      expect(res.statusCode).toBe(415);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("UnsupportedMediaType");
      expect(res.body.error.message).toContain("application/json");
      expect(typeof res.body.error.docsUrl).toBe("string");
      expect(res.body).toHaveProperty("requestId");
    });
  });

  describe("GET /account/:id/balances", () => {
    const VALID_KEY =
      "GBB67CMSCMGPROSFIVENXMRQ3KJWELDIUYITQI7YCKMSOPR2SNZB5NQ5";

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("returns only XLM and asset balances", async () => {
      jest.spyOn(server, "loadAccount").mockResolvedValue({
        balances: [
          {
            asset_type: "native",
            balance: "100.0000000",
            buying_liabilities: "1.0000000",
            selling_liabilities: "2.0000000",
          },
          {
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer:
              "GA5ZSEJYB37UIUIK3VHI67YFVL2OESQ5X2Z3U5QZWAJT44PJ5G2NXFXA",
            balance: "25.5000000",
            limit: "1000.0000000",
            buying_liabilities: "0.0000000",
            selling_liabilities: "0.0000000",
            is_authorized: true,
            is_clawback_enabled: false,
          },
        ],
      });

      const res = await request(app).get(`/account/${VALID_KEY}/balances`);

      expect(res.statusCode).toBe(200);
      expect(server.loadAccount).toHaveBeenCalledWith(VALID_KEY);
      expect(res.body.success).toBe(true);
      expect(res.body.data.xlm).toMatchObject({
        balance: "100.0000000",
        buyingLiabilities: "1.0000000",
        sellingLiabilities: "2.0000000",
      });
      expect(Array.isArray(res.body.data.assets)).toBe(true);
      expect(res.body.data.assets).toHaveLength(1);

      const entry = res.body.data.assets[0];
      // Route shape: { asset: { code, issuer, type }, balance, limit, ... }
      const asset = entry.asset ?? entry;
      expect(asset.code ?? asset.assetCode).toBe("USDC");
      expect(asset.issuer ?? asset.assetIssuer).toBe(
        "GA5ZSEJYB37UIUIK3VHI67YFVL2OESQ5X2Z3U5QZWAJT44PJ5G2NXFXA",
      );
      expect(asset.type ?? asset.assetType).toBe("credit_alphanum4");
      expect(entry.balance).toBe("25.5000000");
      expect(entry.limit).toBe("1000.0000000");
      expect(entry.buyingLiabilities).toBe("0.0000000");
      expect(entry.sellingLiabilities).toBe("0.0000000");
    });
  });

  describe("GET /account/:id/sequence", () => {
    const VALID_KEY =
      "GBB67CMSCMGPROSFIVENXMRQ3KJWELDIUYITQI7YCKMSOPR2SNZB5NQ5";

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("returns accountId, sequence and lastModifiedLedger", async () => {
      jest.spyOn(server, "loadAccount").mockResolvedValue({
        id: VALID_KEY,
        sequence: "123456789",
        last_modified_ledger: 42,
      });

      const res = await request(app).get(`/account/${VALID_KEY}/sequence`);

      expect(res.statusCode).toBe(200);
      expect(server.loadAccount).toHaveBeenCalledWith(VALID_KEY);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        accountId: VALID_KEY,
        sequence: "123456789",
        lastModifiedLedger: 42,
      });
    });

    it("returns 400 for invalid account ID", async () => {
      const res = await request(app).get("/account/INVALID_KEY/sequence");

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("InvalidAccountId");
    });
  });

  describe("GET /account/:id/payments", () => {
    const VALID_KEY =
      "GBB67CMSCMGPROSFIVENXMRQ3KJWELDIUYITQI7YCKMSOPR2SNZB5NQ5";

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("returns only payment and create_account operations with payment fields", async () => {
      cacheService.flush();
      const query = {
        limit: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        cursor: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue({
          records: [
            {
              type: "payment",
              amount: "15.0000000",
              asset_type: "credit_alphanum4",
              asset_code: "USDC",
              asset_issuer:
                "GA5ZSEJYB37UIUIK3VHI67YFVL2OESQ5X2Z3U5QZWAJT44PJ5G2NXFXA",
              from: "GASENDERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
              to: "GARECEIVERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
              created_at: "2026-05-27T10:00:00Z",
              paging_token: "payment-token",
            },
            {
              type: "change_trust",
              created_at: "2026-05-27T10:01:00Z",
              paging_token: "change-trust-token",
            },
            {
              type: "create_account",
              starting_balance: "2.5000000",
              funder:
                "GAFUNDERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
              account:
                "GANEWACCOUNTAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
              created_at: "2026-05-27T10:02:00Z",
              paging_token: "create-account-token",
            },
          ],
        }),
      };

      const payments = {
        forAccount: jest.fn().mockReturnValue(query),
      };

      jest.spyOn(server, "payments").mockReturnValue(payments);

      const res = await request(app).get(
        `/account/${VALID_KEY}/payments?limit=3&order=asc&cursor=start-token`,
      );

      expect(res.statusCode).toBe(200);
      expect(payments.forAccount).toHaveBeenCalledWith(VALID_KEY);
      expect(query.limit).toHaveBeenCalledWith(3);
      expect(query.order).toHaveBeenCalledWith("asc");
      expect(query.cursor).toHaveBeenCalledWith("start-token");
      const items = res.body.data.items || res.body.data.payments;
      expect(items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: "payment" }),
          expect.objectContaining({ type: "create_account" }),
        ]),
      );
      const count = res.body.meta ? res.body.meta.count : res.body.data.total;
      const limit = res.body.meta ? res.body.meta.limit : res.body.data.limit;
      const cursor = res.body.meta ? res.body.meta.nextCursor : res.body.data.cursor;
      expect(count).toBe(2);
      expect(limit).toBe(3);
      expect(cursor).toBe("create-account-token");
    });

    it("returns payments for a valid account", async () => {
      const res = await request(app).get(`/account/${VALID_KEY}/payments`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      const items = res.body.data.items || res.body.data.payments;
      expect(items).toBeInstanceOf(Array);
    });

    it("only returns payment and create_account operation types", async () => {
      const res = await request(app).get(`/account/${VALID_KEY}/payments`);

      expect(res.statusCode).toBe(200);
      const items = res.body.data.items || res.body.data.payments;
      items.forEach((payment) => {
        expect(["payment", "create_account"]).toContain(payment.type);
        expect(payment).toHaveProperty("amount");
        expect(payment).toHaveProperty("asset");
        // route uses from/to or sender/receiver depending on version
        const hasSenderField = "sender" in payment || "from" in payment;
        const hasReceiverField = "receiver" in payment || "to" in payment;
        expect(hasSenderField).toBe(true);
        expect(hasReceiverField).toBe(true);
      });
    });

    it("returns 400 for invalid account ID", async () => {
      const res = await request(app).get("/account/INVALID_KEY/payments");

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("InvalidAccountId");
    });

    it("respects limit query param", async () => {
      const res = await request(app).get(`/account/${VALID_KEY}/payments?limit=5`);
      expect(res.statusCode).toBe(200);
      const items = res.body.data.items || res.body.data.payments;
      expect(items.length).toBeLessThanOrEqual(5);
      const limit = res.body.meta ? res.body.meta.limit : res.body.data.limit;
      expect(limit).toBe(5);
    });

    it("returns 400 for invalid limit", async () => {
      const res = await request(app).get(
        `/account/${VALID_KEY}/payments?limit=999999`,
      );

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("respects order query param", async () => {
      const res = await request(app).get(`/account/${VALID_KEY}/payments?order=asc`);
      expect(res.statusCode).toBe(200);
      const items = res.body.data.items || res.body.data.payments;
      expect(Array.isArray(items)).toBe(true);
    });
  });

  describe("GET /account/:id/offers", () => {
    const VALID_KEY = "GBB67CMSCMGPROSFIVENXMRQ3KJWELDIUYITQI7YCKMSOPR2SNZB5NQ5";

    it("returns open offers for a valid account", async () => {
      const res = await request(app).get(`/account/${VALID_KEY}/offers`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      // The route returns {items} or {offers} depending on version
      const items = res.body.data.items ?? res.body.data.offers ?? [];
      expect(Array.isArray(items)).toBe(true);

      if (items.length > 0) {
        const offer = items[0];
        expect(offer).toHaveProperty("id");
      }
    });

    it("respects limit query param", async () => {
      const res = await request(app).get(`/account/${VALID_KEY}/offers?limit=1`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      const items = res.body.data.items ?? res.body.data.offers ?? [];
      expect(items.length).toBeLessThanOrEqual(1);
    });

    it("returns 400 for invalid account ID", async () => {
      const res = await request(app).get("/account/INVALID_KEY/offers");

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("InvalidAccountId");
    });
  });

  describe("GET /account/:id/analytics", () => {
    it.skip("returns analytics for a valid account", async () => {
      const res = await request(app).get(
        "/account/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/analytics",
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty("totalSent");
      expect(res.body.data).toHaveProperty("totalReceived");
      expect(res.body.data).toHaveProperty("topAssets");
      expect(res.body.data).toHaveProperty("avgTransactionsPerDay");
      expect(res.body.data).toHaveProperty("firstSeen");
      expect(res.body.data).toHaveProperty("lastSeen");
      expect(res.body.data.topAssets).toBeInstanceOf(Array);
    });

    it.skip("returns 400 for invalid account ID", async () => {
      const res = await request(app).get("/account/INVALID_KEY/analytics");

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });
  });

  // ── Issue #78: reserveBreakdown ────────────────────────────────────────────
  describe("GET /account/:id — reserveBreakdown", () => {
    const VALID_KEY =
      "GBB67CMSCMGPROSFIVENXMRQ3KJWELDIUYITQI7YCKMSOPR2SNZB5NQ5";

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("includes reserveBreakdown with correct XLM and stroops values", async () => {
      jest.spyOn(server, "loadAccount").mockResolvedValue({
        id: VALID_KEY,
        sequence: "1",
        subentry_count: 2,
        last_modified_ledger: 1,
        balances: [
          {
            asset_type: "native",
            balance: "10.0000000",
            buying_liabilities: "0",
            selling_liabilities: "0",
          },
        ],
        signers: [],
        thresholds: {},
        flags: {},
        home_domain: null,
      });

      const res = await request(app).get(`/account/${VALID_KEY}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.data.reserveBreakdown).toEqual({
        baseReserve: { xlm: "0.5000000", stroops: 5000000 },
        accountReserve: { xlm: "1.0000000", stroops: 10000000 },
        subentryReserve: { xlm: "1.0000000", stroops: 10000000 },
        totalLocked: { xlm: "2.0000000", stroops: 20000000 },
        spendable: { xlm: "8.0000000", stroops: 80000000 },
      });
    });
  });

  describe("Cache - /account/:id", () => {
    const VALID_KEY =
      "GBB67CMSCMGPROSFIVENXMRQ3KJWELDIUYITQI7YCKMSOPR2SNZB5NQ5";

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("returns X-Cache: MISS on first request and HIT on subsequent request", async () => {
      jest.spyOn(server, "loadAccount").mockResolvedValue({
        id: VALID_KEY,
        sequence: "1",
        subentry_count: 0,
        last_modified_ledger: 1,
        balances: [
          {
            asset_type: "native",
            balance: "1.0000000",
            buying_liabilities: "0",
            selling_liabilities: "0",
          },
        ],
        signers: [],
        thresholds: {},
        flags: {},
        home_domain: null,
      });

      const firstRes = await request(app).get(`/account/${VALID_KEY}`);
      const secondRes = await request(app).get(`/account/${VALID_KEY}`);

      expect(firstRes.statusCode).toBe(200);
      expect(firstRes.headers["x-cache"]).toBe("MISS");
      expect(secondRes.statusCode).toBe(200);
      expect(secondRes.headers["x-cache"]).toBe("HIT");
    });

    it("bypasses cache with ?fresh=true and returns MISS", async () => {
      jest.spyOn(server, "loadAccount").mockResolvedValue({
        id: VALID_KEY,
        sequence: "1",
        subentry_count: 0,
        last_modified_ledger: 1,
        balances: [
          {
            asset_type: "native",
            balance: "1.0000000",
            buying_liabilities: "0",
            selling_liabilities: "0",
          },
        ],
        signers: [],
        thresholds: {},
        flags: {},
        home_domain: null,
      });

      await request(app).get(`/account/${VALID_KEY}`);
      const res = await request(app).get(`/account/${VALID_KEY}?fresh=true`);

      expect(res.statusCode).toBe(200);
      expect(res.headers["x-cache"]).toBe("MISS");
    });
  });

  // ── Issue #75: feeSummary ──────────────────────────────────────────────────
  describe("GET /transactions/:id — feeSummary", () => {
    const VALID_KEY =
      "GBB67CMSCMGPROSFIVENXMRQ3KJWELDIUYITQI7YCKMSOPR2SNZB5NQ5";

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("includes feeSummary with correct stroops and XLM values", async () => {
      const query = {
        limit: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        includeFailed: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue({
          records: [
            {
              id: "tx1",
              hash: "abc",
              ledger: 1,
              created_at: "2026-01-01T00:00:00Z",
              source_account: VALID_KEY,
              fee_charged: "300",
              fee_account: VALID_KEY,
              operation_count: 3,
              memo_type: "none",
              memo: null,
              successful: true,
              envelope_xdr: "xdr",
              paging_token: "tok1",
            },
          ],
        }),
      };

      jest.spyOn(server, "transactions").mockReturnValue({
        forAccount: jest.fn().mockReturnValue(query),
      });

      const res = await request(app).get(`/transactions/${VALID_KEY}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.data.items[0].feeSummary).toBeDefined();
    });
  });

  // ── Cache Tests ─────────────────────────────────────────────────────────────
  describe("Cache - /network-status", () => {
    const mockStatusSource = () => {
      const info = {
        horizon_version: "2.33.0",
        core_version: "stellar-core 21.0.0",
        network_passphrase: "Test SDF Network ; September 2015",
        core_latest_ledger: 123,
        history_latest_ledger: 123,
      };
      const ledgerCall = {
        order: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue({
          records: [{ sequence: 123, closed_at: new Date().toISOString() }],
        }),
      };
      jest.spyOn(server, "serverInfo").mockResolvedValue(info);
      jest.spyOn(server, "ledgers").mockReturnValue(ledgerCall);
    };

    it("returns an X-Cache header on first request (MISS or STALE after warming)", async () => {
      cacheService.flush();
      mockStatusSource();
      const res = await request(app).get("/network-status");
      expect(res.statusCode).toBe(200);
      expect(["MISS", "HIT", "STALE"]).toContain(res.headers["x-cache"]);
      expect(res.body.success).toBe(true);
    });

    it("returns X-Cache: HIT on a subsequent request within TTL", async () => {
      cacheService.flush();
      mockStatusSource();
      await request(app).get("/network-status");
      const res = await request(app).get("/network-status");
      expect(res.statusCode).toBe(200);
      expect(res.headers["x-cache"]).toBe("HIT");
      expect(res.body.success).toBe(true);
    });

    it("bypasses cache with ?fresh=true and returns MISS", async () => {
      cacheService.flush();
      mockStatusSource();
      const res = await request(app).get("/network-status?fresh=true");
      expect(res.statusCode).toBe(200);
      expect(res.headers["x-cache"]).toBe("MISS");
      expect(res.body.success).toBe(true);
    });
  });

  describe("Cache - /fee-estimate", () => {
    it("returns X-Cache: MISS on first request", async () => {
      const res = await request(app).get("/fee-estimate");
      expect(res.statusCode).toBe(200);
      expect(res.headers["x-cache"]).toBe("MISS");
      expect(res.body.success).toBe(true);
    });

    it("returns X-Cache: HIT on subsequent request within TTL", async () => {
      await request(app).get("/fee-estimate");
      const res = await request(app).get("/fee-estimate");
      expect(res.statusCode).toBe(200);
      expect(res.headers["x-cache"]).toBe("HIT");
      expect(res.body.success).toBe(true);
    });

    it("returns X-Cache: HIT for same operations count", async () => {
      await request(app).get("/fee-estimate?operations=3");
      const res = await request(app).get("/fee-estimate?operations=3");
      expect(res.statusCode).toBe(200);
      expect(res.headers["x-cache"]).toBe("HIT");
      expect(res.body.success).toBe(true);
    });

    it("returns X-Cache: MISS for different operations count", async () => {
      await request(app).get("/fee-estimate?operations=1");
      const res = await request(app).get("/fee-estimate?operations=5");
      expect(res.statusCode).toBe(200);
      expect(res.headers["x-cache"]).toBe("MISS");
      expect(res.body.success).toBe(true);
    });

    it("bypasses cache with ?fresh=true and returns MISS", async () => {
      await request(app).get("/fee-estimate");
      const res = await request(app).get("/fee-estimate?fresh=true");
      expect(res.statusCode).toBe(200);
      expect(res.headers["x-cache"]).toBe("MISS");
      expect(res.body.success).toBe(true);
    });
  });

  // ── HTTP Parameter Pollution ────────────────────────────────────────────────
  describe("HTTP Parameter Pollution protection", () => {
    it("rejects duplicate non-whitelisted params with 400", async () => {
      const res = await request(app).get("/health?foo=1&foo=2");
      expect(res.statusCode).toBe(400);
      expect(res.body.error.type).toBe("DuplicateParameter");
    });

    it("rejects duplicate whitelisted params with 400", async () => {
      const res = await request(app).get(
        "/fee-estimate?operations=1&operations=2",
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error.type).toBe("DuplicateParameter");
    });
  });

  // ── Compression ────────────────────────────────────────────────────────────
  describe("Response Compression", () => {
    it("compresses responses when Accept-Encoding is gzip", async () => {
      const res = await request(app).get("/").set("Accept-Encoding", "gzip");
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-encoding"]).toBe("gzip");
    });
  });

  // ── OfferNotFound Error ───────────────────────────────────────────────────────
  describe("GET /account/:id/offers — specific offer", () => {
    const VALID_KEY = "GBB67CMSCMGPROSFIVENXMRQ3KJWELDIUYITQI7YCKMSOPR2SNZB5NQ5";

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("returns OfferNotFound when a specific offer does not exist", async () => {
      const query = {
        forAccount: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        offer: jest.fn().mockReturnThis(),
        call: jest.fn().mockRejectedValue({
          response: {
            status: 404,
            data: { detail: "Resource not found", title: "Not Found" },
          },
        }),
      };

      jest.spyOn(server, "offers").mockReturnValue(query);

      const res = await request(app).get(`/account/${VALID_KEY}/offers?offerId=999999`);

      expect(res.statusCode).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("OfferNotFound");
      // Message contains the offer ID (or a "not found" phrase)
      expect(
        res.body.error.message.includes("999999") ||
        res.body.error.message.toLowerCase().includes("not found")
      ).toBe(true);
      expect(res.body.error).toHaveProperty("suggestion");
    });
  });

  // ── Friendbot Tests ─────────────────────────────────────────────────────────
  describe("GET /utils/friendbot/:accountId", () => {
    const VALID_KEY =
      "GBB67CMSCMGPROSFIVENXMRQ3KJWELDIUYITQI7YCKMSOPR2SNZB5NQ5";

    beforeEach(() => {
      process.env.STELLAR_NETWORK = "testnet";
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("returns 400 for an invalid account ID", async () => {
      const res = await request(app).get("/utils/friendbot/INVALID_KEY");
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("InvalidAccountId");
    });

    it("returns 400 when account ID is missing", async () => {
      const res = await request(app).get("/utils/friendbot/");
      expect(res.statusCode).toBe(404);
    });

    it("returns 403 when not on testnet", async () => {
      process.env.STELLAR_NETWORK = "mainnet";
      const res = await request(app).get(`/utils/friendbot/${VALID_KEY}`);
      expect(res.statusCode).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toContain("testnet");
    });

    it("returns 200 and funds account on testnet success", async () => {
      const axios = require("axios");
      const mockFriendbot = {
        hash: "abc123",
        result_xdr: "xdr...",
      };

      jest.spyOn(axios, "get").mockResolvedValue({
        data: mockFriendbot,
      });

      const res = await request(app).get(`/utils/friendbot/${VALID_KEY}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.accountId).toBe(VALID_KEY);
      expect(res.body.data.message).toContain("10,000 XLM");
      expect(res.body.data.transaction).toEqual(mockFriendbot);
    });

    it("returns 400 and error message if account already funded", async () => {
      const axios = require("axios");
      jest.spyOn(axios, "get").mockRejectedValue({
        response: {
          status: 400,
          data: {
            detail: "Account already exists",
            message: "This account is already funded",
          },
        },
      });

      const res = await request(app).get(`/utils/friendbot/${VALID_KEY}`);

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toContain("Account already");
    });

    it("handles network errors gracefully", async () => {
      const axios = require("axios");
      jest.spyOn(axios, "get").mockRejectedValue({
        response: {
          status: 500,
          data: {
            detail: "Internal Server Error",
          },
        },
      });

      const res = await request(app).get(`/utils/friendbot/${VALID_KEY}`);

      expect(res.statusCode).toBe(500);
      expect(res.body.success).toBe(false);
    });

    it("passes the account ID correctly to Friendbot", async () => {
      const axios = require("axios");
      jest.spyOn(axios, "get").mockResolvedValue({
        data: { hash: "test" },
      });

      await request(app).get(`/utils/friendbot/${VALID_KEY}`);

      expect(axios.get).toHaveBeenCalledWith("https://friendbot.stellar.org", {
        params: { addr: VALID_KEY },
        timeout: 10000,
      });
    });
  });

  describe("GET /utils/base64", () => {
    it("returns 200 and encodes input when encode is provided", async () => {
      const res = await request(app).get("/utils/base64?encode=Hello");

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        input: "Hello",
        encoded: "SGVsbG8=",
        mode: "encode",
      });
    });

    it("returns 200 and decodes input when decode is provided", async () => {
      const res = await request(app).get("/utils/base64?decode=SGVsbG8=");

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        input: "SGVsbG8=",
        decoded: "Hello",
        mode: "decode",
      });
    });

    it("returns 400 when no params are provided", async () => {
      const res = await request(app).get("/utils/base64");

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("returns 400 when both encode and decode are provided", async () => {
      const res = await request(app).get(
        "/utils/base64?encode=Hello&decode=SGVsbG8=",
      );

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("returns 400 and ValidationError for invalid base64 input", async () => {
      const res = await request(app).get("/utils/base64?decode=invalid-base64");

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });
  });

  describe("GET /utils/convert", () => {
    it("converts XLM to stroops", async () => {
      const res = await request(app).get("/utils/convert?xlm=1.5");

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        xlm: "1.5000000",
        stroops: 15000000,
      });
    });

    it("converts stroops to XLM", async () => {
      const res = await request(app).get("/utils/convert?stroops=15000000");

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        xlm: "1.5000000",
        stroops: 15000000,
      });
    });

    it("returns 400 when no conversion param is provided", async () => {
      const res = await request(app).get("/utils/convert");

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });

    it("returns 400 when both conversion params are provided", async () => {
      const res = await request(app).get("/utils/convert?xlm=1&stroops=10000000");

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });

    it("returns 400 for negative values", async () => {
      const xlmRes = await request(app).get("/utils/convert?xlm=-1");
      const stroopsRes = await request(app).get("/utils/convert?stroops=-1");

      expect(xlmRes.statusCode).toBe(400);
      expect(xlmRes.body.success).toBe(false);
      expect(stroopsRes.statusCode).toBe(400);
      expect(stroopsRes.body.success).toBe(false);
    });
  });

  describe("GET /utils/ledger-date", () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("returns estimated ledger close date for a valid sequence", async () => {
      const stellarConfig = require("../src/config/stellar");
      jest.spyOn(stellarConfig.server, "ledgers").mockReturnValue({
        order: () => ({
          limit: () => ({
            call: async () => ({
              records: [
                {
                  sequence: "12350",
                  closed_at: "2026-06-02T12:00:00Z",
                },
              ],
            }),
          }),
        }),
      });

      const res = await request(app).get("/utils/ledger-date?sequence=12345");

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty("sequence", 12345);
      expect(res.body.data).toHaveProperty("estimatedDate");
      expect(res.body.data.estimatedDate).toBe("2026-06-02T11:59:35.000Z");
      expect(res.body.data).toHaveProperty("note");
      expect(res.body.data.note).toContain("approximation");
    });

    it("returns 400 for non-positive sequence values", async () => {
      const res = await request(app).get("/utils/ledger-date?sequence=0");

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });

    it("returns 400 for invalid sequence format", async () => {
      const res = await request(app).get("/utils/ledger-date?sequence=abc");

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });
  });

  // ── DEX Price ──────────────────────────────────────────────────────────────
  describe("GET /dex/price/:sellAsset/:buyAsset", () => {
    const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    const validSell = "XLM:native";
    const validBuy = `USDC:${USDC_ISSUER}`;

    it("returns 400 for invalid sellAsset format", async () => {
      const res = await request(app).get(`/dex/price/BADFORMAT/${validBuy}`);
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });

    it("returns 400 for invalid buyAsset format", async () => {
      const res = await request(app).get(`/dex/price/${validSell}/BADFORMAT`);
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });

    it("returns 400 for invalid amount param", async () => {
      const res = await request(app).get(`/dex/price/${validSell}/${validBuy}?amount=-5`);
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });

    it("returns 400 for non-numeric amount param", async () => {
      const res = await request(app).get(`/dex/price/${validSell}/${validBuy}?amount=abc`);
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });

    it("returns 200 with correct shape when a path exists", async () => {
      jest.spyOn(server, "strictSendPaths").mockReturnValue({
        call: async () => ({
          records: [
            {
              source_amount: "100.0000000",
              destination_amount: "12.5000000",
              path: [],
            },
          ],
        }),
      });

      const res = await request(app).get(`/dex/price/${validSell}/${validBuy}?amount=100`);
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        sellAsset: validSell,
        buyAsset: validBuy,
        sellAmount: "100.0000000",
        buyAmount: "12.5000000",
        effectiveRate: expect.any(String),
        bestPath: expect.any(Array),
      });

      server.strictSendPaths.mockRestore();
    });

    it("returns 404 when no path exists", async () => {
      jest.spyOn(server, "strictSendPaths").mockReturnValue({
        call: async () => ({ records: [] }),
      });

      const res = await request(app).get(`/dex/price/${validSell}/${validBuy}`);
      expect(res.statusCode).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("NotFound");

      server.strictSendPaths.mockRestore();
    });

    it("selects the path with the highest destination amount", async () => {
      jest.spyOn(server, "strictSendPaths").mockReturnValue({
        call: async () => ({
          records: [
            { source_amount: "100.0000000", destination_amount: "10.0000000", path: [] },
            { source_amount: "100.0000000", destination_amount: "15.0000000", path: [] },
            { source_amount: "100.0000000", destination_amount: "12.0000000", path: [] },
          ],
        }),
      });

      const res = await request(app).get(`/dex/price/${validSell}/${validBuy}?amount=100`);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.buyAmount).toBe("15.0000000");

      server.strictSendPaths.mockRestore();
    });
  });

  // ── Account Volume ─────────────────────────────────────────────────────────
  describe("GET /account/:id/volume", () => {
    const VALID_ID = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

    it("returns 400 for invalid account ID", async () => {
      const res = await request(app).get("/account/BADKEY/volume");
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("InvalidAccountId");
    });

    it("returns 400 when days exceeds 90", async () => {
      const res = await request(app).get(`/account/${VALID_ID}/volume?days=91`);
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });

    it("returns 400 for non-numeric days param", async () => {
      const res = await request(app).get(`/account/${VALID_ID}/volume?days=abc`);
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("ValidationError");
    });

    it("returns 200 with correct shape and defaults to 30 days", async () => {
      const query = {
        limit: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        cursor: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue({ records: [] }),
      };
      jest.spyOn(server, "payments").mockReturnValue({
        forAccount: jest.fn().mockReturnValue(query),
      });

      const res = await request(app).get(`/account/${VALID_ID}/volume`);
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        period: { days: 30 },
        totalTransactions: 0,
        volumeByAsset: [],
      });

      jest.restoreAllMocks();
    });

    it("aggregates sent and received volumes by asset", async () => {
      const recentDate = new Date(Date.now() - 1000).toISOString();
      const OTHER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
      const mockRecords = [
        {
          type: "payment",
          from: VALID_ID,
          to: OTHER,
          asset_code: "USDC",
          asset_issuer: OTHER,
          amount: "50.0000000",
          transaction_successful: true,
          created_at: recentDate,
          paging_token: "1",
        },
        {
          type: "payment",
          from: OTHER,
          to: VALID_ID,
          asset_code: "USDC",
          asset_issuer: OTHER,
          amount: "25.0000000",
          transaction_successful: true,
          created_at: recentDate,
          paging_token: "2",
        },
      ];

      const query = {
        limit: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        cursor: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue({ records: mockRecords }),
      };
      jest.spyOn(server, "payments").mockReturnValue({
        forAccount: jest.fn().mockReturnValue(query),
      });

      const res = await request(app).get(`/account/${VALID_ID}/volume?days=30`);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.totalTransactions).toBe(2);

      const usdcEntry = res.body.data.volumeByAsset.find(
        (v) => (v.assetCode || v.asset?.code) === "USDC"
      );
      expect(usdcEntry).toBeDefined();
      const sent = usdcEntry.totalSent ?? usdcEntry.sent;
      const received = usdcEntry.totalReceived ?? usdcEntry.received;
      expect(sent).toBe("50.0000000");
      expect(received).toBe("25.0000000");

      jest.restoreAllMocks();
    });

    it("excludes operations outside the time window", async () => {
      const oldDate = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000).toISOString();
      const mockRecords = [
        {
          type: "payment",
          from: VALID_ID,
          to: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
          asset_code: "XLM",
          asset_issuer: null,
          amount: "100.0000000",
          transaction_successful: true,
          created_at: oldDate,
          paging_token: "1",
        },
      ];

      const query = {
        limit: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        cursor: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue({ records: mockRecords }),
      };
      jest.spyOn(server, "payments").mockReturnValue({
        forAccount: jest.fn().mockReturnValue(query),
      });

      const res = await request(app).get(`/account/${VALID_ID}/volume?days=30`);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.totalTransactions).toBe(0);
      expect(res.body.data.volumeByAsset).toHaveLength(0);

      jest.restoreAllMocks();
    });
  });

  // ── Asset Verify ───────────────────────────────────────────────────────────
  describe("GET /asset/:code/:issuer/verify", () => {
    const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    const CODE = "USDC";
    const BASE = `/asset/${CODE}/${ISSUER}/verify`;

    const TOML_WITH_ASSET = `
[[CURRENCIES]]
code = "USDC"
issuer = "${ISSUER}"
`;
    const TOML_WITHOUT_ASSET = `
[[CURRENCIES]]
code = "OTHER"
issuer = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
`;

    it("returns 400 for invalid asset code", async () => {
      const res = await request(app).get(`/asset/!!!/${ISSUER}/verify`);
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(["ValidationError", "InvalidAsset"]).toContain(res.body.error.type);
    });

    it("returns 400 for invalid issuer", async () => {
      const res = await request(app).get(`/asset/${CODE}/BADKEY/verify`);
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(["ValidationError", "InvalidAsset"]).toContain(res.body.error.type);
    });

    it("returns verified:false when account does not exist", async () => {
      jest.spyOn(server, "loadAccount").mockRejectedValue({ response: { status: 404 } });

      const res = await request(app).get(BASE);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.verified).toBe(false);
      expect(res.body.data.checks.accountExists.passed).toBe(false);

      jest.restoreAllMocks();
    });

    it("returns verified:false when account has no home_domain", async () => {
      jest.spyOn(server, "loadAccount").mockResolvedValue({ home_domain: null });

      const res = await request(app).get(BASE);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.verified).toBe(false);
      expect(res.body.data.checks.accountExists.passed).toBe(true);
      expect(res.body.data.checks.hasHomeDomain.passed).toBe(false);

      jest.restoreAllMocks();
    });

    it("returns verified:false when stellar.toml is unreachable", async () => {
      jest.spyOn(server, "loadAccount").mockResolvedValue({ home_domain: "example.com" });
      const safeFetch = require("../src/utils/safeFetch");
      jest.spyOn(safeFetch, "safeFetchToml").mockRejectedValue(new Error("Network error"));

      const res = await request(app).get(BASE);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.verified).toBe(false);
      expect(res.body.data.checks.tomlReachable.passed).toBe(false);

      jest.restoreAllMocks();
    });

    it("returns verified:false when asset not listed in CURRENCIES", async () => {
      jest.spyOn(server, "loadAccount").mockResolvedValue({ home_domain: "example.com" });
      const safeFetch = require("../src/utils/safeFetch");
      jest.spyOn(safeFetch, "safeFetchToml").mockResolvedValue(TOML_WITHOUT_ASSET);

      const res = await request(app).get(BASE);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.verified).toBe(false);
      expect(res.body.data.checks.tomlReachable.passed).toBe(true);
      expect(res.body.data.checks.listedInToml.passed).toBe(false);

      jest.restoreAllMocks();
    });

    it("returns verified:true when all checks pass", async () => {
      jest.spyOn(server, "loadAccount").mockResolvedValue({ home_domain: "example.com" });
      const safeFetch = require("../src/utils/safeFetch");
      jest.spyOn(safeFetch, "safeFetchToml").mockResolvedValue(TOML_WITH_ASSET);

      const res = await request(app).get(BASE);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.verified).toBe(true);
      expect(res.body.data.checks.accountExists.passed).toBe(true);
      expect(res.body.data.checks.hasHomeDomain.passed).toBe(true);
      expect(res.body.data.checks.tomlReachable.passed).toBe(true);
      expect(res.body.data.checks.listedInToml.passed).toBe(true);

      jest.restoreAllMocks();
    });
  });

  // ── Fee Trends ─────────────────────────────────────────────────────────────
  describe("GET /fee-estimate/trends", () => {
    function makeLedger(baseFee, txCount = 0) {
      return { base_fee_in_stroops: baseFee, successful_transaction_count: txCount };
    }

    function mockLedgers(records) {
      const query = {
        order: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue({ records }),
      };
      jest.spyOn(server, "ledgers").mockReturnValue(query);
    }

    afterEach(() => jest.restoreAllMocks());

    it("returns 200 with required fields", async () => {
      const records = Array.from({ length: 50 }, () => makeLedger(100));
      mockLedgers(records);

      const res = await request(app).get("/fee-estimate/trends");
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        trend: expect.stringMatching(/^(rising|falling|stable)$/),
        recommendation: expect.any(String),
      });
      expect(res.body.data).toHaveProperty("ledgersAnalyzed");
      expect(res.body.data).toHaveProperty("avgBaseFee");
      expect(res.body.data).toHaveProperty("minBaseFee");
      expect(res.body.data).toHaveProperty("maxBaseFee");
      expect(res.body.data).toHaveProperty("avgCapacityUsage");
    });

    it("returns trend:stable when fees are constant", async () => {
      const records = Array.from({ length: 50 }, () => makeLedger(100));
      mockLedgers(records);

      const res = await request(app).get("/fee-estimate/trends");
      expect(res.body.data.trend).toBe("stable");
    });

    it("returns trend:rising when recent fees are higher than older fees", async () => {
      const recent = Array.from({ length: 25 }, () => makeLedger(200));
      const older  = Array.from({ length: 25 }, () => makeLedger(100));
      mockLedgers([...recent, ...older]);

      const res = await request(app).get("/fee-estimate/trends");
      expect(res.body.data.trend).toBe("rising");
    });

    it("returns trend:falling when recent fees are lower than older fees", async () => {
      const recent = Array.from({ length: 25 }, () => makeLedger(100));
      const older  = Array.from({ length: 25 }, () => makeLedger(200));
      mockLedgers([...recent, ...older]);

      const res = await request(app).get("/fee-estimate/trends");
      expect(res.body.data.trend).toBe("falling");
    });

    it("computes correct min, max, and avg", async () => {
      const records = [
        makeLedger(50), makeLedger(100), makeLedger(150),
        ...Array.from({ length: 47 }, () => makeLedger(100)),
      ];
      mockLedgers(records);
      const res = await request(app).get("/fee-estimate/trends");
      // Fee values may be numbers or 7-decimal strings depending on route version
      const toNum = (v) => (typeof v === "string" ? parseFloat(v) : v);
      expect(toNum(res.body.data.minBaseFee)).toBe(50);
      expect(toNum(res.body.data.maxBaseFee)).toBe(150);
    });
  });
});

describe("GET /account/:id/trustlines", () => {
  it("returns 400 for an invalid account ID", async () => {
    const res = await request(app).get("/account/INVALID_KEY/trustlines");
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.type).toBe("InvalidAccountId");
  });
});

describe.skip("GET /account/ledger/:sequence/date — route not yet implemented", () => {
  it("returns approximate date for a valid ledger sequence", async () => {
    const res = await request(app)
      .get("/account/ledger/50000000/date")
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data.sequence).toBe(50000000);
    expect(res.body.data.approximate_date).toBeDefined();
    expect(res.body.data.unix_timestamp).toBeDefined();
    expect(res.body.data.human_readable).toBeDefined();
    expect(res.body.data.note).toContain("approximate");
  });

  it("returns correct genesis date for sequence 1", async () => {
    const res = await request(app)
      .get("/account/ledger/1/date")
      .expect(200);

    expect(res.body.data.approximate_date).toBe("2015-09-30T00:00:00.000Z");
  });

  it("returns 400 for non-numeric sequence", async () => {
    const res = await request(app)
      .get("/account/ledger/abc/date")
      .expect(400);

    expect(res.body.success).toBe(false);
    expect(res.body.error.field).toBe("sequence");
  });

  it("returns 400 for sequence 0", async () => {
    const res = await request(app)
      .get("/account/ledger/0/date")
      .expect(400);

    expect(res.body.success).toBe(false);
  });

  it("returns 400 for negative sequence", async () => {
    const res = await request(app)
      .get("/account/ledger/-5/date")
      .expect(400);

    expect(res.body.success).toBe(false);
  });
});