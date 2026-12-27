const EventEmitter = require("events");
const { getWorkerCount, startCluster } = require("../../src/services/clusterManager");

function createCluster() {
  const cluster = new EventEmitter();
  cluster.isPrimary = true;
  cluster.workers = [];
  cluster.fork = jest.fn(() => {
    const worker = {
      id: cluster.workers.length + 1,
      process: { kill: jest.fn() },
    };
    cluster.workers.push(worker);
    return worker;
  });
  return cluster;
}

function createHarness(options = {}) {
  const cluster = createCluster();
  const processObject = new EventEmitter();
  const logger = {
    info: jest.fn(),
    warn: jest.fn(),
    fatal: jest.fn(),
  };
  const timers = [];
  const exit = jest.fn();
  const setTimeoutFn = jest.fn((callback, delayMs) => {
    const timer = { callback, delayMs };
    timers.push(timer);
    return timer;
  });
  const clearTimeoutFn = jest.fn();
  const started = startCluster({
    cluster,
    processObject,
    logger,
    exit,
    setTimeoutFn,
    clearTimeoutFn,
    now: () => 1000,
    ...options,
  });
  return { cluster, processObject, logger, timers, exit, clearTimeoutFn, started };
}

describe("clusterManager", () => {
  it("uses one worker by default without starting cluster mode", () => {
    const harness = createHarness();

    expect(harness.started).toBe(false);
    expect(harness.cluster.fork).not.toHaveBeenCalled();
    expect(harness.cluster.listenerCount("exit")).toBe(0);
    expect(harness.processObject.listenerCount("SIGTERM")).toBe(0);
  });

  it("forks the requested workers and caps auto sizing", () => {
    expect(getWorkerCount({ CLUSTER_WORKERS: "auto", CLUSTER_MAX_WORKERS: "3" }, 12)).toBe(3);
    expect(getWorkerCount({ CLUSTER_WORKERS: "auto" }, 4)).toBe(4);

    const harness = createHarness({
      env: { CLUSTER_WORKERS: "3", CLUSTER_MAX_WORKERS: "2" },
    });

    expect(harness.started).toBe(true);
    expect(harness.cluster.fork).toHaveBeenCalledTimes(2);
    expect(harness.logger.info).toHaveBeenCalledWith(
      { workerId: 1 },
      "Cluster worker started",
    );
  });

  it("restarts workers with exponentially increasing backoff", () => {
    const harness = createHarness({ env: { CLUSTER_WORKERS: "2" } });
    const firstWorker = harness.cluster.workers[0];

    harness.cluster.emit("exit", firstWorker, 1, null);
    expect(harness.timers[0].delayMs).toBe(1000);
    harness.timers[0].callback();

    harness.cluster.emit("exit", harness.cluster.workers[1], 1, null);
    expect(harness.timers[1].delayMs).toBe(2000);
    harness.timers[1].callback();
    expect(harness.cluster.fork).toHaveBeenCalledTimes(4);

    let worker = harness.cluster.workers[harness.cluster.workers.length - 1];
    for (let attempt = 3; attempt <= 7; attempt += 1) {
      harness.cluster.emit("exit", worker, 1, null);
      expect(harness.timers[attempt - 1].delayMs).toBe(
        attempt >= 6 ? 30000 : 1000 * (2 ** (attempt - 1)),
      );
      harness.timers[attempt - 1].callback();
      worker = harness.cluster.workers[harness.cluster.workers.length - 1];
    }
  });

  it("stops restarting and exits non-zero after more than ten crashes in a minute", () => {
    const harness = createHarness({ env: { CLUSTER_WORKERS: "2" } });
    let worker = harness.cluster.workers[0];

    for (let crash = 0; crash < 11; crash += 1) {
      harness.cluster.emit("exit", worker, 1, null);
      if (crash < 10) {
        harness.timers[harness.timers.length - 1].callback();
        worker = harness.cluster.workers[harness.cluster.workers.length - 1];
      }
    }

    harness.cluster.emit("exit", harness.cluster.workers[1], 1, null);
    expect(harness.exit).toHaveBeenCalledWith(1);
    expect(harness.logger.fatal).toHaveBeenCalledWith(
      expect.objectContaining({ crashesInLastMinute: 11 }),
      expect.stringContaining("crash loop"),
    );
    expect(harness.cluster.fork).toHaveBeenCalledTimes(12);
  });

  it("forwards shutdown signals and force-kills workers after the timeout", () => {
    const harness = createHarness({
      env: { CLUSTER_WORKERS: "2", SHUTDOWN_TIMEOUT_MS: "500" },
    });

    harness.processObject.emit("SIGTERM");

    for (const worker of harness.cluster.workers) {
      expect(worker.process.kill).toHaveBeenCalledWith("SIGTERM");
    }
    expect(harness.timers[0].delayMs).toBe(500);
    harness.timers[0].callback();

    for (const worker of harness.cluster.workers) {
      expect(worker.process.kill).toHaveBeenCalledWith("SIGKILL");
    }
    expect(harness.exit).toHaveBeenCalledWith(1);
  });

  it("exits cleanly after all workers stop on SIGINT", () => {
    const harness = createHarness({ env: { CLUSTER_WORKERS: "2" } });

    harness.processObject.emit("SIGINT");
    harness.cluster.emit("exit", harness.cluster.workers[0], 0, "SIGINT");
    expect(harness.exit).not.toHaveBeenCalled();
    harness.cluster.emit("exit", harness.cluster.workers[1], 0, "SIGINT");

    expect(harness.exit).toHaveBeenCalledWith(130);
    expect(harness.clearTimeoutFn).toHaveBeenCalledTimes(1);
  });
});
