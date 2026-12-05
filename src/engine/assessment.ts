/**
 * Phase 2 integration: the assessment pipeline and the engine-backed IAssessmentService.
 * scan (runner + classic/html scanners) -> classify -> dry-run conversion plans -> costing.
 * Framework-agnostic (A2): no React or SPFx imports. Read-only (A3): the only tenant I/O is
 * through the ISharePointProvider handed in.
 */
import {
  CONTRACTS_VERSION,
  type IAssessmentResult,
  type IAssessmentService,
  type IClock,
  type IConversionPlan,
  type IHtmlParser,
  type IKeyValueStore,
  type ILogger,
  type IRateCard,
  type IScanRun,
  type IScanSettings,
  type ISharePointProvider,
  type ScanProgressEvent
} from '../contracts';
import { classifyFindings } from './classify';
import { buildConversionPlan } from './convert';
import { DEFAULT_RATE_CARD, priceWorkItems } from './costing';
import { type IRunOutput, ScanRunner, scanSettingsKey, systemClock } from './runner';
import { createClassicScanner } from './scan/classic';
import { createHtmlScanner } from './scan/html';
import { createDomHtmlParser } from './shared';

export const ENGINE_VERSION = '0.1.0';

/** Rate cards available to the property pane. Round 1 ships one placeholder (CALIBRATE) card. */
export const RATE_CARDS: Record<string, IRateCard> = { [DEFAULT_RATE_CARD.id]: DEFAULT_RATE_CARD };

export function resolveRateCard(id: string): IRateCard {
  return RATE_CARDS[id] || DEFAULT_RATE_CARD;
}

/** Turn a run's findings into the canonical assessment result (pure; no I/O). */
export function buildAssessmentResult(
  output: IRunOutput,
  rateCard: IRateCard,
  generatedAt: string
): IAssessmentResult {
  const workItems = classifyFindings({
    classicPages: output.classicPages,
    publishingSites: output.publishingSites,
    scriptCustomisations: output.scriptCustomisations,
    htmlPages: output.htmlPages
  });
  const byPage: Record<string, (typeof workItems)[number]> = {};
  workItems.forEach((w) => {
    if (w.subject === 'classic-page') w.findingIds.forEach((id) => (byPage[id] = w));
  });
  const conversionPlans: IConversionPlan[] = output.classicPages.map((page) =>
    buildConversionPlan(
      page,
      output.scriptCustomisations.filter((s) => s.pageFindingId === page.id),
      byPage[page.id]
    )
  );
  const priced = priceWorkItems(workItems, rateCard, {
    sitesInScope: output.run.totals.sitesInScope,
    findings: {
      classicPages: output.classicPages,
      scriptCustomisations: output.scriptCustomisations,
      htmlPages: output.htmlPages
    }
  });
  return {
    schema: 'classic-to-html-pages/assessment',
    contractsVersion: CONTRACTS_VERSION,
    generatedAt,
    run: output.run,
    classicPages: output.classicPages,
    publishingSites: output.publishingSites,
    scriptCustomisations: output.scriptCustomisations,
    htmlPages: output.htmlPages,
    workItems: priced.items,
    conversionPlans,
    rateCard,
    costSummary: priced.summary
  };
}

export interface IEngineServiceOptions {
  provider: ISharePointProvider;
  checkpointStore?: IKeyValueStore;
  parser?: IHtmlParser;
  clock?: IClock;
  logger?: ILogger;
  /**
   * Guard for resuming saved settings (review M1): return false to refuse settings that do not
   * belong to this page (for example a different host). Refused settings are never scanned.
   */
  acceptResumeSettings?: (settings: IScanSettings) => boolean;
}

const LAST_SETTINGS_KEY = 'c2h:last-settings';
const quietLogger: ILogger = { info: () => undefined, warn: () => undefined, error: () => undefined };

/** IAssessmentService over the real engine (used for both the demo and the live data source). */
export class EngineAssessmentService implements IAssessmentService {
  private readonly _runner: ScanRunner;
  private readonly _clock: IClock;
  private readonly _store?: IKeyValueStore;
  private readonly _accept: (settings: IScanSettings) => boolean;
  private _run?: IScanRun;
  private _result?: IAssessmentResult;
  private _pending?: Promise<void>;
  private _settings?: IScanSettings;

  public constructor(options: IEngineServiceOptions) {
    this._clock = options.clock || systemClock;
    this._store = options.checkpointStore;
    this._accept = options.acceptResumeSettings || (() => true);
    this._runner = new ScanRunner({
      provider: options.provider,
      scanners: [createClassicScanner(), createHtmlScanner()],
      parser: options.parser || createDomHtmlParser(),
      clock: this._clock,
      logger: options.logger || quietLogger,
      checkpointStore: options.checkpointStore,
      engineVersion: ENGINE_VERSION
    });
  }

  /** Start a fresh scan (any checkpoint for the same scope is discarded). Resolves when the run ends. */
  public start(settings: IScanSettings): Promise<void> {
    return this._go(settings, 'discard');
  }

  public pause(): void {
    this._runner.pause();
  }

  /** Resume a paused run, or continue a cancelled or interrupted run from its checkpoint. */
  public resume(): Promise<void> {
    if (this._runner.isPaused && this._pending) {
      this._runner.resume();
      return this._pending;
    }
    const settings = this._resumableSettings();
    if (!settings) return Promise.reject(new Error('There is no saved scan to resume for this page.'));
    return this._go(settings, 'resume');
  }

  public cancel(): void {
    this._runner.cancel();
  }

  /** True only when a checkpoint exists for the saved settings and those settings pass the resume guard. */
  public hasCheckpoint(): boolean {
    const settings = this._resumableSettings();
    return !!settings && this._runner.hasCheckpoint(scanSettingsKey(settings));
  }

  private _resumableSettings(): IScanSettings | undefined {
    const settings = this._settings || this._loadSettings();
    if (!settings || !settings.scope || !Array.isArray(settings.scope.siteUrls)) return undefined;
    return this._accept(settings) ? settings : undefined;
  }

  public onProgress(listener: (e: ScanProgressEvent) => void): () => void {
    return this._runner.onProgress(listener);
  }

  public getRun(): IScanRun | undefined {
    return this._run;
  }

  public getResult(): IAssessmentResult | undefined {
    return this._result;
  }

  private _go(settings: IScanSettings, checkpoint: 'resume' | 'discard'): Promise<void> {
    this._settings = settings;
    this._saveSettings(settings);
    this._result = undefined;
    const p = this._runner.start(settings, { checkpoint }).then((output) => {
      this._run = output.run;
      this._result = buildAssessmentResult(
        output,
        resolveRateCard(settings.rateCardId),
        new Date(this._clock.now()).toISOString()
      );
    });
    this._pending = p.then(
      () => {
        this._pending = undefined;
      },
      (e: unknown) => {
        this._pending = undefined;
        throw e;
      }
    );
    return this._pending;
  }

  private _saveSettings(s: IScanSettings): void {
    if (!this._store) return;
    try {
      this._store.setItem(LAST_SETTINGS_KEY, JSON.stringify(s));
    } catch {
      /* storage full or unavailable: resume after reload will not be offered */
    }
  }

  private _loadSettings(): IScanSettings | undefined {
    if (!this._store) return undefined;
    try {
      const raw = this._store.getItem(LAST_SETTINGS_KEY);
      return raw ? (JSON.parse(raw) as IScanSettings) : undefined;
    } catch {
      return undefined;
    }
  }
}
