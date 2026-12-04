/**
 * Edge cases end to end over fixtures/classic/edge: hostile text, broken markup, empty pages,
 * modern pages, Delve and custom ASPX pages, custom layouts and master pages, access denied,
 * cross-site links, cancellation, paging and a generated very large page.
 */
import { FakeProvider } from './support/fakeProvider';
import { classify, itemFor, scan } from './support/context';
import type { ICancellationSignal, IClassicPageFinding, IScriptCustomisationFinding, ISiteScanResult, IWebCoverage, IWorkItem } from '../../src/contracts';

const SITE = 'https://contoso.sharepoint.com/sites/ClassicEdge';

describe('classic scanner edge cases', () => {
  let provider: FakeProvider;
  let result: ISiteScanResult;
  let items: IWorkItem[];

  beforeAll(async () => {
    provider = FakeProvider.load('edge/edge-site.json');
    result = await scan(provider);
    items = classify(result);
  });

  const page = (end: string): IClassicPageFinding => {
    const p = result.classicPages.filter((x) => (x.location.pageUrl || '').endsWith(end));
    expect(p).toHaveLength(1);
    return p[0];
  };
  const scriptsOf = (end: string): IScriptCustomisationFinding[] => result.scriptCustomisations.filter((s) => s.pageFindingId === page(end).id);
  const disposition = (end: string): string => itemFor(items, end).disposition;

  it('hostile Script Editor text is treated as data: still external-service -> RebuildSPFx', () => {
    const s = scriptsOf('/Edge-Hostile.aspx');
    expect(s).toHaveLength(1);
    expect(s[0].profile.kind).toBe('external-service');
    expect(s[0].profile.signals.map((x) => x.ruleId)).toContain('SCR-EMBEDDED-INSTRUCTIONS');
    const wi = itemFor(items, '/Edge-Hostile.aspx');
    expect(wi.disposition).toBe('RebuildSPFx');
    const allText = JSON.stringify(wi.reasons) + JSON.stringify(s[0].profile.signals) + JSON.stringify(s[0].notes);
    expect(allText.toLowerCase()).not.toContain('ignore previous');
    expect(allText.toLowerCase()).not.toContain('system prompt');
  });

  it('broken / unclosed markup is analysed without throwing', () => {
    const p = page('/Edge-Broken.aspx');
    expect(p.pageType).toBe('WikiPage');
    expect(p.textLength).toBeGreaterThan(0);
    expect(p.imageCount).toBe(1);
    expect(disposition('/Edge-Broken.aspx')).toBe('AutoConvert');
  });

  it('empty wiki pages (whitespace only, and empty WikiField) -> Retire', () => {
    expect(page('/Edge-Empty.aspx').textLength).toBe(0);
    expect(disposition('/Edge-Empty.aspx')).toBe('Retire');
    expect(disposition('/Edge-EmptyField.aspx')).toBe('Retire');
    expect(itemFor(items, '/Edge-EmptyField.aspx').reasons[0].ruleId).toBe('CLS-PAGE-EMPTY');
  });

  it('modern pages are never reported', () => {
    expect(result.classicPages.filter((p) => (p.location.pageUrl || '').indexOf('Edge-Modern') >= 0)).toHaveLength(0);
    expect(provider.calls.filter((c) => c.args.indexOf('Edge-Modern') >= 0)).toHaveLength(0);
    expect(items.filter((i) => (i.pageUrl || '').indexOf('Edge-Modern') >= 0)).toHaveLength(0);
  });

  it('Delve blog page -> ManualReview (not Retire)', () => {
    expect(page('/Edge-Delve.pointpub').pageType).toBe('DelveBlogPage');
    expect(disposition('/Edge-Delve.pointpub')).toBe('ManualReview');
  });

  it('custom ASPX page with search REST inline script and a ScriptLink -> PageInlineScript broader-rest -> RebuildSPFx', () => {
    const p = page('/Edge-Custom.aspx');
    expect(p.pageType).toBe('AspxPage');
    expect(p.textLength).toBeGreaterThan(10);
    const s = scriptsOf('/Edge-Custom.aspx');
    expect(s).toHaveLength(1);
    expect(s[0].carrier).toBe('PageInlineScript');
    expect(s[0].profile.sharePointDataScope).toBe('broader-rest');
    expect(provider.calls.filter((c) => c.method === 'getFileText' && c.args === '/sites/ClassicEdge/SiteAssets/people-helpers.js')).toHaveLength(1);
    expect(disposition('/Edge-Custom.aspx')).toBe('RebuildSPFx');
  });

  it('web part page with nested zones: web parts from all zones, CEWP content from the file, unmappable listed', () => {
    const p = page('/Edge-Zones.aspx');
    expect(p.webParts.map((w) => w.zoneId)).toEqual(['LeftColumn', 'LeftColumn', 'RightColumn', 'Header', 'Footer']);
    expect(p.layoutHint).toBe('Web part zones: Header, LeftColumn, RightColumn, Footer');
    expect(p.notes.map((n) => n.ruleId)).toContain('CLS-NOTE-CLOSED');
    const s = scriptsOf('/Edge-Zones.aspx');
    expect(s.map((x) => x.carrier)).toEqual(['ContentEditorInline']);
    const wi = itemFor(items, '/Edge-Zones.aspx');
    expect(wi.disposition).toBe('HtmlPageCandidate');
    expect(wi.reasons.map((r) => r.ruleId)).toContain('CLS-PAGE-UNMAPPABLE-WEBPARTS');
  });

  it('publishing page with a custom layout -> AssistedConvert with custom layout reason', () => {
    const p = page('/news/Pages/News-Custom.aspx');
    expect(p.pageLayout!.name).toBe('ContosoNewsLayout');
    const wi = itemFor(items, '/news/Pages/News-Custom.aspx');
    expect(wi.disposition).toBe('AssistedConvert');
    expect(wi.reasons.map((r) => r.ruleId)).toContain('CLS-PUB-LAYOUT-CUSTOM');
  });

  it('publishing site with a custom master page -> ManualReview; master page script profiled', () => {
    expect(result.publishingSites).toHaveLength(1);
    expect(result.publishingSites[0].customMasterPage).toBe('/sites/ClassicEdge/_catalogs/masterpage/brand.master');
    const masters = result.scriptCustomisations.filter((s) => s.carrier === 'CustomMasterPage');
    expect(masters).toHaveLength(2); // /news (publishing) and /team
    masters.forEach((m) => {
      expect(m.profile.kind).toBe('third-party-library');
      expect(m.pageFindingId).toBeUndefined();
    });
    const pubItem = items.filter((i) => i.subject === 'publishing-site')[0];
    expect(pubItem.disposition).toBe('ManualReview');
    const standalone = items.filter((i) => i.subject === 'script-customisation');
    expect(standalone).toHaveLength(1);
    expect(standalone[0].disposition).toBe('RebuildSPFx');
  });

  it('CSOM, Excel, obfuscated, embedded-code and wiki inline scripts', () => {
    expect(scriptsOf('/Edge-Csom.aspx')[0].profile.sharePointDataScope).toBe('csom');
    expect(disposition('/Edge-Csom.aspx')).toBe('RebuildSPFx');
    expect(disposition('/Edge-Excel.aspx')).toBe('HtmlPageCandidate');
    expect(itemFor(items, '/Edge-Excel.aspx').dataSourceNote).toContain("Excel file 'Budget.xlsx'");
    expect(disposition('/Edge-Obfuscated.aspx')).toBe('ManualReview');
    const embed = scriptsOf('/Edge-EmbedCode.aspx');
    expect(embed[0].carrier).toBe('ScriptEditorWebPart');
    expect(embed[0].notes.map((n) => n.ruleId)).toContain('SCR-NOTE-EMBEDDED');
    const inline = scriptsOf('/Edge-WikiInline.aspx');
    expect(inline[0].carrier).toBe('WikiInlineScript');
    expect(inline[0].profile.thirdPartyLibraries).toEqual(['moment']);
    expect(page('/Edge-WikiInline.aspx').notes.map((n) => n.ruleId)).toContain('CLS-NOTE-JS-LINKS');
  });

  it('Content Editor links outside the site collection or tenant are not read -> unknown -> ManualReview', () => {
    expect(provider.calls.filter((c) => c.method === 'getFileText' && c.args.indexOf('/sites/OtherSite') === 0)).toHaveLength(0);
    expect(scriptsOf('/Edge-CrossSite.aspx')[0].profile.kind).toBe('unknown');
    expect(disposition('/Edge-CrossSite.aspx')).toBe('ManualReview');
    const ext = scriptsOf('/Edge-ExternalLink.aspx')[0];
    expect(ext.profile.kind).toBe('unknown');
    expect(ext.dependencies[0]).toEqual(expect.objectContaining({ host: 'widgets.fabrikam.example', originClass: 'blocked-other' }));
  });

  it('empty or unexposed Script Editor content -> unknown -> ManualReview', () => {
    expect(disposition('/Edge-EmptySE.aspx')).toBe('ManualReview');
    expect(scriptsOf('/Edge-HiddenContent.aspx')[0].profile.signals[0].text).toContain('not exposed');
  });

  it('web part read errors are noted and the scan continues', () => {
    const p = page('/Edge-WpError.aspx');
    expect(p.notes.map((n) => n.ruleId)).toContain('CLS-NOTE-WEBPARTS');
    expect(p.webParts).toEqual([{ id: '9e9e9e9e-0009-4a5b-8c9d-00000000ee09', typeName: 'Unknown', zoneId: 'wiki' }]);
    expect(disposition('/Edge-WpError.aspx')).toBe('AssistedConvert');
  });

  it('coverage: access-denied list -> partial; access-denied web recorded; others scanned', () => {
    const cov = (end: string): IWebCoverage => result.webCoverage.filter((c) => c.webUrl === SITE + end)[0];
    expect(cov('').status).toBe('partial');
    expect(cov('').reasons[0].ruleId).toBe('CLS-SCAN-LIST-DENIED');
    expect(cov('').reasons[0].text).toContain('Restricted Pages');
    expect(cov('/news').status).toBe('scanned');
    expect(cov('/secret').status).toBe('access-denied');
    expect(result.customScript).toEqual({ state: 'blocked', source: 'effective-permissions' });
  });

  it('every reason and note is plain language with a rule id', () => {
    const reasons = items.reduce((a, i) => a.concat(i.reasons), [] as { ruleId: string; text: string }[]);
    result.classicPages.forEach((p) => p.notes.forEach((x) => reasons.push(x)));
    reasons.forEach((r) => {
      expect(r.ruleId).toMatch(/^[A-Z]+(-[A-Z0-9]+)+$/);
      expect(r.text).toMatch(/[.)]$/);
    });
  });
});

