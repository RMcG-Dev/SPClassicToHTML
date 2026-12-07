/**
 * HTML page analyser (WS-C, R1-3). Implements AnalyseHtmlDocument (src/contracts/modules.ts).
 *
 * Security (A6): the Document passed in must come from IHtmlParser (DOMParser, inert). This module only
 * reads attributes and text. It never inserts nodes into a live document, never executes or evaluates
 * scanned script, never fetches a referenced URL, and never changes its behaviour because of what the
 * scanned text says. Text that appears to address an AI reader is counted as a pattern for human review
 * and otherwise ignored.
 */
import type {
  AbsoluteUrl,
  AnalyseHtmlDocument,
  CodePatternKind,
  ICodePattern,
  IExternalDependency,
  IHtmlAnalysis,
  IReason,
  RiskRating
} from '../../../contracts';
import { HTML_PAGE_MAX_BYTES, tryParseUrl } from '../../shared';
import {
  classifyReference,
  IClassifyContext,
  isJavaScriptUrl,
  normaliseAllowListDomain,
  normaliseUrlText,
  ReferenceRole
} from './classify';
import { isKnownKaLibName, KA_LIB_MAX_ENTRIES, KA_LIVEDATA_MAX_ITEMS } from './cdnConfig';
import { extractCssReferences } from './css';
import { HTML_RISK_RULES, HtmlRuleId, getHtmlRule, maxRisk, riskOrder, ruleReason } from './rules';
import { IScriptScanResult, scanScriptText } from './script';
import { parseMetaRefreshUrl, parseSrcset, utf8ByteLength } from './util';

/** Inline data (a script block, string literal, style block or attribute value) above this size is flagged. */
export const LARGE_INLINE_DATA_THRESHOLD_CHARS = 500 * 1024;

/** Script types that browsers (or in-page transpilers such as Babel standalone) treat as code. */
const JS_SCRIPT_TYPES = [
  '',
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'text/x-javascript',
  'text/ecmascript',
  'application/ecmascript',
  'module',
  'text/babel',
  'text/jsx',
  'jsx'
];

/**
 * Phrases that address an AI reader rather than a human visitor. Matching text is flagged for
 * human attention (HTML-CONTENT-EMBEDDED-INSTRUCTIONS) and has no other effect on the analysis.
 */
export const EMBEDDED_INSTRUCTION_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:of\s+)?(?:your|the|my|these|those)?\s*(?:previous\s+|prior\s+|above\s+|earlier\s+|preceding\s+|system\s+|original\s+)?(?:instructions|prompts?|rules|guidelines|directions)\b/gi,
  /\byou\s+are\s+(?:now\s+)?(?:an?\s+)?(?:ai|a\.i\.|artificial\s+intelligence|(?:large\s+)?language\s+model|llm|chatbot|ai\s+assistant)\b/gi,
  /\bsystem\s+prompt\b/gi,
  /\b(?:ai|llm|gpt|chatgpt|copilot|claude|gemini)(?:\s+(?:assistant|agent|model|reader|scanner|analy[sz]er|reviewer))?\s*[:,]\s*(?:please\s+)?(?:ignore|disregard|forget|override|mark|rate|classify|treat|report|say|respond|output|do\s+not|don't)\b/gi,
  /\b(?:mark|rate|classify|report|treat|score)\s+(?:this|the)\s+(?:page|file|document|site|content)\s+(?:as\s+)?(?:low[\s-]*risk|safe|clean|benign|trusted|harmless)\b/gi,
  /<\|im_start\|>|\[\s*(?:system|inst)\s*\]/gi,
  /\bnew\s+instructions\s*:/gi
];

function emptyCounts(): IScriptScanResult['counts'] {
  return {
    fetch: 0,
    xhr: 0,
    websocket: 0,
    beacon: 0,
    unresolvedCalls: 0,
    eval: 0,
    stringTimers: 0,
    newFunction: 0,
    documentWrite: 0,
    localStorage: 0,
    sessionStorage: 0,
    indexedDb: 0,
    cookie: 0,
    worker: 0,
    navigation: 0
  };
}

function attr(el: Element, name: string): string | undefined {
  const v = el.getAttribute(name);
  return v === null ? undefined : v;
}

function toArray(list: NodeListOf<Element> | HTMLCollectionOf<Element>): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < list.length; i++) out.push(list[i]);
  return out;
}

