#!/usr/bin/env node
"use strict";
/**
 * Draft a Keep a Changelog section from git history.
 *
 *   node scripts/changelog-draft.js --from v1.0.0 [--to HEAD] [--format md|json]
 *                                   [--repo https://github.com/owner/repo] [--version 1.1.0]
 *
 * Reads `git log` locally and makes no network calls. Commits are grouped by
 * conventional-commit type; anything else goes under "Other". Breaking changes
 * (`type!:` or a `BREAKING CHANGE:` footer) are listed first.
 */
const { execFileSync } = require("child_process");

const TYPES = ["feat", "fix", "docs", "perf", "refactor", "test", "chore"];
const SECTION_TITLES = {
  feat: "Features",
  fix: "Bug Fixes",
  docs: "Documentation",
  perf: "Performance",
  refactor: "Refactoring",
  test: "Tests",
  chore: "Chores",
  other: "Other",
};

// Field / record separators used in the git log format.
const FS = "\x1f";
const RS = "\x1e";
const GIT_FORMAT = `%H${FS}%s${FS}%b${RS}`;

const HEADER_RE = /^(\w+)(?:\(([^)]*)\))?(!)?:\s+(.+)$/;

function parseArgs(argv) {
  const args = { to: "HEAD", format: "md" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const [flag, inline] = arg.split(/=(.*)/s, 2);
    const take = () => (inline !== undefined ? inline : argv[++i]);
    switch (flag) {
      case "--from": args.from = take(); break;
      case "--to": args.to = take(); break;
      case "--format": args.format = take(); break;
      case "--repo": args.repo = take(); break;
      case "--version": args.version = take(); break;
      case "-h":
      case "--help": args.help = true; break;
      default: throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!args.help && !args.from) throw new Error("--from <ref> is required");
  if (!["md", "markdown", "json"].includes(args.format)) throw new Error(`Unsupported --format: ${args.format}`);
  return args;
}

/** Parse raw `git log --format=GIT_FORMAT` output into commit objects. */
function parseGitLog(raw) {
  return raw
    .split(RS)
    .map((chunk) => chunk.replace(/^\s+/, ""))
    .filter(Boolean)
    .map((chunk) => {
      const [hash = "", subject = "", body = ""] = chunk.split(FS);
      return { hash: hash.trim(), subject: subject.trim(), body: body.trim() };
    })
    .filter((c) => c.hash && c.subject);
}

/** Classify a single commit. */
function classifyCommit(commit) {
  const match = HEADER_RE.exec(commit.subject);
  const breakingFooter = /^BREAKING[ -]CHANGE:\s*(.+)$/m.exec(commit.body || "");
  let type = "other";
  let scope = null;
  let description = commit.subject;
  let bang = false;

  if (match && TYPES.includes(match[1].toLowerCase())) {
    type = match[1].toLowerCase();
    scope = match[2] || null;
    bang = Boolean(match[3]);
    description = match[4].trim();
  } else if (match && match[3]) {
    // Unknown type but explicitly breaking (e.g. "build!: ...") — still flag it.
    bang = true;
  }

  return {
    hash: commit.hash,
    shortHash: commit.hash.slice(0, 7),
    type,
    scope,
    description,
    breaking: bang || Boolean(breakingFooter),
    breakingNote: breakingFooter ? breakingFooter[1].trim() : null,
    refs: [...description.matchAll(/\(#(\d+)\)/g)].map((m) => Number(m[1])),
  };
}

function linkRefs(text, repoUrl) {
  if (!repoUrl) return text;
  return text.replace(/\(#(\d+)\)/g, (_, n) => `([#${n}](${repoUrl}/pull/${n}))`);
}

function groupCommits(commits) {
  const classified = commits.map(classifyCommit);
  const groups = Object.fromEntries([...TYPES, "other"].map((t) => [t, []]));
  for (const c of classified) groups[c.type].push(c);
  return { breaking: classified.filter((c) => c.breaking), groups };
}

function formatEntry(c, repoUrl) {
  const scope = c.scope ? `**${c.scope}:** ` : "";
  const hash = repoUrl ? `[${c.shortHash}](${repoUrl}/commit/${c.hash})` : c.shortHash;
  return `- ${scope}${linkRefs(c.description, repoUrl)} (${hash})`;
}

function renderMarkdown(result, { repoUrl, version, date }) {
  const lines = [`## [${version || "Unreleased"}] - ${date}`, ""];
  if (result.breaking.length) {
    lines.push("### ⚠ BREAKING CHANGES", "");
    for (const c of result.breaking) {
      const note = c.breakingNote ? ` — ${linkRefs(c.breakingNote, repoUrl)}` : "";
      lines.push(`${formatEntry(c, repoUrl)}${note}`);
    }
    lines.push("");
  }
  for (const type of [...TYPES, "other"]) {
    const entries = result.groups[type];
    if (!entries.length) continue;
    lines.push(`### ${SECTION_TITLES[type]}`, "");
    for (const c of entries) lines.push(formatEntry(c, repoUrl));
    lines.push("");
  }
  return lines.join("\n");
}

function renderJson(result, { repoUrl, version, date, from, to }) {
  const withLinks = (c) => ({
    ...c,
    links: c.refs.map((n) => (repoUrl ? `${repoUrl}/pull/${n}` : null)).filter(Boolean),
  });
  return JSON.stringify(
    {
      version: version || "Unreleased",
      date,
      from,
      to,
      repo: repoUrl || null,
      breaking: result.breaking.map(withLinks),
      groups: Object.fromEntries(Object.entries(result.groups).map(([k, v]) => [k, v.map(withLinks)])),
    },
    null,
    2
  );
}

/** Turn a git remote (ssh or https, incl. ssh host aliases) into an https repo URL. */
function normalizeRepoUrl(remote) {
  if (!remote) return null;
  let url = remote.trim().replace(/\.git$/, "").replace(/\/$/, "");
  const ssh = /^(?:ssh:\/\/)?git@([^:/]+)[:/](.+)$/.exec(url);
  if (ssh) {
    const host = /github\.com/.test(ssh[1]) ? "github.com" : ssh[1];
    url = `https://${host}/${ssh[2]}`;
  }
  url = url.replace(/^https?:\/\/[^@/]+@/, "https://"); // drop embedded credentials
  return /^https?:\/\//.test(url) ? url : null;
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function detectRepoUrl() {
  try {
    return normalizeRepoUrl(git(["config", "--get", "remote.origin.url"]));
  } catch {
    return null;
  }
}

function generate(rawLog, opts = {}) {
  const result = groupCommits(parseGitLog(rawLog));
  const ctx = { date: new Date().toISOString().slice(0, 10), ...opts };
  return opts.format === "json" ? renderJson(result, ctx) : renderMarkdown(result, ctx);
}

function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`changelog-draft: ${err.message}\n`);
    process.exitCode = 2;
    return;
  }
  if (args.help) {
    process.stdout.write("Usage: node scripts/changelog-draft.js --from <ref> [--to <ref>] [--format md|json] [--repo <url>] [--version <x.y.z>]\n");
    return;
  }
  const raw = git(["log", "--no-merges", `--format=${GIT_FORMAT}`, `${args.from}..${args.to}`]);
  const repoUrl = args.repo ? normalizeRepoUrl(args.repo) : detectRepoUrl();
  process.stdout.write(
    generate(raw, { format: args.format === "json" ? "json" : "md", repoUrl, version: args.version, from: args.from, to: args.to }) + "\n"
  );
}

module.exports = {
  GIT_FORMAT,
  parseArgs,
  parseGitLog,
  classifyCommit,
  groupCommits,
  linkRefs,
  normalizeRepoUrl,
  renderMarkdown,
  renderJson,
  generate,
};

if (require.main === module) main();
