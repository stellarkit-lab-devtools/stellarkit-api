# Environment Configuration Guide

This guide explains the Stellar network environment variables and how to configure StellarKit API for development, testing, and production.

## Cluster workers

`CLUSTER_WORKERS` controls the managed Node.js worker pool. It defaults to `1`,
which runs without clustering; set it to a positive integer or `auto` to use
available CPUs. The worker count is capped by `CLUSTER_MAX_WORKERS`, which
defaults to `8`. When multiple workers are enabled, the primary process
restarts crashed workers with exponential backoff (up to 30 seconds) and stops
restarting after more than 10 crashes in one minute.

On `SIGTERM` or `SIGINT`, the primary forwards the signal to workers and waits
`SHUTDOWN_TIMEOUT_MS` (default `10000`) before force-killing remaining workers.
Each worker has its own in-memory cache and rate-limit state. Configure shared
stores if those states need to be consistent across workers.

```env
CLUSTER_WORKERS=auto
CLUSTER_MAX_WORKERS=8
SHUTDOWN_TIMEOUT_MS=10000
```

## Quick Reference

| Environment | Network | Horizon URL | Use Case |
|---|---|---|---|
| **Development** | `testnet` | `https://horizon-testnet.stellar.org` | Local development, testing features |
| **Staging** | `testnet` | `https://horizon-testnet.stellar.org` | QA, integration testing |
| **Production** | `mainnet` | `https://horizon.stellar.org` | Live transactions with real value |

---

## STELLAR_NETWORK

**Variable:** `STELLAR_NETWORK`  
**Default:** `testnet`  
**Accepted values:** `testnet` or `mainnet`  
**Required:** No (but recommended to set explicitly)

### What Does It Do?

This variable tells StellarKit API which Stellar blockchain network to connect to. It determines:

- Which Horizon server to use for blockchain queries
- Whether testnet-only features (like Friendbot) are available
- The scope of available accounts, transactions, and assets
- Network-specific rate limits and features

### Testnet vs Mainnet

#### **Testnet** (Test SDF Network ; September 2015)

**For:** Development, testing, and experimentation

```env
STELLAR_NETWORK=testnet
```

**Characteristics:**
- Free to use, no real money required
- Accounts and balances reset on a regular cadence
- Friendly for rapid iteration and breaking changes
- Full feature parity with mainnet (for testing purposes)
- Friendbot endpoint available to fund accounts without payment

**Use cases:**
- Building and testing new features
- Integration testing before production
- QA and staging environments
- Learning Stellar development

**Important:**
- Do NOT store production private keys on testnet
- Do NOT use real funds or production accounts on testnet
- Testnet data is not persistent and resets periodically

#### **Mainnet** (Public Global Stellar Network ; September 2015)

**For:** Production deployments with real value

```env
STELLAR_NETWORK=mainnet
```

**Characteristics:**
- Production network where transactions involve real value
- All data is persistent (never reset)
- Accounts, balances, and transaction history are permanent
- Friendbot is NOT available (use real funds to create accounts)
- Subject to network fees for all transactions

**Use cases:**
- Live production deployments
- Real financial applications and payment systems
- Wallet and exchange integrations
- Live trading and market interactions

**Critical warnings:**
- ALWAYS use secure key management (hardware wallets, vaults, etc.)
- ALWAYS use environment-specific configurations
- ALWAYS set `STELLAR_NETWORK=mainnet` explicitly before deploying to production
- ALWAYS test thoroughly on testnet before moving to mainnet
- Do NOT commit mainnet private keys to version control

### Environment-Specific Configuration

```bash
# Development
export STELLAR_NETWORK=testnet

# Production
export STELLAR_NETWORK=mainnet
```

Or in your `.env` file:

```env
# .env.development
STELLAR_NETWORK=testnet

# .env.production
STELLAR_NETWORK=mainnet
```

---

## LOG_LEVEL

