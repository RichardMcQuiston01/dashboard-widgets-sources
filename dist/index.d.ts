import { Result, WidgetContext, WidgetDefinition, WidgetPayload, ProviderOptions, DataSource, StreamHandlers, WidgetStream } from '@richardmcquiston01/dashboard-widgets-toolkit/core';
export { Result } from '@richardmcquiston01/dashboard-widgets-toolkit/core';

/**
 * Reconnect delays: exponential growth from `initialMs` by `factor`, capped
 * at `maxMs`, with a random spread (`jitter`) so many dashboards that lose a
 * server together do not all come back in the same instant.
 */
interface BackoffOptions {
    /** Delay before the first retry. Default 1000. */
    readonly initialMs?: number;
    /** The longest delay. Default 30000. */
    readonly maxMs?: number;
    /** Growth per failed attempt, at least 1. Default 2. */
    readonly factor?: number;
    /** Fraction of the delay to add or remove at random, 0 to 1. Default 0.2. */
    readonly jitter?: number;
}
declare const DEFAULT_BACKOFF: {
    readonly initialMs: 1000;
    readonly maxMs: 30000;
    readonly factor: 2;
    readonly jitter: 0.2;
};
/**
 * The delay before retry number `attempt` (0 for the first). A setting that
 * is missing, not a number or out of range falls back to its default, so a
 * typo in a config cannot turn into a tight reconnect loop.
 */
declare function backoffDelay(attempt: number, options?: BackoffOptions, random?: () => number): number;

/**
 * Names an endpoint for an error message without leaking secrets. A URL often
 * carries a token in its query string or credentials before the host, so only
 * the scheme, host and path are ever written into a message.
 */
declare function describeEndpoint(url: string): string;

/**
 * Functions in this package return a `Result` rather than throwing, so the
 * caller has to look at the outcome. The type is the toolkit's own, so a
 * `parse` function written here fits anywhere the toolkit takes one.
 */

/** A successful result. */
declare function ok<T>(value: T): Result<T>;
/** A failed result; `error` should say what was wrong and where. */
declare function err(error: string): Result<never>;

/**
 * The part every streaming transport shares: turn a connection's events into
 * `emit` / `fail` / `status` calls on the toolkit's stream handlers, and
 * reconnect with backoff when the connection drops. A transport only says how
 * to open one connection; it does not manage retries.
 */

/** What a connection reports back to the feed. */
interface ConnectionEvents {
    /** The connection is up. Resets the retry count. */
    open(): void;
    /** A message arrived (text for most transports). */
    data(data: unknown): void;
    /** The connection ended or failed; `cause` says why, for the card. */
    close(cause: string): void;
}
/**
 * Turns a parsed message into the widget's new payload, or `undefined` to
 * ignore it (a heartbeat, a message for another widget). `previous` is the
 * payload this stream last emitted, so a table can add a row to the rows it
 * already has; it survives a reconnect. A throw is reported as a failed
 * message and the stream carries on.
 */
type ToPayload<C extends WidgetContext, Message> = (message: Message, context: C, definition: WidgetDefinition, previous: WidgetPayload | undefined) => WidgetPayload | undefined;
/**
 * `parse` is optional only while the message type is `unknown`, because the
 * default reads JSON and cannot promise anything more. Name a message type and
 * `parse` becomes required, and has to check the shape.
 */
type ParseOption<Message> = unknown extends Message ? {
    /** Reads one message. Default: JSON text, as `unknown`. */
    readonly parse?: (data: unknown) => Result<Message>;
} : {
    /** Reads and checks one message. */
    readonly parse: (data: unknown) => Result<Message>;
};
/** Settings every streaming transport takes. */
type FeedOptions<C extends WidgetContext, Message> = ParseOption<Message> & {
    /** Builds the widget's payload from a message. */
    readonly toPayload: ToPayload<C, Message>;
    /**
     * How to retry after a drop, or `false` to give up (the card reports
     * `closed`). Default: exponential backoff from one second to thirty.
     */
    readonly reconnect?: BackoffOptions | false;
};

/**
 * The parts of `fetch`, `WebSocket` and `EventSource` this package uses,
 * declared structurally so the library needs no DOM or Node types, and so a
 * test (or a runtime without one of them, such as Node before 22 without a
 * WebSocket) can pass its own. The real globals fit these shapes.
 */
/** The response members the transports read. */
interface ResponseLike {
    readonly ok: boolean;
    readonly status: number;
    readonly statusText: string;
    json(): Promise<unknown>;
    text(): Promise<string>;
}
/** What the transports pass to `fetch`. */
interface RequestInitLike {
    readonly signal: AbortSignal;
    readonly headers?: Readonly<Record<string, string>>;
}
/** `fetch`, as far as this package needs it. */
type FetchLike = (url: string, init: RequestInitLike) => Promise<ResponseLike>;
/** A listener gets the raw event; the transports narrow it themselves. */
type EventListenerLike = (event: unknown) => void;
/** A `WebSocket`, as far as this package needs it. */
interface WebSocketLike {
    addEventListener(type: string, listener: EventListenerLike): void;
    send(data: string): void;
    close(): void;
}
/** The `WebSocket` constructor. */
interface WebSocketConstructor {
    new (url: string, protocols?: string | string[]): WebSocketLike;
}
/** An `EventSource`, as far as this package needs it. */
interface EventSourceLike {
    addEventListener(type: string, listener: EventListenerLike): void;
    close(): void;
}
/** The `EventSource` constructor. */
interface EventSourceConstructor {
    new (url: string, init?: {
        withCredentials?: boolean;
    }): EventSourceLike;
}

