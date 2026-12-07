import type { IAxeRunResult, IAxeRunner } from '../../src/contracts';
import { CONTRACTS_VERSION } from '../../src/contracts';
import {
  AUDIT_CSP,
  AUDIT_NONCE_PLACEHOLDER,
  checkHtml,
  mapAxeViolations,
  severityFromImpact,
  summarise,
  wcagFromTags
} from '../../src/engine/toolkit/checks';
import { HTML_PAGE_MAX_BYTES } from '../../src/engine/shared/constants';
import { fixture, NOW, page, PAGE_URL, parser, TENANT_HOSTS, tokens } from './support';

class FakeAxe implements IAxeRunner {
  public received: string[] = [];
  public constructor(private readonly result: IAxeRunResult | (() => Promise<IAxeRunResult>)) {}
  public run(sanitisedHtml: string): Promise<IAxeRunResult> {
    this.received.push(sanitisedHtml);
    return typeof this.result === 'function' ? this.result() : Promise.resolve(this.result);
  }
}

const base = { fileName: 'news.html', source: 'local-file' as const, parser, tenantHosts: TENANT_HOSTS, now: NOW };

const AXE_OK: IAxeRunResult = {
  ran: true,
  version: '4.14.1',
  incomplete: 1,
  violations: [
    {
      id: 'color-contrast',
      impact: 'serious',
      help: 'Elements must meet minimum color contrast ratio thresholds',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/color-contrast',
      tags: ['cat.color', 'wcag2aa', 'wcag143', 'TTv5'],
      nodes: [{ target: ['p.note'], html: '<p class="note">x</p>' }, { target: ['span'] }]
    },
    { id: 'region', impact: 'moderate', help: 'All page content should be contained by landmarks', tags: ['best-practice'], nodes: [{ target: ['p'] }] },
    { id: 'landmark-one-main', impact: 'minor', help: 'Document should have one main landmark', tags: ['best-practice'], nodes: [] },
    { id: 'aria-valid-attr', impact: 'critical', help: 'ARIA attributes must be valid', tags: ['wcag2a', 'wcag412'], nodes: [{ target: ['div'] }] },
    { id: 'no-impact', help: 'No impact given', tags: ['wcag2a', 'wcag1410'], nodes: [] }
  ]
};

