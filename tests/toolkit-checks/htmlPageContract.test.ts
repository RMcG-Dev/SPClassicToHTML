/**
 * Round 3 (WS-R, live finding 3): the toolkit's sandbox rules apply the SharePoint HTML pages
 * contract from the tenant's /_html guidance (CSP default-src 'none'; img/font/media only data: and
 * blob:; connect-src 'none'; sandbox allow-scripts only), whatever severity the Round 1 analyser gives.
 */
import type { IHtmlCheckFinding } from '../../src/contracts';
import { LIB_MANIFEST_MAX_ENTRIES, runSandboxRules } from '../../src/engine/toolkit/checks';
import { doc, page, PAGE_URL, TENANT_HOSTS } from './support';

const run = (body: string, head = '<title>T</title>'): IHtmlCheckFinding[] => {
  const html = page(body, head);
  return runSandboxRules(doc(html), html, PAGE_URL, { tenantHosts: TENANT_HOSTS }).findings;
};
const high = (f: IHtmlCheckFinding[]): IHtmlCheckFinding[] => f.filter((x) => x.severity === 'high');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('HTML page contract: external resources', () => {
  it.each([
    ['a same-tenant image', '<img src="https://contoso.sharepoint.com/sites/team/SiteAssets/a.png" alt="a">', /data: address/],
    ['a server-relative image', '<img src="/sites/team/SiteAssets/a.png" alt="a">', /data: address/],
    ['a same-tenant script', '<script src="/sites/team/SiteAssets/app.js"></script>', /inline <script>/],
    ['a Microsoft CDN script', '<script src="https://res-1.cdn.office.net/files/chart.js/4.4.0/chart.umd.min.js"></script>', /ka-lib-manifest/],
    ['a same-tenant stylesheet', '<link rel="stylesheet" href="/sites/team/SiteAssets/a.css">', /<style>/],
    ['a CSS background from this tenant', '<p style="background:url(/sites/team/SiteAssets/bg.png)">x</p>', /data: address/],
    ['a CSS @import', '<style>@import "/sites/team/SiteAssets/a.css";</style>', /<style>/],
    ['a web font from this tenant', '<style>@font-face{font-family:x;src:url(/sites/team/SiteAssets/x.woff2)}</style>', /fontFamily/],
    ['a same-tenant video', '<video src="/sites/team/SiteAssets/v.mp4" controls></video>', /data: address/],
    ['a same-tenant frame', '<iframe src="/sites/team/SitePages/x.aspx" title="x"></iframe>', /frames/],
    ['a same-tenant fetch', '<script>fetch("/sites/team/_api/web")</script>', /ka-livedata-manifest/],
    ['a data: script', '<script src="data:text/javascript,alert(1)"></script>', /inline <script>/]
  ])('%s is an error (high)', (_label, body, remediation) => {
    const f = high(run(body));
    expect(f.length).toBeGreaterThan(0);
    expect(f.some((x) => remediation.test(x.remediation))).toBe(true);
    // No stale advice: nothing suggests Site Assets or a CDN as the fix.
    f.forEach((x) => expect(x.remediation + x.message).not.toMatch(/Move images and media to Site Assets|Microsoft-managed CDN build is supported;|UNVERIFIED/));
  });

  it('data: and blob: images, inline styles and scripts, and in-page links raise nothing', () => {
    expect(
      run(
        '<img src="' + PNG + '" alt="a"><p style="color:#333">x</p><a href="#top">Top</a>' +
          '<script>document.getElementById("x");</script>',
        '<title>T</title><style>body{font-family:var(--fontFamily, "Segoe UI")}</style>'
      )
    ).toEqual([]);
  });

  it('names the curated library to declare when a known library is loaded from a file', () => {
    const f = high(run('<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js"></script>'));
    expect(f[0].remediation).toMatch(/declare "chart\.js" \(no version\) in a ka-lib-manifest/);
  });
});

