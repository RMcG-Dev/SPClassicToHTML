import {
  isProviderError,
  type ICustomScriptState,
  type IReason,
  type ISiteCoverage,
  type ISiteScanResult,
  type IScanRun,
  type IWebCoverage,
  type SiteCoverageStatus
} from '../../contracts';
import { normaliseSiteUrl } from '../shared';
import { isCancelledError } from './cancellation';
import type { IRunFindings } from './types';

/** Plain-language coverage reasons (customer-facing, A5). */
export const COVERAGE_REASONS = {
  accessDenied: {
    ruleId: 'COV-ACCESS-DENIED',
    text: 'The signed-in account does not have permission to open this site, so it was not scanned.'
  },
  notFound: {
    ruleId: 'COV-NOT-FOUND',
    text: 'No site was found at this address. It may have been deleted or renamed, or the URL may be mistyped.'
  },
  throttled: {
    ruleId: 'COV-THROTTLED',
    text: 'SharePoint repeatedly asked the scan to slow down (throttling) and the retry limit was reached. Try again later or lower the number of parallel requests.'
  },
  transient: {
    ruleId: 'COV-TRANSIENT',
    text: 'SharePoint kept returning temporary errors and the retry limit was reached. Try again later.'
  },
  invalid: { ruleId: 'COV-INVALID-REQUEST', text: 'SharePoint rejected a request from the scan as invalid.' },
  fatal: {
    ruleId: 'COV-REQUEST-REFUSED',
    text: "A request was stopped by the scan's read-only safety policy, so this part was not read."
  },
  scope: {
    ruleId: 'COV-OUT-OF-SCOPE',
    text: 'A request to an address outside the configured scan scope was refused, so that content was not read.'
  },
  unexpected: { ruleId: 'COV-UNEXPECTED', text: 'An unexpected problem stopped the scan of this part.' },
  cancelledBefore: { ruleId: 'COV-CANCELLED', text: 'The scan was cancelled before this site was reached.' },
  cancelledDuring: {
    ruleId: 'COV-CANCELLED',
    text: 'The scan was cancelled while this site was being scanned. It will be scanned again if the run is resumed.'
  },
  noModules: {
    ruleId: 'COV-NO-MODULES',
    text: 'No assessment modules were enabled, so no content on this site was inspected.'
  },
  noScannerReport: {
    ruleId: 'COV-WEB-NOT-REPORTED',
    text: 'No scanner reported results for this web, so its content was not inspected.'
  },
  webLimit: {
    ruleId: 'COV-WEB-LIMIT',
    text: 'This site has more subsites than the scan reads in one pass; the remaining subsites were not scanned.'
  }
} as const;

/** Reason for a provider or other error, optionally prefixed with where it happened. */
export function reasonForError(e: unknown, where?: string): IReason {
  let base: IReason;
  if (isProviderError(e)) {
    switch (e.kind) {
      case 'access-denied':
        base = {
          ruleId: COVERAGE_REASONS.accessDenied.ruleId,
          text: 'The signed-in account does not have permission to read this content.'
        };
        break;
      case 'not-found':
        base = { ruleId: COVERAGE_REASONS.notFound.ruleId, text: 'The content was not found.' };
        break;
      case 'throttled':
        base = COVERAGE_REASONS.throttled;
        break;
      case 'transient':
        base = COVERAGE_REASONS.transient;
        break;
      case 'invalid':
        base = COVERAGE_REASONS.invalid;
        break;
      default:
        base = COVERAGE_REASONS.fatal;
    }
  } else if (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'ScopeViolationError') {
    base = COVERAGE_REASONS.scope;
  } else {
    base = COVERAGE_REASONS.unexpected;
  }
  return where
    ? { ruleId: base.ruleId, text: where + ': ' + base.text }
    : { ruleId: base.ruleId, text: base.text };
}

/** Site status and reason when the site itself could not be opened. */
export function siteFailure(e: unknown): { status: SiteCoverageStatus; reason: IReason } {
  if (isProviderError(e) && e.kind === 'access-denied')
    return { status: 'access-denied', reason: COVERAGE_REASONS.accessDenied };
  if (isProviderError(e) && e.kind === 'not-found')
    return { status: 'error', reason: COVERAGE_REASONS.notFound };
  return { status: 'error', reason: reasonForError(e) };
}

export function isCancellation(e: unknown): boolean {
  return isCancelledError(e);
}

const RANK: Record<SiteCoverageStatus, number> = {
  skipped: 0,
  scanned: 1,
  partial: 2,
  cancelled: 3,
  'access-denied': 4,
  error: 5
};

