/**
 * Rollback executor (W6, D-045). Recycles (never deletes) only objects listed in the manifest, and
 * only when the object at that address still has the recorded UniqueId, version and modified date
 * (and ETag when both are known). Anything else is listed for a person to handle. Never touches
 * anything outside the manifest.
 */
import type {
  IRollbackEntry,
  IRollbackExecutor,
  IRollbackManifest,
  IRollbackPreviewItem,
  IRollbackResultItem,
  IWritableSharePointProvider
} from '../../../contracts';

function norm(id: string | undefined): string {
  return (id || '').replace(/[{}]/g, '').toLowerCase();
}

function urlKey(u: string): string {
  let s = u || '';
  try {
    s = decodeURIComponent(s);
  } catch {
    // keep as is
  }
  return s.toLowerCase().replace(/\/+$/, '');
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Read the object's current state and decide what rollback may do with it. Reads only. */
export async function previewEntry(
  entry: IRollbackEntry,
  provider: IWritableSharePointProvider
): Promise<IRollbackPreviewItem> {
  let state;
  try {
    state = await provider.getFileState(entry.webUrl, entry.serverRelativeUrl);
  } catch (e) {
    return {
      entry,
      action: 'manual',
      reason: {
        ruleId: 'RB-CHECK-FAILED',
        text: 'The current state could not be read, so it is left for a person: ' + errText(e)
      }
    };
  }
  if (!state.exists) {
    return {
      entry,
      action: 'already-gone',
      reason: { ruleId: 'RB-ALREADY-GONE', text: 'The object no longer exists; nothing to do.' }
    };
  }
  if (norm(state.uniqueId) !== norm(entry.uniqueId)) {
    return {
      entry,
      action: 'manual',
      reason: {
        ruleId: 'RB-NOT-OURS',
        text: 'The object at this address is not the one this run created; it will be left untouched.'
      }
    };
  }
  const modified =
    (state.version !== undefined && state.version !== entry.version) ||
    (state.modifiedAt !== undefined && state.modifiedAt !== entry.modifiedAt) ||
    (!!state.etag && !!entry.etag && state.etag !== entry.etag) ||
    state.version === undefined ||
    state.modifiedAt === undefined;
  if (modified) {
    return {
      entry,
      action: 'manual',
      reason: {
        ruleId: 'RB-MODIFIED',
        text: 'The object was changed after the run created it (or its version could not be read); it is left for a person to review.'
      }
    };
  }
  return {
    entry,
    action: 'recycle',
    reason: {
      ruleId: 'RB-RECYCLE',
      text: 'Unchanged since the run created it; it can be moved to the recycle bin.'
    }
  };
}

class RollbackExecutor implements IRollbackExecutor {
  public async preview(
    manifest: IRollbackManifest,
    provider: IWritableSharePointProvider
  ): Promise<IRollbackPreviewItem[]> {
    const out: IRollbackPreviewItem[] = [];
    for (const entry of manifest.entries || []) out.push(await previewEntry(entry, provider));
    return out;
  }

  public async execute(
    manifest: IRollbackManifest,
    provider: IWritableSharePointProvider,
    options: { signal: { readonly aborted: boolean }; onlyUrls?: string[] }
  ): Promise<IRollbackResultItem[]> {
    const only = options.onlyUrls ? options.onlyUrls.map(urlKey) : undefined;
    const entries = (manifest.entries || []).filter((e) => !only || only.indexOf(urlKey(e.url)) >= 0);
    const out: IRollbackResultItem[] = [];
    for (const entry of entries) {
      if (options.signal && options.signal.aborted) {
        out.push({
          entry,
          outcome: 'cancelled',
          reason: { ruleId: 'RB-CANCELLED', text: 'Rollback was cancelled before this object.' }
        });
        continue;
      }
      // Re-check at execution time: the preview may be stale.
      const p = await previewEntry(entry, provider);
      if (p.action !== 'recycle') {
        out.push({
          entry,
          outcome: p.action === 'already-gone' ? 'already-gone' : 'manual',
          reason: p.reason
        });
        continue;
      }
      try {
        const res = await provider.recycleCreated(entry);
        const outcome: IRollbackResultItem['outcome'] =
          res.outcome === 'recycled'
            ? 'recycled'
            : res.outcome === 'not-found'
              ? 'already-gone'
              : res.outcome === 'failed'
                ? 'failed'
                : 'manual';
        out.push({ entry, outcome, reason: res.reason });
      } catch (e) {
        out.push({
          entry,
          outcome: 'failed',
          reason: { ruleId: 'RB-FAILED', text: 'The object could not be recycled: ' + errText(e) }
        });
      }
    }
    return out;
  }
}

/** WS-H seam. */
export function createRollbackExecutor(): IRollbackExecutor {
  return new RollbackExecutor();
}
