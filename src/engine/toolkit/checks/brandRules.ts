/**
 * Brand check against site theme tokens (WS-N, FINDINGS F-11, D-040).
 *
 * Colour distance: CIE76 delta E in CIELAB (see colour.ts). A declared colour is "on palette" when it
 * is within the tolerance (default 8, range 0 to 100) of any theme palette or semantic colour.
 * 0 means exact matches only; 100 accepts almost anything. All findings are advisory (info or low).
 */
import type { IHtmlCheckFinding, IReason, IThemeTokens, Severity } from '../../../contracts';
import { deltaE76, IRgba, NAMED_COLOURS, parseColour, toHex } from './colour';
import { parseDeclarations, parseRules } from './css';
import { attrOf, selectorOf, tagOf, toArray } from './dom';

export const DEFAULT_BRAND_TOLERANCE = 8;
export const BRAND_MAX_OFF_PALETTE = 30;
export const BRAND_MAX_FONTS = 10;

export type BrandRuleId = 'BRAND-OFF-PALETTE' | 'BRAND-FONT' | 'BRAND-THEME-VARS' | 'BRAND-LOGO';

export const BRAND_RULES: ReadonlyArray<{ id: BrandRuleId; title: string }> = [
  { id: 'BRAND-OFF-PALETTE', title: 'Declared colours are close to the site theme colours' },
  { id: 'BRAND-FONT', title: 'Fonts are the theme fonts or generic families' },
  { id: 'BRAND-THEME-VARS', title: 'Colours come from theme variables (CSS custom properties)' },
  { id: 'BRAND-LOGO', title: 'A logo is shown in the page header' }
];

/** Clamps a tolerance to 0..100; anything not a finite number becomes the default. */
export function normaliseTolerance(t: number | undefined): number {
  if (typeof t !== 'number' || !isFinite(t)) return DEFAULT_BRAND_TOLERANCE;
  return Math.min(100, Math.max(0, t));
}

const COLOUR_PROPERTIES = /^(?:color|background|background-color|border(?:-[a-z]+)*|outline(?:-color)?|fill|stroke|stop-color|flood-color|lighting-color|text-decoration(?:-color)?|column-rule(?:-color)?|caret-color|accent-color|box-shadow|text-shadow|--.*)$/;
const COLOUR_ATTRIBUTES = ['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color', 'bgcolor', 'text', 'link', 'vlink', 'alink'];
const PROMINENT = /^(?:color|background|background-color)$/;

/** Colour tokens in a CSS value (hex, rgb/hsl functions, named colours). */
export function extractColours(value: string): IRgba[] {
  const out: IRgba[] = [];
  const v = value.length > 2000 ? value.slice(0, 2000) : value;
  const re = /#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?)\([^()]{0,80}\)|\b[a-zA-Z]{3,20}\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(v)) !== null) {
    const t = m[0];
    if (/^[a-z]+$/i.test(t) && !Object.prototype.hasOwnProperty.call(NAMED_COLOURS, t.toLowerCase())) continue;
    // A named colour inside a url() or var() name is not a colour value.
    // A word that is part of a longer name (dark-red-ish, --tan-x, my-blue) is not a colour value.
    if (/^[a-z]+$/i.test(t) && (v.charAt(m.index - 1) === '-' || v.charAt(m.index + t.length) === '-')) continue;
    const c = parseColour(t);
    if (c && c.a > 0) out.push(c);
  }
  return out;
}

interface IColourUse {
  colour: IRgba;
  hex: string;
  count: number;
  properties: string[];
  where: string;
  prominent: boolean;
}

const GENERIC_FAMILIES = [
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif',
  'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong', 'inherit', 'initial', 'unset', 'revert', 'revert-layer'
];

