/** URL helpers shared by scanners. Pure functions; no network. */

export function tryParseUrl(ref: string, base?: string): URL | undefined {
  try {
    return base ? new URL(ref, base) : new URL(ref);
  } catch {
    return undefined;
  }
}

export function hostOf(url: string): string | undefined {
  const u = tryParseUrl(url);
  return u ? u.hostname.toLowerCase() : undefined;
}

/** Tenant SharePoint hosts for a host like contoso.sharepoint.com: root, -my and -admin. */
export function tenantHostsFor(siteUrl: string): string[] {
  const h = hostOf(siteUrl);
  if (!h) return [];
  const m = /^([a-z0-9-]+?)(-my|-admin)?\.sharepoint\.(com|us|de|cn)$/.exec(h);
  if (!m) return [h];
  const t = m[1];
  const suffix = 'sharepoint.' + m[3];
  return [t + '.' + suffix, t + '-my.' + suffix, t + '-admin.' + suffix];
}

/** Normalise a site URL for comparison: lower-case, no trailing slash, no query or hash. */
export function normaliseSiteUrl(url: string): string {
  const u = tryParseUrl(url);
  if (!u) return url.trim().toLowerCase().replace(/\/+$/, '');
  return (u.protocol + '//' + u.host + u.pathname).toLowerCase().replace(/\/+$/, '');
}

/** True when url equals siteUrl or is beneath it (path-segment aware). */
export function isWithinSite(url: string, siteUrl: string): boolean {
  const a = normaliseSiteUrl(url);
  const b = normaliseSiteUrl(siteUrl);
  return a === b || a.indexOf(b + '/') === 0;
}

export function originOf(url: string): string | undefined {
  const u = tryParseUrl(url);
  return u ? u.protocol + '//' + u.host : undefined;
}
