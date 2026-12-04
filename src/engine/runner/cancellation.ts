import type { ICancellationSignal } from '../../contracts';

/** Thrown when work stops because the run was cancelled. */
export class CancelledError extends Error {
  public constructor(message?: string) {
    super(message || 'The scan was cancelled.');
    Object.setPrototypeOf(this, CancelledError.prototype);
    this.name = 'CancelledError';
  }
}

export function isCancelledError(e: unknown): e is CancelledError {
  return (
    e instanceof CancelledError ||
    (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'CancelledError')
  );
}

/** A cancellation signal the runner controls (compatible with AbortSignal's shape). */
export class CancellationSource {
  private _aborted: boolean = false;
  private readonly _listeners: Array<() => void> = [];

  public readonly signal: ICancellationSignal;

  public constructor() {
    const self = this;
    this.signal = {
      get aborted(): boolean {
        return self._aborted;
      },
      addEventListener(type: 'abort', listener: () => void): void {
        if (type !== 'abort') return;
        if (self._aborted) listener();
        else self._listeners.push(listener);
      }
    };
  }

  public get aborted(): boolean {
    return this._aborted;
  }

  /** Abort once; listeners run synchronously and their errors are ignored. */
  public cancel(): void {
    if (this._aborted) return;
    this._aborted = true;
    this._listeners.splice(0).forEach((l) => {
      try {
        l();
      } catch {
        // a listener failure must not stop cancellation
      }
    });
  }
}

/** Throw CancelledError when the signal is aborted. */
export function throwIfCancelled(signal: ICancellationSignal | undefined): void {
  if (signal && signal.aborted) throw new CancelledError();
}
