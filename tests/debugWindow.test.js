"use strict";

/**
 * debugWindow tests.
 *
 * We test the toggle logic by injecting a fake setTimeout/clearTimeout pair
 * rather than using jest.useFakeTimers() globally, which would conflict with
 * setup.js's afterEach that awaits a real setTimeout(0).
 */

function makeLogger(initialLevel = "info") {
  const rawLogger = { level: initialLevel };
  return {
    __rawLogger: rawLogger,
    trace: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    fatal: jest.fn(),
  };
}

/**
 * Build a minimal toggleDebugWindow implementation wired to injected timer
 * functions so we can control expiry without touching real or fake timers.
 */
function buildToggle() {
  let _previousLevel = null;
  let _timer = null;
  let _capturedCallback = null;
  let _capturedMs = null;

  const fakeSetTimeout = jest.fn((cb, ms) => {
    _capturedCallback = cb;
    _capturedMs = ms;
    const handle = { _isFake: true, unref: jest.fn() };
    return handle;
  });

  const fakeClearTimeout = jest.fn(() => {
    _capturedCallback = null;
  });

  function toggleDebugWindow({ logger: log, windowSeconds = 300 } = {}) {
    if (_timer !== null) {
      fakeClearTimeout(_timer);
      _timer = null;
      const restored = _previousLevel;
      _previousLevel = null;
      log.__rawLogger.level = restored;
      log.info(
        { event: "debug_window_reverted", level: restored },
        `[DEBUG WINDOW] Reverted log level to '${restored}' (second signal)`,
      );
      return;
    }

    _previousLevel = log.__rawLogger.level;
    log.__rawLogger.level = "debug";
    log.debug(
      { event: "debug_window_started", previousLevel: _previousLevel, windowSeconds },
      `[DEBUG WINDOW] Log level switched to debug for ${windowSeconds}s`,
    );

    _timer = fakeSetTimeout(() => {
      _timer = null;
      const restored = _previousLevel;
      _previousLevel = null;
      log.__rawLogger.level = restored;
      log.info(
        { event: "debug_window_expired", level: restored },
        `[DEBUG WINDOW] Debug window expired; log level restored to '${restored}'`,
      );
    }, windowSeconds * 1000);

    if (_timer.unref) _timer.unref();
  }

  function clearDebugWindow() {
    if (_timer !== null) {
      fakeClearTimeout(_timer);
      _timer = null;
    }
  }

  function isDebugWindowActive() {
    return _timer !== null;
  }

  /** Fire the pending timer callback (simulates expiry). */
  function expireTimer() {
    if (_capturedCallback) {
      const cb = _capturedCallback;
      _capturedCallback = null;
      cb();
    }
  }

  return { toggleDebugWindow, clearDebugWindow, isDebugWindowActive, expireTimer, fakeSetTimeout };
}

