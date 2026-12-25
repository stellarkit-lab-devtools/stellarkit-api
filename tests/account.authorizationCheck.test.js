const request = require("supertest");
const { Keypair } = require("@stellar/stellar-sdk");
const app = require("../src/index");

jest.mock("../src/config/stellar", () => {
  const originalModule = jest.requireActual("../src/config/stellar");
  return {
    ...originalModule,
    server: {
      loadAccount: jest.fn(),
    },
  };
});

const { server } = require("../src/config/stellar");

describe("POST /account/:id/authorization-check", () => {
  const accountId = Keypair.random().publicKey();
  const signer1 = Keypair.random().publicKey();
  const signer2 = Keypair.random().publicKey();
  const signer3 = Keypair.random().publicKey();
  const unknownSigner = Keypair.random().publicKey();
  const thresholds = { low_threshold: 1, med_threshold: 2, high_threshold: 3 };

  function mockAccount(signers = [
    { key: accountId, weight: 1 },
    { key: signer1, weight: 1 },
    { key: signer2, weight: 1 },
    { key: signer3, weight: 1 },
  ], accountThresholds = thresholds) {
    server.loadAccount.mockResolvedValue({
      id: accountId,
      signers,
      thresholds: accountThresholds,
    });
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    ["bump_sequence uses low", { type: "bump_sequence" }, [signer1], "low", true],
    ["allow_trust uses low", { type: "allow_trust" }, [signer1], "low", true],
    ["set_trust_line_flags uses low", { type: "set_trust_line_flags" }, [signer1], "low", true],
    ["payment uses medium", { type: "payment" }, [signer1], "medium", false],
    ["ordinary set_options uses medium", {
      type: "set_options",
      options: { homeDomain: "example.org" },
    }, [signer1, signer2], "medium", true],
    ["account_merge uses high", { type: "account_merge" }, [signer1, signer2], "high", false],
    ["setting a threshold uses high even when set to zero", {
      type: "set_options",
      options: { low_threshold: 0 },
    }, [signer1, signer2, signer3], "high", true],
    ["setting master weight uses high", {
      type: "set_options",
      options: { masterWeight: 0 },
    }, [signer1, signer2, signer3], "high", true],
    ["adding or removing a signer uses high", {
      type: "set_options",
      signer: { key: signer1, weight: 0 },
    }, [signer1, signer2, signer3], "high", true],
  ])("%s", async (_label, operation, signers, thresholdLevel, authorized) => {
    mockAccount();

    const response = await request(app)
      .post(`/account/${accountId}/authorization-check`)
      .send({ signers, operations: [operation] });

    expect(response.statusCode).toBe(200);
    expect(response.body.data.operations[0].thresholdLevel).toBe(thresholdLevel);
    expect(response.body.data.operations[0].authorized).toBe(authorized);
    expect(response.body.data.authorized).toBe(authorized);
  });

  it("counts duplicate signer keys once and reports unknown keys as ignored", async () => {
    mockAccount([
      { key: accountId, weight: 1 },
      { key: signer1, weight: 2 },
      { key: signer2, weight: 1 },
    ]);

    const response = await request(app)
      .post(`/account/${accountId}/authorization-check`)
      .send({
        signers: [signer1, signer1, signer2, unknownSigner],
        operations: [{ type: "payment" }],
      });

    expect(response.statusCode).toBe(200);
    expect(response.body.data.suppliedWeight).toBe(3);
    expect(response.body.data.requiredWeight).toBe(2);
    expect(response.body.data.matchedSigners).toHaveLength(2);
    expect(response.body.data.ignoredKeys).toEqual([unknownSigner]);
  });

  it("uses the strongest required threshold for a mixed-operation transaction", async () => {
    mockAccount();

    const response = await request(app)
      .post(`/account/${accountId}/authorization-check`)
      .send({
        signers: [signer1, signer2, signer3],
        operations: [
          { type: "bump_sequence" },
          { type: "payment" },
          { type: "account_merge" },
        ],
      });

    expect(response.statusCode).toBe(200);
    expect(response.body.data.requiredWeight).toBe(3);
    expect(response.body.data.suppliedWeight).toBe(3);
    expect(response.body.data.authorized).toBe(true);
    expect(response.body.data.operations.map((operation) => operation.thresholdLevel)).toEqual([
      "low",
      "medium",
      "high",
    ]);
  });

  it("does not authorize a zero threshold using only a disabled master key", async () => {
    mockAccount([{ key: accountId, weight: 0 }], {
      low_threshold: 0,
      med_threshold: 0,
      high_threshold: 0,
    });

    const response = await request(app)
      .post(`/account/${accountId}/authorization-check`)
      .send({ signers: [accountId], operations: [{ type: "payment" }] });

    expect(response.statusCode).toBe(200);
    expect(response.body.data.requiredWeight).toBe(0);
    expect(response.body.data.suppliedWeight).toBe(0);
    expect(response.body.data.authorized).toBe(false);
  });

  it("rejects operations with a different source account", async () => {
    mockAccount();

    const response = await request(app)
      .post(`/account/${accountId}/authorization-check`)
      .send({
        signers: [signer1],
        operations: [{ type: "payment", source: signer2 }],
      });

    expect(response.statusCode).toBe(400);
    expect(response.body.error.type).toBe("DifferentOperationSource");
    expect(server.loadAccount).not.toHaveBeenCalled();
  });

  it("rejects secret-key input without writing it to request logs", async () => {
    const secret = Keypair.random().secret();
    let loggedOutput = "";
    const originalWrite = process.stdout.write;
    process.stdout.write = function (chunk) {
      loggedOutput += String(chunk);
      return true;
    };

    let response;
    let pathResponse;
    try {
      response = await request(app)
        .post(`/account/${accountId}/authorization-check`)
        .send({ signers: [secret], operations: [{ type: "payment" }] });
      pathResponse = await request(app)
        .post(`/account/${secret}/authorization-check`)
        .send({ signers: [signer1], operations: [{ type: "payment" }] });
    } finally {
      process.stdout.write = originalWrite;
    }

    expect(response.statusCode).toBe(400);
    expect(response.body.error.type).toBe("SensitiveInputNotAccepted");
    expect(pathResponse.statusCode).toBe(400);
    expect(loggedOutput).not.toContain(secret);
    expect(JSON.stringify(response.body)).not.toContain(secret);
    expect(JSON.stringify(pathResponse.body)).not.toContain(secret);
    expect(server.loadAccount).not.toHaveBeenCalled();
  });
});
