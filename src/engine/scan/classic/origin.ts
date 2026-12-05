import { isWithinSite, tryParseUrl } from '../../shared';

export interface IResolvedRef {
  reference: string;
  resolvedUrl?: string;
  host?: string;
  /** Relative reference or a tenant SharePoint host. */
  sameTenant: boolean;
  /** Absolute http(s)/ws(s) reference to a non-tenant host. */
  external: boolean;
  scheme?: string;
}

/** Resolve a reference found in scanned content against the page URL. Pure; no network. */
export function resolveRef(reference: string, baseUrl: string, tenantHosts: string[]): IResolvedRef {
  const ref = reference.trim();
  const u = tryParseUrl(ref, baseUrl);
  if (!u) return { reference, sameTenant: false, external: false };
  const scheme = u.protocol.replace(':', '').toLowerCase();
  const host = u.hostname.toLowerCase();
  const isWeb = scheme === 'http' || scheme === 'https' || scheme === 'ws' || scheme === 'wss';
  if (!isWeb) return { reference, resolvedUrl: u.href, scheme, sameTenant: false, external: false };
  const sameTenant = tenantHosts.indexOf(host) >= 0;
  return { reference, resolvedUrl: u.href, host, scheme, sameTenant, external: !sameTenant };
}

/** True when the URL is inside the site collection being scanned (so the scanner may read it). */
export function isReadableInScope(absoluteUrl: string, siteUrl: string): boolean {
  return isWithinSite(absoluteUrl, siteUrl);
}

/** Server-relative path of an absolute URL, decoded (for provider file reads). */
export function serverRelativeOf(absoluteUrl: string): string | undefined {
  const u = tryParseUrl(absoluteUrl);
  if (!u) return undefined;
  try {
    return decodeURIComponent(u.pathname);
  } catch {
    return u.pathname;
  }
}

/** Absolute URL for a server-relative path on the host of webUrl. */
export function absoluteFromServerRelative(webUrl: string, serverRelative: string): string {
  const u = tryParseUrl(webUrl);
  const origin = u ? u.protocol + '//' + u.host : '';
  return origin + encodeURI(serverRelative);
}

/** Expand SharePoint URL tokens (~site, ~sitecollection, ~layouts) used in JSLink values. */
export function expandUrlTokens(
  value: string,
  webServerRelative: string,
  siteServerRelative: string
): string {
  const trimSlash = (s: string): string => s.replace(/\/+$/, '');
  return value
    .replace(/^~sitecollection/i, trimSlash(siteServerRelative))
    .replace(/^~site/i, trimSlash(webServerRelative))
    .replace(/^~layouts/i, '/_layouts/15');
}

/**
 * F3: comparable key for a page address (classic page URLs, navigation targets, links in content).
 * Resolved against baseUrl when relative; only http(s). The fragment and the query are dropped,
 * except the item id of a blog post (Post.aspx?ID=n). The path is percent-decoded (so %20 and a
 * space compare equal), trailing slashes are removed, and the result is lower case.
 * Undefined when the reference is not an http(s) address. Pure; no network.
 */
export function pageLinkKey(reference: string, baseUrl?: string): string | undefined {
  const u = tryParseUrl((reference || '').trim(), baseUrl);
  if (!u) return undefined;
  const scheme = u.protocol.toLowerCase();
  if (scheme !== 'http:' && scheme !== 'https:') return undefined;
  let path = u.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    path = path.replace(/%20/gi, ' ');
  }
  path = path.replace(/\/+$/, '');
  let key = u.hostname.toLowerCase() + path.toLowerCase();
  if (/\/post\.aspx$/i.test(path)) {
    let id: string | undefined;
    u.searchParams.forEach((value, name) => {
      if (id === undefined && name.toLowerCase() === 'id') id = value.trim();
    });
    if (id) key += '?id=' + id.toLowerCase();
  }
  return key;
}
