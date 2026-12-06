/**
 * Reconnect delays: exponential growth from `initialMs` by `factor`, capped
 * at `maxMs`, with a random spread (`jitter`) so many dashboards that lose a
 * server together do not all come back in the same instant.
 */

export interface BackoffOptions {
  /** Delay before the first retry. Default 1000. */
  readonly initialMs?: number;
  /** The longest delay. Default 30000. */
  readonly maxMs?: number;
  /** Growth per failed attempt, at least 1. Default 2. */
  readonly factor?: number;
  /** Fraction of the delay to add or remove at random, 0 to 1. Default 0.2. */
  readonly jitter?: number;
}

export const DEFAULT_BACKOFF = {
  initialMs: 1000,
  maxMs: 30_000,
  factor: 2,
  jitter: 0.2,
} as const;

function pick(
  value: number | undefined,
  fallback: number,
  isValid: (candidate: number) => boolean
): number {
  return value !== undefined && Number.isFinite(value) && isValid(value)
    ? value
    : fallback;
}

/**
 * The delay before retry number `attempt` (0 for the first). A setting that
 * is missing, not a number or out of range falls back to its default, so a
 * typo in a config cannot turn into a tight reconnect loop.
 */
export function backoffDelay(
  attempt: number,
  options: BackoffOptions = {},
  random: () => number = Math.random
): number {
  const initialMs: number = pick(
    options.initialMs,
    DEFAULT_BACKOFF.initialMs,
    (candidate) => candidate >= 0
  );
  const maxMs: number = pick(
    options.maxMs,
    DEFAULT_BACKOFF.maxMs,
    (candidate) => candidate >= 0
  );
  const factor: number = pick(
    options.factor,
    DEFAULT_BACKOFF.factor,
    (candidate) => candidate >= 1
  );
  const jitter: number = pick(
    options.jitter,
    DEFAULT_BACKOFF.jitter,
    (candidate) => candidate >= 0 && candidate <= 1
  );
  const safeAttempt: number = Number.isFinite(attempt)
    ? Math.max(0, Math.floor(attempt))
    : 0;
  const grown: number = Math.min(maxMs, initialMs * factor ** safeAttempt);
  const spread: number = grown * jitter * (random() * 2 - 1);
  return Math.max(0, Math.min(maxMs, Math.round(grown + spread)));
}
