/**
 * End-to-end: scanner + classifier over the SEED-SPEC.md fixtures (S1-S9).
 */
import { FakeProvider } from './support/fakeProvider';
import { classify, itemFor, scan } from './support/context';
import type { IClassicPageFinding, IScriptCustomisationFinding, ISiteScanResult, IWorkItem } from '../../src/contracts';

describe('classic scanner over the seed site (SEED-SPEC S1-S9)', () => {
  let provider: FakeProvider;
  let result: ISiteScanResult;
  let items: IWorkItem[];

  beforeAll(async () => {
    provider = FakeProvider.load('seed/seed-site.json');
    result = await scan(provider);
    items = classify(result);
  });

  const page = (end: string): IClassicPageFinding => {
    const p = result.classicPages.filter((x) => (x.location.pageUrl || '').toLowerCase().endsWith(end.toLowerCase()));
    expect(p).toHaveLength(1);
    return p[0];
  };
  const scriptsOf = (end: string): IScriptCustomisationFinding[] => result.scriptCustomisations.filter((s) => s.pageFindingId === page(end).id);

  it('returns custom script state once per site', () => {
    expect(result.customScript).toEqual(expect.objectContaining({ state: 'allowed' }));
    expect(provider.calls.filter((c) => c.method === 'getCustomScriptState')).toHaveLength(1);
    expect(provider.calls.filter((c) => c.method === 'getFeatures' && c.args.indexOf('site:') === 0)).toHaveLength(1);
  });

  it('finds the expected classic pages and no HTML pages or other files', () => {
    const urls = result.classicPages.map((p) => p.location.serverRelativeUrl).sort();
    expect(urls).toEqual(
      [
        '/sites/ClassicSeed/SitePages/Home.aspx',
        '/sites/ClassicSeed/SitePages/Seed-Wiki.aspx',
        '/sites/ClassicSeed/SitePages/Seed-ScriptStatic.aspx',
        '/sites/ClassicSeed/SitePages/Seed-ScriptRest.aspx',
        '/sites/ClassicSeed/SitePages/Seed-CEWP.aspx',
        '/sites/ClassicSeed/Shared Documents/Seed-WebPartPage.aspx',
        '/sites/ClassicSeed/publishing/Pages/default.aspx',
        '/sites/ClassicSeed/publishing/Pages/Seed-Publishing.aspx',
        '/sites/ClassicSeed/blog/Lists/Posts/1_.000'
      ].sort()
    );
    expect(result.htmlPages).toHaveLength(0);
  });

  it('skips hidden system libraries and non-page lists', () => {
    const listCalls = provider.calls.filter((c) => c.method === 'getListItems').map((c) => c.args);
    expect(listCalls).not.toContain('a1000000-0000-4000-8000-0000000001f0'); // Form Templates (hidden)
    expect(listCalls).not.toContain('a1000000-0000-4000-8000-000000000100'); // SeedTasks (custom list)
    expect(listCalls).not.toContain('a3000000-0000-4000-8000-000000000302'); // Comments
  });

  it('S1 wiki page: WikiPage with text, image and link -> AutoConvert', () => {
    const p = page('/SitePages/Seed-Wiki.aspx');
    expect(p.pageType).toBe('WikiPage');
    expect(p.imageCount).toBe(1);
    expect(p.linkCount).toBe(1);
    expect(p.textLength).toBeGreaterThan(50);
    expect(p.scriptFindingIds).toHaveLength(0);
    expect(itemFor(items, '/SitePages/Seed-Wiki.aspx').disposition).toBe('AutoConvert');
  });

  it('S2 web part page with a list view: WebPartPage, standard shell script ignored -> AutoConvert', () => {
    const p = page('/Shared%20Documents/Seed-WebPartPage.aspx');
    expect(p.pageType).toBe('WebPartPage');
    expect(p.webParts.map((w) => w.typeName)).toEqual(['XsltListViewWebPart']);
    expect(p.scriptFindingIds).toHaveLength(0);
    expect(p.layoutHint).toContain('FullPage');
    const wi = itemFor(items, '/Shared%20Documents/Seed-WebPartPage.aspx');
    expect(['AutoConvert', 'AssistedConvert']).toContain(wi.disposition);
    expect(wi.disposition).toBe('AutoConvert');
  });

  it('S3 publishing subsite: publishing site finding and publishing page -> AssistedConvert', () => {
    expect(result.publishingSites).toHaveLength(1);
    const site = result.publishingSites[0];
    expect(site.location.webUrl).toBe('https://contoso.sharepoint.com/sites/ClassicSeed/publishing');
    expect(site.templateInRetirementList).toBe(true);
    expect(site.publishingSiteFeatureActive).toBe(true);
    expect(site.publishingWebFeatureActive).toBe(true);
    expect(site.publishingPageCount).toBe(2);
    expect(site.pageLayoutsInUse.sort()).toEqual(['ArticleLeft', 'WelcomeLinks']);
    expect(site.customMasterPage).toBeUndefined();
    const p = page('/publishing/Pages/Seed-Publishing.aspx');
    expect(p.pageType).toBe('PublishingPage');
    expect(p.pageLayout).toEqual({ url: '/sites/ClassicSeed/_catalogs/masterpage/ArticleLeft.aspx', name: 'ArticleLeft' });
    expect(itemFor(items, '/publishing/Pages/Seed-Publishing.aspx').disposition).toBe('AssistedConvert');
    const siteItem = items.filter((i) => i.subject === 'publishing-site');
    expect(siteItem).toHaveLength(1);
    expect(siteItem[0].disposition).toBe('AssistedConvert');
    expect(siteItem[0].reasons[0].ruleId).toBe('CLS-PUB-SITE');
  });

  it('S4 blog post: BlogPage by Body -> AssistedConvert', () => {
    const p = page('/blog/Lists/Posts/Post.aspx?ID=1');
    expect(p.pageType).toBe('BlogPage');
    expect(p.title).toBe('Seed blog post');
    expect(itemFor(items, '/blog/Lists/Posts/Post.aspx?ID=1').disposition).toBe('AssistedConvert');
  });

  it('S5 static Script Editor: static-presentational -> HtmlPageCandidate', () => {
    const s = scriptsOf('/SitePages/Seed-ScriptStatic.aspx');
    expect(s).toHaveLength(1);
    expect(s[0].carrier).toBe('ScriptEditorWebPart');
    expect(s[0].profile.kind).toBe('static-presentational');
    expect(s[0].scriptHash).toMatch(/^[0-9a-f]{8}$/);
    const wi = itemFor(items, '/SitePages/Seed-ScriptStatic.aspx');
    expect(wi.disposition).toBe('HtmlPageCandidate');
    expect(wi.dataSourceNote).toBeUndefined();
    expect(wi.findingIds).toContain(s[0].id);
  });

  it('S6 REST Script Editor: sharepoint-data lists-only -> HtmlPageCandidate with data-source note', () => {
    const s = scriptsOf('/SitePages/Seed-ScriptRest.aspx');
    expect(s).toHaveLength(1);
    expect(s[0].profile.kind).toBe('sharepoint-data');
    expect(s[0].profile.sharePointDataScope).toBe('lists-only');
    expect(s[0].profile.usesListsOrExcelOnly).toBe(true);
    const wi = itemFor(items, '/SitePages/Seed-ScriptRest.aspx');
    expect(wi.disposition).toBe('HtmlPageCandidate');
    expect(wi.dataSourceNote).toContain("list 'SeedTasks'");
  });

  it('S7 Content Editor link to jQuery from code.jquery.com: ContentEditorContentLink third-party -> RebuildSPFx', () => {
    const s = scriptsOf('/SitePages/Seed-CEWP.aspx');
    expect(s).toHaveLength(1);
    expect(s[0].carrier).toBe('ContentEditorContentLink');
    expect(s[0].linkedUrl).toBe('https://contoso.sharepoint.com/sites/ClassicSeed/SiteAssets/seed-cewp.html');
    expect(s[0].profile.kind).toBe('third-party-library');
    expect(s[0].profile.thirdPartyLibraries).toContain('jquery');
    expect(s[0].profile.externalHosts).toContain('code.jquery.com');
    const dep = s[0].dependencies.filter((d) => d.host === 'code.jquery.com')[0];
    expect(dep).toEqual(expect.objectContaining({ kind: 'script', originClass: 'blocked-other', sandboxIncompatible: true, library: 'jquery' }));
    expect(itemFor(items, '/SitePages/Seed-CEWP.aspx').disposition).toBe('RebuildSPFx');
  });

  it('home page with a documents list view: AutoConvert (standard JSLink ignored)', () => {
    const p = page('/SitePages/Home.aspx');
    expect(p.webParts[0].zoneId).toBe('wpz');
    expect(p.scriptFindingIds).toHaveLength(0);
    expect(itemFor(items, '/SitePages/Home.aspx').disposition).toBe('AutoConvert');
  });

  it('publishing welcome page with Summary Links: AssistedConvert with unmappable web part reason', () => {
    const wi = itemFor(items, '/publishing/Pages/default.aspx');
    expect(wi.disposition).toBe('AssistedConvert');
    expect(wi.reasons.map((r) => r.ruleId)).toEqual(expect.arrayContaining(['CLS-PAGE-PUBLISHING', 'CLS-PAGE-UNMAPPABLE-WEBPARTS']));
  });

  it('records full coverage per web', () => {
    expect(result.webCoverage).toHaveLength(3);
    result.webCoverage.forEach((c) => expect(c.status).toBe('scanned'));
    const root = result.webCoverage[0];
    expect(root.listsInspected).toBe(3); // Site Pages, Documents, Site Assets
    expect(root.pagesInspected).toBe(6);
    expect(result.pagesInspected).toBe(9);
  });

  it('every work item has at least one plain-language reason', () => {
    items.forEach((i) => {
      expect(i.reasons.length).toBeGreaterThan(0);
      i.reasons.forEach((r) => expect(r.text.length).toBeGreaterThan(10));
    });
    expect(items).toHaveLength(10); // 9 pages + 1 publishing site
  });

  it('finding ids are deterministic across runs', async () => {
    const again = await scan(FakeProvider.load('seed/seed-site.json'));
    expect(again.classicPages.map((p) => p.id)).toEqual(result.classicPages.map((p) => p.id));
    expect(again.scriptCustomisations.map((p) => p.id)).toEqual(result.scriptCustomisations.map((p) => p.id));
  });
});
