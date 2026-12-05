import type { IConversionRun, IConversionWave, IRollbackManifest } from '../../src/contracts';
import { CONTRACTS_VERSION } from '../../src/contracts';
import { createConversionExecutor } from '../../src/engine/write/convert';
import { buildRollbackManifest, createRollbackExecutor } from '../../src/engine/write/rollback';
import type { MockWriteProvider } from '../../src/engine/write/provider/MockWriteProvider';
import { RUN, approvedWave, build, instantClock, page, provider } from './helpers';

const ORIGINAL = '/sites/convert/SitePages/A.aspx';

function runOf(waves: IConversionWave[]): IConversionRun {
  return {
    schema: 'classic-to-html-pages/conversion-run',
    contractsVersion: CONTRACTS_VERSION,
    runId: RUN,
    createdAt: '2026-12-05T00:00:00Z',
    assessmentRunId: 'scan-1',
    settings: {
      enabled: true,
      targetAllowList: [],
      waveSize: 10,
      publishPages: false,
      targetNameSuffix: '-modern',
      storeManifestInSite: false
    },
    waves,
    status: 'in-progress',
    label: 'keep in-tenant'
  };
}

async function converted(): Promise<{
  p: MockWriteProvider;
  run: IConversionRun;
  manifest: IRollbackManifest;
}> {
  const p = provider({ existingFiles: { [ORIGINAL]: 'classic page' } });
  const waves: IConversionWave[] = [];
  const names = [['A.aspx', 'B.aspx'], ['C.aspx']];
  for (let w = 0; w < names.length; w++) {
    const its = names[w].map((n) =>
      build(page({ pageType: 'WikiPage', title: n }, n), { authoredHtml: '<p>' + n + '</p>' })
    );
    const wave = { ...approvedWave(its, { waveId: 'wave-' + (w + 1) }), index: w + 1 };
    waves.push(
      await createConversionExecutor().runWave(wave, its, {
        provider: p,
        signal: { aborted: false },
        clock: instantClock,
        publish: false
      })
    );
  }
  const run = runOf(waves);
  return { p, run, manifest: buildRollbackManifest(run, undefined, '2026-12-05T03:00:00Z') };
}

const live = (p: MockWriteProvider): string[] =>
  p
    .files()
    .filter((f) => !f.recycled)
    .map((f) => f.serverRelativeUrl)
    .sort();

describe('buildRollbackManifest', () => {
  it('lists every created object, labelled keep in-tenant, for the whole run or one wave', async () => {
    const { run, manifest } = await converted();
    expect(manifest).toEqual(
      expect.objectContaining({
        schema: 'classic-to-html-pages/rollback-manifest',
        contractsVersion: CONTRACTS_VERSION,
        runId: RUN,
        label: 'keep in-tenant',
        generatedAt: '2026-12-05T03:00:00Z'
      })
    );
    expect(manifest.waveId).toBeUndefined();
    expect(manifest.entries.map((e) => [e.waveId, e.serverRelativeUrl, e.runId])).toEqual([
      ['wave-1', '/sites/convert/SitePages/A-modern.aspx', RUN],
      ['wave-1', '/sites/convert/SitePages/B-modern.aspx', RUN],
      ['wave-2', '/sites/convert/SitePages/C-modern.aspx', RUN]
    ]);
    expect(manifest.entries[0].sourceUrl).toBe(
      'https://contoso.sharepoint.com/sites/convert/SitePages/A.aspx'
    );
    const one = buildRollbackManifest(run, 'wave-2', 'now');
    expect(one.waveId).toBe('wave-2');
    expect(one.entries.map((e) => e.serverRelativeUrl)).toEqual(['/sites/convert/SitePages/C-modern.aspx']);
  });

  it('ignores refused and failed operations that created nothing', async () => {
    const { run } = await converted();
    run.waves[0].operations.push({
      id: 'x',
      runId: RUN,
      waveId: 'wave-1',
      kind: 'create-page',
      targetUrl: 'https://contoso.sharepoint.com/sites/convert/SitePages/Z-modern.aspx',
      status: 'refused',
      refusal: 'target-exists',
      startedAt: 'a',
      finishedAt: 'b'
    });
    expect(buildRollbackManifest(run, 'wave-1', 'now').entries).toHaveLength(2);
  });
});

