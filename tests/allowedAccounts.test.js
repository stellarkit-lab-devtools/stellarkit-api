const fs = require("fs");
const os = require("os");
const path = require("path");
const request = require("supertest");
const { Keypair } = require("@stellar/stellar-sdk");
const { loadAllowedAccounts, MAX_ALLOWED_ACCOUNTS } = require("../src/config/allowedAccounts");

const ALLOWED = Keypair.random().publicKey();
const BLOCKED = Keypair.random().publicKey();

let dir;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "allowlist-")); });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

function writeList(content) {
  const file = path.join(dir, "accounts.txt");
  fs.writeFileSync(file, content);
  return file;
}

describe("loadAllowedAccounts", () => {
  it.each([[{}], [{ ALLOWED_ACCOUNTS: "", ALLOWED_ACCOUNTS_FILE: " " }]])(
    "returns null when unset: %j",
    (env) => expect(loadAllowedAccounts(env)).toBeNull(),
  );

  it("parses a comma-separated list", () => {
    const list = loadAllowedAccounts({ ALLOWED_ACCOUNTS: ` ${ALLOWED} , ${BLOCKED},` });
    expect([...list]).toEqual([ALLOWED, BLOCKED]);
  });

  it("parses a file with a BOM, CRLF line endings and blank lines", () => {
    const file = writeList(`\uFEFF${ALLOWED}\r\n\r\n${BLOCKED}\r\n`);
    expect([...loadAllowedAccounts({ ALLOWED_ACCOUNTS_FILE: file })]).toEqual([ALLOWED, BLOCKED]);
  });

  it("names the position of an invalid entry", () => {
    expect(() => loadAllowedAccounts({ ALLOWED_ACCOUNTS: `${ALLOWED},GBAD` }))
      .toThrow("ALLOWED_ACCOUNTS has an invalid entry at position 2");
    expect(() => loadAllowedAccounts({ ALLOWED_ACCOUNTS_FILE: writeList(`${ALLOWED}\n\nGBAD\n`) }))
      .toThrow("ALLOWED_ACCOUNTS_FILE has an invalid entry at line 3");
  });

  it("never prints a secret seed pasted by mistake", () => {
    const secret = Keypair.random().secret();
    let message = "";
    try { loadAllowedAccounts({ ALLOWED_ACCOUNTS: secret }); } catch (err) { message = err.message; }
    expect(message).toContain("invalid entry");
    expect(message).not.toContain(secret);
  });

  it("rejects an empty list, a missing file and both variables together", () => {
    expect(() => loadAllowedAccounts({ ALLOWED_ACCOUNTS: "," })).toThrow("no account addresses");
    expect(() => loadAllowedAccounts({ ALLOWED_ACCOUNTS_FILE: path.join(dir, "nope") })).toThrow("ENOENT");
    expect(() => loadAllowedAccounts({ ALLOWED_ACCOUNTS: ALLOWED, ALLOWED_ACCOUNTS_FILE: "x" }))
      .toThrow("not both");
  });

  it("enforces the entry limit", () => {
    const lines = (count) => writeList(`${ALLOWED}\n`.repeat(count));
    expect(() => loadAllowedAccounts({ ALLOWED_ACCOUNTS_FILE: lines(MAX_ALLOWED_ACCOUNTS) })).not.toThrow();
    expect(() => loadAllowedAccounts({ ALLOWED_ACCOUNTS_FILE: lines(MAX_ALLOWED_ACCOUNTS + 1) }))
      .toThrow("the maximum is 10000");
  });
});

// Each test loads a fresh copy of the whole app.
jest.setTimeout(60000);

describe("account routes", () => {
  function loadApp(env) {
    const saved = { ...process.env };
    Object.assign(process.env, env);
    let app;
    let server;
    try {
      jest.isolateModules(() => {
        ({ server } = require("../src/config/stellar"));
        server.loadAccount = jest.fn(async (id) => ({ id, sequence: "1", balances: [], signers: [] }));
        app = require("../src/index");
      });
    } finally {
      process.env = saved;
    }
    return { app, server };
  }

  it("serves allowed accounts and blocks others before any upstream call", async () => {
    const { app, server } = loadApp({ ALLOWED_ACCOUNTS: ALLOWED });

    expect((await request(app).get(`/account/${ALLOWED}/balances`)).status).toBe(200);
    expect(server.loadAccount).toHaveBeenCalledTimes(1);

    for (const suffix of ["", "/balances", "/counterparties", "/recurring-payments"]) {
      const res = await request(app).get(`/account/${BLOCKED}${suffix}`);
      expect([res.status, res.body.error.type]).toEqual([403, "AccountNotAllowed"]);
    }
    expect(server.loadAccount).toHaveBeenCalledTimes(1);

    const invalid = await request(app).get("/account/GINVALID/balances");
    expect([invalid.status, invalid.body.error.type]).toEqual([400, "InvalidAccountId"]);
  });

  it("supports the file variant", async () => {
    const { app } = loadApp({ ALLOWED_ACCOUNTS_FILE: writeList(`${ALLOWED}\n`) });
    expect((await request(app).get(`/account/${ALLOWED}/balances`)).status).toBe(200);
    expect((await request(app).get(`/account/${BLOCKED}/balances`)).status).toBe(403);
  });

  it("serves every account when unset", async () => {
    const { app } = loadApp({});
    expect((await request(app).get(`/account/${BLOCKED}/balances`)).status).toBe(200);
  });

  it("fails at startup on an invalid entry", () => {
    expect(() => loadApp({ ALLOWED_ACCOUNTS: "GBAD" })).toThrow("invalid entry at position 1");
  });
});
