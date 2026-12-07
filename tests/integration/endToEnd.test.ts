import * as fs from 'fs';
import * as path from 'path';
import Ajv from 'ajv';
import {
  EngineAssessmentService,
  MockProvider,
  createDemoTenant,
  DEMO_SITE_URLS,
  writeCsvReports,
  writeHtmlReport,
  writeJsonReport
} from '../../src/engine';
import { createDefaultScanSettings } from '../../src/engine/runner';
import type { IAssessmentResult, IClock, IKeyValueStore, IScanSettings } from '../../src/contracts';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { render } = require('../../scripts/dev/build-demo-tenant.js');

const instantClock: IClock = {
  now: () => Date.parse('2026-12-05T00:00:00Z'),
  sleep: () => Promise.resolve()
};

function memoryStore(): IKeyValueStore & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => (data[k] = v),
    removeItem: (k) => delete data[k]
  };
}

function settings(): IScanSettings {
  const s = createDefaultScanSettings(DEMO_SITE_URLS[0]);
  s.scope.siteUrls = DEMO_SITE_URLS.slice();
  s.rateCardId = 'default-aud';
  return s;
}

async function runDemo(): Promise<IAssessmentResult> {
  const service = new EngineAssessmentService({
    provider: new MockProvider(createDemoTenant()),
    clock: instantClock,
    checkpointStore: memoryStore()
  });
  await service.start(settings());
  const result = service.getResult();
  if (!result) throw new Error('no result');
  return result;
}

