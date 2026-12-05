/**
 * Self-contained HTML assessment report (A5, A6, A10).
 * Inline style only, no script, no external resources, a restrictive Content-Security-Policy,
 * and every tenant-derived string escaped with escapeHtml. URLs are shown as text, never as links.
 */
import type {
  IAssessmentResult,
  IPersonRef,
  IReason,
  IScanRun,
  ISiteCoverage,
  WriteHtmlReport
} from '../../contracts';
import { RETIREMENT_DATES } from '../shared/constants';
import { escapeHtml } from './escape';
import { formatHours, formatLongDate, formatMoney } from './format';
import { REPORT_STRINGS as S } from './strings';
import { noSitesScanned } from './coverage';

export const REPORT_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

const STYLE = [
  'body{font-family:"Segoe UI",system-ui,-apple-system,sans-serif;color:#1b1b1b;background:#fff;margin:0;line-height:1.5}',
  'header,main,footer{max-width:1200px;margin:0 auto;padding:0 1rem}',
  'h1,h2,h3{color:#0b3a6e;line-height:1.25}',
  'h2{border-bottom:2px solid #0b3a6e;padding-bottom:.25rem;margin-top:2rem}',
  'table{border-collapse:collapse;width:100%;margin:.5rem 0 1.5rem;font-size:.9rem}',
  'th,td{border:1px solid #6b6b6b;padding:.25rem .4rem;text-align:left;vertical-align:top}',
  'thead th{background:#e8eef6}',
  'tbody th{font-weight:600}',
  'caption{text-align:left;font-weight:600;padding:.25rem 0;color:#1b1b1b}',
  '.num{text-align:right;white-space:nowrap}',
  '.url{overflow-wrap:anywhere;word-break:break-word;font-family:Consolas,"Courier New",monospace;font-size:.85em}',
  '.notice{border:2px solid #8a4b00;background:#fff4e5;padding:.5rem 1rem;margin:1rem 0}',
  '.notice.incomplete{border-color:#a4262c;background:#fde7e9}',
  '.notice.personal{border-color:#0b3a6e;background:#eef3fa}',
  'ul.reasons{margin:0;padding-left:1.1rem}',
  '.skip{position:absolute;left:-10000px}',
  '.skip:focus{position:static}',
  '@media (forced-colors:active){.notice,th,td{border-color:CanvasText}thead th{background:Canvas}}',
  '@media print{.skip{display:none}body{font-size:10pt}thead{display:table-header-group}tr{break-inside:avoid}' +
    'h2{break-after:avoid}.notice{background:#fff}}'
].join('\n');

type Vals = Record<string, unknown>;

/** Escapes a strings-table template and fills {placeholders} with escaped values. */
function fill(template: string, vals?: Vals): string {
  return escapeHtml(template).replace(/\{(\w+)\}/g, (m: string, k: string) =>
    vals && Object.prototype.hasOwnProperty.call(vals, k) ? escapeHtml(vals[k]) : m
  );
}

function label(map: Record<string, string>, key: unknown): string {
  const k = typeof key === 'string' ? key : String(key);
  return escapeHtml(Object.prototype.hasOwnProperty.call(map, k) ? map[k] : k);
}

function url(u: unknown): string {
  const t = escapeHtml(u);
  return t ? '<span class="url">' + t + '</span>' : '';
}

function person(p: IPersonRef | undefined): string {
  return p ? escapeHtml(p.displayName || p.login || '') : '';
}

function reasons(list: IReason[] | undefined, extra?: string): string {
  const items = (list || []).map((r) => '<li>' + escapeHtml(r.text) + '</li>');
  if (extra) items.push('<li>' + escapeHtml(extra) + '</li>');
  return items.length ? '<ul class="reasons">' + items.join('') + '</ul>' : '';
}

function joined(values: Array<string | undefined> | undefined): string {
  return escapeHtml((values || []).filter((v) => !!v).join(', '));
}

function num(v: unknown): string {
  return typeof v === 'number' && isFinite(v) ? escapeHtml(String(v)) : '';
}

interface ICol {
  head: string;
  numeric?: boolean;
}

