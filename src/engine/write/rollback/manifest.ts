/**
 * Rollback manifest (W6): every object a run created, from the wave operation logs. Includes the
 * drafts SharePoint saved under another name (a 'name-changed-by-server' refusal still created an
 * object). Labelled 'keep in-tenant' (A10). Pure.
 */
import {
  type BuildRollbackManifest,
  CONTRACTS_VERSION,
  type IConversionRun,
  type IConversionWave,
  type IRollbackEntry,
  type IRollbackManifest
} from '../../../contracts';

function key(uniqueId: string, url: string): string {
  return (uniqueId || '').replace(/[{}]/g, '').toLowerCase() + '|' + (url || '').toLowerCase();
}

function entriesOf(
  run: IConversionRun,
  wave: IConversionWave,
  seen: Record<string, true>,
  out: IRollbackEntry[]
): void {
  const add = (created: IRollbackEntry): void => {
    const k = key(created.uniqueId, created.url);
    if (seen[k]) return;
    seen[k] = true;
    out.push(created);
  };
  (wave.operations || []).forEach((op) => {
    if (!op.created) return;
    if (op.status !== 'succeeded' && !(op.status === 'refused' && op.refusal === 'name-changed-by-server'))
      return;
    if (op.kind !== 'create-page' && op.kind !== 'upload-file') return;
    add({
      ...op.created,
      runId: op.runId || run.runId,
      waveId: op.waveId || wave.waveId,
      sourceUrl: op.sourceUrl
    });
  });
  // Results carry the same objects; include any the operation copy lacks (defensive, de-duplicated).
  (wave.results || []).forEach((res) => {
    if (res.created) add({ ...res.created, runId: run.runId, waveId: wave.waveId, sourceUrl: res.sourceUrl });
  });
}

export const buildRollbackManifest: BuildRollbackManifest = (
  run: IConversionRun,
  waveId: string | undefined,
  now: string
): IRollbackManifest => {
  const waves = (run.waves || []).filter((w) => waveId === undefined || w.waveId === waveId);
  const seen: Record<string, true> = {};
  const entries: IRollbackEntry[] = [];
  waves.forEach((w) => entriesOf(run, w, seen, entries));
  const manifest: IRollbackManifest = {
    schema: 'classic-to-html-pages/rollback-manifest',
    contractsVersion: CONTRACTS_VERSION,
    runId: run.runId,
    generatedAt: now,
    label: 'keep in-tenant',
    entries
  };
  if (waveId !== undefined) manifest.waveId = waveId;
  return manifest;
};