describe('checkHtml', () => {
  it('without axe: static rules, brand, sandbox, and honest limitations', async () => {
    const html = fixture('sandbox-blockers.html');
    const r = await checkHtml({ ...base, html, url: PAGE_URL, source: 'site-pages', tokens: tokens() });
    expect(r.schema).toBe('classic-to-html-pages/html-check');
    expect(r.contractsVersion).toBe(CONTRACTS_VERSION);
    expect(r.generatedAt).toBe(NOW);
    expect(r.subject).toEqual({ fileName: 'news.html', url: PAGE_URL, sizeBytes: Buffer.byteLength(html, 'utf8'), source: 'site-pages' });
    expect(r.dynamicContentEvaluated).toBe(false);
    expect(r.axe).toEqual({ ran: false });
    expect(r.brandTokensSource).toBe('site-theme');
    const lim = r.limitations.map((l) => l.ruleId);
    expect(lim).toEqual(expect.arrayContaining(['CHECK-LIMIT-AXE-NOT-RUN', 'CHECK-LIMIT-DYNAMIC', 'CHECK-LIMIT-CONTRAST-DECLARED']));
    expect(r.limitations.map((l) => l.text)).toContain("The page's own scripts were removed before the audit, so content they would create was not checked.");
    expect(r.findings.some((f) => f.category === 'sandbox' && f.severity === 'high')).toBe(true);
    expect(r.findings.some((f) => f.category === 'brand')).toBe(true);
    expect(r.summary.total).toBe(r.findings.length);
    const sum = r.summary.accessibility.high + r.summary.accessibility.medium + r.summary.accessibility.low + r.summary.accessibility.info +
      r.summary.brand.high + r.summary.brand.medium + r.summary.brand.low + r.summary.brand.info +
      r.summary.sandbox.high + r.summary.sandbox.medium + r.summary.sandbox.low + r.summary.sandbox.info;
    expect(sum).toBe(r.summary.total);
    // Sorted: accessibility first, then brand, then sandbox; high before low inside each.
    const cats = r.findings.map((f) => f.category);
    expect(cats.slice().sort((a, b) => ['accessibility', 'brand', 'sandbox'].indexOf(a) - ['accessibility', 'brand', 'sandbox'].indexOf(b))).toEqual(cats);
  });

  it('without tokens the brand check is skipped and recorded', async () => {
    const r = await checkHtml({ ...base, html: page('<h1>x</h1><p style="color:#ff00aa">x</p>') });
    expect(r.brandTokensSource).toBe('none');
    expect(r.findings.filter((f) => f.category === 'brand')).toEqual([]);
    expect(r.limitations.map((l) => l.ruleId)).toContain('CHECK-LIMIT-BRAND-NO-TOKENS');
  });

  it('without a URL, relative references count as this tenant and a limitation says so', async () => {
    const r = await checkHtml({ ...base, html: page('<h1>x</h1><img src="../SiteAssets/a.png" alt="a">') });
    expect(r.subject.url).toBeUndefined();
    // Round 3 (page CSP img-src data: blob:): even a same-tenant image is blocked, so it is an error.
    const sandbox = r.findings.filter((f) => f.category === 'sandbox');
    expect(sandbox.map((f) => f.severity)).toEqual(['high']);
    expect(sandbox[0].location && sandbox[0].location.snippet).toMatch(/^image: /);
    expect(sandbox[0].remediation).toMatch(/data: address/);
    expect(r.limitations.map((l) => l.ruleId)).toContain('CHECK-LIMIT-NO-URL');
  });

  it('with axe: passes a sanitised document and maps violations', async () => {
    const axe = new FakeAxe(AXE_OK);
    const r = await checkHtml({ ...base, html: fixture('hostile-sanitiser.html'), axe });
    expect(axe.received).toHaveLength(1);
    const sent = parser.parse(axe.received[0]);
    expect(sent.querySelectorAll('script, iframe, object, embed, base, link').length).toBe(0);
    expect((sent.head.firstElementChild as Element).getAttribute('content')).toBe(AUDIT_CSP);
    expect(axe.received[0].split(AUDIT_NONCE_PLACEHOLDER).length).toBe(2);

    expect(r.axe).toEqual({ ran: true, version: '4.14.1', violations: 5, incomplete: 1 });
    const axeFindings = r.findings.filter((f) => f.source === 'axe');
    expect(axeFindings.map((f) => [f.ruleId, f.severity])).toEqual(
      expect.arrayContaining([
        ['axe:color-contrast', 'high'],
        ['axe:aria-valid-attr', 'high'],
        ['axe:region', 'medium'],
        ['axe:landmark-one-main', 'low'],
        ['axe:no-impact', 'medium']
      ])
    );
    const cc = axeFindings.filter((f) => f.ruleId === 'axe:color-contrast')[0];
    expect(cc.category).toBe('accessibility');
    expect(cc.wcag).toEqual(['1.4.3']);
    expect(cc.location).toEqual({ selector: 'p.note', snippet: '<p class="note">x</p>' });
    expect(cc.message).toMatch(/\(2 elements\)\. Also checked by static rule A11Y-CONTRAST\./);
    expect(r.limitations.map((l) => l.ruleId)).toEqual(expect.arrayContaining(['CHECK-LIMIT-AXE-INCOMPLETE', 'CHECK-LIMIT-AUDIT-COPY', 'CHECK-LIMIT-DYNAMIC']));
    expect(r.limitations.map((l) => l.ruleId)).not.toContain('CHECK-LIMIT-AXE-NOT-RUN');
    expect(r.dynamicContentEvaluated).toBe(false);
  });

  it.each<[string, () => Promise<IAxeRunResult>, RegExp]>([
    ['runner throws', () => Promise.reject(new Error('frame timed out')), /frame timed out/],
    ['runner reports failure', () => Promise.resolve({ ran: false, violations: [], incomplete: 0, error: 'axe is not defined' }), /axe is not defined/],
    ['runner returns malformed data', () => Promise.resolve({ ran: true, violations: 'nope', incomplete: 0 } as unknown as IAxeRunResult), /unexpected format/]
  ])('axe failure path: %s', async (_n, behaviour, msg) => {
    const r = await checkHtml({ ...base, html: page('<h1>x</h1>'), axe: new FakeAxe(behaviour) });
    expect(r.axe.ran).toBe(false);
    expect(r.axe.error).toMatch(msg);
    expect(r.findings.filter((f) => f.source === 'axe')).toEqual([]);
    expect(r.limitations.filter((l) => l.ruleId === 'CHECK-LIMIT-AXE-FAILED')[0].text).toMatch(msg);
    expect(r.limitations.map((l) => l.ruleId)).toContain('CHECK-LIMIT-DYNAMIC');
  });

  it('over 10 MB: high sandbox finding, only the first 10 MB analysed, limitation recorded', async () => {
    const filler = '<p>' + 'é'.repeat(1024) + '</p>';
    const html = page('<h1>x</h1>' + filler.repeat(Math.ceil(HTML_PAGE_MAX_BYTES / 2048) + 10));
    const axe = new FakeAxe(AXE_OK);
    const r = await checkHtml({ ...base, html, axe });
    expect(r.subject.sizeBytes).toBeGreaterThan(HTML_PAGE_MAX_BYTES);
    const over = r.findings.filter((f) => f.ruleId === 'HTML-PAGE-OVERSIZE');
    expect(over).toHaveLength(1);
    expect(over[0].severity).toBe('high');
    expect(over[0].category).toBe('sandbox');
    expect(r.limitations.map((l) => l.ruleId)).toContain('CHECK-LIMIT-TRUNCATED');
    expect(Buffer.byteLength(axe.received[0], 'utf8')).toBeLessThan(HTML_PAGE_MAX_BYTES + 4096);
  }, 60000);

  it('an accessible page passes the accessibility and brand rules; the HTML page contract flags its tenant image and form', async () => {
    const r = await checkHtml({ ...base, html: fixture('accessible.html'), url: PAGE_URL, tokens: tokens() });
    expect(r.findings.filter((f) => f.category !== 'sandbox')).toEqual([]);
    // Round 3: under the page CSP a Site Assets image does not load and a form cannot submit.
    const sandbox = r.findings.filter((f) => f.category === 'sandbox');
    expect(sandbox.filter((f) => f.severity === 'high').map((f) => (f.location && f.location.snippet) || '')).toEqual([
      'image: https://contoso.sharepoint.com/sites/team/SiteAssets/logo.png'
    ]);
    expect(sandbox.filter((f) => f.ruleId === 'HTML-CSP-FORM').map((f) => f.severity)).toEqual(['medium']);
  });

  it('a page that follows the contract (inline style, data: image, no form) has no findings', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const html = page(
      '<main><h1>News</h1><img src="' + png + '" alt="Logo"><p>Read the <a href="https://contoso.sharepoint.com/sites/team/SitePages/policy.aspx">travel policy</a>.</p></main>',
      '<title>News</title><meta name="ms-sp-host-theme" content="live"><style>body{color:var(--colorNeutralForeground1, #242424)}</style>'
    );
    const r = await checkHtml({ ...base, html, url: PAGE_URL });
    expect(r.findings.filter((f) => f.category === 'sandbox')).toEqual([]);
  });
});

describe('axe mapping helpers', () => {
  it('maps impact to severity', () => {
    expect(['critical', 'serious', 'moderate', 'minor', undefined].map((i) => severityFromImpact(i as never))).toEqual(['high', 'high', 'medium', 'low', 'medium']);
  });
  it('parses WCAG criteria from tags', () => {
    expect(wcagFromTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag111', 'wcag143', 'wcag1410', 'wcag412', 'wcag143', 'best-practice'])).toEqual(['1.1.1', '1.4.3', '1.4.10', '4.1.2']);
  });
  it('mentions the static twin and handles empty nodes', () => {
    const [f] = mapAxeViolations([{ id: 'image-alt', impact: 'critical', help: 'Images must have alternative text', tags: [], nodes: [] }]);
    expect(f.message).toBe('Images must have alternative text (0 elements). Also checked by static rule A11Y-IMG-ALT.');
    expect(f.location).toBeUndefined();
  });
  it('counts critical as high in the summary', () => {
    const s = summarise([{ category: 'sandbox', severity: 'critical', ruleId: 'x', message: '', remediation: '', source: 'static' }]);
    expect(s.sandbox.high).toBe(1);
    expect(s.total).toBe(1);
  });
});
