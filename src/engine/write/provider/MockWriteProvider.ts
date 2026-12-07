/**
 * In-memory IWritableSharePointProvider. Enforces the same safety rails as LiveWriteProvider and
 * passes the same contract suite (tests/contract-write): allow-list and tenant host, never
 * overwrite, safe page content, Site Pages must exist (D-037), upload approval (D-041), recycle
 * only unmodified objects this provider created (D-045). Nothing leaves memory.
 */
import {
  type AbsoluteUrl,
  type ICreatedObject,
  type ICreatePageRequest,
  type IFileState,
  type IHtmlPagesSettings,
  type IModernPageContent,
  type IModernPageSnapshot,
  type IRecycleResult,
  type IUploadFileRequest,
  type IWritableSharePointProvider,
  type IWriteOperation,
  type IWriteSafetyConfig,
  type ServerRelativeUrl,
  type WriteOperationKind,
  WriteRefusedError,
  isWriteRefusedError,
  stableHash
} from '../../../contracts';
import { normaliseSiteUrl, originOf, tryParseUrl } from '../../shared';
import {
  WRITE_MODULE_MARKER,
  assertAllowedTarget,
  assertSafeFileName,
  assertSafePageContent,
  isAllowedTarget,
  validateSafetyConfig
} from '../guard';
import { HTML_PAGE_MAX_SAVE_BYTES, isBareHtmlName, utf8Length, withUtf8Bom } from './writeRequestPolicy';

export interface IMockStoredFile {
  serverRelativeUrl: ServerRelativeUrl;
  uniqueId: string;
  listItemId: number;
  version: string;
  modifiedAt: string;
  /** Modern page content (pages created here) or text (uploaded files and seeded originals). */
  page?: IModernPageContent;
  text?: string;
  /** True for objects this provider created. */
  createdHere: boolean;
  recycled?: boolean;
}

export interface IMockWriteProviderOptions extends IWriteSafetyConfig {
  /** Existing files (originals, name clashes): server-relative URL -> optional text. */
  existingFiles?: Record<string, string>;
  /** 'Allow HTML files' state per web URL (default unknown). */
  htmlFiles?: Record<string, 'enabled' | 'disabled' | 'unknown'>;
  /** HtmlPages feature state per web URL (default unknown). */
  htmlPagesFeature?: Record<string, 'active' | 'inactive' | 'unknown'>;
  /** Web URLs that have no Site Pages library (D-037: page creation is refused there). */
  websWithoutSitePages?: string[];
  /** Deterministic clock (ISO strings) for tests. */
  now?: () => string;
  /** Simulate the server choosing a different file name (F-07 risk) for these requested names. */
  serverRenames?: Record<string, string>;
  /** Fail (HTTP-style) the next N create calls. */
  failCreates?: number;
}

function key(serverRelativeUrl: string): string {
  let p = serverRelativeUrl;
  try {
    p = decodeURIComponent(serverRelativeUrl);
  } catch {
    // keep as given
  }
  return p.toLowerCase();
}

function requireServerRelative(path: string): void {
  if (typeof path !== 'string' || path.charAt(0) !== '/' || path.indexOf('//') === 0 || /(^|\/)\.\.?(\/|$)/.test(path)) {
    throw new WriteRefusedError('invalid-request', 'Refused: a server-relative URL starting with "/" is required.', String(path));
  }
}

function webKey(webUrl: string): string {
  return normaliseSiteUrl(webUrl);
}

export class MockWriteProvider implements IWritableSharePointProvider {
  public readonly kind = 'mock' as const;
  public readonly allowList: ReadonlyArray<AbsoluteUrl>;
  public readonly marker = WRITE_MODULE_MARKER;
  private readonly _tenantHosts: string[];
  private readonly _files = new Map<string, IMockStoredFile>();
  private readonly _log: IWriteOperation[] = [];
  private readonly _mutated: string[] = [];
  private readonly _now: () => string;
  private readonly _opts: IMockWriteProviderOptions;
  private _seq = 0;
  private _failCreates: number;