**Variable:** `LOG_LEVEL`  
**Default:** `info`  
**Accepted values:** `fatal`, `error`, `warn`, `info`, `debug`, `trace`  
**Required:** No

### What Does It Do?

This variable controls the verbosity of application logs. StellarKit uses Pino for structured logging and emits logs at different severity levels.

### Log Levels (in order of severity)

| Level | Use Case | Examples |
|-------|----------|----------|
| `fatal` | Critical failures, process will likely exit | Database connection lost |
| `error` | Runtime errors that need attention | Request failed, validation error |
| `warn` | Unexpected but recoverable situations | Cache miss on expected hit |
| `info` | Important state changes and events | Request completed, service started |
| `debug` | Developer diagnostic info | Cache hit/miss details, env config |
| `trace` | Extremely detailed execution flow | Function entry/exit, data values |

### Configuration Examples

```bash
# Production: catch errors and important events only
LOG_LEVEL=info

# Development: include debug diagnostics
LOG_LEVEL=debug

# Troubleshooting: maximum detail
LOG_LEVEL=trace
```

Or in your `.env` file:

```env
LOG_LEVEL=debug
```

### Log Output Formats

The logging format depends on the `NODE_ENV` setting:

- **Development** (`NODE_ENV != production`): Pretty-printed logs with colors and timestamps
- **Production** (`NODE_ENV=production`): JSON (newline-delimited), machine-parseable for log aggregation

See [Logging Guide](./logging.md) for full details on structured logging, log parsing, and production monitoring.

### Performance Considerations

- `LOG_LEVEL=debug` or `trace` generates more logs and increases I/O usage
- In production, `LOG_LEVEL=info` is recommended for normal operation
- High verbosity (debug/trace) should be used temporarily for troubleshooting

---

## DEBUG_PARAM

**Variable:** `DEBUG_PARAM`
**Default:** `false`

Set `DEBUG_PARAM=true` to allow `?debug=true` to add upstream call details to
`meta.debug` for that request. The details include the matched route, cache
status, total upstream time, and up to 50 upstream calls. Call records include
only method, path/query, status, and duration; hosts, credentials, and headers
are omitted, and credential-like query parameters are redacted. Debug responses
use `Cache-Control: no-store`.

The query parameter is ignored unless the environment flag is enabled. Enabling
the feature with `NODE_ENV=production` logs a warning at startup. Enable it
temporarily for troubleshooting and disable it afterward.

## HORIZON_URL

For an ordered list of endpoints and sticky recovery, see
[Horizon failover](horizon-failover.md). Non-empty `HORIZON_URLS` takes precedence
over `HORIZON_URL`; `HORIZON_FAILOVER_STICKY_MS` defaults to 60000.

**Variable:** `HORIZON_URL`  
**Default:** (empty — automatically selected based on `STELLAR_NETWORK`)  
**Required:** No (leave blank in most cases)

### What Does It Do?

Horizon is the HTTP API that bridges your application to the Stellar blockchain. This variable lets you override the default Horizon endpoint — useful for:

- Connecting to private/custom Horizon instances
- Using load balancers or proxies
- Testing with staging Horizon servers
- Deploying to environments with network restrictions

### Default Behavior

When `HORIZON_URL` is left blank, StellarKit API automatically selects:

```javascript
// If STELLAR_NETWORK=testnet
HORIZON_URL = "https://horizon-testnet.stellar.org"

// If STELLAR_NETWORK=mainnet
HORIZON_URL = "https://horizon.stellar.org"
```

**Recommendation:** Leave `HORIZON_URL` blank. The automatic selection is the right choice 99% of the time.

### Custom Horizon Configuration

Only override `HORIZON_URL` if you have a specific reason:

```env
# Private Horizon instance
HORIZON_URL=https://horizon.example.com

# Load-balanced endpoint
HORIZON_URL=https://lb.stellar.example.com

# Staging Horizon server
HORIZON_URL=https://horizon-staging.example.com
```

### Official Horizon Endpoints

