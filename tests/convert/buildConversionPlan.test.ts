import * as fs from 'fs';
import * as path from 'path';
import type {
  IClassicPageFinding,
  IConversionPlan,
  IPlannedWebPart,
  IScriptCustomisationFinding,
  IWebPartInstance,
  IWorkItem,
  ScriptProfileKind
} from '../../src/contracts';
import { makeFindingId } from '../../src/contracts';
import {
  WEB_PART_MAPPINGS,
  buildConversionPlan,
  lookupWebPartMapping,
  normaliseWebPartType,
  proposeTargetName
} from '../../src/engine/convert';
import { schemaValidator } from '../report/helpers';

const SITE = 'https://contoso.sharepoint.com/sites/plan';

function page(
  over: Partial<IClassicPageFinding> & Pick<IClassicPageFinding, 'pageType'>,
  name = 'Page.aspx'
): IClassicPageFinding {
  const sru = '/sites/plan/SitePages/' + name;
  return {
    kind: 'classic-page',
    id: makeFindingId('classic-page', SITE + '/SitePages/' + name),
    location: {
      siteUrl: SITE,
      webUrl: SITE,
      pageUrl: 'https://contoso.sharepoint.com' + sru,
      serverRelativeUrl: sru
    },
    webParts: [],
    scriptFindingIds: [],
    notes: [],
    ...over
  };
}

function wp(typeName: string, zoneId?: string, i = 0, extra?: Partial<IWebPartInstance>): IWebPartInstance {
  return {
    id: 'wp-' + typeName.replace(/\W/g, '') + '-' + (zoneId || 'x') + '-' + i,
    typeName,
    zoneId,
    zoneIndex: i,
    ...extra
  };
}

function script(
  p: IClassicPageFinding,
  kind: ScriptProfileKind,
  webPartId?: string,
  extra?: Partial<IScriptCustomisationFinding>
): IScriptCustomisationFinding {
  return {
    kind: 'script-customisation',
    id: makeFindingId('script-customisation', p.id, webPartId || 'inline', kind),
    location: { ...p.location },
    carrier: webPartId ? 'ScriptEditorWebPart' : 'PageInlineScript',
    pageFindingId: p.id,
    webPartId,
    scriptLength: 500,
    profile: { kind, signals: [], thirdPartyLibraries: [], externalHosts: [] },
    dependencies: [],
    notes: [],
    ...extra
  };
}

function workItem(p: IClassicPageFinding, disposition: IWorkItem['disposition']): IWorkItem {
  return {
    id: 'wi-' + p.id,
    subject: 'classic-page',
    findingIds: [p.id],
    siteUrl: SITE,
    pageUrl: p.location.pageUrl,
    title: 't',
    disposition,
    reasons: [{ ruleId: 'X', text: 'x' }],
    complexity: 'simple'
  };
}

function allParts(plan: IConversionPlan): IPlannedWebPart[] {
  const out: IPlannedWebPart[] = [];
  plan.sections.forEach((s) => s.columns.forEach((c) => c.webParts.forEach((w) => out.push(w))));
  return out;
}

function layoutOf(plan: IConversionPlan): string[] {
  return plan.sections.map((s) => s.layout);
}

const validatePlan = schemaValidator('ConversionPlan');

describe('buildConversionPlan: wiki layouts', () => {
  it.each([
    ['OneColumn', ['OneColumn']],
    ['OneColumnSideBar', ['TwoColumnLeft']],
    ['TwoColumns', ['TwoColumn']],
    ['TwoColumnsHeader', ['OneColumn', 'TwoColumn']],
    ['TwoColumnsHeaderFooter', ['OneColumn', 'TwoColumn', 'OneColumn']],
    ['ThreeColumns', ['ThreeColumn']],
    ['ThreeColumnsHeader', ['OneColumn', 'ThreeColumn']],
    ['ThreeColumnsHeaderFooter', ['OneColumn', 'ThreeColumn', 'OneColumn']],
    ['two columns with header and footer', ['OneColumn', 'TwoColumn', 'OneColumn']]
  ])('%s -> %j', (hint, expected) => {
    const plan = buildConversionPlan(page({ pageType: 'WikiPage', layoutHint: hint }), []);
    expect(layoutOf(plan)).toEqual(expected);
    const text = allParts(plan);
    expect(text).toHaveLength(1);
    expect(text[0]).toMatchObject({ target: 'Text', source: 'wiki-text', fidelity: 'exact' });
    expect(validatePlan(plan).errors).toBe('');
  });

  it('defaults an unknown wiki layout to one column with a note', () => {
    const plan = buildConversionPlan(page({ pageType: 'WikiPage', layoutHint: 'Mystery' }), []);
    expect(layoutOf(plan)).toEqual(['OneColumn']);
    expect(plan.fidelityNotes.map((n) => n.ruleId)).toContain('PLAN-LAYOUT-DEFAULT');
  });
});

