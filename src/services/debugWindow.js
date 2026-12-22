/**
 * debugWindow.js — SIGUSR2 live log-level toggle.
 *
 * Sending SIGUSR2 to the process switches the log level to 'debug' for
 * LOG_DEBUG_WINDOW_SECONDS (default 300), then auto-reverts. A second SIGUSR2
 * before the timer expires cancels the window and restores the previous level
 * immediately.
 *
 * Platform note: SIGUSR2 is not available on Windows. On platforms where the
 * signal is unavailable this module is a documented no-op — the exported
 * functions still work correctly and may be called programmatically, but no
 * signal handler is registered.
 *
 * There is no HTTP surface for this feature.
 */

const logger = require("../utils/logger");

const DEFAULT_WINDOW_SECONDS =
  parseInt(process.env.LOG_DEBUG_WINDOW_SECONDS, 10) || 300;

let _previousLevel = null; // saved level while the window is open
let _timer = null;         // active setTimeout handle, or null

/**
 * Toggle the debug window.
 *
 * - Window closed → save current level, switch to debug, start timer.
 * - Window open   → cancel timer, revert immediately.
 *
 * @param {object} [opts]
 * @param {object} [opts.logger]        - Pino-compatible logger (default: app logger).
 * @param {number} [opts.windowSeconds] - Window duration in seconds.
 */
function toggleDebugWindow({
  logger: log = logger,
  windowSeconds = DEFAULT_WINDOW_SECONDS,
} = {}) {
  if (_timer !== null) {
    // Window is active — cancel and revert immediately.
    clearTimeout(_timer);
    _timer = null;
    const restored = _previousLevel;
    _previousLevel = null;
    log.__rawLogger.level = restored;
    log.info(
      { event: "debug_window_reverted", level: restored },
      `[DEBUG WINDOW] Reverted log level to '${restored}' (second SIGUSR2)`
    );
    return;
  }

  // Open a new window.
  _previousLevel = log.__rawLogger.level;
  log.__rawLogger.level = "debug";
  log.debug(
    { event: "debug_window_started", previousLevel: _previousLevel, windowSeconds },
    `[DEBUG WINDOW] Log level switched to debug for ${windowSeconds}s (previous: ${_previousLevel})`
  );

  _timer = setTimeout(() => {
    _timer = null;
    const restored = _previousLevel;
    _previousLevel = null;
    log.__rawLogger.level = restored;
    log.info(
      { event: "debug_window_expired", level: restored },
      `[DEBUG WINDOW] Debug window expired; log level restored to '${restored}'`
    );
  }, windowSeconds * 1000);

  // Don't prevent the process from exiting while the timer is pending.
  if (_timer && typeof _timer.unref === "function") _timer.unref();
}

/**
 * Cancel any active window timer without changing the log level.
 * Called during graceful shutdown to prevent a late-firing revert.
 */
function clearDebugWindow() {
  if (_timer !== null) {
    clearTimeout(_timer);
    _timer = null;
  }
}

/** Returns true when a debug window is currently active. */
function isDebugWindowActive() {
  return _timer !== null;
}

// Register the SIGUSR2 handler only on platforms that support it.
// Windows does not expose SIGUSR2 — this block is intentionally skipped there.
if (process.platform !== "win32") {
  process.on("SIGUSR2", () => toggleDebugWindow());
}

// Clear the timer on graceful shutdown so it cannot fire after the server stops.
process.once("SIGTERM", clearDebugWindow);
process.once("SIGINT", clearDebugWindow);
process.once("exit", clearDebugWindow);

module.exports = { toggleDebugWindow, clearDebugWindow, isDebugWindowActive };
