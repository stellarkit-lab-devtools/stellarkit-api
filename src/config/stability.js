/**
 * Route Stability Registry
 *
 * Maps URL patterns to one of three stability levels so consumers know
 * which parts of the API are settled and which may still evolve:
 *
 *   stable       — The route and its response shape are locked.  Breaking
 *                  changes will not be made without a major version bump.
 *                  This is the default for any route not listed here.
 *
 *   beta         — The route is functional and production-ready, but
 *                  additive changes (new fields, new query params) may
 *                  still appear.  Removal or renaming requires a
 *                  deprecation notice first.
 *
 *   experimental — The route exists but its shape, URL, or semantics may
 *                  change or be removed with reasonable notice.  Do not
 *                  build critical flows on top of these routes yet.
 *
 * HOW PATTERNS WORK
 * ─────────────────
 * Patterns are Express-style paths.  Named path segments (:id, :code, etc.)
 * are treated as wildcards.  The match is done by getStability() which
 * converts each pattern into a regex once at module load time.
 *
 * Example:  "/account/:id/balance-velocity" matches any URL whose segments
 * follow that shape, e.g. "/account/GABC.../balance-velocity".
 *
 * HOW THE NEWEST 20 ROUTES WERE CLASSIFIED
 * ─────────────────────────────────────────
 * The newest 20 routes were identified from `git log --diff-filter=A` on
 * src/routes/*.js, ordered by commit date (newest first):
 *
 *   1.  recurringPayments   — routes in src/routes/recurringPayments.js
 *   2.  events              — src/routes/events.js
 *   3.  endpoints           — src/routes/endpoints.js
 *   4.  securityTxt         — src/routes/securityTxt.js  (non-API, omitted)
 *   5.  accountsBulk        — src/routes/accountsBulk.js
 *   6.  webhooks            — src/routes/webhooks.js
 *   7.  accounts (batch)    — src/routes/accounts.js (POST /accounts/*)
 *   8.  metrics             — src/routes/metrics.js
 *   9.  assetsOverview       — src/routes/assetsOverview.js
 *  10.  soroban             — src/routes/soroban.js
 *  11.  transaction.effects — src/routes/transaction.effects.js
 *  12.  network             — src/routes/network.js
 *  13.  cacheStats          — src/routes/cacheStats.js
 *  14.  account.counterparties — src/routes/account.counterparties.js
 *  15.  stellarToml         — src/routes/stellarToml.js
 *  16.  claimableBalances   — src/routes/claimableBalances.js
 *  17.  liquidityPool       — src/routes/liquidityPool.js
 *  18.  dex                 — src/routes/dex.js
 *  19.  utils               — src/routes/utils.js
 *  20.  stream              — src/routes/stream.js
 *
 * Routes added in the initial release (account, asset, feeEstimate,
 * networkStatus, transactions) have been in production the longest and
 * are classified as stable.
 *
 * Routes from the two most recent commits (recurringPayments, events,
 * endpoints) are labelled experimental: they arrived very recently and
 * have had limited production exposure.  Everything else in the top 20
 * is labelled beta: the shape is settled enough for production use but
 * additive changes are still expected.
 */

"use strict";

/** @typedef {"stable" | "beta" | "experimental"} StabilityLevel */

/**
 * @type {Array<{ pattern: string, level: StabilityLevel, _regex?: RegExp }>}
 *
 * Order matters: the first matching entry wins.  Put more-specific patterns
 * before catch-alls.
 */
