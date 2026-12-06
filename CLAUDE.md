# CLAUDE.md

Project memory for Claude Code. Read this before changing anything.

## What this is

`@richardmcquiston01/dashboard-widgets-sources`: concrete data transports for
`@richardmcquiston01/dashboard-widgets-toolkit`. The toolkit core never does
I/O; this package does. Decision D1 (Option A) in the toolkit's
`docs/design/widget-extensions.md`.

- `webSocketStream`, `serverSentEventsStream`, `pollingStream`: toolkit
  `WidgetStream`s for the `streams` option.
- `httpJsonSource`: a toolkit `DataSource` for `defineAdapter`.

## Layout

```
src/
  index.ts       barrel
  types.ts       structural FetchLike / WebSocketLike / EventSourceLike, lookupGlobal
  feed.ts        runFeed: connect, parse, toPayload, reconnect with backoff
  backoff.ts     BackoffOptions, backoffDelay
  endpoint.ts    describeEndpoint: scheme, host and path only (never the query)
  message.ts     parseJsonMessage
  result.ts      Result re-export, ok, err, describeCause
  websocket.ts  sse.ts  poll.ts  http.ts   the transports
test/            node:test + node:assert, run by bun test; helpers.ts has fakes
types/runtime.d.ts   ambient declarations (no DOM or Node types in src)
```

## Rules

- Bun only (`bun install`, `bun run <script>`, `bunx`); never `npm`/`npx`
  locally. `bun.lock` is committed. `npm publish` appears only in the release
  workflow, for provenance.
- Scripts: `typecheck`, `lint`, `format`, `format:check`, `test`, `build`,
  `changeset`, `version-packages`.
- Dual ESM + CommonJS output with declarations for every entry. Check
  `require()` under Node and an ESM import before releasing.
- `src/` has no DOM or Node types. Platform APIs (`fetch`, `WebSocket`,
  `EventSource`) are structural types, looked up lazily on `globalThis` and
  injectable through options, so tests need no network.
- The toolkit is a type-only peer dependency (`>=0.40.1`): import types only.
  Add no runtime dependency without discussing it.
- Error messages name the widget key or source id and the endpoint
  (`describeEndpoint`), never the query string, headers or credentials.
- Functions return values the caller checks (`Result`); `throw` is for
  programmer error (a missing `WebSocket`, a bad `intervalMs`).
- Strict TypeScript (`~6.0.2`), Google TypeScript Style Guide, descriptive
  camelCase, typed locals.
- Never write credentials or tokens into source, logs or committed files.

## Git and releases

- `dev` is the integration branch; branch features off `dev` and open PRs
  into `dev`, never `main`. Each user-facing change gets a changeset.
- Release: on `dev` run `bun run version-packages`, merge `dev` → `main`, tag
  `main` with `vX.Y.Z` matching `package.json`. The Release workflow (secret
  `NPM_TOKEN`) builds, tests and publishes with provenance.
