/**
 * Conversion wave executor (W5, W7). Runs an APPROVED wave one page at a time through
 * IWritableSharePointProvider.createModernPage. It never overwrites (the provider refuses existing
 * names; this executor never retries under another name), never touches originals, honours the
 * wave limit, and skips pages a previous run already converted (W7: a repeated completed wave
 * creates nothing). Pause and cancel take effect between pages.
 */
import {
  type ConversionProgressEvent,
  type IConversionExecutor,
  type IConversionWave,
  type IDryRunDiffEntry,
  type IPageConversionResult,
  type IReason,
  type IRollbackEntry,
  type IWaveExecutionContext,
  type IWaveItem,
  type IWaveSummary,
  type IWriteOperation,
  type PageConversionStatus,
  type WaveStatus,
  WriteRefusedError,
  isProviderError,
  isWriteRefusedError
} from '../../../contracts';

/** D-030: never wait longer than this for a Retry-After. */
const MAX_BACKOFF_MS = 5 * 60 * 1000;
/** Used when SharePoint throttles without a Retry-After header. */
const DEFAULT_BACKOFF_MS = 30 * 1000;
import { originOf } from '../../shared';
import { contentHashOf } from './waveItem';

function r(ruleId: string, text: string): IReason {
  return { ruleId, text };
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function urlKey(u: string | undefined): string {
  if (!u) return '';
  let s = u;
  try {
    s = decodeURIComponent(u);
  } catch {
    // keep as is
  }
  return s.toLowerCase().replace(/\/+$/, '');
}

function idsEqual(a: string | undefined, b: string | undefined): boolean {
  const n = (x: string | undefined): string => (x || '').replace(/[{}]/g, '').toLowerCase();
  return !!a && !!b && n(a) === n(b);
}

/** Absolute URL of the page an item would create. */
export function targetUrlOf(item: IWaveItem): string {
  return (
    (originOf(item.targetWebUrl) || '') +
    item.targetFolderServerRelativeUrl.replace(/\/+$/, '') +
    '/' +
    item.targetFileName
  );
}

export const REPEATED_WAVE_MESSAGE = 'This wave had already been completed; nothing new was created.';

/** Wave summary computed from results (WS-I's summariseWave may replace it when wired). */
export function summariseResults(results: IPageConversionResult[], publish: boolean): IWaveSummary {
  const count = (s: PageConversionStatus): number => results.filter((x) => x.status === s).length;
  const created = count('created');
  const already = count('skipped-already-converted');
  const skipped = count('skipped-exists') + already;
  const refused = count('refused');
  const failed = count('failed');
  const cancelled = count('cancelled') + count('not-started');
  const rec = { pass: 0, passWithNotes: 0, fail: 0, notRun: 0 };
  results.forEach((x) => {
    if (x.status !== 'created') return;
    if (!x.reconciliation) rec.notRun++;
    else if (x.reconciliation.status === 'pass') rec.pass++;
    else if (x.reconciliation.status === 'pass-with-notes') rec.passWithNotes++;
    else rec.fail++;
  });
  let message: IReason;
  if (created === 0 && already > 0 && already === results.length - cancelled && refused + failed === 0) {
    message = r('CONV-WAVE-REPEAT', REPEATED_WAVE_MESSAGE);
  } else if (created === 0) {
    message = r('CONV-WAVE-NONE', 'This wave created no pages. Each page shows the reason.');
  } else {
    message = r(
      'CONV-WAVE-DONE',
      created +
        ' page(s) created ' +
        (publish ? 'and published' : 'as drafts for review') +
        '; ' +
        skipped +
        ' skipped, ' +
        refused +
        ' refused, ' +
        failed +
        ' failed, ' +
        cancelled +
        ' cancelled. The original pages were not changed.'
    );
  }
  return {
    created,
    skipped,
    refused,
    failed,
    cancelled,
    reconciliation: rec,
    createdNothing: created === 0,
    message
  };
}

type ExecutorState = IConversionExecutor['state'];

class ConversionExecutor implements IConversionExecutor {
  private _state: ExecutorState = 'idle';
  private _pauseRequested = false;
  private _cancelRequested = false;
  /** Set when the last page was throttled: the wave waits this long before the next page (review M2). */
  private _backoffMs = 0;
  private _wake: (() => void) | undefined;

  public get state(): ExecutorState {
    return this._state;
  }

  public pause(): void {
    if (this._state === 'running') {
      this._pauseRequested = true;
      this._state = 'paused';
    }
  }

  public resume(): void {
    if (this._state === 'paused') {
      this._pauseRequested = false;
      this._state = 'running';
      this._notify();
    }
  }

  public cancel(): void {
    if (this._state === 'running' || this._state === 'paused') {
      this._cancelRequested = true;
      this._pauseRequested = false;
      this._state = 'cancelling';
      this._notify();
    }
  }

  private _notify(): void {
    const w = this._wake;
    this._wake = undefined;
    if (w) w();
  }

  private _cancelled(ctx: IWaveExecutionContext): boolean {
    return this._cancelRequested || !!(ctx.signal && ctx.signal.aborted);
  }

  /** Wait while paused; resolves on resume, cancel() or an aborted signal. */
  private async _waitWhilePaused(ctx: IWaveExecutionContext, waveId: string): Promise<void> {
    if (!this._pauseRequested || this._cancelled(ctx)) return;
    this._emit(ctx, { type: 'paused', waveId });
    while (this._pauseRequested && !this._cancelled(ctx)) {
      await new Promise<void>((resolve) => {
        this._wake = resolve;
        if (ctx.signal && ctx.signal.addEventListener) ctx.signal.addEventListener('abort', () => resolve());
      });
    }
    if (!this._cancelled(ctx)) this._emit(ctx, { type: 'resumed', waveId });
  }

  private _emit(ctx: IWaveExecutionContext, e: ConversionProgressEvent): void {
    if (!ctx.onProgress) return;
    try {
      ctx.onProgress(e);
    } catch {
      // a listener failure must not stop the wave
    }
  }

  public async runWave(
    wave: IConversionWave,
    items: IWaveItem[],
    ctx: IWaveExecutionContext
  ): Promise<IConversionWave> {
    if (this._state !== 'idle') {
      throw new WriteRefusedError(
        'invalid-request',
        'Refused: another wave is already running in this executor.'
      );
    }
    if (wave.status !== 'approved') {
      throw new WriteRefusedError(
        'not-approved',
        'Refused: the wave has not been approved (status ' + wave.status + ').'
      );
    }
    if (!wave.diff || !wave.approval || wave.approval.diffId !== wave.diff.id) {
      throw new WriteRefusedError(
        'not-approved',
        'Refused: the approval does not match the current dry-run diff.'
      );
    }
    if (wave.diff.waveId !== wave.waveId || wave.diff.runId !== wave.runId) {
      throw new WriteRefusedError(
        'not-approved',
        'Refused: the dry-run diff belongs to another wave or run.'
      );
    }
    this._state = 'running';
    this._pauseRequested = false;
    this._cancelRequested = false;
    this._backoffMs = 0;
    const iso = (): string => new Date(ctx.clock.now()).toISOString();
    const startedAt = iso();
    const logStart = ctx.provider.getOperationLog().length;
    const results: IPageConversionResult[] = [];
    const diff = wave.diff;
    const total = items.length;
    try {
      this._emit(ctx, { type: 'wave-started', waveId: wave.waveId, total });
      for (let i = 0; i < items.length; i++) {
        await this._waitWhilePaused(ctx, wave.waveId);
        const item = items[i];
        const base: IPageConversionResult = {
          pageFindingId: item.page.id,
          sourceUrl: item.plan.sourcePageUrl || item.page.location.pageUrl || '',
          targetUrl: targetUrlOf(item),
          status: 'not-started',
          conversionNotes: item.conversionNotes.slice(),
          unmapped: item.unmapped.slice()
        };
        if (this._cancelled(ctx)) {
          results.push({ ...base, status: 'cancelled' });
          continue;
        }
        this._emit(ctx, {
          type: 'page-started',
          waveId: wave.waveId,
          sourceUrl: base.sourceUrl,
          index: i + 1,
          total
        });
        const entry = diff.entries.filter((e) => e.pageFindingId === item.page.id)[0];
        const result = await this._runItem(item, i, wave, entry, base, ctx);
        results.push(result);
        this._emit(ctx, { type: 'page-finished', waveId: wave.waveId, result });
        if (this._backoffMs > 0 && i < items.length - 1 && !this._cancelled(ctx)) {
          // Review M2: SharePoint asked us to slow down. Pause before the next page instead of
          // pressing on; the throttled page is not retried (a retry could create a second draft).
          const wait = Math.min(this._backoffMs, MAX_BACKOFF_MS);
          this._backoffMs = 0;
          this._emit(ctx, { type: 'paused', waveId: wave.waveId });
          try {
            await ctx.clock.sleep(wait, ctx.signal);
          } catch {
            // cancelled while waiting: the loop marks the remaining pages cancelled
          }
          if (!this._cancelled(ctx)) this._emit(ctx, { type: 'resumed', waveId: wave.waveId });
        }
      }
    } finally {
      this._state = 'idle';
      this._pauseRequested = false;
      this._wake = undefined;
    }
    const newOps: IWriteOperation[] = ctx.provider
      .getOperationLog()
      .slice(logStart)
      .filter((op) => op.waveId === wave.waveId);
    const summary = summariseResults(results, ctx.publish);
    const anyCancelled = results.some((x) => x.status === 'cancelled');
    const allFailed = results.length > 0 && results.every((x) => x.status === 'failed');
    const status: WaveStatus = anyCancelled ? 'cancelled' : allFailed ? 'failed' : 'completed';
    const finished: IConversionWave = {
      ...wave,
      status,
      operations: (wave.operations || []).concat(newOps),
      results,
      startedAt,
      finishedAt: iso(),
      summary
    };
    this._emit(ctx, { type: 'wave-finished', waveId: wave.waveId, status, summary });
    return finished;
  }

  private async _runItem(
    item: IWaveItem,
    index: number,
    wave: IConversionWave,
    entry: IDryRunDiffEntry | undefined,
    base: IPageConversionResult,
    ctx: IWaveExecutionContext
  ): Promise<IPageConversionResult> {
    const refuse = (refusal: IPageConversionResult['refusal'], text: string): IPageConversionResult => ({
      ...base,
      status: 'refused',
      refusal,
      conversionNotes: base.conversionNotes.concat([r('CONV-REFUSED', text)])
    });
    if (index >= wave.maxPages) {
      return refuse('wave-limit', 'Refused: the wave allows at most ' + wave.maxPages + ' page(s).');
    }
    if (wave.pageFindingIds.indexOf(item.page.id) < 0) {
      return refuse('not-approved', 'Refused: this page is not part of the approved wave.');
    }
    if (!entry) {
      return refuse('not-approved', 'Refused: this page is not in the approved dry-run diff.');
    }
    if (contentHashOf(item.content) !== entry.contentHash) {
      return refuse(
        'not-approved',
        'Refused: the page content changed after the dry-run diff was approved. Build and approve a new diff.'
      );
    }
    if (urlKey(entry.targetUrl) !== urlKey(targetUrlOf(item))) {
      // Review L3: the approval binds the target as well as the content.
      return refuse('not-approved', 'Refused: the target address differs from the approved dry-run diff.');
    }
    if (entry.action === 'refuse') {
      return refuse(
        entry.refusal || 'not-approved',
        'Refused by the dry-run diff' + (entry.refusal ? ' (' + entry.refusal + ').' : '.')
      );
    }
    if (entry.action === 'skip-exists') {
      return {
        ...base,
        status: 'skipped-exists',
        conversionNotes: base.conversionNotes.concat([
          r('CONV-SKIP-EXISTS', 'A page with the target name already exists; it was not overwritten.')
        ])
      };
    }
    // W7: a page converted by an earlier run of this wave, still present with the same UniqueId.
    let previous: IRollbackEntry | undefined;
    try {
      previous = await this._alreadyConverted(item, base, ctx);
    } catch (e) {
      return {
        ...base,
        status: 'failed',
        conversionNotes: base.conversionNotes.concat([
          r(
            'CONV-FAILED',
            'The earlier-run check could not be completed, so nothing was written: ' + errText(e)
          )
        ])
      };
    }
    if (previous || entry.action === 'skip-already-converted') {
      return {
        ...base,
        targetUrl: previous ? previous.url : base.targetUrl,
        status: 'skipped-already-converted',
        conversionNotes: base.conversionNotes.concat([
          r('CONV-SKIP-DONE', 'This page was already converted by an earlier run; nothing new was created.')
        ])
      };
    }
    const logBefore = ctx.provider.getOperationLog().length;
    try {
      const created = await ctx.provider.createModernPage({
        runId: wave.runId,
        waveId: wave.waveId,
        webUrl: item.targetWebUrl,
        fileName: item.targetFileName,
        content: item.content,
        publish: ctx.publish,
        sourceUrl: base.sourceUrl
      });
      const result: IPageConversionResult = { ...base, status: 'created', targetUrl: created.url, created };
      if (ctx.reconcile) {
        try {
          const snapshot = await ctx.provider.getModernPage(item.targetWebUrl, created.serverRelativeUrl);
          result.reconciliation = await ctx.reconcile(item, snapshot);
        } catch (e) {
          result.conversionNotes = result.conversionNotes.concat([
            r(
              'CONV-RECONCILE-ERROR',
              'The page was created but could not be read back for reconciliation: ' + errText(e)
            )
          ]);
        }
      }
      return result;
    } catch (e) {
      // If the provider recorded a created object (for example a server rename), keep it for the manifest.
      const ops = ctx.provider.getOperationLog().slice(logBefore);
      let createdOp: IWriteOperation | undefined;
      for (let k = ops.length - 1; k >= 0; k--) {
        if (ops[k].created && ops[k].waveId === wave.waveId) {
          createdOp = ops[k];
          break;
        }
      }
      const created = createdOp ? createdOp.created : undefined;
      if (isWriteRefusedError(e)) {
        const status: PageConversionStatus = e.reason === 'target-exists' ? 'skipped-exists' : 'refused';
        return {
          ...base,
          status,
          refusal: e.reason,
          targetUrl: created ? created.url : base.targetUrl,
          created,
          conversionNotes: base.conversionNotes.concat([r('CONV-REFUSED', e.message)])
        };
      }
      const throttled = isProviderError(e) && e.kind === 'throttled';
      if (throttled) {
        const after = isProviderError(e) && e.retryAfterMs && e.retryAfterMs > 0 ? e.retryAfterMs : DEFAULT_BACKOFF_MS;
        this._backoffMs = after;
      }
      return {
        ...base,
        status: 'failed',
        created,
        conversionNotes: base.conversionNotes.concat([
          r('CONV-FAILED', 'The page could not be created: ' + errText(e)),
          ...(throttled
            ? [
                r(
                  'CONV-THROTTLED',
                  'SharePoint asked for fewer requests, so the wave paused before the next page. This page was not retried; any draft it left is in the rollback manifest. Run it again in a later wave.'
                )
              ]
            : [])
        ])
      };
    }
  }

  private async _alreadyConverted(
    item: IWaveItem,
    base: IPageConversionResult,
    ctx: IWaveExecutionContext
  ): Promise<IRollbackEntry | undefined> {
    const manifest = ctx.previousManifest;
    if (!manifest || !manifest.entries) return undefined;
    const target = urlKey(base.targetUrl);
    const source = urlKey(base.sourceUrl);
    const candidates = manifest.entries.filter(
      (e) => urlKey(e.url) === target || (!!source && urlKey(e.sourceUrl) === source)
    );
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const state = await ctx.provider.getFileState(c.webUrl || item.targetWebUrl, c.serverRelativeUrl);
      if (state.exists && idsEqual(state.uniqueId, c.uniqueId)) return c;
    }
    return undefined;
  }
}

/** WS-H seam: a new executor (one wave at a time). */
export function createConversionExecutor(): IConversionExecutor {
  return new ConversionExecutor();
}
