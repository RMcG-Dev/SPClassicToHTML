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
import { normaliseSiteUrl, originOf } from '../../shared';
import { matchesExtensions, pathContainsSegment, withinAnySite } from '../filters';
import { htmlPagesSettingsFromFeatures, unknownHtmlPagesSettings } from '../htmlPages';
import { cleanRequestedFields, STANDARD_ITEM_FIELDS } from '../listFields';
import { customScriptStateFromPermissions } from '../permissions';
import {
  clampRowLimit,
  nextSearchContinuation,
  parseSearchContinuation,
  SEARCH_START_ROW_LIMIT
} from '../searchPaging';
import { truncateUtf8, utf8ByteLength } from '../text';
import {
  cloneJson,
  DEFAULT_MOCK_PERMISSIONS,
  deriveSearchIndex,
  fileRefOf,
  fileTypeOf,
  findSiteFor,
  findWeb,
  isSiteDenied,
  itemFieldValue,
  listHasField,
  serverRelativeOf,
  sizeOf,
  type IMockSearchEntry,
  type IWebLocation
} from './mockModel';
import type {
  IMockFaults,
  IMockList,
  IMockListItem,
  IMockProviderOptions,
  IMockTenant,
  IMockWeb,
  MockMethodName
} from './types';

function toWebInfo(web: IMockWeb): IWebInfo {
  return {
    id: web.id,
    url: web.url,
    serverRelativeUrl: serverRelativeOf(web.url),
    title: web.title,
    webTemplate: web.webTemplate,
    uiVersion: web.uiVersion,
    masterUrl: web.masterUrl,
    customMasterUrl: web.customMasterUrl,
    created: web.created,
    lastItemModified: web.lastItemModified
  };
}

/** F3: the mock welcome page is relative to the web (like RootFolder/WelcomePage); make it server-relative. */
export function welcomePageOf(web: IMockWeb): ServerRelativeUrl | undefined {
  const rel = (web.welcomePage || '').replace(/^\/+/, '');
  if (rel === '') return undefined;
  return serverRelativeOf(web.url).replace(/\/+$/, '') + '/' + rel;
}

/**
 * In-memory ISharePointProvider over an IMockTenant (workbench demo data and tests).
 *
 * It follows the same semantics as LiveProvider: identical search paging and continuation
 * tokens, the same field-existence rule for list items (missing fields absent, empty
 * fields null), the same getFileText truncation, and the same ProviderError kinds.
 * Fault injection (IMockFaults) simulates throttling, transient failures and denied access.
 */
export class MockProvider implements ISharePointProvider {
  public readonly kind: 'mock' = 'mock';

  private readonly _tenant: IMockTenant;
  private readonly _faults: IMockFaults;
  private readonly _startRowLimit: number;
  private readonly _cloneResults: boolean;
  private readonly _calls: Record<string, number> = {};
  private _totalCalls: number = 0;

  public constructor(tenant: IMockTenant, options?: IMockProviderOptions) {
    this._tenant = tenant;
    this._faults = (options && options.faults) || {};
    this._startRowLimit = (options && options.searchStartRowLimit) || SEARCH_START_ROW_LIMIT;
    this._cloneResults = !options || options.copyResults !== false;
  }

  public async getCurrentUser(): Promise<ICurrentUser> {
    this._enter('getCurrentUser');
    return this._out({
      displayName: this._tenant.currentUser.displayName,
      login: this._tenant.currentUser.login
    });
  }

  public async searchSites(query: ISiteSearchQuery, page: IPageRequest): Promise<IPage<ISiteSearchHit>> {
    this._enter('searchSites');
    const raw = this._index().filter(
      (e) =>
        (e.contentclass === 'STS_Site' || (query.includeSubwebs && e.contentclass === 'STS_Web')) &&
        withinAnySite(e.path, query.withinSiteUrls)
    );
    const result = this._pageOf(raw, page);
    const items = result.rows.map(
      (e): ISiteSearchHit => ({
        url: e.path,
        siteUrl: e.siteUrl,
        title: e.title || undefined,
        webTemplate: e.webTemplate || undefined,
        isSubweb: normaliseSiteUrl(e.path) !== normaliseSiteUrl(e.siteUrl)
      })
    );
    return this._out({ items, continuation: result.continuation, totalAvailable: result.totalAvailable });
  }

