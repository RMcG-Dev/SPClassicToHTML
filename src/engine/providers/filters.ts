import { isWithinSite } from '../shared';

/**
 * Client-side filters shared by LiveProvider and MockProvider so both apply exactly
 * the same rules after a page of raw results has been fetched.
 */

/** True when there is no restriction or the URL is within one of the site URLs. */
export function withinAnySite(url: string, siteUrls: string[] | undefined): boolean {
  if (!siteUrls || siteUrls.length === 0) return true;
  return siteUrls.some((s) => isWithinSite(url, s));
}

/** True when the URL path contains the segment (for example 'SitePages'), case-insensitive. */
export function pathContainsSegment(url: string, segment: string | undefined): boolean {
  if (!segment) return true;
  const seg = segment.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!seg) return true;
  let path = url;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    // keep the raw value
  }
  return ('/' + path.toLowerCase().replace(/^\/+/, '') + '/').indexOf('/' + seg + '/') >= 0;
}

/** Lower-cased extension of a file name without the dot, or '' when it has none. */
export function extensionOf(fileName: string): string {
  const slash = fileName.lastIndexOf('/');
  const name = slash >= 0 ? fileName.substring(slash + 1) : fileName;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.substring(dot + 1).toLowerCase() : '';
}

/** True when no extension filter is given or the extension matches one of them. */
export function matchesExtensions(
  fileType: string | undefined,
  fileLeafRef: string,
  extensions?: string[]
): boolean {
  if (!extensions || extensions.length === 0) return true;
  const ext = (fileType || extensionOf(fileLeafRef)).toLowerCase();
  return extensions.some((e) => e.replace(/^\./, '').toLowerCase() === ext);
}
