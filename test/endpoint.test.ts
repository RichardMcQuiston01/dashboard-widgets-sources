import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { describeEndpoint } from '../src/endpoint.js';
import { parseJsonMessage } from '../src/message.js';

void describe('describeEndpoint', () => {
  it('keeps the scheme, host and path', () => {
    assert.equal(
      describeEndpoint('wss://feed.example.com:8443/live/orders'),
      'wss://feed.example.com:8443/live/orders'
    );
  });

  it('drops the query string, fragment and credentials', () => {
    const described: string = describeEndpoint(
      'https://user:hunter2@api.example.com/v1/orders?token=SECRET#frag'
    );
    assert.equal(described, 'https://api.example.com/v1/orders');
    assert.ok(!described.includes('SECRET'));
    assert.ok(!described.includes('hunter2'));
  });

  it('does not echo a URL it cannot parse', () => {
    const described: string = describeEndpoint('not a url?token=SECRET');
    assert.ok(!described.includes('SECRET'));
  });
});

void describe('parseJsonMessage', () => {
  it('parses JSON text', () => {
    const parsed = parseJsonMessage('{"total":3}');
    assert.deepEqual(parsed, { ok: true, value: { total: 3 } });
  });

  it('reports text that is not JSON', () => {
    const parsed = parseJsonMessage('{nope');
    assert.ok(!parsed.ok);
    assert.match(parsed.ok ? '' : parsed.error, /not valid JSON/);
  });

  it('says what a non-text message was', () => {
    const parsed = parseJsonMessage(new Uint8Array([1, 2]));
    assert.ok(!parsed.ok);
    assert.match(parsed.ok ? '' : parsed.error, /a Uint8Array/);
    assert.match(parsed.ok ? '' : parsed.error, /`parse`/);
  });
});
