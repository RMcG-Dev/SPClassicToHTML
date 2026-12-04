import type {
  IScanSettings,
  ISharePointProvider,
  ISiteScanner,
  ScanProgressEvent
} from '../../src/contracts';
import { ProviderError } from '../../src/contracts';
import { createDomHtmlParser } from '../../src/engine/shared';
import { MockProvider } from '../../src/engine/providers/mock/MockProvider';
import type { IMockFaults } from '../../src/engine/providers/mock/types';
import { ScanRunner } from '../../src/engine/runner/ScanRunner';
import { createDefaultScanSettings, scanSettingsKey } from '../../src/engine/runner/settings';
import type { IRunOutput } from '../../src/engine/runner/types';
import { createContractTenant, T } from '../contract/support/contractTenant';
import { createFakeScanner, FakeClock, flush, MemoryStore, silentLogger } from './support/fakes';

interface IHarness {
  runner: ScanRunner;
  provider: MockProvider;
  events: ScanProgressEvent[];
  store: MemoryStore;
  clock: FakeClock;
  scanners: Array<ReturnType<typeof createFakeScanner>>;
}

function harness(opts?: {
  faults?: IMockFaults;
  scanners?: Array<ReturnType<typeof createFakeScanner>>;
  store?: MemoryStore;
  provider?: ISharePointProvider;
}): IHarness {
  const provider = new MockProvider(createContractTenant(), { faults: opts && opts.faults });
  const scanners = (opts && opts.scanners) || [createFakeScanner('classic'), createFakeScanner('html')];
  const store = (opts && opts.store) || new MemoryStore();
  const clock = new FakeClock();
  const runner = new ScanRunner({
    provider: (opts && opts.provider) || provider,
    scanners: scanners as ISiteScanner[],
    parser: createDomHtmlParser(),
    clock,
    logger: silentLogger,
    checkpointStore: store,
    engineVersion: '0.1.0-test',
    random: () => 0.25
  });
  const events: ScanProgressEvent[] = [];
  runner.onProgress((e) => events.push(e));
  return { runner, provider, events, store, clock, scanners };
}

function settings(siteUrls: string[], extra?: Partial<IScanSettings>): IScanSettings {
  const s = createDefaultScanSettings(siteUrls[0]);
  s.scope.siteUrls = siteUrls;
  s.baseBackoffMs = 10;
  return Object.assign(s, extra || {});
}

function ids(out: IRunOutput): string[] {
  return out.classicPages
    .map((f) => f.id)
    .concat(out.htmlPages.map((f) => f.id))
    .sort();
}

function statusOf(out: IRunOutput, url: string): string | undefined {
  const c = out.run.sites.filter((s) => s.siteUrl === url)[0];
  return c && c.status;
}

function totalsAddUp(out: IRunOutput): void {
  const t = out.run.totals;
  expect(t.sitesScanned + t.sitesPartial + t.sitesSkipped + t.sitesAccessDenied + t.sitesError).toBe(
    t.sitesInScope
  );
  expect(t.sitesInScope).toBe(out.run.sites.length);
  expect(t.pagesInspected).toBe(out.run.sites.reduce((n, s) => n + s.pagesInspected, 0));
}

