// Registered route files (alphabetical order):
//   account.counterparties  â†’ /account/:id/counterparties
//   account                 â†’ /account/:id/*
//   accounts                â†’ /accounts/*
//   asset                   â†’ /asset/*
//   cacheStats              â†’ /cache/*
//   claimableBalances       â†’ /claimable-balances/*
//   dex                     â†’ /dex/*
//   feeEstimate             â†’ /fee-estimate/*
//   liquidityPool           â†’ /liquidity-pools/*
//   metrics                 â†’ /metrics
//   network                 â†’ /network/*
//   networkStatus           â†’ /network-status
//   soroban                 â†’ /soroban/*
//   stellarToml             â†’ /stellar-toml/*
//   stream                  â†’ /stream/*
//   transaction.effects     â†’ /transaction/:hash/effects
//   transactions            â†’ /transactions/*
//   utils                   â†’ /utils/*
//   webhooks                â†’ /webhooks/*
//   assetsOverview          â†’ /assets-overview

require("dotenv").config();
const express = require("express");
const { installProcessHandlers } = require("./services/processHandlers");
installProcessHandlers({ exit: process.exit });
const helmet = require("helmet");
const hpp = require("hpp");
const cors = require("cors");
const compression = require("compression");

const logger = require("./utils/logger");
const { parseStellarAmount } = require("./utils/parseStellarAmount");
const { setupWebSocket } = require("./websocket");
const { server, horizonUrl, NETWORK, getActiveHorizonHost } = require("./config/stellar");
const cacheService = require("./services/cache");
const networkStatusCache = cacheService;
const feeEstimateCache = cacheService;
const { fetchNetworkStatus } = require("./utils/mapNetworkStatus");
const { mapFeeStats } = require("./utils/mapFeeEstimate");
const { getHorizonHealth } = require("./utils/horizonHealth");
const cacheTTL = require("./config/cacheConfig");
const { cacheKey: buildCacheKey } = require("./utils/cacheKey");

const rateLimiter = require("./middleware/rateLimiter");
const { buildDisabledRoutesMiddleware } = require("./middleware/disabledRoutes");
const readinessProbe = require("./services/readinessProbe");
const restrictHttpMethods = require("./middleware/restrictHttpMethods");
const contentTypeValidator = require("./middleware/contentTypeValidator");
const bodySizeLimit = require("./middleware/bodySizeLimit");
const errorHandler = require("./middleware/errorHandler");
const stabilityMiddleware = require("./middleware/stability");
const requestIdMiddleware = require("./middleware/requestId");
const { requestContextMiddleware } = require("./utils/requestContext");
const requestLogger = require("./middleware/requestLogger");
const metricsCollector = require("./middleware/metricsCollector");
const apiKeyMiddleware = require("./middleware/apiKeyAuth");
const sanitize = require("./middleware/sanitize");
const rejectDuplicateQueryParams = require("./middleware/rejectDuplicateQueryParams");
const coerceQueryParams = require("./middleware/coerceQueryParams");
const etagMiddleware = require("./middleware/etag");
const routeCounter = require("./middleware/routeCounter");
const metricsService = require("./services/metrics");
const serverTiming = require("./middleware/serverTiming");

const networkStatusRouter = require("./routes/networkStatus");
const webhooksRouter = require("./routes/webhooks");
const contractEventPoller = require("./services/contractEventPoller");
const feeEstimateRouter = require("./routes/feeEstimate");
const accountRouter = require("./routes/account");
const recurringPaymentsRouter = require("./routes/recurringPayments");
const accountsRouter = require("./routes/accounts");
const transactionsRouter = require("./routes/transactions");
const assetRouter = require("./routes/asset");
const dexRouter = require("./routes/dex");
const { validateAccountId } = require("./utils/validators");
const { success } = require("./utils/response");
const { getDocsUrl } = require("./utils/errorTypes");
const liquidityPoolRouter = require("./routes/liquidityPool");
const streamRouter = require("./routes/stream");
const authRouter = require("./routes/auth");
const utilsRouter = require("./routes/utils");
const stellarTomlRouter = require("./routes/stellarToml");
const claimableBalancesRouter = require("./routes/claimableBalances");
const cacheStatsRouter = require("./routes/cacheStats");
const metricsRouter = require("./routes/metrics");
const sorobanRouter = require("./routes/soroban");
const networkRouter = require("./routes/network");
const assetsOverviewRouter = require("./routes/assetsOverview");

