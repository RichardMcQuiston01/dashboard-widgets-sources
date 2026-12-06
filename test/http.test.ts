import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type {
  DataSource,
  ProviderOptions,
  WidgetContext,
} from '@richardmcquiston01/dashboard-widgets-toolkit/core';

import { httpJsonSource } from '../src/http.js';
import { err, ok } from '../src/result.js';
import type { FetchLike, ResponseLike } from '../src/types.js';

const providerOptions: ProviderOptions = {
  signal: new AbortController().signal,
} as ProviderOptions;

function reply(body: unknown, status = 200, statusText = ''): ResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    text: () => Promise.resolve(JSON.stringify(body)),
    json: () =>
      typeof body === 'string' && body === '{nope'
        ? Promise.reject(new SyntaxError('Unexpected token'))
        : Promise.resolve(body),
  };
}

interface RegionContext extends WidgetContext {
  readonly region: string;
}

async function run<C extends WidgetContext, Raw>(
  source: DataSource<C, Raw>,
  context: C
): Promise<Raw> {
  return source.load(context, providerOptions);
}

const parseNumbers = (body: unknown) =>
  Array.isArray(body) && body.every((item) => typeof item === 'number')
    ? ok(body as number[])
    : err('expected an array of numbers');

void describe('httpJsonSource', () => {
  it('loads and parses, sending accept and custom headers', async () => {
    let seen: { url: string; headers: unknown; signal: unknown } | undefined;
    const fetchImpl: FetchLike = (url, init) => {
      seen = { url, headers: init?.headers, signal: init?.signal };
      return Promise.resolve(reply([1, 2, 3]));
    };
    const source = httpJsonSource({
      id: 'numbers',
      url: 'https://api.example.com/n',
      headers: { authorization: 'Bearer abc' },
      parseBody: parseNumbers,
      fetch: fetchImpl,
    });
    assert.equal(source.id, 'numbers');
    assert.deepEqual(await run(source, {}), [1, 2, 3]);
    assert.deepEqual(seen?.headers, {
      accept: 'application/json',
      authorization: 'Bearer abc',
    });
    assert.equal(seen?.signal, providerOptions.signal);
  });

  it('names the source and endpoint, never the query, on an HTTP error', async () => {
    const source = httpJsonSource({
      id: 'numbers',
      url: 'https://api.example.com/n?token=SECRET',
      parseBody: parseNumbers,
      fetch: () => Promise.resolve(reply(null, 500, 'Server Error')),
    });
    await assert.rejects(run(source, {}), (error: Error) => {
      assert.match(
        error.message,
        /Source "numbers": https:\/\/api\.example\.com\/n answered HTTP 500 Server Error/
      );
      assert.ok(!error.message.includes('SECRET'));
      return true;
    });
  });

  it('reports invalid JSON, a rejected body and a failed request', async () => {
    const base = {
      id: 'numbers',
      url: 'https://api.example.com/n',
      parseBody: parseNumbers,
    };
    await assert.rejects(
      run(
        httpJsonSource({
          ...base,
          fetch: () => Promise.resolve(reply('{nope')),
        }),
        {}
      ),
      /not valid JSON \(Unexpected token\)/
    );
    await assert.rejects(
      run(
        httpJsonSource({
          ...base,
          fetch: () => Promise.resolve(reply(['a'])),
        }),
        {}
      ),
      /was not what was expected: expected an array of numbers/
    );
    const cause = new Error('connection refused');
    await assert.rejects(
      run(httpJsonSource({ ...base, fetch: () => Promise.reject(cause) }), {}),
      (error: Error) => {
        assert.match(
          error.message,
          /request to .* failed \(connection refused\)/
        );
        assert.equal(error.cause, cause);
        return true;
      }
    );
  });

  it('passes scope through and builds url and headers from the context', async () => {
    let requested = '';
    const source = httpJsonSource<RegionContext, number[]>({
      id: 'numbers',
      url: (context) => `https://api.example.com/${context.region}`,
      headers: (context) => ({ 'x-region': context.region }),
      scope: (context) => context.region,
      parseBody: parseNumbers,
      fetch: (url) => {
        requested = url;
        return Promise.resolve(reply([1]));
      },
    });
    await run(source, { region: 'eu' });
    assert.equal(requested, 'https://api.example.com/eu');
    assert.equal(source.scope?.({ region: 'eu' }, providerOptions), 'eu');
  });
});
