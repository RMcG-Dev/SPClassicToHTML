/**
 * Round 3 (WS-R, live finding 2): generated templates against the SharePoint HTML pages contract
 * (tenant /_html guidance). Deliberately independent of fixtures/toolkit/params.ts so it runs where
 * that fixture cannot be read.
 */
import type { HtmlTemplateId, ITemplateParameters } from '../../src/contracts/toolkit';
import {
  FLUENT_FONT_VARIABLE,
  FLUENT_VARIABLES,
  HTML_PAGE_BOM,
  HTML_TEMPLATES,
  generateHtmlTemplate,
  readThemeTokens,
  withHtmlPageBom
} from '../../src/engine/toolkit';
import { createDomHtmlParser } from '../../src/engine/shared';
import { FLUENT_DEFAULT_LIGHT } from '../../fixtures/toolkit/themes';

const NOW = '2026-12-05T10:00:00.000Z';
const IDS: HtmlTemplateId[] = ['landing', 'article', 'card-gallery', 'kpi'];
const parser = createDomHtmlParser();
const tokens = readThemeTokens(FLUENT_DEFAULT_LIGHT, NOW);
const PARAMS: ITemplateParameters = {
  title: 'Facilities update',
  subtitle: 'This quarter',
  lang: 'en-AU',
  sections: [{ heading: 'Office moves', body: 'The third floor moves in March.' }],
  cards: [{ title: 'Report an issue', text: 'Tell us about a fault.', linkUrl: 'https://contoso.sharepoint.com/sites/facilities' }],
  kpis: [{ label: 'Tickets closed', value: '1,234' }]
};
const gen = (id: HtmlTemplateId, params: ITemplateParameters = PARAMS): ReturnType<typeof generateHtmlTemplate> =>
  generateHtmlTemplate(id, params, tokens, { tenantHosts: ['contoso.sharepoint.com'] });

describe('generated templates follow the HTML pages contract', () => {
  it.each(IDS)('%s: host theme opt-in, Fluent variables with site fallbacks, no own CSP, nothing external', (id) => {
    const out = gen(id);
    const doc = parser.parse(out.html);
    expect(doc.querySelector('meta[name="ms-sp-host-theme"]')?.getAttribute('content')).toBe('live');
    // The host enforces its own CSP; a page-level CSP (and an unfilled audit nonce) must not ship.
    expect(doc.querySelector('meta[http-equiv]')).toBeNull();
    expect(out.html).not.toMatch(/Content-Security-Policy|__C2H_NONCE__|nonce/i);
    // Nothing that loads from an address: no script, link, frame, object, form, base; no url() or @import.
    expect(doc.querySelectorAll('script, link, iframe, frame, object, embed, base, form, img[src^="http"], img[src^="/"]')).toHaveLength(0);
    expect(out.html).not.toMatch(/url\s*\(|@import|@font-face/i);
    // Every colour variable reads its Fluent variable, with the generated (contrast-checked) colour as fallback.
    const css = Array.from(doc.querySelectorAll('style'))
      .map((s) => s.textContent || '')
      .join('\n');
    Object.keys(FLUENT_VARIABLES).forEach((v) => {
      const fluent = FLUENT_VARIABLES[v as keyof typeof FLUENT_VARIABLES];
      const decl = (css.split('\n').filter((line) => line.trim().indexOf(v + ': ') === 0)[0] || '').trim();
      expect(decl.indexOf(v + ': var(' + fluent + ', #')).toBe(0);
      expect(decl).toMatch(/: var\(--[A-Za-z0-9]+, #[0-9a-f]{6}\);$/);
    });
    expect(css).toContain('--c2h-font-body: var(' + FLUENT_FONT_VARIABLE + ', ');
    // The page never redefines a host token.
    expect(css).not.toMatch(/(^|[\s;{])--(color|font)[A-Za-z0-9]*\s*:/);
    // Every contrast pair reports the fallback colour actually written into the CSS.
    out.contrast.forEach((c) => {
      const m = /\((--c2h-[a-z-]+) on (--c2h-[a-z-]+)\)$/.exec(c.pair) as RegExpExecArray;
      expect(css).toContain(m[1] + ': var(' + FLUENT_VARIABLES[m[1] as keyof typeof FLUENT_VARIABLES] + ', ' + c.foreground + ');');
    });
  });

  it('the generated html has no BOM (preview); the saved or downloaded text has exactly one', () => {
    const out = gen('article');
    expect(out.html.charAt(0)).toBe('<');
    const saved = withHtmlPageBom(out.html);
    expect(saved.charAt(0)).toBe(HTML_PAGE_BOM);
    expect(HTML_PAGE_BOM.charCodeAt(0)).toBe(0xfeff);
    expect(saved.slice(1)).toBe(out.html);
    expect(withHtmlPageBom(saved)).toBe(saved);
    // UTF-8 bytes EF BB BF.
    expect(Array.from(Buffer.from(saved, 'utf8').subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
  });

  it('no template offers the tenant logo address field any more', () => {
    HTML_TEMPLATES.forEach((t) => {
      const names = t.parameters.map((p) => String(p.name));
      expect(names).not.toContain('logoUrl');
      expect(names).not.toContain('logoAlt');
      expect(t.parameters.some((p) => /logo/i.test(p.label))).toBe(false);
    });
  });

  it('a tenant logo address becomes no <img> and a plain warning; an embedded data: image is kept', () => {
    const rejected = gen('landing', { ...PARAMS, logoUrl: 'https://contoso.sharepoint.com/SiteAssets/logo.png', logoAlt: 'Logo' });
    expect(parser.parse(rejected.html).querySelector('img')).toBeNull();
    const w = rejected.warnings.filter((x) => x.ruleId === 'TPL-LOGO-REJECTED')[0];
    expect(w.text).toMatch(/embedded/);
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const kept = gen('landing', { ...PARAMS, logoUrl: png, logoAlt: 'Logo' });
    expect(parser.parse(kept.html).querySelector('img')?.getAttribute('src')).toBe(png);
  });
});
