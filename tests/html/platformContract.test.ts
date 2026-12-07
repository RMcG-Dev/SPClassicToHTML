/**
 * Round 3 (WS-Q): the HTML page platform contract (SharePoint /_html guidance). An HTML page renders in
 * `<iframe sandbox="allow-scripts">` under a CSP with default-src 'none' and connect-src 'none': no external
 * resource loads from any host, network calls are blocked, libraries come only by name (ka-lib-manifest)
 * and data only through a ka-livedata-manifest. Each test here fails on the Round 1 rules.
 */
import { createHtmlScanner, HTML_PAGE_CONTENT_TYPE_ID_PREFIX, isHtmlPageContentTypeId } from '../../src/engine/scan/html';
import type { IHtmlAnalysis, IListItemRecord, IScanSettings, ISiteScanContext } from '../../src/contracts';
import { createDomHtmlParser } from '../../src/engine/shared';
import { FakeHtmlProvider } from './support/fakeProvider';
import { analyseHtml, ruleIds } from './support/fixtures';

const wrap = (body: string, head = ''): string =>
  '<!DOCTYPE html><html><head>' + head + '</head><body>' + body + '</body></html>';

const libManifest = (names: string[], attr = 'class="ka-lib-manifest"'): string =>
  '<script type="application/json" ' + attr + '>' + JSON.stringify(names) + '</script>';

const liveDataManifest = (n: number, offset = 0): string => {
  const items: Array<Record<string, string>> = [];
  for (let i = offset; i < offset + n; i++) {
    items.push({
      spItemUrl: 'https://contoso.sharepoint.com/_api/v2.0/drives/d/items/i' + i,
      fileName: 'f' + i + '.csv'
    });
  }
  return '<script type="application/json" class="ka-livedata-manifest">' + JSON.stringify(items) + '</script>';
};

const reasonFor = (a: IHtmlAnalysis, id: string): string => {
  const r = a.riskReasons.filter((x) => x.ruleId === id)[0];
  if (!r) throw new Error(id + ' not in ' + JSON.stringify(ruleIds(a)));
  return r.text;
};

describe('1. external resources are blocking dependencies for every host', () => {
  const tenantPage = wrap(
    '<img src="/sites/seed/SiteAssets/a.png" srcset="/sites/seed/SiteAssets/b.png 2x" alt="">' +
      '<picture><source srcset="../SiteAssets/c.webp"><img src="../SiteAssets/c.jpg" alt=""></picture>' +
      '<video src="/sites/seed/SiteAssets/v.mp4" poster="/sites/seed/SiteAssets/p.jpg"></video>' +
      '<audio src="/sites/seed/SiteAssets/a.mp3"></audio>' +
      '<div style="background: url(/sites/seed/SiteAssets/bg.png)"></div>' +
      '<script src="/sites/seed/SiteAssets/app.js"></script>',
    '<link rel="stylesheet" href="/sites/seed/SiteAssets/site.css">' +
      '<style>@import "/sites/seed/SiteAssets/more.css"; ' +
      '@font-face { font-family: x; src: url(/sites/seed/SiteAssets/x.woff2); }</style>'
  );

  it('same-tenant script, stylesheet, image, srcset, picture, video, audio, CSS url, @import and font are all blocked (high)', () => {
    const a = analyseHtml(tenantPage);
    expect(a.risk).toBe('high');
    expect(a.dependencies.length).toBe(12);
    a.dependencies.forEach((d) => {
      expect([d.reference, d.originClass, d.sandboxIncompatible]).toEqual([d.reference, 'same-tenant', true]);
    });
    expect(ruleIds(a)).toEqual(
      expect.arrayContaining([
        'HTML-DEP-EXTERNAL-SCRIPT',
        'HTML-DEP-EXTERNAL-STYLESHEET',
        'HTML-DEP-EXTERNAL-FONT',
        'HTML-DEP-EXTERNAL-MEDIA'
      ])
    );
    expect(ruleIds(a)).not.toContain('HTML-DEP-SAME-TENANT');
    expect(ruleIds(a)).not.toContain('HTML-RISK-LOW');
  });

  it('a Microsoft CDN script or stylesheet is blocked (high), not "microsoft-cdn-supported"', () => {
    const a = analyseHtml(
      wrap(
        '<script src="https://res.cdn.office.net/libs/mermaid/10.9.0/mermaid.min.js"></script>',
        '<link rel="stylesheet" href="https://static2.sharepointonline.com/files/fabric/fabric.min.css">'
      )
    );
    expect(a.risk).toBe('high');
    a.dependencies.forEach((d) => {
      expect(d.originClass).not.toBe('microsoft-cdn-supported');
      expect(d.sandboxIncompatible).toBe(true);
    });
  });

  it('reasons say why (the page CSP) and what to do (inline, data: URI or ka-lib-manifest)', () => {
    const a = analyseHtml(tenantPage);
    const script = reasonFor(a, 'HTML-DEP-EXTERNAL-SCRIPT');
    expect(script).toContain('Content Security Policy');
    expect(script).toContain('inline <script>');
    expect(script).toContain('ka-lib-manifest');
    expect(reasonFor(a, 'HTML-DEP-EXTERNAL-MEDIA')).toContain('data: URI');
    expect(reasonFor(a, 'HTML-DEP-EXTERNAL-FONT')).toContain('data: URI');
    expect(reasonFor(a, 'HTML-DEP-EXTERNAL-STYLESHEET')).toContain('<style>');
    const dep = a.dependencies.filter((d) => d.kind === 'image')[0];
    expect(dep.reason.text).toContain('in this tenant, but it is blocked');
  });

  it('a page with only inline content, data: URIs, same-tenant links and valid ka manifests is low', () => {
    const a = analyseHtml(
      wrap(
        libManifest(['chart.js', 'mermaid']) +
          liveDataManifest(3) +
          '<img src="data:image/png;base64,iVBORw0KGgo=" alt="">' +
          '<a href="/sites/seed/SitePages/Home.aspx">Home</a>' +
          '<canvas id="c"></canvas>' +
          '<button onclick="go()">Go</button>' +
          '<script>var r = window.__LD_RESULTS__ || {}; new Chart(document.getElementById("c"), {});' +
          ' function go() { location.hash = "#x"; }</script>',
        '<style>body { font-family: var(--fontFamily, "Segoe UI"); }</style>'
      )
    );
    expect(a.risk).toBe('low');
    expect(ruleIds(a)[0]).toBe('HTML-RISK-LOW');
    expect(a.dependencies.every((d) => !d.sandboxIncompatible)).toBe(true);
  });
});

