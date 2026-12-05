import {
  CONTRACTS_VERSION,
  type AbsoluteUrl,
  type ICoverageLimitation,
  type IReason,
  type IScanRun,
  type IScanSettings,
  type ISharePointProvider,
  type ISiteCoverage,
  type ISiteScanContext,
  type ISiteScanResult,
  type IWebCoverage,
  type ScanProgressEvent,
  type ScanRunStatus
} from '../../contracts';
import { normaliseSiteUrl } from '../shared';
import { CancellationSource, CancelledError, throwIfCancelled } from './cancellation';
import { CheckpointStore, type ICheckpoint } from './checkpoint';
import {
  appendFindings,
  combineSiteResults,
  combineWebCoverage,
  computeTotals,
  countFindings,
  COVERAGE_REASONS,
  emptyFindings,
  isCancellation,
  reasonForError,
  siteFailure
} from './coverage';
import { limitationsFor, maxSitesLimitation, searchFailedLimitation } from './limitations';
import { ScopeGuard } from './ScopeGuard';
import { normaliseScanSettings, scanSettingsKey, SETTINGS_LIMITS, validateScope } from './settings';
import { ThrottlingProvider } from './ThrottlingProvider';
import type { IRunFindings, IRunOutput, IScanRunnerOptions, IStartOptions } from './types';

/** Values of a Map in insertion order (ES5-safe: no iterator spread). */
function mapValues<T>(map: Map<string, T>): T[] {
  const out: T[] = [];
  map.forEach((v) => out.push(v));
  return out;
}

/** Safety limits for web discovery inside one site collection. */
const MAX_WEBS_PER_SITE = 2000;
const SEARCH_PAGE_SIZE = 500;

interface ISiteEntry {
  url: AbsoluteUrl;
  discoveredBy: ISiteCoverage['discoveredBy'];
}

interface IResolvedWebs {
  urls: AbsoluteUrl[];
  /** Webs that could not be read (subweb enumeration failures). */
  failures: IWebCoverage[];
}

/**
 * Runs an assessment: resolves the sites in scope, scans them one at a time with the
 * enabled scanners through a scope-guarded, throttled provider, records honest coverage
 * for every site (A5), checkpoints after each site and can resume, pause and cancel.
 *
 * Pause takes effect between sites and between scanner calls. Cancel stops as soon as
 * possible (in-flight waits end through the cancellation signal); sites not finished are
 * recorded as 'cancelled'. start() resolves with the output also when cancelled.
 */
export class ScanRunner {
  private readonly _o: IScanRunnerOptions;
  private readonly _listeners: Array<(e: ScanProgressEvent) => void> = [];
  private readonly _checkpoints: CheckpointStore;
  private _running: boolean = false;
  private _paused: boolean = false;
  private _pauseWaiters: Array<() => void> = [];
  private _cancel: CancellationSource = new CancellationSource();

  public constructor(options: IScanRunnerOptions) {
    this._o = options;
    this._checkpoints = new CheckpointStore(options.checkpointStore, (text) =>
      this._emit({ type: 'message', level: 'warning', text })
    );
  }

  public get isRunning(): boolean {
    return this._running;
  }

  public get isPaused(): boolean {
    return this._paused;
  }

  /** Subscribe to progress events; returns an unsubscribe function. */
  public onProgress(listener: (e: ScanProgressEvent) => void): () => void {
    this._listeners.push(listener);
    return () => {
      const i = this._listeners.indexOf(listener);
      if (i >= 0) this._listeners.splice(i, 1);
    };
  }

  /** Pause before the next site or scanner call. */
  public pause(): void {
    if (!this._running || this._paused) return;
    this._paused = true;
    this._emit({ type: 'paused' });
  }

  /** Continue a paused run. */
  public resume(): void {
    if (!this._paused) return;
    this._paused = false;
    this._releasePauseWaiters();
    this._emit({ type: 'resumed' });
  }

  /** Stop as soon as possible; unfinished sites are recorded as cancelled. */
  public cancel(): void {
    if (!this._running) return;
    this._cancel.cancel();
    this._paused = false;
    this._releasePauseWaiters();
  }

  /**
   * True when a resumable checkpoint exists, for the given settings key (see scanSettingsKey)
   * or, without a key, for the most recent checkpointed scope.
   */
  public hasCheckpoint(settingsKey?: string): boolean {
    return this._checkpoints.has(settingsKey);
  }