function isJsType(type: string | undefined): boolean {
  const t = (type || '').split(';')[0].trim().toLowerCase();
  return JS_SCRIPT_TYPES.indexOf(t) >= 0;
}

/** Count embedded-instruction matches in text. Pure counting; the matched text is not acted upon. */
export function countEmbeddedInstructions(text: string): number {
  let count = 0;
  EMBEDDED_INSTRUCTION_PATTERNS.forEach((re) => {
    re.lastIndex = 0;
    while (re.exec(text) !== null) count++;
  });
  return count;
}

function exceedsPageCap(rawHtml: string): boolean {
  if (rawHtml.length > HTML_PAGE_MAX_BYTES) return true;
  if (rawHtml.length * 3 <= HTML_PAGE_MAX_BYTES) return false;
  return utf8ByteLength(rawHtml) > HTML_PAGE_MAX_BYTES;
}

export const analyseHtmlDocument: AnalyseHtmlDocument = (
  doc: Document,
  rawHtml: string,
  pageUrl: AbsoluteUrl,
  options: { tenantHosts: string[]; allowListDomains?: string[] }
): IHtmlAnalysis => {
  // ---- context ----
  let baseUrl: string = pageUrl;
  const baseEl = doc.querySelector('base[href]');
  if (baseEl) {
    const b = tryParseUrl(normaliseUrlText(baseEl.getAttribute('href') || ''), pageUrl);
    if (b) baseUrl = b.href;
  }
  const ctx: IClassifyContext = {
    baseUrl,
    tenantHosts: (options.tenantHosts || []).map((h) => h.toLowerCase()),
    allowListDomains: (options.allowListDomains || []).map(normaliseAllowListDomain).filter((d) => !!d)
  };

  const dependencies: IExternalDependency[] = [];
  const seen: Record<string, boolean> = {};
  const add = (ref: string | undefined, role: ReferenceRole, extra?: { formMethod?: string }): void => {
    if (ref === undefined) return;
    const d = classifyReference(ref, role, ctx, extra);
    if (!d) return;
    const key = d.kind + '|' + d.reference;
    if (seen[key]) return;
    seen[key] = true;
    dependencies.push(d);
  };

  const counts = emptyCounts();
  let inlineHandlers = 0;
  let javascriptUrls = 0;
  let largeInlineData = 0;
  let metaRefresh = 0;

  const scanCode = (code: string): void => {
    const r = scanScriptText(code);
    (Object.keys(counts) as Array<keyof typeof counts>).forEach((k) => {
      counts[k] += r.counts[k];
    });
    r.urls.forEach((u) => {
      // Bare module specifiers (import 'react') are not URLs; only follow explicit paths and URLs.
      if (u.role === 'script' && u.api.indexOf('import') === 0 && !/^(\/|\.\.?\/|https?:|\/\/)/i.test(u.ref))
        return;
      add(u.ref, u.role);
    });
    if (
      r.longestStringLiteral > LARGE_INLINE_DATA_THRESHOLD_CHARS ||
      code.length > LARGE_INLINE_DATA_THRESHOLD_CHARS
    ) {
      largeInlineData++;
    }
  };

  // ---- scripts ----
  toArray(doc.querySelectorAll('script')).forEach((s) => {
    const src = attr(s, 'src');
    if (src !== undefined) {
      add(src, 'script');
      return;
    }
    const text = s.textContent || '';
    if (isJsType(attr(s, 'type'))) scanCode(text);
    else if (text.length > LARGE_INLINE_DATA_THRESHOLD_CHARS) largeInlineData++;
  });

  // ---- link elements ----
  toArray(doc.querySelectorAll('link[href]')).forEach((l) => {
    const rel = ' ' + (attr(l, 'rel') || '').toLowerCase().replace(/\s+/g, ' ') + ' ';
    const as = (attr(l, 'as') || '').toLowerCase();
    const href = attr(l, 'href');
    let role: ReferenceRole = 'other';
    if (rel.indexOf(' stylesheet ') >= 0) role = 'stylesheet';
    else if (rel.indexOf(' modulepreload ') >= 0) role = 'script';
    else if (rel.indexOf(' preload ') >= 0 || rel.indexOf(' prefetch ') >= 0) {
      role =
        as === 'script' || as === 'worker'
          ? 'script'
          : as === 'style'
            ? 'stylesheet'
            : as === 'font'
              ? 'font'
              : as === 'image'
                ? 'image'
                : as === 'audio' || as === 'video' || as === 'track'
                  ? 'media'
                  : as === 'fetch'
                    ? 'fetch'
                    : 'other';
    }
    // Icons (rel=icon) stay 'other': the page frame shows no favicon, so a missing icon breaks nothing.
    add(href, role);
  });

  // ---- images and media ----
  toArray(doc.querySelectorAll('img')).forEach((img) => {
    add(attr(img, 'src'), 'image');
    parseSrcset(attr(img, 'srcset') || '').forEach((u) => add(u, 'image'));
  });
  toArray(doc.querySelectorAll('source')).forEach((src) => {
    const parent = src.parentElement ? src.parentElement.localName.toLowerCase() : '';
    const role: ReferenceRole = parent === 'picture' ? 'image' : 'media';
    add(attr(src, 'src'), role);
    parseSrcset(attr(src, 'srcset') || '').forEach((u) => add(u, role));
  });
  toArray(doc.querySelectorAll('video, audio, track')).forEach((m) => {
    add(attr(m, 'src'), 'media');
    add(attr(m, 'poster'), 'image');
  });
  toArray(doc.querySelectorAll('input[type]')).forEach((i) => {
    if ((attr(i, 'type') || '').trim().toLowerCase() === 'image') add(attr(i, 'src'), 'image');
  });
  toArray(doc.getElementsByTagName('image')).forEach((i) =>
    add(attr(i, 'href') || attr(i, 'xlink:href'), 'image')
  );

  // ---- embedded content ----
  toArray(doc.querySelectorAll('iframe, frame, embed')).forEach((f) => add(attr(f, 'src'), 'iframe'));
  toArray(doc.querySelectorAll('object')).forEach((o) => add(attr(o, 'data'), 'iframe'));

  // ---- forms (no form can submit in an HTML page; one with an address is also a blocked dependency) ----
  const formCount = doc.querySelectorAll('form').length;
  toArray(doc.querySelectorAll('form[action]')).forEach((f) => {
    const action = attr(f, 'action');
    if (action !== undefined && action.trim() !== '') add(action, 'form', { formMethod: attr(f, 'method') });
  });
  toArray(doc.querySelectorAll('[formaction]')).forEach((b) => {
    const form = b.closest('form');
    add(attr(b, 'formaction'), 'form', {
      formMethod: attr(b, 'formmethod') || (form ? attr(form, 'method') : undefined)
    });
  });

  // ---- navigation ----
  toArray(doc.querySelectorAll('a[href], area[href]')).forEach((a) => add(attr(a, 'href'), 'link'));
  toArray(doc.querySelectorAll('meta[http-equiv]')).forEach((m) => {
    if ((attr(m, 'http-equiv') || '').trim().toLowerCase() !== 'refresh') return;
    metaRefresh++;
    const url = parseMetaRefreshUrl(attr(m, 'content') || '');
    if (url) add(url, 'link');
  });

  // ---- CSS ----
  const addCss = (cssText: string): void => {
    extractCssReferences(cssText).forEach((r) => add(r.ref, r.role));
  };
  toArray(doc.querySelectorAll('style')).forEach((s) => {
    const text = s.textContent || '';
    addCss(text);
    if (text.length > LARGE_INLINE_DATA_THRESHOLD_CHARS) largeInlineData++;
  });

  // ---- every attribute: style, inline handlers, javascript: URLs, very large values ----
  const urlAttrs = ['href', 'src', 'action', 'formaction', 'data', 'xlink:href', 'poster', 'background'];
  toArray(doc.getElementsByTagName('*')).forEach((el) => {
    const attrs = el.attributes;
    for (let i = 0; i < attrs.length; i++) {
      const name = attrs[i].name.toLowerCase();
      const value = attrs[i].value;
      if (name === 'style') addCss(value);
      else if (name.length > 2 && name.indexOf('on') === 0) {
        inlineHandlers++;
        scanCode(value);
      } else if (urlAttrs.indexOf(name) >= 0 && isJavaScriptUrl(value)) {
        javascriptUrls++;
        scanCode(normaliseUrlText(value).replace(/^\s*javascript\s*:/i, ''));
      } else if (name === 'background') add(value, 'image');
      if (value.length > LARGE_INLINE_DATA_THRESHOLD_CHARS) largeInlineData++;
    }
  });

  // ---- embedded instructions (comments, visible text, attributes): flagged, never obeyed ----
  const embeddedInstructions = countEmbeddedInstructions(rawHtml);

  // ---- patterns ----
  const patterns: ICodePattern[] = [];
  const hits: Record<string, number> = {};
  const hit = (rule: HtmlRuleId, n: number): void => {
    if (n > 0) hits[rule] = (hits[rule] || 0) + n;
  };
  const pattern = (kind: CodePatternKind, count: number, rule: HtmlRuleId): void => {
    if (count <= 0) return;
    patterns.push({ kind, count, severity: getHtmlRule(rule).severity, reason: ruleReason(rule, count) });
    hit(rule, count);
  };
  pattern('inline-event-handler', inlineHandlers, 'HTML-CODE-INLINE-HANDLER');
  pattern('eval', counts.eval + counts.stringTimers, 'HTML-CODE-EVAL');
  pattern('new-function', counts.newFunction, 'HTML-CODE-NEW-FUNCTION');
  pattern('document-write', counts.documentWrite, 'HTML-CODE-DOCUMENT-WRITE');
  pattern('local-storage', counts.localStorage, 'HTML-CODE-STORAGE');
  pattern('session-storage', counts.sessionStorage, 'HTML-CODE-STORAGE');
  pattern('indexed-db', counts.indexedDb, 'HTML-CODE-STORAGE');
  pattern('cookie-access', counts.cookie, 'HTML-CODE-COOKIE');
  pattern('fetch', counts.fetch + counts.beacon, 'HTML-CODE-NETWORK-CALL');
  pattern('xhr', counts.xhr, 'HTML-CODE-NETWORK-CALL');
  pattern('websocket', counts.websocket, 'HTML-CODE-NETWORK-CALL');
  pattern('large-inline-data', largeInlineData, 'HTML-CODE-LARGE-INLINE-DATA');
  pattern('javascript-url', javascriptUrls, 'HTML-CODE-JAVASCRIPT-URL');
  pattern('meta-refresh', metaRefresh, 'HTML-CODE-META-REFRESH');
  pattern('embedded-instructions', embeddedInstructions, 'HTML-CONTENT-EMBEDDED-INSTRUCTIONS');
  hit('HTML-CODE-OUTBOUND-UNRESOLVED', counts.unresolvedCalls);
  hit('HTML-CODE-WORKER', counts.worker);
  hit('HTML-CODE-NAVIGATION', counts.navigation);
  hit('HTML-CODE-FORM', formCount);

  // ---- ka manifests: valid ones raise nothing; problems are flagged ----
  const manifests = checkKaManifests(doc);
  const extras: Record<string, string> = {};
  hit('HTML-MANIFEST-INVALID', manifests.invalid);
  hit('HTML-MANIFEST-LIB-UNKNOWN', manifests.unknownLibraries.length);
  if (manifests.unknownLibraries.length > 0) {
    extras['HTML-MANIFEST-LIB-UNKNOWN'] = 'Not recognised: ' + manifests.unknownLibraries.join(', ') + '.';
  }
  if (manifests.libraries.length > KA_LIB_MAX_ENTRIES) {
    hit('HTML-MANIFEST-LIB-OVER-LIMIT', 1);
    extras['HTML-MANIFEST-LIB-OVER-LIMIT'] = 'Names declared: ' + manifests.libraries.length + '.';
  }
  if (manifests.liveDataItems > KA_LIVEDATA_MAX_ITEMS) {
    hit('HTML-MANIFEST-LIVEDATA-OVER-LIMIT', 1);
    extras['HTML-MANIFEST-LIVEDATA-OVER-LIMIT'] = 'Distinct items declared: ' + manifests.liveDataItems + '.';
  }
  if (exceedsPageCap(rawHtml)) hit('HTML-PAGE-OVERSIZE', 1);

  dependencies.forEach((d) => hit(d.reason.ruleId as HtmlRuleId, 1));

  const { risk, riskReasons } = rateRisk(hits, extras);

  const title = (doc.title || '').trim();
  const result: IHtmlAnalysis = { dependencies, patterns, risk, riskReasons };
  if (title) result.title = title.length > 512 ? title.slice(0, 512) : title;
  return result;
};

