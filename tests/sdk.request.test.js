"use strict";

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

const { StellarKit, StellarKitError } = loadTypeScript("../sdk/stellarkit-client.ts");
const { StellarKitNetworkError } = loadTypeScript("../sdk/http.ts");

function makeOkFetch(payload) {
  return jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => payload,
  });
}

function makeClient(fetch) {
  return new StellarKit({ baseUrl: "https://api.example.com", fetch });
}

describe("client.request / requestWithMeta", () => {
  it("success — returns the unwrapped data field", async () => {
    const fetch = makeOkFetch({ success: true, data: { fee: 100 } });
    const client = makeClient(fetch);

    const result = await client.request("GET", "/fee-estimate");

    expect(result).toEqual({ fee: 100 });
    expect(fetch).toHaveBeenCalledWith(
      "https://api.example.com/fee-estimate",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("meta — requestWithMeta returns { data, meta } with all envelope fields", async () => {
    const fetch = makeOkFetch({
      success: true,
      data: { fee: 100 },
      rateLimit: { remaining: 50 },
    });
    const client = makeClient(fetch);

    const result = await client.requestWithMeta("GET", "/fee-estimate");

    expect(result.data).toEqual({ fee: 100 });
    expect(result.meta).toMatchObject({ success: true, rateLimit: { remaining: 50 } });
    expect(result.meta).not.toHaveProperty("data");
  });

  it("absolute URL rejection — throws StellarKitError with type ConfigurationError", async () => {
    const fetch = jest.fn();
    const client = makeClient(fetch);

    await expect(client.request("GET", "https://evil.com/steal-key")).rejects.toMatchObject({
      name: "StellarKitError",
      type: "ConfigurationError",
      status: 400,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("absolute URL rejection also works for requestWithMeta", async () => {
    const fetch = jest.fn();
    const client = makeClient(fetch);

    await expect(
      client.requestWithMeta("GET", "http://other.host/api"),
    ).rejects.toMatchObject({ type: "ConfigurationError", status: 400 });
  });

  it("path without leading slash is rejected", async () => {
    const client = makeClient(jest.fn());
    await expect(client.request("GET", "fee-estimate")).rejects.toMatchObject({
      type: "ConfigurationError",
      status: 400,
    });
  });

  it("query encoding — special characters are percent-encoded", async () => {
    const fetch = makeOkFetch({ success: true, data: {} });
    const client = makeClient(fetch);

    await client.request("GET", "/search", { query: { q: "hello world&foo=bar" } });

    const calledUrl = fetch.mock.calls[0][0];
    // The raw space and & must not appear literally in the query string
    const qs = calledUrl.split("?")[1] || "";
    expect(qs).not.toMatch(/ /);       // no raw space
    expect(qs).not.toMatch(/[^%]&/);  // no unencoded ampersand (& as separator is fine but our value & must be encoded)
    // URLSearchParams encodes space as + or %20, & as %26
    expect(qs).toMatch(/q=/);
    expect(calledUrl).toContain("q=");
  });

  it("error mapping — maps non-2xx to StellarKitError with status and type", async () => {
    const fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      statusText: "Not Found",
      json: async () => ({
        error: { type: "AccountNotFound", message: "not found" },
      }),
    });
    const client = makeClient(fetch);

    await expect(client.request("GET", "/account/GABC")).rejects.toMatchObject({
      name: "StellarKitError",
      status: 404,
      type: "AccountNotFound",
      message: "not found",
    });
  });

  it("abort — forwarded AbortSignal causes StellarKitNetworkError", async () => {
    const controller = new AbortController();

    const fetch = jest.fn().mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        if (init && init.signal) {
          init.signal.addEventListener("abort", () => {
            const err = new Error("The operation was aborted");
            err.name = "AbortError";
            reject(err);
          });
        }
        // Abort immediately after registering the listener
        controller.abort();
      });
    });

    const client = makeClient(fetch);

    await expect(
      client.request("GET", "/health", { signal: controller.signal }),
    ).rejects.toBeInstanceOf(StellarKitNetworkError);
  });

  it("custom headers are merged on top of defaults", async () => {
    const fetch = makeOkFetch({ success: true, data: {} });
    const client = makeClient(fetch);

    await client.request("GET", "/health", {
      headers: { "X-Custom-Header": "value123" },
    });

    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "X-Custom-Header": "value123",
        }),
      }),
    );
  });
});
