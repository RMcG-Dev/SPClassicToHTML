/**
 * Builds IScanSettings from the web part properties. Pure functions: no SPFx, no network.
 *
 * Scope rules (A4):
 * - Default scope is the single current site (the site hosting the web part).
 * - Configured site URLs must be https and on the same host as the current site.
 *   They are trimmed, normalised (no query, hash or trailing slash) and de-duplicated.
 * - Tenant-wide mode is used only when the tenant-wide toggle is explicitly on.
 */
import type { IScanSettings } from '../contracts';

export type DataSource = 'demo' | 'live';

/** Raw web part properties that drive the scan. Every field is optional (older property bags). */
export interface IScanSettingsInput {
  /** One URL per line. Empty means "the current site". */
  siteUrls?: string;
  includeSubwebs?: boolean;
  tenantWide?: boolean;
  concurrency?: number;
  maxRetries?: number;
  rateCardId?: string;
  classicModule?: boolean;
  htmlModule?: boolean;
}

export type SettingsIssueCode =
  | 'invalid-url'
  | 'not-https'
  | 'other-host'
  | 'duplicate'
  | 'no-modules'
  | 'no-sites';

export interface ISettingsIssue {
  code: SettingsIssueCode;
  /** The offending input, as typed (untrusted; render as text). */
  value?: string;
}

export interface IBuildSettingsResult {
  settings: IScanSettings;
  issues: ISettingsIssue[];
  /** True when no URL was configured and the current site was used. */
  usedCurrentSite: boolean;
  /** False when the settings cannot be used to start a scan (no valid sites or no modules). */
  canStart: boolean;
}

export const SETTINGS_DEFAULTS = {
  includeSubwebs: true,
  tenantWide: false,
  concurrency: 4,
  minConcurrency: 1,
  maxConcurrency: 16,
  maxRetries: 5,
  minRetries: 0,
  maxRetriesLimit: 10,
  baseBackoffMs: 1000,
  /** Matches the 10 MB HTML page cap (FINDINGS F-02) so any valid HTML page can be analysed in full. */
  maxContentBytes: 10 * 1024 * 1024,
  /** Safety valve for tenant-wide mode. */
  maxSitesTenantMode: 500,
  rateCardId: 'default-aud',
  classicModule: true,
  htmlModule: true,
  dataSource: 'demo' as DataSource
};

export const RATE_CARD_OPTIONS: ReadonlyArray<string> = ['default-aud'];

interface IParsedUrl {
  protocol: string;
  host: string;
  normalised: string;
}

function parseUrl(value: string): IParsedUrl | undefined {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return undefined;
  }
  if (!u.hostname) return undefined;
  const path = u.pathname.replace(/\/+$/, '');
  return {
    protocol: u.protocol.toLowerCase(),
    host: u.host.toLowerCase(),
    normalised: u.protocol.toLowerCase() + '//' + u.host.toLowerCase() + path
  };
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || isNaN(value)) return fallback;
  const n = Math.round(value);
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

/** Host (with port) of the current site, lower case; undefined when the URL cannot be parsed. */
export function currentHostOf(currentSiteUrl: string): string | undefined {
  const p = parseUrl(currentSiteUrl);
  return p ? p.host : undefined;
}

/**
 * Parse the multi-line site URL property. Returns the accepted, normalised URLs in input order
 * and one issue per rejected line.
 */
export function parseSiteUrlLines(
  text: string | undefined,
  currentSiteUrl: string
): { urls: string[]; issues: ISettingsIssue[] } {
  const urls: string[] = [];
  const issues: ISettingsIssue[] = [];
  const seen: Record<string, boolean> = {};
  const currentHost = currentHostOf(currentSiteUrl);
  const lines = (text || '').split(/\r?\n/);
  lines.forEach((line) => {
    const value = line.trim();
    if (!value) return;
    const parsed = parseUrl(value);
    if (!parsed) {
      issues.push({ code: 'invalid-url', value });
      return;
    }
    if (parsed.protocol !== 'https:') {
      issues.push({ code: 'not-https', value });
      return;
    }
    if (!currentHost || parsed.host !== currentHost) {
      issues.push({ code: 'other-host', value });
      return;
    }
    const key = parsed.normalised.toLowerCase();
    if (seen[key]) {
      issues.push({ code: 'duplicate', value });
      return;
    }
    seen[key] = true;
    urls.push(parsed.normalised);
  });
  return { urls, issues };
}

/** Normalise the current site URL in the same way as configured URLs. */
export function normaliseCurrentSite(currentSiteUrl: string): string | undefined {
  const p = parseUrl(currentSiteUrl.trim());
  return p ? p.normalised : undefined;
}

/** Build effective scan settings from web part properties and the current site URL. */
export function buildScanSettings(input: IScanSettingsInput, currentSiteUrl: string): IBuildSettingsResult {
  const parsed = parseSiteUrlLines(input.siteUrls, currentSiteUrl);
  const issues = parsed.issues.slice();
  const typedSomething = (input.siteUrls || '').trim().length > 0;
  let siteUrls = parsed.urls;
  let usedCurrentSite = false;
  if (!typedSomething) {
    const current = normaliseCurrentSite(currentSiteUrl);
    siteUrls = current ? [current] : [];
    usedCurrentSite = siteUrls.length > 0;
  }

  const tenantWide = input.tenantWide === true;
  const modules = {
    classic: input.classicModule !== false,
    html: input.htmlModule !== false
  };
  if (!modules.classic && !modules.html) issues.push({ code: 'no-modules' });
  if (siteUrls.length === 0 && !tenantWide) issues.push({ code: 'no-sites' });

  const currentHost = currentHostOf(currentSiteUrl);
  const rateCardId =
    input.rateCardId && RATE_CARD_OPTIONS.indexOf(input.rateCardId) >= 0
      ? input.rateCardId
      : SETTINGS_DEFAULTS.rateCardId;

  const settings: IScanSettings = {
    scope: {
      mode: tenantWide ? 'tenant' : 'sites',
      siteUrls,
      includeSubwebs: input.includeSubwebs !== false,
      ...(tenantWide
        ? {
            allowedHosts: currentHost ? [currentHost] : [],
            maxSites: SETTINGS_DEFAULTS.maxSitesTenantMode
          }
        : {})
    },
    concurrency: clampInt(
      input.concurrency,
      SETTINGS_DEFAULTS.minConcurrency,
      SETTINGS_DEFAULTS.maxConcurrency,
      SETTINGS_DEFAULTS.concurrency
    ),
    maxRetries: clampInt(
      input.maxRetries,
      SETTINGS_DEFAULTS.minRetries,
      SETTINGS_DEFAULTS.maxRetriesLimit,
      SETTINGS_DEFAULTS.maxRetries
    ),
    baseBackoffMs: SETTINGS_DEFAULTS.baseBackoffMs,
    maxContentBytes: SETTINGS_DEFAULTS.maxContentBytes,
    modules,
    rateCardId
  };

  const canStart = (modules.classic || modules.html) && (tenantWide || siteUrls.length > 0);
  return { settings, issues, usedCurrentSite, canStart };
}
