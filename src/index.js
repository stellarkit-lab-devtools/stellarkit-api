// Registered route files (alphabetical order):
//   account.counterparties  ΓåÆ /account/:id/counterparties
//   account                 ΓåÆ /account/:id/*
//   accounts                ΓåÆ /accounts/*
//   asset                   ΓåÆ /asset/*
//   cacheStats              ΓåÆ /cache/*
//   claimableBalances       ΓåÆ /claimable-balances/*
//   dex                     ΓåÆ /dex/*
//   feeEstimate             ΓåÆ /fee-estimate/*
//   liquidityPool           ΓåÆ /liquidity-pools/*
//   metrics                 ΓåÆ /metrics
//   network                 ΓåÆ /network/*
//   networkStatus           ΓåÆ /network-status
//   soroban                 ΓåÆ /soroban/*
//   stellarToml             ΓåÆ /stellar-toml/*
//   stream                  ΓåÆ /stream/*
//   transaction.effects     ΓåÆ /transaction/:hash/effects
//   transactions            ΓåÆ /transactions/*
//   utils                   ΓåÆ /utils/*
//   webhooks                ΓåÆ /webhooks/*
//   assetsOverview          ΓåÆ /assets-overview

require("dotenv").config();
const express = require("express");
const { installProcessHandlers } = require("./services/processHandlers");
installProcessHandlers({ exit: process.exit });
const cluster = require("cluster");
// Live log-level debug window (SIGUSR2 on POSIX platforms)
require("./services/debugWindow");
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
const { buildAllowedAccountsMiddleware } = require("./middleware/allowedAccounts");
const { loadAllowedAccounts } = require("./config/allowedAccounts");
const readinessProbe = require("./services/readinessProbe");
const restrictHttpMethods = require("./middleware/restrictHttpMethods");
const contentTypeValidator = require("./middleware/contentTypeValidator");
const bodySizeLimit = require("./middleware/bodySizeLimit");
const bodyDepthLimit = require("./middleware/bodyDepthLimit");
const errorHandler = require("./middleware/errorHandler");
const requestIdMiddleware = require("./middleware/requestId");
const {
  requestContextMiddleware,
  warnIfDebugParamEnabledInProduction,
} = require("./utils/requestContext");
warnIfDebugParamEnabledInProduction(logger);
const requestLogger = require("./middleware/requestLogger");
const metricsCollector = require("./middleware/metricsCollector");
const apiKeyMiddleware = require("./middleware/apiKeyAuth");
const sanitize = require("./middleware/sanitize");
const rejectDuplicateQueryParams = require("./middleware/rejectDuplicateQueryParams");
const coerceQueryParams = require("./middleware/coerceQueryParams");
const etagMiddleware = require("./middleware/etag");
const { maintenanceMiddleware } = require("./middleware/maintenance");
const routeCounter = require("./middleware/routeCounter");
const metricsService = require("./services/metrics");

const networkStatusRouter = require("./routes/networkStatus");
const webhooksRouter = require("./routes/webhooks");
const contractEventPoller = require("./services/contractEventPoller");
const feeEstimateRouter = require("./routes/feeEstimate");
const accountRouter = require("./routes/account");
const recurringPaymentsRouter = require("./routes/recurringPayments");
const accountsRouter = require("./routes/accounts");
const transactionsRouter = require("./routes/transactions");
const txRouter = require("./routes/tx");
const assetRouter = require("./routes/asset");
const dexRouter = require("./routes/dex");
const sep10Router = require("./routes/sep10");
const { validateAccountId } = require("./utils/validators");
const { success } = require("./utils/response");
const { getDocsUrl } = require("./utils/errorTypes");
const liquidityPoolRouter = require("./routes/liquidityPool");
const streamRouter = require("./routes/stream");
const utilsRouter = require("./routes/utils");
const stellarTomlRouter = require("./routes/stellarToml");
const claimableBalancesRouter = require("./routes/claimableBalances");
const cacheStatsRouter = require("./routes/cacheStats");
const metricsRouter = require("./routes/metrics");
const sorobanRouter = require("./routes/soroban");
const networkRouter = require("./routes/network");
const assetsOverviewRouter = require("./routes/assetsOverview");
const signaturesRouter = require("./routes/signatures");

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
        description: "Minimum ΓÇö may be slow during congestion",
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

