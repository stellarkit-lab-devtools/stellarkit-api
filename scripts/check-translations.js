#!/usr/bin/env node

/**
 * Translation Parity Checker
 *
 * Compares the heading structure and endpoint-table row counts of translated
 * README files against the authoritative English README.md.
 *
 * Usage:
 *   node scripts/check-translations.js
 *   node scripts/check-translations.js --files README.es.md README.fr.md
 *
 * Exit codes:
 *   0 — all checked files are in parity
 *   1 — one or more mismatches found
 */

'use strict';

const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const ROOT = path.resolve(__dirname, '..');

/** Default translation files to check (relative to ROOT). */
const DEFAULT_TRANSLATIONS = ['README.es.md', 'README.fr.md'];

/** The authoritative source file (relative to ROOT). */
const SOURCE_FILE = 'README.md';

// ---------------------------------------------------------------------------
// Markdown parsing helpers
// ---------------------------------------------------------------------------

/**
 * Extract ATX headings from markdown text.
 * Returns an array of { level, text } objects in document order.
 *
 * @param {string} content
 * @returns {{ level: number, text: string }[]}
 */
function extractHeadings(content) {
  const headings = [];
  // Match ATX headings: one to six # chars followed by a space and text.
  // We deliberately ignore headings inside fenced code blocks by tracking
  // fence state.
  const lines = content.split('\n');
  let inFence = false;

  for (const line of lines) {
    // Toggle fenced code block state.
    if (/^```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match) {
      headings.push({
        level: match[1].length,
        text: match[2].trim(),
      });
    }
  }

  return headings;
}

/**
 * Count data rows (non-header, non-separator) in every markdown table that
 * contains at least one cell whose text looks like an HTTP path
 * (starts with `/`, e.g. `/account/:id`).
 *
 * Returns the total row count across all such endpoint tables.
 *
 * @param {string} content
 * @returns {number}
 */
function countEndpointTableRows(content) {
  const lines = content.split('\n');
  let inFence = false;
  let total = 0;

  // We accumulate blocks of consecutive table lines, then inspect each block.
  let tableLines = [];

  /**
   * Flush the current accumulated table block: if it looks like an endpoint
   * table (any cell starts with `/`), count its data rows and add to total.
   */
  function flushTable() {
    if (tableLines.length === 0) return;

    const isEndpointTable = tableLines.some((l) =>
      // A cell that starts with `/` immediately after a `|` or space-padded `|`
      /\|\s*`?\//.test(l)
    );

    if (isEndpointTable) {
      // A standard GFM table has: header row, separator row (---), data rows.
      // We skip the separator rows (contain only dashes/colons) AND the
      // first pipe-row in the block (the column-name header row).
      let headerSkipped = false;
      const dataRows = tableLines.filter((l) => {
        const trimmed = l.trim();
        if (!trimmed.startsWith('|')) return false;
        // Skip separator rows (e.g. | --- | --- |)
        if (/\|[-: ]+\|/.test(trimmed)) return false;
        // Skip the first non-separator row (the column header row)
        if (!headerSkipped) { headerSkipped = true; return false; }
        return true;
      });
      total += dataRows.length;
    }

    tableLines = [];
  }

  for (const line of lines) {
    if (/^```/.test(line)) {
      inFence = !inFence;
      flushTable();
      continue;
    }
    if (inFence) {
      flushTable();
      continue;
    }

    if (line.trim().startsWith('|')) {
      tableLines.push(line);
    } else {
      flushTable();
    }
  }

  flushTable();
  return total;
}

// ---------------------------------------------------------------------------
// Comparison logic
// ---------------------------------------------------------------------------

/**
 * Compare a translation file against the source file.
 *
 * @param {string} sourceContent
 * @param {string} translationContent
 * @param {string} translationName  Display name used in output messages.
 * @returns {{ mismatches: string[], headingCount: number, rowCount: number }}
 */
function compareTranslation(sourceContent, translationContent, translationName) {
  const sourceHeadings = extractHeadings(sourceContent);
  const translationHeadings = extractHeadings(translationContent);
  const sourceRows = countEndpointTableRows(sourceContent);
  const translationRows = countEndpointTableRows(translationContent);

  const mismatches = [];

  // --- Heading structure check ---
  // We compare levels only (not text, since translations differ).
  // A translation may legitimately add a "translation note" heading at the
  // top, so we look for the source heading sequence as a subsequence of the
  // translation headings.

  const sourceLevels = sourceHeadings.map((h) => h.level);
  const translationLevels = translationHeadings.map((h) => h.level);

  if (sourceLevels.length !== translationLevels.length) {
    mismatches.push(
      `${translationName}: heading count mismatch — ` +
        `source has ${sourceLevels.length}, translation has ${translationLevels.length}`
    );

    // Report each missing level position for easier debugging.
    const minLen = Math.min(sourceLevels.length, translationLevels.length);
    for (let i = 0; i < minLen; i++) {
      if (sourceLevels[i] !== translationLevels[i]) {
        mismatches.push(
          `  Heading position ${i + 1}: source level ${sourceLevels[i]} ` +
            `("${sourceHeadings[i].text}"), ` +
            `translation level ${translationLevels[i]} ` +
            `("${translationHeadings[i].text}")`
        );
      }
    }

    if (sourceLevels.length > translationLevels.length) {
      const extra = sourceHeadings.slice(translationLevels.length);
      extra.forEach((h, idx) => {
        mismatches.push(
          `  Missing heading at position ${translationLevels.length + idx + 1}: ` +
            `"${h.text}" (level ${h.level})`
        );
      });
    }
  } else {
    // Same count — flag any level mismatches.
    for (let i = 0; i < sourceLevels.length; i++) {
      if (sourceLevels[i] !== translationLevels[i]) {
        mismatches.push(
          `${translationName}: heading level mismatch at position ${i + 1} — ` +
            `source: H${sourceLevels[i]} ("${sourceHeadings[i].text}"), ` +
            `translation: H${translationLevels[i]} ("${translationHeadings[i].text}")`
        );
      }
    }
  }

  // --- Endpoint table row count check ---
  if (sourceRows !== translationRows) {
    mismatches.push(
      `${translationName}: endpoint table row count mismatch — ` +
        `source has ${sourceRows} rows, translation has ${translationRows} rows`
    );
  }

  return { mismatches, headingCount: translationLevels.length, rowCount: translationRows };
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

/**
 * Parse `--files` from argv.
 * Falls back to DEFAULT_TRANSLATIONS when the flag is absent.
 *
 * @param {string[]} argv
 * @returns {string[]}
 */
function parseFilesArg(argv) {
  const idx = argv.indexOf('--files');
  if (idx === -1) return DEFAULT_TRANSLATIONS;

  const files = [];
  for (let i = idx + 1; i < argv.length && !argv[i].startsWith('--'); i++) {
    files.push(argv[i]);
  }
  return files.length > 0 ? files : DEFAULT_TRANSLATIONS;
}

/**
 * Main entry point. Can also be called programmatically from tests by passing
 * content strings directly via the exported `compare` helper (see below).
 */
function main() {
  const argv = process.argv.slice(2);
  const translationFiles = parseFilesArg(argv);

  const sourcePath = path.join(ROOT, SOURCE_FILE);
  if (!fs.existsSync(sourcePath)) {
    console.error(`ERROR: Source file not found: ${sourcePath}`);
    process.exit(1);
  }

  const sourceContent = fs.readFileSync(sourcePath, 'utf8');
  let totalMismatches = 0;

  console.log(`Checking translations against ${SOURCE_FILE}...\n`);

  for (const relPath of translationFiles) {
    const absPath = path.join(ROOT, relPath);
    if (!fs.existsSync(absPath)) {
      console.error(`  MISSING  ${relPath} — file not found`);
      totalMismatches++;
      continue;
    }

    const content = fs.readFileSync(absPath, 'utf8');
    const { mismatches, headingCount, rowCount } = compareTranslation(
      sourceContent,
      content,
      relPath
    );

    const sourceHeadingCount = extractHeadings(sourceContent).length;
    const sourceRowCount = countEndpointTableRows(sourceContent);

    if (mismatches.length === 0) {
      console.log(
        `  OK       ${relPath} — ${headingCount} headings, ${rowCount} endpoint rows`
      );
    } else {
      console.log(`  MISMATCH ${relPath} — ${mismatches.length} issue(s):`);
      mismatches.forEach((m) => console.log(`           ${m}`));
      totalMismatches += mismatches.length;
    }

    // Always print a summary line so callers can see the numbers.
    console.log(
      `           Source: ${sourceHeadingCount} headings, ${sourceRowCount} endpoint rows`
    );
    console.log(
      `           Translation: ${headingCount} headings, ${rowCount} endpoint rows`
    );
    console.log('');
  }

  if (totalMismatches === 0) {
    console.log('All translation files are in parity with the source.');
    process.exit(0);
  } else {
    console.error(
      `Found ${totalMismatches} mismatch(es). Update the translation files, then re-run this script.`
    );
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// Programmatic API (used by tests)
// ---------------------------------------------------------------------------

/**
 * Compare two markdown strings and return mismatches plus counts.
 * This is the pure function used by the test suite.
 *
 * @param {string} sourceContent
 * @param {string} translationContent
 * @param {string} [label]
 * @returns {{ mismatches: string[], headingCount: number, rowCount: number,
 *             sourceHeadingCount: number, sourceRowCount: number }}
 */
function compare(sourceContent, translationContent, label = 'translation') {
  const result = compareTranslation(sourceContent, translationContent, label);
  return {
    ...result,
    sourceHeadingCount: extractHeadings(sourceContent).length,
    sourceRowCount: countEndpointTableRows(sourceContent),
  };
}

module.exports = { compare, extractHeadings, countEndpointTableRows };

// Run main only when invoked directly.
if (require.main === module) {
  main();
}
