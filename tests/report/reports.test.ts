import type { IAssessmentResult } from '../../src/contracts';
import {
  CSV_FILE_NAMES,
  REPORT_CSP,
  escapeCsvCell,
  escapeHtml,
  formatLongDate,
  formatMoney,
  neutraliseText,
  writeCsvReports,
  writeHtmlReport,
  writeJsonReport
} from '../../src/engine/report';
import { loadSample, parseCsv, schemaValidator } from './helpers';

const sample = loadSample();

function clone(r: IAssessmentResult): IAssessmentResult {
  return JSON.parse(JSON.stringify(r)) as IAssessmentResult;
}

describe('escaping', () => {
  it('escapes & < > " \' and backtick', () => {
    expect(escapeHtml('&<>"\'`')).toBe('&amp;&lt;&gt;&quot;&#39;&#96;');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(3)).toBe('3');
  });

  it('removes NUL and marks bidirectional controls', () => {
    expect(neutraliseText('a\u0000b')).toBe('ab');
    expect(neutraliseText('abc\u202etxt')).toBe('abc[U+202E]txt');
    expect(neutraliseText('tab\tline\r\n')).toBe('tab\tline\r\n');
  });

  it.each([
    ['=1+1', "'=1+1"],
    ['+cmd', "'+cmd"],
    ['-2', "'-2"],
    ['@SUM(1)', "'@SUM(1)"],
    ['\tx', "'\tx"],
    ['\rx', '"\'\rx"'],
    ['a,b', '"a,b"'],
    ['say "hi"', '"say ""hi"""'],
    ['line1\nline2', '"line1\nline2"'],
    ['=HYPERLINK("http://x")', '"\'=HYPERLINK(""http://x"")"'],
    ['plain', 'plain'],
    ['nul\u0000', 'nul']
  ])('CSV cell %j -> %j', (input, expected) => {
    expect(escapeCsvCell(input)).toBe(expected);
  });

  it('writes numbers and booleans as is', () => {
    expect(escapeCsvCell(-1.5)).toBe('-1.5');
    expect(escapeCsvCell(true)).toBe('true');
    expect(escapeCsvCell(undefined)).toBe('');
    expect(escapeCsvCell(NaN)).toBe('');
  });

  it('formats money and dates deterministically', () => {
    expect(formatMoney(1234567.5, 'AUD')).toBe('AUD 1,234,567.50');
    expect(formatMoney(0, 'AUD')).toBe('AUD 0.00');
    expect(formatLongDate('2027-03-01')).toBe('1 March 2027');
    expect(formatLongDate('2028-10-01')).toBe('1 October 2028');
  });
});

describe('JSON report', () => {
  const json = writeJsonReport(sample);

  it('matches the snapshot', () => {
    expect(json).toMatchSnapshot();
  });

  it('uses 2-space indentation and round-trips exactly', () => {
    expect(json.split('\n')[1]).toBe('  "schema": "classic-to-html-pages/assessment",');
    expect(JSON.parse(json)).toEqual(sample);
    expect(writeJsonReport(JSON.parse(json))).toBe(json);
  });

  it('validates against AssessmentResult.schema.json', () => {
    expect(schemaValidator('AssessmentResult')(JSON.parse(json)).errors).toBe('');
  });
});

