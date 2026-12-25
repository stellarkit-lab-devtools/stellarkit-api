/**
 * Tests for scripts/check-translations.js
 *
 * Covers:
 *   - extractHeadings() — ATX heading extraction, fenced-code skipping
 *   - countEndpointTableRows() — endpoint table row counting
 *   - compare() — matching, missing-heading, and missing-row scenarios
 */

'use strict';

const path = require('path');
const { compare, extractHeadings, countEndpointTableRows } = require('../scripts/check-translations');

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/** A minimal source document with two sections and one endpoint table. */
const SOURCE_MATCHING = `
# Title

## Network

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | \`/health\` | Health check |
| GET | \`/network-status\` | Network info |

## Account

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | \`/account/:id\` | Account details |
`.trim();

/**
 * A translation that is structurally identical to SOURCE_MATCHING.
 * Section titles are "translated" but heading levels are the same.
 */
const TRANSLATION_MATCHING = `
# Título

## Red

| Método | Ruta | Descripción |
| ------ | ---- | ----------- |
| GET | \`/health\` | Verificación de estado |
| GET | \`/network-status\` | Información de red |

## Cuenta

| Método | Ruta | Descripción |
| ------ | ---- | ----------- |
| GET | \`/account/:id\` | Detalles de cuenta |
`.trim();

/**
 * A translation that is missing one heading section entirely.
 * "Account" section is absent, so the heading count drops by one.
 */
const TRANSLATION_MISSING_HEADING = `
# Título

## Red

| Método | Ruta | Descripción |
| ------ | ---- | ----------- |
| GET | \`/health\` | Verificación de estado |
| GET | \`/network-status\` | Información de red |
`.trim();

/**
 * A translation with the correct headings but fewer endpoint rows.
 * The Account table is missing one row.
 */
const TRANSLATION_MISSING_ROW = `
# Título

## Red

| Método | Ruta | Descripción |
| ------ | ---- | ----------- |
| GET | \`/health\` | Verificación de estado |
| GET | \`/network-status\` | Información de red |

## Cuenta

| Método | Ruta | Descripción |
| ------ | ---- | ----------- |
`.trim();

/** Source with headings inside a fenced code block (must be ignored). */
const SOURCE_WITH_FENCED_HEADINGS = `
# Title

## Real Section

Here is a code example:

\`\`\`bash
# This is a comment, not a heading
## Also not a heading
\`\`\`

After the fence.
`.trim();

/** Source with a non-endpoint table (no paths starting with /). */
const SOURCE_NON_ENDPOINT_TABLE = `
# Title

## Utils reference

| File | Purpose |
|------|---------|
| response.js | Wraps data |
| validators.js | Validates params |
`.trim();

/** Source with an endpoint table followed by a prose table. */
const SOURCE_MIXED_TABLES = `
# Title

## Endpoints

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | \`/health\` | Health check |
| GET | \`/network-status\` | Network info |

## Utils

| File | Purpose |
|------|---------|
| response.js | Wraps data |
`.trim();

/** A translation with a header note (extra H1-level blockquote does NOT add a heading). */
const TRANSLATION_WITH_HEADER_NOTE = `
# Titre

> **Note de traduction :** Traduit depuis le commit \`b40290c\`. [README anglais](README.md) fait autorité.

## Réseau

| Méthode | Chemin | Description |
| ------- | ------ | ----------- |
| GET | \`/health\` | Vérification de l'état |
| GET | \`/network-status\` | Infos réseau |

## Compte

| Méthode | Chemin | Description |
| ------- | ------ | ----------- |
| GET | \`/account/:id\` | Détails du compte |
`.trim();

// ---------------------------------------------------------------------------
// extractHeadings()
// ---------------------------------------------------------------------------

