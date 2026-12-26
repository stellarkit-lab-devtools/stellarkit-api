"use strict";

const request = require("supertest");
const app = require("../src/index");
const { server } = require("../src/config/stellar");
const cacheService = require("../src/services/cache");

jest.mock("../src/utils/safeFetch", () => {
  const actual = jest.requireActual("../src/utils/safeFetch");
  return { ...actual, safeFetchToml: jest.fn() };
});

const { safeFetchToml, SafeFetchError } = require("../src/utils/safeFetch");
const tomlResolver = require("../src/utils/tomlResolver");

describe("GET /asset/:code/:issuer/toml", () => {
  const ASSET_CODE = "USDC";
  const ASSET_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

  beforeEach(() => {
    safeFetchToml.mockReset();
    cacheService.flush();
    tomlResolver.resetForTests();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    cacheService.flush();
  });

  it("returns the normalised toml when the fetch succeeds", async () => {
    jest.spyOn(server, "loadAccount").mockResolvedValue({
      home_domain: "example.com",
    });

    const sampleToml = `
VERSION="1.0.0"

[[CURRENCIES]]
code="USDC"
issuer="${ASSET_ISSUER}"
name="Test USD Coin"
`;
    safeFetchToml.mockResolvedValueOnce({
      status: 200,
      body: sampleToml,
      etag: null,
      lastModified: null,
    });

    const res = await request(app).get(
      `/asset/${ASSET_CODE}/${ASSET_ISSUER}/toml`
    );

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    // Route returns flattened asset metadata, not the full currencies array.
    expect(res.body.data.code).toBe("USDC");
    expect(res.body.data.issuer).toBe(ASSET_ISSUER);
    expect(res.body.data.name).toBe("Test USD Coin");
  });

  it("returns TomlFetchFailed when the issuer's home domain is unreachable", async () => {
    jest.spyOn(server, "loadAccount").mockResolvedValue({
      home_domain: "unreachable.example.com",
    });
    safeFetchToml.mockRejectedValueOnce(new SafeFetchError());

    const res = await request(app).get(
      `/asset/${ASSET_CODE}/${ASSET_ISSUER}/toml`
    );

    expect(res.statusCode).toBe(502);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toEqual(
      expect.objectContaining({
        type: "TomlFetchFailed",
        message: `Could not fetch stellar.toml for issuer '${ASSET_ISSUER}'.`,
      })
    );
  });

  it("returns TomlFetchFailed when stellar.toml is missing", async () => {
    jest.spyOn(server, "loadAccount").mockResolvedValue({
      home_domain: "no-toml.example.com",
    });
    safeFetchToml.mockRejectedValueOnce(new SafeFetchError());

    const res = await request(app).get(
      `/asset/${ASSET_CODE}/${ASSET_ISSUER}/toml`
    );

    expect(res.statusCode).toBe(502);
    expect(res.body.success).toBe(false);
    expect(res.body.error.type).toBe("TomlFetchFailed");
    expect(res.body.error.message).toBe(
      `Could not fetch stellar.toml for issuer '${ASSET_ISSUER}'.`
    );
  });

  it("returns TomlFetchFailed when the issuer has no home_domain set", async () => {
    jest.spyOn(server, "loadAccount").mockResolvedValue({
      home_domain: undefined,
    });

    const res = await request(app).get(
      `/asset/${ASSET_CODE}/${ASSET_ISSUER}/toml`
    );

    expect(res.statusCode).toBe(502);
    expect(res.body.error.type).toBe("TomlFetchFailed");
  });

  it("returns AccountNotFound when the issuer account does not exist", async () => {
    jest.spyOn(server, "loadAccount").mockRejectedValue({
      response: { status: 404 },
    });

    const res = await request(app).get(
      `/asset/${ASSET_CODE}/${ASSET_ISSUER}/toml`
    );

    expect(res.statusCode).toBe(404);
    expect(res.body.error.type).toBe("AccountNotFound");
  });

  it("returns 400 for an invalid asset/issuer pair", async () => {
    const res = await request(app).get(`/asset/USDC/not-a-valid-issuer/toml`);

    expect(res.statusCode).toBe(400);
    expect(res.body.error.type).toBe("InvalidAsset");
  });
});
