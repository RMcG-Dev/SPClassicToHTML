/**
 * Contracts 2.0 - conversion runs, waves, dry-run diffs, rollback manifests, reconciliation and
 * redirect maps (Round 2 CONVERT). Canonical JSON shapes; schemas in src/contracts/schemas.
 */
import type { AbsoluteUrl, Disposition, FindingId, IReason, IsoDateTime } from './common';
import type { ModernSectionLayout } from './conversionPlan';
import type { ICreatedObject, IWriteOperation, WriteRefusalReason } from './write';

/** Convert settings (W3, W5). Convert mode is OFF by default and never persisted in page properties. */
export interface IConvertSettings {
  enabled: boolean;
  /** Per-run allow-list of target site collection URLs. */
  targetAllowList: AbsoluteUrl[];
  /** Maximum pages in one wave (default 10, range 1 to 50). */
  waveSize: number;
  /** Publish created pages (default false: drafts for review, D-036). */
  publishPages: boolean;
  /** Suffix added to the original page name (fixed '-modern' in Round 2). */
  targetNameSuffix: '-modern';
  /** Optional copy of the manifest stored in the target site (default false; disclosed in PERMISSIONS.md). */
  storeManifestInSite: boolean;
}

// ---- Dry-run diff (W5) ---------------------------------------------------------------------------

export type DiffAction = 'create' | 'skip-exists' | 'skip-already-converted' | 'refuse';

export interface IDiffSectionSummary {
  layout: ModernSectionLayout;
  columns: number;
  textControls: number;
  /** Friendly names of the web parts in this section, in order. */
  webParts: string[];
}

export interface IDryRunDiffEntry {
  pageFindingId: FindingId;
  sourceUrl: AbsoluteUrl;
  sourceTitle?: string;
  targetUrl: AbsoluteUrl;
  targetFileName: string;
  action: DiffAction;
  refusal?: WriteRefusalReason;
  sections: IDiffSectionSummary[];
  mappedWebParts: { source: string; target: string; fidelity: 'exact' | 'close' | 'partial' | 'none' }[];
  /** Items with no automatic mapping. Never silently dropped: also written into the page's conversion notes. */
  unmapped: { source: string; reason: IReason }[];
  notes: IReason[];
  /** stableHash of the content that would be written; approval binds to it. */
  contentHash: string;
}

export interface IDryRunDiff {
  id: string;
  runId: string;
  waveId: string;
  generatedAt: IsoDateTime;
  entries: IDryRunDiffEntry[];
  totals: { create: number; skip: number; refuse: number };
}

// ---- Waves and results -----------------------------------------------------------------------

export type WaveStatus =
  | 'planned'
  | 'diff-ready'
  | 'approved'
  | 'running'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'failed';

export type PageConversionStatus =
  | 'created'
  | 'skipped-exists'
  | 'skipped-already-converted'
  | 'refused'
  | 'failed'
  | 'cancelled'
  | 'not-started';

export type ReconciliationStatus = 'pass' | 'pass-with-notes' | 'fail';

export interface IReconciliationCheck {
  /** Stable id, for example REC-WEBPARTS, REC-LINKS, REC-IMAGES, REC-TEXT, REC-HEADINGS, REC-METADATA, REC-NOTE. */
  id: string;
  label: string;
  expected?: string | number;
  found?: string | number;
  outcome: 'pass' | 'note' | 'fail';
  reason: IReason;
}

export interface IReconciliationResult {
  pageFindingId: FindingId;
  sourceUrl: AbsoluteUrl;
  targetUrl: AbsoluteUrl;
  status: ReconciliationStatus;
  checks: IReconciliationCheck[];
  /** Metadata carried (F-08: author and dates are not preserved in Round 2). */
  metadata: { titleCarried: boolean; authorPreserved: boolean; createdPreserved: boolean; notes: IReason[] };
}

export interface IPageConversionResult {
  pageFindingId: FindingId;
  sourceUrl: AbsoluteUrl;
  targetUrl?: AbsoluteUrl;
  status: PageConversionStatus;
  created?: ICreatedObject;
  refusal?: WriteRefusalReason;
  /** Conversion notes, including every unmapped item. */
  conversionNotes: IReason[];
  unmapped: { source: string; reason: IReason }[];
  reconciliation?: IReconciliationResult;
}

