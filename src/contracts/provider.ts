import type { AbsoluteUrl, IPersonRef, IsoDateTime, ServerRelativeUrl } from './common';

/**
 * ISharePointProvider: the ONLY route for tenant I/O (A2). Round 1 is READ-ONLY (A3):
 * this interface deliberately contains no create, update, delete, upload or POST-to-write
 * operations. A test (tests/contract/noWriteOperations.test.ts) enforces that.
 *
 * All values returned are untrusted tenant data (A6).
 * Implementations throw ProviderError (see errors.ts) and do NOT retry themselves;
 * retry, backoff and concurrency belong to the runner.
 */

export interface IPageRequest {
  /** Opaque continuation token from a previous page; undefined for the first page. */
  continuation?: string;
  /** Page size hint. */
  pageSize: number;
}

export interface IPage<T> {
  items: T[];
  /** Continuation token for the next page, undefined when there are no more pages. */
  continuation?: string;
  /** Total available, when the source reports it (search does, REST usually does not). */
  totalAvailable?: number;
}

export interface ICurrentUser {
  displayName?: string;
  login?: string;
  /** True when the user is a SharePoint or global administrator, if detectable. */
  isTenantAdmin?: boolean;
}

export interface ISiteSearchHit {
  /** Site collection or subweb URL. */
  url: AbsoluteUrl;
  siteUrl: AbsoluteUrl;
  title?: string;
  /** WebTemplate managed property value, for example STS, CMSPUBLISHING, BLOG. */
  webTemplate?: string;
  isSubweb: boolean;
}

export interface ISiteSearchQuery {
  /** Restrict to these site collection URLs (path:) when provided. */
  withinSiteUrls?: AbsoluteUrl[];
  includeSubwebs: boolean;
}

export interface IFileSearchQuery {
  /** File extensions without dots, for example ['aspx'] or ['html', 'htm']. */
  extensions: string[];
  withinSiteUrls?: AbsoluteUrl[];
  /** Restrict to paths containing this segment, for example 'SitePages'. */
  pathContains?: string;
}

export interface IFileSearchHit {
  url: AbsoluteUrl;
  siteUrl: AbsoluteUrl;
  webUrl?: AbsoluteUrl;
  title?: string;
  fileExtension?: string;
  contentTypeId?: string;
  author?: string;
  editor?: string;
  modified?: IsoDateTime;
  sizeBytes?: number;
}

export interface ISiteInfo {
  id: string;
  url: AbsoluteUrl;
  serverRelativeUrl: ServerRelativeUrl;
  rootWebTemplate?: string;
  isHubSite?: boolean;
  readOnly?: boolean;
}

export interface IWebInfo {
  id: string;
  url: AbsoluteUrl;
  serverRelativeUrl: ServerRelativeUrl;
  title: string;
  /** WebTemplate#Configuration, for example STS#0, CMSPUBLISHING#0, SITEPAGEPUBLISHING#0. */
  webTemplate: string;
  uiVersion?: number;
  /** Custom master page URL if not the default. */
  customMasterUrl?: string;
  masterUrl?: string;
  created?: IsoDateTime;
  lastItemModified?: IsoDateTime;
  /** HTML Field Security allow list (CustomScriptSafeDomains) when readable. */
  htmlFieldSecurityDomains?: string[];
  /**
   * Contracts 2.0 (F3): server-relative URL of the web's welcome (default) page, from
   * RootFolder/WelcomePage, when readable. Undefined when it could not be read.
   */
  welcomePage?: ServerRelativeUrl;
  /**
   * Contracts 2.0 (F3): link targets in the web's Quick Launch and top navigation (two levels),
   * exactly as returned (untrusted). Undefined when navigation could not be read; [] when empty.
   */
  navigationUrls?: string[];
}

export type FeatureScope = 'site' | 'web';

export interface IFeatureInfo {
  id: string;
  displayName?: string;
  scope: FeatureScope;
}

/**
 * Per-site custom script state (DenyAddAndCustomizePages, F-04).
 * 'allowed' means custom script can be added; 'blocked' means NoScript.
 */
export interface ICustomScriptState {
  state: 'allowed' | 'blocked' | 'unknown';
  /** How the state was determined: tenant admin API (authoritative) or effective permissions (heuristic). */
  source: 'tenant-admin' | 'effective-permissions' | 'none';
  detail?: string;
}

export interface IListInfo {
  id: string;
  title: string;
  /** List template number, for example 119 (Site Pages / wiki library), 850 (Pages), 301 (Posts), 101 (Documents). */
  baseTemplate: number;
  baseType: number;
  rootFolderServerRelativeUrl: ServerRelativeUrl;
  itemCount: number;
  hidden: boolean;
  /** Content type ids enabled on the list. */
  contentTypeIds?: string[];
}

