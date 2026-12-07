/**
 * Inert markup analysis for classic pages (WS-B). Everything is parsed with IHtmlParser
 * (DOMParser: scripts never run, nothing is fetched or rendered). Results are counts and
 * extracted untrusted strings that are analysed, never executed.
 */
import type { IHtmlParser } from '../../../contracts';
import { STANDARD_SHAREPOINT_SCRIPT_TOKENS } from './constants';
import { isStandardScriptSrc } from './scriptProfile';
import { expandUrlTokens } from './origin';

const EXECUTABLE_TYPES = ['', 'text/javascript', 'application/javascript', 'module', 'text/ecmascript', 'application/ecmascript', 'application/x-javascript'];
/** F3: at most this many link targets are collected from one piece of content (before resolving). */
export const MAX_COLLECTED_HREFS = 2000;
const TRIVIAL_JS_URL = /^javascript:\s*(void\s*\(?\s*0\s*\)?\s*;?|;?|return\s+false\s*;?)\s*$/i;

export interface IAuthoredContentAnalysis {
  textLength: number;
  imageCount: number;
  linkCount: number;
  /** F3: href values of the counted links, as found (untrusted, unresolved, at most MAX_COLLECTED_HREFS). */
  hrefs: string[];
  /** Markup of embedded code blocks (ms-rte-embedcode / ms-rte-embedwp) with real content. */
  embeddedCodeBlocks: string[];
  /** Markup snippet (script elements, shallow copies of elements with handlers or javascript: links) outside embedded blocks. */
  inlineScriptMarkup: string;
  inlineScriptCount: number;
  /** Web part ids referenced by wiki web part placeholders (ms-rte-wpbox). */
  webPartPlaceholderIds: string[];
  trivialJavascriptLinks: number;
  layoutHint?: string;
}

function hasClass(el: Element, cls: string): boolean {
  const c = ' ' + (el.getAttribute('class') || '').toLowerCase().replace(/\s+/g, ' ') + ' ';
  return c.indexOf(' ' + cls + ' ') >= 0;
}

function insideEmbedBlock(el: Element): boolean {
  let p = el.parentElement;
  while (p) {
    if (hasClass(p, 'ms-rte-embedcode') || hasClass(p, 'ms-rte-embedwp')) return true;
    p = p.parentElement;
  }
  return false;
}

function shallowMarkup(el: Element): string {
  const c = el.cloneNode(false) as Element;
  return c.outerHTML;
}

/** Normalise a GUID-like id: lower case, no braces, no prefix. */
export function normaliseGuid(id: string | undefined): string | undefined {
  if (!id) return undefined;
  const m = /([0-9a-f]{8}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{12})/i.exec(id);
  return m ? m[1].replace(/_/g, '-').toLowerCase() : id.toLowerCase();
}

function visibleText(root: HTMLElement): string {
  const clone = root.cloneNode(true) as HTMLElement;
  const drop = clone.querySelectorAll('script,style,noscript,.ms-rte-embedcode,.ms-rte-embedwp,#layoutsData');
  for (let i = 0; i < drop.length; i++) {
    const n = drop[i];
    if (n.parentNode) n.parentNode.removeChild(n);
  }
  return (clone.textContent || '').replace(/\u200b/g, '').replace(/\s+/g, ' ').trim();
}