describe('ScanRunner in sites mode (default)', () => {
  it('scans configured sites with subwebs, records coverage and never uses search', async () => {
    const h = harness();
    const searchSpy = jest.spyOn(h.provider, 'searchSites');
    const out = await h.runner.start(settings([T.classic, T.publishing]));
    expect(searchSpy).not.toHaveBeenCalled();
    expect(out.run.status).toBe('completed');
    expect(out.run.settings.scope.mode).toBe('sites');
    expect(out.run.runAs).toEqual({ displayName: 'Adele Vance', login: 'adele@contoso.example' });
    const classic = out.run.sites[0];
    expect(classic).toEqual(
      expect.objectContaining({
        siteUrl: T.classic,
        status: 'scanned',
        discoveredBy: 'configured',
        title: 'Classic',
        webTemplate: 'STS#0'
      })
    );
    expect(classic.webs.map((w) => w.webUrl)).toEqual([T.classic, T.team, T.deep]);
    expect(classic.customScript).toEqual(
      expect.objectContaining({ state: 'allowed', source: 'effective-permissions' })
    );
    expect(classic.findingsCount).toBe(
      out.classicPages.filter((f) => f.location.siteUrl === T.classic).length + 2
    );
    expect(statusOf(out, T.publishing)).toBe('scanned');
    expect(out.run.sites[1].customScript).toEqual(expect.objectContaining({ state: 'blocked' }));
    expect(out.htmlPages.map((f) => f.fileName)).toEqual(['report.html', 'legacy.htm']);
    expect(out.classicPages.length).toBe(7);
    totalsAddUp(out);
    expect(out.run.totals.sitesScanned).toBe(2);
  });

  it('includes the standard limitations and not the search ones', async () => {
    const out = await harness().runner.start(settings([T.classic]));
    const lim = out.run.limitations.map((l) => l.id);
    expect(lim).toEqual([
      'LIM-DELEGATED-USER',
      'LIM-CUSTOM-SCRIPT-HEURISTIC',
      'LIM-SCRIPT-EDITOR-BEST-EFFORT'
    ]);
    out.run.limitations.forEach((l) => expect(l.text.length).toBeGreaterThan(40));
  });

  it('records an access-denied site with a plain reason and continues', async () => {
    const out = await harness().runner.start(settings([T.secret, T.classic]));
    expect(out.run.sites[0]).toEqual(
      expect.objectContaining({
        status: 'access-denied',
        reasons: [expect.objectContaining({ ruleId: 'COV-ACCESS-DENIED' })]
      })
    );
    expect(out.run.sites[0].reasons[0].text).toMatch(/does not have permission/);
    expect(statusOf(out, T.classic)).toBe('scanned');
    expect(out.run.totals.sitesAccessDenied).toBe(1);
    totalsAddUp(out);
  });

  it('records a missing site as an error with a reason', async () => {
    const out = await harness().runner.start(settings(['https://contoso.sharepoint.com/sites/gone']));
    expect(out.run.sites[0].status).toBe('error');
    expect(out.run.sites[0].reasons[0].text).toMatch(/No site was found/);
  });

  it('records a site error with a reason when retries are exhausted', async () => {
    const h = harness({ faults: { throttle: [{ method: 'getSite', count: 99, retryAfterMs: 500 }] } });
    const out = await h.runner.start(settings([T.classic], { maxRetries: 2 }));
    const site = out.run.sites[0];
    expect(site.status).toBe('error');
    expect(site.reasons[0]).toEqual(expect.objectContaining({ ruleId: 'COV-THROTTLED' }));
    expect(site.reasons[0].text).toMatch(/retry limit/);
    expect(site.throttledRequests).toBe(2);
    expect(h.clock.sleeps).toEqual([500, 500]);
    expect(h.events.filter((e) => e.type === 'throttled').length).toBe(2);
  });

  it('counts throttled requests per site and still completes', async () => {
    const h = harness({ faults: { throttle: [{ method: 'getLists', count: 2, retryAfterMs: 1000 }] } });
    const out = await h.runner.start(settings([T.classic, T.publishing]));
    expect(out.run.sites[0].throttledRequests).toBe(2);
    expect(out.run.sites[1].throttledRequests).toBe(0);
    expect(statusOf(out, T.classic)).toBe('scanned');
  });

  it('refuses scanner requests outside the scope and marks the site partial', async () => {
    const probe = createFakeScanner('classic', { probeUrl: T.publishing });
    const h = harness({ scanners: [probe] });
    const spy = jest.spyOn(h.provider, 'getWeb');
    const out = await h.runner.start(settings([T.classic]));
    expect(spy.mock.calls.map((c) => c[0])).not.toContain(T.publishing);
    expect(out.run.sites[0].status).toBe('partial');
    expect(out.run.sites[0].reasons).toEqual([{ ruleId: 'TEST-PROBE', text: 'ScopeViolationError' }]);
  });

  it('marks a site partial when one scanner fails and error when all fail', async () => {
    const failing = (): ProviderError => new ProviderError('transient', 'boom');
    const h1 = harness({
      scanners: [
        createFakeScanner('classic'),
        createFakeScanner('html', { failFor: { match: /classic/, error: failing } })
      ]
    });
    const out1 = await h1.runner.start(settings([T.classic]));
    expect(out1.run.sites[0].status).toBe('partial');
    expect(out1.run.sites[0].reasons[0].text).toMatch(/^The html scan could not finish on this site: /);
    const h2 = harness({
      scanners: [createFakeScanner('classic', { failFor: { match: /classic/, error: () => new Error('x') } })]
    });
    const out2 = await h2.runner.start(settings([T.classic]));
    expect(out2.run.sites[0].status).toBe('error');
    expect(out2.run.sites[0].webs.every((w) => w.status === 'error')).toBe(true);
  });

  it('marks a site partial when a scanner reports warnings', async () => {
    const h = harness({
      scanners: [createFakeScanner('classic', { warning: 'Some pages could not be parsed.' })]
    });
    const out = await h.runner.start(settings([T.classic]));
    expect(out.run.sites[0].status).toBe('partial');
    expect(out.run.sites[0].reasons).toEqual([
      { ruleId: 'TEST-WARN', text: 'Some pages could not be parsed.' }
    ]);
  });

  it('only runs enabled modules and skips sites when none are enabled', async () => {
    const h = harness();
    await h.runner.start(settings([T.classic], { modules: { classic: true, html: false } }));
    expect(h.scanners[0].calls).toEqual([T.classic]);
    expect(h.scanners[1].calls).toEqual([]);
    const out = await harness().runner.start(
      settings([T.classic], { modules: { classic: false, html: false } })
    );
    expect(out.run.sites[0].status).toBe('skipped');
    expect(out.run.sites[0].reasons[0].text).toMatch(/No assessment modules/);
    totalsAddUp(out);
  });

  it('does not descend into subwebs when includeSubwebs is false', async () => {
    const s = settings([T.classic]);
    s.scope.includeSubwebs = false;
    const out = await harness().runner.start(s);
    expect(out.run.sites[0].webs.map((w) => w.webUrl)).toEqual([T.classic]);
  });

  it('rejects invalid scopes and concurrent starts', async () => {
    const h = harness();
    await expect(h.runner.start(settings(['http://contoso.sharepoint.com/sites/x']))).rejects.toThrow(
      /https/
    );
    const first = h.runner.start(settings([T.classic]));
    await expect(h.runner.start(settings([T.classic]))).rejects.toThrow(/already running/);
    await first;
  });
});