/** Table with caption and scoped headers. Cells are already-escaped HTML. First cell is a row header. */
function table(caption: string, cols: ICol[], rows: string[][]): string {
  const head =
    '<thead><tr>' +
    cols
      .map((c) => '<th scope="col"' + (c.numeric ? ' class="num"' : '') + '>' + escapeHtml(c.head) + '</th>')
      .join('') +
    '</tr></thead>';
  const body =
    '<tbody>' +
    rows
      .map(
        (r) =>
          '<tr>' +
          r
            .map((cell, i) => {
              const cls = cols[i] && cols[i].numeric ? ' class="num"' : '';
              return i === 0
                ? '<th scope="row"' + cls + '>' + cell + '</th>'
                : '<td' + cls + '>' + cell + '</td>';
            })
            .join('') +
          '</tr>'
      )
      .join('') +
    '</tbody>';
  return '<table><caption>' + escapeHtml(caption) + '</caption>' + head + body + '</table>';
}

function para(html: string, cls?: string): string {
  return '<p' + (cls ? ' class="' + cls + '"' : '') + '>' + html + '</p>';
}

function section(id: string, heading: string, body: string): string {
  return (
    '<section id="' +
    id +
    '" aria-labelledby="' +
    id +
    '-h"><h2 id="' +
    id +
    '-h">' +
    escapeHtml(heading) +
    '</h2>' +
    body +
    '</section>'
  );
}

function siteKey(u: string): string {
  return String(u || '')
    .toLowerCase()
    .replace(/\/+$/, '');
}

interface ICoverageFacts {
  incomplete: boolean;
  inScope: number;
  /** F2: the run completed but no site was scanned (fully or partly), or nothing was in scope. */
  noSitesScanned: boolean;
}

function coverageFacts(
  run: IScanRun | undefined
): ICoverageFacts & { counts: Record<string, number>; notReached: number } {
  const counts: Record<string, number> = {
    scanned: 0,
    partial: 0,
    skipped: 0,
    'access-denied': 0,
    error: 0,
    cancelled: 0,
    other: 0
  };
  const sites: ISiteCoverage[] = (run && run.sites) || [];
  sites.forEach((s) => {
    if (Object.prototype.hasOwnProperty.call(counts, s.status)) counts[s.status]++;
    else counts.other++;
  });
  const declared =
    run && run.totals && typeof run.totals.sitesInScope === 'number' ? run.totals.sitesInScope : 0;
  const inScope = Math.max(declared, sites.length);
  const notReached = inScope - sites.length;
  const incomplete =
    !run ||
    run.status !== 'completed' ||
    notReached > 0 ||
    counts.scanned !== sites.length ||
    sites.length === 0;
  return { counts, notReached, inScope, incomplete, noSitesScanned: noSitesScanned(run) };
}

function coverageSection(r: IAssessmentResult, facts: ReturnType<typeof coverageFacts>): string {
  const run = r.run;
  const c = facts.counts;
  let body = facts.noSitesScanned
    ? para('<strong>' + fill(S.coverageNoSitesScanned) + '</strong>', 'notice incomplete')
    : '';
  body += para(
    fill(S.coverageCounts, {
      inScope: facts.inScope,
      scanned: c.scanned,
      partial: c.partial,
      skipped: c.skipped,
      denied: c['access-denied'],
      error: c.error + c.other,
      cancelled: c.cancelled,
      notReached: facts.notReached
    })
  );
  body += facts.incomplete
    ? para('<strong>' + fill(S.coverageIncomplete) + '</strong>', 'notice incomplete')
    : para(fill(S.coverageAllScanned), 'notice');
  if (run) {
    body += para(
      fill(S.coverageRunStatus, {
        status: Object.prototype.hasOwnProperty.call(S.status, run.status)
          ? S.status[run.status]
          : run.status,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt || S.notAvailable,
        pages: run.totals ? run.totals.pagesInspected : ''
      })
    );
    const scope = run.settings && run.settings.scope;
    body += para(fill(scope && scope.mode === 'tenant' ? S.coverageScopeTenant : S.coverageScopeSites));
    if (run.runAs && (run.runAs.displayName || run.runAs.login)) {
      body += para(fill(S.coverageRunAs, { runAs: run.runAs.displayName || run.runAs.login }));
    }
  }
  const sites = (run && run.sites) || [];
  body += table(
    S.coverageSitesCaption,
    [
      { head: S.col.site },
      { head: S.col.siteTitle },
      { head: S.col.status },
      { head: S.col.discoveredBy },
      { head: S.col.pages, numeric: true },
      { head: S.col.findings, numeric: true },
      { head: S.col.reasons }
    ],
    sites.map((s) => [
      url(s.siteUrl),
      escapeHtml(s.title),
      label(S.status, s.status),
      escapeHtml(s.discoveredBy),
      num(s.pagesInspected),
      num(s.findingsCount),
      reasons(s.reasons, s.customScript && s.customScript.detail ? s.customScript.detail : undefined)
    ])
  );
  body += '<h3>' + escapeHtml(S.coverageLimitationsHeading) + '</h3>';
  const lims = (run && run.limitations) || [];
  const items = lims.map((l) => '<li>' + escapeHtml(l.text) + '</li>');
  items.push('<li>' + fill(S.coveragePermissionsNote) + '</li>');
  if (lims.length === 0) items.unshift('<li>' + fill(S.coverageNoLimitations) + '</li>');
  body += '<ul>' + items.join('') + '</ul>';
  return section('coverage', S.coverageHeading, body);
}