/** Analyse authored HTML (WikiField, PublishingPageContent, blog Body, Content Editor inline content). */
export function analyseAuthoredContent(html: string, parser: IHtmlParser): IAuthoredContentAnalysis {
  const doc = parser.parse(html || '');
  const body = doc.body;
  const result: IAuthoredContentAnalysis = {
    textLength: 0,
    imageCount: 0,
    linkCount: 0,
    hrefs: [],
    embeddedCodeBlocks: [],
    inlineScriptMarkup: '',
    inlineScriptCount: 0,
    webPartPlaceholderIds: [],
    trivialJavascriptLinks: 0
  };
  if (!body) return result;
  result.textLength = visibleText(body).length;
  result.imageCount = body.getElementsByTagName('img').length;

  const snippets: string[] = [];
  const all = body.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const tag = el.tagName.toLowerCase();
    if (hasClass(el, 'ms-rte-embedcode') || hasClass(el, 'ms-rte-embedwp')) {
      if (!insideEmbedBlock(el)) {
        const inner = el.innerHTML.trim();
        const onlyPlaceholder = el.querySelectorAll('.ms-rte-wpbox').length > 0 && (el.textContent || '').trim() === '' && el.querySelectorAll('script,iframe,style').length === 0;
        if (inner && !onlyPlaceholder) result.embeddedCodeBlocks.push(inner);
      }
      continue;
    }
    if (hasClass(el, 'ms-rte-wpbox')) {
      const holders = el.querySelectorAll('[id]');
      for (let h = 0; h < holders.length; h++) {
        const id = holders[h].getAttribute('id') || '';
        if (/^div_/i.test(id)) {
          const g = normaliseGuid(id);
          if (g && result.webPartPlaceholderIds.indexOf(g) < 0) result.webPartPlaceholderIds.push(g);
        }
      }
    }
    if (tag === 'a' && el.getAttribute('href') !== null) {
      const href = (el.getAttribute('href') || '').trim();
      if (/^javascript:/i.test(href)) {
        if (TRIVIAL_JS_URL.test(href)) result.trivialJavascriptLinks++;
        else if (!insideEmbedBlock(el)) {
          snippets.push(shallowMarkup(el));
          result.inlineScriptCount++;
        }
      } else if (href) {
        result.linkCount++;
        if (result.hrefs.length < MAX_COLLECTED_HREFS) result.hrefs.push(href);
      }
    }
    if (insideEmbedBlock(el)) continue;
    if (tag === 'script') {
      const type = (el.getAttribute('type') || '').trim().toLowerCase();
      if (el.getAttribute('src') || EXECUTABLE_TYPES.indexOf(type) >= 0) {
        snippets.push(el.outerHTML);
        result.inlineScriptCount++;
      }
      continue;
    }
    let handler = false;
    for (let a = 0; a < el.attributes.length; a++) {
      if (/^on[a-z]+$/i.test(el.attributes[a].name) && el.attributes[a].value.trim()) handler = true;
    }
    if (handler && tag !== 'a') {
      snippets.push(shallowMarkup(el));
      result.inlineScriptCount++;
    } else if (handler && tag === 'a' && !/^javascript:/i.test((el.getAttribute('href') || '').trim())) {
      snippets.push(shallowMarkup(el));
      result.inlineScriptCount++;
    }
  }
  result.inlineScriptMarkup = snippets.join('\n');

  const layout = doc.getElementById('layoutsTable');
  if (layout) {
    const firstRow = layout.getElementsByTagName('tr')[0];
    const cols = firstRow ? firstRow.getElementsByTagName('td').length : 0;
    const rows = layout.getElementsByTagName('tr').length;
    result.layoutHint = 'Wiki layout: ' + rows + ' row(s), ' + cols + ' column(s) in the first row';
  }
  return result;
}

/** A web part declared in a stored page file (.aspx markup). */
export interface IMarkupWebPart {
  typeName: string;
  id?: string;
  title?: string;
  zoneId?: string;
  content?: string;
  contentLink?: string;
  jsLink?: string;
}

const KNOWN_TYPE_NAMES: { [lower: string]: string } = {
  scripteditorwebpart: 'ScriptEditorWebPart',
  contenteditorwebpart: 'ContentEditorWebPart',
  xsltlistviewwebpart: 'XsltListViewWebPart',
  listviewwebpart: 'ListViewWebPart',
  imagewebpart: 'ImageWebPart',
  pageviewerwebpart: 'PageViewerWebPart',
  summarylinkwebpart: 'SummaryLinkWebPart',
  contentbyquerywebpart: 'ContentByQueryWebPart',
  contentbysearchwebpart: 'ContentBySearchWebPart',
  dataformwebpart: 'DataFormWebPart',
  titlebarwebpart: 'TitleBarWebPart',
  mediawebpart: 'MediaWebPart',
  xmlwebpart: 'XmlWebPart'
};

