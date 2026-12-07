/**
 * IConvertService over the Round 2 engine (Phase 2 wiring). WRITE PATH: lives in src/ui/convert and is
 * loaded only through src/ui/lazyWrite.ts when Convert mode is on.
 *
 * Flow per wave (W5): plan (no I/O) -> dry-run diff (reads only) -> approval bound to the diff id and
 * content hashes -> run (creates pages side by side, reconciles each) -> manifest download (required)
 * -> optional rollback (recycles only unmodified objects this run created).
 */
import {
  type AbsoluteUrl,
  type ConversionProgressEvent,
  type Disposition,
  type IAssessmentResult,
  type IClassicPageFinding,
  type ICancellationSignal,
  type IClock,
  type IConversionRun,
  type IConversionWave,
  type IConvertModeGrant,
  type IConvertService,
  type IConvertSettings,
  type IDownload,
  type IDryRunDiff,
  type IHtmlParser,
  type IHtmlStarterFile,
  type IRedirectMap,
  type IRollbackManifest,
  type IRollbackPreviewItem,
  type IRollbackResultItem,
  type ISharePointProvider,
  type ISpfxScaffoldBundle,
  type IUploadApproval,
  type IWaveItem,
  type IWritableSharePointProvider,
  type ICreatedObject,
  CONTRACTS_VERSION,
  WriteRefusedError,
  stableHash
} from '../../contracts';
import {
  buildDryRunDiff,
  buildRedirectMap,
  buildRollbackManifest,
  buildWaveItem,
  collectAuthoredFields,
  createConversionExecutor,
  createRollbackExecutor,
  createdForReviewOf,
  generateHtmlStarter,
  generateSpfxScaffold,
  bundleToText,
  reconcilePage,
  routeFor,
  sitePagesFolder,
  summariseWave,
  uploadHtmlStarter,
  validateConvertModeGrant,
  writeInboundLinksCsv,
  writeReconciliationReport,
  writeRedirectMapCsv,
  writeRedirectMapJson
} from '../../engine/write';
import { isWithinSite, normaliseSiteUrl } from '../../engine/shared';

export interface IConvertServiceDeps {
  grant: IConvertModeGrant;
  settings: IConvertSettings;
  tenantHosts: string[];
  getAssessment: () => IAssessmentResult | undefined;
  /** READ provider, used only to read the authored text of pages in a wave. */
  readProvider: ISharePointProvider;
  writeProvider: IWritableSharePointProvider;
  parser: IHtmlParser;
  clock: IClock;
  now?: () => string;
}

/** Script routes (WS-J), offered in the Convert tab. Not part of the frozen IConvertService. */
export interface IScriptRoutesService {
  listScriptRoutes(): { workItemId: string; title: string; pageUrl?: string; route: 'html-starter' | 'spfx-scaffold'; scriptFindingId: string }[];
  generateStarter(scriptFindingId: string): IHtmlStarterFile;
  generateScaffold(scriptFindingId: string): { bundle: ISpfxScaffoldBundle; text: string };
  uploadStarter(file: IHtmlStarterFile, webUrl: AbsoluteUrl, approval: IUploadApproval): Promise<ICreatedObject>;
}

/**
 * Earlier runs of this browser session (not part of the frozen IConvertService). Planning again
 * starts a new run; the earlier ones stay here so their rollback preview, rollback and manifest
 * download remain available, and so a repeated wave still knows what they created (W7).
 */
export interface IConvertHistoryService {
  /** Runs planned before the current one in this session, oldest first. */
  getEarlierRuns(): IConversionRun[];
}

class Signal implements ICancellationSignal {
  public aborted = false;
  private _listeners: Array<() => void> = [];
  public addEventListener(_type: 'abort', listener: () => void): void {
    this._listeners.push(listener);
  }
  public abort(): void {
    if (this.aborted) return;
    this.aborted = true;
    this._listeners.forEach((l) => l());
  }
}

const FINISHED: ReadonlyArray<IConversionWave['status']> = ['completed', 'cancelled', 'failed'];

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n';
}

function reason(ruleId: string, text: string): { ruleId: string; text: string } {
  return { ruleId, text };
}

