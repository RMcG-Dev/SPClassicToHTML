/**
 * Classification rule table (WS-B). Each rule has a stable id, the disposition it proposes and
 * plain-language text that appears in customer-facing reports. Reports may list CLASSIFICATION_RULES.
 *
 * Precedence when several rules fire for one work item (most demanding wins):
 *   RebuildSPFx > ManualReview > HtmlPageCandidate > AssistedConvert > AutoConvert > Retire
 * So a script needing SPFx outranks an unknown script, an unknown script (ManualReview) outranks
 * a static or lists-only script (HtmlPageCandidate), and any script outranks the page-type rules.
 * Retire applies only to a page with no content, no web parts and no script, and only when the page
 * is not the site's home page, not in the site's navigation and not linked from another scanned
 * classic page (F3); otherwise the empty page goes to ManualReview with one reason per cause.
 */
import type { Disposition } from '../../contracts';

export interface IClassificationRule {
  id: string;
  appliesTo: 'classic-page' | 'script' | 'publishing-site' | 'html-page';
  disposition: Disposition;
  /** Plain-language reason used in reports. */
  text: string;
}

/** Disposition rank used for precedence (higher = more demanding). */
export const DISPOSITION_RANK: Readonly<Record<Disposition, number>> = {
  Retire: 0,
  AutoConvert: 1,
  AssistedConvert: 2,
  HtmlPageCandidate: 3,
  ManualReview: 4,
  RebuildSPFx: 5
};

// Complexity thresholds (named so reports and reviewers can see them).
/** Web parts on a page: up to this many is simple. */
export const WEB_PARTS_SIMPLE_MAX = 3;
/** Web parts on a page: up to this many is moderate; more is complex. */
export const WEB_PARTS_MODERATE_MAX = 8;
/** Total script characters: up to this (with at most one script) is simple. */
export const SCRIPT_LENGTH_SIMPLE_MAX = 2000;
/** Total script characters: up to this (with at most SCRIPT_COUNT_MODERATE_MAX scripts) is moderate. */
export const SCRIPT_LENGTH_MODERATE_MAX = 10000;
export const SCRIPT_COUNT_MODERATE_MAX = 3;
/** Authored text characters: up to this is simple. */
export const TEXT_LENGTH_SIMPLE_MAX = 5000;
/** Authored text characters: up to this is moderate; more is complex. */
export const TEXT_LENGTH_MODERATE_MAX = 30000;
/** A page above these sizes is "very large or complex" and goes to AssistedConvert. */
export const LARGE_PAGE_TEXT_LENGTH = 30000;
export const LARGE_PAGE_WEB_PARTS = 8;
export const LARGE_PAGE_IMAGES = 40;
/** Publishing site: pages and layouts for simple / moderate. */
export const PUBLISHING_PAGES_SIMPLE_MAX = 10;
export const PUBLISHING_LAYOUTS_SIMPLE_MAX = 2;
export const PUBLISHING_PAGES_MODERATE_MAX = 100;
export const PUBLISHING_LAYOUTS_MODERATE_MAX = 5;

/**
 * Classic web parts with a direct modern equivalent (text, list, image, embed, title).
 * Script Editor and Content Editor carriers are judged by their script findings.
 * Everything else (for example Summary Links, Content Query, Content Search, Data Form,
 * custom or third-party web parts) is treated as not directly mappable.
 */
export const MAPPABLE_WEB_PARTS: ReadonlyArray<string> = [
  'contenteditorwebpart',
  'scripteditorwebpart',
  'xsltlistviewwebpart',
  'listviewwebpart',
  'imagewebpart',
  'pageviewerwebpart',
  'titlebarwebpart',
  'mediawebpart'
];

/** Web parts that are page furniture and do not count as content. */
export const FURNITURE_WEB_PARTS: ReadonlyArray<string> = ['titlebarwebpart'];

