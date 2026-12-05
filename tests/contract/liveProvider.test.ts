import { ProviderError, type ISharePointProvider } from '../../src/contracts';
import { LiveProvider, encodeDecodedUrlParameter } from '../../src/engine/providers/live/LiveProvider';
import { assertAllowedGet, assertAllowedSearchPost } from '../../src/engine/providers/live/requestPolicy';
import { parseRetryAfter, providerErrorFromStatus } from '../../src/engine/providers/errorMapping';
import { nextSearchContinuation, parseSearchContinuation } from '../../src/engine/providers/searchPaging';
import { hasPermissionKind, permissionMaskFor } from '../../src/engine/providers/permissions';
import type { IHttpResponse, IReadOnlyHttp } from '../../src/engine/providers/http';
import { FakeSharePointRest } from './support/fakeSharePointRest';
import { createContractTenant, T } from './support/contractTenant';

const HOME = 'https://contoso.sharepoint.com/sites/classic';

function live(http: IReadOnlyHttp, now?: () => number): LiveProvider {
  return new LiveProvider({ http, homeSiteUrl: HOME, now });
}

function fixed(status: number, body: string, headers?: Record<string, string>): IReadOnlyHttp {
  const res: IHttpResponse = {
    status,
    getHeader: (n) => (headers || {})[n],
    text: () => Promise.resolve(body)
  };
  return { get: jest.fn(() => Promise.resolve(res)), postSearch: jest.fn(() => Promise.resolve(res)) };
}

async function kindOf(p: Promise<unknown>): Promise<ProviderError> {
  try {
    await p;
  } catch (e) {
    return e as ProviderError;
  }
  throw new Error('expected failure');
}

describe('LiveProvider request policy (read-only allow-list)', () => {
  it('allows the read endpoints LiveProvider uses', () => {
    [
      HOME + '/_api/web?$select=Id',
      HOME + '/_api/site/features',
      HOME + "/_api/web/lists(guid'aaaaaaaa-0000-4000-8000-000000000001')/items?$top=5",
      HOME + "/_api/web/GetFileByServerRelativePath(decodedurl='%2Fa%2FO''Brien.aspx')/$value",
      HOME + "/_api/web/GetFileByServerRelativePath(decodedurl='%2Fa%2FO''Brien.aspx')?$select=Length",
      HOME +
        '/_api/web/navigation/QuickLaunch?$select=Title,Url,Children/Title,Children/Url&$expand=Children',
      HOME +
        '/_api/web/navigation/TopNavigationBar?$select=Title,Url,Children/Title,Children/Url&$expand=Children',
      HOME +
        "/_api/web/GetFileByServerRelativePath(decodedurl='%2Fa.aspx')/GetLimitedWebPartManager(scope=1)/WebParts?$expand=WebPart/Properties"
    ].forEach((u) => expect(() => assertAllowedGet(u)).not.toThrow());
    expect(() => assertAllowedSearchPost(HOME + '/_api/search/postquery')).not.toThrow();
  });

  it('refuses http, credentials, non-REST and unknown endpoints', () => {
    [
      'http://contoso.sharepoint.com/sites/classic/_api/web',
      'https://user:pw@contoso.sharepoint.com/sites/classic/_api/web',
      HOME + '/SitePages/Home.aspx',
      HOME + '/_api/contextinfo',
      HOME + "/_api/web/lists(guid'aaaaaaaa-0000-4000-8000-000000000001')/items(1)/recycle",
      HOME + "/_api/web/lists/getbytitle('Tasks')/items",
      HOME + '/_api/web/webs/add',
      HOME + "/_api/web/GetFileByServerRelativePath(decodedurl='%2Fa.aspx')?$select=Length,ServerRelativeUrl",
      HOME + '/_api/web/navigation/QuickLaunch/add',
      HOME + '/_api/web/navigation/QuickLaunch?$select=Title'
    ].forEach((u) => expect(() => assertAllowedGet(u)).toThrow(ProviderError));
    expect(() => assertAllowedSearchPost(HOME + '/_api/web/lists')).toThrow(/postquery/);
    expect(() => assertAllowedSearchPost(HOME + '/_api/search/postquery?x=1')).toThrow();
  });

  it('never sends a refused request', async () => {
    const http = fixed(200, '{}');
    const p = live(http);
    const e = await kindOf(p.getWeb('http://contoso.sharepoint.com/sites/classic'));
    expect(e.kind).toBe('fatal');
    expect(http.get).not.toHaveBeenCalled();
  });
});

