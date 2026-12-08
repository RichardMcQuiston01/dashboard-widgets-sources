import type {
  StreamHandlers,
  WidgetContext,
  WidgetDefinition,
  WidgetStream,
} from '@richardmcquiston01/dashboard-widgets-toolkit/core';

import { describeEndpoint } from './endpoint.js';
import { type FeedOptions, parseOf, runFeed } from './feed.js';
import {
  lookupGlobal,
  type WebSocketConstructor,
  type WebSocketLike,
} from './types.js';

/** Settings for `webSocketStream`. */
export type WebSocketStreamOptions<
  C extends WidgetContext,
  Message = unknown,
> = FeedOptions<C, Message> & {
  /**
   * The `ws://` or `wss://` address, or a function that builds it from the
   * widget (so a widget option can choose the channel). Keep a token out of
   * the query string when the server allows it; error messages never include
   * the query either way.
   */
  readonly url:
    | string
    | ((
        context: C,
        definition: WidgetDefinition,
        handlers: StreamHandlers
      ) => string);
  /** WebSocket subprotocols to offer. */
  readonly protocols?: string | readonly string[];
  /**
   * The text to send once the socket opens (a subscribe request), or a
   * function that builds it. Return `undefined` to send nothing.
   */
  readonly subscribe?:
    | string
    | ((
        context: C,
        definition: WidgetDefinition,
        handlers: StreamHandlers
      ) => string | undefined);
  /**
   * The `WebSocket` constructor. Default: the global one. Pass the `ws`
   * package's class on Node before 22, or a fake in a test.
   */
  readonly webSocket?: WebSocketConstructor;
};

function readData(event: unknown): unknown {
  return typeof event === 'object' && event !== null && 'data' in event
    ? (event as { data: unknown }).data
    : undefined;
}

function describeClose(event: unknown): string {
  const details: { code?: unknown; reason?: unknown } =
    typeof event === 'object' && event !== null
      ? (event as { code?: unknown; reason?: unknown })
      : {};
  const code: string =
    typeof details.code === 'number' ? ` with code ${details.code}` : '';
  const reason: string =
    typeof details.reason === 'string' && details.reason !== ''
      ? ` (${details.reason})`
      : '';
  return `the connection closed${code}${reason}`;
}

/**
 * A live feed over a WebSocket, for the toolkit's `streams` option. Every text
 * message goes through `parse` (JSON by default) and `toPayload`; a message
 * that fails either keeps the card's last good data and the next good one
 * recovers it. When the socket drops it reconnects with backoff and reports
 * `reconnecting` then `connected` through `onStreamStatus`.
 */
export function webSocketStream<C extends WidgetContext, Message = unknown>(
  options: WebSocketStreamOptions<C, Message>
): WidgetStream<C> {
  return (context, definition, handlers) => {
    const WebSocketImpl: WebSocketConstructor | undefined =
      options.webSocket ?? lookupGlobal<WebSocketConstructor>('WebSocket');
    if (WebSocketImpl === undefined) {
      throw new Error(
        `webSocketStream for widget ${JSON.stringify(definition.key)}: no WebSocket is available in this runtime. Pass the \`webSocket\` option (Node before 22 needs the "ws" package).`
      );
    }
    const url: string =
      typeof options.url === 'string'
        ? options.url
        : options.url(context, definition, handlers);
    const subscription: string | undefined =
      typeof options.subscribe === 'function'
        ? options.subscribe(context, definition, handlers)
        : options.subscribe;
    const protocols: string | string[] | undefined =
      options.protocols === undefined
        ? undefined
        : typeof options.protocols === 'string'
          ? options.protocols
          : [...options.protocols];
    return runFeed({
      context,
      definition,
      handlers,
      label: `WebSocket feed for widget ${JSON.stringify(definition.key)} (${describeEndpoint(url)})`,
      parse: parseOf<Message>(options),
      toPayload: options.toPayload,
      reconnect: options.reconnect,
      connect: (events) => {
        const socket: WebSocketLike =
          protocols === undefined
            ? new WebSocketImpl(url)
            : new WebSocketImpl(url, protocols);
        socket.addEventListener('open', () => {
          if (subscription !== undefined) socket.send(subscription);
          events.open();
        });
        socket.addEventListener('message', (event) =>
          events.data(readData(event))
        );
        // A WebSocket always fires `close` after `error`, and only `close`
        // carries the code and reason, so the error event is not handled.
        socket.addEventListener('close', (event) =>
          events.close(describeClose(event))
        );
        return () => socket.close();
      },
    });
  };
}
