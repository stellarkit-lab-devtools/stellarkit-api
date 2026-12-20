/**
 * Tests for the SDK polling helper `client.watch(fetchFn, options)` and the
 * standalone `watch` export from sdk/watch.ts.
 *
 * Acceptance criteria covered with fake timers:
 *   - immediate first call (default), delayed first poll with immediate:false
 *   - change detection: onChange(next, previous) fires only when the value
 *     differs; deep equality by default; custom equals is honoured
 *   - polls never overlap: the next poll is scheduled only after the
 *     previous one settles
 *   - errors call onError and back off exponentially up to maxIntervalMs,
 *     resetting after a success
 *   - stop() and signal abort cancel cleanly with no leaked timers
 *   - jitter is bounded at ±10%
 */

"use strict";

const fs = require("fs");
const path = require("path");
const ts = require("typescript");

// Transpile the TypeScript SDK sources directly (same loader pattern as
// tests/sdk.fetch.test.js) so Jest can exercise the real implementation.
function loadTypeScript(filePath) {
  const filename = path.resolve(__dirname, filePath);
  const cached = loadTypeScript.cache.get(filename);
  if (cached) return cached.exports;

  const loadedModule = { exports: {} };
  loadTypeScript.cache.set(filename, loadedModule);
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const localRequire = (request) => {
    if (request.startsWith(".")) {
      const target = path.resolve(path.dirname(filename), request);
      if (fs.existsSync(`${target}.ts`)) return loadTypeScript(`${target}.ts`);
    }
    return require(request);
  };
  new Function("require", "module", "exports", compiled)(
    localRequire,
    loadedModule,
    loadedModule.exports,
  );
  return loadedModule.exports;
}
loadTypeScript.cache = new Map();

const { watch, deepEquals } = loadTypeScript("../sdk/watch.ts");
const { StellarKit } = loadTypeScript("../sdk/stellarkit-client.ts");