export interface IWaveSummary {
  created: number;
  skipped: number;
  refused: number;
  failed: number;
  cancelled: number;
  reconciliation: { pass: number; passWithNotes: number; fail: number; notRun: number };
  /** W7: true when the wave created nothing (for example a repeated completed wave). */
  createdNothing: boolean;
  message: IReason;
}

export interface IConversionWave {
  waveId: string;
  runId: string;
  /** 1-based. */
  index: number;
  /** Source site collection. */
  siteUrl: AbsoluteUrl;
  /** Target web for the new pages (side by side: the source page's web). */
  dispositions: Disposition[];
  pageFindingIds: FindingId[];
  maxPages: number;
  status: WaveStatus;
  diff?: IDryRunDiff;
  approval?: { approvedAt: IsoDateTime; diffId: string };
  operations: IWriteOperation[];
  results: IPageConversionResult[];
  startedAt?: IsoDateTime;
  finishedAt?: IsoDateTime;
  summary?: IWaveSummary;
}

export type ConversionRunStatus = 'planning' | 'in-progress' | 'completed' | 'cancelled';

export interface IConversionRun {
  schema: 'classic-to-html-pages/conversion-run';
  contractsVersion: string;
  runId: string;
  createdAt: IsoDateTime;
  /** Assessment run the waves were planned from. */
  assessmentRunId: string;
  settings: IConvertSettings;
  waves: IConversionWave[];
  status: ConversionRunStatus;
  /** Personal-data label (A10). */
  label: 'keep in-tenant';
}

export type ConversionProgressEvent =
  | { type: 'wave-started'; waveId: string; total: number }
  | { type: 'page-started'; waveId: string; sourceUrl: AbsoluteUrl; /** 1-based */ index: number; total: number }
  | { type: 'page-finished'; waveId: string; result: IPageConversionResult }
  | { type: 'paused'; waveId: string }
  | { type: 'resumed'; waveId: string }
  | { type: 'wave-finished'; waveId: string; status: WaveStatus; summary: IWaveSummary }
  | { type: 'message'; level: 'info' | 'warning' | 'error'; text: string };

// ---- Rollback (W6) --------------------------------------------------------------------------------

export interface IRollbackEntry extends ICreatedObject {
  runId: string;
  waveId?: string;
  sourceUrl?: AbsoluteUrl;
}

export interface IRollbackManifest {
  schema: 'classic-to-html-pages/rollback-manifest';
  contractsVersion: string;
  runId: string;
  /** Present for a per-wave manifest. */
  waveId?: string;
  generatedAt: IsoDateTime;
  label: 'keep in-tenant';
  entries: IRollbackEntry[];
}

export type RollbackAction = 'recycle' | 'manual' | 'already-gone';

export interface IRollbackPreviewItem {
  entry: IRollbackEntry;
  action: RollbackAction;
  reason: IReason;
}

export interface IRollbackResultItem {
  entry: IRollbackEntry;
  outcome: 'recycled' | 'manual' | 'already-gone' | 'failed' | 'cancelled';
  reason: IReason;
}

// ---- Redirect map (WS-I). No automatic redirects are created. ---------------------------------

export interface IRedirectMapEntry {
  oldUrl: AbsoluteUrl;
  newUrl: AbsoluteUrl;
  pageFindingId: FindingId;
  runId: string;
  waveId: string;
  createdAt: IsoDateTime;
}

export interface IInboundLinkToUpdate {
  /** Scanned page that links to a converted page. */
  fromPageUrl: AbsoluteUrl;
  fromPageFindingId: FindingId;
  linksTo: AbsoluteUrl;
  replaceWith: AbsoluteUrl;
}

export interface IRedirectMap {
  schema: 'classic-to-html-pages/redirect-map';
  contractsVersion: string;
  runId: string;
  generatedAt: IsoDateTime;
  entries: IRedirectMapEntry[];
  inboundLinks: IInboundLinkToUpdate[];
  notes: IReason[];
}