  public async searchFiles(query: IFileSearchQuery, page: IPageRequest): Promise<IPage<IFileSearchHit>> {
    this._enter('searchFiles');
    const exts = query.extensions.map((e) => e.replace(/^\./, '').toLowerCase()).filter((e) => e !== '');
    if (exts.length === 0)
      throw new ProviderError('invalid', 'searchFiles needs at least one file extension.');
    const raw = this._index().filter(
      (e) =>
        e.fileExtension !== undefined &&
        exts.indexOf(e.fileExtension.toLowerCase()) >= 0 &&
        withinAnySite(e.path, query.withinSiteUrls)
    );
    const result = this._pageOf(raw, page);
    const items = result.rows
      .filter((e) => pathContainsSegment(e.path, query.pathContains))
      .map(
        (e): IFileSearchHit => ({
          url: e.path,
          siteUrl: e.siteUrl,
          webUrl: e.webUrl,
          title: e.title || undefined,
          fileExtension: e.fileExtension,
          contentTypeId: e.contentTypeId || undefined,
          author: (e.author && e.author.displayName) || undefined,
          editor: (e.editor && e.editor.displayName) || undefined,
          modified: e.modified || undefined,
          sizeBytes: e.size
        })
      );
    return this._out({ items, continuation: result.continuation, totalAvailable: result.totalAvailable });
  }

  public async getSite(siteUrl: AbsoluteUrl): Promise<ISiteInfo> {
    this._enter('getSite');
    const loc = this._web(siteUrl);
    const site = loc.site;
    return this._out({
      id: site.id,
      url: site.url,
      serverRelativeUrl: serverRelativeOf(site.url),
      rootWebTemplate: site.rootWeb.webTemplate,
      isHubSite: site.isHubSite,
      readOnly: site.readOnly
    });
  }

  public async getWeb(webUrl: AbsoluteUrl): Promise<IWebInfo> {
    this._enter('getWeb');
    const loc = this._web(webUrl);
    const info = toWebInfo(loc.web);
    info.htmlFieldSecurityDomains = loc.site.customScriptSafeDomains
      ? loc.site.customScriptSafeDomains.slice()
      : undefined;
    info.welcomePage = welcomePageOf(loc.web);
    info.navigationUrls = loc.web.navigation ? loc.web.navigation.slice() : undefined;
    return this._out(info);
  }

  public async getSubwebs(webUrl: AbsoluteUrl): Promise<IWebInfo[]> {
    this._enter('getSubwebs');
    const loc = this._web(webUrl);
    return this._out((loc.web.webs || []).map(toWebInfo));
  }

  public async getFeatures(url: AbsoluteUrl, scope: FeatureScope): Promise<IFeatureInfo[]> {
    this._enter('getFeatures');
    const loc = this._web(url);
    const source = scope === 'site' ? loc.site.features || [] : loc.web.features || [];
    return this._out(source.map((f) => ({ id: f.id.toLowerCase(), displayName: f.displayName, scope })));
  }

  public async getCustomScriptState(siteUrl: AbsoluteUrl): Promise<ICustomScriptState> {
    this._enter('getCustomScriptState');
    let loc: IWebLocation;
    try {
      loc = this._web(siteUrl);
    } catch (e) {
      if (isProviderError(e) && (e.kind === 'throttled' || e.kind === 'transient')) throw e;
      return {
        state: 'unknown',
        source: 'none',
        detail:
          'The effective permissions of the signed-in account could not be read, so the custom script state is unknown.'
      };
    }
    const p = loc.web.permissions || DEFAULT_MOCK_PERMISSIONS;
    return customScriptStateFromPermissions(p.manageWeb, p.addAndCustomizePages);
  }

  public async getLists(webUrl: AbsoluteUrl): Promise<IListInfo[]> {
    this._enter('getLists');
    const loc = this._web(webUrl);
    return this._out(
      loc.web.lists.map(
        (l): IListInfo => ({
          id: l.id.toLowerCase(),
          title: l.title,
          baseTemplate: l.baseTemplate,
          baseType: l.baseType === undefined ? 1 : l.baseType,
          rootFolderServerRelativeUrl: l.rootFolderServerRelativeUrl,
          itemCount: l.items.length,
          hidden: l.hidden === true,
          contentTypeIds: (l.contentTypeIds || []).slice()
        })
      )
    );
  }

