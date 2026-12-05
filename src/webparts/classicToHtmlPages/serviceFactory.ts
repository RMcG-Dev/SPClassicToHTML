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
import type { IHtmlCheckReport } from '../../contracts';
import { buildHtmlReportExtras, writeHtmlExtrasCsv, writeHtmlExtrasSection } from '../../engine/scan/html-extras';
import type { DataSource } from '../../ui/settings';
import type { IReportWriters } from '../../ui/types';
import { createSpHttpAdapter } from './spHttpAdapter';
import { stableHash } from '../../contracts';
import { hostOf, tenantHostsFor } from '../../engine/shared';

export interface IAssessmentServiceOptions {
  dataSource: DataSource;
  /** The web part context (WebPartContext); required for 'live'. */
  context?: unknown;
}

/**
 * Checkpoint storage (review M1/M3, A10). sessionStorage, not localStorage: checkpoints hold
 * findings with author and editor names, so they live only as long as the browser tab and are
 * never shared with other tabs, sessions or people using the same profile later. Keys are scoped
 * to the hosting site and the signed-in user (hashed). Failures degrade to no checkpointing.
 */
function browserStore(prefix: string): IKeyValueStore | undefined {
  try {
    const ls = window.sessionStorage;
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
    const home = ctx.pageContext.web.absoluteUrl;
    const login = ctx.pageContext.user ? ctx.pageContext.user.loginName : '';
    const hosts = tenantHostsFor(home);
    const provider = new LiveProvider({ http: createSpHttpAdapter(ctx.spHttpClient), homeSiteUrl: home });
    return new EngineAssessmentService({
      provider,
      checkpointStore: browserStore('c2h-live:' + stableHash(home.toLowerCase() + '|' + login) + ':'),
      acceptResumeSettings: (s) =>
        s.scope.siteUrls.length > 0 &&
        s.scope.siteUrls.every((u) => {
          const h = hostOf(u);
          return !!h && hosts.indexOf(h) >= 0 && u.indexOf('https://') === 0;
        })
    });
  }
  return new DemoEngineService();
}

/**
 * Report writers used by the export buttons (WS-D engine writers). Round 2 adds the HTML page report
 * extras (WS-N): accessibility and brand summaries for pages checked in the HTML Toolkit this session,
 * pages grouped by creator, and pages that will not render correctly in the sandbox.
 */
export function createReportWriters(getChecks: () => IHtmlCheckReport[] = () => []): IReportWriters {
  const extras = (r: IAssessmentResult): ReturnType<typeof buildHtmlReportExtras> => buildHtmlReportExtras(r.htmlPages, getChecks());
  return {
    json: writeJsonReport,
    csv: (r) => (r.htmlPages.length ? { ...writeCsvReports(r), ...writeHtmlExtrasCsv(extras(r)) } : writeCsvReports(r)),
    html: (r, o) =>
      writeHtmlReport(r, r.htmlPages.length ? { ...(o || {}), extrasSection: writeHtmlExtrasSection(extras(r)) } : o)
  };
}
