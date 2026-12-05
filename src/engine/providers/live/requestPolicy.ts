import { ProviderError } from '../../../contracts';

/**
 * LiveProvider's internal allow-list (A3, read-only). Every request is checked here
 * BEFORE it is handed to the HTTP client; anything else throws and nothing is sent.
 *
 * - All URLs must be https, without credentials, contain `/_api/`, and (when given) be on an allowed host.
 * - GET is allowed only for the read endpoints LiveProvider uses (patterns below).
 * - POST is allowed only for `<site>/_api/search/postquery`.
 */

/**
 * Read endpoints (path after `/_api/`), matched case-insensitively. Written as literals:
 * a GUID is `[0-9a-f]{8}-...-[0-9a-f]{12}`, a file is addressed as
 * `GetFileByServerRelativePath(decodedurl='<path with '' for each quote>')`.
 */
const ALLOWED_GET_PATTERNS: RegExp[] = [
  /^site(?:\?.*)?$/i,
  /^site\/features(?:\?.*)?$/i,
  /^site\/CustomScriptSafeDomains(?:\?.*)?$/i,
  /^web(?:\?.*)?$/i,
  /^web\/webs(?:\?.*)?$/i,
  /^web\/features(?:\?.*)?$/i,
  /^web\/lists(?:\?.*)?$/i,
  /^web\/lists\(guid'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'\)\/(?:items|fields)(?:\?.*)?$/i,
  /^web\/GetFileByServerRelativePath\(decodedurl='(?:[^']|'')*'\)\/\$value$/i,
  /^web\/GetFileByServerRelativePath\(decodedurl='(?:[^']|'')*'\)\?\$select=Length$/i,
  /^web\/navigation\/(?:QuickLaunch|TopNavigationBar)\?\$select=Title,Url,Children\/Title,Children\/Url&\$expand=Children$/i,
  /^web\/GetFileByServerRelativePath\(decodedurl='(?:[^']|'')*'\)\/GetLimitedWebPartManager\(scope=1\)\/WebParts(?:\?.*)?$/i,
  /^web\/effectiveBasePermissions(?:\?.*)?$/i,
  /^web\/currentuser(?:\?.*)?$/i
];

function refuse(url: string, why: string): ProviderError {
  return new ProviderError('fatal', 'Request refused by the read-only request policy: ' + why, { url });
}

/** Split an absolute URL at `/_api/`; throws when the URL is not an https SharePoint REST URL. */
function splitApiUrl(url: string, allowedHosts?: string[]): { siteUrl: string; apiPath: string } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw refuse(url, 'the URL could not be parsed.');
  }
  if (parsed.protocol !== 'https:') throw refuse(url, 'only https URLs are allowed.');
  if (parsed.username || parsed.password) throw refuse(url, 'URLs with credentials are not allowed.');
  if (parsed.hash) throw refuse(url, 'URLs with a fragment are not allowed.');
  if (allowedHosts && allowedHosts.indexOf(parsed.hostname.toLowerCase()) < 0) {
    throw refuse(url, "the host is not one of this tenant's SharePoint hosts.");
  }
  const marker = url.toLowerCase().indexOf('/_api/');
  if (marker < 0) throw refuse(url, 'only SharePoint REST (/_api/) URLs are allowed.');
  return { siteUrl: url.substring(0, marker), apiPath: url.substring(marker + '/_api/'.length) };
}

/** Throws unless `url` is an allowed read-only GET endpoint. */
export function assertAllowedGet(url: string, allowedHosts?: string[]): void {
  const { apiPath } = splitApiUrl(url, allowedHosts);
  const ok = ALLOWED_GET_PATTERNS.some((p) => p.test(apiPath));
  if (!ok) throw refuse(url, 'this endpoint is not on the read-only allow-list.');
}

/** Throws unless `url` is exactly `<site>/_api/search/postquery`. */
export function assertAllowedSearchPost(url: string, allowedHosts?: string[]): void {
  const { apiPath } = splitApiUrl(url, allowedHosts);
  if (apiPath.toLowerCase() !== 'search/postquery') {
    throw refuse(url, 'POST is only allowed to /_api/search/postquery.');
  }
}