describe('2. network calls are blocked, with LiveData advice', () => {
  // Round 1 rated a same-tenant fetch as low (HTML-DEP-TENANT-DATA-CALL, low) and the network pattern as info.
  it('a SharePoint REST call to this tenant is high and points to a ka-livedata-manifest', () => {
    const a = analyseHtml(wrap("<script>fetch('/sites/seed/_api/web/lists').then(function (r) { return r.json(); });</script>"));
    expect(a.risk).toBe('high');
    expect(a.dependencies[0].reason.ruleId).toBe('HTML-DEP-TENANT-DATA-CALL');
    expect(a.dependencies[0].sandboxIncompatible).toBe(true);
    expect(reasonFor(a, 'HTML-DEP-TENANT-DATA-CALL')).toContain('ka-livedata-manifest');
    expect(reasonFor(a, 'HTML-CODE-NETWORK-CALL')).toContain('ka-livedata-manifest');
  });

  it('XMLHttpRequest, $.ajax, WebSocket, sendBeacon, EventSource and SharePoint JSOM are each high', () => {
    [
      "var x = new XMLHttpRequest(); x.open('GET', '/sites/seed/_api/web'); x.send();",
      "$.ajax({ url: _spPageContextInfo.webAbsoluteUrl + '/_api/web' });",
      "var s = new WebSocket('wss://contoso.sharepoint.com/x');",
      "navigator.sendBeacon('/sites/seed/_api/log', 'x');",
      "var e = new EventSource('/sites/seed/stream');",
      'var ctx = SP.ClientContext.get_current(); ctx.executeQueryAsync(ok, fail);'
    ].forEach((code) => {
      const a = analyseHtml(wrap('<script>' + code + '</script>'));
      expect([code, a.risk]).toEqual([code, 'high']);
      expect(ruleIds(a)).toContain('HTML-CODE-NETWORK-CALL');
    });
  });
});

