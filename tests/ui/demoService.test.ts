import type { ScanProgressEvent } from '../../src/contracts';
import { DemoAssessmentService } from '../../src/ui/demo/DemoAssessmentService';
import { DEMO_SITE_ORDER } from '../../src/ui/demo/demoResult';
import { buildScanSettings } from '../../src/ui/settings';
import {
  createAssessmentService,
  createReportWriters
} from '../../src/webparts/classicToHtmlPages/serviceFactory';

const settings = buildScanSettings({}, 'https://contoso.sharepoint.com/sites/intranet').settings;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function collect(s: DemoAssessmentService): ScanProgressEvent[] {
  const events: ScanProgressEvent[] = [];
  s.onProgress((e) => events.push(e));
  return events;
}

test('runs to completion and returns a result with partial and access-denied sites', async () => {
  const s = new DemoAssessmentService({ stepMs: 10 });
  const events = collect(s);
  const done = s.start(settings);
  expect(events[0]).toEqual({
    type: 'run-started',
    runId: 'demo-run-0001',
    sitesInScope: DEMO_SITE_ORDER.length
  });
  expect(s.getResult()).toBeUndefined();
  jest.advanceTimersByTime(10 * 20);
  await done;
  expect(events[events.length - 1]).toEqual({ type: 'run-finished', status: 'completed' });
  expect(events.some((e) => e.type === 'throttled')).toBe(true);
  const r = s.getResult();
  expect(r).toBeDefined();
  const statuses = r!.run.sites.map((x) => x.status);
  expect(statuses).toContain('partial');
  expect(statuses).toContain('access-denied');
  expect(new Set(r!.workItems.map((w) => w.disposition)).size).toBe(6);
  expect(new Set(r!.htmlPages.map((h) => h.risk))).toEqual(new Set(['low', 'medium', 'high']));
  expect(s.hasCheckpoint()).toBe(false);
});

test('pause stops progress and resume continues', async () => {
  const s = new DemoAssessmentService({ stepMs: 10 });
  const events = collect(s);
  const done = s.start(settings);
  jest.advanceTimersByTime(25);
  s.pause();
  const count = events.length;
  jest.advanceTimersByTime(1000);
  expect(events.length).toBe(count);
  expect(events[count - 1]).toEqual({ type: 'paused' });
  s.resume().catch(() => undefined);
  jest.advanceTimersByTime(1000);
  await done;
  expect(events[events.length - 1]).toEqual({ type: 'run-finished', status: 'completed' });
});

test('cancel saves a checkpoint, reports cancelled sites honestly, and can be resumed', async () => {
  const s = new DemoAssessmentService({ stepMs: 10 });
  const events = collect(s);
  const done = s.start(settings);
  jest.advanceTimersByTime(45); // a couple of sites finished
  s.cancel();
  await done;
  expect(events[events.length - 1]).toEqual({ type: 'run-finished', status: 'cancelled' });
  expect(s.hasCheckpoint()).toBe(true);
  const r = s.getResult()!;
  expect(r.run.status).toBe('cancelled');
  expect(r.run.sites.some((x) => x.status === 'cancelled')).toBe(true);
  const finishedBefore = r.run.sites.filter((x) => x.status !== 'cancelled').length;
  const resumed = s.resume();
  jest.advanceTimersByTime(1000);
  await resumed;
  expect(s.hasCheckpoint()).toBe(false);
  expect(s.getResult()!.run.status).toBe('completed');
  expect(s.getResult()!.run.resumeCount).toBe(1);
  expect(finishedBefore).toBeGreaterThan(0);
});

test('factory: demo returns the demo service; live is not wired and never contacts a tenant', async () => {
  expect(createAssessmentService({ dataSource: 'demo' })).toBeInstanceOf(DemoAssessmentService);
  const live = createAssessmentService({ dataSource: 'live' });
  await expect(live.start(settings)).rejects.toThrow(/not available/);
  expect(live.hasCheckpoint()).toBe(false);
  const w = createReportWriters();
  expect(typeof w.json).toBe('function');
  expect(createReportWriters()).toBe(w);
});
