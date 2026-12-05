/**
 * Contracts 2.0 - the WRITE side (Round 2, W1 to W8).
 *
 * IWritableSharePointProvider is a separate interface. It extends nothing in the read-only
 * ISharePointProvider (provider.ts), which is unchanged by Round 2. Write code lives only in
 * src/engine/write, src/ui/convert and src/ui/toolkit-publish and is loaded lazily when
 * Convert mode is on (F4). Tests enforce the import boundary.
 *
 * Safety rules every implementation enforces ITSELF, not only the UI:
 * - W3 every target URL must be inside the per-run allow-list of site collection URLs and on one
 *   of this tenant's SharePoint hosts; anything else throws WriteRefusedError.
 * - W4 never overwrite: if the target file exists the create is refused (no retry with another
 *   name); never delete or modify an original; never change a site or library setting.
 * - W6 recycle (never delete) only objects recorded as created by a run, and only when they are
 *   unmodified since creation.
 * All values read back are untrusted tenant data (A6).
 */
import type { AbsoluteUrl, IReason, IsoDateTime, ServerRelativeUrl } from './common';
import type { ModernSectionLayout } from './conversionPlan';
import type { IHtmlPagesSettings } from './provider';

// ---- HTTP surface for writes (implemented over SPHttpClient in src/ui/convert) ----------------

export type WriteHttpAccept = 'json' | 'text';

/** Response surface; bodies are untrusted. */
export interface IWriteHttpResponse {
  readonly status: number;
  getHeader(name: string): string | undefined;
  text(): Promise<string>;
}

/**
 * HTTP client for the write provider. SPHttpClient supplies the user's session and request
 * digest; implementations never add, read or log authentication material and add no telemetry.
 * Implementations reject only for network failures; HTTP error statuses are returned.
 */
export interface IWriteHttp {
  get(url: string, accept: WriteHttpAccept): Promise<IWriteHttpResponse>;
  /** POST a JSON body (odata=nometadata). ifMatch adds an IF-MATCH header (savepage needs '*'). */
  postJson(url: string, body: unknown, options?: { ifMatch?: string }): Promise<IWriteHttpResponse>;
  /** POST a raw text body (file upload). */
  postText(url: string, body: string, contentType: string): Promise<IWriteHttpResponse>;
}

// ---- Convert mode grant and safety configuration (W3) ------------------------------------------

/**
 * Proof that an administrator switched Convert mode on in Settings for this browser session by
 * typing the target site collection URL. Write providers refuse to construct without a valid grant.
 */
export interface IConvertModeGrant {
  enabled: true;
  /** The site collection the administrator named. */
  siteCollectionUrl: AbsoluteUrl;
  /** Exactly what was typed; must equal siteCollectionUrl (case-insensitive, trailing slash ignored). */
  typedConfirmation: string;
  grantedAt: IsoDateTime;
}

export interface IWriteSafetyConfig {
  grant: IConvertModeGrant;
  /** Per-run allow-list of target site collection URLs. Must not be empty. */
  allowList: AbsoluteUrl[];
  /** This tenant's SharePoint hosts (root, -my); every write URL must be on one of them. */
  tenantHosts: string[];
}

export type WriteRefusalReason =
  | 'convert-mode-off'
  | 'invalid-grant'
  | 'outside-allow-list'
  | 'off-tenant'
  | 'target-exists'
  | 'name-changed-by-server'
  | 'unsafe-content'
  | 'html-files-disabled'
  | 'not-approved'
  | 'not-created-by-run'
  | 'modified-since-creation'
  | 'wave-limit'
  | 'invalid-request';

/** Thrown by write providers and executors when a safety rule refuses an operation. Never retried. */
export class WriteRefusedError extends Error {
  public readonly reason: WriteRefusalReason;
  public readonly url?: string;
  constructor(reason: WriteRefusalReason, message: string, url?: string) {
    super(message);
    Object.setPrototypeOf(this, WriteRefusedError.prototype);
    this.name = 'WriteRefusedError';
    this.reason = reason;
    this.url = url;
  }
}

export function isWriteRefusedError(e: unknown): e is WriteRefusedError {
  return (
    e instanceof WriteRefusedError ||
    (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'WriteRefusedError')
  );
}

// ---- Modern page content model (serialised to CanvasContent1 by the live provider) ------------

/** Column width in twelfths; 0 = full width (FINDINGS F-07). */
export type CanvasColumnFactor = 0 | 2 | 4 | 6 | 8 | 12;

export interface ICanvasTextControl {
  type: 'text';
  /** Sanitised HTML (no script, no event handlers, no javascript: URLs). Providers re-check. */
  html: string;
}

export interface ICanvasWebPartControl {
  type: 'webpart';
  /** Well-known web part id (FINDINGS F-07), for example the List or Image web part. */
  webPartId: string;
  /** Friendly name used in reports, for example 'List' or 'Image'. */
  name: string;
  title?: string;
  /** web part properties (JSON-serialisable, no functions). */
  properties: Record<string, unknown>;
  serverProcessedContent?: {
    htmlStrings?: Record<string, string>;
    searchablePlainTexts?: Record<string, string>;
    imageSources?: Record<string, string>;
    links?: Record<string, string>;
  };
}

export type ICanvasControl = ICanvasTextControl | ICanvasWebPartControl;

export interface ICanvasColumn {
  factor: CanvasColumnFactor;
  controls: ICanvasControl[];
}

export interface ICanvasSection {
  layout: ModernSectionLayout;
  /** Section background emphasis: 0 none, 1 neutral, 2 soft, 3 strong. */
  emphasis?: 0 | 1 | 2 | 3;
  columns: ICanvasColumn[];
}

export interface IModernPageContent {
  title: string;
  description?: string;
  sections: ICanvasSection[];
}

