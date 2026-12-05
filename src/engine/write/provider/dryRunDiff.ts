/**
 * Dry-run diff (W5): what a wave WOULD do, built from reads only. The provider is used solely for
 * isAllowedTarget and getFileState; no write method is ever called (a test spies on them).
 * The approval of a wave binds to the diff id and to each entry's contentHash.
 */
import {
  type BuildDryRunDiff,
  type IDiffSectionSummary,
  type IDryRunDiffEntry,
  type IReason,
  type IRollbackManifest,
  type IWaveItem,
  type IWritableSharePointProvider,
  type WriteRefusalReason,
  isWriteRefusedError,
  stableHash
} from '../../../contracts';
import { originOf } from '../../shared';
import { assertSafeFileName, findUnsafeHtml } from '../guard';

function sectionsOf(item: IWaveItem): IDiffSectionSummary[] {
  return (item.content.sections || []).map((s) => {
    let textControls = 0;
    const webParts: string[] = [];
    s.columns.forEach((c) =>
      c.controls.forEach((ctl) => {
        if (ctl.type === 'text') textControls++;
        else webParts.push(ctl.name);
      })
    );
    return { layout: s.layout, columns: s.columns.length, textControls, webParts };
  });
}

function mappedOf(item: IWaveItem): IDryRunDiffEntry['mappedWebParts'] {
  const out: IDryRunDiffEntry['mappedWebParts'] = [];
  (item.plan.sections || []).forEach((s) =>
    s.columns.forEach((c) =>
      c.webParts.forEach((w) => {
        if (w.fidelity !== 'none') out.push({ source: w.source, target: w.target, fidelity: w.fidelity });
      })
    )
  );
  return out;
}

/** Item unmapped list plus any plan-level unmapped entry it does not already carry (never dropped). */
function unmappedOf(item: IWaveItem): IDryRunDiffEntry['unmapped'] {
  const out = (item.unmapped || []).slice();
  const seen = out.map((u) => u.source + '|' + u.reason.ruleId);
  (item.plan.unmapped || []).forEach((u) => {
    const k = u.source + '|' + u.reason.ruleId;
    if (seen.indexOf(k) < 0) {
      seen.push(k);
      out.push(u);
    }
  });
  return out;
}

function unsafeIn(item: IWaveItem): string | undefined {
  for (const s of item.content.sections || []) {
    for (const c of s.columns) {
      for (const ctl of c.controls) {
        const bad =
          ctl.type === 'text'
            ? findUnsafeHtml(ctl.html)
            : Object.keys((ctl.serverProcessedContent && ctl.serverProcessedContent.htmlStrings) || {})
                .map((k) => findUnsafeHtml(String(((ctl.serverProcessedContent || {}).htmlStrings || {})[k])))
                .filter((x) => !!x)[0];
        if (bad) return bad;
      }
    }
  }
  return undefined;
}

function alreadyConverted(manifest: IRollbackManifest | undefined, serverRelativeUrl: string, uniqueId: string | undefined): boolean {
  if (!manifest || !uniqueId) return false;
  const path = serverRelativeUrl.toLowerCase();
  const id = uniqueId.replace(/[{}]/g, '').toLowerCase();
  return manifest.entries.some(
    (e) => e.serverRelativeUrl.toLowerCase() === path && e.uniqueId.replace(/[{}]/g, '').toLowerCase() === id
  );
}

async function entryFor(
  item: IWaveItem,
  provider: IWritableSharePointProvider,
  previousManifest: IRollbackManifest | undefined,
  targetsSeen: string[]
): Promise<IDryRunDiffEntry> {
  const folder = String(item.targetFolderServerRelativeUrl || '').replace(/\/+$/, '');
  const targetPath = folder + '/' + item.targetFileName;
  const targetUrl = (originOf(item.targetWebUrl) || '') + targetPath;
  const notes: IReason[] = (item.conversionNotes || []).slice();
  const entry: IDryRunDiffEntry = {
    pageFindingId: item.page.id,
    sourceUrl: item.page.location.pageUrl || item.plan.sourcePageUrl,
    targetUrl,
    targetFileName: item.targetFileName,
    action: 'create',
    sections: sectionsOf(item),
    mappedWebParts: mappedOf(item),
    unmapped: unmappedOf(item),
    notes,
    contentHash: stableHash(JSON.stringify(item.content))
  };
  if (item.page.title !== undefined) entry.sourceTitle = item.page.title;

  const refuse = (reason: WriteRefusalReason, text: string): IDryRunDiffEntry => {
    entry.action = 'refuse';
    entry.refusal = reason;
    notes.push({ ruleId: 'DIFF-REFUSE', text });
    return entry;
  };

  if (!provider.isAllowedTarget(item.targetWebUrl) || !provider.isAllowedTarget(targetUrl)) {
    return refuse('outside-allow-list', 'The target is outside the allow-list for this run; nothing will be written.');
  }
  if (folder.charAt(0) !== '/') return refuse('invalid-request', 'The target folder is not a server-relative URL.');
  try {
    assertSafeFileName(item.targetFileName, ['aspx']);
  } catch {
    return refuse('invalid-request', 'The target file name is not allowed.');
  }
  const bad = unsafeIn(item);
  if (bad) return refuse('unsafe-content', 'The prepared content contains a ' + bad + '; it will not be written.');

  const key = targetUrl.toLowerCase();
  if (targetsSeen.indexOf(key) >= 0) {
    entry.action = 'skip-exists';
    notes.push({ ruleId: 'DIFF-DUPLICATE', text: 'Another page in this wave uses the same target name; this one will be skipped.' });
    return entry;
  }
  targetsSeen.push(key);

  try {
    const state = await provider.getFileState(item.targetWebUrl, targetPath);
    if (state.exists) {
      if (alreadyConverted(previousManifest, targetPath, state.uniqueId)) {
        entry.action = 'skip-already-converted';
        notes.push({ ruleId: 'DIFF-ALREADY', text: 'An earlier run already created this page; nothing will be written.' });
      } else {
        entry.action = 'skip-exists';
        notes.push({ ruleId: 'DIFF-EXISTS', text: 'A page with this name already exists; it will not be overwritten.' });
      }
    }
  } catch (e) {
    if (isWriteRefusedError(e)) return refuse(e.reason, e.message);
    throw e;
  }
  return entry;
}

export const buildDryRunDiff: BuildDryRunDiff = async (input, provider) => {
  const entries: IDryRunDiffEntry[] = [];
  const seen: string[] = [];
  // Sequential on purpose: a small number of reads, in a predictable order.
  for (const item of input.items) {
    entries.push(await entryFor(item, provider, input.previousManifest, seen));
  }
  const totals = { create: 0, skip: 0, refuse: 0 };
  entries.forEach((e) => {
    if (e.action === 'create') totals.create++;
    else if (e.action === 'refuse') totals.refuse++;
    else totals.skip++;
  });
  const fingerprint = entries.map((e) => e.targetUrl.toLowerCase() + '|' + e.action + '|' + e.contentHash).join('\n');
  return {
    id: 'diff-' + stableHash(input.runId + '|' + input.waveId + '|' + fingerprint),
    runId: input.runId,
    waveId: input.waveId,
    generatedAt: input.now(),
    entries,
    totals
  };
};