describe('3. ka-lib-manifest', () => {
  it('a valid manifest (class or id, at most 6 known names) is compliant and does not raise risk', () => {
    [
      libManifest(['chart.js', 'd3', 'topojson-client', 'world-countries-110m', 'lucide', 'gsap']),
      libManifest(['@floating-ui/dom', 'react', 'fluentui', 'babylon'], 'id="ka-lib-manifest"'),
      libManifest(['mermaid', 'us-counties-10m', '@floating-ui/core'])
    ].forEach((m) => {
      const a = analyseHtml(wrap(m));
      expect([m, a.risk, ruleIds(a)]).toEqual([m, 'low', ['HTML-RISK-LOW']]);
    });
  });

  it('unknown names are flagged (medium) and quoted', () => {
    const a = analyseHtml(wrap(libManifest(['chart.js', 'jquery', 'Chart.js'])));
    expect(a.risk).toBe('medium');
    const text = reasonFor(a, 'HTML-MANIFEST-LIB-UNKNOWN');
    expect(text).toContain('jquery');
    expect(text).toContain('Chart.js');
    expect(text).toContain('Found 2.');
  });

  it('more than 6 names (across blocks) are flagged', () => {
    const a = analyseHtml(
      wrap(libManifest(['chart.js', 'd3', 'lucide', 'gsap']) + libManifest(['mermaid', 'react', 'fluentui']))
    );
    expect(ruleIds(a)).toContain('HTML-MANIFEST-LIB-OVER-LIMIT');
    expect(reasonFor(a, 'HTML-MANIFEST-LIB-OVER-LIMIT')).toContain('Names declared: 7.');
    expect(a.risk).toBe('medium');
  });

  it('a manifest that is not a JSON list is flagged', () => {
    const a = analyseHtml(wrap('<script type="application/json" class="ka-lib-manifest">{"chart.js": true}</script>'));
    expect(ruleIds(a)).toContain('HTML-MANIFEST-INVALID');
  });
});

describe('4. ka-livedata-manifest', () => {
  it('32 items are compliant (low); 33 are flagged high because all results are dropped', () => {
    expect(analyseHtml(wrap(liveDataManifest(32))).risk).toBe('low');
    const a = analyseHtml(wrap(liveDataManifest(33)));
    expect(a.risk).toBe('high');
    expect(reasonFor(a, 'HTML-MANIFEST-LIVEDATA-OVER-LIMIT')).toContain('Distinct items declared: 33.');
  });

  it('items are counted across blocks and de-duplicated by spItemUrl', () => {
    expect(analyseHtml(wrap(liveDataManifest(20) + liveDataManifest(20))).risk).toBe('low');
    expect(analyseHtml(wrap(liveDataManifest(20) + liveDataManifest(20, 20))).risk).toBe('high');
  });

  it('list items (kind "list") count towards the limit and the spItemUrl is never a dependency', () => {
    const list =
      '<script type="application/json" class="ka-livedata-manifest">' +
      JSON.stringify([{ kind: 'list', spItemUrl: 'list:https://contoso.sharepoint.com/sites/seed/abc', listId: 'abc' }]) +
      '</script>';
    const a = analyseHtml(wrap(list));
    expect(a.risk).toBe('low');
    expect(a.dependencies.length).toBe(0);
  });
});

describe('5. forms, storage, popups, top navigation and workers do not work', () => {
  it('a form with no address is flagged (medium); one that submits to this tenant is high', () => {
    const a = analyseHtml(wrap('<form><input name="q"><button>Go</button></form>'));
    expect(a.risk).toBe('medium');
    expect(ruleIds(a)).toContain('HTML-CODE-FORM');
    const b = analyseHtml(wrap('<form action="/sites/seed/_layouts/15/search.aspx"><input name="k"></form>'));
    expect(b.risk).toBe('high');
    expect(b.dependencies[0].reason.ruleId).toBe('HTML-DEP-EXTERNAL-FORM');
    expect(b.dependencies[0].sandboxIncompatible).toBe(true);
  });

  it('localStorage, sessionStorage, indexedDB and document.cookie are high, and documented (not unverified)', () => {
    [
      "localStorage.setItem('a', '1');",
      "sessionStorage.getItem('a');",
      "indexedDB.open('db');",
      "document.cookie = 'a=1';"
    ].forEach((code) => {
      const a = analyseHtml(wrap('<script>' + code + '</script>'));
      expect([code, a.risk]).toEqual([code, 'high']);
    });
    expect(reasonFor(analyseHtml(wrap('<script>localStorage.x = 1;</script>')), 'HTML-CODE-STORAGE')).toContain(
      'location.hash'
    );
  });

  it('window.open, top or parent navigation and history.pushState are flagged', () => {
    ["window.open('/sites/seed');", "top.location.href = '/sites/seed';", 'window.parent.location = x;', "history.pushState({}, '', '?a');"].forEach(
      (code) => {
        const a = analyseHtml(wrap('<script>' + code + '</script>'));
        expect([code, ruleIds(a).indexOf('HTML-CODE-NAVIGATION') >= 0, a.risk]).toEqual([code, true, 'medium']);
      }
    );
    // The LiveData refresh message and location.hash are fine.
    const ok = analyseHtml(
      wrap("<script>parent.postMessage({ type: 'ka-html-viewer-refresh' }, '*'); location.hash = '#a';</script>")
    );
    expect(ok.risk).toBe('low');
  });

  it('web workers and service workers are high', () => {
    ['var w = new Worker(u);', 'var s = new SharedWorker(u);', "navigator.serviceWorker.register('/sw.js');"].forEach(
      (code) => {
        const a = analyseHtml(wrap('<script>' + code + '</script>'));
        expect([code, ruleIds(a).indexOf('HTML-CODE-WORKER') >= 0, a.risk]).toEqual([code, true, 'high']);
      }
    );
  });

  it('eval and inline handlers are allowed by the page CSP and do not raise risk', () => {
    const a = analyseHtml(wrap('<button onclick="go()">x</button><script>eval("1"); new Function("return 1");</script>'));
    expect(a.risk).toBe('low');
  });
});