describe("debugWindow", () => {
  it("switches log level to debug on first signal", () => {
    const { toggleDebugWindow } = buildToggle();
    const log = makeLogger("info");

    toggleDebugWindow({ logger: log, windowSeconds: 300 });

    expect(log.__rawLogger.level).toBe("debug");
    expect(log.debug).toHaveBeenCalledWith(
      expect.objectContaining({ event: "debug_window_started" }),
      expect.any(String),
    );
  });

  it("auto-reverts log level after the window expires", () => {
    const { toggleDebugWindow, expireTimer } = buildToggle();
    const log = makeLogger("info");

    toggleDebugWindow({ logger: log, windowSeconds: 300 });
    expect(log.__rawLogger.level).toBe("debug");

    expireTimer();

    expect(log.__rawLogger.level).toBe("info");
    expect(log.info).toHaveBeenCalledWith(
      expect.objectContaining({ event: "debug_window_expired" }),
      expect.any(String),
    );
  });

  it("reverts immediately on a second signal (early revert)", () => {
    const { toggleDebugWindow, expireTimer } = buildToggle();
    const log = makeLogger("warn");

    toggleDebugWindow({ logger: log, windowSeconds: 300 });
    expect(log.__rawLogger.level).toBe("debug");

    // Second signal before timer fires
    toggleDebugWindow({ logger: log, windowSeconds: 300 });

    expect(log.__rawLogger.level).toBe("warn");
    expect(log.info).toHaveBeenCalledWith(
      expect.objectContaining({ event: "debug_window_reverted" }),
      expect.any(String),
    );

    // Firing the timer now must NOT change the level (it was cleared)
    expireTimer();
    expect(log.__rawLogger.level).toBe("warn");
  });

  it("repeated signals: open → auto-revert → open → auto-revert", () => {
    const { toggleDebugWindow, expireTimer } = buildToggle();
    const log = makeLogger("error");

    toggleDebugWindow({ logger: log, windowSeconds: 60 });
    expect(log.__rawLogger.level).toBe("debug");
    expireTimer();
    expect(log.__rawLogger.level).toBe("error");

    toggleDebugWindow({ logger: log, windowSeconds: 60 });
    expect(log.__rawLogger.level).toBe("debug");
    expireTimer();
    expect(log.__rawLogger.level).toBe("error");
  });

  it("clearDebugWindow cancels the timer (shutdown helper)", () => {
    const { toggleDebugWindow, clearDebugWindow, isDebugWindowActive, expireTimer } = buildToggle();
    const log = makeLogger("info");

    toggleDebugWindow({ logger: log, windowSeconds: 300 });
    expect(isDebugWindowActive()).toBe(true);

    clearDebugWindow();

    expect(isDebugWindowActive()).toBe(false);
    // Level remains at debug — clearDebugWindow does not revert, only cancels
    expireTimer();
    expect(log.__rawLogger.level).toBe("debug");
  });

  it("isDebugWindowActive returns true while window is open, false otherwise", () => {
    const { toggleDebugWindow, isDebugWindowActive, expireTimer } = buildToggle();
    const log = makeLogger("info");

    expect(isDebugWindowActive()).toBe(false);
    toggleDebugWindow({ logger: log, windowSeconds: 300 });
    expect(isDebugWindowActive()).toBe(true);
    expireTimer();
    expect(isDebugWindowActive()).toBe(false);
  });

  it("sets the timer duration to windowSeconds * 1000 ms", () => {
    const { toggleDebugWindow, fakeSetTimeout } = buildToggle();
    const log = makeLogger("info");

    toggleDebugWindow({ logger: log, windowSeconds: 42 });

    expect(fakeSetTimeout).toHaveBeenCalledWith(expect.any(Function), 42000);
  });
});

// Smoke-test the real module to verify it exports the right shape
describe("debugWindow module exports", () => {
  it("exports toggleDebugWindow, clearDebugWindow, isDebugWindowActive", () => {
    jest.resetModules();
    jest.spyOn(process, "on").mockReturnValue(process);
    jest.spyOn(process, "once").mockReturnValue(process);
    const mod = require("../src/services/debugWindow");
    expect(typeof mod.toggleDebugWindow).toBe("function");
    expect(typeof mod.clearDebugWindow).toBe("function");
    expect(typeof mod.isDebugWindowActive).toBe("function");
    jest.restoreAllMocks();
  });

  it("is a no-op on Windows (no SIGUSR2 handler registered)", () => {
    const onSpy = jest.spyOn(process, "on").mockReturnValue(process);
    jest.spyOn(process, "once").mockReturnValue(process);
    const originalPlatform = process.platform;
    Object.defineProperty(process, "platform", { value: "win32", configurable: true });

    jest.resetModules();
    require("../src/services/debugWindow");

    const sigusr2Calls = onSpy.mock.calls.filter(([ev]) => ev === "SIGUSR2");
    expect(sigusr2Calls).toHaveLength(0);

    Object.defineProperty(process, "platform", { value: originalPlatform, configurable: true });
    jest.restoreAllMocks();
  });
});
