/**
 * readThemeTokens (WS-M, D-038, F-11): turns the plain values the UI reads from the SPFx
 * ThemeProvider and Brand Center CSS variables into validated tokens for self-contained HTML pages.
 *
 * Every input string is untrusted. Colours pass normaliseColour (strict, '#rrggbb' out); font names
 * pass sanitiseFontFamily. A missing or rejected value falls back per slot and is listed in
 * `unavailable` in plain language.
 *
 * Semantic slots that the input does not supply are derived from the palette the way Fluent UI v8
 * does (makeSemanticColors), which works for light and inverted (dark) palettes alike:
 *   bodyBackground = white            bodyText = neutralPrimary        bodySubtext = neutralSecondary
 *   bodyDivider = neutralLight        link = themePrimary (themeDarkAlt when themePrimary is below 4.5:1
 *   linkHovered = themeDarker            on bodyBackground and themeDarkAlt contrasts better)
 *   primaryButtonBackground = themePrimary                             primaryButtonText = white
 *   cardBackground = white            focusBorder = neutralSecondary   errorText = #a4262c (dark: #f1707b)
 * Templates apply ensureContrast on top, so poor theme values never reach a page unadjusted.
 */
import type { IReason } from '../../../contracts/common';
import type {
  IThemeInput,
  IThemeTokens,
  ThemePaletteSlot,
  ThemeSemanticSlot
} from '../../../contracts/toolkit';
import type { ReadThemeTokens } from '../../../contracts/modulesV2';
import { normaliseColour } from './colour';
import { CONTRAST_TEXT, contrastRatio } from './contrast';
import {
  ERROR_TEXT,
  FLUENT_DARK_PALETTE,
  FLUENT_LIGHT_PALETTE,
  FONT_SIZES,
  MONOSPACE_FONT_STACK,
  PALETTE_SLOTS,
  SYSTEM_FONT_STACK
} from './defaults';
import { sanitiseFontFamily, withFallbackStack } from './fonts';

export const SEMANTIC_SLOTS: ThemeSemanticSlot[] = [
  'bodyBackground',
  'bodyText',
  'bodySubtext',
  'bodyDivider',
  'link',
  'linkHovered',
  'primaryButtonBackground',
  'primaryButtonText',
  'cardBackground',
  'focusBorder',
  'errorText'
];

/** Brand Center font variables (F-11): body 100-900, headline 1000-1400, title 1500-1700. */
const BRAND_BODY_VARS = ['--fontFamilyCustomFont100'];
const BRAND_HEADING_VARS = ['--fontFamilyCustomFont1000', '--fontFamilyCustomFont1500'];

function own<T extends object>(obj: T | undefined, key: string): unknown {
  return obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key)
    ? (obj as Record<string, unknown>)[key]
    : undefined;
}

/** Reads a Brand Center variable by name, with or without the leading '--'. */
function brandVar(vars: Record<string, string> | undefined, name: string): string {
  const v = own(vars, name);
  if (typeof v === 'string' && v.trim()) return v;
  const short = own(vars, name.replace(/^--/, ''));
  return typeof short === 'string' ? short : '';
}

function deriveSemantic(
  slot: ThemeSemanticSlot,
  p: Record<ThemePaletteSlot, string>,
  inverted: boolean
): string {
  switch (slot) {
    case 'bodyBackground':
    case 'cardBackground':
    case 'primaryButtonText':
      return p.white;
    case 'bodyText':
      return p.neutralPrimary;
    case 'bodySubtext':
    case 'focusBorder':
      return p.neutralSecondary;
    case 'bodyDivider':
      return p.neutralLight;
    case 'link': {
      const bg = p.white;
      if (contrastRatio(p.themePrimary, bg) >= CONTRAST_TEXT) return p.themePrimary;
      return contrastRatio(p.themeDarkAlt, bg) > contrastRatio(p.themePrimary, bg)
        ? p.themeDarkAlt
        : p.themePrimary;
    }
    case 'linkHovered':
      return p.themeDarker;
    case 'primaryButtonBackground':
      return p.themePrimary;
    case 'errorText':
      return inverted ? ERROR_TEXT.dark : ERROR_TEXT.light;
  }
}

