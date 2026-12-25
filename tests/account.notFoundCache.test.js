"use strict";

const cacheService = require("../src/services/cache");
const { loadAccountWithCache, invalidateNotFoundCache, notFoundCacheKey } = require("../src/utils/accountLoader");

beforeEach(() => {
  cacheService.flush();
});

function make404() {
  return { response: { status: 404 } };
}

function make429() {
  return { response: { status: 429 } };
}

function make500() {
  return { response: { status: 500 } };
}

describe("AccountNotFound negative caching", () => {
  it("caches the not-found result and second call makes no upstream call", async () => {
    const address = "GATEST1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890ABCDE";
    const mockServer = { loadAccount: jest.fn().mockRejectedValue(make404()) };

    // First call — hits upstream
    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toMatchObject({ isAccountNotFound: true });

    expect(mockServer.loadAccount).toHaveBeenCalledTimes(1);

    // Second call — served from negative cache, no upstream call
    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toMatchObject({ isAccountNotFound: true });

    expect(mockServer.loadAccount).toHaveBeenCalledTimes(1);
  });

  it("increments negativeHits counter on each cache hit", async () => {
    const address = "GATEST1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890ABCDF";
    const mockServer = { loadAccount: jest.fn().mockRejectedValue(make404()) };

    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toBeTruthy();

    const before = cacheService.negativeHits;

    for (let i = 0; i < 3; i++) {
      await expect(
        loadAccountWithCache(mockServer, address, { network: "testnet" })
      ).rejects.toBeTruthy();
    }

    expect(cacheService.negativeHits).toBe(before + 3);
  });

  it("fresh=true bypasses the negative cache and hits upstream again", async () => {
    const address = "GATEST1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890ABCDG";
    const mockServer = { loadAccount: jest.fn().mockRejectedValue(make404()) };

    // Prime the cache
    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toBeTruthy();

    expect(mockServer.loadAccount).toHaveBeenCalledTimes(1);

    // fresh=true should bypass and go upstream
    await expect(
      loadAccountWithCache(mockServer, address, { fresh: true, network: "testnet" })
    ).rejects.toBeTruthy();

    expect(mockServer.loadAccount).toHaveBeenCalledTimes(2);
  });

  it("invalidateNotFoundCache clears the entry so next call hits upstream", async () => {
    const address = "GATEST1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890ABCDH";
    const mockServer = { loadAccount: jest.fn().mockRejectedValue(make404()) };

    // Prime the negative cache
    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toBeTruthy();

    expect(mockServer.loadAccount).toHaveBeenCalledTimes(1);

    // Simulate successful Friendbot funding — clear the cache entry
    invalidateNotFoundCache(address);

    // Now the next call must go upstream
    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toBeTruthy();

    expect(mockServer.loadAccount).toHaveBeenCalledTimes(2);
  });

  it("does NOT cache 429 errors", async () => {
    const address = "GATEST1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890ABCDI";
    const mockServer = { loadAccount: jest.fn().mockRejectedValue(make429()) };

    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toBeTruthy();

    // Should NOT be in the cache — second call must also go upstream
    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toBeTruthy();

    expect(mockServer.loadAccount).toHaveBeenCalledTimes(2);
    expect(cacheService.negativeHits).toBe(0);
  });

  it("does NOT cache 5xx errors", async () => {
    const address = "GATEST1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890ABCDJ";
    const mockServer = { loadAccount: jest.fn().mockRejectedValue(make500()) };

    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toBeTruthy();

    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toBeTruthy();

    expect(mockServer.loadAccount).toHaveBeenCalledTimes(2);
    expect(cacheService.negativeHits).toBe(0);
  });

  it("does NOT cache timeout errors (no response object)", async () => {
    const address = "GATEST1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890ABCDK";
    const timeoutErr = new Error("timeout");
    timeoutErr.code = "ETIMEDOUT";
    const mockServer = { loadAccount: jest.fn().mockRejectedValue(timeoutErr) };

    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toBeTruthy();

    await expect(
      loadAccountWithCache(mockServer, address, { network: "testnet" })
    ).rejects.toBeTruthy();

    expect(mockServer.loadAccount).toHaveBeenCalledTimes(2);
  });

  it("returns the account object on success (no caching)", async () => {
    const address = "GATEST1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890ABCDL";
    const fakeAccount = { id: address, balances: [] };
    const mockServer = { loadAccount: jest.fn().mockResolvedValue(fakeAccount) };

    const result = await loadAccountWithCache(mockServer, address, { network: "testnet" });

    expect(result).toBe(fakeAccount);
    // Verify the negative cache was not populated
    expect(cacheService.get(notFoundCacheKey(address))).toBeUndefined();
  });
});
