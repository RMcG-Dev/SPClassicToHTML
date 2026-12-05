/**
 * In-test fake ISharePointProvider (read-only) that serves fixtures/classic manifests.
 * It honours the IListItemQuery contract: unrequested or non-existent fields are absent,
 * existing-but-empty fields are present with null or ''. Paging uses an offset continuation.
 */
import * as fs from 'fs';
import * as path from 'path';
import type {
  FeatureScope,
  ICurrentUser,
  ICustomScriptState,
  IFeatureInfo,
  IFileSearchHit,
  IFileSearchQuery,
  IFileText,
  IHtmlPagesSettings,
  IListInfo,
  IListItemQuery,
  IListItemRecord,
  IPage,
  IPageRequest,
  ISharePointProvider,
  ISiteInfo,
  ISiteSearchHit,
  ISiteSearchQuery,
  IWebInfo,
  IWebPartRecord,
  ProviderErrorKind
} from '../../../src/contracts';
import { ProviderError } from '../../../src/contracts';

export const FIXTURE_ROOT = path.join(__dirname, '..', '..', '..', 'fixtures', 'classic');

type FieldValue = IListItemRecord['fields'][string];

interface IItemFixture extends Omit<IListItemRecord, 'fields'> {
  fields: Record<string, FieldValue>;
  fieldFiles?: Record<string, string>;
}

interface IWebPartFixture extends IWebPartRecord {
  propertyFiles?: Record<string, string>;
}

export interface ISiteFixture {
  siteUrl: string;
  customScript: ICustomScriptState;
  siteFeatures: string[];
  webs: { info: IWebInfo; features: string[]; lists: { info: IListInfo; items: IItemFixture[] }[] }[];
  files: Record<string, string>;
  webParts: Record<string, IWebPartFixture[]>;
  /** "<method>:<key>" -> error kind. Keys: web url, list id, server-relative path. */
  failures: Record<string, ProviderErrorKind>;
}

export interface ICallRecord {
  method: string;
  args: string;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/\/+$/, '');
}

export class FakeProvider implements ISharePointProvider {
  public readonly kind: 'mock' = 'mock';
  public readonly calls: ICallRecord[] = [];
  /** Called on every provider call (for cancellation tests). */
  public onCall?: (method: string) => void;
  private readonly fixture: ISiteFixture;
  private readonly baseDir: string;
  /** Inline text overrides by server-relative path (generated content). */
  public readonly fileOverrides: Record<string, string> = {};
  /** F1: when true, behave like a contracts-2.0 provider: a file over maxBytes is not downloaded. */
  public sizeCheckBeforeDownload: boolean = false;

  public constructor(fixture: ISiteFixture, baseDir: string) {
    this.fixture = fixture;
    this.baseDir = baseDir;
  }

  public static load(relativeManifest: string): FakeProvider {
    const full = path.join(FIXTURE_ROOT, relativeManifest);
    const fixture = JSON.parse(fs.readFileSync(full, 'utf8')) as ISiteFixture;
    return new FakeProvider(fixture, path.dirname(full));
  }

  public get data(): ISiteFixture {
    return this.fixture;
  }

  private read(rel: string): string {
    return fs.readFileSync(path.join(this.baseDir, rel), 'utf8');
  }

  private track(method: string, key: string): void {
    this.calls.push({ method, args: key });
    if (this.onCall) this.onCall(method);
    const fail = this.fixture.failures[method + ':' + key];
    if (fail) throw new ProviderError(fail, method + ' failed for ' + key, { status: fail === 'access-denied' ? 403 : 500 });
  }

  private web(webUrl: string): ISiteFixture['webs'][number] {
    const w = this.fixture.webs.filter((x) => norm(x.info.url) === norm(webUrl))[0];
    if (!w) throw new ProviderError('not-found', 'web not found ' + webUrl, { status: 404 });
    return w;
  }

