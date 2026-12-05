import type { IScanRun } from '../../contracts';

/** F2: a 'completed' run with nothing in scope, or no site scanned or partly scanned. */
export function noSitesScanned(run: IScanRun | undefined): boolean {
  if (!run || run.status !== 'completed') return false;
  const t = run.totals;
  if (!t) {
    return (run.sites || []).filter((s) => s.status === 'scanned' || s.status === 'partial').length === 0;
  }
  return t.sitesInScope === 0 || (t.sitesScanned || 0) + (t.sitesPartial || 0) === 0;
}
