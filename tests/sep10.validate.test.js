const request = require("supertest");
const app = require("../src/index");
const { Keypair, TransactionBuilder, Networks, BASE_FEE } = require("@stellar/stellar-sdk");

describe("POST /sep10/validate", () => {
  it("validates a valid SEP-10 challenge transaction", async () => {
    // Create a valid challenge transaction
    const serverKeyPair = Keypair.random();
    const accountKeyPair = Keypair.random();

    const builder = new TransactionBuilder(
      { account_id: serverKeyPair.publicKey(), sequence: "0", balances: [], subentry_count: 0, id: serverKeyPair.publicKey() },
      {
        fee: BASE_FEE,
        networkPassphrase: Networks.TESTNET_NETWORK_PASSPHRASE,
      }
    );

    const now = Math.floor(Date.now() / 1000);
    const transaction = builder
      .addOperation({
        type: "manageData",
        name: "test challenge",
        value: Buffer.from("test"),
        source: serverKeyPair.publicKey(),
      })
      .setTimeBounds(now, now + 300)
      .build();

    transaction.sign(serverKeyPair);

    const txn = transaction.toEnvelope().toXDR("base64");

    const res = await request(app)
      .post("/sep10/validate")
      .send({
        transaction: txn,
        domain: "example.com",
        network: "testnet",
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveProperty("valid");
    expect(res.body.data).toHaveProperty("checks");
  });

  it("rejects when transaction is missing", async () => {
    const res = await request(app)
      .post("/sep10/validate")
      .send({
        domain: "example.com",
        network: "testnet",
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.field).toBe("transaction");
  });

  it("rejects when domain is missing", async () => {
    const res = await request(app)
      .post("/sep10/validate")
      .send({
        transaction: "AAAAAQB6Mcc=",
        network: "testnet",
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.field).toBe("domain");
  });

  it("rejects invalid network", async () => {
    const res = await request(app)
      .post("/sep10/validate")
      .send({
        transaction: "AAAAAQB6Mcc=",
        domain: "example.com",
        network: "invalid",
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("rejects invalid transaction format", async () => {
    const res = await request(app)
      .post("/sep10/validate")
      .send({
        transaction: "not-a-valid-transaction",
        domain: "example.com",
        network: "testnet",
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.field).toBe("transaction");
  });
});
