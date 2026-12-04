/** Facts from FINDINGS.md encoded once. Main agent owns this file. */

/** Templates whose creation is blocked from 1 March 2027 (FINDINGS F-01). */
export const PUBLISHING_RETIREMENT_TEMPLATES: ReadonlyArray<string> = [
  'BLANKINTERNETCONTAINER#0',
  'CMSPUBLISHING#0',
  'BLANKINTERNET#0',
  'ENTERWIKI#0',
  'SRCHCEN#0',
  'SPSSITES#0',
  'SPSNHOME#0',
  'PRODUCTCATALOG#0',
  'SPSREPORTCENTER#0',
  'SPSTOPIC#0'
];

export const RETIREMENT_DATES = {
  publishingCreationBlocked: '2027-03-01',
  classicPagesReadOnly: '2028-10-01'
} as const;

/** HtmlPages web feature (FINDINGS F-02). */
export const HTML_PAGES_FEATURE_ID = 'b35f1374-dbc0-454a-973c-2a0ab62d5afa';
/** HTML page file cap, excluding images and video (FINDINGS F-02). */
export const HTML_PAGE_MAX_BYTES = 10 * 1024 * 1024;

/** ClientSideApplicationId of modern pages (FINDINGS F-04, PnP Constants). */
export const MODERN_PAGE_APPLICATION_ID = 'b6917cb1-93a0-4b97-a84d-7cf49975d4ec';
export const MODERN_PAGE_CONTENT_TYPE_ID = '0x0101009D1CB255DA76424F860D91F20E6C4118';
export const PAGE_LAYOUT_BASE_CONTENT_TYPE_ID = '0x01010007FF3E057FA8AB4AA42FCB67B453FFC1';

/** Publishing features (well-known ids; FINDINGS F-06 notes these as not re-verified). */
export const PUBLISHING_SITE_FEATURE_ID = 'f6924d36-2fa8-4f0b-b16d-06b7250180fa';
export const PUBLISHING_WEB_FEATURE_ID = '94c94ca6-b32f-4da9-a9e3-1f3d343d7ecb';

/** List templates. */
export const LIST_TEMPLATE = {
  documentLibrary: 101,
  wikiPageLibrary: 119,
  posts: 301,
  publishingPages: 850
} as const;

/** Libraries the html scanner reads: Site Pages is a wiki page library (119). */
export const HTML_EXTENSIONS: ReadonlyArray<string> = ['html', 'htm'];
