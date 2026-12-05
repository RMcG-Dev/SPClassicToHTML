/**
 * Round 2 end-to-end over the demo tenant and the in-memory write provider (no tenant contact):
 * assessment -> plan waves -> dry run -> approval -> run (create side by side, reconcile) -> manifest
 * -> repeated wave creates nothing (W7) -> rollback (unmodified recycled, modified refused).
 * Plus the HTML Toolkit: theme -> template -> check (static rules; axe needs a real browser).
 */
import {
  EngineAssessmentService,
  MockProvider,
  createDemoTenant,
  DEMO_SITE_URLS,
  writeHtmlReport
} from '../../src/engine';
import { createDefaultScanSettings } from '../../src/engine/runner';
import { createDomHtmlParser, tenantHostsFor } from '../../src/engine/shared';
import { MockWriteProvider } from '../../src/engine/write';
import { createConvertService, type ConvertService } from '../../src/ui/convert/convertService';
import { ToolkitService } from '../../src/ui/toolkit/toolkitService';
import { ToolkitPublishService } from '../../src/ui/toolkit-publish/toolkitPublishService';
import { createReportWriters } from '../../src/webparts/classicToHtmlPages/serviceFactory';
import {
  type IAssessmentResult,
  type IClock,
  type IConvertModeGrant,
  type IConvertSettings,
  stableHash
} from '../../src/contracts';

const SITE = DEMO_SITE_URLS[0];
const HOSTS = tenantHostsFor(SITE).filter((h) => h.indexOf('-admin') < 0);
const clock: IClock = { now: () => Date.parse('2026-12-05T00:00:00Z'), sleep: () => Promise.resolve() };
let t = 0;
const now = (): string => new Date(Date.parse('2026-12-05T01:00:00Z') + t++ * 1000).toISOString();

async function runAssessment(): Promise<IAssessmentResult> {
  const service = new EngineAssessmentService({ provider: new MockProvider(createDemoTenant()), clock });
  const s = createDefaultScanSettings(SITE);
  s.scope.siteUrls = DEMO_SITE_URLS.slice();
  await service.start(s);
  const r = service.getResult();
  if (!r) throw new Error('no result');
  return r;
}

const grant: IConvertModeGrant = { enabled: true, siteCollectionUrl: SITE, typedConfirmation: SITE + '/', grantedAt: '2026-12-05T00:00:00Z' };
const settings: IConvertSettings = {
  enabled: true,
  targetAllowList: [SITE],
  waveSize: 10,
  publishPages: false,
  targetNameSuffix: '-modern',
  storeManifestInSite: false
};