const app = express();
// Disable server identification header for security
app.disable("x-powered-by");
app.use(requestIdMiddleware);
app.use(require("./middleware/traceContext"));
app.use(requestContextMiddleware);
app.use(require("./middleware/urlLimits"));
const { normalizeAmountFields } = require("./utils/response");

const PORT = process.env.PORT || 3000;

// Captured once at process start so /health can report accurate uptime.
const SERVER_STARTED_AT = new Date().toISOString();

async function warmNetworkStatusCache({
  logger: customLogger = logger,
  horizonServer = server,
} = {}) {
  const data = await fetchNetworkStatus(horizonServer, {
    network: process.env.STELLAR_NETWORK || NETWORK || "testnet",
    horizonUrl,
  });

  cacheService.set(
    buildCacheKey({ query: {} }, { namespace: "network-status", allowedParams: [] }),
    data,
    cacheTTL.networkStatus
  );
  const writeWarmLog =
    typeof customLogger.info === "function"
      ? customLogger.info.bind(customLogger)
      : customLogger.log.bind(customLogger);
  writeWarmLog("[CACHE WARM] /network-status");
}

async function warmFeeEstimateCache({
  logger: customLogger = logger,
  horizonServer = server,
} = {}) {
  const feeStats = await horizonServer.feeStats();
  const operations = 1;

  const recommended = parseInt(feeStats.fee_charged.p50);
  const priority = parseInt(feeStats.fee_charged.p95);
  const liveFees = mapFeeStats(feeStats);

  const data = {
    ...liveFees,
    note: `Fee estimates for a transaction with ${operations} operation(s). Fees are in stroops (1 XLM = 10,000,000 stroops).`,
    operationCount: operations,
    perOperation: {
      economy: {
        stroops: parseInt(feeStats.fee_charged.min),
        xlm: parseStellarAmount(parseInt(feeStats.fee_charged.min)),
        description: "Minimum â€” may be slow during congestion",
      },
      standard: {
        stroops: recommended,
        xlm: parseStellarAmount(recommended),
        description: "Recommended for most transactions",
      },
      priority: {
        stroops: priority,
        xlm: parseStellarAmount(priority),
        description: "Fast inclusion even during high network load",
      },
    },
    totalFee: {
      economy: {
        stroops: parseInt(feeStats.fee_charged.min) * operations,
        xlm: parseStellarAmount(parseInt(feeStats.fee_charged.min) * operations),
      },
      standard: {
        stroops: recommended * operations,
        xlm: parseStellarAmount(recommended * operations),
      },
      priority: {
        stroops: priority * operations,
        xlm: parseStellarAmount(priority * operations),
      },
    },
    networkStats: {
      lastLedgerBaseFee: feeStats.last_ledger_base_fee,
      ledgerCapacityUsage: feeStats.ledger_capacity_usage,
      maxFeeCharged: feeStats.fee_charged.max,
      p10: feeStats.fee_charged.p10,
      p50: feeStats.fee_charged.p50,
      p95: feeStats.fee_charged.p95,
      p99: feeStats.fee_charged.p99,
    },
  };

  cacheService.set(
    buildCacheKey(
      { query: {} },
      { namespace: "fee-estimate", allowedParams: ["operations"], defaults: { operations: 1 } }
    ),
    data,
    cacheTTL.feeEstimate
  );
  const writeWarmLog =
    typeof customLogger.info === "function"
      ? customLogger.info.bind(customLogger)
      : customLogger.log.bind(customLogger);
  writeWarmLog("[CACHE WARM] /fee-estimate");
}

async function warmStartupCaches({
  logger: customLogger = logger,
  horizonServer = server,
} = {}) {
  const warmers = [
    warmNetworkStatusCache({ logger: customLogger, horizonServer }),
    warmFeeEstimateCache({ logger: customLogger, horizonServer }),
  ];

  const results = await Promise.allSettled(warmers);
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      const endpoint = index === 0 ? "/network-status" : "/fee-estimate";
      const reason =
        result.reason instanceof Error
          ? result.reason.message
          : String(result.reason);
      customLogger.error(`[CACHE WARM] failed ${endpoint}: ${reason}`);
    }
  });
}

