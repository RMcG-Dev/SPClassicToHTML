/**
 * Audit-copy sanitiser (WS-N, D-039, FINDINGS F-13). Implements SanitiseForAudit (src/contracts/modulesV2.ts).
 *
 * The audit frame renders a COPY of the page so that axe-core can measure layout and colours. The copy
 * must not be able to run any of the page's own code or load anything from the network:
 *  - parsed inertly with IHtmlParser (DOMParser; nothing runs or loads while parsing, A6);
 *  - scripts, frames, objects, base, meta refresh, existing CSP metas, link elements, event handler
 *    attributes, javascript:/vbscript:/data:text/html URLs, srcset, form actions, external SVG use,
 *    SVG animation elements and comments are removed;
 *  - CSS @import and url(...) (other than image or font data: URLs) are replaced with none;
 *  - external images keep their element and alt text but show a transparent placeholder, so image
 *    rules still work;
 *  - links keep an href (so link rules still work) but point at "#", so nothing can be opened from the copy;
 *  - a Content-Security-Policy meta is inserted as the FIRST child of <head>: no network at all and only
 *    scripts carrying the per-run nonce may run (the nonce replaces AUDIT_NONCE_PLACEHOLDER later).
 *
 * The result is serialised, parsed again and checked. Markup that changes meaning when re-read
 * (mutation tricks) is cleaned again; if it still does not settle, a blank audit copy is returned and the
 * report says why. The CSP is a second, independent layer: inline handlers and unknown scripts cannot
 * run under a nonce-only policy even if something slipped through.
 */
import type { IHtmlParser, IReason, SanitiseForAudit } from '../../../contracts';
import { ICssSanitiseCounts, isSafeDataUrl, sanitiseCss } from './css';
import { attributesOf, tagOf, toArray } from './dom';

/** Placeholder for the per-run nonce in the sanitised document. buildAuditDocument replaces it once. */
export const AUDIT_NONCE_PLACEHOLDER = '__C2H_NONCE__';

/**
 * CSP for the audit copy. default-src 'none' blocks every fetch (images, fonts, styles, frames, connect);
 * base-uri and form-action do not fall back to default-src, so they are set explicitly.
 */
export const AUDIT_CSP =
  "default-src 'none'; script-src 'nonce-" +
  AUDIT_NONCE_PLACEHOLDER +
  "'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

/** 1x1 transparent GIF used in place of external images. */
export const AUDIT_IMAGE_PLACEHOLDER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Elements removed with their content. Compared in lower case (SVG names such as animateMotion included). */
const REMOVE_ELEMENTS: Record<string, string> = {
  script: 'script',
  noscript: 'noscript',
  iframe: 'frame',
  frame: 'frame',
  frameset: 'frame',
  portal: 'frame',
  fencedframe: 'frame',
  object: 'object',
  embed: 'object',
  applet: 'object',
  param: 'object',
  base: 'base',
  noembed: 'legacy',
  noframes: 'legacy',
  xmp: 'legacy',
  plaintext: 'legacy',
  listing: 'legacy',
  set: 'svg-animation',
  animate: 'svg-animation',
  animatemotion: 'svg-animation',
  animatetransform: 'svg-animation',
  discard: 'svg-animation',
  handler: 'svg-animation',
  listener: 'svg-animation'
};

/** Attributes that make the browser load something; removed unless they hold an image data: URL. */
const LOADING_ATTRIBUTES = ['poster', 'background', 'lowsrc', 'dynsrc', 'data', 'codebase', 'manifest', 'archive', 'classid'];
/** Navigation-only attributes: removed only when they carry a script URL. */
const NAVIGATION_ATTRIBUTES = ['cite', 'longdesc', 'itemtype', 'itemid'];
/** Every attribute name (local part) that can hold an address; used by the independent re-check. */
const URL_ATTRIBUTES = ['href', 'src', 'action', 'formaction', 'to', 'from', 'values', 'by']
  .concat(LOADING_ATTRIBUTES)
  .concat(NAVIGATION_ATTRIBUTES);

