/**
 * Live-run defect (Round 3): pressing "Plan waves" again after a completed wave must not forget the
 * earlier run. Its rollback preview, rollback and manifest download stay available, and a repeated
 * wave still knows what it created (W7). Demo tenant and the in-memory write provider only.
 */
import { EngineAssessmentService, MockProvider, createDemoTenant, DEMO_SITE_URLS } from '../../src/engine';
import { createDefaultScanSettings } from '../../src/engine/runner';
import { createDomHtmlParser, tenantHostsFor } from '../../src/engine/shared';
import { MockWriteProvider } from '../../src/engine/write';
import { createConvertService, type ConvertService } from '../../src/ui/convert/convertService';
import type { IAssessmentResult, IClock, IConversionWave, IConvertModeGrant, IConvertSettings } from '../../src/contracts';

const SITE = DEMO_SITE_URLS[0];
const HOSTS = tenantHostsFor(SITE).filter((h) => h.indexOf('-admin') < 0);
const clock: IClock = { now: () => Date.parse('2026-12-05T00:00:00Z'), sleep: () => Promise.resolve() };
// A fixed clock on purpose: planning twice in the same instant must still give distinct runs.
const now = (): string => '2026-12-05T01:00:00.000Z';
const grant: IConvertModeGrant = { enabled: true, siteCollectionUrl: SITE, typedConfirmation: SITE + '/', grantedAt: '2026-12-05T00:00:00Z' };
const settings: IConvertSettings = {
  enabled: true,
  targetAllowList: [SITE],
  waveSize: 10,
  publishPages: false,
  targetNameSuffix: '-modern',
  storeManifestInSite: false
};

async function runAssessment(): Promise<IAssessmentResult> {
  const service = new EngineAssessmentService({ provider: new MockProvider(createDemoTenant()), clock });
  const s = createDefaultScanSettings(SITE);
  s.scope.siteUrls = DEMO_SITE_URLS.slice();
  await service.start(s);
  const r = service.getResult();
  if (!r) throw new Error('no result');
  return r;
}

describe('ConvertService keeps earlier runs of the session', () => {
  let result: IAssessmentResult;
  let writer: MockWriteProvider;
  let service: ConvertService;
  let first: IConversionWave;

  beforeAll(async () => {
    result = await runAssessment();
    const originals: Record<string, string> = {};
    result.classicPages.forEach((p) => {
      if (p.location.serverRelativeUrl) originals[p.location.serverRelativeUrl] = 'original';
    });
    writer = new MockWriteProvider({ grant, allowList: [SITE], tenantHosts: HOSTS, existingFiles: originals });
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
    const run = service.planWaves({ dispositions: ['AutoConvert', 'AssistedConvert'], waveSize: 10 });
    const diff = await service.buildDiff(run.waves[0].waveId);
    service.approveWave(run.waves[0].waveId, diff.id);
    first = await service.runWave(run.waves[0].waveId);
  });

  it('the first wave created pages', () => {
    expect(first.status).toBe('completed');
    expect(first.results.filter((r) => r.status === 'created').length).toBeGreaterThan(0);
    expect(service.getEarlierRuns()).toEqual([]);
  });

  it('planning again keeps the first run, with a distinct run id', () => {
    const firstRunId = first.runId;
    const again = service.planWaves({ dispositions: ['AutoConvert', 'AssistedConvert'], waveSize: 10 });
    expect(again.runId).not.toBe(firstRunId);
    again.waves.forEach((w) => expect(w.waveId).not.toBe(first.waveId));
    const earlier = service.getEarlierRuns();
    expect(earlier.map((r) => r.runId)).toEqual([firstRunId]);
    expect(earlier[0].waves[0].status).toBe('completed');
  });

  it('the previous manifest still holds the first run\'s pages: a repeated wave creates nothing (W7)', async () => {
    const wave = (service.getRun() as NonNullable<ReturnType<ConvertService['getRun']>>).waves[0];
    const diff = await service.buildDiff(wave.waveId);
    expect(diff.totals.create).toBe(0);
    const createdUrls = first.results.filter((r) => r.created).map((r) => (r.created as { url: string }).url.toLowerCase());
    const already = diff.entries.filter((e) => e.action === 'skip-already-converted').map((e) => e.targetUrl.toLowerCase());
    expect(already.sort()).toEqual(createdUrls.sort());
  });

  it('the first wave\'s manifest, downloads and rollback preview are still available', async () => {
    const manifest = service.getManifest(first.waveId);
    expect(manifest.runId).toBe(first.runId);
    const createdUrls = first.results.filter((r) => r.created).map((r) => (r.created as { url: string }).url).sort();
    expect(manifest.entries.map((e) => e.url).sort()).toEqual(createdUrls);
    const names = service.getDownloads(first.waveId).map((d) => d.fileName);
    expect(names).toEqual(expect.arrayContaining(['rollback-manifest-wave-1.json', 'reconciliation-report-wave-1.html']));
    const preview = await service.previewRollback(first.waveId);
    expect(preview.map((p) => p.entry.url).sort()).toEqual(createdUrls);
    preview.forEach((p) => expect(p.action).toBe('recycle'));
  });

  it('planning with no finished wave does not add to the history', () => {
    service.planWaves({ dispositions: ['AutoConvert', 'AssistedConvert'], waveSize: 10 });
    expect(service.getEarlierRuns().length).toBe(1);
  });
});
