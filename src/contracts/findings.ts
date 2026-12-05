import type {
  AbsoluteUrl,
  ClassicPageType,
  Disposition,
  FindingId,
  IPersonRef,
  IReason,
  IsoDateTime,
  OriginClass,
  RiskRating,
  ScriptProfileKind,
  ServerRelativeUrl,
  Severity
} from './common';

/** Location shared by all findings. */
export interface IFindingLocation {
  siteUrl: AbsoluteUrl;
  webUrl: AbsoluteUrl;
  /** Absolute URL of the page or file, when the finding is page-level. */
  pageUrl?: AbsoluteUrl;
  serverRelativeUrl?: ServerRelativeUrl;
  listTitle?: string;
  listId?: string;
  itemId?: number;
}

/** A web part instance found on a classic page. */
export interface IWebPartInstance {
  /** Web part id (GUID) when known. */
  id?: string;
  title?: string;
  /** Full type name or a normalised short name, for example ScriptEditorWebPart. */
  typeName: string;
  /** Zone id (web part pages, publishing) or 'wiki' for wiki in-content web parts. */
  zoneId?: string;
  zoneIndex?: number;
  isClosed?: boolean;
  isHidden?: boolean;
  /** Selected scalar properties, untrusted strings. Never rendered as HTML. */
  // eslint-disable-next-line @rushstack/no-new-null -- JSON null / Web Storage API
  properties?: Record<string, string | number | boolean | null>;
}

export interface IClassicPageFinding {
  kind: 'classic-page';
  id: FindingId;
  location: IFindingLocation;
  pageType: ClassicPageType;
  title?: string;
  contentTypeId?: string;
  contentTypeName?: string;
  /** Publishing pages only: layout file name and description. */
  pageLayout?: { url?: string; name?: string };
  /** Wiki layout or web part page template when detectable. */
  layoutHint?: string;
  webParts: IWebPartInstance[];
  /** Approximate length in characters of authored text content (wiki/body/publishing fields). */
  textLength?: number;
  imageCount?: number;
  linkCount?: number;
  sizeBytes?: number;
  author?: IPersonRef;
  editor?: IPersonRef;
  created?: IsoDateTime;
  modified?: IsoDateTime;
  /** Ids of ScriptCustomisationFindings found on this page. */
  scriptFindingIds: FindingId[];
  /** Contracts 2.0 (F3): true when this page is its web's welcome (default) page. Undefined = not known. */
  isWelcomePage?: boolean;
  /** Contracts 2.0 (F3): true when the web's navigation links to this page. Undefined = navigation not readable. */
  inSiteNavigation?: boolean;
  /**
   * Contracts 2.0 (F3, WS-I): absolute URLs of links found in the page's authored content
   * (same tenant only, fragments removed, de-duplicated, at most 500). Untrusted strings.
   */
  outboundLinks?: AbsoluteUrl[];
  /** Detection notes and parse problems, plain language. */
  notes: IReason[];
}

export interface IPublishingSiteFinding {
  kind: 'publishing-site';
  id: FindingId;
  location: IFindingLocation;
  /** WebTemplate#Configuration, for example CMSPUBLISHING#0. */
  webTemplate?: string;
  /** True when the template is in the Microsoft list blocked from 1 March 2027 (F-01). */
  templateInRetirementList: boolean;
  publishingSiteFeatureActive: boolean;
  publishingWebFeatureActive: boolean;
  publishingPageCount?: number;
  pageLayoutsInUse: string[];
  customMasterPage?: string;
  notes: IReason[];
}

/** How a script customisation is attached. */
export type ScriptCarrier =
  | 'ScriptEditorWebPart'
  | 'ContentEditorInline'
  | 'ContentEditorContentLink'
  | 'WikiInlineScript'
  | 'PageInlineScript'
  | 'JSLink'
  | 'UserCustomAction'
  | 'CustomMasterPage'
  | 'XsltListViewCustomXsl'
  | 'Other';

export interface IScriptProfile {
  kind: ScriptProfileKind;
  /** Signals that drove the profile, for example 'uses _api/web/lists', 'loads jquery from cdnjs'. */
  signals: IReason[];
  /** SharePoint data endpoints referenced (lists only, or broader REST/CSOM). */
  sharePointDataScope?: 'lists-only' | 'broader-rest' | 'csom' | 'none';
  usesListsOrExcelOnly?: boolean;
  thirdPartyLibraries: string[];
  externalHosts: string[];
}

