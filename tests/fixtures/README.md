# Test fixtures

`horizon/` contains realistic, static Horizon JSON responses used by the test
suite instead of hand-rolled inline fakes.

## Conventions

* One resource per file, named after the Horizon response it represents:
  `account-funded`, `account-trustlines`, `account-multisig`, `account-pool`,
  `transactions-page`, `payments-page`, `offers-page`, `trades-page`, `ledger`,
  `fee-stats`, `order-book` and `liquidity-pool`.
* Page fixtures use Horizon's `{ _embedded: { records: [...] }, _links }` shape.
* Every Stellar address is a generated, checksum-valid StrKey (`G...`), so
  validators accept the fixtures without special-casing. IDs that are not
  addresses (hashes, pool IDs) are fixed hex strings.
* Fixtures are data only — no functions, no jest mocks. Tests provide their own
  mocks and pass only the values they care about as overrides.

## Usage

```js
const { loadFixture } = require("./fixtures");

const account = loadFixture("account-funded", { id: accountId });
const pool = loadFixture("liquidity-pool", { fee_bp: 30 });
```

`loadFixture(name, overrides)` reads the JSON, returns a **deep copy** (so a
test can mutate it safely) and recursively applies `overrides`. Plain objects
are merged; arrays and scalar values are replaced. A missing fixture throws.

## `toml/` — stellar.toml documents

Raw TOML texts used by the `/stellar-toml/:domain/report` compliance tests.
Named after the failing check they exercise:

* `valid.toml` — passes every check on the testnet configuration (`ACCOUNTS`
  uses the SEP-1 TOML array-of-strings form so the document stays valid TOML).
* `passphrase-mismatch.toml` — mainnet passphrase while testnet is configured.
* `invalid-issuer.toml`, `invalid-code.toml` — malformed `[[CURRENCIES]]` entries.
* `anchored-missing-type.toml` — `is_asset_anchored` entry without `anchor_asset_type`.
* `minimal-warns.toml` — missing optional sections (warn-level checks).
* `invalid-toml.toml` — syntactically broken TOML.
* `oversized.toml` — larger than the 100 KB document cap.

Response-level conditions (missing CORS header, wrong Content-Type, unreachable
domain) are produced by mocking the hardened fetch helper's metadata rather
than by fixture files.
