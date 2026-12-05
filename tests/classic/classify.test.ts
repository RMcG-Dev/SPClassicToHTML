/**
 * classifyFindings: one test per rule id in CLASSIFICATION_RULES, precedence, complexity and
 * the data-source note.
 */
import type {
  IClassicPageFinding,
  IHtmlPageFinding,
  IPublishingSiteFinding,
  IScriptCustomisationFinding,
  IScriptProfile,
  IWebPartInstance,
  IWorkItem
} from '../../src/contracts';
import {
  CLASSIFICATION_RULES,
  classifyFindings,
  DISPOSITION_RANK,
  LARGE_PAGE_TEXT_LENGTH,
  RULE,
  SCRIPT_LENGTH_MODERATE_MAX,
  TEXT_LENGTH_SIMPLE_MAX,
  WEB_PARTS_MODERATE_MAX
} from '../../src/engine/classify';

const SITE = 'https://contoso.sharepoint.com/sites/A';
let n = 0;

function page(over: Partial<IClassicPageFinding> = {}): IClassicPageFinding {
  n++;
  return {
    kind: 'classic-page',
    id: 'classic-page:' + n,
    location: { siteUrl: SITE, webUrl: SITE, pageUrl: SITE + '/SitePages/p' + n + '.aspx' },
    pageType: 'WikiPage',
    title: 'Page ' + n,
    webParts: [],
    textLength: 200,
    imageCount: 1,
    linkCount: 1,
    scriptFindingIds: [],
    notes: [],
    ...over
  };
}

function wp(typeName: string): IWebPartInstance {
  return { typeName };
}

function profile(kind: IScriptProfile['kind'], scope: IScriptProfile['sharePointDataScope'] = 'none'): IScriptProfile {
  return { kind, signals: [], sharePointDataScope: scope, usesListsOrExcelOnly: scope === 'lists-only', thirdPartyLibraries: kind === 'third-party-library' ? ['jquery'] : [], externalHosts: kind === 'external-service' ? ['api.fabrikam.example'] : [] };
}

function script(p: IClassicPageFinding | undefined, prof: IScriptProfile, over: Partial<IScriptCustomisationFinding> = {}): IScriptCustomisationFinding {
  n++;
  const s: IScriptCustomisationFinding = {
    kind: 'script-customisation',
    id: 'script-customisation:' + n,
    location: p ? p.location : { siteUrl: SITE, webUrl: SITE },
    carrier: 'ScriptEditorWebPart',
    pageFindingId: p ? p.id : undefined,
    scriptLength: 500,
    profile: prof,
    dependencies: [],
    notes: [],
    ...over
  };
  if (p) p.scriptFindingIds.push(s.id);
  return s;
}

function run(pages: IClassicPageFinding[], scripts: IScriptCustomisationFinding[] = [], pubs: IPublishingSiteFinding[] = [], html: IHtmlPageFinding[] = []): IWorkItem[] {
  return classifyFindings({ classicPages: pages, scriptCustomisations: scripts, publishingSites: pubs, htmlPages: html });
}

function one(p: IClassicPageFinding, scripts: IScriptCustomisationFinding[] = []): IWorkItem {
  return run([p], scripts)[0];
}

function pub(over: Partial<IPublishingSiteFinding> = {}): IPublishingSiteFinding {
  n++;
  return {
    kind: 'publishing-site',
    id: 'publishing-site:' + n,
    location: { siteUrl: SITE, webUrl: SITE + '/pub' + n },
    webTemplate: 'CMSPUBLISHING#0',
    templateInRetirementList: true,
    publishingSiteFeatureActive: true,
    publishingWebFeatureActive: true,
    publishingPageCount: 3,
    pageLayoutsInUse: ['ArticleLeft'],
    notes: [],
    ...over
  };
}