function summarySection(r: IAssessmentResult, facts: ICoverageFacts): string {
  const cs = r.costSummary;
  if (!cs) return section('summary', S.summaryHeading, para(fill(S.summaryNoCost)));
  const card = r.rateCard;
  const cur = cs.currency;
  let body = '';
  if (cs.provisional || (card && card.calibrate)) {
    body += para(
      '<strong>' + fill(S.summaryProvisional, { name: card ? card.name : cs.rateCardId }) + '</strong>',
      'notice'
    );
  }
  if (facts.incomplete) body += para(fill(S.summaryIncompleteCost), 'notice incomplete');
  const subtotal = Math.round((cs.totalAmount - cs.contingencyAmount) * 100) / 100;
  const contingencyLabel =
    card && typeof card.contingencyPercent === 'number'
      ? fill(S.summaryContingency, { percent: card.contingencyPercent })
      : fill(S.summaryContingencyNoPercent);
  const rows: string[][] = [
    [fill(S.summaryAssessmentFee, { sites: facts.inScope }), escapeHtml(formatMoney(cs.assessmentFee, cur))],
    [fill(S.summaryWorkItems), num((r.workItems || []).length)],
    [fill(S.summaryHours), escapeHtml(formatHours(cs.totalHours))],
    [fill(S.summarySubtotal), escapeHtml(formatMoney(subtotal, cur))],
    [contingencyLabel, escapeHtml(formatMoney(cs.contingencyAmount, cur))],
    [fill(S.summaryConversionTotal), '<strong>' + escapeHtml(formatMoney(cs.totalAmount, cur)) + '</strong>']
  ];
  body += table(S.summaryCaption, [{ head: S.col.item }, { head: S.col.value, numeric: true }], rows);
  if (card) {
    body += para(
      fill(S.summaryRateCard, {
        name: card.name,
        id: card.id,
        currency: card.currency,
        rate: formatMoney(card.hourlyRate, '')
      })
    );
  }
  body += table(
    S.byDispositionCaption,
    [
      { head: S.col.disposition },
      { head: S.col.items, numeric: true },
      { head: S.col.hours, numeric: true },
      { head: S.col.amount, numeric: true }
    ],
    (cs.byDisposition || []).map((d) => [
      label(S.disposition, d.disposition),
      num(d.itemCount),
      escapeHtml(formatHours(d.hours)),
      escapeHtml(formatMoney(d.amount, cur))
    ])
  );
  return section('summary', S.summaryHeading, body);
}

function perSiteSection(r: IAssessmentResult): string {
  const cs = r.costSummary;
  if (!cs || !cs.bySite || cs.bySite.length === 0)
    return section('per-site', S.perSiteHeading, para(fill(cs ? S.perSiteNone : S.summaryNoCost)));
  const titles: Record<string, string | undefined> = {};
  ((r.run && r.run.sites) || []).forEach((s) => (titles[siteKey(s.siteUrl)] = s.title));
  const body = table(
    S.perSiteCaption,
    [
      { head: S.col.site },
      { head: S.col.siteTitle },
      { head: S.col.items, numeric: true },
      { head: S.col.hours, numeric: true },
      { head: S.col.amount, numeric: true }
    ],
    cs.bySite.map((b) => [
      url(b.siteUrl),
      escapeHtml(titles[siteKey(b.siteUrl)]),
      num(b.itemCount),
      escapeHtml(formatHours(b.hours)),
      escapeHtml(formatMoney(b.amount, cs.currency))
    ])
  );
  return section('per-site', S.perSiteHeading, body);
}