  /** Remove the checkpoint for these settings. */
  public discardCheckpoint(settings: IScanSettings): void {
    this._checkpoints.clear(scanSettingsKey(settings));
  }

  /**
   * Run a scan. Rejects only when a scan is already running or the scope is invalid;
   * otherwise resolves with the run output (status completed, cancelled or failed).
   */
  public async start(settings: IScanSettings, options?: IStartOptions): Promise<IRunOutput> {
    if (this._running) throw new Error('A scan is already running.');
    const s = normaliseScanSettings(settings);
    const problems = validateScope(s.scope);
    if (problems.length > 0) throw new Error(problems.join(' '));
    this._running = true;
    this._paused = false;
    this._cancel = new CancellationSource();
    try {
      return await this._run(s, options || {});
    } finally {
      this._running = false;
      this._paused = false;
      this._pauseWaiters = [];
    }
  }

  // ---- run -------------------------------------------------------------------------------

  private async _run(s: IScanSettings, options: IStartOptions): Promise<IRunOutput> {
    const { clock, logger } = this._o;
    const signal = this._cancel.signal;
    const key = scanSettingsKey(s);
    if (options.checkpoint === 'discard') this._checkpoints.clear(key);
    const checkpoint = options.checkpoint === 'discard' ? undefined : this._checkpoints.load(key);

    const runId = checkpoint ? checkpoint.runId : this._newRunId();
    const startedAt = checkpoint ? checkpoint.startedAt : this._iso();
    const resumeCount = checkpoint ? checkpoint.resumeCount + 1 : 0;
    const limitations = limitationsFor(s);

    const throttling = new ThrottlingProvider(this._o.provider, {
      clock,
      concurrency: s.concurrency,
      maxRetries: s.maxRetries,
      baseBackoffMs: s.baseBackoffMs,
      signal,
      onEvent: (e) => this._emit(e),
      random: this._o.random
    });
    const provider = new ScopeGuard(throttling, s.scope);

    const completed = new Map<string, ISiteCoverage>();
    const findings = emptyFindings();
    if (checkpoint) {
      checkpoint.sites.forEach((c) => completed.set(normaliseSiteUrl(c.siteUrl), c));
      appendFindings(findings, checkpoint.findings);
      this._emit({
        type: 'message',
        level: 'info',
        text: 'Resuming from a checkpoint with ' + checkpoint.sites.length + ' completed sites.'
      });
    }

    let runAs: IScanRun['runAs'];
    const coverages: ISiteCoverage[] = [];
    let status: ScanRunStatus = 'completed';
    let sites: ISiteEntry[] = [];
    try {
      runAs = checkpoint && checkpoint.runAs ? checkpoint.runAs : await this._currentUser(provider);
      sites = await this._resolveSites(provider, s, limitations);
      if (checkpoint) {
        checkpoint.sites.forEach((c) => {
          if (!sites.some((e) => normaliseSiteUrl(e.url) === normaliseSiteUrl(c.siteUrl))) {
            sites.push({ url: c.siteUrl, discoveredBy: c.discoveredBy });
          }
        });
      }
      this._emit({ type: 'run-started', runId, sitesInScope: sites.length });

      for (let i = 0; i < sites.length; i++) {
        const entry = sites[i];
        const done = completed.get(normaliseSiteUrl(entry.url));
        if (done) {
          coverages.push(done);
          continue;
        }
        if (!signal.aborted) await this._waitIfPaused();
        if (signal.aborted) {
          coverages.push(this._cancelledCoverage(entry, COVERAGE_REASONS.cancelledBefore));
          continue;
        }
        this._emit({ type: 'site-started', siteUrl: entry.url, index: i + 1, total: sites.length });
        logger.info('Scanning site ' + (i + 1) + ' of ' + sites.length + ': ' + entry.url);
        const outcome = await this._scanSite(provider, throttling, entry, s);
        coverages.push(outcome.coverage);
        if (outcome.coverage.status !== 'cancelled') {
          appendFindings(findings, outcome.findings);
          completed.set(normaliseSiteUrl(entry.url), outcome.coverage);
          this._saveCheckpoint({
            version: 1,
            settingsKey: key,
            runId,
            startedAt,
            resumeCount,
            engineVersion: this._o.engineVersion,
            runAs,
            sites: mapValues(completed),
            findings
          });
        }
        this._emit({ type: 'site-finished', siteUrl: entry.url, status: outcome.coverage.status });
      }
      status = signal.aborted ? 'cancelled' : 'completed';
    } catch (e) {
      if (isCancellation(e) || signal.aborted) {
        status = 'cancelled';
        sites.slice(coverages.length).forEach((entry) => {
          const done = completed.get(normaliseSiteUrl(entry.url));
          coverages.push(done || this._cancelledCoverage(entry, COVERAGE_REASONS.cancelledBefore));
        });
      } else {
        status = 'failed';
        logger.error('The scan stopped unexpectedly: ' + (e instanceof Error ? e.message : String(e)));
        // A5: sites the failed run never reached stay visible in coverage, with a reason.
        sites.slice(coverages.length).forEach((entry) => {
          const c = this._cancelledCoverage(entry, {
            ruleId: 'COV-RUN-FAILED',
            text: 'Not scanned: the scan stopped unexpectedly before reaching this site.'
          });
          c.status = 'error';
          coverages.push(c);
        });
        limitations.push({
          id: 'LIM-RUN-FAILED',
          text: 'The scan stopped unexpectedly before it finished, so some sites were not scanned. Run it again to complete the assessment.'
        });
        this._emit({
          type: 'message',
          level: 'error',
          text: 'The scan stopped unexpectedly. Results so far are kept.'
        });
      }
    }

    if (status === 'completed') this._checkpoints.clear(key);

    const run: IScanRun = {
      runId,
      contractsVersion: CONTRACTS_VERSION,
      engineVersion: this._o.engineVersion,
      startedAt,
      finishedAt: this._iso(),
      status,
      runAs,
      settings: s,
      sites: coverages,
      totals: computeTotals(coverages),
      limitations,
      resumeCount
    };
    this._emit({ type: 'run-finished', status });
    return {
      run,
      classicPages: findings.classicPages,
      publishingSites: findings.publishingSites,
      scriptCustomisations: findings.scriptCustomisations,
      htmlPages: findings.htmlPages
    };
  }