const NON_WEB_PART_TAGS = ['webpartzone', 'spproxywebpartmanager', 'spwebpartmanager', 'webpartpagemaintenancemodeerror'];

function properTypeName(raw: string): string {
  const short = raw.split(',')[0].trim().split('.').pop() || raw;
  const known = KNOWN_TYPE_NAMES[short.toLowerCase()];
  return known || short.charAt(0).toUpperCase() + short.substring(1);
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * HTML parsing turns CDATA into comments, so CDATA inside web part <Content> elements is
 * converted to escaped text first. This is a text transformation before inert parsing.
 */
function prepareAspx(text: string): string {
  return text.replace(/(<Content\b[^>]*>)\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*(<\/Content>)/gi, (_m, open: string, inner: string, close: string) => open + escapeText(inner) + close);
}

function childText(el: Element, localName: string): string | undefined {
  const all = el.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const t = all[i].tagName.toLowerCase();
    if (t === localName || t.split(':').pop() === localName) return all[i].textContent || '';
  }
  return undefined;
}

function v3Property(el: Element, name: string): string | undefined {
  const props = el.getElementsByTagName('property');
  for (let i = 0; i < props.length; i++) {
    if ((props[i].getAttribute('name') || '').toLowerCase() === name.toLowerCase()) return props[i].textContent || '';
  }
  return undefined;
}

function zoneOf(el: Element): string | undefined {
  let p = el.parentElement;
  while (p) {
    if (p.tagName.toLowerCase() === 'webpartpages:webpartzone') return p.getAttribute('id') || p.getAttribute('title') || undefined;
    p = p.parentElement;
  }
  return undefined;
}

function insideDeclaredWebPart(el: Element): boolean {
  let p = el.parentElement;
  while (p) {
    const t = p.tagName.toLowerCase();
    if (t.indexOf('webpartpages:') === 0 && NON_WEB_PART_TAGS.indexOf(t.substring(13)) < 0) return true;
    p = p.parentElement;
  }
  return false;
}

export interface IAspxAnalysis {
  webParts: IMarkupWebPart[];
  zoneIds: string[];
  /** Custom (non-standard) inline script markup outside web parts. */
  customScripts: string[];
  standardScriptCount: number;
  /** Custom files registered with SharePoint:ScriptLink (resolved server-relative). */
  customScriptLinks: string[];
  /** Approximate authored text in the page body (custom ASPX pages), excluding scripts and web parts. */
  textLength: number;
  imageCount: number;
  linkCount: number;
  /** F3: href values of links in the page body (untrusted, unresolved, at most MAX_COLLECTED_HREFS). */
  hrefs: string[];
  /**
   * The page directive declares a web part page document (meta:progid SharePoint.WebPartPage.Document).
   * Inherits WebPartPage alone is not enough: custom ASPX pages made in SharePoint Designer inherit it too.
   */
  isWebPartPageDocument: boolean;
}

