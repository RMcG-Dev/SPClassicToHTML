import { createHtmlScanner } from '../../src/engine/scan/html';
import { ProviderError, makeFindingId } from '../../src/contracts';
import type { IListItemRecord, IScanSettings, ISiteScanContext, IHtmlPageFinding } from '../../src/contracts';
import { createDomHtmlParser, HTML_PAGE_MAX_BYTES } from '../../src/engine/shared';
import { FakeHtmlProvider, IFakeWeb } from './support/fakeProvider';
import { loadFixture } from './support/fixtures';

const SITE = 'https://contoso.sharepoint.com/sites/seed';
const SUB_DENIED = SITE + '/denied';
const SUB_PARTIAL = SITE + '/partial';

const settings: IScanSettings = {
  scope: { mode: 'sites', siteUrls: [SITE], includeSubwebs: true },
  concurrency: 4,
  maxRetries: 3,
  baseBackoffMs: 10,
  maxContentBytes: 5 * 1024 * 1024,
  modules: { classic: false, html: true },
  rateCardId: 'default'
};

function item(id: number, name: string, extra?: Partial<IListItemRecord>): IListItemRecord {
  return {
    id,
    fileRef: '/sites/seed/SitePages/' + name,
    fileLeafRef: name,
    fileType: name.split('.').pop(),
    author: { displayName: 'Author ' + id, login: 'a' + id + '@contoso.example' },
    editor: { displayName: 'Editor ' + id },
    created: '2026-11-01T10:00:00Z',
    modified: '2026-11-02T10:00:00Z',
    fields: {},
    ...extra
  };
}

function rootWeb(): IFakeWeb {
  const files: Record<string, string> = {
    '/sites/seed/SitePages/seed-clean.html': loadFixture('seed-clean.html'),
    '/sites/seed/SitePages/seed-external.html': loadFixture('seed-external.html'),
    '/sites/seed/SitePages/seed-chart.html': loadFixture('seed-chart.html'),
    '/sites/seed/SitePages/trunc.htm': loadFixture('seed-clean.html'),
    '/sites/seed/SitePages/iframe.html': loadFixture('external-iframe.html')
  };
  return {
    web: {
      id: 'w1',
      url: SITE,
      serverRelativeUrl: '/sites/seed',
      title: 'Seed',
      webTemplate: 'STS#0',
      htmlFieldSecurityDomains: ['youtube.com']
    },
    settings: { htmlPagesFeature: 'active', allowHtmlFiles: 'enabled' },
    lists: [
      {
        id: 'sp',
        title: 'Site Pages',
        baseTemplate: 119,
        baseType: 1,
        rootFolderServerRelativeUrl: '/sites/seed/SitePages',
        itemCount: 8,
        hidden: false
      },
      {
        id: 'docs',
        title: 'Documents',
        baseTemplate: 101,
        baseType: 1,
        rootFolderServerRelativeUrl: '/sites/seed/Shared Documents',
        itemCount: 1,
        hidden: false
      }
    ],
    items: {
      sp: [
        item(1, 'seed-clean.html', { title: 'Clean', contentTypeId: '0x0101' }),
        item(2, 'seed-external.html'),
        item(3, 'Home.aspx'),
        item(4, 'seed-chart.html'),
        item(5, 'big.html', { sizeBytes: HTML_PAGE_MAX_BYTES + 100 }),
        item(6, 'trunc.htm'),
        item(7, 'denied.html'),
        item(8, 'iframe.html')
      ],
      docs: [item(9, 'not-a-page.html', { fileRef: '/sites/seed/Shared Documents/not-a-page.html' })]
    },
    files,
    truncate: { '/sites/seed/SitePages/trunc.htm': 200 },
    errors: {
      files: {
        '/sites/seed/SitePages/denied.html': new ProviderError('access-denied', 'denied', { status: 403 })
      }
    }
  };
}

function ctxFor(provider: FakeHtmlProvider, webUrls: string[], aborted = false): ISiteScanContext {
  const warnings: string[] = [];
  return {
    siteUrl: SITE,
    provider,
    settings,
    parser: createDomHtmlParser(),
    signal: { aborted },
    logger: { info: () => undefined, warn: (m) => warnings.push(m), error: () => undefined },
    webUrls
  };
}

const byName = (pages: IHtmlPageFinding[], name: string): IHtmlPageFinding => {
  const p = pages.filter((x) => x.fileName === name)[0];
  if (!p) throw new Error('missing ' + name);
  return p;
};

