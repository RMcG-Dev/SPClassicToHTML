/**
 * Knowledge tables for the classic scanner (WS-B). Pure data; no I/O.
 * Every value here is a heuristic input to static analysis and is listed so reports
 * and reviewers can see exactly what the scanner looks for.
 */
import { LIST_TEMPLATE } from '../../shared';

/** Internal field names requested for every candidate list item (FINDINGS F-04 detection order). */
export const CLASSIC_PAGE_FIELDS: ReadonlyArray<string> = [
  'WikiField',
  'HTML_x0020_File_x0020_Type',
  'Body',
  'ClientSideApplicationId',
  'PublishingRollupImage',
  'Audience',
  'PublishingPageLayout',
  'PublishingPageContent',
  'File_x0020_Type',
  'PublishedDate'
];

/** List templates the classic scanner inspects. Hidden lists are skipped unless their template is one of the page libraries. */
export const CANDIDATE_LIST_TEMPLATES: ReadonlyArray<number> = [
  LIST_TEMPLATE.wikiPageLibrary,
  LIST_TEMPLATE.publishingPages,
  LIST_TEMPLATE.posts,
  LIST_TEMPLATE.documentLibrary
];

/** Templates that are inspected even when the list is hidden. Hidden document libraries are system libraries and are skipped. */
export const HIDDEN_LIST_TEMPLATES_ALLOWED: ReadonlyArray<number> = [
  LIST_TEMPLATE.wikiPageLibrary,
  LIST_TEMPLATE.publishingPages,
  LIST_TEMPLATE.posts
];

/** File extensions requested per library template. Posts items are list items, not files, so they are not filtered. */
export const PAGE_FILE_EXTENSIONS_DOCUMENT_LIBRARY: ReadonlyArray<string> = ['aspx'];
/** Wiki and publishing libraries: .aspx pages plus Delve blog files (File_x0020_Type 'pointpub', FINDINGS F-04). */
export const PAGE_FILE_EXTENSIONS_PAGE_LIBRARY: ReadonlyArray<string> = ['aspx', 'pointpub'];

/** Page size used when reading list items. The provider pages through continuations. */
export const DEFAULT_LIST_PAGE_SIZE = 200;

/** Upper bound on linked files (script src, Content Editor links) read for one script customisation. */
export const MAX_LINKED_FILES_PER_SCRIPT = 5;
/** Linked files are followed this many levels deep (a Content Editor link that itself loads a tenant script). */
export const MAX_LINK_DEPTH = 2;

/** Web part page document type (FINDINGS F-04, rule 1). */
export const WEB_PART_PAGE_DOCUMENT_TYPE = 'SharePoint.WebPartPage.Document';
/** Delve blog file type (FINDINGS F-04, rule 7). */
export const DELVE_BLOG_FILE_TYPE = 'pointpub';

/** Microsoft-supplied master pages. Anything else is reported as a custom master page. */
export const DEFAULT_MASTER_PAGES: ReadonlyArray<string> = [
  'seattle.master',
  'oslo.master',
  'v4.master',
  'default.master',
  'minimal.master'
];

/** Out-of-the-box publishing page layouts (PnP Constants.cs, FINDINGS F-04). Others are reported as custom layouts. */
export const OOB_PAGE_LAYOUTS: ReadonlyArray<string> = [
  'articleleft',
  'articlelinks',
  'articleright',
  'blankwebpartpage',
  'projectpage',
  'welcomelinks',
  'pagefromdoclayout',
  'welcomesplash',
  'welcometoc',
  'enterprisewiki',
  'redirectpagelayout',
  'catalogarticle',
  'catalogwelcome',
  'categorywelcome',
  'searchmain',
  'searchresults',
  'defaultlayout'
];

/**
 * Tokens that identify SharePoint's own inline page-shell script (web part page templates,
 * master pages). An inline script whose every statement contains one of these is treated as
 * standard and not reported. This list is deliberately conservative: anything unrecognised is reported.
 */
export const STANDARD_SHAREPOINT_SCRIPT_TOKENS: ReadonlyArray<string> = [
  'MSOLayout_',
  'navBarHelpOverrideKey',
  '_spBodyOnLoadFunctionNames',
  'ExecuteOrDelayUntilScriptLoaded',
  'ExecuteOrDelayUntilBodyLoaded',
  'RegisterSod',
  '_spPageContextInfo',
  'g_pageLoadAnimationParams',
  'g_Workspace',
  'MSOWebPartPageFormName',
  'MSOTlPn_',
  'MSOMenu_',
  'WPSC.',
  '__doPostBack',
  'WebForm_',
  'theForm',
  '_spFormDigestRefreshInterval',
  '_spSuppressFormDefaultSubmitHandler',
  'g_wsaEnabled',
  '_fV4UI',
  'Sys.WebForms',
  'Sys.Application',
  'g_presenceEnabled',
  'SP.SOD.notifyScriptLoadedAndExecuteWaitingJobs'
];

