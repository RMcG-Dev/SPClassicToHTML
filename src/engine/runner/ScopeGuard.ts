import {
  ScopeViolationError,
  type AbsoluteUrl,
  type FeatureScope,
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
  type IScanScope,
  type ISharePointProvider,
  type ISiteInfo,
  type ISiteSearchHit,
  type ISiteSearchQuery,
  type IWebInfo,
  type IWebPartRecord,
  type ServerRelativeUrl
} from '../../contracts';
import { hostOf, isWithinSite, originOf, tenantHostsFor, tryParseUrl } from '../shared';

/**
 * Decorator that enforces the scan scope (A4) before any request leaves the engine.
 *
 * - 'sites' mode (the default, and the fallback for any value other than 'tenant'):
 *   every URL argument must be within one of scope.siteUrls; search queries are restricted
 *   to those sites and search results outside them are dropped.
 * - 'tenant' mode (explicit opt-in): every URL must be on one of the tenant's SharePoint
 *   hosts (derived from the first configured site) and, when set, on scope.allowedHosts.
 *
 * All URLs must be https. Refusals throw ScopeViolationError and nothing is sent.
 */
export class ScopeGuard implements ISharePointProvider {
  public readonly kind: 'live' | 'mock';
  private readonly _inner: ISharePointProvider;
  private readonly _tenantMode: boolean;
  private readonly _siteUrls: string[];
  private readonly _hosts: string[];

  public constructor(inner: ISharePointProvider, scope: IScanScope) {
    this._inner = inner;
    this.kind = inner.kind;
    this._tenantMode = scope.mode === 'tenant';
    this._siteUrls = (scope.siteUrls || []).slice();
    const tenantHosts = this._siteUrls.length > 0 ? tenantHostsFor(this._siteUrls[0]) : [];
    const allowed =
      scope.allowedHosts && scope.allowedHosts.length > 0
        ? scope.allowedHosts.map((h) => h.toLowerCase())
        : undefined;
    this._hosts = allowed ? tenantHosts.filter((h) => allowed.indexOf(h) >= 0) : tenantHosts;
  }

  /** True when the URL is inside the configured scope. */
  public isInScope(url: string): boolean {
    const parsed = tryParseUrl(url);
    if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
    if (this._tenantMode) {
      const host = hostOf(url);
      return host !== undefined && this._hosts.indexOf(host) >= 0;
    }
    return this._siteUrls.some((s) => isWithinSite(url, s));
  }

  /** Throws ScopeViolationError unless the URL is in scope. */
  public assertInScope(url: string): void {
    if (!this.isInScope(url)) throw new ScopeViolationError(url);
  }

  public getCurrentUser(): Promise<ICurrentUser> {
    return this._inner.getCurrentUser();
  }

  public async searchSites(query: ISiteSearchQuery, page: IPageRequest): Promise<IPage<ISiteSearchHit>> {
    const q = this._restrictSearch(query);
    const res = await this._inner.searchSites(Object.assign({}, query, { withinSiteUrls: q }), page);
    return Object.assign({}, res, { items: res.items.filter((h) => this.isInScope(h.url)) });
  }

  public async searchFiles(query: IFileSearchQuery, page: IPageRequest): Promise<IPage<IFileSearchHit>> {
    const q = this._restrictSearch(query);
    const res = await this._inner.searchFiles(Object.assign({}, query, { withinSiteUrls: q }), page);
    return Object.assign({}, res, { items: res.items.filter((h) => this.isInScope(h.url)) });
  }

  public getSite(siteUrl: AbsoluteUrl): Promise<ISiteInfo> {
    return this._guard([siteUrl], () => this._inner.getSite(siteUrl));
  }
  public getWeb(webUrl: AbsoluteUrl): Promise<IWebInfo> {
    return this._guard([webUrl], () => this._inner.getWeb(webUrl));
  }
  public getSubwebs(webUrl: AbsoluteUrl): Promise<IWebInfo[]> {
    return this._guard([webUrl], async () => {
      const webs = await this._inner.getSubwebs(webUrl);
      return webs.filter((w) => this.isInScope(w.url));
    });
  }
  public getFeatures(url: AbsoluteUrl, scope: FeatureScope): Promise<IFeatureInfo[]> {
    return this._guard([url], () => this._inner.getFeatures(url, scope));
  }
  public getCustomScriptState(siteUrl: AbsoluteUrl): Promise<ICustomScriptState> {
    return this._guard([siteUrl], () => this._inner.getCustomScriptState(siteUrl));
  }
  public getLists(webUrl: AbsoluteUrl): Promise<IListInfo[]> {
    return this._guard([webUrl], () => this._inner.getLists(webUrl));
  }
  public getListItems(
    webUrl: AbsoluteUrl,
    listId: string,
    query: IListItemQuery,
    page: IPageRequest
  ): Promise<IPage<IListItemRecord>> {
    return this._guard([webUrl], () => this._inner.getListItems(webUrl, listId, query, page));
  }
  public getFileText(
    webUrl: AbsoluteUrl,
    serverRelativeUrl: ServerRelativeUrl,
    maxBytes: number
  ): Promise<IFileText> {
    return this._guard([webUrl, this._absolute(webUrl, serverRelativeUrl)], () =>
      this._inner.getFileText(webUrl, serverRelativeUrl, maxBytes)
    );
  }
  public getWebParts(webUrl: AbsoluteUrl, serverRelativeUrl: ServerRelativeUrl): Promise<IWebPartRecord[]> {
    return this._guard([webUrl, this._absolute(webUrl, serverRelativeUrl)], () =>
      this._inner.getWebParts(webUrl, serverRelativeUrl)
    );
  }
  public getHtmlPagesSettings(webUrl: AbsoluteUrl): Promise<IHtmlPagesSettings> {
    return this._guard([webUrl], () => this._inner.getHtmlPagesSettings(webUrl));
  }

  private _guard<T>(urls: string[], fn: () => Promise<T>): Promise<T> {
    try {
      urls.forEach((u) => this.assertInScope(u));
    } catch (e) {
      return Promise.reject(e);
    }
    return fn();
  }

  /** Resolve a server-relative path against the web's origin; absolute or protocol-relative input is kept as is. */
  private _absolute(webUrl: string, serverRelativeUrl: string): string {
    if (
      typeof serverRelativeUrl !== 'string' ||
      serverRelativeUrl.charAt(0) !== '/' ||
      serverRelativeUrl.charAt(1) === '/'
    ) {
      return String(serverRelativeUrl);
    }
    return (originOf(webUrl) || '') + serverRelativeUrl;
  }

  /** In 'sites' mode every search is limited to configured sites (or to a subset of them). */
  private _restrictSearch(query: { withinSiteUrls?: AbsoluteUrl[] }): AbsoluteUrl[] | undefined {
    const requested =
      query.withinSiteUrls && query.withinSiteUrls.length > 0 ? query.withinSiteUrls : undefined;
    if (requested) {
      requested.forEach((u) => this.assertInScope(u));
      return requested.slice();
    }
    return this._tenantMode ? undefined : this._siteUrls.slice();
  }
}
