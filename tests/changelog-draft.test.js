const childProcess = require("child_process");
const {
  parseArgs,
  parseGitLog,
  classifyCommit,
  normalizeRepoUrl,
  generate,
} = require("../scripts/changelog-draft");

const FS = "\x1f";
const RS = "\x1e";
const REPO = "https://github.com/owner/stellarkit-api";

const commit = (hash, subject, body = "") => `${hash}${FS}${subject}${FS}${body}${RS}\n`;

const SAMPLE_LOG = [
  commit("a".repeat(40), "feat(sdk): add stream helper (#123)"),
  commit("b".repeat(40), "fix: handle empty order book (#124)"),
  commit("c".repeat(40), "docs: add testnet gotchas guide"),
  commit("d".repeat(40), "perf(cache): skip duplicate lookups"),
  commit("e".repeat(40), "refactor: extract error helpers"),
  commit("f".repeat(40), "test: cover proxy allow-list"),
  commit("1".repeat(40), "chore: bump deps"),
  commit("2".repeat(40), "Update README.md"),
  commit("3".repeat(40), "wip stuff (#130)"),
  commit("4".repeat(40), "feat(api)!: drop v0 routes (#200)"),
  commit("5".repeat(40), "fix: rename env var", "Some detail.\n\nBREAKING CHANGE: HORIZON_URLS replaces HORIZON_URL"),
].join("");

describe("changelog-draft", () => {
  test("parses git log records", () => {
    const commits = parseGitLog(SAMPLE_LOG);
    expect(commits).toHaveLength(11);
    expect(commits[10].body).toContain("BREAKING CHANGE");
  });

  test.each([
    ["feat(sdk): x", "feat", "sdk"],
    ["fix: x", "fix", null],
    ["docs: x", "docs", null],
    ["perf: x", "perf", null],
    ["refactor: x", "refactor", null],
    ["test: x", "test", null],
    ["chore: x", "chore", null],
    ["Feat: x", "feat", null],
    ["build: x", "other", null],
    ["Update README.md", "other", null],
  ])("classifies %s", (subject, type, scope) => {
    const c = classifyCommit({ hash: "abc1234def", subject, body: "" });
    expect(c.type).toBe(type);
    expect(c.scope).toBe(scope);
  });

  test("detects breaking changes from ! and footer", () => {
    expect(classifyCommit({ hash: "x", subject: "feat!: x", body: "" }).breaking).toBe(true);
    expect(classifyCommit({ hash: "x", subject: "build!: x", body: "" }).breaking).toBe(true);
    const footer = classifyCommit({ hash: "x", subject: "fix: x", body: "BREAKING CHANGE: gone" });
    expect(footer.breaking).toBe(true);
    expect(footer.breakingNote).toBe("gone");
    expect(classifyCommit({ hash: "x", subject: "fix: x", body: "" }).breaking).toBe(false);
  });

  test("renders Keep a Changelog markdown with sections, links and breaking first", () => {
    const md = generate(SAMPLE_LOG, { repoUrl: REPO, version: "1.1.0", date: "2026-12-22" });
    expect(md.startsWith("## [1.1.0] - 2026-12-22")).toBe(true);

    const order = ["### ⚠ BREAKING CHANGES", "### Features", "### Bug Fixes", "### Documentation",
      "### Performance", "### Refactoring", "### Tests", "### Chores", "### Other"];
    const positions = order.map((h) => md.indexOf(h));
    positions.forEach((p) => expect(p).toBeGreaterThanOrEqual(0));
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);

    expect(md).toContain(`- **sdk:** add stream helper ([#123](${REPO}/pull/123))`);
    expect(md).toContain(`([#124](${REPO}/pull/124))`);
    expect(md).toContain(`[aaaaaaa](${REPO}/commit/${"a".repeat(40)})`);

    const other = md.slice(md.indexOf("### Other"));
    expect(other).toContain("Update README.md");
    expect(other).toContain(`wip stuff ([#130](${REPO}/pull/130))`);

    const breaking = md.slice(0, md.indexOf("### Features"));
    expect(breaking).toContain("drop v0 routes");
    expect(breaking).toContain("rename env var");
    expect(breaking).toContain("HORIZON_URLS replaces HORIZON_URL");
  });

  test("leaves (#n) as plain text when no repo URL is known", () => {
    const md = generate(commit("a".repeat(40), "fix: x (#9)"), { repoUrl: null, date: "2026-01-01" });
    expect(md).toContain("- x (#9) (aaaaaaa)");
    expect(md).toContain("## [Unreleased] - 2026-01-01");
  });

  test("supports --format json", () => {
    const out = JSON.parse(generate(SAMPLE_LOG, { format: "json", repoUrl: REPO, date: "2026-12-22", from: "v1.0.0", to: "HEAD" }));
    expect(out.from).toBe("v1.0.0");
    expect(out.groups.feat.map((c) => c.description)).toEqual(["add stream helper (#123)", "drop v0 routes (#200)"]);
    expect(out.groups.feat[0].links).toEqual([`${REPO}/pull/123`]);
    expect(out.groups.other).toHaveLength(2);
    expect(out.breaking.map((c) => c.shortHash)).toEqual(["4444444", "5555555"]);
    for (const t of ["fix", "docs", "perf", "refactor", "test", "chore"]) expect(out.groups[t]).toHaveLength(t === "fix" ? 2 : 1);
  });

  test("parses CLI arguments", () => {
    expect(parseArgs(["--from", "v1", "--to=v2", "--format", "json"])).toEqual({ from: "v1", to: "v2", format: "json" });
    expect(() => parseArgs([])).toThrow("--from");
    expect(() => parseArgs(["--from", "v1", "--format", "xml"])).toThrow("Unsupported");
  });

  test("normalizes git remotes without network access", () => {
    expect(normalizeRepoUrl("git@github.com:owner/repo.git")).toBe("https://github.com/owner/repo");
    expect(normalizeRepoUrl("git@github.com-alias:owner/repo.git")).toBe("https://github.com/owner/repo");
    expect(normalizeRepoUrl("https://token@github.com/owner/repo.git")).toBe("https://github.com/owner/repo");
    expect(normalizeRepoUrl("")).toBeNull();
  });

  test("generation is pure: it spawns nothing and makes no network calls", () => {
    const spy = jest.spyOn(childProcess, "execFileSync");
    const fetchSpy = jest.spyOn(global, "fetch").mockImplementation(() => { throw new Error("network"); });
    generate(SAMPLE_LOG, { repoUrl: REPO });
    expect(spy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