describe('LiveProvider status mapping', () => {
  it.each([
    [429, 'throttled'],
    [503, 'throttled'],
    [401, 'access-denied'],
    [403, 'access-denied'],
    [404, 'not-found'],
    [400, 'invalid'],
    [500, 'transient'],
    [502, 'transient']
  ])('HTTP %s -> %s', async (status, kind) => {
    expect((await kindOf(live(fixed(status as number, '{}')).getLists(HOME))).kind).toBe(kind);
  });

  it('reads Retry-After in seconds and as an HTTP date', async () => {
    const now = Date.parse('2026-12-04T10:00:00Z');
    expect(parseRetryAfter('7', now)).toBe(7000);
    expect(parseRetryAfter('Fri, 04 Dec 2026 10:00:30 GMT', now)).toBe(30000);
    expect(parseRetryAfter('Fri, 04 Dec 2026 09:00:00 GMT', now)).toBe(0);
    expect(parseRetryAfter('soon', now)).toBeUndefined();
    expect(parseRetryAfter(undefined, now)).toBeUndefined();
    const e = await kindOf(
      live(fixed(503, '', { 'Retry-After': 'Fri, 04 Dec 2026 10:00:05 GMT' }), () => now).getWeb(HOME)
    );
    expect(e.kind).toBe('throttled');
    expect(e.retryAfterMs).toBe(5000);
    expect(providerErrorFromStatus(429, undefined, 'u', now).retryAfterMs).toBeUndefined();
  });

  it('maps a network failure to transient and invalid JSON to invalid', async () => {
    const http = new FakeSharePointRest(createContractTenant(), { networkFailure: /_api\/web\/lists/ });
    expect((await kindOf(live(http).getLists(HOME))).kind).toBe('transient');
    expect((await kindOf(live(fixed(200, '<html>sign in</html>')).getLists(HOME))).kind).toBe('invalid');
  });

  it('getWeb treats an unreadable allow list as undefined rather than an error', async () => {
    const tenant = createContractTenant();
    const http = new FakeSharePointRest(tenant, { networkFailure: /CustomScriptSafeDomains/ });
    expect((await live(http).getWeb(HOME)).htmlFieldSecurityDomains).toBeUndefined();
  });
});