export interface IScriptCustomisationFinding {
  kind: 'script-customisation';
  id: FindingId;
  location: IFindingLocation;
  carrier: ScriptCarrier;
  /** Owning classic page finding, when the script lives on a page. */
  pageFindingId?: FindingId;
  webPartId?: string;
  webPartTitle?: string;
  /** Linked script/content URL (Content Editor ContentLink, JSLink). */
  linkedUrl?: string;
  /** Size of the script text inspected, in characters. */
  scriptLength: number;
  /** Short hash of the normalised script text for de-duplication across pages. */
  scriptHash?: string;
  profile: IScriptProfile;
  dependencies: IExternalDependency[];
  notes: IReason[];
}

export type DependencyKind =
  | 'script'
  | 'stylesheet'
  | 'image'
  | 'iframe'
  | 'form-action'
  | 'css-import'
  | 'css-url'
  | 'fetch'
  | 'xhr'
  | 'websocket'
  | 'link'
  | 'media'
  | 'font'
  | 'data-uri'
  | 'other';

export interface IExternalDependency {
  kind: DependencyKind;
  /** Reference exactly as found (untrusted; escape on output). Data URIs are truncated. */
  reference: string;
  /** Resolved absolute URL when resolvable. */
  resolvedUrl?: string;
  host?: string;
  originClass: OriginClass;
  /** True when this would not work inside the HTML page sandbox. */
  sandboxIncompatible: boolean;
  /** True when navigation needs an HTML Field Security allow-list entry. */
  needsAllowList: boolean;
  /** Recognised library, for example chart.js@4 or jquery. */
  library?: string;
  reason: IReason;
}

/** Code patterns flagged in an HTML page or script. */
export type CodePatternKind =
  | 'inline-event-handler'
  | 'eval'
  | 'new-function'
  | 'document-write'
  | 'local-storage'
  | 'session-storage'
  | 'indexed-db'
  | 'cookie-access'
  | 'fetch'
  | 'xhr'
  | 'websocket'
  | 'large-inline-data'
  | 'javascript-url'
  | 'meta-refresh'
  | 'embedded-instructions';

export interface ICodePattern {
  kind: CodePatternKind;
  count: number;
  severity: Severity;
  reason: IReason;
}

export interface IHtmlPageFinding {
  kind: 'html-page';
  id: FindingId;
  location: IFindingLocation;
  title?: string;
  fileName: string;
  sizeBytes?: number;
  /** True when sizeBytes exceeds the 10 MB HTML page cap (F-02). */
  overSizeCap?: boolean;
  author?: IPersonRef;
  editor?: IPersonRef;
  created?: IsoDateTime;
  modified?: IsoDateTime;
  /** Per-site 'Allow HTML files' state where readable. */
  allowHtmlFiles?: 'enabled' | 'disabled' | 'unknown';
  dependencies: IExternalDependency[];
  patterns: ICodePattern[];
  risk: RiskRating;
  riskReasons: IReason[];
  /** False when content could not be read (size, permissions); risk is then provisional. */
  contentAnalysed: boolean;
  notes: IReason[];
}

export type Finding =
  | IClassicPageFinding
  | IPublishingSiteFinding
  | IScriptCustomisationFinding
  | IHtmlPageFinding;

/** Costed estimate attached to a work item by the costing module (WS-D). */
export interface IWorkItemEstimate {
  hours: number;
  amount: number;
  currency: string;
  rateCardId: string;
  /** Breakdown lines, plain language, for the itemised quote. */
  breakdown: { label: string; hours: number }[];
  /** True while the rate card still holds CALIBRATE placeholder values. */
  provisional: boolean;
}

export type WorkItemSubject = 'classic-page' | 'publishing-site' | 'script-customisation' | 'html-page';

export interface IWorkItem {
  id: string;
  subject: WorkItemSubject;
  /** Finding ids this work item covers. */
  findingIds: FindingId[];
  siteUrl: AbsoluteUrl;
  pageUrl?: AbsoluteUrl;
  title: string;
  disposition: Disposition;
  /** Every disposition carries at least one plain-language reason. */
  reasons: IReason[];
  complexity: 'simple' | 'moderate' | 'complex';
  /** Data-source note for HtmlPageCandidate (lists or Excel only). */
  dataSourceNote?: string;
  estimate?: IWorkItemEstimate;
}