describe('buildConversionPlan: web part zones', () => {
  it('maps Header, Left, Middle, Right and Footer zones', () => {
    const p = page({
      pageType: 'WebPartPage',
      webParts: [
        wp('ImageWebPart', 'Header'),
        wp('XsltListViewWebPart', 'LeftColumn'),
        wp('ListViewWebPart', 'MiddleColumn'),
        wp('PageViewerWebPart', 'RightColumn'),
        wp('ContentEditorWebPart', 'Footer')
      ]
    });
    const plan = buildConversionPlan(p, []);
    expect(layoutOf(plan)).toEqual(['OneColumn', 'ThreeColumn', 'OneColumn']);
    expect(plan.sections[0].columns[0].webParts[0].target).toBe('Image');
    expect(plan.sections[1].columns.map((c) => c.webParts.map((w) => w.target))).toEqual([
      ['List'],
      ['List'],
      ['Embed']
    ]);
    expect(plan.sections[2].columns[0].webParts[0].target).toBe('Text');
  });

  it('uses two columns when only Left and Right zones hold web parts', () => {
    const p = page({
      pageType: 'WebPartPage',
      webParts: [wp('ImageWebPart', 'LeftColumn'), wp('ImageWebPart', 'RightColumn', 1)]
    });
    const plan = buildConversionPlan(p, []);
    expect(layoutOf(plan)).toEqual(['TwoColumn']);
    expect(plan.sections[0].columns.map((c) => c.webParts.length)).toEqual([1, 1]);
  });

  it('places Middle and Right in different columns of a two-column section', () => {
    const p = page({
      pageType: 'WebPartPage',
      webParts: [wp('ImageWebPart', 'MiddleColumn'), wp('ImageWebPart', 'RightColumn', 1)]
    });
    const plan = buildConversionPlan(p, []);
    expect(plan.sections[0].columns.map((c) => c.webParts.length)).toEqual([1, 1]);
  });

  it('orders web parts by zone index', () => {
    const p = page({
      pageType: 'WebPartPage',
      webParts: [wp('PageViewerWebPart', 'LeftColumn', 1), wp('ImageWebPart', 'LeftColumn', 0)]
    });
    const parts = allParts(buildConversionPlan(p, []));
    expect(parts.map((w) => w.target)).toEqual(['Image', 'Embed']);
  });

  it.each([
    ['ArticleLeft', ['OneThirdLeftColumn'], 1],
    ['ArticleRight', ['OneThirdRightColumn'], 0],
    ['ArticleLinks', ['OneThirdRightColumn'], 0],
    ['WelcomeLinks', ['OneColumn', 'TwoColumn'], 0]
  ])('publishing layout %s -> %j with content in column %i', (name, expected, contentCol) => {
    const p = page({
      pageType: 'PublishingPage',
      pageLayout: { name, url: 'https://contoso.sharepoint.com/_catalogs/masterpage/' + name + '.aspx' }
    });
    const plan = buildConversionPlan(p, []);
    expect(layoutOf(plan)).toEqual(expected);
    const body = plan.sections[plan.sections.length - 1];
    expect(body.columns[contentCol].webParts[0]).toMatchObject({
      target: 'Text',
      source: 'publishing-content',
      fidelity: 'close'
    });
  });

  it('reads the publishing layout from its URL when the name is missing', () => {
    const p = page({
      pageType: 'PublishingPage',
      pageLayout: { url: '/_catalogs/masterpage/ArticleRight.aspx?x=1' }
    });
    expect(layoutOf(buildConversionPlan(p, []))).toEqual(['OneThirdRightColumn']);
  });

  it('derives sections from zones for a custom publishing layout and notes it', () => {
    const p = page({
      pageType: 'PublishingPage',
      pageLayout: { name: 'ContosoCustom' },
      webParts: [wp('ImageWebPart', 'TopZone'), wp('ImageWebPart', 'RightColumnZone')]
    });
    const plan = buildConversionPlan(p, []);
    expect(layoutOf(plan)).toEqual(['OneColumn', 'TwoColumn']);
    expect(plan.fidelityNotes.map((n) => n.ruleId)).toContain('PLAN-LAYOUT-CUSTOM');
  });
});

