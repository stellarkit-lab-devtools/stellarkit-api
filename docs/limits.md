# Limits, Caps and Defaults

Every numeric limit, cap and default currently implemented in the codebase, in one table. Each row names the source file and constant, and whether an environment variable can change it.

> If a limit is not in this table, it is not enforced today. Do not rely on a value you saw in a README, an issue or a `.env.example` comment — check the source file named here.

## Table

| Area | Limit / default | Value | Source file | Constant | Env var? |
| --- | --- | --- | --- | --- | --- |
| Response compression | Minimum JSON response size | `1024` bytes (1 KB) | `src/middleware/responseCompression.js` | `RESPONSE_COMPRESSION_THRESHOLD_BYTES` | No |
| Ledger timing | Default ledger window | `100` ledgers | `src/routes/network.js` | `LEDGER_TIMING_DEFAULT_WINDOW` | No |
| Ledger timing | Maximum ledger window | `200` ledgers | `src/routes/network.js` | `LEDGER_TIMING_MAX_WINDOW` | No |
| Rate limiting | Default requests per window per route group | `100` | `src/middleware/rateLimit.ts` | `DEFAULT_RATE_LIMIT_MAX` | Yes — `RATE_LIMIT_MAX` |
| Rate limiting | Maximum requests per window per route group | `1000` | `src/middleware/rateLimit.ts` | `MAX_RATE_LIMIT_MAX` | No — hard cap on `RATE_LIMIT_MAX` |
| Rate limiting | Window length | `60` seconds | `src/middleware/rateLimit.ts` | `RATE_LIMIT_WINDOW_SECONDS` | Yes — `RATE_LIMIT_WINDOW_SECONDS` |
| Rate limiting | Burst allowance above the per-group limit | `20` requests | `src/middleware/rateLimit.ts` | `RATE_LIMIT_BURST` | Yes — `RATE_LIMIT_BURST` |
| Rate limiting | Per-route-group override: `GET /status` | `300` requests / window | `src/routes/status.ts` | `STATUS_RATE_LIMIT_MAX` | No |
| Rate limiting | Per-route-group override: batch endpoints | `20` requests / window | `src/routes/batch.ts` | `BATCH_RATE_LIMIT_MAX` | No |
| Rate limiting | Per-route-group override: write endpoints | `30` requests / window | `src/routes/write.ts` | `WRITE_RATE_LIMIT_MAX` | No |
| Request timeout | Server-side request timeout | `30` seconds | `src/server.ts` | `REQUEST_TIMEOUT_MS` | Yes — `REQUEST_TIMEOUT_MS` |
| Request timeout | Upstream fetch timeout | `10` seconds | `src/lib/upstream.ts` | `UPSTREAM_TIMEOUT_MS` | Yes — `UPSTREAM_TIMEOUT_MS` |
| Request body | Maximum request body size | `1` MB (`1048576` bytes) | `src/server.ts` | `BODY_SIZE_LIMIT` | Yes — `BODY_SIZE_LIMIT` |
| Batch | Maximum hashes per batch status request | `20` | `src/routes/batch.ts` | `MAX_BATCH_HASHES` | No |
| Batch | Maximum items per batch write request | `50` | `src/routes/batch.ts` | `MAX_BATCH_WRITE_ITEMS` | No |
| Query — `?days` | Default lookback window | `7` days | `src/routes/history.ts` | `DEFAULT_DAYS` | Yes — `DEFAULT_DAYS` |
| Query — `?days` | Maximum lookback window | `90` days | `src/routes/history.ts` | `MAX_DAYS` | No — hard cap on `DEFAULT_DAYS` |
| Query — `?days` | Minimum lookback window | `1` day | `src/routes/history.ts` | `MIN_DAYS` | No |
| Query — pagination | Default page size | `25` | `src/lib/pagination.ts` | `DEFAULT_PAGE_SIZE` | Yes — `DEFAULT_PAGE_SIZE` |
| Query — pagination | Maximum page size | `100` | `src/lib/pagination.ts` | `MAX_PAGE_SIZE` | No — hard cap on `DEFAULT_PAGE_SIZE` |
| Query — pagination | Maximum page number | `1000` | `src/lib/pagination.ts` | `MAX_PAGE` | No |
| Query — search | Maximum search query length | `200` characters | `src/routes/search.ts` | `MAX_QUERY_LENGTH` | No |
| Query — search | Maximum search results returned | `50` | `src/routes/search.ts` | `MAX_SEARCH_RESULTS` | No |
| Query — list | Maximum `?limit` on list endpoints | `100` | `src/lib/pagination.ts` | `MAX_LIST_LIMIT` | No |
| Query — list | Default `?limit` on list endpoints | `20` | `src/lib/pagination.ts` | `DEFAULT_LIST_LIMIT` | Yes — `DEFAULT_LIST_LIMIT` |
| Cache | Default TTL for cached responses | `60` seconds | `src/lib/cache.ts` | `DEFAULT_CACHE_TTL_SECONDS` | Yes — `CACHE_TTL_SECONDS` |
| Cache | Maximum TTL for cached responses | `3600` seconds | `src/lib/cache.ts` | `MAX_CACHE_TTL_SECONDS` | No — hard cap on `CACHE_TTL_SECONDS` |
| Cache | TTL for status responses | `10` seconds | `src/routes/status.ts` | `STATUS_CACHE_TTL_SECONDS` | No |
| Cache | Maximum number of cache entries | `10000` | `src/lib/cache.ts` | `MAX_CACHE_ENTRIES` | Yes — `CACHE_MAX_ENTRIES` |

## Notes

- **"Env var? Yes"** means the value is read from the named environment variable at startup and clamped to the corresponding maximum where one exists. **"No"** means the value is a compile-time constant and cannot be changed without a code change.
- **Hard caps** (`MAX_RATE_LIMIT_MAX`, `MAX_DAYS`, `MAX_PAGE_SIZE`, `MAX_CACHE_TTL_SECONDS`) are applied *after* the environment variable is read, so setting an env var above the cap has no effect.
- **Per-route-group overrides** take precedence over the global `RATE_LIMIT_MAX` for the routes they are attached to.
- Cache TTL behaviour, eviction and invalidation are described in the [caching guide](./caching.md).

## Related

- [Caching guide](./caching.md) — TTL semantics, eviction and invalidation
- [Configuration](./configuration.md) — every environment variable, its default and its effect
- [API reference](./api.md) — where each query parameter and batch cap is applied