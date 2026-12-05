/**
 * In-memory fake of the SharePoint REST and search endpoints LiveProvider uses.
 * It implements IReadOnlyHttp and serves responses generated from an IMockTenant, so
 * LiveProvider and MockProvider can be checked by the same contract suite against
 * identical data. It never touches the network.
 *
 * Fidelity notes (deliberate, documented behaviour of this fake):
 * - $select on list items is validated: selecting a field that does not exist answers 400,
 *   as SharePoint does, which proves LiveProvider only selects existing fields.
 * - Search understands the KQL LiveProvider writes: contentclass:, FileExtension:, path:"..."
 *   (path-segment aware) and IndexDocId>N; results are sorted by DocId.
 * - Faults without a method apply to HTTP requests in arrival order.
 */
import type { IHttpResponse, IReadOnlyHttp, HttpAccept } from '../../../src/engine/providers/http';
import type {
  IMockFaults,
  IMockTenant,
  IMockWeb,
  IMockList,
  InjectableErrorKind
} from '../../../src/engine/providers/mock/types';
import {
  deriveSearchIndex,
  fileRefOf,
  fileTypeOf,
  findSiteFor,
  findWeb,
  isSiteDenied,
  itemFieldValue,
  serverRelativeOf,
  sizeOf,
  DEFAULT_MOCK_PERMISSIONS,
  type IMockSearchEntry
} from '../../../src/engine/providers/mock/mockModel';
import { STANDARD_ITEM_FIELDS } from '../../../src/engine/providers/listFields';
import { PERMISSION_KIND, permissionMaskFor } from '../../../src/engine/providers/permissions';
import { isWithinSite } from '../../../src/engine/shared';

export interface IRecordedRequest {
  method: 'GET' | 'POST';
  url: string;
  accept?: HttpAccept;
  body?: unknown;
  /** Headers the caller asked for; IReadOnlyHttp has no header parameter, so always empty. */
  headers: Record<string, string>;
}

export interface IFakeRestOptions {
  faults?: IMockFaults;
  /** Requests whose URL matches reject as a network failure. */
  networkFailure?: RegExp;
  /** Override Retry-After header value (for HTTP-date tests). */
  retryAfterHeader?: string;
}

interface IFakeResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const STATUS_FOR_KIND: Record<InjectableErrorKind, number> = {
  throttled: 429,
  transient: 500,
  'access-denied': 403,
  'not-found': 404,
  invalid: 400
};

function respond(status: number, body: unknown, headers?: Record<string, string>): IFakeResponse {
  return { status, headers: headers || {}, body: typeof body === 'string' ? body : JSON.stringify(body) };
}

function error(status: number, message: string): IFakeResponse {
  return respond(status, {
    'odata.error': { code: String(status), message: { lang: 'en-US', value: message } }
  });
}

function toHttpResponse(r: IFakeResponse): IHttpResponse {
  return {
    status: r.status,
    getHeader: (name: string) => {
      const key = Object.keys(r.headers).filter((k) => k.toLowerCase() === name.toLowerCase())[0];
      return key === undefined ? undefined : r.headers[key];
    },
    text: () => Promise.resolve(r.body)
  };
}

function webJson(web: IMockWeb): Record<string, unknown> {
  const [template, config] = web.webTemplate.split('#');
  return {
    Id: web.id,
    Url: web.url,
    ServerRelativeUrl: serverRelativeOf(web.url),
    Title: web.title,
    WebTemplate: template,
    Configuration: config === undefined ? 0 : Number(config),
    UIVersion: web.uiVersion,
    MasterUrl: web.masterUrl,
    CustomMasterUrl: web.customMasterUrl,
    Created: web.created,
    LastItemModifiedDate: web.lastItemModified,
    RootFolder: { WelcomePage: web.welcomePage === undefined ? '' : web.welcomePage }
  };
}

function personJson(p: { displayName?: string; login?: string } | undefined): unknown {
  if (!p) return undefined;
  return { Title: p.displayName, Name: p.login ? 'i:0#.f|membership|' + p.login : undefined, EMail: p.login };
}

/** IReadOnlyHttp backed by an IMockTenant. */
export class FakeSharePointRest implements IReadOnlyHttp {
  public readonly requests: IRecordedRequest[] = [];
  private readonly _tenant: IMockTenant;
  private readonly _options: IFakeRestOptions;
  private _count: number = 0;

  public constructor(tenant: IMockTenant, options?: IFakeRestOptions) {
    this._tenant = tenant;
    this._options = options || {};
  }