// ΓöÇΓöÇ Security & Parsing ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
app.use(helmet());
app.use(require("./routes/securityTxt"));
// Reject TRACE/CONNECT/OPTIONS/PUT/HEAD/etc. before CORS or route handlers
app.use(restrictHttpMethods);
// Skip compression for responses smaller than 1 KB ΓÇö gzip headers alone can exceed tiny payloads
app.use(compression({ threshold: 1024 }));
// CORS configuration
const allowedOriginsEnv = process.env.ALLOWED_ORIGINS;
if (allowedOriginsEnv) {
  const allowedOrigins = allowedOriginsEnv.split(",").map((o) => o.trim());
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
app.use(requestLogger);
const i18nMiddleware = require('./middleware/i18n');
app.use(i18nMiddleware);
app.use(metricsCollector);
app.use(contentTypeValidator);
app.use("/tx/decode", express.json({ limit: "80kb" }));
app.use("/tx/decode", (err, req, res, next) => {
  if (err) {
    return res.status(400).json({
      success: false,
      error: { type: "InvalidEnvelope", message: "Request body is malformed or too large." },
    });
  }
  next();
});
app.use(bodySizeLimit);
app.use(bodyDepthLimit());
app.use(rejectDuplicateQueryParams);
app.use(hpp({ whitelist: ["limit", "order", "cursor", "operations"] }));

// ΓöÇΓöÇ Metrics request counter ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
// Count ALL requests (including /metrics) before routing
app.use((req, res, next) => {
  metricsService.incrementRequests();
  next();
});

// ΓöÇΓöÇ Metrics (excluded from rate limiting) ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
// Enforce admin scope before the metrics router is mounted; the global API key
// middleware below is mounted later in the chain.
app.use("/metrics", apiKeyMiddleware);
app.use("/metrics", metricsRouter);

// ΓöÇΓöÇ Rate Limiting ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
app.use(rateLimiter);

// ΓöÇΓöÇ Input Sanitization ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
app.use(sanitize);
// ── Maintenance mode — returns 503 on all routes except /health ─────────────
app.use(maintenanceMiddleware);
app.use(coerceQueryParams);
// ΓöÇΓöÇ Per-route request counter ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
// Runs after body parsing and sanitisation so req.body is available; routes
// are matched before this middleware fires (res.on("finish")), meaning
// req.route is populated and we track the pattern, not the raw URL.
app.use(routeCounter);
app.use((req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (payload) => originalJson(normalizeAmountFields(payload));
  next();
});

// ΓöÇΓöÇ Health Check ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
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
      ...(req.maintenanceMode ? { maintenance: true } : {}),
    },
  });
});

// ΓöÇΓöÇ Liveness probe ΓÇö no upstream calls, always 200 while the process runs ΓöÇΓöÇ
app.get("/health/live", (_req, res) => {
  res.status(200).json({ status: "alive" });
});

// ΓöÇΓöÇ Readiness probe ΓÇö 200 only when config is loaded and Horizon probe is fresh
app.get("/health/ready", (_req, res) => {
  const status = readinessProbe.getStatus();
  if (status === "ready") {
    return res.status(200).json({ status: "ready" });
  }
  return res.status(503).json({ status });
});

// ΓöÇΓöÇ API Key Authentication ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
app.use(apiKeyMiddleware);

app.get("/usage", async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await rateLimiter.getUsage(req));
  } catch (err) {
    next(err);
  }
});

// ΓöÇΓöÇ Disabled Routes ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
// Mount before route handlers so disabled routes never make upstream calls.
const disabledRoutesEnv = process.env.DISABLED_ROUTES || "";
const disabledRoutesMiddleware = buildDisabledRoutesMiddleware(disabledRoutesEnv);
app.use(disabledRoutesMiddleware);

