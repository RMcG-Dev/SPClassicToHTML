/**
 * Seam between the web part and the assessment engine (Phase 2 wiring).
 *
 * - 'demo': the real engine over MockProvider and the fictitious contoso demo tenant.
 *   It never contacts a tenant; the scope is always the demo sites.
 * - 'live': the real engine over LiveProvider and SPHttpClient, read-only, as the signed-in user.
 */
import type { WebPartContext } from '@microsoft/sp-webpart-base';
import type {
  IAssessmentResult,
  IAssessmentService,
  IKeyValueStore,
  IScanRun,
  IScanSettings,
  ScanProgressEvent
} from '../../contracts';
import {
  DEMO_SITE_URLS,
  EngineAssessmentService,
  LiveProvider,
  MockProvider,
  createDemoTenant,
  writeCsvReports,
  writeHtmlReport,
  writeJsonReport
} from '../../engine';
import type { DataSource } from '../../ui/settings';
import type { IReportWriters } from '../../ui/types';
import { createSpHttpAdapter } from './spHttpAdapter';

export interface IAssessmentServiceOptions {
  dataSource: DataSource;
  /** The web part context (WebPartContext); required for 'live'. */
  context?: unknown;
}

/** Browser storage for checkpoints; failures (private mode, quota) degrade to no checkpointing. */
function browserStore(prefix: string): IKeyValueStore | undefined {
  try {
    const ls = window.localStorage;
    return {
      getItem: (k) => ls.getItem(prefix + k),
      setItem: (k, v) => ls.setItem(prefix + k, v),
      removeItem: (k) => ls.removeItem(prefix + k)
    };
  } catch {
    return undefined;
  }
}

/** Demo wrapper: whatever the property pane says, the demo scans only the fictitious demo sites. */
class DemoEngineService implements IAssessmentService {
  private readonly _inner: EngineAssessmentService;
  public constructor() {
    this._inner = new EngineAssessmentService({
      provider: new MockProvider(createDemoTenant()),
      checkpointStore: browserStore('c2h-demo:')
    });
  }
  public start(settings: IScanSettings): Promise<void> {
    return this._inner.start(DemoEngineService.demoSettings(settings));
  }
  public pause(): void {
    this._inner.pause();
  }
  public resume(): Promise<void> {
    return this._inner.resume();
  }
  public cancel(): void {
    this._inner.cancel();
  }
  public hasCheckpoint(): boolean {
    return this._inner.hasCheckpoint();
  }
  public onProgress(listener: (e: ScanProgressEvent) => void): () => void {
    return this._inner.onProgress(listener);
  }
  public getRun(): IScanRun | undefined {
    return this._inner.getRun();
  }
  public getResult(): IAssessmentResult | undefined {
    return this._inner.getResult();
  }
  private static demoSettings(s: IScanSettings): IScanSettings {
    return {
      ...s,
      scope: { mode: 'sites', siteUrls: DEMO_SITE_URLS.slice(), includeSubwebs: true }
    };
  }
}

export function createAssessmentService(options: IAssessmentServiceOptions): IAssessmentService {
  if (options.dataSource === 'live') {
    const ctx = options.context as WebPartContext;
    const provider = new LiveProvider({
      http: createSpHttpAdapter(ctx.spHttpClient),
      homeSiteUrl: ctx.pageContext.web.absoluteUrl
    });
    return new EngineAssessmentService({ provider, checkpointStore: browserStore('c2h-live:') });
  }
  return new DemoEngineService();
}

const WRITERS: IReportWriters = { json: writeJsonReport, csv: writeCsvReports, html: writeHtmlReport };

/** Report writers used by the export buttons (WS-D engine writers). */
export function createReportWriters(): IReportWriters {
  return WRITERS;
}
