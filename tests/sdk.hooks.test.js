"use strict";

// Transpile the TypeScript SDK sources directly (same loader pattern as
// tests/sdk.fetch.test.js) so Jest can exercise the real client, including
// its imports of ./http and ./watch.
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

function loadTypeScript(filePath) {
  const filename = path.resolve(__dirname, filePath);
  const cached = loadTypeScript.cache.get(filename);
  if (cached) return cached.exports;

  const loadedModule = { exports: {} };
  loadTypeScript.cache.set(filename, loadedModule);
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const localRequire = (request) => {
    if (request.startsWith(".")) {
      const target = path.resolve(path.dirname(filename), request);
      if (fs.existsSync(`${target}.ts`)) return loadTypeScript(`${target}.ts`);
    }
    return require(request);
  };
  new Function("require", "module", "exports", compiled)(
    localRequire,
    loadedModule,
    loadedModule.exports,
  );
  return loadedModule.exports;
}
loadTypeScript.cache = new Map();

const StellarKitClient = loadTypeScript("../sdk/stellarkit-client.ts");

/** Fresh fetch mock per test; every client in this suite is constructed with it. */
function createMockFetchImplementation() {
  return jest.fn();
}

function mockResponse(fetchMock, status, body) {
  fetchMock.mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    json: async () => body,
  });
}

describe("StellarKitClient hooks", () => {
  const BASE_URL = "http://localhost:3000";
  let fetchMock;

  beforeEach(() => {
    fetchMock = createMockFetchImplementation();
  });

  it("runs onRequest then onResponse in registration order", async () => {
    const calls = [];
    const client = new StellarKitClient({
      baseUrl: BASE_URL,
      fetch: fetchMock,
      hooks: {
        onRequest: [
          () => calls.push("request-1"),
          () => calls.push("request-2"),
        ],
        onResponse: [
          () => calls.push("response-1"),
          () => calls.push("response-2"),
        ],
      },
    });
    mockResponse(fetchMock, 200, { success: true, data: { status: "ok" } });
    expect(await client.getHealth()).toEqual({ status: "ok" });
    expect(calls).toEqual(["request-1", "request-2", "response-1", "response-2"]);
  });

  it("onRequest can mutate headers (trace header)", async () => {
    const client = new StellarKitClient({
      baseUrl: BASE_URL,
      fetch: fetchMock,
      hooks: { onRequest: ({ headers }) => { headers["x-trace-id"] = "trace-123"; } },
    });
    mockResponse(fetchMock, 200, { success: true, data: {} });
    await client.getHealth();
    const headers = fetchMock.mock.calls[0][1].headers;
    expect(headers["x-trace-id"]).toBe("trace-123");
  });

  it("onResponse receives url, method, status and durationMs", async () => {
    let info;
    const client = new StellarKitClient({
      baseUrl: BASE_URL,
      fetch: fetchMock,
      hooks: { onResponse: (value) => { info = value; } },
    });
    mockResponse(fetchMock, 200, { success: true, data: {} });
    await client.getAccount("GABC");
    expect(info.url).toContain("/account/GABC");
    expect(info.method).toBe("GET");
    expect(info.status).toBe(200);
    expect(typeof info.durationMs).toBe("number");
    expect(Number.isFinite(info.durationMs)).toBe(true);
  });

  it("a throwing hook never fails the call and is reported to onHookError", async () => {
    const onHookError = jest.fn();
    const onResponse = jest.fn();
    const client = new StellarKitClient({
      baseUrl: BASE_URL,
      fetch: fetchMock,
      hooks: {
        onRequest: [() => { throw new Error("boom"); }, () => onResponse()],
      },
      onHookError,
    });
    mockResponse(fetchMock, 200, { success: true, data: { ok: true } });
    await expect(client.getHealth()).resolves.toEqual({ ok: true });
    expect(onHookError).toHaveBeenCalledWith(expect.any(Error), "onRequest");
    expect(onResponse).toHaveBeenCalledTimes(1);
  });

  it("onError receives the typed StellarKitError", async () => {
    let received;
    const client = new StellarKitClient({
      baseUrl: BASE_URL,
      fetch: fetchMock,
      hooks: { onError: (error) => { received = error; } },
    });
    mockResponse(fetchMock, 404, { success: false, error: { message: "Account not found", type: "NotFound" } });
    await expect(client.getAccount("GABC")).rejects.toThrow("Account not found");
    expect(received.name).toBe("StellarKitError");
    expect(received.status).toBe(404);
    expect(received.type).toBe("NotFound");
  });
});
