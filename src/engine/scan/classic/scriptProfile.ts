/**
 * Static script profiling (WS-B). Never executes anything: script text is parsed inertly
 * (IHtmlParser / DOMParser) and inspected with regular expressions. All input is untrusted;
 * nothing found in it is ever followed as an instruction.
 */
import type { DependencyKind, IExternalDependency, IHtmlParser, IReason, IScriptProfile, ScriptProfileKind } from '../../../contracts';
import { stableHash } from '../../../contracts';
import {
  EMBEDDED_INSTRUCTION_PATTERN,
  MICROSOFT_SCRIPT_HOST_PATTERN,
  PUBLIC_CDN_HOSTS,
  STANDARD_SCRIPT_SRC_PATTERNS,
  THIRD_PARTY_LIBRARY_PATTERNS,
  THIRD_PARTY_USAGE_PATTERNS
} from './constants';
import { classifyDataFile, classifySharePointEndpoint, IEndpointClassification } from './dataSources';
import { resolveRef } from './origin';

export type ScriptTextMode = 'html' | 'js';

/** A file linked from a script (script src or Content Editor link), already read (or not) by the scanner. */
export interface ILinkedText {
  url: string;
  mode: ScriptTextMode;
  text?: string;
  /** Plain-language reason the file could not be read. */
  error?: string;
  truncated?: boolean;
  /** F1: the file was not read because it is larger than the content read limit. */
  notReadForSize?: boolean;
}

export interface IScriptSource {
  /** Text as found: markup (Script Editor / Content Editor content) or plain JavaScript. */
  text: string;
  mode: ScriptTextMode;
  linked?: ILinkedText[];
}

export interface IProfileOptions {
  /** Absolute URL of the page (base for relative references). */
  pageUrl: string;
  tenantHosts: string[];
  parser: IHtmlParser;
}

export interface IScriptAnalysis {
  profile: IScriptProfile;
  dependencies: IExternalDependency[];
  scriptLength: number;
  scriptHash: string;
  notes: IReason[];
}

/** Profile precedence (most demanding first). 'unknown' outranks only the two "safe" claims it undermines. */
export const PROFILE_PRECEDENCE: ReadonlyArray<string> = [
  'external-service',
  'third-party-library',
  'sharepoint-data:broader',
  'unknown',
  'sharepoint-data:lists-only',
  'static-presentational'
];

const EXECUTABLE_SCRIPT_TYPES = ['', 'text/javascript', 'application/javascript', 'module', 'text/ecmascript', 'application/ecmascript', 'text/babel', 'text/jsx', 'application/x-javascript'];
const TRIVIAL_JS_URL = /^javascript:\s*(void\s*\(?\s*0\s*\)?\s*;?|;?|return\s+false\s*;?)\s*$/i;

interface IExtracted {
  jsBodies: string[];
  scriptSrcs: string[];
  stylesheets: string[];
  iframes: string[];
  links: string[];
  formActions: string[];
  handlerCount: number;
  jsUrlCount: number;
  markupTextLength: number;
  elementCount: number;
}

function emptyExtract(): IExtracted {
  return { jsBodies: [], scriptSrcs: [], stylesheets: [], iframes: [], links: [], formActions: [], handlerCount: 0, jsUrlCount: 0, markupTextLength: 0, elementCount: 0 };
}

