const request = require("supertest");
const {
  Account,
  Asset,
  FeeBumpTransaction,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} = require("@stellar/stellar-sdk");
const app = require("../src/index");

function buildRegularTransaction() {
  const source = Keypair.random();
  const transaction = new TransactionBuilder(new Account(source.publicKey(), "13"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.payment({
      destination: Keypair.random().publicKey(),
      asset: Asset.native(),
      amount: "1",
    }))
    .addOperation(Operation.manageData({ name: "payload", value: "hello" }))
    .addOperation(Operation.createAccount({
      destination: Keypair.random().publicKey(),
      startingBalance: "2",
    }))
    .addMemo(Memo.text("decode-test"))
    .setTimebounds(100, 200)
    .setLedgerbounds(10, 20)
    .setMinAccountSequence("3")
    .setMinAccountSequenceAge(20)
    .setMinAccountSequenceLedgerGap(2)
    .setExtraSigners([Keypair.random().publicKey()])
    .build();
  transaction.sign(source);
  return transaction;
}

describe("POST /tx/decode", () => {
  it("decodes a regular envelope with operations, preconditions, memo, and signature hints", async () => {
    const transaction = buildRegularTransaction();
    const envelope = transaction.toXDR();

    const response = await request(app).post("/tx/decode").send({ envelope });

    expect(response.statusCode).toBe(200);
    expect(response.body.data).toMatchObject({
      envelopeType: "transaction",
      network: "testnet",
      transactionHash: transaction.hash().toString("hex"),
      source: transaction.source,
      fee: {
        stroops: transaction.fee,
        xlm: (Number(transaction.fee) / 10000000).toFixed(7),
      },
      sequence: transaction.sequence,
      memo: { type: "text", value: "decode-test" },
      preconditions: {
        timeBounds: { minTime: "100", maxTime: "200" },
        ledgerBounds: { minLedger: 10, maxLedger: 20 },
        minAccountSequence: "3",
        minAccountSequenceAge: "20",
        minAccountSequenceLedgerGap: 2,
      },
    });
    expect(response.body.data.preconditions.extraSigners).toHaveLength(1);
    expect(response.body.data.operations.map((operation) => operation.type)).toEqual([
      "payment",
      "manageData",
      "createAccount",
    ]);
    expect(response.body.data.signatureHints).toEqual([
      { envelope: "transaction", hint: transaction.signatures[0].hint().toString("hex") },
    ]);
  });

  it("decodes fee-bump envelopes and includes inner and outer signature hints", async () => {
    const inner = buildRegularTransaction();
    const feeSource = Keypair.random();
    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      feeSource,
      "1000",
      inner,
      Networks.TESTNET
    );
    feeBump.sign(feeSource);
    const parsedFeeBump = TransactionBuilder.fromXDR(feeBump.toXDR(), Networks.TESTNET);

    const response = await request(app)
      .post("/tx/decode")
      .send({ envelope: feeBump.toXDR() });

    expect(response.statusCode).toBe(200);
    expect(response.body.data).toMatchObject({
      envelopeType: "feeBump",
      network: "testnet",
      transactionHash: parsedFeeBump.hash().toString("hex"),
      source: inner.source,
      fee: {
        stroops: parsedFeeBump.fee,
        xlm: (Number(parsedFeeBump.fee) / 10000000).toFixed(7),
      },
      feeSource: feeSource.publicKey(),
      sequence: inner.sequence,
    });
    expect(response.body.data.signatureHints).toHaveLength(2);
    expect(response.body.data.signatureHints.map((hint) => hint.envelope).sort()).toEqual([
      "feeBump",
      "transaction",
    ]);
    expect(parsedFeeBump).toBeInstanceOf(FeeBumpTransaction);
  });

  it.each([
    ["missing envelope", {}],
    ["invalid base64", { envelope: "not-valid-xdr" }],
    ["malformed XDR", { envelope: Buffer.from("not transaction XDR").toString("base64") }],
  ])("returns a sanitized 400 for %s", async (_label, body) => {
    const response = await request(app).post("/tx/decode").send(body);

    expect(response.statusCode).toBe(400);
    expect(JSON.stringify(response.body)).not.toContain(body.envelope || "not-valid-xdr");
  });

  it.each([64 * 1024 + 1, 100 * 1024])(
    "returns a sanitized 400 for an oversized envelope (%i characters)",
    async (length) => {
      const envelope = "A".repeat(length);
      const response = await request(app).post("/tx/decode").send({ envelope });

      expect(response.statusCode).toBe(400);
      expect(JSON.stringify(response.body)).not.toContain(envelope);
    }
  );
});