const REGISTRY = [
  // ── Experimental (newest, least-settled routes) ──────────────────────────

  // Recurring payments — added in the most recent commit; shape not locked
  { pattern: "/account/:id/recurring-payments",         level: "experimental" },
  { pattern: "/account/:id/recurring-payments/:paymentId", level: "experimental" },

  // Server-sent events endpoint list / events bus
  { pattern: "/events",                                  level: "experimental" },
  { pattern: "/events/:id",                              level: "experimental" },

  // Auto-generated endpoint manifest
  { pattern: "/endpoints",                               level: "experimental" },

  // Stream token issuance (new auth feature)
  { pattern: "/auth/stream-token",                       level: "experimental" },

  // ── Beta (production-ready but additive changes expected) ────────────────

  // Accounts bulk / batch endpoints
  { pattern: "/accounts/multisig-info",                  level: "beta" },
  { pattern: "/accounts/transaction-counts",             level: "beta" },
  { pattern: "/accounts/trust-status",                   level: "beta" },
  { pattern: "/accounts/bulk-balances",                  level: "beta" },

  // Webhooks
  { pattern: "/webhooks",                                level: "beta" },
  { pattern: "/webhooks/:webhookId",                     level: "beta" },

  // Metrics
  { pattern: "/metrics",                                 level: "beta" },

  // Assets overview
  { pattern: "/assets-overview",                         level: "beta" },

  // Soroban
  { pattern: "/soroban/contract/:id",                    level: "beta" },
  { pattern: "/soroban/contract/:id/storage",            level: "beta" },
  { pattern: "/soroban/contract/:id/functions",          level: "beta" },
  { pattern: "/soroban/contract/:id/invoke-simulation",  level: "beta" },
  { pattern: "/soroban/contract/:id/token-info",         level: "beta" },

  // Transaction effects
  { pattern: "/transaction/:hash/effects",               level: "beta" },

  // Network sub-routes
  { pattern: "/network/validators",                      level: "beta" },
  { pattern: "/network/fee-percentiles",                 level: "beta" },
  { pattern: "/network/ledger-timing",                   level: "beta" },
  { pattern: "/network/soroban-stats",                   level: "beta" },

  // Cache stats
  { pattern: "/cache/stats",                             level: "beta" },

  // Counterparties
  { pattern: "/account/:id/counterparties",              level: "beta" },
  { pattern: "/account/:id/counterparty-summary",        level: "beta" },
  { pattern: "/account/:id/payment-counterparty-risk",   level: "beta" },

  // Stellar TOML proxy
  { pattern: "/stellar-toml/:domain",                    level: "beta" },

  // Claimable balances
  { pattern: "/claimable-balances/:id",                  level: "beta" },
  { pattern: "/claimable-balances/:id/evaluate/:accountId", level: "beta" },

  // Liquidity pools
  { pattern: "/liquidity-pools",                         level: "beta" },
  { pattern: "/liquidity-pools/:id",                     level: "beta" },
  { pattern: "/liquidity-pools/:id/trades",              level: "beta" },
  { pattern: "/liquidity-pools/:id/activity",            level: "beta" },
  { pattern: "/liquidity-pools/:id/profitability",       level: "beta" },
  { pattern: "/liquidity-pools/:id/reserve-ratio",       level: "beta" },

  // DEX
  { pattern: "/dex/price/:sellAsset/:buyAsset",          level: "beta" },
  { pattern: "/dex/spread/:sellAsset/:buyAsset",         level: "beta" },
  { pattern: "/dex/imbalance/:sellAsset/:buyAsset",      level: "beta" },
  { pattern: "/dex/arbitrage/:code/:issuer",             level: "beta" },

  // Utils
  { pattern: "/utils/friendbot/:accountId",              level: "beta" },
  { pattern: "/utils/convert",                           level: "beta" },
  { pattern: "/utils/validate-account",                  level: "beta" },

  // Streams (SSE + WS) — functional but cursor semantics may still refine
  { pattern: "/stream/transactions/:id",                 level: "beta" },
  { pattern: "/stream/payments/:id",                     level: "beta" },
  { pattern: "/stream/ledgers",                          level: "beta" },

  // Newer account sub-routes
  { pattern: "/account/:id/balance-velocity",            level: "beta" },
  { pattern: "/account/:id/activity-heatmap",            level: "beta" },
  { pattern: "/account/:id/smart-contract-interactions", level: "beta" },
  { pattern: "/account/:id/self-payment-detection",      level: "beta" },
  { pattern: "/account/:id/operation-type-breakdown",    level: "beta" },
  { pattern: "/account/:id/data-entry-history",          level: "beta" },
  { pattern: "/account/:id/largest-transactions",        level: "beta" },
  { pattern: "/account/:id/fee-spending",                level: "beta" },
  { pattern: "/account/:id/offers-summary",              level: "beta" },
  { pattern: "/account/:id/counterparty-summary",        level: "beta" },
  { pattern: "/account/:id/asset-sent-summary",          level: "beta" },
  { pattern: "/account/:id/asset-received-summary",      level: "beta" },
  { pattern: "/account/:id/watchlist-status",            level: "beta" },
  { pattern: "/account/:id/funding-history",             level: "beta" },
  { pattern: "/account/:id/can-trust/:assetCode/:assetIssuer", level: "beta" },
  { pattern: "/account/:id/transaction-velocity",        level: "beta" },
  { pattern: "/account/:id/compliance-check",            level: "beta" },
  { pattern: "/account/:id/stale-offers",                level: "beta" },
  { pattern: "/account/:id/pool-positions",              level: "beta" },
  { pattern: "/account/:id/liquidity-contribution",      level: "beta" },
  { pattern: "/account/:id/historical-balances",         level: "beta" },
  { pattern: "/account/:id/pending-effects",             level: "beta" },
  { pattern: "/account/:id/signer-changes",              level: "beta" },
  { pattern: "/account/:id/risk-score",                  level: "beta" },
  { pattern: "/account/:id/asset-exposure",              level: "beta" },
  { pattern: "/account/:id/asset-diversity",             level: "beta" },
  { pattern: "/account/:id/transaction-stats",           level: "beta" },
  { pattern: "/account/:id/balance-velocity",            level: "beta" },

  // Asset sub-routes beyond basic metadata
  { pattern: "/asset/:code/:issuer/holders",             level: "beta" },
  { pattern: "/asset/:code/:issuer/distribution",        level: "beta" },
  { pattern: "/asset/:code/:issuer/liquidity-pools",     level: "beta" },
  { pattern: "/asset/:code/:issuer/supply",              level: "beta" },
  { pattern: "/asset/:code/:issuer/toml",                level: "beta" },
  { pattern: "/asset/:code/:issuer/price",               level: "beta" },
  { pattern: "/asset/:code/:issuer/holder-growth",       level: "beta" },
  { pattern: "/asset/:code/:issuer/issuance-history",    level: "beta" },
  { pattern: "/asset/:code/:issuer/trading-volume",      level: "beta" },
  { pattern: "/asset/:code/:issuer/top-traders",         level: "beta" },
  { pattern: "/asset/:code/:issuer/burn-history",        level: "beta" },
  { pattern: "/asset/:code/:issuer/price-history",       level: "beta" },
  { pattern: "/asset/:code/:issuer/verify",              level: "beta" },
  { pattern: "/asset/search",                            level: "beta" },

  // Fee estimate sub-routes
  { pattern: "/fee-estimate/surge-status",               level: "beta" },
  { pattern: "/fee-estimate/trends",                     level: "beta" },
  { pattern: "/fee-estimate/batch",                      level: "beta" },
];