function htmlPage(risk: IHtmlPageFinding['risk']): IHtmlPageFinding {
  n++;
  return {
    kind: 'html-page',
    id: 'html-page:' + n,
    location: { siteUrl: SITE, webUrl: SITE, pageUrl: SITE + '/SitePages/h' + n + '.html' },
    fileName: 'h' + n + '.html',
    dependencies: [],
    patterns: [],
    risk,
    riskReasons: risk === 'low' ? [] : [{ ruleId: 'HTML-DEP-FETCH', text: 'Calls an outside service.' }],
    contentAnalysed: true,
    notes: []
  };
}

describe('classification rules (one test per rule id)', () => {
  const covered: string[] = [];
  const expectRule = (item: IWorkItem, ruleId: string, disposition: string): void => {
    covered.push(ruleId);
    expect(item.disposition).toBe(disposition);
    expect(item.reasons[0].ruleId).toBe(ruleId);
    expect(item.reasons[0].text.length).toBeGreaterThan(20);
  };

  it(RULE.SCRIPT_EXTERNAL, () => {
    const p = page();
    const item = one(p, [script(p, profile('external-service'))]);
    expectRule(item, RULE.SCRIPT_EXTERNAL, 'RebuildSPFx');
    expect(item.reasons[0].text).toContain('api.fabrikam.example');
  });
  it(RULE.SCRIPT_THIRD_PARTY, () => {
    const p = page();
    expectRule(one(p, [script(p, profile('third-party-library'))]), RULE.SCRIPT_THIRD_PARTY, 'RebuildSPFx');
  });
  it(RULE.SCRIPT_SP_BROADER, () => {
    const p = page();
    expectRule(one(p, [script(p, profile('sharepoint-data', 'broader-rest'))]), RULE.SCRIPT_SP_BROADER, 'RebuildSPFx');
  });
  it(RULE.SCRIPT_SP_CSOM, () => {
    const p = page();
    expectRule(one(p, [script(p, profile('sharepoint-data', 'csom'))]), RULE.SCRIPT_SP_CSOM, 'RebuildSPFx');
  });
  it(RULE.SCRIPT_UNKNOWN, () => {
    const p = page();
    expectRule(one(p, [script(p, profile('unknown'))]), RULE.SCRIPT_UNKNOWN, 'ManualReview');
  });
  it(RULE.SCRIPT_SP_LISTS + ' (with data-source note naming the list)', () => {
    const p = page();
    const s = script(p, profile('sharepoint-data', 'lists-only'), {
      dependencies: [
        { kind: 'fetch', reference: "/sites/A/_api/web/lists/getbytitle('SeedTasks')/items", originClass: 'same-tenant', sandboxIncompatible: true, needsAllowList: false, reason: { ruleId: 'x', text: 'x' } },
        { kind: 'fetch', reference: '/sites/A/Docs/Budget.xlsx', originClass: 'same-tenant', sandboxIncompatible: true, needsAllowList: false, reason: { ruleId: 'x', text: 'x' } }
      ]
    });
    const item = one(p, [s]);
    expectRule(item, RULE.SCRIPT_SP_LISTS, 'HtmlPageCandidate');
    expect(item.dataSourceNote).toBe("Live data from list 'SeedTasks', Excel file 'Budget.xlsx'. Re-point to the HTML page list or Excel data connection.");
  });
  it(RULE.SCRIPT_SP_LISTS + ' without resolvable names still gets a note', () => {
    const p = page();
    expect(one(p, [script(p, profile('sharepoint-data', 'lists-only'))]).dataSourceNote).toContain('confirmed during conversion');
  });
  it(RULE.SCRIPT_STATIC, () => {
    const p = page();
    const item = one(p, [script(p, profile('static-presentational'))]);
    expectRule(item, RULE.SCRIPT_STATIC, 'HtmlPageCandidate');
    expect(item.dataSourceNote).toBeUndefined();
  });
  it(RULE.SCRIPT_MASTER + ' (custom master page script on a web without publishing)', () => {
    const s = script(undefined, profile('static-presentational'), { carrier: 'CustomMasterPage', location: { siteUrl: SITE, webUrl: SITE + '/team', pageUrl: SITE + '/_catalogs/masterpage/brand.master' } });
    const items = run([], [s]);
    expect(items).toHaveLength(1);
    expect(items[0].subject).toBe('script-customisation');
    expectRule(items[0], RULE.SCRIPT_MASTER, 'RebuildSPFx');
  });
  it(RULE.PAGE_WIKI_SIMPLE, () => {
    expectRule(one(page({ webParts: [wp('XsltListViewWebPart'), wp('ImageWebPart')] })), RULE.PAGE_WIKI_SIMPLE, 'AutoConvert');
  });
  it(RULE.PAGE_WEBPART_SIMPLE, () => {
    expectRule(one(page({ pageType: 'WebPartPage', webParts: [wp('XsltListViewWebPart'), wp('ContentEditorWebPart')] })), RULE.PAGE_WEBPART_SIMPLE, 'AutoConvert');
  });
  it(RULE.PAGE_UNMAPPABLE, () => {
    const item = one(page({ pageType: 'WebPartPage', webParts: [wp('SummaryLinkWebPart'), wp('Microsoft.SharePoint.Publishing.WebControls.ContentByQueryWebPart, Microsoft.SharePoint.Publishing')] }));
    expectRule(item, RULE.PAGE_UNMAPPABLE, 'AssistedConvert');
    expect(item.reasons[0].text).toContain('SummaryLinkWebPart');
    expect(item.complexity).not.toBe('simple');
  });
  it(RULE.PAGE_UNMAPPABLE + ' (custom / third-party web part)', () => {
    expect(one(page({ webParts: [wp('Fabrikam.WebParts.WeatherWebPart, Fabrikam.WebParts')] })).disposition).toBe('AssistedConvert');
  });
  it(RULE.PAGE_LARGE, () => {
    expectRule(one(page({ textLength: LARGE_PAGE_TEXT_LENGTH + 1 })), RULE.PAGE_LARGE, 'AssistedConvert');
  });
  it(RULE.PAGE_PUBLISHING, () => {
    const item = one(page({ pageType: 'PublishingPage', pageLayout: { url: '/_catalogs/masterpage/ArticleLeft.aspx', name: 'ArticleLeft' } }));
    expectRule(item, RULE.PAGE_PUBLISHING, 'AssistedConvert');
    expect(item.reasons.map((r) => r.ruleId)).not.toContain(RULE.PAGE_PUBLISHING_CUSTOM_LAYOUT);
  });
  it(RULE.PAGE_PUBLISHING_CUSTOM_LAYOUT, () => {
    const item = one(page({ pageType: 'PublishingPage', pageLayout: { name: 'ContosoNewsLayout' } }));
    covered.push(RULE.PAGE_PUBLISHING_CUSTOM_LAYOUT);
    expect(item.disposition).toBe('AssistedConvert');
    expect(item.reasons.map((r) => r.ruleId)).toEqual([RULE.PAGE_PUBLISHING, RULE.PAGE_PUBLISHING_CUSTOM_LAYOUT]);
    expect(item.complexity).toBe('moderate');
  });
  it(RULE.PAGE_BLOG, () => {
    expectRule(one(page({ pageType: 'BlogPage' })), RULE.PAGE_BLOG, 'AssistedConvert');
  });
  it(RULE.PAGE_ASPX, () => {
    expectRule(one(page({ pageType: 'AspxPage' })), RULE.PAGE_ASPX, 'ManualReview');
  });
  it(RULE.PAGE_ASPX + ' even when empty', () => {
    expect(one(page({ pageType: 'AspxPage', textLength: 0, imageCount: 0, linkCount: 0 })).disposition).toBe('ManualReview');
  });
  it(RULE.PAGE_DELVE + ' (never Retire)', () => {
    expectRule(one(page({ pageType: 'DelveBlogPage', textLength: 0, imageCount: 0, linkCount: 0 })), RULE.PAGE_DELVE, 'ManualReview');
  });
  it(RULE.PAGE_EMPTY, () => {
    const item = one(page({ textLength: 0, imageCount: 0, linkCount: 0, webParts: [wp('TitleBarWebPart')] }));
    expectRule(item, RULE.PAGE_EMPTY, 'Retire');
    expect(item.reasons[0].text).toContain('confirm');
  });
  it(RULE.PAGE_EMPTY + ' with navigation checked: no navigation-unknown reason', () => {
    const item = one(page({ textLength: 0, imageCount: 0, linkCount: 0, inSiteNavigation: false, isWelcomePage: false }));
    expect(item.disposition).toBe('Retire');
    expect(item.reasons.map((r) => r.ruleId)).toEqual([RULE.PAGE_EMPTY]);
  });
  it(RULE.PAGE_EMPTY_NAV_UNKNOWN + ' (stays Retire, says navigation was not checked)', () => {
    const item = one(page({ textLength: 0, imageCount: 0, linkCount: 0, isWelcomePage: false }));
    covered.push(RULE.PAGE_EMPTY_NAV_UNKNOWN);
    expect(item.disposition).toBe('Retire');
    expect(item.reasons.map((r) => r.ruleId)).toEqual([RULE.PAGE_EMPTY, RULE.PAGE_EMPTY_NAV_UNKNOWN]);
    expect(item.reasons[1].text).toContain('navigation could not be checked');
    expect(item.complexity).toBe('simple');
  });
  it(RULE.PAGE_EMPTY_DEFAULT + ' (the empty home page goes to a person)', () => {
    const item = one(page({ textLength: 0, imageCount: 0, linkCount: 0, isWelcomePage: true, inSiteNavigation: false }));
    expectRule(item, RULE.PAGE_EMPTY_DEFAULT, 'ManualReview');
    expect(item.reasons.map((r) => r.ruleId)).toEqual([RULE.PAGE_EMPTY_DEFAULT]);
    expect(item.reasons[0].text).toContain("site's home page");
  });
  it(RULE.PAGE_EMPTY_NAV, () => {
    const item = one(page({ textLength: 0, imageCount: 0, linkCount: 0, inSiteNavigation: true }));
    expectRule(item, RULE.PAGE_EMPTY_NAV, 'ManualReview');
    expect(item.reasons.map((r) => r.ruleId)).not.toContain(RULE.PAGE_EMPTY);
  });
  it(RULE.PAGE_EMPTY_LINKED + ' (links compared case-insensitively, without fragment or query, %20 decoded)', () => {
    const target = page({ textLength: 0, imageCount: 0, linkCount: 0, inSiteNavigation: false });
    target.location.pageUrl = SITE + '/SitePages/Old%20Page.aspx';
    const linker = page({ outboundLinks: [SITE.toUpperCase() + '/sitepages/old page.aspx?web=1#top'] });
    const items = run([target, linker]);
    expectRule(items[0], RULE.PAGE_EMPTY_LINKED, 'ManualReview');
    expect(items[0].reasons[0].text).toContain('Linked from 1 other page(s).');
    expect(items[1].disposition).toBe('AutoConvert');
  });
  it('a page linking to itself does not count as an inbound link', () => {
    const self = page({ textLength: 0, imageCount: 0, linkCount: 0, inSiteNavigation: false });
    self.outboundLinks = [self.location.pageUrl as string];
    expect(one(self).disposition).toBe('Retire');
  });
  it('blog post links keep the post id: another post id does not count', () => {
    const post = page({ pageType: 'BlogPage', textLength: 0, imageCount: 0, linkCount: 0, inSiteNavigation: false });
    post.location.pageUrl = SITE + '/Lists/Posts/Post.aspx?ID=7';
    const other = page({ outboundLinks: [SITE + '/Lists/Posts/Post.aspx?ID=8'] });
    expect(run([post, other])[0].disposition).toBe('Retire');
    const linking = page({ outboundLinks: [SITE + '/lists/posts/post.aspx?Source=x&id=7'] });
    expectRule(run([post, linking])[0], RULE.PAGE_EMPTY_LINKED, 'ManualReview');
  });
  it('an empty page with several causes lists one reason per cause', () => {
    const target = page({ textLength: 0, imageCount: 0, linkCount: 0, isWelcomePage: true, inSiteNavigation: true });
    const linker = page({ outboundLinks: [target.location.pageUrl as string] });
    const item = run([target, linker])[0];
    expect(item.disposition).toBe('ManualReview');
    expect(item.reasons.map((r) => r.ruleId)).toEqual([RULE.PAGE_EMPTY_DEFAULT, RULE.PAGE_EMPTY_NAV, RULE.PAGE_EMPTY_LINKED]);
  });
  it('home page, navigation and links do not change a page that has content', () => {
    expect(one(page({ isWelcomePage: true, inSiteNavigation: true })).disposition).toBe('AutoConvert');
  });
  it(RULE.PUB_SITE, () => {
    const items = run([], [], [pub()]);
    expectRule(items[0], RULE.PUB_SITE, 'AssistedConvert');
    expect(items[0].subject).toBe('publishing-site');
  });
  it(RULE.PUB_SITE_CUSTOM_MASTER + ' (and the master page script is covered by the site item)', () => {
    const site = pub({ customMasterPage: '/sites/A/_catalogs/masterpage/brand.master' });
    const s = script(undefined, profile('third-party-library'), { carrier: 'CustomMasterPage', location: { siteUrl: SITE, webUrl: site.location.webUrl + '/' } });
    const items = run([], [s], [site]);
    expect(items).toHaveLength(1);
    expectRule(items[0], RULE.PUB_SITE_CUSTOM_MASTER, 'ManualReview');
    expect(items[0].findingIds).toEqual([site.id, s.id]);
    expect(items[0].complexity).toBe('moderate');
  });
  it(RULE.HTML_RISK_HIGH, () => {
    const items = run([], [], [], [htmlPage('high')]);
    expectRule(items[0], RULE.HTML_RISK_HIGH, 'ManualReview');
    expect(items[0].reasons.map((r) => r.ruleId)).toContain('HTML-DEP-FETCH');
    expect(items[0].complexity).toBe('complex');
  });
  it(RULE.HTML_RISK_MEDIUM, () => {
    const items = run([], [], [], [htmlPage('medium')]);
    expectRule(items[0], RULE.HTML_RISK_MEDIUM, 'ManualReview');
    expect(items[0].complexity).toBe('moderate');
  });
  it('low-risk HTML pages produce no work item', () => {
    expect(run([], [], [], [htmlPage('low')])).toHaveLength(0);
  });

  afterAll(() => {
    // Every rule in the table has a test above.
    CLASSIFICATION_RULES.forEach((r) => expect(covered).toContain(r.id));
  });
});