// â”€â”€ Security & Parsing â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.use(helmet());
app.use(require("./routes/securityTxt"));
// Reject TRACE/CONNECT/OPTIONS/PUT/HEAD/etc. before CORS or route handlers
app.use(restrictHttpMethods);
// Skip compression for responses smaller than 1 KB â€” gzip headers alone can exceed tiny payloads
app.use(compression({ threshold: 1024 }));
// CORS configuration
const allowedOriginsEnv = process.env.ALLOWED_ORIGINS;
const configuredCorsOrigins = allowedOriginsEnv
  ? allowedOriginsEnv.split(",").map((o) => o.trim()).filter(Boolean)
  : [];
if (allowedOriginsEnv) {
  const allowedOrigins = configuredCorsOrigins;
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      if (allowedOrigins.includes(origin)) {
        cors({
          origin: (originVal, callback) => callback(null, true),
          credentials: true,
        })(req, res, next);
      } else {
        return res.status(403).json({
          success: false,
          error: {
            type: "Forbidden",
            message: "Origin not allowed by CORS policy.",
          },
        });
      }
    } else {
      next();
    }
  });
} else {
  app.use(cors());
}

// â”€â”€ Server-Timing â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Emits `Server-Timing: total;dur=<ms>, upstream;dur=<ms>;desc="horizon",
// cache;desc="HIT|MISS|BYPASS"` on every response so browser dev tools can
// chart where request time is spent. Disabled with SERVER_TIMING=false.
app.use(
  serverTiming({
    enabled: process.env.SERVER_TIMING !== "false",
    timingAllowOrigin: configuredCorsOrigins,
  })
);

app.use(requestLogger);
const i18nMiddleware = require('./middleware/i18n');
app.use(i18nMiddleware);
app.use(metricsCollector);
app.use(contentTypeValidator);
app.use(bodySizeLimit);
app.use(rejectDuplicateQueryParams);
app.use(hpp({ whitelist: ["limit", "order", "cursor", "operations"] }));

// â”€â”€ Metrics request counter â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Count ALL requests (including /metrics) before routing
app.use((req, res, next) => {
  metricsService.incrementRequests();
  next();
});

// â”€â”€ Metrics (excluded from rate limiting) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Enforce admin scope before the metrics router is mounted; the global API key
// middleware below is mounted later in the chain.
app.use("/metrics", apiKeyMiddleware);
app.use("/metrics", metricsRouter);

// â”€â”€ Rate Limiting â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.use(rateLimiter);

// â”€â”€ Input Sanitization â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.use(sanitize);
app.use(coerceQueryParams);
// â”€â”€ Per-route request counter â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Runs after body parsing and sanitisation so req.body is available; routes
// are matched before this middleware fires (res.on("finish")), meaning
// req.route is populated and we track the pattern, not the raw URL.
app.use(routeCounter);
app.use((req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (payload) => originalJson(normalizeAmountFields(payload));
  next();
});

// â”€â”€ Health Check â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.get("/health", async (req, res) => {
  const network = process.env.STELLAR_NETWORK || NETWORK || "testnet";
  const horizon = await getHorizonHealth({ server, network });
  if (getActiveHorizonHost) horizon.host = getActiveHorizonHost();
  const status = horizon.status === "ok" ? "ok" : horizon.status;

  const rawCommit = process.env.GIT_SHA || null;
  const build = {
    commit: rawCommit ? rawCommit.slice(0, 7) : null,
    builtAt: process.env.BUILD_TIME || null,
    nodeEnv: process.env.NODE_ENV || "development",
  };

  res.json({
    success: true,
    data: {
      status,
      service: "StellarKit API",
      version: require("../package.json").version,
      timestamp: new Date().toISOString(),
      network,
      uptimeSeconds: Math.floor(process.uptime()),
      nodeVersion: process.version,
      startedAt: SERVER_STARTED_AT,
      horizon,
      build,
    },
  });
});