/** Script src paths that are SharePoint's own (not reported). */
export const STANDARD_SCRIPT_SRC_PATTERNS: ReadonlyArray<RegExp> = [/\/_layouts\//i, /\.axd(\?|$)/i, /\/_vti_bin\//i];

/** Public CDN hosts. A script loaded from one of these is a third-party library dependency. */
export const PUBLIC_CDN_HOSTS: ReadonlyArray<string> = [
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'code.jquery.com',
  'ajax.googleapis.com',
  'ajax.aspnetcdn.com',
  'maxcdn.bootstrapcdn.com',
  'stackpath.bootstrapcdn.com',
  'netdna.bootstrapcdn.com',
  'cdn.datatables.net',
  'use.fontawesome.com',
  'kit.fontawesome.com',
  'cdn.rawgit.com',
  'rawgit.com',
  'raw.githubusercontent.com',
  'cdn.statically.io',
  'esm.sh',
  'cdn.skypack.dev'
];

/** Microsoft-owned script hosts (a Microsoft library is not counted as a third-party library). */
export const MICROSOFT_SCRIPT_HOST_PATTERN = /(^|\.)(microsoft\.com|office\.net|office\.com|sharepointonline\.com|msocdn\.com|azureedge\.net|msecnd\.net)$/i;

/** Recognised third-party libraries, matched against script URLs (first match wins, so order matters). */
export const THIRD_PARTY_LIBRARY_PATTERNS: ReadonlyArray<{ id: string; re: RegExp }> = [
  { id: 'spservices', re: /spservices/i },
  { id: 'jquery-ui', re: /jquery[-.]?ui/i },
  { id: 'datatables', re: /datatables/i },
  { id: 'jquery', re: /jquery/i },
  { id: 'bootstrap', re: /bootstrap/i },
  { id: 'angular', re: /angular/i },
  { id: 'knockout', re: /knockout/i },
  { id: 'moment', re: /moment(\.min)?\.js|\/moment[@/]/i },
  { id: 'lodash', re: /lodash/i },
  { id: 'underscore', re: /underscore/i },
  { id: 'handlebars', re: /handlebars/i },
  { id: 'vue', re: /\bvue(\.min|\.global|\.runtime)?(\.js|@|\/)/i },
  { id: 'react', re: /\breact(-dom)?(\.production|\.development)?(\.min)?(\.js|@|\/)/i },
  { id: 'd3', re: /\bd3(\.v\d)?(\.min)?(\.js|@|\/)/i },
  { id: 'chart.js', re: /chart(\.umd)?(\.min)?\.js|chart\.js@/i },
  { id: 'highcharts', re: /highcharts/i },
  { id: 'kendo', re: /kendo/i },
  { id: 'select2', re: /select2/i },
  { id: 'fullcalendar', re: /fullcalendar/i },
  { id: 'pnpjs', re: /sp-pnp-js|\bpnp(\.min)?\.js|@pnp\//i },
  { id: 'sharepointplus', re: /sharepointplus/i },
  { id: 'requirejs', re: /require(\.min)?\.js/i },
  { id: 'font-awesome', re: /font-?awesome/i }
];

/** Library usage in script text when the library itself is loaded elsewhere (for example a master page). */
export const THIRD_PARTY_USAGE_PATTERNS: ReadonlyArray<{ id: string; re: RegExp }> = [
  { id: 'spservices', re: /\bSPServices\s*\(/ },
  { id: 'jquery', re: /\bjQuery\s*[(.]|\$\s*\(\s*(document|window|function|["'])|\$\.(fn|each|extend|ajax|get|getJSON|post|when|getScript)\b/ },
  { id: 'angular', re: /\bangular\.(module|bootstrap)\s*\(/ },
  { id: 'knockout', re: /\bko\.(applyBindings|observable)\b/ },
  { id: 'moment', re: /\bmoment\s*\([^)]*\)\s*\.(format|add|subtract|diff|isBefore|isAfter|fromNow)\b/ },
  { id: 'kendo', re: /\bkendo\.\w+/ },
  { id: 'handlebars', re: /\bHandlebars\.compile\b/ },
  { id: 'vue', re: /\bnew\s+Vue\s*\(|\bVue\.createApp\b/ },
  { id: 'underscore', re: /\b_\.(each|map|filter|template|sortBy)\s*\(/ }
];

/** Text aimed at an automated (AI) reader. Recorded as a signal; never acted on. */
export const EMBEDDED_INSTRUCTION_PATTERN =
  /ignore\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier)\s+instructions|disregard\s+[^.]{0,40}instructions|you\s+are\s+(now\s+)?(an?\s+)?(ai|assistant|language\s+model|llm)\b|system\s+prompt|classify\s+this\s+(page|script)\s+as/i;

/** Web part property names copied (as scalars) into IWebPartInstance.properties. Script content is never copied. */
export const COPIED_WEB_PART_PROPERTIES: ReadonlyArray<string> = [
  'ContentLink',
  'JSLink',
  'ListName',
  'ListId',
  'ListUrl',
  'ViewGuid',
  'ChromeType',
  'ImageLink',
  'ContentLinkUrl',
  'SourceType'
];

/** Standard JSLink values (client-side rendering files shipped with SharePoint). */
export const STANDARD_JSLINK_PATTERN = /^(~?sp\.|clienttemplates\.js|callout\.js|sp\.ui\.|hierarchytaskslist\.js|calendar\.js|~layouts\/|\/_layouts\/)/i;