describe('buildConversionPlan: web part mappings', () => {
  it.each([
    [
      'Microsoft.SharePoint.WebPartPages.ImageWebPart, Microsoft.SharePoint, Version=16.0.0.0',
      'Image',
      'close'
    ],
    ['XsltListViewWebPart', 'List', 'close'],
    ['ListViewWebPart', 'List', 'close'],
    ['ContentEditorWebPart', 'Text', 'partial'],
    ['Microsoft.SharePoint.Publishing.WebControls.SummaryLinkWebPart', 'QuickLinks', 'partial'],
    ['SummaryLinks', 'QuickLinks', 'partial'],
    ['ContentByQueryWebPart', 'HighlightedContent', 'partial'],
    ['PageViewerWebPart', 'Embed', 'partial']
  ])('%s -> %s (%s)', (typeName, target, fidelity) => {
    const plan = buildConversionPlan(
      page({ pageType: 'WebPartPage', webParts: [wp(typeName, 'LeftColumn')] }),
      []
    );
    const parts = allParts(plan);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ target, fidelity, source: typeName });
    expect(parts[0].notes.length).toBeGreaterThan(0);
    expect(plan.unmapped).toEqual([]);
  });

  it('every mapping row has a target, a rule id and a note', () => {
    Object.keys(WEB_PART_MAPPINGS).forEach((k) => {
      const m = WEB_PART_MAPPINGS[k];
      expect(m.target).toBeTruthy();
      expect(m.ruleId).toMatch(/^PLAN-WP-/);
      expect(m.note.length).toBeGreaterThan(10);
    });
    expect(WEB_PART_MAPPINGS['wiki-text']).toMatchObject({ target: 'Text', fidelity: 'exact' });
  });

  it('normalises type names', () => {
    expect(
      normaliseWebPartType('Microsoft.SharePoint.WebPartPages.ScriptEditorWebPart, Microsoft.SharePoint')
    ).toBe('scripteditor');
    expect(normaliseWebPartType('ImageWebPart')).toBe('image');
    expect(normaliseWebPartType('')).toBe('');
    expect(lookupWebPartMapping('toString')).toBeUndefined();
    expect(lookupWebPartMapping('__proto__')).toBeUndefined();
  });

  it('lists unknown web part types as unmapped with a reason', () => {
    const plan = buildConversionPlan(
      page({ pageType: 'WebPartPage', webParts: [wp('Contoso.WeatherWebPart, Contoso', 'LeftColumn')] }),
      []
    );
    expect(allParts(plan)).toEqual([]);
    expect(plan.unmapped).toEqual([
      {
        source: 'Contoso.WeatherWebPart, Contoso',
        reason: expect.objectContaining({ ruleId: 'PLAN-WP-UNKNOWN' })
      }
    ]);
    expect(plan.disposition).toBe('ManualReview');
  });

  it('lists closed web parts as unmapped and notes hidden ones', () => {
    const plan = buildConversionPlan(
      page({
        pageType: 'WebPartPage',
        webParts: [
          wp('ImageWebPart', 'LeftColumn', 0, { isClosed: true }),
          wp('ImageWebPart', 'LeftColumn', 1, { isHidden: true })
        ]
      }),
      []
    );
    expect(plan.unmapped.map((u) => u.reason.ruleId)).toEqual(['PLAN-WP-CLOSED']);
    expect(allParts(plan)[0].notes.map((n) => n.ruleId)).toContain('PLAN-WP-HIDDEN');
  });
});