type CounterKey =
  | 'script'
  | 'noscript'
  | 'frame'
  | 'object'
  | 'base'
  | 'legacy'
  | 'svg-animation'
  | 'meta-refresh'
  | 'meta-csp'
  | 'meta-other'
  | 'link'
  | 'handler'
  | 'script-url'
  | 'srcset'
  | 'form-action'
  | 'image'
  | 'media-src'
  | 'link-href'
  | 'svg-use'
  | 'loading-attribute'
  | 'nonce'
  | 'comment'
  | 'css-import'
  | 'css-url'
  | 'css-expression'
  | 'placeholder';

/** Plain-language wording for each removal, in report order. {n} is the count. */
const REASON_TEXT: Array<[CounterKey, string]> = [
  ['script', 'Removed {n} script element(s). The page’s own scripts never run in the audit copy.'],
  ['noscript', 'Removed {n} noscript element(s).'],
  ['frame', 'Removed {n} frame or iframe element(s). Embedded pages are not loaded or checked.'],
  ['object', 'Removed {n} object, embed or applet element(s).'],
  ['base', 'Removed {n} base element(s).'],
  ['legacy', 'Removed {n} obsolete element(s) (noembed, noframes or xmp).'],
  ['svg-animation', 'Removed {n} SVG animation element(s).'],
  ['meta-refresh', 'Removed {n} meta refresh redirect(s).'],
  ['meta-csp', 'Removed {n} existing Content-Security-Policy meta element(s); the audit copy uses its own.'],
  ['meta-other', 'Removed {n} other meta http-equiv element(s).'],
  ['link', 'Removed {n} link element(s) (external stylesheets, preloads, icons). Styles they would add were not applied.'],
  ['handler', 'Removed {n} event handler attribute(s) such as onclick or onerror.'],
  ['script-url', 'Removed or replaced {n} javascript:, vbscript: or data:text/html address(es).'],
  ['srcset', 'Removed {n} srcset attribute(s).'],
  ['form-action', 'Removed {n} form action address(es). Forms cannot submit from the audit copy.'],
  ['image', 'Replaced {n} external image(s) with a blank placeholder. Alternative text was kept; colour contrast over images could not be checked.'],
  ['media-src', 'Removed {n} external audio or video source(s).'],
  ['link-href', 'Pointed {n} link(s) at "#" so nothing can be opened from the audit copy (link text was kept).'],
  ['svg-use', 'Removed {n} external SVG use reference(s).'],
  ['loading-attribute', 'Removed {n} other attribute(s) that would load content (poster, background, data and similar).'],
  ['nonce', 'Removed {n} nonce attribute(s) found in the page.'],
  ['comment', 'Removed {n} HTML comment(s).'],
  ['css-import', 'Removed {n} CSS @import rule(s).'],
  ['css-url', 'Replaced {n} CSS url() reference(s) to outside content with none.'],
  ['css-expression', 'Neutralised {n} CSS expression, binding or script reference(s).'],
  ['placeholder', 'Replaced {n} occurrence(s) of the audit nonce placeholder found in the page.']
];

type Counts = Record<CounterKey, number>;

function emptyCounts(): Counts {
  const c = {} as Counts;
  REASON_TEXT.forEach(([k]) => {
    c[k] = 0;
  });
  return c;
}

/** Lower-case, no whitespace or control characters: "Java\tScript:" -> "javascript:". */
function compactUrl(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000- \u007f-\u009f­​-‍﻿]+/g, '').toLowerCase();
}

/** javascript:, vbscript:, livescript: and data:text/html (or xhtml / svg documents) addresses. */
export function isScriptUrl(value: string): boolean {
  const v = compactUrl(value);
  return (
    /^(?:java|vb|live)script:/.test(v) ||
    /^data:(?:text\/html|application\/xhtml|image\/svg|text\/xml|application\/xml|text\/javascript|application\/javascript)/.test(v)
  );
}