  public get(url: string, accept: HttpAccept): Promise<IHttpResponse> {
    this.requests.push({ method: 'GET', url, accept, headers: {} });
    return this._serve(url, () => this._handleGet(url));
  }

  public postSearch(url: string, body: unknown): Promise<IHttpResponse> {
    this.requests.push({ method: 'POST', url, body, headers: {} });
    return this._serve(url, () => this._handleSearch(url, body));
  }

  private _serve(url: string, handler: () => IFakeResponse): Promise<IHttpResponse> {
    this._count++;
    if (this._options.networkFailure && this._options.networkFailure.test(url)) {
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    const faults = this._options.faults || {};
    const throttle = (faults.throttle || []).filter((t) => !t.method && this._count <= t.count)[0];
    if (throttle) {
      const header =
        this._options.retryAfterHeader !== undefined
          ? this._options.retryAfterHeader
          : throttle.retryAfterMs !== undefined
            ? String(Math.ceil(throttle.retryAfterMs / 1000))
            : undefined;
      const headers: Record<string, string> = header === undefined ? {} : { 'Retry-After': header };
      return Promise.resolve(toHttpResponse({ status: 429, headers, body: '{}' }));
    }
    const transient = (faults.transient || []).filter((t) => !t.method && this._count <= t.count)[0];
    if (transient) return Promise.resolve(toHttpResponse(error(500, 'Internal error')));
    return Promise.resolve(toHttpResponse(handler()));
  }

  // ---- REST --------------------------------------------------------------------------------

  private _handleGet(url: string): IFakeResponse {
    const marker = url.toLowerCase().indexOf('/_api/');
    if (marker < 0) return error(400, 'Not a REST URL');
    const webUrl = url.substring(0, marker);
    const rest = url.substring(marker + '/_api/'.length);
    const q = rest.indexOf('?');
    const path = q >= 0 ? rest.substring(0, q) : rest;
    const params = new URLSearchParams(q >= 0 ? rest.substring(q + 1) : '');

    const site = findSiteFor(this._tenant, webUrl);
    if (site && isSiteDenied(site, (this._options.faults || {}).accessDeniedSites))
      return error(403, 'Access denied');
    const loc = findWeb(this._tenant, webUrl);
    if (!loc) return error(404, 'Web not found');
    const { web } = loc;
    const lower = path.toLowerCase();

    if (lower === 'site') {
      const [t, c] = loc.site.rootWeb.webTemplate.split('#');
      return respond(200, {
        Id: loc.site.id,
        Url: loc.site.url,
        ServerRelativeUrl: serverRelativeOf(loc.site.url),
        ReadOnly: loc.site.readOnly,
        IsHubSite: loc.site.isHubSite,
        RootWeb: { WebTemplate: t, Configuration: Number(c || 0) }
      });
    }
    if (lower === 'site/features' || lower === 'web/features') {
      const features = (lower === 'site/features' ? loc.site.features : web.features) || [];
      return respond(200, {
        value: features.map((f) => ({ DefinitionId: f.id, DisplayName: f.displayName }))
      });
    }
    if (lower === 'site/customscriptsafedomains') {
      if (!loc.site.customScriptSafeDomains) return error(403, 'Access denied');
      return respond(200, { value: loc.site.customScriptSafeDomains.map((d) => ({ DomainName: d })) });
    }
    if (lower === 'web') return respond(200, webJson(web));
    if (lower === 'web/navigation/quicklaunch' || lower === 'web/navigation/topnavigationbar') {
      if (!web.navigation) return error(403, 'Access denied');
      // The fake puts every link in Quick Launch: the first as a heading, the rest as its children.
      if (lower === 'web/navigation/topnavigationbar' || web.navigation.length === 0) {
        return respond(200, { value: [] });
      }
      const [first, ...rest] = web.navigation;
      return respond(200, {
        value: [
          { Title: 'Links', Url: first, Children: rest.map((u, i) => ({ Title: 'Link ' + i, Url: u })) }
        ]
      });
    }
    if (lower === 'web/webs') return respond(200, { value: (web.webs || []).map(webJson) });
    if (lower === 'web/lists') {
      return respond(200, {
        value: web.lists.map((l) => ({
          Id: l.id,
          Title: l.title,
          BaseTemplate: l.baseTemplate,
          BaseType: l.baseType === undefined ? 1 : l.baseType,
          ItemCount: l.items.length,
          Hidden: l.hidden === true,
          RootFolder: { ServerRelativeUrl: l.rootFolderServerRelativeUrl },
          ContentTypes: (l.contentTypeIds || []).map((id) => ({ StringId: id }))
        }))
      });
    }
    if (lower === 'web/effectivebasepermissions') {
      const p = web.permissions || DEFAULT_MOCK_PERMISSIONS;
      const kinds = [1, 2, 3];
      if (p.manageWeb) kinds.push(PERMISSION_KIND.manageWeb);
      if (p.addAndCustomizePages) kinds.push(PERMISSION_KIND.addAndCustomizePages);
      const mask = permissionMaskFor(kinds);
      return respond(200, { High: String(mask.high), Low: String(mask.low) });
    }
    if (lower === 'web/currentuser') {
      const u = this._tenant.currentUser;
      return respond(200, {
        Title: u.displayName,
        LoginName: u.login ? 'i:0#.f|membership|' + u.login : undefined,
        Email: u.login
      });
    }
    const listMatch = /^web\/lists\(guid'([0-9a-f-]{36})'\)\/(items|fields)$/i.exec(path);
    if (listMatch) {
      const list = web.lists.filter((l) => l.id.toLowerCase() === listMatch[1].toLowerCase())[0];
      if (!list) return error(404, 'List not found');
      if (listMatch[2].toLowerCase() === 'fields') {
        const names = ['ID', 'Id', 'FSObjType'].concat(STANDARD_ITEM_FIELDS as string[]).concat(list.fields);
        return respond(200, { value: names.map((n) => ({ InternalName: n })) });
      }
      return this._items(url.substring(0, marker) + '/_api/' + path, list, params);
    }
    const fileMatch = /^web\/GetFileByServerRelativePath\(decodedurl='((?:[^']|'')*)'\)(?:\/(.*))?$/i.exec(
      path
    );
    if (fileMatch) {
      const serverRelative = decodeURIComponent(fileMatch[1]).replace(/''/g, "'");
      const failure = ((this._options.faults || {}).fileTextFailures || []).filter(
        (f) => f.serverRelativeUrl.toLowerCase() === serverRelative.toLowerCase()
      )[0];
      const found = this._findFile(web, serverRelative);
      const tail = fileMatch[2] || '';
      if (tail === '') {
        // File metadata (F1 size check). An injected read failure applies here too.
        if (failure) return error(STATUS_FOR_KIND[failure.kind], 'Injected failure');
        if (!found) return error(404, 'File not found');
        return respond(200, { Length: String(sizeOf(found.item)) });
      }
      if (tail === '$value') {
        if (failure) return error(STATUS_FOR_KIND[failure.kind], 'Injected failure');
        if (!found) return error(404, 'File not found');
        return respond(200, found.item.text || '');
      }
      if (/^GetLimitedWebPartManager\(scope=1\)\/WebParts$/i.test(tail)) {
        if (!found) return error(404, 'File not found');
        return respond(200, {
          value: (found.item.webParts || []).map((wp) => ({
            Id: wp.id,
            ZoneId: wp.zoneId,
            WebPart: {
              Title: wp.title,
              Hidden: wp.hidden,
              IsClosed: wp.isClosed,
              ZoneIndex: wp.zoneIndex,
              Properties: wp.properties
            }
          }))
        });
      }
    }
    return error(400, 'Endpoint not supported by the fake');
  }

  private _findFile(
    web: IMockWeb,
    serverRelative: string
  ): { list: IMockList; item: IMockList['items'][number] } | undefined {
    let found: { list: IMockList; item: IMockList['items'][number] } | undefined;
    web.lists.forEach((list) =>
      list.items.forEach((item) => {
        if (!found && fileRefOf(list, item).toLowerCase() === serverRelative.toLowerCase())
          found = { list, item };
      })
    );
    return found;
  }

  private _items(listItemsBase: string, list: IMockList, params: URLSearchParams): IFakeResponse {
    const select = (params.get('$select') || '').split(',').filter((s) => s !== '');
    const known = ['Id', 'ID', 'FSObjType', 'ContentType', 'File']
      .concat(STANDARD_ITEM_FIELDS as string[])
      .concat(list.fields);
    const unknown = select.filter((s) => known.indexOf(s.split('/')[0]) < 0);
    if (unknown.length > 0) {
      return error(400, "The field or property '" + unknown[0] + "' does not exist.");
    }
    const top = parseInt(params.get('$top') || '100', 10);
    const skip = /p_ID=(\d+)/.exec(params.get('$skiptoken') || '');
    const after = skip ? parseInt(skip[1], 10) : 0;
    const remaining = list.items
      .slice()
      .sort((a, b) => a.id - b.id)
      .filter((i) => i.id > after);
    const pageItems = remaining.slice(0, top);
    const topLevel = select.map((s) => s.split('/')[0]);
    const rows = pageItems.map((item) => {
      const row: Record<string, unknown> = {
        Id: item.id,
        ID: item.id,
        FSObjType: 0,
        FileRef: fileRefOf(list, item),
        FileLeafRef: item.fileLeafRef,
        File_x0020_Type: fileTypeOf(item) || null,
        ContentTypeId: item.contentTypeId,
        Title: item.title === undefined ? null : item.title,
        Author: personJson(item.author),
        Editor: personJson(item.editor),
        Created: item.created,
        Modified: item.modified,
        File: { Length: String(sizeOf(item)) },
        ContentType: item.contentTypeName === undefined ? undefined : { Name: item.contentTypeName }
      };
      list.fields.forEach((f) => {
        if (topLevel.indexOf(f) >= 0) row[f] = itemFieldValue(list, item, f);
      });
      return row;
    });
    const body: Record<string, unknown> = { value: rows };
    if (remaining.length > pageItems.length) {
      const next = new URLSearchParams(params.toString());
      next.set('$skiptoken', 'Paged=TRUE&p_ID=' + pageItems[pageItems.length - 1].id);
      body['odata.nextLink'] = listItemsBase + '?' + next.toString();
    }
    return respond(200, body);
  }

  // ---- search ------------------------------------------------------------------------------

  private _handleSearch(url: string, body: unknown): IFakeResponse {
    if (!/\/_api\/search\/postquery$/i.test(url)) return error(404, 'Not found');
    const req = ((body || {}) as { request?: Record<string, unknown> }).request;
    if (!req) return error(400, 'Missing request');
    const kql = String(req.Querytext || '');
    const classes = this._all(/contentclass:(\w+)/g, kql);
    const exts = this._all(/FileExtension:(\w+)/g, kql).map((e) => e.toLowerCase());
    const paths = this._all(/path:"([^"]+)"/g, kql);
    const after = /IndexDocId>(\d+)/.exec(kql);
    const afterId = after ? parseInt(after[1], 10) : 0;
    const startRow = Number(req.StartRow || 0);
    const rowLimit = Number(req.RowLimit || 10);
    const select = (req.SelectProperties as string[]) || [];

    const index = deriveSearchIndex(this._tenant, (this._options.faults || {}).accessDeniedSites);
    const matching = index
      .filter((e) => classes.length === 0 || classes.indexOf(e.contentclass) >= 0)
      .filter(
        (e) => exts.length === 0 || (e.fileExtension !== undefined && exts.indexOf(e.fileExtension) >= 0)
      )
      .filter((e) => paths.length === 0 || paths.some((p) => isWithinSite(e.path, p)))
      .filter((e) => e.docId > afterId)
      .sort((a, b) => a.docId - b.docId);
    const pageRows = matching.slice(startRow, startRow + rowLimit);
    return respond(200, {
      ElapsedTime: 1,
      PrimaryQueryResult: {
        RelevantResults: {
          TotalRows: matching.length,
          RowCount: pageRows.length,
          Table: { Rows: pageRows.map((e) => ({ Cells: this._cells(e, select) })) }
        }
      }
    });
  }

  private _cells(
    e: IMockSearchEntry,
    select: string[]
  ): { Key: string; Value: string | null; ValueType: string }[] {
    const editor = e.editor;
    const values: Record<string, string | undefined> = {
      Path: e.path,
      Title: e.title,
      WebTemplate: e.webTemplate,
      SPSiteURL: e.siteUrl,
      SPWebUrl: e.webUrl,
      SiteId: e.siteId,
      WebId: e.webId,
      DocId: String(e.docId),
      FileExtension: e.fileExtension,
      ContentTypeId: e.contentTypeId,
      Author: e.author && e.author.displayName,
      EditorOWSUSER: editor
        ? (editor.login || '') +
          ' | ' +
          (editor.displayName || '') +
          ' | 693A30232E667C6D656D6265727368697020 i:0#.f|membership|' +
          (editor.login || '')
        : undefined,
      ModifiedBy: editor && editor.displayName,
      LastModifiedTime: e.modified,
      Size: e.size === undefined ? undefined : String(e.size)
    };
    return select.map((k) => ({
      Key: k,
      Value: values[k] === undefined ? null : (values[k] as string),
      ValueType: 'Edm.String'
    }));
  }

  private _all(re: RegExp, text: string): string[] {
    const out: string[] = [];
    let m = re.exec(text);
    while (m) {
      out.push(m[1]);
      m = re.exec(text);
    }
    return out;
  }
}