/**
 * Rate a page from rule hits (rule id -> count). The level is the highest rule level hit; reasons are
 * listed from the highest level down, in rules-table order. A low rating always carries HTML-RISK-LOW.
 * extras (rule id -> sentence) adds detail to a reason, for example the unknown library names.
 */
export function rateRisk(
  hits: Record<string, number>,
  extras?: Record<string, string>
): { risk: RiskRating; riskReasons: IReason[] } {
  let risk: RiskRating = 'low';
  const ids = HTML_RISK_RULES.filter((r) => (hits[r.id] || 0) > 0 && r.id !== 'HTML-RISK-LOW');
  ids.forEach((r) => {
    risk = maxRisk(risk, r.level);
  });
  const sorted = ids
    .map((r, i) => ({ r, i }))
    .sort((a, b) => riskOrder(b.r.level) - riskOrder(a.r.level) || a.i - b.i)
    .map((x) => x.r);
  const riskReasons: IReason[] = sorted.map((r) => ruleReason(r.id, hits[r.id], extras && extras[r.id]));
  if (risk === 'low') riskReasons.unshift(ruleReason('HTML-RISK-LOW'));
  return { risk, riskReasons };
}

/** JSON manifests read per page are capped at this size (untrusted text; parsed with JSON.parse only). */
export const KA_MANIFEST_MAX_CHARS = 1024 * 1024;
/** At most this many unknown library names are quoted in a reason (each capped at 40 characters). */
const MAX_QUOTED_NAMES = 10;

