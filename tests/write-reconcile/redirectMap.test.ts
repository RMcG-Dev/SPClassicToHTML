import * as fs from 'fs';
import * as path from 'path';
import Ajv from 'ajv';
import type { IRedirectMap } from '../../src/contracts';
import {
  NO_AUTOMATIC_REDIRECTS,
  buildRedirectMap,
  normalisePageUrl,
  writeInboundLinksCsv,
  writeRedirectMapCsv,
  writeRedirectMapJson
} from '../../src/engine/write/reconcile';
import { SITE, loadPages, makeRun } from './helpers';

const NOW = '2026-12-02T00:00:00Z';
const schemaDir = path.join(__dirname, '../../src/contracts/schemas');

function validator(name: string): ReturnType<Ajv['compile']> {
  const ajv = new Ajv({ strict: false, allErrors: true });
  return ajv.compile(JSON.parse(fs.readFileSync(path.join(schemaDir, name + '.schema.json'), 'utf8')));
}

describe('normalisePageUrl', () => {
  it('lower-cases host and path, strips the fragment, decodes %20 and keeps only ?ID=', () => {
    expect(normalisePageUrl('https://CONTOSO.sharepoint.com/sites/A/SitePages/Team%20News.aspx#x')).toBe(
      'https://contoso.sharepoint.com/sites/a/sitepages/team news.aspx'
    );
    expect(normalisePageUrl('https://contoso.sharepoint.com/b/Lists/Posts/Post.aspx?Source=x&ID=3')).toBe(
      'https://contoso.sharepoint.com/b/lists/posts/post.aspx?id=3'
    );
    expect(normalisePageUrl('https://contoso.sharepoint.com/a/')).toBe('https://contoso.sharepoint.com/a');
    expect(normalisePageUrl('https://contoso.sharepoint.com/%E0%A4%A')).toBe('https://contoso.sharepoint.com/%e0%a4%a');
    // Hostile test data only; never executed.
    // eslint-disable-next-line no-script-url
    expect(normalisePageUrl('javascript:alert(1)')).toBeUndefined();
    expect(normalisePageUrl('not a url')).toBeUndefined();
  });
});

describe('buildRedirectMap', () => {
  it('lists created and already-converted pages, and the inbound links to update', async () => {
    const run = await makeRun();
    const map = buildRedirectMap(run, loadPages(), NOW);
    expect(map.schema).toBe('classic-to-html-pages/redirect-map');
    expect(map.generatedAt).toBe(NOW);
    expect(map.entries.map((e) => [e.oldUrl, e.newUrl])).toEqual([
      [SITE + '/SitePages/Team News.aspx', SITE + '/SitePages/Team News-modern.aspx'],
      [SITE + '/blog/Lists/Posts/Post.aspx?ID=3', SITE + '/blog/SitePages/Welcome-post-modern.aspx']
    ]);
    expect(map.entries[0]).toEqual(expect.objectContaining({ pageFindingId: 'cp-news', runId: 'run-1', waveId: 'wave-1' }));
    // Created entries take the creation time; the already-converted one falls back to the wave end.
    expect(map.entries[1].createdAt).toBe('2026-12-01T10:05:00Z');

    expect(map.inboundLinks.map((l) => [l.fromPageFindingId, l.linksTo, l.replaceWith])).toEqual([
      ['cp-home', 'https://CONTOSO.sharepoint.com/sites/intranet/SitePages/Team%20News.aspx#latest', SITE + '/SitePages/Team News-modern.aspx'],
      ['cp-home', SITE + '/blog/Lists/Posts/Post.aspx?ID=3&Source=home', SITE + '/blog/SitePages/Welcome-post-modern.aspx'],
      ['cp-policies', SITE + '/SitePages/Team%20News.aspx', SITE + '/SitePages/Team News-modern.aspx']
    ]);
    expect(map.inboundLinks[0].fromPageUrl).toBe(SITE + '/SitePages/Home.aspx');
    expect(map.notes.map((n) => n.text)).toContain(NO_AUTOMATIC_REDIRECTS);
    expect(map.notes.map((n) => n.text).join(' ')).toContain('5 scanned classic page(s)');
  });

  it('never lists refused, failed or not-started pages, and handles no scanned pages', async () => {
    const run = await makeRun();
    const map = buildRedirectMap(run, [], NOW);
    expect(map.entries.map((e) => e.pageFindingId)).toEqual(['cp-news', 'cp-blog-3']);
    expect(map.inboundLinks).toEqual([]);
  });

  it('validates against RedirectMap.schema.json and round-trips through JSON', async () => {
    const map = buildRedirectMap(await makeRun(), loadPages(), NOW);
    const json = writeRedirectMapJson(map);
    const back = JSON.parse(json) as IRedirectMap;
    expect(back).toEqual(map);
    const validate = validator('RedirectMap');
    expect(validate(back)).toBe(true);
    expect(Object.keys(back)).toEqual(['schema', 'contractsVersion', 'runId', 'generatedAt', 'entries', 'inboundLinks', 'notes']);
    expect(json).toContain('\n  "schema"');
  });

  it('reconciliation results validate against ReconciliationResult.schema.json', async () => {
    const run = await makeRun();
    const rec = run.waves[0].results[0].reconciliation;
    const validate = validator('ReconciliationResult');
    expect(validate(JSON.parse(JSON.stringify(rec)))).toBe(true);
  });
});

describe('redirect map CSV', () => {
  it('writes entries and inbound links as RFC 4180 CSV (snapshot)', async () => {
    const map = buildRedirectMap(await makeRun(), loadPages(), NOW);
    const csv = writeRedirectMapCsv(map);
    expect(csv.charAt(0)).toBe('﻿');
    expect(csv.split('\r\n')[0]).toBe('﻿old_url,new_url,page_id,run_id,wave_id,created_at');
    expect(csv).toMatchSnapshot('entries');
    const inbound = writeInboundLinksCsv(map);
    expect(inbound.split('\r\n')[0]).toBe('﻿from_page_url,from_page_id,links_to,replace_with');
    expect(inbound).toMatchSnapshot('inbound');
  });

  it('neutralises formula injection and quotes commas, quotes and line breaks', () => {
    const hostile = ["=cmd|' /C calc'!A0", '+1', '-2', '@SUM(1)', '\tx', '\ry', 'a,b', 'say "hi"', 'line\nbreak'];
    const map: IRedirectMap = {
      schema: 'classic-to-html-pages/redirect-map',
      contractsVersion: '2.0.0',
      runId: 'r',
      generatedAt: NOW,
      entries: hostile.map((h) => ({ oldUrl: h, newUrl: h, pageFindingId: h, runId: h, waveId: h, createdAt: h })),
      inboundLinks: hostile.map((h) => ({ fromPageUrl: h, fromPageFindingId: h, linksTo: h, replaceWith: h })),
      notes: []
    };
    [writeRedirectMapCsv(map), writeInboundLinksCsv(map)].forEach((csv) => {
      const body = csv.slice(1);
      expect(body).toContain("'=cmd|' /C calc'!A0");
      expect(body).not.toMatch(/(^|,)[=+\-@]/m);
      expect(body).toContain("'+1");
      expect(body).toContain("'-2");
      expect(body).toContain("'@SUM(1)");
      expect(body).toContain('"\'\ry"');
      expect(body).toContain('"a,b"');
      expect(body).toContain('"say ""hi"""');
      expect(body).toContain('"line\nbreak"');
    });
  });
});