// ── Pattern → regex compiler ─────────────────────────────────────────────────

/**
 * Convert an Express-style path pattern into a regex.
 * Named segments (:param) become [^/]+ wildcards.
 * The match is anchored at start and end.
 *
 * @param {string} pattern
 * @returns {RegExp}
 */
function patternToRegex(pattern) {
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&") // escape regex special chars
    .replace(/:[\w]+/g, "[^/]+");           // :param → one-segment wildcard
  return new RegExp(`^${escaped}(?:/|$)`, "i");
}

// Pre-compile all regexes once at module load
for (const entry of REGISTRY) {
  entry._regex = patternToRegex(entry.pattern);
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Look up the stability level for a request path.
 *
 * The path is matched against REGISTRY entries in order; the first match
 * wins.  Paths that match no entry default to "stable".
 *
 * Query strings and trailing slashes are stripped before matching.
 *
 * @param {string} requestPath  - e.g. "/account/GABC.../payments"
 * @returns {StabilityLevel}
 */
function getStability(requestPath) {
  if (!requestPath || typeof requestPath !== "string") return "stable";

  // Strip query string and normalize trailing slash
  const path = requestPath.split("?")[0].replace(/\/+$/, "") || "/";

  for (const entry of REGISTRY) {
    if (entry._regex.test(path)) return entry.level;
  }

  return "stable";
}

/**
 * Returns the full registry array (without the internal _regex field) for
 * inspection or documentation generation.
 *
 * @returns {Array<{ pattern: string, level: StabilityLevel }>}
 */
function getRegistry() {
  return REGISTRY.map(({ pattern, level }) => ({ pattern, level }));
}

module.exports = { getStability, getRegistry, REGISTRY };