  constructor(options: IMockWriteProviderOptions) {
    this.allowList = Object.freeze(validateSafetyConfig(options));
    this._tenantHosts = options.tenantHosts.map((h) => h.toLowerCase());
    this._opts = options;
    this._now = options.now || ((): string => new Date().toISOString());
    this._failCreates = options.failCreates || 0;
    Object.keys(options.existingFiles || {}).forEach((p) => {
      this._files.set(key(p), {
        serverRelativeUrl: p,
        uniqueId: 'orig-' + stableHash(p),
        listItemId: 1000 + this._files.size,
        version: '1.0',
        modifiedAt: '2020-01-01T00:00:00Z',
        text: (options.existingFiles || {})[p],
        createdHere: false
      });
    });
  }

  public isAllowedTarget(url: AbsoluteUrl): boolean {
    try {
      return isAllowedTarget(url, { allowList: this.allowList, tenantHosts: this._tenantHosts });
    } catch {
      return false;
    }
  }

  public async getFileState(webUrl: AbsoluteUrl, serverRelativeUrl: ServerRelativeUrl): Promise<IFileState> {
    requireServerRelative(serverRelativeUrl);
    this._assertTarget(webUrl);
    this._assertTarget(this._abs(webUrl, serverRelativeUrl));
    const f = this._files.get(key(serverRelativeUrl));
    if (!f || f.recycled) return { exists: false, serverRelativeUrl };
    return {
      exists: true,
      serverRelativeUrl,
      uniqueId: f.uniqueId,
      listItemId: f.listItemId,
      version: f.version,
      modifiedAt: f.modifiedAt
    };
  }

  public async getModernPage(webUrl: AbsoluteUrl, serverRelativeUrl: ServerRelativeUrl): Promise<IModernPageSnapshot> {
    const state = await this.getFileState(webUrl, serverRelativeUrl);
    const f = this._files.get(key(serverRelativeUrl));
    const page = f && !f.recycled ? f.page : undefined;
    return {
      state,
      title: page ? page.title : undefined,
      sections: page ? JSON.parse(JSON.stringify(page.sections)) : [],
      unrecognisedControls: []
    };
  }

  public async getHtmlFilesState(webUrl: AbsoluteUrl): Promise<IHtmlPagesSettings> {
    this._assertTarget(webUrl);
    const allow = (this._opts.htmlFiles || {})[webKey(webUrl)] || 'unknown';
    const feature = (this._opts.htmlPagesFeature || {})[webKey(webUrl)] || 'unknown';
    return { htmlPagesFeature: feature, allowHtmlFiles: allow };
  }

  public async createModernPage(req: ICreatePageRequest): Promise<ICreatedObject> {
    const u = tryParseUrl(req.webUrl);
    const folder = (u ? u.pathname.replace(/\/+$/, '') : '') + '/SitePages';
    const serverRelativeUrl = folder + '/' + req.fileName;
    const op = this._startOp('create-page', req.runId, req.waveId, this._abs(req.webUrl, serverRelativeUrl), req.sourceUrl);
    try {
      this._assertTarget(req.webUrl);
      assertSafeFileName(req.fileName, ['aspx']);
      assertSafePageContent(req.content);
      if ((this._opts.websWithoutSitePages || []).map(webKey).indexOf(webKey(req.webUrl)) >= 0) {
        throw new WriteRefusedError(
          'invalid-request',
          'Refused: this web has no Site Pages library, and the tool does not create one (D-037).',
          req.webUrl
        );
      }
      const targetUrl = this._abs(req.webUrl, serverRelativeUrl);
      this._assertTarget(targetUrl);
      if ((await this.getFileState(req.webUrl, serverRelativeUrl)).exists) {
        throw new WriteRefusedError('target-exists', 'Refused: a page with this name already exists; nothing was overwritten.', targetUrl);
      }
      if (this._failCreates > 0) {
        this._failCreates--;
        throw new Error('Simulated server error (500).');
      }
      const createdAt = this._now();
      const finalName = (this._opts.serverRenames || {})[req.fileName];
      if (finalName && finalName.toLowerCase() !== req.fileName.toLowerCase()) {
        // As the live provider: the draft exists under the server's name, the content is NOT saved.
        const renamedPath = folder + '/' + finalName;
        const f = this._store(renamedPath, { page: { title: req.fileName.replace(/\.aspx$/i, ''), sections: [] } }, '0.1');
        op.created = this._created('modern-page', req.webUrl, f, false, createdAt);
        throw new WriteRefusedError(
          'name-changed-by-server',
          'SharePoint saved the page under a different name (' +
            finalName +
            '); the content was not saved and the run stopped for this page. The draft is listed in the manifest for review or rollback.',
          this._abs(req.webUrl, renamedPath)
        );
      }
      const f = this._store(serverRelativeUrl, { page: JSON.parse(JSON.stringify(req.content)) }, req.publish ? '1.0' : '0.1');
      return this._finish(op, this._created('modern-page', req.webUrl, f, !!req.publish, createdAt));
    } catch (e) {
      throw this._fail(op, e);
    }
  }

