import type { IExternalDependency, IHtmlCheckReport, IHtmlPageFinding } from '../../src/contracts';
import {
  buildHtmlReportExtras,
  HTML_EXTRAS_CSV_FILE_NAMES,
  PERSONAL_DATA_NOTICE,
  UNKNOWN_CREATOR,
  willNotRenderReasons,
  writeHtmlExtrasCsv,
  writeHtmlExtrasSection
} from '../../src/engine/scan/html-extras';
import { activeContent, XSS } from './support';

const WEB = 'https://contoso.sharepoint.com/sites/team';

function pageFinding(name: string, extra: Partial<IHtmlPageFinding> = {}): IHtmlPageFinding {
  return {
    kind: 'html-page',
    id: 'h-' + name,
    location: { siteUrl: WEB, webUrl: WEB, pageUrl: WEB + '/SitePages/' + name },
    fileName: name,
    dependencies: [],
    patterns: [],
    risk: 'low',
    riskReasons: [],
    contentAnalysed: true,
    notes: [],
    ...extra
  };
}

function check(url: string | undefined, at: string, high: number): IHtmlCheckReport {
  const counts = { high, medium: 1, low: 2, info: 3 };
  return {
    schema: 'classic-to-html-pages/html-check',
    contractsVersion: '2.0.0',
    generatedAt: at,
    subject: { fileName: 'x.html', url, sizeBytes: 1, source: 'site-pages' },
    findings: [],
    summary: { accessibility: counts, brand: { high: 0, medium: 0, low: 4, info: 5 }, sandbox: counts, total: 0 },
    axe: { ran: false },
    dynamicContentEvaluated: false,
    brandTokensSource: 'none',
    limitations: []
  };
}

const dep = (
  kind: 'script' | 'image' | 'iframe',
  originClass: 'same-tenant' | 'blocked-other' | 'microsoft-cdn-supported',
  sandboxIncompatible: boolean
): IExternalDependency => ({
  kind,
  reference: 'https://x/y',
  originClass,
  sandboxIncompatible,
  needsAllowList: false,
  reason: { ruleId: 'R', text: 't' }
});

describe('buildHtmlReportExtras', () => {
  const pages = [
    pageFinding('a.html', { author: { displayName: 'Megan Bowen', login: 'megan@contoso.com' } }),
    pageFinding('b.html', { author: { login: 'alex@contoso.com' } }),
    pageFinding('c.html'),
    pageFinding('d.html', { author: { displayName: 'megan bowen' } }),
    pageFinding('e.html', { author: { displayName: 'Megan Bowen' }, location: { siteUrl: WEB, webUrl: WEB + '/' } })
  ];

  it('groups by creator using display name, then login, then Unknown (last)', () => {
    const x = buildHtmlReportExtras(pages, []);
    expect(x.byCreator).toEqual([
      { creator: 'alex@contoso.com', pageUrls: [WEB + '/SitePages/b.html'] },
      { creator: 'Megan Bowen', pageUrls: [WEB + '/SitePages/a.html', WEB + '/SitePages/e.html'] },
      { creator: 'megan bowen', pageUrls: [WEB + '/SitePages/d.html'] },
      { creator: UNKNOWN_CREATOR, pageUrls: [WEB + '/SitePages/c.html'] }
    ]);
  });

  it('matches checks by URL (case and trailing slash insensitive), latest check wins, unmatched dropped', () => {
    const checks = [
      check(WEB + '/SitePages/A.html', '2026-12-01T00:00:00Z', 1),
      check(WEB + '/SitePages/a.html/', '2026-12-03T00:00:00Z', 7),
      check(WEB + '/SitePages/zzz.html', '2026-12-03T00:00:00Z', 9),
      check(undefined, '2026-12-03T00:00:00Z', 9)
    ];
    const x = buildHtmlReportExtras(pages, checks);
    expect(x.checked).toEqual([
      {
        pageUrl: WEB + '/SitePages/a.html',
        checkedAt: '2026-12-03T00:00:00Z',
        accessibility: { high: 7, medium: 1, low: 2, info: 3 },
        brand: { high: 0, medium: 0, low: 4, info: 5 }
      }
    ]);
  });

  it('lists pages that will not render with plain reasons', () => {
    const blocked = [
      pageFinding('ext.html', { dependencies: [dep('script', 'blocked-other', true), dep('script', 'microsoft-cdn-supported', false)] }),
      pageFinding('tenant.html', { dependencies: [dep('script', 'same-tenant', false)] }),
      pageFinding('frame.html', { dependencies: [dep('iframe', 'blocked-other', true)] }),
      pageFinding('net.html', { patterns: [{ kind: 'fetch', count: 2, severity: 'high', reason: { ruleId: 'r', text: 't' } }, { kind: 'websocket', count: 1, severity: 'high', reason: { ruleId: 'r', text: 't' } }] }),
      pageFinding('store.html', { patterns: [{ kind: 'local-storage', count: 1, severity: 'high', reason: { ruleId: 'r', text: 't' } }] }),
      pageFinding('eval.html', { patterns: [{ kind: 'eval', count: 3, severity: 'medium', reason: { ruleId: 'r', text: 't' } }] }),
      pageFinding('big.html', { sizeBytes: 11 * 1024 * 1024 }),
      pageFinding('fine.html', { dependencies: [dep('image', 'same-tenant', false)] })
    ];
    const x = buildHtmlReportExtras(blocked, []);
    const byName = (n: string): string[] => (x.willNotRender.filter((w) => w.pageUrl.indexOf(n) > 0)[0] || { reasons: [] }).reasons.map((r) => r.ruleId);
    expect(byName('ext.html')).toEqual(['WNR-EXTERNAL-SCRIPT']);
    expect(willNotRenderReasons(blocked[0])[0].text).toMatch(/^Loads 2 scripts from other addresses/);
    expect(byName('tenant.html')).toEqual(['WNR-TENANT-SCRIPT']);
    expect(byName('frame.html')).toEqual(['WNR-BLOCKED-DEPENDENCY']);
    expect(byName('net.html')).toEqual(['WNR-NETWORK']);
    expect(willNotRenderReasons(blocked[3])[0].text).toMatch(/3 found/);
    expect(byName('store.html')).toEqual(['WNR-LOCAL-STORAGE']);
    expect(byName('eval.html')).toEqual(['WNR-EVAL']);
    expect(byName('big.html')).toEqual(['WNR-OVERSIZE']);
    expect(x.willNotRender.map((w) => w.pageUrl)).not.toContain(WEB + '/SitePages/fine.html');
  });

  it('copes with empty inputs', () => {
    expect(buildHtmlReportExtras([], [])).toEqual({ checked: [], byCreator: [], willNotRender: [] });
  });
});

