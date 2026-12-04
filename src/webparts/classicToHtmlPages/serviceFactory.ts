/**
 * Seam between the web part and the assessment engine.
 *
 * PHASE 2 (main agent): replace the 'live' branch with the engine-backed service
 * (LiveProvider + runner + scanners + classify/convert/costing) built from `context`,
 * and let 'demo' use the engine over MockProvider if preferred. The UI only depends on
 * IAssessmentService, so nothing else needs to change.
 */
import type {
  IAssessmentResult,
  IAssessmentService,
  IScanRun,
  IScanSettings,
  ScanProgressEvent
} from '../../contracts';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import { DemoAssessmentService } from '../../ui/demo/DemoAssessmentService';
import type { DataSource } from '../../ui/settings';
import type { IReportWriters } from '../../ui/types';
import { placeholderWriters } from '../../ui/demo/placeholderWriters';

export interface IAssessmentServiceOptions {
  dataSource: DataSource;
  /** The web part context (WebPartContext); typed loosely so this seam stays engine-agnostic. */
  context?: unknown;
}

/** Placeholder for the live data source until Phase 2 wires the engine. It never contacts a tenant. */
class LiveNotWiredService implements IAssessmentService {
  public start(_settings: IScanSettings): Promise<void> {
    return Promise.reject(new Error(strings.LiveNotAvailable));
  }
  public pause(): void {
    /* nothing running */
  }
  public resume(): Promise<void> {
    return Promise.reject(new Error(strings.LiveNotAvailable));
  }
  public cancel(): void {
    /* nothing running */
  }
  public hasCheckpoint(): boolean {
    return false;
  }
  public onProgress(_listener: (e: ScanProgressEvent) => void): () => void {
    return () => undefined;
  }
  public getRun(): IScanRun | undefined {
    return undefined;
  }
  public getResult(): IAssessmentResult | undefined {
    return undefined;
  }
}

export function createAssessmentService(options: IAssessmentServiceOptions): IAssessmentService {
  if (options.dataSource === 'live') {
    // PHASE 2: return the engine-backed service here.
    return new LiveNotWiredService();
  }
  return new DemoAssessmentService();
}

/**
 * Report writers used by the export buttons.
 * PHASE 2 (main agent): return { json: writeJsonReport, csv: writeCsvReports, html: writeHtmlReport }
 * from src/engine/report (WS-D). Return a stable object (module constant) to avoid needless re-renders.
 */
export function createReportWriters(): IReportWriters {
  return placeholderWriters;
}