  public async uploadFile(req: IUploadFileRequest): Promise<ICreatedObject> {
    const folder = String(req.folderServerRelativeUrl || '').replace(/\/+$/, '');
    const serverRelativeUrl = folder + '/' + req.fileName;
    const op = this._startOp('upload-file', req.runId, req.waveId, this._abs(req.webUrl, serverRelativeUrl), undefined);
    try {
      this._assertTarget(req.webUrl);
      // Same HTML page rules as LiveWriteProvider (Round 3): a plain .html name in the web's Site Pages
      // library, saved with the UTF-8 BOM, at most 10 MiB including the BOM, and the result is a draft.
      assertSafeFileName(req.fileName, ['html']);
      if (!isBareHtmlName(req.fileName)) {
        throw new WriteRefusedError('invalid-request', 'Refused: an HTML page needs a plain file name ending in .html.', String(req.fileName));
      }
      requireServerRelative(folder);
      const targetUrl = this._abs(req.webUrl, serverRelativeUrl);
      this._assertTarget(targetUrl);
      if (!req.approval || typeof req.content !== 'string' || stableHash(req.content) !== req.approval.contentHash) {
        throw new WriteRefusedError('not-approved', 'Refused: the file content is not the content that was approved.', targetUrl);
      }
      const saved = withUtf8Bom(req.content);
      if (utf8Length(saved) > HTML_PAGE_MAX_SAVE_BYTES) {
        throw new WriteRefusedError(
          'invalid-request',
          'Refused: the page is larger than 10 MiB including the UTF-8 byte order mark, the limit for an HTML page.',
          targetUrl
        );
      }
      const u = tryParseUrl(req.webUrl);
      const sitePages = (u ? u.pathname.replace(/\/+$/, '') : '') + '/SitePages';
      if ((this._opts.websWithoutSitePages || []).map(webKey).indexOf(webKey(req.webUrl)) >= 0 || key(sitePages) !== key(folder)) {
        throw new WriteRefusedError(
          'invalid-request',
          "Refused: HTML pages are created only in the web's Site Pages library; the requested folder is a different location.",
          targetUrl
        );
      }
      const state = await this.getHtmlFilesState(req.webUrl);
      if (state.allowHtmlFiles === 'disabled') {
        throw new WriteRefusedError('html-files-disabled', "Refused: 'Allow HTML files' is off for this site.", targetUrl);
      }
      if (state.allowHtmlFiles !== 'enabled' && req.approval.allowHtmlFilesAttested !== true) {
        throw new WriteRefusedError('not-approved', "Refused: 'Allow HTML files' could not be read and was not confirmed.", targetUrl);
      }
      if ((await this.getFileState(req.webUrl, serverRelativeUrl)).exists) {
        throw new WriteRefusedError('target-exists', 'Refused: a file with this name already exists; nothing was overwritten.', targetUrl);
      }
      const createdAt = this._now();
      // Created at 0.1, then saved as a new draft version (0.2), like sitepages/pages + htmlpages save.
      const f = this._store(serverRelativeUrl, { text: saved }, '0.2');
      return this._finish(op, this._created('html-file', req.webUrl, f, false, createdAt));
    } catch (e) {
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
      this._assertTarget(this._abs(entry.webUrl, entry.serverRelativeUrl));
      const f = this._files.get(key(entry.serverRelativeUrl));
      if (!f || f.recycled) {
        result = { outcome: 'not-found', reason: { ruleId: 'RB-NOT-FOUND', text: 'The object no longer exists.' } };
      } else if (!f.createdHere || f.uniqueId !== entry.uniqueId) {
        result = {
          outcome: 'refused-not-ours',
          reason: { ruleId: 'RB-NOT-OURS', text: 'The object at this address was not created by this run; it was left untouched.' }
        };
      } else if (f.version !== entry.version || f.modifiedAt !== entry.modifiedAt) {
        result = {
          outcome: 'refused-modified',
          reason: { ruleId: 'RB-MODIFIED', text: 'The object was changed after the run created it; it was left for a person to review.' }
        };
      } else {
        f.recycled = true;
        this._mutated.push(f.serverRelativeUrl);
        result = {
          outcome: 'recycled',
          reason: { ruleId: 'RB-RECYCLED', text: 'Moved to the site recycle bin.' },
          recycleBinItemId: 'rb-' + f.uniqueId
        };
      }
    } catch (e) {
      result = {
        outcome: 'failed',
        reason: { ruleId: isWriteRefusedError(e) ? 'RB-REFUSED' : 'RB-FAILED', text: e instanceof Error ? e.message : String(e) }
      };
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

  // ---- test helpers ------------------------------------------------------------------------

  /** Simulate a person editing a file after creation (rollback must then refuse). */
  public simulateEdit(serverRelativeUrl: string): void {
    const f = this._files.get(key(serverRelativeUrl));
    if (f) {
      f.version = (Number(f.version) + 0.1).toFixed(1);
      f.modifiedAt = '2099-01-01T00:00:00Z';
    }
  }

  /** Snapshot of stored files (for assertions that originals are untouched). */
  public files(): IMockStoredFile[] {
    return Array.from(this._files.values()).map((f) => ({ ...f }));
  }

  /** Every server-relative path this provider changed (created or recycled), in order. */
  public mutatedPaths(): string[] {
    return this._mutated.slice();
  }

  // ---- internals ---------------------------------------------------------------------------

  private _assertTarget(url: string): void {
    assertAllowedTarget(url, { allowList: this.allowList, tenantHosts: this._tenantHosts });
  }

  private _abs(webUrl: string, serverRelativeUrl: string): string {
    return (originOf(webUrl) || '') + serverRelativeUrl;
  }

  private _store(serverRelativeUrl: string, body: { page?: IModernPageContent; text?: string }, version: string): IMockStoredFile {
    const f: IMockStoredFile = {
      serverRelativeUrl,
      uniqueId: 'new-' + stableHash(serverRelativeUrl + '|' + this._seq + '|' + this._files.size),
      listItemId: 5000 + this._files.size,
      version,
      modifiedAt: this._now(),
      createdHere: true,
      ...body
    };
    this._files.set(key(serverRelativeUrl), f);
    this._mutated.push(serverRelativeUrl);
    return f;
  }

  private _created(
    kind: ICreatedObject['kind'],
    webUrl: string,
    f: IMockStoredFile,
    published: boolean,
    createdAt: string
  ): ICreatedObject {
    const w = webKey(webUrl);
    const site = this.allowList.filter((s) => w === s || w.indexOf(s + '/') === 0)[0] || w;
    return {
      kind,
      siteUrl: site,
      webUrl,
      url: this._abs(webUrl, f.serverRelativeUrl),
      serverRelativeUrl: f.serverRelativeUrl,
      listItemId: f.listItemId,
      uniqueId: f.uniqueId,
      createdAt,
      version: f.version,
      modifiedAt: f.modifiedAt,
      published
    };
  }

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
    op.reason = { ruleId: 'WRITE-OK', text: (op.kind === 'create-page' ? 'Page creation' : 'File upload') + ' succeeded.' };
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
      op.reason = { ruleId: 'WRITE-FAILED', text: e instanceof Error ? e.message : String(e) };
    }
    op.finishedAt = this._now();
    return e;
  }
}
