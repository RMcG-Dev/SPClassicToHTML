/** In-memory ISharePointProvider for html scanner tests. Read-only, no network. */
import type {
  AbsoluteUrl,
  ICurrentUser,
  IFeatureInfo,
  IFileSearchHit,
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
  IWebInfo,
  IWebPartRecord,
  ServerRelativeUrl
} from '../../../src/contracts';
import { ProviderError } from '../../../src/contracts';

export interface IFakeWeb {
  web: IWebInfo;
  settings?: IHtmlPagesSettings;
  lists: IListInfo[];
  items: Record<string, IListItemRecord[]>;
  files: Record<string, string>;
  /** Files whose getFileText result is truncated to this many characters. */
  truncate?: Record<string, number>;
  /** F1: files the provider reports as notDownloaded (over maxBytes), with their size in bytes. */
  notDownloaded?: Record<string, number>;
  errors?: {
    getWeb?: ProviderError;
    getLists?: ProviderError;
    getHtmlPagesSettings?: ProviderError;
    listItems?: Record<string, ProviderError>;
    files?: Record<string, ProviderError>;
  };
}

export class FakeHtmlProvider implements ISharePointProvider {
  public readonly kind: 'mock' = 'mock';
  public calls: string[] = [];
  public pageSize?: number;

  public constructor(private readonly webs: Record<string, IFakeWeb>) {}

  private w(url: string): IFakeWeb {
    const w = this.webs[url];
    if (!w) throw new ProviderError('not-found', 'web not found', { status: 404, url });
    return w;
  }

  public async getCurrentUser(): Promise<ICurrentUser> {
    return {};
  }
  public async searchSites(): Promise<IPage<ISiteSearchHit>> {
    return { items: [] };
  }
  public async searchFiles(): Promise<IPage<IFileSearchHit>> {
    return { items: [] };
  }
  public async getSite(siteUrl: AbsoluteUrl): Promise<ISiteInfo> {
    return { id: 's', url: siteUrl, serverRelativeUrl: '/' };
  }
  public async getWeb(webUrl: AbsoluteUrl): Promise<IWebInfo> {
    this.calls.push('getWeb ' + webUrl);
    const w = this.w(webUrl);
    if (w.errors && w.errors.getWeb) throw w.errors.getWeb;
    return w.web;
  }
  public async getSubwebs(): Promise<IWebInfo[]> {
    return [];
  }
  public async getFeatures(): Promise<IFeatureInfo[]> {
    return [];
  }
  public async getCustomScriptState(): Promise<{ state: 'unknown'; source: 'none' }> {
    return { state: 'unknown', source: 'none' };
  }
  public async getLists(webUrl: AbsoluteUrl): Promise<IListInfo[]> {
    this.calls.push('getLists ' + webUrl);
    const w = this.w(webUrl);
    if (w.errors && w.errors.getLists) throw w.errors.getLists;
    return w.lists;
  }
  public async getListItems(
    webUrl: AbsoluteUrl,
    listId: string,
    query: IListItemQuery,
    page: IPageRequest
  ): Promise<IPage<IListItemRecord>> {
    this.calls.push(
      'getListItems ' +
        listId +
        ' ' +
        (page.continuation || '0') +
        ' ' +
        (query.fileExtensions || []).join(',')
    );
    const w = this.w(webUrl);
    const err = w.errors && w.errors.listItems && w.errors.listItems[listId];
    if (err) throw err;
    const all = w.items[listId] || [];
    const size = this.pageSize || page.pageSize;
    const start = page.continuation ? parseInt(page.continuation, 10) : 0;
    const slice = all.slice(start, start + size);
    const next = start + size < all.length ? String(start + size) : undefined;
    return { items: slice, continuation: next };
  }
  public async getFileText(
    webUrl: AbsoluteUrl,
    serverRelativeUrl: ServerRelativeUrl,
    maxBytes: number
  ): Promise<IFileText> {
    this.calls.push('getFileText ' + serverRelativeUrl + ' ' + maxBytes);
    const w = this.w(webUrl);
    const err = w.errors && w.errors.files && w.errors.files[serverRelativeUrl];
    if (err) throw err;
    const text = w.files[serverRelativeUrl];
    if (text === undefined) throw new ProviderError('not-found', 'file not found', { status: 404 });
    const size = w.notDownloaded && w.notDownloaded[serverRelativeUrl];
    if (size !== undefined)
      return { serverRelativeUrl, text: '', truncated: true, sizeBytes: size, notDownloaded: true };
    const cut = w.truncate && w.truncate[serverRelativeUrl];
    if (cut !== undefined)
      return { serverRelativeUrl, text: text.slice(0, cut), truncated: true, sizeBytes: text.length };
    return { serverRelativeUrl, text, truncated: false, sizeBytes: text.length };
  }
  public async getWebParts(): Promise<IWebPartRecord[]> {
    return [];
  }
  public async getHtmlPagesSettings(webUrl: AbsoluteUrl): Promise<IHtmlPagesSettings> {
    const w = this.w(webUrl);
    if (w.errors && w.errors.getHtmlPagesSettings) throw w.errors.getHtmlPagesSettings;
    return w.settings || { htmlPagesFeature: 'unknown', allowHtmlFiles: 'unknown' };
  }
}
