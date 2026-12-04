import type { ICancellationSignal, IClock } from '../../contracts';

/** Real clock for the browser or Node: Date.now and a cancellable setTimeout-based sleep. */
export const systemClock: IClock = {
  now: () => Date.now(),
  sleep: (ms: number, signal?: ICancellationSignal) =>
    new Promise<void>((resolve) => {
      if (signal && signal.aborted) {
        resolve();
        return;
      }
      const handle = setTimeout(() => resolve(), Math.max(0, ms));
      if (signal && signal.addEventListener) {
        signal.addEventListener('abort', () => {
          clearTimeout(handle);
          resolve();
        });
      }
    })
};