describe('precedence (RebuildSPFx > ManualReview > HtmlPageCandidate > AssistedConvert > AutoConvert > Retire)', () => {
  it('DISPOSITION_RANK encodes the documented order', () => {
    const order = Object.keys(DISPOSITION_RANK).sort((a, b) => DISPOSITION_RANK[b as keyof typeof DISPOSITION_RANK] - DISPOSITION_RANK[a as keyof typeof DISPOSITION_RANK]);
    expect(order).toEqual(['RebuildSPFx', 'ManualReview', 'HtmlPageCandidate', 'AssistedConvert', 'AutoConvert', 'Retire']);
  });
  it('a script needing SPFx outranks an unknown script', () => {
    const p = page();
    const item = one(p, [script(p, profile('unknown')), script(p, profile('third-party-library'))]);
    expect(item.disposition).toBe('RebuildSPFx');
    expect(item.reasons.map((r) => r.ruleId)).toEqual([RULE.SCRIPT_THIRD_PARTY, RULE.SCRIPT_UNKNOWN, RULE.PAGE_WIKI_SIMPLE]);
  });
  it('an unknown script outranks static and lists-only scripts', () => {
    const p = page();
    expect(one(p, [script(p, profile('static-presentational')), script(p, profile('unknown')), script(p, profile('sharepoint-data', 'lists-only'))]).disposition).toBe('ManualReview');
  });
  it('static and lists-only scripts together stay HtmlPageCandidate with a data-source note', () => {
    const p = page();
    const item = one(p, [script(p, profile('static-presentational')), script(p, profile('sharepoint-data', 'lists-only'))]);
    expect(item.disposition).toBe('HtmlPageCandidate');
    expect(item.dataSourceNote).toBeDefined();
  });
  it('any script outranks the page-type rules (publishing page with a static script)', () => {
    const p = page({ pageType: 'PublishingPage', pageLayout: { name: 'ArticleLeft' } });
    expect(one(p, [script(p, profile('static-presentational'))]).disposition).toBe('HtmlPageCandidate');
  });
  it('a custom ASPX page stays ManualReview with a static script, but RebuildSPFx wins over it', () => {
    const p1 = page({ pageType: 'AspxPage' });
    expect(one(p1, [script(p1, profile('static-presentational'))]).disposition).toBe('ManualReview');
    const p2 = page({ pageType: 'AspxPage' });
    expect(one(p2, [script(p2, profile('external-service'))]).disposition).toBe('RebuildSPFx');
  });
  it('a page with only a script is not empty (never Retire)', () => {
    const p = page({ textLength: 0, imageCount: 0, linkCount: 0 });
    expect(one(p, [script(p, profile('static-presentational'))]).disposition).toBe('HtmlPageCandidate');
  });
  it('unmappable web parts outrank AutoConvert', () => {
    expect(one(page({ webParts: [wp('XsltListViewWebPart'), wp('SummaryLinkWebPart')] })).disposition).toBe('AssistedConvert');
  });
});

