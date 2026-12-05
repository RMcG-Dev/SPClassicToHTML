/**
 * Write safety rails shared by every write provider (W3, W4, W8). Pure functions, no I/O.
 * WS-G owns this folder; the Phase 0 version below is the minimal foundation.
 */
import {
  type AbsoluteUrl,
  type IConvertModeGrant,
  type IWriteSafetyConfig,
  type ValidateConvertModeGrant,
  WriteRefusedError
} from '../../../contracts';
import { hostOf, isWithinSite, normaliseSiteUrl, tryParseUrl } from '../../shared';

/** Marker string: the bundle-boundary check looks for it in the Round 1 bundle (it must be absent). */
export const WRITE_MODULE_MARKER = 'c2h-write-module-7e1f';

function sameUrl(a: string, b: string): boolean {
  return normaliseSiteUrl(a) === normaliseSiteUrl(b);
}

/** W3: the typed confirmation must name the site collection; the allow-list must be non-empty and inside it or named explicitly. */
export const validateConvertModeGrant: ValidateConvertModeGrant = (
  grant: IConvertModeGrant | undefined,
  allowList: AbsoluteUrl[]
): void => {
  if (!grant || grant.enabled !== true) {
    throw new WriteRefusedError('convert-mode-off', 'Convert mode is off. Turn it on in Settings first.');
  }
  const typed = (grant.typedConfirmation || '').trim();
  if (!typed || !sameUrl(typed, grant.siteCollectionUrl)) {
    throw new WriteRefusedError(
      'invalid-grant',
      'The confirmation typed in Settings does not match the target site collection.'
    );
  }
  const u = tryParseUrl(grant.siteCollectionUrl);
  if (!u || u.protocol !== 'https:') {
    throw new WriteRefusedError('invalid-grant', 'The target site collection must be an https URL.');
  }
  if (!allowList || allowList.length === 0) {
    throw new WriteRefusedError('invalid-grant', 'The target allow-list is empty.');
  }
};

/** Normalised allow-list (lower-case, no trailing slash), de-duplicated. */
export function normaliseAllowList(allowList: AbsoluteUrl[]): AbsoluteUrl[] {
  const out: string[] = [];
  allowList.forEach((u) => {
    const n = normaliseSiteUrl(u);
    if (n && out.indexOf(n) < 0) out.push(n);
  });
  return out;
}

/** True when url is https, credential-free, on a tenant host and inside one allow-listed site collection. */
export function isAllowedTarget(url: string, config: { allowList: ReadonlyArray<string>; tenantHosts: string[] }): boolean {
  const u = tryParseUrl(url);
  if (!u || u.protocol !== 'https:' || u.username || u.password) return false;
  const host = hostOf(url);
  if (!host || config.tenantHosts.map((h) => h.toLowerCase()).indexOf(host) < 0) return false;
  return config.allowList.some((site) => isWithinSite(url, site));
}

/** Throws WriteRefusedError unless the URL is an allowed target. */
export function assertAllowedTarget(url: string, config: { allowList: ReadonlyArray<string>; tenantHosts: string[] }): void {
  const host = hostOf(url);
  if (!host || config.tenantHosts.map((h) => h.toLowerCase()).indexOf(host) < 0) {
    throw new WriteRefusedError('off-tenant', "Refused: the target is not on this tenant's SharePoint hosts.", url);
  }
  if (!isAllowedTarget(url, config)) {
    throw new WriteRefusedError('outside-allow-list', 'Refused: the target is outside the allow-list for this run.', url);
  }
}

/** Validates a full safety config (grant + allow-list on tenant hosts). */
export function validateSafetyConfig(config: IWriteSafetyConfig): AbsoluteUrl[] {
  validateConvertModeGrant(config.grant, config.allowList);
  const list = normaliseAllowList(config.allowList);
  list.forEach((site) => {
    const host = hostOf(site);
    if (!host || config.tenantHosts.map((h) => h.toLowerCase()).indexOf(host) < 0) {
      throw new WriteRefusedError('off-tenant', 'An allow-list entry is not on this tenant.', site);
    }
  });
  return list;
}

/**
 * Defence in depth for text web part HTML (W8): refuse script, event handlers, javascript: URLs,
 * frames, objects, forms and style/link/meta/base elements. Converters must sanitise first;
 * this only checks.
 */
export function findUnsafeHtml(html: string): string | undefined {
  const checks: Array<[RegExp, string]> = [
    [/<\s*script\b/i, 'script element'],
    [/<\s*(iframe|frame|object|embed|applet|form|base|meta|link|style)\b/i, 'disallowed element'],
    [/\son[a-z]+\s*=/i, 'event handler attribute'],
    [/(href|src|action|formaction|xlink:href)\s*=\s*["']?\s*(javascript|vbscript|data):/i, 'unsafe URL scheme'],
    [/expression\s*\(/i, 'CSS expression']
  ];
  for (const [re, what] of checks) if (re.test(html)) return what;
  return undefined;
}

/** File name rules: no path separators or control characters, ends with an allowed extension. */
export function assertSafeFileName(fileName: string, extensions: string[]): void {
  const ok =
    // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
    /^[^\\/:*?"<>|#%\u0000-\u001f]+$/.test(fileName) &&
    !/^\.|\.\.|\s$/.test(fileName) &&
    fileName.length <= 128 &&
    extensions.some((ext) => fileName.toLowerCase().endsWith('.' + ext));
  if (!ok) throw new WriteRefusedError('invalid-request', 'Refused: the file name is not allowed.', fileName);
}
