import { classifyReference, detectLibrary, MICROSOFT_CDN_HOSTS } from '../../src/engine/scan/html';
import { isAllowListed, normaliseAllowListDomain } from '../../src/engine/scan/html/classify';
import { analyseFixture, PAGE_URL, TENANT_HOSTS } from './support/fixtures';
import type { IClassifyContext } from '../../src/engine/scan/html/classify';

const ctx = (allow: string[] = []): IClassifyContext => ({
  baseUrl: PAGE_URL,
  tenantHosts: TENANT_HOSTS,
  allowListDomains: allow.map(normaliseAllowListDomain)
});

describe('origin classification (HTML page CSP: no external resource loads from any host)', () => {
  // Round 3 (WS-Q): Round 1 reported same-tenant resources as allowed (sandboxIncompatible false).
  it('same-tenant resources are blocked: relative URLs and tenant hosts', () => {
    const rel = classifyReference('../SiteAssets/app.js', 'script', ctx())!;
    expect(rel.originClass).toBe('same-tenant');
    expect(rel.resolvedUrl).toBe('https://contoso.sharepoint.com/sites/seed/SiteAssets/app.js');
    expect(rel.sandboxIncompatible).toBe(true);
    expect(rel.reason.ruleId).toBe('HTML-DEP-EXTERNAL-SCRIPT');
    expect(rel.reason.text).toContain('this tenant');
    expect(rel.reason.text).toContain('Content Security Policy');
    const my = classifyReference('https://contoso-my.sharepoint.com/personal/x/doc.png', 'image', ctx())!;
    expect(my.originClass).toBe('same-tenant');
    expect(my.sandboxIncompatible).toBe(true);
    expect(my.reason.ruleId).toBe('HTML-DEP-EXTERNAL-MEDIA');
  });

  it('every resource role is blocked for a same-tenant address', () => {
    const cases: Array<[Parameters<typeof classifyReference>[1], string]> = [
      ['script', 'HTML-DEP-EXTERNAL-SCRIPT'],
      ['stylesheet', 'HTML-DEP-EXTERNAL-STYLESHEET'],
      ['css-import', 'HTML-DEP-EXTERNAL-STYLESHEET'],
      ['font', 'HTML-DEP-EXTERNAL-FONT'],
      ['image', 'HTML-DEP-EXTERNAL-MEDIA'],
      ['media', 'HTML-DEP-EXTERNAL-MEDIA'],
      ['css-url', 'HTML-DEP-EXTERNAL-MEDIA'],
      ['iframe', 'HTML-DEP-EMBEDDED-FRAME'],
      ['form', 'HTML-DEP-EXTERNAL-FORM'],
      ['fetch', 'HTML-DEP-TENANT-DATA-CALL'],
      ['xhr', 'HTML-DEP-TENANT-DATA-CALL'],
      ['websocket', 'HTML-DEP-TENANT-DATA-CALL']
    ];
    cases.forEach(([role, rule]) => {
      const d = classifyReference('/sites/seed/SiteAssets/x', role, ctx())!;
      expect([role, d.sandboxIncompatible, d.reason.ruleId]).toEqual([role, true, rule]);
    });
  });

  // Round 3 (WS-Q): Round 1 rated a provided library on a Microsoft CDN host as 'microsoft-cdn-supported'.
  it('a provided library on a Microsoft CDN host is blocked and points to the ka-lib-manifest', () => {
    MICROSOFT_CDN_HOSTS.forEach((h) => {
      const d = classifyReference('https://' + h + '/libs/chart.js/4.4.0/chart.umd.min.js', 'script', ctx())!;
      expect(d.originClass).toBe('blocked-other');
      expect(d.sandboxIncompatible).toBe(true);
      expect(d.library).toBe('chart.js@4.4.0');
      expect(d.reason.ruleId).toBe('HTML-DEP-PUBLIC-CDN-SUPPORTED-LIBRARY');
      expect(d.reason.text).toContain('declare "chart.js" in a ka-lib-manifest');
      expect(d.reason.text).toContain('Microsoft CDN');
    });
    const names: Array<[string, string]> = [
      ['mermaid/10.9.0/mermaid.min.js', 'mermaid'],
      ['react/18.3.1/react.production.min.js', 'react'],
      ['react-dom/18.3.1/react-dom.production.min.js', 'react'],
      ['babylonjs/7.0.0/babylon.js', 'babylon'],
      ['@fluentui/react/8.0.0/fluentui-react.js', 'fluentui'],
      ['d3@7/dist/d3.min.js', 'd3'],
      ['gsap/3.12.5/gsap.min.js', 'gsap'],
      ['@floating-ui/dom@1.7.4/dist/floating-ui.dom.umd.min.js', '@floating-ui/dom']
    ];
    names.forEach(([p, name]) => {
      const d = classifyReference('https://res.cdn.office.net/' + p, 'script', ctx())!;
      expect([p, d.sandboxIncompatible, d.reason.text.indexOf('"' + name + '"') >= 0]).toEqual([p, true, true]);
    });
  });

  it('a library SharePoint does not provide is blocked, even on a Microsoft host', () => {
    const d = classifyReference('https://res.cdn.office.net/libs/jquery-3.7.1.min.js', 'script', ctx())!;
    expect(d.originClass).toBe('blocked-other');
    expect(d.sandboxIncompatible).toBe(true);
    expect(d.reason.ruleId).toBe('HTML-DEP-EXTERNAL-SCRIPT');
    expect(d.reason.text).toContain('Microsoft CDN');
    expect(d.reason.text).toContain('does not provide');
  });

  it('a provided library on a public CDN is blocked with the ka-lib-manifest advice', () => {
    [
      'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.0/chart.umd.min.js',
      'https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js',
      'https://unpkg.com/react@18/umd/react.production.min.js'
    ].forEach((u) => {
      const d = classifyReference(u, 'script', ctx())!;
      expect(d.originClass).toBe('blocked-other');
      expect(d.sandboxIncompatible).toBe(true);
      expect(d.reason.ruleId).toBe('HTML-DEP-PUBLIC-CDN-SUPPORTED-LIBRARY');
      expect(d.reason.text).toContain('ka-lib-manifest');
      expect(d.reason.text).not.toContain('Microsoft-managed CDN');
    });
  });

  it('external links need review; iframes are blocked for every host', () => {
    const link = classifyReference('https://www.fabrikam.example/', 'link', ctx())!;
    expect(link.originClass).toBe('allow-list-required');
    expect(link.needsAllowList).toBe(true);
    expect(link.sandboxIncompatible).toBe(false);
    // Round 3 (WS-Q): Round 1 rated iframes as needing an allow-list entry (medium).
    const frame = classifyReference('https://www.youtube.com/embed/x', 'iframe', ctx(['youtube.com']))!;
    expect(frame.sandboxIncompatible).toBe(true);
    expect(frame.needsAllowList).toBe(false);
    expect(frame.reason.ruleId).toBe('HTML-DEP-EMBEDDED-FRAME');
    expect(classifyReference('/sites/seed/SitePages/x.aspx', 'iframe', ctx())!.sandboxIncompatible).toBe(true);
  });

  it('links to this tenant and to the HTML pages link allow list open', () => {
    expect(classifyReference('/sites/seed/SitePages/x.html', 'link', ctx())!.reason.ruleId).toBe(
      'HTML-DEP-SAME-TENANT'
    );
    ['https://1drv.ms/x', 'https://onedrive.cloud.microsoft/x', 'https://microsoft.ghe.com/x'].forEach((u) => {
      const d = classifyReference(u, 'link', ctx())!;
      expect(d.reason.ruleId).toBe('HTML-DEP-ALLOW-LISTED');
      expect(d.needsAllowList).toBe(false);
    });
  });

  it('links to another SharePoint tenant are flagged for review; its scripts are blocked', () => {
    const d = classifyReference('https://fabrikam.sharepoint.com/sites/x', 'link', ctx())!;
    expect(d.needsAllowList).toBe(false);
    expect(d.reason.ruleId).toBe('HTML-DEP-OTHER-TENANT-LINK');
    expect(classifyReference('https://fabrikam.sharepoint.com/x.js', 'script', ctx())!.originClass).toBe(
      'blocked-other'
    );
  });

  it('blocked-other: external scripts, stylesheets, fonts, outbound calls, forms, media', () => {
    const cases: Array<[string, Parameters<typeof classifyReference>[1], string]> = [
      ['https://code.jquery.com/jquery-3.7.1.min.js', 'script', 'HTML-DEP-EXTERNAL-SCRIPT'],
      ['https://cdn.fabrikam.example/a.css', 'stylesheet', 'HTML-DEP-EXTERNAL-STYLESHEET'],
      ['https://cdn.fabrikam.example/a.css', 'css-import', 'HTML-DEP-EXTERNAL-STYLESHEET'],
      ['https://fonts.fabrikam.example/a.woff2', 'font', 'HTML-DEP-EXTERNAL-FONT'],
      ['https://api.fabrikam.example/x', 'fetch', 'HTML-DEP-OUTBOUND-CALL'],
      ['https://api.fabrikam.example/x', 'xhr', 'HTML-DEP-OUTBOUND-CALL'],
      ['wss://api.fabrikam.example/x', 'websocket', 'HTML-DEP-OUTBOUND-CALL'],
      ['https://forms.fabrikam.example/x', 'form', 'HTML-DEP-EXTERNAL-FORM'],
      ['https://img.fabrikam.example/a.png', 'image', 'HTML-DEP-EXTERNAL-MEDIA'],
      ['https://img.fabrikam.example/a.mp4', 'media', 'HTML-DEP-EXTERNAL-MEDIA'],
      ['https://img.fabrikam.example/a.png', 'css-url', 'HTML-DEP-EXTERNAL-MEDIA']
    ];
    cases.forEach(([url, role, rule]) => {
      const d = classifyReference(url, role, ctx())!;
      expect(d.originClass).toBe('blocked-other');
      expect(d.sandboxIncompatible).toBe(true);
      expect(d.reason.ruleId).toBe(rule);
    });
  });

  // Round 3 (WS-Q): Round 1 said external media was only "likely blocked" and asked for live verification.
  it('blocked resource reasons say why (the page CSP) and what to do', () => {
    const img = classifyReference('https://img.fabrikam.example/a.png', 'image', ctx())!;
    expect(img.reason.text).toContain('Content Security Policy');
    expect(img.reason.text).toContain('data: URI');
    expect(img.reason.text).not.toContain('verify on a live tenant');
    const css = classifyReference('https://cdn.fabrikam.example/a.css', 'stylesheet', ctx())!;
    expect(css.reason.text).toContain('<style>');
    const script = classifyReference('https://cdn.fabrikam.example/a.js', 'script', ctx())!;
    expect(script.reason.text).toContain('inline <script>');
    expect(script.reason.text).toContain('ka-lib-manifest');
  });

  it('network call reasons point to the ka-livedata-manifest', () => {
    const tenant = classifyReference('/sites/seed/_api/web/lists', 'fetch', ctx())!;
    expect(tenant.reason.text).toContain('ka-livedata-manifest');
    expect(tenant.reason.text).toContain('SharePoint REST');
    expect(classifyReference('https://api.fabrikam.example/x', 'xhr', ctx())!.reason.text).toContain(
      'ka-livedata-manifest'
    );
  });

  it('data: URIs are allowed for images, fonts and media only', () => {
    const png = 'data:image/png;base64,AAAA';
    ['image', 'media', 'font', 'css-url'].forEach((role) => {
      const d = classifyReference(png, role as Parameters<typeof classifyReference>[1], ctx())!;
      expect([role, d.sandboxIncompatible, d.reason.ruleId]).toEqual([role, false, 'HTML-DEP-DATA-URI']);
    });
    const js = classifyReference('data:text/javascript,alert(1)', 'script', ctx())!;
    expect(js.sandboxIncompatible).toBe(true);
    expect(js.reason.ruleId).toBe('HTML-DEP-EXTERNAL-SCRIPT');
    const css = classifyReference('data:text/css,body{}', 'stylesheet', ctx())!;
    expect(css.reason.ruleId).toBe('HTML-DEP-EXTERNAL-STYLESHEET');
  });

  it('external form GET is also blocked (no GET navigation exception)', () => {
    const d = classifyReference('https://search.fabrikam.example/', 'form', ctx(), { formMethod: 'get' })!;
    expect(d.originClass).toBe('blocked-other');
    expect(d.reason.text).toContain('GET');
  });

  it('skips fragments, mailto, tel and javascript', () => {
    ['#a', 'mailto:x@y.example', 'tel:1', ' javascript:void(0)', ''].forEach((r) => {
      expect(classifyReference(r, 'link', ctx())).toBeUndefined();
    });
  });

  it('library detection', () => {
    expect(detectLibrary('/npm/chart.js@4.4.0/dist/chart.umd.min.js')).toEqual({
      name: 'chart.js',
      supported: true,
      manifestName: 'chart.js',
      version: '4.4.0'
    });
    expect(detectLibrary('/jquery-3.7.1.min.js')!.name).toBe('jquery');
    expect(detectLibrary('/jquery-3.7.1.min.js')!.manifestName).toBeUndefined();
    expect(detectLibrary('/npm/d3@7/dist/d3.min.js')!.manifestName).toBe('d3');
    expect(detectLibrary('/app/main.js')).toBeUndefined();
  });
});

