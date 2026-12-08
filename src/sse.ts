import type {
  StreamHandlers,
  WidgetContext,
  WidgetDefinition,
  WidgetStream,
} from '@richardmcquiston01/dashboard-widgets-toolkit/core';

import { describeEndpoint } from './endpoint.js';
import { type FeedOptions, parseOf, runFeed } from './feed.js';
import {
  type EventSourceConstructor,
  type EventSourceLike,
  lookupGlobal,
} from './types.js';

/** Settings for `serverSentEventsStream`. */
export type ServerSentEventsStreamOptions<
  C extends WidgetContext,
  Message = unknown,
> = FeedOptions<C, Message> & {
  /** The address, or a function that builds it from the widget. */
  readonly url:
    | string
    | ((
        context: C,
        definition: WidgetDefinition,
        handlers: StreamHandlers
      ) => string);
  /**
   * Named events to listen for besides the default `message` event (the
   * server's `event:` field).
   */
  readonly eventNames?: readonly string[];
  /** Send cookies on a cross-origin request. Default false. */
  readonly withCredentials?: boolean;
  /**
   * The `EventSource` constructor. Default: the global one (browsers, Deno,
   * Bun). Node has none by default: pass the "eventsource" package's class.
   */
  readonly eventSource?: EventSourceConstructor;
};

function readData(event: unknown): unknown {
  return typeof event === 'object' && event !== null && 'data' in event
    ? (event as { data: unknown }).data
    : undefined;
}

/**
 * A live feed over Server-Sent Events, for the toolkit's `streams` option.
 * Messages go through `parse` (JSON by default) and `toPayload`. On an error
 * the connection is closed and reopened with this package's backoff, instead
 * of the browser's own retry, so every transport reports `reconnecting` and
 * `connected` the same way. A reopened connection does not send
 * `Last-Event-ID`, so a server that resumes from it will start from the
 * latest event instead.
 */
export function serverSentEventsStream<
  C extends WidgetContext,
  Message = unknown,
>(options: ServerSentEventsStreamOptions<C, Message>): WidgetStream<C> {
  return (context, definition, handlers) => {
    const EventSourceImpl: EventSourceConstructor | undefined =
      options.eventSource ??
      lookupGlobal<EventSourceConstructor>('EventSource');
    if (EventSourceImpl === undefined) {
      throw new Error(
        `serverSentEventsStream for widget ${JSON.stringify(definition.key)}: no EventSource is available in this runtime. Pass the \`eventSource\` option (Node needs the "eventsource" package).`
      );
    }
    const url: string =
      typeof options.url === 'string'
        ? options.url
        : options.url(context, definition, handlers);
    const eventNames: readonly string[] = [
      'message',
      ...(options.eventNames ?? []),
    ];
    return runFeed({
      context,
      definition,
      handlers,
      label: `Server-Sent Events feed for widget ${JSON.stringify(definition.key)} (${describeEndpoint(url)})`,
      parse: parseOf<Message>(options),
      toPayload: options.toPayload,
      reconnect: options.reconnect,
      connect: (events) => {
        const source: EventSourceLike =
          options.withCredentials === true
            ? new EventSourceImpl(url, { withCredentials: true })
            : new EventSourceImpl(url);
        source.addEventListener('open', () => events.open());
        for (const eventName of eventNames) {
          source.addEventListener(eventName, (event) =>
            events.data(readData(event))
          );
        }
        source.addEventListener('error', () =>
          events.close('the connection failed')
        );
        return () => source.close();
      },
    });
  };
}
