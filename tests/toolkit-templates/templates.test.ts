/* eslint-disable no-script-url -- hostile javascript: URLs are test inputs, never executed. */
import type { HtmlTemplateId, IGeneratedHtml, IThemeTokens } from '../../src/contracts/toolkit';
import {
  HTML_TEMPLATES,
  classifyUrl,
  fileNameFromTitle,
  generateHtmlTemplate,
  parseKpiNumber,
  readThemeTokens
} from '../../src/engine/toolkit';
import { createDomHtmlParser } from '../../src/engine/shared';
import { SAMPLE_THEMES, FLUENT_DEFAULT_LIGHT, BAD_BRAND } from '../../fixtures/toolkit/themes';
import { SAMPLE_PARAMS, TENANT_HOSTS, XSS_PAYLOADS, hostileParams } from '../../fixtures/toolkit/params';

const NOW = '2026-12-05T10:00:00.000Z';
const IDS: HtmlTemplateId[] = ['landing', 'article', 'card-gallery', 'kpi'];
const parser = createDomHtmlParser();
const OPTS = { tenantHosts: TENANT_HOSTS };

// ---- Independent WCAG maths (deliberately not imported from the engine) ----
function lum(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(hex) as RegExpExecArray;
  const ch = [m[1], m[2], m[3]].map((h) => {
    const c = parseInt(h, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function ratio(a: string, b: string): number {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function styleText(doc: Document): string {
  return Array.from(doc.querySelectorAll('style'))
    .map((s) => s.textContent || '')
    .join('\n');
}

/**
 * Custom properties declared in the generated :root block. Colours and the body font read a host
 * Fluent variable with the generated value as the fallback (Round 3 host theme opt-in); the
 * fallback is returned here.
 */
function rootVars(doc: Document): Record<string, string> {
  const css = styleText(doc);
  const root = /:root\s*\{([^}]*)\}/.exec(css);
  const out: Record<string, string> = {};
  if (!root) return out;
  root[1].split(';').forEach((decl) => {
    const m = /^\s*(--[a-z0-9-]+)\s*:\s*(.+?)\s*$/.exec(decl);
    if (m) {
      const fluent = /^var\(--[A-Za-z0-9]+,\s*(.+)\)$/.exec(m[2]);
      out[m[1]] = fluent ? fluent[1] : m[2];
    }
  });
  return out;
}

function gen(
  id: HtmlTemplateId,
  tokens: IThemeTokens,
  params = SAMPLE_PARAMS
): { out: IGeneratedHtml; doc: Document } {
  const out = generateHtmlTemplate(id, params, tokens, OPTS);
  return { out, doc: parser.parse(out.html) };
}

/** Structural and safety checks shared by every generated document. */
function assertStructure(doc: Document, html: string): void {
  expect(html.indexOf('<!DOCTYPE html>')).toBe(0);
  expect(doc.documentElement.getAttribute('lang')).toMatch(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/);
  expect(doc.title.length).toBeGreaterThan(0);
  expect(doc.querySelectorAll('h1')).toHaveLength(1);
  expect(doc.querySelectorAll('header')).toHaveLength(1);
  expect(doc.querySelectorAll('main')).toHaveLength(1);
  expect(doc.querySelectorAll('footer')).toHaveLength(1);
  const skip = doc.body.firstElementChild as HTMLAnchorElement;
  expect(skip.tagName).toBe('A');
  expect(skip.getAttribute('href')).toBe('#main');
  expect(doc.getElementById('main')?.tagName).toBe('MAIN');
  // Heading levels never skip.
  let level = 0;
  Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6')).forEach((h) => {
    const l = Number(h.tagName.charAt(1));
    expect(l).toBeLessThanOrEqual(level + 1);
    level = l;
  });
  // No external resources and no script at all.
  expect(
    doc.querySelectorAll('script, link, iframe, object, embed, base, form, meta[http-equiv]')
  ).toHaveLength(0);
  const css = styleText(doc);
  expect(css).not.toMatch(/url\s*\(|@import|@font-face|expression\s*\(|javascript:/i);
  // No event handler or style attributes anywhere; only known attributes.
  const allowed = [
    'lang',
    'charset',
    'name',
    'content',
    'class',
    'href',
    'id',
    'tabindex',
    'aria-labelledby',
    'aria-label',
    'role',
    'scope',
    'src',
    'alt'
  ];
  Array.from(doc.querySelectorAll('*')).forEach((el) => {
    Array.from(el.attributes).forEach((a) => {
      expect({ tag: el.tagName, attr: a.name, ok: allowed.indexOf(a.name) >= 0 }).toEqual({
        tag: el.tagName,
        attr: a.name,
        ok: true
      });
    });
  });
  Array.from(doc.querySelectorAll('[href]')).forEach((a) =>
    expect(a.getAttribute('href')).not.toMatch(/^\s*(javascript|data|vbscript):/i)
  );
  // Accessibility features in the stylesheet.
  expect(css).toMatch(/:focus-visible\s*\{[^}]*outline/);
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  expect(css).toMatch(/@media \(forced-colors: active\)/);
  expect(doc.querySelector('meta[name="viewport"]')?.getAttribute('content')).toBe(
    'width=device-width, initial-scale=1'
  );
  [
    '--c2h-primary',
    '--c2h-bg',
    '--c2h-text',
    '--c2h-link',
    '--c2h-font-body',
    '--c2h-font-heading',
    '--c2h-size-medium'
  ].forEach((v) => expect(rootVars(doc)[v]).toBeDefined());
}

describe('HTML_TEMPLATES', () => {
  it('lists the four templates with parameter definitions', () => {
    expect(HTML_TEMPLATES.map((t) => t.id)).toEqual(IDS);
    HTML_TEMPLATES.forEach((t) => {
      expect(t.name).toBeTruthy();
      expect(t.parameters.filter((p) => p.name === 'title')[0].required).toBe(true);
    });
  });

  it('refuses an unknown template id', () => {
    expect(() =>
      generateHtmlTemplate('nope' as HtmlTemplateId, SAMPLE_PARAMS, readThemeTokens({}, NOW), OPTS)
    ).toThrow();
  });
});

describe.each(SAMPLE_THEMES)('theme %s', (_name, input) => {
  const tokens = readThemeTokens(input, NOW);

  it.each(IDS)('%s: every contrast check passes and matches the generated CSS', (id) => {
    const { out, doc } = gen(id, tokens);
    expect(out.contrast.length).toBeGreaterThanOrEqual(7);
    const vars = rootVars(doc);
    out.contrast.forEach((c) => {
      expect({ pair: c.pair, passes: c.passes }).toEqual({ pair: c.pair, passes: true });
      expect(c.ratio).toBeGreaterThanOrEqual(c.required);
      expect([3, 4.5]).toContain(c.required);
      const m = /\((--c2h-[a-z-]+) on (--c2h-[a-z-]+)\)$/.exec(c.pair) as RegExpExecArray;
      expect(m).not.toBeNull();
      expect(vars[m[1]]).toBe(c.foreground);
      expect(vars[m[2]]).toBe(c.background);
      const r = ratio(vars[m[1]], vars[m[2]]);
      expect(r).toBeGreaterThanOrEqual(c.required);
      expect(Math.abs(r - c.ratio)).toBeLessThan(0.011);
    });
    const pairs = out.contrast.map((c) => c.pair.replace(/ \(--c2h-[a-z-]+ on --c2h-[a-z-]+\)$/, ''));
    ['bodyText on bodyBackground', 'link on bodyBackground', 'bodySubtext on bodyBackground'].forEach((p) =>
      expect(pairs).toContain(p)
    );
    expect(pairs.some((p) => /header text on header background/.test(p))).toBe(true);
    if (id === 'card-gallery' || id === 'kpi' || id === 'landing')
      expect(pairs).toContain('card text on cardBackground');
    if (id === 'kpi') expect(pairs).toContain('chart bar (graphic) on bodyBackground');
  });

  it.each(IDS)('%s: structure, landmarks and no external resources', (id) => {
    const { out, doc } = gen(id, tokens);
    assertStructure(doc, out.html);
  });
});

describe('contrast adjustment warnings', () => {
  it('a poor brand theme is adjusted and each adjustment is explained', () => {
    const { out } = gen('landing', readThemeTokens(BAD_BRAND, NOW));
    const adjusted = out.warnings.filter((w) => w.ruleId === 'TPL-CONTRAST-ADJUSTED');
    expect(adjusted.length).toBeGreaterThan(0);
    expect(adjusted.some((w) => /header text/.test(w.text))).toBe(true);
    expect(adjusted[0].text).toMatch(/WCAG 2\.2 AA/);
    expect(out.contrast.every((c) => c.passes)).toBe(true);
  });

  it('the Fluent default theme needs no adjustment', () => {
    const { out } = gen('article', readThemeTokens(FLUENT_DEFAULT_LIGHT, NOW));
    expect(out.warnings.filter((w) => w.ruleId === 'TPL-CONTRAST-ADJUSTED')).toEqual([]);
  });

  it('tampered tokens are re-validated before they reach the CSS', () => {
    const tokens = readThemeTokens(FLUENT_DEFAULT_LIGHT, NOW);
    const bad = JSON.parse(JSON.stringify(tokens)) as IThemeTokens;
    bad.semantic.bodyText = 'red;}</style><script>alert(1)</script>';
    bad.palette.themePrimary = 'url(javascript:alert(1))';
    bad.fonts.body = 'x;}</style><script>alert(1)</script>';
    const { out, doc } = gen('kpi', bad);
    assertStructure(doc, out.html);
    expect(out.html).not.toMatch(/<script|javascript:|alert\(1\)/);
  });
});

describe('hostile parameters', () => {
  const tokens = readThemeTokens(FLUENT_DEFAULT_LIGHT, NOW);

  it.each(
    IDS.reduce<[HtmlTemplateId, string][]>(
      (acc, id) => acc.concat(XSS_PAYLOADS.map((p) => [id, p] as [HtmlTemplateId, string])),
      []
    )
  )('%s escapes %s in every field', (id, payload) => {
    const { out, doc } = gen(id, tokens, hostileParams(payload));
    assertStructure(doc, out.html);
    expect(doc.querySelectorAll('img, svg, a[href^="javascript"]').length).toBe(0);
    // Event-handler text may remain as escaped text; the DOM checks above prove no attribute exists.
    expect(out.html).not.toMatch(/<(script|img|svg|iframe|a href="javascript)/i);
    expect(doc.documentElement.getAttribute('lang')).toBe('en');
    expect(out.fileName).toMatch(/^[a-z0-9-]+\.html$/);
    // The payload survives only as text.
    if (/[<>]/.test(payload)) expect(doc.querySelector('h1')?.textContent).toMatch(/[<>]/);
  });

  it('neutralises bidirectional controls and NUL', () => {
    const { doc } = gen('article', tokens, { title: 'abc‮txt\u0000.exe' });
    expect(doc.querySelector('h1')?.textContent).toBe('abc[U+202E]txt.exe');
  });

  it('caps lengths and counts with warnings', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ heading: 'H' + i, body: 'x'.repeat(5000) }));
    const { out, doc } = gen('article', tokens, { title: 'T'.repeat(500), sections: many });
    expect(doc.querySelector('h1')?.textContent).toHaveLength(120);
    expect(doc.querySelectorAll('h2')).toHaveLength(20);
    expect((doc.querySelector('main p') as HTMLElement).textContent).toHaveLength(4000);
    const ids = out.warnings.map((w) => w.ruleId);
    expect(ids).toContain('TPL-PARAM-TRUNCATED');
    expect(ids).toContain('TPL-PARAM-TOO-MANY');
    const cards = Array.from({ length: 30 }, (_, i) => ({ title: 'C' + i, text: 't' }));
    expect(gen('card-gallery', tokens, { title: 'x', cards }).doc.querySelectorAll('li')).toHaveLength(24);
    const kpis = Array.from({ length: 15 }, (_, i) => ({ label: 'K' + i, value: String(i + 1) }));
    expect(gen('kpi', tokens, { title: 'x', kpis }).doc.querySelectorAll('.c2h-kpis li')).toHaveLength(12);
  });

  it('missing title and non-string values are handled', () => {
    const { out, doc } = gen('landing', tokens, {
      title: '   ',
      subtitle: 42 as unknown as string,
      sections: 'x' as unknown as []
    });
    expect(doc.querySelector('h1')?.textContent).toBe('Untitled page');
    expect(out.fileName).toBe('untitled-page.html');
    expect(out.warnings.map((w) => w.ruleId)).toEqual(
      expect.arrayContaining(['TPL-PARAM-MISSING', 'TPL-PARAM-INVALID'])
    );
  });

  it('accepts valid language tags and rejects others', () => {
    expect(gen('article', tokens, { title: 'x', lang: 'zh-Hant-TW' }).doc.documentElement.lang).toBe(
      'zh-Hant-TW'
    );
    const bad = gen('article', tokens, { title: 'x', lang: 'en" onload="x' });
    expect(bad.doc.documentElement.lang).toBe('en');
    expect(bad.out.warnings.map((w) => w.ruleId)).toContain('TPL-LANG-INVALID');
  });
});

describe('links on cards', () => {
  const tokens = readThemeTokens({}, NOW);
  it.each([
    ['/sites/a/SitePages/b.aspx', true],
    ['page.aspx?x=1#y', true],
    ['#top', true],
    ['https://contoso.sharepoint.com/sites/x', true],
    ['https://example.org/', true],
    ['http://contoso.sharepoint.com/', false],
    ['javascript:alert(1)', false],
    ['JaVaScRiPt:alert(1)', false],
    ['java\tscript:alert(1)', false],
    ['data:text/html,<script>alert(1)</script>', false],
    ['vbscript:x', false],
    ['//evil.example/x', false],
    ['/\\evil.example', false],
    ['https://user:pw@contoso.sharepoint.com/', false],
    ['x:y/z', false]
  ])('%s is kept: %s', (url, kept) => {
    const { out, doc } = gen('card-gallery', tokens, {
      title: 'x',
      cards: [{ title: 'Card', text: 't', linkUrl: url }]
    });
    const a = doc.querySelector('.c2h-card a');
    if (kept) expect(a?.getAttribute('href')).toBe(url);
    else {
      expect(a).toBeNull();
      expect(out.warnings.map((w) => w.ruleId)).toContain('TPL-LINK-REJECTED');
    }
  });

  it('notes links that leave the tenant', () => {
    const { out } = gen('card-gallery', tokens, {
      title: 'x',
      cards: [{ title: 'C', text: '', linkUrl: 'https://example.org/' }]
    });
    expect(out.warnings.map((w) => w.ruleId)).toContain('TPL-LINK-EXTERNAL');
  });

  it('classifyUrl', () => {
    expect(classifyUrl('https://Contoso.SharePoint.com/x')).toEqual({
      kind: 'https',
      host: 'contoso.sharepoint.com'
    });
    expect(classifyUrl('')).toEqual({ kind: 'rejected' });
  });
});

describe('logo rules', () => {
  const tokens = readThemeTokens(FLUENT_DEFAULT_LIGHT, NOW);
  const logoOf = (logoUrl: string, logoAlt?: string): { out: IGeneratedHtml; img: Element | null } => {
    const { out, doc } = gen('landing', tokens, { title: 'x', logoUrl, logoAlt });
    return { out, img: doc.querySelector('img') };
  };

  // Round 3: HTML pages block every image address (CSP img-src data: blob:), so only an embedded
  // raster image is accepted; tenant and server-relative addresses are dropped.
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  it('embeds a data: image with alt text and no warning about it', () => {
    const { out, img } = logoOf(PNG, 'Contoso logo');
    expect(img?.getAttribute('src')).toBe(PNG);
    expect(img?.getAttribute('alt')).toBe('Contoso logo');
    expect(out.warnings.map((w) => w.ruleId).filter((id) => id.indexOf('TPL-LOGO') === 0)).toEqual([]);
  });

  it('marks a logo without alt text as decorative and warns', () => {
    const { out, img } = logoOf(PNG);
    expect(img?.getAttribute('alt')).toBe('');
    expect(out.warnings.map((w) => w.ruleId)).toContain('TPL-LOGO-ALT-MISSING');
  });

  it.each([
    '/sites/a/SiteAssets/logo.png',
    'https://contoso.sharepoint.com/SiteAssets/l.png',
    'https://evil.example/logo.png',
    'https://contoso.sharepoint.com.evil.example/l.png',
    'http://contoso.sharepoint.com/l.png',
    'logo.png',
    '//contoso.sharepoint.com/l.png',
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:image/png;base64,AAA',
    'data:text/html;base64,PGI+eDwvYj4=',
    'data:image/png;base64,' + 'A'.repeat(300 * 1024),
    'javascript:alert(1)'
  ])('drops %s with a warning', (url) => {
    const { out, img } = logoOf(url, 'Logo');
    expect(img).toBeNull();
    expect(out.warnings.map((w) => w.ruleId)).toContain('TPL-LOGO-REJECTED');
  });
});

describe('KPI chart', () => {
  const tokens = readThemeTokens(FLUENT_DEFAULT_LIGHT, NOW);

  it('draws CSS bars from numeric values with an accessible label and a data table', () => {
    const { out, doc } = gen('kpi', tokens);
    const img = doc.querySelector('[role="img"]') as Element;
    expect(img.getAttribute('aria-label')).toBe(
      'Bar chart of key figures. Tickets closed: 1,234; Satisfaction: 92%; Average response: 3.5 hours.'
    );
    expect(img.querySelectorAll('.c2h-bar-fill')).toHaveLength(3);
    expect(doc.querySelectorAll('table tbody tr')).toHaveLength(4);
    expect(doc.querySelector('table caption')).not.toBeNull();
    expect(doc.querySelectorAll('svg, canvas, script')).toHaveLength(0);
    expect(styleText(doc)).toContain('.c2h-bar-1 { width: 100%; }');
    expect(out.warnings.map((w) => w.ruleId)).toContain('TPL-KPI-NOT-NUMERIC');
  });

  it('shows only the table when no value is numeric', () => {
    const { doc } = gen('kpi', tokens, { title: 'x', kpis: [{ label: 'Status', value: 'Green' }] });
    expect(doc.querySelector('[role="img"]')).toBeNull();
    expect(doc.querySelectorAll('table')).toHaveLength(1);
  });

  it.each([
    ['1,234', 1234],
    ['92%', 92],
    ['-5.5', -5.5],
    ['$12k', 12],
    ['On track', undefined]
  ])('parseKpiNumber(%s) = %s', (v, n) => {
    expect(parseKpiNumber(v)).toBe(n);
  });
});

describe('file name', () => {
  it.each([
    ['Team news & updates', 'team-news-updates.html'],
    ['Café Ünïcode', 'cafe-unicode.html'],
    ['../../etc/passwd', 'etc-passwd.html'],
    ['<script>', 'script.html'],
    ['日本語', 'page.html'],
    ['CON', 'page-con.html'],
    ['a'.repeat(100), 'a'.repeat(60) + '.html']
  ])('%s -> %s', (title, expected) => {
    expect(fileNameFromTitle(title)).toBe(expected);
  });
});

describe('snapshots with the Fluent default theme', () => {
  const tokens = readThemeTokens(FLUENT_DEFAULT_LIGHT, NOW);
  it.each(IDS)('%s', (id) => {
    const out = generateHtmlTemplate(id, SAMPLE_PARAMS, tokens, OPTS);
    expect(out.html).toMatchSnapshot();
    expect({ fileName: out.fileName, warnings: out.warnings, contrast: out.contrast }).toMatchSnapshot();
  });
});
