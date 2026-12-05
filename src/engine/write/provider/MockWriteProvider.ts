/**
 * In-memory IWritableSharePointProvider (Phase 0 foundation; WS-G extends it). Enforces the same
 * safety rails as LiveWriteProvider: allow-list and tenant host, never overwrite, safe text HTML,
 * recycle only unmodified objects this provider created. Nothing leaves memory.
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
import { originOf, tryParseUrl } from '../../shared';
import {
  WRITE_MODULE_MARKER,
  assertAllowedTarget,
  assertSafeFileName,
  findUnsafeHtml,
  isAllowedTarget,
  validateSafetyConfig
} from '../guard';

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
  /** Deterministic clock (ISO strings) for tests. */
  now?: () => string;
  /** Simulate the server choosing a different file name (F-07 risk) for these requested names. */
  serverRenames?: Record<string, string>;
  /** Fail (HTTP-style) the next N create calls. */
  failCreates?: number;
}

function key(serverRelativeUrl: string): string {
  return decodeURIComponent(serverRelativeUrl).toLowerCase();
}

export class MockWriteProvider implements IWritableSharePointProvider {
  public readonly kind = 'mock' as const;
  public readonly allowList: ReadonlyArray<AbsoluteUrl>;
  public readonly marker = WRITE_MODULE_MARKER;
  private readonly _tenantHosts: string[];
  private readonly _files = new Map<string, IMockStoredFile>();
  private readonly _log: IWriteOperation[] = [];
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
    return isAllowedTarget(url, { allowList: this.allowList, tenantHosts: this._tenantHosts });
  }

  public async getFileState(webUrl: AbsoluteUrl, serverRelativeUrl: ServerRelativeUrl): Promise<IFileState> {
    const f = this._files.get(key(serverRelativeUrl));
    if (!f || f.recycled) return { exists: false, serverRelativeUrl };
    return {
      exists: true,
      serverRelativeUrl: f.serverRelativeUrl,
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
    const s = (this._opts.htmlFiles || {})[webUrl.toLowerCase().replace(/\/+$/, '')] || 'unknown';
    return { htmlPagesFeature: 'unknown', allowHtmlFiles: s };
  }

  public async createModernPage(req: ICreatePageRequest): Promise<ICreatedObject> {
    const folder = this._sitePagesFolder(req.webUrl);
    const serverRelativeUrl = folder + '/' + req.fileName;
    return this._write('create-page', req.runId, req.waveId, req.webUrl, serverRelativeUrl, req.sourceUrl, () => {
      assertSafeFileName(req.fileName, ['aspx']);
      req.content.sections.forEach((s) =>
        s.columns.forEach((c) =>
          c.controls.forEach((ctl) => {
            if (ctl.type === 'text') {
              const bad = findUnsafeHtml(ctl.html);
              if (bad) throw new WriteRefusedError('unsafe-content', 'Refused: text content contains a ' + bad + '.');
            }
          })
        )
      );
      if (this._failCreates > 0) {
        this._failCreates--;
        throw new Error('Simulated server error (500).');
      }
      const finalName = (this._opts.serverRenames || {})[req.fileName];
      const finalPath = finalName ? folder + '/' + finalName : serverRelativeUrl;
      const f = this._store(finalPath, { page: JSON.parse(JSON.stringify(req.content)) }, req.publish ? '1.0' : '0.1');
      if (finalName) {
        throw new WriteRefusedError(
          'name-changed-by-server',
          'SharePoint saved the page under a different name (' + finalName + '); the run stopped for this page. The draft is listed in the manifest.',
          this._abs(req.webUrl, finalPath)
        );
      }
      return this._created('modern-page', req.webUrl, f, req.publish);
    });
  }

  public async uploadFile(req: IUploadFileRequest): Promise<ICreatedObject> {
    const serverRelativeUrl = req.folderServerRelativeUrl.replace(/\/+$/, '') + '/' + req.fileName;
    return this._write('upload-file', req.runId, req.waveId, req.webUrl, serverRelativeUrl, undefined, async () => {
      assertSafeFileName(req.fileName, ['html', 'htm']);
      if (!req.approval || stableHash(req.content) !== req.approval.contentHash) {
        throw new WriteRefusedError('not-approved', 'Refused: the file content is not the content that was approved.');
      }
      const state = await this.getHtmlFilesState(req.webUrl);
      if (state.allowHtmlFiles === 'disabled') {
        throw new WriteRefusedError('html-files-disabled', "Refused: 'Allow HTML files' is off for this site.");
      }
      if (state.allowHtmlFiles !== 'enabled' && !req.approval.allowHtmlFilesAttested) {
        throw new WriteRefusedError('not-approved', "Refused: 'Allow HTML files' could not be read and was not confirmed.");
      }
      const f = this._store(serverRelativeUrl, { text: req.content }, '1.0');
      return this._created('html-file', req.webUrl, f, true);
    });
  }

  public async recycleCreated(entry: ICreatedObject): Promise<IRecycleResult> {
    const started = this._now();
    let result: IRecycleResult;
    try {
      assertAllowedTarget(entry.url, { allowList: this.allowList, tenantHosts: this._tenantHosts });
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
        result = { outcome: 'recycled', reason: { ruleId: 'RB-RECYCLED', text: 'Moved to the site recycle bin.' }, recycleBinItemId: 'rb-' + f.uniqueId };
      }
    } catch (e) {
      result = { outcome: 'failed', reason: { ruleId: 'RB-REFUSED', text: e instanceof Error ? e.message : String(e) } };
    }
    this._log.push({
      id: 'op-' + ++this._seq,
      runId: 'rollback',
      kind: 'recycle',
      targetUrl: entry.url,
      status: result.outcome === 'recycled' ? 'succeeded' : result.outcome === 'failed' ? 'failed' : 'refused',
      startedAt: started,
      finishedAt: this._now(),
      reason: result.reason
    });
    return result;
  }

  public getOperationLog(): ReadonlyArray<IWriteOperation> {
    return this._log.slice();
  }

  // ---- test helpers ------------------------------------------------------------------------

  /** Simulate a person editing a file after creation (rollback must then refuse). */
  public simulateEdit(serverRelativeUrl: string): void {
    const f = this._files.get(key(serverRelativeUrl));
    if (f) {
      f.version = String(Number(f.version) + 0.1);
      f.modifiedAt = '2099-01-01T00:00:00Z';
    }
  }

  /** Snapshot of stored files (for assertions that originals are untouched). */
  public files(): IMockStoredFile[] {
    return Array.from(this._files.values()).map((f) => ({ ...f }));
  }

  // ---- internals ---------------------------------------------------------------------------

  private _sitePagesFolder(webUrl: string): string {
    const u = tryParseUrl(webUrl);
    const path = u ? u.pathname.replace(/\/+$/, '') : '';
    return path + '/SitePages';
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
    return f;
  }

  private _created(kind: ICreatedObject['kind'], webUrl: string, f: IMockStoredFile, published: boolean): ICreatedObject {
    const site = this.allowList.filter((s) => webUrl.toLowerCase().indexOf(s) === 0)[0] || webUrl;
    return {
      kind,
      siteUrl: site,
      webUrl,
      url: this._abs(webUrl, f.serverRelativeUrl),
      serverRelativeUrl: f.serverRelativeUrl,
      listItemId: f.listItemId,
      uniqueId: f.uniqueId,
      createdAt: f.modifiedAt,
      version: f.version,
      modifiedAt: f.modifiedAt,
      published
    };
  }

  private async _write(
    kind: WriteOperationKind,
    runId: string,
    waveId: string | undefined,
    webUrl: string,
    serverRelativeUrl: string,
    sourceUrl: string | undefined,
    body: () => ICreatedObject | Promise<ICreatedObject>
  ): Promise<ICreatedObject> {
    const targetUrl = this._abs(webUrl, serverRelativeUrl);
    const started = this._now();
    const op: IWriteOperation = {
      id: 'op-' + ++this._seq,
      runId,
      waveId,
      kind,
      targetUrl,
      sourceUrl,
      status: 'failed',
      startedAt: started,
      finishedAt: started
    };
    try {
      assertAllowedTarget(webUrl, { allowList: this.allowList, tenantHosts: this._tenantHosts });
      assertAllowedTarget(targetUrl, { allowList: this.allowList, tenantHosts: this._tenantHosts });
      const existing = await this.getFileState(webUrl, serverRelativeUrl);
      if (existing.exists) {
        throw new WriteRefusedError('target-exists', 'Refused: a file with this name already exists; nothing was overwritten.', targetUrl);
      }
      const created = await body();
      op.status = 'succeeded';
      op.created = created;
      return created;
    } catch (e) {
      if (isWriteRefusedError(e)) {
        op.status = 'refused';
        op.refusal = e.reason;
        // A server rename still created an object: record it so rollback can recycle it.
        if (e.reason === 'name-changed-by-server' && e.url) {
          const p = tryParseUrl(e.url);
          const f = p ? this._files.get(key(p.pathname)) : undefined;
          if (f) op.created = this._created('modern-page', webUrl, f, false);
        }
      }
      op.reason = { ruleId: isWriteRefusedError(e) ? 'WRITE-REFUSED' : 'WRITE-FAILED', text: e instanceof Error ? e.message : String(e) };
      throw e;
    } finally {
      op.finishedAt = this._now();
      this._log.push(op);
    }
  }
}
