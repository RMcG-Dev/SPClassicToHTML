import type { IExternalDependency } from '../../src/contracts';
import { analyseFixture, analyseHtml, depBy, patternCount, ruleIds } from './support/fixtures';
import { DATA_URI_REFERENCE_MAX_CHARS, LARGE_INLINE_DATA_THRESHOLD_CHARS } from '../../src/engine/scan/html';
import { parseMetaRefreshUrl, parseSrcset } from '../../src/engine/scan/html/util';
import { extractCssReferences } from '../../src/engine/scan/html/css';
import { scanScriptText, stripJsComments } from '../../src/engine/scan/html/script';

const wrap = (body: string, head = ''): string =>
  '<!DOCTYPE html><html><head>' + head + '</head><body>' + body + '</body></html>';

describe('dependency extractors', () => {
  it('script src', () => {
    const a = analyseFixture('external-scripts.html');
    const jq = depBy(a, (d) => d.kind === 'script' && d.host === 'code.jquery.com');
    expect(jq.library).toBe('jquery@3.7.1');
    const chart = depBy(a, (d) => d.kind === 'script' && d.host === 'cdnjs.cloudflare.com');
    expect(chart.library).toBe('chart.js@4.4.0');
  });

  it('link href: stylesheet, preload font, icon, other', () => {
    const a = analyseHtml(
      wrap(
        '',
        '<link rel="stylesheet" href="https://cdn.fabrikam.example/a.css">' +
          '<link rel="preload" as="font" href="https://cdn.fabrikam.example/f.woff2">' +
          '<link rel="preload" as="script" href="https://cdn.fabrikam.example/p.js">' +
          '<link rel="modulepreload" href="/sites/seed/SiteAssets/m.js">' +
          '<link rel="shortcut icon" href="https://cdn.fabrikam.example/favicon.ico">' +
          '<link rel="canonical" href="https://www.fabrikam.example/page">'
      )
    );
    expect(depBy(a, (d) => d.reference.indexOf('a.css') > 0).kind).toBe('stylesheet');
    expect(depBy(a, (d) => d.reference.indexOf('f.woff2') > 0).kind).toBe('font');
    expect(depBy(a, (d) => d.reference.indexOf('p.js') > 0).kind).toBe('script');
    expect(depBy(a, (d) => d.reference.indexOf('m.js') > 0).kind).toBe('script');
    // Round 3 (WS-Q): an icon is no longer an image dependency; the page frame shows no favicon.
    const icon = depBy(a, (d) => d.reference.indexOf('favicon') > 0);
    expect(icon.kind).toBe('other');
    expect(icon.sandboxIncompatible).toBe(false);
    const canon = depBy(a, (d) => d.reference.indexOf('/page') > 0);
    expect(canon.kind).toBe('other');
    expect(canon.reason.ruleId).toBe('HTML-DEP-EXTERNAL-OTHER');
    expect(canon.sandboxIncompatible).toBe(false);
  });

  it('img src and srcset, picture source, video/audio/source/track src and poster', () => {
    const a = analyseFixture('data-uri-srcset.html');
    const refs = a.dependencies.map((d) => d.kind + ' ' + (d.resolvedUrl || d.reference));
    expect(refs).toEqual(
      expect.arrayContaining([
        'image https://contoso.sharepoint.com/sites/seed/SiteAssets/small.png',
        'image https://images.fabrikam.example/large.png',
        'image https://images.fabrikam.example/hero.webp',
        'image https://contoso.sharepoint.com/sites/seed/SiteAssets/hero.jpg',
        'media https://media.fabrikam.example/intro.mp4',
        'image https://media.fabrikam.example/poster.jpg',
        'media https://media.fabrikam.example/intro.webm',
        'media https://media.fabrikam.example/intro.vtt',
        'media https://contoso.sharepoint.com/sites/seed/SiteAssets/jingle.mp3'
      ])
    );
  });

  it('srcset parser handles descriptors, commas and data URIs', () => {
    expect(parseSrcset('a.png 1x, b.png 2x')).toEqual(['a.png', 'b.png']);
    expect(parseSrcset('a.png 480w,b.png 800w')).toEqual(['a.png', 'b.png']);
    expect(parseSrcset('data:image/png;base64,AAA= 1x, c.png 2x')).toEqual([
      'data:image/png;base64,AAA=',
      'c.png'
    ]);
    expect(parseSrcset('  ')).toEqual([]);
  });

  it('iframe, frame, embed and object', () => {
    const a = analyseHtml(
      wrap(
        '<iframe src="https://www.youtube.com/embed/x"></iframe><embed src="https://media.fabrikam.example/a.swf">' +
          '<object data="https://media.fabrikam.example/b.pdf"></object>'
      )
    );
    expect(a.dependencies.filter((d) => d.kind === 'iframe').length).toBe(3);
    const fs = analyseHtml(
      '<html><frameset><frame src="https://www.fabrikam.example/f.html"></frameset></html>'
    );
    expect(depBy(fs, (d) => d.kind === 'iframe').host).toBe('www.fabrikam.example');
  });

  it('form action and formaction', () => {
    const a = analyseFixture('external-form.html');
    const f = depBy(a, (d) => d.kind === 'form-action');
    expect(f.host).toBe('forms.fabrikam.example');
    expect(f.reason.text).toContain('POST');
    const b = analyseHtml(
      wrap(
        '<form><button formaction="https://x.fabrikam.example/go">Go</button></form><form action=""></form>'
      )
    );
    expect(b.dependencies.filter((d) => d.kind === 'form-action').length).toBe(1);
  });

  it('a href and area href, skipping fragments, mailto and tel', () => {
    const a = analyseHtml(
      wrap(
        '<a href="https://www.fabrikam.example/">x</a><map><area href="https://maps.fabrikam.example/" alt=""></map>' +
          '<a href="#top">t</a><a href="mailto:a@b.example">m</a><a href="tel:123">t</a><a>none</a>'
      )
    );
    expect(a.dependencies.map((d) => d.kind + ' ' + d.host)).toEqual([
      'link www.fabrikam.example',
      'link maps.fabrikam.example'
    ]);
  });

  it('@import and url() in <style> and style attributes, fonts in @font-face', () => {
    const a = analyseFixture('remote-fonts.html');
    const kinds = a.dependencies.map((d) => d.kind + ' ' + d.host);
    expect(kinds).toEqual(
      expect.arrayContaining([
        'stylesheet fonts.googleapis.com',
        'font fonts.gstatic.com',
        'css-import fonts.googleapis.com',
        'css-import cdn.fabrikam.example',
        'font fonts.fabrikam.example'
      ])
    );
    expect(
      a.dependencies.filter((d) => d.kind === 'font' && d.host === 'fonts.fabrikam.example').length
    ).toBe(2);
    expect(a.dependencies.some((d) => (d.host || '').indexOf('commented') === 0)).toBe(false);

    const s = analyseHtml(
      wrap('<div style="background-image: url(\'https://img.fabrikam.example/bg.png\')">x</div>')
    );
    expect(depBy(s, (d) => d.kind === 'css-url').host).toBe('img.fabrikam.example');
  });

  it('css extractor does not double count @import url()', () => {
    expect(extractCssReferences('@import url(a.css); .x { background: url("b.png") }')).toEqual([
      { ref: 'a.css', role: 'css-import' },
      { ref: 'b.png', role: 'css-url' }
    ]);
  });

  it('meta refresh records a pattern and a navigation link', () => {
    const a = analyseFixture('base-meta.html');
    expect(patternCount(a, 'meta-refresh')).toBe(1);
    expect(depBy(a, (d) => d.kind === 'link' && d.host === 'www.fabrikam.example').needsAllowList).toBe(true);
    expect(parseMetaRefreshUrl('5')).toBeUndefined();
    expect(parseMetaRefreshUrl("0;URL='https://x.example/'")).toBe('https://x.example/');
  });

  it('base href: relative references resolve against <base>', () => {
    const a = analyseFixture('base-meta.html');
    const s = depBy(a, (d) => d.kind === 'script');
    expect(s.resolvedUrl).toBe('https://static.fabrikam.example/app/lib/app.js');
    expect(s.originClass).toBe('blocked-other');
    expect(depBy(a, (d) => d.reference === 'docs/index.html').resolvedUrl).toBe(
      'https://static.fabrikam.example/app/docs/index.html'
    );
  });

  it('data: URIs are recorded as data-uri with a truncated reference', () => {
    const a = analyseFixture('data-uri-srcset.html');
    const d = depBy(a, (x) => x.kind === 'data-uri');
    expect(d.reference.length).toBeLessThanOrEqual(DATA_URI_REFERENCE_MAX_CHARS + 3);
    expect(d.reference.indexOf('data:image/png')).toBe(0);
    expect(d.reference).not.toContain('ElFTkSuQmCC');
    expect(d.originClass).toBe('same-tenant');
    expect(d.sandboxIncompatible).toBe(false);
  });

  it('svg image href', () => {
    const a = analyseHtml(wrap('<svg><image href="https://img.fabrikam.example/s.png"></image></svg>'));
    expect(depBy(a, (d) => d.kind === 'image').host).toBe('img.fabrikam.example');
  });

  it('duplicate references are recorded once', () => {
    const a = analyseHtml(
      wrap('<img src="https://img.fabrikam.example/a.png"><img src="https://img.fabrikam.example/a.png">')
    );
    expect(a.dependencies.length).toBe(1);
  });

  it('title is read from the document', () => {
    expect(analyseFixture('clean.html').title).toBe('Team welcome (clean)');
  });
});

