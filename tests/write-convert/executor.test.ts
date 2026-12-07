import type {
  ConversionProgressEvent,
  IConversionRun,
  IConversionWave,
  IWaveItem
} from '../../src/contracts';
import { CONTRACTS_VERSION, ProviderError, isWriteRefusedError } from '../../src/contracts';
import { CancellationSource } from '../../src/engine/runner/cancellation';
import { REPEATED_WAVE_MESSAGE, createConversionExecutor } from '../../src/engine/write/convert';
import { buildRollbackManifest } from '../../src/engine/write/rollback';
import type { MockWriteProvider } from '../../src/engine/write/provider/MockWriteProvider';
import { RUN, approvedWave, build, instantClock, page, provider } from './helpers';

const ORIGINALS = [
  '/sites/convert/SitePages/A.aspx',
  '/sites/convert/SitePages/B.aspx',
  '/sites/convert/SitePages/C.aspx'
];

function items(): IWaveItem[] {
  return ['A.aspx', 'B.aspx', 'C.aspx'].map((n) =>
    build(page({ pageType: 'WikiPage', title: n }, n), { authoredHtml: '<p>' + n + '</p>' })
  );
}

function originalsProvider(extra?: Parameters<typeof provider>[0]): MockWriteProvider {
  const files: Record<string, string> = {};
  ORIGINALS.forEach((o) => (files[o] = 'classic ' + o));
  return provider({ ...extra, existingFiles: { ...files, ...((extra && extra.existingFiles) || {}) } });
}

function ctx(
  p: MockWriteProvider,
  over?: Partial<Parameters<ReturnType<typeof createConversionExecutor>['runWave']>[2]>
): Parameters<ReturnType<typeof createConversionExecutor>['runWave']>[2] {
  return { provider: p, signal: { aborted: false }, clock: instantClock, publish: false, ...over };
}

