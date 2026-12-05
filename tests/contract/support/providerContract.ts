/**
 * The ONE provider contract suite. Every ISharePointProvider implementation must pass it.
 * It is run against MockProvider and against LiveProvider over the fake REST server, with
 * the same IMockTenant, so both providers are held to identical observable behaviour.
 */
import {
  isProviderError,
  type IListItemRecord,
  type IPage,
  type IPageRequest,
  type ISharePointProvider,
  type ProviderError
} from '../../../src/contracts';
import { HTML_PAGES_FEATURE_ID, PUBLISHING_SITE_FEATURE_ID } from '../../../src/engine/shared';
import { utf8ByteLength } from '../../../src/engine/providers/text';
import type { IMockFaults, IMockTenant } from '../../../src/engine/providers/mock/types';
import { createContractTenant, T } from './contractTenant';

export interface IContractProviderOptions {
  faults?: IMockFaults;
  searchStartRowLimit?: number;
}

export type ProviderFactory = (
  tenant: IMockTenant,
  options?: IContractProviderOptions
) => ISharePointProvider;

async function collectAll<T>(
  fetch: (page: IPageRequest) => Promise<IPage<T>>,
  pageSize: number
): Promise<{ items: T[]; pages: IPage<T>[] }> {
  const items: T[] = [];
  const pages: IPage<T>[] = [];
  let continuation: string | undefined;
  for (let guard = 0; guard < 100; guard++) {
    const page = await fetch({ pageSize, continuation });
    pages.push(page);
    page.items.forEach((i) => items.push(i));
    continuation = page.continuation;
    if (!continuation) break;
  }
  return { items, pages };
}

async function errorOf(p: Promise<unknown>): Promise<ProviderError> {
  try {
    await p;
  } catch (e) {
    if (isProviderError(e)) return e;
    throw e;
  }
  throw new Error('Expected a ProviderError');
}

/**
 * Optional view of the HTTP requests a provider sent (LiveProvider over the fake server only),
 * so the suite can prove that an over-limit file was never downloaded.
 */
export type RequestLog = (provider: ISharePointProvider) => string[] | undefined;