describe('buildConversionPlan: script dispositions', () => {
  const se = wp('ScriptEditorWebPart', 'LeftColumn');

  it('HtmlPageCandidate -> HtmlPageLink (partial)', () => {
    const p = page({ pageType: 'WebPartPage', webParts: [se] });
    const s = script(p, 'external-service', se.id);
    const plan = buildConversionPlan(p, [s], workItem(p, 'HtmlPageCandidate'));
    expect(allParts(plan)).toEqual([
      expect.objectContaining({ target: 'HtmlPageLink', fidelity: 'partial', sourceWebPartId: se.id })
    ]);
    expect(plan.unmapped).toEqual([]);
    expect(plan.disposition).toBe('HtmlPageCandidate');
  });

  it('RebuildSPFx -> SPFxCustom (none) and unmapped', () => {
    const p = page({ pageType: 'WebPartPage', webParts: [se] });
    const s = script(p, 'static-presentational', se.id);
    const plan = buildConversionPlan(p, [s], workItem(p, 'RebuildSPFx'));
    expect(allParts(plan)).toEqual([expect.objectContaining({ target: 'SPFxCustom', fidelity: 'none' })]);
    expect(plan.unmapped).toEqual([
      { source: 'ScriptEditorWebPart', reason: expect.objectContaining({ ruleId: 'PLAN-WP-SCRIPT-SPFX' }) }
    ]);
  });

  it.each([
    ['static-presentational', undefined, 'HtmlPageLink'],
    ['sharepoint-data', true, 'HtmlPageLink'],
    ['sharepoint-data', false, 'SPFxCustom'],
    ['external-service', undefined, 'SPFxCustom'],
    ['third-party-library', undefined, 'SPFxCustom'],
    ['unknown', undefined, 'SPFxCustom']
  ])('without a deciding disposition, profile %s (lists only %s) -> %s', (kind, listsOnly, target) => {
    const p = page({ pageType: 'WebPartPage', webParts: [se] });
    const s = script(p, kind as ScriptProfileKind, se.id);
    s.profile.usesListsOrExcelOnly = listsOnly as boolean | undefined;
    const plan = buildConversionPlan(p, [s], workItem(p, 'ManualReview'));
    expect(allParts(plan)[0].target).toBe(target);
  });

  it('Content Editor with script follows the script route; without script it is Text', () => {
    const ce = wp('ContentEditorWebPart', 'LeftColumn');
    const p = page({ pageType: 'WebPartPage', webParts: [ce] });
    const s = script(p, 'static-presentational', ce.id, { carrier: 'ContentEditorInline' });
    expect(allParts(buildConversionPlan(p, [s]))[0].target).toBe('HtmlPageLink');
    expect(allParts(buildConversionPlan(p, []))[0].target).toBe('Text');
  });

  it('plans scripts not attached to a web part (inline page script)', () => {
    const p = page({ pageType: 'AspxPage' });
    const s = script(p, 'sharepoint-data');
    p.scriptFindingIds = [s.id];
    const plan = buildConversionPlan(p, [s], workItem(p, 'RebuildSPFx'));
    expect(plan.unmapped.map((u) => u.source)).toEqual(['PageInlineScript']);
    expect(plan.fidelityNotes.map((n) => n.ruleId)).toContain('PLAN-ASPX-CUSTOM');
  });

  it('ignores scripts that belong to other pages', () => {
    const p = page({ pageType: 'WikiPage', layoutHint: 'OneColumn' });
    const other = page({ pageType: 'WikiPage' }, 'Other.aspx');
    const plan = buildConversionPlan(p, [script(other, 'unknown')]);
    expect(plan.unmapped).toEqual([]);
    expect(allParts(plan)).toHaveLength(1);
  });

  it('treats a Script Editor with no analysed script conservatively', () => {
    const p = page({ pageType: 'WebPartPage', webParts: [se] });
    const plan = buildConversionPlan(p, []);
    expect(allParts(plan)[0].target).toBe('SPFxCustom');
    expect(plan.fidelityNotes.map((n) => n.ruleId)).toContain('PLAN-SCRIPT-UNPROFILED');
  });

  it('notes external hosts when the script moves to an HTML page', () => {
    const p = page({ pageType: 'WebPartPage', webParts: [se] });
    const s = script(p, 'external-service', se.id);
    s.profile.externalHosts = ['api.fabrikam.example'];
    const parts = allParts(buildConversionPlan(p, [s], workItem(p, 'HtmlPageCandidate')));
    expect(parts[0].notes.map((n) => n.ruleId)).toContain('PLAN-WP-SCRIPT-EXTERNAL');
  });
});

