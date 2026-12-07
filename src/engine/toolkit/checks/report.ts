/**
 * Writers for the pre-publish check report (WS-N): a self-contained, script-free HTML document and
 * canonical JSON. Every string from the report (page snippets, file names, axe text) is untrusted and
 * passes through escapeHtml. URLs are shown as text, never as links. The CSP allows inline style only.
 */
import type { HtmlCheckCategory, IHtmlCheckFinding, IHtmlCheckReport, IHtmlCheckSummaryCounts } from '../../../contracts';
import { escapeHtml } from '../../report/escape';
import { A11Y_RULES } from './a11yRules';
import { BRAND_RULES } from './brandRules';

export const CHECK_REPORT_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

const STYLE = [
  'body{font-family:"Segoe UI",system-ui,-apple-system,sans-serif;color:#1b1b1b;background:#fff;margin:0;line-height:1.5}',
  'header,main,footer{max-width:1100px;margin:0 auto;padding:0 1rem}',
  'h1,h2,h3{color:#0b3a6e;line-height:1.25}',
  'h2{border-bottom:2px solid #0b3a6e;padding-bottom:.25rem;margin-top:2rem}',
  'table{border-collapse:collapse;width:100%;margin:.5rem 0 1.5rem;font-size:.9rem}',
  'th,td{border:1px solid #6b6b6b;padding:.25rem .4rem;text-align:left;vertical-align:top}',
  'thead th{background:#e8eef6}',
  'caption{text-align:left;font-weight:600;padding:.25rem 0}',
  '.num{text-align:right}',
  'code,.code{font-family:Consolas,"Courier New",monospace;font-size:.85em;overflow-wrap:anywhere;word-break:break-word}',
  '.notice{border:2px solid #8a4b00;background:#fff4e5;padding:.5rem 1rem;margin:1rem 0}',
  '.notice.personal{border-color:#0b3a6e;background:#eef3fa}',
  '.sev-high,.sev-critical{font-weight:700;color:#a4262c}',
  '.sev-medium{font-weight:600;color:#8a4b00}',
  '@media (forced-colors:active){.notice,th,td{border-color:CanvasText}thead th{background:Canvas}}',
  '@media print{body{font-size:10pt}thead{display:table-header-group}tr{break-inside:avoid}.notice{background:#fff}}'
].join('\n');

const CATEGORY_TITLE: Record<HtmlCheckCategory, string> = {
  accessibility: 'Accessibility',
  brand: 'Brand',
  sandbox: 'HTML page sandbox'
};

const SOURCE_TITLE: Record<IHtmlCheckFinding['source'], string> = {
  axe: 'axe-core (rendered audit)',
  static: 'Static rule',
  'sandbox-rules': 'Sandbox rule'
};

function list(items: string[]): string {
  return items.length ? '<ul>' + items.map((i) => '<li>' + i + '</li>').join('') + '</ul>' : '';
}

function countsRow(label: string, c: IHtmlCheckSummaryCounts): string {
  return (
    '<tr><th scope="row">' + escapeHtml(label) + '</th>' +
    [c.high, c.medium, c.low, c.info].map((n) => '<td class="num">' + escapeHtml(n) + '</td>').join('') +
    '</tr>'
  );
}

function findingRow(f: IHtmlCheckFinding): string {
  const loc: string[] = [];
  if (f.location && f.location.selector) loc.push('<div><code>' + escapeHtml(f.location.selector) + '</code></div>');
  if (f.location && f.location.snippet) loc.push('<div><code>' + escapeHtml(f.location.snippet) + '</code></div>');
  if (f.location && typeof f.location.line === 'number') loc.push('<div>Line ' + escapeHtml(f.location.line) + '</div>');
  return (
    '<tr>' +
    '<td class="sev-' + escapeHtml(f.severity) + '">' + escapeHtml(f.severity) + '</td>' +
    '<td><code>' + escapeHtml(f.ruleId) + '</code><div>' + escapeHtml(SOURCE_TITLE[f.source] || f.source) + '</div></td>' +
    '<td>' + escapeHtml(f.message) + '</td>' +
    '<td>' + loc.join('') + '</td>' +
    '<td>' + escapeHtml((f.wcag || []).join(', ')) + '</td>' +
    '<td>' + escapeHtml(f.remediation) + '</td>' +
    '</tr>'
  );
}

