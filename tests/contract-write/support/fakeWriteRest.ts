/**
 * In-memory fake of the SharePoint REST write endpoints LiveWriteProvider uses (IWriteHttp).
 * It never touches the network. It models files, sitepages ids, checkout, savepage (the first
 * saved Title names the file, F-07, with an option to simulate a server rename), publish versions,
 * the HTML page sequence (sitepages/pages create with the HTML Page content type, the verifying
 * @filePath read and the htmlpages save) and recycle. It records every request and every path it
 * changed, so tests can prove originals were never touched and that nothing could have overwritten
 * a file.
 *
 * Deliberate fidelity notes:
 * - An unknown endpoint answers 400 and is listed in `unexpected` (tests assert it stays empty).
 *   A generic upload (Files/AddUsingPath) is deliberately NOT modelled: it does not create an HTML
 *   page, so any such request lands in `unexpected`.
 * - Creating an HTML page whose name exists does not fail: like the service, it conflict-renames
 *   (plan.html -> plan(2).html). An htmlpages save with a stale currentVersion answers 409.
 * - Versions: a new page is 0.1, each savepage or htmlpages save adds 0.1, publish moves to the
 *   next major. UIVersion is major * 512 + minor.
 */
import type { IWriteHttp, IWriteHttpResponse, WriteHttpAccept } from '../../../src/contracts';

export interface IFakeWriteRequest {
  method: 'GET' | 'POST';
  url: string;
  accept?: WriteHttpAccept;
  body?: unknown;
  ifMatch?: string;
  contentType?: string;
}

export interface IFakeFault {
  /** Applies to requests whose URL matches. */
  match: RegExp;
  method?: 'GET' | 'POST';
  status: number;
  headers?: Record<string, string>;
  /** How many times (default 1). */
  times?: number;
}

export interface IFakeWriteRestOptions {
  /** Existing files: server-relative path -> text. */
  existingFiles?: Record<string, string>;
  /** Web URLs (absolute) without a Site Pages library. */
  websWithoutSitePages?: string[];
  /** Web URLs with the HtmlPages feature active. */
  htmlFeatureWebs?: string[];
  /** Requested base name (Title on first save) -> file name the server chooses instead. */
  serverRenames?: Record<string, string>;
  /** Requested HTML page name -> name the service returns instead (simulates a conflict rename). */
  htmlRenames?: Record<string, string>;
  /** Fields merged into the sitepages/pages create response for an HTML page (tamper tests). */
  htmlCreateOverrides?: Record<string, unknown>;
  /** Fields merged into the verifying @filePath read (tamper tests). */
  htmlVerifyOverrides?: Record<string, unknown>;
  /** Body of a successful htmlpages save (default { UIVersion: <new version> }). */
  htmlSaveResponse?: unknown;
  /** The server's own spelling of a web path (lower-case path -> path), for case-sensitivity tests. */
  webPathCasing?: Record<string, string>;
  /** After an HTML page save, the file at that address has a different UniqueId (substitution test). */
  htmlSaveSwapsUniqueId?: boolean;
  faults?: IFakeFault[];
}

interface IFakeFile {
  path: string;
  uniqueId: string;
  listItemId: number;
  version: string;
  modifiedAt: string;
  text?: string;
  recycled?: boolean;
  original: boolean;
  /** Set for HTML pages created through sitepages/pages. */
  contentTypeId?: string;
}

export const FAKE_HTML_PAGE_CT = '0x0101009D1CB255DA76424F860D91F20E6C411800EE3B4FE2C29A4DCDB55229ADEB3DBFE4';

/** UIVersion of a version label: major * 512 + minor. */
export function uiVersionOf(label: string): number {
  const parts = label.split('.').map((x) => Number(x) || 0);
  return parts[0] * 512 + (parts[1] || 0);
}

interface IFakePage {
  id: number;
  folder: string;
  filePath: string;
  named: boolean;
  checkedOut: boolean;
  title: string;
  canvas: string;
  description?: string;
}

const HTML_FEATURE = 'b35f1374-dbc0-454a-973c-2a0ab62d5afa';

function res(status: number, body: unknown, headers?: Record<string, string>): IWriteHttpResponse {
  const h: Record<string, string> = {};
  Object.keys(headers || {}).forEach((k) => (h[k.toLowerCase()] = (headers || {})[k]));
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return { status, getHeader: (n: string) => h[n.toLowerCase()], text: async () => text };
}

function decodeDu(v: string): string {
  return decodeURIComponent(v).replace(/''/g, "'");
}


