import * as fs from 'fs';
import * as path from 'path';
import type {
  IClassicPageFinding,
  IHtmlPageFinding,
  IRateCard,
  IScriptCustomisationFinding,
  IWorkItem
} from '../../src/contracts';
import {
  DEFAULT_RATE_CARD,
  RateCardValidationError,
  priceWorkItems,
  roundHours,
  roundMoney,
  scriptTierFor,
  validateRateCard
} from '../../src/engine/costing';
import { schemaValidator } from '../report/helpers';

const SITE_A = 'https://contoso.sharepoint.com/sites/a';
const SITE_B = 'https://contoso.sharepoint.com/sites/b';

/** A simple, calibrated card with round numbers so expected values are easy to read. */
function card(over?: Partial<IRateCard>): IRateCard {
  return {
    id: 'test',
    name: 'Test card',
    currency: 'AUD',
    hourlyRate: 100,
    calibrate: false,
    basePageHours: {
      WikiPage: 1,
      WebPartPage: 2,
      PublishingPage: 3,
      BlogPage: 0.5,
      AspxPage: 5,
      DelveBlogPage: 0.25
    },
    dispositionHours: {
      AutoConvert: 0.5,
      AssistedConvert: 1,
      RebuildSPFx: 4,
      HtmlPageCandidate: 2,
      Retire: 0.25,
      ManualReview: 1.5
    },
    complexityMultiplier: { simple: 1, moderate: 1.5, complex: 2 },
    scriptRebuildTiers: [
      { maxScriptLength: 5000, hours: 10, label: 'Medium' },
      { maxScriptLength: 1000, hours: 3, label: 'Small' },
      { maxScriptLength: 50000, hours: 30, label: 'Large' }
    ],
    publishingSiteHours: 8,
    htmlPageReviewHours: { low: 0.5, medium: 2, high: 6 },
    assessment: { baseFee: 1000, perSiteFee: 200 },
    contingencyPercent: 10,
    ...over
  };
}

function item(over: Partial<IWorkItem> & Pick<IWorkItem, 'id' | 'subject' | 'disposition'>): IWorkItem {
  return {
    findingIds: [over.id + '-f'],
    siteUrl: SITE_A,
    title: over.id,
    reasons: [{ ruleId: 'T', text: 't' }],
    complexity: 'simple',
    ...over
  };
}

function classic(
  id: string,
  pageType: IClassicPageFinding['pageType'],
  scriptFindingIds: string[] = []
): IClassicPageFinding {
  return {
    kind: 'classic-page',
    id,
    location: { siteUrl: SITE_A, webUrl: SITE_A },
    pageType,
    webParts: [],
    scriptFindingIds,
    notes: []
  };
}

function scriptF(id: string, scriptLength: number): IScriptCustomisationFinding {
  return {
    kind: 'script-customisation',
    id,
    location: { siteUrl: SITE_A, webUrl: SITE_A },
    carrier: 'ScriptEditorWebPart',
    scriptLength,
    profile: { kind: 'unknown', signals: [], thirdPartyLibraries: [], externalHosts: [] },
    dependencies: [],
    notes: []
  };
}

function html(id: string, risk: IHtmlPageFinding['risk']): IHtmlPageFinding {
  return {
    kind: 'html-page',
    id,
    location: { siteUrl: SITE_A, webUrl: SITE_A },
    fileName: id + '.html',
    dependencies: [],
    patterns: [],
    risk,
    riskReasons: [],
    contentAnalysed: true,
    notes: []
  };
}