function firstFamily(value: string): string {
  const first = value.split(',')[0] || '';
  return first.trim().replace(/^["']|["']$/g, '').trim().toLowerCase();
}

function familyList(stack: string | undefined): string[] {
  return (stack || '')
    .split(',')
    .map((f) => f.trim().replace(/^["']|["']$/g, '').trim().toLowerCase())
    .filter((f) => !!f);
}

export interface IBrandRulesResult {
  findings: IHtmlCheckFinding[];
  limitations: IReason[];
}

/** Runs the brand rules. Without tokens nothing is checked and a limitation explains why. */
export function runBrandRules(doc: Document, tokens: IThemeTokens | undefined, tolerance?: number): IBrandRulesResult {
  const findings: IHtmlCheckFinding[] = [];
  const limitations: IReason[] = [];
  if (!tokens) {
    limitations.push({
      ruleId: 'CHECK-LIMIT-BRAND-NO-TOKENS',
      text: 'No site theme tokens were supplied, so the brand check was not run.'
    });
    return { findings, limitations };
  }
  const tol = normaliseTolerance(tolerance);
  if (tokens.source !== 'site-theme') {
    limitations.push({
      ruleId: 'CHECK-LIMIT-BRAND-FALLBACK',
      text:
        tokens.source === 'fallback'
          ? 'The theme tokens are default values, not the site theme, so the brand check compares against defaults.'
          : 'Some theme tokens fell back to default values, so the brand check is partly based on defaults.'
    });
  }

  // ---- palette ----
  const palette: { name: string; colour: IRgba; hex: string }[] = [];
  const addPalette = (rec: Record<string, string> | undefined): void => {
    Object.keys(rec || {}).forEach((k) => {
      const c = parseColour((rec as Record<string, string>)[k]);
      if (c) palette.push({ name: k, colour: c, hex: toHex(c) });
    });
  };
  addPalette(tokens.palette);
  addPalette(tokens.semantic);

  // ---- collect declarations ----
  const uses: Record<string, IColourUse> = {};
  const order: string[] = [];
  const fonts: Record<string, { count: number; where: string }> = {};
  const fontOrder: string[] = [];
  let customDeclared = 0;
  let varUsed = 0;
  const customNames: string[] = [];

  const record = (property: string, value: string, where: string): void => {
    if (property.indexOf('--') === 0) {
      customDeclared++;
      if (customNames.length < 500) customNames.push(property);
    }
    if (value.indexOf('var(--') >= 0) varUsed++;
    if (property === 'font-family') {
      const f = firstFamily(value);
      if (f && f.indexOf('var(') !== 0) {
        if (!fonts[f]) {
          fonts[f] = { count: 0, where };
          fontOrder.push(f);
        }
        fonts[f].count++;
      }
    }
    if (!COLOUR_PROPERTIES.test(property)) return;
    extractColours(value).forEach((c) => {
      const hex = toHex(c);
      if (!uses[hex]) {
        uses[hex] = { colour: c, hex, count: 0, properties: [], where, prominent: false };
        order.push(hex);
      }
      const u = uses[hex];
      u.count++;
      if (u.properties.indexOf(property) < 0 && u.properties.length < 5) u.properties.push(property);
      if (PROMINENT.test(property)) u.prominent = true;
    });
  };

  toArray(doc.querySelectorAll('style')).forEach((s) => {
    parseRules(s.textContent || '').forEach((r) =>
      r.declarations.forEach((d) => record(d.property, d.value, 'style rule ' + r.selector.slice(0, 80)))
    );
  });
  toArray(doc.querySelectorAll('*')).forEach((el) => {
    const style = attrOf(el, 'style');
    if (style) parseDeclarations(style).forEach((d) => record(d.property, d.value, 'style attribute on ' + selectorOf(el)));
    COLOUR_ATTRIBUTES.forEach((a) => {
      const v = attrOf(el, a);
      if (v && !(a === 'color' && tagOf(el) !== 'font')) record(a === 'bgcolor' ? 'background-color' : a === 'color' || a === 'text' ? 'color' : a, v, a + ' attribute on ' + selectorOf(el));
    });
    if (tagOf(el) === 'font' && attrOf(el, 'face')) record('font-family', attrOf(el, 'face') as string, 'font element ' + selectorOf(el));
  });

  // ---- BRAND-OFF-PALETTE ----
  const off: { use: IColourUse; nearest?: { name: string; hex: string; d: number } }[] = [];
  order.forEach((hex) => {
    const u = uses[hex];
    let best: { name: string; hex: string; d: number } | undefined;
    palette.forEach((p) => {
      const d = deltaE76(u.colour, p.colour);
      if (!best || d < best.d) best = { name: p.name, hex: p.hex, d };
    });
    if (!best || best.d > tol) off.push({ use: u, nearest: best });
  });
  off.sort((a, b) => b.use.count - a.use.count || (a.use.hex < b.use.hex ? -1 : 1));
  off.slice(0, BRAND_MAX_OFF_PALETTE).forEach((o) => {
    const severity: Severity = o.use.prominent ? 'low' : 'info';
    findings.push({
      category: 'brand',
      severity,
      ruleId: 'BRAND-OFF-PALETTE',
      message:
        'The colour ' + o.use.hex + ' (used ' + o.use.count + ' time' + (o.use.count === 1 ? '' : 's') + ', in ' + o.use.properties.join(', ') + ') is not close to any theme colour' +
        (o.nearest ? ' (nearest: ' + o.nearest.name + ' ' + o.nearest.hex + ', difference ' + o.nearest.d.toFixed(1) + '; tolerance ' + tol + ').' : '.'),
      location: { snippet: o.use.where.slice(0, 200) },
      remediation: 'Use the matching theme colour (the Toolkit templates provide them as CSS variables), or confirm with your brand owner that this colour is intended.',
      source: 'static'
    });
  });
  if (off.length > BRAND_MAX_OFF_PALETTE) {
    limitations.push({
      ruleId: 'CHECK-LIMIT-CAPPED',
      text: off.length + ' off-palette colours were found; only the ' + BRAND_MAX_OFF_PALETTE + ' most used are listed.'
    });
  }

  // ---- BRAND-FONT ----
  const allowed = GENERIC_FAMILIES.concat(
    [tokens.fonts.body, tokens.fonts.heading, tokens.fonts.monospace].map((s) => familyList(s)[0]).filter((f): f is string => !!f)
  );
  const badFonts = fontOrder.filter((f) => allowed.indexOf(f) < 0);
  badFonts.slice(0, BRAND_MAX_FONTS).forEach((f) => {
    findings.push({
      category: 'brand',
      severity: 'low',
      ruleId: 'BRAND-FONT',
      message: 'The font "' + f.slice(0, 60) + '" (used ' + fonts[f].count + ' time' + (fonts[f].count === 1 ? '' : 's') + ') is not the theme font (' + (familyList(tokens.fonts.body)[0] || 'not set') + ').',
      location: { snippet: fonts[f].where.slice(0, 200) },
      remediation: 'Use the theme font, or a generic family such as sans-serif. HTML pages cannot load web font files from other sites, so other fonts may not display.',
      source: 'static'
    });
  });

  // ---- BRAND-THEME-VARS ----
  const themeLike = customNames.some((n) => /^--(?:c2h-|theme|brand|palette)|theme|brand|primary/i.test(n));
  if (customDeclared === 0 && varUsed === 0) {
    findings.push({
      category: 'brand',
      severity: 'info',
      ruleId: 'BRAND-THEME-VARS',
      message: 'The page uses no CSS custom properties, so its colours are fixed values that will not follow a theme change.',
      remediation: 'Use the Toolkit template variables (--c2h-*) for colours and fonts so the page can be re-themed in one place.',
      source: 'static'
    });
  } else if (!themeLike) {
    findings.push({
      category: 'brand',
      severity: 'info',
      ruleId: 'BRAND-THEME-VARS',
      message: 'The page uses CSS custom properties, but none look like theme variables.',
      remediation: 'Use the Toolkit template variables (--c2h-*) for colours and fonts so the page can be re-themed in one place.',
      source: 'static'
    });
  }

  // ---- BRAND-LOGO ----
  const inHeader = toArray(doc.querySelectorAll('header img, [role="banner"] img, header svg, [role="banner"] svg')).length > 0;
  const named = toArray(doc.querySelectorAll('img, svg')).some((el) =>
    ['alt', 'src', 'aria-label', 'class', 'id'].some((a) => /logo/i.test(attrOf(el, a) || ''))
  );
  if (!inHeader && !named) {
    findings.push({
      category: 'brand',
      severity: 'info',
      ruleId: 'BRAND-LOGO',
      message: 'No logo was found (no image in a header or banner, and no image named or described as a logo).',
      remediation: 'If your brand guidelines ask for it, add the organisation logo from Site Assets in the page header, with alt text.',
      source: 'static'
    });
  }
  return { findings, limitations };
}
