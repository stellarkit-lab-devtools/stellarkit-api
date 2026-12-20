# PR Review Checklist

The same problems keep appearing in Wave PRs: stray output files, thin tests,
drifted docs. This guide gives reviewers a short, literal checklist, maps
every repo convention to the file that enforces it, and provides copy-paste
review comments for the ten most common requests. It complements
[CONTRIBUTING.md](../CONTRIBUTING.md) and the
[Code Patterns Guide](./code-patterns.md#checklist); it replaces nothing.

Every convention below was verified against the current code and links the
real file that implements it.

---

## The reviewer's checklist

Run through these seven items before approving any Wave PR.

1. **Scope matches the issue's acceptance criteria, literally.**
   Open the issue and check each acceptance bullet against the diff — the exact
   status codes, error type names, field names, and shapes. Feature creep
   outside the criteria is a review comment, not a merge blocker, but
   acceptance criteria are hard requirements.

2. **Tests assert shapes and error paths.**
   Route tests must assert the response envelope (`success`, `error.type`,
   `requestId`) and at least one failure path per new error branch — not just
   `expect(statusCode).toBe(200)`. Reject `.only`, `xit`, `it.skip`, and
   `.todo` placeholders:
   `git grep -nE "\\.only\\(|xit\\(|it\\.skip\\(|\\.todo\\(" -- tests`.

3. **No stray artefacts.**
   Run `git diff --stat` against the base branch and confirm every changed
   file is intentional. The usual offenders are listed in the
   ["What Not to Commit"](../CONTRIBUTING.md) table: `test-out.txt`,
   `IMPLEMENTATION_SUMMARY.md`, `run-*.js` scratch scripts, `*.log`, and
   `PR_*.md` notes. Summaries belong in the PR description or
   [CHANGELOG.md](../CHANGELOG.md), reusable scripts in
   [`scripts/`](../scripts/check-doc-links.js).

4. **Repo conventions are followed.**
   The response envelope, camelCase keys, seven-decimal amount strings, ISO
   timestamps, the shared Stellar config, and the cache TTL pattern — see the
   convention table below for the enforcing file of each.

5. **Docs are updated for user-facing changes.**
   A new or changed endpoint needs a table row in [README.md](../README.md),
   any new environment variable needs an entry in
   [.env.example](../.env.example), and user-visible behaviour changes need an
   entry under `## [Unreleased]` in [CHANGELOG.md](../CHANGELOG.md). Link
   checker: `node scripts/check-doc-links.js`.

6. **Input is validated and secrets never reach logs.**
   Path/query/body inputs are validated with helpers from
   [`src/utils/validators.js`](../src/utils/validators.js) or
   `validateBody` schemas in [`src/middleware/bodySchemas.js`](../src/middleware/bodySchemas.js),
   and log statements pass through the seed-masking in
   [`src/utils/redactSeeds.js`](../src/utils/redactSeeds.js). Never log raw
   request bodies, API keys, or secret seeds — `S...` values must not appear
   in any diff line.

7. **Upstream-call counts and page caps are respected.**
   Fan-out endpoints bound their Horizon concurrency with
   `UPSTREAM_CONCURRENCY` and the helpers in
   [`src/utils/singleFlight.js`](../src/utils/singleFlight.js) /
   [`src/utils/mapLimit.js`](../src/utils/mapLimit.js), and paginated routes
   cap `limit` (see `validateLimit` in validators). A new endpoint must not
   issue one upstream call per returned row without a documented cap.

---

## Convention → enforcing file

| Convention | Where it is enforced |
|---|---|
| `{ success, data \| error }` envelope via `success(res, data)`; errors go through `next(err)` | [`src/utils/response.js`](../src/utils/response.js) |
| camelCase response keys (no snake_case / SCREAMING_SNAKE) | normalisers in [`src/utils/response.js`](../src/utils/response.js) and route mappers such as [`src/routes/transactions.js`](../src/routes/transactions.js) |
| Seven-decimal amount strings; stroop math only | [`src/utils/formatAmount.js`](../src/utils/formatAmount.js), [`src/utils/parseStellarAmount.js`](../src/utils/parseStellarAmount.js), and [ADR 0002](./adr/0002-amounts-as-seven-decimal-strings.md) |
| ISO 8601 timestamps via `toISOTimestamp` | [`src/utils/response.js`](../src/utils/response.js) |
| One shared Stellar config; never construct Horizon/Soroban clients ad hoc | [`src/config/stellar.js`](../src/config/stellar.js) and [ADR 0003](./adr/0003-single-shared-stellar-config.md) |
| Cache TTL pattern: `cacheService` + `cacheTTL.<endpoint>` key + `X-Cache` header + `?fresh=true` | [`src/services/cache.js`](../src/services/cache.js), [`src/config/cacheConfig.js`](../src/config/cacheConfig.js), [`src/utils/cacheKey.js`](../src/utils/cacheKey.js); worked examples in [`src/routes/stellarToml.js`](../src/routes/stellarToml.js) and [`src/services/tomlReport.js`](../src/services/tomlReport.js) |
| Typed error envelope with `docsUrl` and `requestId` | [`src/middleware/errorHandler.js`](../src/middleware/errorHandler.js), [`src/utils/errorTypes.js`](../src/utils/errorTypes.js), [`src/utils/StellarKitError.js`](../src/utils/StellarKitError.js) |
| Body-parser rejections map to `InvalidJson` / `PayloadTooLarge` / `UnsupportedMediaType` | [`src/middleware/errorHandler.js`](../src/middleware/errorHandler.js), [`src/middleware/bodySizeLimit.js`](../src/middleware/bodySizeLimit.js), [`src/middleware/contentTypeValidator.js`](../src/middleware/contentTypeValidator.js) |
| Hardened stellar.toml fetch (HTTPS, SSRF vetting, 100 KB cap) | [`src/utils/safeFetch.js`](../src/utils/safeFetch.js) |
| Input validation and secret masking | [`src/utils/validators.js`](../src/utils/validators.js), [`src/utils/redactSeeds.js`](../src/utils/redactSeeds.js) |
| Upstream caps / request coalescing | [`src/utils/singleFlight.js`](../src/utils/singleFlight.js), [`src/utils/mapLimit.js`](../src/utils/mapLimit.js) |
| Fixture-driven tests (`tests/fixtures/`) | [`tests/fixtures/README.md`](../tests/fixtures/README.md) |
| SDK polling helper (`watch`) and typed errors | [`sdk/watch.ts`](../sdk/watch.ts), [`sdk/stellarkit-client.ts`](../sdk/stellarkit-client.ts) |

---

## Copy-paste review comments

Paste these verbatim (adjust the file path) when the corresponding item fails.

1. **Response envelope**

   > Please send responses with `success(res, data)` from
   > `src/utils/response.js` and route errors through `next(err)` instead of
   > calling `res.json` inline — the envelope, amount normalisation, and error
   > docsUrl/requestId handling are centralised there. See
   > docs/code-patterns.md#2-response-envelope-shape.

2. **Amount formatting**

   > Amount-like fields must be seven-decimal strings produced by
   > `formatAmount` / `parseStellarAmount` (src/utils/formatAmount.js), with
   > arithmetic done in stroops. Please avoid `parseFloat` on amounts and any
   > new `amount*` key that bypasses the normaliser — see ADR 0002.

3. **Timestamps**

   > Please convert ledger timestamps with `toISOTimestamp` from
   > `src/utils/response.js` so every timestamp is an ISO 8601 string rather
   > than a raw Horizon `created_at` or a unix number.

4. **Shared Stellar config**

   > Please import `server` / `sorobanServer` from `src/config/stellar.js`
   > instead of constructing a Horizon or Soroban client here — all instances
   > come from the single shared config module (ADR 0003) so failover,
   > keep-alive, and trace propagation keep working.

5. **Cache integration**

   > Please cache this endpoint with the shared pattern: a TTL key from
   > `src/config/cacheConfig.js` (add the env override to `.env.example`),
   > `cacheService` reads/writes, an `X-Cache: HIT/MISS` response header, and
   > `?fresh=true` bypass — see `src/routes/stellarToml.js` for a worked
   > example.

6. **Test depth**

   > These tests only assert the happy path. Please add assertions for the
   > response envelope (`success`, `error.type`, `requestId`) and for the new
   > failure branches (typed 4xx bodies), and remove the `.only`/skipped test
   > so the full suite runs in CI.

7. **Stray artefacts**

   > `git diff --stat` shows output/summary files in this PR
   > (e.g. the generated notes file). Please drop them from the branch — the
   > summary belongs in the PR description or CHANGELOG.md, per the
   > "What Not to Commit" table in CONTRIBUTING.md.

8. **Docs drift**

   > This endpoint is user-facing but has no README API table row, and the new
   > `CACHE_TTL_*_MS` variable is missing from `.env.example`. Please add both
   > plus an `[Unreleased]` CHANGELOG entry, and run
   > `node scripts/check-doc-links.js`.

9. **Validation / secret logging**

   > Please validate this input with the helpers in `src/utils/validators.js`
   > (or a `bodySchemas` entry via `validateBody`) before any upstream call,
   > and make sure the new log line cannot contain request bodies or key/seed
   > material — route logs through the redaction used by
   > `src/utils/redactSeeds.js`.

10. **Upstream-call caps**

    > This change issues one Horizon call per item without a cap. Please
    > bound the fan-out (`UPSTREAM_CONCURRENCY` plus the helpers in
    > `src/utils/mapLimit.js` / `src/utils/singleFlight.js`) and cap the
    > accepted page/list size like `validateLimit` does, so one request cannot
    > amplify into unbounded upstream traffic.

---

## Related guides

- [CONTRIBUTING.md](../CONTRIBUTING.md) — workflow, branching, and the "What Not to Commit" table
- [Code Patterns Guide](./code-patterns.md) — wrong/right snippets for the five recurring endpoint patterns
- [Error Reference](./error-reference.md) — typed error envelope, including [InvalidJson](./error-reference.md#invalidjson), [PayloadTooLarge](./error-reference.md#payloadtoolarge), and [UnsupportedMediaType](./error-reference.md#unsupportedmediatype)
- [Testing Guide](./testing.md) — suite layout and mocking conventions
