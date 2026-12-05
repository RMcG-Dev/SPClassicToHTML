/**
 * Contracts 2.0 module seams (Round 2). Each Phase 1 workstream implements its exports with
 * exactly these signatures so Phase 2 can wire them without edits.
 *
 *   WS-G  src/engine/write/provider, guard -> LiveWriteProvider, MockWriteProvider, buildDryRunDiff: BuildDryRunDiff,
 *                                             validateConvertModeGrant: ValidateConvertModeGrant
 *   WS-H  src/engine/write/convert           -> buildPageContent: BuildPageContent, createConversionExecutor(): IConversionExecutor
 *         src/engine/write/rollback          -> createRollbackExecutor(): IRollbackExecutor
 *   WS-I  src/engine/write/reconcile         -> reconcilePage: ReconcilePage, summariseWave: SummariseWave,
 *                                             buildRedirectMap: BuildRedirectMap, writeRedirectMapCsv, writeReconciliationReport
 *   WS-J  src/engine/write/routes            -> generateHtmlStarter: GenerateHtmlStarter, generateSpfxScaffold: GenerateSpfxScaffold,
 *                                             uploadHtmlStarter: UploadHtmlStarter
 *   WS-M  src/engine/toolkit/theme, templates -> readThemeTokens: ReadThemeTokens, HTML_TEMPLATES, generateHtmlTemplate: GenerateHtmlTemplate
 *   WS-N  src/engine/toolkit/checks          -> sanitiseForAudit: SanitiseForAudit, checkHtml: CheckHtml
 *         src/engine/scan/html-extras        -> buildHtmlReportExtras: BuildHtmlReportExtras
 *   WS-K  src/ui/convert, src/ui/settings-convert -> consumes IConvertService
 *   WS-O  src/ui/toolkit, src/ui/toolkit-publish   -> consumes IToolkitService, IToolkitPublishService
 *
 * Only src/engine/write/** may import IWritableSharePointProvider implementations. The read path
 * (scan, classify, report, Round 1 UI, LiveProvider) never imports any write module (F4).
 */
import type { AbsoluteUrl, Disposition, IReason, IsoDateTime } from './common';
import type { IConversionPlan } from './conversionPlan';
import type {
  ConversionProgressEvent,
  IConversionRun,
  IConversionWave,
  IConvertSettings,
  IDryRunDiff,
  IReconciliationResult,
  IRedirectMap,
  IRollbackManifest,
  IRollbackPreviewItem,
  IRollbackResultItem,
  IWaveSummary
} from './conversion';
import type { IAssessmentResult } from './assessment';
import type { IClassicPageFinding, IHtmlPageFinding, IScriptCustomisationFinding } from './findings';
import type { IHtmlPagesSettings } from './provider';
import type { ICancellationSignal, IClock, IHtmlParser } from './services';
import type {
  HtmlTemplateId,
  IAxeRunner,
  IGeneratedHtml,
  IHtmlCheckReport,
  IHtmlPageCheckSummary,
  IHtmlStarterFile,
  IHtmlTemplate,
  ISpfxScaffoldBundle,
  ITemplateParameters,
  IThemeInput,
  IThemeTokens
} from './toolkit';
import type {
  IConvertModeGrant,
  ICreatedObject,
  IModernPageContent,
  IModernPageSnapshot,
  IUploadApproval,
  IWritableSharePointProvider
} from './write';

// ---- WS-G ---------------------------------------------------------------------------------------

/** Throws WriteRefusedError('invalid-grant') unless the grant is valid for the allow-list. */
export type ValidateConvertModeGrant = (grant: IConvertModeGrant | undefined, allowList: AbsoluteUrl[]) => void;

/** One page prepared for a wave: the source, its plan and the content that would be written. */
export interface IWaveItem {
  page: IClassicPageFinding;
  plan: IConversionPlan;
  content: IModernPageContent;
  /** Web where the new page is created (side by side: the source page's web). */
  targetWebUrl: AbsoluteUrl;
  /** Server-relative URL of the target Site Pages folder. */
  targetFolderServerRelativeUrl: string;
  targetFileName: string;
  conversionNotes: IReason[];
  unmapped: { source: string; reason: IReason }[];
}

/** Dry-run diff: reads only (existence checks); never writes. */
export type BuildDryRunDiff = (
  input: { runId: string; waveId: string; items: IWaveItem[]; previousManifest?: IRollbackManifest; now: () => IsoDateTime },
  provider: IWritableSharePointProvider
) => Promise<IDryRunDiff>;