  // ---- sites -----------------------------------------------------------------------------

  private async _currentUser(provider: ISharePointProvider): Promise<IScanRun['runAs']> {
    try {
      const u = await provider.getCurrentUser();
      return { displayName: u.displayName, login: u.login };
    } catch (e) {
      if (isCancellation(e)) throw e;
      return undefined;
    }
  }

  /** Configured sites, plus (tenant mode only) site collections found through search. */
  private async _resolveSites(
    provider: ISharePointProvider,
    s: IScanSettings,
    limitations: ICoverageLimitation[]
  ): Promise<ISiteEntry[]> {
    const list: ISiteEntry[] = [];
    const index: Record<string, ISiteEntry> = {};
    s.scope.siteUrls.forEach((u) => {
      const k = normaliseSiteUrl(u);
      if (!index[k]) {
        index[k] = { url: u, discoveredBy: 'configured' };
        list.push(index[k]);
      }
    });
    if (s.scope.mode !== 'tenant') return list;

    const maxSites = Math.max(1, Math.floor(s.scope.maxSites || SETTINGS_LIMITS.defaultMaxSites));
    let continuation: string | undefined;
    let capped = false;
    try {
      do {
        throwIfCancelled(this._cancel.signal);
        const page = await provider.searchSites(
          { includeSubwebs: false },
          { pageSize: SEARCH_PAGE_SIZE, continuation }
        );
        page.items.forEach((hit) => {
          if (hit.isSubweb) return;
          const url = hit.siteUrl || hit.url;
          const k = normaliseSiteUrl(url);
          const known = index[k];
          if (known) {
            if (known.discoveredBy === 'configured') known.discoveredBy = 'configured+search';
            return;
          }
          if (list.length >= maxSites) {
            capped = true;
            return;
          }
          index[k] = { url, discoveredBy: 'search' };
          list.push(index[k]);
        });
        continuation = page.continuation;
        if (continuation && list.length >= maxSites) capped = true;
      } while (continuation && !capped);
    } catch (e) {
      if (isCancellation(e)) throw e;
      limitations.push(searchFailedLimitation());
      this._emit({
        type: 'message',
        level: 'warning',
        text: 'Site discovery through search did not complete: ' + reasonForError(e).text
      });
    }
    if (capped) limitations.push(maxSitesLimitation(maxSites));
    return list;
  }

