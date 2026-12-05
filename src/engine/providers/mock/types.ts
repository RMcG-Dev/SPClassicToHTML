import type { IPersonRef, IsoDateTime, ProviderErrorKind } from '../../../contracts';

/**
 * IMockTenant: a JSON-serialisable description of a SharePoint tenant used by MockProvider
 * (workbench demo data) and by the fake REST server in tests/contract. Both providers
 * derive every answer, including the search index, from this one shape so the contract
 * suite can check them against identical data.
 *
 * All strings are treated as untrusted tenant data, exactly like live data.
 */
export interface IMockTenant {
  /** Signed-in user the scan runs as. */
  currentUser: { displayName?: string; login?: string };
  sites: IMockSite[];
}

/** A site collection. */
export interface IMockSite {
  /** Site collection id (GUID). */
  id: string;
  /** Absolute https URL, for example https://contoso.sharepoint.com/sites/classic. */
  url: string;
  rootWeb: IMockWeb;
  /** Site-scoped feature definitions that are active. */
  features?: IMockFeature[];
  isHubSite?: boolean;
  readOnly?: boolean;
  /**
   * HTML Field Security allow list (CustomScriptSafeDomains). Undefined means the list
   * is not readable for the signed-in user.
   */
  customScriptSafeDomains?: string[];
  /** The signed-in user cannot read this site: every call returns access denied and search hides it. */
  accessDenied?: boolean;
  /** Excluded from search (NoCrawl). REST calls still work. */
  noCrawl?: boolean;
}

/** A web (root web or subweb). */
export interface IMockWeb {
  id: string;
  url: string;
  title: string;
  /** WebTemplate#Configuration, for example STS#0 or CMSPUBLISHING#0. */
  webTemplate: string;
  uiVersion?: number;
  masterUrl?: string;
  customMasterUrl?: string;
  created?: IsoDateTime;
  lastItemModified?: IsoDateTime;
  /** Web-scoped features that are active (the HtmlPages feature drives getHtmlPagesSettings). */
  features?: IMockFeature[];
  /**
   * Effective permissions of the signed-in user on this web (drives getCustomScriptState
   * on root webs). Default: can manage the web, lacks Add and Customize Pages (NoScript).
   */
  permissions?: { manageWeb: boolean; addAndCustomizePages: boolean };
  lists: IMockList[];
  webs?: IMockWeb[];
  /** Excluded from search (NoCrawl). */
  noCrawl?: boolean;
  /** F3: welcome page relative to the web root, as RootFolder/WelcomePage returns it (e.g. SitePages/Home.aspx). */
  welcomePage?: string;
  /**
   * F3: link targets in the web's Quick Launch and top navigation (absolute or server-relative).
   * Undefined means navigation is not readable for the signed-in user.
   */
  navigation?: string[];
}

export interface IMockFeature {
  /** Feature definition id (GUID). */
  id: string;
  displayName?: string;
}

/** A list or library. Every item is a file in the root folder. */
export interface IMockList {
  id: string;
  title: string;
  /** List template, for example 119 (Site Pages), 850 (Pages), 301 (Posts), 101 (Documents). */
  baseTemplate: number;
  /** Defaults to 1 (document library). */
  baseType?: number;
  hidden?: boolean;
  /** Server-relative URL of the root folder, for example /sites/classic/SitePages. */
  rootFolderServerRelativeUrl: string;
  contentTypeIds?: string[];
  /**
   * Internal names of the extra fields that exist on this list (standard file fields such as
   * Title and FileLeafRef always exist). A requested field not listed here is absent from results.
   */
  fields: string[];
  items: IMockListItem[];
  /** Excluded from search (NoCrawl). */
  noCrawl?: boolean;
}

/** null marks a field that exists but is empty (same rule as IListItemRecord.fields). */
// eslint-disable-next-line @rushstack/no-new-null
export type MockFieldValue = string | number | boolean | null;

/** A file-backed list item. */
export interface IMockListItem {
  id: number;
  /** File name, for example Home.aspx. */
  fileLeafRef: string;
  contentTypeId?: string;
  contentTypeName?: string;
  title?: string;
  author?: IPersonRef;
  editor?: IPersonRef;
  created?: IsoDateTime;
  modified?: IsoDateTime;
  /** File size in bytes; defaults to the UTF-8 size of `text`. */
  sizeBytes?: number;
  /** Values of extra fields by internal name (only fields listed in IMockList.fields are visible). */
  fields?: Record<string, MockFieldValue>;
  /** Stored file content, returned by getFileText. Defaults to ''. */
  text?: string;
  /** Web parts reported by the limited web part manager for this page. */
  webParts?: IMockWebPart[];
}

/**
 * A web part as the limited web part manager exposes it. There is deliberately no type
 * name: SharePoint REST does not return one, so scanners must infer it from properties
 * and page markup in both the mock and the live provider.
 */
export interface IMockWebPart {
  id: string;
  title?: string;
  zoneId?: string;
  zoneIndex?: number;
  isClosed?: boolean;
  hidden?: boolean;
  properties: Record<string, MockFieldValue>;
}

/** Method names of the provider, for method-specific fault injection. */
export type MockMethodName =
  | 'getCurrentUser'
  | 'searchSites'
  | 'searchFiles'
  | 'getSite'
  | 'getWeb'
  | 'getSubwebs'
  | 'getFeatures'
  | 'getCustomScriptState'
  | 'getLists'
  | 'getListItems'
  | 'getFileText'
  | 'getWebParts'
  | 'getHtmlPagesSettings';

/** Error kinds that can be injected (each maps to one HTTP status in the fake REST server). */
export type InjectableErrorKind = Exclude<ProviderErrorKind, 'fatal'>;

/**
 * Fault injection. Faults without a `method` are also honoured by the fake REST server in
 * tests/contract (there they apply to HTTP requests rather than provider calls).
 */
export interface IMockFaults {
  /** Throttle the first `count` calls (of `method`, or of any method when omitted). */
  throttle?: { method?: MockMethodName; count: number; retryAfterMs?: number }[];
  /** Fail the first `count` calls with a transient error. */
  transient?: { method?: MockMethodName; count: number }[];
  /** Site URLs that answer access denied (in addition to IMockSite.accessDenied). */
  accessDeniedSites?: string[];
  /** getFileText fails for these server-relative URLs. */
  fileTextFailures?: { serverRelativeUrl: string; kind: InjectableErrorKind }[];
}

/** Options for MockProvider. */
export interface IMockProviderOptions {
  faults?: IMockFaults;
  /** StartRow cap before DocId paging, mirroring LiveProvider (default 50,000). */
  searchStartRowLimit?: number;
  /** Return deep copies so callers cannot alter the tenant (default true). */
  copyResults?: boolean;
}
