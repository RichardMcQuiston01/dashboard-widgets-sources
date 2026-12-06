import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { backoffDelay, DEFAULT_BACKOFF } from '../src/backoff.js';

const noJitter = { initialMs: 100, maxMs: 1000, factor: 2, jitter: 0 };

void describe('backoffDelay', () => {
  it('grows by the factor and stops at the cap', () => {
    const delays: number[] = [0, 1, 2, 3, 4, 5].map((attempt) =>
      backoffDelay(attempt, noJitter)
    );
    assert.deepEqual(delays, [100, 200, 400, 800, 1000, 1000]);
  });

  it('spreads the delay by the jitter fraction, within the cap', () => {
    const options = { ...noJitter, jitter: 0.5 };
    assert.equal(
      backoffDelay(1, options, () => 0),
      100
    );
    assert.equal(
      backoffDelay(1, options, () => 0.5),
      200
    );
    assert.equal(
      backoffDelay(1, options, () => 1),
      300
    );
    assert.equal(
      backoffDelay(4, options, () => 1),
      1000
    );
  });

  it('uses the defaults when nothing is set', () => {
    const delay: number = backoffDelay(0, { jitter: 0 });
    assert.equal(delay, DEFAULT_BACKOFF.initialMs);
  });

  it('falls back to a default for a setting that is out of range', () => {
    const delay: number = backoffDelay(0, {
      initialMs: Number.NaN,
      factor: 0.1,
      jitter: 7,
      maxMs: -5,
    });
    assert.ok(delay >= 0 && delay <= DEFAULT_BACKOFF.maxMs);
    assert.ok(
      delay >= DEFAULT_BACKOFF.initialMs * (1 - DEFAULT_BACKOFF.jitter) - 1
    );
    assert.ok(
      delay <= DEFAULT_BACKOFF.initialMs * (1 + DEFAULT_BACKOFF.jitter) + 1
    );
  });

  it('treats a bad attempt number as the first attempt', () => {
    assert.equal(backoffDelay(-3, noJitter), 100);
    assert.equal(backoffDelay(Number.NaN, noJitter), 100);
  });
});