export class ConvertService implements IConvertService, IScriptRoutesService, IConvertHistoryService {
  private readonly _d: IConvertServiceDeps;
  private readonly _now: () => string;
  private readonly _listeners: Array<(e: ConversionProgressEvent) => void> = [];
  private readonly _items = new Map<string, IWaveItem[]>();
  private readonly _executor = createConversionExecutor();
  private readonly _rollback = createRollbackExecutor();
  private readonly _uploads: ICreatedObject[] = [];
  private _run: IConversionRun | undefined;
  /** Earlier runs of this session that finished at least one wave, oldest first. */
  private readonly _history: IConversionRun[] = [];
  private _signal = new Signal();

  public constructor(deps: IConvertServiceDeps) {
    validateConvertModeGrant(deps.grant, deps.settings.targetAllowList);
    if (!deps.settings.enabled) throw new WriteRefusedError('convert-mode-off', 'Convert mode is off.');
    this._d = deps;
    this._now = deps.now || ((): string => new Date().toISOString());
  }

  public getSettings(): IConvertSettings {
    return { ...this._d.settings, targetAllowList: this._d.settings.targetAllowList.slice() };
  }

  public getRun(): IConversionRun | undefined {
    return this._run;
  }

  public getEarlierRuns(): IConversionRun[] {
    return this._history.slice();
  }

  public onProgress(listener: (e: ConversionProgressEvent) => void): () => void {
    this._listeners.push(listener);
    return () => {
      const i = this._listeners.indexOf(listener);
      if (i >= 0) this._listeners.splice(i, 1);
    };
  }

  /** Plans waves (no I/O): convertible classic pages inside the allow-list, grouped by site, chunked by wave size. */
  public planWaves(input: { siteUrls?: AbsoluteUrl[]; dispositions: Disposition[]; waveSize: number }): IConversionRun {
    const result = this._assessment();
    const size = Math.max(1, Math.min(50, Math.floor(input.waveSize) || this._d.settings.waveSize));
    const sites = (input.siteUrls && input.siteUrls.length ? input.siteUrls : this._d.settings.targetAllowList).map(normaliseSiteUrl);
    const allowed = (dispo: Disposition): boolean =>
      input.dispositions.indexOf(dispo) >= 0 && (dispo === 'AutoConvert' || dispo === 'AssistedConvert');
    const pages = new Map(result.classicPages.map((p) => [p.id, p]));
    const bySite = new Map<string, { ids: string[]; dispositions: Set<Disposition> }>();
    result.workItems
      .filter((w) => w.subject === 'classic-page' && allowed(w.disposition))
      .forEach((w) => {
        w.findingIds.forEach((id) => {
          const page = pages.get(id);
          if (!page || !page.location.pageUrl) return;
          if (!sites.some((s) => isWithinSite(page.location.siteUrl, s))) return;
          if (!this._d.writeProvider.isAllowedTarget(page.location.webUrl)) return;
          const key = normaliseSiteUrl(page.location.siteUrl);
          const entry = bySite.get(key) || { ids: [], dispositions: new Set<Disposition>() };
          if (entry.ids.indexOf(id) < 0) entry.ids.push(id);
          entry.dispositions.add(w.disposition);
          bySite.set(key, entry);
        });
      });
    const createdAt = this._now();
    // Keep the run being replaced when any of its waves finished: its manifest still matters.
    if (this._run && this._run.waves.some((w) => FINISHED.indexOf(w.status) >= 0)) this._history.push(this._run);
    const runId =
      'cv-' + stableHash(createdAt + '|' + result.run.runId + (this._history.length ? '|' + this._history.length : ''));
    const waves: IConversionWave[] = [];
    bySite.forEach((entry, siteUrl) => {
      for (let i = 0; i < entry.ids.length; i += size) {
        const index = waves.length + 1;
        waves.push({
          waveId: runId + '-w' + index,
          runId,
          index,
          siteUrl,
          dispositions: Array.from(entry.dispositions),
          pageFindingIds: entry.ids.slice(i, i + size),
          maxPages: size,
          status: 'planned',
          operations: [],
          results: []
        });
      }
    });
    this._items.clear();
    this._run = {
      schema: 'classic-to-html-pages/conversion-run',
      contractsVersion: CONTRACTS_VERSION,
      runId,
      createdAt,
      assessmentRunId: result.run.runId,
      settings: this.getSettings(),
      waves,
      status: waves.length ? 'planning' : 'completed',
      label: 'keep in-tenant'
    };
    return this._run;
  }