// â”€â”€ Liveness probe â€” no upstream calls, always 200 while the process runs â”€â”€
app.get("/health/live", (_req, res) => {
  res.status(200).json({ status: "alive" });
});

// â”€â”€ Readiness probe â€” 200 only when config is loaded and Horizon probe is fresh
app.get("/health/ready", (_req, res) => {
  const status = readinessProbe.getStatus();
  if (status === "ready") {
    return res.status(200).json({ status: "ready" });
  }
  return res.status(503).json({ status });
});

// â”€â”€ API Key Authentication â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.use(apiKeyMiddleware);

app.get("/usage", async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await rateLimiter.getUsage(req));
  } catch (err) {
    next(err);
  }
});

// â”€â”€ Disabled Routes â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Mount before route handlers so disabled routes never make upstream calls.
const disabledRoutesEnv = process.env.DISABLED_ROUTES || "";
const disabledRoutesMiddleware = buildDisabledRoutesMiddleware(disabledRoutesEnv);
app.use(disabledRoutesMiddleware);

// â”€â”€ API Routes â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
app.use("/network-status", networkStatusRouter);
app.use("/network", networkStatusRouter);
app.use("/fee-estimate", feeEstimateRouter);
// Apply ETag middleware to cached endpoints
app.use("/network-status", etagMiddleware, networkStatusRouter);
app.use("/fee-estimate", etagMiddleware, feeEstimateRouter);
const { validateBody } = require("./middleware/validateBody");
const schemas = require("./middleware/bodySchemas");
const accountCounterpartiesRouter = require("./routes/account.counterparties");
const accountsBatchRouter = express.Router();
accountsBatchRouter.post("/multisig-info", validateBody(schemas.multisigInfo), async (req, res, next) => {
  try {
    const { accountIds } = req.body;

    if (!Array.isArray(accountIds)) {
      const err = new Error("Property 'accountIds' is required and must be an array.");
      err.isValidation = true;
      err.field = "accountIds";
      err.expectedFormat = "[" + "accountId1, accountId2, ...]";
      throw err;
    }

    if (accountIds.length === 0) {
      return success(res, { items: [], total: 0 });
    }

    if (accountIds.length > 20) {
      const err = new Error("Maximum of 20 account IDs allowed per request.");
      err.isValidation = true;
      err.field = "accountIds";
      err.expectedFormat = "up to 20 account IDs";
      throw err;
    }

    const validAccounts = accountIds.map((accountId) => {
      validateAccountId(accountId);
      return accountId;
    });

    const results = await Promise.all(
      validAccounts.map(async (accountId) => {
        const account = await server.loadAccount(accountId);
        const thresholds = account.thresholds || {};
        const signers = (account.signers || []).map((signer) => ({
          key: signer.key,
          weight: signer.weight,
          type: signer.type,
        }));

        return {
          accountId,
          signers,
          thresholds: {
            low: thresholds.low_threshold ?? null,
            med: thresholds.med_threshold ?? null,
            high: thresholds.high_threshold ?? null,
          },
          signerCount: signers.length,
        };
      }),
    );

    return success(res, {
      items: results,
      total: results.length,
    });
  } catch (err) {
    next(err);
  }
});
app.use("/accounts", accountsBatchRouter);
// NOTE: /account/:id/changes (long-poll change feed) is mounted by the account
// router and is exempted from the global request timeout inside that router.
app.use("/account", etagMiddleware, accountRouter);
app.use("/account", recurringPaymentsRouter);
app.use("/account", etagMiddleware, accountCounterpartiesRouter);
app.use("/accounts", accountsRouter);
app.use("/transactions", transactionsRouter);
app.use("/asset", etagMiddleware, assetRouter);
app.use("/dex", etagMiddleware, dexRouter);
app.use("/liquidity-pools", etagMiddleware, liquidityPoolRouter);
app.use("/assets-overview", etagMiddleware, assetsOverviewRouter);
app.use("/stream", streamRouter);
app.use("/auth", authRouter);
app.use("/utils", utilsRouter);
app.use("/stellar-toml", stellarTomlRouter);
app.use("/claimable-balances", etagMiddleware, claimableBalancesRouter);
app.use("/cache", cacheStatsRouter);
app.use("/metrics", metricsRouter);
app.use("/webhooks", webhooksRouter);
app.use("/soroban", sorobanRouter);
app.use("/network", etagMiddleware, networkRouter);
const transactionEffectsRouter = require("./routes/transaction.effects");
app.use("/transaction", etagMiddleware, transactionEffectsRouter);

