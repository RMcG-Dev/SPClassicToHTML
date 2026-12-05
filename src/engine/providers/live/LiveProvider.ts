import {
  ProviderError,
  isProviderError,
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
  type ISharePointProvider,
  type ISiteInfo,
  type ISiteSearchHit,
  type ISiteSearchQuery,
  type IWebInfo,
  type IWebPartRecord,
  type ServerRelativeUrl
} from '../../../contracts';
import { providerErrorFromStatus } from '../errorMapping';
import { pathContainsSegment, matchesExtensions, withinAnySite } from '../filters';
import { htmlPagesSettingsFromFeatures, unknownHtmlPagesSettings } from '../htmlPages';
import type { HttpAccept, IHttpResponse, IReadOnlyHttp } from '../http';
import { cleanRequestedFields, STANDARD_ITEM_FIELDS } from '../listFields';
import { customScriptStateFromPermissions, hasPermissionKind, PERMISSION_KIND } from '../permissions';
import {
  clampRowLimit,
  nextSearchContinuation,
  parseSearchContinuation,
  SEARCH_START_ROW_LIMIT,
  type SearchCursor
} from '../searchPaging';
import { truncateUtf8, utf8ByteLength } from '../text';
import { assertAllowedGet, assertAllowedSearchPost } from './requestPolicy';
import { tenantHostsFor } from '../../shared';
import {
  collection,
  entity,
  num,
  str,
  toCurrentUser,
  toFeature,
  toListInfo,
  toListItem,
  toSiteInfo,
  toWebInfo,
  toWebPart,
  type Json
} from './restMapping';
import {
  buildSearchBody,
  FILE_SEARCH_PROPERTIES,
  fileSearchKql,
  parseSearchResponse,
  rowDocId,
  SITE_SEARCH_PROPERTIES,
  siteSearchKql,
  toFileHit,
  toSiteHit,
  type SearchRow
} from './searchRequest';

/** Options for LiveProvider. */
export interface ILiveProviderOptions {
  /** Read-only HTTP client (in SPFx: an SPHttpClient adapter, see http.ts). */
  http: IReadOnlyHttp;
  /** Site used for `/_api/search/postquery` and `/_api/web/currentuser` (normally the site hosting the web part). */
  homeSiteUrl: AbsoluteUrl;
  /** Clock for Retry-After HTTP dates; defaults to Date.now. */
  now?: () => number;
  /** StartRow cap before switching to DocId paging; 50,000 in SharePoint, lower only in tests. */
  searchStartRowLimit?: number;
  /**
   * Hosts requests may go to. Defaults to this tenant's SharePoint hosts derived from homeSiteUrl
   * (root, -my, -admin); any other host is refused before sending (review M2).
   */
  allowedHosts?: string[];
}

const WEB_SELECT =
  'Id,Url,ServerRelativeUrl,Title,WebTemplate,Configuration,UIVersion,MasterUrl,CustomMasterUrl,Created,LastItemModifiedDate';
