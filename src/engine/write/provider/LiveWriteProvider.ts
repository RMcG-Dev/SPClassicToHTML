/**
 * LiveWriteProvider: IWritableSharePointProvider over SharePoint REST as the signed-in user
 * (D-031). It is the ONLY place that sends write requests, and it enforces every safety rule
 * itself (W3, W4, W6, W8), whatever the caller or the UI already checked:
 *
 * - construction needs a valid Convert mode grant, a non-empty allow-list and tenant hosts;
 * - every URL passes writeRequestPolicy (https, tenant host, inside the allow-list, endpoint
 *   allow-list, GET and POST only) before it reaches the HTTP client;
 * - a target that exists is refused, never overwritten and never retried under another name
 *   (D-032); an HTML page is created only through the HTML Pages sequence (sitepages/pages, a
 *   verifying read, htmlpages save), and a conflict-renamed page is a refusal, never a success;
 * - if the server names a new page differently, the page stops there and the created draft is
 *   recorded so rollback can recycle it;
 * - recycle (never a permanent removal) only touches an object whose UniqueId, UIVersionLabel and
 *   TimeLastModified still match what the run recorded (D-045);
 * - throttling (429/503) is reported as ProviderError('throttled') with retryAfterMs; this class
 *   never retries, the caller decides.
 *
 * Everything read back from SharePoint is untrusted data (A6). No authentication material is
 * read or logged, and nothing is sent anywhere but the tenant's own SharePoint.
 */
import {
  type AbsoluteUrl,
  type ICreatedObject,
  type ICreatePageRequest,
  type IFileState,
  type IHtmlPagesSettings,
  type IModernPageSnapshot,
  type IRecycleResult,
  type IUploadFileRequest,
  type IWritableSharePointProvider,
  type IWriteHttp,
  type IWriteHttpResponse,
  type IWriteOperation,
  type IWriteSafetyConfig,
  type ServerRelativeUrl,
  type WriteHttpAccept,
  type WriteOperationKind,
  ProviderError,
  WriteRefusedError,
  isProviderError,
  isWriteRefusedError,
  stableHash
} from '../../../contracts';
import { originOf, tryParseUrl } from '../../shared';
import {
  WRITE_MODULE_MARKER,
  assertAllowedTarget,
  assertSafeFileName,
  assertSafePageContent,
  isAllowedTarget,
  validateSafetyConfig
} from '../guard';
import { parseCanvas, serialiseCanvas } from './canvasContent';
import {
  HTML_PAGE_CONTENT_TYPE_ID,
  HTML_PAGE_MAX_SAVE_BYTES,
  HTML_PAGE_VERIFY_QUERY,
  HTML_PAGES_FEATURE_ID,
  assertAllowedWriteRequest,
  attachCreatedForReview,
  encodeDecodedUrlParameter,
  encodeFilePathAlias,
  isBareHtmlName,
  utf8Length,
  withUtf8Bom,
  type IWriteRequest,
  type IWriteRequestPolicyConfig
} from './writeRequestPolicy';

/**
 * Normalise a decoded server-relative path from SharePoint: backslashes to slashes, duplicate
 * slashes collapsed, one leading slash. Never lower-cased and traversal is never resolved.
 */
function normalisePath(path: string | undefined): string | undefined {
  if (typeof path !== 'string' || !path) return undefined;
  return '/' + path.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\/+/, '');
}

/**
 * Same HTML page path: the folder part (the web and Site Pages) compared case-insensitively, as
 * SharePoint does, the file name exactly (a different spelling of the name is a rename).
 */
function samePagePath(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const ia = a.lastIndexOf('/');
  const ib = b.lastIndexOf('/');
  return a.substring(ia + 1) === b.substring(ib + 1) && a.substring(0, ia).toLowerCase() === b.substring(0, ib).toLowerCase();
}

/** Untrusted text from a response, capped for a message. */
function cap(text: string, max = 200): string {
  return text.length > max ? text.substring(0, max) + '...' : text;
}

/** The identity SharePoint returned for a created HTML page, for messages (untrusted values, capped). */
function describeIdentity(created: Json, path: string | undefined): string {
  const pathField = created.Path && typeof created.Path === 'object' ? (created.Path as Json) : {};
  const parts: Array<[string, unknown]> = [
    ['Id', created.Id],
    ['UniqueId', created.UniqueId],
    ['FileName', created.FileName],
    ['AbsoluteUrl', created.AbsoluteUrl],
    ['ServerRelativeUrl', path || pathField.DecodedUrl || created.Url]
  ];
  return parts
    .filter((p) => typeof p[1] === 'string' || typeof p[1] === 'number')
    .map((p) => p[0] + ' ' + cap(String(p[1]), 300))
    .join(', ') || '(no identity returned)';
}

export interface ILiveWriteProviderOptions {
  http: IWriteHttp;
  config: IWriteSafetyConfig;
  /** Clock (ISO strings); tests pass a deterministic one. */
  now?: () => string;
}

