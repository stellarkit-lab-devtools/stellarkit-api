const request = require("supertest");
const express = require("express");
const StellarKitError = require("../../src/utils/StellarKitError");

// Mock StellarKitError before requiring the route
jest.mock("../../src/utils/StellarKitError", () => {
  return class StellarKitError extends Error {
    constructor(message, statusCode = 500) {
      super(message);
      this.statusCode = statusCode;
      this.name = "StellarKitError";
    }
  };
});

// We need to mock the stellar-sdk before requiring the route
jest.mock("@stellar/stellar-sdk", () => ({
  verifyMessage: jest.fn(),
}));

const { verifyMessage } = require("@stellar/stellar-sdk");
const signaturesRouter = require("../../src/routes/signatures");

describe("POST /signatures/verify", () => {
  let app;

  beforeEach(() => {
    app = express();
    app.use(express.json());
    app.use("/signatures", signaturesRouter);
    jest.clearAllMocks();
  });

  describe("Input validation", () => {
    it("should return 400 if publicKey is missing", async () => {
      const response = await request(app)
        .post("/signatures/verify")
        .send({ message: "test", signature: "abc123" });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain("publicKey");
    });

    it("should return 400 if publicKey is invalid format", async () => {
      const response = await request(app)
        .post("/signatures/verify")
        .send({
          publicKey: "INVALID123",
          message: "test",
          signature: "abc123",
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain("publicKey");
    });

    it("should return 400 if message is missing", async () => {
      const response = await request(app)
        .post("/signatures/verify")
        .send({
          publicKey: "GDGQVOKHW4VEJRU2TETD6DBRKEO5ERCNF353LW5WBFW3JJWQ2BRQ6KDD",
          signature: "abc123",
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain("message");
    });

    it("should return 400 if message exceeds size limit", async () => {
      const largeMessage = "x".repeat(65 * 1024); // 65KB > 64KB limit

      const response = await request(app)
        .post("/signatures/verify")
        .send({
          publicKey: "GDGQVOKHW4VEJRU2TETD6DBRKEO5ERCNF353LW5WBFW3JJWQ2BRQ6KDD",
          message: largeMessage,
          signature: "abc123",
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain("exceeds maximum size");
    });

    it("should return 400 if signature is missing", async () => {
      const response = await request(app)
        .post("/signatures/verify")
        .send({
          publicKey: "GDGQVOKHW4VEJRU2TETD6DBRKEO5ERCNF353LW5WBFW3JJWQ2BRQ6KDD",
          message: "test",
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain("signature");
    });

    it("should return 400 if signature is invalid base64", async () => {
      const response = await request(app)
        .post("/signatures/verify")
        .send({
          publicKey: "GDGQVOKHW4VEJRU2TETD6DBRKEO5ERCNF353LW5WBFW3JJWQ2BRQ6KDD",
          message: "test",
          signature: "not-valid-base64!!!",
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain("signature");
    });
  });

  describe("Valid SEP-53 verification", () => {
    const testPublicKey = "GDGQVOKHW4VEJRU2TETD6DBRKEO5ERCNF353LW5WBFW3JJWQ2BRQ6KDD";
    const testMessage = "Hello, Stellar!";
    const testSignature = Buffer.from("test-signature-data").toString("base64");

    it("should return valid: true for matching signature", async () => {
      verifyMessage.mockReturnValue(true);

      const response = await request(app)
        .post("/signatures/verify")
        .send({
          publicKey: testPublicKey,
          message: testMessage,
          signature: testSignature,
        });

      expect(response.status).toBe(200);
      expect(response.body.data.valid).toBe(true);
      expect(response.body.data.publicKey).toBe(testPublicKey);
    });

    it("should return valid: false for non-matching signature", async () => {
      verifyMessage.mockReturnValue(false);

      const response = await request(app)
        .post("/signatures/verify")
        .send({
          publicKey: testPublicKey,
          message: testMessage,
          signature: testSignature,
        });

      expect(response.status).toBe(200);
      expect(response.body.data.valid).toBe(false);
    });

    it("should handle base64 encoded messages", async () => {
      verifyMessage.mockReturnValue(true);
      const base64Message = Buffer.from("Binary data here").toString("base64");

      const response = await request(app)
        .post("/signatures/verify")
        .send({
          publicKey: testPublicKey,
          message: base64Message,
          signature: testSignature,
        });

      expect(response.status).toBe(200);
      expect(response.body.data.encoding).toBe("base64");
    });
  });

  describe("Tampered and malformed cases", () => {
    const testPublicKey = "GDGQVOKHW4VEJRU2TETD6DBRKEO5ERCNF353LW5WBFW3JJWQ2BRQ6KDD";

    it("should return valid: false when message is tampered", async () => {
      verifyMessage.mockReturnValue(false);

      const response = await request(app)
        .post("/signatures/verify")
        .send({
          publicKey: testPublicKey,
          message: "Original message",
          signature: Buffer.from("signature-for-different-message").toString("base64"),
        });

      expect(response.status).toBe(200);
      expect(response.body.data.valid).toBe(false);
    });

    it("should handle verifyMessage throwing an error", async () => {
      verifyMessage.mockImplementation(() => {
        throw new Error("Invalid key");
      });

      const response = await request(app)
        .post("/signatures/verify")
        .send({
          publicKey: testPublicKey,
          message: "test",
          signature: Buffer.from("test").toString("base64"),
        });

      expect(response.status).toBe(200);
      expect(response.body.data.valid).toBe(false);
    });
  });
});