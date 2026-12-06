/**
 * Ready-made data transports for `@richardmcquiston01/dashboard-widgets-toolkit`.
 * The streams plug into the loader's `streams` option and `httpJsonSource` into
 * `defineAdapter`. The toolkit itself never opens a connection; these do.
 */

export {
  backoffDelay,
  DEFAULT_BACKOFF,
  type BackoffOptions,
} from './backoff.js';
export { describeEndpoint } from './endpoint.js';
export {
  type ConnectionEvents,
  type FeedOptions,
  type ParseOption,
  type ToPayload,
} from './feed.js';
export { httpJsonSource, type HttpJsonSourceOptions } from './http.js';
export { parseJsonMessage } from './message.js';
export { pollingStream, type PollingStreamOptions } from './poll.js';
export { err, ok, type Result } from './result.js';
export {
  serverSentEventsStream,
  type ServerSentEventsStreamOptions,
} from './sse.js';
export type {
  EventListenerLike,
  EventSourceConstructor,
  EventSourceLike,
  FetchLike,
  RequestInitLike,
  ResponseLike,
  WebSocketConstructor,
  WebSocketLike,
} from './types.js';
export { webSocketStream, type WebSocketStreamOptions } from './websocket.js';