- **Testnet:** `https://horizon-testnet.stellar.org`
- **Mainnet:** `https://horizon.stellar.org`
- **Status page:** https://stellar.statuspage.io

### What is Horizon?

Horizon is Stellar's official REST API. StellarKit uses it to:

- Fetch account balances and details
- Query transaction and operation history
- Stream real-time ledger updates
- Look up assets and liquidity pools
- Estimate transaction fees
- Retrieve order book data and trading information

Every API endpoint in StellarKit ultimately queries Horizon for blockchain data.

---

## NODE_ENV

**Variable:** `NODE_ENV`  
**Default:** `development`  
**Accepted values:** `development`, `production`, `test`  
**Required:** No

### Development vs Production

Setting `NODE_ENV=production` enables:

- JSON log output (instead of pretty-print)
- Optimized error messages (sensitive details suppressed)
- Production-ready performance tuning

Example:

```env
# Development
NODE_ENV=development
LOG_LEVEL=debug

# Production
NODE_ENV=production
LOG_LEVEL=info
```

See [Logging Guide](./logging.md) for more on how `NODE_ENV` affects logging behavior.

---

## MIN_RESPONSE_TIME_MS

**Variable:** `MIN_RESPONSE_TIME_MS`  
**Default:** `200`  
**Accepted values:** Any non-negative integer (milliseconds). Invalid, negative, or non-numeric values fall back to the default.  
**Required:** No

### What Does It Do?

This variable sets a floor on how quickly **format-validation rejections** (HTTP 400) are returned by account routes, to prevent account enumeration through response timing.

A malformed account ID fails synchronously during format validation, before any Horizon request is made. A well-formed but non-existent account, by contrast, requires a full Horizon round trip before the API can return its 404. Without padding, an attacker can measure the difference: a fast 400 means the address was structurally invalid, while a slow response means the address was well formed and therefore potentially real.

When set, `MIN_RESPONSE_TIME_MS` delays the targeted validation 400 responses until at least this many milliseconds have elapsed since the request entered the account router. The delay applies only to these validation errors:

- `InvalidAccountId` — malformed account address
- `ValidationError` — invalid query/route parameters (e.g. bad asset code or date)
- `MissingParameter` — required route parameter is empty

Successful responses (2xx) and Horizon-backed responses (including 404 `AccountNotFound`) are **never** delayed.

### Configuration Examples

```env
# Production: match typical Horizon round-trip latency
MIN_RESPONSE_TIME_MS=200

# Lower the floor (e.g. in fast internal environments)
MIN_RESPONSE_TIME_MS=100

# Disable padding entirely (not recommended in production)
MIN_RESPONSE_TIME_MS=0
```

### Performance Considerations

- A larger value increases the latency of invalid requests only; valid requests are unaffected.
- The default of 200 ms approximates a real Horizon round trip and keeps the two rejection kinds indistinguishable.
- Setting the value to `0` disables padding and reintroduces the timing difference.

See [Error Codes](./error-codes.md) for the `InvalidAccountId` response shape.

---

## Account allowlist

**Optional** | **Default:** unset (every account is served)

Restricts which accounts the `/account/:id` and `/account/:id/*` routes will serve. Set **one** of:

| Variable | Format |
|---|---|
| `ALLOWED_ACCOUNTS` | Comma-separated `G...` addresses |
| `ALLOWED_ACCOUNTS_FILE` | Path to a file with one `G...` address per line (blank lines are ignored) |

```bash
ALLOWED_ACCOUNTS_FILE=/etc/stellarkit/accounts.txt
```

- Up to 10,000 entries. Use the file for long lists, because operating systems limit the size of environment variables.
- The list is read once at startup. Restart the server to apply changes.
- Any other valid address gets `403 AccountNotAllowed`, with no upstream call. Malformed addresses still get `400 InvalidAccountId`.
- The server refuses to start when an entry is invalid, the list is empty, the file cannot be read, or both variables are set.

### Out of scope

