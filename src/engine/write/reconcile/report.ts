/**
 * Reconciliation report for one wave (WS-I): self-contained, script-free HTML with a restrictive
 * Content-Security-Policy. Every string is escaped with escapeHtml; URLs are shown as text, never
 * as links (as Round 1, D-022). The report opens with a coverage statement and the keep in-tenant label.
 */
import type { IConversionRun, IConversionWave, IPageConversionResult, IReconciliationCheck, WriteReconciliationReport } from '../../../contracts';
import { escapeHtml } from '../../report/escape';
import { redirectEntries } from './redirectMap';
import { summariseWave } from './summariseWave';
import { NO_AUTOMATIC_REDIRECTS, REPORT_TEXT as T, STATUS_LABELS } from './strings';

export const RECONCILIATION_REPORT_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

const STYLE = [
  'body{font-family:"Segoe UI",system-ui,-apple-system,sans-serif;color:#1b1b1b;background:#fff;margin:0;line-height:1.5}',
  'header,main{max-width:1200px;margin:0 auto;padding:0 1rem}',
  'h1,h2,h3{color:#0b3a6e;line-height:1.25}',
  'h2{border-bottom:2px solid #0b3a6e;padding-bottom:.25rem;margin-top:2rem}',
  'table{border-collapse:collapse;width:100%;margin:.5rem 0 1.5rem;font-size:.9rem}',
  'th,td{border:1px solid #6b6b6b;padding:.25rem .4rem;text-align:left;vertical-align:top}',
  'thead th{background:#e8eef6}',
  'caption{text-align:left;font-weight:600;padding:.25rem 0}',
  '.num{text-align:right}',
  '.url{overflow-wrap:anywhere;word-break:break-word;font-family:Consolas,"Courier New",monospace;font-size:.85em}',
  '.notice{border:2px solid #0b3a6e;background:#eef3fa;padding:.5rem 1rem;margin:1rem 0}',
  '.outcome-fail{color:#a4262c;font-weight:600}',
  '.outcome-note{color:#8a4b00;font-weight:600}',
  '.outcome-pass{color:#107c10;font-weight:600}',
  '@media (forced-colors:active){.notice,th,td{border-color:CanvasText}thead th{background:Canvas}}',
  '@media print{thead{display:table-header-group}tr{break-inside:avoid}.notice{background:#fff}}'
].join('\n');

/** Escapes a template and fills {placeholders} with escaped values. */
function fill(template: string, vals: Record<string, unknown>): string {
  return escapeHtml(template).replace(/\{(\w+)\}/g, (m: string, k: string) =>
    Object.prototype.hasOwnProperty.call(vals, k) ? escapeHtml(vals[k]) : m
  );
}

function url(u: unknown): string {
  const t = escapeHtml(u);
  return t ? '<span class="url">' + t + '</span>' : '';
}

function status(s: unknown): string {
  const k = typeof s === 'string' ? s : '';
  return escapeHtml(Object.prototype.hasOwnProperty.call(STATUS_LABELS, k) ? STATUS_LABELS[k] : k);
}

/** Outcome class names come from a fixed set; anything else gets no class. */
function outcomeClass(o: unknown): string {
  return o === 'pass' || o === 'note' || o === 'fail' ? ' class="outcome-' + o + '"' : '';
}

function reconStatusClass(s: unknown): string {
  return s === 'pass' ? outcomeClass('pass') : s === 'pass-with-notes' ? outcomeClass('note') : s === 'fail' ? outcomeClass('fail') : '';
}

function page(title: string, body: string): string {
  return (
    '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
    '<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(RECONCILIATION_REPORT_CSP) + '">\n' +
    '<meta name="referrer" content="no-referrer">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' + escapeHtml(title) + '</title>\n<style>\n' + STYLE + '\n</style>\n</head>\n<body>\n' +
    body +
    '</body>\n</html>\n'
  );
}

function checksTable(r: IPageConversionResult, idx: number): string {
  const rec = r.reconciliation;
  const heading = '<h3 id="page-' + idx + '">' + escapeHtml(r.sourceUrl) + '</h3>\n';
  if (!rec) return heading + '<p>' + escapeHtml(T.noChecks) + '</p>\n';
  const rows = (rec.checks || []).map(
    (c: IReconciliationCheck) =>
      '<tr><th scope="row">' + escapeHtml(c.label) + ' <span class="url">(' + escapeHtml(c.id) + ')</span></th>' +
      '<td' + outcomeClass(c.outcome) + '>' + status(c.outcome) + '</td>' +
      '<td>' + escapeHtml(c.expected) + '</td>' +
      '<td>' + escapeHtml(c.found) + '</td>' +
      '<td>' + escapeHtml(c.reason && c.reason.text) + '</td></tr>'
  );
  return (
    heading +
    '<p>' + escapeHtml(T.colReconciliation) + ': <span' + reconStatusClass(rec.status) + '>' + status(rec.status) + '</span>. ' +
    escapeHtml(T.colTarget) + ': ' + url(rec.targetUrl) + '</p>\n' +
    '<table>\n<caption>' + fill(T.checksCaption, { page: r.sourceUrl }) + '</caption>\n<thead><tr>' +
    '<th scope="col">' + escapeHtml(T.colCheck) + '</th><th scope="col">' + escapeHtml(T.colOutcome) + '</th>' +
    '<th scope="col">' + escapeHtml(T.colExpected) + '</th><th scope="col">' + escapeHtml(T.colFound) + '</th>' +
    '<th scope="col">' + escapeHtml(T.colReason) + '</th></tr></thead>\n<tbody>\n' +
    rows.join('\n') +
    '\n</tbody>\n</table>\n'
  );
}