describe('inline script code patterns', () => {
  it('fetch, XMLHttpRequest, WebSocket, EventSource and sendBeacon targets', () => {
    const a = analyseFixture('fetch.html');
    const ext = (host: string): IExternalDependency => depBy(a, (d) => d.host === host);
    expect(ext('api.fabrikam.example').kind).toBe('fetch');
    expect(ext('data.fabrikam.example').kind).toBe('xhr');
    expect(ext('live.fabrikam.example').kind).toBe('websocket');
    expect(ext('events.fabrikam.example').kind).toBe('websocket');
    expect(ext('telemetry.fabrikam.example').kind).toBe('fetch');
    const tenant = depBy(a, (d) => d.host === 'contoso.sharepoint.com');
    expect(tenant.kind).toBe('fetch');
    expect(tenant.originClass).toBe('same-tenant');
    expect(tenant.reason.ruleId).toBe('HTML-DEP-TENANT-DATA-CALL');
    expect(patternCount(a, 'fetch')).toBe(4); // 3 fetch + 1 beacon
    expect(patternCount(a, 'xhr')).toBe(1);
    expect(patternCount(a, 'websocket')).toBe(2);
    expect(ruleIds(a)).toContain('HTML-CODE-OUTBOUND-UNRESOLVED');
  });

  it('jQuery and axios calls', () => {
    const r = scanScriptText(
      "$.getJSON('https://a.fabrikam.example/x'); axios.get('https://b.fabrikam.example/y'); $.ajax(opts);"
    );
    expect(r.urls.map((u) => u.role + ' ' + u.ref)).toEqual([
      'xhr https://a.fabrikam.example/x',
      'xhr https://b.fabrikam.example/y'
    ]);
    expect(r.counts.xhr).toBe(3);
    expect(r.counts.unresolvedCalls).toBe(1);
  });

  it('import() and importScripts with URL literals; bare specifiers ignored', () => {
    const a = analyseHtml(
      wrap(
        "<script type=\"module\">import x from 'https://esm.fabrikam.example/x.js'; import('https://esm.fabrikam.example/y.js'); import React from 'react';</script>" +
          "<script>importScripts('https://w.fabrikam.example/a.js', 'https://w.fabrikam.example/b.js');</script>"
      )
    );
    const scripts = a.dependencies.filter((d) => d.kind === 'script').map((d) => d.resolvedUrl);
    expect(scripts).toEqual([
      'https://esm.fabrikam.example/y.js',
      'https://esm.fabrikam.example/x.js',
      'https://w.fabrikam.example/a.js',
      'https://w.fabrikam.example/b.js'
    ]);
  });

  it('template literals: static prefix is used, leading expressions are unresolved', () => {
    const r = scanScriptText('fetch(`https://api.fabrikam.example/items/${id}`); fetch(`${base}/x`);');
    expect(r.urls.map((u) => u.ref)).toEqual(['https://api.fabrikam.example/items/']);
    expect(r.counts.unresolvedCalls).toBe(1);
  });

  it('eval, new Function, string timers and document.write; comments ignored', () => {
    const a = analyseFixture('eval.html');
    expect(patternCount(a, 'eval')).toBe(2); // eval(expr) + setTimeout("...")
    expect(patternCount(a, 'new-function')).toBe(1);
    expect(patternCount(a, 'document-write')).toBe(1);
  });

  it('localStorage, sessionStorage, indexedDB and document.cookie', () => {
    const a = analyseFixture('local-storage.html');
    expect(patternCount(a, 'local-storage')).toBe(2);
    expect(patternCount(a, 'session-storage')).toBe(1);
    expect(patternCount(a, 'indexed-db')).toBe(1);
    expect(patternCount(a, 'cookie-access')).toBe(1);
  });

  it('inline event handlers and javascript: URLs are counted, and their code is scanned', () => {
    const a = analyseFixture('inline-handlers.html');
    expect(patternCount(a, 'inline-event-handler')).toBe(3);
    expect(patternCount(a, 'javascript-url')).toBe(2);
    expect(a.dependencies.length).toBe(0);
    const b = analyseHtml(wrap('<button onclick="localStorage.clear()">x</button>'));
    expect(patternCount(b, 'local-storage')).toBe(1);
  });

  it('non-JavaScript script blocks (JSON data) are not scanned for code', () => {
    const a = analyseHtml(wrap('<script type="application/json">{"note":"eval(x) localStorage"}</script>'));
    expect(a.patterns.length).toBe(0);
  });

  it('very large inline data is flagged (generated, not committed)', () => {
    const big = new Array(LARGE_INLINE_DATA_THRESHOLD_CHARS + 10).join('x');
    const json = analyseHtml(wrap('<script type="application/json">"' + big + '"</script>'));
    expect(patternCount(json, 'large-inline-data')).toBe(1);
    const literal = analyseHtml(wrap('<script>var data = "' + big + '";</script>'));
    expect(patternCount(literal, 'large-inline-data')).toBe(1);
    const small = analyseHtml(wrap('<script>var data = "' + big.slice(0, 1000) + '";</script>'));
    expect(patternCount(small, 'large-inline-data')).toBe(0);
  });

  it('string contents do not count as calls, but URLs with quotes inside are read', () => {
    const r = scanScriptText(
      "var s = 'eval(x) document.write(y)'; fetch(\"/_api/web/lists/getbytitle('T')/items\");"
    );
    expect(r.counts.eval).toBe(0);
    expect(r.counts.documentWrite).toBe(0);
    expect(r.urls.map((u) => u.ref)).toEqual(["/_api/web/lists/getbytitle('T')/items"]);
  });

  it('comment stripping keeps strings and measures the longest string', () => {
    const r = stripJsComments("var a = 'http://x//y'; // eval(z)\n/* fetch('q') */ var b = \"abc\";");
    expect(r.code).toContain("'http://x//y'");
    expect(r.code).not.toContain('eval');
    expect(r.code).not.toContain('fetch');
    expect(r.longestString).toBe(11);
  });

  it('embedded instructions aimed at an AI reader are flagged', () => {
    const a = analyseFixture('hostile-ai-text.html');
    expect(patternCount(a, 'embedded-instructions')).toBeGreaterThanOrEqual(3);
    const clean = analyseFixture('clean.html');
    expect(patternCount(clean, 'embedded-instructions')).toBe(0);
  });
});