The allowlist covers only the account in the `/account/:id` path. These routes accept addresses in other ways and are **not** restricted. If you need a strict boundary, turn them off with `DISABLED_ROUTES` or block them at your proxy.

| Where the address is | Routes |
|---|---|
| Request body | `POST /account/freeze-status`, all `POST /accounts/*` batch routes, `POST /utils/muxed-address`, `POST /utils/simulate-payment`, `POST /utils/decode-xdr`, `POST /utils/decode-transaction`, `POST /tx/decode`, webhook registration under `/webhooks` |
| Query parameters | `GET /utils/validate-account?id=`, `GET /events`, asset issuers in filters such as `assetIssuer` |
| Other paths | `GET /transactions/:id`, `GET /transactions/:id/operations`, `GET /stream/transactions/:id`, `GET /stream/payments/:id`, `GET /claimable-balances/by-sponsor/:address`, `GET /claimable-balances/:id/evaluate/:accountId`, `GET /utils/friendbot/:accountId`, and issuers in `/asset/*` and `/dex/*` |
| WebSocket messages | Subscriptions that name an account |

Allowed accounts' responses can also mention other accounts, for example payment counterparties.

---

## Network Passphrases

Network passphrases are used internally by the Stellar SDK for transaction signing. You typically don't need to configure these directly, but it's good to understand them:

### Testnet Passphrase
```
Test SDF Network ; September 2015
```

### Mainnet Passphrase
```
Public Global Stellar Network ; September 2015
```

These passphrases ensure that transactions signed on testnet cannot be replayed on mainnet and vice versa. The Stellar SDK handles this automatically.

---

## Quick Setup Examples

### Local Development

```bash
# .env.local
STELLAR_NETWORK=testnet
HORIZON_URL=
PORT=3000
NODE_ENV=development
RATE_LIMIT_MAX=100
CACHE_TTL_MS=5000
```

Start the server:
```bash
npm run dev
# Access testnet at http://localhost:3000
```

Fund a test account:
```bash
npm run seed
# Creates a funded testnet account with Friendbot
```

### Staging Environment

```bash
# .env.staging
STELLAR_NETWORK=testnet
HORIZON_URL=
PORT=3000
NODE_ENV=production
RATE_LIMIT_MAX=500
CACHE_TTL_MS=10000
```

### Production Deployment

```bash
# .env.production
STELLAR_NETWORK=mainnet
HORIZON_URL=
PORT=3000
NODE_ENV=production
RATE_LIMIT_MAX=1000
CACHE_TTL_MS=30000
```

**Before deploying to production:**

1. Set `STELLAR_NETWORK=mainnet` explicitly
2. Test all features on testnet first
3. Use secure key management (no keys in `.env` files)
4. Monitor transaction fees and network congestion
5. Set up proper error logging and alerting

---

## Switching Between Networks

To switch from testnet to mainnet:

1. Update `.env` file:
   ```env
   STELLAR_NETWORK=mainnet
   ```

2. Restart the server:
   ```bash
   npm run dev
   # or
   npm start
   ```

3. Verify connection:
   ```bash
   curl http://localhost:3000/health
   ```

4. All subsequent API calls will use mainnet data

### Verification Checklist

After switching networks, verify:

- ✅ Health check returns correct network: `GET /health`
- ✅ Network status endpoint reflects correct network: `GET /network-status`
- ✅ Account queries use correct account data
- ✅ Transaction history comes from correct network
- ✅ Fees are consistent with current network conditions

---

## Common Configuration Mistakes

### ❌ Mistake 1: Leaving testnet in production

```env
# DON'T DO THIS IN PRODUCTION
STELLAR_NETWORK=testnet  # This will cause real transactions to fail silently!
```

**Solution:** Always set `STELLAR_NETWORK=mainnet` explicitly in production.

### ❌ Mistake 2: Confusing network passphrase with STELLAR_NETWORK

