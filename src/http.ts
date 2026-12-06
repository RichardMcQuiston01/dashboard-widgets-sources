import type {
  DataSource,
  ProviderOptions,
  WidgetContext,
} from '@richardmcquiston01/dashboard-widgets-toolkit/core';

import { describeEndpoint } from './endpoint.js';
import { describeCause, type Result } from './result.js';
import { type FetchLike, lookupGlobal, type ResponseLike } from './types.js';

/** Settings for `httpJsonSource`. */
export interface HttpJsonSourceOptions<C extends WidgetContext, Raw> {
  /** Names the source (see `DataSource.id`); also named in error messages. */
  readonly id: string;
  /** The address, or a function that builds it from the context and options. */
  readonly url: string | ((context: C, options: ProviderOptions) => string);
  /**
   * Request headers, or a function that builds them. Sent as given and never
   * written into error messages.
   */
  readonly headers?:
    | Readonly<Record<string, string>>
    | ((
        context: C,
        options: ProviderOptions
      ) => Readonly<Record<string, string>>);
  /**
   * Checks the decoded JSON and returns the typed value. Required: a body is
   * untrusted until something has looked at it.
   */
  readonly parseBody: (body: unknown) => Result<Raw>;
  /** `fetch`. Default: the global one. */
  readonly fetch?: FetchLike;
  /** Shares one request between widgets (see `DataSource.scope`). */
  readonly scope?: (context: C, options: ProviderOptions) => string;
}

/**
 * A `DataSource` that GETs JSON, for `defineAdapter`. The request is cancelled
 * with the widget's `signal`. A network failure, a non-2xx status, a body that
 * is not JSON and a body `parseBody` rejects each throw an error that names
 * the source and the endpoint (without its query string), which the toolkit
 * reports on the widget's card.
 */
export function httpJsonSource<C extends WidgetContext, Raw>(
  options: HttpJsonSourceOptions<C, Raw>
): DataSource<C, Raw> {
  const quotedId: string = JSON.stringify(options.id);
  const source: DataSource<C, Raw> = {
    id: options.id,
    async load(context: C, providerOptions: ProviderOptions): Promise<Raw> {
      const fetchImpl: FetchLike | undefined =
        options.fetch ?? lookupGlobal<FetchLike>('fetch');
      if (fetchImpl === undefined) {
        throw new Error(
          `Source ${quotedId}: no fetch is available in this runtime. Pass the \`fetch\` option.`
        );
      }
      const url: string =
        typeof options.url === 'string'
          ? options.url
          : options.url(context, providerOptions);
      const endpoint: string = describeEndpoint(url);
      const custom: Readonly<Record<string, string>> | undefined =
        typeof options.headers === 'function'
          ? options.headers(context, providerOptions)
          : options.headers;
      let response: ResponseLike;
      try {
        response = await fetchImpl(url, {
          signal: providerOptions.signal,
          headers: { accept: 'application/json', ...custom },
        });
      } catch (cause) {
        throw new Error(
          `Source ${quotedId}: the request to ${endpoint} failed (${describeCause(cause)}).`,
          { cause }
        );
      }
      if (!response.ok) {
        throw new Error(
          `Source ${quotedId}: ${endpoint} answered HTTP ${response.status}${response.statusText === '' ? '' : ` ${response.statusText}`}.`
        );
      }
      let body: unknown;
      try {
        body = await response.json();
      } catch (cause) {
        throw new Error(
          `Source ${quotedId}: the answer from ${endpoint} is not valid JSON (${describeCause(cause)}).`,
          { cause }
        );
      }
      const parsed: Result<Raw> = options.parseBody(body);
      if (!parsed.ok) {
        throw new Error(
          `Source ${quotedId}: the answer from ${endpoint} was not what was expected: ${parsed.error}`
        );
      }
      return parsed.value;
    },
  };
  return options.scope === undefined
    ? source
    : { ...source, scope: options.scope };
}
