/**
 * Ensures every runnable JavaScript example has a typed TypeScript counterpart (#1399).
 */

const fs = require("fs");
const path = require("path");

const examplesDir = path.join(__dirname, "..", "examples");
const tsDir = path.join(examplesDir, "ts");

describe("TypeScript examples", () => {
  const jsExamples = fs.readdirSync(examplesDir).filter((f) => f.endsWith(".js"));

  it("has at least one JavaScript example", () => {
    expect(jsExamples.length).toBeGreaterThan(0);
  });

  it.each(jsExamples)("has a TypeScript counterpart for %s", (jsFile) => {
    const tsFile = path.join(tsDir, jsFile.replace(/\.js$/, ".ts"));
    expect(fs.existsSync(tsFile)).toBe(true);
    expect(fs.readFileSync(tsFile, "utf8")).toContain("import");
  });

  it("does not leave orphan TypeScript counterparts", () => {
    const tsFiles = fs.readdirSync(tsDir).filter((f) => f.endsWith(".ts"));
    expect(tsFiles).toEqual(jsExamples.map((f) => f.replace(/\.js$/, ".ts")));
  });

  it("exposes npm run examples:check using tsc --noEmit", () => {
    const pkg = require("../package.json");
    expect(pkg.scripts["examples:check"]).toContain("tsc --noEmit");
  });

  it("documents both JavaScript and TypeScript versions in README and docs/examples.md", () => {
    const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
    const docs = fs.readFileSync(path.join(__dirname, "..", "docs", "examples.md"), "utf8");
    for (const content of [readme, docs]) {
      expect(content).toContain("examples/ts/");
      expect(content).toContain("npx tsx");
      for (const jsFile of jsExamples) {
        expect(content).toContain(jsFile);
        expect(content).toContain(jsFile.replace(/\.js$/, ".ts"));
      }
    }
  });
});