  private _cancelledCoverage(entry: ISiteEntry, reason: IReason): ISiteCoverage {
    return {
      siteUrl: entry.url,
      status: 'cancelled',
      discoveredBy: entry.discoveredBy,
      webs: [],
      pagesInspected: 0,
      findingsCount: 0,
      throttledRequests: 0,
      reasons: [{ ruleId: reason.ruleId, text: reason.text }]
    };
  }

  /** Scan one site collection; never throws (cancellation becomes a 'cancelled' coverage). */
  private async _scanSite(
    provider: ISharePointProvider,
    throttling: ThrottlingProvider,
    entry: ISiteEntry,
    s: IScanSettings
  ): Promise<{ coverage: ISiteCoverage; findings: IRunFindings }> {
    const coverage: ISiteCoverage = {
      siteUrl: entry.url,
      status: 'scanned',
      discoveredBy: entry.discoveredBy,
      startedAt: this._iso(),
      webs: [],
      pagesInspected: 0,
      findingsCount: 0,
      throttledRequests: 0,
      reasons: []
    };
    const throttledBefore = throttling.throttledCountFor(entry.url);
    let findings = emptyFindings();
    try {
      const site = await provider.getSite(entry.url);
      const root = await provider.getWeb(entry.url);
      coverage.title = root.title;
      coverage.webTemplate = root.webTemplate || site.rootWebTemplate;
      const webs = await this._resolveWebs(provider, root.url || entry.url, s.scope.includeSubwebs);
      const scanned = await this._runScanners(provider, entry.url, webs, s);
      findings = scanned.findings;
      coverage.status = scanned.status;
      coverage.webs = scanned.webs;
      coverage.pagesInspected = scanned.pagesInspected;
      coverage.findingsCount = countFindings(findings);
      coverage.customScript = scanned.customScript;
      scanned.reasons.forEach((r) => coverage.reasons.push(r));
    } catch (e) {
      if (isCancellation(e) || this._cancel.signal.aborted) {
        coverage.status = 'cancelled';
        coverage.webs = [];
        coverage.pagesInspected = 0;
        coverage.findingsCount = 0;
        coverage.reasons = [
          { ruleId: COVERAGE_REASONS.cancelledDuring.ruleId, text: COVERAGE_REASONS.cancelledDuring.text }
        ];
        findings = emptyFindings();
      } else {
        const failure = siteFailure(e);
        coverage.status = failure.status;
        coverage.reasons.push({ ruleId: failure.reason.ruleId, text: failure.reason.text });
      }
    }
    coverage.throttledRequests = throttling.throttledCountFor(entry.url) - throttledBefore;
    coverage.finishedAt = this._iso();
    return { coverage, findings };
  }

  /** Root web first, then (when enabled) every readable subweb, breadth first. */
  private async _resolveWebs(
    provider: ISharePointProvider,
    rootUrl: AbsoluteUrl,
    includeSubwebs: boolean
  ): Promise<IResolvedWebs> {
    const urls: AbsoluteUrl[] = [rootUrl];
    const failures: IWebCoverage[] = [];
    if (!includeSubwebs) return { urls, failures };
    const seen: Record<string, boolean> = {};
    seen[normaliseSiteUrl(rootUrl)] = true;
    for (let i = 0; i < urls.length; i++) {
      throwIfCancelled(this._cancel.signal);
      let children: { url: string; webTemplate?: string }[];
      try {
        children = await provider.getSubwebs(urls[i]);
      } catch (e) {
        if (isCancellation(e)) throw e;
        failures.push({
          webUrl: urls[i],
          status: 'partial',
          listsInspected: 0,
          pagesInspected: 0,
          reasons: [reasonForError(e, 'The subsites of this web could not be listed')]
        });
        continue;
      }
      for (let c = 0; c < children.length; c++) {
        const k = normaliseSiteUrl(children[c].url);
        if (seen[k]) continue;
        if (urls.length >= MAX_WEBS_PER_SITE) {
          failures.push({
            webUrl: urls[i],
            status: 'partial',
            listsInspected: 0,
            pagesInspected: 0,
            reasons: [{ ruleId: COVERAGE_REASONS.webLimit.ruleId, text: COVERAGE_REASONS.webLimit.text }]
          });
          return { urls, failures };
        }
        seen[k] = true;
        urls.push(children[c].url);
      }
    }
    return { urls, failures };
  }

