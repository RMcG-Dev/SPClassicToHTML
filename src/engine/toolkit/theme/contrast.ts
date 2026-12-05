/**
 * WCAG 2.2 contrast utilities (success criteria 1.4.3 and 1.4.11).
 * Relative luminance and contrast ratio follow the WCAG definitions exactly
 * (https://www.w3.org/TR/WCAG22/#dfn-relative-luminance), using the 0.04045 sRGB threshold.
 */
import { hexToRgb, normaliseColour, rgbToHex, type IRgb } from './colour';

/** WCAG 2.2 AA minimum for normal-size text. */
export const CONTRAST_TEXT = 4.5;
/** WCAG 2.2 AA minimum for large text (24px, or 18.66px bold) and for UI components and graphics. */
export const CONTRAST_LARGE = 3;

function channel(c8: number): number {
  const c = c8 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function toHex(colour: string): string {
  const hex = normaliseColour(colour);
  if (!hex) throw new Error('Not a supported colour value');
  return hex;
}

/** Relative luminance (0 for black, 1 for white) of a colour accepted by normaliseColour. */
export function relativeLuminance(colour: string): number {
  const c = hexToRgb(toHex(colour));
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

/** Contrast ratio (1 to 21) between two colours; order does not matter. */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

export interface IEnsureContrastResult {
  /** The colour to use ('#rrggbb'): the original when it already met the minimum. */
  colour: string;
  ratio: number;
  /** True when the colour had to be changed. */
  adjusted: boolean;
  /** The original colour, normalised. */
  original: string;
}

function mix(from: IRgb, to: IRgb, t: number): string {
  return rgbToHex({
    r: from.r + (to.r - from.r) * t,
    g: from.g + (to.g - from.g) * t,
    b: from.b + (to.b - from.b) * t
  });
}

/** Walks from the colour towards an end point (black or white) and returns the first step that meets min. */
function walk(fg: string, bg: string, target: string, min: number): string | undefined {
  const from = hexToRgb(fg);
  const to = hexToRgb(target);
  for (let i = 1; i <= 100; i++) {
    const candidate = mix(from, to, i / 100);
    if (contrastRatio(candidate, bg) >= min) return candidate;
  }
  return undefined;
}

/**
 * Returns a foreground colour that meets `min` against `background`. When the foreground already
 * passes it is returned unchanged. Otherwise it is darkened (mixed towards black) when it is darker
 * than the background, or lightened (towards white) when it is lighter, in 1% steps, keeping as
 * much of the original hue as possible. If that direction cannot reach the minimum, the other
 * direction is tried; as a last resort black or white (whichever contrasts more) is used.
 * For any background, black or white reaches at least 4.58:1, so 4.5 and 3 are always achievable.
 */
export function ensureContrast(foreground: string, background: string, min: number): IEnsureContrastResult {
  const fg = toHex(foreground);
  const bg = toHex(background);
  const start = contrastRatio(fg, bg);
  if (start >= min) return { colour: fg, ratio: start, adjusted: false, original: fg };
  const darker = relativeLuminance(fg) <= relativeLuminance(bg);
  const first = darker ? '#000000' : '#ffffff';
  const second = darker ? '#ffffff' : '#000000';
  const found = walk(fg, bg, first, min) || walk(fg, bg, second, min);
  const colour =
    found || (contrastRatio('#000000', bg) >= contrastRatio('#ffffff', bg) ? '#000000' : '#ffffff');
  return { colour, ratio: contrastRatio(colour, bg), adjusted: true, original: fg };
}
