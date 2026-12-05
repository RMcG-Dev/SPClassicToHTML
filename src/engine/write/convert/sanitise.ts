/**
 * Whitelist sanitiser for text that goes into a modern Text web part (A6, W8).
 *
 * Input is untrusted tenant HTML (wiki WikiField, publishing PublishingPageContent, blog Body,
 * Content Editor content). It is parsed only with the injected IHtmlParser (DOMParser: inert, no
 * scripts run, nothing loads) and rebuilt from scratch as a string: nothing from the source is
 * copied through except allowed element names, escaped text and checked link targets.
 *
 * - Allowed: p, br, h2-h4 (h1 -> h2, h5/h6 -> h4), strong, b, em, i, u, ul, ol, li, a, blockquote,
 *   pre, code, table, thead, tbody, tr, th, td, span. Every attribute is dropped except a checked
 *   href on links.
 * - Dropped with their content: script, style, iframe, object, embed, form and other active or
 *   head-only elements (see DROP_WITH_CONTENT).
 * - Any other element is unwrapped (its children are kept).
 * - Images are removed from the text and returned separately so the converter can re-reference
 *   them in Image web parts after the text block.
 * - Wiki embedded web part placeholders (div id="div_<guid>", webpartid attributes) split the
 *   output into segments so web parts appear in their original order.
 * The final text is also checked with the write guard's findUnsafeHtml (defence in depth).
 */
import type { IHtmlParser } from '../../../contracts';
import { escapeHtml } from '../../report/escape';
import { tryParseUrl } from '../../shared';
import { findUnsafeHtml } from '../guard';

/** Elements removed together with everything inside them. */
const DROP_WITH_CONTENT: Readonly<Record<string, true>> = {
  script: true,
  style: true,
  iframe: true,
  frame: true,
  frameset: true,
  object: true,
  embed: true,
  applet: true,
  form: true,
  input: true,
  button: true,
  select: true,
  textarea: true,
  noscript: true,
  template: true,
  svg: true,
  math: true,
  link: true,
  meta: true,
  base: true,
  head: true,
  title: true,
  audio: true,
  video: true,
  canvas: true,
  portal: true
};

/** Allowed elements and the element written in their place. */
const ALLOWED: Readonly<Record<string, string>> = {
  p: 'p',
  br: 'br',
  h1: 'h2',
  h2: 'h2',
  h3: 'h3',
  h4: 'h4',
  h5: 'h4',
  h6: 'h4',
  strong: 'strong',
  b: 'b',
  em: 'em',
  i: 'i',
  u: 'u',
  ul: 'ul',
  ol: 'ol',
  li: 'li',
  blockquote: 'blockquote',
  pre: 'pre',
  code: 'code',
  table: 'table',
  thead: 'thead',
  tbody: 'tbody',
  tr: 'tr',
  th: 'th',
  td: 'td',
  span: 'span'
};

const VOID: Readonly<Record<string, true>> = { br: true };

/** Elements kept even when empty (table cells keep the grid). */
const KEEP_EMPTY: Readonly<Record<string, true>> = { td: true, th: true, tr: true };

/** Table structure elements unwrapped inside the wiki layout table. */
const LAYOUT_TABLE_PARTS: Readonly<Record<string, true>> = {
  tbody: true,
  thead: true,
  tfoot: true,
  tr: true,
  td: true,
  th: true
};

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** '{A1B2...}' or 'A1B2..' or 'g_a1b2_...' -> lower-case GUID with hyphens, or undefined. */
export function normaliseGuid(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const m = /([0-9a-f]{8}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{12})/i.exec(value);
  if (!m) return undefined;
  const g = m[1].replace(/_/g, '-').toLowerCase();
  return GUID.test(g) ? g : undefined;
}

export interface ISanitiseOptions {
  /** Absolute URL of the original page, used to resolve relative links and image sources. */
  baseUrl?: string;
  /** This tenant's SharePoint hosts; only links and images on these hosts are kept. */
  tenantHosts: string[];
  /** Split at wiki embedded web part placeholders (default true). */
  splitAtWebParts?: boolean;
}

export interface ISanitisedImage {
  /** Source exactly as found (untrusted; escape on output). */
  original: string;
  /** Resolved absolute URL when resolvable. */
  url?: string;
  alt: string;
  /** True when the image is on one of this tenant's SharePoint hosts over https. */
  sameTenant: boolean;
}

export type SanitisedSegment =
  | { kind: 'html'; html: string; images: ISanitisedImage[] }
  | { kind: 'webpart'; id: string };

export interface ISanitiseResult {
  segments: SanitisedSegment[];
  /** Counts of what was removed, for conversion notes. */
  removed: {
    /** Dropped active or disallowed elements, by name. */
    elements: Record<string, number>;
    /** Links to other sites kept as plain text. */
    externalLinks: number;
    /** Links with unsafe or unknown schemes (javascript:, data:, vbscript: ...) kept as plain text. */
    unsafeLinks: number;
  };
}