describe('end-to-end over the demo tenant (MockProvider, no tenant contact)', () => {
  let result: IAssessmentResult;
  beforeAll(async () => {
    result = await runDemo();
  });

  it('the generated demo tenant is current', () => {
    const committed = fs.readFileSync(
      path.join(__dirname, '../../src/engine/demo/demoTenant.generated.ts'),
      'utf8'
    ).replace(/\r\n/g, '\n'); // a Windows checkout may hold CRLF
    expect(committed).toBe(render().replace(/\r\n/g, '\n'));
  });

  it('records coverage honestly, including the access-denied site', () => {
    const byUrl: Record<string, string> = {};
    result.run.sites.forEach((s) => (byUrl[s.siteUrl.toLowerCase()] = s.status));
    expect(byUrl['https://contoso.sharepoint.com/sites/finance']).toBe('access-denied');
    expect(result.run.totals.sitesInScope).toBe(3);
    expect(result.run.limitations.length).toBeGreaterThan(0);
    const denied = result.run.sites.filter((s) => s.status === 'access-denied')[0];
    expect(denied.reasons.length).toBeGreaterThan(0);
  });

  it('gives the seed pages the dispositions in SEED-SPEC', () => {
    const disp = (name: string): string | undefined => {
      const w = result.workItems.filter((x) => x.pageUrl && x.pageUrl.indexOf(name) >= 0)[0];
      return w && w.disposition;
    };
    expect(disp('Seed-Wiki.aspx')).toBe('AutoConvert');
    expect(['AutoConvert', 'AssistedConvert']).toContain(disp('Seed-WebPartPage.aspx'));
    expect(disp('Seed-Publishing.aspx')).toBe('AssistedConvert');
    expect(disp('Seed-ScriptStatic.aspx')).toBe('HtmlPageCandidate');
    expect(disp('Seed-ScriptRest.aspx')).toBe('HtmlPageCandidate');
    expect(disp('Seed-CEWP.aspx')).toBe('RebuildSPFx');
    expect(result.workItems.some((w) => w.subject === 'publishing-site')).toBe(true);
    expect(result.classicPages.some((p) => p.pageType === 'BlogPage')).toBe(true);
  });

  it('inventories HTML pages with risk ratings', () => {
    const risk = (file: string): string | undefined => {
      const h = result.htmlPages.filter((p) => p.fileName === file)[0];
      return h && h.risk;
    };
    expect(risk('seed-clean.html')).toBe('low');
    expect(risk('seed-external.html')).toBe('high');
    // Round 3 (L-10): an external script, even from a Microsoft CDN, is blocked by the HTML page CSP.
    expect(risk('seed-chart.html')).toBe('high');
    expect(risk('external-scripts.html')).toBe('high');
    expect(risk('local-storage.html')).toBe('high');
    const hostile = result.htmlPages.filter((p) => p.fileName === 'hostile-ai-text.html')[0];
    expect(hostile.patterns.some((p) => p.kind === 'embedded-instructions')).toBe(true);
  });

  it('prices every work item and builds a dry-run plan per classic page', () => {
    expect(result.workItems.every((w) => !!w.estimate && w.reasons.length > 0)).toBe(true);
    expect(result.costSummary && result.costSummary.provisional).toBe(true);
    expect(result.conversionPlans.length).toBe(result.classicPages.length);
    expect(result.conversionPlans.every((p) => p.dryRun === true)).toBe(true);
  });

  it('produces JSON valid against the AssessmentResult schema, CSVs and a script-free HTML report', () => {
    const schema = JSON.parse(
      fs.readFileSync(
        path.join(__dirname, '../../src/contracts/schemas/AssessmentResult.schema.json'),
        'utf8'
      )
    );
    const validate = new Ajv({ strict: false, allErrors: true }).compile(schema);
    const json = writeJsonReport(result);
    expect(validate(JSON.parse(json))).toBe(true);
    const csv = writeCsvReports(result);
    expect(Object.keys(csv).length).toBeGreaterThanOrEqual(5);
    const html = writeHtmlReport(result);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('script').length).toBe(0);
    expect(html).toContain('Content-Security-Policy');
  });

  it('cancel then resume yields the same findings as an uninterrupted run', async () => {
    const store = memoryStore();
    const service = new EngineAssessmentService({
      provider: new MockProvider(createDemoTenant()),
      clock: instantClock,
      checkpointStore: store
    });
    let cancelled = false;
    service.onProgress((e) => {
      if (e.type === 'site-finished' && !cancelled) {
        cancelled = true;
        service.cancel();
      }
    });
    await service.start(settings());
    expect(service.getRun()!.status).toBe('cancelled');
    expect(service.hasCheckpoint()).toBe(true);
    await service.resume();
    const resumed = service.getResult()!;
    expect(resumed.run.resumeCount).toBe(1);
    expect(resumed.workItems.map((w) => w.id).sort()).toEqual(result.workItems.map((w) => w.id).sort());
  });

  it('refuses a site outside the configured scope', async () => {
    const provider = new MockProvider(createDemoTenant());
    const service = new EngineAssessmentService({ provider, clock: instantClock });
    const s = settings();
    s.scope.siteUrls = [DEMO_SITE_URLS[1]];
    await service.start(s);
    const urls = service.getResult()!.run.sites.map((x) => x.siteUrl);
    expect(urls).toEqual([DEMO_SITE_URLS[1]]);
    expect(service.getResult()!.classicPages.length).toBe(0);
  });

  it('does not offer or run a resume whose saved settings fail the page guard (review M1)', async () => {
    const store = memoryStore();
    const first = new EngineAssessmentService({
      provider: new MockProvider(createDemoTenant()),
      clock: instantClock,
      checkpointStore: store
    });
    let done = false;
    first.onProgress((e) => {
      if (e.type === 'site-finished' && !done) {
        done = true;
        first.cancel();
      }
    });
    await first.start(settings());
    expect(first.hasCheckpoint()).toBe(true);
    const other = new EngineAssessmentService({
      provider: new MockProvider(createDemoTenant()),
      clock: instantClock,
      checkpointStore: store,
      acceptResumeSettings: () => false
    });
    expect(other.hasCheckpoint()).toBe(false);
    await expect(other.resume()).rejects.toThrow(/no saved scan/);
  });
});

describe('seed content alignment', () => {
  it.each(['seed-clean.html', 'seed-external.html', 'seed-chart.html'])(
    'scripts/seed-content/%s matches the analysed fixture, so live results match expectations',
    (f) => {
      const a = fs
        .readFileSync(path.join(__dirname, '../../scripts/seed-content', f), 'utf8')
        .replace(/\r\n/g, '\n');
      const b = fs
        .readFileSync(path.join(__dirname, '../../fixtures/html', f), 'utf8')
        .replace(/\r\n/g, '\n');
      expect(a).toBe(b);
    }
  );
});