/** Matches AUDIT_NONCE_PLACEHOLDER in any letter case (kept in step with the constant by a test). */
const PLACEHOLDER_RE = /__C2H_NONCE__/gi;

function stripPlaceholder(text: string, counts: Counts): string {
  return text.replace(PLACEHOLDER_RE, () => {
    counts.placeholder++;
    return '[removed]';
  });
}

function sanitiseAttributes(el: Element, tag: string, counts: Counts, css: ICssSanitiseCounts): void {
  const attrs = attributesOf(el);
  attrs.forEach((a) => {
    const name = a.name.toLowerCase();
    const local = name.indexOf(':') >= 0 ? name.slice(name.indexOf(':') + 1) : name;
    const value = a.value;
    const drop = (key: CounterKey): void => {
      el.removeAttribute(a.name);
      counts[key]++;
    };
    if (name.indexOf('on') === 0) return drop('handler');
    if (name === 'nonce') return drop('nonce');
    if (name.indexOf('c2h_nonce') >= 0) return drop('placeholder');
    if (name === 'srcset' || name === 'imagesrcset') return drop('srcset');
    if (name === 'action' || name === 'formaction') return drop(isScriptUrl(value) ? 'script-url' : 'form-action');
    if (name === 'ping' || name === 'srcdoc' || name === 'http-equiv') return drop('loading-attribute');
    if (name === 'style') {
      const before = css.imports + css.urls + css.expressions;
      const clean = sanitiseCss(value, css);
      if (css.imports + css.urls + css.expressions !== before || clean !== value) el.setAttribute(a.name, clean);
      return;
    }
    if (local === 'href') {
      if (tag === 'a' || tag === 'area') {
        const v = value.trim();
        if (isScriptUrl(value)) {
          el.setAttribute(a.name, '#');
          counts['script-url']++;
        } else if (!(v.charAt(0) === '#' && /^#[^\s]*$/.test(v))) {
          el.setAttribute(a.name, '#');
          counts['link-href']++;
        }
        return;
      }
      if (tag === 'use') {
        if (value.trim().charAt(0) !== '#') drop(isScriptUrl(value) ? 'script-url' : 'svg-use');
        return;
      }
      if (tag === 'image' || tag === 'feimage') {
        if (!isSafeDataUrl(value) || isScriptUrl(value)) {
          el.setAttribute(a.name, AUDIT_IMAGE_PLACEHOLDER);
          counts[isScriptUrl(value) ? 'script-url' : 'image']++;
        }
        return;
      }
      if (value.trim().charAt(0) !== '#') drop(isScriptUrl(value) ? 'script-url' : 'loading-attribute');
      return;
    }
    if (name === 'src') {
      const isImage = tag === 'img' || (tag === 'input' && (el.getAttribute('type') || '').trim().toLowerCase() === 'image');
      if (isImage) {
        if (!isSafeDataUrl(value) || isScriptUrl(value)) {
          el.setAttribute(a.name, AUDIT_IMAGE_PLACEHOLDER);
          counts[isScriptUrl(value) ? 'script-url' : 'image']++;
        }
        return;
      }
      if (!isSafeDataUrl(value) || isScriptUrl(value)) drop(isScriptUrl(value) ? 'script-url' : 'media-src');
      return;
    }
    if (LOADING_ATTRIBUTES.indexOf(name) >= 0) {
      if (!isSafeDataUrl(value) || isScriptUrl(value)) drop(isScriptUrl(value) ? 'script-url' : 'loading-attribute');
      return;
    }
    if (NAVIGATION_ATTRIBUTES.indexOf(name) >= 0 || local === 'to' || local === 'from' || local === 'values' || local === 'by') {
      if (isScriptUrl(value)) drop('script-url');
      return;
    }
    if (PLACEHOLDER_RE.test(value)) {
      PLACEHOLDER_RE.lastIndex = 0;
      el.setAttribute(a.name, stripPlaceholder(value, counts));
    }
    PLACEHOLDER_RE.lastIndex = 0;
  });
}

function sanitiseNode(node: Node, counts: Counts, css: ICssSanitiseCounts): void {
  const children: Node[] = [];
  for (let i = 0; i < node.childNodes.length; i++) children.push(node.childNodes[i]);
  children.forEach((child) => {
    const type = child.nodeType;
    if (type === 3) {
      const t = child as Text;
      if (t.data.toLowerCase().indexOf(AUDIT_NONCE_PLACEHOLDER.toLowerCase()) >= 0) t.data = stripPlaceholder(t.data, counts);
      return;
    }
    if (type === 8 || type === 7 || type === 4) {
      node.removeChild(child);
      if (type === 8) counts.comment++;
      return;
    }
    if (type !== 1) return;
    const el = child as Element;
    const tag = tagOf(el);
    if (Object.prototype.hasOwnProperty.call(REMOVE_ELEMENTS, tag)) {
      node.removeChild(el);
      counts[REMOVE_ELEMENTS[tag] as CounterKey]++;
      return;
    }
    if (tag === 'meta' && el.hasAttribute('http-equiv')) {
      const eq = (el.getAttribute('http-equiv') || '').trim().toLowerCase();
      node.removeChild(el);
      counts[eq === 'refresh' ? 'meta-refresh' : eq === 'content-security-policy' ? 'meta-csp' : 'meta-other']++;
      return;
    }
    if (tag === 'link') {
      node.removeChild(el);
      counts.link++;
      return;
    }
    sanitiseAttributes(el, tag, counts, css);
    if (tag === 'style') {
      const text = el.textContent || '';
      const clean = sanitiseCss(stripPlaceholder(text, counts), css);
      if (clean !== text) el.textContent = clean;
      return;
    }
    if (tag === 'template') {
      const content = (el as HTMLTemplateElement).content;
      if (content) sanitiseNode(content, counts, css);
    }
    sanitiseNode(el, counts, css);
  });
}

function serialise(doc: Document): string {
  return '<!DOCTYPE html>\n' + (doc.documentElement ? doc.documentElement.outerHTML : '<html></html>');
}

function insertCsp(doc: Document): void {
  let head = doc.head || doc.querySelector('head');
  if (!head) {
    head = doc.createElement('head');
    const html = doc.documentElement;
    html.insertBefore(head, html.firstChild);
  }
  const meta = doc.createElement('meta');
  meta.setAttribute('http-equiv', 'Content-Security-Policy');
  meta.setAttribute('content', AUDIT_CSP);
  head.insertBefore(meta, head.firstChild);
}

/** One sanitising pass on a parsed document; adds the CSP and returns the serialised text. */
function pass(doc: Document, counts: Counts): string {
  const css: ICssSanitiseCounts = { imports: 0, urls: 0, expressions: 0 };
  if (doc.documentElement) sanitiseNode(doc.documentElement, counts, css);
  else sanitiseNode(doc, counts, css);
  counts['css-import'] += css.imports;
  counts['css-url'] += css.urls;
  counts['css-expression'] += css.expressions;
  insertCsp(doc);
  return serialise(doc);
}

/**
 * Independent check of a sanitised document text: parse it again and list anything that should not be
 * there. Empty means clean. Exported for tests.
 */
export function findAuditHazards(html: string, parser: IHtmlParser): string[] {
  const problems: string[] = [];
  if (html.split(AUDIT_NONCE_PLACEHOLDER).length !== 2) problems.push('nonce placeholder count');
  const doc = parser.parse(html);
  const head = doc.head;
  const first = head ? head.firstElementChild : null;
  if (
    !first ||
    tagOf(first) !== 'meta' ||
    (first.getAttribute('http-equiv') || '').toLowerCase() !== 'content-security-policy' ||
    first.getAttribute('content') !== AUDIT_CSP
  ) {
    problems.push('CSP meta is not the first element in head');
  }
  const visit = (root: ParentNode): void => {
    toArray(root.querySelectorAll('*')).forEach((el) => {
      const tag = tagOf(el);
      if (Object.prototype.hasOwnProperty.call(REMOVE_ELEMENTS, tag) || tag === 'link') problems.push('element ' + tag);
      if (tag === 'meta' && el.hasAttribute('http-equiv') && el !== first) problems.push('meta http-equiv');
      attributesOf(el).forEach((a) => {
        const n = a.name.toLowerCase();
        const local = n.indexOf(':') >= 0 ? n.slice(n.indexOf(':') + 1) : n;
        if (n.indexOf('on') === 0) problems.push('handler ' + n);
        if (n === 'nonce' || n === 'srcset' || n === 'action' || n === 'formaction' || n === 'srcdoc') problems.push('attribute ' + n);
        if (URL_ATTRIBUTES.indexOf(local) >= 0 && isScriptUrl(a.value)) problems.push('script URL in ' + n);
        if ((local === 'src' || LOADING_ATTRIBUTES.indexOf(n) >= 0) && !isSafeDataUrl(a.value)) problems.push('loading ' + n);
        if (local === 'href' && tag !== 'a' && tag !== 'area' && a.value.trim().charAt(0) !== '#' && !isSafeDataUrl(a.value)) {
          problems.push('href on ' + tag);
        }
        if (n === 'style' && /url\s*\(|@import|expression\s*\(/i.test(a.value.replace(/url\(\s*["']?data:(image|font)\//gi, ''))) {
          problems.push('style attribute');
        }
      });
      if (tag === 'style' && /@import|expression\s*\(/i.test(el.textContent || '')) problems.push('style element');
      if (tag === 'template') visit((el as HTMLTemplateElement).content);
    });
  };
  visit(doc);
  return problems;
}

const MAX_PASSES = 3;

/** Minimal document used when the page markup does not settle after cleaning. */
function blankAuditDocument(parser: IHtmlParser): string {
  const doc = parser.parse('<!DOCTYPE html><html lang="en"><head><title>Audit copy</title></head><body></body></html>');
  insertCsp(doc);
  return serialise(doc);
}

export const sanitiseForAudit: SanitiseForAudit = (html: string, parser: IHtmlParser): { html: string; removed: IReason[] } => {
  const counts = emptyCounts();
  let out = pass(parser.parse(typeof html === 'string' ? html : ''), counts);
  const removed: IReason[] = [];
  let problems = findAuditHazards(out, parser);
  let extraPasses = 0;
  while (problems.length > 0 && extraPasses < MAX_PASSES) {
    extraPasses++;
    // Re-parse, drop our own CSP (it is re-inserted) and clean again; counts from repeat passes are not reported twice.
    const doc = parser.parse(out);
    const first = doc.head ? doc.head.firstElementChild : null;
    if (first && tagOf(first) === 'meta' && first.getAttribute('content') === AUDIT_CSP) first.remove();
    out = pass(doc, emptyCounts());
    problems = findAuditHazards(out, parser);
  }
  REASON_TEXT.forEach(([key, text]) => {
    if (counts[key] > 0) removed.push({ ruleId: 'AUDIT-REMOVED-' + key.toUpperCase(), text: text.replace('{n}', String(counts[key])) });
  });
  if (extraPasses > 0 && problems.length === 0) {
    removed.push({
      ruleId: 'AUDIT-REMOVED-REPARSE',
      text: 'Some markup changed meaning when it was read a second time, so the audit copy was cleaned again.'
    });
  }
  if (problems.length > 0) {
    out = blankAuditDocument(parser);
    removed.push({
      ruleId: 'AUDIT-REMOVED-ALL',
      text: 'The page markup could not be made safe to render, so the rendered audit used a blank copy and its results do not describe this page.'
    });
  }
  return { html: out, removed };
};
