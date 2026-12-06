import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import {
  createWidgetLoader,
  defineWidget,
  type StreamStatus,
  type WidgetContext,
} from '@richardmcquiston01/dashboard-widgets-toolkit/core';

import { webSocketStream } from '../src/websocket.js';
import { FAST_RECONNECT, FakeWebSocket, text, until } from './helpers.js';

beforeEach(() => FakeWebSocket.reset());

void describe('with the toolkit loader', () => {
  it('feeds a widget from a WebSocket and reports status', async () => {
    const statuses: StreamStatus[] = [];
    const loader = createWidgetLoader({
      definitions: [defineWidget({ key: 'live', title: 'Live', kind: 'TEXT' })],
      providers: {},
      streams: {
        live: webSocketStream<WidgetContext>({
          url: 'wss://feed.example.com/live',
          webSocket: FakeWebSocket.asConstructor(),
          toPayload: (message) => text(String((message as { v: unknown }).v)),
          reconnect: FAST_RECONNECT,
        }),
      },
      context: {},
      onStreamStatus: (_key, status) => statuses.push(status),
    });
    void loader.loadAll();
    await until(() => FakeWebSocket.instances.length === 1, 'a socket');
    const socket = FakeWebSocket.instances[0];
    assert.ok(socket !== undefined);
    socket.open();
    socket.message('{"v":"hello"}');
    await until(
      () => loader.getSnapshot().some((widget) => widget.status === 'ok'),
      'the widget to be ok'
    );
    const widget = loader.getSnapshot()[0];
    assert.equal(widget?.definition.key, 'live');
    assert.deepEqual(statuses, ['connected']);
    loader.dispose();
    assert.equal(socket.closed, true);
  });
});