// ΓöÇΓöÇ API Routes ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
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
// Must stay ahead of every /account router: blocked accounts get no upstream call.
app.use("/account/:id", buildAllowedAccountsMiddleware(loadAllowedAccounts()));
app.use("/account", etagMiddleware, accountRouter);
app.use("/account", recurringPaymentsRouter);
app.use("/account", etagMiddleware, accountCounterpartiesRouter);
app.use("/accounts", accountsRouter);
app.use("/transactions", transactionsRouter);
app.use("/tx", txRouter);
app.use("/asset", etagMiddleware, assetRouter);
app.use("/dex", etagMiddleware, dexRouter);
app.use("/sep10", sep10Router);
app.use("/liquidity-pools", etagMiddleware, liquidityPoolRouter);
app.use("/assets-overview", etagMiddleware, assetsOverviewRouter);
app.use("/stream", streamRouter);
app.use("/utils", utilsRouter);
app.use("/stellar-toml", stellarTomlRouter);
app.use("/claimable-balances", etagMiddleware, claimableBalancesRouter);
app.use("/cache", cacheStatsRouter);
app.use("/metrics", metricsRouter);
app.use("/webhooks", webhooksRouter);
app.use("/signatures", signaturesRouter);
app.use("/soroban", sorobanRouter);
app.use("/network", etagMiddleware, networkRouter);
const transactionEffectsRouter = require("./routes/transaction.effects");
app.use("/transaction", etagMiddleware, transactionEffectsRouter);

