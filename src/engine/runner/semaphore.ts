/** Counting semaphore: caps how many requests run at the same time. */
export class Semaphore {
  private readonly _limit: number;
  private _active: number = 0;
  private readonly _waiting: Array<() => void> = [];

  public constructor(limit: number) {
    this._limit = Math.max(1, Math.floor(limit));
  }

  public get active(): number {
    return this._active;
  }

  /** Wait for a slot; the returned function frees it (calling it twice is harmless). */
  public acquire(): Promise<() => void> {
    return new Promise<() => void>((resolve) => {
      const grant = (): void => {
        this._active++;
        let freed = false;
        resolve(() => {
          if (freed) return;
          freed = true;
          this._active--;
          const next = this._waiting.shift();
          if (next) next();
        });
      };
      if (this._active < this._limit) grant();
      else this._waiting.push(grant);
    });
  }
}