function categorySection(report: IHtmlCheckReport, cat: HtmlCheckCategory): string {
  const items = report.findings.filter((f) => f.category === cat);
  const title = CATEGORY_TITLE[cat];
  const head = '<section aria-labelledby="cat-' + cat + '"><h2 id="cat-' + cat + '">' + escapeHtml(title) + '</h2>';
  if (cat === 'brand' && report.brandTokensSource === 'none') {
    return head + '<p>The brand check was not run because no site theme tokens were supplied.</p></section>';
  }
  if (!items.length) return head + '<p>No findings in this category. See the limitations above for what was not checked.</p></section>';
  return (
    head +
    '<table><caption>' + escapeHtml(title) + ' findings (' + items.length + ')</caption>' +
    '<thead><tr><th scope="col">Severity</th><th scope="col">Rule</th><th scope="col">Finding</th>' +
    '<th scope="col">Location</th><th scope="col">WCAG</th><th scope="col">How to fix</th></tr></thead><tbody>' +
    items.map(findingRow).join('') +
    '</tbody></table></section>'
  );
}

/** Self-contained, script-free HTML version of a check report. */
export function writeCheckReportHtml(report: IHtmlCheckReport): string {
  const s = report.subject;
  const title = 'HTML check report: ' + s.fileName;
  const checked: string[] = [];
  checked.push(
    'Accessibility, static rules on the page markup: ' + escapeHtml(A11Y_RULES.map((r) => r.id + ' (' + r.title + ')').join('; ')) + '.'
  );
  checked.push(
    report.axe.ran
      ? 'Accessibility, rendered audit with axe-core ' + escapeHtml(report.axe.version || '') + ' on a cleaned copy of the page: ' +
          escapeHtml(report.axe.violations || 0) + ' rule(s) failed, ' + escapeHtml(report.axe.incomplete || 0) + ' need a manual review.'
      : 'Accessibility, rendered audit with axe-core: DID NOT RUN' + (report.axe.error ? ' (' + escapeHtml(report.axe.error) + ')' : '') +
          '. This report has the static accessibility rules only; review the page with a screen reader or an accessibility checker before publishing.'
  );
  checked.push(
    report.brandTokensSource === 'none'
      ? 'Brand: not checked (no theme tokens).'
      : 'Brand, against the site theme tokens (' + escapeHtml(report.brandTokensSource) + '): ' + escapeHtml(BRAND_RULES.map((r) => r.id).join(', ')) + '.'
  );
  checked.push('HTML page sandbox: external references, code patterns, file size, and the platform library and LiveData manifests.');
  checked.push('Dynamic content created by the page’s own scripts: <strong>not evaluated</strong>.');

  const sm = report.summary;
  const parts = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    // Trusted constant without double quotes, written verbatim.
    '<meta http-equiv="Content-Security-Policy" content="' + CHECK_REPORT_CSP + '">',
    '<meta name="referrer" content="no-referrer">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>' + escapeHtml(title) + '</title>',
    '<style>' + STYLE + '</style>',
    '</head>',
    '<body>',
    '<header><h1>' + escapeHtml(title) + '</h1>',
    '<p>Generated ' + escapeHtml(report.generatedAt) + ' (contracts ' + escapeHtml(report.contractsVersion) + ').</p>',
    '</header>',
    '<main>',
    '<section aria-labelledby="scope"><h2 id="scope">What was checked</h2>',
    '<p>File <code>' + escapeHtml(s.fileName) + '</code>' +
      (s.url ? ' at <code>' + escapeHtml(s.url) + '</code>' : '') +
      ', ' + escapeHtml(s.sizeBytes) + ' bytes, source: ' + escapeHtml(s.source) + '.</p>',
    list(checked),
    '<div class="notice"><p><strong>Limitations.</strong> This check does not prove that the page is accessible, on brand or will work as an HTML page. A clean result means only that these rules found nothing.</p>' +
      list(report.limitations.map((l) => escapeHtml(l.text))) +
      '</div>',
    '<p class="notice personal"><strong>This report contains excerpts of the checked page. Keep it within your Microsoft 365 tenant.</strong></p>',
    '</section>',
    '<section aria-labelledby="summary"><h2 id="summary">Summary</h2>',
    '<table><caption>Findings by category and severity (total ' + escapeHtml(sm.total) + ')</caption>',
    '<thead><tr><th scope="col">Category</th><th scope="col">High</th><th scope="col">Medium</th><th scope="col">Low</th><th scope="col">Info</th></tr></thead><tbody>',
    countsRow('Accessibility', sm.accessibility),
    countsRow('Brand', sm.brand),
    countsRow('HTML page sandbox', sm.sandbox),
    '</tbody></table></section>',
    categorySection(report, 'accessibility'),
    categorySection(report, 'brand'),
    categorySection(report, 'sandbox'),
    '</main>',
    '<footer><p>Classic to HTML Pages, HTML Toolkit pre-publish check. Severity guide: high blocks use or access for some people; medium should be fixed before publishing; low and info are advice.</p></footer>',
    '</body>',
    '</html>',
    ''
  ];
  return parts.join('\n');
}

/** Canonical JSON for a check report (2-space indent; JSON.stringify escapes control characters). */
export function writeCheckReportJson(report: IHtmlCheckReport): string {
  return JSON.stringify(report, undefined, 2);
}