describe('rounding', () => {
  it('rounds hours to the nearest 0.25 and money to 2 dp', () => {
    expect(roundHours(1.12)).toBe(1);
    expect(roundHours(1.13)).toBe(1.25);
    expect(roundHours(2.375)).toBe(2.5);
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(1234.5678)).toBe(1234.57);
  });

  it('rounds each item and the summary', () => {
    const c = card({ hourlyRate: 33.333, complexityMultiplier: { simple: 1, moderate: 1.1, complex: 2 } });
    const pages = [classic('p1-f', 'WikiPage')];
    const { items, summary } = priceWorkItems(
      [item({ id: 'p1', subject: 'classic-page', disposition: 'AutoConvert', complexity: 'moderate' })],
      c,
      { sitesInScope: 1, findings: { classicPages: pages } }
    );
    // (1 + 0.5) * 1.1 = 1.65 -> 1.75 h; 1.75 * 33.333 = 58.33275 -> 58.33
    expect(items[0].estimate!.hours).toBe(1.75);
    expect(items[0].estimate!.amount).toBe(58.33);
    expect(summary.totalHours).toBe(1.75);
    expect(summary.contingencyAmount).toBe(5.83);
    expect(summary.totalAmount).toBe(64.16);
  });
});

describe('priceWorkItems: rate card components', () => {
  it.each([
    ['WikiPage', 1],
    ['WebPartPage', 2],
    ['PublishingPage', 3],
    ['BlogPage', 0.5],
    ['AspxPage', 5],
    ['DelveBlogPage', 0.25]
  ])('base page hours for %s', (pageType, base) => {
    const { items } = priceWorkItems(
      [item({ id: 'p', subject: 'classic-page', disposition: 'AutoConvert' })],
      card(),
      {
        sitesInScope: 1,
        findings: { classicPages: [classic('p-f', pageType as IClassicPageFinding['pageType'])] }
      }
    );
    expect(items[0].estimate!.breakdown).toEqual([
      { label: 'Base page effort (' + pageType + ')', hours: base },
      { label: 'Disposition effort (AutoConvert)', hours: 0.5 }
    ]);
    expect(items[0].estimate!.hours).toBe(base + 0.5);
  });

  it('uses the highest page rate and says so when the page type is not available', () => {
    const { items } = priceWorkItems(
      [item({ id: 'p', subject: 'classic-page', disposition: 'AutoConvert' })],
      card(),
      { sitesInScope: 1 }
    );
    expect(items[0].estimate!.breakdown[0]).toEqual({
      label: 'Base page effort (page type not available; highest page rate used)',
      hours: 5
    });
  });

  it.each([
    ['AutoConvert', 0.5],
    ['AssistedConvert', 1],
    ['RebuildSPFx', 4],
    ['HtmlPageCandidate', 2],
    ['Retire', 0.25],
    ['ManualReview', 1.5]
  ])('disposition hours for %s', (disposition, hours) => {
    const { items } = priceWorkItems(
      [item({ id: 'x', subject: 'publishing-site', disposition: disposition as IWorkItem['disposition'] })],
      card(),
      {
        sitesInScope: 1
      }
    );
    expect(items[0].estimate!.breakdown).toEqual([
      { label: 'Publishing site layout mapping and review', hours: 8 },
      { label: 'Disposition effort (' + disposition + ')', hours }
    ]);
  });

  it('does not charge base page effort for a page marked Retire', () => {
    const { items } = priceWorkItems(
      [item({ id: 'p', subject: 'classic-page', disposition: 'Retire' })],
      card(),
      {
        sitesInScope: 1,
        findings: { classicPages: [classic('p-f', 'AspxPage')] }
      }
    );
    expect(items[0].estimate!.hours).toBe(0.25);
  });

  it.each([
    ['simple', 1, 2],
    ['moderate', 1.5, 3],
    ['complex', 2, 4]
  ])('complexity multiplier %s', (complexity, mult, hours) => {
    const { items } = priceWorkItems(
      [
        item({
          id: 'h',
          subject: 'html-page',
          disposition: 'ManualReview',
          complexity: complexity as IWorkItem['complexity']
        })
      ],
      card(),
      { sitesInScope: 1, findings: { htmlPages: [html('h-f', 'low')] } }
    );
    const e = items[0].estimate!;
    expect(e.hours).toBe(hours);
    const sum = e.breakdown.reduce((a, b) => a + b.hours, 0);
    expect(sum).toBe(e.hours);
    if (mult !== 1)
      expect(e.breakdown[e.breakdown.length - 1].label).toBe(
        'Complexity adjustment (' + complexity + ', x' + mult + ')'
      );
  });

  it.each([
    ['low', 0.5],
    ['medium', 2],
    ['high', 6]
  ])('HTML page review hours for %s risk', (risk, hours) => {
    const { items } = priceWorkItems(
      [item({ id: 'h', subject: 'html-page', disposition: 'Retire' })],
      card(),
      {
        sitesInScope: 1,
        findings: { htmlPages: [html('h-f', risk as IHtmlPageFinding['risk'])] }
      }
    );
    expect(items[0].estimate!.breakdown[0]).toEqual({ label: 'HTML page review (' + risk + ' risk)', hours });
  });

  it('uses the high-risk rate when the HTML page risk is not available', () => {
    const { items } = priceWorkItems(
      [item({ id: 'h', subject: 'html-page', disposition: 'Retire' })],
      card(),
      { sitesInScope: 1 }
    );
    expect(items[0].estimate!.breakdown[0].hours).toBe(6);
  });

  it('selects script rebuild tiers by script length (tiers sorted ascending)', () => {
    const c = card();
    expect(scriptTierFor(c, 10)).toMatchObject({ label: 'Small', hours: 3 });
    expect(scriptTierFor(c, 1000)).toMatchObject({ label: 'Small' });
    expect(scriptTierFor(c, 1001)).toMatchObject({ label: 'Medium' });
    expect(scriptTierFor(c, 999999)).toMatchObject({ label: 'Large' });
    expect(scriptTierFor(c, undefined).label).toMatch(/largest tier used/);
  });

  it('charges script tiers for RebuildSPFx pages, once per script, deferring to script work items', () => {
    const pages = [classic('p1-f', 'WebPartPage', ['s1', 's2']), classic('p2-f', 'WebPartPage', ['s1'])];
    const scripts = [scriptF('s1', 500), scriptF('s2', 4000), scriptF('s3', 20000)];
    const { items } = priceWorkItems(
      [
        item({ id: 'p1', subject: 'classic-page', disposition: 'RebuildSPFx' }),
        item({ id: 'p2', subject: 'classic-page', disposition: 'RebuildSPFx' }),
        item({ id: 's3', subject: 'script-customisation', disposition: 'RebuildSPFx', findingIds: ['s3'] }),
        item({ id: 's2', subject: 'script-customisation', disposition: 'RebuildSPFx', findingIds: ['s2'] })
      ],
      card(),
      { sitesInScope: 1, findings: { classicPages: pages, scriptCustomisations: scripts } }
    );
    const labels = items.map((i) =>
      i.estimate!.breakdown.filter((b) => b.label.indexOf('Script rebuild') === 0).map((b) => b.label)
    );
    expect(labels).toEqual([
      ['Script rebuild: Small'],
      [],
      ['Script rebuild: Large'],
      ['Script rebuild: Medium']
    ]);
  });

  it('does not charge script tiers for other dispositions', () => {
    const { items } = priceWorkItems(
      [
        item({
          id: 's',
          subject: 'script-customisation',
          disposition: 'HtmlPageCandidate',
          findingIds: ['s']
        })
      ],
      card(),
      {
        sitesInScope: 1,
        findings: { scriptCustomisations: [scriptF('s', 100)] }
      }
    );
    expect(items[0].estimate!.breakdown).toEqual([
      { label: 'Disposition effort (HtmlPageCandidate)', hours: 2 }
    ]);
  });

  it('charges one conservative tier for a RebuildSPFx page when no script detail is supplied', () => {
    const { items } = priceWorkItems(
      [item({ id: 'p', subject: 'classic-page', disposition: 'RebuildSPFx' })],
      card(),
      { sitesInScope: 1 }
    );
    expect(items[0].estimate!.breakdown.map((b) => b.label)).toContain(
      'Script rebuild: Large (script size not available; largest tier used)'
    );
  });
});

