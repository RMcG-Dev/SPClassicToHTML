/**
 * PLACEHOLDER report writers so the dashboard exports work before Phase 2.
 * Phase 2 replaces these with writeJsonReport, writeCsvReports and writeHtmlReport from
 * src/engine/report (WS-D). They are deliberately simple but still safe:
 * CSV fields are quoted and neutralise spreadsheet formulas; HTML escapes every string
 * and contains no script.
 */
import type { IAssessmentResult, WriteCsvReports, WriteHtmlReport, WriteJsonReport } from '../../../../src/contracts';
import type { IReportWriters } from '../../../../src/ui/types';

export const placeholderJson: WriteJsonReport = (result: IAssessmentResult): string =>
  JSON.stringify(result, undefined, 2);

/** Quote a CSV field (RFC 4180) and neutralise leading formula characters. */
export function csvField(value: unknown): string {
  if (value === undefined || value === null) return '';
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s) || s !== s.trim()) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function csvTable(header: string[], rows: unknown[][]): string {
  return [header]
    .concat(rows as string[][])
    .map((r) => r.map(csvField).join(','))
    .join('\r\n');
}

export const placeholderCsv: WriteCsvReports = (result: IAssessmentResult): Record<string, string> => ({
  'worklist.csv': csvTable(
    ['Title', 'Disposition', 'Complexity', 'Site', 'Reasons', 'Hours', 'Amount', 'Currency', 'Provisional'],
    result.workItems.map((w) => [
      w.title,
      w.disposition,
      w.complexity,
      w.siteUrl,
      w.reasons.map((r) => r.text).join('; '),
      w.estimate ? w.estimate.hours : '',
      w.estimate ? w.estimate.amount : '',
      w.estimate ? w.estimate.currency : '',
      w.estimate ? w.estimate.provisional : ''
    ])
  ),
  'classic-pages.csv': csvTable(
    ['Title', 'Page type', 'Site', 'Page URL', 'Web parts', 'Modified'],
    result.classicPages.map((p) => [
      p.title,
      p.pageType,
      p.location.siteUrl,
      p.location.pageUrl,
      p.webParts.length,
      p.modified
    ])
  ),
  'scripts.csv': csvTable(
    ['Carrier', 'Profile', 'Site', 'Page URL', 'Reasons'],
    result.scriptCustomisations.map((s) => [
      s.carrier,
      s.profile.kind,
      s.location.siteUrl,
      s.location.pageUrl,
      s.profile.signals.map((r) => r.text).join('; ')
    ])
  ),
  'html-pages.csv': csvTable(
    ['File', 'Title', 'Site', 'Risk', 'Dependencies', 'Reasons'],
    result.htmlPages.map((h) => [
      h.fileName,
      h.title,
      h.location.siteUrl,
      h.risk,
      h.dependencies.length,
      h.riskReasons.map((r) => r.text).join('; ')
    ])
  ),
  'coverage.csv': csvTable(
    ['Site', 'Status', 'Pages inspected', 'Reasons'],
    result.run.sites.map((s) => [
      s.siteUrl,
      s.status,
      s.pagesInspected,
      s.reasons.map((r) => r.text).join('; ')
    ])
  )
});

export function escapeHtml(value: unknown): string {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const placeholderHtml: WriteHtmlReport = (
  result: IAssessmentResult,
  options?: { title?: string }
): string => {
  const title = (options && options.title) || 'Classic to HTML Pages assessment';
  const t = result.run.totals;
  const siteRows = result.run.sites
    .map(
      (s) =>
        '<tr><td>' +
        escapeHtml(s.siteUrl) +
        '</td><td>' +
        escapeHtml(s.status) +
        '</td><td>' +
        escapeHtml(s.reasons.map((r) => r.text).join('; ')) +
        '</td></tr>'
    )
    .join('');
  const workRows = result.workItems
    .map(
      (w) =>
        '<tr><td>' +
        escapeHtml(w.title) +
        '</td><td>' +
        escapeHtml(w.disposition) +
        '</td><td>' +
        escapeHtml(w.reasons.map((r) => r.text).join('; ')) +
        '</td></tr>'
    )
    .join('');
  return (
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' +
    '<title>' +
    escapeHtml(title) +
    '</title></head><body>' +
    '<h1>' +
    escapeHtml(title) +
    '</h1>' +
    '<p><strong>Contains personal data - keep in-tenant.</strong> Placeholder report (Phase 1).</p>' +
    '<h2>Coverage</h2><p>' +
    escapeHtml(
      'Sites in scope: ' +
        t.sitesInScope +
        '. Scanned: ' +
        t.sitesScanned +
        '. Partial: ' +
        t.sitesPartial +
        '. Access denied: ' +
        t.sitesAccessDenied +
        '. Errors: ' +
        t.sitesError +
        '. Skipped: ' +
        t.sitesSkipped +
        '.'
    ) +
    '</p><table><thead><tr><th>Site</th><th>Status</th><th>Reasons</th></tr></thead><tbody>' +
    siteRows +
    '</tbody></table>' +
    '<h2>Work list</h2><table><thead><tr><th>Title</th><th>Disposition</th><th>Reasons</th></tr></thead><tbody>' +
    workRows +
    '</tbody></table></body></html>'
  );
};

export const placeholderWriters: IReportWriters = {
  json: placeholderJson,
  csv: placeholderCsv,
  html: placeholderHtml
};
