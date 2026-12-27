const {
  buildReport,
  collectRoutes,
  countTestFileReferences,
  formatTable,
  normalizePath,
  parseArgs,
  referencesRoute,
} = require("../scripts/routes-untested");

describe("routes:untested path matching", () => {
  it("normalizes concrete IDs and strips origins, queries, and trailing slashes", () => {
    expect(normalizePath(
      "https://api.example.test/fixture/account/GBABC123/transactions?limit=5",
      "/fixture/account/:id/transactions",
    )).toBe("/fixture/account/:id/transactions");
    expect(normalizePath("/fixture/account/GBABC123/transactions/", "/fixture/account/:id/transactions"))
      .toBe("/fixture/account/:id/transactions");
    expect(normalizePath("/fixture/account/GBABC123/age", "/fixture/account/:id/transactions")).toBeNull();
  });

  it("matches exact paths without conflating routes that share a prefix", () => {
    const files = [
      {
        file: "account.test.js",
        source: 'request(app).get(`/fixture/accounts/${accountId}`);',
      },
      {
        file: "trades.test.js",
        source: 'request(app).get("/fixture/accounts/GBABC123/trades?limit=10");',
      },
      {
        file: "trade-detail.test.js",
        source: 'request(app).get("https://api.example.test/fixture/accounts/GBABC123/trades/12345");',
      },
      {
        file: "prefix-only.test.js",
        source: 'request(app).get("/fixture/accounts/GBABC123/trades-history");',
      },
    ];

    expect(countTestFileReferences("/fixture/accounts/:id", files)).toEqual(["account.test.js"]);
    expect(countTestFileReferences("/fixture/accounts/:id/trades", files)).toEqual(["trades.test.js"]);
    expect(countTestFileReferences("/fixture/accounts/:id/trades/:tradeId", files)).toEqual(["trade-detail.test.js"]);
  });

  it("counts each test file once, even when it mentions a route repeatedly", () => {
    const files = [
      { file: "same.test.js", source: 'get("/fixture-users/one"); get("/fixture-users/two");' },
      { file: "other.test.js", source: 'get("/fixture-users/three");' },
    ];

    expect(countTestFileReferences("/fixture-users/:id", files)).toEqual([
      "same.test.js",
      "other.test.js",
    ]);
  });

  it("collects registered route paths recursively through router mounts", () => {
    const childRouter = {
      stack: [
        { route: { path: "/", methods: { get: true } } },
        { route: { path: "/:id/details", methods: { get: true, post: true } } },
        { route: { path: "/wildcard", methods: { _all: true } } },
      ],
    };
    const stack = [{
      regexp: { source: "^\\/api\\/?(?=\\/|$)" },
      handle: childRouter,
    }];

    expect(collectRoutes(stack)).toEqual([
      { method: "GET", path: "/api" },
      { method: "GET", path: "/api/:id/details" },
      { method: "POST", path: "/api/:id/details" },
      { method: "ALL", path: "/api/wildcard" },
    ]);
  });

  it("sorts untested routes first and includes JSON-friendly test-file lists", () => {
    const report = buildReport([
      { method: "GET", path: "/fixture/tested/:id" },
      { method: "GET", path: "/fixture/untested" },
    ], [
      { file: "tested.test.js", source: 'get("/fixture/tested/123");' },
    ]);

    expect(report.map(({ path }) => path)).toEqual(["/fixture/untested", "/fixture/tested/:id"]);
    expect(report[0]).toMatchObject({ testFileCount: 0, testFiles: [] });
    expect(formatTable(report)).toContain("/fixture/untested");
    expect(formatTable(report)).toContain("| 0");
    expect(parseArgs(["--json", "--fail-under", "1"])).toEqual({
      json: true,
      failUnder: 1,
    });
  });

  it("supports exact route checks when paths share leading segments", () => {
    expect(referencesRoute('get("/fixture/api/users/abc/profile");', "/fixture/api/users/:id")).toBe(false);
    expect(referencesRoute('get("/fixture/api/users/abc/profile");', "/fixture/api/users/:id/profile")).toBe(true);
  });
});
