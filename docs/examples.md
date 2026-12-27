# Runnable Examples

The `examples/` directory contains runnable JavaScript demo scripts that call a
local StellarKit API (`http://localhost:3000` by default; override with
`API_URL`). Every script has a typed TypeScript counterpart in `examples/ts/`
built with the SDK's TypeScript definitions (`types/index.d.ts`).

## Running the Examples

Start the API first (`npm start` or `npm run dev`), then run either version:

- JavaScript: `node examples/<name>.js ...`
- TypeScript: `npx tsx examples/ts/<name>.ts ...`

Both versions produce identical output. `tsx` can be invoked via `npx` (installed
as a dev dependency here), so no separate global install is needed.

To type-check every TypeScript example:

```bash
npm run examples:check   # tsc --noEmit -p examples/ts/tsconfig.json
```

## Examples

| Example | Description | JavaScript | TypeScript |
|---------|-------------|------------|------------|
| `check-multisig` | Inspect thresholds, master key weight, and signers via `GET /account/:id/multisig-info` | `node examples/check-multisig.js <STELLAR_ADDRESS>` | `npx tsx examples/ts/check-multisig.ts <STELLAR_ADDRESS>` |
| `pool-positions-demo` | List liquidity pool positions via `GET /account/:id/pool-positions` | `node examples/pool-positions-demo.js <ACCOUNT_ID>` | `npx tsx examples/ts/pool-positions-demo.ts <ACCOUNT_ID>` |
| `spread-calculator-demo` | Analyse bid-ask spreads via `GET /dex/spread/:sellAsset/:buyAsset` | `node examples/spread-calculator-demo.js <SELL_ASSET> <BUY_ASSET>` | `npx tsx examples/ts/spread-calculator-demo.ts <SELL_ASSET> <BUY_ASSET>` |
| `transaction-search-demo` | Search transactions by memo via `GET /account/:id/transactions/search` | `node examples/transaction-search-demo.js <ACCOUNT_ID> <MEMO> [MEMO_TYPE]` | `npx tsx examples/ts/transaction-search-demo.ts <ACCOUNT_ID> <MEMO> [MEMO_TYPE]` |

Example invocations:

```bash
node examples/check-multisig.js GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7
npx tsx examples/ts/check-multisig.ts GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7

node examples/spread-calculator-demo.js XLM:native USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
npx tsx examples/ts/spread-calculator-demo.ts XLM:native USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
```

## Other Example Assets

- `examples/http/*.http` — ready-to-run HTTP requests for common endpoints.
- `examples/collections/` — Postman collection and Mainnet/Testnet environments.
