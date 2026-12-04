/**
 * Classic web part to modern web part mapping table (WS-D, dry-run plan only).
 * Keys are normalised short type names (see normaliseWebPartType). Script-bearing
 * web parts (Script Editor, Content Editor with script) are disposition-dependent
 * and handled in buildConversionPlan, not by a fixed row in this table.
 */
import type { IPlannedWebPart } from '../../contracts';

export type PlannedFidelity = IPlannedWebPart['fidelity'];

export interface IWebPartMapping {
  /** Target modern web part. */
  target: string;
  fidelity: PlannedFidelity;
  ruleId: string;
  /** Plain-language note shown in the plan and reports. */
  note: string;
}

/** Source name used for authored wiki text (not a web part). */
export const WIKI_TEXT_SOURCE = 'wiki-text';
/** Source name used for the publishing page content field. */
export const PUBLISHING_CONTENT_SOURCE = 'publishing-content';
/** Source name used for the blog post body. */
export const BLOG_BODY_SOURCE = 'blog-body';

/** Normalised keys of web parts whose mapping depends on scripts and the disposition. */
export const SCRIPT_EDITOR_KEY = 'scripteditor';
export const CONTENT_EDITOR_KEY = 'contenteditor';

/**
 * Fixed mappings. Exported so the dashboard and reports can show the table, and so tests
 * can check every row. Content Editor here is the no-script case.
 */
export const WEB_PART_MAPPINGS: Readonly<Record<string, IWebPartMapping>> = {
  'wiki-text': {
    target: 'Text',
    fidelity: 'exact',
    ruleId: 'PLAN-WP-WIKITEXT',
    note: 'Authored wiki text moves to a Text web part.'
  },
  'publishing-content': {
    target: 'Text',
    fidelity: 'close',
    ruleId: 'PLAN-WP-PUBCONTENT',
    note: 'The publishing page content field moves to a Text web part; custom styles from the page layout are not kept.'
  },
  'blog-body': {
    target: 'Text',
    fidelity: 'close',
    ruleId: 'PLAN-WP-BLOGBODY',
    note: 'The blog post body moves to a Text web part.'
  },
  image: {
    target: 'Image',
    fidelity: 'close',
    ruleId: 'PLAN-WP-IMAGE',
    note: 'Image web part maps to the modern Image web part; sizing and alignment may differ.'
  },
  xsltlistview: {
    target: 'List',
    fidelity: 'close',
    ruleId: 'PLAN-WP-LISTVIEW',
    note: 'List view maps to the modern List web part; custom XSL rendering is not carried over.'
  },
  listview: {
    target: 'List',
    fidelity: 'close',
    ruleId: 'PLAN-WP-LISTVIEW',
    note: 'List view maps to the modern List web part; custom view formatting may differ.'
  },
  contenteditor: {
    target: 'Text',
    fidelity: 'partial',
    ruleId: 'PLAN-WP-CEWP',
    note: 'Content Editor without script maps to a Text web part; custom HTML and styles are simplified.'
  },
  summarylink: {
    target: 'QuickLinks',
    fidelity: 'partial',
    ruleId: 'PLAN-WP-SUMMARYLINKS',
    note: 'Summary Links maps to Quick links; groups and custom styles need review.'
  },
  summarylinks: {
    target: 'QuickLinks',
    fidelity: 'partial',
    ruleId: 'PLAN-WP-SUMMARYLINKS',
    note: 'Summary Links maps to Quick links; groups and custom styles need review.'
  },
  contentbyquery: {
    target: 'HighlightedContent',
    fidelity: 'partial',
    ruleId: 'PLAN-WP-CBQ',
    note: 'Content Query maps to Highlighted content; query rules and item styles need to be recreated.'
  },
  pageviewer: {
    target: 'Embed',
    fidelity: 'partial',
    ruleId: 'PLAN-WP-PAGEVIEWER',
    note: 'Page Viewer maps to Embed; the target site must allow embedding.'
  }
};

/** Script web part targets by disposition. */
export const SCRIPT_TARGETS = {
  htmlPage: {
    target: 'HtmlPageLink',
    fidelity: 'partial' as PlannedFidelity,
    ruleId: 'PLAN-WP-SCRIPT-HTMLPAGE',
    note: 'The script moves to a separate HTML page in Site Pages; the modern page links to it.'
  },
  spfx: {
    target: 'SPFxCustom',
    fidelity: 'none' as PlannedFidelity,
    ruleId: 'PLAN-WP-SCRIPT-SPFX',
    note: 'The script needs to be rebuilt as a custom SharePoint Framework web part; no automatic mapping exists.'
  }
};

/**
 * Normalise a classic web part type name to a lookup key:
 * 'Microsoft.SharePoint.WebPartPages.ScriptEditorWebPart, Microsoft.SharePoint, Version=16.0.0.0' -> 'scripteditor'.
 */
export function normaliseWebPartType(typeName: string): string {
  let t = (typeName || '').split(',')[0].trim();
  const dot = t.lastIndexOf('.');
  if (dot >= 0) t = t.substring(dot + 1);
  t = t.toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (t.length > 'webpart'.length && t.slice(-'webpart'.length) === 'webpart') {
    t = t.slice(0, -'webpart'.length);
  }
  return t;
}

export function lookupWebPartMapping(typeName: string): IWebPartMapping | undefined {
  const key = normaliseWebPartType(typeName);
  return Object.prototype.hasOwnProperty.call(WEB_PART_MAPPINGS, key) ? WEB_PART_MAPPINGS[key] : undefined;
}