export const readThemeTokens: ReadThemeTokens = (input: IThemeInput, now) => {
  const unavailable: IReason[] = [];
  const safeInput: IThemeInput = input && typeof input === 'object' ? input : {};
  const isInverted = safeInput.isInverted === true;
  const defaults = isInverted ? FLUENT_DARK_PALETTE : FLUENT_LIGHT_PALETTE;
  const defaultsName = isInverted ? 'the built-in dark fallback palette' : 'the Fluent UI default palette';
  let fromSite = 0;
  let fellBack = 0;

  // ---- Palette ----
  const palette = {} as Record<ThemePaletteSlot, string>;
  const paletteSupplied = !!safeInput.palette && typeof safeInput.palette === 'object';
  const missingSlots: ThemePaletteSlot[] = [];
  PALETTE_SLOTS.forEach((slot) => {
    const raw = own(safeInput.palette, slot);
    const value = normaliseColour(raw);
    if (value) {
      palette[slot] = value;
      fromSite++;
      return;
    }
    palette[slot] = defaults[slot];
    fellBack++;
    if (raw !== undefined && raw !== null && raw !== '') {
      unavailable.push({
        ruleId: 'THEME-COLOUR-INVALID',
        text: `The site theme value for ${slot} is not a recognised colour, so it was ignored and ${defaultsName} value ${defaults[slot]} is used.`
      });
    } else {
      missingSlots.push(slot);
    }
  });
  if (!paletteSupplied) {
    unavailable.push({
      ruleId: 'THEME-PALETTE-UNAVAILABLE',
      text: `No site theme colours were available (the web part reads the theme of the site that hosts it), so every colour uses ${defaultsName}.`
    });
  } else {
    missingSlots.forEach((slot) =>
      unavailable.push({
        ruleId: 'THEME-COLOUR-FALLBACK',
        text: `The site theme did not include ${slot}, so ${defaultsName} value ${defaults[slot]} is used.`
      })
    );
  }

  // ---- Semantic colours ----
  const semantic = {} as Record<ThemeSemanticSlot, string>;
  // Derive in dependency order: link derivation needs the final palette only.
  SEMANTIC_SLOTS.forEach((slot) => {
    const raw = own(safeInput.semanticColors, slot);
    const value = normaliseColour(raw);
    if (value) {
      semantic[slot] = value;
      return;
    }
    semantic[slot] = deriveSemantic(slot, palette, isInverted);
    if (raw !== undefined && raw !== null && raw !== '') {
      fellBack++;
      unavailable.push({
        ruleId: 'THEME-COLOUR-INVALID',
        text: `The site theme value for ${slot} is not a recognised colour, so it was ignored and a value derived from the palette (${semantic[slot]}) is used.`
      });
    }
  });

  // ---- Fonts ----
  const brandBody = sanitiseFontFamily(brandVar(safeInput.brandFontVariables, BRAND_BODY_VARS[0]));
  const themeBody = sanitiseFontFamily(own(safeInput.fonts, 'body'));
  const bodyFamilies = brandBody || themeBody;
  const brandHeading = BRAND_HEADING_VARS.map((n) =>
    sanitiseFontFamily(brandVar(safeInput.brandFontVariables, n))
  ).filter((f) => !!f)[0];
  const themeHeading = sanitiseFontFamily(own(safeInput.fonts, 'heading'));
  const headingFamilies = brandHeading || themeHeading || bodyFamilies;
  const mono = sanitiseFontFamily(own(safeInput.fonts, 'monospace'));
  if (bodyFamilies) {
    fromSite++;
  } else {
    fellBack++;
    unavailable.push({
      ruleId: 'THEME-FONT-FALLBACK',
      text: 'No usable body font name was available from the site theme or Brand Center, so pages use the system font stack.'
    });
  }
  if (brandBody || brandHeading) {
    unavailable.push({
      ruleId: 'THEME-FONT-FILES',
      text: 'Brand Center font files cannot load inside HTML pages. The font name is listed first, and a system font is used on devices that do not have the font installed.'
    });
  }

  const source: IThemeTokens['source'] =
    fellBack === 0 ? 'site-theme' : fromSite === 0 ? 'fallback' : 'partial';
  const siteUrl =
    typeof safeInput.siteUrl === 'string' && /^https:\/\//i.test(safeInput.siteUrl)
      ? safeInput.siteUrl
      : undefined;

  const tokens: IThemeTokens = {
    source,
    capturedAt: now,
    isInverted,
    palette,
    semantic,
    fonts: {
      body: withFallbackStack(bodyFamilies, SYSTEM_FONT_STACK),
      heading: withFallbackStack(headingFamilies, SYSTEM_FONT_STACK),
      monospace: withFallbackStack(mono, MONOSPACE_FONT_STACK),
      sizes: { ...FONT_SIZES }
    },
    unavailable
  };
  if (siteUrl) tokens.siteUrl = siteUrl;
  return tokens;
};