export function runProviderContract(name: string, factory: ProviderFactory, requestLog?: RequestLog): void {
  describe('ISharePointProvider contract: ' + name, () => {
    const make = (options?: IContractProviderOptions): ISharePointProvider =>
      factory(createContractTenant(), options);

    describe('getCurrentUser', () => {
      it('returns the signed-in user and never claims tenant admin', async () => {
        const u = await make().getCurrentUser();
        expect(u.displayName).toBe('Adele Vance');
        expect(u.login).toBe('adele@contoso.example');
        expect(u.isTenantAdmin).toBeUndefined();
      });
    });

    describe('searchSites', () => {
      it('finds readable, crawled site collections only (security trimming, NoCrawl)', async () => {
        const all = await collectAll((p) => make().searchSites({ includeSubwebs: false }, p), 50);
        expect(all.items.map((h) => h.url)).toEqual([T.classic, T.publishing, T.visitor, T.classic2]);
        expect(all.items.every((h) => !h.isSubweb)).toBe(true);
        expect(all.items[0]).toEqual(
          expect.objectContaining({
            url: T.classic,
            siteUrl: T.classic,
            title: 'Classic',
            webTemplate: 'STS'
          })
        );
        expect(all.items[1].webTemplate).toBe('CMSPUBLISHING');
      });

      it('includes subwebs when asked and restricts by site URL, path-segment aware', async () => {
        const p = make();
        const res = await collectAll(
          (pg) => p.searchSites({ includeSubwebs: true, withinSiteUrls: [T.classic] }, pg),
          50
        );
        expect(res.items.map((h) => h.url)).toEqual([T.classic, T.team, T.deep]);
        expect(res.items.map((h) => h.isSubweb)).toEqual([false, true, true]);
        expect(res.items[2]).toEqual(expect.objectContaining({ siteUrl: T.classic, webTemplate: 'BLOG' }));
      });

      it('pages with continuations and reports the total on the first page', async () => {
        const p = make();
        const single = await collectAll((pg) => p.searchSites({ includeSubwebs: true }, pg), 50);
        const paged = await collectAll((pg) => p.searchSites({ includeSubwebs: true }, pg), 2);
        expect(paged.items).toEqual(single.items);
        expect(paged.pages.length).toBeGreaterThan(2);
        expect(paged.pages[0].totalAvailable).toBe(6);
        expect(paged.pages[paged.pages.length - 1].continuation).toBeUndefined();
      });

      it('switches to DocId paging beyond the StartRow limit without losing or repeating results', async () => {
        const reference = await collectAll((pg) => make().searchSites({ includeSubwebs: true }, pg), 50);
        const p = make({ searchStartRowLimit: 2 });
        const deep = await collectAll((pg) => p.searchSites({ includeSubwebs: true }, pg), 1);
        expect(deep.items).toEqual(reference.items);
        expect(deep.pages.some((pg) => (pg.continuation || '').indexOf('docid:') === 0)).toBe(true);
      });
    });

    describe('searchFiles', () => {
      it('finds files by extension with the selected properties', async () => {
        const res = await collectAll((pg) => make().searchFiles({ extensions: ['html', 'htm'] }, pg), 50);
        expect(res.items.map((h) => h.url)).toEqual([
          'https://contoso.sharepoint.com/sites/classic/SitePages/report.html',
          'https://contoso.sharepoint.com/sites/classic/SitePages/legacy.htm'
        ]);
        expect(res.items[0]).toEqual(
          expect.objectContaining({
            siteUrl: T.classic,
            webUrl: T.classic,
            title: 'Report',
            fileExtension: 'html',
            author: 'Megan Bowen',
            editor: 'Alex Wilber',
            modified: '2026-11-02T00:00:00Z',
            sizeBytes: utf8ByteLength(T.unicodeText)
          })
        );
      });

      it('applies site and path restrictions', async () => {
        const res = await collectAll(
          (pg) =>
            make().searchFiles(
              { extensions: ['aspx'], withinSiteUrls: [T.classic], pathContains: 'SitePages' },
              pg
            ),
          2
        );
        expect(res.items.map((h) => h.url.replace('https://contoso.sharepoint.com', ''))).toEqual([
          '/sites/classic/SitePages/Home.aspx',
          '/sites/classic/SitePages/Empty.aspx',
          "/sites/classic/SitePages/O'Brien notes.aspx",
          '/sites/classic/SitePages/WebParts.aspx',
          '/sites/classic/team/SitePages/Team.aspx',
          '/sites/classic/team/deep/SitePages/Deep.aspx'
        ]);
      });

      it('rejects an empty extension list as invalid', async () => {
        expect((await errorOf(make().searchFiles({ extensions: [] }, { pageSize: 10 }))).kind).toBe(
          'invalid'
        );
      });
    });

    describe('getSite and getWeb', () => {
      it('getSite returns the site collection, also when given a subweb URL', async () => {
        const p = make();
        const expected = {
          id: '10000000-0000-4000-8000-000000000001',
          url: T.classic,
          serverRelativeUrl: '/sites/classic',
          rootWebTemplate: 'STS#0',
          isHubSite: false,
          readOnly: false
        };
        expect(await p.getSite(T.classic)).toEqual(expected);
        expect(await p.getSite(T.team)).toEqual(expected);
      });

      it('getWeb returns web properties and the HTML Field Security allow list when readable', async () => {
        const p = make();
        expect(await p.getWeb(T.classic + '/')).toEqual({
          id: '20000000-0000-4000-8000-000000000001',
          url: T.classic,
          serverRelativeUrl: '/sites/classic',
          title: 'Classic',
          webTemplate: 'STS#0',
          uiVersion: 15,
          masterUrl: '/sites/classic/_catalogs/masterpage/seattle.master',
          customMasterUrl: '/sites/classic/_catalogs/masterpage/custom.master',
          created: '2019-01-01T00:00:00Z',
          lastItemModified: '2026-11-01T00:00:00Z',
          htmlFieldSecurityDomains: ['fabrikam.example', 'cdn.fabrikam.example'],
          welcomePage: '/sites/classic/SitePages/Home.aspx',
          navigationUrls: [
            '/sites/classic/SitePages/Home.aspx',
            T.classic + '/SitePages/WebParts.aspx',
            '/sites/classic/team'
          ]
        });
        const pub = await p.getWeb(T.publishing);
        expect(pub.webTemplate).toBe('CMSPUBLISHING#0');
        expect(pub.htmlFieldSecurityDomains).toBeUndefined();
      });

      it('getWeb leaves the welcome page and navigation undefined when not available (F3)', async () => {
        const team = await make().getWeb(T.team);
        expect(team.welcomePage).toBeUndefined();
        expect(team.navigationUrls).toBeUndefined();
      });

      it('getWeb returns an empty navigation list and a welcome page of a subweb (F3)', async () => {
        const tenant = createContractTenant();
        const teamWeb = (tenant.sites[0].rootWeb.webs || [])[0];
        teamWeb.welcomePage = 'SitePages/Start.aspx';
        teamWeb.navigation = [];
        const w = await factory(tenant).getWeb(T.team);
        expect(w.welcomePage).toBe('/sites/classic/team/SitePages/Start.aspx');
        expect(w.navigationUrls).toEqual([]);
      });

      it('getSubwebs returns direct children only', async () => {
        const p = make();
        expect(
          (await p.getSubwebs(T.classic)).map((w) => [w.url, w.serverRelativeUrl, w.webTemplate])
        ).toEqual([[T.team, '/sites/classic/team', 'STS#0']]);
        expect((await p.getSubwebs(T.team)).map((w) => w.url)).toEqual([T.deep]);
        expect(await p.getSubwebs(T.deep)).toEqual([]);
      });
    });

    describe('features, custom script and HTML pages settings', () => {
      it('getFeatures returns lower-case definition ids per scope', async () => {
        const p = make();
        expect(await p.getFeatures(T.classic, 'site')).toEqual([
          { id: PUBLISHING_SITE_FEATURE_ID, displayName: 'PublishingSite', scope: 'site' }
        ]);
        expect(await p.getFeatures(T.classic, 'web')).toEqual([
          { id: HTML_PAGES_FEATURE_ID, displayName: 'HtmlPages', scope: 'web' }
        ]);
        expect(await p.getFeatures(T.team, 'web')).toEqual([]);
      });

      it('getCustomScriptState infers allowed, blocked and unknown from effective permissions', async () => {
        const p = make();
        expect(await p.getCustomScriptState(T.classic)).toEqual(
          expect.objectContaining({ state: 'allowed', source: 'effective-permissions' })
        );
        expect(await p.getCustomScriptState(T.publishing)).toEqual(
          expect.objectContaining({ state: 'blocked', source: 'effective-permissions' })
        );
        expect(await p.getCustomScriptState(T.visitor)).toEqual(
          expect.objectContaining({ state: 'unknown', source: 'effective-permissions' })
        );
        const denied = await p.getCustomScriptState(T.secret);
        expect(denied).toEqual(expect.objectContaining({ state: 'unknown', source: 'none' }));
        expect(denied.detail).toBeTruthy();
      });

      it('getHtmlPagesSettings follows the HtmlPages feature and degrades to unknown', async () => {
        const p = make();
        const active = await p.getHtmlPagesSettings(T.classic);
        expect(active).toEqual(
          expect.objectContaining({ htmlPagesFeature: 'active', allowHtmlFiles: 'enabled' })
        );
        expect(active.detail).toContain('F-02');
        expect(await p.getHtmlPagesSettings(T.team)).toEqual(
          expect.objectContaining({ htmlPagesFeature: 'inactive', allowHtmlFiles: 'disabled' })
        );
        expect(await p.getHtmlPagesSettings(T.secret)).toEqual(
          expect.objectContaining({ htmlPagesFeature: 'unknown', allowHtmlFiles: 'unknown' })
        );
      });
    });

    describe('lists and items', () => {
      it('getLists returns list metadata', async () => {
        const lists = await make().getLists(T.classic);
        expect(lists.map((l) => l.title)).toEqual(['Site Pages', 'Documents', 'Hidden Catalog']);
        expect(lists[0]).toEqual({
          id: T.sitePagesId,
          title: 'Site Pages',
          baseTemplate: 119,
          baseType: 1,
          rootFolderServerRelativeUrl: '/sites/classic/SitePages',
          itemCount: 6,
          hidden: false,
          contentTypeIds: ['0x010108', '0x01010901']
        });
        expect(lists[2]).toEqual(expect.objectContaining({ hidden: true, baseType: 0, contentTypeIds: [] }));
      });

      it('applies the field-existence rule: missing fields absent, empty fields null', async () => {
        const res = await collectAll(
          (pg) =>
            make().getListItems(
              T.classic,
              T.sitePagesId,
              { fields: ['WikiField', 'NoSuchField', 'HTML_x0020_File_x0020_Type', 'Title', 'bad name;'] },
              pg
            ),
          50
        );
        const byName: Record<string, IListItemRecord> = {};
        res.items.forEach((i) => (byName[i.fileLeafRef] = i));
        const home = res.items[0];
        expect(home.fields).toEqual({
          WikiField: '<p>Hello</p>',
          HTML_x0020_File_x0020_Type: null,
          Title: 'Home'
        });
        expect('NoSuchField' in home.fields).toBe(false);
        const empty = byName['Empty.aspx'];
        expect(empty.fields.WikiField).toBeNull();
        expect(empty.fields.Title).toBeNull();
        expect(empty.title).toBeUndefined();
        const html = byName['report.html'];
        expect('WikiField' in html.fields).toBe(true);
        expect(html.fields.WikiField).toBeNull();
      });

      it('returns the standard file fields', async () => {
        const page = await make().getListItems(T.classic, T.sitePagesId, { fields: [] }, { pageSize: 1 });
        expect(page.items).toEqual([
          {
            id: 1,
            fileRef: '/sites/classic/SitePages/Home.aspx',
            fileLeafRef: 'Home.aspx',
            fileType: 'aspx',
            contentTypeId: '0x010108',
            contentTypeName: 'Wiki Page',
            title: 'Home',
            author: { displayName: 'Megan Bowen', login: 'megan@contoso.example' },
            editor: { displayName: 'Alex Wilber', login: 'alex@contoso.example' },
            created: '2019-01-02T00:00:00Z',
            modified: '2026-10-01T00:00:00Z',
            sizeBytes: utf8ByteLength('<html><body>home</body></html>'),
            fields: {}
          }
        ]);
        expect(page.continuation).toBeDefined();
      });

      it('pages through items with continuations in id order', async () => {
        const p = make();
        const res = await collectAll(
          (pg) => p.getListItems(T.classic, T.sitePagesId, { fields: ['WikiField'] }, pg),
          2
        );
        expect(res.items.map((i) => i.id)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(res.pages.length).toBe(3);
        expect(res.pages[2].continuation).toBeUndefined();
      });

      it('filters by file extension', async () => {
        const res = await collectAll(
          (pg) =>
            make().getListItems(
              T.classic,
              T.sitePagesId,
              { fields: [], fileExtensions: ['html', '.HTM'] },
              pg
            ),
          2
        );
        expect(res.items.map((i) => i.fileLeafRef)).toEqual(['report.html', 'legacy.htm']);
      });

      it('answers not-found for an unknown list and invalid for a non-GUID list id', async () => {
        const p = make();
        expect(
          (
            await errorOf(
              p.getListItems(
                T.classic,
                'bbbbbbbb-0000-4000-8000-000000000000',
                { fields: [] },
                { pageSize: 5 }
              )
            )
          ).kind
        ).toBe('not-found');
        expect(
          (await errorOf(p.getListItems(T.classic, "x') or 1 eq 1", { fields: [] }, { pageSize: 5 }))).kind
        ).toBe('invalid');
      });
    });

    describe('getFileText', () => {
      it('reads the stored text and its UTF-8 size (under the limit: unchanged)', async () => {
        const f = await make().getFileText(T.classic, '/sites/classic/SitePages/report.html', 1000);
        expect(f).toEqual({
          serverRelativeUrl: '/sites/classic/SitePages/report.html',
          text: T.unicodeText,
          truncated: false,
          sizeBytes: utf8ByteLength(T.unicodeText)
        });
        expect(f.notDownloaded).toBeUndefined();
        const exact = await make().getFileText(
          T.classic,
          '/sites/classic/SitePages/report.html',
          utf8ByteLength(T.unicodeText)
        );
        expect(exact.text).toBe(T.unicodeText);
        expect(exact.notDownloaded).toBeUndefined();
      });

      it('does not download a file whose known size is over the limit (F1)', async () => {
        const p = make();
        const f = await p.getFileText(T.classic, '/sites/classic/SitePages/report.html', 9);
        expect(f).toEqual({
          serverRelativeUrl: '/sites/classic/SitePages/report.html',
          text: '',
          truncated: true,
          sizeBytes: utf8ByteLength(T.unicodeText),
          notDownloaded: true
        });
        const zero = await p.getFileText(T.classic, '/sites/classic/SitePages/report.html', 0);
        expect(zero).toEqual(expect.objectContaining({ text: '', truncated: true, notDownloaded: true }));
        const urls = requestLog ? requestLog(p) : undefined;
        if (urls) {
          const reportUrls = urls.filter((u) => u.indexOf('report.html') >= 0);
          expect(reportUrls.length).toBe(2);
          expect(reportUrls.every((u) => /\?\$select=Length$/.test(u))).toBe(true);
          expect(urls.filter((u) => /\/\$value$/.test(u))).toEqual([]);
        }
      });

      it('truncates to maxBytes without splitting a character when the stored size is understated', async () => {
        // The size SharePoint reports can lag the content; the download is then still cut to maxBytes.
        const tenant = createContractTenant();
        const report = tenant.sites[0].rootWeb.lists[0].items.filter(
          (i) => i.fileLeafRef === 'report.html'
        )[0];
        report.sizeBytes = 5;
        const p = factory(tenant);
        // 'a' 'b' (1+1) 'é' (2) '✓' (3) = 7 bytes; the emoji (4 bytes) does not fit in 9.
        const f = await p.getFileText(T.classic, '/sites/classic/SitePages/report.html', 9);
        expect(f.truncated).toBe(true);
        expect(f.notDownloaded).toBeUndefined();
        expect(f.text).toBe('abé✓');
        expect(utf8ByteLength(f.text)).toBeLessThanOrEqual(9);
        expect(f.sizeBytes).toBe(utf8ByteLength(T.unicodeText));
      });

      it('handles single quotes and spaces in the path', async () => {
        const f = await make().getFileText(T.classic, "/sites/classic/SitePages/O'Brien notes.aspx", 100);
        expect(f.text).toBe('quote page');
      });

      it('answers not-found for a missing file', async () => {
        expect(
          (await errorOf(make().getFileText(T.classic, '/sites/classic/SitePages/missing.aspx', 10))).kind
        ).toBe('not-found');
      });
    });

    describe('getWebParts', () => {
      it('returns web parts with flattened scalar properties', async () => {
        const parts = await make().getWebParts(T.classic, '/sites/classic/SitePages/WebParts.aspx');
        expect(parts).toEqual([
          {
            id: 'abcdef00-0000-4000-8000-000000000001',
            title: 'Script Editor',
            zoneId: 'Main',
            zoneIndex: 0,
            isClosed: false,
            hidden: false,
            properties: { Title: 'Script Editor', Content: '<script>var a = 1;</script>', ChromeType: 2 }
          },
          {
            id: 'abcdef00-0000-4000-8000-000000000002',
            title: 'Content Editor',
            zoneId: 'Right',
            zoneIndex: 1,
            isClosed: true,
            hidden: true,
            properties: { ContentLink: '/sites/classic/SiteAssets/x.txt', Visible: false, Empty: null }
          }
        ]);
        expect(await make().getWebParts(T.classic, '/sites/classic/SitePages/Home.aspx')).toEqual([]);
      });
    });

    describe('error mapping', () => {
      it('maps 403 to access-denied', async () => {
        const e = await errorOf(make().getWeb(T.secret));
        expect(e.kind).toBe('access-denied');
        expect(e.message).not.toMatch(/token|bearer/i);
      });

      it('maps 404 to not-found', async () => {
        expect((await errorOf(make().getWeb('https://contoso.sharepoint.com/sites/nope'))).kind).toBe(
          'not-found'
        );
      });

      it('maps 429 with Retry-After to throttled with retryAfterMs, without retrying', async () => {
        const p = make({ faults: { throttle: [{ count: 1, retryAfterMs: 2000 }] } });
        const e = await errorOf(p.getWeb(T.classic));
        expect(e.kind).toBe('throttled');
        expect(e.retryAfterMs).toBe(2000);
        expect((await p.getWeb(T.classic)).url).toBe(T.classic);
      });

      it('maps transient failures to transient', async () => {
        const p = make({ faults: { transient: [{ count: 1 }] } });
        expect((await errorOf(p.getLists(T.classic))).kind).toBe('transient');
      });

      it('maps injected file read failures', async () => {
        const p = make({
          faults: {
            fileTextFailures: [
              { serverRelativeUrl: '/sites/classic/SitePages/Home.aspx', kind: 'access-denied' }
            ]
          }
        });
        expect((await errorOf(p.getFileText(T.classic, '/sites/classic/SitePages/Home.aspx', 10))).kind).toBe(
          'access-denied'
        );
      });

      it('treats fault-injected denied sites like denied sites, including search trimming', async () => {
        const p = make({ faults: { accessDeniedSites: [T.publishing] } });
        expect((await errorOf(p.getSite(T.publishing))).kind).toBe('access-denied');
        const hits = await collectAll((pg) => p.searchSites({ includeSubwebs: false }, pg), 50);
        expect(hits.items.map((h) => h.url)).not.toContain(T.publishing);
      });

      it('keeps NoCrawl sites readable by REST while absent from search', async () => {
        expect((await make().getWeb(T.hidden)).url).toBe(T.hidden);
      });
    });
  });
}
