import assert from 'node:assert/strict';

import type {
  StreamHandlers,
  StreamStatus,
  WidgetPayload,
} from '@richardmcquiston01/dashboard-widgets-toolkit/core';

import type {
  EventSourceConstructor,
  EventSourceLike,
  EventListenerLike,
  WebSocketConstructor,
  WebSocketLike,
} from '../src/types.js';

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Waits until `condition` is true, or fails the test after `timeoutMs`. */
export async function until(
  condition: () => boolean,
  description: string,
  timeoutMs = 2000
): Promise<void> {
  const deadline: number = Date.now() + timeoutMs;
  while (!condition()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${description}`);
    await sleep(2);
  }
}

/** Reconnect settings that make a retry fast and predictable in a test. */
export const FAST_RECONNECT = {
  initialMs: 5,
  maxMs: 10,
  factor: 1,
  jitter: 0,
} as const;

export function text(value: string): WidgetPayload {
  return { kind: 'TEXT', value, label: value };
}

/** Stream handlers that record what the stream did. */
export interface RecordedHandlers {
  readonly handlers: StreamHandlers;
  readonly emitted: WidgetPayload[];
  readonly failures: string[];
  readonly statuses: StreamStatus[];
  readonly controller: AbortController;
}

export function recordHandlers(): RecordedHandlers {
  const controller = new AbortController();
  const emitted: WidgetPayload[] = [];
  const failures: string[] = [];
  const statuses: StreamStatus[] = [];
  return {
    emitted,
    failures,
    statuses,
    controller,
    handlers: {
      options: {},
      view: 'base',
      filters: {},
      signal: controller.signal,
      emit: (payload) => emitted.push(payload),
      fail: (cause) =>
        failures.push(cause instanceof Error ? cause.message : String(cause)),
      status: (status) => statuses.push(status),
    },
  };
}

type Listeners = Map<string, EventListenerLike[]>;

function listen(
  listeners: Listeners,
  type: string,
  listener: EventListenerLike
): void {
  listeners.set(type, [...(listeners.get(type) ?? []), listener]);
}

function fire(listeners: Listeners, type: string, event: unknown): void {
  for (const listener of listeners.get(type) ?? []) listener(event);
}

/** A fake WebSocket the test drives by hand. */
export class FakeWebSocket implements WebSocketLike {
  static readonly instances: FakeWebSocket[] = [];
  static reset(): void {
    FakeWebSocket.instances.length = 0;
  }
  static asConstructor(): WebSocketConstructor {
    return FakeWebSocket as unknown as WebSocketConstructor;
  }

  readonly sent: string[] = [];
  closed = false;
  private readonly listeners: Listeners = new Map();

  constructor(
    readonly url: string,
    readonly protocols?: string | string[]
  ) {
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, listener: EventListenerLike): void {
    listen(this.listeners, type, listener);
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }

  open(): void {
    fire(this.listeners, 'open', {});
  }
  message(data: unknown): void {
    fire(this.listeners, 'message', { data });
  }
  drop(code = 1006, reason = ''): void {
    fire(this.listeners, 'error', {});
    fire(this.listeners, 'close', { code, reason });
  }
}

/** A fake EventSource the test drives by hand. */
export class FakeEventSource implements EventSourceLike {
  static readonly instances: FakeEventSource[] = [];
  static reset(): void {
    FakeEventSource.instances.length = 0;
  }
  static asConstructor(): EventSourceConstructor {
    return FakeEventSource as unknown as EventSourceConstructor;
  }

  closed = false;
  private readonly listeners: Listeners = new Map();

  constructor(
    readonly url: string,
    readonly init?: { withCredentials?: boolean }
  ) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: EventListenerLike): void {
    listen(this.listeners, type, listener);
  }
  close(): void {
    this.closed = true;
  }

  open(): void {
    fire(this.listeners, 'open', {});
  }
  message(data: unknown, type = 'message'): void {
    fire(this.listeners, type, { data });
  }
  fail(): void {
    fire(this.listeners, 'error', {});
  }
}