export const RULE = {
  SCRIPT_EXTERNAL: 'CLS-SCRIPT-EXTERNAL',
  SCRIPT_THIRD_PARTY: 'CLS-SCRIPT-THIRD-PARTY',
  SCRIPT_SP_BROADER: 'CLS-SCRIPT-SP-BROADER',
  SCRIPT_SP_CSOM: 'CLS-SCRIPT-SP-CSOM',
  SCRIPT_UNKNOWN: 'CLS-SCRIPT-UNKNOWN',
  SCRIPT_SP_LISTS: 'CLS-SCRIPT-SP-LISTS',
  SCRIPT_STATIC: 'CLS-SCRIPT-STATIC',
  SCRIPT_MASTER: 'CLS-SCRIPT-MASTER',
  PAGE_WIKI_SIMPLE: 'CLS-PAGE-WIKI-SIMPLE',
  PAGE_WEBPART_SIMPLE: 'CLS-PAGE-WEBPART-SIMPLE',
  PAGE_UNMAPPABLE: 'CLS-PAGE-UNMAPPABLE-WEBPARTS',
  PAGE_LARGE: 'CLS-PAGE-LARGE',
  PAGE_PUBLISHING: 'CLS-PAGE-PUBLISHING',
  PAGE_PUBLISHING_CUSTOM_LAYOUT: 'CLS-PUB-LAYOUT-CUSTOM',
  PAGE_BLOG: 'CLS-PAGE-BLOG',
  PAGE_ASPX: 'CLS-PAGE-ASPX',
  PAGE_DELVE: 'CLS-PAGE-DELVE',
  PAGE_EMPTY: 'CLS-PAGE-EMPTY',
  PAGE_EMPTY_DEFAULT: 'CLS-PAGE-EMPTY-DEFAULT',
  PAGE_EMPTY_NAV: 'CLS-PAGE-EMPTY-NAV',
  PAGE_EMPTY_LINKED: 'CLS-PAGE-EMPTY-LINKED',
  PAGE_EMPTY_NAV_UNKNOWN: 'CLS-PAGE-EMPTY-NAV-UNKNOWN',
  PUB_SITE: 'CLS-PUB-SITE',
  PUB_SITE_CUSTOM_MASTER: 'CLS-PUB-SITE-CUSTOM-MASTER',
  HTML_RISK_HIGH: 'CLS-HTML-RISK-HIGH',
  HTML_RISK_MEDIUM: 'CLS-HTML-RISK-MEDIUM'
} as const;