  /** Dry run: builds the page content for every page in the wave and checks each target (reads only). */
  public async buildDiff(waveId: string): Promise<IDryRunDiff> {
    const wave = this._wave(waveId);
    if (wave.status === 'running') throw new Error('This wave is running.');
    const items = await this._buildItems(wave);
    this._items.set(waveId, items);
    const diff = await buildDryRunDiff(
      { runId: wave.runId, waveId, items, previousManifest: this._previousManifest(), now: this._now },
      this._d.writeProvider
    );
    this._replace({ ...wave, diff, approval: undefined, status: wave.status === 'completed' ? 'completed' : 'diff-ready' });
    return diff;
  }

  public approveWave(waveId: string, diffId: string): void {
    const wave = this._wave(waveId);
    if (!wave.diff || wave.diff.id !== diffId) {
      throw new WriteRefusedError('not-approved', 'Refused: approve the latest dry run for this wave.');
    }
    this._replace({ ...wave, approval: { approvedAt: this._now(), diffId }, status: 'approved' });
  }

  public async runWave(waveId: string): Promise<IConversionWave> {
    const wave = this._wave(waveId);
    const items = this._items.get(waveId);
    if (!items || !wave.diff || !wave.approval) {
      throw new WriteRefusedError('not-approved', 'Refused: prepare and approve a dry run before running the wave.');
    }
    this._signal = new Signal();
    if (this._run) this._run = { ...this._run, status: 'in-progress' };
    const provider = this._d.writeProvider;
    const tenantHosts = this._d.tenantHosts;
    const done = await this._executor.runWave(wave, items, {
      provider,
      signal: this._signal,
      clock: this._d.clock,
      previousManifest: this._previousManifest(),
      publish: this._d.settings.publishPages,
      reconcile: (item, snapshot) => reconcilePage({ item, snapshot, provider, tenantHosts }),
      onProgress: (e) => this._emit(e)
    });
    const finished: IConversionWave = { ...done, summary: summariseWave(done) };
    this._replace(finished);
    if (this._run) {
      const open = this._run.waves.some((w) => w.status !== 'completed' && w.status !== 'cancelled');
      this._run = { ...this._run, status: open ? 'in-progress' : this._signal.aborted ? 'cancelled' : 'completed' };
    }
    return finished;
  }

  public pause(): void {
    this._executor.pause();
  }

  public resume(): void {
    this._executor.resume();
  }

  public cancel(): void {
    this._signal.abort();
    this._executor.cancel();
  }

  /** Manifest for one wave (of this run or an earlier run of this session), or the current run. */
  public getManifest(waveId?: string): IRollbackManifest {
    const manifest = buildRollbackManifest(this._runFor(waveId), waveId, this._now());
    if (!waveId && this._uploads.length) {
      return {
        ...manifest,
        entries: manifest.entries.concat(this._uploads.map((u) => ({ ...u, runId: manifest.runId })))
      };
    }
    return manifest;
  }

  public getRedirectMap(): IRedirectMap {
    return buildRedirectMap(this._runOrEmpty(), this._assessment().classicPages, this._now());
  }

  public getDownloads(waveId?: string): IDownload[] {
    const run = this._runFor(waveId);
    const suffix = waveId ? '-wave-' + (run.waves.filter((w) => w.waveId === waveId)[0] || { index: 0 }).index : '';
    const map = buildRedirectMap(run, this._assessment().classicPages, this._now());
    const out: IDownload[] = [
      { fileName: 'rollback-manifest' + suffix + '.json', mimeType: 'application/json', content: json(this.getManifest(waveId)) },
      { fileName: 'redirect-map.csv', mimeType: 'text/csv', content: writeRedirectMapCsv(map) },
      { fileName: 'redirect-map.json', mimeType: 'application/json', content: writeRedirectMapJson(map) },
      { fileName: 'inbound-links-to-update.csv', mimeType: 'text/csv', content: writeInboundLinksCsv(map) },
      { fileName: 'conversion-run.json', mimeType: 'application/json', content: json(run) }
    ];
    if (waveId) {
      out.push({
        fileName: 'reconciliation-report' + suffix + '.html',
        mimeType: 'text/html',
        content: writeReconciliationReport(run, waveId)
      });
    }
    return out;
  }