// ΓöÇΓöÇ Root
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
        { method: "GET", path: "/health", description: "Service health check" },
        { method: "GET", path: "/health/live", description: "Liveness probe (always 200, no upstream calls)" },
        { method: "GET", path: "/health/ready", description: "Readiness probe (200 when Horizon probe is fresh)" },
        { method: "GET", path: "/network-status", description: "Latest ledger, fees, and protocol info" },
        { method: "GET", path: "/fee-estimate", description: "Fee tiers for transaction submission" },
        { method: "GET", path: "/fee-estimate?operations=N", description: "Fee estimate for N operations" },
        { method: "GET", path: "/fee-estimate/surge-status", description: "Identify fee surge periods and get actionable recommendations" },
        { method: "GET", path: "/fee-estimate/trends", description: "Analyze fee trends across last 50 ledgers with statistical summary" },
        { method: "POST", path: "/fee-estimate/batch", description: "Batch fee estimates for up to 10 transaction types in a single call" },
        { method: "GET", path: "/account/:id", description: "Account details, balances, signers" },
        { method: "GET", path: "/account/:id/reserve-breakdown", description: "Per-type breakdown of the minimum XLM reserve requirement" },
        { method: "GET", path: "/account/:id/age", description: "Account age and longevity metrics" },
        { method: "GET", path: "/account/:id/balances", description: "XLM and asset balances for an account" },
        { method: "GET", path: "/account/:id/history", description: "Unified activity feed combining account operations and effects" },
        { method: "GET", path: "/account/:id/sequence", description: "Current sequence number for an account" },
        { method: "GET", path: "/account/:id/freeze-status/:assetCode/:assetIssuer", description: "Check if an asset is frozen on an account" },
        { method: "GET", path: "/account/:id/can-receive/:assetCode/:assetIssuer", description: "Check if an account can receive a specific asset" },
        { method: "POST", path: "/account/:id/multisig-plan", description: "Plan multisig transactions by calculating signer combinations for each threshold" },
        { method: "POST", path: "/account/:id/authorization-check", description: "Check signer weight against operation thresholds without signatures" },
        { method: "GET", path: "/account/:id/pool-positions", description: "Calculate liquidity pool positions and share values" },
        { method: "GET", path: "/account/:id/liquidity-contribution", description: "Aggregate liquidity pool contributions by pool and asset" },
        { method: "GET", path: "/account/:id/token-holdings", description: "Non-native asset balances with resolved TOML metadata" },
        { method: "GET", path: "/account/:id/pending-effects", description: "Submitted operations that have not yet produced confirmed effects" },
        { method: "GET", path: "/account/:id/historical-balances", description: "Balance snapshots over time reconstructed from payment and trade history" },
        { method: "GET", path: "/account/:id/transactions/search", description: "Search account transactions by memo content" },
        { method: "GET", path: "/account/:id/volume", description: "Total transaction volume by asset over a time period" },
        { method: "GET", path: "/transactions/:id", description: "Transaction history for an account" },
        { method: "GET", path: "/transactions/:id/operations", description: "Operation history for an account" },
        { method: "POST", path: "/tx/decode", description: "Decode and inspect a Stellar transaction envelope without querying Horizon" },
        { method: "GET", path: "/claimable-balances/:id/evaluate/:accountId", description: "Evaluate claimability of a balance for a specific account" },
        { method: "GET", path: "/claimable-balances/:id/eligibility?claimant=G...&at=", description: "Evaluate a claimant's predicate tree at a supplied time with branch results" },
        { method: "GET", path: "/asset/:code/:issuer", description: "Asset metadata and statistics" },
        { method: "GET", path: "/asset/:code/:issuer/holders", description: "Paginated accounts holding an asset" },
        { method: "GET", path: "/asset/:code/:issuer/verify", description: "Verify asset issuer via account flags, home_domain, and stellar.toml" },
        { method: "GET", path: "/asset/search?code=:code", description: "Search assets by code across all issuers" },
        { method: "GET", path: "/dex/arbitrage/:code/:issuer", description: "Find profitable circular arbitrage paths for an asset" },
        { method: "GET", path: "/dex/spread/:sellAsset/:buyAsset", description: "Calculate bid-ask spread for a DEX trading pair" },
        { method: "GET", path: "/dex/imbalance/:sellAsset/:buyAsset", description: "Detect buy/sell pressure imbalance on a trading pair" },
        { method: "GET", path: "/account/:id/counterparties", description: "Analyze frequent payment counterparties for an account" },
        { method: "GET", path: "/network/ledger-timing", description: "Analyze network ledger close time consistency" },
        { method: "GET", path: "/liquidity-pools/:id/profitability", description: "Estimate annualized fee income for a liquidity pool" },

        { method: "GET", path: "/dex/price/:sellAsset/:buyAsset", description: "Calculate effective exchange rate via best DEX payment path" },
        { method: "GET", path: "/liquidity-pools/:id/profitability", description: "Estimate annualized fee income for a liquidity pool" },
        { method: "GET", path: "/liquidity-pools/:id/reserve-ratio", description: "Get reserve ratio and drift from equal for a liquidity pool" },
        { method: "GET", path: "/liquidity-pools/:id/activity", description: "Deposits, withdrawals and lifecycle events (created, removed, revoked) for a liquidity pool (?type= filter)" },
        { method: "GET", path: "/assets-overview", description: "Summary of total assets, trustlines, liquidity pools, and top 5 assets by trustline count" },
        { method: "GET", path: "/utils/friendbot/:accountId", description: "Fund a testnet account via Friendbot (testnet only)" },
        { method: "GET", path: "/utils/convert?xlm=:xlm", description: "Convert between XLM and stroops" },
        { method: "GET", path: "/utils/validate-account?id=:id", description: "Validate a Stellar public key format (no Horizon call)" },
        { method: "WS", path: "/stream/ledgers", description: "Real-time stream of live Stellar ledger updates" },
        { method: "GET", path: "/cache/stats", description: "Cache hit rate and performance statistics" },
        { method: "GET", path: "/soroban/contract/:id", description: "Soroban contract instance details (executable type, wasm hash)" },
        { method: "GET", path: "/soroban/contract/:id/storage", description: "Soroban contract instance-storage entries" },
        { method: "GET", path: "/soroban/contract/:id/functions", description: "Exported Soroban contract function signatures parsed from the contract ABI" },
        { method: "GET", path: "/soroban/contract/:id/invoke-simulation", description: "Simulate a Soroban contract function invocation to estimate fees and resource usage without submitting to the network" },
        { method: "GET", path: "/soroban/contract/:id/token-info", description: "Token name, symbol and decimals for a Soroban contract via read-only simulation (detects Stellar Asset Contracts)" },
        { method: "POST", path: "/accounts/transaction-counts", description: "Batch transaction count lookup for up to 20 accounts including first and last transaction timestamps" },
        { method: "GET", path: "/liquidity-pools/:id", description: "Live Horizon liquidity pool details" },
        {
          method: "GET",
          path: "/network-status",
          description: "Latest ledger, fees, and protocol info",
        },
        {
          method: "GET",
          path: "/fee-estimate",
          description: "Fee tiers for transaction submission",
        },
        {
          method: "GET",
          path: "/fee-estimate?operations=N",
          description: "Fee estimate for N operations",
        },
        {
          method: "GET",
          path: "/account/:id",
          description: "Account details, balances, signers",
        },
        {
          method: "GET",
          path: "/account/:id/balances",
          description: "XLM and asset balances for an account",
        },
        {
          method: "GET",
          path: "/account/:id/offers",
          description:
            "Open offers for an account (use ?offerId=N for a specific offer)",
        },
        {
          method: "GET",
          path: "/transactions/:id",
          description: "Transaction history for an account",
        },
        {
          method: "GET",
          path: "/transactions/:id/operations",
          description: "Operation history for an account",
        },
        {
          method: "GET",
          path: "/asset/:code/:issuer",
          description: "Asset metadata and statistics",
        },
        {
          method: "GET",
          path: "/asset/:code/:issuer/holders",
          description: "Paginated accounts holding an asset",
        },
        {
          method: "GET",
          path: "/asset/search?code=:code",
          description: "Search assets by code across all issuers",
        },
        {
          method: "GET",
          path: "/utils/friendbot/:accountId",
          description: "Fund a testnet account via Friendbot (testnet only)",
        },
        {
          method: "WS",
          path: "/stream/ledgers",
          description: "Real-time stream of live Stellar ledger updates",
        },
        { method: "GET", path: "/health", description: "Service health check" },
        { method: "GET", path: "/health/live", description: "Liveness probe (always 200)" },
        { method: "GET", path: "/health/ready", description: "Readiness probe (200 when ready)" },
        {
          method: "GET",
          path: "/network-status",
          description: "Latest ledger, fees, and protocol info",
        },
        {
          method: "GET",
          path: "/fee-estimate",
          description: "Fee tiers for transaction submission",
        },
        {
          method: "GET",
          path: "/fee-estimate?operations=N",
          description: "Fee estimate for N operations",
        },
        {
          method: "GET",
          path: "/account/:id",
          description: "Account details, balances, signers",
        },
        {
          method: "GET",
          path: "/account/:id/trustlines",
          description: "Trustlines with TOML asset metadata resolved",
        },
        {
          method: "GET",
          path: "/account/:id/trustline-history",
          description:
            "Trustline lifecycle events (created, removed, limit changes, authorisation), filterable by ?type= and ?asset=",
        },
        {
          method: "GET",
          path: "/account/:id/effects",
          description: "Effects history for an account (normalized, paginated)",
        },

        {
          method: "GET",
          path: "/transaction/:hash/effects",
          description:
            "Ledger effects produced by a transaction hash (normalized)",
        },

        {
          method: "GET",
          path: "/transactions/:id",
          description: "Transaction history for an account",
        },
        {
          method: "GET",
          path: "/transactions/:id/operations",
          description: "Operation history for an account",
        },
        {
          method: "GET",
          path: "/fee-estimate/surge-status",
          description:
            "Identify fee surge periods and get actionable recommendations",
        },

        {
          method: "GET",
          path: "/fee-estimate/trends",
          description:
            "Analyze fee trends across last 50 ledgers with statistical summary",
        },

        {
          method: "GET",
          path: "/account/:id/age",
          description: "Account age and longevity metrics",
        },
        {
          method: "GET",
          path: "/account/:id/balances",
          description: "XLM and asset balances for an account",
        },
        {
          method: "GET",
          path: "/account/:id/sequence",
          description: "Current sequence number for an account",
        },
        {
          method: "GET",
          path: "/account/:id/trades",
          description: "Trade history for an account with pagination",
        },
        {
          method: "GET",
          path: "/account/:id/freeze-status/:assetCode/:assetIssuer",
          description: "Check if an asset is frozen on an account",
        },
        {
          method: "GET",
          path: "/account/:id/can-receive/:assetCode/:assetIssuer",
          description: "Check if an account can receive a specific asset",
        },
        {
          method: "POST",
          path: "/account/:id/multisig-plan",
          description:
            "Plan multisig transactions by calculating signer combinations for each threshold",
        },
        {
          method: "POST",
          path: "/account/:id/authorization-check",
          description:
            "Check public signer weight against the thresholds required by the described operations",
        },
        {
          method: "GET",
          path: "/account/:id/pool-positions",
          description: "Calculate liquidity pool positions and share values",
        },
        {
          method: "GET",
          path: "/account/:id/liquidity-contribution",
          description: "Aggregate liquidity pool contributions by pool and asset",
        },
        {
          method: "GET",
          path: "/account/:id/token-holdings",
          description: "Non-native asset balances with resolved TOML metadata",
        },
        {
          method: "GET",
          path: "/account/:id/pending-effects",
          description: "Submitted operations that have not yet produced confirmed effects",
        },
        {
          method: "GET",
          path: "/account/:id/historical-balances",
          description: "Balance snapshots over time reconstructed from payment and trade history",
        },
        {
          method: "GET",
          path: "/account/:id/transactions/search",
          description: "Search account transactions by memo content",
        },
        {
          method: "GET",
          path: "/account/:id/volume",
          description: "Total transaction volume by asset over a time period",
        },
        {
          method: "GET",
          path: "/claimable-balances/:id/evaluate/:accountId",
          description:
            "Evaluate claimability of a balance for a specific account",
        },

        {
          method: "GET",
          path: "/asset/:code/:issuer",
          description: "Asset metadata and statistics",
        },
        {
          method: "GET",
          path: "/asset/:code/:issuer/holders",
          description: "Paginated accounts holding an asset",
        },
        {
          method: "GET",
          path: "/asset/:code/:issuer/verify",
          description:
            "Verify asset issuer via account flags, home_domain, and stellar.toml",
        },
        {
          method: "GET",
          path: "/asset/search?code=:code",
          description: "Search assets by code across all issuers",
        },

        {
          method: "GET",
          path: "/dex/arbitrage/:code/:issuer",
          description: "Find profitable circular arbitrage paths for an asset",
        },
        {
          method: "GET",
          path: "/dex/spread/:sellAsset/:buyAsset",
          description: "Calculate bid-ask spread for a DEX trading pair",
        },
        {
          method: "GET",
          path: "/dex/imbalance/:sellAsset/:buyAsset",
          description: "Detect buy/sell pressure imbalance on a trading pair",
        },
        {
          method: "GET",
          path: "/account/:id/counterparties",
          description: "Analyze frequent payment counterparties for an account",
        },
        {
          method: "GET",
          path: "/network/validators",
          description: "Normalised network validator / ledger info",
        },
        {
          method: "GET",
          path: "/network/fee-percentiles",
          description: "Fee percentile distribution (p10ΓÇôp99) with accepted fee range and ledger sequence",
        },
        {
          method: "GET",
          path: "/network/ledger-timing",
          description: "Analyze network ledger close time consistency",
        },
        {
          method: "GET",
          path: "/network/ledgers/:sequence/transactions",
          description: "Transactions included in a closed ledger (?includeFailed=true adds failed ones)",
        },
        {
          method: "GET",
          path: "/network/validators",
          description: "Current validator list grouped by organisation",
        },
        {
          method: "GET",
          path: "/network/soroban-stats",
          description:
            "Share of the last 24h of operations that are Soroban-related, invocation count, and Soroban fee revenue (cached; ?fresh=true bypasses cache)",
        },
        {
          method: "GET",
          path: "/liquidity-pools/:id/trades",
          description: "Trade history for a liquidity pool",
        },
        {
          method: "GET",
          path: "/liquidity-pools/:id/profitability",
          description: "Estimate annualized fee income for a liquidity pool",
        },

        {
          method: "GET",
          path: "/dex/price/:sellAsset/:buyAsset",
          description:
            "Calculate effective exchange rate via best DEX payment path",
        },
        {
          method: "GET",
          path: "/dex/top-markets",
          description:
            "Top DEX trading pairs by volume with spread (optional ?limit=, default 10, max 50)",
        },
        {
          method: "GET",
          path: "/dex/volume-leaders",
          description:
            "Top assets by 24h DEX volume against XLM (optional ?limit=, default 10, max 50)",
        },
        {
          method: "GET",
          path: "/account/:id/payment-counterparty-risk",
          description:
            "Risk assessment of an account's top payment counterparties (optional ?limit=, default 10, max 20)",
        },
        {
          method: "GET",
          path: "/account/:id/offers-summary",
          description:
            "Open offer count, amount locked in sell offers and committed in buy offers per asset, and oldest offer age (cached; ?fresh=true bypasses cache)",
        },
        {
          method: "GET",
          path: "/liquidity-pools/:id/reserve-ratio",
          description:
            "Get reserve ratio and drift from equal for a liquidity pool",
        },

        {
          method: "GET",
          path: "/utils/friendbot/:accountId",
          description: "Fund a testnet account via Friendbot (testnet only)",
        },
        {
          method: "GET",
          path: "/utils/convert?xlm=:xlm",
          description: "Convert between XLM and stroops",
        },
        {
          method: "GET",
          path: "/utils/validate-account?id=:id",
          description: "Validate a Stellar public key format (no Horizon call)",
        },
        {
          method: "GET",
          path: "/utils/validate-hash?hash=:hash",
          description:
            "Validate a Stellar transaction hash format (no Horizon call)",
        },
        {
          method: "GET",
          path: "/utils/network-passphrase",
          description:
            "Get the Stellar network passphrase for the configured network",
        },
        {
          method: "WS",
          path: "/stream/ledgers",
          description: "Real-time stream of live Stellar ledger updates",
        },
        {
          method: "GET",
          path: "/cache/stats",
          description: "Cache hit rate and performance statistics",
        },
      ],
      docs: "https://github.com/stellarkit-lab-devtools/stellarkit-api#readme",
    },
  });
});

