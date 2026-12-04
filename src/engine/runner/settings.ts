import type { AbsoluteUrl, IScanScope, IScanSettings } from '../../contracts';
import { stableHash } from '../../contracts';
import { normaliseSiteUrl, tryParseUrl } from '../shared';

/** Default and limits for scan settings. */
export const SETTINGS_LIMITS = {
  minConcurrency: 1,
  maxConcurrency: 16,
  defaultConcurrency: 4,
  defaultMaxRetries: 5,
  defaultBaseBackoffMs: 1000,
  defaultMaxContentBytes: 2 * 1024 * 1024,
  defaultMaxSites: 1000
} as const;

/**
 * Default settings: a single site, subwebs included, tenant-wide mode OFF (A4).
 * Tenant mode only happens when a caller explicitly sets scope.mode to 'tenant'.
 */
export function createDefaultScanSettings(siteUrl: AbsoluteUrl): IScanSettings {
  return {
    scope: { mode: 'sites', siteUrls: [siteUrl], includeSubwebs: true },
    concurrency: SETTINGS_LIMITS.defaultConcurrency,
    maxRetries: SETTINGS_LIMITS.defaultMaxRetries,
    baseBackoffMs: SETTINGS_LIMITS.defaultBaseBackoffMs,
    maxContentBytes: SETTINGS_LIMITS.defaultMaxContentBytes,
    modules: { classic: true, html: true },
    rateCardId: 'default'
  };
}

/** Clamp concurrency to 1..16 (default 4 when missing or not a number). */
export function clampConcurrency(n: number): number {
  const v = Math.floor(n);
  if (!(v >= 1)) return isNaN(v) ? SETTINGS_LIMITS.defaultConcurrency : SETTINGS_LIMITS.minConcurrency;
  return Math.min(SETTINGS_LIMITS.maxConcurrency, v);
}

/**
 * Settings with numeric values clamped to safe ranges. Any mode other than exactly
 * 'tenant' is treated as 'sites' (tenant-wide is never the fallback).
 */
export function normaliseScanSettings(settings: IScanSettings): IScanSettings {
  const scope = settings.scope;
  return {
    scope: {
      mode: scope.mode === 'tenant' ? 'tenant' : 'sites',
      siteUrls: (scope.siteUrls || []).slice(),
      allowedHosts: scope.allowedHosts ? scope.allowedHosts.map((h) => h.toLowerCase()) : undefined,
      includeSubwebs: scope.includeSubwebs === true,
      maxSites: scope.maxSites
    },
    concurrency: clampConcurrency(settings.concurrency),
    maxRetries: Math.max(0, Math.min(20, Math.floor(settings.maxRetries) || 0)),
    baseBackoffMs: Math.max(0, Math.floor(settings.baseBackoffMs) || 0),
    maxContentBytes: Math.max(0, Math.floor(settings.maxContentBytes) || 0),
    modules: { classic: settings.modules.classic === true, html: settings.modules.html === true },
    rateCardId: settings.rateCardId
  };
}

/** Problems that make a scope unusable, in plain language; empty when the scope is valid. */
export function validateScope(scope: IScanScope): string[] {
  const problems: string[] = [];
  if (!scope.siteUrls || scope.siteUrls.length === 0) {
    problems.push(
      scope.mode === 'tenant'
        ? 'Tenant-wide mode needs at least one configured site URL to identify the tenant.'
        : 'At least one site URL must be configured.'
    );
  }
  (scope.siteUrls || []).forEach((u) => {
    const parsed = tryParseUrl(u);
    if (!parsed || parsed.protocol !== 'https:')
      problems.push('The site URL "' + u + '" is not a valid https URL.');
  });
  return problems;
}

/** Stable key for a scan scope and module selection; checkpoints are only resumed for the same key. */
export function scanSettingsKey(settings: IScanSettings): string {
  const s = normaliseScanSettings(settings);
  const shape = {
    mode: s.scope.mode,
    sites: s.scope.siteUrls.map(normaliseSiteUrl).sort(),
    hosts: (s.scope.allowedHosts || []).slice().sort(),
    subwebs: s.scope.includeSubwebs,
    maxSites: s.scope.maxSites === undefined ? null : s.scope.maxSites,
    modules: s.modules
  };
  return stableHash(JSON.stringify(shape));
}