/** Settings for `httpJsonSource`. */
interface HttpJsonSourceOptions<C extends WidgetContext, Raw> {
    /** Names the source (see `DataSource.id`); also named in error messages. */
    readonly id: string;
    /** The address, or a function that builds it from the context and options. */
    readonly url: string | ((context: C, options: ProviderOptions) => string);
    /**
     * Request headers, or a function that builds them. Sent as given and never
     * written into error messages.
     */
    readonly headers?: Readonly<Record<string, string>> | ((context: C, options: ProviderOptions) => Readonly<Record<string, string>>);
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
declare function httpJsonSource<C extends WidgetContext, Raw>(options: HttpJsonSourceOptions<C, Raw>): DataSource<C, Raw>;

/**
 * The default `parse`: JSON text in, the parsed value out. Anything that is
 * not a string (a binary frame) or not valid JSON is an error that says so,
 * so the card keeps its last good data and the next good message recovers.
 */
declare function parseJsonMessage(data: unknown): Result<unknown>;

/** Settings for `pollingStream`. */
type PollingStreamOptions<C extends WidgetContext, Message = unknown> = FeedOptions<C, Message> & {
    /** The address, or a function that builds it from the widget. */
    readonly url: string | ((context: C, definition: WidgetDefinition, handlers: StreamHandlers) => string);
    /** Milliseconds between the end of one request and the start of the next. */
    readonly intervalMs: number;
    /**
     * Request headers, or a function that builds them (an `Authorization`
     * header from the signed-in user, say). Never written into error messages.
     */
    readonly headers?: Readonly<Record<string, string>> | ((context: C, definition: WidgetDefinition) => Readonly<Record<string, string>>);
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
declare function pollingStream<C extends WidgetContext, Message = unknown>(options: PollingStreamOptions<C, Message>): WidgetStream<C>;

/** Settings for `serverSentEventsStream`. */
type ServerSentEventsStreamOptions<C extends WidgetContext, Message = unknown> = FeedOptions<C, Message> & {
    /** The address, or a function that builds it from the widget. */
    readonly url: string | ((context: C, definition: WidgetDefinition, handlers: StreamHandlers) => string);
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
/**
 * A live feed over Server-Sent Events, for the toolkit's `streams` option.
 * Messages go through `parse` (JSON by default) and `toPayload`. On an error
 * the connection is closed and reopened with this package's backoff, instead
 * of the browser's own retry, so every transport reports `reconnecting` and
 * `connected` the same way. A reopened connection does not send
 * `Last-Event-ID`, so a server that resumes from it will start from the
 * latest event instead.
 */
declare function serverSentEventsStream<C extends WidgetContext, Message = unknown>(options: ServerSentEventsStreamOptions<C, Message>): WidgetStream<C>;

/** Settings for `webSocketStream`. */
type WebSocketStreamOptions<C extends WidgetContext, Message = unknown> = FeedOptions<C, Message> & {
    /**
     * The `ws://` or `wss://` address, or a function that builds it from the
     * widget (so a widget option can choose the channel). Keep a token out of
     * the query string when the server allows it; error messages never include
     * the query either way.
     */
    readonly url: string | ((context: C, definition: WidgetDefinition, handlers: StreamHandlers) => string);
    /** WebSocket subprotocols to offer. */
    readonly protocols?: string | readonly string[];
    /**
     * The text to send once the socket opens (a subscribe request), or a
     * function that builds it. Return `undefined` to send nothing.
     */
    readonly subscribe?: string | ((context: C, definition: WidgetDefinition, handlers: StreamHandlers) => string | undefined);
    /**
     * The `WebSocket` constructor. Default: the global one. Pass the `ws`
     * package's class on Node before 22, or a fake in a test.
     */
    readonly webSocket?: WebSocketConstructor;
};
/**
 * A live feed over a WebSocket, for the toolkit's `streams` option. Every text
 * message goes through `parse` (JSON by default) and `toPayload`; a message
 * that fails either keeps the card's last good data and the next good one
 * recovers it. When the socket drops it reconnects with backoff and reports
 * `reconnecting` then `connected` through `onStreamStatus`.
 */
declare function webSocketStream<C extends WidgetContext, Message = unknown>(options: WebSocketStreamOptions<C, Message>): WidgetStream<C>;

export { type BackoffOptions, type ConnectionEvents, DEFAULT_BACKOFF, type EventListenerLike, type EventSourceConstructor, type EventSourceLike, type FeedOptions, type FetchLike, type HttpJsonSourceOptions, type ParseOption, type PollingStreamOptions, type RequestInitLike, type ResponseLike, type ServerSentEventsStreamOptions, type ToPayload, type WebSocketConstructor, type WebSocketLike, type WebSocketStreamOptions, backoffDelay, describeEndpoint, err, httpJsonSource, ok, parseJsonMessage, pollingStream, serverSentEventsStream, webSocketStream };
