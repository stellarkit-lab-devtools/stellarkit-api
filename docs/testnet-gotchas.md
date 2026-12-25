# Testnet Gotchas: Why Your Request Returned Nothing

When a request against testnet returns an empty list or `AccountNotFound`, the API is usually working. Testnet behaves differently from mainnet in ways that produce these results. This guide lists those differences and how to tell which one you have hit.

Every StellarKit behaviour described here was checked against the source file cited next to it.

## 1. Testnet resets wipe accounts

The Stellar Development Foundation resets testnet from time to time and announces each reset in advance. A reset deletes every account, trustline, offer, liquidity pool and contract. Keys you generated before the reset are still valid key pairs, but no account exists for them on the ledger any more.

StellarKit then returns HTTP 404 for any account lookup (`src/utils/errors.js`, `makeAccountNotFoundError`; rendered by `src/middleware/errorHandler.js`):

```json
{
  "success": false,
  "error": {
    "type": "AccountNotFound",
    "message": "Account GABC... was not found on the Stellar testnet network.",
    "suggestion": "Verify the account address is correct and that the account has been funded."
  }
}
```

The live payment stream, `GET /stream/payments/:id`, checks that the account exists before it opens. For a missing account it returns 404 with `"type": "NotFound"` and `"message": "Account not found"` (`src/routes/stream.js`), not `AccountNotFound`.

**Fix:** fund the account again with Friendbot (see below), then re-create its trustlines and offers. Seed scripts such as `npm run seed:testnet` exist so you can rebuild state in one step after a reset.

## 2. Friendbot only works on testnet

`GET /utils/friendbot/:accountId` calls `https://friendbot.stellar.org?addr=<accountId>` with a 10-second timeout and, on success, returns `"message": "Account funded with 10,000 XLM on testnet"` along with Friendbot's raw response (`src/routes/utils.js`).

The route checks the account ID before it checks the network, so an invalid ID returns 400 on every network. With a valid ID, when `STELLAR_NETWORK` is anything other than `testnet` (an unset value counts as `testnet`), the route never contacts Friendbot. It returns HTTP **403** with this body:

```json
{
  "success": false,
  "error": {
    "type": "ServerError",
    "message": "Friendbot is only available on testnet. Current network: mainnet"
  }
}
```

The `type` is `ServerError` because the route throws a plain error with `statusCode = 403`, which the generic fallback branch in `src/middleware/errorHandler.js` handles. Check the 403 status code, not the `type` string.

If Friendbot itself refuses, for example because the account is already funded, StellarKit passes on Friendbot's HTTP status and its `detail` message.

On mainnet the only way to create an account is to send it a payment of XLM from an account that already exists.

## 3. Thin testnet liquidity: `OrderBookEmpty` and empty lists

Few people trade on testnet, and every reset wipes the offers that exist. Many asset pairs that are liquid on mainnet have no offers at all on testnet.

When both sides of the order book are empty, these routes return HTTP 404 with `"type": "OrderBookEmpty"` (`src/utils/errors.js`, `makeOrderBookEmptyError`):

- `GET /asset/:code/:issuer/price` (`src/routes/asset.js`)
- `GET /dex/spread/:sellAsset/:buyAsset`, `/dex/imbalance/...` and `/dex/order-book-depth/...` (`src/routes/dex.js`)

```json
{
  "success": false,
  "error": {
    "type": "OrderBookEmpty",
    "message": "No active order book found for USDC/XLM.",
    "suggestion": "This pair has no active offers on the Stellar DEX. Check the asset codes and issuers, or try a more liquid pair such as XLM/USDC."
  }
}
```

Routes that aggregate recent trades, such as `/dex/top-markets` (`src/routes/dex.js`), return `success: true` with an empty market list when no trades exist. An empty list is a valid answer on testnet, not an error.

**Fix:** place your own offers on testnet with two funded accounts, or test market-data features against mainnet, which only needs read access.

## 4. Anchors and stellar.toml files

Asset verification (`/asset/:code/:issuer/verify`), asset TOML lookup (`/asset/:code/:issuer/toml`) and `/stellar-toml/:domain` read the issuer's `home_domain` and fetch `https://<domain>/.well-known/stellar.toml`. Testnet issuers often have no `home_domain` set, or set one that serves no TOML file. A TOML file that describes mainnet assets will not list testnet issuers either.