function notesCell(r: IPageConversionResult): string {
  const texts: string[] = [];
  (r.conversionNotes || []).forEach((n) => n && texts.push(n.text));
  if (r.refusal) texts.unshift('Refusal reason: ' + r.refusal);
  if (!texts.length) return '';
  return '<ul>' + texts.map((t) => '<li>' + escapeHtml(t) + '</li>').join('') + '</ul>';
}

export const writeReconciliationReport: WriteReconciliationReport = (run: IConversionRun, waveId: string): string => {
  const wave: IConversionWave | undefined = ((run && run.waves) || []).filter((w) => w.waveId === waveId)[0];
  const header =
    '<header>\n<h1>' + escapeHtml(T.title) + '</h1>\n' +
    '<p class="notice" role="note"><strong>' + escapeHtml(T.keepInTenant) + '</strong></p>\n</header>\n';
  if (!wave) {
    return page(
      T.title,
      header + '<main>\n<h2>' + escapeHtml(T.coverageHeading) + '</h2>\n<p>' +
        fill(T.waveNotFound, { waveId, runId: run && run.runId }) + '</p>\n</main>\n'
    );
  }
  const results = wave.results || [];
  const summary = summariseWave(wave);
  const notStarted = results.filter((r) => r.status === 'not-started').length;
  const coverage =
    '<h2>' + escapeHtml(T.coverageHeading) + '</h2>\n' +
    '<p>' + fill(T.coverage, {
      index: wave.index,
      runId: run.runId,
      total: results.length,
      created: summary.created,
      skipped: summary.skipped,
      refused: summary.refused,
      failed: summary.failed,
      cancelled: summary.cancelled,
      notStarted
    }) + '</p>\n' +
    '<p>' + fill(T.reconciliationCoverage, summary.reconciliation as unknown as Record<string, unknown>) + '</p>\n' +
    '<p>' + escapeHtml(summary.message.text) + '</p>\n' +
    '<p>' + escapeHtml(T.limits) + '</p>\n' +
    '<p>' + escapeHtml(T.draftNote) + '</p>\n';

  const pageRows = results.map(
    (r, i) =>
      '<tr><th scope="row">' + url(r.sourceUrl) + '</th>' +
      '<td>' + url(r.targetUrl || (r.created && r.created.url)) + '</td>' +
      '<td>' + status(r.status) + '</td>' +
      '<td' + reconStatusClass(r.reconciliation && r.reconciliation.status) + '>' +
      (r.reconciliation ? '<a href="#page-' + i + '">' + status(r.reconciliation.status) + '</a>' : '') + '</td>' +
      '<td>' + notesCell(r) + '</td></tr>'
  );
  const pagesTable =
    '<h2>' + escapeHtml(T.pagesHeading) + '</h2>\n<table>\n<caption>' + escapeHtml(T.pagesCaption) + '</caption>\n<thead><tr>' +
    '<th scope="col">' + escapeHtml(T.colPage) + '</th><th scope="col">' + escapeHtml(T.colTarget) + '</th>' +
    '<th scope="col">' + escapeHtml(T.colStatus) + '</th><th scope="col">' + escapeHtml(T.colReconciliation) + '</th>' +
    '<th scope="col">' + escapeHtml(T.colNotes) + '</th></tr></thead>\n<tbody>\n' +
    pageRows.join('\n') + '\n</tbody>\n</table>\n';

  const checks = '<h2>' + escapeHtml(T.checksHeading) + '</h2>\n' + results.map((r, i) => (r.status === 'created' ? checksTable(r, i) : '')).join('');

  const entries = redirectEntries(run, wave.finishedAt || wave.startedAt || run.createdAt, waveId);
  const redirects =
    '<h2>' + escapeHtml(T.redirectsHeading) + '</h2>\n' +
    (entries.length
      ? '<table>\n<caption>' + escapeHtml(T.redirectsCaption) + '</caption>\n<thead><tr>' +
        '<th scope="col">' + escapeHtml(T.colOld) + '</th><th scope="col">' + escapeHtml(T.colNew) + '</th>' +
        '<th scope="col">' + escapeHtml(T.colCreated) + '</th></tr></thead>\n<tbody>\n' +
        entries
          .map((e) => '<tr><th scope="row">' + url(e.oldUrl) + '</th><td>' + url(e.newUrl) + '</td><td>' + escapeHtml(e.createdAt) + '</td></tr>')
          .join('\n') +
        '\n</tbody>\n</table>\n'
      : '<p>' + escapeHtml(T.noRedirects) + '</p>\n') +
    '<p>' + escapeHtml(NO_AUTOMATIC_REDIRECTS) + '</p>\n';

  return page(
    T.title,
    header + '<main>\n' + coverage + pagesTable + checks + redirects +
      '<p>' + fill(T.generated, { runId: run.runId, waveId: wave.waveId }) + '</p>\n</main>\n'
  );
};
