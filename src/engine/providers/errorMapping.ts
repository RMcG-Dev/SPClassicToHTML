import { ProviderError } from '../../contracts';

/**
 * Parse a Retry-After header value (delta seconds or an HTTP date) into milliseconds.
 * Returns undefined when the value is missing or unreadable. Never negative.
 */
export function parseRetryAfter(value: string | undefined, nowMs: number): number | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.round(parseFloat(trimmed) * 1000);
  }
  const at = Date.parse(trimmed);
  if (isNaN(at)) return undefined;
  return Math.max(0, at - nowMs);
}

/**
 * Map an HTTP error status to a ProviderError (D-007: providers do not retry).
 * 429 and 503 are throttling; 401 and 403 access denied; 404 not found; 400 invalid;
 * any other status (5xx and unexpected codes) is treated as transient.
 */
export function providerErrorFromStatus(
  status: number,
  retryAfterHeader: string | undefined,
  url: string,
  nowMs: number
): ProviderError {
  if (status === 429 || status === 503) {
    return new ProviderError('throttled', 'SharePoint asked the scan to slow down (HTTP ' + status + ').', {
      status,
      url,
      retryAfterMs: parseRetryAfter(retryAfterHeader, nowMs)
    });
  }
  if (status === 401 || status === 403) {
    return new ProviderError(
      'access-denied',
      'The signed-in account does not have permission to read this resource (HTTP ' + status + ').',
      { status, url }
    );
  }
  if (status === 404) {
    return new ProviderError('not-found', 'The requested resource was not found (HTTP 404).', {
      status,
      url
    });
  }
  if (status === 400) {
    return new ProviderError('invalid', 'SharePoint rejected the request as invalid (HTTP 400).', {
      status,
      url
    });
  }
  return new ProviderError('transient', 'SharePoint returned a temporary error (HTTP ' + status + ').', {
    status,
    url
  });
}
