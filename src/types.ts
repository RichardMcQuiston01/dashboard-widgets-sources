/**
 * The parts of `fetch`, `WebSocket` and `EventSource` this package uses,
 * declared structurally so the library needs no DOM or Node types, and so a
 * test (or a runtime without one of them, such as Node before 22 without a
 * WebSocket) can pass its own. The real globals fit these shapes.
 */

/** The response members the transports read. */
export interface ResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly statusText: string;
  json(): Promise<unknown>;
  text(): Promise<string>;
}

/** What the transports pass to `fetch`. */
export interface RequestInitLike {
  readonly signal: AbortSignal;
  readonly headers?: Readonly<Record<string, string>>;
}

/** `fetch`, as far as this package needs it. */
export type FetchLike = (
  url: string,
  init: RequestInitLike
) => Promise<ResponseLike>;

/** A listener gets the raw event; the transports narrow it themselves. */
export type EventListenerLike = (event: unknown) => void;

/** A `WebSocket`, as far as this package needs it. */
export interface WebSocketLike {
  addEventListener(type: string, listener: EventListenerLike): void;
  send(data: string): void;
  close(): void;
}

/** The `WebSocket` constructor. */
export interface WebSocketConstructor {
  new (url: string, protocols?: string | string[]): WebSocketLike;
}

/** An `EventSource`, as far as this package needs it. */
export interface EventSourceLike {
  addEventListener(type: string, listener: EventListenerLike): void;
  close(): void;
}

/** The `EventSource` constructor. */
export interface EventSourceConstructor {
  new (url: string, init?: { withCredentials?: boolean }): EventSourceLike;
}

/** Looks up a standard global at start time, so importing never touches it. */
export function lookupGlobal<T>(name: string): T | undefined {
  const value: unknown = (globalThis as Record<string, unknown>)[name];
  return value === undefined || value === null ? undefined : (value as T);
}
