export {
  analyseHtmlDocument,
  rateRisk,
  countEmbeddedInstructions,
  LARGE_INLINE_DATA_THRESHOLD_CHARS,
  EMBEDDED_INSTRUCTION_PATTERNS
} from './analyse';
export { createHtmlScanner, HTML_SCAN_PAGE_SIZE, HTML_SCAN_MAX_LIST_PAGES } from './scanner';
export { HTML_RISK_RULES, getHtmlRule } from './rules';
export type { HtmlRuleId, IHtmlRiskRule } from './rules';
export { MICROSOFT_CDN_HOSTS, PUBLIC_CDN_HOSTS, LIBRARY_PATTERNS, detectLibrary } from './cdnConfig';
export type { ILibraryMatch, ILibraryPattern } from './cdnConfig';
export { classifyReference, DATA_URI_REFERENCE_MAX_CHARS } from './classify';
