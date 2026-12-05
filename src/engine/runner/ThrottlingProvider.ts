import {
  isProviderError,
  type AbsoluteUrl,
  type FeatureScope,
  type ICancellationSignal,
  type IClock,
  type ICurrentUser,
  type ICustomScriptState,
  type IFeatureInfo,
  type IFileSearchHit,
  type IFileSearchQuery,
  type IFileText,
  type IHtmlPagesSettings,
  type IListInfo,
  type IListItemQuery,
  type IListItemRecord,
  type IPage,
  type IPageRequest,
  type ISharePointProvider,
  type ISiteInfo,
  type ISiteSearchHit,
  type ISiteSearchQuery,
  type IWebInfo,
  type IWebPartRecord,
  type ScanProgressEvent,
  type ServerRelativeUrl
} from '../../contracts';
import { isWithinSite, normaliseSiteUrl } from '../shared';
import { CancelledError, throwIfCancelled } from './cancellation';
import { Semaphore } from './semaphore';
import { clampConcurrency } from './settings';

/** Upper bound for exponential backoff when SharePoint gives no Retry-After. */
export const MAX_BACKOFF_MS = 60000;
/** Upper bound on a server-supplied Retry-After wait (5 minutes); longer values are capped. */
export const MAX_RETRY_AFTER_MS = 300000;

export interface IThrottlingOptions {
  clock: IClock;
  /** Max concurrent requests; clamped to 1..16. */
  concurrency: number;
  /** Retries for throttled or transient failures (0 = no retry). */
  maxRetries: number;
  /** Base for exponential backoff when no Retry-After is supplied. */
  baseBackoffMs: number;
  signal?: ICancellationSignal;
  /** Receives 'throttled' progress events. */
  onEvent?: (e: ScanProgressEvent) => void;
  /** Returns a number in [0, 1) for backoff jitter; defaults to Math.random (inject for tests). */
  random?: () => number;
}

/**
 * Decorator that adds the runner's request discipline to any provider (D-007):
 * a global concurrency cap, retries for 'throttled' and 'transient' errors honouring
 * Retry-After (otherwise exponential backoff with jitter), throttling events and per-URL
 * throttle counts, and cancellation. Results pass through unchanged.
 */
export class ThrottlingProvider implements ISharePointProvider {
  public readonly kind: 'live' | 'mock';
  private readonly _inner: ISharePointProvider;
  private readonly _options: IThrottlingOptions;
  private readonly _semaphore: Semaphore;
  private readonly _random: () => number;
  /** Throttled responses by normalised URL argument ('' for calls without a URL). */
  private readonly _throttledByUrl: Record<string, number> = {};
  private _throttledTotal: number = 0;

  public constructor(inner: ISharePointProvider, options: IThrottlingOptions) {
    this._inner = inner;
    this.kind = inner.kind;
    this._options = options;
    this._semaphore = new Semaphore(clampConcurrency(options.concurrency));
    this._random = options.random || Math.random;
  }

  /** Number of throttled responses for requests whose URL argument is within the site. */
  public throttledCountFor(siteUrl: AbsoluteUrl): number {
    let total = 0;
    Object.keys(this._throttledByUrl).forEach((u) => {
      if (u && isWithinSite(u, siteUrl)) total += this._throttledByUrl[u];
    });
    return total;
  }

  /** Total throttled responses seen by this decorator. */
  public get throttledTotal(): number {
    return this._throttledTotal;
  }