describe('html scanner end to end (fake provider)', () => {
  let provider: FakeHtmlProvider;
  beforeEach(() => {
    provider = new FakeHtmlProvider({
      [SITE]: rootWeb(),
      [SUB_DENIED]: {
        web: {
          id: 'w2',
          url: SUB_DENIED,
          serverRelativeUrl: '/sites/seed/denied',
          title: 'Denied',
          webTemplate: 'STS#0'
        },
        lists: [],
        items: {},
        files: {},
        errors: { getLists: new ProviderError('access-denied', 'denied', { status: 403 }) }
      },
      [SUB_PARTIAL]: {
        web: {
          id: 'w3',
          url: SUB_PARTIAL,
          serverRelativeUrl: '/sites/seed/partial',
          title: 'Partial',
          webTemplate: 'STS#0'
        },
        lists: [
          {
            id: 'sp2',
            title: 'Site Pages',
            baseTemplate: 119,
            baseType: 1,
            rootFolderServerRelativeUrl: '/sites/seed/partial/SitePages',
            itemCount: 1,
            hidden: false
          }
        ],
        items: {},
        files: {},
        errors: {
          listItems: { sp2: new ProviderError('access-denied', 'denied', { status: 403 }) },
          getHtmlPagesSettings: new ProviderError('transient', 'oops', { status: 500 })
        }
      }
    });
    provider.pageSize = 3;
  });

  it('finds HTML pages only in Site Pages, pages through continuations, and rates them', async () => {
    const scanner = createHtmlScanner();
    expect(scanner.id).toBe('html');
    const r = await scanner.scanSite(ctxFor(provider, [SITE, SUB_DENIED, SUB_PARTIAL]));

    expect(r.htmlPages.map((p) => p.fileName).sort()).toEqual(
      [
        'big.html',
        'denied.html',
        'iframe.html',
        'seed-chart.html',
        'seed-clean.html',
        'seed-external.html',
        'trunc.htm'
      ].sort()
    );
    expect(provider.calls.filter((c) => c.indexOf('getListItems sp ') === 0)).toEqual([
      'getListItems sp 0 html,htm',
      'getListItems sp 3 html,htm',
      'getListItems sp 6 html,htm'
    ]);
    expect(provider.calls.some((c) => c.indexOf('getListItems docs') === 0)).toBe(false);
    expect(r.classicPages).toEqual([]);
    expect(r.pagesInspected).toBe(7);

    const clean = byName(r.htmlPages, 'seed-clean.html');
    expect(clean.risk).toBe('low');
    expect(clean.contentAnalysed).toBe(true);
    expect(clean.id).toBe(
      makeFindingId('html-page', 'https://contoso.sharepoint.com/sites/seed/SitePages/seed-clean.html')
    );
    expect(clean.location).toEqual({
      siteUrl: SITE,
      webUrl: SITE,
      pageUrl: 'https://contoso.sharepoint.com/sites/seed/SitePages/seed-clean.html',
      serverRelativeUrl: '/sites/seed/SitePages/seed-clean.html',
      listTitle: 'Site Pages',
      listId: 'sp',
      itemId: 1
    });
    expect(clean.author).toEqual({ displayName: 'Author 1', login: 'a1@contoso.example' });
    expect(clean.editor).toEqual({ displayName: 'Editor 1' });
    expect(clean.created).toBe('2026-11-01T10:00:00Z');
    expect(clean.modified).toBe('2026-11-02T10:00:00Z');
    expect(clean.allowHtmlFiles).toBe('enabled');
    expect(clean.title).toBe('Clean');
    // Round 3 (WS-Q): the content type id is checked against the HTML Page content type prefix.
    expect(clean.notes.map((n) => n.ruleId)).toContain('HTML-NOTE-NOT-HTML-PAGE-CONTENT-TYPE');

    expect(byName(r.htmlPages, 'seed-external.html').risk).toBe('high');
    expect(byName(r.htmlPages, 'seed-chart.html').risk).toBe('high');
    expect(byName(r.htmlPages, 'seed-chart.html').title).toBe('Seed chart HTML page');

    // Round 3 (WS-Q): an iframe is blocked for every host, so the web's allow list no longer lowers it.
    const iframe = byName(r.htmlPages, 'iframe.html');
    expect(iframe.dependencies[0].needsAllowList).toBe(false);
    expect(iframe.dependencies[0].reason.ruleId).toBe('HTML-DEP-EMBEDDED-FRAME');
    expect(iframe.risk).toBe('high');
  });

  it('oversized page: not read, overSizeCap set, provisional high', async () => {
    const r = await createHtmlScanner().scanSite(ctxFor(provider, [SITE]));
    const big = byName(r.htmlPages, 'big.html');
    expect(big.overSizeCap).toBe(true);
    expect(big.contentAnalysed).toBe(false);
    expect(big.risk).toBe('high');
    expect(big.riskReasons.map((x) => x.ruleId)).toEqual(['HTML-PAGE-OVERSIZE', 'HTML-CONTENT-NOT-ANALYSED']);
    expect(provider.calls.some((c) => c.indexOf('big.html') >= 0 && c.indexOf('getFileText') === 0)).toBe(
      false
    );
  });

  it('F1: one coverage reason per web counts files not read because of their size', async () => {
    const r = await createHtmlScanner().scanSite(ctxFor(provider, [SITE, SUB_PARTIAL]));
    const reasons = r.webCoverage[0].reasons.filter((x) => x.ruleId === 'COV-SIZE-SKIPPED');
    expect(reasons).toHaveLength(1);
    expect(reasons[0].text).toMatch(/^1 HTML page file\(s\) in this web were not read/);
    expect(reasons[0].text).toContain(String(5 * 1024 * 1024) + ' bytes');
    expect(r.webCoverage[1].reasons.map((x) => x.ruleId)).not.toContain('COV-SIZE-SKIPPED');
    expect(byName(r.htmlPages, 'big.html').notes.map((n) => n.ruleId)).toContain('HTML-NOTE-NOT-READ-SIZE');
  });

  it('F1: a provider answer of notDownloaded is handled like an oversized item', async () => {
    const root = rootWeb();
    root.items.sp[0] = item(1, 'seed-clean.html', { title: 'Clean' });
    root.notDownloaded = { '/sites/seed/SitePages/seed-clean.html': 7 * 1024 * 1024 };
    const p = new FakeHtmlProvider({ [SITE]: root });
    const r = await createHtmlScanner().scanSite(ctxFor(p, [SITE]));
    const clean = byName(r.htmlPages, 'seed-clean.html');
    expect(clean.contentAnalysed).toBe(false);
    expect(clean.sizeBytes).toBe(7 * 1024 * 1024);
    expect(clean.overSizeCap).toBe(false);
    expect(clean.notes.map((n) => n.ruleId)).toContain('HTML-NOTE-NOT-READ-SIZE');
    expect(clean.notes.map((n) => n.ruleId)).not.toContain('HTML-NOTE-READ-FAILED');
    expect(clean.notes.map((n) => n.ruleId)).not.toContain('HTML-NOTE-TRUNCATED');
    expect(clean.riskReasons.map((x) => x.ruleId)).toContain('HTML-CONTENT-NOT-ANALYSED');
    const reasons = r.webCoverage[0].reasons.filter((x) => x.ruleId === 'COV-SIZE-SKIPPED');
    expect(reasons).toHaveLength(1);
    expect(reasons[0].text).toMatch(/^2 HTML page file\(s\)/);
  });

  it('reads with maxBytes = min(maxContentBytes, cap + 1)', async () => {
    await createHtmlScanner().scanSite(ctxFor(provider, [SITE]));
    expect(provider.calls).toContain('getFileText /sites/seed/SitePages/seed-clean.html ' + 5 * 1024 * 1024);
  });

  it('truncated content: contentAnalysed false, provisional at least medium, partial findings kept', async () => {
    const r = await createHtmlScanner().scanSite(ctxFor(provider, [SITE]));
    const t = byName(r.htmlPages, 'trunc.htm');
    expect(t.contentAnalysed).toBe(false);
    expect(t.risk).toBe('medium');
    expect(t.riskReasons.map((x) => x.ruleId)).toEqual(['HTML-CONTENT-NOT-ANALYSED']);
    expect(t.notes.map((n) => n.ruleId)).toContain('HTML-NOTE-TRUNCATED');
  });

  it('file read failure: contentAnalysed false with a note, scan continues', async () => {
    const r = await createHtmlScanner().scanSite(ctxFor(provider, [SITE]));
    const d = byName(r.htmlPages, 'denied.html');
    expect(d.contentAnalysed).toBe(false);
    expect(d.risk).toBe('medium');
    expect(d.notes.map((n) => n.ruleId)).toContain('HTML-NOTE-READ-FAILED');
  });

  it('coverage per web: scanned, access-denied lists, access-denied library (partial), settings recorded', async () => {
    const r = await createHtmlScanner().scanSite(ctxFor(provider, [SITE, SUB_DENIED, SUB_PARTIAL]));
    const [root, denied, partial] = r.webCoverage;
    expect(root.status).toBe('scanned');
    expect(root.htmlPagesSettings).toEqual({ htmlPagesFeature: 'active', allowHtmlFiles: 'enabled' });
    expect(root.listsInspected).toBe(1);
    expect(root.pagesInspected).toBe(7);
    expect(root.webTemplate).toBe('STS#0');
    expect(root.reasons.map((x) => x.ruleId)).toContain('HTML-SCAN-SITEPAGES-ONLY');

    expect(denied.status).toBe('access-denied');
    expect(denied.reasons.map((x) => x.ruleId)).toContain('HTML-SCAN-LISTS-ACCESS-DENIED');

    expect(partial.status).toBe('partial');
    expect(partial.htmlPagesSettings).toBeUndefined();
    const ids = partial.reasons.map((x) => x.ruleId);
    expect(ids).toEqual(
      expect.arrayContaining([
        'HTML-SCAN-SETTINGS-UNREADABLE',
        'HTML-SCAN-LIST-ACCESS-DENIED',
        'HTML-SCAN-ALLOWLIST-UNKNOWN'
      ])
    );
    partial.reasons.forEach((x) => expect(x.text.length).toBeGreaterThan(10));
  });

  it('getWeb access denied: web recorded as access-denied, next web still scanned', async () => {
    const p = new FakeHtmlProvider({
      [SUB_DENIED]: {
        web: {
          id: 'x',
          url: SUB_DENIED,
          serverRelativeUrl: '/sites/seed/denied',
          title: 'x',
          webTemplate: 'STS#0'
        },
        lists: [],
        items: {},
        files: {},
        errors: { getWeb: new ProviderError('access-denied', 'denied', { status: 403 }) }
      },
      [SITE]: rootWeb()
    });
    const r = await createHtmlScanner().scanSite(ctxFor(p, [SUB_DENIED, SITE]));
    expect(r.webCoverage[0].status).toBe('access-denied');
    expect(r.webCoverage[1].status).toBe('scanned');
    expect(r.htmlPages.length).toBe(7);
  });

  it('web without a Site Pages library is scanned with a note', async () => {
    const w = rootWeb();
    w.lists = w.lists.filter((l) => l.baseTemplate !== 119);
    const r = await createHtmlScanner().scanSite(ctxFor(new FakeHtmlProvider({ [SITE]: w }), [SITE]));
    expect(r.htmlPages.length).toBe(0);
    expect(r.webCoverage[0].reasons.map((x) => x.ruleId)).toContain('HTML-SCAN-NO-SITEPAGES');
  });

  it('allowHtmlFiles disabled and feature inactive are noted on findings', async () => {
    const w = rootWeb();
    w.settings = { htmlPagesFeature: 'inactive', allowHtmlFiles: 'disabled' };
    const r = await createHtmlScanner().scanSite(ctxFor(new FakeHtmlProvider({ [SITE]: w }), [SITE]));
    const clean = byName(r.htmlPages, 'seed-clean.html');
    expect(clean.allowHtmlFiles).toBe('disabled');
    expect(clean.notes.map((n) => n.ruleId)).toEqual(
      expect.arrayContaining(['HTML-NOTE-FEATURE-INACTIVE', 'HTML-NOTE-HTML-FILES-DISABLED'])
    );
  });

  it('respects cancellation: no provider calls, every web recorded as cancelled', async () => {
    const r = await createHtmlScanner().scanSite(ctxFor(provider, [SITE, SUB_PARTIAL], true));
    expect(provider.calls).toEqual([]);
    expect(r.webCoverage.map((c) => c.status)).toEqual(['cancelled', 'cancelled']);
    expect(r.htmlPages).toEqual([]);
  });

  it('stops mid-web when cancelled during the scan', async () => {
    const signal = { aborted: false };
    const ctx = ctxFor(provider, [SITE, SUB_PARTIAL]);
    ctx.signal = signal;
    const orig = provider.getFileText.bind(provider);
    provider.getFileText = async (...args: Parameters<FakeHtmlProvider['getFileText']>) => {
      signal.aborted = true;
      return orig(...args);
    };
    const r = await createHtmlScanner().scanSite(ctx);
    expect(r.htmlPages.length).toBe(1);
    expect(r.webCoverage.map((c) => c.status)).toEqual(['cancelled', 'cancelled']);
  });
});