  public async getListItems(
    webUrl: AbsoluteUrl,
    listId: string,
    query: IListItemQuery,
    page: IPageRequest
  ): Promise<IPage<IListItemRecord>> {
    this._enter('getListItems');
    const loc = this._web(webUrl);
    const list = this._list(loc.web, listId);
    const requested = cleanRequestedFields(query.fields).filter((f) =>
      listHasField(list, f, STANDARD_ITEM_FIELDS)
    );
    const afterId = page.continuation ? this._parseItemToken(page.continuation) : 0;
    const top = Math.max(1, Math.min(5000, Math.floor(page.pageSize) || 1));
    const sorted = list.items.slice().sort((a, b) => a.id - b.id);
    const remaining = sorted.filter((i) => i.id > afterId);
    const slice = remaining.slice(0, top);
    const more = remaining.length > slice.length;
    const items = slice
      .map((item) => this._toRecord(list, item, requested))
      .filter((r) => matchesExtensions(r.fileType, r.fileLeafRef, query.fileExtensions));
    return this._out({
      items,
      continuation: more ? 'item:' + slice[slice.length - 1].id : undefined
    });
  }

  public async getFileText(
    webUrl: AbsoluteUrl,
    serverRelativeUrl: ServerRelativeUrl,
    maxBytes: number
  ): Promise<IFileText> {
    this._enter('getFileText');
    const loc = this._web(webUrl);
    const failure = (this._faults.fileTextFailures || []).filter(
      (f) => f.serverRelativeUrl.toLowerCase() === serverRelativeUrl.toLowerCase()
    )[0];
    if (failure) {
      throw new ProviderError(failure.kind, 'Injected failure reading the file.', { url: serverRelativeUrl });
    }
    const found = this._file(loc, serverRelativeUrl);
    // F1: same as LiveProvider, the size is known first and a larger file is not "downloaded".
    const size = sizeOf(found.item);
    if (size > maxBytes) {
      return { serverRelativeUrl, text: '', truncated: true, sizeBytes: size, notDownloaded: true };
    }
    const full = found.item.text || '';
    const cut = truncateUtf8(full, maxBytes);
    return { serverRelativeUrl, text: cut.text, truncated: cut.truncated, sizeBytes: utf8ByteLength(full) };
  }

  public async getWebParts(
    webUrl: AbsoluteUrl,
    serverRelativeUrl: ServerRelativeUrl
  ): Promise<IWebPartRecord[]> {
    this._enter('getWebParts');
    const loc = this._web(webUrl);
    const found = this._file(loc, serverRelativeUrl);
    return this._out(
      (found.item.webParts || []).map(
        (wp): IWebPartRecord => ({
          id: wp.id.toLowerCase(),
          title: wp.title,
          zoneId: wp.zoneId,
          zoneIndex: wp.zoneIndex,
          isClosed: wp.isClosed,
          hidden: wp.hidden,
          properties: Object.assign({}, wp.properties)
        })
      )
    );
  }

  public async getHtmlPagesSettings(webUrl: AbsoluteUrl): Promise<IHtmlPagesSettings> {
    this._enter('getHtmlPagesSettings');
    let loc: IWebLocation;
    try {
      loc = this._web(webUrl);
    } catch (e) {
      if (isProviderError(e) && (e.kind === 'throttled' || e.kind === 'transient')) throw e;
      return unknownHtmlPagesSettings(isProviderError(e) ? e.kind : 'unexpected error');
    }
    return htmlPagesSettingsFromFeatures((loc.web.features || []).map((f) => f.id));
  }

  // ---- internals -------------------------------------------------------------------------

  /** Count the call and apply throttle and transient faults. */
  private _enter(method: MockMethodName): void {
    this._totalCalls++;
    this._calls[method] = (this._calls[method] || 0) + 1;
    const nthOfMethod = this._calls[method];
    const nthOverall = this._totalCalls;
    (this._faults.throttle || []).forEach((t) => {
      const n = t.method ? (t.method === method ? nthOfMethod : 0) : nthOverall;
      if (n > 0 && n <= t.count) {
        throw new ProviderError('throttled', 'SharePoint asked the scan to slow down (HTTP 429).', {
          status: 429,
          retryAfterMs: t.retryAfterMs
        });
      }
    });
    (this._faults.transient || []).forEach((t) => {
      const n = t.method ? (t.method === method ? nthOfMethod : 0) : nthOverall;
      if (n > 0 && n <= t.count) {
        throw new ProviderError('transient', 'SharePoint returned a temporary error (HTTP 500).', {
          status: 500
        });
      }
    });
  }