  public getCurrentUser(): Promise<ICurrentUser> {
    return this._call(undefined, () => this._inner.getCurrentUser());
  }
  public searchSites(query: ISiteSearchQuery, page: IPageRequest): Promise<IPage<ISiteSearchHit>> {
    return this._call(undefined, () => this._inner.searchSites(query, page));
  }
  public searchFiles(query: IFileSearchQuery, page: IPageRequest): Promise<IPage<IFileSearchHit>> {
    return this._call(undefined, () => this._inner.searchFiles(query, page));
  }
  public getSite(siteUrl: AbsoluteUrl): Promise<ISiteInfo> {
    return this._call(siteUrl, () => this._inner.getSite(siteUrl));
  }
  public getWeb(webUrl: AbsoluteUrl): Promise<IWebInfo> {
    return this._call(webUrl, () => this._inner.getWeb(webUrl));
  }
  public getSubwebs(webUrl: AbsoluteUrl): Promise<IWebInfo[]> {
    return this._call(webUrl, () => this._inner.getSubwebs(webUrl));
  }
  public getFeatures(url: AbsoluteUrl, scope: FeatureScope): Promise<IFeatureInfo[]> {
    return this._call(url, () => this._inner.getFeatures(url, scope));
  }
  public getCustomScriptState(siteUrl: AbsoluteUrl): Promise<ICustomScriptState> {
    return this._call(siteUrl, () => this._inner.getCustomScriptState(siteUrl));
  }
  public getLists(webUrl: AbsoluteUrl): Promise<IListInfo[]> {
    return this._call(webUrl, () => this._inner.getLists(webUrl));
  }
  public getListItems(
    webUrl: AbsoluteUrl,
    listId: string,
    query: IListItemQuery,
    page: IPageRequest
  ): Promise<IPage<IListItemRecord>> {
    return this._call(webUrl, () => this._inner.getListItems(webUrl, listId, query, page));
  }
  public getFileText(
    webUrl: AbsoluteUrl,
    serverRelativeUrl: ServerRelativeUrl,
    maxBytes: number
  ): Promise<IFileText> {
    return this._call(webUrl, () => this._inner.getFileText(webUrl, serverRelativeUrl, maxBytes));
  }
  public getWebParts(webUrl: AbsoluteUrl, serverRelativeUrl: ServerRelativeUrl): Promise<IWebPartRecord[]> {
    return this._call(webUrl, () => this._inner.getWebParts(webUrl, serverRelativeUrl));
  }
  public getHtmlPagesSettings(webUrl: AbsoluteUrl): Promise<IHtmlPagesSettings> {
    return this._call(webUrl, () => this._inner.getHtmlPagesSettings(webUrl));
  }

  /** Delay before retry number `attempt` (1-based) when no Retry-After was given. */
  public backoffMs(attempt: number): number {
    const base = Math.max(0, this._options.baseBackoffMs);
    const exp = base * Math.pow(2, Math.max(0, attempt - 1));
    const jitter = Math.floor(this._random() * base);
    return Math.min(MAX_BACKOFF_MS, exp + jitter);
  }

  private async _call<T>(url: string | undefined, fn: () => Promise<T>): Promise<T> {
    const signal = this._options.signal;
    const maxRetries = Math.max(0, Math.floor(this._options.maxRetries) || 0);
    for (let attempt = 0; ; attempt++) {
      throwIfCancelled(signal);
      const free = await this._semaphore.acquire();
      let result: T;
      try {
        throwIfCancelled(signal);
        result = await fn();
      } catch (e) {
        free();
        if (
          !isProviderError(e) ||
          (e.kind !== 'throttled' && e.kind !== 'transient') ||
          attempt >= maxRetries
        ) {
          throw e;
        }
        const delay =
          e.retryAfterMs !== undefined
            ? Math.min(MAX_RETRY_AFTER_MS, Math.max(0, e.retryAfterMs))
            : this.backoffMs(attempt + 1);
        if (e.kind === 'throttled') this._recordThrottle(url || e.url, delay, attempt + 1);
        await this._options.clock.sleep(delay, signal);
        if (signal && signal.aborted) throw new CancelledError();
        continue;
      }
      free();
      return result;
    }
  }

  private _recordThrottle(url: string | undefined, delay: number, attempt: number): void {
    const key = url ? normaliseSiteUrl(url) : '';
    this._throttledByUrl[key] = (this._throttledByUrl[key] || 0) + 1;
    this._throttledTotal++;
    if (this._options.onEvent) {
      this._options.onEvent({ type: 'throttled', url: url || '', retryAfterMs: delay, attempt });
    }
  }
}
