import type {
  StreamHandlers,
  WidgetContext,
  WidgetDefinition,
  WidgetStream,
} from '@richardmcquiston01/dashboard-widgets-toolkit/core';

import { describeEndpoint } from './endpoint.js';
import { type FeedOptions, parseOf, runFeed } from './feed.js';
import { describeCause } from './result.js';
import { type FetchLike, lookupGlobal, type ResponseLike } from './types.js';

/** Settings for `pollingStream`. */
export type PollingStreamOptions<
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
  /** Milliseconds between the end of one request and the start of the next. */
  readonly intervalMs: number;
  /**
   * Request headers, or a function that builds them (an `Authorization`
   * header from the signed-in user, say). Never written into error messages.
   */
  readonly headers?:
    | Readonly<Record<string, string>>
    | ((
        context: C,
        definition: WidgetDefinition
      ) => Readonly<Record<string, string>>);
  /** `fetch`. Default: the global one. */
  readonly fetch?: FetchLike;
};

/**
 * A live feed that asks an HTTP endpoint for JSON on an interval, for the
 * toolkit's `streams` option, for servers that cannot push. The next request
 * starts only after the last one finished, so a slow server is never
 * overlapped. A failed request (a network error or a non-2xx status) is
 * reported on the card and retried with backoff; a response that does not
 * parse is reported too, and polling goes on at the normal interval.
 */
export function pollingStream<C extends WidgetContext, Message = unknown>(
  options: PollingStreamOptions<C, Message>
): WidgetStream<C> {
  return (context, definition, handlers) => {
    const quotedKey: string = JSON.stringify(definition.key);
    const fetchImpl: FetchLike | undefined =
      options.fetch ?? lookupGlobal<FetchLike>('fetch');
    if (fetchImpl === undefined) {
      throw new Error(
        `pollingStream for widget ${quotedKey}: no fetch is available in this runtime. Pass the \`fetch\` option.`
      );
    }
    if (!Number.isFinite(options.intervalMs) || options.intervalMs <= 0) {
      throw new Error(
        `pollingStream for widget ${quotedKey}: intervalMs must be a positive number of milliseconds, but it is ${String(options.intervalMs)}.`
      );
    }
    const url: string =
      typeof options.url === 'string'
        ? options.url
        : options.url(context, definition, handlers);
    const endpoint: string = describeEndpoint(url);
    return runFeed({
      context,
      definition,
      handlers,
      label: `Polling feed for widget ${quotedKey} (${endpoint})`,
      parse: parseOf<Message>(options),
      toPayload: options.toPayload,
      reconnect: options.reconnect,
      connect: (events) => {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const poll = async (): Promise<void> => {
          try {
            const headers: Readonly<Record<string, string>> | undefined =
              typeof options.headers === 'function'
                ? options.headers(context, definition)
                : options.headers;
            const response: ResponseLike = await fetchImpl(
              url,
              headers === undefined
                ? { signal: controller.signal }
                : { signal: controller.signal, headers }
            );
            if (!response.ok) {
              throw new Error(
                `HTTP ${response.status}${response.statusText === '' ? '' : ` ${response.statusText}`}`
              );
            }
            const body: string = await response.text();
            if (controller.signal.aborted) return;
            events.open();
            events.data(body);
            timer = setTimeout(() => void poll(), options.intervalMs);
          } catch (cause) {
            if (controller.signal.aborted) return;
            events.close(`the request failed (${describeCause(cause)})`);
          }
        };
        void poll();
        return () => {
          controller.abort();
          if (timer !== undefined) clearTimeout(timer);
        };
      },
    });
  };
}
