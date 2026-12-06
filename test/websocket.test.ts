import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  defineWidget,
  type WidgetContext,
  type WidgetDefinition,
  type WidgetPayload,
} from '@richardmcquiston01/dashboard-widgets-toolkit/core';

import { err, ok, type Result } from '../src/result.js';
import { webSocketStream } from '../src/websocket.js';
import {
  FAST_RECONNECT,
  FakeWebSocket,
  recordHandlers,
  sleep,
  text,
  until,
} from './helpers.js';

const definition: WidgetDefinition = defineWidget({
  key: 'live',
  title: 'Live',
  kind: 'TEXT',
});
const context: WidgetContext = {};

interface Tick {
  readonly value: string;
}

function parseTick(data: unknown): Result<Tick> {
  if (typeof data !== 'string') return err('not text');
  const body = JSON.parse(data) as { value?: unknown };
  return typeof body.value === 'string'
    ? ok({ value: body.value })
    : err('the message has no string "value"');
}

function lastValue(payload: WidgetPayload | undefined): string {
  return payload !== undefined && 'kind' in payload && payload.kind === 'TEXT'
    ? String(payload.value)
    : '';
}

function stream(
  extra: Partial<
    Parameters<typeof webSocketStream<WidgetContext, Tick>>[0]
  > = {}
) {
  return webSocketStream<WidgetContext, Tick>({
    url: 'wss://feed.example.com/live?token=SECRET',
    webSocket: FakeWebSocket.asConstructor(),
    parse: parseTick,
    toPayload: (message) => text(message.value),
    reconnect: FAST_RECONNECT,
    ...extra,
  });
}

beforeEach(() => FakeWebSocket.reset());
afterEach(() => FakeWebSocket.reset());