describe('Round 2 Convert end to end (demo tenant, MockWriteProvider)', () => {
  let result: IAssessmentResult;
  let writer: MockWriteProvider;
  let service: ConvertService;
  let originals: Record<string, string>;

  beforeAll(async () => {
    result = await runAssessment();
    originals = {};
    result.classicPages.forEach((p) => {
      if (p.location.serverRelativeUrl) originals[p.location.serverRelativeUrl] = 'original';
    });
    writer = new MockWriteProvider({ grant, allowList: [SITE], tenantHosts: HOSTS, existingFiles: originals, now });
    service = createConvertService({
      grant,
      settings,
      tenantHosts: HOSTS,
      getAssessment: () => result,
      readProvider: new MockProvider(createDemoTenant()),
      writeProvider: writer,
      parser: createDomHtmlParser(),
      clock,
      now
    });
  });

  it('plans waves only for convertible pages inside the allow-list', () => {
    const run = service.planWaves({ dispositions: ['AutoConvert', 'AssistedConvert', 'RebuildSPFx'], waveSize: 10 });
    expect(run.waves.length).toBeGreaterThan(0);
    const ids = new Set(result.workItems.filter((w) => w.disposition === 'AutoConvert' || w.disposition === 'AssistedConvert').flatMap((w) => w.findingIds));
    run.waves.forEach((w) => {
      expect(w.pageFindingIds.length).toBeLessThanOrEqual(10);
      w.pageFindingIds.forEach((id) => expect(ids.has(id)).toBe(true));
      expect(w.siteUrl.toLowerCase()).toBe(SITE.toLowerCase());
    });
  });

  it('refuses to run a wave without an approved dry run', async () => {
    const wave = (service.getRun() as NonNullable<ReturnType<ConvertService['getRun']>>).waves[0];
    await expect(service.runWave(wave.waveId)).rejects.toThrow(/approve/i);
    expect(writer.getOperationLog().length).toBe(0);
  });

  it('dry run reads only, then approve and run creates pages side by side, reconciled, originals untouched', async () => {
    const wave = (service.getRun() as NonNullable<ReturnType<ConvertService['getRun']>>).waves[0];
    const before = writer.files().filter((f) => !f.createdHere).map((f) => JSON.stringify(f));
    const diff = await service.buildDiff(wave.waveId);
    expect(writer.getOperationLog().length).toBe(0);
    expect(diff.entries.length).toBe(wave.pageFindingIds.length);
    diff.entries.forEach((e) => expect(e.targetFileName).toMatch(/-modern\.aspx$/));
    service.approveWave(wave.waveId, diff.id);
    const done = await service.runWave(wave.waveId);
    expect(done.status).toBe('completed');
    const created = done.results.filter((r) => r.status === 'created');
    expect(created.length).toBe(diff.totals.create);
    created.forEach((r) => {
      expect(r.reconciliation).toBeDefined();
      expect(['pass', 'pass-with-notes', 'fail']).toContain(r.reconciliation && r.reconciliation.status);
    });
    const after = writer.files().filter((f) => !f.createdHere).map((f) => JSON.stringify(f));
    expect(after).toEqual(before);
    writer.getOperationLog().forEach((op) => expect(op.kind).not.toBe('recycle'));
  });

  it('the manifest lists every created page and the downloads include it', () => {
    const wave = (service.getRun() as NonNullable<ReturnType<ConvertService['getRun']>>).waves[0];
    const m = service.getManifest(wave.waveId);
    const createdUrls = wave.results.filter((r) => r.created).map((r) => (r.created as { url: string }).url).sort();
    expect(m.entries.map((e) => e.url).sort()).toEqual(createdUrls);
    expect(m.label).toBe('keep in-tenant');
    const names = service.getDownloads(wave.waveId).map((d) => d.fileName);
    expect(names).toEqual(expect.arrayContaining(['rollback-manifest-wave-1.json', 'redirect-map.csv', 'reconciliation-report-wave-1.html']));
    const map = service.getRedirectMap();
    expect(map.entries.length).toBe(createdUrls.length);
  });

  it('a repeated completed wave creates nothing (W7)', async () => {
    const wave = (service.getRun() as NonNullable<ReturnType<ConvertService['getRun']>>).waves[0];
    const ops = writer.getOperationLog().length;
    const diff = await service.buildDiff(wave.waveId);
    expect(diff.totals.create).toBe(0);
    service.approveWave(wave.waveId, diff.id);
    const again = await service.runWave(wave.waveId);
    expect(again.summary && again.summary.createdNothing).toBe(true);
    expect(writer.getOperationLog().filter((o) => o.kind === 'create-page' && o.status === 'succeeded').length).toBe(
      writer.getOperationLog().slice(0, ops).filter((o) => o.kind === 'create-page' && o.status === 'succeeded').length
    );
  });

  it('rollback recycles unmodified created pages and refuses a modified one; originals never touched', async () => {
    const wave = (service.getRun() as NonNullable<ReturnType<ConvertService['getRun']>>).waves[0];
    const m = service.getManifest(wave.waveId);
    expect(m.entries.length).toBeGreaterThan(1);
    writer.simulateEdit(m.entries[0].serverRelativeUrl);
    const preview = await service.previewRollback(wave.waveId);
    expect(preview.filter((p) => p.action === 'manual').map((p) => p.entry.url)).toEqual([m.entries[0].url]);
    const results = await service.rollback(wave.waveId);
    expect(results.filter((r) => r.outcome === 'recycled').length).toBe(m.entries.length - 1);
    expect(results.filter((r) => r.entry.url === m.entries[0].url)[0].outcome).toBe('manual');
    writer.files().filter((f) => !f.createdHere).forEach((f) => expect(f.recycled).toBeFalsy());
  });

  it('a page whose -modern name already exists is never overwritten', async () => {
    const page = result.classicPages.filter((p) => result.workItems.some((w) => w.disposition === 'AutoConvert' && w.findingIds.indexOf(p.id) >= 0))[0];
    const base = (page.location.serverRelativeUrl as string).split('/').pop() as string;
    const clash = '/' + SITE.split('/').slice(3).join('/') + '/SitePages/' + base.replace(/\.aspx$/i, '') + '-modern.aspx';
    const w2 = new MockWriteProvider({ grant, allowList: [SITE], tenantHosts: HOSTS, existingFiles: { ...originals, [clash]: 'someone else' }, now });
    const s2 = createConvertService({ grant, settings, tenantHosts: HOSTS, getAssessment: () => result, readProvider: new MockProvider(createDemoTenant()), writeProvider: w2, parser: createDomHtmlParser(), clock, now });
    const run = s2.planWaves({ dispositions: ['AutoConvert'], waveSize: 50 });
    const wave = run.waves.filter((w) => w.pageFindingIds.indexOf(page.id) >= 0)[0];
    const diff = await s2.buildDiff(wave.waveId);
    expect(diff.entries.filter((e) => e.pageFindingId === page.id)[0].action).toBe('skip-exists');
    s2.approveWave(wave.waveId, diff.id);
    await s2.runWave(wave.waveId);
    expect(w2.files().filter((f) => f.serverRelativeUrl === clash)[0].text).toBe('someone else');
  });

  it('writes outside the allow-list are refused by the provider itself', async () => {
    await expect(
      writer.createModernPage({
        runId: 'x',
        waveId: 'x',
        webUrl: 'https://contoso.sharepoint.com/sites/Finance',
        fileName: 'a-modern.aspx',
        content: { title: 'a', sections: [] },
        publish: false
      })
    ).rejects.toMatchObject({ name: 'WriteRefusedError', reason: 'outside-allow-list' });
  });

  it('script routes generate a starter and scaffold, and an upload needs approval bound to the content', async () => {
    const routes = service.listScriptRoutes();
    expect(routes.length).toBeGreaterThan(0);
    const html = routes.filter((r) => r.route === 'html-starter')[0];
    const starter = service.generateStarter(html.scriptFindingId);
    expect(starter.html).not.toMatch(/<script[^>]+src=/i);
    await expect(
      service.uploadStarter(starter, SITE, { approvedAt: now(), contentHash: 'wrong', allowHtmlFilesAttested: true })
    ).rejects.toThrow();
    const created = await service.uploadStarter(starter, SITE, { approvedAt: now(), contentHash: stableHash(starter.html), allowHtmlFilesAttested: true });
    expect(created.kind).toBe('html-file');
    expect(service.getManifest().entries.map((e) => e.url)).toContain(created.url);
    const spfx = routes.filter((r) => r.route === 'spfx-scaffold')[0];
    if (spfx) expect(service.generateScaffold(spfx.scriptFindingId).text.length).toBeGreaterThan(100);
  });
});

