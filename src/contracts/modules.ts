/**
 * Module contracts: the seams between workstreams. Each workstream implements
 * its exports with exactly these signatures so Phase 2 can wire them without edits.
 *
 *   WS-A  src/engine/providers, src/engine/runner
 *   WS-B  src/engine/scan/classic  -> createClassicScanner(): ISiteScanner
 *         src/engine/classify       -> classifyFindings: ClassifyFindings
 *   WS-C  src/engine/scan/html     -> createHtmlScanner(): ISiteScanner, analyseHtmlDocument: AnalyseHtmlDocument
 *   WS-D  src/engine/convert       -> buildConversionPlan: BuildConversionPlan
 *         src/engine/costing       -> priceWorkItems: PriceWorkItems
 *         src/engine/report        -> writeJsonReport, writeCsvReports, writeHtmlReport
 *   WS-E  src/webparts, src/ui     -> consumes IAssessmentService
 */
import type { AbsoluteUrl, IReason, RiskRating } from './common';
import type { IAssessmentResult, ICostSummary } from './assessment';
import type { IConversionPlan } from './conversionPlan';
import type {
  IClassicPageFinding,
  IExternalDependency,
  ICodePattern,
  IHtmlPageFinding,
  IPublishingSiteFinding,
  IScriptCustomisationFinding,
  IWorkItem
} from './findings';
import type { IRateCard } from './rateCard';
import type { IScanSettings, IWebCoverage, ScanProgressEvent, IScanRun } from './scanRun';
import type { ICustomScriptState, ISharePointProvider } from './provider';
import type { ICancellationSignal, IHtmlParser, ILogger } from './services';

/** Context handed to a site scanner for one site collection. */
export interface ISiteScanContext {
  siteUrl: AbsoluteUrl;
  /** Already wrapped by the runner: throttled, scope-enforced, cancellable. */
  provider: ISharePointProvider;
  settings: IScanSettings;
  parser: IHtmlParser;
  signal: ICancellationSignal;
  logger: ILogger;
  /** Web URLs in this site collection that the runner has resolved (root first). */
  webUrls: AbsoluteUrl[];
}

export interface ISiteScanResult {
  classicPages: IClassicPageFinding[];
  publishingSites: IPublishingSiteFinding[];
  scriptCustomisations: IScriptCustomisationFinding[];
  htmlPages: IHtmlPageFinding[];
  /** Per-web coverage contributed by this scanner; the runner merges across scanners. */
  webCoverage: IWebCoverage[];
  pagesInspected: number;
  warnings: IReason[];
  /** Set by the classic scanner; the runner copies it into ISiteCoverage.customScript. */
  customScript?: ICustomScriptState;
}

export interface ISiteScanner {
  readonly id: 'classic' | 'html';
  scanSite(ctx: ISiteScanContext): Promise<ISiteScanResult>;
}

export interface IClassificationInput {
  classicPages: IClassicPageFinding[];
  publishingSites: IPublishingSiteFinding[];
  scriptCustomisations: IScriptCustomisationFinding[];
  htmlPages: IHtmlPageFinding[];
}

export type ClassifyFindings = (input: IClassificationInput) => IWorkItem[];

export interface IHtmlAnalysis {
  title?: string;
  dependencies: IExternalDependency[];
  patterns: ICodePattern[];
  risk: RiskRating;
  riskReasons: IReason[];
}

/** Analyse an already parsed (inert) HTML document. tenantHosts are this tenant's SharePoint hosts. */
export type AnalyseHtmlDocument = (
  doc: Document,
  rawHtml: string,
  pageUrl: AbsoluteUrl,
  options: { tenantHosts: string[]; allowListDomains?: string[] }
) => IHtmlAnalysis;

export type BuildConversionPlan = (
  page: IClassicPageFinding,
  scripts: IScriptCustomisationFinding[],
  workItem?: IWorkItem
) => IConversionPlan;

export type PriceWorkItems = (
  items: IWorkItem[],
  rateCard: IRateCard,
  context: {
    sitesInScope: number;
    /** Optional findings lookup (contracts 1.1). Without it, conservative default rates are used. */
    findings?: {
      classicPages: IClassicPageFinding[];
      scriptCustomisations: IScriptCustomisationFinding[];
      htmlPages: IHtmlPageFinding[];
    };
  }
) => { items: IWorkItem[]; summary: ICostSummary };

export type WriteJsonReport = (result: IAssessmentResult) => string;
/** Returns file name -> CSV text (worklist.csv, classic-pages.csv, scripts.csv, html-pages.csv, coverage.csv). */
export type WriteCsvReports = (result: IAssessmentResult) => Record<string, string>;
/** Returns a complete, self-contained, script-free HTML document. */
export type WriteHtmlReport = (
  result: IAssessmentResult,
  /** extrasSection (contracts 2.0): escaped HTML fragment from writeHtmlExtrasSection (WS-N). */
  options?: { title?: string; extrasSection?: string }
) => string;

/** Service the UI consumes (WS-E). Phase 2 implements it over the engine. */
export interface IAssessmentService {
  start(settings: IScanSettings): Promise<void>;
  pause(): void;
  resume(): Promise<void>;
  cancel(): void;
  /** True when a checkpoint exists that can be resumed. */
  hasCheckpoint(): boolean;
  onProgress(listener: (e: ScanProgressEvent) => void): () => void;
  getRun(): IScanRun | undefined;
  getResult(): IAssessmentResult | undefined;
}
