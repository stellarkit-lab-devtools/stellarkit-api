const DEFAULT_MAX_WORKERS = 8;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10000;
const MAX_RESTART_DELAY_MS = 30000;
const CRASH_WINDOW_MS = 60000;
const MAX_CRASHES_IN_WINDOW = 10;

function parsePositiveInteger(value, name, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

function getWorkerCount(env = process.env, cpuCount = require("os").cpus().length) {
  const maxWorkers = parsePositiveInteger(
    env.CLUSTER_MAX_WORKERS,
    "CLUSTER_MAX_WORKERS",
    DEFAULT_MAX_WORKERS,
  );
  const configuredWorkers = env.CLUSTER_WORKERS || "1";
  const requestedWorkers =
    configuredWorkers.toLowerCase() === "auto"
      ? cpuCount
      : parsePositiveInteger(configuredWorkers, "CLUSTER_WORKERS", 1);
  return Math.min(requestedWorkers, maxWorkers);
}

function startCluster({
  cluster = require("cluster"),
  env = process.env,
  cpuCount = require("os").cpus().length,
  processObject = process,
  logger = require("../utils/logger"),
  exit = process.exit,
  now = Date.now,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  if (!cluster.isPrimary) return false;

  const workerCount = getWorkerCount(env, cpuCount);
  if (workerCount <= 1) return false;

  const shutdownTimeoutMs = parsePositiveInteger(
    env.SHUTDOWN_TIMEOUT_MS,
    "SHUTDOWN_TIMEOUT_MS",
    DEFAULT_SHUTDOWN_TIMEOUT_MS,
  );
  const workers = new Set();
  const crashes = [];
  let restartAttempt = 0;
  let shuttingDown = false;
  let hasExited = false;
  let shutdownTimer;
  let shutdownExitCode = 0;

  function sendSignal(worker, signal) {
    try {
      worker.process.kill(signal);
    } catch (error) {
      logger.warn({ workerId: worker.id, signal, err: error }, "Failed to signal cluster worker");
    }
  }

  function exitAfterShutdown(code) {
    if (workers.size !== 0 || hasExited) return;
    hasExited = true;
    if (shutdownTimer) clearTimeoutFn(shutdownTimer);
    exit(code);
  }

  function forceKillWorkers() {
    for (const worker of workers) {
      logger.warn({ workerId: worker.id, signal: "SIGKILL" }, "Force-killing worker after shutdown timeout");
      sendSignal(worker, "SIGKILL");
    }
    if (!hasExited) {
      hasExited = true;
      exit(1);
    }
  }

  logger.warn(
    { workerId: "primary", workerCount },
    "In-memory cache and rate-limit state is per worker unless shared stores are configured",
  );

  function forkWorker() {
    if (shuttingDown) return;
    const worker = cluster.fork();
    workers.add(worker);
    logger.info({ workerId: worker.id }, "Cluster worker started");
  }

  cluster.on("exit", (worker, code, signal) => {
    workers.delete(worker);
    if (shuttingDown) {
      exitAfterShutdown(shutdownExitCode);
      return;
    }

    const timestamp = now();
    crashes.push(timestamp);
    while (crashes.length && crashes[0] < timestamp - CRASH_WINDOW_MS) {
      crashes.shift();
    }

    if (crashes.length > MAX_CRASHES_IN_WINDOW) {
      logger.fatal(
        { workerId: worker.id, crashesInLastMinute: crashes.length, code, signal },
        "Cluster crash loop detected; stopping worker restarts",
      );
      shuttingDown = true;
      shutdownExitCode = 1;
      for (const remainingWorker of workers) {
        sendSignal(remainingWorker, "SIGTERM");
      }
      shutdownTimer = setTimeoutFn(forceKillWorkers, shutdownTimeoutMs);
      exitAfterShutdown(shutdownExitCode);
      return;
    }

    restartAttempt += 1;
    const delayMs = Math.min(1000 * (2 ** (restartAttempt - 1)), MAX_RESTART_DELAY_MS);
    logger.warn(
      { workerId: worker.id, code, signal, restartInMs: delayMs },
      "Cluster worker exited; scheduling restart",
    );
    setTimeoutFn(forkWorker, delayMs);
  });

  function handleSignal(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    shutdownExitCode = signal === "SIGINT" ? 130 : 0;
    logger.info({ workerId: "primary", signal }, "Forwarding shutdown signal to workers");
    for (const worker of workers) {
      sendSignal(worker, signal);
    }

    shutdownTimer = setTimeoutFn(forceKillWorkers, shutdownTimeoutMs);
    exitAfterShutdown(shutdownExitCode);
  }

  processObject.on("SIGTERM", () => handleSignal("SIGTERM"));
  processObject.on("SIGINT", () => handleSignal("SIGINT"));

  for (let index = 0; index < workerCount; index += 1) {
    forkWorker();
  }
  return true;
}

module.exports = {
  DEFAULT_MAX_WORKERS,
  DEFAULT_SHUTDOWN_TIMEOUT_MS,
  MAX_RESTART_DELAY_MS,
  getWorkerCount,
  startCluster,
};
