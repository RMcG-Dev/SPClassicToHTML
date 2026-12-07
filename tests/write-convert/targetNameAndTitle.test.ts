/**
 * Live-run defects (Round 3): target names with spaces and page titles that carry the file name.
 * SharePoint names a new modern page from its title with spaces turned into hyphens, so the planned
 * name, the dry-run existence check, the created page and the rollback manifest must all agree.
 */
import { CONTRACTS_VERSION, type IRollbackManifest } from '../../src/contracts';
import { proposeTargetName } from '../../src/engine/convert';
import { buildDryRunDiff } from '../../src/engine/write';
import { targetFileName } from '../../src/engine/write/convert';
import { RUN, SITE, build, page, provider } from './helpers';

const NOW = (): string => '2026-12-05T00:00:00Z';

describe('target names follow SharePoint page naming (spaces become hyphens)', () => {
  it.each([
    ['How%20To%20Use%20This%20Library.aspx', 'How-To-Use-This-Library-modern.aspx'],
    ['Team%20%20News.aspx', 'Team-News-modern.aspx'],
    ['A%20-%20B.aspx', 'A-B-modern.aspx'],
    ['%20Padded%20.aspx', 'Padded-modern.aspx'],
    ['Tab%09and%20space.aspx', 'Tab-and-space-modern.aspx']
  ])('%s -> %s (plan and wave item agree)', (name, expected) => {
    const p = page({ pageType: 'WikiPage' }, name);
    expect(targetFileName(p)).toBe(expected);
    expect(proposeTargetName(p)).toBe(expected);
    expect(build(p, { authoredHtml: '<p>x</p>' }).plan.proposedTargetName).toBe(expected);
  });

  it('keeps the length cap without a trailing hyphen', () => {
    const n = targetFileName(page({ pageType: 'WikiPage' }, 'word%20'.repeat(40) + '.aspx'));
    expect(n.length).toBeLessThanOrEqual(128);
    expect(n).not.toMatch(/\s/);
    expect(n).toMatch(/[^-]-modern\.aspx$/);
  });

  it('a second dry run skips the page when the hyphenated page already exists (W7)', async () => {
    const item = build(page({ pageType: 'WikiPage' }, 'How%20To%20Use%20This%20Library.aspx'), { authoredHtml: '<p>x</p>' });
    const created = item.targetFolderServerRelativeUrl + '/How-To-Use-This-Library-modern.aspx';
    const writer = provider({ existingFiles: { [created]: 'created by the first wave' } });

    const diff = await buildDryRunDiff({ runId: RUN, waveId: 'wave-2', items: [item], now: NOW }, writer);
    expect(diff.entries[0].targetFileName).toBe('How-To-Use-This-Library-modern.aspx');
    expect(diff.entries[0].action).toBe('skip-exists');
    expect(diff.totals.create).toBe(0);

    const state = await writer.getFileState(item.targetWebUrl, created);
    const manifest: IRollbackManifest = {
      schema: 'classic-to-html-pages/rollback-manifest',
      contractsVersion: CONTRACTS_VERSION,
      runId: RUN,
      generatedAt: NOW(),
      label: 'keep in-tenant',
      entries: [
        {
          kind: 'modern-page',
          siteUrl: SITE,
          webUrl: SITE,
          url: 'https://contoso.sharepoint.com' + created,
          serverRelativeUrl: created,
          uniqueId: String(state.uniqueId),
          createdAt: NOW(),
          version: '0.1',
          modifiedAt: NOW(),
          published: false,
          runId: RUN,
          waveId: 'wave-1'
        }
      ]
    };
    const again = await buildDryRunDiff({ runId: RUN, waveId: 'wave-2', items: [item], previousManifest: manifest, now: NOW }, writer);
    expect(again.entries[0].action).toBe('skip-already-converted');
  });
});

describe('page title drops a trailing .aspx', () => {
  it.each([
    ['Seed-Wiki.aspx', 'Seed-Wiki'],
    ['Seed-TwoColumns.ASPX', 'Seed-TwoColumns'],
    ['Team handbook', 'Team handbook'],
    ['Notes about .aspx files', 'Notes about .aspx files']
  ])('%s -> %s', (title, expected) => {
    const item = build(page({ pageType: 'WikiPage', title }, 'Seed-Wiki.aspx'), { authoredHtml: '<p>x</p>' });
    expect(item.content.title).toBe(expected);
  });

  it('falls back to the file-name stem when the title is only the extension', () => {
    const item = build(page({ pageType: 'WikiPage', title: '.aspx' }, 'Seed-Wiki.aspx'), { authoredHtml: '<p>x</p>' });
    expect(item.content.title).toBe('Seed-Wiki');
  });
});