describe('ScanRunner in tenant mode (explicit)', () => {
  it('discovers sites through search, unions configured sites and adds search limitations', async () => {
    const h = harness();
    const out = await h.runner.start(
      settings([T.classic], { scope: { mode: 'tenant', siteUrls: [T.classic], includeSubwebs: true } })
    );
    expect(out.run.sites.map((s) => [s.siteUrl, s.discoveredBy])).toEqual([
      [T.classic, 'configured+search'],
      [T.publishing, 'search'],
      [T.visitor, 'search'],
      [T.classic2, 'search']
    ]);
    expect(out.run.sites.map((s) => s.siteUrl)).not.toContain(T.secret);
    expect(out.run.limitations.map((l) => l.id)).toEqual(
      expect.arrayContaining([
        'LIM-SEARCH-SECURITY-TRIMMING',
        'LIM-SEARCH-INDEX-LAG',
        'LIM-SEARCH-NOCRAWL',
        'LIM-DELEGATED-USER'
      ])
    );
    expect(out.run.sites.filter((s) => s.siteUrl === T.visitor)[0].customScript).toEqual(
      expect.objectContaining({ state: 'unknown' })
    );
    totalsAddUp(out);
  });

  it('stops discovery at maxSites and says so', async () => {
    const out = await harness().runner.start(
      settings([T.classic], {
        scope: { mode: 'tenant', siteUrls: [T.classic], includeSubwebs: false, maxSites: 2 }
      })
    );
    expect(out.run.sites.length).toBe(2);
    expect(out.run.limitations.map((l) => l.id)).toContain('LIM-MAX-SITES');
  });

  it('continues with configured sites when search fails', async () => {
    const h = harness({ faults: { throttle: [{ method: 'searchSites', count: 99 }] } });
    const out = await h.runner.start(
      settings([T.classic], {
        maxRetries: 1,
        scope: { mode: 'tenant', siteUrls: [T.classic], includeSubwebs: false }
      })
    );
    expect(out.run.sites.map((s) => s.siteUrl)).toEqual([T.classic]);
    expect(out.run.limitations.map((l) => l.id)).toContain('LIM-SEARCH-FAILED');
    expect(h.events.some((e) => e.type === 'message' && e.level === 'warning')).toBe(true);
  });
});

