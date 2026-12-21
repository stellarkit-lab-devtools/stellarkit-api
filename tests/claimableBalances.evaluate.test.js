const request = require("supertest");
const app = require("../src/index");
const { server } = require("../src/config/stellar");
const { Keypair } = require("@stellar/stellar-sdk");

jest.mock("../src/config/stellar", () => {
  const originalModule = jest.requireActual("../src/config/stellar");
  return {
    ...originalModule,
    server: {
      claimableBalances: jest.fn(),
    },
  };
});

describe("Claimable Balance Evaluation API", () => {
  const balanceId = "00000000abcdef...";
  const accountId = "GA...DESTINATION";
  const validAccountId = Keypair.random().publicKey();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  function mockBalance(predicate, destination = validAccountId) {
    server.claimableBalances.mockReturnValue({
      claimableBalance: jest.fn().mockReturnThis(),
      call: jest.fn().mockResolvedValue({
        id: balanceId,
        claimants: [{ destination, predicate }],
      }),
    });
  }

  describe("GET /claimable-balances/:id/eligibility", () => {
    const deadline = "2024-01-01T00:00:00.000Z";
    const atDeadline = Date.parse(deadline);

    it.each([
      ["before the abs_before boundary", { abs_before: deadline }, atDeadline - 1, true],
      ["at the abs_before boundary", { abs_before: deadline }, atDeadline, false],
      ["after the abs_before boundary", { abs_before: deadline }, atDeadline + 1, false],
      ["nested AND and OR pass", {
        and: [
          { unconditional: true },
          { or: [{ abs_before: deadline }, { not: { unconditional: true } }] },
        ],
      }, atDeadline - 1, true],
      ["nested AND fails with branch details", {
        and: [
          { abs_before: deadline },
          { not: { unconditional: true } },
        ],
      }, atDeadline - 1, false],
      ["nested NOT inverts a failed deadline", {
        not: { abs_before: deadline },
      }, atDeadline, true],
    ])("%s", async (_label, predicate, at, expectedEligible) => {
      mockBalance(predicate);
      const res = await request(app)
        .get(`/claimable-balances/${balanceId}/eligibility`)
        .query({ claimant: validAccountId, at: new Date(at).toISOString() });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.eligible).toBe(expectedEligible);
      expect(res.body.data.evaluatedAt).toBe(new Date(at).toISOString());
      expect(res.body.data.actualEligibilityDependsOnLedgerCloseTime).toBe(true);
      expect(res.body.data.explanation).toContain("ledger close time");
      expect(res.body.data.branches.passed).toBe(expectedEligible);
      if (predicate.and) {
        expect(res.body.data.branches.branches).toHaveLength(2);
        if (predicate.and[1].not) {
          expect(res.body.data.branches.branches[1].passed).toBe(false);
        }
      }
    });

    it("defaults at to now and evaluates unconditional predicates", async () => {
      mockBalance({ unconditional: true });

      const beforeRequest = Date.now();
      const res = await request(app)
        .get(`/claimable-balances/${balanceId}/eligibility`)
        .query({ claimant: validAccountId });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.eligible).toBe(true);
      expect(Date.parse(res.body.data.evaluatedAt)).toBeGreaterThanOrEqual(beforeRequest);
    });

    it("returns distinct errors for missing balances, unknown claimants, and unsupported predicates", async () => {
      server.claimableBalances.mockReturnValue({
        claimableBalance: jest.fn().mockReturnThis(),
        call: jest.fn().mockRejectedValue({ response: { status: 404 } }),
      });
      const missingBalance = await request(app)
        .get(`/claimable-balances/${balanceId}/eligibility`)
        .query({ claimant: validAccountId });
      expect(missingBalance.statusCode).toBe(404);
      expect(missingBalance.body.error.type).toBe("ClaimableBalanceNotFound");

      mockBalance({ unconditional: true }, Keypair.random().publicKey());
      const unknownClaimant = await request(app)
        .get(`/claimable-balances/${balanceId}/eligibility`)
        .query({ claimant: validAccountId });
      expect(unknownClaimant.statusCode).toBe(404);
      expect(unknownClaimant.body.error.type).toBe("UnknownClaimant");

      mockBalance({ rel_before: "10" });
      const unsupportedPredicate = await request(app)
        .get(`/claimable-balances/${balanceId}/eligibility`)
        .query({ claimant: validAccountId });
      expect(unsupportedPredicate.statusCode).toBe(422);
      expect(unsupportedPredicate.body.error.type).toBe("UnsupportedPredicate");
    });
  });

  it("returns canClaimNow: true for unconditional predicate", async () => {
    server.claimableBalances.mockReturnValue({
      claimableBalance: jest.fn().mockReturnThis(),
      call: jest.fn().mockResolvedValue({
        id: balanceId,
        claimants: [
          {
            destination: accountId,
            predicate: { unconditional: true },
          },
        ],
      }),
    });

    const res = await request(app).get(`/claimable-balances/${balanceId}/evaluate/${accountId}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.canClaimNow).toBe(true);
    expect(res.body.data.reason).toContain("unconditionally");
  });

  it("returns canClaimNow: false if deadline passed (abs_before)", async () => {
    const pastDate = new Date(Date.now() - 100000).toISOString();
    server.claimableBalances.mockReturnValue({
      claimableBalance: jest.fn().mockReturnThis(),
      call: jest.fn().mockResolvedValue({
        id: balanceId,
        claimants: [
          {
            destination: accountId,
            predicate: { abs_before: pastDate },
          },
        ],
      }),
    });

    const res = await request(app).get(`/claimable-balances/${balanceId}/evaluate/${accountId}`);

    expect(res.body.data.canClaimNow).toBe(false);
    expect(res.body.data.reason).toContain("passed");
  });

  it("returns 400 if account is not a claimant", async () => {
    server.claimableBalances.mockReturnValue({
      claimableBalance: jest.fn().mockReturnThis(),
      call: jest.fn().mockResolvedValue({
        id: balanceId,
        claimants: [
          {
            destination: "OTHER_ACCOUNT",
            predicate: { unconditional: true },
          },
        ],
      }),
    });

    const res = await request(app).get(`/claimable-balances/${balanceId}/evaluate/${accountId}`);
    expect(res.statusCode).toBe(400);
    expect(res.body.error.message).toContain("not a listed claimant");
  });
});