// ---- Objects created by a run (rollback manifest entries, W6) ----------------------------------

export type CreatedObjectKind = 'modern-page' | 'html-file';

export interface ICreatedObject {
  kind: CreatedObjectKind;
  siteUrl: AbsoluteUrl;
  webUrl: AbsoluteUrl;
  url: AbsoluteUrl;
  serverRelativeUrl: ServerRelativeUrl;
  listItemId?: number;
  /** File UniqueId (GUID) at creation; rollback only touches the object with this id. */
  uniqueId: string;
  createdAt: IsoDateTime;
  /** UIVersionLabel right after the run finished with the object, for example '0.2' or '1.0'. */
  version: string;
  /** TimeLastModified right after the run finished with the object. */
  modifiedAt: IsoDateTime;
  etag?: string;
  published: boolean;
}

/** Current state of a file, read before a create (existence) or a recycle (unmodified check). */
export interface IFileState {
  exists: boolean;
  serverRelativeUrl: ServerRelativeUrl;
  uniqueId?: string;
  listItemId?: number;
  version?: string;
  modifiedAt?: IsoDateTime;
  etag?: string;
}

/** A created modern page read back for reconciliation. Content is untrusted. */
export interface IModernPageSnapshot {
  state: IFileState;
  title?: string;
  sections: ICanvasSection[];
  /** Controls the provider could not map back to the model (raw kind names). */
  unrecognisedControls: string[];
}

// ---- Requests ----------------------------------------------------------------------------------

export interface ICreatePageRequest {
  runId: string;
  waveId: string;
  webUrl: AbsoluteUrl;
  /** File name in Site Pages, for example 'Team-News-modern.aspx'. */
  fileName: string;
  content: IModernPageContent;
  /** Publish after saving (default false: the page stays a draft for review). */
  publish: boolean;
  /** Original page this was converted from (recorded in the operation log). */
  sourceUrl?: AbsoluteUrl;
}

/** Explicit per-file approval for an upload (WS-J, WS-O). */
export interface IUploadApproval {
  approvedAt: IsoDateTime;
  /** stableHash of the exact content approved; the provider refuses if the content differs. */
  contentHash: string;
  /** The administrator confirmed 'Allow HTML files' is on when the provider cannot read it (D-041). */
  allowHtmlFilesAttested: boolean;
}

export interface IUploadFileRequest {
  runId: string;
  waveId?: string;
  webUrl: AbsoluteUrl;
  /** Server-relative URL of the Site Pages root folder. */
  folderServerRelativeUrl: ServerRelativeUrl;
  fileName: string;
  content: string;
  approval: IUploadApproval;
}

export type RecycleOutcome = 'recycled' | 'refused-modified' | 'refused-not-ours' | 'not-found' | 'failed';

export interface IRecycleResult {
  outcome: RecycleOutcome;
  reason: IReason;
  /** Recycle bin item id when recycled. */
  recycleBinItemId?: string;
}

// ---- Operation log ------------------------------------------------------------------------------

export type WriteOperationKind = 'create-page' | 'upload-file' | 'recycle';

export type WriteOperationStatus = 'succeeded' | 'refused' | 'failed';

export interface IWriteOperation {
  id: string;
  runId: string;
  waveId?: string;
  kind: WriteOperationKind;
  targetUrl: AbsoluteUrl;
  sourceUrl?: AbsoluteUrl;
  status: WriteOperationStatus;
  startedAt: IsoDateTime;
  finishedAt: IsoDateTime;
  refusal?: WriteRefusalReason;
  reason?: IReason;
  created?: ICreatedObject;
}

// ---- The provider ---------------------------------------------------------------------------

export interface IWritableSharePointProvider {
  readonly kind: 'live' | 'mock';
  /** Normalised allow-list of target site collection URLs (immutable after construction). */
  readonly allowList: ReadonlyArray<AbsoluteUrl>;

  /** True when url is inside the allow-list and on a tenant host. Never throws. */
  isAllowedTarget(url: AbsoluteUrl): boolean;

  /** Read: file state (existence check before create, unmodified check before recycle). */
  getFileState(webUrl: AbsoluteUrl, serverRelativeUrl: ServerRelativeUrl): Promise<IFileState>;

  /** Read: a modern page's content model (reconciliation). */
  getModernPage(webUrl: AbsoluteUrl, serverRelativeUrl: ServerRelativeUrl): Promise<IModernPageSnapshot>;

  /** Read: 'Allow HTML files' and HTML pages feature state, where readable (F-12: usually unknown). */
  getHtmlFilesState(webUrl: AbsoluteUrl): Promise<IHtmlPagesSettings>;

  /** Write: create a modern page side by side. Refuses (WriteRefusedError) if the name exists. */
  createModernPage(request: ICreatePageRequest): Promise<ICreatedObject>;

  /** Write: upload a new file (never overwrite). Refuses when 'Allow HTML files' is disabled. */
  uploadFile(request: IUploadFileRequest): Promise<ICreatedObject>;

  /** Write: recycle an object this tool created, only if unmodified since creation. Never deletes. */
  recycleCreated(entry: ICreatedObject): Promise<IRecycleResult>;

  /** Every write attempt (succeeded, refused or failed), in order. */
  getOperationLog(): ReadonlyArray<IWriteOperation>;
}

/** Names of every method on IWritableSharePointProvider (checked by tests/contract-write). */
export const WRITABLE_PROVIDER_METHODS: ReadonlyArray<keyof IWritableSharePointProvider> = [
  'isAllowedTarget',
  'getFileState',
  'getModernPage',
  'getHtmlFilesState',
  'createModernPage',
  'uploadFile',
  'recycleCreated',
  'getOperationLog'
];
