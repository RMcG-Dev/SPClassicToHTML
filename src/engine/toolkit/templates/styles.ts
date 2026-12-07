/**
 * Colour roles and the shared stylesheet for generated HTML pages (D-042, F-10).
 *
 * Every colour is a validated '#rrggbb' token, adjusted with ensureContrast so each text/background
 * pair meets WCAG 2.2 AA (4.5:1 text, 3:1 large headings and UI components) even with a poor theme.
 * Font values come from sanitiseFontFamily. The stylesheet contains no url(), @import or @font-face:
 * the page loads nothing from the network (the HTML page sandbox blocks it anyway).
 */
import type { IReason } from '../../../contracts/common';
import type { IContrastCheck, IThemeTokens } from '../../../contracts/toolkit';
import { CONTRAST_LARGE, CONTRAST_TEXT, contrastRatio, ensureContrast } from '../theme/contrast';
import { normaliseColour } from '../theme/colour';
import { sanitiseFontFamily, withFallbackStack } from '../theme/fonts';
import { FLUENT_LIGHT_PALETTE, FONT_SIZES, MONOSPACE_FONT_STACK, SYSTEM_FONT_STACK } from '../theme/defaults';

/** CSS custom property names for colours, in the order they appear in :root. */
export type ColourVar =
  | '--c2h-bg'
  | '--c2h-text'
  | '--c2h-subtext'
  | '--c2h-link'
  | '--c2h-link-hover'
  | '--c2h-heading'
  | '--c2h-primary'
  | '--c2h-on-primary'
  | '--c2h-card-bg'
  | '--c2h-card-text'
  | '--c2h-card-link'
  | '--c2h-card-focus'
  | '--c2h-focus'
  | '--c2h-divider'
  | '--c2h-footer-bg'
  | '--c2h-footer-text'
  | '--c2h-accent';

/** A text/background (or component/background) pair that a template uses. */
export interface IPairDef {
  id: string;
  label: string;
  fg: ColourVar;
  bg: ColourVar;
  required: number;
}

/** Every pair; templates list the ids they use. */
export const PAIRS: IPairDef[] = [
  {
    id: 'text',
    label: 'bodyText on bodyBackground',
    fg: '--c2h-text',
    bg: '--c2h-bg',
    required: CONTRAST_TEXT
  },
  {
    id: 'subtext',
    label: 'bodySubtext on bodyBackground',
    fg: '--c2h-subtext',
    bg: '--c2h-bg',
    required: CONTRAST_TEXT
  },
  { id: 'link', label: 'link on bodyBackground', fg: '--c2h-link', bg: '--c2h-bg', required: CONTRAST_TEXT },
  {
    id: 'link-hover',
    label: 'linkHovered on bodyBackground',
    fg: '--c2h-link-hover',
    bg: '--c2h-bg',
    required: CONTRAST_TEXT
  },
  {
    id: 'heading',
    label: 'section heading (large text, 24px) on bodyBackground',
    fg: '--c2h-heading',
    bg: '--c2h-bg',
    required: CONTRAST_LARGE
  },
  {
    id: 'header',
    label: 'header text on header background (primaryButtonText on primaryButtonBackground)',
    fg: '--c2h-on-primary',
    bg: '--c2h-primary',
    required: CONTRAST_TEXT
  },
  {
    id: 'focus',
    label: 'focus indicator on bodyBackground',
    fg: '--c2h-focus',
    bg: '--c2h-bg',
    required: CONTRAST_LARGE
  },
  {
    id: 'footer',
    label: 'footer text on footer background',
    fg: '--c2h-footer-text',
    bg: '--c2h-footer-bg',
    required: CONTRAST_TEXT
  },
  {
    id: 'card-text',
    label: 'card text on cardBackground',
    fg: '--c2h-card-text',
    bg: '--c2h-card-bg',
    required: CONTRAST_TEXT
  },
  {
    id: 'card-link',
    label: 'card link on cardBackground',
    fg: '--c2h-card-link',
    bg: '--c2h-card-bg',
    required: CONTRAST_TEXT
  },
  {
    id: 'card-focus',
    label: 'focus indicator on cardBackground',
    fg: '--c2h-card-focus',
    bg: '--c2h-card-bg',
    required: CONTRAST_LARGE
  },
  {
    id: 'accent',
    label: 'chart bar (graphic) on bodyBackground',
    fg: '--c2h-accent',
    bg: '--c2h-bg',
    required: CONTRAST_LARGE
  }
];

export interface IResolvedStyle {
  colours: Record<ColourVar, string>;
  fontBody: string;
  fontHeading: string;
  fontMono: string;
  /** Warnings for colours adjusted for contrast, keyed by var so each is reported once. */
  adjustments: Record<string, IReason>;
}

