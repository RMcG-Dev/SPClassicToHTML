import type { IHtmlCheckReport } from '../../src/contracts';
import { CHECK_REPORT_CSP, checkHtml, writeCheckReportHtml, writeCheckReportJson } from '../../src/engine/toolkit/checks';
import { activeContent, fixture, NOW, PAGE_URL, parser, TENANT_HOSTS, tokens, XSS } from './support';

function hostileReport(): IHtmlCheckReport {
  return {
    schema: 'classic-to-html-pages/html-check',
    contractsVersion: '2.0.0',
    generatedAt: XSS[1],
    subject: { fileName: XSS[0], url: XSS[2], sizeBytes: 10, source: 'local-file' },
    findings: XSS.map((x, i) => ({
      category: (['accessibility', 'brand', 'sandbox'] as const)[i % 3],
      severity: 'high' as const,
      ruleId: x,
      message: x,
      location: { selector: x, snippet: x },
      remediation: x,
      source: 'static' as const,
      wcag: [x]
    })),
    summary: {
      accessibility: { high: 3, medium: 0, low: 0, info: 0 },
      brand: { high: 2, medium: 0, low: 0, info: 0 },
      sandbox: { high: 2, medium: 0, low: 0, info: 0 },
      total: 7
    },
    axe: { ran: false, error: XSS[3] },
    dynamicContentEvaluated: false,
    brandTokensSource: 'site-theme',
    limitations: [{ ruleId: 'x', text: XSS[4] }]
  };
}

describe('writeCheckReportHtml', () => {
  it('escapes every hostile string and contains no script, handler or link', () => {
    const html = writeCheckReportHtml(hostileReport());
    expect(activeContent(html)).toEqual([]);
    expect(html).not.toMatch(/<script|<img|<svg/i);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&quot;&gt;&lt;script&gt;');
    expect(html).toContain('[U+202E]evil');
    expect(html).not.toContain('‮');
  });

  it('has a strict CSP and opens with what was checked and the limitations', () => {
    const html = writeCheckReportHtml(hostileReport());
    expect(html).toContain('<meta http-equiv="Content-Security-Policy" content="' + CHECK_REPORT_CSP + '">');
    expect(CHECK_REPORT_CSP).toMatch(/^default-src 'none'; style-src 'unsafe-inline'/);
    const checked = html.indexOf('What was checked');
    const limits = html.indexOf('Limitations.');
    const firstFinding = html.indexOf('<h2 id="cat-accessibility">');
    expect(checked).toBeGreaterThan(0);
    expect(limits).toBeGreaterThan(checked);
    expect(firstFinding).toBeGreaterThan(limits);
    expect(html).toContain('<strong>not evaluated</strong>');
  });

  it('matches the snapshot for a real check', async () => {
    const report = await checkHtml({
      html: fixture('sandbox-blockers.html'),
      fileName: 'dashboard.html',
      url: PAGE_URL,
      source: 'site-pages',
      parser,
      tokens: tokens(),
      tenantHosts: TENANT_HOSTS,
      now: NOW,
      axe: {
        run: () =>
          Promise.resolve({
            ran: true,
            version: '4.14.1',
            incomplete: 0,
            violations: [{ id: 'region', impact: 'moderate', help: 'All page content should be contained by landmarks', tags: ['best-practice'], nodes: [{ target: ['h1'], html: '<h1>Dashboard</h1>' }] }]
          })
      }
    });
    const html = writeCheckReportHtml(report);
    expect(activeContent(html)).toEqual([]);
    expect(html).toMatchSnapshot();
  });

  it('says when the brand check did not run and when a category is empty', () => {
    const r = hostileReport();
    r.findings = [];
    r.brandTokensSource = 'none';
    const html = writeCheckReportHtml(r);
    expect(html).toContain('The brand check was not run because no site theme tokens were supplied.');
    expect(html).toContain('No findings in this category.');
  });

  it('says plainly when the rendered axe audit did not run', () => {
    const r = hostileReport();
    r.axe = { ran: false, error: 'the rendered audit did not finish in time' };
    const html = writeCheckReportHtml(r);
    expect(html).toContain('rendered audit with axe-core: DID NOT RUN (the rendered audit did not finish in time)');
    expect(html).toContain('static accessibility rules only');
  });
});

describe('writeCheckReportJson', () => {
  it('round-trips and keeps hostile strings as data', () => {
    const r = hostileReport();
    const json = writeCheckReportJson(r);
    expect(JSON.parse(json)).toEqual(r);
  });
});