  public previewRollback(waveId?: string): Promise<IRollbackPreviewItem[]> {
    return this._rollback.preview(this.getManifest(waveId), this._d.writeProvider);
  }

  public rollback(waveId?: string, onlyUrls?: AbsoluteUrl[]): Promise<IRollbackResultItem[]> {
    return this._rollback.execute(this.getManifest(waveId), this._d.writeProvider, {
      signal: new Signal(),
      onlyUrls
    });
  }

  // ---- Script routes (WS-J) ----------------------------------------------------------------------

  public listScriptRoutes(): ReturnType<IScriptRoutesService['listScriptRoutes']> {
    const r = this._d.getAssessment();
    if (!r) return [];
    const scripts = new Set(r.scriptCustomisations.map((s) => s.id));
    const out: ReturnType<IScriptRoutesService['listScriptRoutes']> = [];
    r.workItems.forEach((w) => {
      const route = routeFor(w);
      if (route === 'none') return;
      w.findingIds
        .filter((id) => scripts.has(id))
        .forEach((id) => out.push({ workItemId: w.id, title: w.title, pageUrl: w.pageUrl, route, scriptFindingId: id }));
    });
    return out;
  }

  public generateStarter(scriptFindingId: string): IHtmlStarterFile {
    const { script, page } = this._script(scriptFindingId);
    return generateHtmlStarter({ script, page, generatedAt: this._now() });
  }

  public generateScaffold(scriptFindingId: string): { bundle: ISpfxScaffoldBundle; text: string } {
    const { script, page } = this._script(scriptFindingId);
    const bundle = generateSpfxScaffold({ script, page, generatedAt: this._now() });
    return { bundle, text: bundleToText(bundle) };
  }

  public async uploadStarter(file: IHtmlStarterFile, webUrl: AbsoluteUrl, approval: IUploadApproval): Promise<ICreatedObject> {
    let created: ICreatedObject;
    try {
      created = await uploadHtmlStarter({
        file,
        approval,
        runId: this._runOrEmpty().runId,
        webUrl,
        sitePagesFolder: sitePagesFolder(webUrl),
        provider: this._d.writeProvider
      });
    } catch (e) {
      // A page item created before the failure stays in Site Pages: list it for a person to review.
      const forReview = createdForReviewOf(e);
      if (forReview) this._uploads.push(forReview);
      throw e;
    }
    this._uploads.push(created);
    return created;
  }

  // ---- internals --------------------------------------------------------------------------------

  private _assessment(): IAssessmentResult {
    const r = this._d.getAssessment();
    if (!r) throw new Error('Run an assessment first: waves are planned from its results.');
    return r;
  }

  private _runOrEmpty(): IConversionRun {
    if (this._run) return this._run;
    return {
      schema: 'classic-to-html-pages/conversion-run',
      contractsVersion: CONTRACTS_VERSION,
      runId: 'cv-none',
      createdAt: this._now(),
      assessmentRunId: '',
      settings: this.getSettings(),
      waves: [],
      status: 'planning',
      label: 'keep in-tenant'
    };
  }

  /** The run that holds waveId: the current run, else an earlier run of this session. */
  private _runFor(waveId: string | undefined): IConversionRun {
    const current = this._runOrEmpty();
    if (!waveId || current.waves.some((w) => w.waveId === waveId)) return current;
    for (let i = this._history.length - 1; i >= 0; i--) {
      if (this._history[i].waves.some((w) => w.waveId === waveId)) return this._history[i];
    }
    return current;
  }

  private _wave(waveId: string): IConversionWave {
    const w = this._run ? this._run.waves.filter((x) => x.waveId === waveId)[0] : undefined;
    if (!w) throw new Error('Unknown wave.');
    return w;
  }

  private _replace(wave: IConversionWave): void {
    if (!this._run) return;
    this._run = { ...this._run, waves: this._run.waves.map((w) => (w.waveId === wave.waveId ? wave : w)) };
  }

  private _emit(e: ConversionProgressEvent): void {
    this._listeners.slice().forEach((l) => {
      try {
        l(e);
      } catch {
        // A listener error must never stop a wave.
      }
    });
  }