describe('6. HTML Page content type', () => {
  it('recognises the prefix, child content types and any case', () => {
    expect(isHtmlPageContentTypeId(HTML_PAGE_CONTENT_TYPE_ID_PREFIX)).toBe(true);
    expect(isHtmlPageContentTypeId(HTML_PAGE_CONTENT_TYPE_ID_PREFIX + '00A1B2C3')).toBe(true);
    expect(isHtmlPageContentTypeId(HTML_PAGE_CONTENT_TYPE_ID_PREFIX.toLowerCase())).toBe(true);
    expect(isHtmlPageContentTypeId('0x0101')).toBe(false);
    expect(isHtmlPageContentTypeId('0x0101009D1CB255DA76424F860D91F20E6C4118')).toBe(false);
    expect(isHtmlPageContentTypeId(undefined)).toBe(false);
  });

  it('the scanner notes whether a Site Pages .html item has the HTML Page content type', async () => {
    const site = 'https://contoso.sharepoint.com/sites/seed';
    const item = (id: number, name: string, contentTypeId: string): IListItemRecord => ({
      id,
      fileRef: '/sites/seed/SitePages/' + name,
      fileLeafRef: name,
      fileType: 'html',
      contentTypeId,
      fields: {}
    });
    const provider = new FakeHtmlProvider({
      [site]: {
        web: { id: 'w', url: site, serverRelativeUrl: '/sites/seed', title: 'Seed', webTemplate: 'STS#0' },
        settings: { htmlPagesFeature: 'active', allowHtmlFiles: 'enabled' },
        lists: [
          {
            id: 'sp',
            title: 'Site Pages',
            baseTemplate: 119,
            baseType: 1,
            rootFolderServerRelativeUrl: '/sites/seed/SitePages',
            itemCount: 2,
            hidden: false
          }
        ],
        items: {
          sp: [item(1, 'page.html', HTML_PAGE_CONTENT_TYPE_ID_PREFIX + '00AB'), item(2, 'file.html', '0x0101')]
        },
        files: {
          '/sites/seed/SitePages/page.html': wrap('<p>x</p>'),
          '/sites/seed/SitePages/file.html': wrap('<p>x</p>')
        }
      }
    });
    const settings: IScanSettings = {
      scope: { mode: 'sites', siteUrls: [site], includeSubwebs: false },
      concurrency: 1,
      maxRetries: 0,
      baseBackoffMs: 1,
      maxContentBytes: 1024 * 1024,
      modules: { classic: false, html: true },
      rateCardId: 'default'
    };
    const ctx: ISiteScanContext = {
      siteUrl: site,
      provider,
      settings,
      parser: createDomHtmlParser(),
      signal: { aborted: false },
      logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
      webUrls: [site]
    };
    const r = await createHtmlScanner().scanSite(ctx);
    const notes = (name: string): string[] =>
      r.htmlPages.filter((p) => p.fileName === name)[0].notes.map((n) => n.ruleId);
    expect(notes('page.html')).toContain('HTML-NOTE-HTML-PAGE-CONTENT-TYPE');
    expect(notes('file.html')).toContain('HTML-NOTE-NOT-HTML-PAGE-CONTENT-TYPE');
  });
});
