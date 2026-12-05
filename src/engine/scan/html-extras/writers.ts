/**
 * Writers for the HTML page report extras (WS-N): extra CSV files (formula-injection safe, via toCsv)
 * and an escaped HTML fragment that the main agent splices into the Round 1 HTML report.
 * Creator names are personal data (A10): both outputs label them "keep in-tenant".
 */
import type { IHtmlReportExtras } from '../../../contracts';
import { escapeHtml, toCsv } from '../../report/escape';

export const HTML_EXTRAS_CSV_FILE_NAMES = [
  'html-pages-checks.csv',
  'html-pages-by-creator.csv',
  'html-pages-will-not-render.csv'
] as const;

const SEP = ' | ';
export const PERSONAL_DATA_NOTICE =
  'Contains the names of people who created pages (personal data). Keep this report within your Microsoft 365 tenant.';

/** File name -> CSV text for the three extra CSV files. */
export function writeHtmlExtrasCsv(extras: IHtmlReportExtras): Record<string, string> {
  const checks = toCsv(
    [
      'page_url',
      'checked_at',
      'accessibility_high',
      'accessibility_medium',
      'accessibility_low',
      'accessibility_info',
      'brand_high',
      'brand_medium',
      'brand_low',
      'brand_info'
    ],
    extras.checked.map((c) => [
      c.pageUrl,
      c.checkedAt,
      c.accessibility.high,
      c.accessibility.medium,
      c.accessibility.low,
      c.accessibility.info,
      c.brand.high,
      c.brand.medium,
      c.brand.low,
      c.brand.info
    ])
  );
  const byCreatorRows: unknown[][] = [];
  extras.byCreator.forEach((g) => g.pageUrls.forEach((u) => byCreatorRows.push([g.creator, g.pageUrls.length, u])));
  // A10: the personal-data label travels with the file as its last record.
  byCreatorRows.push(['Note', '', PERSONAL_DATA_NOTICE]);
  const byCreator = toCsv(['creator', 'creator_page_count', 'page_url'], byCreatorRows);
  const wnr = toCsv(
    ['page_url', 'reason_rule_ids', 'reasons'],
    extras.willNotRender.map((w) => [w.pageUrl, w.reasons.map((r) => r.ruleId).join(SEP), w.reasons.map((r) => r.text).join(SEP)])
  );
  return {
    'html-pages-checks.csv': checks,
    'html-pages-by-creator.csv': byCreator,
    'html-pages-will-not-render.csv': wnr
  };
}

function cell(v: unknown, cls?: string): string {
  return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + escapeHtml(v) + '</td>';
}

function url(u: unknown): string {
  return '<td><span class="url">' + escapeHtml(u) + '</span></td>';
}

/** HTML fragment (escaped, no script, no links) with the three extras sections. */
export function writeHtmlExtrasSection(extras: IHtmlReportExtras): string {
  const out: string[] = [];
  out.push('<section id="html-extras" aria-labelledby="html-extras-h"><h2 id="html-extras-h">HTML pages: checks, creators and rendering</h2>');

  out.push('<h3>Pages that will not render correctly</h3>');
  if (extras.willNotRender.length) {
    out.push(
      '<p>These pages use something the HTML page sandbox is expected to block. Reasons are based on the scan; some rely on behaviour Microsoft has not documented and say so.</p>' +
        '<table><caption>Pages expected not to render correctly (' + escapeHtml(extras.willNotRender.length) + ')</caption>' +
        '<thead><tr><th scope="col">Page</th><th scope="col">Reasons</th></tr></thead><tbody>' +
        extras.willNotRender
          .map(
            (w) =>
              '<tr>' + url(w.pageUrl) + '<td><ul class="reasons">' + w.reasons.map((r) => '<li>' + escapeHtml(r.text) + '</li>').join('') + '</ul></td></tr>'
          )
          .join('') +
        '</tbody></table>'
    );
  } else {
    out.push('<p>No scanned page showed a known sandbox blocker. Pages that build content with scripts may still behave differently; test before publishing.</p>');
  }

  out.push('<h3>Pre-publish check results</h3>');
  if (extras.checked.length) {
    out.push(
      '<table><caption>Pages with a pre-publish check (' + escapeHtml(extras.checked.length) + ')</caption>' +
        '<thead><tr><th scope="col">Page</th><th scope="col">Checked</th>' +
        '<th scope="col">Accessibility high</th><th scope="col">Accessibility medium</th><th scope="col">Accessibility low</th>' +
        '<th scope="col">Brand low</th><th scope="col">Brand info</th></tr></thead><tbody>' +
        extras.checked
          .map(
            (c) =>
              '<tr>' + url(c.pageUrl) + cell(c.checkedAt) + cell(c.accessibility.high, 'num') + cell(c.accessibility.medium, 'num') +
              cell(c.accessibility.low, 'num') + cell(c.brand.low, 'num') + cell(c.brand.info, 'num') + '</tr>'
          )
          .join('') +
        '</tbody></table>'
    );
  } else {
    out.push('<p>No pre-publish checks have been run for the scanned pages.</p>');
  }

  out.push('<h3>Pages by creator</h3>');
  out.push('<p class="notice personal"><strong>' + escapeHtml(PERSONAL_DATA_NOTICE) + '</strong></p>');
  if (extras.byCreator.length) {
    out.push(
      '<table><caption>HTML pages by creator (' + escapeHtml(extras.byCreator.length) + ' creators)</caption>' +
        '<thead><tr><th scope="col">Creator</th><th scope="col">Pages</th><th scope="col">Page addresses</th></tr></thead><tbody>' +
        extras.byCreator
          .map(
            (g) =>
              '<tr><th scope="row">' + escapeHtml(g.creator) + '</th>' + cell(g.pageUrls.length, 'num') +
              '<td><ul class="reasons">' + g.pageUrls.map((u) => '<li><span class="url">' + escapeHtml(u) + '</span></li>').join('') + '</ul></td></tr>'
          )
          .join('') +
        '</tbody></table>'
    );
  } else {
    out.push('<p>No HTML pages were found.</p>');
  }
  out.push('</section>');
  return out.join('\n');
}
