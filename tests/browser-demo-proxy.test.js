const http = require("http");
const request = require("supertest");
const { createProxy, isAllowedPath } = require("../examples/browser-demo/proxy");

describe("examples/browser-demo proxy", () => {
  let upstream;
  let upstreamUrl;
  let lastUpstreamRequest;

  beforeAll(async () => {
    upstream = http.createServer((req, res) => {
      lastUpstreamRequest = { method: req.method, url: req.url, headers: req.headers };
      res.setHeader("Set-Cookie", "session=upstream; HttpOnly");
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ success: true, data: { path: req.url } }));
    });
    await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;
  });

  afterAll(() => new Promise((resolve) => upstream.close(resolve)));

  beforeEach(() => {
    lastUpstreamRequest = undefined;
  });

  const proxy = (opts = {}) => createProxy({ upstream: upstreamUrl, apiKey: "server-secret", ...opts });
  const ACCOUNT = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

  test("forwards allow-listed GET requests with path and query intact", async () => {
    const res = await request(proxy()).get(`/account/${ACCOUNT}/payments?limit=10`);
    expect(res.status).toBe(200);
    expect(res.body.data.path).toBe(`/account/${ACCOUNT}/payments?limit=10`);
    expect(lastUpstreamRequest.method).toBe("GET");
  });

  test("forwards the payment stream prefix", async () => {
    const res = await request(proxy()).get(`/stream/payments/${ACCOUNT}`);
    expect(res.status).toBe(200);
    expect(lastUpstreamRequest.url).toBe(`/stream/payments/${ACCOUNT}`);
  });

  test.each(["post", "put", "patch", "delete"])("rejects %s with 405 and does not call upstream", async (method) => {
    const res = await request(proxy())[method](`/account/${ACCOUNT}`);
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("GET");
    expect(lastUpstreamRequest).toBeUndefined();
  });

  test.each([
    "/webhooks",
    "/utils/friendbot/" + ACCOUNT,
    "/accounts/batch",
    "/account/../webhooks",
    "/account/%2e%2e/webhooks",
    "/accountX/" + ACCOUNT,
  ])("rejects unlisted path %s with 403", async (path) => {
    const res = await request(proxy()).get(path);
    expect(res.status).toBe(403);
    expect(lastUpstreamRequest).toBeUndefined();
  });

  test("strips cookies in both directions", async () => {
    const res = await request(proxy())
      .get(`/account/${ACCOUNT}/balances`)
      .set("Cookie", "session=browser-secret")
      .set("Authorization", "Bearer browser-token");
    expect(res.status).toBe(200);
    expect(lastUpstreamRequest.headers.cookie).toBeUndefined();
    expect(lastUpstreamRequest.headers.authorization).toBeUndefined();
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  test("adds X-API-Key from server config and ignores a client-supplied key", async () => {
    await request(proxy()).get(`/account/${ACCOUNT}`).set("X-API-Key", "client-forged");
    expect(lastUpstreamRequest.headers["x-api-key"]).toBe("server-secret");
  });

  test("sends no X-API-Key when none is configured", async () => {
    await request(proxy({ apiKey: "" })).get(`/account/${ACCOUNT}`);
    expect(lastUpstreamRequest.headers["x-api-key"]).toBeUndefined();
  });

  test("isAllowedPath respects custom prefixes", () => {
    expect(isAllowedPath("/foo/bar", ["/foo/"])).toBe(true);
    expect(isAllowedPath("/account/x", ["/foo/"])).toBe(false);
    expect(isAllowedPath("account/x", ["/account/"])).toBe(false);
  });
});
