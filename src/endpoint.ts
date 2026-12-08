/**
 * Names an endpoint for an error message without leaking secrets. A URL often
 * carries a token in its query string or credentials before the host, so only
 * the scheme, host and path are ever written into a message.
 */

export function describeEndpoint(url: string): string {
  try {
    const parsed: URL = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return '(a URL that could not be parsed)';
  }
}
