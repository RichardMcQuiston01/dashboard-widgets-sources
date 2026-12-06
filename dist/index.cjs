'use strict';

// src/backoff.ts
var DEFAULT_BACKOFF = {
  initialMs: 1e3,
  maxMs: 3e4,
  factor: 2,
  jitter: 0.2
};
function pick(value, fallback, isValid) {
  return value !== void 0 && Number.isFinite(value) && isValid(value) ? value : fallback;
}
function backoffDelay(attempt, options = {}, random = Math.random) {
  const initialMs = pick(
    options.initialMs,
    DEFAULT_BACKOFF.initialMs,
    (candidate) => candidate >= 0
  );
  const maxMs = pick(
    options.maxMs,
    DEFAULT_BACKOFF.maxMs,
    (candidate) => candidate >= 0
  );
  const factor = pick(
    options.factor,
    DEFAULT_BACKOFF.factor,
    (candidate) => candidate >= 1
  );
  const jitter = pick(
    options.jitter,
    DEFAULT_BACKOFF.jitter,
    (candidate) => candidate >= 0 && candidate <= 1
  );
  const safeAttempt = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  const grown = Math.min(maxMs, initialMs * factor ** safeAttempt);
  const spread = grown * jitter * (random() * 2 - 1);
  return Math.max(0, Math.min(maxMs, Math.round(grown + spread)));
}

// src/endpoint.ts
function describeEndpoint(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return "(a URL that could not be parsed)";
  }
}

// src/result.ts
function ok(value) {
  return { ok: true, value };
}
function err(error) {
  return { ok: false, error };
}
function describeCause(cause) {
  if (cause instanceof Error) return cause.message;
  if (typeof cause === "string") return cause;
  try {
    return JSON.stringify(cause) ?? String(cause);
  } catch {
    return String(cause);
  }
}

// src/message.ts
function parseJsonMessage(data) {
  if (typeof data !== "string") {
    return err(
      `expected a text message but received ${describeKind(data)}; pass a \`parse\` function to read other kinds`
    );
  }
  try {
    return ok(JSON.parse(data));
  } catch (cause) {
    return err(`the message is not valid JSON (${describeCause(cause)})`);
  }
}
function describeKind(data) {
  if (data === null) return "null";
  if (data === void 0) return "nothing";
  if (typeof data === "object") {
    const name = data.constructor?.name;
    return typeof name === "string" ? `a ${name}` : "an object";
  }
  return `a ${typeof data}`;
}

