const request = require("supertest");
const app = require("../src/index");
const { server } = require("../src/config/stellar");

describe("Transaction Batch Status Checker", () => {
  const VALID_HASH = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const ANOTHER_VALID_HASH = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("POST /transactions/batch-status", () => {
    it("returns status for multiple valid hashes", async () => {
      const mockTxResponse = {
        hash: VALID_HASH,
        successful: true,
        ledger: 12345,
        created_at: "2024-05-28T10:00:00Z",
        fee_charged: "100",
      };

      const mockAnotherTxResponse = {
        hash: ANOTHER_VALID_HASH,
        successful: false,
        ledger: 12346,
        created_at: "2024-05-28T10:05:00Z",
        fee_charged: "200",
      };

      // Simpler mock implementation for Promise.all context
      jest.spyOn(server, "transactions").mockReturnValue({
        transaction: jest.fn().mockImplementation((hash) => {
          if (hash === VALID_HASH) {
            return { call: jest.fn().mockResolvedValue(mockTxResponse) };
          }
          if (hash === ANOTHER_VALID_HASH) {
            return { call: jest.fn().mockResolvedValue(mockAnotherTxResponse) };
          }
          return { call: jest.fn().mockRejectedValue({ response: { status: 404 } }) };
        }),
      });

      const res = await request(app)
        .post("/transactions/batch-status")
        .send({ hashes: [VALID_HASH, ANOTHER_VALID_HASH] });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.total).toBe(2);
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.items[0]).toEqual({
        hash: VALID_HASH,
        found: true,
        successful: true,
        ledger: 12345,
        createdAt: "2024-05-28T10:00:00.000Z",
        fee: "100.0000000",
      });
      expect(res.body.data.items[1]).toEqual({
        hash: ANOTHER_VALID_HASH,
        found: true,
        successful: false,
        ledger: 12346,
        createdAt: "2024-05-28T10:05:00.000Z",
        fee: "200.0000000",
      });
    });

    it("returns found: false for non-existent hashes", async () => {
      jest.spyOn(server, "transactions").mockReturnValue({
        transaction: jest.fn().mockReturnValue({
          call: jest.fn().mockRejectedValue({ response: { status: 404 } }),
        }),
      });

      const res = await request(app)
        .post("/transactions/batch-status")
        .send({ hashes: [VALID_HASH] });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items[0]).toEqual({
        hash: VALID_HASH,
        found: false,
      });
    });

    it("returns 400 for an empty hashes array", async () => {
      const res = await request(app)
        .post("/transactions/batch-status")
        .send({ hashes: [] });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("returns 400 if more than 20 hashes are provided", async () => {
      const tooManyHashes = Array(21).fill(VALID_HASH);
      const res = await request(app)
        .post("/transactions/batch-status")
        .send({ hashes: tooManyHashes });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(["Maximum of 20 hashes allowed","Request validation failed.","ValidationError"]).toContain(res.body.error.message.includes('Maximum') ? res.body.error.message : res.body.error.type);
    });

    it("returns error entry for invalid hash format without failing the whole request", async () => {
      jest.spyOn(server, "transactions").mockReturnValue({
        transaction: jest.fn().mockReturnValue({
          call: jest.fn().mockResolvedValue({ hash: VALID_HASH, successful: true, ledger: 1, created_at: "2024-01-01T00:00:00Z", fee_charged: "100" }),
        }),
      });

      const res = await request(app)
        .post("/transactions/batch-status")
        .send({ hashes: [VALID_HASH, "INVALID_HASH"] });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.items[1]).toMatchObject({ hash: "INVALID_HASH", found: false });
      expect(res.body.data.items[1].error).toBeDefined();
    });

    it("returns 400 if hashes property is missing or not an array", async () => {
      const res = await request(app)
        .post("/transactions/batch-status")
        .send({ notHashes: [] });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(["Property 'hashes' is required","Request validation failed.","ValidationError"]).toContain(res.body.error.message.includes('hashes') ? res.body.error.message : res.body.error.type);
    });
  });
});