describe('LiveProvider file size check and navigation (F1, F3)', () => {
  function scripted(answers: { match: RegExp; status: number; body: string }[]): {
    http: IReadOnlyHttp;
    urls: string[];
  } {
    const urls: string[] = [];
    const get = (url: string): Promise<IHttpResponse> => {
      urls.push(url);
      const a = answers.filter((x) => x.match.test(url))[0] || { status: 404, body: '{}' };
      return Promise.resolve({
        status: a.status,
        getHeader: () => undefined,
        text: () => Promise.resolve(a.body)
      });
    };
    return { http: { get, postSearch: () => Promise.reject(new Error('no search')) }, urls };
  }

  it('downloads and truncates as before when the size is not reported', async () => {
    const s = scripted([
      { match: /\?\$select=Length$/, status: 200, body: '{}' },
      { match: /\/\$value$/, status: 200, body: 'abcdefghij' }
    ]);
    const f = await live(s.http).getFileText(HOME, '/sites/classic/SitePages/a.aspx', 4);
    expect(f).toEqual({
      serverRelativeUrl: '/sites/classic/SitePages/a.aspx',
      text: 'abcd',
      truncated: true,
      sizeBytes: 10
    });
    expect(s.urls.length).toBe(2);
  });

  it('rethrows a failed size check and never downloads', async () => {
    const s = scripted([{ match: /\?\$select=Length$/, status: 403, body: '{}' }]);
    const e = await kindOf(live(s.http).getFileText(HOME, '/sites/classic/SitePages/a.aspx', 4));
    expect(e.kind).toBe('access-denied');
    expect(s.urls.filter((u) => /\$value$/.test(u))).toEqual([]);
  });

  it('reads Quick Launch and top navigation with children, and the welcome page of a root web', async () => {
    const nav = (url: string): string =>
      JSON.stringify({ value: [{ Title: 'A', Url: url, Children: [{ Title: 'B', Url: url + '/child' }] }] });
    const s = scripted([
      {
        match: /\/_api\/web\?/,
        status: 200,
        body: JSON.stringify({
          Url: 'https://contoso.sharepoint.com',
          ServerRelativeUrl: '/',
          RootFolder: { WelcomePage: 'SitePages/Home.aspx' }
        })
      },
      { match: /QuickLaunch/, status: 200, body: nav('/ql') },
      { match: /TopNavigationBar/, status: 200, body: nav('/top') }
    ]);
    const w = await live(s.http).getWeb('https://contoso.sharepoint.com');
    expect(w.welcomePage).toBe('/SitePages/Home.aspx');
    expect(w.navigationUrls).toEqual(['/ql', '/ql/child', '/top', '/top/child']);
    expect(s.urls[0]).toContain('RootFolder/WelcomePage&$expand=RootFolder');
  });

  it('leaves navigation undefined when it is not readable, but rethrows throttling', async () => {
    const webBody = JSON.stringify({ Url: HOME, ServerRelativeUrl: '/sites/classic' });
    const denied = scripted([
      { match: /\/_api\/web\?/, status: 200, body: webBody },
      { match: /QuickLaunch/, status: 200, body: '{"value":[]}' },
      { match: /TopNavigationBar/, status: 404, body: '{}' }
    ]);
    const w = await live(denied.http).getWeb(HOME);
    expect(w.navigationUrls).toBeUndefined();
    expect(w.welcomePage).toBeUndefined();
    const throttled = scripted([
      { match: /\/_api\/web\?/, status: 200, body: webBody },
      { match: /QuickLaunch/, status: 429, body: '{}' }
    ]);
    expect((await kindOf(live(throttled.http).getWeb(HOME))).kind).toBe('throttled');
  });
});