  private async _runScanners(
    provider: ISharePointProvider,
    siteUrl: AbsoluteUrl,
    webs: IResolvedWebs,
    s: IScanSettings
  ): Promise<{
    status: ISiteCoverage['status'];
    webs: IWebCoverage[];
    findings: IRunFindings;
    pagesInspected: number;
    reasons: IReason[];
    customScript?: ISiteCoverage['customScript'];
  }> {
    const enabled = this._o.scanners.filter((sc) => s.modules[sc.id] === true);
    if (enabled.length === 0) {
      return {
        status: 'skipped',
        webs: [],
        findings: emptyFindings(),
        pagesInspected: 0,
        reasons: [{ ruleId: COVERAGE_REASONS.noModules.ruleId, text: COVERAGE_REASONS.noModules.text }]
      };
    }
    const results: ISiteScanResult[] = [];
    const failures: IReason[] = [];
    const ctx: ISiteScanContext = {
      siteUrl,
      provider,
      settings: s,
      parser: this._o.parser,
      signal: this._cancel.signal,
      logger: this._o.logger,
      webUrls: webs.urls.slice()
    };
    for (let i = 0; i < enabled.length; i++) {
      await this._waitIfPaused();
      throwIfCancelled(this._cancel.signal);
      try {
        results.push(await enabled[i].scanSite(ctx));
      } catch (e) {
        if (isCancellation(e) || this._cancel.signal.aborted) throw new CancelledError();
        failures.push(reasonForError(e, 'The ' + enabled[i].id + ' scan could not finish on this site'));
      }
    }
    const combined = combineSiteResults(results);
    const reported: Record<string, boolean> = {};
    combined.webCoverage.forEach((w) => (reported[normaliseSiteUrl(w.webUrl)] = true));
    const missing: IWebCoverage[] = webs.urls
      .filter((u) => !reported[normaliseSiteUrl(u)])
      .map((u) => ({
        webUrl: u,
        status: results.length === 0 ? 'error' : 'skipped',
        listsInspected: 0,
        pagesInspected: 0,
        reasons: [
          { ruleId: COVERAGE_REASONS.noScannerReport.ruleId, text: COVERAGE_REASONS.noScannerReport.text }
        ]
      }));
    const allWebs = combineWebCoverage(combined.webCoverage.concat(missing).concat(webs.failures));
    const reasons = failures.concat(combined.warnings);
    let status: ISiteCoverage['status'] = 'scanned';
    if (failures.length === enabled.length) status = 'error';
    else if (reasons.length > 0 || allWebs.some((w) => w.status !== 'scanned')) status = 'partial';
    return {
      status,
      webs: allWebs,
      findings: combined.findings,
      pagesInspected: combined.pagesInspected,
      reasons,
      customScript: combined.customScript
    };
  }

  // ---- helpers ---------------------------------------------------------------------------

  private _saveCheckpoint(cp: ICheckpoint): void {
    if (!this._checkpoints.enabled) return;
    if (this._checkpoints.save(cp)) {
      this._emit({ type: 'checkpoint-saved', completedSites: cp.sites.length });
    }
  }

  private _waitIfPaused(): Promise<void> {
    if (!this._paused || this._cancel.signal.aborted) return Promise.resolve();
    return new Promise<void>((resolve) => this._pauseWaiters.push(resolve));
  }

  private _releasePauseWaiters(): void {
    this._pauseWaiters.splice(0).forEach((w) => w());
  }

  private _emit(e: ScanProgressEvent): void {
    this._listeners.slice().forEach((l) => {
      try {
        l(e);
      } catch {
        // a listener failure must not affect the scan
      }
    });
  }

  private _iso(): string {
    return new Date(this._o.clock.now()).toISOString();
  }

  private _newRunId(): string {
    const rnd = this._o.random || Math.random;
    return 'run-' + this._o.clock.now().toString(36) + '-' + Math.floor(rnd() * 0x7fffffff).toString(36);
  }
}
