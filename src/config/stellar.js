require("dotenv").config();
const http = require("http");
const https = require("https");
const { Horizon, rpc, xdr } = require("@stellar/stellar-sdk");
const { configuredUrls, createHorizonFailover } = require("../utils/horizonFailover");
const {
  makeAccountNotFoundError,
  makeHorizonTimeoutError,
  isHorizonTimeoutError,
} = require("../utils/errors");
const logger = require("../utils/logger");
const { childHeaders, instrumentAgent } = require("../utils/tracePropagation");
const { recordUpstreamCall } = require("../utils/requestContext");

const NETWORK = process.env.STELLAR_NETWORK || "testnet";

function timeoutSetting(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer in milliseconds.`);
  }
  return value;
}
const HORIZON_TIMEOUT_MS = timeoutSetting("HORIZON_TIMEOUT_MS", 10000);
const SOROBAN_RPC_TIMEOUT_MS = timeoutSetting("SOROBAN_RPC_TIMEOUT_MS", 15000);

const UPSTREAM_MAX_SOCKETS = parseInt(/** @type {string} */ (process.env.UPSTREAM_MAX_SOCKETS), 10) || 50;

const httpAgent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: UPSTREAM_MAX_SOCKETS
});

const httpsAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: UPSTREAM_MAX_SOCKETS
});
instrumentAgent(httpAgent);
instrumentAgent(httpsAgent);

// SDK shared Axios clients also cover versions that use their own agents.
for (const client of new Set([Horizon.AxiosClient, rpc.AxiosClient])) {
  if (!client || !client.interceptors) continue;
  client.interceptors.request.use((config) => {
    config.headers = /** @type {any} */ ({ ...config.headers, ...childHeaders() });
    return config;
  });
}

const HORIZON_URLS = {
  testnet: "https://horizon-testnet.stellar.org",
  mainnet: "https://horizon.stellar.org",
};

const urls = configuredUrls(process.env, HORIZON_URLS[NETWORK] || HORIZON_URLS.testnet);
const parsedStickyMs = Number(process.env.HORIZON_FAILOVER_STICKY_MS ?? 60000);
const failover = createHorizonFailover({
  urls,
  stickyMs: Number.isFinite(parsedStickyMs) && parsedStickyMs >= 0 ? parsedStickyMs : 60000,
  createServer: (url) => {
    /** @type {any} */
    let client;
    try {
      client = new Horizon.Server(url, /** @type {any} */ ({
        timeout: HORIZON_TIMEOUT_MS,
        httpAgent,
        httpsAgent
      }));
    }
    catch { throw new Error("Unable to configure Horizon endpoint. Check the Horizon URL settings."); }
    if (typeof client.serverInfo !== "function") client.serverInfo = () => client.root();
    return client;
  },
});
const server = failover.server;
const streamingServer = failover.streamingServer;

const publicUrl = new URL(urls[0]);
publicUrl.username = "";
publicUrl.password = "";
const horizonUrl = publicUrl.toString().replace(/\/$/, "");

async function fetchHorizon(path = "", options = {}) {
  return failover.request(async (_client, base) => {
    const url = new URL(`${base.replace(/\/$/, "")}/${path.replace(/^\//, "")}`);
    const headers = { ...options.headers, ...childHeaders() };
    if (url.username || url.password) {
      headers.Authorization = `Basic ${Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString("base64")}`;
      url.username = "";
      url.password = "";
    }
    const timeoutSignal = AbortSignal.timeout(HORIZON_TIMEOUT_MS);
    const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
    const requestStartedAt = process.hrtime.bigint();
    let response;
    try {
      response = await fetch(url.toString(), { ...options, headers, signal });
    } catch (error) {
      recordUpstreamCall({
        method: options.method || "GET",
        path: `${url.pathname}${url.search}`,
        status: null,
        durationMs: Number(process.hrtime.bigint() - requestStartedAt) / 1e6,
      });
      throw error;
    }
    recordUpstreamCall({
      method: options.method || "GET",
      path: `${url.pathname}${url.search}`,
      status: response.status,
      durationMs: Number(process.hrtime.bigint() - requestStartedAt) / 1e6,
    });
    if (response.status >= 500) {
      /** @type {import("../utils/errors").ApiError} */
      const error = new Error("Horizon request failed.");
      error.status = response.status;
      throw error;
    }
    return response;
  });
}

const SOROBAN_RPC_URLS = {
  testnet: "https://soroban-testnet.stellar.org",
};

const sorobanRpcUrl = process.env.SOROBAN_RPC_URL || SOROBAN_RPC_URLS[NETWORK];