  public async getCurrentUser(): Promise<ICurrentUser> {
    return { displayName: 'Test Admin' };
  }
  public async searchSites(_q: ISiteSearchQuery, _p: IPageRequest): Promise<IPage<ISiteSearchHit>> {
    return { items: [] };
  }
  public async searchFiles(_q: IFileSearchQuery, _p: IPageRequest): Promise<IPage<IFileSearchHit>> {
    return { items: [] };
  }
  public async getSite(siteUrl: string): Promise<ISiteInfo> {
    this.track('getSite', siteUrl);
    return { id: 'site', url: this.fixture.siteUrl, serverRelativeUrl: new URL(this.fixture.siteUrl).pathname };
  }
  public async getWeb(webUrl: string): Promise<IWebInfo> {
    this.track('getWeb', webUrl);
    return this.web(webUrl).info;
  }
  public async getSubwebs(webUrl: string): Promise<IWebInfo[]> {
    this.track('getSubwebs', webUrl);
    return this.fixture.webs.map((w) => w.info).filter((w) => norm(w.url).indexOf(norm(webUrl) + '/') === 0);
  }
  public async getFeatures(url: string, scope: FeatureScope): Promise<IFeatureInfo[]> {
    this.track('getFeatures', scope + ':' + url);
    const ids = scope === 'site' ? this.fixture.siteFeatures : this.web(url).features;
    return ids.map((id) => ({ id, scope }));
  }
  public async getCustomScriptState(siteUrl: string): Promise<ICustomScriptState> {
    this.track('getCustomScriptState', siteUrl);
    return this.fixture.customScript;
  }
  public async getLists(webUrl: string): Promise<IListInfo[]> {
    this.track('getLists', webUrl);
    return this.web(webUrl).lists.map((l) => l.info);
  }
  public async getListItems(webUrl: string, listId: string, query: IListItemQuery, page: IPageRequest): Promise<IPage<IListItemRecord>> {
    this.track('getListItems', listId);
    const list = this.web(webUrl).lists.filter((l) => l.info.id === listId)[0];
    if (!list) throw new ProviderError('not-found', 'list not found', { status: 404 });
    let items = list.items;
    if (query.fileExtensions && query.fileExtensions.length) {
      const exts = query.fileExtensions.map((e) => e.toLowerCase());
      items = items.filter((i) => exts.indexOf((i.fileLeafRef.split('.').pop() || '').toLowerCase()) >= 0);
    }
    const start = page.continuation ? parseInt(page.continuation, 10) : 0;
    const slice = items.slice(start, start + page.pageSize);
    const records = slice.map((i) => {
      const fields: Record<string, FieldValue> = {};
      query.fields.forEach((f) => {
        if (i.fieldFiles && i.fieldFiles[f] !== undefined) fields[f] = this.fileOverrides['field:' + i.fileRef + ':' + f] ?? this.read(i.fieldFiles[f]);
        else if (Object.prototype.hasOwnProperty.call(i.fields, f)) fields[f] = i.fields[f];
      });
      const rec: IListItemRecord = { ...i, fields };
      delete (rec as { fieldFiles?: unknown }).fieldFiles;
      return rec;
    });
    const next = start + page.pageSize < items.length ? String(start + page.pageSize) : undefined;
    return { items: records, continuation: next };
  }
  public async getFileText(_webUrl: string, serverRelativeUrl: string, maxBytes: number): Promise<IFileText> {
    this.track('getFileText', serverRelativeUrl);
    let text = this.fileOverrides[serverRelativeUrl];
    if (text === undefined) {
      const rel = this.fixture.files[serverRelativeUrl];
      if (!rel) throw new ProviderError('not-found', 'file not found ' + serverRelativeUrl, { status: 404 });
      text = this.read(rel);
    }
    if (this.sizeCheckBeforeDownload && text.length > maxBytes) {
      return { serverRelativeUrl, text: '', truncated: true, sizeBytes: text.length, notDownloaded: true };
    }
    const truncated = text.length > maxBytes;
    return { serverRelativeUrl, text: truncated ? text.substring(0, maxBytes) : text, truncated, sizeBytes: text.length };
  }
  public async getWebParts(_webUrl: string, serverRelativeUrl: string): Promise<IWebPartRecord[]> {
    this.track('getWebParts', serverRelativeUrl);
    const parts = this.fixture.webParts[serverRelativeUrl] || [];
    return parts.map((p) => {
      const properties: Record<string, FieldValue> = { ...p.properties };
      if (p.propertyFiles) {
        Object.keys(p.propertyFiles).forEach((k) => {
          properties[k] = this.read(p.propertyFiles![k]);
        });
      }
      const rec: IWebPartRecord = { ...p, properties };
      delete (rec as { propertyFiles?: unknown }).propertyFiles;
      return rec;
    });
  }
  public async getHtmlPagesSettings(_webUrl: string): Promise<IHtmlPagesSettings> {
    return { htmlPagesFeature: 'unknown', allowHtmlFiles: 'unknown' };
  }
}