type Json = Record<string, unknown>;

function entity(json: unknown): Json {
  const o = json && typeof json === 'object' ? (json as Json) : {};
  const d = o.d;
  return d && typeof d === 'object' ? (d as Json) : o;
}

function collection(json: unknown): Json[] {
  const e = entity(json);
  const v = Array.isArray(e.value) ? e.value : Array.isArray(e.results) ? e.results : [];
  return (v as unknown[]).filter((x): x is Json => !!x && typeof x === 'object');
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function normaliseGuid(v: unknown): string | undefined {
  const s = str(v);
  return s ? s.replace(/[{}]/g, '').trim().toLowerCase() : undefined;
}

function positiveInt(v: unknown): number | undefined {
  return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v > 0 && v < 1e10 ? v : undefined;
}

/** Strip query, fragment and trailing slashes from a web URL; the request policy validates the rest. */
function webBase(webUrl: string): string {
  let base = String(webUrl || '').trim();
  const cut = base.search(/[?#]/);
  if (cut >= 0) base = base.substring(0, cut);
  return base.replace(/\/+$/, '');
}

function requireServerRelative(path: string): void {
  if (typeof path !== 'string' || path.charAt(0) !== '/' || path.indexOf('//') === 0 || /(^|\/)\.\.?(\/|$)/.test(path)) {
    throw new WriteRefusedError('invalid-request', 'Refused: a server-relative URL starting with "/" is required.', String(path));
  }
}

/** Same instant, tolerating different ISO spellings of one time. */
function sameTime(a: string | undefined, b: string | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return !isNaN(ta) && ta === tb;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export class LiveWriteProvider implements IWritableSharePointProvider {
  public readonly kind = 'live' as const;
  public readonly allowList: ReadonlyArray<AbsoluteUrl>;
  public readonly marker = WRITE_MODULE_MARKER;
  private readonly _http: IWriteHttp;
  private readonly _policy: IWriteRequestPolicyConfig;
  private readonly _now: () => string;
  private readonly _log: IWriteOperation[] = [];
  /** UniqueIds of objects this instance created and read back (review M3: the only ones it may recycle). */
  private readonly _createdIds = new Set<string>();
  private _seq = 0;

  constructor(options: ILiveWriteProviderOptions) {
    if (!options || !options.http) {
      throw new WriteRefusedError('invalid-request', 'Refused: the write provider needs an HTTP client.');
    }
    // Refuses (throws) unless the grant, allow-list and tenant hosts are valid.
    this.allowList = Object.freeze(validateSafetyConfig(options.config));
    this._policy = {
      allowList: this.allowList,
      tenantHosts: Object.freeze(options.config.tenantHosts.map((h) => String(h).toLowerCase()))
    };
    this._http = options.http;
    this._now = options.now || ((): string => new Date().toISOString());
  }

  public isAllowedTarget(url: AbsoluteUrl): boolean {
    try {
      return isAllowedTarget(url, { allowList: this.allowList, tenantHosts: this._policy.tenantHosts.slice() });
    } catch {
      return false;
    }
  }

  // ---- reads -------------------------------------------------------------------------------

  public async getFileState(webUrl: AbsoluteUrl, serverRelativeUrl: ServerRelativeUrl): Promise<IFileState> {
    requireServerRelative(serverRelativeUrl);
    this._assertTarget(webUrl);
    this._assertTarget(this._abs(webUrl, serverRelativeUrl));
    const fileApi =
      webBase(webUrl) + "/_api/web/GetFileByServerRelativePath(decodedurl='" + encodeDecodedUrlParameter(serverRelativeUrl) + "')";
    const res = await this._send({ method: 'GET', url: fileApi + '?$select=Exists,UniqueId,UIVersionLabel,TimeLastModified,ServerRelativeUrl' });
    if (res.status === 404) return { exists: false, serverRelativeUrl };
    this._check(res, fileApi);
    const e = entity(await this._json(res, fileApi));
    if (e.Exists === false) return { exists: false, serverRelativeUrl };
    const state: IFileState = {
      exists: true,
      serverRelativeUrl,
      uniqueId: normaliseGuid(e.UniqueId),
      version: str(e.UIVersionLabel),
      modifiedAt: str(e.TimeLastModified)
    };
    const etag = res.getHeader('ETag');
    if (etag) state.etag = etag;
    state.listItemId = await this._listItemId(fileApi);
    return state;
  }

  public async getModernPage(webUrl: AbsoluteUrl, serverRelativeUrl: ServerRelativeUrl): Promise<IModernPageSnapshot> {
    const state = await this.getFileState(webUrl, serverRelativeUrl);
    if (!state.exists || !state.listItemId) return { state, sections: [], unrecognisedControls: [] };
    const url = webBase(webUrl) + '/_api/sitepages/pages(' + state.listItemId + ')?$select=Title,CanvasContent1,FileName';
    const res = await this._send({ method: 'GET', url });
    this._check(res, url);
    const e = entity(await this._json(res, url));
    const parsed = parseCanvas(e.CanvasContent1);
    return { state, title: str(e.Title), sections: parsed.sections, unrecognisedControls: parsed.unrecognisedControls };
  }

  public async getHtmlFilesState(webUrl: AbsoluteUrl): Promise<IHtmlPagesSettings> {
    this._assertTarget(webUrl);
    const url = webBase(webUrl) + '/_api/web/features?$select=DefinitionId';
    // F-12: no documented property exposes 'Allow HTML files', so it is always reported unknown.
    const unknownToggle = "The 'Allow HTML files' setting cannot be read through a documented API (F-12).";
    try {
      const res = await this._send({ method: 'GET', url });
      this._check(res, url);
      const ids = collection(await this._json(res, url)).map((f) => normaliseGuid(f.DefinitionId));
      return {
        htmlPagesFeature: ids.indexOf(HTML_PAGES_FEATURE_ID) >= 0 ? 'active' : 'inactive',
        allowHtmlFiles: 'unknown',
        detail: unknownToggle
      };
    } catch (e) {
      if (isProviderError(e) && e.kind === 'throttled') throw e;
      if (isWriteRefusedError(e)) throw e;
      return { htmlPagesFeature: 'unknown', allowHtmlFiles: 'unknown', detail: 'The site features could not be read. ' + unknownToggle };
    }
  }

  // ---- writes ------------------------------------------------------------------------------

  public async createModernPage(req: ICreatePageRequest): Promise<ICreatedObject> {
    const parsedWeb = tryParseUrl(webBase(req.webUrl));
    const guessFolder = (parsedWeb ? parsedWeb.pathname.replace(/\/+$/, '') : '') + '/SitePages';
    const op = this._startOp('create-page', req.runId, req.waveId, this._abs(req.webUrl, guessFolder + '/' + req.fileName), req.sourceUrl);
    let pageId: number | undefined;
    let folder: string | undefined;
    let pending: ICreatedObject | undefined;
    try {
      // 1. Checks that need no request.
      this._assertTarget(req.webUrl);
      assertSafeFileName(req.fileName, ['aspx']);
      assertSafePageContent(req.content);

      // 2. Site Pages library of the web (D-037: refused when the web has none).
      folder = await this._sitePagesFolder(req.webUrl);
      const targetPath = folder + '/' + req.fileName;
      const targetUrl = this._abs(req.webUrl, targetPath);
      op.targetUrl = targetUrl;
      this._assertTarget(targetUrl);

      // 3. Never overwrite (W4, D-032): refuse if the name exists. No retry under another name.
      const before = await this.getFileState(req.webUrl, targetPath);
      if (before.exists) {
        throw new WriteRefusedError('target-exists', 'Refused: a page with this name already exists; nothing was overwritten.', targetUrl);
      }

      // 4. Create (a checked-out draft with a temporary name), check out, first save with Title = base name.
      const base = webBase(req.webUrl) + '/_api/sitepages/pages';
      const createdAt = this._now();
      const created = await this._postJson(base, { PageLayoutType: 'Article', PromotedState: 0 });
      pageId = positiveInt(entity(created).Id);
      if (!pageId) throw new ProviderError('fatal', 'SharePoint did not return the new page id.', { url: base });
      pending = {
        kind: 'modern-page',
        siteUrl: this.allowList.filter((a) => this._withinSite(req.webUrl, a))[0] || webBase(req.webUrl),
        webUrl: req.webUrl,
        url: targetUrl,
        serverRelativeUrl: targetPath,
        listItemId: pageId,
        uniqueId: '',
        createdAt,
        version: '',
        modifiedAt: '',
        published: false
      };
      const pageApi = base + '(' + pageId + ')';
      await this._postJson(pageApi + '/checkoutpage', {});
      const baseName = req.fileName.replace(/\.aspx$/i, '');
      await this._postJson(pageApi + '/savepage', { Title: baseName }, '*');

      // 5. The server derives the file name from the first saved title (F-07): read it back.
      const named = entity(await this._getJson(pageApi + '?$select=Id,FileName'));
      const fileName = str(named.FileName);
      if (!fileName || fileName.toLowerCase() !== req.fileName.toLowerCase()) {
        const shown = fileName ? fileName : '(no name)';
        let renamedUrl: string | undefined;
        if (fileName && this._isBareName(fileName)) {
          op.created = await this._capture(req.webUrl, folder + '/' + fileName, createdAt, false);
          renamedUrl = op.created ? op.created.url : this._abs(req.webUrl, folder + '/' + fileName);
        }
        throw new WriteRefusedError(
          'name-changed-by-server',
          'SharePoint saved the page under a different name (' +
            shown +
            '); the content was not saved and the run stopped for this page. The draft is listed in the manifest for review or rollback.',
          renamedUrl
        );
      }

      // 6. Save the real title and content, then publish when asked.
      const body: Record<string, unknown> = {
        Title: req.content.title,
        CanvasContent1: serialiseCanvas(req.content.sections, req.runId + '|' + targetPath)
      };
      if (typeof req.content.description === 'string') body.Description = req.content.description;
      await this._postJson(pageApi + '/savepage', body, '*');
      if (req.publish) await this._postJson(pageApi + '/publish', {});

      // 7. Record the state AFTER the last write (D-045) so rollback can tell whether it changed.
      const result = await this._capture(req.webUrl, targetPath, createdAt, !!req.publish);
      if (!result) throw new ProviderError('fatal', 'The new page could not be read back after saving.', { url: targetUrl });
      op.created = result;
      return this._finish(op, result);
    } catch (e) {
      // A page that was created before a later step failed is still recorded, so rollback can find it.
      if (pageId && !op.created && folder !== undefined) {
        op.created = await this._captureByPageId(req.webUrl, folder, pageId);
        // Review M1: the read-back failed too (for example throttled). Record what is known so the
        // page is never orphaned. Its empty uniqueId can never match a live file, so rollback lists it
        // for a person to review instead of recycling it (D-053).
        if (!op.created) op.created = pending;
      }
      throw this._fail(op, e);
    }
  }

  /**
   * Creates an HTML page in the web's Site Pages library (Round 3, WS-R). An HTML page is NOT a file
   * upload: it follows the documented three-call sequence of the tenant's /_html guidance.
   *
   * 1. POST sitepages/pages { Name, ContentTypeId } creates the page item with the exact .html name.
   *    SharePoint may conflict-rename (plan(2).html) instead of failing: a returned name that differs
   *    is a refusal ('name-changed-by-server'), never a success under another name, and nothing is
   *    saved into the renamed item.
   * 2. GET the created file by its normalised path and require UniqueId, item Id, FileLeafRef, path
   *    and the HTML Page content type to match; read a fresh top-level UIVersion.
   * 3. POST htmlpages/pages(<id>)/save(currentVersion=<UIVersion>,generateNewVersion=true) with the
   *    approved HTML prefixed by the UTF-8 BOM (10 MiB including the BOM). The result is a draft.
   *
   * Any item created by step 1 is recorded on the operation (manifest) even when a later step fails.
   * Only a page that completed all three steps can be recycled by this session's rollback; any other
   * created item is left for a person to review, as the guidance requires (no automatic cleanup,
   * no retry after a 409 or an unknown outcome).
   */
  public async uploadFile(req: IUploadFileRequest): Promise<ICreatedObject> {
    const folder = String(req.folderServerRelativeUrl || '').replace(/\/+$/, '');
    const targetPath = folder + '/' + req.fileName;
    const op = this._startOp('upload-file', req.runId, req.waveId, this._abs(req.webUrl, targetPath), undefined);
    try {
      this._assertTarget(req.webUrl);
      assertSafeFileName(req.fileName, ['html']);
      if (!isBareHtmlName(req.fileName)) {
        throw new WriteRefusedError('invalid-request', 'Refused: an HTML page needs a plain file name ending in .html.', String(req.fileName));
      }
      requireServerRelative(folder);
      const targetUrl = this._abs(req.webUrl, targetPath);
      this._assertTarget(targetUrl);
      // D-041: the content must be exactly what was approved.
      if (!req.approval || typeof req.content !== 'string' || stableHash(req.content) !== req.approval.contentHash) {
        throw new WriteRefusedError('not-approved', 'Refused: the file content is not the content that was approved.', targetUrl);
      }
      const body = withUtf8Bom(req.content);
      if (utf8Length(body) > HTML_PAGE_MAX_SAVE_BYTES) {
        throw new WriteRefusedError(
          'invalid-request',
          'Refused: the page is larger than 10 MiB including the UTF-8 byte order mark, the limit for an HTML page.',
          targetUrl
        );
      }
      const html = await this.getHtmlFilesState(req.webUrl);
      if (html.allowHtmlFiles === 'disabled') {
        throw new WriteRefusedError('html-files-disabled', "Refused: 'Allow HTML files' is off for this site.", targetUrl);
      }
      if (html.allowHtmlFiles !== 'enabled' && req.approval.allowHtmlFilesAttested !== true) {
        throw new WriteRefusedError('not-approved', "Refused: 'Allow HTML files' could not be read and was not confirmed.", targetUrl);
      }
      // An HTML page lives only in the web's own Site Pages library (sitepages/pages creates it there).
      const sitePages = await this._sitePagesFolder(req.webUrl);
      if (sitePages.toLowerCase() !== folder.toLowerCase()) {
        throw new WriteRefusedError(
          'invalid-request',
          "Refused: HTML pages are created only in the web's Site Pages library; the requested folder is a different location.",
          targetUrl
        );
      }
      // The library's own spelling of the folder: SharePoint returns paths in this form.
      const pagePath = sitePages + '/' + req.fileName;
      const before = await this.getFileState(req.webUrl, pagePath);
      if (before.exists) {
        throw new WriteRefusedError('target-exists', 'Refused: a file with this name already exists; nothing was overwritten.', targetUrl);
      }

      // 1. Create the HTML page item.
      const base = webBase(req.webUrl);
      const createdAt = this._now();
      const createUrl = base + '/_api/sitepages/pages';
      const created = entity(await this._postJson(createUrl, { Name: req.fileName, ContentTypeId: HTML_PAGE_CONTENT_TYPE_ID }));
      const itemId = positiveInt(created.Id);
      const uniqueId = normaliseGuid(created.UniqueId);
      const returnedName = str(created.FileName);
      const returnedPath = this._createdPagePath(req.webUrl, created);
      const identity = describeIdentity(created, returnedPath);
      if (itemId && uniqueId && returnedPath) {
        op.created = this._unconfirmed(req.webUrl, returnedPath, itemId, uniqueId, createdAt);
      }
      if (!itemId || !uniqueId || !returnedPath) {
        throw new ProviderError(
          'invalid',
          'SharePoint did not return a complete identity for the new HTML page, so no HTML was saved. Returned: ' +
            identity +
            '. If an item was created it remains in Site Pages for a person to review.',
          { url: createUrl }
        );
      }
      if (returnedName !== req.fileName || !samePagePath(returnedPath, pagePath)) {
        throw new WriteRefusedError(
          'name-changed-by-server',
          'SharePoint created the HTML page under a different name (' +
            cap(returnedName || '(no name)') +
            '); no HTML was saved and the run stopped for this page. The renamed item remains in Site Pages: ' +
            identity +
            '. It is listed in the manifest for a person to review; it is not recycled automatically.',
          op.created ? op.created.url : undefined
        );
      }
      // Same page: from here on record it under the library's own spelling of the path.
      op.created = this._unconfirmed(req.webUrl, pagePath, itemId, uniqueId, createdAt);

      // 2. Verify the exact created page and read a fresh version token, immediately before the save.
      const verifyUrl =
        base +
        '/_api/web/GetFileByServerRelativePath(DecodedUrl=@filePath)?' +
        HTML_PAGE_VERIFY_QUERY +
        '&@filePath=' +
        encodeFilePathAlias(pagePath);
      const v = entity(await this._getJson(verifyUrl));
      const item = entity(v.ListItemAllFields);
      const uiVersion = positiveInt(v.UIVersion);
      const contentType = str(item.ContentTypeId);
      const problems: string[] = [];
      if (normaliseGuid(v.UniqueId) !== uniqueId) problems.push('UniqueId');
      if (positiveInt(item.Id) !== itemId) problems.push('item id');
      if (str(item.FileLeafRef) !== req.fileName) problems.push('file name');
      if (!samePagePath(normalisePath(str(v.ServerRelativeUrl)), pagePath)) problems.push('location');
      if (!contentType || contentType.toUpperCase().indexOf(HTML_PAGE_CONTENT_TYPE_ID.toUpperCase()) !== 0) problems.push('content type');
      if (!uiVersion) problems.push('version');
      if (problems.length || !uiVersion) {
        throw new WriteRefusedError(
          'invalid-request',
          'Refused: the created HTML page did not verify (' +
            problems.join(', ') +
            ' did not match), so no HTML was saved. The page remains in Site Pages: ' +
            identity +
            '. It is listed in the manifest for a person to review.',
          targetUrl
        );
      }

      // 3. Save the approved HTML, BOM-prefixed, as a new draft version.
      const saveUrl =
        base + '/_api/htmlpages/pages(' + itemId + ')/save(currentVersion=' + uiVersion + ',generateNewVersion=true)';
      let res: IWriteHttpResponse;
      try {
        res = await this._send({ method: 'POST', url: saveUrl, textBody: true }, body);
      } catch (e) {
        if (isWriteRefusedError(e)) throw e;
        throw new ProviderError(
          'transient',
          'The HTML page save could not be confirmed (no response): its outcome is unknown. It was not retried. Page: ' + identity + '.',
          { url: saveUrl }
        );
      }
      if (res.status === 409) {
        throw new ProviderError(
          'invalid',
          'The HTML page save reported a concurrency conflict (HTTP 409): another session may have changed it. It was not retried. Page: ' +
            identity +
            '.',
          { status: 409, url: saveUrl }
        );
      }
      this._check(res, saveUrl);
      const saved = entity(await this._json(res, saveUrl));
      if (!positiveInt(saved.UIVersion)) {
        throw new ProviderError(
          'invalid',
          'The HTML page save returned no version, so its outcome is unknown. It was not retried. Page: ' + identity + '.',
          { url: saveUrl }
        );
      }

      // Record the state AFTER the save (D-045). The result is a draft (not published).
      // The read-back must be the item created in step 1; anything else is refused, never made recyclable.
      const result = await this._capture(req.webUrl, pagePath, createdAt, false, 'html-file', uniqueId);
      if (!result) {
        throw new ProviderError(
          'fatal',
          'The saved HTML page could not be read back. Page: ' + identity + '. It is listed in the manifest for a person to review.',
          { url: targetUrl }
        );
      }
      op.created = result;
      return this._finish(op, result);
    } catch (e) {
      // A created item that did not complete the verified save goes to every caller's manifest (review only).
      if (op.created) attachCreatedForReview(e, op.created);
      throw this._fail(op, e);
    }
  }

  public async recycleCreated(entry: ICreatedObject): Promise<IRecycleResult> {
    const runId = (entry as { runId?: string }).runId || 'rollback';
    const waveId = (entry as { waveId?: string }).waveId;
    const op = this._startOp('recycle', runId, waveId, entry ? entry.url : '', undefined);
    let result: IRecycleResult;
    try {
      requireServerRelative(entry.serverRelativeUrl);
      this._assertTarget(entry.webUrl);
      this._assertTarget(entry.url);
      const pathUrl = this._abs(entry.webUrl, entry.serverRelativeUrl);
      this._assertTarget(pathUrl);
      if (!entry.uniqueId || !this._createdIds.has(normaliseGuid(entry.uniqueId) || '')) {
        // Review M3: only objects this provider instance itself created and read back can be recycled,
        // whatever the caller passes in. Nothing is requested for anything else.
        result = {
          outcome: 'refused-not-ours',
          reason: {
            ruleId: 'RB-NOT-OURS',
            text: 'This object was not created and confirmed in this session; it was left untouched for a person to review.'
          }
        };
        op.status = 'refused';
        op.reason = result.reason;
        op.finishedAt = this._now();
        return result;
      }
      const state = await this.getFileState(entry.webUrl, entry.serverRelativeUrl);
      if (!state.exists) {
        result = { outcome: 'not-found', reason: { ruleId: 'RB-NOT-FOUND', text: 'The object no longer exists.' } };
      } else if (!state.uniqueId || state.uniqueId !== normaliseGuid(entry.uniqueId)) {
        result = {
          outcome: 'refused-not-ours',
          reason: { ruleId: 'RB-NOT-OURS', text: 'The object at this address was not created by this run; it was left untouched.' }
        };
      } else if (state.version !== entry.version || !sameTime(state.modifiedAt, entry.modifiedAt)) {
        result = {
          outcome: 'refused-modified',
          reason: { ruleId: 'RB-MODIFIED', text: 'The object was changed after the run created it; it was left for a person to review.' }
        };
      } else {
        const url =
          webBase(entry.webUrl) +
          "/_api/web/GetFileByServerRelativePath(decodedurl='" +
          encodeDecodedUrlParameter(entry.serverRelativeUrl) +
          "')/recycle()";
        const json = await this._postJson(url, {});
        const e = entity(json);
        const id = normaliseGuid(e.value) || normaliseGuid(e.Recycle);
        result = { outcome: 'recycled', reason: { ruleId: 'RB-RECYCLED', text: 'Moved to the site recycle bin.' } };
        if (id) result.recycleBinItemId = id;
      }
    } catch (e) {
      if (isProviderError(e) && e.kind === 'throttled') throw this._fail(op, e);
      result = { outcome: 'failed', reason: { ruleId: isWriteRefusedError(e) ? 'RB-REFUSED' : 'RB-FAILED', text: errorText(e) } };
      if (isWriteRefusedError(e)) op.refusal = e.reason;
    }
    op.status = result.outcome === 'recycled' ? 'succeeded' : result.outcome === 'failed' && !op.refusal ? 'failed' : 'refused';
    op.reason = result.reason;
    op.finishedAt = this._now();
    return result;
  }

  public getOperationLog(): ReadonlyArray<IWriteOperation> {
    return this._log.map((o) => ({ ...o }));
  }

  // ---- internals: operation log ---------------------------------------------------------------

  private _startOp(
    kind: WriteOperationKind,
    runId: string,
    waveId: string | undefined,
    targetUrl: string,
    sourceUrl: string | undefined
  ): IWriteOperation {
    const started = this._now();
    const op: IWriteOperation = {
      id: 'op-' + ++this._seq,
      runId: String(runId || ''),
      kind,
      targetUrl,
      status: 'failed',
      startedAt: started,
      finishedAt: started
    };
    if (waveId !== undefined) op.waveId = waveId;
    if (sourceUrl !== undefined) op.sourceUrl = sourceUrl;
    this._log.push(op);
    return op;
  }

  private _finish(op: IWriteOperation, created: ICreatedObject): ICreatedObject {
    op.status = 'succeeded';
    op.created = created;
    op.reason = { ruleId: 'WRITE-OK', text: kindText(op.kind) + ' succeeded.' };
    op.finishedAt = this._now();
    return created;
  }

  private _fail(op: IWriteOperation, e: unknown): unknown {
    if (isWriteRefusedError(e)) {
      op.status = 'refused';
      op.refusal = e.reason;
      op.reason = { ruleId: 'WRITE-REFUSED', text: e.message };
    } else {
      op.status = 'failed';
      const status = isProviderError(e) && e.status ? ' (HTTP ' + e.status + ')' : '';
      op.reason = { ruleId: 'WRITE-FAILED', text: errorText(e) + status };
    }
    op.finishedAt = this._now();
    return e;
  }

  // ---- internals: targets and state ------------------------------------------------------------

  private _assertTarget(url: string): void {
    assertAllowedTarget(url, { allowList: this.allowList, tenantHosts: this._policy.tenantHosts.slice() });
  }

  private _abs(webUrl: string, serverRelativeUrl: string): string {
    return (originOf(webBase(webUrl)) || '') + serverRelativeUrl;
  }

  private _isBareName(name: string): boolean {
    try {
      assertSafeFileName(name, ['aspx']);
      return true;
    } catch {
      return false;
    }
  }

  private async _sitePagesFolder(webUrl: string): Promise<string> {
    const url =
      webBase(webUrl) +
      '/_api/web/lists?$filter=BaseTemplate%20eq%20119&$select=Id,RootFolder/ServerRelativeUrl&$expand=RootFolder';
    const lists = collection(await this._getJson(url));
    const first = lists.map((l) => str(entity(l.RootFolder).ServerRelativeUrl)).filter((p): p is string => !!p)[0];
    if (!first) {
      throw new WriteRefusedError(
        'invalid-request',
        'Refused: this web has no Site Pages library, and the tool does not create one (D-037).',
        webUrl
      );
    }
    const folder = first.replace(/\/+$/, '');
    // Untrusted value: it must be a plain server-relative path inside the allow-list.
    requireServerRelative(folder);
    this._assertTarget(this._abs(webUrl, folder));
    return folder;
  }

  private async _listItemId(fileApi: string): Promise<number | undefined> {
    try {
      return positiveInt(entity(await this._getJson(fileApi + '/ListItemAllFields?$select=Id')).Id);
    } catch (e) {
      if (isProviderError(e) && e.kind === 'throttled') throw e;
      return undefined;
    }
  }

  private async _capture(
    webUrl: string,
    serverRelativeUrl: string,
    createdAt: string,
    published: boolean,
    kind: ICreatedObject['kind'] = 'modern-page',
    expectedUniqueId?: string
  ): Promise<ICreatedObject | undefined> {
    const s = await this.getFileState(webUrl, serverRelativeUrl);
    if (!s.exists || !s.uniqueId) return undefined;
    if (expectedUniqueId !== undefined && normaliseGuid(s.uniqueId) !== normaliseGuid(expectedUniqueId)) {
      throw new WriteRefusedError(
        'invalid-request',
        'Refused: after the save, the file at this address is not the HTML page that was created (UniqueId ' +
          cap(String(s.uniqueId), 60) +
          ', expected ' +
          cap(expectedUniqueId, 60) +
          '). Nothing is recycled automatically; the created page is listed in the manifest for a person to review.',
        this._abs(webUrl, serverRelativeUrl)
      );
    }
    this._createdIds.add(normaliseGuid(s.uniqueId) || '');
    const site = this.allowList.filter((a) => this._withinSite(webUrl, a))[0] || webBase(webUrl);
    const created: ICreatedObject = {
      kind,
      siteUrl: site,
      webUrl,
      url: this._abs(webUrl, serverRelativeUrl),
      serverRelativeUrl,
      uniqueId: s.uniqueId,
      createdAt,
      version: s.version || '',
      modifiedAt: s.modifiedAt || '',
      published
    };
    if (s.listItemId) created.listItemId = s.listItemId;
    if (s.etag) created.etag = s.etag;
    return created;
  }

  /** Best effort, after a failure: record a page created by this call so rollback can find it. */
  private async _captureByPageId(webUrl: string, folder: string, pageId: number): Promise<ICreatedObject | undefined> {
    try {
      const e = entity(await this._getJson(webBase(webUrl) + '/_api/sitepages/pages(' + pageId + ')?$select=Id,FileName'));
      const name = str(e.FileName);
      if (!name || !this._isBareName(name)) return undefined;
      return await this._capture(webUrl, folder + '/' + name, this._now(), false);
    } catch {
      return undefined;
    }
  }

  /**
   * The decoded server-relative path of a page created by sitepages/pages, from Path.DecodedUrl, then
   * Url (both web-relative and already decoded, so never decoded again), then AbsoluteUrl (only when
   * it starts with this exact web URL). Undefined when it is missing, not plain or outside the allow-list.
   */
  private _createdPagePath(webUrl: string, created: Json): string | undefined {
    const base = webBase(webUrl);
    const parsedWeb = tryParseUrl(base);
    if (!parsedWeb) return undefined;
    let webPath: string;
    try {
      webPath = decodeURIComponent(parsedWeb.pathname).replace(/\/+$/, '');
    } catch {
      return undefined;
    }
    const pathField = created.Path && typeof created.Path === 'object' ? (created.Path as Json) : {};
    const rel = str(pathField.DecodedUrl) || str(created.Url);
    let full: string | undefined;
    if (rel) {
      full = normalisePath(webPath + '/' + rel.replace(/^[/\\]+/, ''));
    } else {
      const abs = str(created.AbsoluteUrl);
      if (abs && abs.indexOf(base + '/') === 0) full = normalisePath(webPath + '/' + abs.substring(base.length + 1));
    }
    // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
    if (!full || /(^|\/)\.\.?(\/|$)/.test(full) || /[\u0000-\u001f]/.test(full)) return undefined;
    try {
      this._assertTarget(this._abs(webUrl, encodeURI(full).replace(/#/g, '%23').replace(/\?/g, '%3F')));
    } catch {
      return undefined;
    }
    return full;
  }

  /**
   * Manifest record for an HTML page item that exists but did not complete the verified save. It is
   * NOT added to the recyclable set: this session never recycles it; a person reviews it.
   */
  private _unconfirmed(webUrl: string, path: string, itemId: number, uniqueId: string, createdAt: string): ICreatedObject {
    return {
      kind: 'html-file',
      siteUrl: this.allowList.filter((a) => this._withinSite(webUrl, a))[0] || webBase(webUrl),
      webUrl,
      url: this._abs(webUrl, path),
      serverRelativeUrl: path,
      listItemId: itemId,
      uniqueId,
      createdAt,
      version: '',
      modifiedAt: '',
      published: false
    };
  }

  private _withinSite(url: string, site: string): boolean {
    const a = webBase(url).toLowerCase();
    return a === site || a.indexOf(site + '/') === 0;
  }

  // ---- internals: HTTP ----------------------------------------------------------------------

  /** Every request goes through the write request policy first; a refusal sends nothing. */
  private async _send(req: IWriteRequest, text?: string, accept: WriteHttpAccept = 'json'): Promise<IWriteHttpResponse> {
    assertAllowedWriteRequest(req, this._policy);
    try {
      if (req.method === 'GET') return await this._http.get(req.url, accept);
      if (req.textBody) return await this._http.postText(req.url, text || '', 'text/html; charset=utf-8');
      return await this._http.postJson(req.url, req.body === undefined ? {} : req.body, req.ifMatch ? { ifMatch: req.ifMatch } : undefined);
    } catch {
      throw new ProviderError('transient', 'The request could not reach SharePoint (network failure).', { url: req.url });
    }
  }

  private async _getJson(url: string): Promise<unknown> {
    const res = await this._send({ method: 'GET', url });
    this._check(res, url);
    return this._json(res, url);
  }

  private async _postJson(url: string, body: unknown, ifMatch?: string): Promise<unknown> {
    const req: IWriteRequest = { method: 'POST', url, body };
    if (ifMatch) req.ifMatch = ifMatch;
    const res = await this._send(req);
    this._check(res, url);
    return this._json(res, url);
  }

  private async _json(res: IWriteHttpResponse, url: string): Promise<unknown> {
    const text = await res.text();
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      throw new ProviderError('invalid', 'SharePoint returned a response that could not be read.', { url, status: res.status });
    }
  }

  /** Map an HTTP status to ProviderError. Response bodies are not copied into messages (untrusted). */
  private _check(res: IWriteHttpResponse, url: string): void {
    const s = res.status;
    if (s >= 200 && s < 300) return;
    if (s === 429 || s === 503) {
      throw new ProviderError('throttled', 'SharePoint asked us to slow down (HTTP ' + s + ').', {
        status: s,
        url,
        retryAfterMs: this._retryAfter(res.getHeader('Retry-After'))
      });
    }
    if (s === 401 || s === 403) throw new ProviderError('access-denied', 'Access denied (HTTP ' + s + ').', { status: s, url });
    if (s === 404) throw new ProviderError('not-found', 'Not found (HTTP 404).', { status: s, url });
    if (s >= 400 && s < 500) throw new ProviderError('invalid', 'SharePoint refused the request (HTTP ' + s + ').', { status: s, url });
    if (s >= 500) throw new ProviderError('transient', 'SharePoint reported a server error (HTTP ' + s + ').', { status: s, url });
    throw new ProviderError('fatal', 'Unexpected response (HTTP ' + s + ').', { status: s, url });
  }

  private _retryAfter(header: string | undefined): number | undefined {
    if (!header) return undefined;
    const trimmed = header.trim();
    if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
    const at = Date.parse(trimmed);
    if (isNaN(at)) return undefined;
    const now = Date.parse(this._now());
    return Math.max(0, at - (isNaN(now) ? Date.now() : now));
  }
}

function kindText(kind: WriteOperationKind): string {
  return kind === 'create-page' ? 'Page creation' : kind === 'upload-file' ? 'File upload' : 'Recycle';
}
