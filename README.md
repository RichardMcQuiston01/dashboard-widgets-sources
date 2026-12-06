# dashboard-widgets-sources

- Author: [Richard McQuiston](mailto:richard.mcquiston01@gmail.com)
- Website: https://richardmcquiston.com/

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/P1V529Z7ZP)

## Table of Contents

| [Overview](#overview) | [Getting Started](#getting-started) | [Buy Me a Coffee](#buy-me-a-coffee) | [License](#license) | [Copyright](#copyright) |

## Overview

Ready-made data transports (WebSocket, Server-Sent Events, HTTP polling) for @richardmcquiston01/dashboard-widgets-toolkit streams and providers.

[Back to Top](#table-of-contents)

## Getting Started

### Prerequisites

- `@richardmcquiston01/dashboard-widgets-toolkit` 0.40.1 or newer (a peer
  dependency; this package only imports its types).
- A runtime with `fetch` (all transports except WebSocket and SSE), `WebSocket`
  and `EventSource`. Node has no `EventSource`, and Node before 22 has no
  `WebSocket`: pass the `eventsource` or `ws` class through the `eventSource` /
  `webSocket` option.

### Installation

```bash
bun add @richardmcquiston01/dashboard-widgets-sources
# or: npm install @richardmcquiston01/dashboard-widgets-sources
```

### Usage

Every stream is a toolkit `WidgetStream`. Give it to `useWidgets`,
`createWidgetLoader` or `bindProviders` under the widget's key. A message goes
through `parse` (JSON by default) and `toPayload`, which turns it into the
widget's data. On a drop the stream reconnects with exponential backoff and
reports `reconnecting` then `connected` through `onStreamStatus`. A message it
cannot read keeps the card's last good data and is shown as a failed refresh.

| Export                   | What it is                                    |
| ------------------------ | --------------------------------------------- |
| `webSocketStream`        | Messages from a WebSocket, optional subscribe |
| `serverSentEventsStream` | Messages from an `EventSource`                |
| `pollingStream`          | Asks an HTTP endpoint every `intervalMs`      |
| `httpJsonSource`         | A `DataSource` that GETs JSON, for adapters   |

Error messages name the widget and the endpoint (scheme, host and path) and
never the query string or headers, so a token in a URL is not logged.

### Examples

```ts
import { webSocketStream } from '@richardmcquiston01/dashboard-widgets-sources';

const streams = {
  orders: webSocketStream({
    url: 'wss://example.com/orders',
    subscribe: JSON.stringify({ subscribe: 'orders' }),
    toPayload: (message) => ({
      kind: 'TEXT',
      value: String((message as { total: number }).total),
      label: 'Orders today',
    }),
  }),
};

const loader = createWidgetLoader({ definitions, providers, streams, context });
```

```ts
import { defineAdapter } from '@richardmcquiston01/dashboard-widgets-toolkit/core';
import {
  err,
  httpJsonSource,
  ok,
} from '@richardmcquiston01/dashboard-widgets-sources';

const source = httpJsonSource({
  id: 'sales',
  url: 'https://example.com/api/sales',
  parseBody: (body) =>
    Array.isArray(body) ? ok(body as number[]) : err('expected an array'),
});

// Pair it with a mapper: defineAdapter({ source, toPayload: ... })
```

[Back to Top](#table-of-contents)

## Buy Me a Coffee

If this app, code, or repository has helped you or someone you know, please consider donating. I appreciate any help to offset the costs of development and/or AI Credits.

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/P1V529Z7ZP)

[Back to Top](#table-of-contents)

## License

Apache 2

[Back to Top](#table-of-contents)

## Copyright

(c)2026 Richard McQuiston. All rights reserved.

[Back to Top](#table-of-contents)
