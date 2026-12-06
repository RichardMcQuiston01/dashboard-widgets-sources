/**
 * Functions in this package return a `Result` rather than throwing, so the
 * caller has to look at the outcome. The type is the toolkit's own, so a
 * `parse` function written here fits anywhere the toolkit takes one.
 */

import type { Result } from '@richardmcquiston01/dashboard-widgets-toolkit/core';

export type { Result };

/** A successful result. */
export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

/** A failed result; `error` should say what was wrong and where. */
export function err(error: string): Result<never> {
  return { ok: false, error };
}

/** Turns an unknown thrown value into a readable message. */
export function describeCause(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  if (typeof cause === 'string') return cause;
  try {
    return JSON.stringify(cause) ?? String(cause);
  } catch {
    return String(cause);
  }
}
