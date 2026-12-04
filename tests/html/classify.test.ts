import { classifyReference, detectLibrary, MICROSOFT_CDN_HOSTS } from '../../src/engine/scan/html';
import { isAllowListed, normaliseAllowListDomain } from '../../src/engine/scan/html/classify';
import { analyseFixture, PAGE_URL, TENANT_HOSTS } from './support/fixtures';
import type { IClassifyContext } from '../../src/engine/scan/html/classify';

const ctx = (allow: string[] = []): IClassifyContext => ({
  baseUrl: PAGE_URL,
  tenantHosts: TENANT_HOSTS,
  allowListDomains: allow.map(normaliseAllowListDomain)
});

describe('origin classification', () => {
  it('same-tenant: relative URLs and tenant hosts', () => {
    const rel = classifyReference('../SiteAssets/app.js', 'script', ctx())!;
    expect(rel.originClass).toBe('same-tenant');
    expect(rel.resolvedUrl).toBe('https://contoso.sharepoint.com/sites/seed/SiteAssets/app.js');
    expect(rel.sandboxIncompatible).toBe(false);
    const my = classifyReference('https://contoso-my.sharepoint.com/personal/x/doc.png', 'image', ctx())!;
    expect(my.originClass).toBe('same-tenant');
    expect(my.reason.ruleId).toBe('HTML-DEP-SAME-TENANT');
  });

  it('microsoft-cdn-supported: a supported library on a configured Microsoft CDN host', () => {
    MICROSOFT_CDN_HOSTS.forEach((h) => {
      const d = classifyReference('https://' + h + '/libs/chart.js/4.4.0/chart.umd.min.js', 'script', ctx())!;
      expect(d.originClass).toBe('microsoft-cdn-supported');
      expect(d.sandboxIncompatible).toBe(false);
      expect(d.library).toBe('chart.js@4.4.0');
    });
    [
      'mermaid/10.9.0/mermaid.min.js',
      'react/18.3.1/react.production.min.js',
      'react-dom/18.3.1/react-dom.production.min.js',
      'babylonjs/7.0.0/babylon.js',
      '@fluentui/react/8.0.0/fluentui-react.js'
    ].forEach((p) => {
      expect(classifyReference('https://res.cdn.office.net/' + p, 'script', ctx())!.originClass).toBe(
        'microsoft-cdn-supported'
      );
    });
  });

  it('a non-supported library on a Microsoft host is blocked-other', () => {
    const d = classifyReference('https://res.cdn.office.net/libs/jquery-3.7.1.min.js', 'script', ctx())!;
    expect(d.originClass).toBe('blocked-other');
    expect(d.reason.text).toContain('Microsoft-owned');
  });

  it('a supported library on a public CDN is blocked-other with a suggestion to switch', () => {
    [
      'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.0/chart.umd.min.js',
      'https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js',
      'https://unpkg.com/react@18/umd/react.production.min.js'
    ].forEach((u) => {
      const d = classifyReference(u, 'script', ctx())!;
      expect(d.originClass).toBe('blocked-other');
      expect(d.sandboxIncompatible).toBe(true);
      expect(d.reason.ruleId).toBe('HTML-DEP-PUBLIC-CDN-SUPPORTED-LIBRARY');
      expect(d.reason.text).toContain('Microsoft-managed CDN');
    });
  });

  it('allow-list-required: external links and iframes', () => {
    const link = classifyReference('https://www.fabrikam.example/', 'link', ctx())!;
    expect(link.originClass).toBe('allow-list-required');
    expect(link.needsAllowList).toBe(true);
    expect(link.sandboxIncompatible).toBe(false);
    const frame = classifyReference('https://www.youtube.com/embed/x', 'iframe', ctx())!;
    expect(frame.originClass).toBe('allow-list-required');
    expect(frame.needsAllowList).toBe(true);
    expect(frame.reason.ruleId).toBe('HTML-DEP-IFRAME-ALLOW-LIST');
  });

  it('links to another SharePoint tenant need no allow-list entry', () => {
    const d = classifyReference('https://fabrikam.sharepoint.com/sites/x', 'link', ctx())!;
    expect(d.needsAllowList).toBe(false);
    expect(d.reason.ruleId).toBe('HTML-DEP-OTHER-TENANT-LINK');
    // ...but scripts from another tenant are still blocked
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

  it('external media reason says it is likely blocked and should be verified', () => {
    const d = classifyReference('https://img.fabrikam.example/a.png', 'image', ctx())!;
    expect(d.reason.text).toContain('verify on a live tenant');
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
      version: '4.4.0'
    });
    expect(detectLibrary('/jquery-3.7.1.min.js')!.name).toBe('jquery');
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

  it('a link or iframe to an allowed domain needs no allow-list entry and says so', () => {
    const a = analyseFixture('external-iframe.html', { allowListDomains: ['youtube.com'] });
    const d = a.dependencies[0];
    expect(d.originClass).toBe('allow-list-required');
    expect(d.needsAllowList).toBe(false);
    expect(d.reason.ruleId).toBe('HTML-DEP-ALLOW-LISTED');
    expect(d.reason.text).toContain('already');
    expect(a.risk).toBe('low');
  });

  it('the allow list does not unblock scripts or outbound calls', () => {
    const d = classifyReference('https://api.fabrikam.example/x', 'fetch', ctx(['fabrikam.example']))!;
    expect(d.originClass).toBe('blocked-other');
  });
});