  private _web(url: string): IWebLocation {
    const site = findSiteFor(this._tenant, url);
    if (site && isSiteDenied(site, this._faults.accessDeniedSites)) {
      throw new ProviderError(
        'access-denied',
        'The signed-in account does not have permission to read this resource (HTTP 403).',
        { status: 403, url }
      );
    }
    const loc = findWeb(this._tenant, url);
    if (!loc)
      throw new ProviderError('not-found', 'The requested resource was not found (HTTP 404).', {
        status: 404,
        url
      });
    return loc;
  }

  private _list(web: IMockWeb, listId: string): IMockList {
    const m = /^\{?([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\}?$/.exec(
      listId || ''
    );
    if (!m) throw new ProviderError('invalid', 'A list id must be a GUID.', { url: String(listId) });
    const id = m[1].toLowerCase();
    const list = web.lists.filter((l) => l.id.toLowerCase() === id)[0];
    if (!list)
      throw new ProviderError('not-found', 'The requested resource was not found (HTTP 404).', {
        status: 404
      });
    return list;
  }

  private _file(loc: IWebLocation, serverRelativeUrl: string): { list: IMockList; item: IMockListItem } {
    if (typeof serverRelativeUrl !== 'string' || serverRelativeUrl.charAt(0) !== '/') {
      throw new ProviderError('invalid', 'A server-relative URL starting with "/" is required.');
    }
    const target = serverRelativeUrl.toLowerCase();
    let found: { list: IMockList; item: IMockListItem } | undefined;
    loc.web.lists.forEach((list) =>
      list.items.forEach((item) => {
        if (!found && fileRefOf(list, item).toLowerCase() === target) found = { list, item };
      })
    );
    if (!found) {
      throw new ProviderError('not-found', 'The requested resource was not found (HTTP 404).', {
        status: 404,
        url: (originOf(loc.web.url) || '') + serverRelativeUrl
      });
    }
    return found;
  }

  private _toRecord(list: IMockList, item: IMockListItem, requested: string[]): IListItemRecord {
    const fields: Record<string, string | number | boolean | null> = {};
    requested.forEach((f) => {
      fields[f] = itemFieldValue(list, item, f);
    });
    return {
      id: item.id,
      fileRef: fileRefOf(list, item),
      fileLeafRef: item.fileLeafRef,
      fileType: fileTypeOf(item),
      contentTypeId: item.contentTypeId,
      contentTypeName: item.contentTypeName,
      title: item.title,
      author: item.author ? { displayName: item.author.displayName, login: item.author.login } : undefined,
      editor: item.editor ? { displayName: item.editor.displayName, login: item.editor.login } : undefined,
      created: item.created,
      modified: item.modified,
      sizeBytes: sizeOf(item),
      fields
    };
  }

  private _parseItemToken(token: string): number {
    const m = /^item:(\d+)$/.exec(token);
    if (!m) throw new ProviderError('invalid', 'The continuation token does not belong to this list.');
    return parseInt(m[1], 10);
  }

  private _index(): IMockSearchEntry[] {
    return deriveSearchIndex(this._tenant, this._faults.accessDeniedSites);
  }

  /** Same paging as LiveProvider: rows sorted by DocId, row or DocId continuation. */
  private _pageOf(
    raw: IMockSearchEntry[],
    page: IPageRequest
  ): { rows: IMockSearchEntry[]; continuation?: string; totalAvailable?: number } {
    const cursor = parseSearchContinuation(page.continuation);
    const rowLimit = clampRowLimit(page.pageSize);
    const sorted = raw.slice().sort((a, b) => a.docId - b.docId);
    const pool = cursor.mode === 'docid' ? sorted.filter((e) => e.docId > cursor.afterDocId) : sorted;
    const start = cursor.mode === 'row' ? cursor.startRow : 0;
    const rows = pool.slice(start, start + rowLimit);
    const last = rows.length > 0 ? rows[rows.length - 1].docId : undefined;
    const total = cursor.mode === 'row' ? sorted.length : undefined;
    return {
      rows,
      continuation: nextSearchContinuation(cursor, rows.length, rowLimit, last, total, this._startRowLimit),
      totalAvailable: total
    };
  }

  private _out<T>(value: T): T {
    return this._cloneResults ? cloneJson(value) : value;
  }
}