void describe('webSocketStream', () => {
  it('reports connected on open and emits each message', () => {
    const recorded = recordHandlers();
    const cleanup = stream()(context, definition, recorded.handlers);
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    socket.open();
    socket.message(JSON.stringify({ value: 'one' }));
    socket.message(JSON.stringify({ value: 'two' }));
    assert.deepEqual(recorded.statuses, ['connected']);
    assert.deepEqual(recorded.emitted.map(lastValue), ['one', 'two']);
    assert.deepEqual(recorded.failures, []);
    assert.ok(typeof cleanup === 'function');
    cleanup();
  });

  it('sends the subscribe message once the socket opens', () => {
    const recorded = recordHandlers();
    const cleanup = stream({
      subscribe: (_context, widget) =>
        JSON.stringify({ subscribe: widget.key }),
    })(context, definition, recorded.handlers);
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    assert.deepEqual(socket.sent, []);
    socket.open();
    assert.deepEqual(socket.sent, ['{"subscribe":"live"}']);
    cleanup?.();
  });

  it('gives toPayload the payload it emitted last', () => {
    const recorded = recordHandlers();
    const cleanup = stream({
      toPayload: (message, _context, _definition, previous) =>
        text(`${lastValue(previous)}${message.value}`),
    })(context, definition, recorded.handlers);
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    socket.open();
    for (const value of ['a', 'b', 'c']) {
      socket.message(JSON.stringify({ value }));
    }
    assert.deepEqual(recorded.emitted.map(lastValue), ['a', 'ab', 'abc']);
    cleanup?.();
  });

  it('ignores a message toPayload returns nothing for', () => {
    const recorded = recordHandlers();
    const cleanup = stream({
      toPayload: (message) =>
        message.value === 'ping' ? undefined : text(message.value),
    })(context, definition, recorded.handlers);
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    socket.open();
    socket.message(JSON.stringify({ value: 'ping' }));
    socket.message(JSON.stringify({ value: 'real' }));
    assert.deepEqual(recorded.emitted.map(lastValue), ['real']);
    assert.deepEqual(recorded.failures, []);
    cleanup?.();
  });

  it('reports a message it cannot read, then carries on', () => {
    const recorded = recordHandlers();
    const cleanup = stream({
      parse: (data) => {
        const parsed = JSON.parse(String(data)) as unknown;
        return parseTick(JSON.stringify(parsed));
      },
    })(context, definition, recorded.handlers);
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    socket.open();
    socket.message('{nope');
    socket.message(JSON.stringify({ other: 1 }));
    socket.message(JSON.stringify({ value: 'good' }));
    assert.equal(recorded.failures.length, 2);
    assert.match(recorded.failures[0] ?? '', /Unexpected|JSON/);
    assert.match(recorded.failures[1] ?? '', /no string "value"/);
    assert.match(
      recorded.failures[1] ?? '',
      /WebSocket feed for widget "live"/
    );
    assert.deepEqual(recorded.emitted.map(lastValue), ['good']);
    cleanup?.();
  });

  it('reports a toPayload that throws, then carries on', () => {
    const recorded = recordHandlers();
    const cleanup = stream({
      toPayload: (message) => {
        if (message.value === 'bad') throw new Error('cannot map "bad"');
        return text(message.value);
      },
    })(context, definition, recorded.handlers);
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    socket.open();
    socket.message(JSON.stringify({ value: 'bad' }));
    socket.message(JSON.stringify({ value: 'fine' }));
    assert.match(recorded.failures[0] ?? '', /cannot map "bad"/);
    assert.deepEqual(recorded.emitted.map(lastValue), ['fine']);
    cleanup?.();
  });

  it('reads JSON by default when no parse is given', () => {
    const recorded = recordHandlers();
    const cleanup = webSocketStream<WidgetContext>({
      url: 'wss://feed.example.com/live',
      webSocket: FakeWebSocket.asConstructor(),
      toPayload: (message) =>
        text(String((message as { value: unknown }).value)),
    })(context, definition, recorded.handlers);
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    socket.open();
    socket.message('{"value":"plain"}');
    socket.message(new Uint8Array([1]));
    assert.deepEqual(recorded.emitted.map(lastValue), ['plain']);
    assert.match(recorded.failures[0] ?? '', /a Uint8Array/);
    cleanup?.();
  });

  it('reconnects after a drop and keeps the last payload for toPayload', async () => {
    const recorded = recordHandlers();
    const cleanup = stream({
      toPayload: (message, _context, _definition, previous) =>
        text(`${lastValue(previous)}${message.value}`),
    })(context, definition, recorded.handlers);
    const first = FakeWebSocket.instances[0];
    assert.ok(first !== undefined);
    first.open();
    first.message(JSON.stringify({ value: 'a' }));
    first.drop(1006, 'going away');
    assert.deepEqual(recorded.statuses, ['connected', 'reconnecting']);
    assert.match(
      recorded.failures[0] ?? '',
      /closed with code 1006 \(going away\); reconnecting/
    );
    await until(() => FakeWebSocket.instances.length === 2, 'a second socket');
    const second = FakeWebSocket.instances[1];
    assert.ok(second !== undefined);
    second.open();
    second.message(JSON.stringify({ value: 'b' }));
    assert.deepEqual(recorded.statuses, [
      'connected',
      'reconnecting',
      'connected',
    ]);
    assert.deepEqual(recorded.emitted.map(lastValue), ['a', 'ab']);
    cleanup?.();
  });

  it('does not reconnect when reconnect is false, and says closed', async () => {
    const recorded = recordHandlers();
    const cleanup = stream({ reconnect: false })(
      context,
      definition,
      recorded.handlers
    );
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    socket.open();
    socket.drop();
    await sleep(30);
    assert.equal(FakeWebSocket.instances.length, 1);
    assert.deepEqual(recorded.statuses, ['connected', 'closed']);
    assert.match(recorded.failures[0] ?? '', /not reconnecting/);
    cleanup?.();
  });

  it('keeps trying when a connection attempt throws', async () => {
    const recorded = recordHandlers();
    let attempts = 0;
    class Flaky extends FakeWebSocket {
      constructor(url: string) {
        super(url);
        attempts += 1;
        if (attempts === 1) throw new Error('DNS lookup failed');
      }
    }
    const cleanup = stream({
      webSocket: Flaky as unknown as ReturnType<
        typeof FakeWebSocket.asConstructor
      >,
    })(context, definition, recorded.handlers);
    assert.match(
      recorded.failures[0] ?? '',
      /could not connect \(DNS lookup failed\)/
    );
    await until(() => attempts === 2, 'a second attempt');
    cleanup?.();
  });

  it('closes the socket and cancels a pending retry on cleanup', async () => {
    const recorded = recordHandlers();
    const cleanup = stream()(context, definition, recorded.handlers);
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    socket.open();
    socket.drop();
    cleanup?.();
    await sleep(40);
    assert.equal(FakeWebSocket.instances.length, 1);

    const other = recordHandlers();
    const secondCleanup = stream()(context, definition, other.handlers);
    const live = FakeWebSocket.instances[1];
    assert.ok(live !== undefined);
    live.open();
    secondCleanup?.();
    assert.equal(live.closed, true);
    live.message(JSON.stringify({ value: 'late' }));
    assert.deepEqual(other.emitted, []);
  });

  it('stops when the signal aborts', () => {
    const recorded = recordHandlers();
    stream()(context, definition, recorded.handlers);
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    recorded.controller.abort();
    assert.equal(socket.closed, true);
  });

  it('never opens a socket for a signal that is already aborted', () => {
    const recorded = recordHandlers();
    recorded.controller.abort();
    stream()(context, definition, recorded.handlers);
    assert.equal(FakeWebSocket.instances.length, 0);
  });

  it('keeps the query string out of every message', () => {
    const recorded = recordHandlers();
    const cleanup = stream()(context, definition, recorded.handlers);
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    assert.equal(socket.url, 'wss://feed.example.com/live?token=SECRET');
    socket.open();
    socket.message('{nope');
    socket.drop();
    assert.ok(recorded.failures.length >= 2);
    for (const failure of recorded.failures) {
      assert.ok(!failure.includes('SECRET'), failure);
      assert.match(failure, /wss:\/\/feed\.example\.com\/live\)/);
    }
    cleanup?.();
  });

  it('builds the address and protocols from the widget', () => {
    const recorded = recordHandlers();
    const cleanup = stream({
      url: (_context, widget, handlers) =>
        `wss://feed.example.com/${widget.key}/${handlers.view}`,
      protocols: ['v1.json', 'v2.json'],
    })(context, definition, recorded.handlers);
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    assert.equal(socket.url, 'wss://feed.example.com/live/base');
    assert.deepEqual(socket.protocols, ['v1.json', 'v2.json']);
    cleanup?.();
  });

  it('throws a message that names the widget when no WebSocket exists', () => {
    const globals = globalThis as { WebSocket?: unknown };
    const original: unknown = globals.WebSocket;
    globals.WebSocket = undefined;
    try {
      const recorded = recordHandlers();
      assert.throws(
        () =>
          webSocketStream<WidgetContext>({
            url: 'wss://feed.example.com/live',
            toPayload: () => undefined,
          })(context, definition, recorded.handlers),
        /webSocketStream for widget "live": no WebSocket is available/
      );
    } finally {
      globals.WebSocket = original;
    }
  });
});
