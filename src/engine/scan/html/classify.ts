/**
 * Origin classification for references found in an HTML page (FINDINGS F-02).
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

/**
 * Classify one reference. Returns undefined for references that are not dependencies
 * (empty, fragment-only, mailto:, tel:, javascript: and similar; javascript: is counted as a code pattern elsewhere).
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

  if (lower.indexOf('data:') === 0) {
    const shortRef = truncate(ref, DATA_URI_REFERENCE_MAX_CHARS);
    return dep(
      'data-uri',
      shortRef,
      undefined,
      'same-tenant',
      false,
      false,
      'HTML-DEP-DATA-URI',
      'Used as: ' + role + '.'
    );
  }

  const kind = kindForRole(role);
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

  if (sameTenant) {
    if (role === 'fetch' || role === 'xhr' || role === 'websocket') {
      return dep(
        kind,
        ref,
        resolved,
        'same-tenant',
        false,
        false,
        'HTML-DEP-TENANT-DATA-CALL',
        undefined,
        libName
      );
    }
    return dep(kind, ref, resolved, 'same-tenant', false, false, 'HTML-DEP-SAME-TENANT', undefined, libName);
  }

  switch (role) {
    case 'script':
    case 'stylesheet':
    case 'css-import': {
      if (lib && lib.supported && isMicrosoftCdnHost(host)) {
        return dep(
          kind,
          ref,
          resolved,
          'microsoft-cdn-supported',
          false,
          false,
          'HTML-DEP-MICROSOFT-CDN',
          undefined,
          libName
        );
      }
      if (lib && lib.supported) {
        const where = isPublicCdnHost(host) ? 'a public CDN (' + host + ')' : host;
        return dep(
          kind,
          ref,
          resolved,
          'blocked-other',
          true,
          false,
          'HTML-DEP-PUBLIC-CDN-SUPPORTED-LIBRARY',
          'Library ' + lib.name + ' is loaded from ' + where + '; switch to the Microsoft-managed CDN build.',
          libName
        );
      }
      if (role === 'script') {
        const extraText = isMicrosoftCdnHost(host)
          ? 'The host is Microsoft-owned, but the file is not one of the five supported libraries.'
          : lib
            ? 'Library: ' + lib.name + ', which is not supported in HTML pages.'
            : undefined;
        return dep(
          kind,
          ref,
          resolved,
          'blocked-other',
          true,
          false,
          'HTML-DEP-EXTERNAL-SCRIPT',
          extraText,
          libName
        );
      }
      return dep(
        kind,
        ref,
        resolved,
        'blocked-other',
        true,
        false,
        'HTML-DEP-EXTERNAL-STYLESHEET',
        undefined,
        libName
      );
    }
    case 'font':
      return dep(
        kind,
        ref,
        resolved,
        'blocked-other',
        true,
        false,
        'HTML-DEP-EXTERNAL-FONT',
        undefined,
        libName
      );
    case 'image':
    case 'media':
    case 'css-url':
      return dep(
        kind,
        ref,
        resolved,
        'blocked-other',
        true,
        false,
        'HTML-DEP-EXTERNAL-MEDIA',
        undefined,
        libName
      );
    case 'fetch':
    case 'xhr':
    case 'websocket':
      return dep(kind, ref, resolved, 'blocked-other', true, false, 'HTML-DEP-OUTBOUND-CALL');
    case 'form': {
      const method = (extra && extra.formMethod ? extra.formMethod : 'get').toUpperCase();
      return dep(
        kind,
        ref,
        resolved,
        'blocked-other',
        true,
        false,
        'HTML-DEP-EXTERNAL-FORM',
        'Method: ' + method + '.'
      );
    }
    case 'link':
    case 'iframe': {
      if (isOtherSharePointTenant(host)) {
        return dep(kind, ref, resolved, 'allow-list-required', false, false, 'HTML-DEP-OTHER-TENANT-LINK');
      }
      if (isAllowListed(host, ctx.allowListDomains)) {
        return dep(kind, ref, resolved, 'allow-list-required', false, false, 'HTML-DEP-ALLOW-LISTED');
      }
      return dep(
        kind,
        ref,
        resolved,
        'allow-list-required',
        false,
        true,
        role === 'link' ? 'HTML-DEP-LINK-ALLOW-LIST' : 'HTML-DEP-IFRAME-ALLOW-LIST',
        'Domain to allow: ' + host + '.'
      );
    }
    default:
      return dep(kind, ref, resolved, 'blocked-other', false, false, 'HTML-DEP-EXTERNAL-OTHER');
  }
}