/** Parse markup inertly and pull out the script-relevant parts. */
export function extractScriptParts(text: string, mode: ScriptTextMode, parser: IHtmlParser): IExtracted {
  const out = emptyExtract();
  if (mode === 'js') {
    if (text.trim()) out.jsBodies.push(text);
    return out;
  }
  const doc = parser.parse(text);
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const tag = el.tagName.toLowerCase();
    if (tag === 'html' || tag === 'head' || tag === 'body') continue;
    out.elementCount++;
    for (let a = 0; a < el.attributes.length; a++) {
      const attr = el.attributes[a];
      if (/^on[a-z]+$/i.test(attr.name) && attr.value.trim()) {
        out.handlerCount++;
        out.jsBodies.push(attr.value);
      }
    }
    if (tag === 'script') {
      const type = (el.getAttribute('type') || '').trim().toLowerCase();
      const src = el.getAttribute('src');
      if (src && src.trim()) out.scriptSrcs.push(src.trim());
      else if (EXECUTABLE_SCRIPT_TYPES.indexOf(type) >= 0 && (el.textContent || '').trim()) out.jsBodies.push(el.textContent || '');
    } else if (tag === 'link') {
      const rel = (el.getAttribute('rel') || '').toLowerCase();
      const href = el.getAttribute('href');
      if (href && rel.indexOf('stylesheet') >= 0) out.stylesheets.push(href.trim());
    } else if (tag === 'iframe') {
      const src = el.getAttribute('src');
      if (src && src.trim()) out.iframes.push(src.trim());
    } else if (tag === 'a') {
      const href = (el.getAttribute('href') || '').trim();
      if (/^javascript:/i.test(href)) {
        if (!TRIVIAL_JS_URL.test(href)) {
          out.jsUrlCount++;
          out.jsBodies.push(href.replace(/^javascript:/i, ''));
        }
      } else if (href) out.links.push(href);
    } else if (tag === 'form') {
      const action = el.getAttribute('action');
      if (action && action.trim()) out.formActions.push(action.trim());
    }
  }
  const body = doc.body;
  if (body) {
    const clone = body.cloneNode(true) as HTMLElement;
    const drop = clone.querySelectorAll('script,style');
    for (let i = 0; i < drop.length; i++) {
      const n = drop[i];
      if (n.parentNode) n.parentNode.removeChild(n);
    }
    out.markupTextLength = (clone.textContent || '').replace(/\s+/g, ' ').trim().length;
  }
  return out;
}

/** Remove JavaScript comments without touching '//' inside URLs (best effort). */
function stripComments(js: string): string {
  return js.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"\\/])\/\/[^\n]*/g, '$1');
}

/** String literals in JavaScript text (single, double and template quotes). */
function stringLiterals(js: string): string[] {
  const out: string[] = [];
  const re = /(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(js)) !== null) {
    if (m[2]) out.push(m[2].replace(/\\(.)/g, '$1'));
  }
  return out;
}