if (NETWORK === "mainnet" && !sorobanRpcUrl) {
  console.warn(
    "[StellarKit] WARNING: STELLAR_NETWORK is set to 'mainnet' but SOROBAN_RPC_URL is not configured. " +
    "The /soroban/* endpoints will be unavailable until SOROBAN_RPC_URL is set to a valid Soroban RPC server URL."
  );
}

const sorobanServer = sorobanRpcUrl ? new rpc.Server(sorobanRpcUrl, /** @type {any} */ ({ timeout: SOROBAN_RPC_TIMEOUT_MS, httpAgent, httpsAgent })) : null;

async function fetchAccountCreation(publicKey) {
  // Horizon wrapper logging: the shared logger automatically merges the
  // current request context (requestId/method/route) without changing the
  // signature of this helper or any of its callers.
  logger.debug({ operation: "fetchAccountCreation" }, "Horizon request started");
  try {
    const txResponse = await server
      .transactions()
      .forAccount(publicKey)
      .order("asc")
      .limit(1)
      .call();

    if (!txResponse.records || txResponse.records.length === 0) {
      /** @type {import("../utils/errors").ApiError} */
      const err = new Error("Account has no transaction history.");
      err.status = 404;
      throw err;
    }

    const firstTx = txResponse.records[0];
    return {
      ledger: firstTx.ledger_attr,
      timestamp: firstTx.created_at,
    };
  } catch (err) {
    if (err.response && err.response.status === 404) {
      throw makeAccountNotFoundError(publicKey, NETWORK);
    }
    if (err.status) throw err;
    if (isHorizonTimeoutError(err)) throw makeHorizonTimeoutError();
    /** @type {import("../utils/errors").ApiError} */
    const serverErr = new Error("Unable to reach Stellar Horizon. Please try again.");
    serverErr.status = 500;
    throw serverErr;
  }
}

async function fetchContract(contractId) {
  if (!sorobanServer) {
    /** @type {import("../utils/errors").ApiError} */
    const err = new Error("Soroban RPC is not configured");
    err.status = 500;
    throw err;
  }

  try {
    /** @type {any} */
    const contractData = await sorobanServer.getContractData(
      contractId,
      xdr.ScVal.scvLedgerKeyContractInstance()
    );

    const contractDataEntry = xdr.ContractDataEntry.fromXDR(contractData.xdr, "base64");
    /** @type {any} */
    const instance = /** @type {any} */ (contractDataEntry.val()).contractInstance();
    const executable = instance.executable();
    const wasmHash = executable.wasm() ? executable.wasm().toString("hex") : null;
    const deployer = instance.deployer() ? instance.deployer().toString() : null;
    const deployedLedger = contractData.lastModifiedLedgerSeq;

    let expiryLedger = null;
    let currentLedger = null;
    if (wasmHash) {
      const hashBuffer = Buffer.from(wasmHash, "hex");
      const contractCodeKey = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: hashBuffer }));
      /** @type {any} */
      const ledgerEntries = await sorobanServer.getLedgerEntries(/** @type {any} */ ([contractCodeKey]));
      if (ledgerEntries && ledgerEntries.latestLedger) {
        currentLedger = ledgerEntries.latestLedger;
      }
      const entry = ledgerEntries && ledgerEntries.entries && ledgerEntries.entries[0];
      if (entry) {
        const ledgerEntry = xdr.LedgerEntry.fromXDR(entry.xdr, "base64");
        const ttl = /** @type {any} */ (ledgerEntry.ext().v1()).ttl();
        expiryLedger = ledgerEntry.lastModifiedLedgerSeq() + ttl;
      }
    }

    const isExpired = currentLedger != null && expiryLedger != null && currentLedger >= expiryLedger;

    let deployedAt = null;
    if (deployedLedger) {
      try {
        const ledger = await server.ledgers().ledger(deployedLedger).call();
        deployedAt = ledger.closed_at;
      } catch (e) {
        deployedAt = null;
      }
    }

    return {
      contractId,
      wasmHash,
      deployer,
      deployedLedger,
      deployedAt,
      isExpired,
      expiryLedger,
    };
  } catch (err) {
    if (err.status === 404 || err.code === -32602 || (err.message && err.message.toLowerCase().includes("not found"))) {
      /** @type {import("../utils/errors").ApiError} */
      const notFound = new Error(`Contract ${contractId} not found`);
      notFound.status = 404;
      throw notFound;
    }
    if (isHorizonTimeoutError(err)) throw makeHorizonTimeoutError();
    throw err;
  }
}

module.exports = {
  fetchContract,
  server,
  streamingServer,
  horizonUrl,
  fetchHorizon,
  getActiveHorizonHost: failover.getActiveHost,
  NETWORK,
  NETWORKS: HORIZON_URLS,
  fetchAccountCreation,
  sorobanServer,
  sorobanRpcUrl,
  httpAgent,
  httpsAgent,
  UPSTREAM_MAX_SOCKETS
};
