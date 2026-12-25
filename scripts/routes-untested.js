#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const TEST_DIRS = ["tests", "test"];
const SKIP_DIRS = new Set(["coverage", "fixtures", "node_modules", ".git"]);

function stripQueryAndOrigin(value) {
  const input = String(value || "").trim();
  if (!input) return "/";

  let pathname;
  try {
    pathname = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(input)
      ? new URL(input).pathname
      : input.split(/[?#]/, 1)[0];
  } catch {
    pathname = input.split(/[?#]/, 1)[0];
  }
  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  return pathname.replace(/\/+$/, "") || "/";
}

/**
 * Normalise a concrete reference using an Express route as its template.
 * Returns null when the reference does not match that route exactly.
 */
function normalizePath(concretePath, routePath) {
  const actual = stripQueryAndOrigin(concretePath);
  const pattern = stripQueryAndOrigin(routePath);
  const actualSegments = actual.split("/").filter(Boolean);
  const patternSegments = pattern.split("/").filter(Boolean);
  if (actualSegments.length !== patternSegments.length) return null;

  for (let index = 0; index < patternSegments.length; index += 1) {
    const expected = patternSegments[index];
    if (expected.startsWith(":")) {
      if (!actualSegments[index]) return null;
    } else if (actualSegments[index].toLowerCase() !== expected.toLowerCase()) {
      return null;
    }
  }
  return pattern;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function routeReferencePattern(routePath) {
  const normalized = stripQueryAndOrigin(routePath);
  if (normalized === "/") {
    return /(?:^|[^A-Za-z0-9_.~/-])(?:https?:\/\/[^/\s"'`]+)?(\/)\/?(?=$|[?#\s"'`]|[^A-Za-z0-9_.~/-])/g;
  }

  const routeSource = normalized
    .split("/")
    .filter(Boolean)
    .map((segment) => segment.startsWith(":")
      ? `[^/\\s"'\\x60?#]+`
      : escapeRegExp(segment))
    .join("/");
  return new RegExp(
    `(?:^|[^A-Za-z0-9_.~/-])(?:https?:\\/\\/[^/\\s"'\\x60]+)?(\\/${routeSource})\\/?(?=$|[?#\\s"'\\x60]|[^A-Za-z0-9_.~/-])`,
    "gi",
  );
}

function referencesRoute(source, routePath) {
  const normalizedRoute = stripQueryAndOrigin(routePath);
  const matcher = routeReferencePattern(normalizedRoute);
  let match;
  while ((match = matcher.exec(source)) !== null) {
    if (normalizePath(match[1], normalizedRoute) === normalizedRoute) return true;
  }
  return false;
}

function countTestFileReferences(routePath, testFiles) {
  return testFiles
    .filter((testFile) => referencesRoute(testFile.source, routePath))
    .map((testFile) => testFile.file);
}

function mountPrefix(regexpSource) {
  const marker = "\\/?(?=\\/|$)";
  const markerIndex = regexpSource.indexOf(marker);
  if (markerIndex < 0) return "";
  return regexpSource.slice(2, markerIndex).replace(/\\\//g, "/");
}

function collectRoutes(stack, prefix = "", routes = []) {
  for (const layer of stack || []) {
    if (layer.route) {
      const methods = Object.keys(layer.route.methods || {})
        .map((method) => method === "_all" ? "ALL" : method.toUpperCase())
        .sort();
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      for (const method of methods) {
        for (const routePath of paths) {
          const fullPath = prefix
            ? prefix + (routePath === "/" ? "" : routePath)
            : routePath;
          routes.push({ method, path: stripQueryAndOrigin(fullPath) });
        }
      }
    } else if (layer.handle && layer.handle.stack) {
      const childPrefix = layer.path || mountPrefix(layer.regexp && layer.regexp.source || "");
      collectRoutes(layer.handle.stack, prefix + childPrefix, routes);
    }
  }
  return routes;
}

function walkTestFiles(directory, files = []) {
  if (!fs.existsSync(directory)) return files;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walkTestFiles(fullPath, files);
    } else if (entry.isFile() && /\.(?:test|spec)\.[cm]?js$/i.test(entry.name)) {
      files.push({
        file: path.relative(ROOT, fullPath).split(path.sep).join("/"),
        source: fs.readFileSync(fullPath, "utf8"),
      });
    }
  }
  return files;
}

function buildReport(routes, testFiles) {
  return routes.map((route) => {
    const testFilesReferencingRoute = countTestFileReferences(route.path, testFiles);
    return {
      ...route,
      testFileCount: testFilesReferencingRoute.length,
      testFiles: testFilesReferencingRoute,
    };
  }).sort((left, right) =>
    left.testFileCount - right.testFileCount ||
    left.path.localeCompare(right.path) ||
    left.method.localeCompare(right.method),
  );
}

function parseArgs(args) {
  const options = { json: false, failUnder: null };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--json") {
      options.json = true;
    } else if (args[index] === "--fail-under") {
      const rawValue = args[index + 1];
      if (!rawValue || !/^\d+$/.test(rawValue)) {
        throw new Error("--fail-under requires a non-negative integer.");
      }
      options.failUnder = Number(rawValue);
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${args[index]}`);
    }
  }
  return options;
}

function formatTable(rows) {
  const headers = ["METHOD", "ROUTE", "TEST FILES"];
  const values = rows.map((row) => [row.method, row.path, String(row.testFileCount)]);
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...values.map((row) => row[index].length)),
  );
  const line = (columns) => `| ${columns.map((value, index) => value.padEnd(widths[index])).join(" | ")} |`;
  const divider = `+-${widths.map((width) => "-".repeat(width)).join("-+-")}-+`;
  return [line(headers), divider, ...values.map(line)].join("\n");
}

function main(args = process.argv.slice(2), { app, print = console.log, error = console.error } = {}) {
  try {
    const options = parseArgs(args);
    const expressApp = app || require("../src/index");
    const routes = collectRoutes(expressApp._router && expressApp._router.stack);
    const testFiles = TEST_DIRS
      .map((directory) => path.join(ROOT, directory))
      .flatMap((directory) => walkTestFiles(directory));
    const report = buildReport(routes, testFiles);

    print(options.json ? JSON.stringify(report, null, 2) : formatTable(report));
    if (options.failUnder !== null && report.some((route) => route.testFileCount < options.failUnder)) {
      return 1;
    }
    return 0;
  } catch (failure) {
    error(`routes:untested: ${failure.message}`);
    return 1;
  }
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = {
  buildReport,
  collectRoutes,
  countTestFileReferences,
  formatTable,
  main,
  normalizePath,
  parseArgs,
  referencesRoute,
  routeReferencePattern,
  walkTestFiles,
};