export const CLASSIFICATION_RULES: ReadonlyArray<IClassificationRule> = [
  {
    id: RULE.SCRIPT_EXTERNAL,
    appliesTo: 'script',
    disposition: 'RebuildSPFx',
    text: 'A script calls an outside service. HTML pages block outbound calls, so this needs an SPFx solution.'
  },
  {
    id: RULE.SCRIPT_THIRD_PARTY,
    appliesTo: 'script',
    disposition: 'RebuildSPFx',
    text: 'A script depends on a third-party library or public CDN. HTML pages only allow a few Microsoft-hosted libraries, so this needs an SPFx solution.'
  },
  {
    id: RULE.SCRIPT_SP_BROADER,
    appliesTo: 'script',
    disposition: 'RebuildSPFx',
    text: 'A script calls SharePoint REST beyond list or Excel data (for example search, users or site settings). HTML pages cannot make these calls, so this needs an SPFx solution.'
  },
  {
    id: RULE.SCRIPT_SP_CSOM,
    appliesTo: 'script',
    disposition: 'RebuildSPFx',
    text: 'A script uses the SharePoint JavaScript object model (CSOM/JSOM), which HTML pages do not provide, so this needs an SPFx solution.'
  },
  {
    id: RULE.SCRIPT_MASTER,
    appliesTo: 'script',
    disposition: 'RebuildSPFx',
    text: 'Script in a custom master page runs on every page of the site. Its modern equivalent is an SPFx application customizer.'
  },
  {
    id: RULE.SCRIPT_UNKNOWN,
    appliesTo: 'script',
    disposition: 'ManualReview',
    text: 'A script could not be fully analysed (obfuscated, minified, empty or loaded from a file that could not be read). A person needs to review it.'
  },
  {
    id: RULE.SCRIPT_SP_LISTS,
    appliesTo: 'script',
    disposition: 'HtmlPageCandidate',
    text: 'A script reads only SharePoint list or Excel data. HTML pages support live list and Excel data, so this can become an HTML page with its data connection re-pointed.'
  },
  {
    id: RULE.SCRIPT_STATIC,
    appliesTo: 'script',
    disposition: 'HtmlPageCandidate',
    text: 'A script only changes the page display and makes no data calls. Inline script works in HTML pages, so this can become an HTML page.'
  },
  {
    id: RULE.PAGE_WIKI_SIMPLE,
    appliesTo: 'classic-page',
    disposition: 'AutoConvert',
    text: 'Wiki page with text, images, links and standard web parts only. It can be converted to a modern page automatically.'
  },
  {
    id: RULE.PAGE_WEBPART_SIMPLE,
    appliesTo: 'classic-page',
    disposition: 'AutoConvert',
    text: 'Web part page with standard web parts that have modern equivalents. It can be converted to a modern page automatically.'
  },
  {
    id: RULE.PAGE_UNMAPPABLE,
    appliesTo: 'classic-page',
    disposition: 'AssistedConvert',
    text: 'The page uses web parts without a direct modern equivalent (for example Summary Links, Content Query or custom web parts). Conversion needs some manual mapping.'
  },
  {
    id: RULE.PAGE_LARGE,
    appliesTo: 'classic-page',
    disposition: 'AssistedConvert',
    text: 'The page is very large or has many web parts or images. Conversion should be checked by a person.'
  },
  {
    id: RULE.PAGE_PUBLISHING,
    appliesTo: 'classic-page',
    disposition: 'AssistedConvert',
    text: 'Publishing page. Its page layout must be mapped to a modern page layout, so conversion is assisted.'
  },
  {
    id: RULE.PAGE_PUBLISHING_CUSTOM_LAYOUT,
    appliesTo: 'classic-page',
    disposition: 'AssistedConvert',
    text: 'The publishing page uses a custom page layout, which needs its own layout mapping.'
  },
  {
    id: RULE.PAGE_BLOG,
    appliesTo: 'classic-page',
    disposition: 'AssistedConvert',
    text: 'Classic blog post. It can be moved to a modern news post with some manual steps (categories, comments, dates).'
  },
  {
    id: RULE.PAGE_ASPX,
    appliesTo: 'classic-page',
    disposition: 'ManualReview',
    text: 'Custom ASPX page (for example created with SharePoint Designer). Its purpose and any server-side controls need a person to review.'
  },
  {
    id: RULE.PAGE_DELVE,
    appliesTo: 'classic-page',
    disposition: 'ManualReview',
    text: 'Delve blog page. Retiring it is not assumed to be safe; a person should decide what to keep.'
  },
  {
    id: RULE.PAGE_EMPTY,
    appliesTo: 'classic-page',
    disposition: 'Retire',
    text: 'The page has no content, no web parts and no script. Suggest retiring it; the page owner should confirm.'
  },
  {
    id: RULE.PAGE_EMPTY_DEFAULT,
    appliesTo: 'classic-page',
    disposition: 'ManualReview',
    text: "The page has no content but it is the site's home page; a person should decide whether to keep it."
  },
  {
    id: RULE.PAGE_EMPTY_NAV,
    appliesTo: 'classic-page',
    disposition: 'ManualReview',
    text: "The page has no content but the site's navigation links to it; a person should decide whether to keep it."
  },
  {
    id: RULE.PAGE_EMPTY_LINKED,
    appliesTo: 'classic-page',
    disposition: 'ManualReview',
    text: 'The page has no content but other scanned classic pages link to it; a person should decide whether to keep it.'
  },
  {
    id: RULE.PAGE_EMPTY_NAV_UNKNOWN,
    appliesTo: 'classic-page',
    disposition: 'Retire',
    text: 'Site navigation could not be checked, so a navigation link to this page cannot be ruled out before retiring it.'
  },
  {
    id: RULE.PUB_SITE,
    appliesTo: 'publishing-site',
    disposition: 'AssistedConvert',
    text: 'Classic publishing site. New sites of this kind cannot be created from 1 March 2027; its pages and layouts need assisted conversion to a modern site.'
  },
  {
    id: RULE.PUB_SITE_CUSTOM_MASTER,
    appliesTo: 'publishing-site',
    disposition: 'ManualReview',
    text: 'Classic publishing site with a custom master page. Branding and any script in the master page need a person to plan the modern equivalent.'
  },
  {
    id: RULE.HTML_RISK_HIGH,
    appliesTo: 'html-page',
    disposition: 'ManualReview',
    text: 'HTML page with high-risk findings (for example blocked external scripts or calls). A person needs to review it.'
  },
  {
    id: RULE.HTML_RISK_MEDIUM,
    appliesTo: 'html-page',
    disposition: 'ManualReview',
    text: 'HTML page with medium-risk findings. A quick review is recommended.'
  }
];

export function ruleById(id: string): IClassificationRule {
  for (let i = 0; i < CLASSIFICATION_RULES.length; i++) {
    if (CLASSIFICATION_RULES[i].id === id) return CLASSIFICATION_RULES[i];
  }
  throw new Error('Unknown classification rule ' + id);
}