const flushMicrotasks = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe("deepEquals (default change predicate)", () => {
  it("matches structurally equal objects and arrays", () => {
    expect(deepEquals({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBe(true);
    expect(deepEquals({ a: { b: 2 } }, { a: { b: 3 } })).toBe(false);
    expect(deepEquals([1, 2], [2, 1])).toBe(false);
    expect(deepEquals(null, undefined)).toBe(false);
    expect(deepEquals("x", "x")).toBe(true);
  });
});

describe("client.watch polling helper", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("returns a handle with stop() and delegates to the standalone helper", async () => {
    const fetchFn = jest.fn(async () => 42);
    const client = new StellarKit({
      baseUrl: "http://localhost:3000",
      fetch: jest.fn(),
    });

    const handle = client.watch(fetchFn, { intervalMs: 1000 });

    expect(typeof handle.stop).toBe("function");
    await flushMicrotasks();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    handle.stop();
    expect(jest.getTimerCount()).toBe(0);
  });

  it("calls fetchFn immediately by default and only fires onChange when the value differs", async () => {
    const fetchFn = jest.fn(async () => ({ fee: 100 }));
    const onChange = jest.fn();

    const handle = watch(fetchFn, { intervalMs: 1000, onChange });
    await flushMicrotasks();

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ fee: 100 }, undefined);

    // Same deep-equal value → no further onChange.
    await jest.advanceTimersByTimeAsync(1100);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledTimes(1);

    // A genuinely different value → onChange(next, previous).
    fetchFn.mockImplementation(async () => ({ fee: 200 }));
    await jest.advanceTimersByTimeAsync(1100);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith({ fee: 200 }, { fee: 100 });

    handle.stop();
  });

  it("delays the first poll by one interval when immediate is false", async () => {
    const fetchFn = jest.fn(async () => 1);
    const handle = watch(fetchFn, { intervalMs: 1000, immediate: false });

    await flushMicrotasks();
    expect(fetchFn).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1100);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    handle.stop();
  });

  it("honours a custom equals predicate", async () => {
    const fetchFn = jest.fn(async () => 1);
    const onChange = jest.fn();
    const handle = watch(fetchFn, {
      intervalMs: 1000,
      equals: () => false,
      onChange,
    });

    await flushMicrotasks();
    await jest.advanceTimersByTimeAsync(1100);
    await jest.advanceTimersByTimeAsync(1100);

    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(onChange).toHaveBeenCalledTimes(3);

    handle.stop();
  });

  it("never overlaps polls: a slow poll delays the next one", async () => {
    let releaseFirst;
    const first = new Promise((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    const fetchFn = jest.fn(() => {
      calls += 1;
      return calls === 1 ? first : Promise.resolve(2);
    });

    const handle = watch(fetchFn, { intervalMs: 1000 });

    // First (immediate) poll is still outstanding.
    expect(calls).toBe(1);
    await jest.advanceTimersByTimeAsync(10000);
    expect(calls).toBe(1);

    // Completing the first poll schedules — but does not start — the next.
    releaseFirst(1);
    await flushMicrotasks();
    expect(calls).toBe(1);

    await jest.advanceTimersByTimeAsync(1100);
    expect(calls).toBe(2);

    handle.stop();
  });

  it("backs off exponentially on errors up to maxIntervalMs and resets after a success", async () => {
    // Record every scheduled delay while still delegating to the active
    // (fake) timer implementation, so advancement keeps working.
    const delays = [];
    const activeSetTimeout = global.setTimeout;
    jest.spyOn(global, "setTimeout").mockImplementation((fn, ms, ...rest) => {
      delays.push(ms);
      return activeSetTimeout(fn, ms, ...rest);
    });

    let attempts = 0;
    const fetchFn = jest.fn(async () => {
      attempts += 1;
      if (attempts <= 3) throw new Error("upstream unavailable");
      return { ok: true };
    });
    const onError = jest.fn();

    const handle = watch(fetchFn, {
      intervalMs: 1000,
      maxIntervalMs: 4000,
      onError,
    });

    await flushMicrotasks(); // first (immediate) failure → ~2000ms delay
    expect(onError).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(2200); // second failure → capped ~4000ms
    expect(onError).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(4400); // third failure → capped ~4000ms
    expect(onError).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(4400); // fourth poll succeeds → ~1000ms
    expect(onError).toHaveBeenCalledTimes(3);
    // At least four polls ran (three failures + one success); the final
    // advance may also fire the reset-interval poll, which is fine.
    expect(fetchFn.mock.calls.length).toBeGreaterThanOrEqual(4);

    expect(delays.length).toBeGreaterThanOrEqual(4);
    const [d1, d2, d3, d4] = delays;
    expect(d1).toBeGreaterThanOrEqual(1800);
    expect(d1).toBeLessThanOrEqual(2200);
    expect(d2).toBeGreaterThanOrEqual(3600);
    expect(d2).toBeLessThanOrEqual(4400);
    expect(d3).toBeGreaterThanOrEqual(3600);
    expect(d3).toBeLessThanOrEqual(4400);
    expect(d4).toBeGreaterThanOrEqual(900);
    expect(d4).toBeLessThanOrEqual(1100);

    handle.stop();
    expect(jest.getTimerCount()).toBe(0);
  });

  it("stop() cancels cleanly with no leaked timers", async () => {
    const fetchFn = jest.fn(async () => 1);
    const handle = watch(fetchFn, { intervalMs: 1000 });

    await flushMicrotasks();
    expect(jest.getTimerCount()).toBe(1);

    handle.stop();
    expect(jest.getTimerCount()).toBe(0);

    await jest.advanceTimersByTimeAsync(100000);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("an aborted signal stops the watcher without leaked timers", async () => {
    const listeners = [];
    const signal = {
      aborted: false,
      addEventListener: (_type, listener) => listeners.push(listener),
      removeEventListener: (_type, listener) => {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
      },
    };
    const fetchFn = jest.fn(async () => 1);

    const handle = watch(fetchFn, { intervalMs: 1000, signal });

    await flushMicrotasks();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(1);

    listeners[0](); // abort event
    expect(signal.aborted).toBe(false); // our minimal signal only notifies
    expect(jest.getTimerCount()).toBe(0);
    expect(listeners).toHaveLength(0); // listener detached on stop

    await jest.advanceTimersByTimeAsync(100000);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    handle.stop(); // idempotent
  });

  it("keeps jitter within ±10% of the scheduled delay", () => {
    const delays = [];
    jest.spyOn(global, "setTimeout").mockImplementation((fn, ms) => {
      delays.push(ms);
      return undefined;
    });

    jest.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(1);
    const lower = watch(() => 1, { intervalMs: 1000, immediate: false });
    expect(delays[0]).toBe(900);
    lower.stop();

    const upper = watch(() => 1, { intervalMs: 1000, immediate: false });
    expect(delays[1]).toBe(1100);
    upper.stop();
  });
});