describe('HTML page contract: blocked APIs, forms and popups', () => {
  it.each([
    ['navigator.sendBeacon', '<script>navigator.sendBeacon("/x", "y")</script>', 'high'],
    ['EventSource', '<script>var s = new EventSource("/x");</script>', 'high'],
    ['a web worker', '<script>var w = new Worker("w.js");</script>', 'high'],
    ['a dynamic import()', '<script>import("./m.js").then(function(){});</script>', 'high'],
    ['a module script', '<script type="module">console.log(1)</script>', 'high'],
    ['history.pushState', '<script>history.pushState({}, "", "?a=1")</script>', 'medium'],
    ['window.open in a handler', '<button type="button" onclick="window.open(\'x\')">Open</button>', 'medium']
  ])('%s is reported', (_label, body, severity) => {
    const f = run(body).filter((x) => x.ruleId === 'HTML-CSP-BLOCKED-API');
    expect(f.map((x) => x.severity)).toContain(severity);
  });

  it('API names inside JSON data or text are not reported', () => {
    expect(
      run('<p>Call window.open( or new Worker( in prose.</p><script type="application/json" class="x">"navigator.sendBeacon("</script>').filter(
        (x) => x.ruleId === 'HTML-CSP-BLOCKED-API'
      )
    ).toEqual([]);
  });

  it('a form is reported as medium: HTML pages cannot submit forms', () => {
    const f = run('<form><label for="q">Q</label><input id="q"><button>Go</button></form>').filter((x) => x.ruleId === 'HTML-CSP-FORM');
    expect(f.map((x) => x.severity)).toEqual(['medium']);
  });
});

describe('HTML page contract: manifests', () => {
  const lib = (json: string): string => '<script type="application/json" class="ka-lib-manifest">' + json + '</script>';
  const libFindings = (head: string, body = ''): IHtmlCheckFinding[] =>
    run(body, '<title>T</title>' + head).filter((x) => x.ruleId === 'HTML-PLATFORM-LIB-MANIFEST');

  it('curated names before the scripts are info', () => {
    expect(LIB_MANIFEST_MAX_ENTRIES).toBe(6);
    const f = libFindings(lib('["d3", "@floating-ui/dom", "gsap"]'), '<script>d3.select("body")</script>');
    expect(f.map((x) => x.severity)).toEqual(['info']);
  });

  it.each([
    ['an unknown name', lib('["jquery"]'), /not a curated library name/],
    ['a versioned name', lib('["chart.js@4"]'), /not a curated library name/],
    ['an object entry', lib('[{"name":"d3"}]'), /plain name strings/],
    ['too many entries', lib(JSON.stringify(['d3', 'gsap', 'lucide', 'mermaid', 'chart.js', 'react', 'fluentui'])), /more than 6/]
  ])('%s is medium', (_label, head, problem) => {
    const f = libFindings(head);
    expect(f[0].severity).toBe('medium');
    expect(f[0].message).toMatch(problem);
  });

  it('a manifest after an authored script is medium; two manifests add a low note', () => {
    const late = libFindings('<script>var a = 1;</script>' + lib('["d3"]'));
    expect(late[0].severity).toBe('medium');
    expect(late[0].message).toMatch(/after an authored script/);
    const two = libFindings(lib('["d3"]') + lib('["gsap"]'));
    expect(two.map((x) => x.severity).sort()).toEqual(['info', 'info', 'low']);
  });

  const live = (json: string): IHtmlCheckFinding[] =>
    run('', '<title>T</title><script type="application/json" class="ka-livedata-manifest">' + json + '</script>').filter(
      (x) => x.ruleId === 'HTML-LIVEDATA-MANIFEST'
    );

  it.each([
    ['a file without fileName', '[{"spItemUrl":"https://contoso.sharepoint.com/_api/v2.0/drives/d/items/i"}]', /fileName/],
    ['a file URL without drive and item', '[{"spItemUrl":"https://contoso.sharepoint.com/sites/team/data.csv","fileName":"data.csv"}]', /drives/],
    ['a list without listId', '[{"kind":"list","spItemUrl":"list:https://contoso.sharepoint.com/sites/team/x","webUrl":"https://contoso.sharepoint.com/sites/team"}]', /listId/],
    ['a list with a URL key', '[{"kind":"list","spItemUrl":"https://contoso.sharepoint.com/x","webUrl":"w","listId":"l"}]', /list:/]
  ])('LiveData: %s is medium', (_label, json, problem) => {
    const f = live(json);
    expect(f[0].severity).toBe('medium');
    expect(f[0].message).toMatch(problem);
  });

  it('LiveData: complete file and list entries are info', () => {
    const f = live(
      '[{"spItemUrl":"https://contoso.sharepoint.com/_api/v2.0/drives/d/items/i","fileName":"data.csv"},' +
        '{"kind":"list","spItemUrl":"list:https://contoso.sharepoint.com/sites/team/l","webUrl":"https://contoso.sharepoint.com/sites/team","listId":"l"}]'
    );
    expect(f.map((x) => x.severity)).toEqual(['info']);
  });
});