export class FakeWriteRest implements IWriteHttp {
  public readonly requests: IFakeWriteRequest[] = [];
  public readonly unexpected: string[] = [];
  private readonly _files = new Map<string, IFakeFile>();
  private readonly _pages = new Map<number, IFakePage>();
  private readonly _mutated: string[] = [];
  private readonly _opts: IFakeWriteRestOptions;
  private _faults: IFakeFault[];
  private _clock = Date.parse('2026-12-05T10:00:00Z');
  private _ids = 0;
  private _nextItemId = 100;

  constructor(options: IFakeWriteRestOptions = {}) {
    this._opts = options;
    this._faults = (options.faults || []).map((f) => ({ ...f, times: f.times || 1 }));
    Object.keys(options.existingFiles || {}).forEach((p) => {
      this._files.set(p.toLowerCase(), {
        path: p,
        uniqueId: this._guid(),
        listItemId: this._nextItemId++,
        version: '1.0',
        modifiedAt: '2020-01-01T00:00:00Z',
        text: (options.existingFiles || {})[p],
        original: true
      });
    });
  }

  // ---- IWriteHttp ----------------------------------------------------------------------------

  public async get(url: string, accept: WriteHttpAccept): Promise<IWriteHttpResponse> {
    this.requests.push({ method: 'GET', url, accept });
    return this._fault('GET', url) || this._get(url);
  }

  public async postJson(url: string, body: unknown, options?: { ifMatch?: string }): Promise<IWriteHttpResponse> {
    const r: IFakeWriteRequest = { method: 'POST', url, body };
    if (options && options.ifMatch) r.ifMatch = options.ifMatch;
    this.requests.push(r);
    return this._fault('POST', url) || this._post(url, body, options && options.ifMatch);
  }

  public async postText(url: string, body: string, contentType: string): Promise<IWriteHttpResponse> {
    this.requests.push({ method: 'POST', url, body, contentType });
    return this._fault('POST', url) || this._saveHtml(url, body);
  }

  // ---- test helpers --------------------------------------------------------------------------

  /** A person edits a file after creation (rollback must then refuse). */
  public editFile(path: string): void {
    const f = this._files.get(path.toLowerCase());
    if (f) {
      f.version = (Number(f.version) + 0.1).toFixed(1);
      f.modifiedAt = this._tick();
    }
  }

  public fileState(path: string): IFakeFile | undefined {
    const f = this._files.get(path.toLowerCase());
    return f && !f.recycled ? { ...f } : undefined;
  }

  public mutatedPaths(): string[] {
    return this._mutated.slice();
  }

  public postCount(): number {
    return this.requests.filter((r) => r.method === 'POST').length;
  }

  // ---- routing -------------------------------------------------------------------------------

  private _split(url: string): { origin: string; webPath: string; api: string } | undefined {
    const i = url.toLowerCase().indexOf('/_api/');
    if (i < 0) return undefined;
    const u = new URL(url.substring(0, i));
    return { origin: u.protocol + '//' + u.host, webPath: u.pathname.replace(/\/+$/, ''), api: url.substring(i + 6) };
  }