// src/feed.ts
function parseOf(options) {
  const given = options.parse;
  return given ?? parseJsonMessage;
}
function closeQuietly(close) {
  try {
    close?.();
  } catch {
  }
}
function runFeed(spec) {
  const { handlers, label } = spec;
  let stopped = false;
  let connected = false;
  let attempt = 0;
  let connectionId = 0;
  let closeCurrent;
  let retryTimer;
  let previous;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    connectionId += 1;
    if (retryTimer !== void 0) {
      clearTimeout(retryTimer);
      retryTimer = void 0;
    }
    const close = closeCurrent;
    closeCurrent = void 0;
    closeQuietly(close);
  };
  const deliver = (data) => {
    let payload;
    try {
      const parsed = spec.parse(data);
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
    if (payload === void 0) return;
    previous = payload;
    handlers.emit(payload);
  };
  const dropped = (cause) => {
    connectionId += 1;
    connected = false;
    const close = closeCurrent;
    closeCurrent = void 0;
    closeQuietly(close);
    if (spec.reconnect === false) {
      handlers.status("closed");
      handlers.fail(new Error(`${label}: ${cause}; not reconnecting`));
      return;
    }
    handlers.status("reconnecting");
    handlers.fail(new Error(`${label}: ${cause}; reconnecting`));
    const delayMs = backoffDelay(attempt, spec.reconnect);
    attempt += 1;
    retryTimer = setTimeout(() => {
      retryTimer = void 0;
      start();
    }, delayMs);
  };
  const start = () => {
    if (stopped) return;
    connectionId += 1;
    const id = connectionId;
    const isCurrent = () => !stopped && id === connectionId;
    const events = {
      open: () => {
        if (!isCurrent()) return;
        attempt = 0;
        if (!connected) {
          connected = true;
          handlers.status("connected");
        }
      },
      data: (data) => {
        if (isCurrent()) deliver(data);
      },
      close: (cause) => {
        if (isCurrent()) dropped(cause);
      }
    };
    let closer;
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
  handlers.signal.addEventListener("abort", stop, { once: true });
  start();
  return stop;
}

// src/types.ts
function lookupGlobal(name) {
  const value = globalThis[name];
  return value === void 0 || value === null ? void 0 : value;
}

// src/http.ts
function httpJsonSource(options) {
  const quotedId = JSON.stringify(options.id);
  const source = {
    id: options.id,
    async load(context, providerOptions) {
      const fetchImpl = options.fetch ?? lookupGlobal("fetch");
      if (fetchImpl === void 0) {
        throw new Error(
          `Source ${quotedId}: no fetch is available in this runtime. Pass the \`fetch\` option.`
        );
      }
      const url = typeof options.url === "string" ? options.url : options.url(context, providerOptions);
      const endpoint = describeEndpoint(url);
      const custom = typeof options.headers === "function" ? options.headers(context, providerOptions) : options.headers;
      let response;
      try {
        response = await fetchImpl(url, {
          signal: providerOptions.signal,
          headers: { accept: "application/json", ...custom }
        });
      } catch (cause) {
        throw new Error(
          `Source ${quotedId}: the request to ${endpoint} failed (${describeCause(cause)}).`,
          { cause }
        );
      }
      if (!response.ok) {
        throw new Error(
          `Source ${quotedId}: ${endpoint} answered HTTP ${response.status}${response.statusText === "" ? "" : ` ${response.statusText}`}.`
        );
      }
      let body;
      try {
        body = await response.json();
      } catch (cause) {
        throw new Error(
          `Source ${quotedId}: the answer from ${endpoint} is not valid JSON (${describeCause(cause)}).`,
          { cause }
        );
      }
      const parsed = options.parseBody(body);
      if (!parsed.ok) {
        throw new Error(
          `Source ${quotedId}: the answer from ${endpoint} was not what was expected: ${parsed.error}`
        );
      }
      return parsed.value;
    }
  };
  return options.scope === void 0 ? source : { ...source, scope: options.scope };
}

// src/poll.ts
function pollingStream(options) {
  return (context, definition, handlers) => {
    const quotedKey = JSON.stringify(definition.key);
    const fetchImpl = options.fetch ?? lookupGlobal("fetch");
    if (fetchImpl === void 0) {
      throw new Error(
        `pollingStream for widget ${quotedKey}: no fetch is available in this runtime. Pass the \`fetch\` option.`
      );
    }
    if (!Number.isFinite(options.intervalMs) || options.intervalMs <= 0) {
      throw new Error(
        `pollingStream for widget ${quotedKey}: intervalMs must be a positive number of milliseconds, but it is ${String(options.intervalMs)}.`
      );
    }
    const url = typeof options.url === "string" ? options.url : options.url(context, definition, handlers);
    const endpoint = describeEndpoint(url);
    return runFeed({
      context,
      definition,
      handlers,
      label: `Polling feed for widget ${quotedKey} (${endpoint})`,
      parse: parseOf(options),
      toPayload: options.toPayload,
      reconnect: options.reconnect,
      connect: (events) => {
        const controller = new AbortController();
        let timer;
        const poll = async () => {
          try {
            const headers = typeof options.headers === "function" ? options.headers(context, definition) : options.headers;
            const response = await fetchImpl(
              url,
              headers === void 0 ? { signal: controller.signal } : { signal: controller.signal, headers }
            );
            if (!response.ok) {
              throw new Error(
                `HTTP ${response.status}${response.statusText === "" ? "" : ` ${response.statusText}`}`
              );
            }
            const body = await response.text();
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
          if (timer !== void 0) clearTimeout(timer);
        };
      }
    });
  };
}

// src/sse.ts
function readData(event) {
  return typeof event === "object" && event !== null && "data" in event ? event.data : void 0;
}
function serverSentEventsStream(options) {
  return (context, definition, handlers) => {
    const EventSourceImpl = options.eventSource ?? lookupGlobal("EventSource");
    if (EventSourceImpl === void 0) {
      throw new Error(
        `serverSentEventsStream for widget ${JSON.stringify(definition.key)}: no EventSource is available in this runtime. Pass the \`eventSource\` option (Node needs the "eventsource" package).`
      );
    }
    const url = typeof options.url === "string" ? options.url : options.url(context, definition, handlers);
    const eventNames = [
      "message",
      ...options.eventNames ?? []
    ];
    return runFeed({
      context,
      definition,
      handlers,
      label: `Server-Sent Events feed for widget ${JSON.stringify(definition.key)} (${describeEndpoint(url)})`,
      parse: parseOf(options),
      toPayload: options.toPayload,
      reconnect: options.reconnect,
      connect: (events) => {
        const source = options.withCredentials === true ? new EventSourceImpl(url, { withCredentials: true }) : new EventSourceImpl(url);
        source.addEventListener("open", () => events.open());
        for (const eventName of eventNames) {
          source.addEventListener(
            eventName,
            (event) => events.data(readData(event))
          );
        }
        source.addEventListener(
          "error",
          () => events.close("the connection failed")
        );
        return () => source.close();
      }
    });
  };
}

// src/websocket.ts
function readData2(event) {
  return typeof event === "object" && event !== null && "data" in event ? event.data : void 0;
}
function describeClose(event) {
  const details = typeof event === "object" && event !== null ? event : {};
  const code = typeof details.code === "number" ? ` with code ${details.code}` : "";
  const reason = typeof details.reason === "string" && details.reason !== "" ? ` (${details.reason})` : "";
  return `the connection closed${code}${reason}`;
}
function webSocketStream(options) {
  return (context, definition, handlers) => {
    const WebSocketImpl = options.webSocket ?? lookupGlobal("WebSocket");
    if (WebSocketImpl === void 0) {
      throw new Error(
        `webSocketStream for widget ${JSON.stringify(definition.key)}: no WebSocket is available in this runtime. Pass the \`webSocket\` option (Node before 22 needs the "ws" package).`
      );
    }
    const url = typeof options.url === "string" ? options.url : options.url(context, definition, handlers);
    const subscription = typeof options.subscribe === "function" ? options.subscribe(context, definition, handlers) : options.subscribe;
    const protocols = options.protocols === void 0 ? void 0 : typeof options.protocols === "string" ? options.protocols : [...options.protocols];
    return runFeed({
      context,
      definition,
      handlers,
      label: `WebSocket feed for widget ${JSON.stringify(definition.key)} (${describeEndpoint(url)})`,
      parse: parseOf(options),
      toPayload: options.toPayload,
      reconnect: options.reconnect,
      connect: (events) => {
        const socket = protocols === void 0 ? new WebSocketImpl(url) : new WebSocketImpl(url, protocols);
        socket.addEventListener("open", () => {
          if (subscription !== void 0) socket.send(subscription);
          events.open();
        });
        socket.addEventListener(
          "message",
          (event) => events.data(readData2(event))
        );
        socket.addEventListener(
          "close",
          (event) => events.close(describeClose(event))
        );
        return () => socket.close();
      }
    });
  };
}

exports.DEFAULT_BACKOFF = DEFAULT_BACKOFF;
exports.backoffDelay = backoffDelay;
exports.describeEndpoint = describeEndpoint;
exports.err = err;
exports.httpJsonSource = httpJsonSource;
exports.ok = ok;
exports.parseJsonMessage = parseJsonMessage;
exports.pollingStream = pollingStream;
exports.serverSentEventsStream = serverSentEventsStream;
exports.webSocketStream = webSocketStream;
//# sourceMappingURL=index.cjs.map
//# sourceMappingURL=index.cjs.map