describe('complexity thresholds', () => {
  it('simple page', () => {
    expect(one(page()).complexity).toBe('simple');
  });
  it('more text than TEXT_LENGTH_SIMPLE_MAX is moderate', () => {
    expect(one(page({ textLength: TEXT_LENGTH_SIMPLE_MAX + 1 })).complexity).toBe('moderate');
  });
  it('more web parts than WEB_PARTS_MODERATE_MAX is complex', () => {
    const parts: IWebPartInstance[] = [];
    for (let i = 0; i <= WEB_PARTS_MODERATE_MAX; i++) parts.push(wp('XsltListViewWebPart'));
    expect(one(page({ webParts: parts })).complexity).toBe('complex');
  });
  it('long or many scripts raise complexity', () => {
    const p1 = page();
    expect(one(p1, [script(p1, profile('static-presentational'), { scriptLength: 3000 })]).complexity).toBe('moderate');
    const p2 = page();
    expect(one(p2, [script(p2, profile('static-presentational'), { scriptLength: SCRIPT_LENGTH_MODERATE_MAX + 1 })]).complexity).toBe('complex');
  });
  it('publishing sites scale with pages and layouts', () => {
    expect(run([], [], [pub({ publishingPageCount: 500, pageLayoutsInUse: ['A', 'B', 'C', 'D', 'E', 'F'] })])[0].complexity).toBe('complex');
  });
});

describe('work item shape', () => {
  it('one item per classic page covering its script findings', () => {
    const p = page();
    const s1 = script(p, profile('static-presentational'));
    const s2 = script(p, profile('static-presentational'));
    const items = run([p, page()], [s1, s2]);
    expect(items).toHaveLength(2);
    expect(items[0].findingIds).toEqual([p.id, s1.id, s2.id]);
    expect(items[0].subject).toBe('classic-page');
    expect(items[0].pageUrl).toBe(p.location.pageUrl);
  });
  it('is deterministic', () => {
    const p = page();
    const s = script(p, profile('unknown'));
    expect(run([p], [s])).toEqual(run([p], [s]));
  });
});
