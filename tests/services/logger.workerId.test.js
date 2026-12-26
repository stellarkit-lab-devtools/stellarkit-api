describe("worker log context", () => {
  it("adds the actual cluster worker ID to structured log entries", () => {
    const rawLogger = {
      trace: jest.fn(),
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      fatal: jest.fn(),
    };
    const pinoMock = jest.fn(() => rawLogger);
    pinoMock.transport = jest.fn(() => ({}));

    jest.doMock("cluster", () => ({ isWorker: true, worker: { id: 23 } }));
    jest.doMock("pino", () => pinoMock);

    jest.isolateModules(() => {
      const logger = require("../../src/utils/logger");
      logger.info({ workerId: 99, event: "started" }, "worker started");
    });

    expect(rawLogger.info).toHaveBeenCalledWith(
      { workerId: 23, event: "started" },
      "worker started",
    );
  });
});
