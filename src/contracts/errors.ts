/**
 * Provider error model. Implementations throw ProviderError; the runner decides
 * whether to retry (throttled, transient) or record coverage (access-denied, not-found).
 */
export type ProviderErrorKind = 'throttled' | 'transient' | 'access-denied' | 'not-found' | 'invalid' | 'fatal';

export class ProviderError extends Error {
  public readonly kind: ProviderErrorKind;
  public readonly status?: number;
  /** From Retry-After, when the server supplied one. */
  public readonly retryAfterMs?: number;
  public readonly url?: string;

  constructor(kind: ProviderErrorKind, message: string, init?: { status?: number; retryAfterMs?: number; url?: string }) {
    super(message);
    // Restore prototype chain for ES5 targets.
    Object.setPrototypeOf(this, ProviderError.prototype);
    this.name = 'ProviderError';
    this.kind = kind;
    this.status = init && init.status;
    this.retryAfterMs = init && init.retryAfterMs;
    this.url = init && init.url;
  }
}

export function isProviderError(e: unknown): e is ProviderError {
  return e instanceof ProviderError || (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'ProviderError');
}

/** Scope enforcement refusal (A4): the runner throws this for any URL outside the allow-list. */
export class ScopeViolationError extends Error {
  public readonly url: string;
  constructor(url: string) {
    super('Refused: ' + url + ' is outside the configured scan scope.');
    Object.setPrototypeOf(this, ScopeViolationError.prototype);
    this.name = 'ScopeViolationError';
    this.url = url;
  }
}