describe('extras writers', () => {
  const hostilePages = XSS.map((x, i) =>
    pageFinding('p' + i + '.html', {
      author: { displayName: x },
      location: { siteUrl: WEB, webUrl: WEB, pageUrl: x },
      overSizeCap: true
    })
  );
  const extras = buildHtmlReportExtras(hostilePages, [check(XSS[0], XSS[1], 1)]);

  it('CSV files: the three names, BOM, formula injection protected, personal-data note', () => {
    const files = writeHtmlExtrasCsv(extras);
    expect(Object.keys(files).sort()).toEqual(HTML_EXTRAS_CSV_FILE_NAMES.slice().sort());
    Object.keys(files).forEach((k) => {
      expect(files[k].charAt(0)).toBe('﻿');
      expect(files[k]).not.toMatch(/(^|,|\r\n)=cmd/);
    });
    expect(files['html-pages-by-creator.csv']).toContain("'=cmd|' /C calc'!A0");
    expect(files['html-pages-by-creator.csv']).toContain(PERSONAL_DATA_NOTICE);
    expect(files['html-pages-checks.csv'].split('\r\n')[0]).toBe('﻿page_url,checked_at,accessibility_high,accessibility_medium,accessibility_low,accessibility_info,brand_high,brand_medium,brand_low,brand_info');
    expect(files['html-pages-will-not-render.csv']).toContain('WNR-OVERSIZE');
  });

  it('HTML section: escaped, no script, no links, personal-data label', () => {
    const html = writeHtmlExtrasSection(extras);
    expect(activeContent(html)).toEqual([]);
    expect(html).not.toMatch(/<script|<img|<svg/i);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain(PERSONAL_DATA_NOTICE);
    expect(html.indexOf('<section id="html-extras"')).toBe(0);
    expect(html.trim().endsWith('</section>')).toBe(true);
  });

  it('HTML section for empty extras says so in plain language', () => {
    const html = writeHtmlExtrasSection({ checked: [], byCreator: [], willNotRender: [] });
    expect(html).toContain('No scanned page showed a known sandbox blocker.');
    expect(html).toContain('No pre-publish checks have been run');
    expect(html).toContain('No HTML pages were found.');
  });
});