function run(waves: IConversionWave[]): IConversionRun {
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

const originals = (p: MockWriteProvider): unknown => p.files().filter((f) => !f.createdHere);

describe('conversion executor: approval gate', () => {
  it.each([
    ['not approved', (w: IConversionWave): IConversionWave => ({ ...w, status: 'diff-ready' })],
    [
      'approval for another diff',
      (w: IConversionWave): IConversionWave => ({ ...w, approval: { approvedAt: 'x', diffId: 'other' } })
    ],
    ['no approval', (w: IConversionWave): IConversionWave => ({ ...w, approval: undefined })],
    [
      'diff of another wave',
      (w: IConversionWave): IConversionWave => ({ ...w, diff: { ...w.diff!, waveId: 'wave-9' } })
    ]
  ])('refuses a wave with %s and writes nothing', async (_label, mutate) => {
    const p = originalsProvider();
    const its = items();
    await createConversionExecutor()
      .runWave(mutate(approvedWave(its)), its, ctx(p))
      .then(
        () => {
          throw new Error('expected a refusal');
        },
        (e) => expect(isWriteRefusedError(e) && e.reason).toBe('not-approved')
      );
    expect(p.getOperationLog()).toEqual([]);
  });

  it('refuses a page whose content changed after approval and converts the others', async () => {
    const p = originalsProvider();
    const its = items();
    const wave = approvedWave(its);
    its[1] = { ...its[1], content: { ...its[1].content, title: 'Changed after approval' } };
    const out = await createConversionExecutor().runWave(wave, its, ctx(p));
    expect(out.results.map((r) => r.status)).toEqual(['created', 'refused', 'created']);
    expect(out.results[1].refusal).toBe('not-approved');
    expect(p.getOperationLog()).toHaveLength(2);
  });

  it('refuses pages beyond the wave limit', async () => {
    const p = originalsProvider();
    const its = items();
    const out = await createConversionExecutor().runWave(approvedWave(its, { maxPages: 2 }), its, ctx(p));
    expect(out.results.map((r) => [r.status, r.refusal])).toEqual([
      ['created', undefined],
      ['created', undefined],
      ['refused', 'wave-limit']
    ]);
    expect(p.files().filter((f) => f.createdHere)).toHaveLength(2);
  });

  it('refuses a page that is not in the wave or not in the diff', async () => {
    const p = originalsProvider();
    const its = items();
    const wave = approvedWave(its.slice(0, 2));
    const out = await createConversionExecutor().runWave(wave, its, ctx(p));
    expect(out.results[2].status).toBe('refused');
    expect(out.results[2].refusal).toBe('not-approved');
  });
});

describe('conversion executor: safety', () => {
  it('creates side-by-side drafts, records operations and never modifies the originals', async () => {
    const p = originalsProvider();
    const before = originals(p);
    const its = items();
    const events: ConversionProgressEvent[] = [];
    const out = await createConversionExecutor().runWave(
      approvedWave(its),
      its,
      ctx(p, { onProgress: (e) => events.push(e) })
    );
    expect(out.status).toBe('completed');
    expect(out.results.map((r) => r.targetUrl)).toEqual([
      'https://contoso.sharepoint.com/sites/convert/SitePages/A-modern.aspx',
      'https://contoso.sharepoint.com/sites/convert/SitePages/B-modern.aspx',
      'https://contoso.sharepoint.com/sites/convert/SitePages/C-modern.aspx'
    ]);
    expect(out.results.every((r) => r.created && r.created.published === false)).toBe(true);
    expect(out.operations.map((o) => [o.kind, o.status, o.waveId])).toEqual([
      ['create-page', 'succeeded', 'wave-1'],
      ['create-page', 'succeeded', 'wave-1'],
      ['create-page', 'succeeded', 'wave-1']
    ]);
    expect(originals(p)).toEqual(before);
    expect(events.map((e) => e.type)).toEqual([
      'wave-started',
      'page-started',
      'page-finished',
      'page-started',
      'page-finished',
      'page-started',
      'page-finished',
      'wave-finished'
    ]);
    expect(out.summary).toEqual(expect.objectContaining({ created: 3, createdNothing: false }));
    expect(out.startedAt).toBe('2026-12-05T01:00:00.000Z');
  });

  it('skips an existing target named in the diff without writing, and never overwrites a stale "create"', async () => {
    const its = items();
    const p = originalsProvider({
      existingFiles: {
        '/sites/convert/SitePages/A-modern.aspx': 'someone else',
        '/sites/convert/SitePages/B-modern.aspx': 'someone else'
      }
    });
    const before = originals(p);
    const out = await createConversionExecutor().runWave(
      approvedWave(its, { actions: { [its[0].page.id]: 'skip-exists' } }),
      its,
      ctx(p)
    );
    expect(out.results.map((r) => r.status)).toEqual(['skipped-exists', 'skipped-exists', 'created']);
    expect(out.results[1].refusal).toBe('target-exists');
    expect(originals(p)).toEqual(before);
    expect(p.getOperationLog().map((o) => o.status)).toEqual(['refused', 'succeeded']);
  });

  it('a failure on one page does not stop the wave', async () => {
    const p = originalsProvider({ failCreates: 1 });
    const its = items();
    const out = await createConversionExecutor().runWave(approvedWave(its), its, ctx(p));
    expect(out.results.map((r) => r.status)).toEqual(['failed', 'created', 'created']);
    expect(out.status).toBe('completed');
    expect(out.results[0].conversionNotes.map((n) => n.ruleId)).toContain('CONV-FAILED');
  });

  it('throttling pauses the wave for Retry-After (capped) before the next page and does not retry the page (review M2)', async () => {
    const p = originalsProvider();
    jest
      .spyOn(p, 'createModernPage')
      .mockRejectedValueOnce(new ProviderError('throttled', 'Too many requests', { retryAfterMs: 10 * 60 * 1000 }));
    const sleeps: number[] = [];
    const events: string[] = [];
    const clock = { now: instantClock.now, sleep: (ms: number) => (sleeps.push(ms), Promise.resolve()) };
    const its = items();
    const out = await createConversionExecutor().runWave(
      approvedWave(its),
      its,
      ctx(p, { clock, onProgress: (e: ConversionProgressEvent) => events.push(e.type) })
    );
    expect(out.results.map((r) => r.status)).toEqual(['failed', 'created', 'created']);
    expect(out.results[0].conversionNotes.map((n) => n.ruleId)).toContain('CONV-THROTTLED');
    expect(sleeps).toEqual([5 * 60 * 1000]);
    expect(events.filter((t) => t === 'paused' || t === 'resumed')).toEqual(['paused', 'resumed']);
  });

  it('refuses a page whose target address differs from the approved diff (review L3)', async () => {
    const p = originalsProvider();
    const its = items();
    const wave = approvedWave(its);
    const moved = its.map((it, i) => (i === 0 ? { ...it, targetWebUrl: it.targetWebUrl + '/sub', targetFolderServerRelativeUrl: '/sites/convert/sub/SitePages' } : it));
    const out = await createConversionExecutor().runWave(wave, moved, ctx(p));
    expect(out.results[0].status).toBe('refused');
    expect(out.results[0].refusal).toBe('not-approved');
  });

  it('a server rename is refused for that page and the created draft goes into the manifest', async () => {
    const p = originalsProvider({ serverRenames: { 'A-modern.aspx': 'A-modern(1).aspx' } });
    const its = items();
    const out = await createConversionExecutor().runWave(approvedWave(its), its, ctx(p));
    expect(out.results[0].status).toBe('refused');
    expect(out.results[0].refusal).toBe('name-changed-by-server');
    expect(out.results[0].created?.serverRelativeUrl).toBe('/sites/convert/SitePages/A-modern(1).aspx');
    const manifest = buildRollbackManifest(run([out]), 'wave-1', '2026-12-05T02:00:00Z');
    expect(manifest.entries.map((e) => e.serverRelativeUrl)).toEqual([
      '/sites/convert/SitePages/A-modern(1).aspx',
      '/sites/convert/SitePages/B-modern.aspx',
      '/sites/convert/SitePages/C-modern.aspx'
    ]);
  });

  it('reconciles each created page from a read-back snapshot when a reconciler is given', async () => {
    const p = originalsProvider();
    const its = items();
    const seen: string[] = [];
    const out = await createConversionExecutor().runWave(
      approvedWave(its),
      its,
      ctx(p, {
        reconcile: async (item, snap) => {
          seen.push(snap.title || '');
          return {
            pageFindingId: item.page.id,
            sourceUrl: '',
            targetUrl: '',
            status: 'pass',
            checks: [],
            metadata: { titleCarried: true, authorPreserved: false, createdPreserved: false, notes: [] }
          };
        }
      })
    );
    // The page Title 'A.aspx' is the file name; the new page is titled 'A' (no .aspx).
    expect(seen).toEqual(['A', 'B', 'C']);
    expect(out.summary?.reconciliation).toEqual({ pass: 3, passWithNotes: 0, fail: 0, notRun: 0 });
  });
});

describe('conversion executor: W7 a repeated completed wave creates nothing', () => {
  it('skips pages already converted by an earlier run with the same UniqueId', async () => {
    const p = originalsProvider();
    const its = items();
    const first = await createConversionExecutor().runWave(approvedWave(its), its, ctx(p));
    const manifest = buildRollbackManifest(run([first]), 'wave-1', '2026-12-05T02:00:00Z');
    const opsBefore = p.getOperationLog().length;
    const again = await createConversionExecutor().runWave(
      approvedWave(its),
      its,
      ctx(p, { previousManifest: manifest })
    );
    expect(again.results.map((r) => r.status)).toEqual([
      'skipped-already-converted',
      'skipped-already-converted',
      'skipped-already-converted'
    ]);
    expect(p.getOperationLog()).toHaveLength(opsBefore);
    expect(again.operations).toEqual([]);
    expect(again.summary?.createdNothing).toBe(true);
    expect(again.summary?.message.text).toBe(REPEATED_WAVE_MESSAGE);
  });

  it('a recycled earlier page is not treated as converted (different state), so the diff decides', async () => {
    const p = originalsProvider();
    const its = items();
    const first = await createConversionExecutor().runWave(approvedWave(its), its, ctx(p));
    const manifest = buildRollbackManifest(run([first]), undefined, 'now');
    await p.recycleCreated(manifest.entries[0]);
    const again = await createConversionExecutor().runWave(
      approvedWave(its),
      its,
      ctx(p, { previousManifest: manifest })
    );
    expect(again.results.map((r) => r.status)).toEqual([
      'created',
      'skipped-already-converted',
      'skipped-already-converted'
    ]);
    expect(again.summary?.message.text).not.toBe(REPEATED_WAVE_MESSAGE);
  });
});

describe('conversion executor: pause, resume, cancel', () => {
  it('pause takes effect between pages; resume continues', async () => {
    const p = originalsProvider();
    const its = items();
    const ex = createConversionExecutor();
    const events: string[] = [];
    let pausedSeen: () => void = () => undefined;
    const pausedPromise = new Promise<void>((resolve) => (pausedSeen = resolve));
    const done = ex.runWave(
      approvedWave(its),
      its,
      ctx(p, {
        onProgress: (e) => {
          events.push(e.type);
          if (e.type === 'page-finished' && events.filter((x) => x === 'page-finished').length === 1)
            ex.pause();
          if (e.type === 'paused') pausedSeen();
        }
      })
    );
    await pausedPromise;
    expect(ex.state).toBe('paused');
    expect(p.files().filter((f) => f.createdHere)).toHaveLength(1);
    ex.resume();
    const out = await done;
    expect(out.results.map((r) => r.status)).toEqual(['created', 'created', 'created']);
    expect(events).toContain('resumed');
    expect(ex.state).toBe('idle');
  });

  it('cancel marks the remaining pages cancelled', async () => {
    const p = originalsProvider();
    const its = items();
    const ex = createConversionExecutor();
    const out = await ex.runWave(
      approvedWave(its),
      its,
      ctx(p, { onProgress: (e) => (e.type === 'page-finished' ? ex.cancel() : undefined) })
    );
    expect(out.results.map((r) => r.status)).toEqual(['created', 'cancelled', 'cancelled']);
    expect(out.status).toBe('cancelled');
    expect(out.summary?.cancelled).toBe(2);
  });

  it('cancel while paused ends the wave', async () => {
    const p = originalsProvider();
    const its = items();
    const ex = createConversionExecutor();
    const out = await ex.runWave(
      approvedWave(its),
      its,
      ctx(p, {
        onProgress: (e) => {
          if (e.type === 'page-finished') ex.pause();
          if (e.type === 'paused') setTimeout(() => ex.cancel(), 0);
        }
      })
    );
    expect(out.results.map((r) => r.status)).toEqual(['created', 'cancelled', 'cancelled']);
  });

  it('an aborted signal cancels between pages', async () => {
    const p = originalsProvider();
    const its = items();
    const src = new CancellationSource();
    const out = await createConversionExecutor().runWave(
      approvedWave(its),
      its,
      ctx(p, {
        signal: src.signal,
        onProgress: (e) => (e.type === 'page-finished' ? src.cancel() : undefined)
      })
    );
    expect(out.results.map((r) => r.status)).toEqual(['created', 'cancelled', 'cancelled']);
  });

  it('refuses a second concurrent wave on the same executor', async () => {
    const p = originalsProvider();
    const its = items();
    const ex = createConversionExecutor();
    const first = ex.runWave(approvedWave(its), its, ctx(p));
    await expect(ex.runWave(approvedWave(its), its, ctx(p))).rejects.toThrow(/already running/);
    await first;
  });
});
