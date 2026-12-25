# Horizon Limitations Guide

> Stellar Horizon is the REST API for the Stellar network. Several design constraints cause StellarKit to return partial results or require workarounds. This guide explains each limitation, its StellarKit impact, and how to work around it.

---

## Table of Contents

1. [No Server-Side Filtering of Effects and Operations by Type](#no-server-side-filtering-of-effects-and-operations-by-type)
2. [Cursor and Paging-Token Semantics](#cursor-and-paging-token-semantics)
3. [The Page-Size Cap](#the-page-size-cap)
4. [Ingestion Lag Against the Latest Ledger](#ingestion-lag-against-the-latest-ledger)
5. [Public-Horizon Rate Limits](#public-horizon-rate-limits)
6. [The `include_failed` Parameter](#the-include-failed-parameter)
7. [History Depth and the RPC's Separate Retention Window](#history-depth-and-the-rpcs-separate-retention-window)

---

## No Server-Side Filtering of Effects and Operations by Type

**Official Stellar Docs:**
> "Horizon does not support server-side filtering of effects by type. You must filter results client-side."  
> — [Stellar SDK Docs - Effect Type Filtering](https://developers.stellar.org/docs/data/horizon/api-usage/filtering-effects)

**StellarKit Impact:**

- Endpoints like `/accounts/:id/effects`, `/transactions/:id/effects`, and `/liquidity-pools/:id/transactions` return **all effect/operation types**
- To filter by type, StellarKit must scan all records and filter in memory
- This causes **scan caps** — StellarKit stops scanning after reaching a maximum to avoid unbounded memory usage
- Partial results are flagged with `partial: true` in the response

**StellarKit Behavior:**

```json
{
  "accountId": "GDGQVOKHW4VEJRU2TETD6DBRKEO5ERCNF353LW5WBFW3JJWQ2BRQ6KDD",
  "effects": [...],
  "partial": true,
  "reason": "Scan cap reached. Add ?cursor= to paginate for older records."
}
```

**Workaround:**

Use `cursor` and `type` query parameters together:

```
GET /accounts/{id}/effects?cursor=now&type=trade
```

StellarKit will resume scanning from the cursor and filter by type client-side. For freshest data, append `?fresh=true` to bypass the cache and hit Horizon directly.

---

## Cursor and Paging-Token Semantics

**Official Stellar Docs:**
> "Each endpoint that can return a list of data returns a `paging_token` on the records. Use this token in the `cursor` query parameter to paginate through results."  
> — [Stellar Docs - Pagination](https://developers.stellar.org/docs/data/horizon/api-usage/pagination)

**StellarKit Impact:**

- Cursors are **opaque strings** — they encode ledger sequence and operation order
- Using `cursor=now` fetches the **oldest available** records (not the newest)
- To get newest first, use `order=desc` (default) and navigate backward using the `prev` link in `_links`
- Misunderstanding cursor direction is a common source of "missing data" reports

**StellarKit Behavior:**

```json
{
  "_links": {
    "next": "/accounts/{id}/effects?cursor=1234567890",
    "prev": "/accounts/{id}/effects?cursor=1234567000"
  }
}
```

**Workaround:**

- For **newest-first**: omit `order` (defaults to `desc`) and follow `prev` links
- For **oldest-first**: use `order=asc` and follow `next` links
- Use `?cursor=now` only when you explicitly want the earliest records

---

## The Page-Size Cap

**Official Stellar Docs:**
> "The maximum number of records returned per request is 200. Requests for more than 200 records are capped at 200."  
> — [Stellar Docs - Pagination](https://developers.stellar.org/docs/data/horizon/api-usage/pagination)

**StellarKit Impact:**

- StellarKit respects the Horizon cap but can **chain multiple requests** to fetch more records
- This is controlled by the `pageSize` query parameter (default: 10, max: 200 per request)
- The `total` field in responses is an **estimate**, not guaranteed accurate, because Horizon does not provide exact counts
- Large `total` values may be **partial** if scan caps were hit

**StellarKit Behavior:**

```json
{
  "data": [...],
  "total": 150,
  "pageSize": 10,
  "partial": false,
  "_links": {
    "next": "/accounts/{id}/effects?cursor=...&limit=10"
  }
}
```

**Workaround:**

- Use `limit` to request up to 200 records per Horizon call
- Chain requests via `cursor` to fetch beyond 200 total
- Set `total=false` in the query to skip the count query if you only need records

---

## Ingestion Lag Against the Latest Ledger

**Official Stellar Docs:**
> "There may be a delay between when a transaction is submitted to the network and when it appears in Horizon responses."  
> — [Stellar Docs - Ingestion](https://developers.stellar.org/docs/data/horizon/api-usage/ingestion)

**StellarKit Impact:**

- StellarKit caches Horizon responses (configurable TTL, default varies by endpoint)
- The cache may serve **stale data** relative to the latest ledger
- This is especially noticeable on high-frequency endpoints like `/fee-estimate` and `/trade-aggregations`

**StellarKit Behavior:**

```json
{
  "fee": 100,
  "lastLedger": 123456,
  "lagSeconds": 15,
  "_links": {
    "self": "/fee-estimate"
  }
}
```

**Workaround:**

- Append `?fresh=true` to any endpoint to bypass the cache and fetch live from Horizon
- Check the `lastLedger` or `ingestedAt` field to assess freshness
- For critical real-time data (e.g., fee estimation during congestion), always use `?fresh=true`

---

## Public-Horizon Rate Limits

**Official Stellar Docs:**
> "Horizon applies rate limiting to protect against abuse. The public Horizon server allows 100 requests per second per IP address."  
> — [Stellar Docs - Rate Limits](https://developers.stellar.org/docs/data/horizon/api-usage/rate-limits)

**StellarKit Impact:**

- StellarKit wraps Horizon and inherits its rate limits
- Exceeding the limit returns HTTP 429 (Too Many Requests)
- StellarKit's own rate limiter adds a second layer, configurable via `RATE_LIMIT_WINDOW` and `RATE_LIMIT_MAX`

**StellarKit Behavior:**

```json
{
  "error": "Rate limit exceeded",
  "retryAfter": 30,
  "limit": 100,
  "window": "1s"
}
```

**Workaround:**

- Use StellarKit's **caching** to reduce Horizon calls
- Implement **exponential backoff** in your client
- For production use, run your own Horizon instance to avoid public limits
- Configure `RATE_LIMIT_MAX` and `RATE_LIMIT_WINDOW` in `.env` to tighten StellarKit's own limits

---

## The `include_failed` Parameter

**Official Stellar Docs:**
> "By default, Horizon only returns successful transactions. To include failed transactions, add `include_failed=true` to your request."  
> — [Stellar Docs - Transaction Inclusion](https://developers.stellar.org/docs/data/horizon/api-usage/transactions)

**StellarKit Impact:**

- StellarKit defaults to **successful transactions only** for performance
- To include failed transactions, you must explicitly pass `include_failed=true`
- Some endpoints may not support this parameter — Horizon returns a 400 error if unsupported

**StellarKit Behavior:**

```json
// Request: GET /transactions?include_failed=true
{
  "data": [
    { "id": "tx1", "successful": true },
    { "id": "tx2", "successful": false }
  ]
}
```

**Workaround:**

- Always pass `include_failed=true` when you need failed transaction data
- Check the `successful` field in each record to filter client-side if needed

---

## History Depth and the RPC's Separate Retention Window

**Official Stellar Docs:**
> "Horizon retains transaction history for a limited time. The retention window is determined by the underlying Horizon server configuration."  
> — [Stellar Docs - History Retention](https://developers.stellar.org/docs/data/horizon/api-usage/history)

> "The Soroban RPC server maintains its own history, separate from Horizon. The retention window may differ."  
> — [Stellar Docs - Soroban RPC](https://developers.stellar.org/docs/data/rpc/api-reference/methods/getTransaction)

**StellarKit Impact:**

- Horizon's history retention varies by deployment — **public Horizon** typically retains ~7 days (30 days on testnet)
- **Soroban RPC** keeps contract invoke history separately, with its own retention window
- Queries for data older than the retention window return **404 Not Found** or empty results
- StellarKit cannot compensate for this limitation — it's a function of the Horizon/RPC deployment

**StellarKit Behavior:**

```json
{
  "error": "Data not found",
  "reason": "Outside Horizon retention window",
  "earliestAvailableLedger": 123000,
  "requestedLedger": 120000
}
```

**Workaround:**

- **Check the `createdAt` or `ledger` timestamp** in responses to confirm data freshness
- For long-term historical analysis, use **Stellar Expert** or run your own Horizon with extended retention
- When querying Soroban RPC, be aware its data may expire **before** Horizon data
- Use the `/network/ledgers` endpoint to verify the current Horizon ledger and estimate what's available

---

## Summary Table

| Limitation | StellarKit Impact | Workaround |
|------------|-------------------|------------|
| No server-side effect filtering | `partial: true`, scan caps | Use `cursor` + `type`, add `?fresh=true` |
| Cursor/paging-token semantics | Confusing directionality | Use `prev` links for newest, `next` for oldest |
| Page-size cap (200 max) | Chained requests, estimate totals | Use `limit`, chain via cursor |
| Ingestion lag | Stale cache | Append `?fresh=true` |
| Rate limits | 429 errors | Cache, backoff, self-host Horizon |
| `include_failed` | Defaults to success-only | Pass `include_failed=true` |
| History retention | 404 for old data | Check `createdAt`, self-host Horizon |

---

## Related Links

- [Stellar Horizon API Reference](https://developers.stellar.org/docs/data/horizon/api-reference/overview)
- [Stellar SDK Pagination Guide](https://developers.stellar.org/docs/data/horizon/api-usage/pagination)
- [Stellar Rate Limits](https://developers.stellar.org/docs/data/horizon/api-usage/rate-limits)
- [Soroban RPC Documentation](https://developers.stellar.org/docs/data/rpc/api-reference/overview)
- [StellarKit README](../README.md)