// ΓöÇΓöÇ 404 ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: {
      type: "NotFound",
      message: `Route ${req.method} ${req.path} not found. Visit / for available endpoints.`,
    },
  });
});

// ΓöÇΓöÇ Global Error Handler ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
app.use(errorHandler);

// ΓöÇΓöÇ Disabled Routes: warn on unmatched patterns ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
// After all routes are mounted, check whether any DISABLED_ROUTES patterns
// match no registered route.  We collect mount points from the Express router
// stack (the `path` property on each layer).
if (disabledRoutesEnv) {
  const registeredPaths = [];
  if (app._router && app._router.stack) {
    for (const layer of app._router.stack) {
      if (typeof layer.path === "string" && layer.path) {
        registeredPaths.push(layer.path);
      } else if (layer.route && layer.route.path) {
        registeredPaths.push(layer.route.path);
      }
    }
  }
  const patterns = disabledRoutesEnv.split(",").map((s) => s.trim()).filter(Boolean);
  for (const pattern of patterns) {
    let matches = false;
    if (/^[A-Z]+\s+\//.test(pattern)) {
      const pathPart = pattern.split(/\s+/).slice(1).join(" ");
      matches = registeredPaths.some((p) => p === pathPart || p.startsWith(pathPart.replace(/\/$/, "") + "/") || pathPart.startsWith(p.replace(/\/$/, "") + "/"));
    } else if (pattern.endsWith("/*")) {
      const prefix = pattern.slice(0, -1);
      matches = registeredPaths.some((p) => p === prefix.slice(0, -1) || p.startsWith(prefix));
    } else {
      matches = registeredPaths.some((p) => p === pattern || p.startsWith(pattern + "/") || pattern.startsWith(p + "/"));
    }
    if (!matches) {
      logger.warn(`DISABLED_ROUTES: pattern "${pattern}" matches no registered routes`);
    }
  }
}

