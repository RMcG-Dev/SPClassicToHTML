/**
 * Demo IAssessmentService: simulates a scan with timers and returns static contoso data.
 * It makes no network calls and works in the local workbench with no tenant.
 * Phase 2 keeps it for the 'demo' data source; the 'live' data source uses the engine.
 */
import type {
  IAssessmentResult,
  IAssessmentService,
  IScanRun,
  IScanSettings,
  ISiteCoverage,
  ScanProgressEvent,
  ScanRunStatus
} from '../../../../src/contracts';
import { createDemoResult, DEMO_SITE_ORDER, demoTotals } from './demoResult';

export interface IDemoServiceOptions {
  /** Delay between simulated steps in milliseconds (default 350). */
  stepMs?: number;
}

type Listener = (e: ScanProgressEvent) => void;

interface IStep {
  siteIndex: number;
  phase: 'start' | 'finish';
}

export class DemoAssessmentService implements IAssessmentService {
  private readonly _stepMs: number;
  private _listeners: Listener[] = [];
  private _status: ScanRunStatus = 'pending';
  private _settings: IScanSettings | undefined;
  private _steps: IStep[] = [];
  private _nextStep: number = 0;
  private _finishedSites: number = 0;
  private _timer: ReturnType<typeof setTimeout> | undefined;
  private _checkpoint: { nextStep: number; finishedSites: number; settings: IScanSettings } | undefined;
  private _resumeCount: number = 0;
  private _done: (() => void) | undefined;
  private _donePromise: Promise<void> | undefined;
  private _started: boolean = false;

  public constructor(options: IDemoServiceOptions = {}) {
    this._stepMs = typeof options.stepMs === 'number' ? options.stepMs : 350;
  }

  public start(settings: IScanSettings): Promise<void> {
    this._clearTimer();
    this._settings = settings;
    this._steps = [];
    DEMO_SITE_ORDER.forEach((_url, i) => {
      this._steps.push({ siteIndex: i, phase: 'start' });
      this._steps.push({ siteIndex: i, phase: 'finish' });
    });
    this._nextStep = 0;
    this._finishedSites = 0;
    this._resumeCount = 0;
    this._checkpoint = undefined;
    return this._run();
  }

  public pause(): void {
    if (this._status !== 'running') return;
    this._clearTimer();
    this._status = 'paused';
    this._emit({ type: 'paused' });
  }

  public resume(): Promise<void> {
    if (this._status === 'paused') {
      this._status = 'running';
      this._emit({ type: 'resumed' });
      this._schedule();
      return this._donePromise || Promise.resolve();
    }
    if (this._status !== 'running' && this._checkpoint) {
      const cp = this._checkpoint;
      this._checkpoint = undefined;
      this._settings = cp.settings;
      this._nextStep = cp.nextStep;
      this._finishedSites = cp.finishedSites;
      this._resumeCount++;
      return this._run();
    }
    return Promise.resolve();
  }

  public cancel(): void {
    if (this._status !== 'running' && this._status !== 'paused') return;
    this._clearTimer();
    this._status = 'cancelled';
    if (this._settings && this._nextStep < this._steps.length) {
      // Resume from the start of the first unfinished site.
      const nextStep = this._nextStep % 2 === 1 ? this._nextStep - 1 : this._nextStep;
      this._checkpoint = { nextStep, finishedSites: this._finishedSites, settings: this._settings };
      this._emit({ type: 'checkpoint-saved', completedSites: this._finishedSites });
    }
    this._emit({ type: 'run-finished', status: 'cancelled' });
    this._resolveDone();
  }

  public hasCheckpoint(): boolean {
    return this._checkpoint !== undefined;
  }

  public onProgress(listener: Listener): () => void {
    this._listeners.push(listener);
    return () => {
      this._listeners = this._listeners.filter((l) => l !== listener);
    };
  }

  public getRun(): IScanRun | undefined {
    if (!this._started || !this._settings) return undefined;
    return this._buildResult().run;
  }

  public getResult(): IAssessmentResult | undefined {
    if (!this._settings) return undefined;
    if (this._status !== 'completed' && this._status !== 'cancelled') return undefined;
    return this._buildResult();
  }