describe('priceWorkItems: summary', () => {
  const items = [
    item({ id: 'a1', subject: 'publishing-site', disposition: 'AssistedConvert', siteUrl: SITE_B }),
    item({ id: 'a2', subject: 'html-page', disposition: 'ManualReview' }),
    item({ id: 'a3', subject: 'html-page', disposition: 'Retire' })
  ];
  const lookup = { htmlPages: [html('a2-f', 'medium'), html('a3-f', 'low')] };

  it('totals, contingency, assessment fee, by site and by disposition', () => {
    const { summary, items: priced } = priceWorkItems(items, card(), { sitesInScope: 3, findings: lookup });
    // a1: 8 + 1 = 9h; a2: 2 + 1.5 = 3.5h; a3: 0.5 + 0.25 = 0.75h
    expect(priced.map((i) => i.estimate!.hours)).toEqual([9, 3.5, 0.75]);
    expect(summary).toEqual({
      currency: 'AUD',
      rateCardId: 'test',
      provisional: false,
      totalHours: 13.25,
      totalAmount: 1457.5,
      contingencyAmount: 132.5,
      assessmentFee: 1600,
      bySite: [
        { siteUrl: SITE_A, hours: 4.25, amount: 425, itemCount: 2 },
        { siteUrl: SITE_B, hours: 9, amount: 900, itemCount: 1 }
      ],
      byDisposition: [
        { disposition: 'AssistedConvert', hours: 9, amount: 900, itemCount: 1 },
        { disposition: 'Retire', hours: 0.75, amount: 75, itemCount: 1 },
        { disposition: 'ManualReview', hours: 3.5, amount: 350, itemCount: 1 }
      ]
    });
  });

  it('zero contingency and zero sites', () => {
    const { summary } = priceWorkItems(items, card({ contingencyPercent: 0 }), {
      sitesInScope: 0,
      findings: lookup
    });
    expect(summary.contingencyAmount).toBe(0);
    expect(summary.totalAmount).toBe(1325);
    expect(summary.assessmentFee).toBe(1000);
  });

  it('marks estimates provisional while the rate card is calibrating', () => {
    const { summary, items: priced } = priceWorkItems(items, card({ calibrate: true }), {
      sitesInScope: 1,
      findings: lookup
    });
    expect(summary.provisional).toBe(true);
    priced.forEach((p) => expect(p.estimate!.provisional).toBe(true));
    const off = priceWorkItems(items, card(), { sitesInScope: 1, findings: lookup });
    off.items.forEach((p) => expect(p.estimate!.provisional).toBe(false));
  });

  it('handles an empty work list', () => {
    const { summary, items: priced } = priceWorkItems([], card(), { sitesInScope: 2 });
    expect(priced).toEqual([]);
    expect(summary).toMatchObject({
      totalHours: 0,
      totalAmount: 0,
      contingencyAmount: 0,
      assessmentFee: 1400,
      bySite: [],
      byDisposition: []
    });
  });

  it('does not mutate the input items', () => {
    const before = JSON.stringify(items);
    priceWorkItems(items, card(), { sitesInScope: 1, findings: lookup });
    expect(JSON.stringify(items)).toBe(before);
  });

  it('rejects a negative sitesInScope', () => {
    expect(() => priceWorkItems(items, card(), { sitesInScope: -1 })).toThrow(RangeError);
  });
});

