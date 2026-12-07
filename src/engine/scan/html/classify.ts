/**
 * Origin classification for references found in an HTML page (FINDINGS F-02; corrected in Round 3, WS-Q).
 * The HTML page CSP blocks every external resource and network call whatever the host, so the host only
 * decides how links are rated and how reasons are worded; it never makes a resource load.
 * Pure functions over untrusted strings: nothing is fetched, rendered or executed.
 */
import type { DependencyKind, IExternalDependency, OriginClass } from '../../../contracts';
import { tryParseUrl } from '../../shared';
import { detectLibrary, isMicrosoftCdnHost, isPublicCdnHost } from './cdnConfig';
import { HtmlRuleId, ruleReason } from './rules';

/** Data URIs are recorded with the reference truncated to this many characters (never the payload). */
export const DATA_URI_REFERENCE_MAX_CHARS = 64;
/** Any reference is truncated to this length in findings (defensive cap on untrusted strings). */
export const REFERENCE_MAX_CHARS = 2048;

export interface IClassifyContext {
  /** Effective base: <base href> resolved against the page URL, or the page URL. */
  baseUrl: string;
  /** Lower-cased tenant hosts. */
  tenantHosts: string[];
  /** Normalised allow-list domains (lower-case host names). */
  allowListDomains: string[];
}

/** How a reference is used, which decides how it is classified. */
export type ReferenceRole =
  | 'script'
  | 'stylesheet'
  | 'font'
  | 'image'
  | 'media'
  | 'css-import'
  | 'css-url'
  | 'iframe'
  | 'form'
  | 'link'
  | 'fetch'
  | 'xhr'
  | 'websocket'
  | 'other';

// eslint-disable-next-line no-script-url -- scheme names used for matching only, never navigated to
const SKIPPED_SCHEMES = ['mailto:', 'tel:', 'sms:', 'about:', 'blob:', 'javascript:', 'vbscript:', 'callto:'];