describe('CSV reports', () => {
  const files = writeCsvReports(sample);

  it('produces every CSV file', () => {
    expect(Object.keys(files).sort()).toEqual(CSV_FILE_NAMES.slice().sort());
  });

  it.each(CSV_FILE_NAMES.map((n) => [n]))('%s matches the snapshot', (name) => {
    // Snapshot as lines (no BOM, no CR) so git line-ending conversion cannot alter the snapshot file.
    expect(files[name].slice(1).split('\r\n')).toMatchSnapshot();
  });

  it.each(CSV_FILE_NAMES.map((n) => [n]))('%s is UTF-8 with BOM, CRLF and rectangular', (name) => {
    const text = files[name];
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text.slice(-2)).toBe('\r\n');
    expect(text.replace(/\r\n/g, '')).not.toMatch(/(^|[^"])\n(?![^"]*")/);
    const rows = parseCsv(text);
    rows.forEach((r) => expect(r.length).toBe(rows[0].length));
  });

  it('has one row per item', () => {
    expect(parseCsv(files['worklist.csv']).length - 1).toBe(sample.workItems.length);
    expect(parseCsv(files['classic-pages.csv']).length - 1).toBe(sample.classicPages.length);
    expect(parseCsv(files['scripts.csv']).length - 1).toBe(sample.scriptCustomisations.length);
    expect(parseCsv(files['html-pages.csv']).length - 1).toBe(sample.htmlPages.length);
    const deps = sample.htmlPages.reduce((n, h) => n + h.dependencies.length, 0);
    expect(parseCsv(files['html-dependencies.csv']).length - 1).toBe(deps);
    expect(parseCsv(files['publishing-sites.csv']).length - 1).toBe(sample.publishingSites.length);
    expect(parseCsv(files['coverage.csv']).length - 1).toBe(sample.run.sites.length);
  });

  it('carries disposition, reasons, hours and amount in the work list', () => {
    const rows = parseCsv(files['worklist.csv']);
    const h = rows[0];
    const first = rows[1];
    const w = sample.workItems[0];
    expect(first[h.indexOf('disposition')]).toBe(w.disposition);
    expect(first[h.indexOf('reasons')]).toBe(w.reasons[0].text);
    expect(first[h.indexOf('hours')]).toBe(String(w.estimate!.hours));
    expect(first[h.indexOf('amount')]).toBe(w.estimate!.amount.toFixed(2));
  });
});

describe('HTML report', () => {
  const html = writeHtmlReport(sample);
  const doc = new DOMParser().parseFromString(html, 'text/html');

  it('matches the snapshot', () => {
    expect(html).toMatchSnapshot();
  });

  it('is a self-contained, script-free document with the CSP meta and a lang attribute', () => {
    expect(html.indexOf('<!DOCTYPE html>')).toBe(0);
    expect(html).toContain('<meta http-equiv="Content-Security-Policy" content="' + REPORT_CSP + '">');
    expect(REPORT_CSP).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"
    );
    expect(doc.documentElement.getAttribute('lang')).toBe('en');
    expect(html).not.toMatch(/<script/i);
    (html.match(/<[^>]*>/g) || []).forEach((tag) => expect(tag).not.toMatch(/https?:|\/\/|url\(/i));
    expect(html.match(/<style>[\s\S]*<\/style>/)![0]).not.toMatch(/@import|url\(/);
    expect(doc.querySelectorAll('link, img, iframe, object, embed').length).toBe(0);
    const hrefs = Array.prototype.map.call(doc.querySelectorAll('[href]'), (e: Element) =>
      e.getAttribute('href')
    ) as string[];
    expect(hrefs).toEqual(['#coverage']);
  });

  it('orders the sections as required, with coverage first', () => {
    const ids = Array.prototype.map.call(doc.querySelectorAll('main > section'), (s: Element) => s.id);
    expect(ids).toEqual([
      'coverage',
      'personal-data',
      'summary',
      'per-site',
      'work-list',
      'classic',
      'html',
      'retirement'
    ]);
    expect(html.indexOf('id="coverage"')).toBeLessThan(html.indexOf('id="summary"'));
  });

  it('has accessible landmarks, headings and table headers', () => {
    expect(doc.querySelectorAll('header, main, footer').length).toBe(3);
    expect(doc.querySelectorAll('h1').length).toBe(1);
    doc.querySelectorAll('section').forEach((s) => {
      const h = doc.getElementById(s.getAttribute('aria-labelledby') || '');
      expect(h && h.tagName).toBe('H2');
    });
    doc.querySelectorAll('table').forEach((t) => {
      expect(t.querySelector('caption')).not.toBeNull();
      t.querySelectorAll('thead th').forEach((th) => expect(th.getAttribute('scope')).toBe('col'));
      t.querySelectorAll('tbody th').forEach((th) => expect(th.getAttribute('scope')).toBe('row'));
    });
  });

  it('states the scan is incomplete and lists coverage counts, reasons and limitations', () => {
    const coverage = doc.getElementById('coverage')!.textContent || '';
    expect(coverage).toContain('This scan is incomplete.');
    expect(coverage).toContain(
      'Sites in scope: 3. Scanned: 1. Partial: 1. Skipped: 0. Access denied: 1. Error: 0.'
    );
    expect(coverage).toContain(
      'The scanning account has no access to this site (HTTP 403). Nothing was read.'
    );
    sample.run.limitations.forEach((l) => expect(coverage).toContain(l.text));
  });

  it('never claims completeness, even when every site was scanned', () => {
    const r = clone(sample);
    r.run.sites.forEach((s) => (s.status = 'scanned'));
    const text =
      new DOMParser().parseFromString(writeHtmlReport(r), 'text/html').getElementById('coverage')!
        .textContent || '';
    expect(text).not.toContain('This scan is incomplete.');
    expect(text).toContain('does not guarantee that every page was found');
  });

  it('treats a cancelled run or unreached sites as incomplete', () => {
    const r = clone(sample);
    r.run.sites.forEach((s) => (s.status = 'scanned'));
    r.run.status = 'cancelled';
    expect(writeHtmlReport(r)).toContain('This scan is incomplete.');
    const r2 = clone(sample);
    r2.run.sites = [r2.run.sites[0]];
    r2.run.totals.sitesInScope = 3;
    const t = writeHtmlReport(r2);
    expect(t).toContain('This scan is incomplete.');
    expect(t).toContain('Not reached: 2.');
  });

  it('F2: a completed run with no site scanned says so first, and the result says nothing about content', () => {
    const r = clone(sample);
    r.run.status = 'completed';
    r.run.sites = [];
    r.run.totals = {
      ...r.run.totals,
      sitesInScope: 0,
      sitesScanned: 0,
      sitesPartial: 0,
      sitesAccessDenied: 0
    };
    const html = new DOMParser().parseFromString(writeHtmlReport(r), 'text/html');
    const first = html.querySelector('#coverage p')!;
    expect(first.textContent).toBe(
      'The scan completed but no sites were scanned. Check the scope and your access; this result says nothing about the tenant\u2019s content.'
    );
    expect(html.getElementById('coverage')!.textContent).toContain('This scan is incomplete.');
    const rows = parseCsv(writeCsvReports(r)['coverage.csv']);
    expect(rows).toHaveLength(2);
    expect(rows[1][2]).toBe('no-sites-scanned');
    expect(rows[1][13]).toContain('no sites were scanned');
  });

  it('F2: every site access denied in a completed run also gets the no-sites warning', () => {
    const r = clone(sample);
    r.run.status = 'completed';
    r.run.sites.forEach((s) => (s.status = 'access-denied'));
    r.run.totals = {
      ...r.run.totals,
      sitesScanned: 0,
      sitesPartial: 0,
      sitesAccessDenied: r.run.sites.length
    };
    expect(writeHtmlReport(r)).toContain('no sites were scanned');
    const rows = parseCsv(writeCsvReports(r)['coverage.csv']);
    expect(rows[rows.length - 1][2]).toBe('no-sites-scanned');
  });

  it('F2: no warning when at least one site was scanned or partly scanned, or the run did not complete', () => {
    expect(writeHtmlReport(sample)).not.toContain('no sites were scanned');
    expect(writeCsvReports(sample)['coverage.csv']).not.toContain('no-sites-scanned');
    const r = clone(sample);
    r.run.status = 'cancelled';
    r.run.sites = [];
    r.run.totals = { ...r.run.totals, sitesInScope: 0, sitesScanned: 0, sitesPartial: 0 };
    expect(writeHtmlReport(r)).not.toContain('no sites were scanned');
  });

  it('carries the personal-data label', () => {
    expect(doc.getElementById('personal-data')!.textContent).toContain(
      'Contains author and editor names (personal data). Keep this report within your Microsoft 365 tenant.'
    );
  });

  it('shows totals and the provisional CALIBRATE warning', () => {
    const s = doc.getElementById('summary')!.textContent || '';
    expect(s).toContain('CALIBRATE placeholder values');
    expect(s).toContain('Provisional');
    expect(s).toContain(formatMoney(sample.costSummary!.totalAmount, 'AUD'));
    expect(s).toContain(formatMoney(sample.costSummary!.assessmentFee, 'AUD'));
    expect(s).toContain(formatMoney(sample.costSummary!.contingencyAmount, 'AUD'));
  });

  it('omits the provisional warning for a calibrated rate card', () => {
    const r = clone(sample);
    r.rateCard!.calibrate = false;
    r.costSummary!.provisional = false;
    expect(writeHtmlReport(r)).not.toContain('Provisional:');
  });

  it('copes with a result without costing', () => {
    const r = clone(sample);
    delete r.costSummary;
    delete r.rateCard;
    const t = writeHtmlReport(r);
    expect(t).toContain('No cost estimate was produced for this run.');
  });

  it('gives the retirement dates and says content is not deleted', () => {
    const t = doc.getElementById('retirement')!.textContent || '';
    expect(t).toContain('1 March 2027');
    expect(t).toContain('1 October 2028');
    expect(t).toContain('Existing content is not deleted');
    expect(t).toContain('read-only');
  });

  it('uses the title option, escaped', () => {
    const t = writeHtmlReport(sample, { title: 'Contoso <b>review</b>' });
    expect(t).toContain('<title>Contoso &lt;b&gt;review&lt;/b&gt;</title>');
  });

  it('shows URLs as text, not links', () => {
    const cov = doc.getElementById('coverage')!;
    expect(cov.querySelectorAll('a').length).toBe(0);
    expect(cov.querySelector('.url')!.textContent).toBe(sample.run.sites[0].siteUrl);
  });
});