const GUID_RE = /^\{?([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\}?$/;

/**
 * F3: RootFolder/WelcomePage is relative to the web root (for example 'SitePages/Home.aspx');
 * convert it to a server-relative URL. Undefined when absent.
 */
function welcomePageOf(e: Json, webServerRelativeUrl: string): ServerRelativeUrl | undefined {
  const folder = e.RootFolder && typeof e.RootFolder === 'object' ? (e.RootFolder as Json) : undefined;
  const raw = folder ? str(folder.WelcomePage) : undefined;
  if (!raw) return undefined;
  const rel = raw.replace(/^\/+/, '');
  if (rel === '') return undefined;
  const root = webServerRelativeUrl.replace(/\/+$/, '');
  return root + '/' + rel;
}

/** Strip query, fragment and trailing slashes from a web URL; the request policy validates the rest. */
function webBase(webUrl: AbsoluteUrl): string {
  let base = webUrl.trim();
  const cut = base.search(/[?#]/);
  if (cut >= 0) base = base.substring(0, cut);
  return base.replace(/\/+$/, '');
}

/** Escape a server-relative path for `decodedurl='...'`: double single quotes, then percent-encode. */
export function encodeDecodedUrlParameter(serverRelativeUrl: ServerRelativeUrl): string {
  return encodeURIComponent(serverRelativeUrl.replace(/'/g, "''"));
}

function requireServerRelative(path: ServerRelativeUrl): void {
  if (typeof path !== 'string' || path.charAt(0) !== '/' || path.indexOf('//') === 0) {
    throw new ProviderError('invalid', 'A server-relative URL starting with "/" is required.', {
      url: String(path)
    });
  }
}

function requireGuid(id: string): string {
  const m = GUID_RE.exec(id || '');
  if (!m) throw new ProviderError('invalid', 'A list id must be a GUID.', { url: String(id) });
  return m[1].toLowerCase();
}

/**
 * ISharePointProvider over SharePoint REST, strictly read-only (A3).
 *
 * Every request passes the internal allow-list in requestPolicy.ts before it is sent:
 * GET only to known read endpoints under `<site>/_api/`, POST only to
 * `<site>/_api/search/postquery`, https only. HTTP errors become ProviderError
 * (429/503 throttled with retryAfterMs, 401/403 access-denied, 404 not-found,
 * 400 invalid, anything else transient). This class never retries: the runner does (D-007).
 * It never reads, stores or logs authentication material and sends no telemetry.
 */
export class LiveProvider implements ISharePointProvider {
  public readonly kind: 'live' = 'live';

  private readonly _http: IReadOnlyHttp;
  private readonly _homeSiteUrl: string;
  private readonly _now: () => number;
  private readonly _startRowLimit: number;
  private readonly _allowedHosts: string[];
  /** Cache of existing field internal names per web and list. */
  private readonly _fieldCache: Record<string, Promise<Record<string, boolean>> | undefined> = {};

  public constructor(options: ILiveProviderOptions) {
    this._http = options.http;
    this._homeSiteUrl = webBase(options.homeSiteUrl);
    this._now = options.now || (() => Date.now());
    this._startRowLimit = options.searchStartRowLimit || SEARCH_START_ROW_LIMIT;
    this._allowedHosts = (options.allowedHosts || tenantHostsFor(options.homeSiteUrl)).map((h) =>
      h.toLowerCase()
    );
  }

  public async getCurrentUser(): Promise<ICurrentUser> {
    const json = await this._getJson(
      this._homeSiteUrl + '/_api/web/currentuser?$select=Title,LoginName,Email'
    );
    return toCurrentUser(json);
  }

  public async searchSites(query: ISiteSearchQuery, page: IPageRequest): Promise<IPage<ISiteSearchHit>> {
    const result = await this._search(siteSearchKql(query), SITE_SEARCH_PROPERTIES, page);
    const items = result.rows
      .map(toSiteHit)
      .filter((h): h is ISiteSearchHit => h !== undefined)
      .filter((h) => withinAnySite(h.url, query.withinSiteUrls));
    return { items, continuation: result.continuation, totalAvailable: result.totalAvailable };
  }

  public async searchFiles(query: IFileSearchQuery, page: IPageRequest): Promise<IPage<IFileSearchHit>> {
    let kql: string;
    try {
      kql = fileSearchKql(query);
    } catch (e) {
      throw new ProviderError('invalid', (e as Error).message);
    }
    const result = await this._search(kql, FILE_SEARCH_PROPERTIES, page);
    const items = result.rows
      .map(toFileHit)
      .filter((h): h is IFileSearchHit => h !== undefined)
      .filter(
        (h) => withinAnySite(h.url, query.withinSiteUrls) && pathContainsSegment(h.url, query.pathContains)
      );
    return { items, continuation: result.continuation, totalAvailable: result.totalAvailable };
  }

  public async getSite(siteUrl: AbsoluteUrl): Promise<ISiteInfo> {
    const json = await this._getJson(
      webBase(siteUrl) +
        '/_api/site?$select=Id,Url,ServerRelativeUrl,ReadOnly,IsHubSite,RootWeb/WebTemplate,RootWeb/Configuration&$expand=RootWeb'
    );
    return toSiteInfo(json);
  }

  public async getWeb(webUrl: AbsoluteUrl): Promise<IWebInfo> {
    const base = webBase(webUrl);
    const json = entity(
      await this._getJson(
        base + '/_api/web?$select=' + WEB_SELECT + ',RootFolder/WelcomePage&$expand=RootFolder'
      )
    );
    const web = toWebInfo(json);
    web.welcomePage = welcomePageOf(json, web.serverRelativeUrl);
    web.htmlFieldSecurityDomains = await this._readSafeDomains(base);
    web.navigationUrls = await this._readNavigation(base);
    return web;
  }

  public async getSubwebs(webUrl: AbsoluteUrl): Promise<IWebInfo[]> {
    const json = await this._getJson(webBase(webUrl) + '/_api/web/webs?$select=' + WEB_SELECT);
    return collection(json).map(toWebInfo);
  }

  public async getFeatures(url: AbsoluteUrl, scope: FeatureScope): Promise<IFeatureInfo[]> {
    const json = await this._getJson(
      webBase(url) +
        '/_api/' +
        (scope === 'site' ? 'site' : 'web') +
        '/features?$select=DefinitionId,DisplayName'
    );
    return collection(json).map((e) => toFeature(e, scope));
  }

  public async getCustomScriptState(siteUrl: AbsoluteUrl): Promise<ICustomScriptState> {
    let json: unknown;
    try {
      json = await this._getJson(webBase(siteUrl) + '/_api/web/effectiveBasePermissions');
    } catch (e) {
      if (isProviderError(e) && (e.kind === 'throttled' || e.kind === 'transient')) throw e;
      return {
        state: 'unknown',
        source: 'none',
        detail:
          'The effective permissions of the signed-in account could not be read, so the custom script state is unknown.'
      };
    }
    const e = entity(json);
    const high = num(e.High) || 0;
    const low = num(e.Low) || 0;
    return customScriptStateFromPermissions(
      hasPermissionKind(high, low, PERMISSION_KIND.manageWeb),
      hasPermissionKind(high, low, PERMISSION_KIND.addAndCustomizePages)
    );
  }

  public async getLists(webUrl: AbsoluteUrl): Promise<IListInfo[]> {
    const json = await this._getJson(
      webBase(webUrl) +
        '/_api/web/lists?$select=Id,Title,BaseTemplate,BaseType,ItemCount,Hidden,RootFolder/ServerRelativeUrl,ContentTypes/StringId' +
        '&$expand=RootFolder,ContentTypes'
    );
    return collection(json).map(toListInfo);
  }

  public async getListItems(
    webUrl: AbsoluteUrl,
    listId: string,
    query: IListItemQuery,
    page: IPageRequest
  ): Promise<IPage<IListItemRecord>> {
    const id = requireGuid(listId);
    const listApi = webBase(webUrl) + "/_api/web/lists(guid'" + id + "')";
    const existing = await this._listFieldNames(listApi);
    const requested = cleanRequestedFields(query.fields).filter((f) => existing[f] === true);

    let url: string;
    if (page.continuation) {
      if (page.continuation.toLowerCase().indexOf((listApi + '/items?').toLowerCase()) !== 0) {
        throw new ProviderError('invalid', 'The continuation token does not belong to this list.');
      }
      url = page.continuation;
    } else {
      const select = ['Id', 'FSObjType', 'ContentType/Name', 'Author/Title', 'Author/Name', 'Author/EMail']
        .concat(['Editor/Title', 'Editor/Name', 'Editor/EMail', 'File/Length'])
        .concat(STANDARD_ITEM_FIELDS.filter((f) => f !== 'Author' && f !== 'Editor'))
        .concat(requested.filter((f) => STANDARD_ITEM_FIELDS.indexOf(f) < 0));
      const top = Math.max(1, Math.min(5000, Math.floor(page.pageSize) || 1));
      url =
        listApi +
        '/items?$select=' +
        select.join(',') +
        '&$expand=Author,Editor,ContentType,File&$top=' +
        top;
    }

    const json = entity(await this._getJson(url));
    const rows = collection(json).filter((r) => num(r.FSObjType) !== 1);
    const items = rows
      .map((r) => toListItem(r, requested))
      .filter((it) => matchesExtensions(it.fileType, it.fileLeafRef, query.fileExtensions));
    const next =
      str(json['odata.nextLink']) ||
      str(json['@odata.nextLink']) ||
      str((json as { __next?: unknown }).__next);
    return { items, continuation: next || undefined };
  }

  public async getFileText(
    webUrl: AbsoluteUrl,
    serverRelativeUrl: ServerRelativeUrl,
    maxBytes: number
  ): Promise<IFileText> {
    requireServerRelative(serverRelativeUrl);
    const fileApi =
      webBase(webUrl) +
      "/_api/web/GetFileByServerRelativePath(decodedurl='" +
      encodeDecodedUrlParameter(serverRelativeUrl) +
      "')";
    // F1: learn the size first; a file larger than maxBytes is not downloaded at all.
    // Errors (not found, access denied, throttled, ...) propagate exactly as the download would.
    const length = num(entity(await this._getJson(fileApi + '?$select=Length')).Length);
    if (length !== undefined && length >= 0 && length > maxBytes) {
      return { serverRelativeUrl, text: '', truncated: true, sizeBytes: length, notDownloaded: true };
    }
    const res = await this._send(fileApi + '/$value', 'text');
    const full = await res.text();
    const cut = truncateUtf8(full, maxBytes);
    return { serverRelativeUrl, text: cut.text, truncated: cut.truncated, sizeBytes: utf8ByteLength(full) };
  }

  public async getWebParts(
    webUrl: AbsoluteUrl,
    serverRelativeUrl: ServerRelativeUrl
  ): Promise<IWebPartRecord[]> {
    requireServerRelative(serverRelativeUrl);
    const url =
      webBase(webUrl) +
      "/_api/web/GetFileByServerRelativePath(decodedurl='" +
      encodeDecodedUrlParameter(serverRelativeUrl) +
      "')/GetLimitedWebPartManager(scope=1)/WebParts?$expand=WebPart/Properties";
    return collection(await this._getJson(url)).map(toWebPart);
  }

  public async getHtmlPagesSettings(webUrl: AbsoluteUrl): Promise<IHtmlPagesSettings> {
    try {
      const features = await this.getFeatures(webUrl, 'web');
      return htmlPagesSettingsFromFeatures(features.map((f) => f.id));
    } catch (e) {
      if (isProviderError(e) && (e.kind === 'throttled' || e.kind === 'transient')) throw e;
      return unknownHtmlPagesSettings(isProviderError(e) ? e.kind : 'unexpected error');
    }
  }

  // ---- internals -------------------------------------------------------------------------

  private async _readSafeDomains(base: string): Promise<string[] | undefined> {
    try {
      const json = await this._getJson(base + '/_api/site/CustomScriptSafeDomains?$select=DomainName');
      return collection(json)
        .map((e) => str(e.DomainName))
        .filter((d): d is string => d !== undefined && d !== '');
    } catch {
      // The allow list is optional information; any failure means "not readable".
      return undefined;
    }
  }

  /**
   * F3: link targets of the Quick Launch and top navigation (two levels), as returned (untrusted).
   * Access denied, not found or an unexpected answer leave the result undefined ("not readable");
   * throttled and transient failures propagate so the runner can retry.
   */
  private async _readNavigation(base: string): Promise<string[] | undefined> {
    const urls: string[] = [];
    for (const node of ['QuickLaunch', 'TopNavigationBar']) {
      let json: unknown;
      try {
        json = await this._getJson(
          base +
            '/_api/web/navigation/' +
            node +
            '?$select=Title,Url,Children/Title,Children/Url&$expand=Children'
        );
      } catch (e) {
        if (isProviderError(e) && (e.kind === 'throttled' || e.kind === 'transient')) throw e;
        return undefined;
      }
      collection(json).forEach((n) => {
        const u = str(n.Url);
        if (u) urls.push(u);
        collection({ value: n.Children }).forEach((c) => {
          const cu = str(c.Url);
          if (cu) urls.push(cu);
        });
      });
    }
    return urls;
  }

  private _listFieldNames(listApi: string): Promise<Record<string, boolean>> {
    const key = listApi.toLowerCase();
    const cached = this._fieldCache[key];
    if (cached) return cached;
    const pending = this._getJson(listApi + '/fields?$select=InternalName').then((json) => {
      const names: Record<string, boolean> = {};
      collection(json).forEach((f) => {
        const n = str(f.InternalName);
        if (n) names[n] = true;
      });
      return names;
    });
    // A failed read is not cached, so a later retry can succeed.
    pending.catch(() => {
      if (this._fieldCache[key] === pending) this._fieldCache[key] = undefined;
    });
    this._fieldCache[key] = pending;
    return pending;
  }

  private async _search(
    kql: string,
    select: string[],
    page: IPageRequest
  ): Promise<{ rows: SearchRow[]; continuation?: string; totalAvailable?: number }> {
    const cursor: SearchCursor = parseSearchContinuation(page.continuation);
    const rowLimit = clampRowLimit(page.pageSize);
    const url = this._homeSiteUrl + '/_api/search/postquery';
    assertAllowedSearchPost(url, this._allowedHosts);
    let res: IHttpResponse;
    try {
      res = await this._http.postSearch(url, buildSearchBody(kql, cursor, rowLimit, select));
    } catch (e) {
      throw this._networkError(e, url);
    }
    this._throwIfError(res, url);
    const parsed = parseSearchResponse(await this._parseJson(res, url));
    const last = parsed.rows.length > 0 ? rowDocId(parsed.rows[parsed.rows.length - 1]) : undefined;
    const continuation = nextSearchContinuation(
      cursor,
      parsed.rows.length,
      rowLimit,
      last,
      cursor.mode === 'row' ? parsed.totalRows : undefined,
      this._startRowLimit
    );
    return {
      rows: parsed.rows,
      continuation,
      totalAvailable: cursor.mode === 'row' ? parsed.totalRows : undefined
    };
  }

  private async _getJson(url: string): Promise<unknown> {
    const res = await this._send(url, 'json');
    return this._parseJson(res, url);
  }

  private async _send(url: string, accept: HttpAccept): Promise<IHttpResponse> {
    assertAllowedGet(url, this._allowedHosts);
    let res: IHttpResponse;
    try {
      res = await this._http.get(url, accept);
    } catch (e) {
      throw this._networkError(e, url);
    }
    this._throwIfError(res, url);
    return res;
  }

  private _throwIfError(res: IHttpResponse, url: string): void {
    if (res.status >= 200 && res.status < 300) return;
    throw providerErrorFromStatus(res.status, res.getHeader('Retry-After'), url, this._now());
  }

  private _networkError(e: unknown, url: string): ProviderError {
    if (isProviderError(e)) return e;
    return new ProviderError('transient', 'The request could not reach SharePoint (network failure).', {
      url
    });
  }

  private async _parseJson(res: IHttpResponse, url: string): Promise<Json> {
    const text = await res.text();
    try {
      const parsed: unknown = JSON.parse(text);
      return (parsed && typeof parsed === 'object' ? parsed : {}) as Json;
    } catch {
      throw new ProviderError('invalid', 'SharePoint returned a response that is not valid JSON.', {
        status: res.status,
        url
      });
    }
  }
}