/** Strip whitespace and control characters the way browsers do before reading a URL scheme. */
export function normaliseUrlText(ref: string): string {
  // eslint-disable-next-line no-control-regex
  return ref.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

export function isJavaScriptUrl(ref: string): boolean {
  return /^javascript:/i.test(normaliseUrlText(ref).replace(/\s+/g, ''));
}

/** Normalise an allow-list entry: 'https://*.Example.com/path' -> 'example.com'. */
export function normaliseAllowListDomain(entry: string): string {
  let d = entry.trim().toLowerCase();
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  d = d.replace(/[\/?#].*$/, '');
  d = d.replace(/:\d+$/, '');
  d = d.replace(/^\*\./, '');
  return d;
}

/** Exact host or sub-domain match. UNVERIFIED: whether HTML Field Security matches sub-domains. */
export function isAllowListed(host: string, allowListDomains: string[]): boolean {
  const h = host.toLowerCase();
  for (let i = 0; i < allowListDomains.length; i++) {
    const d = allowListDomains[i];
    if (d && (h === d || h.slice(-(d.length + 1)) === '.' + d)) return true;
  }
  return false;
}

function isOtherSharePointTenant(host: string): boolean {
  return /\.sharepoint\.(com|us|de|cn)$/.test(host);
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) + '...' : s;
}

function kindForRole(role: ReferenceRole): DependencyKind {
  switch (role) {
    case 'form':
      return 'form-action';
    case 'media':
      return 'media';
    default:
      return role;
  }
}

function dep(
  kind: DependencyKind,
  reference: string,
  resolved: URL | undefined,
  originClass: OriginClass,
  sandboxIncompatible: boolean,
  needsAllowList: boolean,
  rule: HtmlRuleId,
  extraText?: string,
  library?: string
): IExternalDependency {
  const reason = ruleReason(rule);
  if (extraText) reason.text = reason.text + ' ' + extraText;
  const d: IExternalDependency = {
    kind,
    reference: truncate(reference, REFERENCE_MAX_CHARS),
    originClass,
    sandboxIncompatible,
    needsAllowList,
    reason
  };
  if (resolved) {
    d.resolvedUrl = truncate(resolved.href, REFERENCE_MAX_CHARS);
    d.host = resolved.hostname.toLowerCase();
  }
  if (library) d.library = library;
  return d;
}

/** Hosts the HTML page link handler opens in addition to this tenant (SharePoint /_html guidance). */
export const HTML_PAGE_LINK_ALLOW_HOSTS: ReadonlyArray<string> = [
  'microsoft.ghe.com',
  'onedrive.cloud.microsoft',
  '1drv.ms'
];

/** Roles for which the page CSP allows data: URIs (img-src, font-src and media-src allow data:). */
const DATA_URI_ALLOWED_ROLES: ReadonlyArray<ReferenceRole> = ['image', 'media', 'font', 'css-url'];

/** The blocking rule for a resource role (every role except link and other loads or sends something). */
function blockedRule(role: ReferenceRole, sameTenant: boolean): HtmlRuleId {
  switch (role) {
    case 'script':
      return 'HTML-DEP-EXTERNAL-SCRIPT';
    case 'stylesheet':
    case 'css-import':
      return 'HTML-DEP-EXTERNAL-STYLESHEET';
    case 'font':
      return 'HTML-DEP-EXTERNAL-FONT';
    case 'image':
    case 'media':
    case 'css-url':
      return 'HTML-DEP-EXTERNAL-MEDIA';
    case 'iframe':
      return 'HTML-DEP-EMBEDDED-FRAME';
    case 'form':
      return 'HTML-DEP-EXTERNAL-FORM';
    case 'fetch':
    case 'xhr':
    case 'websocket':
      return sameTenant ? 'HTML-DEP-TENANT-DATA-CALL' : 'HTML-DEP-OUTBOUND-CALL';
    default:
      return 'HTML-DEP-EXTERNAL-OTHER';
  }
}

/** Says where a blocked resource lives, so nobody reads "this tenant" or "Microsoft" as allowed. */
function whereText(host: string, sameTenant: boolean): string {
  if (sameTenant) return 'The address is in this tenant, but it is blocked all the same.';
  if (isMicrosoftCdnHost(host)) return 'The host (' + host + ') is a Microsoft CDN, but it is blocked all the same.';
  if (isPublicCdnHost(host)) return 'The host (' + host + ') is a public CDN.';
  return 'Host: ' + host + '.';
}

/**
 * Classify one reference. Returns undefined for references that are not dependencies
 * (empty, fragment-only, mailto:, tel:, javascript: and similar; javascript: is counted as a code pattern elsewhere).
 *
 * Every reference that loads or sends something (script, stylesheet, font, image, media, CSS url() or
 * @import, frame, form submission, network call) is blocked by the HTML page CSP for EVERY host, including
 * this tenant and Microsoft CDNs: it is reported with sandboxIncompatible true and a high-level rule.
 * Only links (navigation) and non-loading hints are classified by host. data: URIs are allowed for
 * images, fonts and media only.
 */
export function classifyReference(
  rawRef: string,
  role: ReferenceRole,
  ctx: IClassifyContext,
  extra?: { formMethod?: string }
): IExternalDependency | undefined {
  const ref = normaliseUrlText(rawRef);
  if (!ref || ref.charAt(0) === '#') return undefined;
  const lower = ref.toLowerCase().replace(/\s+/g, '');
  for (let i = 0; i < SKIPPED_SCHEMES.length; i++) {
    if (lower.indexOf(SKIPPED_SCHEMES[i]) === 0) return undefined;
  }
  const kind = kindForRole(role);

  if (lower.indexOf('data:') === 0) {
    const shortRef = truncate(ref, DATA_URI_REFERENCE_MAX_CHARS);
    if (DATA_URI_ALLOWED_ROLES.indexOf(role) >= 0) {
      return dep('data-uri', shortRef, undefined, 'same-tenant', false, false, 'HTML-DEP-DATA-URI', 'Used as: ' + role + '.');
    }
    if (role === 'link' || role === 'other') {
      return dep(
        'data-uri',
        shortRef,
        undefined,
        'blocked-other',
        false,
        false,
        'HTML-DEP-EXTERNAL-OTHER',
        'HTML pages reject data: link addresses, so this link does nothing.'
      );
    }
    return dep(
      kind,
      shortRef,
      undefined,
      'blocked-other',
      true,
      false,
      blockedRule(role, false),
      'data: URIs are allowed only for images, fonts and media, not as a ' + role + '.'
    );
  }

  const resolved = tryParseUrl(ref, ctx.baseUrl);
  if (
    !resolved ||
    (resolved.protocol !== 'http:' &&
      resolved.protocol !== 'https:' &&
      resolved.protocol !== 'ws:' &&
      resolved.protocol !== 'wss:')
  ) {
    // Unknown scheme or unparseable reference: record it, but it cannot be classified as same-tenant.
    return dep(
      kind,
      ref,
      undefined,
      'blocked-other',
      false,
      false,
      'HTML-DEP-EXTERNAL-OTHER',
      'The address could not be resolved.'
    );
  }
  const host = resolved.hostname.toLowerCase();
  const sameTenant = ctx.tenantHosts.indexOf(host) >= 0;
  const lib = detectLibrary(resolved.pathname);
  const libName = lib ? lib.name + (lib.version ? '@' + lib.version : '') : undefined;

  // ---- navigation and non-loading hints: classified by host ----
  if (role === 'link') {
    if (sameTenant) return dep(kind, ref, resolved, 'same-tenant', false, false, 'HTML-DEP-SAME-TENANT');
    if (HTML_PAGE_LINK_ALLOW_HOSTS.indexOf(host) >= 0 || isAllowListed(host, ctx.allowListDomains)) {
      return dep(kind, ref, resolved, 'allow-list-required', false, false, 'HTML-DEP-ALLOW-LISTED');
    }
    if (isOtherSharePointTenant(host)) {
      return dep(kind, ref, resolved, 'allow-list-required', false, false, 'HTML-DEP-OTHER-TENANT-LINK');
    }
    return dep(
      kind,
      ref,
      resolved,
      'allow-list-required',
      false,
      true,
      'HTML-DEP-LINK-ALLOW-LIST',
      'Domain: ' + host + '.'
    );
  }
  if (role === 'other') {
    return sameTenant
      ? dep(kind, ref, resolved, 'same-tenant', false, false, 'HTML-DEP-SAME-TENANT')
      : dep(kind, ref, resolved, 'blocked-other', false, false, 'HTML-DEP-EXTERNAL-OTHER');
  }

  // ---- everything else loads or sends something: blocked for every host ----
  const origin: OriginClass = sameTenant ? 'same-tenant' : 'blocked-other';
  const where = whereText(host, sameTenant);
  if (role === 'script' && lib && lib.supported && lib.manifestName) {
    return dep(
      kind,
      ref,
      resolved,
      origin,
      true,
      false,
      'HTML-DEP-PUBLIC-CDN-SUPPORTED-LIBRARY',
      'Library ' + lib.name + ': declare "' + lib.manifestName + '" in a ka-lib-manifest instead. ' + where,
      libName
    );
  }
  let extraText = where;
  if (role === 'script' && lib && !lib.supported) {
    extraText += ' Library: ' + lib.name + ', which SharePoint does not provide to HTML pages; copy the code the page needs inline.';
  }
  if (role === 'form') {
    const method = (extra && extra.formMethod ? extra.formMethod : 'get').toUpperCase();
    extraText = 'Method: ' + method + '. ' + extraText;
  }
  return dep(kind, ref, resolved, origin, true, false, blockedRule(role, sameTenant), extraText, libName);
}