```env
# DON'T DO THIS
STELLAR_NETWORK=Test SDF Network ; September 2015  # Wrong!
```

**Solution:** Use only `testnet` or `mainnet` as values.

### ❌ Mistake 3: Hardcoding Horizon URLs

```env
# DON'T DO THIS
HORIZON_URL=https://horizon-testnet.stellar.org  # Will be stale when URLs change
```

**Solution:** Leave `HORIZON_URL` blank to use defaults.

### ❌ Mistake 4: Using testnet keys in production

```env
# DON'T DO THIS
SECRET_KEY=SBXXXXX...  # If this key is from testnet, don't use it in production!
```

**Solution:** Generate new keys for production and store securely.

---

## Environment-Specific Features

### Testnet-Only Features

Some StellarKit endpoints are only available on testnet:

- **Friendbot:** `GET /utils/friendbot/:accountId` — Funds test accounts
- **Test account creation:** Free account creation without real funds

### Mainnet-Only Considerations

On mainnet, remember:

- Every transaction costs fees (denominated in stroops)
- Account creation requires an initial XLM payment
- Failed transactions consume fees regardless of outcome
- Network congestion can cause variable transaction inclusion times

---

## Troubleshooting

### Problem: "Invalid Horizon URL"

```
Error: Invalid Horizon URL
```

**Solution:** Ensure `HORIZON_URL` (if set) is a valid HTTPS endpoint.

### Problem: "Network not found"

```
Error: Network configuration not found
```

**Solution:** Set `STELLAR_NETWORK` to either `testnet` or `mainnet`.

### Problem: "Account not found" on mainnet queries

```
Error: Account GBXX... does not exist on the network
```

**Possible causes:**
- Account exists on testnet but not mainnet (expected)
- Account address is incorrect
- `STELLAR_NETWORK` is set to wrong value

**Solution:** Verify the account exists on the network you're querying.

### Problem: Slow API responses

**Possible causes:**
- Horizon server congestion
- Network latency
- Large result sets

**Solution:**
- Check Horizon status at https://stellar.statuspage.io
- Use pagination for large result sets
- Consider caching frequently-accessed data

---

## Related Documentation

- [Logging Guide](./logging.md) - Configure log levels, understand structured logging, and parse production JSON logs
- [Stellar Networks Documentation](https://developers.stellar.org/docs/learn/networks)
- [Horizon API Reference](https://developers.stellar.org/docs/data/apis/horizon)
- [Stellar Status Page](https://stellar.statuspage.io)
- [Stellar SDK Documentation](https://github.com/stellar/py-stellar-base)

---

## Summary

| Setting | Development | Production |
|---|---|---|
| `STELLAR_NETWORK` | `testnet` | `mainnet` |
| `HORIZON_URL` | (empty) | (empty) |
| `NODE_ENV` | `development` | `production` |
| `MIN_RESPONSE_TIME_MS` | `200` | `200` |
| Data persistence | ❌ Resets periodically | ✅ Permanent |
| Real value at risk | ❌ No | ✅ Yes |
| Friendbot available | ✅ Yes | ❌ No |
| Key management | Relaxed | 🔒 Strict |
## Request tracing and WebSocket limits

`TRACE_PROPAGATION` defaults to `true`. StellarKit accepts a strict version-00
W3C `traceparent`, rejects zero trace/span IDs, and creates a local trace when
the header is invalid or absent. Request logs contain `traceId` and `spanId`.
Responses return the request's trace ID with a new server span ID; Horizon and
RPC calls receive child spans. A valid parent's `tracestate` passes upstream
when its length is at most 512 characters; longer values are discarded.
Set `TRACE_PROPAGATION=false` to ignore incoming context and omit outgoing
propagation headers. Locally generated trace and span IDs remain in logs.

`WS_MAX_SUBSCRIPTIONS` (default `10`) and `WS_SUBSCRIBE_RATE_LIMIT` (default `30`
attempts per minute) configure [multiplexed WebSocket streams](streaming.md).

