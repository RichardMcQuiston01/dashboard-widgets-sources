import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import {
  defineWidget,
  type WidgetContext,
  type WidgetDefinition,
} from '@richardmcquiston01/dashboard-widgets-toolkit/core';

import { serverSentEventsStream } from '../src/sse.js';
import {
  FAST_RECONNECT,
  FakeEventSource,
  recordHandlers,
  text,
  until,
} from './helpers.js';

const definition: WidgetDefinition = defineWidget({
  key: 'events',
  title: 'Events',
  kind: 'TEXT',
});
const context: WidgetContext = {};

function stream(
  extra: Partial<Parameters<typeof serverSentEventsStream>[0]> = {}
) {
  return serverSentEventsStream<WidgetContext>({
    url: 'https://feed.example.com/events?key=SECRET',
    eventSource: FakeEventSource.asConstructor(),
    toPayload: (message) => text(String((message as { v: unknown }).v)),
    reconnect: FAST_RECONNECT,
    ...extra,
  });
}

beforeEach(() => FakeEventSource.reset());

void describe('serverSentEventsStream', () => {
  it('reports connected and emits messages', () => {
    const recorded = recordHandlers();
    const cleanup = stream()(context, definition, recorded.handlers);
    const source = FakeEventSource.instances[0];
    assert.ok(source !== undefined);
    source.open();
    source.message('{"v":"a"}');
    assert.deepEqual(recorded.statuses, ['connected']);
    assert.equal(recorded.emitted.length, 1);
    cleanup?.();
  });

  it('listens for named events', () => {
    const recorded = recordHandlers();
    const cleanup = stream({ eventNames: ['tick'] })(
      context,
      definition,
      recorded.handlers
    );
    const source = FakeEventSource.instances[0];
    assert.ok(source !== undefined);
    source.open();
    source.message('{"v":"named"}', 'tick');
    assert.equal(recorded.emitted.length, 1);
    cleanup?.();
  });

  it('closes and reopens itself after an error, without the query in messages', async () => {
    const recorded = recordHandlers();
    const cleanup = stream()(context, definition, recorded.handlers);
    const first = FakeEventSource.instances[0];
    assert.ok(first !== undefined);
    first.open();
    first.fail();
    assert.equal(first.closed, true);
    assert.deepEqual(recorded.statuses, ['connected', 'reconnecting']);
    assert.match(recorded.failures[0] ?? '', /reconnecting/);
    assert.ok(!(recorded.failures[0] ?? '').includes('SECRET'));
    await until(() => FakeEventSource.instances.length === 2, 'a new source');
    cleanup?.();
  });

  it('passes withCredentials and stops on cleanup', () => {
    const recorded = recordHandlers();
    const cleanup = stream({ withCredentials: true })(
      context,
      definition,
      recorded.handlers
    );
    const source = FakeEventSource.instances[0];
    assert.ok(source !== undefined);
    assert.deepEqual(source.init, { withCredentials: true });
    cleanup?.();
    assert.equal(source.closed, true);
  });

  it('names the widget when no EventSource exists', () => {
    const globals = globalThis as { EventSource?: unknown };
    const original: unknown = globals.EventSource;
    globals.EventSource = undefined;
    try {
      assert.throws(
        () =>
          serverSentEventsStream<WidgetContext>({
            url: 'https://feed.example.com/events',
            toPayload: () => undefined,
          })(context, definition, recordHandlers().handlers),
        /widget "events": no EventSource is available/
      );
    } finally {
      globals.EventSource = original;
    }
  });
});
