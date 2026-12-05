/**
 * Round 2 Phase 0 fixes in the classic scanner:
 * F1 - files over the content read limit are not read (by list item size, or when the provider
 *      reports notDownloaded), with a finding note and one coverage reason per web.
 * F3 - welcome page, site navigation and outbound links are recorded, and empty pages that
 *      something points to are not proposed for retirement.
 */
import { FakeProvider } from './support/fakeProvider';
import { classify, itemFor, scan } from './support/context';
import type { IClassicPageFinding, ISiteScanResult, IWebCoverage } from '../../src/contracts';

const SITE = 'https://contoso.sharepoint.com/sites/ClassicEdge';
const ZONES = '/sites/ClassicEdge/Shared Documents/Edge-Zones.aspx';
const CUSTOM = '/sites/ClassicEdge/Shared Documents/Edge-Custom.aspx';

function pageOf(r: ISiteScanResult, end: string): IClassicPageFinding {
  const p = r.classicPages.filter((x) => (x.location.pageUrl || '').endsWith(end));
  expect(p).toHaveLength(1);
  return p[0];
}

function rootCoverage(r: ISiteScanResult): IWebCoverage {
  return r.webCoverage.filter((c) => c.webUrl === SITE)[0];
}

function setItemSize(provider: FakeProvider, fileRef: string, size: number): void {
  provider.data.webs.forEach((w) =>
    w.lists.forEach((l) =>
      l.items.forEach((i) => {
        if (i.fileRef === fileRef) i.sizeBytes = size;
      })
    )
  );
}

describe('F1: content read limit in the classic scanner', () => {
  it('does not request a page file whose list item size is over the limit, and says so', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    setItemSize(provider, ZONES, 5 * 1024 * 1024);
    const r = await scan(provider);
    expect(provider.calls.filter((c) => c.method === 'getFileText' && c.args === ZONES)).toHaveLength(0);
    const note = pageOf(r, '/Edge-Zones.aspx').notes.filter((n) => n.ruleId === 'CLS-NOTE-NOT-READ-SIZE');
    expect(note).toHaveLength(1);
    expect(note[0].text).toContain('5 MB');
    expect(note[0].text).toContain('2 MB');
    const reasons = rootCoverage(r).reasons.filter((x) => x.ruleId === 'COV-SIZE-SKIPPED');
    expect(reasons).toHaveLength(1);
    expect(reasons[0].text).toMatch(/^1 file\(s\) in this web were not read/);
  });

  it('reads a page file under the limit as before (no size note, no coverage reason)', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    setItemSize(provider, ZONES, 1000);
    const r = await scan(provider);
    expect(provider.calls.filter((c) => c.method === 'getFileText' && c.args === ZONES)).toHaveLength(1);
    expect(pageOf(r, '/Edge-Zones.aspx').notes.map((n) => n.ruleId)).not.toContain('CLS-NOTE-NOT-READ-SIZE');
    expect(r.webCoverage.every((c) => c.reasons.every((x) => x.ruleId !== 'COV-SIZE-SKIPPED'))).toBe(true);
  });

  it('treats a provider answer of notDownloaded like an over-limit item (page, linked script, master page)', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    provider.sizeCheckBeforeDownload = true;
    const r = await scan(provider, { maxContentBytes: 400 });
    const zones = pageOf(r, '/Edge-Zones.aspx');
    expect(zones.notes.map((n) => n.ruleId)).toContain('CLS-NOTE-NOT-READ-SIZE');
    expect(zones.notes.map((n) => n.ruleId)).not.toContain('CLS-NOTE-TRUNCATED');
    expect(zones.notes.map((n) => n.ruleId)).not.toContain('CLS-NOTE-FILE');
    expect(pageOf(r, '/Edge-Custom.aspx').notes.map((n) => n.ruleId)).toContain('CLS-NOTE-NOT-READ-SIZE');
    const masters = r.scriptCustomisations.filter((s) => s.carrier === 'CustomMasterPage');
    expect(masters.length).toBeGreaterThan(0);
    masters.forEach((m) => {
      expect(m.profile.kind).toBe('unknown');
      expect(m.notes.map((n) => n.ruleId)).toContain('CLS-NOTE-NOT-READ-SIZE');
    });
    const reason = rootCoverage(r).reasons.filter((x) => x.ruleId === 'COV-SIZE-SKIPPED');
    expect(reason).toHaveLength(1);
    expect(reason[0].text).toContain('400 bytes');
  });

  it('notes a linked script that was not read because of its size on the script finding', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    provider.sizeCheckBeforeDownload = true;
    provider.fileOverrides['/sites/ClassicEdge/SiteAssets/people-helpers.js'] = 'var x = 1;'.repeat(200);
    // The custom page itself stays readable: only the linked helper is over the limit.
    const r = await scan(provider, { maxContentBytes: 1500 });
    const custom = pageOf(r, '/Edge-Custom.aspx');
    expect(custom.notes.map((n) => n.ruleId)).not.toContain('CLS-NOTE-NOT-READ-SIZE');
    const scripts = r.scriptCustomisations.filter((s) => s.pageFindingId === custom.id);
    expect(scripts).toHaveLength(1);
    const note = scripts[0].notes.filter((n) => n.ruleId === 'CLS-NOTE-NOT-READ-SIZE');
    expect(note).toHaveLength(1);
    expect(note[0].text).toContain('1 linked file(s)');
    expect(rootCoverage(r).reasons.map((x) => x.ruleId)).toContain('COV-SIZE-SKIPPED');
    expect(provider.calls.filter((c) => c.args === CUSTOM && c.method === 'getFileText')).toHaveLength(1);
  });
});