When the fetch fails, StellarKit returns HTTP **502** with `"type": "TomlFetchFailed"` (`src/middleware/errorHandler.js`). This means the issuer's domain did not serve a usable file, not that StellarKit is down.

Anchor flows (SEP-6, SEP-24, SEP-31) need an anchor that runs a testnet deployment. Most production anchors run on mainnet only. See the [Anchor Integration Guide](anchor-integration.md).

## 5. The same asset code from different issuers

On Stellar, an asset is identified by its code **and** its issuer. `USDC` issued by one account and `USDC` issued by another are unrelated assets with separate order books, holders and prices. An asset's testnet issuer is a different account from its mainnet issuer, and anyone can issue an asset with any code on testnet.

This is why asset routes take both values (`/asset/:code/:issuer`). Copy an issuer address from mainnet into a testnet request and you will get `AssetNotFound` (404), `OrderBookEmpty`, or empty holder lists.

**Fix:** use `GET /asset/search?code=USDC` on the network you are targeting and pick the issuer from those results.

## 6. Soroban RPC differs by network

`src/config/stellar.js` sets a default Soroban RPC URL for testnet only (`https://soroban-testnet.stellar.org`). On mainnet you must set `SOROBAN_RPC_URL`. Without it the server logs a warning at startup, and every `/soroban/*` route returns HTTP 500 with `"type": "ConfigError"` and the message `"Soroban RPC is not configured for this network."` (`src/routes/soroban.js`, `requireSorobanServer`).

Soroban RPC servers keep only a recent window of events and transactions, and each operator chooses how long that window is. `GET /soroban/rpc-status` reports `oldestLedger`, `retentionWindowLedgers` and `retentionWindowApproxHours`. These values come from a fixed constant in `src/routes/soroban.js` (17,280 ledgers, about 24 hours at 5 seconds per ledger), not from the RPC server. Your provider's real window may be longer or shorter.

Data older than the window does not come back. Event queries return empty lists, and transaction lookups return 404. The transaction route uses the RPC's `oldestLedger` to tell a transaction the RPC has not seen yet apart from one that is older than its window.

## 7. Network passphrases

Every transaction is signed for one network's passphrase. A transaction signed for testnet is invalid on mainnet, and the reverse is also true.

| Network | Passphrase |
|---------|------------|
| Testnet | `Test SDF Network ; September 2015` |
| Mainnet | `Public Global Stellar Network ; September 2015` |

StellarKit picks between `Networks.TESTNET` and `Networks.PUBLIC` from `@stellar/stellar-sdk` based on `STELLAR_NETWORK` (`src/routes/utils.js`, `src/routes/soroban.js`). `GET /network-status` (`src/utils/mapNetworkStatus.js`), `GET /network/protocol-version` (`src/routes/network.js`) and `/soroban/rpc-status` return the passphrase the upstream server reports, so you can check which network you are connected to.

## Symptom to cause

| Symptom | Likely cause | What to check |
|---------|--------------|---------------|
| `AccountNotFound` (404) for an account that worked last week | Testnet reset | Fund it again with `/utils/friendbot/:accountId` |
| `/utils/friendbot/...` returns 403 `"Friendbot is only available on testnet"` | Server runs with `STELLAR_NETWORK=mainnet` | Use testnet, or fund the account with a real payment |
| `OrderBookEmpty` (404) on `/asset/.../price` or `/dex/spread/...` | No offers on testnet for that pair | Place your own offers, or query mainnet |
| `/dex/top-markets` returns an empty list | Little or no testnet trading | Expected on testnet; test against mainnet |
| `AssetNotFound`, or no holders, for a well-known code | Issuer copied from the other network | `/asset/search?code=...` on the current network |
| `TomlFetchFailed` (502) on `/asset/.../verify` or `/toml` | Testnet issuer has no `home_domain` or no TOML file | Check the issuer's `home_domain` |
| `/soroban/*` returns 500 `ConfigError` on mainnet | `SOROBAN_RPC_URL` not set | Set it to your RPC provider's URL |
| Soroban events are empty, or an old transaction returns 404 | Outside the RPC's retention window | Compare with `oldestLedger` from the RPC |
| A transaction is rejected with a bad signature or `tx_bad_auth` | Signed with the other network's passphrase | Compare with `networkPassphrase` from `/network-status` |

See also: [Testnet vs Mainnet comparison](TESTNET_vs_MAINNET.md), [Error Recovery Guide](error-recovery.md).
