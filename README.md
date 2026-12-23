# StellarKit API 🚀

<p align="center">
  <b>English 🇺🇸</b> | <a href="README.fr.md">Français 🇫🇷</a> | <a href="README.es.md">Español 🇪🇸</a>
</p>

> StellarKit API is a developer utility service that exposes the Stellar Horizon blockchain through a simple REST interface. It is designed for application developers who need fast, typed access to account details, fee estimates, transaction history, network health, and asset metadata.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org/)
[![Stellar](https://img.shields.io/badge/Stellar-SDK-blue)](https://stellar.org)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

---

## What is StellarKit API?

StellarKit API is a wrapper around the Stellar Horizon API, built with Express.js and the official `@stellar/stellar-sdk` library. It normalizes Horizon responses, provides a clean REST structure, and adds convenience endpoints for the most common Stellar developer workflows.

This project is ideal for:

- Web and mobile developers building on Stellar
- Server-side services consuming Stellar account and transaction data
- Wallet providers that need reliable fee estimation and account summaries
- Applications requiring typed API responses via bundled TypeScript definitions

---

## Key Features

- 🌐 **Network status and ledger health**
- 💰 **Dynamic fee estimation** for optimal transaction pricing
- 👥 **Account detail aggregation** including balances, signers, and thresholds
- 📜 **Paginated transaction history** and operation history per account
- 🪙 **Asset metadata search** and issuer lookup
- 🚫 **Built-in security middleware** with rate limiting, helmet headers, CORS, and HPP
- 🧪 **Test coverage** using Jest and Supertest
- 📦 **Bundled TypeScript types** for safe integration in TypeScript projects

---

## Documentation

- [Response Migration Notes](docs/migrations.md) — confirmed response changes since 1.0.0 and consumer fixes
- [API Versioning](docs/api-versioning.md) — compatibility, semver, and deprecation policy

- [SDK Migration Guide](docs/sdk-migration.md) — migrating from the JavaScript SDK to the TypeScript SDK
- [SDK README](sdk/README.md) — JavaScript client usage and method reference
- [Getting Started Guide](docs/getting-started.md) - Set up the project and make your first API calls
- [Stellar Concepts Guide](docs/stellar-concepts.md) - Map Stellar concepts (account, ledger, transaction, operation, effect, payment, trustline, reserve, sequence, claimable balance, sponsorship, liquidity pool, DEX offer, fees, Soroban) to StellarKit endpoints
- [SEP Integration Guide](docs/sep-integration.md) - Use StellarKit discovery, account, asset, fee, and monitoring endpoints in SEP-10, SEP-24, and SEP-31 workflows
- [Anchor Integration Guide](docs/anchor-integration.md) - Complete anchor discovery and integration workflow: discover anchors via `/network/anchor-directory`, fetch anchor info, check SEP support, and initiate deposit/withdrawal flows
- [Soroban Integration Guide](docs/soroban-integration.md) - End-to-end workflow for querying contract state, monitoring events, checking expiry, and simulating invocations
- [Soroban Contract Monitoring Guide](docs/soroban-monitoring.md) - Monitor deployed contracts: expiry, storage changes, upgrades, caller activity and failure rates, and network Soroban stats, with a complete alerting dashboard example
- [Code Patterns Guide](docs/code-patterns.md) - Required patterns for new endpoints (Horizon instance, response envelope, amount formatting, caching, error handling), with wrong and correct examples
- [Soroban Endpoints Guide](docs/soroban.md) — Soroban contract endpoints: what Soroban is, how contract IDs work, and how to inspect deployed contracts via `/soroban/contract/:id`, `/soroban/contract/:id/storage`, and `/soroban/contract/:id/functions`
- [Production Deployment Guide](docs/deployment.md) - Deploy to production with Node.js, Docker, Railway, Render, or Fly.io
- [API Design Guidelines](docs/api-design.md) - Design conventions and response patterns
- [Response Format Guide](docs/response-format.md) - Standard response envelopes, pagination, and data formats
- [Advanced Pagination Patterns](docs/pagination-patterns.md) - Sequential pagination with cursor resumption, parallel fetching across multiple endpoints, detecting last page, recommended page sizes, and complete Node.js streaming examples
- [Amounts and Precision Guide](docs/amounts-and-precision.md) - Why amounts are seven-decimal strings, stroops/int64, the 2^53 boundary, rounding behaviour, and safe handling in JS/Python/Go
- [Streaming Guide](docs/streaming.md) - SSE and WebSocket streaming endpoints, event payloads, reconnection, and clean close handling
- [Advanced Streaming Patterns](docs/streaming-advanced.md) - Production streaming patterns: exponential backoff reconnection, multi-stream management, client-side filtering, graceful shutdown, and memory management
- [Real-Time Guide](docs/real-time-guide.md) - Build real-time Stellar apps by combining SSE/WebSocket streams with REST calls and polling, handling interruptions, and a complete Node.js balance monitor
- [Browser Integration Guide](docs/BROWSER_INTEGRATION.md) - Secure browser app setup: CORS configuration, API key safety, server-side proxy, EventSource and WebSocket limitations, and rate limiting behavior
- [Webhooks Guide](docs/webhooks.md) - Register webhooks, available events, payload shapes, signature verification, retries, and unregistration
- [Webhook Security Guide](docs/webhook-security.md) - Verify HMAC-SHA256 delivery signatures in Node.js/Python/Go, handle invalid signatures, store secrets safely, and rotate with the dual-secret pattern
- [Webhook Receiver Implementation Guide](docs/webhook-implementation.md) - Build an Express endpoint that verifies signatures, responds with 200 at the right time, de-duplicates retried deliveries, and handles errors, with a complete Node.js example
- [Batch Endpoints Guide](docs/batch-endpoints.md) - Batch trust-status, freeze-status, and transaction status APIs, limits, and when to use batch vs individual
- [DEX Endpoints Guide](docs/dex-endpoints.md) - All six DEX endpoints with curl examples, sample responses, and guidance on spread vs depth vs imbalance vs arbitrage
- [DeFi Workflows Guide](docs/defi-guide.md) - Build DeFi apps with StellarKit: pool profitability analysis, price impact estimation, LP position monitoring, and arbitrage opportunity detection
- [Compliance Endpoints Guide](docs/compliance-endpoints.md) - All compliance and risk endpoints with curl examples, sample responses, and a complete compliance workflow
- [Compliance Workflow Guide](docs/compliance-workflow.md) - Step-by-step KYC/AML workflow chaining risk score, watchlist, transaction velocity, compliance check, and freeze check into a compliance report
- [Network Endpoints Guide](docs/network-endpoints.md) - All network and fee endpoints with curl examples, cache TTLs, and sample responses
- [Caching Strategy](docs/caching-strategy.md) - Per-endpoint cache TTLs and configuration
- [Logging Guide](docs/logging.md) - Log levels, configuration, structured log entry fields, JSON parsing, and production monitoring
- [Monitoring Guide](docs/monitoring.md) - Key metrics, alert thresholds, health check polling strategy, and integration patterns for Prometheus, Datadog, CloudWatch, and uptime tools
- [Observability Guide](docs/observability.md) - Cache stats endpoint, request tracing via requestId, and structured log field reference
- [Performance Guide](docs/performance.md) - Latency expectations, cache TTL tuning, Horizon optimization, and scaling recommendations
- [Error Reference](docs/error-reference.md) - All error types, status codes, and suggested fixes
- [Error Codes](docs/error-codes.md) - HTTP status code reference with descriptions, scenarios, and sample responses
- [Error Recovery Guide](docs/error-recovery.md) - Programmatic recovery patterns for HorizonUnavailable, RateLimitExceeded, AccountNotFound, OrderBookEmpty, and InvalidCursor errors
- [Account Endpoints Guide](docs/account-endpoints.md) - Account endpoints grouped by use case (portfolio, activity, multisig, compliance) with curl examples for every endpoint
- [Claimable Balances Guide](docs/claimable-balances-guide.md) - All claimable balance endpoints with curl examples, sample responses, eligible vs pending explanation, and a worked claim example
- [Transaction Endpoints Guide](docs/transaction-endpoints.md) - Transaction and operation endpoints for building explorers and submission tools, with curl examples and usage patterns
- [Rate Limiting](docs/rate-limiting.md) - Default limits, configuration, response headers, and retry strategies
- [Limits Reference](docs/limits.md) - Every limit, cap and default in one table: per-route limits, batch sizes, query caps, body size, rate limits, timeouts, and cache TTLs, with source files and env-var overrides
- [Rate Limiting Strategies Guide](docs/rate-limiting-strategies.md) - Practical guide for high-volume apps: request batching, caching, `?fresh=true` timing, endpoint polling priority, and a complete exponential backoff implementation
- [Frequently Asked Questions (FAQ)](FAQ.md) - Common setup and contribution questions
- [Utilities Guide](docs/utilities.md) - All utility endpoints with use cases, curl examples, and sample responses
- [Asset Endpoints Guide](docs/asset-endpoints.md) - All six asset endpoints with curl examples, sample responses, and guidance on when to use each one
- [Getting Started for Contributors](docs/getting-started-for-contributors.md) - First-time contributor walkthrough: environment setup, codebase orientation, response conventions, first test, and PR checklist
- [Tax Reporting Guide](docs/tax-reporting-guide.md) - Gather Stellar tax inputs (transactions, trades, fee spending, historical balances, cross-asset conversions) and compute cost basis
- [Analytics Endpoints Guide](docs/analytics-endpoints.md) - Account analytics endpoints grouped by activity, volume, and compliance use cases, with an account health dashboard example
- [SEP-10 Authentication Guide](docs/sep10-authentication.md) - Complete SEP-10 challenge-response flow using StellarKit for discovery, preflight, and inspection, with Node.js signing example
- [Portfolio Tracker Guide](docs/portfolio-guide.md) - Build investment portfolio trackers: account balance aggregation, historical tracking, diversity measurement, LP monitoring, and total value computation

---

## API Reference

### Network

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| GET | `/` | Lists available API endpoints | — |
| GET | `/health` | Service health check | — |
| GET | `/health/live` | Liveness probe (always 200, no upstream calls) | — |
| GET | `/health/ready` | Readiness probe (200 when Horizon probe is fresh, 503 otherwise) | — |
| GET | `/network-status` | Latest ledger, fees, and protocol info | `fresh` |
| GET | `/network-status/:sequence` | Normalized data for one closed ledger (cached for one hour) | `sequence` |
| GET | `/network/ledger-timing` | Analyze ledger close time consistency | — |
| GET | `/network/validators` | Current validator list grouped by organisation | `fresh` |
| GET | `/network/validator-quorum` | Current quorum health status | `fresh` |
| GET | `/network/base-fee` | Current network base fee in stroops and XLM | `fresh` |
| GET | `/network/fee-percentiles` | Fee distribution percentiles from recent activity | `fresh` |
| GET | `/network/soroban-stats` | Soroban share of the last 24h of operations, invocation count, and Soroban fee revenue | `fresh` |

### Fees

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| GET | `/fee-estimate` | Fee tiers for transaction submission | `operations`, `fresh` |
| GET | `/fee-estimate/surge-status` | Fee surge detection and recommendations | `fresh` |
| GET | `/fee-estimate/trends` | Fee trend analysis across the last 50 ledgers (avg, min, max, trend direction, and recommendation) | `fresh` |

### Account

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| GET | `/account/:id` | Account details, balances, reserve breakdown | — |
| GET | `/account/:id/age` | Account age and longevity metrics | — |
| GET | `/account/:id/balances` | XLM and asset balances | `native`, `assets` |
| GET | `/account/:id/native-balance` | Native XLM balance only | — |
| GET | `/account/:id/asset-balance/:assetCode/:assetIssuer` | Balance for a specific asset trustline | — |
| GET | `/account/:id/sequence` | Current sequence number | — |
| GET | `/account/:id/trustlines` | Trustlines with TOML asset metadata resolved | `assetCode`, `sponsored` |
| GET | `/account/:id/trustline-history` | Trustline lifecycle events (created, removed, limit_updated, authorized, deauthorized, authorized_to_maintain_liabilities) | `type`, `asset`, `limit`, `order`, `cursor` |
| GET | `/account/:id/payments` | Payment and create_account operations | `limit`, `order`, `cursor`, `assetCode`, `assetIssuer` |
| GET | `/account/:id/funding-history` | Account funding sources with sender, amount, asset, and timestamp | — |
| GET | `/account/:id/trades` | DEX trades for the account | `limit`, `order`, `cursor`, `fresh` |
| GET | `/account/:id/offers` | Open DEX offers for an account | `limit`, `cursor` |
| GET | `/account/:id/offers-summary` | Open offer totals per asset (sell locked, buy committed) and oldest offer age; cached | `fresh` |
| GET | `/account/:id/offer-history` | Historical offer operations | `limit`, `order`, `cursor` |
| GET | `/account/:id/analytics` | Account activity analytics: transaction frequency, first/last seen timestamps, and average transactions per day | — |
| GET | `/account/:id/transaction-count` | Total transaction count, first and last transaction timestamps | — |
| GET | `/account/:id/inactivity` | Days since last transaction and status | — |
| GET | `/account/:id/funding-history` | Initial funding sources sorted by amount descending | — |
| GET | `/account/:id/volume` | Transaction volume by asset over a time period (default: 30 days, max: 90 days) | `days` (default: 30, max: 90) |
| GET | `/account/:id/portfolio` | Full financial snapshot: XLM, assets with DEX prices, total value in XLM, open offers, LP positions | `fresh` |
| GET | `/account/:id/token-holdings` | Non-native asset balances with resolved TOML metadata (name, description, image) | `fresh` |
| GET | `/account/:id/historical-balances` | Balance snapshots over time reconstructed from payment and trade history | `asset`, `interval`, `limit` |
| GET | `/account/:id/asset-diversity` | Portfolio concentration (HHI) with diversity level and per-asset breakdown | `fresh` |
| GET | `/account/:id/liquidity-contribution` | Aggregate liquidity pool contributions: deposited value, current value, fees earned | `fresh` |
| GET | `/account/:id/risk-score` | Computed risk score and contributing factors | — |
| GET | `/account/:id/fee-spending` | Network fees paid, broken down by operation type | `days` (default: 30, max: 90) |
| GET | `/account/:id/smart-contract-interactions` | Soroban contract calls (contractId, function, timestamp, success) | `limit`, `cursor` |
| GET | `/account/:id/freeze-status/:assetCode/:assetIssuer` | Check if an asset is frozen on an account | — |
| GET | `/account/:id/can-receive/:assetCode/:assetIssuer` | Check if an account can receive a specific asset | — |
| GET | `/account/:id/receive-capacity` | Remaining receive capacity per held asset before its trustline limit (absolute and percent) | — |
| GET | `/account/:id/balance-velocity` | XLM balance change over 24h/7d/30d windows, with a flag when the 24h rate exceeds the historical mean by 2σ | — |
| GET | `/account/:id/signers` | Account signers, their weights, and threshold configuration | — |
| GET | `/account/:id/subentry-health` | Subentry usage and remaining capacity | — |
| GET | `/account/:id/sponsorship` | Sponsorship relationships for the account — returns raw sponsored entries and accounts this account is sponsoring. **Prefer `/sponsorships` for new integrations.** Note: both endpoints will be consolidated in a future release (see issue #19). | — |
| GET | `/account/:id/sponsorships` | **Preferred.** Typed sponsorship summary with `sponsoredBy` and `sponsoring` arrays; each entry includes `type`, `address`, `sponsor`, and `reserveAmount`. More structured than `/sponsorship`. Note: will be consolidated with `/sponsorship` in a future release (see issue #19). | — |
| GET | `/account/:id/claimable-balances/eligible` | Evaluates every claimable balance where the account is a claimant and categorises each as eligible, not yet claimable, or expired. See the [Claimable Balances](#understanding-claimable-balances) section for details. | `limit`, `cursor`, `order`, `fresh` |
| GET | `/account/:id/pool-positions` | Liquidity pool positions and share values | — |
| GET | `/account/:id/liquidity-contribution` | Liquidity pool contributions per pool and totals per asset (cached) | `fresh` |
| GET | `/account/:id/pending-effects` | Submitted operations that have not yet produced confirmed effects (never cached) | — |
| GET | `/account/:id/historical-balances` | Balance snapshots over time reconstructed from payment and trade history | `asset` (`CODE:ISSUER`, default XLM), `resolution` (`7d`\|`30d`, default `7d`) |
| GET | `/account/:id/counterparties` | Frequent payment counterparties | — |
| GET | `/account/:id/payment-counterparty-risk` | Top payment counterparties by txCount with a risk level (`low`/`medium`/`high`) and risk factors for each | `limit` (default 10, max 20) |
| GET | `/account/:id/counterparty-summary` | Per-counterparty totals sent/received, net position, first/last interaction and txCount, sorted by txCount | `limit` (default 20, max 100) |
| GET | `/account/:id/largest-transactions` | Transactions that moved the most XLM, sorted by totalValueXLM descending | `direction` (`sent`\|`received`\|`both`, default `both`), `limit` (default 10, max 50) |
| GET | `/account/:id/transactions/search` | Search transactions by memo content | `memo`, `memo_type`, `limit`, `cursor`, `order` |
| POST | `/account/:id/multisig-plan` | Signer combinations for each threshold | Body: `availableSigners` |
| POST | `/account/:id/authorization-check` | Check supplied signer weight against operation thresholds | Body: `signers` (public keys), `operations` (type and optional source/options) |

Authorization checks use each operation's low, medium, or high threshold. `allow_trust`, `bump_sequence`, and `set_trust_line_flags` use low; `account_merge` uses high; other supported operations use medium. `set_options` operations that change a signer, master weight, or threshold require high. Omitted operation sources default to `:id`; a different source account is rejected. Duplicate public keys count once, unknown signer keys are returned as ignored, and zero thresholds still require one matched signer with non-zero weight. Secret keys and signatures are rejected and are never logged.

### Transactions

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| GET | `/transactions/:id` | Paginated transaction history for an account | `limit`, `order`, `cursor` |
| GET | `/transactions/:id/operations` | Paginated operation history for an account | `limit`, `order`, `cursor` |
| POST | `/transactions/batch-status` | Check confirmation status of multiple tx hashes | Body: `hashes` (max 20) |

### Asset

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| GET | `/asset/:code/:issuer` | Asset metadata and statistics | `fresh` |
| GET | `/asset/:code/:issuer/holders` | Paginated accounts holding an asset | `limit`, `order`, `cursor` |
| GET | `/asset/:code/:issuer/holders/snapshot` | Export every holder as NDJSON or CSV (issuer excluded, seven-decimal balances) | `format`, `minBalance`, `cursor` |
| GET | `/asset/:code/:issuer/distribution` | Holder concentration and Gini coefficient | — |
| GET | `/asset/:code/:issuer/supply` | Total, circulating, and locked supply breakdown | — |
| GET | `/asset/:code/:issuer/verify` | Verify issuer via flags, home_domain, and stellar.toml | — |
| GET | `/asset/:code/:issuer/issuance-history` | Time series of supply changes over a specified period | `resolution` (7d, 30d, 90d) |
| GET | `/asset/search` | Search assets by code across all issuers | `code`, `limit` |

### DEX

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| GET | `/dex/price/:sellAsset/:buyAsset` | Effective exchange rate via best DEX path | `amount` |
| GET | `/dex/best-path/:sourceAsset/:destAsset` | Optimal conversion path with estimated rate, slippage, and hops | `amount` |
| GET | `/dex/spread/:sellAsset/:buyAsset` | Bid-ask spread for a trading pair | — |
| GET | `/dex/depth/:sellAsset/:buyAsset` | Full order book depth analysis | — |
| GET | `/dex/order-book-depth/:sellAsset/:buyAsset` | Order book levels with cumulative volumes and spread | `depth` |
| GET | `/dex/imbalance/:sellAsset/:buyAsset` | Buy/sell pressure imbalance detection | — |
| GET | `/dex/liquidity-concentration/:baseAsset/:counterAsset` | Percentage of bid and ask volume within 1%, 2% and 5% of the mid price (30 s cache) | `fresh` |
| GET | `/dex/arbitrage/:assetCode/:assetIssuer` | Circular arbitrage path discovery | — |
| GET | `/dex/arbitrage/triangular` | Informational three-leg arbitrage cycle scan | `base`, `assets`, `minProfit`, `fresh` |
| GET | `/dex/top-markets` | Top markets ranked by recent trade activity | `limit` |
| GET | `/dex/volume-leaders` | Top assets ranked by 24h trading volume against XLM (5 min cache) | `limit` (default 10, max 50) |
| GET | `/dex/pool-share-value/:poolId/:shares` | Calculate the equivalent value of pool shares in both reserve assets | — |

### Liquidity Pools

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| GET | `/liquidity-pools` | List liquidity pools with normalized reserves, fees, shares, and trustline metadata | `limit`, `cursor`, `page`, `order`, `fresh` |
| GET | `/liquidity-pools/:id` | Live pool details from Horizon (reserves, fee, shares) | — |
| GET | `/liquidity-pools/:id/profitability` | Estimated annualized fee income | — |
| GET | `/liquidity-pools/:id/reserve-ratio` | Reserve ratio and drift from equal | — |

### Claimable Balances

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| GET | `/claimable-balances/:id/evaluate/:accountId` | Evaluate claimability for a specific account | — |
| GET | `/claimable-balances/:id/eligibility` | Evaluate a claimant's supported predicate tree and return passed/failed branches | `claimant` (required), `at` (optional; defaults to now) |

### Streaming

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| WS | `/stream/ledgers` | Real-time ledger updates via WebSocket | — |
| GET | `/stream/transactions/:id` | Live account transactions via SSE | — |
| GET | `/stream/payments/:id` | Live payment events via SSE | — |

### Stellar TOML

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| GET | `/stellar-toml/:domain` | Fetch and parse stellar.toml for a domain | — |

### Utilities

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| POST | `/tx/decode` | Decode a regular or fee-bump transaction envelope without querying Horizon | JSON body: `envelope` (base64 XDR) |
| GET | `/utils/friendbot/:accountId` | Fund a testnet account via Friendbot | — |
| GET | `/utils/convert` | Convert between XLM and stroops | `xlm` or `stroops` |
| GET | `/utils/validate-account` | Validate a Stellar public key format | `id` |
| GET | `/utils/validate-asset` | Validate a Stellar asset code format | `code` |
| GET | `/utils/memo` | Decode a raw Horizon memo | `type`, `value` |
| GET | `/utils/base64` | Encode or decode Base64 strings | `encode` or `decode` |
| GET | `/utils/ledger-date` | Estimate close date for a ledger sequence | `sequence` |
| GET | `/utils/keypair` | Generate a random testnet keypair | — |
| POST | `/utils/decode-xdr` | Decode a transaction XDR envelope to JSON | Body: `xdr` |
| POST | `/utils/decode-transaction` | Human-readable transaction breakdown (fee, source, sequence, time bounds, memo, operations) | Body: `xdr` |

### Cache

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| GET | `/cache/stats` | Cache hit rate and performance statistics | — |

---

## Soroban Smart Contracts

Soroban is Stellar’s smart contract platform for running WebAssembly (WASM) contracts on the Stellar ledger. It differs from traditional Stellar operations because it allows developers to execute programmable contract logic, instead of only submitting payments, trustline updates, account settings, and other built-in ledger operations.

A Soroban contract is referenced by a **contract ID**, which is the address used to invoke the contract after it has been deployed. The contract’s **WASM hash** is the digest of the compiled contract binary and uniquely identifies the contract code that is stored and executed on the network.

StellarKit API supports Soroban contract inspection through three endpoints: `GET /soroban/contract/:id` looks up contract details by contract ID, including the associated WASM hash and ledger metadata, `GET /soroban/contract/:id/storage` returns the contract's instance-storage entries, and `GET /soroban/contract/:id/functions` returns exported function names, parameter types, and return types parsed from the contract ABI. Together they make it easier to combine traditional Stellar account workflows with Soroban contract interactions.

| Method | Path | Description | Query Params |
| ------ | ---- | ----------- | ------------ |
| GET | `/soroban/contract/:id/storage/entry` | Read one persistent, temporary or instance storage entry by key | `keyType`, `key`, `durability`, `fresh` |

See [docs/soroban.md](docs/soroban.md) for a full walkthrough with curl examples and sample responses. To monitor a deployed contract over time, see [docs/soroban-monitoring.md](docs/soroban-monitoring.md).

---

## Additional Soroban Resources

- [docs/sep-integration.md](docs/sep-integration.md) — SEP-10 authentication, SEP-24 hosted transfers, and SEP-31 cross-border payment workflows using StellarKit.
- [docs/soroban.md](docs/soroban.md) — Soroban contract endpoints: what Soroban is, how contract IDs work, and how to inspect deployed contracts via `/soroban/contract/:id`, `/soroban/contract/:id/storage`, and `/soroban/contract/:id/functions`.
- [docs/account-endpoints.md](docs/account-endpoints.md) — Account endpoints grouped by use case (portfolio, activity, multisig, compliance) with curl examples for every endpoint.
- [docs/webhooks.md](docs/webhooks.md) — Webhook registration, events, payloads, signature verification, retries, and unregistration.
- [docs/webhook-security.md](docs/webhook-security.md) — Verifying HMAC-SHA256 delivery signatures (Node.js/Python/Go), handling invalid signatures, secret storage, and dual-secret rotation.
- [docs/webhook-implementation.md](docs/webhook-implementation.md) — Building a webhook receiver in Node.js/Express: raw-body capture, HMAC verification, 200 timing, idempotency, and error handling.
- [docs/batch-endpoints.md](docs/batch-endpoints.md) — Batch API endpoints, address/hash limits, per-entry errors, and when to use batch vs individual.

---

## Project Structure

### Core Files

- `src/index.js` — application entry point
- `src/websocket.js` — WebSocket helper for Stellar streaming data
- `src/config/` — Stellar network configuration and cache TTL settings
- `src/routes/` — Express route handlers (21 files covering account, asset, DEX, liquidity pools, claimable balances, Soroban, webhooks, and more)
- `src/services/` — cache, metrics, webhook delivery, and contract event polling services
- `src/utils/` — shared helpers for formatting, validation, caching, response shaping, and Horizon mapping
- `src/middleware/` — API key auth, validation, error handling, rate limiting, sanitisation, and request logging
- `tests/` — 170+ test files organised into root-level unit tests, plus `integration/`, `middleware/`, `routes/`, `stream/`, and `utils/` subdirectories
- `types/index.d.ts` — exported TypeScript type definitions
- `docs/` — in-depth guides for deployment, webhooks, Soroban, streaming, rate limiting, observability, and more
- `examples/` — runnable demo scripts for multisig, pool positions, spread calculation, and transaction search
- `scripts/` — developer utility scripts including testnet account seeding and WebSocket client demo
- `sdk/` — TypeScript SDK client with typed methods for accounts, assets, DEX, fees, network, and Soroban
- `types/` — bundled TypeScript type declarations for use in TypeScript projects
- `.github/` — GitHub Actions CI workflow and pull request template

### src/routes/ — Express Route Handlers

Contains endpoint implementations (21 route files). All routes import the shared Horizon server instance from `src/config/stellar.js` to ensure consistent SDK configuration across the application.

### src/utils/ — Utility Helpers (30 Files)

Shared helpers for formatting, validation, caching, and response shaping:

| File | Purpose |
|------|---------|
| `response.js` | Wraps data in consistent JSON success response envelopes with metadata. |
| `validators.js` | Query parameter and account ID validators for pagination, asset codes, and Stellar addresses. |
| `errors.js` | Detects and translates Horizon timeout errors and provides user-friendly messages. |
| `StellarKitError.js` | Custom error class for consistent error handling with HTTP status, type, detail, and suggestions. |
| `cache.js` | Creates shared NodeCache instances for network status, fee estimates, and contract dependencies. |
| `logger.js` | Structured Pino-based logger with automatic redaction of sensitive fields and environment-based verbosity. |
| `horizonErrors.js` | Provides plain-English translations for common Horizon error codes (tx_bad_seq, op_no_trust, etc.). |
| `horizonHealth.js` | Pings Horizon and returns connectivity status (ok/degraded/unreachable) for health checks. |
| `horizonStatusMapper.js` | Maps Horizon result codes to corresponding HTTP status codes (e.g., tx_bad_seq → 409). |
| `formatAmount.js` | Normalizes Stellar amounts to fixed seven-decimal string format across types. |
| `formatBalance.js` | Formats Stellar balance strings with thousand separators (e.g., "10,000.1234567"). |
| `formatLedgerSequence.js` | Converts ledger sequence numbers to consistent integer format from string or number inputs. |
| `formatTransaction.js` | Formats Horizon transaction records into clean SSE payload structure. |
| `parseStellarAmount.js` | Converts stroops (Stellar's smallest unit) to seven-decimal XLM strings. |
| `operationFormatter.js` | Normalizes Horizon operation records into consistent API operation shape. |
| `toCamelCase.js` | Recursively converts snake_case object keys to camelCase throughout nested structures. |
| `memo.js` | Decodes Stellar memos from base64 to UTF-8 text or hexadecimal hashes. |
| `asset.js` | Parses Stellar asset strings in "CODE:ISSUER" format into SDK Asset objects. |
| `assetHelpers.js` | Utility helpers for detecting native XLM assets across different object shapes. |
| `assetToml.js` | Fetches and normalizes asset metadata from TOML files (home domain resolution). |
| `tomlResolver.js` | Resolves and caches TOML files from asset home domains with inline comment stripping. |
| `accountAge.js` | Calculates account age and longevity metrics with maturity classification (new, established). |
| `contractDeployment.js` | Finds Soroban contract deployment metadata (deployer, timestamp, ledger) from Horizon operations. |
| `contractSpec.js` | Parses and maps Soroban contract specification XDR data to human-readable type information. |
| `crypto.js` | Generates SHA-256 proof hashes with salt for cryptographic verification and security features. |
| `effectTypes.js` | Defines the canonical list of valid Horizon effect type strings for validation. |
| `mapAccountTrade.js` | Maps raw Horizon trade records to normalized StellarKit shape with formatted prices. |
| `mapFeeEstimate.js` | Maps Horizon fee statistics to StellarKit fee estimate response with surge capacity detection. |
| `mapNetworkStatus.js` | Maps Horizon server info and latest ledger into normalized network status payload. |
| `pagination.js` | Resolves page numbers to Horizon paging cursors using async token lookups. |

### src/middleware/ — Request Processing (17 Files)

Middleware functions that validate, transform, and handle requests. Middleware execution order is important — see [docs/project-structure.md](docs/project-structure.md) for details.

| File | Purpose |
|------|---------|
| `errorHandler.js` | Centralized error handler that formats Horizon/SDK errors into consistent JSON responses. |
| `rateLimiter.js` | Express rate limiter with configurable per-endpoint limits (global, account, asset endpoints). |
| `requestLogger.js` | Logs completed requests with method, path, status, request ID, and response time via Pino. |
| `requestId.js` | Generates or validates incoming request IDs with UUID fallback and injection pattern checking. |
| `sanitize.js` | Trims whitespace and strips null bytes from params/query; validates length and injection patterns. |
| `apiKeyAuth.js` | Optional API key authentication middleware that validates X-API-Key header against hashed keys from env. |
| `restrictHttpMethods.js` | Rejects unsupported HTTP methods (only GET, POST, DELETE, PATCH allowed; returns 405). |
| `contentTypeValidator.js` | Requires "application/json" Content-Type header for POST and PATCH requests (415 rejection). |
| `bodySizeLimit.js` | Enforces maximum request body size (default 10 KB) with configurable KB or legacy size strings. |
| `coerceQueryParams.js` | Converts query parameters (limit, operations, fresh) from strings to integers/booleans. |
| `normalizeAssetCode.js` | Uppercases asset code in route params and query params for consistent handling. |
| `rejectDuplicateQueryParams.js` | Prevents HTTP parameter pollution by rejecting requests with duplicate query keys. |
| `validateRouteParams.js` | Validates required route parameters are not empty and registers param validation handlers. |
| `etag.js` | Generates ETags from response bodies and returns 304 Not Modified if client If-None-Match matches. |
| `metricsCollector.js` | Intercepts responses and forwards status code, response time, and cache headers to metrics service. |
| `routeCounter.js` | Per-route request counter middleware that tracks totals by "METHOD /path" pattern. |
| `webhookSignatureAuth.js` | Validates HMAC-SHA256 webhook signatures with optional secret rotation support. |

---

## Getting Started

New to Stellar or this API? Start with the **[Getting Started Guide](docs/getting-started.md)** for step-by-step instructions. Also see the **[Glossary](docs/glossary.md)** for explanations of Stellar-specific terminology.

### Prerequisites

- Node.js >= 18
- npm >= 9

### Installation

```bash
git clone https://github.com/stellarkit-lab-devtools/stellarkit-api.git
cd stellarkit-api
npm install
copy .env.example .env
```

### Configuration

Open `.env` and configure your environment variables:

```env
STELLAR_NETWORK=testnet
PORT=3000
```

Supported values for `STELLAR_NETWORK` are `testnet` and `mainnet`.

### Run the API

```bash
# Development with auto-reload
npm run dev

# Production
npm start
```

Visit `http://localhost:3000` after startup.

### Docker

Build and run the container:

```bash
docker build -t stellarkit-api .
docker run -d --name stellarkit-api -p 3000:3000 stellarkit-api
```

Verify the configured and runtime users are non-root:

```bash
docker inspect --format='{{.Config.User}}' stellarkit-api
docker exec stellarkit-api id
```

The configured user should be `node`; the runtime `id` output should have a non-zero UID. Stop the container with `docker stop stellarkit-api`.

---

## Environment Variables Reference

| Variable          | Default                            | Description                                                                                                                                                       | Required |
| ----------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `STELLAR_NETWORK` | `testnet`                          | Target Stellar network. Accepted values: `testnet` or `mainnet`. Controls which Horizon server is used and gates testnet-only endpoints such as Friendbot.        | ⬜ No    |
| `HORIZON_URL`     | _(derived from `STELLAR_NETWORK`)_ | Override the Horizon server URL. When omitted, defaults to `https://horizon-testnet.stellar.org` for `testnet` and `https://horizon.stellar.org` for `mainnet`.   | ⬜ No    |
| `SOROBAN_RPC_URL` | _(testnet only)_                   | Soroban RPC server URL used by the `/soroban/*` endpoints. Defaults to `https://soroban-testnet.stellar.org` on testnet. No default on mainnet — must be set to use `/soroban/*` there. | ⬜ No    |
| `PORT`            | `3000`                             | TCP port the Express server listens on.                                                                                                                           | ⬜ No    |
| `NODE_ENV`        | `development`                      | Runtime environment. Set to `production` to enable combined HTTP logging and sanitised error messages. Set to `test` to suppress console output during test runs. | ⬜ No    |
| `RATE_LIMIT_WINDOW_MS` | `900000`                       | Length of the rate-limit window, in milliseconds. See [Rate Limiting](docs/rate-limiting.md).                                                                     | ⬜ No    |
| `RATE_LIMIT_MAX`  | `100`                              | Maximum number of requests allowed per IP address per rate-limit window. Applies to the global rate limiter.                                                      | ⬜ No    |
| `CACHE_TTL_MS`    | `5000`                             | Cache time-to-live in milliseconds for the `/network-status` and `/fee-estimate` endpoints.                                                                       | ⬜ No    |
| `CACHE_TTL_CONTRACT_STORAGE_MS` | `15000`               | Cache time-to-live in milliseconds for the `/soroban/contract/:id/storage` endpoint.                                                                              | ⬜ No    |
| `REQUIRE_API_KEY` | `false`                            | Enables API key authentication. When true, clients must provide a valid API key via X-API-Key header.                                                             | ⬜ No    |
| `API_KEYS`        | _(empty)_                          | Comma-separated list of valid API keys. Required when REQUIRE_API_KEY=true.                                                                                       | ⬜ No    |

> All variables are optional — the server starts with sensible defaults when none are set. Set `STELLAR_NETWORK=mainnet` explicitly before deploying to production to avoid accidentally pointing at testnet.

---

## Stellar Terminology

New to Stellar? See the **[Glossary](docs/glossary.md)** for plain-language explanations of stroops, trustlines, claimable balances, anchors, liquidity pools, and other key concepts.

---

## Understanding Stellar Account Reserves

Stellar requires all accounts to maintain a **minimum XLM balance** to exist on the ledger. This mechanism deters ledger spam and ensures the network remains efficient.

- **Base Reserve:** The fundamental unit of reserve on Stellar, currently set to **0.5 XLM**.
- **Account Reserve:** To be activated, an account must hold at least **2 base reserves** (1 XLM).
- **Subentry Reserve:** Every item an account owns (such as a trustline for a new asset, an open offer, a data entry, or an additional signer) is called a subentry. Each subentry increases the account's minimum balance requirement by **1 base reserve** (0.5 XLM).

### Example Calculation

If an account is funded and holds **3 trustlines**, its minimum balance is calculated as follows:

- **Account Base:** 2 base reserves = 1 XLM
- **3 Trustlines:** 3 subentries × 0.5 XLM = 1.5 XLM
- **Total Minimum Balance:** 2.5 XLM

### Spendable Balance

An account's **spendable balance** is the amount of XLM it can freely transfer or spend. It is calculated as:
`Spendable Balance = Total Balance - Minimum Balance - Liabilities`

You don't need to calculate this manually! The `GET /account/:id` endpoint provided by this API automatically computes and returns both the `minimumBalance` and `spendableBalance` for any Stellar account.

---

## Multisig and Account Thresholds

Stellar accounts can be configured with multiple signers and a threshold system that controls which transactions are allowed. Each signer has a **weight**, and the account also has three transaction thresholds:

- **Low threshold** for simple operations like account reads, data updates, and trustline management.
- **Medium threshold** for typical payment and offer operations.
- **High threshold** for sensitive actions such as setting account options, adding/removing signers, or changing thresholds.

### Signer Weights and Combined Weight

Each signer on an account contributes its configured weight toward authorizing a transaction. Stellar evaluates the combined weight of all signers that sign a transaction and compares it to the threshold required by the operation.

- If the combined weight is equal to or greater than the operation's threshold, the transaction is valid.
- If the combined weight is lower than the required threshold, the transaction is rejected.

For example, an account could have:

- signer A with weight `1`
- signer B with weight `1`
- signer C with weight `2`

If a medium-threshold operation requires `2`, then either signer C alone or signers A and B together can authorize it.

### Working with Multisig Accounts in StellarKit API

StellarKit API exposes the account's multisignature details through dedicated account endpoints:

- `GET /account/:id/signers` returns the account's current signers and their weights.
- `POST /account/:id/multisig-plan` returns the account's threshold plan and how signers contribute to low, medium, and high threshold requirements.

These endpoints let developers inspect who can sign transactions, how much combined weight is available, and whether the account is configured correctly for its intended security model.

> Use `GET /account/:id/signers` to verify signer keys and weights, and `POST /account/:id/multisig-plan` to understand the threshold requirements before submitting multisig transactions. The multisig-plan endpoint accepts a JSON body with an `availableSigners` array — the list of signer public keys you expect to use.

```bash
curl -X POST http://localhost:3000/account/GABC.../multisig-plan \
  -H "Content-Type: application/json" \
  -d '{
    "availableSigners": [
      "GABC...",
      "GDEF...",
      "GXYZ..."
    ]
  }'
```

---

## Understanding Claimable Balances

A **claimable balance** is a Stellar ledger entry that holds funds on behalf of one or more future recipients without requiring those recipients to exist on the network or take any action in advance. Think of it as placing money in a secure lockbox and handing out keys — each key can have conditions attached that control _when_ it can be used.

### How Claimable Balances Differ from Regular Payments

With a regular `payment` operation, the destination account must already exist, must have a trustline for non-native assets, and receives the funds immediately. A claimable balance removes all three constraints:

- **No destination account required at creation time.** The recipient's public key is listed as a claimant, but their account does not need to be funded yet. They can create and fund their account later and then claim the balance.
- **No trustline required in advance.** The claimant does not need a pre-existing trustline for the asset. Stellar creates the necessary trustline automatically when the balance is claimed.
- **Funds are not delivered instantly.** The balance sits on the ledger until a claimant actively submits a `claimClaimableBalance` operation. This makes claimable balances ideal for deferred, conditional, or opt-in transfers.

The account that creates the claimable balance pays the base reserves to keep the entry on the ledger. Those reserves are returned when the balance is eventually claimed or reclaimed.

### Predicates — Controlling When Funds Can Be Claimed

Every claimant in a claimable balance is paired with a **predicate** — a rule that determines whether the claim is allowed at a given moment. Stellar supports five predicate types that can be nested to build arbitrarily complex conditions.

#### Unconditional

```
{ "unconditional": true }
```

The claimant can claim the balance **at any time**, with no restrictions. This is the simplest predicate and is useful when you just want to park funds for someone to pick up whenever they are ready.

#### Time-Based: `abs_before`

```
{ "abs_before": "2026-12-31T23:59:59Z" }
```

The claim must happen **before** the specified timestamp. Once the deadline passes, this predicate evaluates to `false` and the claimant can no longer claim through it. Use this to set expiration dates — for example, a promotional reward that expires at the end of the quarter.

#### Time-Based: `abs_after`

```
{ "abs_after": "2026-06-01T00:00:00Z" }
```

The claim is only allowed **on or after** the specified timestamp. Before that moment the predicate evaluates to `false`. This is useful for vesting schedules, release dates, or any scenario where funds should be locked until a future date.

#### Compound: `and`

```json
{
  "and": [
    { "abs_after": "2026-06-01T00:00:00Z" },
    { "abs_before": "2026-12-31T23:59:59Z" }
  ]
}
```

**Both** sub-predicates must be true at the same time. The example above creates a claim window: the funds can only be claimed between June 1 and December 31, 2026. Outside that window the claim is denied.

#### Compound: `or`

```json
{
  "or": [{ "abs_after": "2026-06-01T00:00:00Z" }, { "unconditional": true }]
}
```

**At least one** sub-predicate must be true. Compound `or` predicates are less common but can model fallback conditions — for example, "claimable after a certain date, _or_ claimable unconditionally by a backup account."

#### Compound: `not`

```json
{
  "not": { "abs_before": "2026-06-01T00:00:00Z" }
}
```

Inverts the inner predicate. `not(abs_before X)` is logically equivalent to `abs_after X`. While `not` is rarely needed on its own, it becomes powerful when nested inside `and`/`or` trees to express precise business rules.

### Practical Use Cases

| Use Case                         | How Claimable Balances Help                                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Onboarding new users**         | Send tokens to a public key that does not exist yet. The new user creates their account later and claims the balance — no coordination needed.                                        |
| **Vesting schedules**            | Create a balance with an `abs_after` predicate set to the vesting date. The employee or contributor can only claim once the date arrives.                                             |
| **Time-limited promotions**      | Use an `and` predicate combining `abs_after` (start) and `abs_before` (expiry) to define a claim window for airdrops or rewards.                                                      |
| **Escrow / conditional release** | The sender and a mediator are both listed as claimants. The sender's predicate uses `abs_after` (allowing reclaim after a timeout), while the recipient's predicate is unconditional. |
| **Recurring grants**             | Create multiple claimable balances with staggered `abs_after` dates to simulate a payment schedule without requiring the recipient to be online.                                      |

### Claimable Balance Endpoints in StellarKit API

StellarKit API exposes claimable balance data through two surfaces:

| Endpoint                                       | Description                                                                                                                                                                                                                                           |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /account/:id/summary`                     | Returns the account's open claimable balances alongside recent transactions, open offers, and account details.                                                                                                                                        |
| `GET /account/:id/claimable-balances/eligible` | Evaluates every claimable balance where the account is a claimant and categorizes each one as **eligible** (claimable right now), **not yet claimable** (a future time predicate has not been met), or **expired** (a deadline predicate has passed). Also listed in the [Account API reference table](#account). |

Use the `/claimable-balances/eligible` endpoint to build dashboards that show users exactly which funds are available to claim today and which are still locked. The API handles predicate evaluation server-side, so clients do not need to implement their own predicate logic.

---

## Understanding Liquidity Pools

Stellar's Liquidity Pools are automated market makers (AMMs) that enable decentralized asset swaps. This guide explains how pools work, how liquidity providers earn fees, and the fundamental concepts behind pool mechanics.

### What is a Liquidity Pool?

A liquidity pool is a smart ledger contract that holds equal-value reserves of two assets and facilitates swaps between them. Instead of relying on a central order book operator, the pool uses an automated pricing algorithm to execute trades and reward liquidity providers.

**Key characteristics:**
- Holds two assets in a **constant product invariant**: the product of the two reserve amounts remains constant before and after each swap.
- Issues **pool share tokens** to liquidity providers, representing fractional ownership of both reserves.
- Charges a **trading fee** (typically 0.3%) on every swap, which accrues to share holders.
- Operates on Stellar's native ledger without requiring external oracles or complicated governance.

### Pool Shares and Ownership

When you deposit assets into a liquidity pool, you receive **pool share tokens** proportional to your contribution. These shares represent your ownership stake in both reserves.

**Example:**
If you deposit 1,000 XLM and 50,000 USDC into an empty pool, you receive 7,071 pool shares (calculated as $\sqrt{1000 \times 50000}$). Your ownership is 100% of the pool. If you later withdraw your shares, you receive your proportional share of both reserves plus any fees earned.

If the pool price changes and another user deposits at a different ratio, your percentage ownership dilutes — but the total value of your shares typically increases because of accumulated fees.

### Reserve Ratios and the 50/50 Rule

Stellar liquidity pools maintain a **50/50 reserve ratio** by value. This means the total value of reserve A should equal the total value of reserve B at all times.

When a user swaps one asset for another, the pool adjusts prices according to the constant product formula, driving the ratio back toward 50/50. This self-correcting mechanism ensures the pool remains balanced and prevents depletion of either reserve.

**Why 50/50?**
- Minimizes impermanent loss for liquidity providers by keeping prices stable.
- Ensures neither reserve can be exhausted by extreme trades.
- Creates natural price discovery through the swap mechanism.

### Fee Mechanics

Every swap in a liquidity pool incurs a **trading fee**, typically **0.3%** (expressed as 30 basis points). This fee is taken from the input amount and distributed to all pool share holders in proportion to their ownership.

**Example:**
If you hold 10% of a pool's shares and the pool earns 100 USDC in fees over a period, you automatically receive 10 USDC when you withdraw or check your position. Fees are not claimed separately — they accrue directly to your share's proportional value.

The fee mechanism incentivizes liquidity provision: share holders earn passive income simply by holding their shares and allowing others to trade through the pool.

### Liquidity Pool Endpoints in StellarKit API

StellarKit API provides several endpoints to interact with and analyze liquidity pools:

| Endpoint                                  | Description                                                                                                     |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `GET /liquidity-pools`                    | Retrieves a paginated list of liquidity pools with normalized reserve details and fee information. Supports `limit` (1–100), `cursor` (Horizon paging token), `page` (1-based convenience pagination), `order` (`asc`/`desc`), and `fresh=true` to bypass the cache. |
| `GET /liquidity-pools/:id`                | Fetches detailed information about a specific pool, including reserves, share count, and fee basis points.      |
| `GET /account/:id/pool-positions`         | Returns all liquidity pool positions for an account with calculated share values and equivalent reserves.       |
| `GET /dex/pool-share-value/:poolId/:shares` | Calculates the equivalent value of a specific number of pool shares in both reserve assets.                    |

Use these endpoints to build pool analysis dashboards, calculate LP returns, and help users decide when to provide or withdraw liquidity.

---

## API Overview

### `GET /`

Returns a list of available API endpoints and a brief description.

### `GET /health`

Returns basic service health status.

### `GET /network-status`

Returns current Stellar network information, latest ledger data, fee settings, and protocol version.

### `GET /fee-estimate`

Calculates a fee estimate for a transaction using the current network base fee and requested operation count.

### `GET /account/:id`

Fetches account details, balances, signers, thresholds, flags, and spendable balance for the given Stellar public key.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN"
```

### `GET /account/:id/balances`

Returns account balance details for XLM and all non-native assets.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/balances"
```

### `GET /account/:id/native-balance`

Returns only the native XLM balance with buying and selling liabilities.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/native-balance"
```

### `GET /account/:id/sequence`

Returns the current sequence number for an account.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/sequence"
```

### `GET /account/:id/age`

Returns account age, creation ledger, and maturity category.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/age"
```

### `GET /account/:id/trustlines`

Returns all trustlines for the account with TOML metadata resolved from the issuer's home domain. Filter by asset code with `?assetCode=`, or by sponsorship status with `?sponsored=`.

| Param | Type | Required | Default | Description |
| ----- | ---- | -------- | ------- | ----------- |
| `assetCode` | string | No | None | Case-insensitive asset code filter. |
| `sponsored` | boolean | No | None | `true` returns only trustlines sponsored by another account; `false` returns only unsponsored trustlines. Omitted returns all. |

```bash
# All trustlines
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/trustlines"

# Filter to USDC only
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/trustlines?assetCode=USDC"

# Only sponsored trustlines
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/trustlines?sponsored=true"
```

### `GET /account/:id/summary`

Returns a compact account summary suitable for dashboards and quick views.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/summary"
```

### `GET /account/:id/payments`

Lists payments and asset transfers for the account.

| Param | Type | Required | Default | Description |
| ----- | ---- | -------- | ------- | ----------- |
| `limit` | integer | No | `20` | Maximum number of payment records to return per page. |
| `cursor` | string | No | None | Horizon pagination cursor from a previous response. |
| `order` | string | No | `desc` | Sort order for results: `asc` or `desc`. |
| `assetCode` | string | No | None | Case-insensitive asset code filter that matches all issuers for that code. |
| `assetIssuer` | string | No | None | Asset issuer filter used only when `assetCode` is also provided; by itself it has no effect. |

```bash
# Latest 20 payments
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/payments"

# First 10 payments in ascending order (oldest first)
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/payments?limit=10&order=asc"

# Filter to USDC payments only
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/payments?assetCode=USDC"

# Paginate to the next page using a cursor
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/payments?limit=20&cursor=163305704040034305"
```

### `GET /account/:id/funded-accounts`

Lists accounts created by this account through `create_account` operations. Each entry includes `address`, seven-decimal `startingBalanceXLM`, ISO 8601 `createdAt`, and `transactionHash`; `totalStartingBalanceXLM` sums only entries on the returned page. Supports the standard `limit`, `cursor`, and `order` query parameters. Since Horizon cannot filter operations by type, this route scans at most 10 pages of operations; the top-level `meta.partial` is `true` if the scan cap is reached before the requested page is filled.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/funded-accounts?limit=20&order=desc"
```

### `GET /account/:id/trades`

Returns trades executed by the account on the Stellar DEX.

| Param | Type | Required | Default | Description |
| ----- | ---- | -------- | ------- | ----------- |
| `limit` | integer | No | `20` | Maximum number of trade records to return (max: 200). |
| `cursor` | string | No | None | Horizon pagination cursor from a previous response. |
| `order` | string | No | `desc` | Sort direction: `asc` (oldest first) or `desc` (newest first). |
| `fresh` | boolean | No | `false` | Set to `true` to bypass the server-side cache. |

```bash
# Latest trades (newest first)
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/trades"

# Oldest trades first
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/trades?order=asc"

# Paginate through trades
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/trades?limit=50&order=desc&cursor=163305704040034305"

# Bypass cache for live data
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/trades?fresh=true"
```

### `GET /account/:id/offers`

Returns open DEX offers for the account.

```bash
# Open offers (default limit 20)
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/offers"

# Paginate with a larger limit
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/offers?limit=50"
```

### `GET /account/:id/offer-history`

Returns historical offer operations (create, update, delete) for the account.

```bash
# Most recent offer history
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/offer-history"

# Oldest first
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/offer-history?order=asc&limit=50"
```

### `GET /account/:id/risk-score`

Returns a computed risk score and contributing factors for the account.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/risk-score"
```

### `GET /account/:id/inactivity`

Returns days since the account's last transaction and a status label (`active`, `idle`, or `dormant`).

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/inactivity"
```

### `GET /account/:id/analytics`

Returns basic account activity analytics derived from the account's transaction history. Includes the total number of successful transactions, average transactions per day over the account's active period, and first/last seen timestamps.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/analytics"
```

### `GET /account/:id/subentry-health`

Returns subentry usage, remaining capacity, and a warning level when approaching the protocol limit.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/subentry-health"
```

### `GET /account/:id/sponsorship`

> **Note:** Both `/sponsorship` and `/sponsorships` will be consolidated in a future release (issue #19). For new integrations, prefer `/sponsorships` — it returns a more structured response.

Returns sponsorship relationships — entries on this account sponsored by others, and accounts this account is sponsoring. The response includes a flat `sponsoredEntries` array (each entry has `type`, `sponsor`, and `reserveAmount`) and an `accountsSponsoring` array of account IDs this account sponsors. Use this endpoint for audit or billing workflows where you need the raw list of sponsored ledger entries.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/sponsorship"
```

### `GET /account/:id/sponsorships`

> **Preferred endpoint.** Will be consolidated with `/sponsorship` in a future release (issue #19).

Returns a typed sponsorship summary with `sponsoredBy` and `sponsoring` arrays. Each `sponsoredBy` entry includes a `type`, `address`, `sponsor`, and `reserveAmount`. Unlike `/sponsorship`, this endpoint organises results into distinct typed arrays making it easier to filter by entry type (trustline, signer, data entry, offer) and to display sponsorship direction clearly in a UI.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/sponsorships"
```

### `GET /account/:id/freeze-status/:assetCode/:assetIssuer`

Checks whether a specific asset trustline is frozen or partially frozen on the account.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/freeze-status/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"
```

### `GET /account/:id/can-receive/:assetCode/:assetIssuer`

Checks whether the account can currently receive a specific asset (trustline exists, is authorized, and has available capacity).

```bash
# Check for USDC
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/can-receive/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"

# Check for native XLM
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/can-receive/XLM/native"
```

### `GET /account/:id/volume`

Returns transaction volume broken down by asset over the last N days (default: 30, max: 90).

```bash
# Last 30 days (default)
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/volume"

# Last 7 days
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/volume?days=7"
```

### `GET /account/:id/pool-positions`

Returns all liquidity pool positions for the account with calculated share values and equivalent reserves.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/pool-positions"
```

### `GET /account/:id/counterparties`

Returns the most frequent payment counterparties for the account.

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/counterparties"
```

### `GET /account/:id/transactions/search`

Searches transaction history filtered by memo content.

```bash
# Search by text memo
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/transactions/search?memo=invoice-123"

# Search by numeric ID memo
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/transactions/search?memo=987654321&memo_type=id"
```

### `POST /account/:id/multisig-plan`

Calculates the minimal signer combinations needed to meet each threshold.

```bash
curl -X POST "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/multisig-plan" \
  -H "Content-Type: application/json" \
  -d '{"availableSigners": ["GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"]}'
```

### `GET /transactions/:id`

Retrieves transaction history for an account, with pagination.

### `GET /transactions/:id/operations`

Retrieves operation history for an account, with pagination.

### `POST /transactions/batch-status`

Checks the confirmation status of up to 20 transaction hashes in a single request. All Horizon lookups are performed in parallel. Each hash in the response includes a `found` flag; when `found` is `true` the entry also carries `successful`, `ledger`, `createdAt`, and `fee`.

**Request body:**

```json
{
  "hashes": [
    "6bc97b244e4eff6e3a1c82e4bab89f6e6b6a3a1e5e6b7e8f9a0b1c2d3e4f5a6b",
    "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2"
  ]
}
```

**curl example:**

```bash
curl -X POST "http://localhost:3000/transactions/batch-status" \
  -H "Content-Type: application/json" \
  -d '{
    "hashes": [
      "6bc97b244e4eff6e3a1c82e4bab89f6e6b6a3a1e5e6b7e8f9a0b1c2d3e4f5a6b",
      "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2"
    ]
  }'
```

**Sample response:**

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "hash": "6bc97b244e4eff6e3a1c82e4bab89f6e6b6a3a1e5e6b7e8f9a0b1c2d3e4f5a6b",
        "found": true,
        "successful": true,
        "ledger": 52834901,
        "createdAt": "2026-09-20T14:32:11Z",
        "fee": "100"
      },
      {
        "hash": "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
        "found": false
      }
    ],
    "total": 2
  }
}
```

**Key points:**
- Body: `hashes` — array of 64-character hex transaction hashes, maximum 20 per request.
- Returns `400` if more than 20 hashes are supplied or any hash is not a valid 64-character hex string.
- When `found: false` the hash was not found on the network (unconfirmed or invalid).
- Per-hash `fee` is in stroops (100 stroops = 0.0000100 XLM).

### `GET /asset/:code/:issuer`

Returns metadata and statistics for a specific Stellar asset.

### `GET /asset/search?code=:code`

Searches for assets by code and returns matching results, including issuer details.

---

## Common Horizon Errors

These are common Horizon transaction and operation result codes developers may see when submitting transactions to the Stellar network.

| Error code            | Meaning                                                                                         | How to fix it                                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `tx_bad_seq`          | The transaction sequence number does not match the account's current sequence number.           | Reload the source account from Horizon before building the transaction, then rebuild and sign it with the latest sequence number.    |
| `tx_insufficient_fee` | The transaction fee is too low for the number of operations or current network conditions.      | Increase the transaction fee, use the current base fee from Horizon, and multiply it by the number of operations in the transaction. |
| `op_no_trust`         | The destination account does not have a trustline for the asset being sent.                     | Have the destination account create a trustline for the asset before sending the payment.                                            |
| `op_line_full`        | The destination trustline exists but does not have enough remaining limit to receive the asset. | Ask the destination account to raise its trustline limit or reduce the payment amount.                                               |
| `op_no_destination`   | The destination account does not exist on the network.                                          | Create the account first with a `createAccount` operation, or confirm the destination public key is correct.                         |
| `tx_bad_auth`         | The transaction is missing a required signature or has an invalid signature.                    | Sign with every required signer for the source account and operations, and confirm the correct network passphrase is used.           |
| `op_underfunded`      | The source account does not have enough funds to complete the operation.                        | Add funds to the source account, reduce the operation amount, or account for fees and minimum reserve requirements.                  |
| `op_low_reserve`      | The operation would leave the account below its required minimum XLM reserve.                   | Keep more XLM in the account, remove unused subentries, or reduce the operation so the account stays above minimum reserve.          |

---

## Response Structure

All StellarKit API endpoints follow a standardized JSON response envelope. This ensures developers know exactly what structure to expect from every API call, whether it succeeds or fails.

### Success Response Envelope

Every successful response includes the following structure:

```json
{
  "success": true,
  "data": {},
  "meta": {}
}
```

**Fields:**

- `success` **(boolean)**: Always `true` for successful responses.
- `data` **(object)**: The actual response payload. Structure varies by endpoint.
- `meta` **(object)**: Optional metadata about the response, such as pagination information.

#### Non-Paginated Success Example

```json
{
  "success": true,
  "data": {
    "accountId": "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN",
    "sequence": "12345678",
    "xlm": {
      "balance": "100.0000000",
      "minimumBalance": "1.0000000",
      "spendableBalance": "99.0000000"
    }
  },
  "meta": {}
}
```

#### Paginated Success Example

When an endpoint returns paginated results, the `meta` field includes pagination details:

```json
{
  "success": true,
  "data": [
    {
      "id": "txn_001",
      "type": "payment",
      "amount": "50.0000000"
    },
    {
      "id": "txn_002",
      "type": "payment",
      "amount": "25.5000000"
    }
  ],
  "meta": {
    "cursor": "eyJpZCI6InR4bl8wMDIifQ==",
    "limit": 10,
    "order": "desc"
  }
}
```

### Error Response Envelope

When an error occurs, the response structure differs:

```json
{
  "success": false,
  "error": {
    "type": "AccountNotFound",
    "message": "Account does not exist on the Stellar network"
  }
}
```

**Fields:**

- `success` **(boolean)**: Always `false` for error responses.
- `error.type` **(string)**: A machine-readable error code for programmatic handling (e.g., `AccountNotFound`, `InvalidAccountId`, `ValidationError`).
- `error.message` **(string)**: A human-readable error message describing what went wrong.

#### Error Response Example

```json
{
  "success": false,
  "error": {
    "type": "ValidationError",
    "message": "Invalid Stellar account ID. Must be a valid public key starting with 'G'."
  }
}
```

---

## Request Tracing with X-Request-ID

Every request to StellarKit API is assigned a unique identifier for tracing and debugging purposes. This header helps you correlate requests with server logs, monitor application performance, and troubleshoot issues across distributed systems.

### What is X-Request-ID?

The `X-Request-ID` header is a unique identifier attached to every API request. It serves three primary purposes:

1. **Request Correlation**: Link requests across multiple services and systems using a common identifier.
2. **Debugging**: Find specific requests in server logs by searching for the request ID.
3. **Monitoring**: Track request flow through your application architecture and identify bottlenecks.

### How X-Request-ID Works

**If you send a custom request ID:**
- StellarKit API uses the `X-Request-ID` value you provide in your request.
- The same ID is returned in the response header.
- Useful for correlating API calls with your internal logging or tracing systems.

**If you don't send a request ID:**
- StellarKit API automatically generates a UUID v4 (e.g., `550e8400-e29b-41d4-a716-446655440000`).
- The generated ID is returned in the response header.
- You can extract and log this ID for future reference.

### Sending a Custom Request ID

To send a custom request ID, include the `X-Request-ID` header in your request:

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN" \
  -H "X-Request-ID: my-request-001"
```

The custom ID can be any non-empty string (UUID, alphanumeric, or any format you prefer).

### Reading the Generated or Echoed Request ID

Every response includes the `X-Request-ID` header. Extract it from the response headers to log, trace, or correlate with other systems:

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN" \
  -i
```

Response (headers shown):
```http
HTTP/1.1 200 OK
Content-Type: application/json
X-Request-ID: 550e8400-e29b-41d4-a716-446655440000
...

{
  "success": true,
  "data": { ... }
}
```

### Practical Examples

#### Example 1: Send a Custom Request ID and Verify It

```bash
curl -X GET "http://localhost:3000/network-status" \
  -H "X-Request-ID: my-health-check-001" \
  -H "Accept: application/json"
```

Response headers:
```http
X-Request-ID: my-health-check-001
```

The server echoes back your custom ID, which you can log for correlation with your application logs.

#### Example 2: Extract Auto-Generated Request ID from Response

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN" \
  -s -i | grep X-Request-ID
```

Output:
```
X-Request-ID: a1b2c3d4-e5f6-47g8-h9i0-j1k2l3m4n5o6
```

Save this ID in your logs for debugging later.

#### Example 3: Using X-Request-ID with JavaScript/Node.js

```javascript
const axios = require('axios');

async function fetchAccountWithTracing() {
  const requestId = 'my-custom-trace-' + Date.now();
  
  try {
    const response = await axios.get(
      'http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN',
      {
        headers: {
          'X-Request-ID': requestId
        }
      }
    );
    
    // Extract the request ID from response headers
    const responseRequestId = response.headers['x-request-id'];
    console.log('Request ID:', responseRequestId);
    console.log('Account data:', response.data);
  } catch (error) {
    console.error('Error:', error.message);
  }
}

fetchAccountWithTracing();
```

### Use Cases

| Use Case | Example |
| --- | --- |
| **Distributed tracing** | Pass the same request ID across multiple microservices to trace a user action end-to-end. |
| **Log correlation** | Log the request ID alongside your application events, then search server logs by ID to reconstruct the full request flow. |
| **Support debugging** | When a user reports a problem, ask for the request ID from their client and search the API logs for that ID to understand what happened. |
| **Monitoring dashboards** | Aggregate request IDs in your monitoring system to track request latency, success rates, and error patterns over time. |
| **Rate limiting analysis** | Use request IDs to identify which requests contributed to hitting a rate limit and when they occurred. |

### Best Practices

- **Always log the request ID**: Include the `X-Request-ID` from the response in your application logs. This makes troubleshooting significantly easier.
- **Use meaningful custom IDs**: If you send a custom request ID, use a format that makes sense in your logging context (e.g., `user-123-action-456`).
- **Correlate across services**: In a microservices architecture, propagate the same `X-Request-ID` to downstream API calls so you can trace the entire flow.
- **Attach to error reports**: When reporting bugs or API errors, always include the `X-Request-ID` so engineers can look up the exact request in the logs.

---

## Pagination Guide

Several endpoints in the StellarKit API return lists of records and support cursor-based pagination. This allows clients to fetch large datasets efficiently in smaller chunks.

### Query Parameters

When querying a paginated endpoint, the following optional parameters can be used:

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `limit` | number | `10` | The maximum number of records to return in a single page (Max 200, except `/account/:id/timeline` which has a max of 50). |
| `order` | string | `desc` | The chronological sorting order of the records: `desc` (newest first) or `asc` (oldest first). *(Not supported by `/account/:id/timeline`)*. |
| `cursor` | string | — | A pointer to a specific location in the dataset from which to resume fetching. |

### How Cursor-based Pagination Works

1. **Initial Request**: Make a request to a paginated endpoint without specifying a `cursor`. You can optionally set the `limit` and `order` parameters.
2. **Metadata Inspection**: The successful response contains a `meta` object.
   - If `nextCursor` has a string value (and `hasMore` is `true`), there is more data available.
   - If `nextCursor` is `null` (or not present), you have reached the end of the dataset.
3. **Subsequent Request**: To fetch the next page of results, make the same API call but include the `nextCursor` value as the `cursor` query parameter.

### Step-by-Step Example

Below is a step-by-step example showing how to paginate through transaction history for an account.

#### Step 1: Fetch the first page
Request a page of transactions with a `limit` of 2:
```http
GET /transactions/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN?limit=2
```

Response:
```json
{
  "success": true,
  "data": [
    {
      "id": "51234567-001",
      "hash": "8f8c4bc6f...",
      "ledger": 51234567,
      "createdAt": "2026-05-29T12:00:00Z",
      "sourceAccount": "GAAZI4..."
    },
    {
      "id": "51234566-002",
      "hash": "4a3b8cd12...",
      "ledger": 51234566,
      "createdAt": "2026-05-29T11:58:00Z",
      "sourceAccount": "GAAZI4..."
    }
  ],
  "meta": {
    "count": 2,
    "limit": 2,
    "order": "desc",
    "nextCursor": "51234566-002",
    "hasMore": true
  }
}
```

#### Step 2: Fetch the next page using the cursor
Extract `"nextCursor": "51234566-002"` from the first response and send it as the `cursor` query parameter:
```http
GET /transactions/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN?limit=2&cursor=51234566-002
```

Response:
```json
{
  "success": true,
  "data": [
    {
      "id": "51234560-001",
      "hash": "1d2e3f4a...",
      "ledger": 51234560,
      "createdAt": "2026-05-29T11:45:00Z",
      "sourceAccount": "GAAZI4..."
    }
  ],
  "meta": {
    "count": 1,
    "limit": 2,
    "order": "desc",
    "nextCursor": null,
    "hasMore": false
  }
}
```
Since `nextCursor` is `null` and `hasMore` is `false`, the client knows that there are no additional records to fetch.

### Paginated Endpoints

The following StellarKit API endpoints support cursor-based pagination:

* **`GET /transactions/:id`**: Returns paginated transaction history for an account.
* **`GET /transactions/:id/operations`**: Returns paginated operation history for an account.
* **`GET /account/:id/payments`**: Returns paginated payment and create_account operations for an account.
* **`GET /account/:id/funded-accounts`**: Returns accounts created by the account, with pagination metadata and a partial-result indicator when the 10-page Horizon scan cap is reached.
* **`GET /account/:id/timeline`**: Returns a unified chronological timeline of events for an account.
* **`GET /account/:id/transactions/search`**: Searches transaction history filtered by memo content.
* **`GET /asset/:code/:issuer/holders`**: Returns accounts holding a trustline for a specific asset.

---

## Asset Format Reference

Stellar represents assets in different formats depending on the context. This reference explains how native and non-native assets are formatted in API responses and request parameters.

### Native XLM Representation

XLM, the native asset of Stellar, is represented in one of two ways:

**In most API responses:**
```json
{
  "asset_type": "native"
}
```

**In CODE:ISSUER format (used in DEX and path endpoints):**
```
XLM:native
```

The keyword `native` is always used in place of an issuer for XLM, since XLM has no issuer — it is the platform's native currency.

### Alphanum4 Format

Assets with 4-character or shorter codes are formatted as **alphanum4**. Examples include USD, EUR, CNY, and custom codes like JPY or EURT.

**In API responses:**
```json
{
  "asset_type": "credit_alphanum4",
  "asset_code": "USD",
  "asset_issuer": "GBUQWP3BOUZX34ULNQG23RQ6F4BVWCIYU2IYLLU2DENJCAHE4WREQDFT"
}
```

**In CODE:ISSUER format:**
```
USD:GBUQWP3BOUZX34ULNQG23RQ6F4BVWCIYU2IYLLU2DENJCAHE4WREQDFT
```

### Alphanum12 Format

Assets with codes longer than 4 characters (up to 12) are formatted as **alphanum12**. Examples include yXLM, abcdef123xyz, and longer custom asset codes.

**In API responses:**
```json
{
  "asset_type": "credit_alphanum12",
  "asset_code": "yXLM",
  "asset_issuer": "GARDNV3Q7YGH5JEKUJE2QG7MEMBZA47GYUYFQ6EVJYY3YKGU6EBQABE"
}
```

**In CODE:ISSUER format:**
```
yXLM:GARDNV3Q7YGH5JEKUJE2QG7MEMBZA47GYUYFQ6EVJYY3YKGU6EBQABE
```

### Common Asset Examples

| Asset | CODE:ISSUER Format | Description |
| --- | --- | --- |
| **XLM (Native)** | `XLM:native` | Stellar's native asset |
| **USDC (USD Coin)** | `USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` | Stablecoin issued by Circle |
| **yXLM (Yield XLM)** | `yXLM:GARDNV3Q7YGH5JEKUJE2QG7MEMBZA47GYUYFQ6EVJYY3YKGU6EBQABE` | Yield-bearing XLM wrapper |
| **EUR (Euro)** | `EUR:GBUQWP3BOUZX34ULNQG23RQ6F4BVWCIYU2IYLLU2DENJCAHE4WREQDFT` | Fiat-backed asset |
| **BTC (Bitcoin)** | `BTC:GATEMHCCKCY67ZUCKTROYN24ZYT5GK4EQZ65JJLDHKHRUZI3EUEKMTCH` | Bitcoin-backed asset |

### Using Asset Formats in API Requests

**DEX Endpoints:**
When querying DEX endpoints like `/dex/depth`, `/dex/spread`, `/dex/price`, or `/dex/imbalance`, use the CODE:ISSUER format as path parameters:

```
GET /dex/depth/XLM:native/USDC:GBBD47IF...
GET /dex/spread/XLM:native/USDC:GBBD47IF...
GET /dex/spread/yXLM:GARDN.../USDC:GBBD...
GET /dex/price/XLM:native/USDC:GBBD47IF...?amount=100
```

**Asset Lookup Endpoints:**
When querying specific asset information via `/asset/:code/:issuer`, use the path parameters directly:

```
GET /asset/USDC/GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
GET /asset/yXLM/GARDNV3Q7YGH5JEKUJE2QG7MEMBZA47GYUYFQ6EVJYY3YKGU6EBQABE
```

---

## Stellar Memo Types Reference

Stellar transactions can include an optional memo field to help identify and organize payments. Each memo type serves a specific use case, and understanding when to use each type is important for building reliable payment systems.

### MEMO_NONE

**Max Size:** N/A (no memo)

**Use Case:**
No memo is attached to the transaction. Use this when the transaction is self-documenting or when no reference is needed. Most system-to-system transfers or internal account movements use MEMO_NONE.

**Example:**
```
Transfer: Internal wallet sweep between accounts
```

### MEMO_TEXT

**Max Size:** 28 bytes (approximately 28 ASCII characters)

**Use Case:**
Attach human-readable text that describes the transaction purpose. Common for payment references, invoice numbers, order IDs, or short descriptions. Useful for customer support and transaction reconciliation.

**Example:**
```
memo: "INV-2024-0512"
memo: "Salary June 2024"
memo: "Airbot withdrawal"
```

### MEMO_ID

**Max Size:** 64-bit unsigned integer (0 to 18,446,744,073,709,551,615)

**Use Case:**
Attach a numeric identifier to a transaction. Use this when you want to reference a specific transaction against a numeric database ID or unique number. Many payment processors use memo IDs to link blockchain transactions to internal records.

**Example:**
```
memo_id: 123456789        // Links to customer ID in payment processor
memo_id: 987654321        // References an internal invoice number
memo_id: 1234567890123456 // Unique transaction identifier
```

### MEMO_HASH

**Max Size:** 32 bytes (SHA-256 hash digest)

**Use Case:**
Attach a cryptographic hash to represent a document, contract, or data commitment. Use this when you need to prove a transaction relates to specific data without disclosing the data itself, or when you want to anchor a transaction to a specific document hash.

**Example:**
```
memo_hash: "8f7c4b8c3f8c9e7f4c1a2b3c4d5e6f7g"  // Hash of a contract
memo_hash: "sha256(order_data)"                 // Hash of order details
```

### MEMO_RETURN

**Max Size:** 32 bytes (return hash for payment errors)

**Use Case:**
Used by receivers to send a payment back to the sender, typically when a payment cannot be processed. The memo_return value echoes the hash from the original transaction. This is most common in automated return/refund flows.

**Example:**
```
Original transaction memo_hash: "abc123def456"
Return transaction memo_return: "abc123def456"  // Echoes original to link refund
```

### Choosing a Memo Type

Use this decision tree to select the right memo type for your use case:

| Scenario | Recommended Type | Reason |
| --- | --- | --- |
| No reference needed | MEMO_NONE | Simplest, no overhead |
| Readable invoice or order reference | MEMO_TEXT | Human-friendly, easy to track |
| Link to numeric database ID | MEMO_ID | Efficient, indexed database lookups |
| Cryptographic proof of document | MEMO_HASH | Immutable, non-repudiable commitment |
| Automated refund or return flow | MEMO_RETURN | Tracks original transaction |

### Querying Transactions by Memo

Use the `GET /account/:id/transactions/search` endpoint to find transactions by memo content. The endpoint supports filtering by memo type:

```
GET /account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/transactions/search?memo=INV-2024-0512&memo_type=text
GET /account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/transactions/search?memo=123456789&memo_type=id
```

Also use the `GET /utils/memo` endpoint to decode raw memo data from transaction responses:

```
GET /utils/memo?memo=SGVsbG8gV29ybGQ=&memo_type=text
```

---

## Example Responses

### Health

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "service": "StellarKit API",
    "version": "1.0.0",
    "timestamp": "2024-07-01T12:00:00.000Z",
    "network": "testnet",
    "uptimeSeconds": 42,
    "nodeVersion": "v20.11.0",
    "startedAt": "2024-07-01T11:59:18.000Z",
    "horizon": {
      "status": "ok",
      "responseTimeMs": 45,
      "network": "testnet"
    }
  }
}
```

> **Note:** The `version` field is read dynamically from `package.json` at runtime. The value shown above reflects the current release and will update automatically with each new version.

### Network Status

```json
{
  "success": true,
  "data": {
    "network": "testnet",
    "latestLedger": {
      "sequence": 123456,
      "closedAt": "2024-07-01T12:00:00Z",
      "transactionCount": 42,
      "operationCount": 89
    },
    "fees": {
      "baseFeeInStroops": 100,
      "baseFeeInXLM": "0.0000100"
    },
    "protocol": {
      "version": 21
    }
  }
}
```

### Fee Estimate

```json
{
  "success": true,
  "data": {
    "operationCount": 3,
    "perOperation": {
      "economy": { "stroops": 100, "xlm": "0.0000100" },
      "standard": { "stroops": 200, "xlm": "0.0000200" },
      "priority": { "stroops": 500, "xlm": "0.0000500" }
    },
    "totalFee": {
      "economy": { "stroops": 300, "xlm": "0.0000300" },
      "standard": { "stroops": 600, "xlm": "0.0000600" },
      "priority": { "stroops": 1500, "xlm": "0.0001500" }
    }
  }
}
```

### `GET /fee-estimate`

Fetch fee tiers for a transaction, optionally requesting fresh Horizon data.

```bash
curl -X GET "http://localhost:3000/fee-estimate?operations=3&fresh=true"
```

```json
{
  "success": true,
  "data": {
    "operationCount": 3,
    "perOperation": {
      "economy": { "stroops": 100, "xlm": "0.0000100" },
      "standard": { "stroops": 200, "xlm": "0.0000200" },
      "priority": { "stroops": 500, "xlm": "0.0000500" }
    },
    "totalFee": {
      "economy": { "stroops": 300, "xlm": "0.0000300" },
      "standard": { "stroops": 600, "xlm": "0.0000600" },
      "priority": { "stroops": 1500, "xlm": "0.0001500" }
    },
    "networkStats": {
      "lastLedgerBaseFee": 100,
      "ledgerCapacityUsage": "0.72",
      "p50": "200",
      "p95": "500"
    },
    "recommendation": "Standard tier is recommended for moderate congestion."
  }
}
```

### `GET /fee-estimate/surge-status`

Check whether the network is currently in a fee surge period.

```bash
curl -X GET "http://localhost:3000/fee-estimate/surge-status"
```

```json
{
  "success": true,
  "data": {
    "isSurging": false,
    "avgCapacityUsage": 0.43,
    "ledgersAnalyzed": 10,
    "suggestedFee": 100,
    "suggestedFeeInXLM": "0.0000100",
    "recommendation": "Network is operating normally with low congestion.",
    "currentNetworkStats": {
      "lastLedgerBaseFee": 100,
      "ledgerCapacityUsage": "0.43",
      "p50Fee": "200",
      "p95Fee": "500"
    }
  }
}
```

### `GET /fee-estimate/trends`

Analyze fee trends across the last 50 ledgers.

```bash
curl -X GET "http://localhost:3000/fee-estimate/trends"
```

```json
{
  "success": true,
  "data": {
    "ledgersAnalyzed": 50,
    "avgBaseFee": 120.34,
    "minBaseFee": 100,
    "maxBaseFee": 500,
    "avgCapacityUsage": 0.65,
    "trend": "rising",
    "recommendation": "Fees are trending upward. Consider submitting time-sensitive transactions soon or use the priority tier."
  }
}
```

---

## Understanding Stellar Fees

Stellar fees are paid in tiny units of XLM called stroops. One XLM equals 10,000,000 stroops, so a fee of 100 stroops is 0.0000100 XLM. Horizon and the Stellar protocol often report fees in stroops because they are exact integers, while wallets and user interfaces usually display the same value as XLM.

Every transaction starts with a base fee per operation. If a transaction contains three operations and the base fee is 100 stroops, the minimum fee is 300 stroops. When the network has spare capacity, transactions that pay the base fee are usually enough. When many transactions are competing for ledger space, Stellar uses surge pricing: transactions that offer higher fees are more likely to be included first.

Capacity usage is the practical signal to watch. Low usage means an economy fee can keep costs minimal. Moderate usage is a good time to choose the standard tier for a stronger chance of timely inclusion. High usage or time-sensitive flows, such as checkout, swaps, or account setup, may need the priority tier so the transaction competes better during surge pricing.

Use the `GET /fee-estimate` endpoint before submitting transactions. It returns economy, standard, and priority fee tiers in both stroops and XLM, already multiplied by the requested operation count, so clients can choose the lowest fee that still fits their urgency.

---

## Understanding XDR

XDR (External Data Representation) is the binary serialization format Stellar uses to encode transactions, operations, and results on the ledger. Every transaction that is built, signed, and submitted to the network is serialized into XDR before it travels anywhere. Horizon stores and returns this serialized form alongside the human-readable fields in its responses.

In practice, XDR looks like a long Base64-encoded string — for example:

```
AAAAAgAAAAA1YmS1mXvUjD7Zq0L0m3i4XN6T8z7j8X7X8X7X8X7XAAAAZAAA...
```

It is compact and deterministic, which makes it ideal for signing and network transmission, but it is not human-readable on its own. That is why a decoder is useful during development.

### Where XDR Appears in API Responses

You will encounter XDR fields in several places across the StellarKit API:

| Field             | Endpoint                                                        | Description                                                                                                                                                          |
| ----------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `envelopeXdr`     | `GET /transactions/:id`, `GET /account/:id/transactions/search` | The full signed transaction envelope. Contains the transaction body, all operations, and all signatures. This is the exact bytes that were submitted to the network. |
| `envelopeXdr`     | `GET /stream/transactions/:id` (SSE stream)                     | Same envelope data, returned via the streaming transaction formatter.                                                                                                |
| `resultXdr`       | `GET /stream/transactions/:id` (SSE stream)                     | The transaction result as recorded by the ledger. Encodes whether the transaction succeeded and the result code for each operation.                                  |
| `resultMetaXdr`   | `GET /stream/transactions/:id` (SSE stream)                     | Ledger entry changes produced by the transaction — which accounts, trustlines, offers, or data entries were created, updated, or deleted.                            |

### When You Need to Decode XDR

Most of the time you can ignore XDR fields entirely — the API already surfaces the important data (fee, memo, operation count, success status) as plain JSON. XDR becomes relevant when you need to:

- **Inspect raw operations** — verify exactly what operations a transaction contained, including source accounts and parameters not surfaced in the summary fields.
- **Debug failed transactions** — `result_xdr` encodes the precise failure reason for each operation, which is more detailed than the top-level `successful` flag.
- **Audit ledger state changes** — `result_meta_xdr` shows every ledger entry that was modified, useful for reconciliation and auditing.
- **Re-sign or resubmit** — if you need to take an existing envelope, inspect it, and resubmit or modify it, you start from the `envelopeXdr` value.

### Decoding XDR

Use the `POST /utils/decode-xdr` endpoint to convert any Base64-encoded transaction envelope into a readable JSON object. Pass the XDR string in the request body:

```
POST /utils/decode-xdr
Content-Type: application/json

{ "xdr": "AAAAAgAAAAD..." }
```

The response breaks the envelope down into its component parts:

```json
{
  "success": true,
  "data": {
    "sourceAccount": "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN",
    "fee": "100",
    "sequenceNumber": "12345678",
    "memo": { "type": "text", "value": "invoice-123" },
    "timeBounds": null,
    "operations": [
      {
        "type": "payment",
        "destination": "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
        "asset": { "code": "USDC", "issuer": "GA5Z..." },
        "amount": "50.0000000"
      }
    ]
  }
}
```

The decoder accepts `envelopeXdr` values from any StellarKit response and works for both testnet and mainnet transactions.

---

## TypeScript Support

This repository publishes type declarations in `types/index.d.ts`. Use these types to make your client integration type-safe.

### Example

```typescript
import type { AccountResponse, ApiError } from "stellarkit-api";

async function loadAccount(accountId: string) {
  const response = await fetch(`http://localhost:3000/account/${accountId}`);
  const payload = await response.json();

  if (!response.ok) {
    const error = payload as ApiError;
    throw new Error(error.error.message);
  }

  return payload as AccountResponse;
}
```

---

## Development

### Run tests

```bash
npm test
```

### Lint

```bash
npm run lint
npm run lint:fix
```

### Seed testnet data

```bash
npm run seed
```

---

## Contributing

Contributions are welcome! See `CONTRIBUTING.md` for guidelines on pull requests, issue reporting, and code style.

---

## License

This project is licensed under the MIT License.

---

### `GET /account/:id`

Returns full account details for a Stellar public key.

**Example:**

```
GET /account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN
```

**Response:**

```json
{
  "success": true,
  "data": {
    "accountId": "GAAZI4...",
    "sequence": "12345678",
    "xlm": {
      "balance": "100.0000000",
      "minimumBalance": "1.0000000",
      "spendableBalance": "99.0000000"
    },
    "assets": [...],
    "signers": [...],
    "flags": {...}

### Understanding Account Sponsorship

Account sponsorship in Stellar allows one account (the sponsor) to cover the base reserve and associated subentry reserves for ledger entries owned or created for another account. Sponsorship makes it possible for custodial services, marketplaces, or onboarding flows to pay ledger costs on behalf of users while sponsorship is active.

- What it means: sponsorship ties specific ledger entries (accounts, trustlines, signers, data entries, offers, claimable balances, etc.) to a sponsoring account that pays the associated reserve while the sponsorship exists.
- Sponsored reserves: while sponsorship is active, the sponsor is responsible for the base reserve required by those sponsored ledger entries. If sponsorship ends, the sponsored account must meet the reserve requirements itself or the network may require cleanup or disallow some entries.
- Why it exists: to simplify onboarding, reduce friction for new users, and enable managed services to cover ledger costs temporarily or indefinitely.

Using this API:

- Inspect sponsorship relationships using `GET /account/:id/sponsorships` (preferred) or `GET /account/:id/sponsorship`. See the [API reference table](#account) for a comparison of the two endpoints and which to use for new integrations.

Note: This repository documents the sponsorship inspection endpoint; it does not change any runtime behavior or add sponsorship logic.

  }
}
```

---

### `GET /account/:id/pool-positions`

Returns all liquidity pool positions for an account with calculated share values and equivalent reserves.

**Example:**

```
GET /account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/pool-positions
```

**Response:**

```json
{
  "success": true,
  "data": [
    {
      "poolId": "67339253ccd0390f4886b5952d7f8d68f70f61280d908e234190c609c95b6026",
      "shares": "1000.0000000",
      "sharePercent": "5.2500",
      "totalPoolShares": "19047.6190476",
      "reserveA": {
        "asset": "native",
        "totalAmount": "50000.0000000",
        "equivalentAmount": "2625.0000000"
      },
      "reserveB": {
        "asset": "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
        "totalAmount": "50000.0000000",
        "equivalentAmount": "2625.0000000"
      },
      "feeBp": 30,
      "totalTrustlines": 42,
      "lastModifiedLedger": 12345678
    }
  ],
  "meta": {
    "count": 1,
    "accountId": "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN"
  }
}
```

**Key Fields:**

- `shares`: The account's pool share tokens
- `sharePercent`: Percentage of total pool ownership
- `equivalentAmount`: The account's proportional share of each reserve asset
- `feeBp`: Pool fee in basis points (30 = 0.3%)

---

### `GET /account/:id/transactions/search`

Searches transaction history for a Stellar account and filters results by memo content. Useful for developers building payment reference tracking systems.

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `memo` | string | Yes | Memo value to search for |
| `memo_type` | string | No | Filter by memo type: `text`, `id`, `hash`, `return` |
| `limit` | number | No | Number of results (default: 10, max: 200) |
| `cursor` | string | No | Pagination cursor from previous response |
| `order` | string | No | Sort order: `asc` or `desc` (default: `desc`) |

**Example:**

```
GET /account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN/transactions/search?memo=invoice-123
GET /account/GAAZI4.../transactions/search?memo=12345&memo_type=id
```

**Response:**

```json
{
  "success": true,
  "data": [
    {
      "id": "123456789",
      "hash": "abc123...",
      "ledger": 12345678,
      "createdAt": "2024-07-01T12:00:00Z",
      "sourceAccount": "GAAZI4...",
      "fee": {
        "charged": "100",
        "account": "GAAZI4..."
      },
      "feeSummary": {
        "chargedInStroops": 100,
        "chargedInXLM": "0.0000100",
        "perOperationInStroops": 100,
        "perOperationInXLM": "0.0000100"
      },
      "operationCount": 1,
      "memoType": "text",
      "memo": "invoice-123",
      "successful": true,
      "envelopeXdr": "..."
    }
  ],
  "meta": {
    "count": 1,
    "limit": 10,
    "order": "desc",
    "searchQuery": {
      "memo": "invoice-123",
      "memoType": "any"
    },
    "nextCursor": "123456789",
    "hasMore": false
  }
}
```

**Search Behavior:**

- **Text memos**: Case-insensitive substring match (e.g., "inv" matches "invoice-123")
- **ID/Hash/Return memos**: Exact match only
- Transactions with `memo_type: none` are excluded from results
- Only successful transactions are returned

---

### `GET /transactions/:id`

Returns paginated transaction history for an account.

**Query params:**
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `limit` | number | `10` | Number of results (max 200) |
| `order` | string | `desc` | `asc` or `desc` |
| `cursor` | string | — | Pagination cursor from previous response |

---

### `GET /transactions/:id/operations`

Returns paginated operation history for an account. Same query params as above.

---

### `GET /asset/:code/:issuer`

Returns metadata and statistics for a specific Stellar asset.

**Example:**

```
GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
```

---

### `GET /dex/spread/:sellAsset/:buyAsset`

Calculates the bid-ask spread for a trading pair on the Stellar DEX. Helps developers and traders assess market liquidity at a glance.

**Asset Format**: `CODE:ISSUER` (e.g., `XLM:native`, `USDC:GA5Z...`)

**Example:**

```
GET /dex/spread/XLM:native/USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
GET /dex/spread/USDC:GA5Z.../EURC:GB...
```

**Response:**

```json
{
  "success": true,
  "data": {
    "bestBid": {
      "price": "0.0850000",
      "amount": "1000.0000000"
    },
    "bestAsk": {
      "price": "0.0855000",
      "amount": "500.0000000"
    },
    "spreadAbsolute": "0.0005000",
    "spreadPercent": "0.5882",
    "midPrice": "0.0852500",
    "liquidity": "high",
    "orderBookDepth": {
      "bids": 25,
      "asks": 30,
      "totalBidVolume": "50000.0000000",
      "totalAskVolume": "45000.0000000",
      "totalVolume": "95000.0000000"
    }
  }
}
```

**Key Fields:**

- `bestBid`: Highest buy order price and amount
- `bestAsk`: Lowest sell order price and amount
- `spreadAbsolute`: Difference between ask and bid prices
- `spreadPercent`: Spread as percentage of mid price
- `midPrice`: Average of best bid and ask
- `liquidity`: Market depth assessment (high/medium/low)
  - **high**: Total volume ≥ 10,000
  - **medium**: Total volume ≥ 1,000
  - **low**: Total volume < 1,000

**Error Responses:**

- `400`: Invalid asset format
- `404`: No order book exists for trading pair

---

### `GET /asset/:code/:issuer/holders`

Returns paginated accounts holding a trustline for a specific Stellar asset.

**Query params:**
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `limit` | number | `10` | Number of holders (max 200) |
| `order` | string | `desc` | `asc` or `desc` |
| `cursor` | string | — | Pagination cursor from previous response |

**Example:**

```
GET /asset/USDC/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/holders
```

---

### `GET /asset/search?code=:code`

Searches for all assets with a given code across all issuers.

**Example:**

```
GET /asset/search?code=USDC
```

---

## 📡 Streaming & WebSockets

### `WS /stream/ledgers`

Establishes a live, real-time WebSocket connection to stream Stellar ledger updates. As new ledgers are closed on the Stellar blockchain, the API receives them via the Stellar Horizon SDK subscription, parses them, and immediately broadcasts them to connected WebSocket clients.

#### Message Format

Each ledger update is broadcast as a JSON object containing:

```json
{
  "sequence": 51234567,
  "closedAt": "2026-05-26T20:15:00Z",
  "baseFee": 100,
  "transactionCount": 54
}
```

**Fields:**
- `sequence` — The ledger sequence number (incremental counter)
- `closedAt` — ISO 8601 timestamp when the ledger closed
- `baseFee` — Base fee in stroops for transactions in this ledger
- `transactionCount` — Number of successful transactions in this ledger

#### CLI Example (wscat)

Install wscat globally if you don't have it:
```bash
npm install -g wscat
```

Connect to the ledger stream:
```bash
wscat -c ws://localhost:3000/stream/ledgers
```

You'll immediately start receiving live ledger updates as they close on the network.

#### Browser WebSocket API Example

```javascript
const ws = new WebSocket("ws://localhost:3000/stream/ledgers");

ws.onopen = () => {
  console.log("Connected to StellarKit ledger stream!");
};

ws.onmessage = (event) => {
  const ledger = JSON.parse(event.data);
  console.log("New ledger closed:", ledger);
  console.log(`Ledger ${ledger.sequence} closed at ${ledger.closedAt}`);
  console.log(`Transactions: ${ledger.transactionCount}, Base Fee: ${ledger.baseFee} stroops`);
};

ws.onerror = (error) => {
  console.error("WebSocket error:", error);
};

ws.onclose = () => {
  console.log("WebSocket connection closed.");
};
```

#### Node.js Example

```javascript
const WebSocket = require("ws");

const ws = new WebSocket("ws://localhost:3000/stream/ledgers");

ws.on("open", () => {
  console.log("Connected to StellarKit ledger stream!");
});

ws.on("message", (data) => {
  const ledger = JSON.parse(data.toString());
  console.log("New ledger:", ledger);
});

ws.on("error", (error) => {
  console.error("WebSocket error:", error);
});

ws.on("close", () => {
  console.log("Connection closed");
});
```

---

## Development

To create a funded Stellar testnet account for local development/testing, run:

```bash
npm run seed
```

This script:

- generates a new keypair
- funds the public key on Stellar testnet using Friendbot
- prints the public/private keys to the console

**Note:** keep the printed private key secret.

---

## 🧪 Running Tests

```bash
npm test
```

Tests use [Jest](https://jestjs.io/) + [Supertest](https://github.com/ladjs/supertest). Coverage report is generated at `coverage/`.

---

## 🤝 Contributing

Contributions are very welcome! This project participates in the **[Stellar Wave Program on Drips](https://www.drips.network/wave/stellar)** — you can earn rewards for solving open issues.

**To contribute:**

1. Fork the repository
2. Create a feature branch: `git checkout -b feat/your-feature`
3. Commit your changes: `git commit -m "feat: add your feature"`
4. Push and open a Pull Request

Please read [CONTRIBUTING.md](CONTRIBUTING.md) before submitting.

---

## 👥 Community

- [Contributors](CONTRIBUTORS.md) — See everyone who has contributed to StellarKit API
- [Code of Conduct](CODE_OF_CONDUCT.md) — Our community standards

---

## 📁 Project Structure

```
stellarkit-api/
├── docs/                        # Supplementary documentation
├── examples/                    # Runnable usage examples
├── src/
│   ├── config/
│   │   ├── cacheConfig.js       # Cache TTL configuration
│   │   └── stellar.js           # Stellar SDK + Horizon setup
│   ├── middleware/
│   │   ├── apiKeyAuth.js        # API key authentication
│   │   ├── bodySizeLimit.js     # Request body size limiting
│   │   ├── coerceQueryParams.js # Query param type coercion
│   │   ├── contentTypeValidator.js
│   │   ├── errorHandler.js      # Centralised error formatting
│   │   ├── etag.js              # ETag response caching headers
│   │   ├── metricsCollector.js  # Request metrics collection
│   │   ├── normalizeAssetCode.js
│   │   ├── rateLimiter.js       # Rate limiting
│   │   ├── rejectDuplicateQueryParams.js
│   │   ├── requestId.js         # Request ID injection
│   │   ├── requestLogger.js     # HTTP request logging
│   │   ├── restrictHttpMethods.js
│   │   ├── routeCounter.js      # Route hit counter
│   │   ├── sanitize.js          # Input sanitisation
│   │   ├── validateRouteParams.js
│   │   └── webhookSignatureAuth.js
│   ├── routes/
│   │   ├── account.js           # /account endpoints
│   │   ├── account.counterparties.js
│   │   ├── accounts.js          # /accounts bulk endpoints
│   │   ├── accountsBulk.js      # Additional bulk account ops
│   │   ├── asset.js             # /asset endpoints
│   │   ├── assetsOverview.js    # /assets overview
│   │   ├── cacheStats.js        # /cache/stats endpoint
│   │   ├── claimableBalances.js # /claimable-balances endpoints
│   │   ├── dex.js               # /dex endpoints
│   │   ├── feeEstimate.js       # /fee-estimate endpoints
│   │   ├── liquidityPool.js     # /liquidity-pools endpoints
│   │   ├── metrics.js           # /metrics endpoints
│   │   ├── network.js           # /network endpoints
│   │   ├── networkStatus.js     # /network-status endpoint
│   │   ├── soroban.js           # /soroban endpoints
│   │   ├── stellarToml.js       # /stellar-toml endpoint
│   │   ├── stream.js            # /stream SSE endpoints
│   │   ├── transaction.effects.js
│   │   ├── transactions.js      # /transactions endpoints
│   │   ├── utils.js             # /utils endpoints
│   │   └── webhooks.js          # /webhooks endpoints
│   ├── services/
│   │   ├── cache.js             # In-memory cache service
│   │   ├── contractEventPoller.js
│   │   ├── metrics.js           # Metrics aggregation
│   │   ├── trustlineChangeDetector.js
│   │   ├── webhookDelivery.js
│   │   ├── webhookRegistry.js
│   │   ├── webhookService.js
│   │   └── webhookStore.js
│   ├── utils/
│   │   ├── accountAge.js
│   │   ├── asset.js
│   │   ├── assetHelpers.js
│   │   ├── assetToml.js
│   │   ├── cache.js
│   │   ├── contractDeployment.js
│   │   ├── contractSpec.js
│   │   ├── crypto.js
│   │   ├── effectTypes.js
│   │   ├── errors.js
│   │   ├── formatAmount.js
│   │   ├── formatBalance.js
│   │   ├── formatLedgerSequence.js
│   │   ├── formatTransaction.js
│   │   ├── horizonErrors.js
│   │   ├── horizonHealth.js
│   │   ├── horizonStatusMapper.js
│   │   ├── logger.js
│   │   ├── mapAccountTrade.js
│   │   ├── mapFeeEstimate.js
│   │   ├── mapNetworkStatus.js
│   │   ├── memo.js
│   │   ├── operationFormatter.js
│   │   ├── pagination.js
│   │   ├── parseStellarAmount.js
│   │   ├── response.js          # Response helpers
│   │   ├── StellarKitError.js
│   │   ├── toCamelCase.js
│   │   ├── tomlResolver.js
│   │   └── validators.js        # Input validation helpers
│   ├── index.js                 # App entry point
│   └── websocket.js             # WebSocket stream handler
├── tests/
│   ├── integration/             # End-to-end integration tests
│   │   ├── account.test.js
│   │   ├── dex.test.js
│   │   └── network.test.js
│   ├── middleware/              # Middleware unit tests
│   │   ├── contentTypeValidator.test.js
│   │   ├── errorHandler.test.js
│   │   ├── rejectDuplicateQueryParams.test.js
│   │   ├── requestId.test.js
│   │   ├── restrictHttpMethods.test.js
│   │   └── sanitize.test.js
│   ├── routes/                  # Route-level unit tests
│   │   └── feeEstimate.test.js
│   ├── stream/                  # Streaming endpoint tests
│   │   ├── ledgers.test.js
│   │   ├── payments.test.js
│   │   ├── payments.webhook.test.js
│   │   └── transactions.test.js
│   ├── utils/                   # Utility unit tests
│   │   ├── contractDeployment.test.js
│   │   ├── crypto.test.js
│   │   ├── validateCursor.test.js
│   │   └── validators.test.js
│   ├── account.*.test.js        # Account endpoint tests (60+ files)
│   ├── asset.*.test.js          # Asset endpoint tests
│   ├── claimableBalances.*.test.js
│   ├── dex.*.test.js
│   ├── network.*.test.js
│   ├── soroban.*.test.js
│   ├── webhooks.*.test.js
│   ├── api.test.js              # General API smoke tests
│   └── websocket.test.js        # WebSocket stream tests
├── .env.example
├── package.json
└── README.md
```

---

## Understanding the Stellar DEX

The Stellar network includes a built-in decentralized exchange (DEX) that lets anyone trade assets directly on the ledger — no third-party exchange required. Understanding how it works helps you build trading tools, wallets, and payment flows that take full advantage of Stellar's on-chain liquidity.

### Offers, Bids, and Asks

Trading on the Stellar DEX works through **offers** — on-ledger orders that say "I will sell X amount of asset A for Y amount of asset B." Every offer is stored on the ledger and remains open until it is filled, cancelled, or the account no longer has sufficient balance.

The order book for a trading pair is made up of two sides:

- **Bids** — buy orders. These are offers from accounts willing to buy the base asset. The best bid is the highest price a buyer is prepared to pay.
- **Asks** — sell orders. These are offers from accounts willing to sell the base asset. The best ask is the lowest price a seller will accept.

The difference between the best ask and the best bid is the **spread**. A tight spread signals a liquid, competitive market. A wide spread means fewer participants and potentially worse execution prices.

### Trading Pairs

A trading pair on the Stellar DEX is simply any two assets. Because every asset on Stellar is identified by its code and issuer (e.g., `USDC:GA5Z...`), any two assets can form a pair. Native XLM is represented as `XLM:native`.

There is no central listing process — if two accounts create matching offers for any pair of assets, a market exists. This means the DEX supports thousands of pairs simultaneously, including stablecoins, tokenized commodities, and custom project tokens.

### Path Payments

A **path payment** is a special Stellar operation that lets you send one asset while the recipient receives a different asset. Stellar automatically finds a conversion route through one or more intermediate assets on the DEX, executing the trades atomically in a single transaction.

For example, you can send XLM and have the recipient receive USDC — Stellar handles the swap on-chain. If no direct XLM/USDC market exists, Stellar can route through intermediate assets (e.g., XLM → BTC → USDC) to complete the payment.

Path payments are useful because:

- **Cross-currency payments** — senders and recipients can each hold their preferred asset without needing to share a common currency.
- **Atomic execution** — the entire conversion and delivery either succeeds completely or fails with no partial state.
- **Best-rate routing** — Stellar evaluates available paths and selects the one that delivers the most to the recipient for a given source amount (or costs the sender the least for a fixed destination amount).
- **Arbitrage detection** — circular paths (asset A → ... → asset A) can reveal price inefficiencies across the DEX.

### DEX Endpoints

| Endpoint                                     | Description                                                                                                                                                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /dex/spread/:sellAsset/:buyAsset`       | Fetches the live order book for a trading pair and returns the best bid, best ask, spread, mid price, and order book depth. Useful for displaying market data or deciding whether conditions are favorable before submitting a trade. |
| `GET /dex/arbitrage/:assetCode/:assetIssuer` | Uses Horizon's strict-receive path finding to check whether a circular route exists from an asset back to itself. Returns all discovered paths and flags which ones are profitable (source amount less than destination amount).      |

**Asset format for DEX endpoints:** `CODE:ISSUER` — for example `USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`. Use `XLM:native` for the native asset.

These endpoints wrap Horizon's order book and path-finding APIs, normalizing the responses into the standard StellarKit envelope so you get consistent `success`, `data`, and `error` fields across all calls.

---

## 🗺️ Roadmap

See [ROADMAP.md](ROADMAP.md) for the project's planned direction across near-term, medium-term, and long-term horizons — including upcoming endpoints, SDK milestones, and ecosystem integrations.

---

## 🌐 Stellar Resources

- [Stellar Developers Portal](https://developers.stellar.org)
- [Stellar JavaScript SDK](https://github.com/stellar/js-stellar-sdk)
- [Horizon API Reference](https://developers.stellar.org/api/horizon)
- [Stellar Discord](https://discord.gg/stellardev)
- [Stellar Wave Program](https://www.drips.network/wave/stellar)

---

## 📄 License

[MIT](LICENSE)

---

## Rate Limiting

The StellarKit API enforces request limits to protect the service and provide fair access for all clients. By default the API applies the following limit per originating IP address:

- **Default:** 100 requests per 15 minutes (per IP)

When requests are served, the API includes the following response headers so clients can observe and adapt to limits:

- `RateLimit-Limit`: The maximum number of requests allowed in the current window.
- `RateLimit-Remaining`: How many requests remain in the current window.
- `RateLimit-Reset`: UNIX epoch timestamp (seconds) when the current window resets.

If a client exceeds the configured limit the API will return HTTP `429 Too Many Requests`. Example HTTP headers for a 429 response:

```
HTTP/1.1 429 Too Many Requests
RateLimit-Limit: 100
RateLimit-Remaining: 0
RateLimit-Reset: 1710000000
Content-Type: application/json
```

Example JSON body returned on rate limit exceed:

```json
{
  "success": false,
  "error": {
    "status": 429,
    "message": "Too many requests, rate limit exceeded"
  }
}
```

Configuration

Rate limiting behavior can be adjusted via environment variables — no code changes are required. The API supports the following variables (defaults shown):

- `RATE_LIMIT_MAX_REQUESTS` — Maximum requests per window (default: `100`)
- `RATE_LIMIT_WINDOW_MINUTES` — Window size in minutes (default: `15`)

After changing environment variables, restart the service for the new values to take effect.

Client recommendations

- Watch `RateLimit-Remaining` and proactively delay requests when it is low.
- On `429` responses, use the `RateLimit-Reset` timestamp to wait until the window resets.
- Implement retries with exponential backoff and jitter instead of tight loops.

Note: This README section documents runtime behavior only — there are intentionally no code changes in this PR.
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, Env, Symbol, Vec,
};

const TTL_INITIAL_LEDGERS: u32 = 17_280;
const TTL_MAX_LEDGERS: u32 = 120_960;
const MAX_TERM_LEDGERS: u32 = 10_000_000;

#[contracttype]
#[derive(Clone)]
pub enum ArbiterMembershipKey {
    Admin,
    MembershipTerm,
    Expiry(Address),
    Registered(Address),
    AuditSequence,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MembershipStatus {
    pub arbiter: Address,
    pub registered: bool,
    pub expiry_ledger: u32,
    pub current_ledger: u32,
    pub active: bool,
    pub remaining_ledgers: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TermChangedEvent {
    pub admin: Address,
    pub old_term: u32,
    pub new_term: u32,
    pub ledger: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RenewalEvent {
    pub arbiter: Address,
    pub old_expiry: u32,
    pub new_expiry: u32,
    pub term: u32,
    pub ledger: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RegistrationEvent {
    pub arbiter: Address,
    pub expiry_ledger: u32,
    pub term: u32,
    pub ledger: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MembershipAuditRecord {
    pub sequence: u32,
    pub action: Symbol,
    pub subject: Address,
    pub actor: Address,
    pub old_expiry: u32,
    pub new_expiry: u32,
    pub ledger: u32,
}

#[contract]
pub struct ArbiterMembershipContract;

#[contractimpl]
impl ArbiterMembershipContract {
    pub fn init_membership(
        env: Env,
        admin: Address,
        default_term_ledgers: u32,
    ) {
        admin.require_auth();
        validate_term(default_term_ledgers);

        let admin_key = ArbiterMembershipKey::Admin;
        let term_key = ArbiterMembershipKey::MembershipTerm;

        if env.storage().instance().has(&admin_key) {
            panic!("membership already initialized");
        }

        env.storage().instance().set(&admin_key, &admin);
        env.storage()
            .instance()
            .set(&term_key, &default_term_ledgers);

        emit_initialized(&env, &admin, default_term_ledgers);
    }

    pub fn set_membership_term(
        env: Env,
        admin: Address,
        new_term_ledgers: u32,
    ) {
        admin.require_auth();
        validate_admin(&env, &admin);
        validate_term(new_term_ledgers);

        let old_term = read_term(&env);

        env.storage()
            .instance()
            .set(
                &ArbiterMembershipKey::MembershipTerm,
                &new_term_ledgers,
            );

        emit_term_changed(
            &env,
            &admin,
            old_term,
            new_term_ledgers,
        );

        write_audit(
            &env,
            symbol_short!("term_set"),
            admin.clone(),
            admin,
            0,
            0,
        );
    }

    pub fn register_arbiter(
        env: Env,
        admin: Address,
        arbiter: Address,
    ) {
        admin.require_auth();
        validate_admin(&env, &admin);
        validate_address_not_admin(&env, &arbiter);

        let registered_key =
            ArbiterMembershipKey::Registered(arbiter.clone());

        if env.storage()
            .persistent()
            .get::<_, bool>(&registered_key)
            .unwrap_or(false)
        {
            panic!("arbiter already registered");
        }

        let term = read_term(&env);
        let now = env.ledger().sequence();
        let expiry = checked_add(now, term);

        env.storage()
            .persistent()
            .set(&registered_key, &true);

        env.storage()
            .persistent()
            .set(
                &ArbiterMembershipKey::Expiry(arbiter.clone()),
                &expiry,
            );

        extend_membership_ttl(&env, &arbiter);

        emit_registration(&env, &arbiter, expiry, term);

        write_audit(
            &env,
            symbol_short!("arb_reg"),
            arbiter,
            admin,
            0,
            expiry,
        );
    }

    pub fn renew_arbiter_membership(
        env: Env,
        arbiter: Address,
    ) -> u32 {
        arbiter.require_auth();

        let registered_key =
            ArbiterMembershipKey::Registered(arbiter.clone());

        if !env.storage()
            .persistent()
            .get::<_, bool>(&registered_key)
            .unwrap_or(false)
        {
            panic!("arbiter is not registered");
        }

        let term = read_term(&env);
        let now = env.ledger().sequence();

        let expiry_key =
            ArbiterMembershipKey::Expiry(arbiter.clone());

        let old_expiry = env.storage()
            .persistent()
            .get::<_, u32>(&expiry_key)
            .unwrap_or_else(|| panic!("membership expiry missing"));

        let base = if old_expiry > now {
            old_expiry
        } else {
            now
        };

        let new_expiry = checked_add(base, term);

        env.storage()
            .persistent()
            .set(&expiry_key, &new_expiry);

        extend_membership_ttl(&env, &arbiter);

        emit_renewal(
            &env,
            &arbiter,
            old_expiry,
            new_expiry,
            term,
        );

        write_audit(
            &env,
            symbol_short!("arb_renew"),
            arbiter.clone(),
            arbiter,
            old_expiry,
            new_expiry,
        );

        new_expiry
    }

    pub fn get_arbiter_membership(
        env: Env,
        arbiter: Address,
    ) -> MembershipStatus {
        let registered = env.storage()
            .persistent()
            .get::<_, bool>(
                &ArbiterMembershipKey::Registered(arbiter.clone()),
            )
            .unwrap_or(false);

        let expiry =# Coordinator Ethereum Listener — Deterministic Range Splitting & Safe Checkpointing

## Overview

Ethereum RPC providers enforce heterogeneous and often undocumented maximum block-range limits for `eth_getLogs` queries. Some providers limit ranges by block span (for example, 1,000, 2,000, or 10,000 blocks), others by the number of returned log entries (for example, 10,000 logs per response), and others by dynamic query execution timeouts.

Previously, when a log query failed, retrying the exact same block range caused the listener to stall indefinitely or loop against a hard provider limit. This README documents how to replace static range retries with a **deterministic range splitter** featuring bounded retries, strict error classification, explicit handling of empty successful ranges, and atomic checkpoint advancement.

---

## Table of Contents

1. [Problem Statement & Design Goals](#1-problem-statement--design-goals)
2. [Step 1: Inspect Existing Range Selection & Retry Helpers](#2-step-1-inspect-existing-range-selection--retry-helpers)
3. [Step 2: Error Classification Taxonomy](#3-step-2-error-classification-taxonomy)
4. [Step 3: Deterministic Range Splitter Architecture](#4-step-3-deterministic-range-splitter-architecture)
5. [Step 4: Safe Checkpoint Persistence Model](#5-step-4-safe-checkpoint-persistence-model)
6. [Edge Cases & Operational Behavior](#6-edge-cases--operational-behavior)
7. [Testing Strategy & Verification Matrix](#7-testing-strategy--verification-matrix)
8. [Observability & Metrics](#8-observability--metrics)
9. [Acceptance Criteria Checklist](#9-acceptance-criteria-checklist)

---

## 1. Problem Statement & Design Goals

When the Coordinator Ethereum listener polls for contract events between `fromBlock` and `toBlock`, a naive implementation sends a single `eth_getLogs` call and retries it identically on failure. Under heterogeneous RPC providers, this introduces three failure modes:

1. **Non-convergent retry loops:** A query spanning 5,000 blocks rejected for exceeding a 2,000-block limit will fail on every retry until the process crashes or operators intervene.
2. **Conflated error semantics:** Treating a range-limit rejection the same as a transient network drop (or worse, a local ABI decoding bug) leads to wasted backoff time or unnecessary splitting on non-recoverable errors.
3. **Checkpoint corruption:** Advancing the persisted block cursor prematurely—or skipping a subrange that failed—permanently drops on-chain events from the Coordinator's state.

### Design Goals

- **Deterministic forward progress:** Any rejected range that can be split is deterministically bisected (`mid = from + floor((to - from) / 2)`) into bounded subranges until it succeeds or reaches a singleton block (`from == to`).
- **Strict error separation:** Provider range limits, transient transport failures, and contract/log parsing errors follow distinct handling paths.
- **Bounded retries:** Transient transport errors use a capped retry budget with backoff; splitting does not infinitely recurse.
- **Empty range clarity:** A successful RPC response with `logs.length === 0` is a valid terminal state for that subrange and allows checkpoint advancement.
- **Zero skipped blocks:** The persisted checkpoint only advances after **every** block in a contiguous range has been fetched, parsed, and processed successfully.

---

## 2. Step 1: Inspect Existing Range Selection & Retry Helpers

Before introducing the splitter, audit the Coordinator Ethereum listener codebase to locate:

1. **Range selection logic:**
   - How `fromBlock` is read from the checkpoint store (last persisted block + 1, or configured start block).
   - How `toBlock` is capped (head block minus confirmation depth, and any static `maxBlockRange` config).
2. **RPC client and retry helpers:**
   - Where `eth_getLogs` (or library equivalents like `provider.getLogs` / `viem.getLogs`) is called.
   - How existing retry middleware wraps RPC calls (ensure the range splitter sits *outside* or *coordinates with* the transport retry helper so you do not multiply retries exponentially).
3. **Log decoding and event handler pipeline:**
   - Where raw RPC logs are parsed against the contract ABI.
   - Confirm that parsing errors throw a distinct error type rather than being swallowed or wrapped as generic RPC errors.
4. **Checkpoint persistence:**
   - Where the last processed block number is written to storage (DB, file, or KV store).
   - Verify whether checkpoint writes are currently executed per batch, per log, or per poll cycle.

---

## 3. Step 2: Error Classification Taxonomy

The listener must classify every failure into one of three mutually exclusive categories before deciding whether to split, retry, or fail fast.

| Category | Typical Causes / Signals | Required Action |
| :--- | :--- | :--- |
| **1. Range-Limit Error** (`RANGE_LIMIT`) | JSON-RPC error codes (`-32005`, `-32602` with range text), HTTP 413, provider messages matching patterns like `"query returned more than"`, `"block range is too wide"`, `"exceeds max block range"`, `"response size exceeded"`, `"limit exceeded"`. | **Split deterministically.** Do not burn transport retries on the same oversized range. If already a singleton (`from == to`), escalate as fatal/unrecoverable for that block. |
| **2. Transport / Transient Error** (`TRANSPORT`) | Network timeouts (`ETIMEDOUT`, `ECONNRESET`), HTTP `429` (rate limit), HTTP `502`/`503`/`504`, provider node temporarily out of sync. | **Retry same subrange** with bounded exponential backoff + jitter up to `maxTransportRetries`. If retries exhaust, abort the poll cycle without advancing the checkpoint. |
| **3. Parsing / Domain Error** (`PARSING`) | ABI decoding failure, unknown event signature, malformed log topic/data, schema validation error, downstream DB write failure. | **Do not split and do not blindly retry.** Fail immediately and halt checkpoint advancement so the bad log or bug is surfaced and never skipped. |

### Classification Helper (Reference Interface)

```ts
export type ListenerErrorKind = 'RANGE_LIMIT' | 'TRANSPORT' | 'PARSING' | 'UNKNOWN';

export interface ClassifiedError {
  kind: ListenerErrorKind;
  original: unknown;
  message: string;
}

const RANGE_LIMIT_PATTERNS = [
  /query returned more than/i,
  /exceeds? max(imum)? (block )?range/i,
  /block range (is )?too (wide|large)/i,
  /response size exceeded/i,
  /log response size/i,
  /too many results/i,
];

export function classifyRpcError(err: unknown): ClassifiedError {
  const message = extractMessage(err);
  const code = extractCode(err);

  if (code === -32005 || RANGE_LIMIT_PATTERNS.some((re) => re.test(message))) {
    return { kind: 'RANGE_LIMIT', original: err, message };
  }

  if (isTransientTransportError(err, code, message)) {
    return { kind: 'TRANSPORT', original: err, message };
  }

  if (isParsingError(err)) {
    return { kind: 'PARSING', original: err, message };
  }
# Coordinator Ethereum Listener — Deterministic Range Splitting & Safe Checkpointing

## Overview

Ethereum RPC providers enforce heterogeneous and often undocumented maximum block-range limits for `eth_getLogs` queries. Some providers limit ranges by block span (for example, 1,000, 2,000, or 10,000 blocks), others by the number of returned log entries (for example, 10,000 logs per response), and others by dynamic query execution timeouts.

Previously, when a log query failed, retrying the exact same block range caused the listener to stall indefinitely or loop against a hard provider limit. This README documents how to replace static range retries with a **deterministic range splitter** featuring bounded retries, strict error classification, explicit handling of empty successful ranges, and atomic checkpoint advancement.

---

## Table of Contents

1. [Problem Statement & Design Goals](#1-problem-statement--design-goals)
2. [Step 1: Inspect Existing Range Selection & Retry Helpers](#2-step-1-inspect-existing-range-selection--retry-helpers)
3. [Step 2: Error Classification Taxonomy](#3-step-2-error-classification-taxonomy)
4. [Step 3: Deterministic Range Splitter Architecture](#4-step-3-deterministic-range-splitter-architecture)
5. [Step 4: Safe Checkpoint Persistence Model](#5-step-4-safe-checkpoint-persistence-model)
6. [Edge Cases & Operational Behavior](#6-edge-cases--operational-behavior)
7. [Testing Strategy & Verification Matrix](#7-testing-strategy--verification-matrix)
8. [Observability & Metrics](#8-observability--metrics)
9. [Acceptance Criteria Checklist](#9-acceptance-criteria-checklist)

---

## 1. Problem Statement & Design Goals

When the Coordinator Ethereum listener polls for contract events between `fromBlock` and `toBlock`, a naive implementation sends a single `eth_getLogs` call and retries it identically on failure. Under heterogeneous RPC providers, this introduces three failure modes:

1. **Non-convergent retry loops:** A query spanning 5,000 blocks rejected for exceeding a 2,000-block limit will fail on every retry until the process crashes or operators intervene.
2. **Conflated error semantics:** Treating a range-limit rejection the same as a transient network drop (or worse, a local ABI decoding bug) leads to wasted backoff time or unnecessary splitting on non-recoverable errors.
3. **Checkpoint corruption:** Advancing the persisted block cursor prematurely—or skipping a subrange that failed—permanently drops on-chain events from the Coordinator's state.

### Design Goals

- **Deterministic forward progress:** Any rejected range that can be split is deterministically bisected (`mid = from + floor((to - from) / 2)`) into bounded subranges until it succeeds or reaches a singleton block (`from == to`).
- **Strict error separation:** Provider range limits, transient transport failures, and contract/log parsing errors follow distinct handling paths.
- **Bounded retries:** Transient transport errors use a capped retry budget with backoff; splitting does not infinitely recurse.
- **Empty range clarity:** A successful RPC response with `logs.length === 0` is a valid terminal state for that subrange and allows checkpoint advancement.
- **Zero skipped blocks:** The persisted checkpoint only advances after **every** block in a contiguous range has been fetched, parsed, and processed successfully.

---

## 2. Step 1: Inspect Existing Range Selection & Retry Helpers

Before introducing the splitter, audit the Coordinator Ethereum listener codebase to locate:

1. **Range selection logic:**
   - How `fromBlock` is read from the checkpoint store (last persisted block + 1, or configured start block).
   - How `toBlock` is capped (head block minus confirmation depth, and any static `maxBlockRange` config).
2. **RPC client and retry helpers:**
   - Where `eth_getLogs` (or library equivalents like `provider.getLogs` / `viem.getLogs`) is called.
   - How existing retry middleware wraps RPC calls (ensure the range splitter sits *outside* or *coordinates with* the transport retry helper so you do not multiply retries exponentially).
3. **Log decoding and event handler pipeline:**
   - Where raw RPC logs are parsed against the contract ABI.
   - Confirm that parsing errors throw a distinct error type rather than being swallowed or wrapped as generic RPC errors.
4. **Checkpoint persistence:**
   - Where the last processed block number is written to storage (DB, file, or KV store).
   - Verify whether checkpoint writes are currently executed per batch, per log, or per poll cycle.

---

## 3. Step 2: Error Classification Taxonomy

The listener must classify every failure into one of three mutually exclusive categories before deciding whether to split, retry, or fail fast.

| Category | Typical Causes / Signals | Required Action |
| :--- | :--- | :--- |
| **1. Range-Limit Error** (`RANGE_LIMIT`) | JSON-RPC error codes (`-32005`, `-32602` with range text), HTTP 413, provider messages matching patterns like `"query returned more than"`, `"block range is too wide"`, `"exceeds max block range"`, `"response size exceeded"`, `"limit exceeded"`. | **Split deterministically.** Do not burn transport retries on the same oversized range. If already a singleton (`from == to`), escalate as fatal/unrecoverable for that block. |
| **2. Transport / Transient Error** (`TRANSPORT`) | Network timeouts (`ETIMEDOUT`, `ECONNRESET`), HTTP `429` (rate limit), HTTP `502`/`503`/`504`, provider node temporarily out of sync. | **Retry same subrange** with bounded exponential backoff + jitter up to `maxTransportRetries`. If retries exhaust, abort the poll cycle without advancing the checkpoint. |
| **3. Parsing / Domain Error** (`PARSING`) | ABI decoding failure, unknown event signature, malformed log topic/data, schema validation error, downstream DB write failure. | **Do not split and do not blindly retry.** Fail immediately and halt checkpoint advancement so the bad log or bug is surfaced and never skipped. |

### Classification Helper (Reference Interface)

```ts
export type ListenerErrorKind = 'RANGE_LIMIT' | 'TRANSPORT' | 'PARSING' | 'UNKNOWN';

export interface ClassifiedError {
  kind: ListenerErrorKind;
  original: unknown;
  message: string;
}

const RANGE_LIMIT_PATTERNS = [
  /query returned more than/i,
  /exceeds? max(imum)? (block )?range/i,
  /block range (is )?too (wide|large)/i,
  /response size exceeded/i,
  /log response size/i,
  /too many results/i,
];

export function classifyRpcError(err: unknown): ClassifiedError {
  const message = extractMessage(err);
  const code = extractCode(err);

  if (code === -32005 || RANGE_LIMIT_PATTERNS.some((re) => re.test(message))) {
    return { kind: 'RANGE_LIMIT', original: err, message };
  }

  if (isTransientTransportError(err, code, message)) {
    return { kind: 'TRANSPORT', original: err, message };
  }

  if (isParsingError(err)) {
    return { kind: 'PARSING', original: err, message };
  }
# Coordinator Ethereum Listener — Deterministic Range Splitting & Safe Checkpointing

## Overview

Ethereum RPC providers enforce heterogeneous and often undocumented maximum block-range limits for `eth_getLogs` queries. Some providers limit ranges by block span (for example, 1,000, 2,000, or 10,000 blocks), others by the number of returned log entries (for example, 10,000 logs per response), and others by dynamic query execution timeouts.

Previously, when a log query failed, retrying the exact same block range caused the listener to stall indefinitely or loop against a hard provider limit. This README documents how to replace static range retries with a **deterministic range splitter** featuring bounded retries, strict error classification, explicit handling of empty successful ranges, and atomic checkpoint advancement.

---

## Table of Contents

1. [Problem Statement & Design Goals](#1-problem-statement--design-goals)
2. [Step 1: Inspect Existing Range Selection & Retry Helpers](#2-step-1-inspect-existing-range-selection--retry-helpers)
3. [Step 2: Error Classification Taxonomy](#3-step-2-error-classification-taxonomy)
4. [Step 3: Deterministic Range Splitter Architecture](#4-step-3-deterministic-range-splitter-architecture)
5. [Step 4: Safe Checkpoint Persistence Model](#5-step-4-safe-checkpoint-persistence-model)
6. [Edge Cases & Operational Behavior](#6-edge-cases--operational-behavior)
7. [Testing Strategy & Verification Matrix](#7-testing-strategy--verification-matrix)
8. [Observability & Metrics](#8-observability--metrics)
9. [Acceptance Criteria Checklist](#9-acceptance-criteria-checklist)

---

## 1. Problem Statement & Design Goals

When the Coordinator Ethereum listener polls for contract events between `fromBlock` and `toBlock`, a naive implementation sends a single `eth_getLogs` call and retries it identically on failure. Under heterogeneous RPC providers, this introduces three failure modes:

1. **Non-convergent retry loops:** A query spanning 5,000 blocks rejected for exceeding a 2,000-block limit will fail on every retry until the process crashes or operators intervene.
2. **Conflated error semantics:** Treating a range-limit rejection the same as a transient network drop (or worse, a local ABI decoding bug) leads to wasted backoff time or unnecessary splitting on non-recoverable errors.
3. **Checkpoint corruption:** Advancing the persisted block cursor prematurely—or skipping a subrange that failed—permanently drops on-chain events from the Coordinator's state.

### Design Goals

- **Deterministic forward progress:** Any rejected range that can be split is deterministically bisected (`mid = from + floor((to - from) / 2)`) into bounded subranges until it succeeds or reaches a singleton block (`from == to`).
- **Strict error separation:** Provider range limits, transient transport failures, and contract/log parsing errors follow distinct handling paths.
- **Bounded retries:** Transient transport errors use a capped retry budget with backoff; splitting does not infinitely recurse.
- **Empty range clarity:** A successful RPC response with `logs.length === 0` is a valid terminal state for that subrange and allows checkpoint advancement.
- **Zero skipped blocks:** The persisted checkpoint only advances after **every** block in a contiguous range has been fetched, parsed, and processed successfully.

---

## 2. Step 1: Inspect Existing Range Selection & Retry Helpers

Before introducing the splitter, audit the Coordinator Ethereum listener codebase to locate:

1. **Range selection logic:**
   - How `fromBlock` is read from the checkpoint store (last persisted block + 1, or configured start block).
   - How `toBlock` is capped (head block minus confirmation depth, and any static `maxBlockRange` config).
2. **RPC client and retry helpers:**
   - Where `eth_getLogs` (or library equivalents like `provider.getLogs` / `viem.getLogs`) is called.
   - How existing retry middleware wraps RPC calls (ensure the range splitter sits *outside* or *coordinates with* the transport retry helper so you do not multiply retries exponentially).
3. **Log decoding and event handler pipeline:**
   - Where raw RPC logs are parsed against the contract ABI.
   - Confirm that parsing errors throw a distinct error type rather than being swallowed or wrapped as generic RPC errors.
4. **Checkpoint persistence:**
   - Where the last processed block number is written to storage (DB, file, or KV store).
   - Verify whether checkpoint writes are currently executed per batch, per log, or per poll cycle.

---

## 3. Step 2: Error Classification Taxonomy

The listener must classify every failure into one of three mutually exclusive categories before deciding whether to split, retry, or fail fast.

| Category | Typical Causes / Signals | Required Action |
| :--- | :--- | :--- |
| **1. Range-Limit Error** (`RANGE_LIMIT`) | JSON-RPC error codes (`-32005`, `-32602` with range text), HTTP 413, provider messages matching patterns like `"query returned more than"`, `"block range is too wide"`, `"exceeds max block range"`, `"response size exceeded"`, `"limit exceeded"`. | **Split deterministically.** Do not burn transport retries on the same oversized range. If already a singleton (`from == to`), escalate as fatal/unrecoverable for that block. |
| **2. Transport / Transient Error** (`TRANSPORT`) | Network timeouts (`ETIMEDOUT`, `ECONNRESET`), HTTP `429` (rate limit), HTTP `502`/`503`/`504`, provider node temporarily out of sync. | **Retry same subrange** with bounded exponential backoff + jitter up to `maxTransportRetries`. If retries exhaust, abort the poll cycle without advancing the checkpoint. |
| **3. Parsing / Domain Error** (`PARSING`) | ABI decoding failure, unknown event signature, malformed log topic/data, schema validation error, downstream DB write failure. | **Do not split and do not blindly retry.** Fail immediately and halt checkpoint advancement so the bad log or bug is surfaced and never skipped. |

### Classification Helper (Reference Interface)

```ts
export type ListenerErrorKind = 'RANGE_LIMIT' | 'TRANSPORT' | 'PARSING' | 'UNKNOWN';

export interface ClassifiedError {
  kind: ListenerErrorKind;
  original: unknown;
  message: string;
}

const RANGE_LIMIT_PATTERNS = [
  /query returned more than/i,
  /exceeds? max(imum)? (block )?range/i,
  /block range (is )?too (wide|large)/i,
  /response size exceeded/i,
  /log response size/i,
  /too many results/i,
];

export function classifyRpcError(err: unknown): ClassifiedError {
  const message = extractMessage(err);
  const code = extractCode(err);

  if (code === -32005 || RANGE_LIMIT_PATTERNS.some((re) => re.test(message))) {
    return { kind: 'RANGE_LIMIT', original: err, message };
  }

  if (isTransientTransportError(err, code, message)) {
    return { kind: 'TRANSPORT', original: err, message };
  }

  if (isParsingError(err)) {
    return { kind: 'PARSING', original: err, message };
  }
# Coordinator Ethereum Listener — Deterministic Range Splitting & Safe Checkpointing

## Overview

Ethereum RPC providers enforce heterogeneous and often undocumented maximum block-range limits for `eth_getLogs` queries. Some providers limit ranges by block span (for example, 1,000, 2,000, or 10,000 blocks), others by the number of returned log entries (for example, 10,000 logs per response), and others by dynamic query execution timeouts.

Previously, when a log query failed, retrying the exact same block range caused the listener to stall indefinitely or loop against a hard provider limit. This README documents how to replace static range retries with a **deterministic range splitter** featuring bounded retries, strict error classification, explicit handling of empty successful ranges, and atomic checkpoint advancement.

---

## Table of Contents

1. [Problem Statement & Design Goals](#1-problem-statement--design-goals)
2. [Step 1: Inspect Existing Range Selection & Retry Helpers](#2-step-1-inspect-existing-range-selection--retry-helpers)
3. [Step 2: Error Classification Taxonomy](#3-step-2-error-classification-taxonomy)
4. [Step 3: Deterministic Range Splitter Architecture](#4-step-3-deterministic-range-splitter-architecture)
5. [Step 4: Safe Checkpoint Persistence Model](#5-step-4-safe-checkpoint-persistence-model)
6. [Edge Cases & Operational Behavior](#6-edge-cases--operational-behavior)
7. [Testing Strategy & Verification Matrix](#7-testing-strategy--verification-matrix)
8. [Observability & Metrics](#8-observability--metrics)
9. [Acceptance Criteria Checklist](#9-acceptance-criteria-checklist)

---

## 1. Problem Statement & Design Goals

When the Coordinator Ethereum listener polls for contract events between `fromBlock` and `toBlock`, a naive implementation sends a single `eth_getLogs` call and retries it identically on failure. Under heterogeneous RPC providers, this introduces three failure modes:

1. **Non-convergent retry loops:** A query spanning 5,000 blocks rejected for exceeding a 2,000-block limit will fail on every retry until the process crashes or operators intervene.
2. **Conflated error semantics:** Treating a range-limit rejection the same as a transient network drop (or worse, a local ABI decoding bug) leads to wasted backoff time or unnecessary splitting on non-recoverable errors.
3. **Checkpoint corruption:** Advancing the persisted block cursor prematurely—or skipping a subrange that failed—permanently drops on-chain events from the Coordinator's state.

### Design Goals

- **Deterministic forward progress:** Any rejected range that can be split is deterministically bisected (`mid = from + floor((to - from) / 2)`) into bounded subranges until it succeeds or reaches a singleton block (`from == to`).
- **Strict error separation:** Provider range limits, transient transport failures, and contract/log parsing errors follow distinct handling paths.
- **Bounded retries:** Transient transport errors use a capped retry budget with backoff; splitting does not infinitely recurse.
- **Empty range clarity:** A successful RPC response with `logs.length === 0` is a valid terminal state for that subrange and allows checkpoint advancement.
- **Zero skipped blocks:** The persisted checkpoint only advances after **every** block in a contiguous range has been fetched, parsed, and processed successfully.

---

## 2. Step 1: Inspect Existing Range Selection & Retry Helpers

Before introducing the splitter, audit the Coordinator Ethereum listener codebase to locate:

1. **Range selection logic:**
   - How `fromBlock` is read from the checkpoint store (last persisted block + 1, or configured start block).
   - How `toBlock` is capped (head block minus confirmation depth, and any static `maxBlockRange` config).
2. **RPC client and retry helpers:**
   - Where `eth_getLogs` (or library equivalents like `provider.getLogs` / `viem.getLogs`) is called.
   - How existing retry middleware wraps RPC calls (ensure the range splitter sits *outside* or *coordinates with* the transport retry helper so you do not multiply retries exponentially).
3. **Log decoding and event handler pipeline:**
   - Where raw RPC logs are parsed against the contract ABI.
   - Confirm that parsing errors throw a distinct error type rather than being swallowed or wrapped as generic RPC errors.
4. **Checkpoint persistence:**
   - Where the last processed block number is written to storage (DB, file, or KV store).
   - Verify whether checkpoint writes are currently executed per batch, per log, or per poll cycle.

---

## 3. Step 2: Error Classification Taxonomy

The listener must classify every failure into one of three mutually exclusive categories before deciding whether to split, retry, or fail fast.

| Category | Typical Causes / Signals | Required Action |
| :--- | :--- | :--- |
| **1. Range-Limit Error** (`RANGE_LIMIT`) | JSON-RPC error codes (`-32005`, `-32602` with range text), HTTP 413, provider messages matching patterns like `"query returned more than"`, `"block range is too wide"`, `"exceeds max block range"`, `"response size exceeded"`, `"limit exceeded"`. | **Split deterministically.** Do not burn transport retries on the same oversized range. If already a singleton (`from == to`), escalate as fatal/unrecoverable for that block. |
| **2. Transport / Transient Error** (`TRANSPORT`) | Network timeouts (`ETIMEDOUT`, `ECONNRESET`), HTTP `429` (rate limit), HTTP `502`/`503`/`504`, provider node temporarily out of sync. | **Retry same subrange** with bounded exponential backoff + jitter up to `maxTransportRetries`. If retries exhaust, abort the poll cycle without advancing the checkpoint. |
| **3. Parsing / Domain Error** (`PARSING`) | ABI decoding failure, unknown event signature, malformed log topic/data, schema validation error, downstream DB write failure. | **Do not split and do not blindly retry.** Fail immediately and halt checkpoint advancement so the bad log or bug is surfaced and never skipped. |

### Classification Helper (Reference Interface)

```ts
export type ListenerErrorKind = 'RANGE_LIMIT' | 'TRANSPORT' | 'PARSING' | 'UNKNOWN';

export interface ClassifiedError {
  kind: ListenerErrorKind;
  original: unknown;
  message: string;
}

const RANGE_LIMIT_PATTERNS = [
  /query returned more than/i,
  /exceeds? max(imum)? (block )?range/i,
  /block range (is )?too (wide|large)/i,
  /response size exceeded/i,
  /log response size/i,
  /too many results/i,
];

export function classifyRpcError(err: unknown): ClassifiedError {
  const message = extractMessage(err);
  const code = extractCode(err);

  if (code === -32005 || RANGE_LIMIT_PATTERNS.some((re) => re.test(message))) {
    return { kind: 'RANGE_LIMIT', original: err, message };
  }

  if (isTransientTransportError(err, code, message)) {
    return { kind: 'TRANSPORT', original: err, message };
  }

  if (isParsingError(err)) {
    return { kind: 'PARSING', original: err, message };
  }
# Coordinator Ethereum Listener — Deterministic Range Splitting & Safe Checkpointing

## Overview

Ethereum RPC providers enforce heterogeneous and often undocumented maximum block-range limits for `eth_getLogs` queries. Some providers limit ranges by block span (for example, 1,000, 2,000, or 10,000 blocks), others by the number of returned log entries (for example, 10,000 logs per response), and others by dynamic query execution timeouts.

Previously, when a log query failed, retrying the exact same block range caused the listener to stall indefinitely or loop against a hard provider limit. This README documents how to replace static range retries with a **deterministic range splitter** featuring bounded retries, strict error classification, explicit handling of empty successful ranges, and atomic checkpoint advancement.

---

## Table of Contents

1. [Problem Statement & Design Goals](#1-problem-statement--design-goals)
2. [Step 1: Inspect Existing Range Selection & Retry Helpers](#2-step-1-inspect-existing-range-selection--retry-helpers)
3. [Step 2: Error Classification Taxonomy](#3-step-2-error-classification-taxonomy)
4. [Step 3: Deterministic Range Splitter Architecture](#4-step-3-deterministic-range-splitter-architecture)
5. [Step 4: Safe Checkpoint Persistence Model](#5-step-4-safe-checkpoint-persistence-model)
6. [Edge Cases & Operational Behavior](#6-edge-cases--operational-behavior)
7. [Testing Strategy & Verification Matrix](#7-testing-strategy--verification-matrix)
8. [Observability & Metrics](#8-observability--metrics)
9. [Acceptance Criteria Checklist](#9-acceptance-criteria-checklist)

---

## 1. Problem Statement & Design Goals

When the Coordinator Ethereum listener polls for contract events between `fromBlock` and `toBlock`, a naive implementation sends a single `eth_getLogs` call and retries it identically on failure. Under heterogeneous RPC providers, this introduces three failure modes:

1. **Non-convergent retry loops:** A query spanning 5,000 blocks rejected for exceeding a 2,000-block limit will fail on every retry until the process crashes or operators intervene.
2. **Conflated error semantics:** Treating a range-limit rejection the same as a transient network drop (or worse, a local ABI decoding bug) leads to wasted backoff time or unnecessary splitting on non-recoverable errors.
3. **Checkpoint corruption:** Advancing the persisted block cursor prematurely—or skipping a subrange that failed—permanently drops on-chain events from the Coordinator's state.

### Design Goals

- **Deterministic forward progress:** Any rejected range that can be split is deterministically bisected (`mid = from + floor((to - from) / 2)`) into bounded subranges until it succeeds or reaches a singleton block (`from == to`).
- **Strict error separation:** Provider range limits, transient transport failures, and contract/log parsing errors follow distinct handling paths.
- **Bounded retries:** Transient transport errors use a capped retry budget with backoff; splitting does not infinitely recurse.
- **Empty range clarity:** A successful RPC response with `logs.length === 0` is a valid terminal state for that subrange and allows checkpoint advancement.
- **Zero skipped blocks:** The persisted checkpoint only advances after **every** block in a contiguous range has been fetched, parsed, and processed successfully.

---

## 2. Step 1: Inspect Existing Range Selection & Retry Helpers

Before introducing the splitter, audit the Coordinator Ethereum listener codebase to locate:

1. **Range selection logic:**
   - How `fromBlock` is read from the checkpoint store (last persisted block + 1, or configured start block).
   - How `toBlock` is capped (head block minus confirmation depth, and any static `maxBlockRange` config).
2. **RPC client and retry helpers:**
   - Where `eth_getLogs` (or library equivalents like `provider.getLogs` / `viem.getLogs`) is called.
   - How existing retry middleware wraps RPC calls (ensure the range splitter sits *outside* or *coordinates with* the transport retry helper so you do not multiply retries exponentially).
3. **Log decoding and event handler pipeline:**
   - Where raw RPC logs are parsed against the contract ABI.
   - Confirm that parsing errors throw a distinct error type rather than being swallowed or wrapped as generic RPC errors.
4. **Checkpoint persistence:**
   - Where the last processed block number is written to storage (DB, file, or KV store).
   - Verify whether checkpoint writes are currently executed per batch, per log, or per poll cycle.

---

## 3. Step 2: Error Classification Taxonomy

The listener must classify every failure into one of three mutually exclusive categories before deciding whether to split, retry, or fail fast.

| Category | Typical Causes / Signals | Required Action |
| :--- | :--- | :--- |
| **1. Range-Limit Error** (`RANGE_LIMIT`) | JSON-RPC error codes (`-32005`, `-32602` with range text), HTTP 413, provider messages matching patterns like `"query returned more than"`, `"block range is too wide"`, `"exceeds max block range"`, `"response size exceeded"`, `"limit exceeded"`. | **Split deterministically.** Do not burn transport retries on the same oversized range. If already a singleton (`from == to`), escalate as fatal/unrecoverable for that block. |
| **2. Transport / Transient Error** (`TRANSPORT`) | Network timeouts (`ETIMEDOUT`, `ECONNRESET`), HTTP `429` (rate limit), HTTP `502`/`503`/`504`, provider node temporarily out of sync. | **Retry same subrange** with bounded exponential backoff + jitter up to `maxTransportRetries`. If retries exhaust, abort the poll cycle without advancing the checkpoint. |
| **3. Parsing / Domain Error** (`PARSING`) | ABI decoding failure, unknown event signature, malformed log topic/data, schema validation error, downstream DB write failure. | **Do not split and do not blindly retry.** Fail immediately and halt checkpoint advancement so the bad log or bug is surfaced and never skipped. |

### Classification Helper (Reference Interface)

```ts
export type ListenerErrorKind = 'RANGE_LIMIT' | 'TRANSPORT' | 'PARSING' | 'UNKNOWN';

export interface ClassifiedError {
  kind: ListenerErrorKind;
  original: unknown;
  message: string;
}

const RANGE_LIMIT_PATTERNS = [
  /query returned more than/i,
  /exceeds? max(imum)? (block )?range/i,
  /block range (is )?too (wide|large)/i,
  /response size exceeded/i,
  /log response size/i,
  /too many results/i,
];

export function classifyRpcError(err: unknown): ClassifiedError {
  const message = extractMessage(err);
  const code = extractCode(err);

  if (code === -32005 || RANGE_LIMIT_PATTERNS.some((re) => re.test(message))) {
    return { kind: 'RANGE_LIMIT', original: err, message };
  }

  if (isTransientTransportError(err, code, message)) {
    return { kind: 'TRANSPORT', original: err, message };
  }

  if (isParsingError(err)) {
    return { kind: 'PARSING', original: err, message };
  }

  return { kind: 'UNKNOWN', original: err, message };
}

  return { kind: 'UNKNOWN', original: err, message };
}

  return { kind: 'UNKNOWN', original: err, message };
}

  return { kind: 'UNKNOWN', original: err, message };
}

  return { kind: 'UNKNOWN', original: err, message };
}
 env.storage()
            .persistent()
            .get::<_, u32>(
                &ArbiterMembershipKey::Expiry(arbiter.clone()),
            )
            .unwrap_or(0);

        let now = env.ledger().sequence();
        let active = registered && expiry > now;

        let remaining = if active {
            expiry - now
        } else {
            0
        };

        MembershipStatus {
            arbiter,
            registered,
            expiry_ledger: expiry,
            current_ledger: now,
            active,
            remaining_ledgers: remaining,
        }
    }

    pub fn is_arbiter_membership_active(
        env: Env,
        arbiter: Address,
    ) -> bool {
        is_active_internal(&env, &arbiter)
    }

    pub fn filter_active_arbiters(
        env: Env,
        candidates: Vec<Address>,
    ) -> Vec<Address> {
        let mut active = Vec::new(&env);

        for arbiter in candidates.iter() {
            if is_active_internal(&env, &arbiter) {
                active.push_back(arbiter);
            }
        }

        active
    }

    pub fn deactivate_arbiter(
        env: Env,
        admin: Address,
        arbiter: Address,
    ) {
        admin.require_auth();
        validate_admin(&env, &admin);

        let registered_key =
            ArbiterMembershipKey::Registered(arbiter.clone());

        if !env.storage()
            .persistent()
            .get::<_, bool>(&registered_key)
            .unwrap_or(false)
        {
            panic!("arbiter is not registered");
        }

        let expiry_key =
            ArbiterMembershipKey::Expiry(arbiter.clone());

        let old_expiry = env.storage()
            .persistent()
            .get::<_, u32>(&expiry_key)
            .unwrap_or(0);

        let now = env.ledger().sequence();

        env.storage()
            .persistent()
            .set(&expiry_key, &now);

        extend_membership_ttl(&env, &arbiter);

        env.events().publish(
            (symbol_short!("arb_deact"), arbiter.clone()),
            now,
        );

        write_audit(
            &env,
            symbol_short!("arb_deact"),
            arbiter,
            admin,
            old_expiry,
            now,
        );
    }
}

fn validate_term(term: u32) {
    if term == 0 {
        panic!("membership term must be positive");
    }

    if term > MAX_TERM_LEDGERS {
        panic!("membership term exceeds maximum");
    }
}

fn validate_admin(env: &Env, caller: &Address) {
    let admin = env.storage()
        .instance()
        .get::<_, Address>(&ArbiterMembershipKey::Admin)
        .unwrap_or_else(|| panic!("membership is not initialized"));

    if admin != *caller {
        panic!("unauthorized administrator");
    }
}

fn read_term(env: &Env) -> u32 {
    let term = env.storage()
        .instance()
        .get::<_, u32>(&ArbiterMembershipKey::MembershipTerm)
        .unwrap_or_else(|| panic!("membership term not configured"));

    validate_term(term);
    term
}

fn validate_address_not_admin(
    env: &Env,
    arbiter: &Address,
) {
    let admin = env.storage()
        .instance()
        .get::<_, Address>(&ArbiterMembershipKey::Admin)
        .unwrap_or_else(|| panic!("membership is not initialized"));

    if admin == *arbiter {
        panic!("administrator cannot be registered as arbiter");
    }
}

fn checked_add(left: u32, right: u32) -> u32 {
    left.checked_add(right)
        .unwrap_or_else(|| panic!("membership expiry overflow"))
}

fn is_active_internal(
    env: &Env,
    arbiter: &Address,
) -> bool {
    let registered = env.storage()
        .persistent()
        .get::<_, bool>(
            &ArbiterMembershipKey::Registered(arbiter.clone()),
        )
        .unwrap_or(false);

    if !registered {
        return false;
    }

    let expiry = env.storage()
        .persistent()
        .get::<_, u32>(
            &ArbiterMembershipKey::Expiry(arbiter.clone()),
        )
        .unwrap_or(0);

    expiry > env.ledger().sequence()
}

fn extend_membership_ttl(
    env: &Env,
    arbiter: &Address,
) {
    let registered_key =
        ArbiterMembershipKey::Registered(arbiter.clone());

    let expiry_key =
        ArbiterMembershipKey::Expiry(arbiter.clone());

    env.storage().persistent().extend_ttl(
        &registered_key,
        TTL_INITIAL_LEDGERS,
        TTL_MAX_LEDGERS,
    );

    env.storage().persistent().extend_ttl(
        &expiry_key,
        TTL_INITIAL_LEDGERS,
        TTL_MAX_LEDGERS,
    );
}

fn emit_initialized(
    env: &Env,
    admin: &Address,
    term: u32,
) {
    env.events().publish(
        (symbol_short!("arb_init"), admin.clone()),
        (term, env.ledger().sequence()),
    );
}

fn emit_term_changed(
    env: &Env,
    admin: &Address,
    old_term: u32,
    new_term: u32,
) {
    let event = TermChangedEvent {
        admin: admin.clone(),
        old_term,
        new_term,
        ledger: env.ledger().sequence(),
    };

    env.events().publish(
        (symbol_short!("term_change"),),
        event,
    );
}

fn emit_registration(
    env: &Env,
    arbiter: &Address,
    expiry: u32,
    term: u32,
) {
    let event = RegistrationEvent {
        arbiter: arbiter.clone(),
        expiry_ledger: expiry,
        term,
        ledger: env.ledger().sequence(),
    };

    env.events().publish(
        (symbol_short!("arb_register"),),
        event,
    );
}

fn emit_renewal(
    env: &Env,
    arbiter: &Address,
    old_expiry: u32,
    new_expiry: u32,
    term: u32,
) {
    let event = RenewalEvent {
        arbiter: arbiter.clone(),
        old_expiry,
        new_expiry,
        term,
        ledger: env.ledger().sequence(),
    };

    env.events().publish(
        (symbol_short!("arb_renew"),),
        event,
    );
}

fn write_audit(
    env: &Env,
    action: Symbol,
    subject: Address,
    actor: Address,
    old_expiry: u32,
    new_expiry: u32,
) {
    let seq_key = ArbiterMembershipKey::AuditSequence;

    let current = env.storage()
        .instance()
        .get::<_, u32>(&seq_key)
        .unwrap_or(0);

    let next = current.checked_add(1)
        .unwrap_or_else(|| panic!("audit sequence overflow"));

    let record = MembershipAuditRecord {
        sequence: next,
        action,
        subject,
        actor,
        old_expiry,
        new_expiry,
        ledger: env.ledger().sequence(),
    };

    env.storage().instance().set(&seq_key, &next);

    env.storage()
        .persistent()
        .set(&(seq_key.clone(), next), &record);

    env.storage().persistent().extend_ttl(
        &(seq_key, next),
        TTL_INITIAL_LEDGERS,
        TTL_MAX_LEDGERS,
    );

    env.events().publish(
        (symbol_short!("arb_audit"),),
        record,
    );
}

pub fn ensure_arbiter_active(
    env: &Env,
    arbiter: &Address,
) {
    if !is_active_internal(env, arbiter) {
        panic!("arbiter membership expired or inactive");
    }
}

pub fn select_active_panel(
    env: &Env,
    candidates: &Vec<Address>,
    required_count: u32,
) -> Vec<Address> {
    if required_count == 0 {
        panic!("panel size must be positive");
    }

    let mut active = Vec::new(env);

    for candidate in candidates.iter() {
        if is_active_internal(env, &candidate)
            && !active.contains(candidate.clone())
        {
            active.push_back(candidate);
        }
    }

    if active.len() < required_count {
        panic!("not enough active arbiters for panel");
    }

    let mut selected = Vec::new(env);
    let mut index = 0;

    while index < required_count {
        selected.push_back(active.get(index).unwrap());
        index += 1;
    }

    selected
}

#[cfg(test)]
mod test_arbiter_membership {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};

    fn setup() -> (
        Env,
        ArbiterMembershipContractClient<'static>,
        Address,
        Address,
    ) {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(
            ArbiterMembershipContract,
            (),
        );

        let client =
            ArbiterMembershipContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let arbiter = Address::generate(&env);

        client.init_membership(&admin, &100);

        (env, client, admin, arbiter)
    }

    #[test]
    fn registration_starts_active_membership() {
        let (env, client, admin, arbiter) = setup();

        client.register_arbiter(&admin, &arbiter);

        let status = client.get_arbiter_membership(&arbiter);

        assert!(status.registered);
        assert!(status.active);

        assert_eq!(
            status.expiry_ledger,
            env.ledger().sequence() + 100,
        );

        assert_eq!(status.remaining_ledgers, 100);
    }

    #[test]
    fn membership_expires_at_expiry_ledger() {
        let (env, client, admin, arbiter) = setup();

        client.register_arbiter(&admin, &arbiter);

        env.ledger().set_sequence_number(
            env.ledger().sequence() + 100,
        );

        assert!(
            !client.is_arbiter_membership_active(&arbiter)
        );

        let status = client.get_arbiter_membership(&arbiter);

        assert!(!status.active);
        assert_eq!(status.remaining_ledgers, 0);
    }

    #[test]
    fn renewal_extends_expiry() {
        let (_env, client, admin, arbiter) = setup();

        client.register_arbiter(&admin, &arbiter);

        let old = client
            .get_arbiter_membership(&arbiter)
            .expiry_ledger;

        let new_expiry =
            client.renew_arbiter_membership(&arbiter);

        assert_eq!(new_expiry, old + 100);

        assert!(
            client.is_arbiter_membership_active(&arbiter)
        );
    }

    #[test]
    fn late_renewal_starts_from_current_ledger() {
        let (env, client, admin, arbiter) = setup();

        client.register_arbiter(&admin, &arbiter);

        let old_expiry = client
            .get_arbiter_membership(&arbiter)
            .expiry_ledger;

        env.ledger().set_sequence_number(old_expiry + 5);

        let new_expiry =
            client.renew_arbiter_membership(&arbiter);

        assert_eq!(new_expiry, old_expiry + 5 + 100);

        assert!(
            client.is_arbiter_membership_active(&arbiter)
        );
    }

    #[test]
    fn expired_arbiter_is_removed_from_candidates() {
        let (env, client, admin, arbiter) = setup();

        let second = Address::generate(&env);

        client.register_arbiter(&admin, &arbiter);
        client.register_arbiter(&admin, &second);

        let expiry = client
            .get_arbiter_membership(&arbiter)
            .expiry_ledger;

        env.ledger().set_sequence_number(expiry);

        let candidates = Vec::from_array(
            &env,
            [arbiter.clone(), second.clone()],
        );

        let active = client.filter_active_arbiters(&candidates);

        assert_eq!(active.len(), 1);
        assert_eq!(active.get(0).unwrap(), second);
    }

    #[test]
    fn query_reports_expiry_for_registered_arbiter() {
        let (env, client, admin, arbiter) = setup();

        client.register_arbiter(&admin, &arbiter);

        let status = client.get_arbiter_membership(&arbiter);

        assert_eq!(status.arbiter, arbiter);

        assert_eq!(
            status.current_ledger,
            env.ledger().sequence(),
        );

        assert!(
            status.expiry_ledger > status.current_ledger
        );
    }

    #[test]
    #[should_panic(expected = "membership term must be positive")]
    fn zero_term_is_rejected() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(
            ArbiterMembershipContract,
            (),
        );

        let client =
            ArbiterMembershipContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);

        client.init_membership(&admin, &0);
    }

    #[test]
    #[should_panic(expected = "arbiter is not registered")]
    fn unregistered_arbiter_cannot_renew() {
        let (_env, client, _admin, unknown) = setup();

        client.renew_arbiter_membership(&unknown);
    }

    #[test]
    #[should_panic(expected = "arbiter already registered")]
    fn duplicate_registration_is_rejected() {
        let (_env, client, admin, arbiter) = setup();

        client.register_arbiter(&admin, &arbiter);
        client.register_arbiter(&admin, &arbiter);
    }

    #[test]
    #[should_panic(expected = "membership already initialized")]
    fn initialization_cannot_run_twice() {
        let (_env, client, admin, _arbiter) = setup();

        client.init_membership(&admin, &100);
    }
}

const request = require("supertest");
const app = require("../../app");

jest.mock("../../services/assetHolders", () => ({
  getAssetHolders: jest.fn(),
}));

jest.mock("../../services/dexPrice", () => ({
  getCurrentPriceXLM: jest.fn(),
}));

const {
  getAssetHolders,
} = require("../../services/assetHolders");

const {
  getCurrentPriceXLM,
} = require("../../services/dexPrice");

describe("GET /asset/:code/:issuer/market-cap", () => {
  const code = "TEST";
  const issuer = "GISSUER123";

  const url = () => `/asset/${code}/${issuer}/market-cap`;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("circulating supply", () => {
    test("excludes the issuer's 10% holding", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "10.0000000" },
        { account: "GHOLDER1", balance: "40.0000000" },
        { account: "GHOLDER2", balance: "50.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(2);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("90.0000000");
    });

    test("returns zero when only the issuer holds the asset", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "1000.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(3);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("0.0000000");
      expect(response.body.marketCapXLM).toBe(0);
    });

    test("returns zero when the holder list is empty", async () => {
      getAssetHolders.mockResolvedValue([]);
      getCurrentPriceXLM.mockResolvedValue(1);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("0.0000000");
    });

    test("does not subtract an issuer balance when it is absent", async () => {
      getAssetHolders.mockResolvedValue([
        { account: "GHOLDER1", balance: "25.0000000" },
        { account: "GHOLDER2", balance: "75.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(1);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("100.0000000");
    });

    test("does not include the issuer in circulating supply", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "500.0000000" },
        { account: "GHOLDER1", balance: "200.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(0.1);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("200.0000000");
    });
  });

  describe("market capitalization", () => {
    test("computes market cap as circulating supply times price", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "100.0000000" },
        { account: "GHOLDER1", balance: "600.0000000" },
        { account: "GHOLDER2", balance: "300.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(0.5);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("900.0000000");
      expect(response.body.currentPriceXLM).toBe(0.5);
      expect(response.body.marketCapXLM).toBe(450);
    });

    test("returns zero market cap for zero circulating supply", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "100.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(10);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.marketCapXLM).toBe(0);
    });

    test("returns null market cap when price is unavailable", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "10.0000000" },
        { account: "GHOLDER1", balance: "90.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(null);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.currentPriceXLM).toBeNull();
      expect(response.body.marketCapXLM).toBeNull();
      expect(response.body.circulatingSupply).toBe("90.0000000");
    });

    test("supports a zero market price", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "10.0000000" },
        { account: "GHOLDER1", balance: "90.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(0);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.currentPriceXLM).toBe(0);
      expect(response.body.marketCapXLM).toBe(0);
    });

    test("preserves a positive circulating supply at a small price", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "1.0000000" },
        { account: "GHOLDER1", balance: "999.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(0.000001);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("999.0000000");
      expect(response.body.currentPriceXLM).toBe(0.000001);
      expect(response.body.marketCapXLM).toBeCloseTo(0.000999);
    });
  });

  describe("mock verification", () => {
    test("requests holder data for the requested asset", async () => {
      getAssetHolders.mockResolvedValue([]);
      getCurrentPriceXLM.mockResolvedValue(null);

      await request(app).get(url());

      expect(getAssetHolders).toHaveBeenCalledWith(code, issuer);
    });

    test("requests DEX price data for the requested asset", async () => {
      getAssetHolders.mockResolvedValue([]);
      getCurrentPriceXLM.mockResolvedValue(null);

      await request(app).get(url());

      expect(getCurrentPriceXLM).toHaveBeenCalledWith(code, issuer);
    });

    test("queries both data sources once", async () => {
      getAssetHolders.mockResolvedValue([]);
      getCurrentPriceXLM.mockResolvedValue(null);

      await request(app).get(url());

      expect(getAssetHolders).toHaveBeenCalledTimes(1);
      expect(getCurrentPriceXLM).toHaveBeenCalledTimes(1);
    });
  });
});

const request = require("supertest");
const app = require("../../app");

jest.mock("../../services/assetHolders", () => ({
  getAssetHolders: jest.fn(),
}));

jest.mock("../../services/dexPrice", () => ({
  getCurrentPriceXLM: jest.fn(),
}));

const {
  getAssetHolders,
} = require("../../services/assetHolders");

const {
  getCurrentPriceXLM,
} = require("../../services/dexPrice");

describe("GET /asset/:code/:issuer/market-cap", () => {
  const code = "TEST";
  const issuer = "GISSUER123";

  const url = () => `/asset/${code}/${issuer}/market-cap`;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("circulating supply", () => {
    test("excludes the issuer's 10% holding", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "10.0000000" },
        { account: "GHOLDER1", balance: "40.0000000" },
        { account: "GHOLDER2", balance: "50.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(2);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("90.0000000");
    });

    test("returns zero when only the issuer holds the asset", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "1000.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(3);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("0.0000000");
      expect(response.body.marketCapXLM).toBe(0);
    });

    test("returns zero when the holder list is empty", async () => {
      getAssetHolders.mockResolvedValue([]);
      getCurrentPriceXLM.mockResolvedValue(1);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("0.0000000");
    });

    test("does not subtract an issuer balance when it is absent", async () => {
      getAssetHolders.mockResolvedValue([
        { account: "GHOLDER1", balance: "25.0000000" },
        { account: "GHOLDER2", balance: "75.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(1);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("100.0000000");
    });

    test("does not include the issuer in circulating supply", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "500.0000000" },
        { account: "GHOLDER1", balance: "200.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(0.1);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("200.0000000");
    });
  });

  describe("market capitalization", () => {
    test("computes market cap as circulating supply times price", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "100.0000000" },
        { account: "GHOLDER1", balance: "600.0000000" },
        { account: "GHOLDER2", balance: "300.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(0.5);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("900.0000000");
      expect(response.body.currentPriceXLM).toBe(0.5);
      expect(response.body.marketCapXLM).toBe(450);
    });

    test("returns zero market cap for zero circulating supply", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "100.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(10);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.marketCapXLM).toBe(0);
    });

    test("returns null market cap when price is unavailable", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "10.0000000" },
        { account: "GHOLDER1", balance: "90.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(null);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.currentPriceXLM).toBeNull();
      expect(response.body.marketCapXLM).toBeNull();
      expect(response.body.circulatingSupply).toBe("90.0000000");
    });

    test("supports a zero market price", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "10.0000000" },
        { account: "GHOLDER1", balance: "90.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(0);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.currentPriceXLM).toBe(0);
      expect(response.body.marketCapXLM).toBe(0);
    });

    test("preserves a positive circulating supply at a small price", async () => {
      getAssetHolders.mockResolvedValue([
        { account: issuer, balance: "1.0000000" },
        { account: "GHOLDER1", balance: "999.0000000" },
      ]);

      getCurrentPriceXLM.mockResolvedValue(0.000001);

      const response = await request(app).get(url());

      expect(response.status).toBe(200);
      expect(response.body.circulatingSupply).toBe("999.0000000");
      expect(response.body.currentPriceXLM).toBe(0.000001);
      expect(response.body.marketCapXLM).toBeCloseTo(0.000999);
    });
  });

  describe("mock verification", () => {
    test("requests holder data for the requested asset", async () => {
      getAssetHolders.mockResolvedValue([]);
      getCurrentPriceXLM.mockResolvedValue(null);

      await request(app).get(url());

      expect(getAssetHolders).toHaveBeenCalledWith(code, issuer);
    });

    test("requests DEX price data for the requested asset", async () => {
      getAssetHolders.mockResolvedValue([]);
      getCurrentPriceXLM.mockResolvedValue(null);

      await request(app).get(url());

      expect(getCurrentPriceXLM).toHaveBeenCalledWith(code, issuer);
    });

    test("queries both data sources once", async () => {
      getAssetHolders.mockResolvedValue([]);
      getCurrentPriceXLM.mockResolvedValue(null);

      await request(app).get(url());

      expect(getAssetHolders).toHaveBeenCalledTimes(1);
      expect(getCurrentPriceXLM).toHaveBeenCalledTimes(1);
    });
  });
});

### Local setup diagnostics

Run `npm run doctor` to check Node, required .env values (STELLAR_NETWORK and PORT), network configuration, Horizon and its passphrase, Soroban RPC health, port availability, testnet Friendbot, and installed dependencies against the lockfile. Each line includes PASS, WARN, or FAIL and an action. Any FAIL exits with code 1. Use `npm run doctor -- --json` for a structured report. Mainnet requires SOROBAN_RPC_URL; Friendbot is skipped there.

### Compose a muxed address

`POST /utils/muxed-address` accepts `{ "baseAccount": "G...", "id": "18446744073709551615" }` and returns `data: { muxedAddress, baseAccount, id }`. Supply id as a decimal string from 0 through 18446744073709551615; JSON numbers are rejected to prevent precision loss.

### Security contact

Set SECURITY_CONTACT (for example, `mailto:security@example.com`) to serve the public `/.well-known/security.txt` endpoint. SECURITY_TXT_EXPIRES overrides the default expiry of one year ahead; SECURITY_POLICY_URL adds a disclosure policy link. Without a contact, the endpoint returns 404.
MARKET ANALYTICS DATA INTEGRATION

Comprehensive Technical Documentation

Project: Market Analytics Infrastructure
Components: EventTimeline, LiquidityChart, LiquidityDisplay, VolumeStats
Technology: Next.js, React, TypeScript, REST APIs, Smart Contract Event Indexing
Implementation Focus: Replacing Mock Data with Verified Backend and Blockchain Records
Document Type: Technical Implementation README
Version: 1.0.0

---

TABLE OF CONTENTS

1. Introduction
2. Project Overview
3. Background and Motivation
4. Existing Implementation Problems
5. Implementation Goals
6. Scope of Work
7. System Architecture
8. Technology Stack
9. Repository Organization
10. Data Integration Principles
11. EventTimeline Overview
12. EventTimeline Data Sources
13. Indexed Contract Events
14. Backend Lifecycle Records
15. Stable Event Identifiers
16. Event Normalization
17. Event Deduplication
18. Event Ordering
19. Event Timeline Rendering
20. Event Timeline Error Handling
21. EventTimeline Acceptance Criteria
22. LiquidityChart Overview
23. Liquidity Data Sources
24. Liquidity Depth
25. Historical Liquidity
26. Liquidity Measurement Units
27. Liquidity Chart Periods
28. Liquidity Data Validation
29. Chart Rendering Requirements
30. LiquidityChart Error Handling
31. LiquidityChart Acceptance Criteria
32. LiquidityDisplay Overview
33. Liquidity Activity Records
34. Liquidity Summary Calculations
35. Data Consistency
36. Latest Liquidity Measurements
37. Missing Liquidity Information
38. LiquidityDisplay Acceptance Criteria
39. VolumeStats Overview
40. Confirmed Trading Fills
41. Trading Volume Calculation
42. Timeframe Aggregation
43. Reporting Period Boundaries
44. Excluding Unconfirmed Transactions
45. Zero Trading Activity
46. Unavailable Trading Data
47. VolumeStats Acceptance Criteria
48. Shared API Service Layer
49. API Configuration
50. API Request Management
51. Response Validation
52. Error Handling Architecture
53. Loading State Management
54. Empty State Management
55. Error State Management
56. Data Synchronization
57. React State Management
58. Component Lifecycle
59. Request Cancellation
60. Race Condition Prevention
61. Data Refresh Strategy
62. Performance Optimization
63. Backend Integration Requirements
64. Suggested API Endpoints
65. Suggested Response Structures
66. Backend Responsibilities
67. Database Considerations
68. Blockchain Indexing Requirements
69. Data Integrity
70. Security Considerations
71. Environment Configuration
72. Frontend Integration
73. Component Integration
74. Testing Strategy
75. Unit Testing
76. Integration Testing
77. API Testing
78. EventTimeline Testing
79. LiquidityChart Testing
80. LiquidityDisplay Testing
81. VolumeStats Testing
82. Edge Case Testing
83. Error Scenario Testing
84. Performance Testing
85. Accessibility Requirements
86. User Interface Requirements
87. Monitoring and Logging
88. Troubleshooting
89. Common Implementation Mistakes
90. Deployment Considerations
91. Future Improvements
92. Implementation Checklist
93. Acceptance Criteria
94. Expected Outcomes
95. Conclusion

---

1. INTRODUCTION

This document describes the technical requirements and implementation approach for integrating real market data into the application's market analytics interface.

The implementation focuses on four important components:

- EventTimeline
- LiquidityChart
- LiquidityDisplay
- VolumeStats

These components provide users with information about market activity, contract events, liquidity availability, and trading volume.

The reliability of these components depends on the accuracy and consistency of their underlying data.

A market analytics interface should not independently generate fictional information to populate its visual elements.

Instead, displayed information should originate from legitimate backend records, indexed smart contract events, and confirmed trading transactions.

This implementation therefore introduces a backend-driven data retrieval architecture that removes mock datasets and replaces them with verified market records.

The resulting system should ensure that every displayed event, liquidity measurement, and trading statistic can be traced to an appropriate data source.

2. PROJECT OVERVIEW

The project involves modernizing the market analytics data infrastructure.

Previously, several components generated or synthesized information locally.

Although this approach allowed the interface to display sample information during development, it introduced inconsistencies between frontend presentation and actual market activity.

The updated architecture establishes a clear separation between data retrieval, data processing, and visual presentation.

The backend becomes the authoritative source of market records.

The frontend retrieves these records, validates their structure, processes them when necessary, and displays them to users.

The four components have separate responsibilities.

EventTimeline

Displays contract events and backend lifecycle activities in chronological order.

LiquidityChart

Visualizes actual market liquidity depth and historical liquidity measurements.

LiquidityDisplay

Presents summarized liquidity information using actual market records.

VolumeStats

Calculates trading volume using confirmed fills over user-selected reporting periods.

3. BACKGROUND AND MOTIVATION

Accurate market analytics are important because users rely on displayed information when evaluating market conditions.

Incorrect trading statistics can create misleading impressions of market activity.

Fictional timeline events can make users believe that transactions or lifecycle changes occurred when they did not.

Artificial liquidity measurements can misrepresent the availability of market liquidity.

Similarly, independently generated volume datasets can produce inconsistent trading statistics across different reporting periods.

These problems make it necessary to establish a consistent data retrieval and processing mechanism.

The implementation is motivated by the following requirements:

1. Improve market data accuracy.
2. Eliminate fictional event generation.
3. Remove default mock liquidity datasets.
4. Eliminate synthesized liquidity activity.
5. Calculate trading volume from confirmed fills.
6. Improve the reliability of reporting periods.
7. Introduce stable identifiers.
8. Improve frontend error handling.
9. Establish consistent API integration.
10. Make market information traceable to legitimate records.

4. EXISTING IMPLEMENTATION PROBLEMS

4.1 Fictional Timeline Events

EventTimeline previously generated creation, trade, and milestone events.

These events were not guaranteed to correspond to indexed blockchain transactions or backend lifecycle records.

This could result in inaccurate event histories.

4.2 Mock Liquidity Data

LiquidityChart supplied mock depth and historical data by default.

This meant that the chart could display information even when no corresponding market liquidity records existed.

4.3 Synthesized Liquidity Activity

LiquidityDisplay generated activity independently instead of retrieving actual liquidity records.

This created a possibility of inconsistent information between the liquidity summary and the liquidity chart.

4.4 Generated Trading Volume

VolumeStats generated a different dataset for each timeframe.

This prevented the component from providing reliable statistics based on confirmed market transactions.

4.5 Inconsistent Empty and Error States

A successful request returning no records is different from a failed request.

Treating these situations identically can result in incorrect reporting.

For example, an unavailable backend should not cause the application to display zero trading volume.

5. IMPLEMENTATION GOALS

The implementation must achieve the following:

- Replace locally generated timeline events.
- Retrieve indexed contract events.
- Retrieve backend lifecycle records.
- Introduce deterministic event identifiers.
- Prevent duplicate event presentation.
- Retrieve actual liquidity measurements.
- Display historical liquidity information.
- Clearly label measurement units.
- Clearly identify measurement periods.
- Remove synthesized liquidity activity.
- Aggregate confirmed fills.
- Support multiple reporting periods.
- Exclude unconfirmed transactions.
- Distinguish zero activity from unavailable data.
- Introduce consistent loading states.
- Improve error handling.
- Validate backend responses.

6. SCOPE OF WORK

The scope includes frontend and backend integration requirements.

Frontend

- Update EventTimeline.
- Update LiquidityChart.
- Update LiquidityDisplay.
- Update VolumeStats.
- Implement shared API services.
- Introduce appropriate TypeScript interfaces.
- Add data validation.
- Implement loading, empty, and error states.

Backend

- Provide indexed contract events.
- Provide lifecycle records.
- Provide liquidity measurements.
- Provide confirmed fill records.
- Support timeframe filtering.
- Return consistent response structures.
- Provide reliable timestamps and identifiers.

Testing

- Test successful retrieval.
- Test empty responses.
- Test malformed responses.
- Test unavailable services.
- Test timeframe changes.
- Test event deduplication.
- Test volume aggregation.

7. SYSTEM ARCHITECTURE

The proposed architecture follows a layered approach.

The frontend components should not independently generate market information.

Instead, they should communicate with a shared service layer.

The service layer communicates with backend APIs and returns validated records.

The components then use these records to render the appropriate interface.

Architecture Flow

                 DATA SOURCES
                      |
          +-----------+-----------+
          |           |           |
       Contract    Backend     Market
       Indexer    Lifecycle   Data Service
          |           |           |
          +-----------+-----------+
                      |
                 BACKEND API
                      |
              API SERVICE LAYER
                      |
          +-----------+-----------+
          |           |           |
       Event       Liquidity    Confirmed
       Service      Service       Fills
          |           |           |
          +-----------+-----------+
                      |
                FRONTEND STATE
                      |
          +-----------+-----------+
          |           |           |
      EventTimeline  Liquidity  VolumeStats
                     Components

8. TECHNOLOGY STACK

The implementation is intended for an application using the following technologies.

Technology| Responsibility
Next.js| Application framework
React| Component rendering
TypeScript| Type safety
REST API| Backend communication
Smart contracts| Blockchain event generation
Event indexer| Contract event retrieval
Database| Lifecycle and market records
Tailwind CSS| Interface styling
Testing framework| Automated verification

The actual technology choices should remain consistent with the existing repository.

9. REPOSITORY ORGANIZATION

The following structure is recommended.

src/
|
+-- components/
|   |
|   +-- EventTimeline.tsx
|   +-- LiquidityChart.tsx
|   +-- LiquidityDisplay.tsx
|   +-- VolumeStats.tsx
|
+-- services/
|   |
|   +-- marketAnalytics.ts
|   +-- contractEvents.ts
|   +-- liquidityService.ts
|   +-- volumeService.ts
|
+-- types/
|   |
|   +-- marketAnalytics.ts
|
+-- hooks/
|   |
|   +-- useTimelineEvents.ts
|   +-- useLiquidityRecords.ts
|   +-- useVolumeStats.ts
|
+-- lib/
    |
    +-- api.ts
    +-- validation.ts

This is a proposed organization rather than a requirement to restructure the existing application.

10. DATA INTEGRATION PRINCIPLES

The implementation should follow several fundamental principles.

10.1 Backend as the Source of Truth

The frontend must not invent market information.

10.2 Consistent Data Definitions

Different components displaying the same market information should use consistent definitions.

10.3 Stable Identifiers

Records must have deterministic identifiers.

10.4 Explicit Measurement Units

Every numerical market measurement should have a clearly defined unit.

10.5 Accurate Time Boundaries

Historical records and reporting periods must use consistent timestamp conventions.

10.6 Reliable Error Handling

Unavailable data must never be represented as successful zero activity.

11. EVENTTIMELINE OVERVIEW

EventTimeline provides users with a chronological representation of important market activities.

Its responsibility is to display events that have actually been recorded by the contract indexer or backend lifecycle service.

The component should not generate fictional events.

The timeline should combine records from the relevant sources and normalize them into a common structure.

12. EVENTTIMELINE DATA SOURCES

The component uses two primary sources.

1. Indexed contract events.
2. Backend lifecycle records.

Both sources provide information about market activity, but they may have different schemas.

The frontend service layer should normalize these schemas before rendering.

13. INDEXED CONTRACT EVENTS

Smart contracts emit events when specified actions occur.

An event indexer monitors contract activity and stores or exposes these events through an API.

Examples include:

- Market creation.
- Token transfers.
- Liquidity additions.
- Liquidity removals.
- Trading execution.
- Ownership transfers.
- Administrative updates.

The frontend should retrieve the actual indexed events.

It should not assume that an event occurred merely because a market reached a particular application state.

14. BACKEND LIFECYCLE RECORDS

Some application events may not originate directly from smart contracts.

Examples include:

- Market initialization.
- Backend-managed status transitions.
- Administrative lifecycle changes.
- Internal market processing milestones.

These records should be retrieved from the backend lifecycle service.

They should retain their original identifiers and timestamps.

15. STABLE EVENT IDENTIFIERS

Stable identifiers are essential for reliable rendering.

Random identifiers should not be generated during React rendering.

For contract events, a deterministic identifier may be constructed from:

- Chain identifier.
- Contract address.
- Transaction hash.
- Event log index.

For backend events, the backend-provided primary event ID should be used.

This allows React to preserve event identity when new records arrive.

It also helps prevent duplicates.

16. EVENT NORMALIZATION

Contract and backend records may use different field names.

A normalization layer should transform them into a consistent interface.

Recommended normalized fields:

interface TimelineEvent {
  id: string;
  type: string;
  title: string;
  description?: string;
  timestamp: string;
  transactionHash?: string;
  source: "contract" | "backend";
}

Normalization should preserve the original event identity.

Missing optional fields should remain optional.

Invalid timestamps should be rejected or flagged.

17. EVENT DEDUPLICATION

When retrieving records from multiple services, the same activity may appear more than once.

Deduplication should use reliable source identifiers.

A contract event should not automatically be considered identical to a backend lifecycle event merely because their descriptions or timestamps are similar.

A deterministic deduplication key should be used.

18. EVENT ORDERING

Timeline events should be ordered using their actual timestamps.

The interface should use a consistent timezone presentation.

The stored timestamp should remain in a standard machine-readable format, preferably ISO 8601 or an equivalent UTC representation.

19. EVENT TIMELINE RENDERING

Each event should present the information available for that event.

Recommended fields:

- Event title.
- Event type.
- Description.
- Timestamp.
- Source.
- Transaction hash, where applicable.

Transaction hashes may link to a block explorer if the application already supports verified explorer URLs.

20. EVENT TIMELINE ERROR HANDLING

The component should support four distinct states.

Loading: Event retrieval is in progress.

Success: Events have been retrieved.

Empty: The request succeeded but no events were returned.

Error: The request failed or returned invalid data.

The interface should never fabricate events to fill an empty timeline.

21. EVENTTIMELINE ACCEPTANCE CRITERIA

- No fictional creation events.
- No fictional trading events.
- No fictional milestones.
- Indexed contract events retrieved successfully.
- Backend lifecycle records retrieved successfully.
- Stable event identifiers.
- Correct event ordering.
- Appropriate deduplication.
- Accurate timestamps.
- Correct loading state.
- Correct empty state.
- Correct error state.

22. LIQUIDITYCHART OVERVIEW

LiquidityChart provides a visual representation of market liquidity.

It should display actual market measurements rather than predefined mock datasets.

The chart should retrieve data using the selected market identifier.

The data source must provide sufficient information for the intended visualization.

23. LIQUIDITY DATA SOURCES

Liquidity data may originate from:

- Backend market records.
- Order-book snapshots.
- Liquidity pool records.
- Indexed liquidity transactions.
- Historical market measurements.

The implementation must use the appropriate source for each type of liquidity measurement.

An executed liquidity transaction is not necessarily equivalent to currently available market depth.

24. LIQUIDITY DEPTH

Liquidity depth describes the quantity of assets available at different price levels or within a defined market range.

Where the backend supports it, the chart should distinguish between:

- Bid-side liquidity.
- Ask-side liquidity.
- Total available depth.

The measurement method should be documented.

25. HISTORICAL LIQUIDITY

Historical liquidity records describe liquidity measurements over time.

Each record should include:

- Measurement timestamp.
- Market identifier.
- Token quantity.
- Quote asset value.
- Relevant depth information.

The chart should use the original measurements.

It should not create artificial historical records to fill gaps.

26. LIQUIDITY MEASUREMENT UNITS

Units should be explicit.

Examples include:

- ETH.
- USDC.
- USDT.
- USD.
- Token quantity.
- Base asset quantity.
- Quote asset quantity.

The application must not display an unlabeled numerical value when the unit is known.

27. LIQUIDITY CHART PERIODS

The chart may support multiple historical periods.

Examples:

- 24 hours.
- 7 days.
- 30 days.
- 90 days.

The selected period should correspond to the actual backend query.

The chart must not imply that the dataset covers an entire period if the backend returned only a partial range.

28. LIQUIDITY DATA VALIDATION

The component should validate:

- Timestamp format.
- Numeric liquidity values.
- Market identifiers.
- Asset denomination.
- Optional bid and ask depth.
- Duplicate measurements.

Invalid measurements should not be rendered as genuine market information.

29. CHART RENDERING REQUIREMENTS

The chart should:

- Render actual liquidity measurements.
- Preserve chronological ordering.
- Display appropriate axes.
- Display units.
- Display reporting periods.
- Handle incomplete historical data.
- Avoid synthetic data points.
- Avoid misleading interpolations.

30. LIQUIDITYCHART ERROR HANDLING

The chart should distinguish between:

- Initial loading.
- Successful data retrieval.
- Successful empty response.
- Invalid response.
- Backend failure.

An empty chart should not automatically be populated with sample information.

31. LIQUIDITYCHART ACCEPTANCE CRITERIA

- Mock depth removed.
- Mock historical data removed.
- Actual liquidity records integrated.
- Correct measurement units.
- Correct historical periods.
- Correct timestamp handling.
- Correct empty state.
- Correct error state.
- No fabricated chart measurements.

32. LIQUIDITYDISPLAY OVERVIEW

LiquidityDisplay summarizes market liquidity.

It should use the same underlying market data definitions as LiquidityChart.

This avoids situations where the summary displays one liquidity value while the chart represents an incompatible measurement.

33. LIQUIDITY ACTIVITY RECORDS

The component should retrieve real liquidity records.

Possible information includes:

- Liquidity additions.
- Liquidity removals.
- Latest liquidity measurements.
- Current pool reserves.
- Historical liquidity changes.

The component must distinguish between liquidity activity and current available liquidity.

These are related but different measurements.

34. LIQUIDITY SUMMARY CALCULATIONS

Any summarized value must have a clearly defined calculation.

For example, total pool reserves may be different from available order-book depth.

The application should not add incompatible measurements together.

USD valuation must use a valid price source and an explicitly defined conversion method.

35. DATA CONSISTENCY

LiquidityDisplay and LiquidityChart should share:

- Market identifiers.
- Asset denomination.
- Measurement conventions.
- Timestamp standards.
- Relevant backend data definitions.

This does not necessarily mean that both components must display identical numerical values.

A summary and a historical chart may represent different measurements.

Their definitions must simply remain consistent and understandable.

36. LATEST LIQUIDITY MEASUREMENTS

The latest measurement should be selected using the actual record timestamp.

The implementation should not assume that the first returned record is always the newest unless the API explicitly guarantees descending ordering.

37. MISSING LIQUIDITY INFORMATION

Missing information should not be silently converted to zero.

For example, a missing USD valuation does not mean that the liquidity value is zero USD.

The interface should display unavailable information or omit optional fields appropriately.

38. LIQUIDITYDISPLAY ACCEPTANCE CRITERIA

- Synthesized activity removed.
- Actual liquidity records integrated.
- Consistent data definitions.
- Accurate timestamps.
- Correct asset denomination.
- No fabricated measurements.
- Missing values handled appropriately.
- Empty and error states implemented.

39. VOLUMESTATS OVERVIEW

VolumeStats provides trading volume information across different reporting periods.

The component should calculate its statistics using confirmed fills.

Independent generated datasets should be removed.

40. CONFIRMED TRADING FILLS

A confirmed fill represents an executed trade that has satisfied the application's required confirmation criteria.

The backend should expose reliable fill records.

Each record should include:

- Unique fill identifier.
- Execution timestamp.
- Executed quantity.
- Execution price.
- Confirmation status.
- Relevant asset denomination.

The frontend must use the actual confirmation status.

It should not assume that a transaction is confirmed merely because it exists in a transaction list.

41. TRADING VOLUME CALCULATION

Where the execution price is denominated in USD:

Fill Volume = Executed Quantity × Execution Price.

Total Trading Volume = Sum of Eligible Confirmed Fill Values.

The calculation must account for token decimals and asset denomination.

For non-USD quote assets, the application must use an appropriate verified conversion before reporting USD-denominated volume.

42. TIMEFRAME AGGREGATION

The component should support the configured reporting periods.

Examples include:

- 24 hours.
- 7 days.
- 30 days.
- 90 days.

When the user changes the timeframe, the component should retrieve the appropriate confirmed fills or request a backend aggregation for that period.

The selected timeframe should be reflected in the displayed information.

43. REPORTING PERIOD BOUNDARIES

The backend and frontend must agree on reporting period boundaries.

A 24-hour period should represent a clearly defined rolling or calendar period.

The same applies to weekly and monthly periods.

The system should document whether periods are rolling windows or calendar-based windows.

All calculations should use consistent timezone rules.

44. EXCLUDING UNCONFIRMED TRANSACTIONS

The following should not contribute to confirmed volume:

- Pending transactions.
- Rejected transactions.
- Failed transactions.
- Cancelled orders that never executed.
- Unconfirmed fills.

Only records satisfying the application's confirmation requirements should contribute.

45. ZERO TRADING ACTIVITY

A successful backend request returning no confirmed fills represents zero trading activity.

The interface should communicate this clearly.

Recommended message:

"No confirmed trading activity for this period."

A zero result should be displayed only when the data source successfully confirms that no eligible records exist.

46. UNAVAILABLE TRADING DATA

Unavailable data represents a retrieval or service problem.

Examples include:

- Network failure.
- Server error.
- Indexer unavailable.
- Invalid backend response.
- Authentication failure.
- Timeout.

The interface should display an appropriate error message.

It must not convert these failures into zero volume.

47. VOLUMESTATS ACCEPTANCE CRITERIA

- Generated datasets removed.
- Confirmed fills retrieved.
- Correct timeframe aggregation.
- Unconfirmed fills excluded.
- Correct volume calculation.
- Correct asset denomination.
- Accurate timestamps.
- Zero activity handled correctly.
- Unavailable data handled correctly.

48. SHARED API SERVICE LAYER

The API service layer centralizes backend communication.

It should provide reusable methods for retrieving:

- Timeline events.
- Liquidity records.
- Confirmed fills.

This prevents multiple components from implementing their own independent API logic.

49. API CONFIGURATION

The backend URL should be configured through environment variables.

Example:

"NEXT_PUBLIC_API_URL=https://api.example.com"

The actual value should come from the project's deployment configuration.

Secrets must never be placed in public frontend environment variables.

50. API REQUEST MANAGEMENT

API requests should:

- Use the correct HTTP method.
- Encode dynamic URL parameters.
- Validate response status.
- Handle network failures.
- Support cancellation where appropriate.
- Return predictable data structures.

51. RESPONSE VALIDATION

A successful HTTP response does not automatically guarantee valid data.

The service layer should validate the returned structure.

Important validation fields include:

- IDs.
- Timestamps.
- Numeric quantities.
- Transaction hashes.
- Market identifiers.
- Confirmation status.

Malformed records should be rejected or handled explicitly.

52. ERROR HANDLING ARCHITECTURE

The implementation should use consistent error handling.

Possible error categories:

Error| Meaning
400| Invalid request
401| Authentication required
403| Access denied
404| Resource unavailable
429| Rate limit exceeded
500| Internal server error
503| Service unavailable
Network error| No successful connection

The frontend should present appropriate messages without exposing sensitive backend implementation details.

53. LOADING STATE MANAGEMENT

Every component should indicate when information is being retrieved.

Loading states should not display fabricated values.

If a new timeframe or market is selected, stale information should not be mistaken for the newly selected dataset.

54. EMPTY STATE MANAGEMENT

An empty state represents a successful request with no relevant records.

Examples:

- No events recorded.
- No liquidity records available.
- No confirmed trading activity.

Empty states should be informative and distinct from error messages.

55. ERROR STATE MANAGEMENT

Error states represent unsuccessful data retrieval.

The interface may provide a retry action where supported.

It should not silently substitute mock values.

56. DATA SYNCHRONIZATION

The components should use consistent market identifiers and backend definitions.

Where market data changes, the application should refresh affected views using an appropriate invalidation or subscription mechanism.

57. REACT STATE MANAGEMENT

React state should be used for:

- Retrieved records.
- Loading status.
- Error information.
- Selected timeframe.
- Selected market.

Derived values should be calculated from the retrieved data.

They should not be independently generated.

58. COMPONENT LIFECYCLE

Data fetching should respond to relevant changes.

Examples:

- Contract address changes.
- Market ID changes.
- Selected timeframe changes.

Unnecessary requests should be avoided.

59. REQUEST CANCELLATION

When a component unmounts or its query changes, outdated requests should not update its state.

AbortController or an equivalent request lifecycle mechanism can be used.

60. RACE CONDITION PREVENTION

Multiple requests may complete in a different order from the order in which they were started.

The application should ensure that older results cannot overwrite newer selections.

61. DATA REFRESH STRATEGY

The application may use:

- Manual refresh.
- Scheduled polling.
- Query invalidation.
- WebSocket subscriptions.

The appropriate approach depends on the backend's data update characteristics.

62. PERFORMANCE OPTIMIZATION

Large datasets should not be downloaded unnecessarily.

Recommended improvements include:

- Backend-side filtering.
- Pagination.
- Timeframe-specific queries.
- Response caching.
- Shared query caching.
- Efficient aggregation.
- Limited chart data points.

63. BACKEND INTEGRATION REQUIREMENTS

The backend must provide the records required by each component.

The frontend should not be responsible for inventing missing market information.

Backend responses must be consistent, documented, and validated.

64. SUGGESTED API ENDPOINTS

The following routes are illustrative.

Method| Endpoint| Purpose
GET| "/contracts/:address/events"| Indexed events
GET| "/contracts/:address/lifecycle"| Lifecycle records
GET| "/markets/:id/liquidity"| Liquidity measurements
GET| "/markets/:id/fills"| Confirmed fills

These routes must be mapped to the existing backend implementation.

65. SUGGESTED RESPONSE STRUCTURES

Contract Events

{
  "data": [
    {
      "id": "event-123",
      "type": "LIQUIDITY_ADDED",
      "title": "Liquidity Added",
      "timestamp": "2026-11-24T10:00:00Z",
      "transactionHash": "0x...",
      "source": "contract"
    }
  ]
}

Liquidity Records

{
  "data": [
    {
      "timestamp": "2026-11-24T10:00:00Z",
      "tokenAmount": 2500,
      "usdValue": 5000,
      "bidDepth": 1200,
      "askDepth": 1300
    }
  ]
}

Confirmed Fills

{
  "data": [
    {
      "id": "fill-123",
      "timestamp": "2026-11-24T10:00:00Z",
      "quantity": 100,
      "price": 2.5,
      "status": "confirmed"
    }
  ]
}

These examples illustrate possible response structures and are not proof that the existing backend uses these schemas.

66. BACKEND RESPONSIBILITIES

The backend should:

1. Retrieve actual contract events.
2. Store or expose lifecycle records.
3. Retrieve liquidity measurements.
4. Identify confirmed trading fills.
5. Apply appropriate timeframe filters.
6. Return stable identifiers.
7. Return accurate timestamps.
8. Validate incoming query parameters.
9. Handle pagination.
10. Provide consistent error responses.

67. DATABASE CONSIDERATIONS

Where records are stored in a database, the implementation should use suitable indexes.

Potential indexes include:

- Contract address.
- Market ID.
- Event timestamp.
- Transaction hash.
- Event log index.
- Fill ID.
- Fill confirmation status.
- Execution timestamp.

These indexes can improve retrieval performance for historical market analytics.

68. BLOCKCHAIN INDEXING REQUIREMENTS

The event indexer should maintain reliable contract event records.

It should account for:

- Chain identification.
- Contract address.
- Transaction hash.
- Log index.
- Block number.
- Event timestamp.
- Confirmation or finality status.
- Reorganizations where relevant.

An event should not be treated as finalized unless it satisfies the application's blockchain confirmation policy.

69. DATA INTEGRITY

Data integrity should be maintained throughout the retrieval process.

The frontend must not silently modify the meaning of backend records.

All transformations should preserve the original identifiers and measurement definitions.

70. SECURITY CONSIDERATIONS

The implementation should:

- Validate contract addresses.
- Validate market identifiers.
- Use established authentication mechanisms.
- Avoid exposing private credentials.
- Handle untrusted API responses safely.
- Avoid rendering unescaped external content.
- Respect backend authorization rules.

71. ENVIRONMENT CONFIGURATION

Example development configuration:

NEXT_PUBLIC_API_URL=http://localhost:3001/api

Example production configuration:

NEXT_PUBLIC_API_URL=https://api.example.com

Environment configuration should be managed through the application's existing deployment system.

72. FRONTEND INTEGRATION

Each component should receive the relevant identifier through its props.

Examples:

- EventTimeline receives a contract address.
- LiquidityChart receives a market ID.
- LiquidityDisplay receives a market ID.
- VolumeStats receives a market ID.

The components should not hardcode specific markets.

73. COMPONENT INTEGRATION

The updated components should preserve existing interfaces wherever possible.

Existing styling, layout, navigation, and application behavior should remain intact unless modification is necessary for accurate data presentation.

74. TESTING STRATEGY

Testing should verify both the correctness of the returned data and the behavior of the interface.

Testing should cover:

- Unit tests.
- Integration tests.
- API tests.
- Error handling.
- Empty responses.
- Invalid records.
- Timeframe changes.
- Performance.

75. UNIT TESTING

Unit tests should verify individual functions.

Examples:

- Event normalization.
- Event identifier generation.
- Event deduplication.
- Timestamp sorting.
- Liquidity validation.
- Fill filtering.
- Volume aggregation.

76. INTEGRATION TESTING

Integration tests should verify that components correctly communicate with the API service layer.

They should ensure that successful API responses result in correct interface updates.

77. API TESTING

API tests should verify:

- Correct routes.
- Correct query parameters.
- Correct response schemas.
- Correct HTTP statuses.
- Correct authentication.
- Correct error responses.

78. EVENTTIMELINE TESTING

Test cases:

1. Contract events load successfully.
2. Lifecycle events load successfully.
3. Both sources are combined.
4. Duplicate records are handled.
5. Stable identifiers are preserved.
6. Events appear in the correct order.
7. Empty responses display the correct message.
8. Failed requests display an error.

79. LIQUIDITYCHART TESTING

Test cases:

1. Actual liquidity data loads.
2. Historical measurements render correctly.
3. Bid and ask depth are displayed where available.
4. Measurement units are correct.
5. Reporting periods are correct.
6. Missing data is handled.
7. API failures are handled.
8. Mock data is not used.

80. LIQUIDITYDISPLAY TESTING

Test cases:

1. Liquidity records load.
2. Latest measurements are selected correctly.
3. USD values are displayed correctly.
4. Token quantities are displayed correctly.
5. Missing measurements are handled.
6. Empty records are handled.
7. Backend errors are handled.
8. Synthesized activity is removed.

81. VOLUMESTATS TESTING

Test cases:

1. Confirmed fills are retrieved.
2. Unconfirmed fills are excluded.
3. Volume calculations are correct.
4. Timeframe changes work.
5. Empty periods display zero activity.
6. Failed requests display unavailable data.
7. Invalid quantities are rejected.
8. Invalid prices are rejected.
9. Asset denomination is respected.

82. EDGE CASE TESTING

The implementation should account for:

- Empty event collections.
- Duplicate contract events.
- Invalid transaction hashes.
- Missing timestamps.
- Negative liquidity quantities.
- Missing USD valuations.
- Empty trading periods.
- Large fill collections.
- Delayed backend responses.
- Timeframe changes during pending requests.

83. ERROR SCENARIO TESTING

Simulate:

- Network disconnection.
- Server unavailable.
- Request timeout.
- Authentication failure.
- Invalid JSON.
- Malformed response.
- Missing records.
- Indexer synchronization delays.

The interface should respond predictably in each situation.

84. PERFORMANCE TESTING

Performance tests should examine:

- Large event histories.
- Large liquidity datasets.
- Large confirmed fill collections.
- Repeated timeframe changes.
- Multiple simultaneous component requests.

The application should remain responsive when processing larger datasets.

85. ACCESSIBILITY REQUIREMENTS

The interface should:

- Use meaningful headings.
- Provide accessible loading indicators.
- Communicate errors clearly.
- Use readable contrast.
- Support keyboard navigation.
- Provide accessible chart descriptions.
- Avoid relying on color alone to communicate market status.

86. USER INTERFACE REQUIREMENTS

The existing interface should remain visually consistent.

Only the underlying data behavior should change unless a presentation modification is required.

The components should maintain:

- Existing layout conventions.
- Existing responsive behavior.
- Existing styling system.
- Consistent numerical formatting.
- Clear units.
- Clear reporting periods.

87. MONITORING AND LOGGING

The application should record useful diagnostic information.

Examples include:

- Failed API requests.
- Invalid backend responses.
- Event indexing delays.
- Liquidity retrieval failures.
- Volume aggregation errors.

Logs should not contain private credentials or unnecessary sensitive information.

88. TROUBLESHOOTING

Timeline is empty

Check:

- Contract address.
- Indexed event availability.
- Backend lifecycle endpoint.
- API authentication.
- Indexer synchronization.

Liquidity chart is empty

Check:

- Market identifier.
- Liquidity endpoint.
- Historical record availability.
- Measurement format.
- API response structure.

LiquidityDisplay differs from LiquidityChart

Check:

- Measurement definitions.
- Data timestamps.
- Market identifiers.
- Asset denominations.
- Whether both components use the same source.

VolumeStats displays zero

Check whether the backend successfully returned an empty confirmed-fill collection.

If the request failed, the component should display an unavailable-data state instead.

Timeframe changes do not update statistics

Check:

- Selected timeframe state.
- API query parameters.
- Request cancellation.
- Backend filtering.
- Response caching.

89. COMMON IMPLEMENTATION MISTAKES

Avoid the following:

1. Generating random event IDs.
2. Creating fictional timeline records.
3. Using mock liquidity as a fallback.
4. Treating liquidity activity as current liquidity depth.
5. Adding incompatible liquidity measurements.
6. Displaying unlabeled numerical values.
7. Assuming every fill price is USD-denominated.
8. Including pending transactions in confirmed volume.
9. Treating API failures as zero activity.
10. Assuming backend records are always correctly ordered.
11. Ignoring token decimal precision.
12. Ignoring stale requests.
13. Using array indexes as long-term event identifiers.
14. Silently replacing invalid data with fabricated values.
15. Hiding backend errors.

90. DEPLOYMENT CONSIDERATIONS

Before deployment:

- Confirm API configuration.
- Verify production endpoint availability.
- Verify authentication.
- Verify backend response structures.
- Confirm blockchain indexer synchronization.
- Test market identifiers.
- Test historical queries.
- Test empty responses.
- Test error states.
- Run automated tests.
- Verify existing component imports.
- Confirm that no mock data remains in production paths.

91. FUTURE IMPROVEMENTS

Potential future enhancements include:

Real-Time Timeline Updates

WebSocket subscriptions can deliver new contract events without requiring manual refreshes.

Live Liquidity Monitoring

Liquidity records can be refreshed as new measurements become available.

Advanced Historical Charts

Users may be able to compare liquidity changes across multiple historical periods.

Buy and Sell Volume Breakdown

Confirmed fills can be categorized according to trade direction.

Market Performance Comparisons

Users may compare trading volume across different markets.

Event Filtering

Timeline events may be filtered by type, source, or date.

Transaction Explorer Integration

Verified transaction hashes can link directly to the appropriate block explorer.

Advanced Aggregation

Backend-side aggregation can reduce the amount of data transferred to the browser.

92. IMPLEMENTATION CHECKLIST

EventTimeline

- [ ] Remove fictional event generation.
- [ ] Connect indexed contract events.
- [ ] Connect lifecycle records.
- [ ] Normalize event schemas.
- [ ] Preserve stable identifiers.
- [ ] Deduplicate overlapping records.
- [ ] Sort by timestamp.
- [ ] Add loading state.
- [ ] Add empty state.
- [ ] Add error state.

LiquidityChart

- [ ] Remove mock depth.
- [ ] Remove mock historical data.
- [ ] Connect liquidity API.
- [ ] Validate records.
- [ ] Display actual measurements.
- [ ] Label units.
- [ ] Label reporting periods.
- [ ] Add loading state.
- [ ] Add empty state.
- [ ] Add error state.

LiquidityDisplay

- [ ] Remove synthesized activity.
- [ ] Connect liquidity API.
- [ ] Display actual measurements.
- [ ] Maintain consistent definitions.
- [ ] Handle missing values.
- [ ] Add loading state.
- [ ] Add empty state.
- [ ] Add error state.

VolumeStats

- [ ] Remove generated datasets.
- [ ] Retrieve confirmed fills.
- [ ] Validate fill records.
- [ ] Exclude unconfirmed fills.
- [ ] Aggregate selected reporting periods.
- [ ] Verify asset denomination.
- [ ] Handle zero activity.
- [ ] Handle unavailable data.
- [ ] Add loading state.
- [ ] Test timeframe changes.

93. ACCEPTANCE CRITERIA

The implementation is complete when all four components use actual backend or indexed data sources.

EventTimeline must display real events with stable identifiers.

LiquidityChart must display actual liquidity measurements with clearly identified units and reporting periods.

LiquidityDisplay must retrieve actual liquidity records rather than synthesizing activity.

VolumeStats must aggregate confirmed fills over the selected timeframe.

Successful empty responses must be distinguished from unavailable data.

All components must implement appropriate loading, empty, and error states.

The application must not present fictional market information as genuine activity.

94. EXPECTED OUTCOMES

The expected results include:

1. Improved accuracy of market analytics.
2. Elimination of fictional timeline events.
3. More reliable contract activity histories.
4. Accurate liquidity representations.
5. Consistent liquidity information.
6. Reliable confirmed trading volume.
7. Correct timeframe reporting.
8. Improved error handling.
9. Better data traceability.
10. Improved confidence in displayed market information.

The architecture should also make future enhancements easier because data retrieval and presentation responsibilities are clearly separated.

95. CONCLUSION

The Market Analytics Data Integration implementation addresses the limitations associated with locally generated market information.

By replacing fictional timeline events, mock liquidity datasets, synthesized liquidity activity, and generated trading volume with actual backend and indexed records, the application establishes a more reliable foundation for presenting market information.

EventTimeline becomes responsible for presenting real contract and backend lifecycle events.

LiquidityChart becomes responsible for visualizing actual liquidity measurements.

LiquidityDisplay becomes responsible for presenting verified liquidity summaries.

VolumeStats becomes responsible for aggregating confirmed trading fills over clearly defined reporting periods.

The implementation also establishes consistent validation, loading, empty, and error-handling practices across the four components.

These changes improve data integrity, reduce the risk of misleading market information, and provide a foundation for future real-time market analytics capabilities.

Ultimately, the objective is to ensure that every displayed event, liquidity measurement, and trading statistic represents information that can be traced to an appropriate and reliable data source.

---

END OF DOCUMENT

Document status: Technical implementation specification.

Important: This README describes the intended architecture and implementation requirements. Actual API routes, response schemas, and integration status must be verified against the existing repository before the implementation is considered complete.

## Testing consumer integrations

See [Testing your integration](docs/testing-your-integration.md) for HTTP mocks,
testnet account setup, response shape checks, cache timing, and rate-limit advice.

