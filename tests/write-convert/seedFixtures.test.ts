/**
 * The converter over real scanner output: the classic seed fixtures (fixtures/classic/seed) are
 * scanned with the Round 1 scanner (in-memory fake provider), planned, then converted.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { IClassicPageFinding, ISiteScanResult } from '../../src/contracts';
import { buildConversionPlan } from '../../src/engine/convert';
import { findUnsafeHtml } from '../../src/engine/write/guard';
import { SCRIPT_PLACEHOLDER_TEXT, WEB_PART_IDS, buildWaveItem } from '../../src/engine/write/convert';
import { FakeProvider } from '../classic/support/fakeProvider';
import { scan } from '../classic/support/context';
import { parser, texts, webParts } from './helpers';

const CONTENT = path.join(__dirname, '..', '..', 'fixtures', 'classic', 'seed', 'content');
const read = (f: string): string => fs.readFileSync(path.join(CONTENT, f), 'utf8');

describe('converter over the classic seed fixtures', () => {
  let result: ISiteScanResult;
  beforeAll(async () => {
    result = await scan(FakeProvider.load('seed/seed-site.json'));
  });
  const find = (end: string): IClassicPageFinding =>
    result.classicPages.filter((p) =>
      (p.location.serverRelativeUrl || '').toLowerCase().endsWith(end.toLowerCase())
    )[0];
  const convert = (end: string, authored?: string): ReturnType<typeof buildWaveItem> => {
    const p = find(end);
    const plan = buildConversionPlan(p, result.scriptCustomisations);
    return buildWaveItem(p, plan, result.scriptCustomisations, {
      runId: 'run-seed',
      parser,
      authoredHtml: authored
    });
  };

  it('Home wiki: heading text then the embedded document library as a List web part', () => {
    const item = convert('/SitePages/Home.aspx', read('home-wiki.html'));
    const t = texts(item.content);
    expect(t[1]).toContain('<h2>Welcome to the Classic Seed site</h2>');
    const list = webParts(item.content)[0];
    expect(list.webPartId).toBe(WEB_PART_IDS.list);
    expect(list.properties.selectedListId).toBe('a1000000-0000-4000-8000-000000000101');
    expect(item.targetFileName).toBe('Home-modern.aspx');
    expect(item.targetFolderServerRelativeUrl).toBe('/sites/ClassicSeed/SitePages');
  });

  it('Seed wiki: text, re-referenced image, link', () => {
    const item = convert('/SitePages/Seed-Wiki.aspx', read('seed-wiki.html'));
    const img = webParts(item.content).filter((w) => w.webPartId === WEB_PART_IDS.image)[0];
    expect(img.properties.imageSource).toBe('/sites/ClassicSeed/SiteAssets/seed-logo.png');
    expect(texts(item.content)[1]).toContain(
      'href="https://contoso.sharepoint.com/sites/ClassicSeed/Shared%20Documents/Seed-WebPartPage.aspx"'
    );
  });

  it('script pages: the Script Editor is a placeholder and unmapped', () => {
    ['/SitePages/Seed-ScriptStatic.aspx', '/SitePages/Seed-ScriptRest.aspx'].forEach((u) => {
      const item = convert(u, read('s5-wiki.html'));
      expect(texts(item.content).some((h) => h.indexOf(SCRIPT_PLACEHOLDER_TEXT) >= 0)).toBe(true);
      expect(item.unmapped.length).toBeGreaterThan(0);
    });
  });

  it('CEWP page linked to a file that carries script: script placeholder, nothing copied', () => {
    const item = convert('/SitePages/Seed-CEWP.aspx', read('s7-wiki.html'));
    expect(item.unmapped.map((u) => u.reason.ruleId)).toEqual(['CONV-SCRIPT']);
    expect(texts(item.content).some((h) => h.indexOf(SCRIPT_PLACEHOLDER_TEXT) >= 0)).toBe(true);
  });

  it('publishing page and blog post convert with their authored fields', () => {
    const pub = convert('/publishing/Pages/Seed-Publishing.aspx', read('publishing-content.html'));
    expect(pub.content.sections[1].layout).toBe('OneThirdLeftColumn');
    expect(pub.targetFolderServerRelativeUrl).toBe('/sites/ClassicSeed/publishing/SitePages');
    const blog = convert('/blog/Lists/Posts/1_.000', read('blog-post.html'));
    expect(blog.targetFileName).toBe('Seed-blog-post-modern.aspx');
    expect(texts(blog.content)[1]).toContain('<em>seed blog post</em>');
  });

  it('Summary Links on the publishing welcome page has no items available: placeholder and unmapped', () => {
    const item = convert('/publishing/Pages/default.aspx', read('publishing-welcome-content.html'));
    expect(item.unmapped.map((u) => u.reason.ruleId)).toContain('CONV-LINKS-MISSING');
  });

  it('every seed page converts to guard-safe content', () => {
    result.classicPages.forEach((p) => {
      const plan = buildConversionPlan(p, result.scriptCustomisations);
      const item = buildWaveItem(p, plan, result.scriptCustomisations, {
        runId: 'r',
        parser,
        authoredHtml: '<p>x</p>'
      });
      texts(item.content).forEach((h) => expect(findUnsafeHtml(h)).toBeUndefined());
      expect(item.targetFileName).toMatch(/^[^\\/:*?"<>|#%]+-modern\.aspx$/);
    });
  });
});