function looksLikeUrl(s: string): boolean {
  if (/\s/.test(s.trim())) return false;
  return /^(https?:|wss?:)?\/\/[^/]/i.test(s) || /^\/[^/*]/.test(s) || /_api\/|_vti_bin\//i.test(s) || /\.(js|css|xlsx|xlsm|xls|csv|json)(\?|$)/i.test(s);
}

export function libraryForUrl(url: string): string | undefined {
  for (let i = 0; i < THIRD_PARTY_LIBRARY_PATTERNS.length; i++) {
    if (THIRD_PARTY_LIBRARY_PATTERNS[i].re.test(url)) return THIRD_PARTY_LIBRARY_PATTERNS[i].id;
  }
  return undefined;
}

export function isStandardScriptSrc(src: string): boolean {
  return STANDARD_SCRIPT_SRC_PATTERNS.some((re) => re.test(src));
}

function isPublicCdn(host: string | undefined): boolean {
  return !!host && PUBLIC_CDN_HOSTS.indexOf(host) >= 0;
}

/** Heuristic obfuscation / heavy minification check. */
function obfuscationSignals(js: string): string[] {
  const s: string[] = [];
  if (/eval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,/.test(js)) s.push('is packed with a JavaScript packer');
  if (/\beval\s*\(/.test(js)) s.push('uses eval to run generated code');
  if (/\bnew\s+Function\s*\(/.test(js)) s.push('builds code at run time (new Function)');
  if (/\batob\s*\(|\bunescape\s*\(/.test(js)) s.push('decodes encoded text at run time');
  if ((js.match(/\\x[0-9a-f]{2}/gi) || []).length > 20) s.push('contains many hexadecimal escapes');
  if (/String\.fromCharCode\s*\((\s*\d+\s*,){10,}/.test(js)) s.push('builds strings from character codes');
  const lines = js.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 2000) {
      const ws = (line.match(/\s/g) || []).length;
      if (ws / line.length < 0.05) {
        s.push('is minified beyond analysis (very long lines)');
        break;
      }
    }
  }
  return s;
}

/** Same-tenant script srcs worth reading (not SharePoint's own, not a recognised library). Used by the scanner to pre-read links. */
export function findReadableScriptSources(text: string, mode: ScriptTextMode, options: IProfileOptions): string[] {
  const parts = extractScriptParts(text, mode, options.parser);
  const out: string[] = [];
  parts.scriptSrcs.forEach((src) => {
    const r = resolveRef(src, options.pageUrl, options.tenantHosts);
    if (r.sameTenant && r.resolvedUrl && !isStandardScriptSrc(r.resolvedUrl) && !libraryForUrl(r.resolvedUrl) && out.indexOf(r.resolvedUrl) < 0) {
      out.push(r.resolvedUrl);
    }
  });
  return out;
}

function reason(ruleId: string, text: string): IReason {
  return { ruleId, text };
}

/** Normalise script text for hashing: collapse whitespace. */
export function normaliseForHash(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Build the IScriptProfile for one script customisation. Pure and deterministic.
 * Precedence: external-service > third-party-library > sharepoint-data (broader-rest / csom)
 *   > unknown > sharepoint-data (lists-only) > static-presentational. All signals are kept.
 */
export function profileScript(source: IScriptSource, options: IProfileOptions): IScriptAnalysis {
  const signals: IReason[] = [];
  const notes: IReason[] = [];
  const deps: IExternalDependency[] = [];
  const depKeys: { [k: string]: boolean } = {};
  const libraries: string[] = [];
  const externalHosts: string[] = [];
  const addLib = (id: string): void => {
    if (libraries.indexOf(id) < 0) libraries.push(id);
  };
  const addHost = (h: string | undefined): void => {
    if (h && externalHosts.indexOf(h) < 0) externalHosts.push(h);
  };
  const addDep = (d: IExternalDependency): void => {
    const key = d.kind + '|' + (d.resolvedUrl || d.reference);
    if (depKeys[key]) return;
    depKeys[key] = true;
    deps.push(d);
  };

  // Gather parts from the main text and every linked file that was read.
  const parts = extractScriptParts(source.text, source.mode, options.parser);
  let unreadableLinks = 0;
  let truncatedLinks = 0;
  let inspectedLength = source.text.length;
  (source.linked || []).forEach((l) => {
    if (l.text === undefined) {
      unreadableLinks++;
      notes.push(reason('SCR-LINK-UNREAD', 'A linked file could not be read (' + (l.error || 'not read') + '), so its behaviour is unknown.'));
      return;
    }
    if (l.truncated) truncatedLinks++;
    inspectedLength += l.text.length;
    const p = extractScriptParts(l.text, l.mode, options.parser);
    parts.jsBodies = parts.jsBodies.concat(p.jsBodies);
    parts.scriptSrcs = parts.scriptSrcs.concat(p.scriptSrcs);
    parts.stylesheets = parts.stylesheets.concat(p.stylesheets);
    parts.iframes = parts.iframes.concat(p.iframes);
    parts.links = parts.links.concat(p.links);
    parts.formActions = parts.formActions.concat(p.formActions);
    parts.handlerCount += p.handlerCount;
    parts.jsUrlCount += p.jsUrlCount;
    parts.markupTextLength += p.markupTextLength;
    parts.elementCount += p.elementCount;
  });
  if (truncatedLinks > 0) notes.push(reason('SCR-LINK-TRUNCATED', 'A linked file was larger than the content read limit; only the first part was analysed.'));

  const rawJs = parts.jsBodies.join('\n;\n');
  const js = stripComments(rawJs);

  let hasExternalCall = false;
  let hasThirdParty = false;
  let hasBroader = false;
  let hasCsom = false;
  let hasListsData = false;
  let unknownReasons: string[] = [];

  // 1. Script sources.
  parts.scriptSrcs.forEach((src) => {
    const r = resolveRef(src, options.pageUrl, options.tenantHosts);
    const target = r.resolvedUrl || src;
    const lib = libraryForUrl(target);
    if (r.sameTenant) {
      if (isStandardScriptSrc(target)) return;
      addDep({ kind: 'script', reference: src, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'same-tenant', sandboxIncompatible: false, needsAllowList: false, library: lib, reason: reason('SCR-DEP-SCRIPT-TENANT', 'Loads a script file stored in this tenant.') });
      if (lib) {
        hasThirdParty = true;
        addLib(lib);
        signals.push(reason('SCR-LIB-TENANT', 'Loads the third-party library ' + lib + ' from a copy stored in the tenant.'));
      }
      return;
    }
    if (!r.external) {
      unknownReasons.push('has a script source that could not be resolved');
      return;
    }
    addHost(r.host);
    const jsonp = /[?&](callback|jsonp|cb)=/i.test(target);
    if (jsonp) {
      hasExternalCall = true;
      signals.push(reason('SCR-EXT-JSONP', 'Requests data from ' + r.host + ' using JSONP (a script call to an outside service).'));
    }
    const microsoftHost = MICROSOFT_SCRIPT_HOST_PATTERN.test(r.host || '');
    if (lib || isPublicCdn(r.host) || !microsoftHost) {
      hasThirdParty = true;
      if (lib) addLib(lib);
      signals.push(reason('SCR-LIB-EXTERNAL', 'Loads ' + (lib ? 'the third-party library ' + lib : 'a script') + ' from ' + r.host + (isPublicCdn(r.host) ? ' (a public CDN)' : '') + '.'));
    } else {
      signals.push(reason('SCR-LIB-MICROSOFT', 'Loads a Microsoft-hosted script from ' + r.host + '.'));
    }
    addDep({ kind: 'script', reference: src, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'blocked-other', sandboxIncompatible: true, needsAllowList: false, library: lib, reason: reason('SCR-DEP-SCRIPT-EXTERNAL', 'Script loaded from outside the tenant; HTML pages only allow a few Microsoft-hosted libraries.') });
  });

  // 2. Stylesheets, iframes, links, forms in the markup.
  parts.stylesheets.forEach((href) => {
    const r = resolveRef(href, options.pageUrl, options.tenantHosts);
    if (r.external) {
      addHost(r.host);
      const lib = libraryForUrl(r.resolvedUrl || href);
      if (lib) addLib(lib);
      addDep({ kind: 'stylesheet', reference: href, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'blocked-other', sandboxIncompatible: true, needsAllowList: false, library: lib, reason: reason('SCR-DEP-CSS-EXTERNAL', 'Stylesheet loaded from outside the tenant.') });
    }
  });
  parts.iframes.forEach((src) => {
    const r = resolveRef(src, options.pageUrl, options.tenantHosts);
    if (r.external) {
      addHost(r.host);
      signals.push(reason('SCR-IFRAME-EXTERNAL', 'Embeds content from ' + r.host + ' in a frame.'));
      addDep({ kind: 'iframe', reference: src, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'allow-list-required', sandboxIncompatible: false, needsAllowList: true, reason: reason('SCR-DEP-IFRAME', 'Embedded frame from another domain needs an HTML Field Security allow-list entry.') });
    } else if (r.sameTenant) {
      addDep({ kind: 'iframe', reference: src, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'same-tenant', sandboxIncompatible: false, needsAllowList: false, reason: reason('SCR-DEP-IFRAME-TENANT', 'Embedded frame from this tenant.') });
    }
  });
  parts.links.forEach((href) => {
    const r = resolveRef(href, options.pageUrl, options.tenantHosts);
    if (r.external) {
      addDep({ kind: 'link', reference: href, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'allow-list-required', sandboxIncompatible: false, needsAllowList: true, reason: reason('SCR-DEP-LINK', 'Link to another domain; HTML pages need an HTML Field Security allow-list entry for it.') });
    }
  });
  parts.formActions.forEach((action) => {
    const r = resolveRef(action, options.pageUrl, options.tenantHosts);
    if (r.external) {
      hasExternalCall = true;
      addHost(r.host);
      signals.push(reason('SCR-EXT-FORM', 'Posts a form to ' + r.host + '.'));
      addDep({ kind: 'form-action', reference: action, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'blocked-other', sandboxIncompatible: true, needsAllowList: false, reason: reason('SCR-DEP-FORM', 'Form submission to an outside service is not possible from an HTML page.') });
    }
  });

  // 3. JavaScript analysis.
  const usesFetch = /\bfetch\s*\(/.test(js);
  const usesXhr = /\bXMLHttpRequest\b|\bActiveXObject\s*\(/.test(js);
  const usesJqAjax = /(\$|\bjQuery)\.(ajax|get|getJSON|post|getScript)\s*\(|\.load\s*\(\s*["'`]/.test(js);
  const usesAxios = /\baxios(\.\w+)?\s*\(/.test(js);
  const usesWebSocket = /\bnew\s+WebSocket\s*\(/.test(js);
  const usesOtherCall = /\bnew\s+EventSource\s*\(|navigator\.sendBeacon\s*\(/.test(js);
  const hasCallMechanism = usesFetch || usesXhr || usesJqAjax || usesAxios || usesWebSocket || usesOtherCall;
  const callKind: DependencyKind = usesFetch ? 'fetch' : usesXhr || usesJqAjax || usesAxios ? 'xhr' : 'other';

  if (/\bSP\.ClientContext\b|\bnew\s+SP\.\w+|\.executeQueryAsync\s*\(|\bSP\.(Taxonomy|UserProfiles|Publishing|Social|Search)\b/.test(js)) {
    hasCsom = true;
    signals.push(reason('SCR-SP-CSOM', 'Uses the SharePoint JavaScript object model (CSOM/JSOM).'));
  }
  if (/\bSPServices\s*\(/.test(js)) {
    hasBroader = true;
    signals.push(reason('SCR-SP-SOAP', 'Calls SharePoint web services through SPServices.'));
  }

  let endpointFound = false;
  let anyUrlLiteral = false;
  const dataSourceNames: string[] = [];
  stringLiterals(js).forEach((lit) => {
    if (!looksLikeUrl(lit)) return;
    anyUrlLiteral = true;
    const ep: IEndpointClassification | undefined = classifySharePointEndpoint(lit);
    const r = resolveRef(lit.indexOf('_api/') === 0 || lit.indexOf('_vti_bin/') === 0 ? '/' + lit : lit, options.pageUrl, options.tenantHosts);
    const sameOrRelative = r.sameTenant || (!r.external && !/^[a-z]+:/i.test(lit));
    if (ep && sameOrRelative) {
      endpointFound = true;
      if (ep.scope === 'broader') {
        hasBroader = true;
        signals.push(reason('SCR-SP-REST-BROADER', 'Calls SharePoint REST beyond list data (' + ep.family + ').'));
      } else {
        hasListsData = true;
        if (ep.sourceName && dataSourceNames.indexOf(ep.sourceName) < 0) dataSourceNames.push(ep.sourceName);
        signals.push(reason('SCR-SP-LISTS', 'Reads SharePoint ' + (ep.scope === 'lists' ? 'list data' : 'Excel data') + (ep.sourceName ? ' from ' + ep.sourceName : '') + '.'));
      }
      addDep({ kind: callKind === 'other' ? 'fetch' : callKind, reference: lit, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'same-tenant', sandboxIncompatible: true, needsAllowList: false, reason: reason(ep.scope === 'broader' ? 'SCR-DEP-SP-BROADER' : 'SCR-DEP-SP-LISTS', ep.scope === 'broader' ? 'SharePoint REST call that an HTML page cannot make.' : 'Direct SharePoint list or Excel call; an HTML page needs it re-pointed to the supported list or Excel data connection.') });
      return;
    }
    if (r.external) {
      const target = r.resolvedUrl || lit;
      if (/\.js(\?|$)/i.test(target.split('#')[0])) {
        // Script loader with a literal URL (for example $.getScript or createElement('script')).
        const lib = libraryForUrl(target);
        hasThirdParty = true;
        addHost(r.host);
        if (lib) addLib(lib);
        signals.push(reason('SCR-LIB-LOADER', 'Loads ' + (lib ? 'the third-party library ' + lib : 'a script') + ' from ' + r.host + ' at run time.'));
        addDep({ kind: 'script', reference: lit, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'blocked-other', sandboxIncompatible: true, needsAllowList: false, library: lib, reason: reason('SCR-DEP-SCRIPT-EXTERNAL', 'Script loaded from outside the tenant.') });
        return;
      }
      if (/\.css(\?|$)/i.test(target)) {
        addHost(r.host);
        addDep({ kind: 'stylesheet', reference: lit, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'blocked-other', sandboxIncompatible: true, needsAllowList: false, reason: reason('SCR-DEP-CSS-EXTERNAL', 'Stylesheet loaded from outside the tenant.') });
        return;
      }
      const isWs = r.scheme === 'ws' || r.scheme === 'wss';
      if (hasCallMechanism || isWs) {
        hasExternalCall = true;
        endpointFound = true;
        addHost(r.host);
        signals.push(reason('SCR-EXT-CALL', 'Calls the outside service ' + r.host + '.'));
        addDep({ kind: isWs ? 'websocket' : callKind === 'other' ? 'fetch' : callKind, reference: lit, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'blocked-other', sandboxIncompatible: true, needsAllowList: false, reason: reason('SCR-DEP-EXT-CALL', 'HTML pages block outbound calls to outside services.') });
      } else {
        addDep({ kind: 'link', reference: lit, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'allow-list-required', sandboxIncompatible: false, needsAllowList: true, reason: reason('SCR-DEP-LINK', 'Address of another domain used in script (navigation); needs an HTML Field Security allow-list entry.') });
      }
      return;
    }
    if (sameOrRelative && hasCallMechanism) {
      const df = classifyDataFile(lit);
      if (df) {
        endpointFound = true;
        hasListsData = true;
        if (df.sourceName && dataSourceNames.indexOf(df.sourceName) < 0) dataSourceNames.push(df.sourceName);
        signals.push(reason('SCR-SP-DATAFILE', 'Reads data from ' + (df.sourceName || 'a data file') + ' stored in the tenant.'));
        addDep({ kind: callKind === 'other' ? 'fetch' : callKind, reference: lit, resolvedUrl: r.resolvedUrl, host: r.host, originClass: 'same-tenant', sandboxIncompatible: true, needsAllowList: false, reason: reason('SCR-DEP-SP-LISTS', 'Reads an Excel or CSV file; an HTML page needs it re-pointed to the supported data connection.') });
      }
    }
  });
  if (/wss?:\/\//i.test(js) && !hasExternalCall && usesWebSocket) {
    hasExternalCall = true;
    signals.push(reason('SCR-EXT-WEBSOCKET', 'Opens a WebSocket connection.'));
  }
  if (hasCallMechanism && !endpointFound && !hasCsom) {
    unknownReasons.push('makes a data call to an address that is built at run time and could not be determined');
  }
  if (!anyUrlLiteral && /_spPageContextInfo\.(webAbsoluteUrl|siteAbsoluteUrl)/.test(js) && hasCallMechanism && !endpointFound) {
    unknownReasons.push('builds a SharePoint address at run time');
  }

  // Library usage without a visible loader (for example jQuery from the master page).
  THIRD_PARTY_USAGE_PATTERNS.forEach((p) => {
    if (p.re.test(js) && libraries.indexOf(p.id) < 0) {
      hasThirdParty = true;
      addLib(p.id);
      signals.push(reason('SCR-LIB-USAGE', 'Uses the third-party library ' + p.id + ' (loaded elsewhere, for example by the master page).'));
    }
  });

  const obf = obfuscationSignals(js);
  if (obf.length) {
    unknownReasons = unknownReasons.concat(obf);
  }
  if (unreadableLinks > 0) unknownReasons.push('depends on a linked file that could not be read');

  if (parts.handlerCount > 0) signals.push(reason('SCR-INLINE-HANDLERS', parts.handlerCount + ' inline event handler(s) (for example onclick).'));
  if (parts.jsUrlCount > 0) signals.push(reason('SCR-JS-URLS', parts.jsUrlCount + ' javascript: link(s).'));

  const allText = source.text + '\n' + (source.linked || []).map((l) => l.text || '').join('\n');
  if (EMBEDDED_INSTRUCTION_PATTERN.test(allText)) {
    signals.push(reason('SCR-EMBEDDED-INSTRUCTIONS', 'Contains text addressed to automated reviewers. It was treated as plain data and did not influence this assessment.'));
  }

  const noScript = js.trim().length === 0 && parts.scriptSrcs.length === 0;
  const nothingAtAll = noScript && parts.elementCount === 0 && parts.markupTextLength === 0 && (source.linked || []).every((l) => !l.text || !l.text.trim());
  if (nothingAtAll && unreadableLinks === 0) unknownReasons.push('has no content to analyse');

  // Decide by precedence.
  let kind: ScriptProfileKind;
  let scope: IScriptProfile['sharePointDataScope'];
  if (hasBroader) scope = 'broader-rest';
  else if (hasCsom) scope = 'csom';
  else if (hasListsData) scope = 'lists-only';
  else scope = 'none';

  if (hasExternalCall) kind = 'external-service';
  else if (hasThirdParty) kind = 'third-party-library';
  else if (hasBroader || hasCsom) kind = 'sharepoint-data';
  else if (unknownReasons.length) kind = 'unknown';
  else if (hasListsData) kind = 'sharepoint-data';
  else kind = 'static-presentational';

  unknownReasons.forEach((u) => signals.push(reason('SCR-UNKNOWN', 'The script ' + u + '.')));
  if (kind === 'static-presentational') {
    signals.push(reason('SCR-STATIC', noScript ? 'Markup and styling only; no script code.' : 'Changes only the page display; no data calls were found.'));
  }
  if (hasListsData && dataSourceNames.length === 0) {
    signals.push(reason('SCR-SP-LISTS-UNNAMED', 'The list or file name is built at run time and could not be determined.'));
  }

  const hashBasis = normaliseForHash(source.text + (source.linked || []).map((l) => '\n' + l.url + '\n' + (l.text || '')).join(''));
  return {
    profile: {
      kind,
      signals,
      sharePointDataScope: scope,
      usesListsOrExcelOnly: scope === 'lists-only',
      thirdPartyLibraries: libraries,
      externalHosts
    },
    dependencies: deps,
    scriptLength: inspectedLength,
    scriptHash: stableHash(hashBasis),
    notes
  };
}

/** Rank of a profile in PROFILE_PRECEDENCE (0 = most demanding). */
export function profileRank(profile: IScriptProfile): number {
  const key =
    profile.kind === 'sharepoint-data'
      ? profile.sharePointDataScope === 'lists-only'
        ? 'sharepoint-data:lists-only'
        : 'sharepoint-data:broader'
      : profile.kind;
  const i = PROFILE_PRECEDENCE.indexOf(key);
  return i < 0 ? PROFILE_PRECEDENCE.length : i;
}