describe('classic scanner robustness', () => {
  it('pages through list continuations', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    const small = await scan(provider, { scanner: { listPageSize: 2 } });
    const big = await scan(FakeProvider.load('edge/edge-site.json'));
    expect(small.classicPages.map((p) => p.id).sort()).toEqual(big.classicPages.map((p) => p.id).sort());
    expect(provider.calls.filter((c) => c.method === 'getListItems' && c.args === 'b0000001-0000-4000-8000-000000000000').length).toBe(8);
  });

  it('respects cancellation: stops early, marks coverage cancelled and does not throw', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    const signal: ICancellationSignal & { aborted: boolean } = { aborted: false };
    let fileReads = 0;
    provider.onCall = (m) => {
      if (m === 'getWebParts' && ++fileReads === 3) signal.aborted = true;
    };
    const r = await scan(provider, { signal });
    expect(r.classicPages.length).toBe(3);
    expect(r.webCoverage[0].status).toBe('cancelled');
    expect(r.webCoverage.slice(1).every((c) => c.status === 'cancelled')).toBe(true);
    expect(provider.calls.filter((c) => c.method === 'getWeb')).toHaveLength(1);
  });

  it('an already-aborted signal reads nothing beyond the site-level state', async () => {
    const provider = FakeProvider.load('seed/seed-site.json');
    const r = await scan(provider, { signal: { aborted: true } });
    expect(r.classicPages).toHaveLength(0);
    expect(provider.calls.filter((c) => c.method === 'getLists')).toHaveLength(0);
    expect(r.webCoverage.every((c) => c.status === 'cancelled')).toBe(true);
  });

  it('a very large generated wiki page -> AssistedConvert (CLS-PAGE-LARGE), complex', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    const para = '<p>' + 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(20) + '</p>';
    provider.fileOverrides['field:/sites/ClassicEdge/SitePages/Edge-Broken.aspx:WikiField'] = '<div>' + para.repeat(60) + '</div>';
    const r = await scan(provider);
    const p = r.classicPages.filter((x) => (x.location.pageUrl || '').endsWith('/Edge-Broken.aspx'))[0];
    expect(p.textLength).toBeGreaterThan(60000);
    const wi = itemFor(classify(r), '/Edge-Broken.aspx');
    expect(wi.disposition).toBe('AssistedConvert');
    expect(wi.reasons[0].ruleId).toBe('CLS-PAGE-LARGE');
    expect(wi.complexity).toBe('complex');
  });

  it('a page file over the content limit is truncated and noted, without failing', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    const r = await scan(provider, { maxContentBytes: 400 });
    const p = r.classicPages.filter((x) => (x.location.pageUrl || '').endsWith('/Edge-Zones.aspx'))[0];
    expect(p.notes.map((n) => n.ruleId)).toContain('CLS-NOTE-TRUNCATED');
  });

  it('custom JSLink on a list view is read and profiled (standard JSLink values are ignored)', async () => {
    const provider = FakeProvider.load('edge/edge-site.json');
    const parts = provider.data.webParts['/sites/ClassicEdge/Shared Documents/Edge-Zones.aspx'];
    parts[1].properties.JSLink = 'clienttemplates.js|~site/SiteAssets/render-tasks.js';
    provider.fileOverrides['/sites/ClassicEdge/SiteAssets/render-tasks.js'] = 'SPClientTemplates.TemplateManager.RegisterTemplateOverrides({ Templates: { Item: function (ctx) { return "<b>" + ctx.CurrentItem.Title + "</b>"; } } });';
    const r = await scan(provider);
    const js = r.scriptCustomisations.filter((s) => s.carrier === 'JSLink');
    expect(js).toHaveLength(1);
    expect(js[0].linkedUrl).toBe('https://contoso.sharepoint.com/sites/ClassicEdge/SiteAssets/render-tasks.js');
    expect(js[0].profile.kind).toBe('static-presentational');
    expect(js[0].scriptLength).toBeGreaterThan(50);
  });

  it('provider errors on site-level calls are recorded, not thrown', async () => {
    const provider = FakeProvider.load('seed/seed-site.json');
    provider.data.failures['getCustomScriptState:https://contoso.sharepoint.com/sites/ClassicSeed'] = 'access-denied';
    provider.data.failures['getFeatures:site:https://contoso.sharepoint.com/sites/ClassicSeed'] = 'transient';
    provider.data.failures['getLists:https://contoso.sharepoint.com/sites/ClassicSeed/blog'] = 'access-denied';
    const r = await scan(provider);
    expect(r.customScript!.state).toBe('unknown');
    expect(r.warnings.map((w) => w.ruleId)).toContain('CLS-SCAN-SITE-FEATURES');
    expect(r.webCoverage[2].status).toBe('access-denied');
    expect(r.classicPages.length).toBe(8);
  });
});
