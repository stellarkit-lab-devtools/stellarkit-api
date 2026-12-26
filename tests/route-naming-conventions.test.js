"use strict";

/**
 * Guard test for the route naming conventions documented in CONTRIBUTING.md.
 *
 * Walks the full Express router stack (including nested routers) and checks:
 *   - static path segments are lowercase kebab-case
 *   - no trailing slashes
 *   - no duplicate method + path registrations
 *   - parameter names belong to the documented set for their route group
 *
 * Each current violation is recorded in an allow-list with a comment explaining
 * why it exists. The assertions compare the observed violation sets to the
 * allow-lists exactly, so this test passes today and the lists can only shrink.
 */

const app = require("../src/index");

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const UNIVERSAL_PARAMS = new Set(["id", "hash", "code", "issuer", "sequence", "poolId"]);
const GROUP_PARAMS = {
  "/dex": [
    "assetCode", "assetIssuer", "sellAsset", "buyAsset", "baseAsset",
    "counterAsset", "destAsset", "sourceAsset", "offerId", "shares",
  ],
  "/account": ["accountId", "assetCode", "assetIssuer"],
  "/claimable-balances": ["accountId", "address"],
  "/utils": ["accountId"],
  "/stellar-toml": ["domain"],
  "/webhooks": ["webhookId"],
};

// Each entry maps "METHOD /full/path" to the reason it is tolerated.
const STATIC_SEGMENT_VIOLATIONS = new Map([
  ["GET /.well-known/security.txt", "RFC 8615 well-known security.txt location uses dots by specification."],
]);

const TRAILING_SLASH_VIOLATIONS = new Map([]);

const DUPLICATE_VIOLATIONS = new Map([
  ["GET /metrics", "metricsRouter is mounted twice in src/index.js."],
  ["GET /network-status", "networkStatusRouter is mounted twice in src/index.js."],
  ["GET /network-status/:sequence", "networkStatusRouter is mounted twice in src/index.js."],
  ["GET /network-status/ledger-timing", "networkStatusRouter is mounted twice in src/index.js."],
  ["GET /network/ledger-timing", "networkStatusRouter and networkRouter both register this path."],
  ["GET /fee-estimate", "feeEstimateRouter is mounted twice in src/index.js."],
  ["GET /fee-estimate/surge-status", "feeEstimateRouter is mounted twice in src/index.js."],
  ["GET /fee-estimate/trends", "feeEstimateRouter is mounted twice in src/index.js."],
  ["POST /fee-estimate/batch", "feeEstimateRouter is mounted twice in src/index.js."],
  ["GET /account/:id/signing-keys", "Duplicate handler in src/routes/account.js."],
  ["GET /account/:id/portfolio", "Duplicate handler in src/routes/account.js."],
  ["GET /account/:id/asset-diversity", "Duplicate handler in src/routes/account.js."],
  ["GET /account/:id/sponsorships", "Duplicate handler in src/routes/account.js."],
  ["GET /account/:id/largest-transactions", "Duplicate handler in src/routes/account.js."],
  ["GET /account/:id/balance-velocity", "Duplicate handler in src/routes/account.js."],
  ["POST /account/:id/multisig-plan", "Duplicate handler in src/routes/account.js."],
  ["GET /account/:id/fee-spending", "Duplicate handler in src/routes/account.js."],
  ["GET /soroban/transactions/:hash", "Duplicate handler in src/routes/soroban.js."],
]);

const PARAM_VIOLATIONS = new Map([]);

function mountPrefix(regexpSource) {
  const marker = "\\/?(?=\\/|$)";
  const idx = regexpSource.indexOf(marker);
  const head = idx >= 0 ? regexpSource.slice(2, idx) : "";
  return head.replace(/\\\//g, "/");
}

function collectRoutes(stack, prefix, routes) {
  for (const layer of stack) {
    if (layer.route) {
      const methods = Object.keys(layer.route.methods)
        .map((method) => method.toUpperCase())
        .sort();
      const path = prefix === ""
        ? layer.route.path
        : prefix + (layer.route.path === "/" ? "" : layer.route.path);
      routes.push({ id: `${methods.join(",")} ${path}`, path });
    } else if (layer.handle && layer.handle.stack) {
      collectRoutes(layer.handle.stack, prefix + mountPrefix(layer.regexp.source), routes);
    }
  }
  return routes;
}

function allowedParamsFor(group) {
  return new Set([...UNIVERSAL_PARAMS, ...(GROUP_PARAMS[group] || [])]);
}

describe("route naming conventions", () => {
  const routes = collectRoutes(app._router.stack, "", []);

  it("discovers routes from the router stack", () => {
    expect(routes.length).toBeGreaterThan(100);
  });

  it("uses lowercase kebab-case static segments (except documented allow-list)", () => {
    const violations = new Map(
      routes
        .filter(({ path }) =>
          path.split("/").filter(Boolean).some((segment) =>
            !segment.startsWith(":") && !KEBAB_CASE.test(segment)))
        .map(({ id }) => [id, "Non-lowercase-kebab-case static segment"]),
    );
    expect([...violations.keys()].sort()).toEqual([...STATIC_SEGMENT_VIOLATIONS.keys()].sort());
  });

  it("has no trailing slashes (except documented allow-list)", () => {
    const violations = new Map(
      routes
        .filter(({ path }) => path !== "/" && path.endsWith("/"))
        .map(({ id }) => [id, "Trailing slash"]),
    );
    expect([...violations.keys()].sort()).toEqual([...TRAILING_SLASH_VIOLATIONS.keys()].sort());
  });

  it("has no duplicate method and path registrations (except documented allow-list)", () => {
    const counts = new Map();
    for (const { id } of routes) counts.set(id, (counts.get(id) || 0) + 1);
    const violations = new Map(
      [...counts].filter(([, count]) => count > 1).map(([id]) => [id, "Duplicate registration"]),
    );
    expect([...violations.keys()].sort()).toEqual([...DUPLICATE_VIOLATIONS.keys()].sort());
  });

  it("uses documented parameter names per route group (except documented allow-list)", () => {
    const violations = new Map();
    for (const { id, path } of routes) {
      const group = "/" + path.split("/").filter(Boolean)[0];
      const allowed = allowedParamsFor(group);
      for (const segment of path.split("/")) {
        if (!segment.startsWith(":")) continue;
        const name = segment.slice(1);
        if (!allowed.has(name)) violations.set(id, `Undocumented parameter :${name}`);
      }
    }
    expect([...violations.keys()].sort()).toEqual([...PARAM_VIOLATIONS.keys()].sort());
  });
});