describe('rate card validation', () => {
  it('accepts the default card', () => {
    expect(() => validateRateCard(DEFAULT_RATE_CARD)).not.toThrow();
  });

  it.each<[string, (c: IRateCard) => void, RegExp]>([
    ['negative hourly rate', (c) => (c.hourlyRate = -1), /hourlyRate must not be negative/],
    [
      'missing page type',
      (c) => delete (c.basePageHours as Partial<IRateCard['basePageHours']>).AspxPage,
      /basePageHours\.AspxPage is missing/
    ],
    [
      'negative disposition hours',
      (c) => (c.dispositionHours.Retire = -0.5),
      /dispositionHours\.Retire must not be negative/
    ],
    [
      'NaN multiplier',
      (c) => (c.complexityMultiplier.complex = NaN),
      /complexityMultiplier\.complex is missing/
    ],
    ['no tiers', (c) => (c.scriptRebuildTiers = []), /at least one tier/],
    ['zero tier length', (c) => (c.scriptRebuildTiers[0].maxScriptLength = 0), /greater than zero/],
    ['negative HTML review', (c) => (c.htmlPageReviewHours.high = -2), /htmlPageReviewHours\.high/],
    ['negative fee', (c) => (c.assessment.perSiteFee = -10), /assessment\.perSiteFee must not be negative/],
    ['contingency over 100', (c) => (c.contingencyPercent = 150), /contingencyPercent must not exceed 100/],
    ['empty currency', (c) => (c.currency = ''), /currency is missing/],
    [
      'missing publishing hours',
      (c) => delete (c as Partial<IRateCard>).publishingSiteHours,
      /publishingSiteHours is missing/
    ],
    [
      'calibrate not boolean',
      (c) => ((c as unknown as Record<string, unknown>).calibrate = 'yes'),
      /calibrate must be true or false/
    ]
  ])('rejects %s with a clear error', (_name, mutate, message) => {
    const c = JSON.parse(JSON.stringify(card())) as IRateCard;
    mutate(c);
    expect(() => validateRateCard(c)).toThrow(RateCardValidationError);
    expect(() => validateRateCard(c)).toThrow(message);
    expect(() => priceWorkItems([], c, { sitesInScope: 1 })).toThrow(RateCardValidationError);
  });

  it('lists every problem at once', () => {
    const c = card({ hourlyRate: -1, publishingSiteHours: -1 });
    try {
      validateRateCard(c);
      throw new Error('expected a validation error');
    } catch (e) {
      expect(e).toBeInstanceOf(RateCardValidationError);
      expect((e as RateCardValidationError).problems).toHaveLength(2);
    }
  });
});