export interface IListItemQuery {
  /**
   * Internal field names to select (beyond the standard file fields).
   * Contract: a requested field that does not exist on the list is NOT an error; it is simply
   * absent from IListItemRecord.fields. A field that exists but is empty is present with value null
   * (or ''). This lets scanners apply the PnP 'field exists' rules (FINDINGS F-04).
   */
  fields: string[];
  /** Restrict to files with these extensions (without dots). */
  fileExtensions?: string[];
}

/** One list item for a file-backed page. Field values are raw, untrusted. */
export interface IListItemRecord {
  id: number;
  fileRef: ServerRelativeUrl;
  fileLeafRef: string;
  fileType?: string;
  contentTypeId?: string;
  contentTypeName?: string;
  title?: string;
  author?: IPersonRef;
  editor?: IPersonRef;
  created?: IsoDateTime;
  modified?: IsoDateTime;
  sizeBytes?: number;
  /** Requested fields by internal name. Lookups and URLs are flattened to strings. */
  // eslint-disable-next-line @rushstack/no-new-null -- JSON null / Web Storage API
  fields: Record<string, string | number | boolean | null>;
}

export interface IFileText {
  serverRelativeUrl: ServerRelativeUrl;
  /** File content decoded as UTF-8 text (untrusted). */
  text: string;
  truncated: boolean;
  sizeBytes?: number;
  /**
   * Contracts 2.0 (F1): true when the provider learned the file size first and did NOT download
   * the file because it is larger than maxBytes. text is then '' and truncated is true.
   */
  notDownloaded?: boolean;
}

/** Web part as exposed by the limited web part manager (read-only view). */
export interface IWebPartRecord {
  id: string;
  title?: string;
  typeName?: string;
  zoneId?: string;
  zoneIndex?: number;
  isClosed?: boolean;
  hidden?: boolean;
  /** Scalar web part properties (untrusted), for example Content, ContentLink. */
  // eslint-disable-next-line @rushstack/no-new-null -- JSON null / Web Storage API
  properties: Record<string, string | number | boolean | null>;
}

/** Site Pages library HTML settings (F-02). */
export interface IHtmlPagesSettings {
  /** HtmlPages feature (b35f1374-...) active on the web. */
  htmlPagesFeature: 'active' | 'inactive' | 'unknown';
  /** 'Allow HTML files' library setting, where readable. */
  allowHtmlFiles: 'enabled' | 'disabled' | 'unknown';
  detail?: string;
}

export interface ISharePointProvider {
  readonly kind: 'live' | 'mock';

  getCurrentUser(): Promise<ICurrentUser>;

  /** Search-based discovery of site collections (and optionally subwebs). Security trimmed. */
  searchSites(query: ISiteSearchQuery, page: IPageRequest): Promise<IPage<ISiteSearchHit>>;

  /** Search-based discovery of candidate files (aspx pages, html pages). Security trimmed, index lag applies. */
  searchFiles(query: IFileSearchQuery, page: IPageRequest): Promise<IPage<IFileSearchHit>>;

  getSite(siteUrl: AbsoluteUrl): Promise<ISiteInfo>;

  getWeb(webUrl: AbsoluteUrl): Promise<IWebInfo>;

  getSubwebs(webUrl: AbsoluteUrl): Promise<IWebInfo[]>;

  getFeatures(url: AbsoluteUrl, scope: FeatureScope): Promise<IFeatureInfo[]>;

  getCustomScriptState(siteUrl: AbsoluteUrl): Promise<ICustomScriptState>;

  getLists(webUrl: AbsoluteUrl): Promise<IListInfo[]>;

  getListItems(
    webUrl: AbsoluteUrl,
    listId: string,
    query: IListItemQuery,
    page: IPageRequest
  ): Promise<IPage<IListItemRecord>>;

  /**
   * Read a file's stored content as text (no rendering, no execution).
   * Contracts 2.0 (F1): the provider checks the file size before downloading; a file larger than
   * maxBytes is not downloaded (notDownloaded: true). When the size cannot be learned first, the
   * file is downloaded and cut to maxBytes as in contracts 1.x.
   */
  getFileText(webUrl: AbsoluteUrl, serverRelativeUrl: ServerRelativeUrl, maxBytes: number): Promise<IFileText>;

  /** Read web parts on a classic page through the limited web part manager (read-only). */
  getWebParts(webUrl: AbsoluteUrl, serverRelativeUrl: ServerRelativeUrl): Promise<IWebPartRecord[]>;

  getHtmlPagesSettings(webUrl: AbsoluteUrl): Promise<IHtmlPagesSettings>;
}

/** Names of every method on ISharePointProvider; used by the no-write-operations test. */
export const SHAREPOINT_PROVIDER_METHODS: ReadonlyArray<keyof ISharePointProvider> = [
  'getCurrentUser',
  'searchSites',
  'searchFiles',
  'getSite',
  'getWeb',
  'getSubwebs',
  'getFeatures',
  'getCustomScriptState',
  'getLists',
  'getListItems',
  'getFileText',
  'getWebParts',
  'getHtmlPagesSettings'
];