describe('Round 2 HTML Toolkit end to end (no axe in jsdom)', () => {
  it('theme -> template -> check; report extras appear in the assessment exports', async () => {
    const result = await runAssessment();
    const checks: unknown[] = [];
    const tk = new ToolkitService({
      readProvider: new MockProvider(createDemoTenant()),
      parser: createDomHtmlParser(),
      tenantHosts: HOSTS,
      themeInput: { palette: { themePrimary: '#0078d4' } },
      siteCollectionUrl: SITE,
      getAssessment: () => result,
      onCheckReport: (r) => checks.push(r),
      disableAxe: true,
      now
    });
    const tokens = await tk.getThemeTokens();
    expect(tokens.source).toBe('partial');
    const other = await tk.getThemeTokens('https://contoso.sharepoint.com/sites/Finance');
    expect(other.unavailable[0].ruleId).toBe('THEME-OTHER-SITE');
    tk.listTemplates().forEach((tpl) => {
      const g = tk.generate(tpl.id, { title: 'Hello <script>alert(1)</script>', sections: [{ heading: 'A', body: 'B' }], cards: [{ title: 'c', text: 'd' }], kpis: [{ label: 'k', value: '5' }] }, tokens);
      expect(g.html).not.toMatch(/<script>alert/);
      g.contrast.forEach((c) => expect(c.passes).toBe(true));
    });
    const files = await tk.listSitePagesHtml(SITE);
    expect(files.length).toBeGreaterThan(0);
    const read = await tk.readSitePagesHtml(SITE, files[0].serverRelativeUrl);
    const report = await tk.checkHtml({ html: read.html, fileName: files[0].fileName, url: SITE + '/SitePages/' + files[0].fileName, source: 'site-pages', tokens });
    expect(report.dynamicContentEvaluated).toBe(false);
    expect(report.axe.ran).toBe(false);
    expect(checks.length).toBe(1);
    expect(tk.writeCheckReportHtml(report)).toMatch(/Content-Security-Policy/);
    const writers = createReportWriters(() => [report]);
    expect(Object.keys(writers.csv(result))).toEqual(expect.arrayContaining(['html-pages-by-creator.csv', 'html-pages-will-not-render.csv']));
    expect(writers.html(result)).toMatch(/id="html-extras"/);
    expect(writeHtmlReport(result)).not.toMatch(/id="html-extras"/);
  });

  it('toolkit upload service refuses unapproved content and records uploads in its manifest', async () => {
    const w = new MockWriteProvider({ grant, allowList: [SITE], tenantHosts: HOSTS, now });
    const pub = new ToolkitPublishService(w, now);
    const html = '<!DOCTYPE html><html lang="en"><head><title>x</title></head><body><h1>x</h1></body></html>';
    await expect(pub.upload({ webUrl: SITE, fileName: 'x.html', html, approval: { approvedAt: now(), contentHash: 'nope', allowHtmlFilesAttested: true } })).rejects.toThrow();
    const c = await pub.upload({ webUrl: SITE, fileName: 'x.html', html, approval: { approvedAt: now(), contentHash: stableHash(html), allowHtmlFilesAttested: true } });
    expect(pub.getManifest().entries.map((e) => e.url)).toEqual([c.url]);
    await expect(pub.upload({ webUrl: SITE, fileName: 'x.html', html, approval: { approvedAt: now(), contentHash: stableHash(html), allowHtmlFilesAttested: true } })).rejects.toMatchObject({ name: 'WriteRefusedError', reason: 'target-exists' });
  });
});