describe('allow-list handling', () => {
  it('normalises entries and matches sub-domains', () => {
    expect(normaliseAllowListDomain('https://*.YouTube.com/embed')).toBe('youtube.com');
    expect(isAllowListed('www.youtube.com', ['youtube.com'])).toBe(true);
    expect(isAllowListed('youtube.com', ['youtube.com'])).toBe(true);
    expect(isAllowListed('notyoutube.com', ['youtube.com'])).toBe(false);
  });

  it('a link to an allowed domain needs no allow-list entry and says so', () => {
    const d = classifyReference('https://www.youtube.com/watch', 'link', ctx(['youtube.com']))!;
    expect(d.originClass).toBe('allow-list-required');
    expect(d.needsAllowList).toBe(false);
    expect(d.reason.ruleId).toBe('HTML-DEP-ALLOW-LISTED');
    expect(d.reason.text).toContain('allow list');
  });

  // Round 3 (WS-Q): Round 1 rated an allow-listed iframe as low risk.
  it('the allow list does not unblock an iframe', () => {
    const a = analyseFixture('external-iframe.html', { allowListDomains: ['youtube.com'] });
    expect(a.dependencies[0].reason.ruleId).toBe('HTML-DEP-EMBEDDED-FRAME');
    expect(a.risk).toBe('high');
  });

  it('the allow list does not unblock scripts or outbound calls', () => {
    const d = classifyReference('https://api.fabrikam.example/x', 'fetch', ctx(['fabrikam.example']))!;
    expect(d.originClass).toBe('blocked-other');
    expect(d.sandboxIncompatible).toBe(true);
  });
});
