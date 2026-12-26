#!/usr/bin/env node
"use strict";
/**
 * Regenerate the SDK API reference into a temporary directory and compare it
 * with the committed docs/sdk-api/. Exits 1 if anything differs, so a
 * contributor who changed a public signature knows to run `npm run docs:sdk`.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const sdkDir = path.resolve(__dirname, "..");
const committedDir = path.resolve(sdkDir, "..", "docs", "sdk-api");
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sdk-api-"));

function listFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join("/")];
  });
}

// Line endings can differ on Windows checkouts; compare content only.
const read = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");

try {
  const typedoc = require.resolve("typedoc/bin/typedoc", { paths: [sdkDir] });
  execFileSync(process.execPath, [typedoc, "--options", "typedoc.json", "--out", tmpDir], {
    cwd: sdkDir,
    stdio: "inherit",
  });

  const committed = new Set(listFiles(committedDir));
  const generated = new Set(listFiles(tmpDir));
  const problems = [];

  for (const file of generated) {
    if (!committed.has(file)) problems.push(`missing from docs/sdk-api: ${file}`);
    else if (read(path.join(committedDir, file)) !== read(path.join(tmpDir, file))) problems.push(`out of date: ${file}`);
  }
  for (const file of committed) {
    if (!generated.has(file)) problems.push(`no longer generated: ${file}`);
  }

  if (problems.length) {
    console.error("\nSDK API reference is out of date:\n  " + problems.join("\n  "));
    console.error("\nRun `npm run docs:sdk` in sdk/ and commit docs/sdk-api/.");
    process.exitCode = 1;
  } else {
    console.log("SDK API reference is up to date.");
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