/** Reads a token colour defensively: tokens may come from storage, so re-validate. */
function tok(value: unknown, fallback: string): string {
  return normaliseColour(value) || fallback;
}

export function resolveStyle(tokens: IThemeTokens): IResolvedStyle {
  const t: Partial<IThemeTokens> = tokens && typeof tokens === 'object' ? tokens : {};
  const p: Partial<IThemeTokens['palette']> = t.palette || {};
  const s: Partial<IThemeTokens['semantic']> = t.semantic || {};
  const d = FLUENT_LIGHT_PALETTE;
  const adjustments: Record<string, IReason> = {};

  const bg = tok(s.bodyBackground, tok(p.white, d.white));
  const cardBg = tok(s.cardBackground, bg);
  const primary = tok(s.primaryButtonBackground, tok(p.themePrimary, d.themePrimary));
  const footerBg = tok(p.neutralLighter, bg);

  const fit = (
    v: ColourVar,
    role: string,
    fg: string,
    back: string,
    backName: string,
    min: number
  ): string => {
    const r = ensureContrast(fg, back, min);
    if (r.adjusted) {
      adjustments[v] = {
        ruleId: 'TPL-CONTRAST-ADJUSTED',
        text:
          `The theme colour for ${role} (${r.original}) has a contrast of ${floor2(contrastRatio(r.original, back))}:1 on ${backName}, ` +
          `below the ${min}:1 that WCAG 2.2 AA needs, so the page uses ${r.colour} instead.`
      };
    }
    return r.colour;
  };

  const text = tok(s.bodyText, tok(p.neutralPrimary, d.neutralPrimary));
  const subtext = tok(s.bodySubtext, tok(p.neutralSecondary, d.neutralSecondary));
  const link = tok(s.link, tok(p.themePrimary, d.themePrimary));
  const linkHover = tok(s.linkHovered, tok(p.themeDarker, d.themeDarker));
  const focus = tok(s.focusBorder, tok(p.neutralSecondary, d.neutralSecondary));

  const colours: Record<ColourVar, string> = {
    '--c2h-bg': bg,
    '--c2h-text': fit('--c2h-text', 'body text', text, bg, 'the page background', CONTRAST_TEXT),
    '--c2h-subtext': fit(
      '--c2h-subtext',
      'secondary text',
      subtext,
      bg,
      'the page background',
      CONTRAST_TEXT
    ),
    '--c2h-link': fit('--c2h-link', 'links', link, bg, 'the page background', CONTRAST_TEXT),
    '--c2h-link-hover': fit(
      '--c2h-link-hover',
      'hovered links',
      linkHover,
      bg,
      'the page background',
      CONTRAST_TEXT
    ),
    '--c2h-heading': fit(
      '--c2h-heading',
      'section headings',
      tok(p.themeDark, d.themeDark),
      bg,
      'the page background',
      CONTRAST_LARGE
    ),
    '--c2h-primary': primary,
    '--c2h-on-primary': fit(
      '--c2h-on-primary',
      'header text',
      tok(s.primaryButtonText, tok(p.white, d.white)),
      primary,
      'the header background',
      CONTRAST_TEXT
    ),
    '--c2h-card-bg': cardBg,
    '--c2h-card-text': fit(
      '--c2h-card-text',
      'card text',
      text,
      cardBg,
      'the card background',
      CONTRAST_TEXT
    ),
    '--c2h-card-link': fit(
      '--c2h-card-link',
      'card links',
      link,
      cardBg,
      'the card background',
      CONTRAST_TEXT
    ),
    '--c2h-card-focus': fit(
      '--c2h-card-focus',
      'the focus indicator on cards',
      focus,
      cardBg,
      'the card background',
      CONTRAST_LARGE
    ),
    '--c2h-focus': fit(
      '--c2h-focus',
      'the focus indicator',
      focus,
      bg,
      'the page background',
      CONTRAST_LARGE
    ),
    '--c2h-divider': tok(s.bodyDivider, tok(p.neutralLight, d.neutralLight)),
    '--c2h-footer-bg': footerBg,
    '--c2h-footer-text': fit(
      '--c2h-footer-text',
      'footer text',
      subtext,
      footerBg,
      'the footer background',
      CONTRAST_TEXT
    ),
    '--c2h-accent': fit(
      '--c2h-accent',
      'chart bars',
      tok(p.themePrimary, d.themePrimary),
      bg,
      'the page background',
      CONTRAST_LARGE
    )
  };

  // Fonts are re-sanitised (tokens may have been stored and edited) and always end in a system stack.
  const fonts: Partial<IThemeTokens['fonts']> = t.fonts || {};
  return {
    colours,
    fontBody: withFallbackStack(sanitiseFontFamily(fonts.body), SYSTEM_FONT_STACK),
    fontHeading: withFallbackStack(sanitiseFontFamily(fonts.heading || fonts.body), SYSTEM_FONT_STACK),
    fontMono: withFallbackStack(sanitiseFontFamily(fonts.monospace), MONOSPACE_FONT_STACK),
    adjustments
  };
}