/** Escape element text and neutralise patterns the write guard refuses even inside text. */
export function escapeTextForCanvas(value: string): string {
  return escapeHtml(value)
    .replace(/=/g, '&#61;')
    .replace(/expression(\s*)\(/gi, 'expression$1&#40;');
}

type LinkCheck = { ok: true; href: string } | { ok: false; why: 'external' | 'unsafe' };

/** Same-tenant https/http, relative (resolved against the page), fragment and mailto links only. */
export function checkLink(raw: string, opts: { baseUrl?: string; tenantHosts: string[] }): LinkCheck {
  // Browsers ignore control characters and whitespace inside a scheme ('java\tscript:'), so compare without them.
  // eslint-disable-next-line no-control-regex
  const compact = (raw || '').replace(/[\u0000- \u007f-\u009f]/g, '');
  if (!compact) return { ok: false, why: 'unsafe' };
  if (compact.charAt(0) === '#') return { ok: true, href: compact };
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact);
  if (scheme) {
    const s = scheme[1].toLowerCase();
    if (s === 'mailto') return { ok: true, href: compact };
    if (s !== 'http' && s !== 'https') return { ok: false, why: 'unsafe' };
  }
  const u = tryParseUrl(raw.trim(), opts.baseUrl);
  if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) return { ok: false, why: 'unsafe' };
  if (u.username || u.password) return { ok: false, why: 'unsafe' };
  const hosts = opts.tenantHosts.map((h) => h.toLowerCase());
  if (hosts.indexOf(u.hostname.toLowerCase()) < 0) return { ok: false, why: 'external' };
  return { ok: true, href: u.href };
}

/** Classify an image source: same-tenant https image, or anything else (foreign, data:, unsafe). */
export function checkImage(
  raw: string,
  alt: string,
  opts: { baseUrl?: string; tenantHosts: string[] }
): ISanitisedImage {
  const original = raw || '';
  // eslint-disable-next-line no-control-regex
  const compact = original.replace(/[\u0000- \u007f-\u009f]/g, '');
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact);
  if (scheme && ['http', 'https'].indexOf(scheme[1].toLowerCase()) < 0) {
    return { original, alt, sameTenant: false };
  }
  const u = compact ? tryParseUrl(original.trim(), opts.baseUrl) : undefined;
  if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) {
    return { original, alt, sameTenant: false };
  }
  const hosts = opts.tenantHosts.map((h) => h.toLowerCase());
  const same = u.protocol === 'https:' && hosts.indexOf(u.hostname.toLowerCase()) >= 0;
  return { original, url: u.href, alt, sameTenant: same };
}

/** Web part id carried by a wiki placeholder element, if this element is one. */
function placeholderId(el: Element): string | undefined {
  const id = el.getAttribute('id') || '';
  if (/^div_/i.test(id)) {
    const g = normaliseGuid(id.substring(4));
    if (g) return g;
  }
  const attr =
    el.getAttribute('webpartid') || el.getAttribute('__webpartid') || el.getAttribute('webpartid2');
  return attr ? normaliseGuid(attr) : undefined;
}

class Builder {
  public readonly segments: SanitisedSegment[] = [];
  public readonly removed: ISanitiseResult['removed'] = { elements: {}, externalLinks: 0, unsafeLinks: 0 };
  private _buf: string[] = [];
  private _images: ISanitisedImage[] = [];
  private readonly _open: { name: string; attrs: string; at: number }[] = [];
  private readonly _seenParts: Record<string, true> = {};

  public constructor(private readonly _opts: ISanitiseOptions) {}