function workListSection(r: IAssessmentResult): string {
  const items = r.workItems || [];
  if (items.length === 0) return section('work-list', S.workListHeading, para(fill(S.workListNone)));
  const body = table(
    S.workListCaption,
    [
      { head: S.col.title },
      { head: S.col.page },
      { head: S.col.subject },
      { head: S.col.disposition },
      { head: S.col.complexity },
      { head: S.col.reasons },
      { head: S.col.hours, numeric: true },
      { head: S.col.amount, numeric: true }
    ],
    items.map((w) => [
      escapeHtml(w.title),
      url(w.pageUrl || w.siteUrl),
      escapeHtml(w.subject),
      label(S.disposition, w.disposition),
      escapeHtml(w.complexity),
      reasons(w.reasons, w.dataSourceNote),
      w.estimate ? escapeHtml(formatHours(w.estimate.hours)) : '',
      w.estimate ? escapeHtml(formatMoney(w.estimate.amount, w.estimate.currency)) : ''
    ])
  );
  return section('work-list', S.workListHeading, body);
}

function classicSection(r: IAssessmentResult): string {
  const pages = r.classicPages || [];
  const scripts = r.scriptCustomisations || [];
  const pubs = r.publishingSites || [];
  let body = pages.length
    ? table(
        S.classicPagesCaption,
        [
          { head: S.col.title },
          { head: S.col.page },
          { head: S.col.pageType },
          { head: S.col.layout },
          { head: S.col.webParts, numeric: true },
          { head: S.col.scripts, numeric: true },
          { head: S.col.author },
          { head: S.col.editor },
          { head: S.col.modified }
        ],
        pages.map((p) => [
          escapeHtml(p.title || p.location.serverRelativeUrl || ''),
          url(p.location.pageUrl),
          escapeHtml(p.pageType),
          escapeHtml(p.layoutHint || (p.pageLayout ? p.pageLayout.name || p.pageLayout.url : '')),
          num((p.webParts || []).length),
          num((p.scriptFindingIds || []).length),
          person(p.author),
          person(p.editor),
          escapeHtml(p.modified)
        ])
      )
    : para(fill(S.classicPagesNone));
  body += scripts.length
    ? table(
        S.scriptsCaption,
        [
          { head: S.col.page },
          { head: S.col.carrier },
          { head: S.col.webPart },
          { head: S.col.profile },
          { head: S.col.length, numeric: true },
          { head: S.col.libraries },
          { head: S.col.hosts },
          { head: S.col.signals }
        ],
        scripts.map((s) => [
          url(s.location.pageUrl || s.linkedUrl || s.location.webUrl),
          escapeHtml(s.carrier),
          escapeHtml(s.webPartTitle),
          escapeHtml(s.profile ? s.profile.kind : ''),
          num(s.scriptLength),
          joined(s.profile ? s.profile.thirdPartyLibraries : []),
          joined(s.profile ? s.profile.externalHosts : []),
          reasons(s.profile ? s.profile.signals : [])
        ])
      )
    : para(fill(S.scriptsNone));
  body += pubs.length
    ? table(
        S.publishingCaption,
        [
          { head: S.col.site },
          { head: S.col.template },
          { head: S.col.retirementList },
          { head: S.col.publishingPages, numeric: true },
          { head: S.col.layoutsInUse },
          { head: S.col.reasons }
        ],
        pubs.map((p) => [
          url(p.location.webUrl),
          escapeHtml(p.webTemplate),
          fill(p.templateInRetirementList ? S.yes : S.no),
          num(p.publishingPageCount),
          joined(p.pageLayoutsInUse),
          reasons(p.notes)
        ])
      )
    : para(fill(S.publishingNone));
  return section('classic', S.classicHeading, body);
}