  private _run(): Promise<void> {
    this._started = true;
    this._status = 'running';
    this._donePromise = new Promise<void>((resolve) => {
      this._done = resolve;
    });
    this._emit({ type: 'run-started', runId: 'demo-run-0001', sitesInScope: DEMO_SITE_ORDER.length });
    this._emit({
      type: 'message',
      level: 'info',
      text: 'Demo data: no tenant is contacted. Results describe the fictitious contoso.sharepoint.com.'
    });
    this._schedule();
    return this._donePromise;
  }

  private _schedule(): void {
    this._clearTimer();
    this._timer = setTimeout(() => this._tick(), this._stepMs);
  }

  private _tick(): void {
    this._timer = undefined;
    if (this._status !== 'running') return;
    if (this._nextStep >= this._steps.length) {
      this._status = 'completed';
      this._checkpoint = undefined;
      this._emit({ type: 'run-finished', status: 'completed' });
      this._resolveDone();
      return;
    }
    const step = this._steps[this._nextStep++];
    const siteUrl = DEMO_SITE_ORDER[step.siteIndex];
    const coverage = this._demoSite(step.siteIndex);
    if (step.phase === 'start') {
      this._emit({ type: 'site-started', siteUrl, index: step.siteIndex + 1, total: DEMO_SITE_ORDER.length });
    } else {
      if (coverage.throttledRequests > 0) {
        this._emit({ type: 'throttled', url: siteUrl + '/_api/web/lists', retryAfterMs: 5000, attempt: 3 });
      }
      if (coverage.status === 'access-denied') {
        this._emit({ type: 'message', level: 'warning', text: 'Access denied: ' + siteUrl });
      }
      this._finishedSites++;
      this._emit({ type: 'site-finished', siteUrl, status: coverage.status });
      this._emit({ type: 'checkpoint-saved', completedSites: this._finishedSites });
    }
    if (this._status === 'running') this._schedule();
  }

  private _demoSite(index: number): ISiteCoverage {
    return createDemoResult(this._settings as IScanSettings).run.sites[index];
  }

  private _buildResult(): IAssessmentResult {
    const result = createDemoResult(this._settings as IScanSettings, this._status);
    const finished = this._finishedSites;
    const cancelled = this._status === 'cancelled';
    if (finished < DEMO_SITE_ORDER.length) {
      const sites: ISiteCoverage[] = result.run.sites.map((s, i) => {
        if (i < finished) return s;
        return {
          ...s,
          status: cancelled ? 'cancelled' : s.status,
          pagesInspected: 0,
          findingsCount: 0,
          webs: [],
          reasons: [
            { ruleId: 'COV-CANCELLED', text: 'Not scanned because the scan was stopped before this site.' }
          ]
        };
      });
      const done: Record<string, boolean> = {};
      sites.forEach((s, i) => {
        if (i < finished) done[s.siteUrl] = true;
      });
      const keep = (siteUrl: string): boolean => done[siteUrl] === true;
      result.run.sites = sites;
      result.run.totals = demoTotals(sites);
      result.classicPages = result.classicPages.filter((f) => keep(f.location.siteUrl));
      result.publishingSites = result.publishingSites.filter((f) => keep(f.location.siteUrl));
      result.scriptCustomisations = result.scriptCustomisations.filter((f) => keep(f.location.siteUrl));
      result.htmlPages = result.htmlPages.filter((f) => keep(f.location.siteUrl));
      result.workItems = result.workItems.filter((w) => keep(w.siteUrl));
      result.run.finishedAt = undefined;
      if (result.costSummary) {
        const hours = result.workItems.reduce((n, w) => n + (w.estimate ? w.estimate.hours : 0), 0);
        const amount = result.workItems.reduce((n, w) => n + (w.estimate ? w.estimate.amount : 0), 0);
        result.costSummary = {
          ...result.costSummary,
          totalHours: hours,
          totalAmount: amount,
          contingencyAmount: Math.round(amount * 0.1)
        };
      }
    }
    result.run.resumeCount = this._resumeCount;
    return result;
  }

  private _emit(e: ScanProgressEvent): void {
    this._listeners.slice().forEach((l) => {
      try {
        l(e);
      } catch {
        // A failing listener must not stop the simulated scan.
      }
    });
  }

  private _clearTimer(): void {
    if (this._timer !== undefined) {
      clearTimeout(this._timer);
      this._timer = undefined;
    }
  }

  private _resolveDone(): void {
    const done = this._done;
    this._done = undefined;
    if (done) done();
  }
}
