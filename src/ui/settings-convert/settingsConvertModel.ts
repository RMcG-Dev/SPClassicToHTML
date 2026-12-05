/**
 * Pure model for the Convert mode settings (W3, D-036, D-044). No React, no I/O, no write code.
 *
 * This module is READ-PATH code: the Round 1 Settings tab imports it statically, so it must never
 * import src/ui/convert, src/ui/toolkit-publish or src/engine/write (tests/boundary enforces this).
 * The write provider re-validates the grant and the allow-list itself; these checks are the
 * first line only.
 */
import type { AbsoluteUrl, IConvertModeGrant, IConvertSettings, IsoDateTime } from '../../contracts';
import { hostOf, tryParseUrl } from '../../engine/shared/urls';

export const WAVE_SIZE_MIN = 1;
export const WAVE_SIZE_MAX = 50;
export const WAVE_SIZE_DEFAULT = 10;
export const ALLOW_LIST_MAX = 20;

/** State edited by ConvertModeSettings: the settings plus the session grant (never persisted). */
export interface IConvertModeState {
  settings: IConvertSettings;
  grant: IConvertModeGrant | undefined;
}

/** Convert mode is OFF on every page load (D-036); drafts by default (D-035); no in-site manifest (D-044). */
export function defaultConvertSettings(): IConvertSettings {
  return {
    enabled: false,
    targetAllowList: [],
    waveSize: WAVE_SIZE_DEFAULT,
    publishPages: false,
    targetNameSuffix: '-modern',
    storeManifestInSite: false
  };
}

export function defaultConvertModeState(): IConvertModeState {
  return { settings: defaultConvertSettings(), grant: undefined };
}

/** Whole number in 1..50; anything not a finite number falls back to the default (10). */
export function clampWaveSize(value: unknown): number {
  const n = typeof value === 'string' ? Number(value.trim()) : typeof value === 'number' ? value : NaN;
  if (typeof value === 'string' && value.trim() === '') return WAVE_SIZE_DEFAULT;
  if (!isFinite(n)) return WAVE_SIZE_DEFAULT;
  const r = Math.round(n);
  return Math.min(WAVE_SIZE_MAX, Math.max(WAVE_SIZE_MIN, r));
}

/** Comparison form: trimmed, lower-case, trailing slashes removed. */
export function comparableUrl(url: string): string {
  return (url || '').trim().toLowerCase().replace(/\/+$/, '');
}

/**
 * True when what was typed equals the site collection URL (case-insensitive, trailing slash
 * ignored) and that URL is a usable https URL. Empty input never matches.
 */
export function grantMatches(siteCollectionUrl: string | undefined, typed: string | undefined): boolean {
  if (!siteCollectionUrl || !typed || !typed.trim()) return false;
  const u = tryParseUrl(siteCollectionUrl.trim());
  if (!u || u.protocol !== 'https:' || u.username || u.password) return false;
  return comparableUrl(siteCollectionUrl) === comparableUrl(typed);
}

/** Build a grant only when the typed confirmation matches; otherwise undefined. */
export function createGrant(
  siteCollectionUrl: string | undefined,
  typed: string,
  now: () => IsoDateTime
): IConvertModeGrant | undefined {
  if (!siteCollectionUrl || !grantMatches(siteCollectionUrl, typed)) return undefined;
  return {
    enabled: true,
    siteCollectionUrl: siteCollectionUrl.trim().replace(/\/+$/, ''),
    typedConfirmation: typed.trim(),
    grantedAt: now()
  };
}

export type AllowListErrorCode = 'invalid-url' | 'not-https' | 'off-tenant' | 'has-query' | 'duplicate' | 'too-many' | 'outside-site-collection';

export interface IAllowListError {
  /** 1-based line number in the text the administrator typed. */
  line: number;
  /** The line as typed (shown as text only). */
  value: string;
  code: AllowListErrorCode;
}

export interface IAllowListResult {
  /** Valid, de-duplicated site collection URLs (trailing slash removed), in typed order. */
  urls: AbsoluteUrl[];
  errors: IAllowListError[];
}

/** Split typed text into lines (CRLF, LF or CR); blank lines are ignored. */
export function allowListLines(text: string): string[] {
  return (text || '').split(/\r\n|\r|\n/);
}

/**
 * Validate the target allow-list: one https URL per line, on one of this tenant's SharePoint hosts,
 * no query or fragment, no credentials, no duplicates, at most 20 entries.
 */
export function validateAllowList(
  text: string,
  tenantHosts: ReadonlyArray<string>,
  siteCollectionUrl?: string
): IAllowListResult {
  const scope = (siteCollectionUrl || '').trim() ? comparableUrl(siteCollectionUrl as string) : undefined;
  const hosts = tenantHosts.map((h) => h.trim().toLowerCase()).filter((h) => h);
  const urls: AbsoluteUrl[] = [];
  const seen: string[] = [];
  const errors: IAllowListError[] = [];
  allowListLines(text).forEach((raw, i) => {
    const value = raw.trim();
    if (!value) return;
    const line = i + 1;
    const u = tryParseUrl(value);
    if (!u) {
      errors.push({ line, value, code: 'invalid-url' });
      return;
    }
    if (u.protocol !== 'https:') {
      errors.push({ line, value, code: 'not-https' });
      return;
    }
    if (!u.hostname || u.username || u.password) {
      errors.push({ line, value, code: 'invalid-url' });
      return;
    }
    if (u.search || u.hash || /[?#]/.test(value)) {
      errors.push({ line, value, code: 'has-query' });
      return;
    }
    const host = hostOf(value);
    if (!host || hosts.indexOf(host) < 0 || (u.port && u.port !== '443')) {
      errors.push({ line, value, code: 'off-tenant' });
      return;
    }
    const cmp = comparableUrl(u.protocol + '//' + u.host + u.pathname);
    // D-052: every target must sit inside the site collection typed to switch Convert mode on.
    if (scope && cmp !== scope && cmp.indexOf(scope + '/') !== 0) {
      errors.push({ line, value, code: 'outside-site-collection' });
      return;
    }
    if (seen.indexOf(cmp) >= 0) {
      errors.push({ line, value, code: 'duplicate' });
      return;
    }
    if (urls.length >= ALLOW_LIST_MAX) {
      errors.push({ line, value, code: 'too-many' });
      return;
    }
    seen.push(cmp);
    urls.push((u.protocol + '//' + u.host + u.pathname).replace(/\/+$/, ''));
  });
  return { urls, errors };
}

/**
 * The site collection the administrator must type to switch Convert mode on: the one given by the
 * host (normally the hosting site collection), otherwise the first allow-list entry.
 */
export function expectedConfirmationUrl(
  siteCollectionUrl: string | undefined,
  allowList: ReadonlyArray<AbsoluteUrl>
): AbsoluteUrl | undefined {
  const given = (siteCollectionUrl || '').trim();
  if (given) return given.replace(/\/+$/, '');
  return allowList.length > 0 ? allowList[0] : undefined;
}

/** A grant is still valid for the current expected URL (the allow-list may have changed). */
export function grantStillValid(grant: IConvertModeGrant | undefined, expected: AbsoluteUrl | undefined): boolean {
  return !!grant && grant.enabled === true && !!expected && comparableUrl(grant.siteCollectionUrl) === comparableUrl(expected);
}

/** Turning Convert mode off clears the grant (and nothing else). */
export function turnOff(state: IConvertModeState): IConvertModeState {
  return { settings: { ...state.settings, enabled: false }, grant: undefined };
}