describe('extractHeadings()', () => {
  it('extracts ATX headings at the correct levels', () => {
    const content = `
# H1
## H2
### H3
#### H4
`.trim();
    const headings = extractHeadings(content);
    expect(headings).toEqual([
      { level: 1, text: 'H1' },
      { level: 2, text: 'H2' },
      { level: 3, text: 'H3' },
      { level: 4, text: 'H4' },
    ]);
  });

  it('ignores headings inside fenced code blocks', () => {
    const headings = extractHeadings(SOURCE_WITH_FENCED_HEADINGS);
    // Only "Title" and "Real Section" should appear
    expect(headings).toHaveLength(2);
    expect(headings[0]).toEqual({ level: 1, text: 'Title' });
    expect(headings[1]).toEqual({ level: 2, text: 'Real Section' });
  });

  it('trims trailing whitespace from heading text', () => {
    const content = '## Section   ';
    const headings = extractHeadings(content);
    expect(headings[0].text).toBe('Section');
  });

  it('returns an empty array for content with no headings', () => {
    const content = 'Just some prose with no headings.';
    expect(extractHeadings(content)).toEqual([]);
  });

  it('handles a document with only a single heading', () => {
    const content = '# Only One';
    expect(extractHeadings(content)).toEqual([{ level: 1, text: 'Only One' }]);
  });

  it('does not treat setext-style headings as ATX headings', () => {
    // Setext headings use underlines (===, ---) — not supported by this tool.
    const content = `
Setext Title
============

Setext Sub
----------
`.trim();
    expect(extractHeadings(content)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// countEndpointTableRows()
// ---------------------------------------------------------------------------

describe('countEndpointTableRows()', () => {
  it('counts rows in endpoint tables (paths starting with /)', () => {
    // SOURCE_MATCHING has 3 endpoint rows total (2 Network + 1 Account)
    expect(countEndpointTableRows(SOURCE_MATCHING)).toBe(3);
  });

  it('ignores non-endpoint tables (no path cells)', () => {
    expect(countEndpointTableRows(SOURCE_NON_ENDPOINT_TABLE)).toBe(0);
  });

  it('counts only endpoint table rows, skips prose tables', () => {
    // SOURCE_MIXED_TABLES has 2 endpoint rows and 2 non-endpoint rows
    expect(countEndpointTableRows(SOURCE_MIXED_TABLES)).toBe(2);
  });

  it('does not count the separator row (---) or the header row', () => {
    // Table has: header row, separator, 1 data row
    const content = `
| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | \`/health\` | Health |
`.trim();
    expect(countEndpointTableRows(content)).toBe(1);
  });

  it('counts only data rows, skipping both header and separator rows', () => {
    const content = `
| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | \`/fee-estimate\` | Fees |
| GET | \`/network-status\` | Network |
`.trim();
    expect(countEndpointTableRows(content)).toBe(2);
  });

  it('returns 0 for content with no tables', () => {
    expect(countEndpointTableRows('No tables here at all.')).toBe(0);
  });

  it('handles WS method rows correctly', () => {
    const content = `
| Method | Path | Description |
| ------ | ---- | ----------- |
| WS | \`/stream/ledgers\` | Ledger stream |
| GET | \`/stream/payments/:id\` | Payment stream |
`.trim();
    expect(countEndpointTableRows(content)).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// compare() — matching fixture
// ---------------------------------------------------------------------------

describe('compare() — matching documents', () => {
  it('reports zero mismatches when headings and row counts are identical', () => {
    const result = compare(SOURCE_MATCHING, TRANSLATION_MATCHING, 'README.es.md');
    expect(result.mismatches).toHaveLength(0);
  });

  it('returns the correct heading counts for both source and translation', () => {
    const result = compare(SOURCE_MATCHING, TRANSLATION_MATCHING, 'README.es.md');
    // Source: H1, H2, H2 = 3 headings
    expect(result.sourceHeadingCount).toBe(3);
    expect(result.headingCount).toBe(3);
  });

  it('returns the correct endpoint row counts for both source and translation', () => {
    const result = compare(SOURCE_MATCHING, TRANSLATION_MATCHING, 'README.es.md');
    // Source: 2 Network rows + 1 Account row = 3
    expect(result.sourceRowCount).toBe(3);
    expect(result.rowCount).toBe(3);
  });

  it('accepts a translated document that adds a header-note blockquote (not a heading)', () => {
    // The blockquote does not add an ATX heading so counts should still match
    const result = compare(SOURCE_MATCHING, TRANSLATION_WITH_HEADER_NOTE, 'README.fr.md');
    expect(result.mismatches).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// compare() — missing heading
// ---------------------------------------------------------------------------

describe('compare() — missing heading in translation', () => {
  let result;

  beforeEach(() => {
    result = compare(SOURCE_MATCHING, TRANSLATION_MISSING_HEADING, 'README.es.md');
  });

  it('reports at least one mismatch', () => {
    expect(result.mismatches.length).toBeGreaterThan(0);
  });

  it('reports the heading count difference in the mismatch message', () => {
    const msg = result.mismatches.join('\n');
    expect(msg).toMatch(/heading count mismatch/);
  });

  it('mentions the missing heading position or count', () => {
    const msg = result.mismatches.join('\n');
    // Source has 3 headings, translation has 2
    expect(msg).toMatch(/3/);
    expect(msg).toMatch(/2/);
  });

  it('reports the source heading count correctly', () => {
    expect(result.sourceHeadingCount).toBe(3);
  });

  it('reports the translation heading count correctly', () => {
    expect(result.headingCount).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// compare() — missing endpoint row
// ---------------------------------------------------------------------------

describe('compare() — missing endpoint row in translation', () => {
  let result;

  beforeEach(() => {
    // TRANSLATION_MISSING_ROW has correct headings but the Account table is empty
    result = compare(SOURCE_MATCHING, TRANSLATION_MISSING_ROW, 'README.es.md');
  });

  it('reports at least one mismatch', () => {
    expect(result.mismatches.length).toBeGreaterThan(0);
  });

  it('reports an endpoint table row count mismatch', () => {
    const msg = result.mismatches.join('\n');
    expect(msg).toMatch(/endpoint table row count mismatch/);
  });

  it('reports the correct source row count', () => {
    expect(result.sourceRowCount).toBe(3);
  });

  it('reports the correct translation row count (fewer rows)', () => {
    // Translation has 2 Network rows but 0 Account rows = 2
    expect(result.rowCount).toBe(2);
  });

  it('includes row counts in the mismatch message', () => {
    const msg = result.mismatches.join('\n');
    expect(msg).toMatch(/3/); // source
    expect(msg).toMatch(/2/); // translation
  });
});

// ---------------------------------------------------------------------------
// compare() — heading level mismatch
// ---------------------------------------------------------------------------

describe('compare() — heading level mismatch in translation', () => {
  it('reports a level mismatch when a section is promoted or demoted', () => {
    // Source has H2 "Network"; translation promotes it to H1
    const source = `
# Title

## Network

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | \`/health\` | Health |
`.trim();

    const translation = `
# Título

# Red

| Método | Ruta | Descripción |
| ------ | ---- | ----------- |
| GET | \`/health\` | Salud |
`.trim();

    const result = compare(source, translation, 'README.es.md');
    expect(result.mismatches.length).toBeGreaterThan(0);
    const msg = result.mismatches.join('\n');
    expect(msg).toMatch(/heading level mismatch/);
    expect(msg).toMatch(/H2/);
    expect(msg).toMatch(/H1/);
  });
});

// ---------------------------------------------------------------------------
// compare() — extra rows in translation
// ---------------------------------------------------------------------------

describe('compare() — extra endpoint rows in translation', () => {
  it('reports a mismatch when the translation has more rows than the source', () => {
    const source = `
# Title

## Endpoints

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | \`/health\` | Health |
`.trim();

    const translation = `
# Título

## Endpoints

| Método | Ruta | Descripción |
| ------ | ---- | ----------- |
| GET | \`/health\` | Salud |
| GET | \`/extra-endpoint\` | Extra endpoint |
`.trim();

    const result = compare(source, translation, 'README.es.md');
    expect(result.mismatches.length).toBeGreaterThan(0);
    expect(result.mismatches.join('\n')).toMatch(/endpoint table row count mismatch/);
  });
});

// ---------------------------------------------------------------------------
// Integration: actual README files in the repository
// ---------------------------------------------------------------------------

describe('repository README files', () => {
  const ROOT = path.resolve(__dirname, '..');
  const readFile = (name) => {
    const p = path.join(ROOT, name);
    const fs = require('fs');
    if (!fs.existsSync(p)) throw new Error(`File not found: ${p}`);
    return fs.readFileSync(p, 'utf8');
  };

  it('README.es.md has the same number of headings as README.md', () => {
    const sourceHeadings = extractHeadings(readFile('README.md'));
    const translationHeadings = extractHeadings(readFile('README.es.md'));
    expect(translationHeadings.length).toBe(sourceHeadings.length);
  });

  it('README.fr.md has the same number of headings as README.md', () => {
    const sourceHeadings = extractHeadings(readFile('README.md'));
    const translationHeadings = extractHeadings(readFile('README.fr.md'));
    expect(translationHeadings.length).toBe(sourceHeadings.length);
  });

  it('README.es.md has the same endpoint table row count as README.md', () => {
    const sourceRows = countEndpointTableRows(readFile('README.md'));
    const translationRows = countEndpointTableRows(readFile('README.es.md'));
    expect(translationRows).toBe(sourceRows);
  });

  it('README.fr.md has the same endpoint table row count as README.md', () => {
    const sourceRows = countEndpointTableRows(readFile('README.md'));
    const translationRows = countEndpointTableRows(readFile('README.fr.md'));
    expect(translationRows).toBe(sourceRows);
  });

  it('README.es.md contains a translation header note', () => {
    const content = readFile('README.es.md');
    expect(content).toMatch(/Nota de traducci/);
  });

  it('README.fr.md contains a translation header note', () => {
    const content = readFile('README.fr.md');
    expect(content).toMatch(/Note de traduction/);
  });

  it('README.es.md references the commit SHA in the header note', () => {
    const content = readFile('README.es.md');
    // Should contain a 7-character hex commit SHA
    expect(content).toMatch(/commit `[0-9a-f]{7,40}`/);
  });

  it('README.fr.md references the commit SHA in the header note', () => {
    const content = readFile('README.fr.md');
    expect(content).toMatch(/commit `[0-9a-f]{7,40}`/);
  });
});
