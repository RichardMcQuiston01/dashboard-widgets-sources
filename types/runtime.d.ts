/**
 * Minimal global declarations for the library.
 *
 * The source compiles with `lib: ["ES2023"]` and `types: []` (no DOM, no Node
 * types) but needs `AbortSignal`, `AbortController`, `URL` and timers, which
 * every supported runtime provides (Node 18+, Bun, Deno, browsers). Only the
 * members the library uses are declared. This file is included by
 * `tsconfig.json` alone; the test compilation loads the real Node
 * declarations.
 */

interface AbortSignal {
  readonly aborted: boolean;
  readonly reason: unknown;
  addEventListener(
    type: 'abort',
    listener: () => void,
    options?: { once?: boolean }
  ): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

interface AbortController {
  readonly signal: AbortSignal;
  abort(reason?: unknown): void;
}

declare const AbortController: {
  new (): AbortController;
};

interface URL {
  readonly protocol: string;
  readonly host: string;
  readonly pathname: string;
}

declare const URL: {
  new (input: string): URL;
};

declare function setTimeout(handler: () => void, timeoutMs?: number): unknown;
declare function clearTimeout(handle: unknown): void;
