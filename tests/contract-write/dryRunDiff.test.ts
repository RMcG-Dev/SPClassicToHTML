/**
 * buildDryRunDiff (W5): reads only, per-item action, summaries, content hash, totals.
 */
import { stableHash } from '../../src/contracts';
import { buildDryRunDiff } from '../../src/engine/write/provider/dryRunDiff';
import { MockWriteProvider } from '../../src/engine/write/provider/MockWriteProvider';
import { ORIGINALS, OTHER, TARGET, pageRequest, safetyConfig } from './support/writeProviderContract';
import { CONTRACTS_VERSION_PLACEHOLDER, type IRollbackManifest, type IWaveItem, waveItem } from './support/diffFixtures';

function provider(): MockWriteProvider {
  return new MockWriteProvider({ ...safetyConfig(), existingFiles: ORIGINALS, now: () => '2026-12-05T12:00:00Z' });
}

const now = (): string => '2026-12-05T13:00:00Z';

function spyWrites(p: MockWriteProvider): jest.SpyInstance[] {
  return [jest.spyOn(p, 'createModernPage'), jest.spyOn(p, 'uploadFile'), jest.spyOn(p, 'recycleCreated')];
}

describe('buildDryRunDiff', () => {
  it('plans create, skip-exists and refuse, and never calls a write method', async () => {
    const p = provider();
    const spies = spyWrites(p);
    const items: IWaveItem[] = [
      waveItem('Welcome'),
      waveItem('Team-News'), // Team-News-modern.aspx exists already
      waveItem('Remote', { targetWebUrl: OTHER, targetFolderServerRelativeUrl: '/sites/other/SitePages' })
    ];
    const diff = await buildDryRunDiff({ runId: 'run-1', waveId: 'wave-1', items, now }, p);
    expect(diff.entries.map((e) => e.action)).toEqual(['create', 'skip-exists', 'refuse']);
    expect(diff.entries[2].refusal).toBe('outside-allow-list');
    expect(diff.totals).toEqual({ create: 1, skip: 1, refuse: 1 });
    expect(diff.generatedAt).toBe('2026-12-05T13:00:00Z');
    expect(diff.runId).toBe('run-1');
    expect(diff.waveId).toBe('wave-1');
    expect(diff.id).toMatch(/^diff-[0-9a-f]{8}$/);
    spies.forEach((s) => expect(s).not.toHaveBeenCalled());
    expect(p.getOperationLog()).toEqual([]);
    expect(p.mutatedPaths()).toEqual([]);
  });

  it('summarises sections, mapped and unmapped web parts, and hashes the exact content', async () => {
    const item = waveItem('Welcome');
    const diff = await buildDryRunDiff({ runId: 'r', waveId: 'w', items: [item], now }, provider());
    const e = diff.entries[0];
    expect(e.targetUrl).toBe(TARGET + '/SitePages/Welcome-modern.aspx');
    expect(e.targetFileName).toBe('Welcome-modern.aspx');
    expect(e.sourceUrl).toBe(TARGET + '/SitePages/Welcome.aspx');
    expect(e.sourceTitle).toBe('Welcome');
    expect(e.pageFindingId).toBe(item.page.id);
    expect(e.sections).toEqual([
      { layout: 'TwoColumn', columns: 2, textControls: 1, webParts: ['Image'] },
      { layout: 'OneColumn', columns: 1, textControls: 1, webParts: [] }
    ]);
    expect(e.mappedWebParts).toEqual([
      { source: 'wiki-text', target: 'Text', fidelity: 'exact' },
      { source: 'ImageWebPart', target: 'Image', fidelity: 'close' }
    ]);
    // Item-level and plan-level unmapped entries, de-duplicated, never dropped.
    expect(e.unmapped.map((u) => u.source)).toEqual(['ScriptEditorWebPart', 'XmlWebPart']);
    expect(e.contentHash).toBe(stableHash(JSON.stringify(item.content)));
    expect(e.notes).toEqual(item.conversionNotes);
  });

  it('is deterministic: the same input gives the same id; different content gives a different id', async () => {
    const a = await buildDryRunDiff({ runId: 'r', waveId: 'w', items: [waveItem('Welcome')], now }, provider());
    const b = await buildDryRunDiff({ runId: 'r', waveId: 'w', items: [waveItem('Welcome')], now }, provider());
    expect(b.id).toBe(a.id);
    const changed = waveItem('Welcome');
    changed.content.title = 'Changed';
    const c = await buildDryRunDiff({ runId: 'r', waveId: 'w', items: [changed], now }, provider());
    expect(c.id).not.toBe(a.id);
  });

  it('skip-already-converted when an earlier manifest created the same object, skip-exists when the UniqueId differs', async () => {
    const p = provider();
    const created = await p.createModernPage(pageRequest());
    const manifest: IRollbackManifest = {
      schema: 'classic-to-html-pages/rollback-manifest',
      contractsVersion: CONTRACTS_VERSION_PLACEHOLDER,
      runId: 'run-0',
      generatedAt: '2026-12-01T00:00:00Z',
      label: 'keep in-tenant',
      entries: [{ ...created, runId: 'run-0' }]
    };
    const spies = spyWrites(p);
    const diff = await buildDryRunDiff({ runId: 'r', waveId: 'w', items: [waveItem('Welcome')], previousManifest: manifest, now }, p);
    expect(diff.entries[0].action).toBe('skip-already-converted');
    const other = { ...manifest, entries: [{ ...manifest.entries[0], uniqueId: 'someone-else' }] };
    const diff2 = await buildDryRunDiff({ runId: 'r', waveId: 'w', items: [waveItem('Welcome')], previousManifest: other, now }, p);
    expect(diff2.entries[0].action).toBe('skip-exists');
    // A recycled earlier page no longer exists: create again.
    await p.recycleCreated(created);
    const diff3 = await buildDryRunDiff({ runId: 'r', waveId: 'w', items: [waveItem('Welcome')], previousManifest: manifest, now }, p);
    expect(diff3.entries[0].action).toBe('create');
    spies.slice(0, 2).forEach((s) => expect(s).not.toHaveBeenCalled());
    expect(spies[2]).toHaveBeenCalledTimes(1); // only the test's own recycle above
  });

  it('refuses unsafe content, bad names and off-tenant targets; skips a duplicate target in the same wave', async () => {
    const unsafe = waveItem('Unsafe');
    unsafe.content.sections[0].columns[0].controls = [{ type: 'text', html: '<img src=x onerror=alert(1)>' }];
    const badName = waveItem('Bad', { targetFileName: '../Home.aspx' });
    const offTenant = waveItem('Off', { targetWebUrl: 'https://fabrikam.example.com/sites/target' });
    const http = waveItem('Http', { targetWebUrl: 'http://contoso.sharepoint.com/sites/target' });
    const diff = await buildDryRunDiff(
      { runId: 'r', waveId: 'w', items: [unsafe, badName, offTenant, http, waveItem('Welcome'), waveItem('Welcome')], now },
      provider()
    );
    expect(diff.entries.map((e) => [e.action, e.refusal])).toEqual([
      ['refuse', 'unsafe-content'],
      ['refuse', 'invalid-request'],
      ['refuse', 'outside-allow-list'],
      ['refuse', 'outside-allow-list'],
      ['create', undefined],
      ['skip-exists', undefined]
    ]);
    expect(diff.totals).toEqual({ create: 1, skip: 1, refuse: 4 });
  });

  it('propagates a read failure (the caller retries the diff) instead of guessing', async () => {
    const p = provider();
    jest.spyOn(p, 'getFileState').mockRejectedValue(new Error('throttled'));
    await expect(buildDryRunDiff({ runId: 'r', waveId: 'w', items: [waveItem('Welcome')], now }, p)).rejects.toThrow('throttled');
  });
});
