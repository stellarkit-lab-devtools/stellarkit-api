/**
 * Every /account/:id/* route must answer 404 AccountNotFound for a valid
 * address with no account, and 400 for a malformed address.
 *
 * The table is read from the routers, so new routes are covered automatically.
 */
process.env.RATE_LIMIT_MAX = "100000";
process.env.MIN_RESPONSE_TIME_MS = "0";

const mockServer = {};
jest.mock("../src/config/stellar", () => ({
  ...jest.requireActual("../src/config/stellar"),
  server: mockServer,
  fetchAccountCreation: jest.fn(),
}));

const request = require("supertest");
const { Keypair } = require("@stellar/stellar-sdk");
const app = require("../src/index");
const { fetchAccountCreation } = require("../src/config/stellar");
const { requireAccount } = require("../src/utils/accountLoader");

const ID = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const HORIZON_404 = { response: { status: 404, data: { title: "Resource Missing", status: 404 } } };

const BODIES = {
  "/:id/multisig-plan": { availableSigners: [OTHER] },
  "/:id/authorization-check": { signers: [OTHER], operations: [{ type: "payment" }] },
};
const QUERIES = { "/:id/historical-balances": "?asset=XLM" };

const routes = [
  require("../src/routes/account"),
  require("../src/routes/recurringPayments"),
  require("../src/routes/account.counterparties"),
].flatMap((router) =>
  router.stack
    .filter((layer) => layer.route && layer.route.path.startsWith("/:id"))
    .flatMap(({ route }) => Object.keys(route.methods).map((method) => [method, route.path])),
);
const uniqueRoutes = [...new Map(routes.map((r) => [r.join(" "), r])).values()];

/** Horizon call builder: every method chains, call() settles with `outcome`. */
function builder(outcome) {
  const proxy = new Proxy({}, {
    get: (_target, name) => (name === "call" ? outcome : () => proxy),
  });
  return proxy;
}
const emptyPage = () => builder(async () => ({ records: [] }));

function send(method, path, id) {
  const url = `/account${path
    .replace(":id", id)
    .replace(":assetCode", "USDC")
    .replace(":assetIssuer", OTHER)}${QUERIES[path] || ""}`;
  const req = request(app)[method](url);
  return method === "post" ? req.send(BODIES[path] || {}) : req;
}

beforeEach(() => {
  for (const name of [
    "operations", "payments", "transactions", "effects", "trades", "offers",
    "claimableBalances", "liquidityPools", "ledgers", "orderbook", "feeStats",
  ]) {
    mockServer[name] = jest.fn(emptyPage);
  }
  mockServer.accounts = jest.fn(() => builder(async () => { throw HORIZON_404; }));
  mockServer.loadAccount = jest.fn(async () => { throw HORIZON_404; });
  fetchAccountCreation.mockImplementation(async () => {
    throw Object.assign(new Error("Account has no transaction history."), { status: 404 });
  });
});

it("finds the account routes", () => {
  expect(uniqueRoutes.length).toBeGreaterThan(60);
});

describe.each(uniqueRoutes)("%s /account%s", (method, path) => {
  it("returns 404 AccountNotFound when the account does not exist", async () => {
    const res = await send(method, path, ID);
    expect([res.status, res.body.error?.type]).toEqual([404, "AccountNotFound"]);
    expect(res.body.success).toBe(false);
    expect(mockServer.loadAccount.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("returns 400 without an upstream call for an invalid address", async () => {
    const res = await send(method, path, "GINVALID");
    expect(res.status).toBe(400);
    for (const mock of Object.values(mockServer)) expect(mock).not.toHaveBeenCalled();
  });
});

describe("existing accounts", () => {
  it("still returns an empty list when the account exists", async () => {
    mockServer.loadAccount.mockImplementation(async () => ({ id: ID }));
    const res = await send("get", "/:id/payments", ID);
    expect(res.status).toBe(200);
    expect(res.body.data.payments).toEqual([]);
    expect(mockServer.loadAccount).toHaveBeenCalledTimes(1);
  });

  it("makes no extra call when history already proves the account exists", async () => {
    mockServer.operations.mockImplementation(() =>
      builder(async () => ({ records: [{ id: "1", type: "bump_sequence", paging_token: "1" }] })));
    const res = await send("get", "/:id/operation-breakdown", ID);
    expect(res.status).toBe(200);
    expect(mockServer.loadAccount).not.toHaveBeenCalled();
  });

  it("does not report an upstream failure as a missing account", async () => {
    mockServer.loadAccount.mockImplementation(async () => {
      throw { response: { status: 503, data: { title: "Unavailable", status: 503 } } };
    });
    const res = await send("get", "/:id/payments", ID);
    expect(res.status).toBe(503);
  });
});

describe("requireAccount", () => {
  it("reuses an account the route already loaded", async () => {
    const account = { id: ID };
    await expect(requireAccount(ID, { account })).resolves.toBe(account);
    expect(mockServer.loadAccount).not.toHaveBeenCalled();
  });
});