// ---- WS-H ---------------------------------------------------------------------------------------

/** Pure: map a plan to modern page content with a visible 'converted from' note. Never drops items silently. */
export type BuildPageContent = (input: {
  page: IClassicPageFinding;
  plan: IConversionPlan;
  scripts: IScriptCustomisationFinding[];
  runId: string;
  /** Sanitised authored HTML for the page (wiki/body/publishing content), when available. */
  authoredHtml?: string;
  parser: IHtmlParser;
}) => { content: IModernPageContent; conversionNotes: IReason[]; unmapped: { source: string; reason: IReason }[] };

export interface IWaveExecutionContext {
  provider: IWritableSharePointProvider;
  signal: ICancellationSignal;
  clock: IClock;
  /** Manifest of earlier runs of this wave (W7 idempotence). */
  previousManifest?: IRollbackManifest;
  publish: boolean;
  /** Reconcile each created page (WS-I); optional so WS-H can be tested alone. */
  reconcile?: (item: IWaveItem, snapshot: IModernPageSnapshot) => Promise<IReconciliationResult>;
  onProgress?: (e: ConversionProgressEvent) => void;
}

export interface IConversionExecutor {
  /** Runs an APPROVED wave (approval.diffId must equal wave.diff.id); refuses otherwise. */
  runWave(wave: IConversionWave, items: IWaveItem[], ctx: IWaveExecutionContext): Promise<IConversionWave>;
  pause(): void;
  resume(): void;
  cancel(): void;
  readonly state: 'idle' | 'running' | 'paused' | 'cancelling';
}

export interface IRollbackExecutor {
  preview(manifest: IRollbackManifest, provider: IWritableSharePointProvider): Promise<IRollbackPreviewItem[]>;
  execute(
    manifest: IRollbackManifest,
    provider: IWritableSharePointProvider,
    options: { signal: ICancellationSignal; onlyUrls?: AbsoluteUrl[] }
  ): Promise<IRollbackResultItem[]>;
}

/** Build the manifest for a wave or a whole run from its write operations (required download, W6). */
export type BuildRollbackManifest = (run: IConversionRun, waveId: string | undefined, now: IsoDateTime) => IRollbackManifest;

// ---- WS-I ---------------------------------------------------------------------------------------

export type ReconcilePage = (input: {
  item: IWaveItem;
  snapshot: IModernPageSnapshot;
  provider: IWritableSharePointProvider;
  tenantHosts: string[];
}) => Promise<IReconciliationResult>;

export type SummariseWave = (wave: IConversionWave) => IWaveSummary;

export type BuildRedirectMap = (run: IConversionRun, scannedPages: IClassicPageFinding[], now: IsoDateTime) => IRedirectMap;

/** CSV text (formula-injection safe). */
export type WriteRedirectMapCsv = (map: IRedirectMap) => string;

/** Self-contained, script-free HTML report for a wave (escaped, CSP default-src 'none'). */
export type WriteReconciliationReport = (run: IConversionRun, waveId: string) => string;

// ---- WS-J ---------------------------------------------------------------------------------------

export type GenerateHtmlStarter = (input: {
  script: IScriptCustomisationFinding;
  page?: IClassicPageFinding;
  tokens?: IThemeTokens;
  generatedAt: IsoDateTime;
}) => IHtmlStarterFile;

export type GenerateSpfxScaffold = (input: {
  script: IScriptCustomisationFinding;
  page?: IClassicPageFinding;
  generatedAt: IsoDateTime;
}) => ISpfxScaffoldBundle;

/** Upload after explicit per-file approval; refuses if Allow HTML files is disabled or content changed. */
export type UploadHtmlStarter = (input: {
  file: IHtmlStarterFile;
  approval: IUploadApproval;
  runId: string;
  webUrl: AbsoluteUrl;
  sitePagesFolder: string;
  provider: IWritableSharePointProvider;
}) => Promise<ICreatedObject>;

// ---- WS-M ---------------------------------------------------------------------------------------

export type ReadThemeTokens = (input: IThemeInput, now: IsoDateTime) => IThemeTokens;

export type GenerateHtmlTemplate = (
  templateId: HtmlTemplateId,
  params: ITemplateParameters,
  tokens: IThemeTokens,
  options: { tenantHosts: string[] }
) => IGeneratedHtml;

// ---- WS-N ---------------------------------------------------------------------------------------

