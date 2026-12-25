const request = require("supertest");
const app = require("../src/index");
const { server } = require("../src/config/stellar");

describe("Asset Routes", () => {
  const ASSET_CODE = "USDC";
  const ASSET_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("GET /asset/:code/:issuer/supply", () => {
    it("returns detailed supply breakdown with authorized/unauthorized separation", async () => {
      const mockAssetResponse = {
        records: [
          {
            asset_code: ASSET_CODE,
            asset_issuer: ASSET_ISSUER,
            claimable_balances_amount: "200.0000000",
            liquidity_pools_amount: "500.0000000",
            num_accounts: 150,
          },
        ],
      };

      const mockAccountsResponse = {
        records: [
          {
            id: "GACCOUNT1",
            balances: [
              {
                asset_code: ASSET_CODE,
                asset_issuer: ASSET_ISSUER,
                balance: "600.0000000",
                is_authorized: true,
              },
            ],
            paging_token: "token1",
          },
          {
            id: "GACCOUNT2",
            balances: [
              {
                asset_code: ASSET_CODE,
                asset_issuer: ASSET_ISSUER,
                balance: "100.0000000",
                is_authorized: false,
              },
            ],
            paging_token: "token2",
          },
        ],
      };

      jest.spyOn(server, "assets").mockReturnValue({
        forCode: jest.fn().mockReturnThis(),
        forIssuer: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue(mockAssetResponse),
      });

      jest.spyOn(server, "accounts").mockReturnValue({
        forAsset: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue(mockAccountsResponse),
      });

      const res = await request(app).get(`/asset/${ASSET_CODE}/${ASSET_ISSUER}/supply`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        trustlinesAuthorized: "600.0000000",
        trustlinesUnauthorized: "100.0000000",
        claimableBalances: "200.0000000",
        liquidityPools: "500.0000000",
        totalSupply: "1400.0000000",
        totalSupplyExcludes: expect.any(Array),
        holderCount: 150,
      });
    });

    it("handles zero supply asset", async () => {
      const mockAssetResponse = {
        records: [
          {
            asset_code: ASSET_CODE,
            asset_issuer: ASSET_ISSUER,
            claimable_balances_amount: "0",
            liquidity_pools_amount: "0",
            num_accounts: 0,
          },
        ],
      };

      const mockAccountsResponse = {
        records: [],
      };

      jest.spyOn(server, "assets").mockReturnValue({
        forCode: jest.fn().mockReturnThis(),
        forIssuer: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue(mockAssetResponse),
      });

      jest.spyOn(server, "accounts").mockReturnValue({
        forAsset: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue(mockAccountsResponse),
      });

      const res = await request(app).get(`/asset/${ASSET_CODE}/${ASSET_ISSUER}/supply`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        trustlinesAuthorized: "0.0000000",
        trustlinesUnauthorized: "0.0000000",
        claimableBalances: "0.0000000",
        liquidityPools: "0.0000000",
        totalSupply: "0.0000000",
        totalSupplyExcludes: expect.any(Array),
        holderCount: 0,
      });
    });

    it("returns 404 if the asset is not found", async () => {
      jest.spyOn(server, "assets").mockReturnValue({
        forCode: jest.fn().mockReturnThis(),
        forIssuer: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue({ records: [] }),
      });

      const res = await request(app).get(`/asset/NONEXISTENT/${ASSET_ISSUER}/supply`);

      expect(res.statusCode).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("AssetNotFound");
      expect(res.body.error.suggestion).toBeDefined();
    });

    it("returns 400 for invalid asset code or issuer", async () => {
      const res = await request(app).get("/asset/TOOLONGCODE/INVALID_ISSUER/supply");
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.type).toBe("InvalidAsset");
    });

    it("handles large values with precision", async () => {
      const mockAssetResponse = {
        records: [
          {
            asset_code: ASSET_CODE,
            asset_issuer: ASSET_ISSUER,
            claimable_balances_amount: "999999999.9999999",
            liquidity_pools_amount: "888888888.8888888",
            num_accounts: 2,
          },
        ],
      };

      const mockAccountsResponse = {
        records: [
          {
            id: "GACCOUNT1",
            balances: [
              {
                asset_code: ASSET_CODE,
                asset_issuer: ASSET_ISSUER,
                balance: "1000000000.0000000",
                is_authorized: true,
              },
            ],
            paging_token: "token1",
          },
          {
            id: "GACCOUNT2",
            balances: [
              {
                asset_code: ASSET_CODE,
                asset_issuer: ASSET_ISSUER,
                balance: "500000000.5000000",
                is_authorized: false,
              },
            ],
            paging_token: "token2",
          },
        ],
      };

      jest.spyOn(server, "assets").mockReturnValue({
        forCode: jest.fn().mockReturnThis(),
        forIssuer: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue(mockAssetResponse),
      });

      jest.spyOn(server, "accounts").mockReturnValue({
        forAsset: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        call: jest.fn().mockResolvedValue(mockAccountsResponse),
      });

      const res = await request(app).get(`/asset/${ASSET_CODE}/${ASSET_ISSUER}/supply`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      // Should maintain 7-decimal precision
      expect(res.body.data.trustlinesAuthorized).toBe("1000000000.0000000");
      expect(res.body.data.trustlinesUnauthorized).toBe("500000000.5000000");
      expect(res.body.data.claimableBalances).toBe("999999999.9999999");
      expect(res.body.data.liquidityPools).toBe("888888888.8888888");
    });
  });
});
