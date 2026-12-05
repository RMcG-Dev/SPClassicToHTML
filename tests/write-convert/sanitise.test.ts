import * as fs from 'fs';
import * as path from 'path';
import { findUnsafeHtml } from '../../src/engine/write/guard';
import { checkLink, sanitiseAuthoredHtml, sanitiseHtml } from '../../src/engine/write/convert';
import { HOSTS, fixture, parser } from './helpers';

const BASE = 'https://contoso.sharepoint.com/sites/convert/SitePages/Home.aspx';
const opts = { baseUrl: BASE, tenantHosts: HOSTS };
const clean = (html: string): string => sanitiseHtml(html, parser, opts).html;

describe('whitelist sanitiser', () => {
  it('keeps allowed elements and drops every attribute', () => {
    expect(
      clean(
        '<p class="a" style="color:red" id="x">Hi <strong>there</strong> <b>b</b> <em>e</em> <i>i</i> <u>u</u></p>'
      )
    ).toBe('<p>Hi <strong>there</strong> <b>b</b> <em>e</em> <i>i</i> <u>u</u></p>');
    expect(
      clean('<ul><li>a</li></ul><ol><li>b</li></ol><blockquote>q</blockquote><pre><code>c</code></pre>')
    ).toBe('<ul><li>a</li></ul><ol><li>b</li></ol><blockquote>q</blockquote><pre><code>c</code></pre>');
    expect(
      clean(
        '<table border="1"><thead><tr><th>h</th></tr></thead><tbody><tr><td colspan="2">d</td></tr></tbody></table>'
      )
    ).toBe('<table><thead><tr><th>h</th></tr></thead><tbody><tr><td>d</td></tr></tbody></table>');
    expect(clean('<p>a<br>b <span title="t">s</span></p>')).toBe('<p>a<br>b <span>s</span></p>');
  });

  it('maps headings: h1 -> h2, h5 and h6 -> h4', () => {
    expect(clean('<h1>a</h1><h2>b</h2><h3>c</h3><h4>d</h4><h5>e</h5><h6>f</h6>')).toBe(
      '<h2>a</h2><h2>b</h2><h3>c</h3><h4>d</h4><h4>e</h4><h4>f</h4>'
    );
  });

  it('unwraps unknown elements and drops active ones with their content', () => {
    expect(
      clean(
        '<div><font color="red">kept</font></div><script>bad()</script><style>x{}</style><iframe>f</iframe>'
      )
    ).toBe('kept');
  });

  it('link rules: same-tenant and relative kept (resolved), mailto and fragments kept, others plain text', () => {
    expect(checkLink('/sites/convert/a.aspx', opts)).toEqual({
      ok: true,
      href: 'https://contoso.sharepoint.com/sites/convert/a.aspx'
    });
    expect(checkLink('Other.aspx', opts)).toEqual({
      ok: true,
      href: 'https://contoso.sharepoint.com/sites/convert/SitePages/Other.aspx'
    });
    expect(checkLink('https://contoso-my.sharepoint.com/personal/x', opts).ok).toBe(true);
    expect(checkLink('mailto:someone@contoso.example', opts).ok).toBe(true);
    expect(checkLink('#section', opts)).toEqual({ ok: true, href: '#section' });
    expect(checkLink('https://www.fabrikam.example/', opts)).toEqual({ ok: false, why: 'external' });
    expect(checkLink('//evil.example/x', opts)).toEqual({ ok: false, why: 'external' });
    [
      // eslint-disable-next-line no-script-url -- hostile input under test
      'javascript:alert(1)',
      ' JaVaScript:alert(1)',
      'java\tscript:alert(1)',
      'vbscript:x',
      'data:text/html,x',
      'file:///c:/x'
    ].forEach((h) => expect(checkLink(h, opts)).toEqual({ ok: false, why: 'unsafe' }));
    const r = sanitiseHtml(
      '<a href="https://www.fabrikam.example/">partner</a> <a href="javascript:alert(1)">x</a>',
      parser,
      opts
    );
    expect(r.html).toBe('partner x');
    expect(r.removed.externalLinks).toBe(1);
    expect(r.removed.unsafeLinks).toBe(1);
  });

  it('collects images (same-tenant or not) and removes them from the text', () => {
    const r = sanitiseHtml(
      '<p>a<img src="/sites/convert/SiteAssets/x.png" alt="X"><img src="https://cdn.fabrikam.example/y.png"><img src="data:image/png;base64,AAA"></p>',
      parser,
      opts
    );
    expect(r.html).toBe('<p>a</p>');
    expect(r.images.map((i) => [i.sameTenant, i.url, i.alt])).toEqual([
      [true, 'https://contoso.sharepoint.com/sites/convert/SiteAssets/x.png', 'X'],
      [false, 'https://cdn.fabrikam.example/y.png', ''],
      [false, undefined, '']
    ]);
  });

  it('splits wiki text at embedded web part placeholders, in order, closing and reopening open tags', () => {
    const r = sanitiseAuthoredHtml(fixture('wiki-with-webparts.html'), parser, opts);
    expect(r.segments.map((s) => s.kind)).toEqual(['html', 'webpart', 'html', 'webpart', 'html']);
    expect(r.segments[1]).toEqual({ kind: 'webpart', id: '11111111-1111-4111-8111-111111111111' });
    expect(r.segments[3]).toEqual({ kind: 'webpart', id: '22222222-2222-4222-8222-222222222222' });
    const nested = sanitiseAuthoredHtml(
      '<ul><li>a<div id="div_33333333-3333-4333-8333-333333333333"></div>b</li></ul>',
      parser,
      opts
    );
    expect(nested.segments).toEqual([
      { kind: 'html', html: '<ul><li>a</li></ul>', images: [] },
      { kind: 'webpart', id: '33333333-3333-4333-8333-333333333333' },
      { kind: 'html', html: '<ul><li>b</li></ul>', images: [] }
    ]);
  });

  it('unwraps the wiki layout table but keeps real tables', () => {
    const r = sanitiseHtml(fixture('wiki-with-webparts.html'), parser, opts);
    expect(r.html).not.toContain('layoutsTable');
    expect(r.html).not.toContain('false,false,1');
    expect(r.html).toContain('<table><tbody><tr><th>Day</th><td>Monday</td></tr></tbody></table>');
    expect(r.html.indexOf('<table>')).toBeGreaterThan(r.html.indexOf('Small print'));
  });

  describe('hostile inputs (XSS payload list)', () => {
    const payloads: string[] = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'convert', 'xss-payloads.json'), 'utf8')
    );
    it.each(payloads.map((p) => [p]))('%s', (payload) => {
      const r = sanitiseAuthoredHtml(payload, parser, opts);
      r.segments.forEach((s) => {
        if (s.kind !== 'html') return;
        expect(findUnsafeHtml(s.html)).toBeUndefined();
        expect(s.html).not.toMatch(
          /<\s*(script|iframe|object|embed|form|style|svg|math|base|meta|link|img|input|button)\b/i
        );
        expect(s.html).not.toMatch(/\s(on\w+|style|class|id|src|background|xlink:href|title)\s*=/i);
        expect(s.html).not.toMatch(/javascript:|vbscript:|data:text/i);
        (s.html.match(/href="[^"]*"/g) || []).forEach((h) =>
          expect(h).toMatch(/^href="(https:\/\/contoso(-my)?\.sharepoint\.com\/|mailto:|#)/)
        );
      });
    });

    it('text that looks like markup or handlers stays inert text', () => {
      const html = clean('<p>text onerror=alert(1) and expression(alert(1)) as plain words</p>');
      expect(html).toBe('<p>text onerror&#61;alert(1) and expression&#40;alert(1)) as plain words</p>');
      expect(clean('"><script>alert(1)</script>')).toBe('&quot;&gt;');
    });

    it('URLs with credentials are not kept as links', () => {
      expect(clean('<a href="https://user:pass@contoso.sharepoint.com/x">creds</a>')).toBe('creds');
    });

    it('bidirectional control characters are made visible', () => {
      expect(clean('<span>\u202eevil</span>')).toBe('<span>[U+202E]evil</span>');
    });
  });
});