/** Ratio rounded DOWN to two decimals, so a reported value never overstates the contrast. */
export function floor2(n: number): number {
  return Math.floor(n * 100) / 100;
}

export function contrastChecks(style: IResolvedStyle, pairIds: string[]): IContrastCheck[] {
  return PAIRS.filter((pr) => pairIds.indexOf(pr.id) >= 0).map((pr) => {
    const fg = style.colours[pr.fg];
    const bg = style.colours[pr.bg];
    const ratio = contrastRatio(fg, bg);
    return {
      pair: `${pr.label} (${pr.fg} on ${pr.bg})`,
      foreground: fg,
      background: bg,
      ratio: floor2(ratio),
      required: pr.required,
      passes: ratio >= pr.required
    };
  });
}

/**
 * Host theme opt-in (Round 3, tenant /_html guidance): with <meta name="ms-sp-host-theme" content="live">
 * the SharePoint host supplies Fluent CSS variables at view time. Each page colour reads the matching
 * Fluent variable and falls back to the site colour chosen at generation (contrast-checked above), so
 * the page looks the same outside the viewer or when the host supplies no theme. The page never
 * defines a Fluent variable itself.
 */
export const FLUENT_VARIABLES: Readonly<Record<ColourVar, string>> = {
  '--c2h-bg': '--colorNeutralBackground1',
  '--c2h-text': '--colorNeutralForeground1',
  '--c2h-subtext': '--colorNeutralForeground2',
  '--c2h-link': '--colorBrandForegroundLink',
  '--c2h-link-hover': '--colorBrandForegroundLinkHover',
  '--c2h-heading': '--colorBrandForeground1',
  '--c2h-primary': '--colorBrandBackground',
  '--c2h-on-primary': '--colorNeutralForegroundOnBrand',
  '--c2h-card-bg': '--colorNeutralBackground1',
  '--c2h-card-text': '--colorNeutralForeground1',
  '--c2h-card-link': '--colorBrandForegroundLink',
  '--c2h-card-focus': '--colorStrokeFocus2',
  '--c2h-focus': '--colorStrokeFocus2',
  '--c2h-divider': '--colorNeutralStroke2',
  '--c2h-footer-bg': '--colorNeutralBackground3',
  '--c2h-footer-text': '--colorNeutralForeground2',
  '--c2h-accent': '--colorBrandBackground'
};

/** Host font variable (tenant /_html guidance); the generated stack is the fallback. */
export const FLUENT_FONT_VARIABLE = '--fontFamily';

