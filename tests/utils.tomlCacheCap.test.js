"use strict";

/**
 * tests/utils.tomlCacheCap.test.js
 *
 * Size-cap (LRU eviction) tests for the TOML cache layer.
 *
 * The cache must hold at most 500 domains. Inserting the 501st distinct
 * domain evicts the least recently touched entry.
 */

const cacheService = require("../src/services/cache");

jest.mock("../src/utils/safeFetch", () => {
  const actual = jest.requireActual("../src/utils/safeFetch");
  return {
    ...actual,
    safeFetchToml: jest.fn(),
  };
});

const { safeFetchToml } = require("../src/utils/safeFetch");
const tomlResolver = require("../src/utils/tomlResolver");

describe("TOML cache size cap (500 domains, LRU)", () => {
  beforeEach(() => {
    safeFetchToml.mockReset();
    safeFetchToml.mockResolvedValue({ status: 200, body: "VERSION = \"2\"\n", etag: null, lastModified: null });
    cacheService.flush();
    tomlResolver.resetForTests();
  });

  it("evicts the least recently inserted domain when the cap is exceeded", async () => {
    const CAP = tomlResolver.TOML_CACHE_MAX; // 500

    // Fill the cache with 500 distinct domains.
    for (let i = 0; i < CAP; i++) {
      await tomlResolver.fetchNormalisedToml(`d${i}.example.com`);
    }
    expect(safeFetchToml).toHaveBeenCalledTimes(CAP);

    // Touch domain d0 so it becomes the most recently used.
    await tomlResolver.fetchNormalisedToml("d0.example.com");
    expect(safeFetchToml).toHaveBeenCalledTimes(CAP);

    // Inserting the 501st domain evicts the least recently touched domain (d1,
    // since d0 was just touched and d1..d499 were inserted before it).
    await tomlResolver.fetchNormalisedToml("new.example.com");
    expect(safeFetchToml).toHaveBeenCalledTimes(CAP + 1);

    // d1 should have been evicted: fetching it again must trigger a network call.
    await tomlResolver.fetchNormalisedToml("d1.example.com");
    expect(safeFetchToml).toHaveBeenCalledTimes(CAP + 2);

    // d0 (recently touched) must still be cached — no additional fetch.
    const stillCached = await tomlResolver.fetchNormalisedToml("d0.example.com");
    expect(stillCached.cacheHit).toBe(true);
    expect(safeFetchToml).toHaveBeenCalledTimes(CAP + 2);
  });
});