describe('default rate card', () => {
  const json = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../../fixtures/rates/default-aud.json'), 'utf8')
  );

  it('fixtures/rates/default-aud.json equals the in-bundle copy', () => {
    expect(DEFAULT_RATE_CARD).toEqual(json);
  });

  it('validates against RateCard.schema.json', () => {
    const v = schemaValidator('RateCard');
    expect(v(json).errors).toBe('');
    expect(v(DEFAULT_RATE_CARD).errors).toBe('');
  });

  it('is AUD, calibrating, and labelled CALIBRATE placeholder', () => {
    expect(DEFAULT_RATE_CARD.currency).toBe('AUD');
    expect(DEFAULT_RATE_CARD.calibrate).toBe(true);
    expect(DEFAULT_RATE_CARD.name).toMatch(/CALIBRATE placeholder/);
    expect(DEFAULT_RATE_CARD.notes).toMatch(/CALIBRATE/);
  });

  it('has a plausible positive placeholder for every numeric value', () => {
    const walk = (v: unknown, p: string): void => {
      if (typeof v === 'number') {
        expect({ p, ok: isFinite(v) && v > 0 }).toEqual({ p, ok: true });
      } else if (v && typeof v === 'object') {
        Object.keys(v as object).forEach((k) => walk((v as Record<string, unknown>)[k], p + '.' + k));
      }
    };
    walk(DEFAULT_RATE_CARD, 'card');
  });
});