describe('ScanRunner checkpoints, pause and cancel', () => {
  const three = [T.classic, T.publishing, T.classic2];

  it('cancels mid-run, marks remaining sites cancelled, then resumes to the same findings', async () => {
    const reference = await harness().runner.start(settings(three));

    const store = new MemoryStore();
    const h1 = harness({ store });
    h1.runner.onProgress((e) => {
      if (e.type === 'site-finished' && e.siteUrl === T.classic) h1.runner.cancel();
    });
    const first = await h1.runner.start(settings(three));
    expect(first.run.status).toBe('cancelled');
    expect(first.run.sites.map((s) => s.status)).toEqual(['scanned', 'cancelled', 'cancelled']);
    expect(first.run.sites[1].reasons[0].text).toMatch(/cancelled before this site was reached/);
    totalsAddUp(first);
    expect(h1.runner.hasCheckpoint()).toBe(true);
    expect(h1.runner.hasCheckpoint(scanSettingsKey(settings(three)))).toBe(true);

    const h2 = harness({ store });
    const second = await h2.runner.start(settings(three));
    expect(second.run.status).toBe('completed');
    expect(second.run.resumeCount).toBe(1);
    expect(second.run.runId).toBe(first.run.runId);
    expect(h2.scanners[0].calls).toEqual([T.publishing, T.classic2]);
    expect(second.run.sites.map((s) => s.status)).toEqual(['scanned', 'scanned', 'scanned']);
    expect(ids(second)).toEqual(ids(reference));
    expect(second.run.totals).toEqual(reference.run.totals);
    expect(h2.runner.hasCheckpoint()).toBe(false);
  });

  it('cancels during a site: that site is cancelled and rescanned on resume', async () => {
    const store = new MemoryStore();
    const holder: { runner?: ScanRunner } = {};
    const scanner = createFakeScanner('classic', {
      before: (ctx) => {
        if (ctx.siteUrl === T.publishing && holder.runner) holder.runner.cancel();
      }
    });
    const h1 = harness({ store, scanners: [scanner] });
    holder.runner = h1.runner;
    const first = await h1.runner.start(settings(three));
    expect(first.run.sites.map((s) => s.status)).toEqual(['scanned', 'cancelled', 'cancelled']);
    expect(first.run.sites[1].reasons[0].text).toMatch(/while this site was being scanned/);
    expect(first.classicPages.every((f) => f.location.siteUrl === T.classic)).toBe(true);
    const h2 = harness({ store, scanners: [createFakeScanner('classic')] });
    const second = await h2.runner.start(settings(three));
    expect(h2.scanners[0].calls).toEqual([T.publishing, T.classic2]);
    expect(second.run.status).toBe('completed');
  });

  it('starts afresh when asked to discard the checkpoint', async () => {
    const store = new MemoryStore();
    const h1 = harness({ store });
    h1.runner.onProgress((e) => {
      if (e.type === 'site-finished') h1.runner.cancel();
    });
    await h1.runner.start(settings(three));
    const h2 = harness({ store });
    const out = await h2.runner.start(settings(three), { checkpoint: 'discard' });
    expect(out.run.resumeCount).toBe(0);
    expect(h2.scanners[0].calls).toEqual(three);
  });

  it('does not resume a checkpoint saved for a different scope', async () => {
    const store = new MemoryStore();
    const h1 = harness({ store });
    h1.runner.onProgress((e) => {
      if (e.type === 'site-finished') h1.runner.cancel();
    });
    await h1.runner.start(settings(three));
    const h2 = harness({ store });
    const out = await h2.runner.start(settings([T.classic, T.publishing]));
    expect(out.run.resumeCount).toBe(0);
  });

  it('saves a checkpoint after each site', async () => {
    const h = harness();
    await h.runner.start(settings(three));
    expect(h.events.filter((e) => e.type === 'checkpoint-saved')).toEqual([
      { type: 'checkpoint-saved', completedSites: 1 },
      { type: 'checkpoint-saved', completedSites: 2 },
      { type: 'checkpoint-saved', completedSites: 3 }
    ]);
  });

  it('keeps running when checkpoint storage is full', async () => {
    const store = new MemoryStore();
    store.failWrites = true;
    const h = harness({ store });
    const out = await h.runner.start(settings(three));
    expect(out.run.status).toBe('completed');
    expect(out.run.totals.sitesScanned).toBe(3);
    const warnings = h.events.filter((e) => e.type === 'message' && e.level === 'warning');
    expect(warnings.length).toBe(1);
    expect(h.events.some((e) => e.type === 'checkpoint-saved')).toBe(false);
  });

  it('pauses between sites and resumes', async () => {
    const h = harness();
    h.runner.onProgress((e) => {
      if (e.type === 'site-finished' && e.siteUrl === T.classic) h.runner.pause();
    });
    const running = h.runner.start(settings(three));
    for (let i = 0; i < 20; i++) await flush();
    expect(h.runner.isPaused).toBe(true);
    expect(h.scanners[0].calls).toEqual([T.classic]);
    expect(h.events.filter((e) => e.type === 'site-started').length).toBe(1);
    h.runner.resume();
    const out = await running;
    expect(out.run.status).toBe('completed');
    expect(h.events.map((e) => e.type)).toEqual(expect.arrayContaining(['paused', 'resumed']));
    expect(h.scanners[0].calls).toEqual(three);
  });

  it('cancelling while paused marks the remaining sites cancelled', async () => {
    const h = harness();
    h.runner.onProgress((e) => {
      if (e.type === 'site-finished' && e.siteUrl === T.classic) h.runner.pause();
    });
    const running = h.runner.start(settings(three));
    for (let i = 0; i < 20; i++) await flush();
    h.runner.cancel();
    const out = await running;
    expect(out.run.status).toBe('cancelled');
    expect(out.run.sites.map((s) => s.status)).toEqual(['scanned', 'cancelled', 'cancelled']);
    expect(h.events[h.events.length - 1]).toEqual({ type: 'run-finished', status: 'cancelled' });
  });

  it('emits run and site events in order', async () => {
    const h = harness();
    await h.runner.start(settings([T.classic]));
    expect(h.events.filter((e) => e.type !== 'checkpoint-saved').map((e) => e.type)).toEqual([
      'run-started',
      'site-started',
      'site-finished',
      'run-finished'
    ]);
    expect(h.events[1]).toEqual({ type: 'site-started', siteUrl: T.classic, index: 1, total: 1 });
  });
});
