# Testing your StellarKit integration

Keep most consumer tests offline. Use a small, separately enabled testnet suite
to check that your integration still works against a live network.

## Unit tests with copied HTTP responses

Copy a successful response from the exact StellarKit route your application
uses into a versioned fixture, for example `test/fixtures/account.json`. Remove
API keys, personal account identifiers, and other sensitive data before saving
it. Keep the complete `{ success, data }` envelope and preserve amount strings.
Fixtures are snapshots: update them deliberately when the contract changes.

With Jest and nock available in your consumer project, mock the HTTP boundary:

```js
const nock = require('nock');
const fixture = require('./fixtures/account.json');
const { loadAccount } = require('../src/stellarkit-client');

beforeAll(() => nock.disableNetConnect());
afterEach(() => {
  const complete = nock.isDone();
  nock.cleanAll();
  expect(complete).toBe(true);
});
afterAll(() => nock.enableNetConnect());

test('reads an account through the consumer client', async () => {
  nock('https://stellarkit.example')
    .get('/account/TEST_ACCOUNT')
    .reply(200, fixture);

  const result = await loadAccount('TEST_ACCOUNT');
  expect(result).toEqual(fixture.data);
});
```

Point your client at the mocked origin. Use a nock-compatible HTTP transport;
for a client using native Node `fetch`, MSW's Node `setupServer` is another
option. Do not let an unmatched request silently reach the real service.
Add fixtures for empty lists, pagination, 404 responses, and 429 responses with
`Retry-After`; verify your client's retry and error handling with fake timers.

## Check the response envelope

Assert the contract your application needs without freezing every changing
network field. For an account response, for example:

```js
expect(response.status).toBe(200);
expect(response.body).toEqual(expect.objectContaining({
  success: true,
  data: expect.any(Object),
}));
expect(response.body.data).toEqual(expect.objectContaining({
  balances: expect.any(Array),
}));
```

Use the documented shape for the specific route: collection payloads may have
`items`, pagination metadata, or a different data structure. Error envelopes
carry `success: false` and an `error` with `type` and `message`. `/usage` returns
its usage fields directly, while liveness and readiness probes also have their
own shapes. Avoid asserting that every endpoint has an identical envelope.

## Integration tests on testnet

Run live tests only when an explicit flag such as `RUN_STELLARKIT_INTEGRATION`
is enabled. Set your StellarKit base URL to an instance configured with
`STELLAR_NETWORK=testnet`. Generate a temporary Stellar keypair using
`Keypair.random()` from `@stellar/stellar-sdk`, then fund its public key through
Friendbot:

```js
const { Keypair } = require('@stellar/stellar-sdk');
const account = Keypair.random();
const funding = await fetch(
  `https://friendbot.stellar.org?addr=${encodeURIComponent(account.publicKey())}`
);
if (!funding.ok) throw new Error(`Friendbot returned ${funding.status}`);
```

Keep the secret key in memory and out of logs and fixtures. Wait for the funded
account to become visible before asserting its balances. Reuse one funded
account per suite where possible; isolate tests that mutate it. Testnet can
reset, so recreate accounts during suite setup and do not depend on a permanent
transaction hash or ledger number. Friendbot is for testnet funds only.

## Handle caches and ledger timing

Cache TTLs vary by endpoint and deployment; see the [caching guide](caching-strategy.md).
Use copied fixtures and a controlled clock for deterministic unit tests of your
own cache. In live tests, avoid asserting an exact fee, ledger sequence, account
age, or timestamp. Assert types, ranges, ordering, and eventual visibility.

On routes that support it, `?fresh=true` bypasses the cached read and refreshes
the ordinary cache entry. It still consumes API budget and performs upstream
work; it does not make a pending transaction confirm immediately. After a write,
poll for the specific observable change with a bounded timeout and a delay
between attempts. Allow several ledger closes and report the last observed
state on timeout. Do not replace this with a fixed assumption about the next
ledger's close time. Concurrent requests may also share an in-flight fetch.

## Stay within rate limits

Use mocks for the large unit suite and cap live-test concurrency across workers.
Avoid repeatedly requesting fresh data or creating an account per test. Reserve
a dedicated test key and remember that workers sharing a key or public IP share
a budget. Avoid retries for validation failures; on 429, honor `Retry-After` and
use bounded backoff with jitter. Never retry indefinitely or rotate keys to
evade the limit.

Read `GET /usage` with the same API key header as your calls to inspect
`{ identifiedBy, limit, used, remaining, resetsAt }`. This read consumes no budget;
`resetsAt` is ISO 8601. Use it during suite setup to decide whether to postpone
live tests. Never print the key. Prefer offline tests when the remaining budget
cannot accommodate the suite, including its possible retries.