/** The stylesheet. Only validated tokens and sanitised font lists are interpolated. */
export function buildCss(style: IResolvedStyle, isInverted: boolean, extraRules: string): string {
  const vars = (Object.keys(style.colours) as ColourVar[])
    .map((k) => `  ${k}: var(${FLUENT_VARIABLES[k]}, ${style.colours[k]});`)
    .join('\n');
  const sz = FONT_SIZES;
  return `:root {
${vars}
  --c2h-font-body: var(${FLUENT_FONT_VARIABLE}, ${style.fontBody});
  --c2h-font-heading: var(${FLUENT_FONT_VARIABLE}, ${style.fontHeading});
  --c2h-font-mono: ${style.fontMono};
  --c2h-size-small: ${sz.small};
  --c2h-size-medium: ${sz.medium};
  --c2h-size-large: ${sz.large};
  --c2h-size-xlarge: ${sz.xLarge};
  --c2h-size-section: 24px;
  --c2h-size-xxlarge: ${sz.xxLarge};
  --c2h-size-super: ${sz.superLarge};
  color-scheme: ${isInverted ? 'dark' : 'light'};
}
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--c2h-bg);
  color: var(--c2h-text);
  font-family: var(--c2h-font-body);
  font-size: 1rem;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
h1, h2, h3 { font-family: var(--c2h-font-heading); line-height: 1.25; margin: 0 0 0.5em; }
h1 { font-size: clamp(var(--c2h-size-xxlarge), 6vw, var(--c2h-size-super)); font-weight: 600; }
h2 { font-size: var(--c2h-size-section); font-weight: 600; color: var(--c2h-heading); }
h3 { font-size: var(--c2h-size-large); font-weight: 600; }
p { margin: 0 0 1em; }
a { color: var(--c2h-link); text-decoration: underline; text-underline-offset: 0.15em; transition: color 0.15s ease-in-out; }
a:hover { color: var(--c2h-link-hover); text-decoration-thickness: 2px; }
:focus-visible { outline: 3px solid var(--c2h-focus); outline-offset: 2px; }
.c2h-wrap { max-width: 72rem; margin: 0 auto; padding: 0 1rem; }
.c2h-skip {
  position: absolute; left: 0.5rem; top: -100%; z-index: 10; padding: 0.5rem 1rem;
  background: var(--c2h-bg); color: var(--c2h-link); border: 2px solid var(--c2h-focus);
}
.c2h-skip:focus, .c2h-skip:focus-visible { top: 0.5rem; }
.c2h-visually-hidden {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden;
  clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}
.c2h-header { background: var(--c2h-primary); color: var(--c2h-on-primary); padding: 2rem 0 1.5rem; }
.c2h-header h1, .c2h-header p { color: var(--c2h-on-primary); }
.c2h-subtitle { font-size: var(--c2h-size-large); margin: 0; }
.c2h-logo { display: block; max-height: 4rem; max-width: 12rem; height: auto; margin: 0 0 1rem; }
main { display: block; padding: 2rem 0; }
main:focus { outline: none; }
main:focus-visible { outline: 3px solid var(--c2h-focus); outline-offset: -3px; }
.c2h-section { margin: 0 0 2rem; }
.c2h-section p, .c2h-lead { color: var(--c2h-text); }
.c2h-lead { font-size: var(--c2h-size-large); color: var(--c2h-subtext); }
.c2h-grid, .c2h-cards, .c2h-kpis {
  list-style: none; margin: 0 0 2rem; padding: 0; display: grid; gap: 1rem;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
}
.c2h-card {
  background: var(--c2h-card-bg); color: var(--c2h-card-text);
  border: 1px solid var(--c2h-divider); border-radius: 4px; padding: 1rem;
}
.c2h-card h2, .c2h-card h3 { color: var(--c2h-card-text); font-size: var(--c2h-size-large); }
.c2h-card p { color: var(--c2h-card-text); }
.c2h-card a { color: var(--c2h-card-link); }
.c2h-card a:hover { color: var(--c2h-card-link); text-decoration-thickness: 2px; }
.c2h-card :focus-visible { outline-color: var(--c2h-card-focus); }
.c2h-kpi-value { font-size: var(--c2h-size-xxlarge); font-weight: 600; margin: 0; }
.c2h-kpi-note { font-size: var(--c2h-size-medium); margin: 0.25rem 0 0; }
.c2h-chart { margin: 0 0 1.5rem; }
.c2h-bar-row { display: grid; grid-template-columns: minmax(6rem, 1fr) 3fr auto; gap: 0.5rem; align-items: center; margin: 0 0 0.5rem; }
.c2h-bar-track { display: block; height: 1rem; }
.c2h-bar-fill { display: block; height: 100%; background: var(--c2h-accent); min-width: 2px; }
.c2h-table-wrap { overflow-x: auto; margin: 0 0 2rem; }
table { border-collapse: collapse; min-width: 100%; }
caption { text-align: left; font-weight: 600; padding: 0 0 0.5rem; }
th, td { text-align: left; padding: 0.5rem; border-bottom: 1px solid var(--c2h-divider); }
.c2h-footer { background: var(--c2h-footer-bg); color: var(--c2h-footer-text); padding: 1rem 0; font-size: var(--c2h-size-medium); }
.c2h-footer p { margin: 0; color: var(--c2h-footer-text); }
${extraRules}
@media (max-width: 40rem) {
  .c2h-bar-row { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; scroll-behavior: auto !important; }
}
@media (forced-colors: active) {
  .c2h-header, .c2h-footer { border-block: 1px solid CanvasText; }
  .c2h-card { border: 1px solid CanvasText; }
  a, .c2h-card a { color: LinkText; }
  :focus-visible, .c2h-card :focus-visible { outline: 3px solid Highlight; }
  .c2h-skip { border-color: CanvasText; }
  .c2h-bar-fill { forced-color-adjust: none; background: Highlight; border: 1px solid CanvasText; }
  .c2h-logo { forced-color-adjust: auto; }
}
@media print {
  .c2h-skip { display: none; }
  .c2h-header, .c2h-footer { background: none; color: inherit; }
}`;
}
