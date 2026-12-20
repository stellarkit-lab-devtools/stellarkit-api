/**
 * Polling watcher for the StellarKit SDK.
 *
 * Fees, balances, and order books change constantly, but only some of them
 * have streaming endpoints. Apps otherwise end up with hand-rolled polling
 * loops that overlap requests, hammer the API on failure, and leak timers.
 *
 * `watch(fetchFn, options)` runs a single poll at a time, detects value
 * changes with a deep-equality predicate, backs off exponentially (with
 * bounded jitter) while `fetchFn` keeps failing, resets after the first
 * success, and cancels cleanly via the returned `stop()` or an AbortSignal.
 */

/** Options accepted by {@link watch}. */
export interface WatchOptions<T> {
  /** Base polling interval in milliseconds. Default: 5000. */
  intervalMs?: number;
  /** Upper bound for the exponential backoff delay in milliseconds. Default: 60000. */
  maxIntervalMs?: number;
  /** Change predicate; defaults to structural (deep) equality. */
  equals?: (next: T, previous: T) => boolean;
  /** Called only when the polled value differs from the previous one. */
  onChange?: (next: T, previous: T | undefined) => void;
  /** Called with every polling failure; the watcher keeps running. */
  onError?: (error: unknown) => void;
  /** When false, the first poll is delayed by one interval. Default: true. */
  immediate?: boolean;
  /** Aborting the signal stops the watcher exactly like calling stop(). */
  signal?: WatchAbortSignal;
}

/** Handle returned by {@link watch}. */
export interface WatchHandle {
  /** Cancel the watcher: clears any pending timer and detaches listeners. */
  stop(): void;
}

/**
 * Structural subset of AbortSignal so the helper stays runtime-agnostic
 * (browsers, Node 18+, and test doubles all satisfy it).
 */
export interface WatchAbortSignal {
  readonly aborted: boolean;
  addEventListener?(type: "abort", listener: () => void): void;
  removeEventListener?(type: "abort", listener: () => void): void;
}

const DEFAULT_INTERVAL_MS = 5000;
const DEFAULT_MAX_INTERVAL_MS = 60000;
/** Jitter is bounded at ±10% of the computed delay. */
const JITTER_FRACTION = 0.1;

function resolvePositive(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

/** Structural equality for JSON-shaped values (the default `equals`). */
export function deepEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, index) => deepEquals(item, b[index]));
  }
  const aKeys = Object.keys(a as Record<string, unknown>);
  const bKeys = Object.keys(b as Record<string, unknown>);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(b, key) &&
      deepEquals((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
}

/** Apply the bounded ±10% jitter to a delay. */
function jitter(delayMs: number): number {
  const spread = delayMs * JITTER_FRACTION;
  return delayMs - spread + Math.random() * spread * 2;
}

/**
 * Watch a value produced by repeatedly calling `fetchFn`.
 *
 * Guarantees:
 *   - The first call runs immediately (unless `immediate: false`).
 *   - `onChange(next, previous)` fires only when the value differs from the
 *     previous poll result (deep equality by default).
 *   - Polls never overlap: the next poll is scheduled only after the
 *     previous one settles.
 *   - Failures call `onError` and double the delay up to `maxIntervalMs`;
 *     the first success resets the delay to `intervalMs`.
 *   - Every scheduled delay is jittered within ±10%.
 *   - `stop()` and `signal` abort cancel cleanly with no leaked timers.
 *
 * @param fetchFn - Function producing the polled value; may return a promise.
 * @param options - {@link WatchOptions}
 * @returns A {@link WatchHandle} with a `stop()` method.
 */
export function watch<T>(
  fetchFn: () => T | Promise<T>,
  options: WatchOptions<T> = {},
): WatchHandle {
  const intervalMs = resolvePositive(options.intervalMs, DEFAULT_INTERVAL_MS);
  const maxIntervalMs = Math.max(
    resolvePositive(options.maxIntervalMs, DEFAULT_MAX_INTERVAL_MS),
    intervalMs,
  );
  const equals = options.equals ?? deepEquals;
  const signal = options.signal;

  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let currentIntervalMs = intervalMs;
  let previous: T | undefined;
  let hasPrevious = false;

  const onAbort = () => stop();

  if (signal?.addEventListener) {
    signal.addEventListener("abort", onAbort);
  }

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function stop(): void {
    if (stopped) return;
    stopped = true;
    clearTimer();
    if (signal?.removeEventListener) {
      signal.removeEventListener("abort", onAbort);
    }
  }

  function schedule(delayMs: number): void {
    if (stopped) return;
    const jittered = Math.max(0, jitter(delayMs));
    timer = setTimeout(() => {
      timer = null;
      void run();
    }, jittered);
    if (timer && typeof (timer as { unref?: unknown }).unref === "function") {
      (timer as unknown as { unref(): void }).unref();
    }
  }

  async function run(): Promise<void> {
    if (stopped) return;
    try {
      const next = await fetchFn();
      if (stopped) return;
      if (!hasPrevious || !equals(next, previous as T)) {
        const prior = previous;
        previous = next;
        hasPrevious = true;
        options.onChange?.(next, prior);
      } else {
        previous = next;
      }
      currentIntervalMs = intervalMs;
      schedule(intervalMs);
    } catch (error) {
      if (stopped) return;
      options.onError?.(error);
      currentIntervalMs = Math.min(currentIntervalMs * 2, maxIntervalMs);
      schedule(currentIntervalMs);
    }
  }

  if (options.immediate === false) {
    schedule(intervalMs);
  } else {
    void run();
  }

  return { stop };
}