  private _get(url: string): IWriteHttpResponse {
    const p = this._split(url);
    if (!p) return this._unknown(url);
    const webUrl = (p.origin + p.webPath).toLowerCase();
    let m: RegExpExecArray | null;
    if (/^web\/lists\?/i.test(p.api)) {
      const none = (this._opts.websWithoutSitePages || []).some((w) => w.toLowerCase().replace(/\/+$/, '') === webUrl);
      return res(200, {
        value: none ? [] : [{ Id: '11111111-2222-4333-8444-555555555555', RootFolder: { ServerRelativeUrl: this._serverWeb(p.webPath) + '/SitePages' } }]
      });
    }
    if (/^web\/features\?/i.test(p.api)) {
      const on = (this._opts.htmlFeatureWebs || []).some((w) => w.toLowerCase().replace(/\/+$/, '') === webUrl);
      return res(200, { value: on ? [{ DefinitionId: HTML_FEATURE }, { DefinitionId: '00000000-0000-0000-0000-000000000001' }] : [] });
    }
    if (
      (m = /^web\/GetFileByServerRelativePath\(DecodedUrl=@filePath\)\?\$select=UniqueId,ServerRelativeUrl,UIVersion,ListItemAllFields\/Id,ListItemAllFields\/ContentTypeId,ListItemAllFields\/FileLeafRef&\$expand=ListItemAllFields&@filePath=(.+)$/.exec(
        p.api
      ))
    ) {
      const lit = /^'((?:[^']|'')*)'$/.exec(decodeURIComponent(m[1]));
      const f = lit ? this.fileState(lit[1].replace(/''/g, "'")) : undefined;
      if (!f) return res(404, { 'odata.error': { message: { value: 'File Not Found.' } } });
      return res(200, {
        UniqueId: f.uniqueId,
        ServerRelativeUrl: f.path,
        UIVersion: uiVersionOf(f.version),
        ListItemAllFields: {
          Id: f.listItemId,
          ContentTypeId: f.contentTypeId || '0x0101',
          FileLeafRef: f.path.substring(f.path.lastIndexOf('/') + 1)
        },
        ...(this._opts.htmlVerifyOverrides || {})
      });
    }
    if ((m = /^web\/GetFileByServerRelativePath\(decodedurl='((?:[^']|'')*)'\)\/ListItemAllFields\?/i.exec(p.api))) {
      const f = this.fileState(decodeDu(m[1]));
      return f ? res(200, { Id: f.listItemId }) : res(404, { error: 'not found' });
    }
    if ((m = /^web\/GetFileByServerRelativePath\(decodedurl='((?:[^']|'')*)'\)\?/i.exec(p.api))) {
      const f = this.fileState(decodeDu(m[1]));
      if (!f) return res(404, { 'odata.error': { message: { value: 'File Not Found.' } } });
      return res(
        200,
        { Exists: true, UniqueId: f.uniqueId, UIVersionLabel: f.version, TimeLastModified: f.modifiedAt, ServerRelativeUrl: f.path },
        { ETag: '"{' + f.uniqueId.toUpperCase() + '},' + f.version + '"' }
      );
    }
    if ((m = /^sitepages\/pages\((\d+)\)\?/i.exec(p.api))) {
      const page = this._pages.get(Number(m[1]));
      const f = page ? this.fileState(page.filePath) : this._byItemId(Number(m[1]));
      if (!f) return res(404, {});
      const name = f.path.substring(f.path.lastIndexOf('/') + 1);
      return res(200, {
        Id: f.listItemId,
        FileName: name,
        Title: page ? page.title : name,
        CanvasContent1: page ? page.canvas : '',
        Url: 'SitePages/' + name
      });
    }
    if (/^web\?/i.test(p.api)) return res(200, { Id: 'web', ServerRelativeUrl: p.webPath || '/' });
    return this._unknown(url);
  }

  private _post(url: string, body: unknown, ifMatch: string | undefined): IWriteHttpResponse {
    const p = this._split(url);
    if (!p) return this._unknown(url);
    let m: RegExpExecArray | null;
    if (/^sitepages\/pages$/i.test(p.api) && body && typeof body === 'object' && 'ContentTypeId' in (body as object)) {
      return this._createHtmlPage(p.webPath, body as Record<string, unknown>, p.origin);
    }
    if (/^sitepages\/pages$/i.test(p.api)) {
      const folder = p.webPath + '/SitePages';
      const id = this._nextItemId++;
      const tmp = folder + '/__temporary-' + id + '.aspx';
      const f: IFakeFile = { path: tmp, uniqueId: this._guid(), listItemId: id, version: '0.1', modifiedAt: this._tick(), original: false };
      this._files.set(tmp.toLowerCase(), f);
      this._mutated.push(tmp);
      this._pages.set(id, { id, folder, filePath: tmp, named: false, checkedOut: true, title: '', canvas: '' });
      return res(201, { Id: id });
    }
    if ((m = /^sitepages\/pages\((\d+)\)\/(checkoutpage|savepage|publish)$/i.exec(p.api))) {
      const page = this._pages.get(Number(m[1]));
      if (!page) return res(404, {});
      const verb = m[2].toLowerCase();
      if (verb === 'checkoutpage') {
        page.checkedOut = true;
        return res(200, { value: true });
      }
      const f = this._files.get(page.filePath.toLowerCase()) as IFakeFile;
      if (verb === 'savepage') {
        if (ifMatch !== '*') return res(412, {});
        if (!page.checkedOut) return res(423, {});
        const b = (body || {}) as Record<string, string>;
        if (typeof b.Title === 'string') page.title = b.Title;
        if (typeof b.CanvasContent1 === 'string') page.canvas = b.CanvasContent1;
        if (typeof b.Description === 'string') page.description = b.Description;
        if (!page.named && page.title) {
          // F-07: the first saved Title names the file (spaces become hyphens), unless renamed.
          const derived = page.title.replace(/\s+/g, '-') + '.aspx';
          const chosen = (this._opts.serverRenames || {})[page.title] || derived;
          let finalPath = page.folder + '/' + chosen;
          if (this._files.has(finalPath.toLowerCase())) finalPath = page.folder + '/' + chosen.replace(/\.aspx$/i, '') + '(1).aspx';
          this._files.delete(page.filePath.toLowerCase());
          f.path = finalPath;
          this._files.set(finalPath.toLowerCase(), f);
          this._mutated.push(finalPath);
          page.filePath = finalPath;
          page.named = true;
        }
        f.version = (Number(f.version) + 0.1).toFixed(1);
        f.modifiedAt = this._tick();
        this._mutated.push(f.path);
        return res(200, {});
      }
      // publish
      f.version = String(Math.floor(Number(f.version)) + 1) + '.0';
      f.modifiedAt = this._tick();
      page.checkedOut = false;
      this._mutated.push(f.path);
      return res(200, {});
    }
    if ((m = /^web\/GetFileByServerRelativePath\(decodedurl='((?:[^']|'')*)'\)\/recycle\(\)$/i.exec(p.api))) {
      const path = decodeDu(m[1]);
      const f = this._files.get(path.toLowerCase());
      if (!f || f.recycled) return res(404, {});
      f.recycled = true;
      this._mutated.push(f.path);
      return res(200, { value: 'aaaaaaaa-0000-4000-8000-' + ('000000000000' + f.listItemId).slice(-12) });
    }
    return this._unknown(url);
  }

  /** sitepages/pages for an HTML page: never fails on an existing name; conflict-renames like the service. */
  private _createHtmlPage(webPath: string, body: Record<string, unknown>, origin: string): IWriteHttpResponse {
    const folder = this._serverWeb(webPath) + '/SitePages';
    const requested = String(body.Name || '');
    let name = (this._opts.htmlRenames || {})[requested] || requested;
    for (let n = 2; this._files.has((folder + '/' + name).toLowerCase()); n++) {
      name = requested.replace(/\.html$/i, '') + '(' + n + ').html';
    }
    const path = folder + '/' + name;
    const f: IFakeFile = {
      path,
      uniqueId: this._guid(),
      listItemId: this._nextItemId++,
      version: '0.1',
      modifiedAt: this._tick(),
      text: '',
      original: false,
      // A child of the HTML Page content type, as the service may return.
      contentTypeId: String(body.ContentTypeId) === FAKE_HTML_PAGE_CT ? FAKE_HTML_PAGE_CT + '00AA' : '0x0101'
    };
    this._files.set(path.toLowerCase(), f);
    this._mutated.push(path);
    return res(201, {
      Id: f.listItemId,
      UniqueId: f.uniqueId,
      FileName: name,
      AbsoluteUrl: origin + path,
      Path: { DecodedUrl: 'SitePages/' + name },
      Url: 'SitePages/' + name,
      ...(this._opts.htmlCreateOverrides || {})
    });
  }

  /** htmlpages/pages(id)/save(currentVersion=N,generateNewVersion=true): updates an existing HTML page only. */
  private _saveHtml(url: string, body: string): IWriteHttpResponse {
    const p = this._split(url);
    const m = p && /^htmlpages\/pages\((\d+)\)\/save\(currentVersion=(-?\d+),generateNewVersion=(true|false)\)$/.exec(p.api);
    if (!p || !m) return this._unknown(url);
    const f = this._byItemId(Number(m[1]));
    if (!f || !f.contentTypeId) return res(404, {});
    if (Number(m[2]) !== uiVersionOf(f.version)) return res(409, { error: 'version conflict' });
    f.text = body;
    if (this._opts.htmlSaveSwapsUniqueId) f.uniqueId = this._guid();
    f.version = (Number(f.version) + 0.1).toFixed(1);
    f.modifiedAt = this._tick();
    this._mutated.push(f.path);
    return res(200, this._opts.htmlSaveResponse !== undefined ? this._opts.htmlSaveResponse : { UIVersion: uiVersionOf(f.version) });
  }

  // ---- internals -----------------------------------------------------------------------------

  private _serverWeb(webPath: string): string {
    return (this._opts.webPathCasing || {})[webPath.toLowerCase()] || webPath;
  }

  private _fault(method: 'GET' | 'POST', url: string): IWriteHttpResponse | undefined {
    const f = this._faults.find((x) => (!x.method || x.method === method) && x.match.test(url) && (x.times || 0) > 0);
    if (!f) return undefined;
    f.times = (f.times || 1) - 1;
    return res(f.status, { error: 'fault' }, f.headers);
  }

  private _byItemId(id: number): IFakeFile | undefined {
    return Array.from(this._files.values()).filter((f) => f.listItemId === id && !f.recycled)[0];
  }

  private _unknown(url: string): IWriteHttpResponse {
    this.unexpected.push(url);
    return res(400, { error: 'unknown endpoint' });
  }

  private _guid(): string {
    this._ids++;
    return '0000' + ('0000' + this._ids.toString(16)).slice(-4) + '-1111-4222-8333-' + ('000000000000' + this._ids).slice(-12);
  }

  private _tick(): string {
    this._clock += 1000;
    return new Date(this._clock).toISOString();
  }
}