function htmlSection(r: IAssessmentResult): string {
  const pages = r.htmlPages || [];
  if (pages.length === 0) return section('html', S.htmlHeading, para(fill(S.htmlPagesNone)));
  let body = table(
    S.htmlPagesCaption,
    [
      { head: S.col.fileName },
      { head: S.col.page },
      { head: S.col.risk },
      { head: S.col.dependencies, numeric: true },
      { head: S.col.sandboxIncompatible, numeric: true },
      { head: S.col.allowList, numeric: true },
      { head: S.col.reasons },
      { head: S.col.author },
      { head: S.col.modified }
    ],
    pages.map((h) => {
      const deps = h.dependencies || [];
      return [
        escapeHtml(h.title ? h.fileName + ' (' + h.title + ')' : h.fileName),
        url(h.location.pageUrl),
        label(S.risk, h.risk),
        num(deps.length),
        num(deps.filter((d) => d.sandboxIncompatible).length),
        num(deps.filter((d) => d.needsAllowList).length),
        reasons(h.riskReasons),
        person(h.author),
        escapeHtml(h.modified)
      ];
    })
  );
  const depRows: string[][] = [];
  pages.forEach((h) =>
    (h.dependencies || []).forEach((d) =>
      depRows.push([
        escapeHtml(h.fileName),
        escapeHtml(d.kind),
        url(d.reference),
        escapeHtml(d.originClass),
        fill(d.sandboxIncompatible ? S.yes : S.no),
        escapeHtml(d.reason ? d.reason.text : '')
      ])
    )
  );
  body += depRows.length
    ? table(
        S.htmlDepsCaption,
        [
          { head: S.col.fileName },
          { head: S.col.kind },
          { head: S.col.reference },
          { head: S.col.origin },
          { head: S.col.sandboxIncompatible },
          { head: S.col.reason }
        ],
        depRows
      )
    : para(fill(S.htmlDepsNone));
  return section('html', S.htmlHeading, body);
}

function retirementSection(): string {
  const body =
    para(fill(S.retirementPhase1, { date: formatLongDate(RETIREMENT_DATES.publishingCreationBlocked) })) +
    para(fill(S.retirementPhase2, { date: formatLongDate(RETIREMENT_DATES.classicPagesReadOnly) })) +
    para('<strong>' + fill(S.retirementNotDeleted) + '</strong>') +
    para(fill(S.retirementSource));
  return section('retirement', S.retirementHeading, body);
}

/** Complete, self-contained, script-free HTML document. Sections follow the order required by A5 and A10. */
export const writeHtmlReport: WriteHtmlReport = (
  result: IAssessmentResult,
  options?: { title?: string; extrasSection?: string }
): string => {
  const title = (options && options.title) || S.defaultTitle;
  const facts = coverageFacts(result.run);
  const parts = [
    '<!DOCTYPE html>',
    '<html lang="' + escapeHtml(S.lang) + '">',
    '<head>',
    '<meta charset="utf-8">',
    // Trusted constant without double quotes, written verbatim.
    '<meta http-equiv="Content-Security-Policy" content="' + REPORT_CSP + '">',
    '<meta name="referrer" content="no-referrer">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>' + escapeHtml(title) + '</title>',
    '<style>' + STYLE + '</style>',
    '</head>',
    '<body>',
    '<a class="skip" href="#coverage">' + fill(S.skipLink) + '</a>',
    '<header><h1>' + escapeHtml(title) + '</h1>',
    para(
      fill(S.generatedAt, {
        generatedAt: result.generatedAt,
        runId: result.run ? result.run.runId : '',
        contractsVersion: result.contractsVersion
      })
    ),
    '</header>',
    '<main>',
    coverageSection(result, facts),
    section(
      'personal-data',
      S.personalDataHeading,
      para('<strong>' + fill(S.personalDataLabel) + '</strong>', 'notice personal')
    ),
    summarySection(result, facts),
    perSiteSection(result),
    workListSection(result),
    classicSection(result),
    htmlSection(result),
    // Round 2 (WS-N): an already escaped fragment from writeHtmlExtrasSection, when supplied.
    ...(options && options.extrasSection ? [options.extrasSection] : []),
    retirementSection(),
    '</main>',
    '<footer>' + para(fill(S.footer)) + '</footer>',
    '</body>',
    '</html>',
    ''
  ];
  return parts.join('\n');
};