// ── Stability header ─────────────────────────────────────────────────────────
// Adds X-StellarKit-Stability: beta|experimental on non-stable routes.
// Mounted before the error handler so it fires on every response.
app.use(stabilityMiddleware);

// ── Root ─────────────────────────────────────────────────────────────────────
app.get("/", (req, res) => {
  res.json({
    success: true,
    data: {
      name: "StellarKit API",
      description:
        "A developer utility API for the Stellar blockchain. Fee estimation, account info, transactions, network status, and asset metadata.",
      version: require("../package.json").version,
      network: process.env.STELLAR_NETWORK || "testnet",
      endpoints: [
        { method: "GET",  path: "/health",                        description: "Service health check" },
        { method: "GET",  path: "/health/live",                   description: "Liveness probe" },
        { method: "GET",  path: "/health/ready",                  description: "Readiness probe" },
        { method: "GET",  path: "/network-status",                description: "Latest ledger, fees, and protocol info" },
        { method: "GET",  path: "/fee-estimate",                  description: "Fee tiers for transaction submission" },
        { method: "GET",  path: "/fee-estimate?operations=N",     description: "Fee estimate for N operations" },
        { method: "GET",  path: "/fee-estimate/surge-status",     description: "Identify fee surge periods" },
        { method: "GET",  path: "/fee-estimate/trends",           description: "Fee trends across last 50 ledgers" },
        { method: "POST", path: "/fee-estimate/batch",            description: "Batch fee estimates" },
        { method: "GET",  path: "/account/:id",                   description: "Account details, balances, signers" },
        { method: "GET",  path: "/account/:id/balances",          description: "XLM and asset balances" },
        { method: "GET",  path: "/account/:id/payments",          description: "Payment history" },
        { method: "GET",  path: "/account/:id/operations",        description: "Operation history" },
        { method: "GET",  path: "/account/:id/offers",            description: "Open DEX offers" },
        { method: "GET",  path: "/account/:id/trades",            description: "Trade history" },
        { method: "GET",  path: "/account/:id/effects",           description: "Effects history" },
        { method: "GET",  path: "/account/:id/trustlines",        description: "Trustlines with TOML metadata" },
        { method: "GET",  path: "/account/:id/trustline-history", description: "Trustline lifecycle events" },
        { method: "GET",  path: "/account/:id/claimable-balances",description: "Claimable balances" },
        { method: "GET",  path: "/account/:id/history",           description: "Unified activity feed" },
        { method: "GET",  path: "/account/:id/sequence",          description: "Current sequence number" },
        { method: "GET",  path: "/account/:id/age",               description: "Account age metrics" },
        { method: "GET",  path: "/account/:id/changes",           description: "Long-poll change feed" },
        { method: "GET",  path: "/account/:id/reserve-breakdown", description: "Minimum reserve breakdown" },
        { method: "GET",  path: "/account/:id/freeze-status/:assetCode/:assetIssuer", description: "Asset freeze status" },
        { method: "GET",  path: "/account/:id/can-receive/:assetCode/:assetIssuer",   description: "Can-receive check" },
        { method: "POST", path: "/account/:id/multisig-plan",     description: "Plan multisig combinations" },
        { method: "POST", path: "/accounts/multisig-info",        description: "Batch multisig lookup" },
        { method: "GET",  path: "/transactions/:id",              description: "Transaction history" },
        { method: "GET",  path: "/transactions/:id/operations",   description: "Transaction operations" },
        { method: "GET",  path: "/asset/:code/:issuer",           description: "Asset metadata" },
        { method: "GET",  path: "/asset/:code/:issuer/holders",   description: "Asset holders" },
        { method: "GET",  path: "/asset/:code/:issuer/verify",    description: "Verify asset issuer" },
        { method: "GET",  path: "/asset/search?code=:code",       description: "Search assets by code" },
        { method: "GET",  path: "/dex/price/:sellAsset/:buyAsset",        description: "DEX exchange rate" },
        { method: "GET",  path: "/dex/spread/:sellAsset/:buyAsset",       description: "DEX bid-ask spread" },
        { method: "GET",  path: "/dex/imbalance/:sellAsset/:buyAsset",    description: "DEX buy/sell imbalance" },
        { method: "GET",  path: "/dex/arbitrage/:code/:issuer",           description: "Circular arbitrage paths" },
        { method: "GET",  path: "/liquidity-pools",                       description: "List liquidity pools" },
        { method: "GET",  path: "/liquidity-pools/:id",                   description: "Pool details" },
        { method: "GET",  path: "/liquidity-pools/:id/trades",            description: "Pool trade history" },
        { method: "GET",  path: "/liquidity-pools/:id/activity",          description: "Pool deposit/withdrawal events" },
        { method: "GET",  path: "/liquidity-pools/:id/profitability",     description: "Pool fee income estimate" },
        { method: "GET",  path: "/liquidity-pools/:id/reserve-ratio",     description: "Pool reserve ratio" },
        { method: "GET",  path: "/claimable-balances/:id/evaluate/:accountId", description: "Evaluate claimability" },
        { method: "GET",  path: "/soroban/contract/:id",                  description: "Soroban contract details" },
        { method: "GET",  path: "/soroban/contract/:id/storage",          description: "Contract storage" },
        { method: "GET",  path: "/soroban/contract/:id/functions",        description: "Contract function signatures" },
        { method: "GET",  path: "/soroban/contract/:id/token-info",       description: "Token name/symbol/decimals" },
        { method: "GET",  path: "/network/validators",                    description: "Network validators" },
        { method: "GET",  path: "/network/fee-percentiles",               description: "Fee percentile distribution" },
        { method: "GET",  path: "/network/ledger-timing",                 description: "Ledger close time analysis" },
        { method: "GET",  path: "/network/soroban-stats",                 description: "Soroban operation share" },
        { method: "GET",  path: "/transaction/:hash/effects",             description: "Transaction effects" },
        { method: "GET",  path: "/assets-overview",                       description: "Asset ecosystem summary" },
        { method: "GET",  path: "/utils/friendbot/:accountId",            description: "Fund testnet account" },
        { method: "GET",  path: "/utils/convert",                         description: "XLM ↔ stroops conversion" },
        { method: "GET",  path: "/utils/validate-account",                description: "Validate public key format" },
        { method: "WS",   path: "/stream/ledgers",                        description: "Real-time ledger stream" },
        { method: "GET",  path: "/stream/transactions/:id",               description: "SSE transaction stream" },
        { method: "GET",  path: "/stream/payments/:id",                   description: "SSE payment stream" },
        { method: "POST", path: "/auth/stream-token",                     description: "Issue single-use stream token" },
        { method: "GET",  path: "/cache/stats",                           description: "Cache statistics" },
        { method: "GET",  path: "/metrics",                               description: "API usage metrics" },
        { method: "GET",  path: "/webhooks",                              description: "List webhooks" },
        { method: "POST", path: "/webhooks",                              description: "Register webhook" },
        { method: "DELETE", path: "/webhooks/:webhookId",                 description: "Delete webhook" },
      ],
    },
  });
});

// ── 404 catch-all ─────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: {
      type: "NotFound",
      message: `Route ${req.method} ${req.path} not found.`,
    },
  });
});

// ── Global error handler ──────────────────────────────────────────────────────
app.use(errorHandler);

// ── Server bootstrap ──────────────────────────────────────────────────────────
let httpServer;
if (require.main === module) {
  httpServer = app.listen(PORT, () => {
    logger.info(`StellarKit API listening on port ${PORT} (${process.env.STELLAR_NETWORK || "testnet"})`);
    warmStartupCaches().catch((err) =>
      logger.warn({ err }, "Startup cache warm-up failed (non-fatal)")
    );
  });
  setupWebSocket(httpServer);
}

module.exports = app;