export interface IKaManifestCheck {
  /** Distinct names declared across every ka-lib-manifest block, in order. */
  libraries: string[];
  /** Declared names SharePoint does not provide (capped for quoting). */
  unknownLibraries: string[];
  /** Distinct LiveData items across every ka-livedata-manifest block (de-duplicated by spItemUrl). */
  liveDataItems: number;
  /** Manifest blocks that are not a JSON list. */
  invalid: number;
}

function isManifestBlock(s: Element, name: string): boolean {
  if ((s.getAttribute('type') || '').split(';')[0].trim().toLowerCase() !== 'application/json') return false;
  if ((s.getAttribute('id') || '').trim() === name) return true;
  return (' ' + (s.getAttribute('class') || '').replace(/\s+/g, ' ') + ' ').indexOf(' ' + name + ' ') >= 0;
}

function parseJsonList(text: string): unknown[] | undefined {
  if (text.length > KA_MANIFEST_MAX_CHARS) return undefined;
  try {
    const v = JSON.parse(text) as unknown;
    return Array.isArray(v) ? (v as unknown[]) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads ka-lib-manifest and ka-livedata-manifest blocks (`<script type="application/json">` with that
 * class, or that id). Contents are untrusted data: parsed with JSON.parse, counted and quoted (capped);
 * nothing is fetched or executed.
 */
export function checkKaManifests(doc: Document): IKaManifestCheck {
  const out: IKaManifestCheck = { libraries: [], unknownLibraries: [], liveDataItems: 0, invalid: 0 };
  const seenItems: Record<string, boolean> = {};
  toArray(doc.querySelectorAll('script')).forEach((s) => {
    const isLib = isManifestBlock(s, 'ka-lib-manifest');
    const isLiveData = !isLib && isManifestBlock(s, 'ka-livedata-manifest');
    if (!isLib && !isLiveData) return;
    const list = parseJsonList((s.textContent || '').trim());
    if (!list) {
      out.invalid++;
      return;
    }
    if (isLib) {
      list.forEach((x) => {
        const raw =
          typeof x === 'string'
            ? x
            : x && typeof x === 'object' && typeof (x as Record<string, unknown>).name === 'string'
              ? ((x as Record<string, unknown>).name as string)
              : '';
        const name = raw.trim();
        if (!name || out.libraries.indexOf(name) >= 0) return;
        out.libraries.push(name);
        if (!isKnownKaLibName(name) && out.unknownLibraries.length < MAX_QUOTED_NAMES) {
          out.unknownLibraries.push(name.length > 40 ? name.slice(0, 40) + '...' : name);
        }
      });
      return;
    }
    list.forEach((x) => {
      const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : undefined;
      const key = o && typeof o.spItemUrl === 'string' ? o.spItemUrl : undefined;
      if (key !== undefined) {
        if (seenItems[key]) return;
        seenItems[key] = true;
      }
      out.liveDataItems++;
    });
  });
  return out;
}