  /**
   * Manifest of everything this session created so far: earlier runs and the current run
   * (W7: a repeated wave creates nothing, also after planning again).
   */
  private _previousManifest(): IRollbackManifest | undefined {
    if (!this._run) return undefined;
    const now = this._now();
    const manifest = buildRollbackManifest(this._run, undefined, now);
    const earlier = this._history.reduce<IRollbackManifest['entries']>(
      (all, run) => all.concat(buildRollbackManifest(run, undefined, now).entries),
      []
    );
    return earlier.length ? { ...manifest, entries: earlier.concat(manifest.entries) } : manifest;
  }

  private _script(id: string): { script: IAssessmentResult['scriptCustomisations'][number]; page?: IClassicPageFinding } {
    const r = this._assessment();
    const script = r.scriptCustomisations.filter((s) => s.id === id)[0];
    if (!script) throw new Error('Unknown script finding.');
    const page = script.pageFindingId ? r.classicPages.filter((p) => p.id === script.pageFindingId)[0] : undefined;
    return { script, page };
  }

  private async _buildItems(wave: IConversionWave): Promise<IWaveItem[]> {
    const r = this._assessment();
    const authored = await this._readAuthored(wave, r);
    const items: IWaveItem[] = [];
    wave.pageFindingIds.forEach((id) => {
      const page = r.classicPages.filter((p) => p.id === id)[0];
      const plan = r.conversionPlans.filter((p) => p.pageFindingId === id)[0];
      if (!page || !plan) return;
      const scripts = r.scriptCustomisations.filter((s) => s.pageFindingId === id);
      const webPartContent: Record<string, string> = {};
      page.webParts.forEach((wp) => {
        const content = wp.properties ? wp.properties.Content : undefined;
        if (wp.id && /ContentEditor/i.test(wp.typeName) && typeof content === 'string') webPartContent[wp.id] = content;
      });
      const item = buildWaveItem(page, plan, scripts, {
        runId: wave.runId,
        parser: this._d.parser,
        authoredHtml: authored.get(id),
        extras: { tenantHosts: this._d.tenantHosts, webPartContent }
      });
      if (authored.has(id + ':error')) {
        item.conversionNotes.push(reason('CV-AUTHORED-UNREAD', authored.get(id + ':error') as string));
      }
      items.push(item);
    });
    return items;
  }

  /** Reads WikiField / PublishingPageContent / Body for the wave's pages with the READ provider (GET only). */
  private async _readAuthored(wave: IConversionWave, r: IAssessmentResult): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const byList = new Map<string, { webUrl: string; listId: string; fields: Set<string>; pages: IClassicPageFinding[] }>();
    wave.pageFindingIds.forEach((id) => {
      const page = r.classicPages.filter((p) => p.id === id)[0];
      if (!page || !page.location.listId || page.location.itemId === undefined) return;
      const fields = collectAuthoredFields(page);
      if (!fields.length) return;
      const key = page.location.webUrl + '|' + page.location.listId;
      const entry = byList.get(key) || { webUrl: page.location.webUrl, listId: page.location.listId, fields: new Set<string>(), pages: [] };
      fields.forEach((f) => entry.fields.add(f));
      entry.pages.push(page);
      byList.set(key, entry);
    });
    for (const entry of Array.from(byList.values())) {
      const wanted = new Map(entry.pages.map((p) => [p.location.itemId as number, p]));
      try {
        let continuation: string | undefined;
        let guard = 0;
        do {
          const page = await this._d.readProvider.getListItems(
            entry.webUrl,
            entry.listId,
            { fields: Array.from(entry.fields) },
            { pageSize: 500, continuation }
          );
          page.items.forEach((item) => {
            const p = wanted.get(item.id);
            if (!p) return;
            const field = collectAuthoredFields(p)[0];
            const v = item.fields[field];
            if (typeof v === 'string') out.set(p.id, v);
            wanted.delete(item.id);
          });
          continuation = page.continuation;
        } while (continuation && wanted.size > 0 && ++guard < 200);
      } catch (e) {
        entry.pages.forEach((p) =>
          out.set(p.id + ':error', 'The page text could not be read (' + (e instanceof Error ? e.message : String(e)) + '); text was not converted.')
        );
      }
    }
    return out;
  }
}

export function createConvertService(deps: IConvertServiceDeps): ConvertService {
  return new ConvertService(deps);
}