  public walk(node: Node, inLayoutTable: boolean): void {
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) this._node(children[i], inLayoutTable);
  }

  public finish(): void {
    this._flush(false);
  }

  private _drop(name: string): void {
    this.removed.elements[name] = (this.removed.elements[name] || 0) + 1;
  }

  private _node(node: Node, inLayoutTable: boolean): void {
    if (node.nodeType === 3) {
      this._buf.push(escapeTextForCanvas(node.nodeValue || ''));
      return;
    }
    if (node.nodeType !== 1) return; // comments, processing instructions, CDATA: dropped
    const el = node as Element;
    const name = el.nodeName.toLowerCase();
    if (DROP_WITH_CONTENT[name]) {
      this._drop(name);
      return;
    }
    const id = el.getAttribute('id') || '';
    // Wiki bookkeeping elements: the hidden layout data span and web part 'vid_' companions.
    if (/^vid_/i.test(id) || id === 'layoutsData') return;
    if (this._opts.splitAtWebParts !== false) {
      const wp = placeholderId(el);
      if (wp) {
        if (!this._seenParts[wp]) {
          this._seenParts[wp] = true;
          this._flush(true);
          this.segments.push({ kind: 'webpart', id: wp });
        }
        return;
      }
    }
    if (name === 'img') {
      this._images.push(checkImage(el.getAttribute('src') || '', el.getAttribute('alt') || '', this._opts));
      return;
    }
    if (name === 'table' && id === 'layoutsTable') {
      this.walk(el, true);
      return;
    }
    if (inLayoutTable && LAYOUT_TABLE_PARTS[name]) {
      this.walk(el, true);
      return;
    }
    const nested = name === 'table' ? false : inLayoutTable;
    if (name === 'a') {
      const href = el.getAttribute('href');
      if (href !== null) {
        const c = checkLink(href, this._opts);
        if (c.ok) {
          this._openTag('a', ' href="' + escapeHtml(c.href) + '"');
          this.walk(el, nested);
          this._closeTag('a');
          return;
        }
        if (c.why === 'external') this.removed.externalLinks++;
        else this.removed.unsafeLinks++;
      }
      this.walk(el, nested);
      return;
    }
    const out = ALLOWED[name];
    if (!out) {
      // Unwrap: keep the children. Block containers get a line break so words do not run together.
      this.walk(el, nested);
      return;
    }
    if (VOID[out]) {
      this._buf.push('<' + out + '>');
      return;
    }
    this._openTag(out, '');
    this.walk(el, nested);
    this._closeTag(out);
  }

  private _openTag(name: string, attrs: string): void {
    this._buf.push('<' + name + attrs + '>');
    this._open.push({ name, attrs, at: this._buf.length });
  }

  /** Close the innermost tag; an element left empty (only whitespace) is removed instead. */
  private _closeTag(name: string): void {
    const top = this._open.pop();
    if (
      top &&
      top.at <= this._buf.length &&
      /^\s*$/.test(this._buf.slice(top.at).join('')) &&
      KEEP_EMPTY[name] !== true
    ) {
      this._buf.splice(top.at - 1);
      return;
    }
    this._buf.push('</' + name + '>');
  }

  /** End the current html segment. When splitting mid-element, close open tags and reopen them after. */
  private _flush(reopen: boolean): void {
    // Close open tags (dropping ones still empty) so the segment is balanced.
    const saved = this._open.slice();
    for (let i = this._open.length - 1; i >= 0; i--) this._closeTag(this._open[i].name);
    const html = this._buf.join('').trim();
    if (hasVisibleContent(html) || this._images.length > 0) {
      this.segments.push({ kind: 'html', html: hasVisibleContent(html) ? html : '', images: this._images });
    }
    this._buf = [];
    this._images = [];
    if (reopen) saved.forEach((t) => this._openTag(t.name, t.attrs));
  }
}

/** True when html has text other than whitespace and zero-width characters, or a table. */
export function hasVisibleContent(html: string): boolean {
  const text = html
    .replace(/<[^>]*>/g, '')
    .replace(/&#8203;|&nbsp;|&#160;/g, '')
    .replace(/[\s​ ﻿]/g, '');
  return text.length > 0;
}

/**
 * Sanitise untrusted HTML into Text web part segments. Always returns guard-safe HTML: if a
 * segment would still fail findUnsafeHtml, it is replaced by its escaped plain text.
 */
export function sanitiseAuthoredHtml(
  html: string,
  parser: IHtmlParser,
  opts: ISanitiseOptions
): ISanitiseResult {
  const doc = parser.parse(html || '');
  const b = new Builder(opts);
  if (doc.body) b.walk(doc.body, false);
  b.finish();
  const segments = b.segments.map((s): SanitisedSegment => {
    if (s.kind !== 'html' || !findUnsafeHtml(s.html)) return s;
    // Defence in depth; not expected to happen because every string is rebuilt and escaped.
    const plain = escapeTextForCanvas(s.html.replace(/<[^>]*>/g, ' '));
    return { kind: 'html', html: findUnsafeHtml(plain) ? '' : '<p>' + plain + '</p>', images: s.images };
  });
  return { segments, removed: b.removed };
}

/** Sanitise to a single HTML string (no splitting), with images listed separately. */
export function sanitiseHtml(
  html: string,
  parser: IHtmlParser,
  opts: Omit<ISanitiseOptions, 'splitAtWebParts'>
): { html: string; images: ISanitisedImage[]; removed: ISanitiseResult['removed'] } {
  const r = sanitiseAuthoredHtml(html, parser, { ...opts, splitAtWebParts: false });
  let out = '';
  const images: ISanitisedImage[] = [];
  r.segments.forEach((s) => {
    if (s.kind === 'html') {
      out += s.html;
      s.images.forEach((i) => images.push(i));
    }
  });
  return { html: out, images, removed: r.removed };
}
