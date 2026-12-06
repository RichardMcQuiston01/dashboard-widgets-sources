import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  defineWidget,
  type WidgetContext,
  type WidgetDefinition,
} from '@richardmcquiston01/dashboard-widgets-toolkit/core';

import { pollingStream } from '../src/poll.js';
import type { FetchLike, ResponseLike } from '../src/types.js';
import {
  FAST_RECONNECT,
  recordHandlers,
  sleep,
  text,
  until,
} from './helpers.js';

const definition: WidgetDefinition = defineWidget({
  key: 'poll',
  title: 'Poll',
  kind: 'TEXT',
});
const context: WidgetContext = {};

function reply(body: string, status = 200, statusText = ''): ResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    text: () => Promise.resolve(body),
    json: () => Promise.resolve(JSON.parse(body) as unknown),
  };
}

function make(fetchImpl: FetchLike, extra: { intervalMs?: number } = {}) {
  return pollingStream<WidgetContext>({
    url: 'https://api.example.com/data?token=SECRET',
    intervalMs: extra.intervalMs ?? 10,
    fetch: fetchImpl,
    toPayload: (message) => text(String((message as { v: unknown }).v)),
    reconnect: FAST_RECONNECT,
  });
}

void describe('pollingStream', () => {
  it('emits on every interval and reports connected once', async () => {
    let calls = 0;
    const recorded = recordHandlers();
    const cleanup = make(() => {
      calls += 1;
      return Promise.resolve(reply(`{"v":"${calls}"}`));
    })(context, definition, recorded.handlers);
    await until(() => recorded.emitted.length >= 3, 'three polls');
    assert.deepEqual(recorded.statuses, ['connected']);
    cleanup?.();
    const seen: number = recorded.emitted.length;
    await sleep(40);
    assert.equal(recorded.emitted.length, seen);
  });

  it('reports an HTTP error, retries and recovers', async () => {
    let calls = 0;
    const recorded = recordHandlers();
    const cleanup = make(() => {
      calls += 1;
      return Promise.resolve(
        calls === 1
          ? reply('', 503, 'Service Unavailable')
          : reply('{"v":"back"}')
      );
    })(context, definition, recorded.handlers);
    await until(() => recorded.emitted.length >= 1, 'recovery');
    assert.match(
      recorded.failures[0] ?? '',
      /HTTP 503 Service Unavailable.*reconnecting/
    );
    assert.ok(!(recorded.failures[0] ?? '').includes('SECRET'));
    assert.deepEqual(recorded.statuses, ['reconnecting', 'connected']);
    cleanup?.();
  });

  it('reports a body that does not parse and keeps polling', async () => {
    let calls = 0;
    const recorded = recordHandlers();
    const cleanup = make(() => {
      calls += 1;
      return Promise.resolve(
        calls === 1 ? reply('{nope') : reply('{"v":"ok"}')
      );
    })(context, definition, recorded.handlers);
    await until(() => recorded.emitted.length >= 1, 'a good poll');
    assert.equal(recorded.failures.length, 1);
    assert.deepEqual(recorded.statuses, ['connected']);
    cleanup?.();
  });

  it('retries when fetch rejects, and sends headers from a function', async () => {
    let calls = 0;
    const seenHeaders: unknown[] = [];
    const recorded = recordHandlers();
    const cleanup = pollingStream<WidgetContext>({
      url: 'https://api.example.com/data',
      intervalMs: 10,
      headers: () => ({ authorization: 'Bearer abc' }),
      fetch: (_url, init) => {
        calls += 1;
        seenHeaders.push(init?.headers);
        return calls === 1
          ? Promise.reject(new Error('socket hang up'))
          : Promise.resolve(reply('{"v":"x"}'));
      },
      toPayload: () => text('x'),
      reconnect: FAST_RECONNECT,
    })(context, definition, recorded.handlers);
    await until(() => recorded.emitted.length >= 1, 'recovery');
    assert.match(recorded.failures[0] ?? '', /socket hang up/);
    assert.deepEqual(seenHeaders[0], { authorization: 'Bearer abc' });
    cleanup?.();
  });

  it('stops when the signal aborts', async () => {
    const recorded = recordHandlers();
    make(() => Promise.resolve(reply('{"v":"a"}')))(
      context,
      definition,
      recorded.handlers
    );
    await until(() => recorded.emitted.length >= 1, 'a poll');
    recorded.controller.abort();
    const seen: number = recorded.emitted.length;
    await sleep(40);
    assert.equal(recorded.emitted.length, seen);
  });

  it('rejects an invalid interval and a missing fetch with the widget key', () => {
    const recorded = recordHandlers();
    assert.throws(
      () =>
        make(() => Promise.resolve(reply('{}')), { intervalMs: 0 })(
          context,
          definition,
          recorded.handlers
        ),
      /widget "poll": intervalMs must be a positive number/
    );
    const globals = globalThis as { fetch?: unknown };
    const original: unknown = globals.fetch;
    globals.fetch = undefined;
    try {
      assert.throws(
        () =>
          pollingStream<WidgetContext>({
            url: 'https://api.example.com/data',
            intervalMs: 10,
            toPayload: () => undefined,
          })(context, definition, recorded.handlers),
        /widget "poll": no fetch is available/
      );
    } finally {
      globals.fetch = original;
    }
  });
});