describe('LiveProvider request shapes', () => {
  it('escapes quotes by doubling and percent-encodes the file path', () => {
    expect(encodeDecodedUrlParameter("/sites/a/O'Brien #1.aspx")).toBe("%2Fsites%2Fa%2FO''Brien%20%231.aspx");
  });

  it('sends search as POST to the home site postquery with TrimDuplicates false, sorted by DocId', async () => {
    const http = new FakeSharePointRest(createContractTenant());
    await live(http).searchSites({ includeSubwebs: true, withinSiteUrls: [T.classic] }, { pageSize: 10 });
    const post = http.requests.filter((r) => r.method === 'POST')[0];
    expect(post.url).toBe(HOME + '/_api/search/postquery');
    const req = (post.body as { request: Record<string, unknown> }).request;
    expect(req.Querytext).toBe(
      '(contentclass:STS_Site OR contentclass:STS_Web) AND path:"' + T.classic + '"'
    );
    expect(req.TrimDuplicates).toBe(false);
    expect(req.SortList).toEqual([{ Property: '[DocId]', Direction: 0 }]);
    expect(req.SelectProperties).toEqual(
      expect.arrayContaining(['Path', 'Title', 'WebTemplate', 'SPSiteURL', 'SiteId', 'WebId'])
    );
  });

  it('uses IndexDocId paging after the StartRow limit', () => {
    expect(nextSearchContinuation({ mode: 'row', startRow: 49500 }, 500, 500, 123456, 90000, 50000)).toBe(
      'row:50000'
    );
    expect(nextSearchContinuation({ mode: 'row', startRow: 50000 }, 500, 500, 123999, 90000, 50000)).toBe(
      'docid:123999'
    );
    expect(nextSearchContinuation({ mode: 'docid', afterDocId: 5 }, 500, 500, 900, undefined, 50000)).toBe(
      'docid:900'
    );
    expect(
      nextSearchContinuation({ mode: 'docid', afterDocId: 5 }, 10, 500, 900, undefined, 50000)
    ).toBeUndefined();
    expect(parseSearchContinuation('docid:42')).toEqual({ mode: 'docid', afterDocId: 42 });
    expect(parseSearchContinuation('garbage')).toEqual({ mode: 'row', startRow: 0 });
  });

  it('writes IndexDocId>N into the query in DocId mode', async () => {
    const http = new FakeSharePointRest(createContractTenant());
    await live(http).searchSites({ includeSubwebs: false }, { pageSize: 5, continuation: 'docid:3' });
    const req = (http.requests[0].body as { request: Record<string, unknown> }).request;
    expect(req.Querytext).toBe('(contentclass:STS_Site) AND IndexDocId>3');
    expect(req.StartRow).toBe(0);
  });

  it('reads list fields once per list and selects only existing fields', async () => {
    const http = new FakeSharePointRest(createContractTenant());
    const p = live(http);
    await p.getListItems(HOME, T.sitePagesId, { fields: ['WikiField', 'Missing'] }, { pageSize: 2 });
    await p.getListItems(HOME, T.sitePagesId, { fields: ['WikiField'] }, { pageSize: 2 });
    const fieldReads = http.requests.filter((r) => /\/fields\?/.test(r.url));
    expect(fieldReads.length).toBe(1);
    const itemReads = http.requests.filter((r) => /\/items\?/.test(r.url));
    expect(itemReads[0].url).toContain('WikiField');
    expect(itemReads[0].url).not.toContain('Missing');
    expect(itemReads[0].url).toContain('$expand=Author,Editor,ContentType,File');
  });

  it('refuses a continuation that belongs to another list or host', async () => {
    const p = live(new FakeSharePointRest(createContractTenant()));
    const e = await kindOf(
      p.getListItems(
        HOME,
        T.sitePagesId,
        { fields: [] },
        { pageSize: 2, continuation: 'https://fabrikam.example/_api/web/lists' }
      )
    );
    expect(e.kind).toBe('invalid');
  });

  it('reads current user from the home site', async () => {
    const http = new FakeSharePointRest(createContractTenant());
    await live(http).getCurrentUser();
    expect(http.requests[0].url).toBe(HOME + '/_api/web/currentuser?$select=Title,LoginName,Email');
  });

  it('decodes PermissionKind bits from High and Low', () => {
    const mask = permissionMaskFor([30, 31, 33, 64]);
    expect(hasPermissionKind(mask.high, mask.low, 30)).toBe(true);
    expect(hasPermissionKind(mask.high, mask.low, 31)).toBe(true);
    expect(hasPermissionKind(mask.high, mask.low, 33)).toBe(true);
    expect(hasPermissionKind(mask.high, mask.low, 64)).toBe(true);
    expect(hasPermissionKind(mask.high, mask.low, 29)).toBe(false);
    // Full control as SharePoint returns it: High 2147483647, Low 4294967295.
    expect(hasPermissionKind(2147483647, 4294967295, 30)).toBe(true);
  });

  it('is a live provider', () => {
    const p: ISharePointProvider = live(fixed(200, '{}'));
    expect(p.kind).toBe('live');
  });
});