/**
 * Build the srcdoc for the audit frame: page scripts, event handlers, javascript: URLs, frames,
 * objects, base and meta refresh removed; a CSP that blocks all network and allows only the
 * nonce'd audit script. Returns the document text without the audit script itself.
 */
export type SanitiseForAudit = (html: string, parser: IHtmlParser) => { html: string; removed: IReason[] };

export type CheckHtml = (input: {
  html: string;
  fileName: string;
  url?: AbsoluteUrl;
  source: IHtmlCheckReport['subject']['source'];
  parser: IHtmlParser;
  tokens?: IThemeTokens;
  /** Colour distance tolerance for the brand check (0 to 100, default 8). */
  brandTolerance?: number;
  tenantHosts: string[];
  allowListDomains?: string[];
  axe?: IAxeRunner;
  now: IsoDateTime;
}) => Promise<IHtmlCheckReport>;

export interface IHtmlReportExtras {
  /** Pages with check summaries (where a check has been run). */
  checked: IHtmlPageCheckSummary[];
  /** Pages grouped by creator (display name; personal data, A10). */
  byCreator: { creator: string; pageUrls: AbsoluteUrl[] }[];
  /** Pages that will not render correctly in the sandbox, with reasons. */
  willNotRender: { pageUrl: AbsoluteUrl; reasons: IReason[] }[];
}

export type BuildHtmlReportExtras = (htmlPages: IHtmlPageFinding[], checks: IHtmlCheckReport[]) => IHtmlReportExtras;

// ---- Services the UI consumes (WS-K, WS-O); Phase 2 implements them over the engine -------------

export interface IDownload {
  fileName: string;
  mimeType: string;
  content: string;
}

export interface IConvertService {
  getSettings(): IConvertSettings;
  getRun(): IConversionRun | undefined;
  /** Plan waves from the latest assessment result (no I/O). */
  planWaves(input: { siteUrls?: AbsoluteUrl[]; dispositions: Disposition[]; waveSize: number }): IConversionRun;
  buildDiff(waveId: string): Promise<IDryRunDiff>;
  approveWave(waveId: string, diffId: string): void;
  runWave(waveId: string): Promise<IConversionWave>;
  pause(): void;
  resume(): void;
  cancel(): void;
  onProgress(listener: (e: ConversionProgressEvent) => void): () => void;
  /** Manifest for one wave, or the whole run when waveId is omitted. */
  getManifest(waveId?: string): IRollbackManifest;
  getRedirectMap(): IRedirectMap;
  /** Downloads: manifest JSON, redirect map CSV and JSON, reconciliation report HTML, run JSON. */
  getDownloads(waveId?: string): IDownload[];
  previewRollback(waveId?: string): Promise<IRollbackPreviewItem[]>;
  rollback(waveId?: string, onlyUrls?: AbsoluteUrl[]): Promise<IRollbackResultItem[]>;
}

export interface ISitePagesHtmlFile {
  fileName: string;
  serverRelativeUrl: string;
  sizeBytes?: number;
}

export interface IToolkitService {
  /** Theme tokens for the hosting site (ThemeProvider); other sites fall back with a note (D-040). */
  getThemeTokens(siteUrl?: AbsoluteUrl): Promise<IThemeTokens>;
  listTemplates(): IHtmlTemplate[];
  generate(templateId: HtmlTemplateId, params: ITemplateParameters, tokens: IThemeTokens): IGeneratedHtml;
  listSitePagesHtml(webUrl: AbsoluteUrl): Promise<ISitePagesHtmlFile[]>;
  readSitePagesHtml(webUrl: AbsoluteUrl, serverRelativeUrl: string): Promise<{ html: string; truncated: boolean; sizeBytes?: number }>;
  checkHtml(input: { html: string; fileName: string; url?: AbsoluteUrl; source: IHtmlCheckReport['subject']['source']; tokens?: IThemeTokens }): Promise<IHtmlCheckReport>;
  /** Writer for a downloadable, script-free HTML version of a check report. */
  writeCheckReportHtml(report: IHtmlCheckReport): string;
  /** Latest assessment, for report extras (may be undefined). */
  getAssessment(): IAssessmentResult | undefined;
}

/** Write half of the toolkit, loaded lazily only in Convert mode (src/ui/toolkit-publish). */
export interface IToolkitPublishService {
  getHtmlFilesState(webUrl: AbsoluteUrl): Promise<IHtmlPagesSettings>;
  upload(input: { webUrl: AbsoluteUrl; fileName: string; html: string; approval: IUploadApproval }): Promise<ICreatedObject>;
  getManifest(): IRollbackManifest;
}
