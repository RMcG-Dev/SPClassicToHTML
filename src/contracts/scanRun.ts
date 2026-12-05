import type { AbsoluteUrl, IReason, IsoDateTime } from './common';
import type { ICustomScriptState, IHtmlPagesSettings } from './provider';

/**
 * Scan scope. Default is a single site (A4 / Section 2). Tenant-wide is an explicit,
 * clearly labelled switch that is off by default.
 */
export interface IScanScope {
  mode: 'sites' | 'tenant';
  /** Site collection URLs allowed in 'sites' mode. Never hard-coded in source. */
  siteUrls: AbsoluteUrl[];
  /** In 'tenant' mode, optional extra guard: only hosts in this list are scanned. */
  allowedHosts?: string[];
  includeSubwebs: boolean;
  /** Upper bound on site collections in tenant mode (safety valve). */
  maxSites?: number;
}

export interface IScanSettings {
  scope: IScanScope;
  /** Max concurrent requests (default 4, range 1 to 16). */
  concurrency: number;
  /** Max retries for a throttled or transient request. */
  maxRetries: number;
  /** Base backoff when no Retry-After is supplied, in milliseconds. */
  baseBackoffMs: number;
  /** Maximum file size read for content analysis, in bytes. */
  maxContentBytes: number;
  /** Which modules run. */
  modules: { classic: boolean; html: boolean };
  /** Rate card id used for costing. */
  rateCardId: string;
}

export type SiteCoverageStatus = 'scanned' | 'partial' | 'skipped' | 'access-denied' | 'error' | 'cancelled';

export interface IWebCoverage {
  webUrl: AbsoluteUrl;
  webTemplate?: string;
  /** HTML pages feature and 'Allow HTML files' state for this web (FINDINGS F-02). */
  htmlPagesSettings?: IHtmlPagesSettings;
  status: SiteCoverageStatus;
  listsInspected: number;
  pagesInspected: number;
  reasons: IReason[];
}

/** Per-site coverage record (A5). Every site considered by a run has one. */
export interface ISiteCoverage {
  siteUrl: AbsoluteUrl;
  status: SiteCoverageStatus;
  /** How the site entered the run: configured list, search discovery, or both. */
  discoveredBy: 'configured' | 'search' | 'configured+search';
  startedAt?: IsoDateTime;
  finishedAt?: IsoDateTime;
  webs: IWebCoverage[];
  pagesInspected: number;
  findingsCount: number;
  /** Requests that were throttled (429/503) and retried. */
  throttledRequests: number;
  /** Per-site custom script state (DenyAddAndCustomizePages), when determined (FINDINGS F-04). */
  customScript?: ICustomScriptState;
  /** Root web title and template, for reports. */
  title?: string;
  webTemplate?: string;
  reasons: IReason[];
}

export type ScanRunStatus = 'pending' | 'running' | 'paused' | 'completed' | 'cancelled' | 'failed';

/** Known blind spots of the discovery method, recorded so reports never overstate completeness. */
export interface ICoverageLimitation {
  id: string;
  text: string;
}

export interface IScanRun {
  runId: string;
  contractsVersion: string;
  engineVersion: string;
  startedAt: IsoDateTime;
  finishedAt?: IsoDateTime;
  status: ScanRunStatus;
  /** Who ran the scan (personal data, A10). */
  runAs?: { displayName?: string; login?: string };
  settings: IScanSettings;
  sites: ISiteCoverage[];
  totals: {
    sitesInScope: number;
    sitesScanned: number;
    sitesPartial: number;
    sitesSkipped: number;
    sitesAccessDenied: number;
    sitesError: number;
    /** Sites not reached because the run was cancelled (contracts 1.1; also counted in sitesSkipped). */
    sitesCancelled?: number;
    pagesInspected: number;
  };
  limitations: ICoverageLimitation[];
  /** Resumed from a checkpoint, and how many times. */
  resumeCount: number;
}

/** Progress events emitted by the runner (A4). */
export type ScanProgressEvent =
  | { type: 'run-started'; runId: string; sitesInScope: number }
  | { type: 'site-started'; siteUrl: AbsoluteUrl; /** 1-based position in the run. */ index: number; total: number }
  | { type: 'site-finished'; siteUrl: AbsoluteUrl; status: SiteCoverageStatus }
  | { type: 'throttled'; url: string; retryAfterMs: number; attempt: number }
  | { type: 'paused' }
  | { type: 'resumed' }
  | { type: 'checkpoint-saved'; completedSites: number }
  | { type: 'run-finished'; status: ScanRunStatus }
  | { type: 'message'; level: 'info' | 'warning' | 'error'; text: string };