describe('rollback executor', () => {
  it('preview: unchanged pages can be recycled', async () => {
    const { p, manifest } = await converted();
    const preview = await createRollbackExecutor().preview(manifest, p);
    expect(preview.map((x) => x.action)).toEqual(['recycle', 'recycle', 'recycle']);
    expect(p.getOperationLog().filter((o) => o.kind === 'recycle')).toHaveLength(0); // preview only reads
  });

  it('recycles unchanged pages, never the original', async () => {
    const { p, manifest } = await converted();
    const res = await createRollbackExecutor().execute(manifest, p, { signal: { aborted: false } });
    expect(res.map((x) => x.outcome)).toEqual(['recycled', 'recycled', 'recycled']);
    expect(live(p)).toEqual([ORIGINAL]);
  });

  it('leaves a page modified since creation for a person (D-045)', async () => {
    const { p, manifest } = await converted();
    p.simulateEdit('/sites/convert/SitePages/B-modern.aspx');
    const rb = createRollbackExecutor();
    const preview = await rb.preview(manifest, p);
    expect(preview.map((x) => x.action)).toEqual(['recycle', 'manual', 'recycle']);
    expect(preview[1].reason.ruleId).toBe('RB-MODIFIED');
    const res = await rb.execute(manifest, p, { signal: { aborted: false } });
    expect(res.map((x) => x.outcome)).toEqual(['recycled', 'manual', 'recycled']);
    expect(live(p)).toEqual([ORIGINAL, '/sites/convert/SitePages/B-modern.aspx']);
  });

  it('refuses an object that is not ours (different UniqueId), including an original', async () => {
    const { p, manifest } = await converted();
    const forged: IRollbackManifest = {
      ...manifest,
      entries: [
        { ...manifest.entries[0], uniqueId: 'someone-else' },
        {
          ...manifest.entries[0],
          url: 'https://contoso.sharepoint.com' + ORIGINAL,
          serverRelativeUrl: ORIGINAL,
          uniqueId: 'new-guess'
        }
      ]
    };
    const rb = createRollbackExecutor();
    expect((await rb.preview(forged, p)).map((x) => [x.action, x.reason.ruleId])).toEqual([
      ['manual', 'RB-NOT-OURS'],
      ['manual', 'RB-NOT-OURS']
    ]);
    const res = await rb.execute(forged, p, { signal: { aborted: false } });
    expect(res.map((x) => x.outcome)).toEqual(['manual', 'manual']);
    expect(live(p)).toContain(ORIGINAL);
    expect(live(p)).toContain('/sites/convert/SitePages/A-modern.aspx');
    expect(p.getOperationLog().filter((o) => o.kind === 'recycle')).toHaveLength(0);
  });

  it('reports pages already gone', async () => {
    const { p, manifest } = await converted();
    const rb = createRollbackExecutor();
    await rb.execute(manifest, p, { signal: { aborted: false } });
    expect((await rb.preview(manifest, p)).map((x) => x.action)).toEqual([
      'already-gone',
      'already-gone',
      'already-gone'
    ]);
    const again = await rb.execute(manifest, p, { signal: { aborted: false } });
    expect(again.map((x) => x.outcome)).toEqual(['already-gone', 'already-gone', 'already-gone']);
  });

  it('honours onlyUrls (case and encoding insensitive)', async () => {
    const { p, manifest } = await converted();
    const res = await createRollbackExecutor().execute(manifest, p, {
      signal: { aborted: false },
      onlyUrls: ['https://contoso.sharepoint.com/sites/convert/SitePages/b-MODERN.aspx']
    });
    expect(res.map((x) => [x.entry.serverRelativeUrl, x.outcome])).toEqual([
      ['/sites/convert/SitePages/B-modern.aspx', 'recycled']
    ]);
    expect(live(p)).toHaveLength(3);
  });

  it('honours cancellation', async () => {
    const { p, manifest } = await converted();
    const signal = { aborted: false };
    const rb = createRollbackExecutor();
    const res = await rb.execute(
      manifest,
      {
        ...p,
        getFileState: p.getFileState.bind(p),
        recycleCreated: async (e) => {
          signal.aborted = true;
          return p.recycleCreated(e);
        }
      } as MockWriteProvider,
      { signal }
    );
    expect(res.map((x) => x.outcome)).toEqual(['recycled', 'cancelled', 'cancelled']);
  });

  it('re-checks at execution time (a page edited after the preview is left alone)', async () => {
    const { p, manifest } = await converted();
    const rb = createRollbackExecutor();
    const preview = await rb.preview(manifest, p);
    expect(preview[0].action).toBe('recycle');
    p.simulateEdit('/sites/convert/SitePages/A-modern.aspx');
    const res = await rb.execute(manifest, p, { signal: { aborted: false } });
    expect(res[0].outcome).toBe('manual');
  });
});
