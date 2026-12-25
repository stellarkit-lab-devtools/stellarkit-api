# Contributing to StellarKit API

Thank you for your interest in contributing! StellarKit API participates in the **[Stellar Wave Program on Drips](https://www.drips.network/wave/stellar)**, which means you can earn real rewards for solving issues here.

---

## Table of Contents

- [🌊 Stellar Wave Issues](#stellar-wave-issues)
- [📖 Documentation](#documentation)
- [🛠️ Development Setup](#-development-setup)
- [🔒 Dependency Install Hardening (.npmrc)](#-dependency-install-hardening-npmrc)
- [📋 How to Contribute](#how-to-contribute)
- [🚫 What Not to Commit](#-what-not-to-commit)
- [✅ PR Checklist](#pr-checklist)
- [🧩 Code Patterns](#-code-patterns)
- [🛣️ Route Naming Conventions](#️-route-naming-conventions)
- [🧱 Code Style](#-code-style)
- [🔍 Linting](#-linting)
- [🧪 Type Checking](#-type-checking)
- [💬 Questions?](#-questions)

---

## 🌊 Stellar Wave Issues

Issues with the **`Stellar Wave`** label are part of the Stellar Wave Program on Drips.

1. The label means the issue is included in the active Wave and should be handled under Wave rules.
2. Issues with this label carry **Point rewards** in Drips Wave.
3. You must **apply via Drips Wave before starting work** on the issue.
4. Your PR must be **merged before the current Wave ends** for points to be awarded.

**Get started:** [drips.network/wave/stellar](https://www.drips.network/wave/stellar)

---

## 📖 Documentation

- [Manual Release Checklist](docs/release-process.md) — maintainer permissions, versioning, SDK publishing, deployment verification, and hotfixes
- [Route Scaffold Generator](docs/route-generator.md) — generate route, test, registration, and README stubs

- [Testing Guide](docs/testing.md) — how the test suite is structured, how to run tests, mocking patterns, and coverage expectations
- [Getting Started for Contributors](docs/getting-started-for-contributors.md) — environment setup, codebase orientation, response conventions, first test, and PR submission for first-time (Wave) contributors
- [Architecture Decision Records](docs/adr/README.md) — why responses use the `{ success, data | error }` envelope, why amounts are seven-decimal strings, and why all Stellar clients come from one shared config module

---

## 🛠️ Development Setup

```bash
git clone https://github.com/stellarkit-lab-devtools/stellarkit-api.git
cd stellarkit-api
npm install
cp .env.example .env
npm run dev
```

For a detailed overview of the project structure, conventions, and where to add new code, see [docs/project-structure.md](docs/project-structure.md).

---

## 🔒 Dependency Install Hardening (.npmrc)

The repository commits a root `.npmrc` that hardens dependency installs. It is applied automatically by `npm install` / `npm ci` and is intentionally part of the codebase — do not delete or weaken it in a PR.

| Setting | Value | Why it exists |
|---|---|---|
| `ignore-scripts=true` | `true` | Dependency install scripts (`preinstall`, `install`, `postinstall`, `prepare`) run with the developer's full privileges. Disabling them by default prevents a compromised or malicious transitive dependency from executing arbitrary code during `npm ci`. An audit of the dependency tree found no install scripts that are required for this project to build or run. |
| `engine-strict=true` | `true` | Makes npm fail fast when the local Node.js / npm version does not satisfy the `engines` field in `package.json`. This keeps local, CI, and production environments aligned and avoids "works on my machine" failures. |
| `save-exact=true` | `true` | `npm install <pkg>` writes an exact version (e.g. `"1.2.3"`) instead of a loose range (`^1.2.3`). Exact pins make installs reproducible and prevent an unrelated patch release from silently changing behaviour. |

### Running a required install script manually

Because `ignore-scripts=true` is set, npm will not run dependency lifecycle scripts. If you genuinely need one (for example, a package that must compile a native addon), run it explicitly and locally — never by removing the setting from `.npmrc`:

```bash
# Re-run a package's install lifecycle scripts (preinstall/install/postinstall)
npm rebuild <package-name> --ignore-scripts=false

# Or invoke the script directly
node node_modules/<package-name>/<script-file>.js
```

If a new dependency requires an install script, call this out in the PR description so the allow-list decision can be reviewed rather than silently bypassed.

### Guard test

A test in the suite reads the committed `.npmrc` and asserts that `ignore-scripts=true`, `engine-strict=true`, and `save-exact=true` are present. If you change `.npmrc`, run `npm test` to confirm the guard still passes.

---

## 📋 How to Contribute

1. **Find an issue** — Check the [Issues tab](../../issues) for open tasks. If the issue has the `Stellar Wave` label, follow the [Stellar Wave Issues](#-stellar-wave-issues) rules before starting.
2. **Comment or apply** — Leave a comment on the issue or apply via Drips Wave before starting.
3. **Branch** — Create a branch: `git checkout -b feat/short-description` or `fix/short-description`.
4. **Code** — Make your changes. Follow the existing patterns.
5. **Test** — Run `npm test` and make sure all tests pass. Add new tests for new functionality.
6. **PR** — Open a Pull Request with a clear title and description referencing the issue: `Closes #123`.

---

## 🚫 What Not to Commit

Keep the repository clean. The following file types must **never** be included in a PR:

| File type | Examples | Where it belongs instead |
|---|---|---|
| Test output files | `test-out.txt`, `test-result.txt`, `*-output.txt` | Discard locally; they are not part of the codebase |
| Implementation summary docs | `IMPLEMENTATION_SUMMARY.md`, `CHANGES_MADE.txt`, `REFACTORING_SUMMARY.md` | Summarise in the PR description or CHANGELOG.md |
| Ad-hoc / one-off scripts | `run-test.js`, `verify-*.js`, `manual-verification.sh` | Permanent, reusable scripts go in `scripts/` with a clear name and comment |
| PR-specific notes | `PR_*.md`, `*_FIX_SUMMARY.md`, `X_POWERED_BY_FIX_SUMMARY.md` | The PR description on GitHub is the right place for this |
| Local debugging artefacts | `*.log`, any scratch file created while investigating a bug | Delete before opening a PR |

> **Rule of thumb:** if the file only makes sense in the context of *your current working session*, it does not belong in the repo.

Changelog-worthy release notes go in [`CHANGELOG.md`](CHANGELOG.md). Reusable helper scripts go in [`scripts/`](scripts/). Everything else stays local or goes in the PR description.

---

## ✅ PR Checklist

- [ ] `npm test` passes
- [ ] `npm run typecheck` passes
- [ ] New functionality has tests
- [ ] Code follows existing patterns (async/await, centralised error handling)
- [ ] New endpoints pass the checklist in the [Code Patterns Guide](docs/code-patterns.md#checklist)
- [ ] If adding new middleware, routes, or utilities, they follow the conventions in [docs/project-structure.md](docs/project-structure.md)
- [ ] PR description explains what was changed and why
- [ ] Issue number is referenced in the PR description

---

## 🧩 Code Patterns

Most review feedback on new endpoints comes from the same five patterns. The **[Code Patterns Guide](docs/code-patterns.md)** shows the wrong and correct approach for each one, with the helper to use:

1. **[Horizon instance usage](docs/code-patterns.md#1-horizon-instance-usage)**: import `server` and `sorobanServer` from `src/config/stellar.js`. Never create your own.
2. **[Response envelope shape](docs/code-patterns.md#2-response-envelope-shape)**: send responses with `success(res, data)`. Errors go through `next(err)`.
3. **[Amount formatting](docs/code-patterns.md#3-amount-formatting)**: return seven-decimal strings from `formatAmount` or `parseStellarAmount`, and sum amounts in stroops.
4. **[Cache integration](docs/code-patterns.md#4-cache-integration)**: use the shared `cacheService` with TTLs from `cacheConfig`, an `X-Cache` header, and `?fresh=true`.
5. **[Error handling flow](docs/code-patterns.md#5-error-handling-flow)**: validate input with `validators.js`, throw `StellarKitError`, and let `errorHandler` respond.

Read it before you add an endpoint.

---

## 🛣️ Route Naming Conventions

New routes must follow these rules (enforced by `tests/route-naming-conventions.test.js`):

- **Static segments:** lowercase kebab-case only (`/order-book-depth`, not `/orderBookDepth` or `/order_book_depth`).
- **No trailing slashes:** register `/resource`, not `/resource/`.
- **No duplicate registrations:** do not register the same HTTP method and full path twice (including via duplicate `app.use` mounts).
- **Parameter names:** use names from the documented set below rather than inventing synonyms (`:sellAsset`, `:baseAsset` and `:sourceAsset` all describe similar concepts — keep the name consistent with its route group).

| Scope | Allowed parameter names |
| ----- | ----------------------- |
| All routes | `:id`, `:hash`, `:code`, `:issuer`, `:sequence`, `:poolId` |
| `/dex/*` asset-pair routes | `:assetCode`, `:assetIssuer`, `:sellAsset`, `:buyAsset`, `:baseAsset`, `:counterAsset`, `:destAsset`, `:sourceAsset`, `:offerId`, `:shares` |
| `/account/*` | `:accountId`, `:assetCode`, `:assetIssuer` |
| `/claimable-balances/*` | `:accountId`, `:address` |
| `/utils/*` | `:accountId` |
| `/stellar-toml/*` | `:domain` |
| `/webhooks/*` | `:webhookId` |

Existing violations are tracked in an allow-list with comments in
`tests/route-naming-conventions.test.js`. The test asserts the exact set of
violations so the list can only shrink — fixing a violation requires removing
its allow-list entry.

## 🧱 Code Style

- An `.editorconfig` file is included at the repo root. Make sure your editor supports it (most do natively or via a plugin: [editorconfig.org](https://editorconfig.org)). It enforces: 2-space indentation, LF line endings, UTF-8 charset, and a final newline on all files.
- **Line endings:** This repo enforces LF (`\n`) line endings via `.gitattributes`. If you're on Windows, configure Git to not convert line endings: `git config core.autocrlf false`. Your editor should also be set to save files with LF endings.
- Use `async/await` — no raw promise chains
- All routes must use the `next(err)` pattern for errors
- Use the `success()` helper from `src/utils/response.js` for consistent responses
- Validate all user inputs with helpers from `src/utils/validators.js`

## 🔍 Linting

This project uses ESLint with `eslint:recommended` rules.

- Run: `npm run lint`
- To auto-fix issues: `npm run lint:fix`
- Expected: lint should pass with no errors before opening a PR.

## 🧪 Type Checking

The code is plain JavaScript, but TypeScript checks `src/utils/**` using its JSDoc comments. This catches wrong arguments and missing null checks before runtime. It emits no files.

- Run: `npm run typecheck` (settings are in `tsconfig.check.json`). CI runs it too.
- Fix errors by correcting the JSDoc or adding a cast such as `/** @type {string} */ (value)`. A type fix must not change behaviour.
- Errors that carry extra fields use the shared `ApiError` type: `/** @type {import("./errors").ApiError} */`.
- Never use `@ts-nocheck`. Use `@ts-ignore` only as a last resort, with the reason on the same line.
- Files that `src/utils` imports are checked as well, currently `src/config/stellar.js`, `src/config/cacheConfig.js`, `src/services/cache.js` and `src/middleware/traceContext.js`.

**Not covered yet:** `src/routes`, `src/middleware`, `src/services` and `src/config` (apart from the files above), `src/index.js`, `src/websocket.js`, `scripts`, `examples` and `tests`. To cover another directory, add it to `include` in `tsconfig.check.json` and fix what it reports.



---

## 💬 Questions?

Open a [GitHub Discussion](../../discussions) or reach out on the [Stellar Discord](https://discord.gg/stellardev).