describe('buildConversionPlan: plan metadata', () => {
  it('proposes <original-name>-modern.aspx and never the original name', () => {
    expect(proposeTargetName(page({ pageType: 'WikiPage' }, 'Home.aspx'))).toBe('Home-modern.aspx');
    expect(proposeTargetName(page({ pageType: 'WikiPage' }, 'Team%20News.aspx'))).toBe(
      'Team-News-modern.aspx'
    );
    expect(proposeTargetName(page({ pageType: 'WikiPage' }, 'a%3Cb%3E.aspx'))).toBe('a-b-modern.aspx');
    const noName = page({ pageType: 'WikiPage' });
    noName.location = { siteUrl: SITE, webUrl: SITE };
    expect(proposeTargetName(noName)).toMatch(/^page-[0-9a-f]{8}-modern\.aspx$/);
  });

  it('is deterministic, dry-run and carries metadata notes', () => {
    const p = page({ pageType: 'BlogPage' });
    const a = buildConversionPlan(p, []);
    const b = buildConversionPlan(p, []);
    expect(a).toEqual(b);
    expect(a.id).toBe(makeFindingId('plan', p.id));
    expect(a.dryRun).toBe(true);
    expect(a.metadataNotes.map((n) => n.ruleId)).toEqual([
      'PLAN-META-AUTHOR',
      'PLAN-META-VERSIONS',
      'PLAN-META-BLOG'
    ]);
    expect(a.metadataNotes[0].text).toMatch(/original page keeps its author, editor and dates/);
    expect(a.metadataNotes[0].text).not.toMatch(/Round \d/);
    const pub = buildConversionPlan(page({ pageType: 'PublishingPage' }), []);
    expect(pub.metadataNotes.map((n) => n.ruleId)).toContain('PLAN-META-PUBLISHING');
  });

  it('takes the disposition from the work item, else derives one and says so', () => {
    const p = page({ pageType: 'WikiPage', layoutHint: 'OneColumn' });
    expect(buildConversionPlan(p, [], workItem(p, 'Retire')).disposition).toBe('Retire');
    const derived = buildConversionPlan(p, []);
    expect(derived.disposition).toBe('AutoConvert');
    expect(derived.fidelityNotes.map((n) => n.ruleId)).toContain('PLAN-DISPOSITION-DERIVED');
    const partial = buildConversionPlan(
      page({ pageType: 'WebPartPage', webParts: [wp('SummaryLinkWebPart', 'LeftColumn')] }),
      []
    );
    expect(partial.disposition).toBe('AssistedConvert');
  });

  it('does not mutate its inputs', () => {
    const p = page({
      pageType: 'WebPartPage',
      webParts: [wp('ImageWebPart', 'RightColumn', 1), wp('ImageWebPart', 'LeftColumn', 0)]
    });
    const before = JSON.stringify(p);
    buildConversionPlan(p, []);
    expect(JSON.stringify(p)).toBe(before);
  });
});

describe('convert module isolation', () => {
  const dir = path.join(__dirname, '../../src/engine/convert');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts'));

  it.each(files)('%s imports nothing from providers or runner and does no I/O', (f) => {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const imports = src.match(/from\s+'[^']+'/g) || [];
    imports.forEach((i) => {
      expect(i).not.toMatch(/providers|runner|\/provider'|sp-|react|fluentui/i);
    });
    expect(src).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|SPHttpClient|ISharePointProvider|require\(/);
  });
});
