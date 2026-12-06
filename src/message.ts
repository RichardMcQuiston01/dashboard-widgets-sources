import { describeCause, err, ok, type Result } from './result.js';

/**
 * The default `parse`: JSON text in, the parsed value out. Anything that is
 * not a string (a binary frame) or not valid JSON is an error that says so,
 * so the card keeps its last good data and the next good message recovers.
 */
export function parseJsonMessage(data: unknown): Result<unknown> {
  if (typeof data !== 'string') {
    return err(
      `expected a text message but received ${describeKind(data)}; pass a \`parse\` function to read other kinds`
    );
  }
  try {
    return ok(JSON.parse(data) as unknown);
  } catch (cause) {
    return err(`the message is not valid JSON (${describeCause(cause)})`);
  }
}

function describeKind(data: unknown): string {
  if (data === null) return 'null';
  if (data === undefined) return 'nothing';
  if (typeof data === 'object') {
    const name: unknown = (data as { constructor?: { name?: unknown } })
      .constructor?.name;
    return typeof name === 'string' ? `a ${name}` : 'an object';
  }
  return `a ${typeof data}`;
}
