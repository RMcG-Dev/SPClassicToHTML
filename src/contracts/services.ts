/**
 * Small host services the engine depends on, injected so the engine stays framework-agnostic (A2)
 * and can later run in a Node CLI or Azure Function.
 */

/** Inert HTML parsing (A6). The browser implementation wraps DOMParser; never renders or executes. */
export interface IHtmlParser {
  parse(html: string): Document;
}

/** Minimal key-value storage for checkpoints (browser: localStorage or sessionStorage wrapper). */
export interface IKeyValueStore {
  // eslint-disable-next-line @rushstack/no-new-null -- JSON null / Web Storage API
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Cancellation signal compatible with AbortSignal. */
export interface ICancellationSignal {
  readonly aborted: boolean;
  addEventListener?(type: 'abort', listener: () => void): void;
}

export interface ILogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/** Clock and sleep, injectable so throttling tests run instantly. */
export interface IClock {
  now(): number;
  sleep(ms: number, signal?: ICancellationSignal): Promise<void>;
}
