/**
 * The part every streaming transport shares: turn a connection's events into
 * `emit` / `fail` / `status` calls on the toolkit's stream handlers, and
 * reconnect with backoff when the connection drops. A transport only says how
 * to open one connection; it does not manage retries.
 */

import type {
  StreamHandlers,
  WidgetContext,
  WidgetDefinition,
  WidgetPayload,
} from '@richardmcquiston01/dashboard-widgets-toolkit/core';

import { backoffDelay, type BackoffOptions } from './backoff.js';
import { parseJsonMessage } from './message.js';
import { describeCause, type Result } from './result.js';

/** What a connection reports back to the feed. */
export interface ConnectionEvents {
  /** The connection is up. Resets the retry count. */
  open(): void;
  /** A message arrived (text for most transports). */
  data(data: unknown): void;
  /** The connection ended or failed; `cause` says why, for the card. */
  close(cause: string): void;
}

/**
 * Opens one connection and returns a function that closes it. It may throw;
 * that counts as a failed attempt.
 */
export type Connect = (events: ConnectionEvents) => () => void;

/**
 * Turns a parsed message into the widget's new payload, or `undefined` to
 * ignore it (a heartbeat, a message for another widget). `previous` is the
 * payload this stream last emitted, so a table can add a row to the rows it
 * already has; it survives a reconnect. A throw is reported as a failed
 * message and the stream carries on.
 */
export type ToPayload<C extends WidgetContext, Message> = (
  message: Message,
  context: C,
  definition: WidgetDefinition,
  previous: WidgetPayload | undefined
) => WidgetPayload | undefined;

/**
 * `parse` is optional only while the message type is `unknown`, because the
 * default reads JSON and cannot promise anything more. Name a message type and
 * `parse` becomes required, and has to check the shape.
 */
export type ParseOption<Message> = unknown extends Message
  ? {
      /** Reads one message. Default: JSON text, as `unknown`. */
      readonly parse?: (data: unknown) => Result<Message>;
    }
  : {
      /** Reads and checks one message. */
      readonly parse: (data: unknown) => Result<Message>;
    };

/** Settings every streaming transport takes. */
export type FeedOptions<
  C extends WidgetContext,
  Message,
> = ParseOption<Message> & {
  /** Builds the widget's payload from a message. */
  readonly toPayload: ToPayload<C, Message>;
  /**
   * How to retry after a drop, or `false` to give up (the card reports
   * `closed`). Default: exponential backoff from one second to thirty.
   */
  readonly reconnect?: BackoffOptions | false;
};

/** Everything `runFeed` needs for one running stream. */
export interface FeedSpec<C extends WidgetContext, Message> {
  readonly context: C;
  readonly definition: WidgetDefinition;
  readonly handlers: StreamHandlers;
  /** Names the feed in messages, e.g. `WebSocket feed for widget "x" (wss://host/path)`. */
  readonly label: string;
  readonly connect: Connect;
  readonly parse: (data: unknown) => Result<Message>;
  readonly toPayload: ToPayload<C, Message>;
  readonly reconnect: BackoffOptions | false | undefined;
}

/** The `parse` function an options object asks for, JSON when it gives none. */
export function parseOf<Message>(
  options: ParseOption<Message>
): (data: unknown) => Result<Message> {
  const given: ((data: unknown) => Result<Message>) | undefined = (
    options as { parse?: (data: unknown) => Result<Message> }
  ).parse;
  return given ?? (parseJsonMessage as (data: unknown) => Result<Message>);
}

function closeQuietly(close: (() => void) | undefined): void {
  try {
    close?.();
  } catch {
    // Closing a connection that is already gone is not worth reporting.
  }
}

/**
 * Runs one feed: connects, delivers messages, reconnects after a drop, and
 * returns the cleanup the toolkit's loader calls when it stops the stream.
 */
export function runFeed<C extends WidgetContext, Message>(
  spec: FeedSpec<C, Message>
): () => void {
  const { handlers, label } = spec;
  let stopped = false;
  let connected = false;
  let attempt = 0;
  let connectionId = 0;
  let closeCurrent: (() => void) | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let previous: WidgetPayload | undefined;

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    connectionId += 1;
    if (retryTimer !== undefined) {
      clearTimeout(retryTimer);
      retryTimer = undefined;
    }
    const close: (() => void) | undefined = closeCurrent;
    closeCurrent = undefined;
    closeQuietly(close);
  };

  const deliver = (data: unknown): void => {
    let payload: WidgetPayload | undefined;
    try {
      const parsed: Result<Message> = spec.parse(data);
      if (!parsed.ok) {
        handlers.fail(new Error(`${label}: ${parsed.error}`));
        return;
      }
      payload = spec.toPayload(
        parsed.value,
        spec.context,
        spec.definition,
        previous
      );
    } catch (cause) {
      handlers.fail(new Error(`${label}: ${describeCause(cause)}`));
      return;
    }
    if (payload === undefined) return;
    previous = payload;
    handlers.emit(payload);
  };

  const dropped = (cause: string): void => {
    connectionId += 1;
    connected = false;
    const close: (() => void) | undefined = closeCurrent;
    closeCurrent = undefined;
    closeQuietly(close);
    if (spec.reconnect === false) {
      handlers.status('closed');
      handlers.fail(new Error(`${label}: ${cause}; not reconnecting`));
      return;
    }
    handlers.status('reconnecting');
    handlers.fail(new Error(`${label}: ${cause}; reconnecting`));
    const delayMs: number = backoffDelay(attempt, spec.reconnect);
    attempt += 1;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      start();
    }, delayMs);
  };

  const start = (): void => {
    if (stopped) return;
    connectionId += 1;
    const id: number = connectionId;
    const isCurrent = (): boolean => !stopped && id === connectionId;
    const events: ConnectionEvents = {
      open: () => {
        if (!isCurrent()) return;
        attempt = 0;
        if (!connected) {
          connected = true;
          handlers.status('connected');
        }
      },
      data: (data) => {
        if (isCurrent()) deliver(data);
      },
      close: (cause) => {
        if (isCurrent()) dropped(cause);
      },
    };
    let closer: () => void;
    try {
      closer = spec.connect(events);
    } catch (cause) {
      if (isCurrent()) dropped(`could not connect (${describeCause(cause)})`);
      return;
    }
    if (isCurrent()) closeCurrent = closer;
    else closeQuietly(closer);
  };

  if (handlers.signal.aborted) return stop;
  handlers.signal.addEventListener('abort', stop, { once: true });
  start();
  return stop;
}