// ΓöÇΓöÇ Start ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
function startServer({
  appInstance = app,
  port = PORT,
  logger = console,
  setupWebSocketHook = setupWebSocket,
} = {}) {
  if (cluster.isWorker) {
    logger.log(`[workerId=${cluster.worker.id}] Worker starting`);
  }
  const httpServer = appInstance.listen(port, () => {
    const pkg = require("../package.json");
    const rawCommit = process.env.GIT_SHA || null;
    const commit = rawCommit ? rawCommit.slice(0, 7) : null;
    const builtAt = process.env.BUILD_TIME || null;

    logger.log(`\n≡ƒÜÇ StellarKit API running on port ${port}`);
    logger.log(`≡ƒîÉ Network : ${process.env.STELLAR_NETWORK || "testnet"}`);
    logger.log(`≡ƒôª Version : ${pkg.version}${commit ? ` (${commit})` : ""}`);
    if (builtAt) logger.log(`≡ƒòÉ Built   : ${builtAt}`);
    logger.log(`≡ƒôû Docs    : http://localhost:${port}/\n`);

    warmStartupCaches({ logger }).catch((err) => {
      logger.error(`[CACHE WARM] startup warmup failed: ${err.message}`);
    });

    // Start the background readiness probe so /health/ready reflects
    // Horizon connectivity without per-request upstream calls.
    readinessProbe.start(() => server);
  });

  setupWebSocketHook(httpServer);
  contractEventPoller.start();
  return httpServer;
}

if (require.main === module) {
  const { startCluster } = require("./services/clusterManager");
  if (!startCluster()) startServer();
}

module.exports = app;
module.exports.startServer = startServer;