const PAGE_DIRECTIVE = /<%@\s*Page\b([\s\S]*?)%>/i;
const WEB_PART_PAGE_PROGID = /meta:progid\s*=\s*["']SharePoint\.WebPartPage\.Document["']/i;

/** True when the stored file's page directive declares a classic web part page. */
export function declaresWebPartPage(fileText: string): boolean {
  const m = PAGE_DIRECTIVE.exec(fileText || '');
  if (!m) return false;
  return WEB_PART_PAGE_PROGID.test(m[1]);
}

/** True when an inline script consists only of SharePoint's own page-shell statements. */
export function isStandardInlineScript(js: string): boolean {
  const cleaned = js
    .replace(/<!\[CDATA\[|\]\]>/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
  const statements = cleaned
    .split(/[;\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^[{}()\s]+$/.test(s));
  if (statements.length === 0) return true;
  return statements.every((s) => STANDARD_SHAREPOINT_SCRIPT_TOKENS.some((t) => s.indexOf(t) >= 0));
}

/** Analyse a stored .aspx page or master page file. */
export function analyseAspxFile(fileText: string, parser: IHtmlParser, urls: { webServerRelative: string; siteServerRelative: string }): IAspxAnalysis {
  const doc = parser.parse(prepareAspx(fileText || ''));
  const out: IAspxAnalysis = { webParts: [], zoneIds: [], customScripts: [], standardScriptCount: 0, customScriptLinks: [], textLength: 0, imageCount: 0, linkCount: 0, hrefs: [], isWebPartPageDocument: declaresWebPartPage(fileText) };
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const tag = el.tagName.toLowerCase();
    if (tag === 'webpartpages:webpartzone') {
      const z = el.getAttribute('id');
      if (z && out.zoneIds.indexOf(z) < 0) out.zoneIds.push(z);
      continue;
    }
    if (tag.indexOf('webpartpages:') === 0 && NON_WEB_PART_TAGS.indexOf(tag.substring(13)) < 0 && !insideDeclaredWebPart(el)) {
      let typeName = properTypeName(tag.substring(13));
      const v3type = el.getElementsByTagName('type')[0];
      if (v3type && v3type.getAttribute('name')) typeName = properTypeName(v3type.getAttribute('name') || typeName);
      const v2type = childText(el, 'typename');
      if (v2type) typeName = properTypeName(v2type);
      out.webParts.push({
        typeName,
        id: normaliseGuid(el.getAttribute('__webpartid') || el.getAttribute('webpartid') || el.getAttribute('id') || undefined),
        title: el.getAttribute('title') || childText(el, 'title') || v3Property(el, 'Title'),
        zoneId: zoneOf(el),
        content: el.getAttribute('content') !== null ? el.getAttribute('content') || '' : childText(el, 'content') !== undefined ? childText(el, 'content') : v3Property(el, 'Content'),
        contentLink: el.getAttribute('contentlink') || childText(el, 'contentlink') || v3Property(el, 'ContentLink') || undefined,
        jsLink: el.getAttribute('jslink') || childText(el, 'jslink') || v3Property(el, 'JSLink') || undefined
      });
      continue;
    }
    if (tag === 'sharepoint:scriptlink') {
      const name = (el.getAttribute('name') || '').trim();
      if (name && (/^~site/i.test(name) || name.charAt(0) === '/') && !/^~layouts|\/_layouts\//i.test(name)) {
        out.customScriptLinks.push(expandUrlTokens(name, urls.webServerRelative, urls.siteServerRelative));
      }
      continue;
    }
    if (tag === 'script' && !insideDeclaredWebPart(el)) {
      const type = (el.getAttribute('type') || '').trim().toLowerCase();
      const src = el.getAttribute('src');
      if (src) {
        if (isStandardScriptSrc(src)) out.standardScriptCount++;
        else out.customScripts.push(el.outerHTML);
      } else if (EXECUTABLE_TYPES.indexOf(type) >= 0) {
        if (isStandardInlineScript(el.textContent || '')) out.standardScriptCount++;
        else out.customScripts.push(el.outerHTML);
      }
    }
  }
  const body = doc.body;
  if (body) {
    const clone = body.cloneNode(true) as HTMLElement;
    const drops: Element[] = [];
    const els = clone.getElementsByTagName('*');
    for (let i = 0; i < els.length; i++) {
      const t = els[i].tagName.toLowerCase();
      if (t === 'script' || t === 'style' || t.indexOf('webpartpages:') === 0 || t === 'sharepoint:scriptlink') drops.push(els[i]);
    }
    drops.forEach((d) => {
      if (d.parentNode) d.parentNode.removeChild(d);
    });
    out.textLength = (clone.textContent || '').replace(/<%[\s\S]*?%>/g, '').replace(/\u200b/g, '').replace(/\s+/g, ' ').trim().length;
    out.imageCount = clone.getElementsByTagName('img').length;
    const anchors = clone.querySelectorAll('a[href]');
    out.linkCount = anchors.length;
    for (let i = 0; i < anchors.length && out.hrefs.length < MAX_COLLECTED_HREFS; i++) {
      const href = (anchors[i].getAttribute('href') || '').trim();
      if (href && !/^javascript:/i.test(href)) out.hrefs.push(href);
    }
  }
  return out;
}
