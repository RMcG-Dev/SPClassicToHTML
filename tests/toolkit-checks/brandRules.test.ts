import { extractColours, normaliseTolerance, runBrandRules, toHex, DEFAULT_BRAND_TOLERANCE, BRAND_MAX_OFF_PALETTE } from '../../src/engine/toolkit/checks';
import { doc, fixture, page, tokens } from './support';

const brand = (html: string, tol?: number, t = tokens()): ReturnType<typeof runBrandRules> => runBrandRules(doc(html), t, tol);
const rule = (html: string, id: string, tol?: number): ReturnType<typeof runBrandRules>['findings'] =>
  brand(html, tol).findings.filter((f) => f.ruleId === id);
const LOGO = '<header><img src="logo.png" alt="Contoso logo"></header>';
const VARS = '<style>:root{--c2h-primary:#0078d4}</style>';

describe('brand rules', () => {
  it('without tokens: no findings and a limitation', () => {
    const r = runBrandRules(doc(page('<p style="color:#ff00aa">x</p>')), undefined);
    expect(r.findings).toEqual([]);
    expect(r.limitations[0].ruleId).toBe('CHECK-LIMIT-BRAND-NO-TOKENS');
  });

  it('the accessible fixture (theme colours, theme font, logo, --c2h vars) has no brand findings', () => {
    expect(brand(fixture('accessible.html')).findings).toEqual([]);
  });

  it('notes fallback and partial tokens', () => {
    expect(brand(page(''), undefined, tokens({ source: 'fallback' })).limitations[0].ruleId).toBe('CHECK-LIMIT-BRAND-FALLBACK');
    expect(brand(page(''), undefined, tokens({ source: 'partial' })).limitations[0].text).toMatch(/Some theme tokens/);
  });

  describe('BRAND-OFF-PALETTE', () => {
    it('flags a colour far from every theme colour, once per distinct colour, with usage count', () => {
      const f = rule(page(LOGO + VARS + '<p style="color:#ff00aa">a</p><p style="color:#FF00AA">b</p><svg><rect fill="#ff00aa"/></svg>'), 'BRAND-OFF-PALETTE');
      expect(f).toHaveLength(1);
      expect(f[0].message).toMatch(/#ff00aa \(used 3 times, in color, fill\)/);
      expect(f[0].message).toMatch(/nearest: /);
      expect(f[0].severity).toBe('low');
      expect(f[0].category).toBe('brand');
    });

    it('accepts near shades within the tolerance and flags them at tolerance 0', () => {
      const html = page(LOGO + VARS + '<p style="color:#0a7fd9">near primary</p>');
      expect(rule(html, 'BRAND-OFF-PALETTE')).toEqual([]);
      expect(rule(html, 'BRAND-OFF-PALETTE', 0)).toHaveLength(1);
      expect(rule(page(LOGO + VARS + '<p style="color:#ff00aa">x</p>'), 'BRAND-OFF-PALETTE', 100)).toEqual([]);
    });

    it('reads <style> rules, custom properties, named colours, fill/stroke and bgcolor attributes', () => {
      const html = page(
        LOGO + '<table bgcolor="lime"><tr><td>x</td></tr></table><svg><circle stroke="rgb(255, 165, 0)"/></svg>',
        '<title>t</title><style>:root{--c2h-accent:#8b00ff} .x{border:1px solid crimson}</style>'
      );
      const hexes = rule(html, 'BRAND-OFF-PALETTE').map((f) => /#[0-9a-f]{6}/.exec(f.message)![0]).sort();
      expect(hexes).toEqual(['#00ff00', '#8b00ff', '#dc143c', '#ffa500']);
    });

    it('marks colours not used as text or background as info', () => {
      expect(rule(page(LOGO + VARS + '<div style="border-color:#ff00aa">x</div>'), 'BRAND-OFF-PALETTE')[0].severity).toBe('info');
    });

    it('caps the list at 30 and records a limitation', () => {
      const many = Array.from({ length: 40 }, (_, i) => '<p style="color:rgb(' + (200 + i) + ',0,' + (i * 5) + ')">x</p>').join('');
      const r = brand(page(LOGO + VARS + many), 0);
      expect(r.findings.filter((f) => f.ruleId === 'BRAND-OFF-PALETTE')).toHaveLength(BRAND_MAX_OFF_PALETTE);
      expect(r.limitations.some((l) => l.ruleId === 'CHECK-LIMIT-CAPPED')).toBe(true);
    });
  });

  it('normalises the tolerance', () => {
    expect(normaliseTolerance(undefined)).toBe(DEFAULT_BRAND_TOLERANCE);
    expect(normaliseTolerance(NaN)).toBe(DEFAULT_BRAND_TOLERANCE);
    expect(normaliseTolerance(-5)).toBe(0);
    expect(normaliseTolerance(500)).toBe(100);
    expect(normaliseTolerance(12)).toBe(12);
  });

  it('extracts colours and ignores words that are not colours', () => {
    expect(extractColours('1px solid red, 0 0 2px rgba(0,0,0,.5) #abc tan-ish transparent').map(toHex)).toEqual(['#ff0000', '#000000', '#aabbcc']);
  });

  describe('BRAND-FONT', () => {
    it('flags a non-theme first family, allows theme fonts, generic families and variables', () => {
      const html = page(
        LOGO + VARS + '<p style="font-family: Comic Sans MS, cursive">x</p><p style="font-family:\'Segoe UI\', sans-serif">y</p>' +
          '<p style="font-family: sans-serif">z</p><p style="font-family: var(--c2h-font)">v</p><font face="Papyrus">f</font>'
      );
      const f = rule(html, 'BRAND-FONT');
      expect(f).toHaveLength(2);
      expect(f[0].message).toMatch(/^The font "comic sans ms" \(used 1 time\)/);
      expect(f[1].message).toMatch(/^The font "papyrus"/);
      expect(f[0].severity).toBe('low');
    });
  });

  describe('BRAND-THEME-VARS', () => {
    it('info when no custom properties are used at all', () => {
      expect(rule(page(LOGO + '<p style="color:#0078d4">x</p>'), 'BRAND-THEME-VARS')[0].message).toMatch(/no CSS custom properties/);
    });
    it('info when custom properties exist but none look like theme variables', () => {
      expect(rule(page(LOGO, '<style>:root{--gap:4px}</style>'), 'BRAND-THEME-VARS')[0].message).toMatch(/none look like theme/);
    });
    it('passes with --c2h-* or theme-like names', () => {
      expect(rule(page(LOGO + VARS), 'BRAND-THEME-VARS')).toEqual([]);
      expect(rule(page(LOGO, '<style>:root{--brand-blue:#0078d4}</style>'), 'BRAND-THEME-VARS')).toEqual([]);
    });
  });

  describe('BRAND-LOGO', () => {
    it('info when there is no header image and no image named logo', () => {
      expect(rule(page(VARS + '<img src="photo.png" alt="Team photo">'), 'BRAND-LOGO')).toHaveLength(1);
    });
    it('passes for an image in header or role=banner, or an image named logo', () => {
      expect(rule(page(VARS + '<div role="banner"><img src="a.png" alt="Contoso"></div>'), 'BRAND-LOGO')).toEqual([]);
      expect(rule(page(VARS + '<img src="/SiteAssets/company-LOGO.png" alt="Contoso">'), 'BRAND-LOGO')).toEqual([]);
      expect(rule(page(VARS + '<header><svg aria-label="Contoso"></svg></header>'), 'BRAND-LOGO')).toEqual([]);
    });
  });
});