describe('F3: welcome page, navigation and links in the classic scanner', () => {
  it('leaves the fields undefined when the provider does not report them', async () => {
    const r = await scan(FakeProvider.load('edge/edge-site.json'));
    const p = pageOf(r, '/Edge-Empty.aspx');
    expect(p.isWelcomePage).toBeUndefined();
    expect(p.inSiteNavigation).toBeUndefined();
    const wi = itemFor(classify(r), '/Edge-Empty.aspx');
    expect(wi.disposition).toBe('Retire');
    expect(wi.reasons.map((x) => x.ruleId)).toEqual(['CLS-PAGE-EMPTY', 'CLS-PAGE-EMPTY-NAV-UNKNOWN']);
  });

  it('marks the welcome page and navigation targets, and keeps those empty pages for a person', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    const root = provider.data.webs[0].info;
    root.welcomePage = '/sites/ClassicEdge/SitePages/edge-empty.aspx';
    root.navigationUrls = [
      SITE + '/SitePages/Edge-EmptyField.aspx?Source=nav#x',
      '/sites/ClassicEdge/SitePages/Edge-Broken.aspx',
      ['javascript', 'alert(1)'].join(':'),
      'SitePages/Edge-Hostile.aspx'
    ];
    const r = await scan(provider);
    expect(pageOf(r, '/Edge-Empty.aspx').isWelcomePage).toBe(true);
    expect(pageOf(r, '/Edge-Empty.aspx').inSiteNavigation).toBe(false);
    expect(pageOf(r, '/Edge-EmptyField.aspx').isWelcomePage).toBe(false);
    expect(pageOf(r, '/Edge-EmptyField.aspx').inSiteNavigation).toBe(true);
    expect(pageOf(r, '/Edge-Broken.aspx').inSiteNavigation).toBe(true);
    expect(pageOf(r, '/Edge-Hostile.aspx').inSiteNavigation).toBe(true);
    const items = classify(r);
    const home = itemFor(items, '/Edge-Empty.aspx');
    expect(home.disposition).toBe('ManualReview');
    expect(home.reasons.map((x) => x.ruleId)).toEqual(['CLS-PAGE-EMPTY-DEFAULT']);
    const nav = itemFor(items, '/Edge-EmptyField.aspx');
    expect(nav.disposition).toBe('ManualReview');
    expect(nav.reasons.map((x) => x.ruleId)).toEqual(['CLS-PAGE-EMPTY-NAV']);
    // Pages in other webs know nothing about the root web's navigation.
    const team = r.classicPages.filter((p) => p.location.webUrl !== SITE);
    team.forEach((p) => expect(p.isWelcomePage).toBeUndefined());
  });

  it('records same-tenant links from authored content (absolute, no fragment, de-duplicated) and finds inbound links', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    provider.data.webs[0].info.navigationUrls = [];
    provider.fileOverrides['field:/sites/ClassicEdge/SitePages/Edge-Broken.aspx:WikiField'] =
      '<p>Text <a href="Edge-Empty.aspx#top">relative</a> <a href="/sites/ClassicEdge/SitePages/EDGE-EMPTY.aspx">again</a>' +
      ' <a href="https://contoso.sharepoint.com/sites/ClassicEdge/SitePages/Edge-Empty.aspx">abs</a>' +
      ' <a href="https://fabrikam.example/x">outside</a> <a href="mailto:a@contoso.example">mail</a>' +
      ' <a href="javascript:void(0)">nothing</a></p>';
    const r = await scan(provider);
    const broken = pageOf(r, '/Edge-Broken.aspx');
    expect(broken.outboundLinks).toEqual([
      SITE + '/SitePages/Edge-Empty.aspx',
      SITE + '/SitePages/EDGE-EMPTY.aspx'
    ]);
    const items = classify(r);
    const empty = itemFor(items, '/Edge-Empty.aspx');
    expect(empty.disposition).toBe('ManualReview');
    expect(empty.reasons.map((x) => x.ruleId)).toEqual(['CLS-PAGE-EMPTY-LINKED']);
    expect(itemFor(items, '/Edge-EmptyField.aspx').disposition).toBe('Retire');
    expect(itemFor(items, '/Edge-EmptyField.aspx').reasons.map((x) => x.ruleId)).toEqual(['CLS-PAGE-EMPTY']);
  });

  it('keeps at most 500 outbound links', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    let html = '';
    for (let i = 0; i < 700; i++) html += '<a href="/sites/ClassicEdge/SitePages/p' + i + '.aspx">p</a>';
    provider.fileOverrides['field:/sites/ClassicEdge/SitePages/Edge-Broken.aspx:WikiField'] = '<div>' + html + '</div>';
    const r = await scan(provider);
    const links = pageOf(r, '/Edge-Broken.aspx').outboundLinks || [];
    expect(links).toHaveLength(500);
    expect(links[0]).toBe(SITE + '/SitePages/p0.aspx');
  });
});