/**
 * Combine two statuses for the same web from different scanners: a skip by one scanner does
 * not hide another's result; 'scanned' plus a failure becomes 'partial'; otherwise the more
 * serious status wins.
 */
export function combineStatus(a: SiteCoverageStatus, b: SiteCoverageStatus): SiteCoverageStatus {
  if (a === b) return a;
  if ((a === 'scanned' && RANK[b] > RANK.partial) || (b === 'scanned' && RANK[a] > RANK.partial))
    return 'partial';
  return RANK[a] >= RANK[b] ? a : b;
}

/** Combine per-web coverage from several scanners (pages add up; lists take the larger count). */
export function combineWebCoverage(entries: IWebCoverage[]): IWebCoverage[] {
  const order: string[] = [];
  const byUrl: Record<string, IWebCoverage> = {};
  entries.forEach((w) => {
    const key = normaliseSiteUrl(w.webUrl);
    const seen = byUrl[key];
    if (!seen) {
      order.push(key);
      byUrl[key] = {
        webUrl: w.webUrl,
        webTemplate: w.webTemplate,
        htmlPagesSettings: w.htmlPagesSettings,
        status: w.status,
        listsInspected: w.listsInspected,
        pagesInspected: w.pagesInspected,
        reasons: w.reasons.slice()
      };
      return;
    }
    seen.webTemplate = seen.webTemplate || w.webTemplate;
    seen.htmlPagesSettings = seen.htmlPagesSettings || w.htmlPagesSettings;
    seen.status = combineStatus(seen.status, w.status);
    seen.listsInspected = Math.max(seen.listsInspected, w.listsInspected);
    seen.pagesInspected += w.pagesInspected;
    w.reasons.forEach((r) => seen.reasons.push(r));
  });
  return order.map((k) => byUrl[k]);
}

/** Empty findings container. */
export function emptyFindings(): IRunFindings {
  return { classicPages: [], publishingSites: [], scriptCustomisations: [], htmlPages: [] };
}

/** Append findings, skipping ids already present (protects against double counting on resume). */
export function appendFindings(target: IRunFindings, source: IRunFindings): void {
  const add = <T extends { id: string }>(into: T[], from: T[]): void => {
    const seen: Record<string, boolean> = {};
    into.forEach((f) => (seen[f.id] = true));
    from.forEach((f) => {
      if (!seen[f.id]) {
        seen[f.id] = true;
        into.push(f);
      }
    });
  };
  add(target.classicPages, source.classicPages);
  add(target.publishingSites, source.publishingSites);
  add(target.scriptCustomisations, source.scriptCustomisations);
  add(target.htmlPages, source.htmlPages);
}

export function countFindings(f: IRunFindings): number {
  return (
    f.classicPages.length + f.publishingSites.length + f.scriptCustomisations.length + f.htmlPages.length
  );
}

/** Combined view of several scanners' results for one site. */
export interface ICombinedSiteResult {
  findings: IRunFindings;
  webCoverage: IWebCoverage[];
  pagesInspected: number;
  warnings: IReason[];
  customScript?: ICustomScriptState;
}

export function combineSiteResults(results: ISiteScanResult[]): ICombinedSiteResult {
  const findings = emptyFindings();
  const webs: IWebCoverage[] = [];
  const warnings: IReason[] = [];
  let pages = 0;
  let customScript: ICustomScriptState | undefined;
  results.forEach((r) => {
    appendFindings(findings, r);
    r.webCoverage.forEach((w) => webs.push(w));
    r.warnings.forEach((w) => warnings.push(w));
    pages += r.pagesInspected;
    if (!customScript && r.customScript) customScript = r.customScript;
  });
  return { findings, webCoverage: combineWebCoverage(webs), pagesInspected: pages, warnings, customScript };
}

/** Run totals. Cancelled sites count as skipped (the contract has no separate cancelled total). */
export function computeTotals(sites: ISiteCoverage[]): IScanRun['totals'] {
  const count = (s: SiteCoverageStatus): number => sites.filter((c) => c.status === s).length;
  return {
    sitesInScope: sites.length,
    sitesScanned: count('scanned'),
    sitesPartial: count('partial'),
    sitesSkipped: count('skipped') + count('cancelled'),
    sitesCancelled: count('cancelled'),
    sitesAccessDenied: count('access-denied'),
    sitesError: count('error'),
    pagesInspected: sites.reduce((n, c) => n + c.pagesInspected, 0)
  };
}
