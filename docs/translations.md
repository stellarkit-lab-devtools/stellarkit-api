# Translation Maintenance Guide

StellarKit API ships three README files:

| File | Language | Status |
|------|----------|--------|
| `README.md` | English 🇺🇸 | **Authoritative source** |
| `README.es.md` | Spanish 🇪🇸 | Translation |
| `README.fr.md` | French 🇫🇷 | Translation |

The English README is always the source of truth. Translations follow it; they never lead it.

---

## Header Note Requirement

Every translated README must carry a header note immediately after the language switcher, before any other content. The note must state:

1. The commit SHA of the English README it was translated from.
2. That the English README is authoritative.

Example (from `README.es.md`):

```markdown
> **Nota de traducción:** Este documento es una traducción del README en inglés
> en el commit `b40290c`. El [README en inglés](README.md) es el documento
> autoritativo. Si hay discrepancias, el inglés prevalece.
```

Update this commit SHA every time you synchronise the translation.

---

## What must stay in sync

Three things must match the English README exactly:

1. **Section order and heading levels** — every `##` and `###` heading in `README.md` must appear in the translation at the same level. Section titles may be translated.
2. **Endpoint reference tables** — the rows in every table that lists API paths (paths starting with `/`) must not be added, removed, or reordered. Only the Description column may be translated. Method, Path, and Query Params stay in English.
3. **Environment variable table** — the Variable and Default columns stay in English. The Description column may be translated.

Working links are also required: every relative path (`docs/getting-started.md`, `CONTRIBUTING.md`, etc.) must resolve correctly from the repository root.

---

## Update Checklist

When `README.md` changes, follow these steps before merging:

1. **Identify what changed.**
   Run a diff to see which sections, headings, or table rows were added, removed, or reordered:
   ```bash
   git diff main -- README.md
   ```

2. **Apply structural changes to both translations.**
   For each change in `README.md`:
   - New heading → add an equivalent translated heading at the same level and position.
   - Removed heading → remove the corresponding heading from both translations.
   - New endpoint table row → copy the row verbatim (paths and params stay in English); translate only the Description cell.
   - Removed endpoint table row → remove the matching row from both translations.
   - New environment variable row → copy the Variable and Default columns verbatim; translate the Description cell.
   - New section of prose → translate the prose content.

3. **Update the header note commit SHA** in both `README.es.md` and `README.fr.md` to the commit SHA of the `README.md` change you are syncing from:
   ```bash
   git rev-parse --short HEAD
   ```

4. **Run the parity checker** and confirm zero mismatches:
   ```bash
   node scripts/check-translations.js
   ```

5. **Verify links manually** for any new relative paths added in the English README:
   ```bash
   node scripts/check-doc-links.js
   ```

6. **Open a pull request** with both translation updates. The PR description should quote the English README commit SHA and list the specific sections that changed.

---

## Running the parity checker

```bash
# Check all default translation files (README.es.md and README.fr.md)
node scripts/check-translations.js

# Check a specific file only
node scripts/check-translations.js --files README.es.md
```

A passing run looks like:

```
Checking translations against README.md...

  OK       README.es.md — 42 headings, 118 endpoint rows
           Source: 42 headings, 118 endpoint rows
           Translation: 42 headings, 118 endpoint rows

  OK       README.fr.md — 42 headings, 118 endpoint rows
           Source: 42 headings, 118 endpoint rows
           Translation: 42 headings, 118 endpoint rows

All translation files are in parity with the source.
```

A failing run reports each mismatch with the heading position or row count so you know exactly what to fix.

---

## Adding a new language

1. Create `README.<lang>.md` at the repository root.
2. Copy the full structure of `README.md` and translate prose sections. Keep all paths, variable names, code blocks, and query param names in English.
3. Add the header note (see above) with the current commit SHA.
4. Add the language to the navigation bar at the top of all three existing README files.
5. Add the new file to the `DEFAULT_TRANSLATIONS` array in `scripts/check-translations.js`.
6. Run the parity checker to confirm zero mismatches before opening a PR.

---

## Why paths and params stay untranslated

API paths (`/account/:id/balances`) and query parameter names (`fresh`, `limit`, `cursor`) are part of the API contract. Translating them would cause readers to construct incorrect URLs. Only the human-readable description of what a path or parameter does should be translated.
