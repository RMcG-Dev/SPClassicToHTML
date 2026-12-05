/**
 * Strict colour parsing for theme tokens (A6). Theme values are untrusted strings: only a small,
 * closed set of syntaxes is accepted and every accepted value is normalised to '#rrggbb'
 * (lower case), so nothing a site theme supplies can break out of a CSS declaration.
 *
 * Accepted: #rgb, #rrggbb, rgb(r, g, b), rgba(r, g, b, 1) (comma or space separated, integers
 * 0 to 255, alpha exactly 1 / 1.0 / 100%), and the named colours 'black' and 'white'.
 * Rejected: everything else, including url(), expression(), var(), calc(), hsl(), other named
 * colours, transparency and any value longer than 64 characters.
 */

const MAX_COLOUR_LENGTH = 64;
const HEX_SHORT = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/;
const HEX_LONG = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/;
/** rgb()/rgba() with three integer channels and an optional alpha; bounded quantifiers only (no ReDoS). */
const RGB_FUNC =
  /^rgba?\(\s{0,8}(\d{1,3})\s{0,8}[,\s]\s{0,8}(\d{1,3})\s{0,8}[,\s]\s{0,8}(\d{1,3})\s{0,8}(?:[,/]\s{0,8}([0-9.]{1,8}%?)\s{0,8})?\)$/;
const SAFE_NAMED: Record<string, string> = { black: '#000000', white: '#ffffff' };

export interface IRgb {
  r: number;
  g: number;
  b: number;
}

function isFullAlpha(alpha: string): boolean {
  if (/%$/.test(alpha)) return parseFloat(alpha) === 100;
  return /^1(\.0{0,6})?$/.test(alpha);
}

function hex2(n: number): string {
  return ('0' + n.toString(16)).slice(-2);
}

/** Converts channels (0 to 255, clamped and rounded) to '#rrggbb'. */
export function rgbToHex(c: IRgb): string {
  const clamp = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));
  return '#' + hex2(clamp(c.r)) + hex2(clamp(c.g)) + hex2(clamp(c.b));
}

/** Parses a normalised '#rrggbb' value (as returned by normaliseColour) into channels. */
export function hexToRgb(hex: string): IRgb {
  const m = HEX_LONG.exec(hex.toLowerCase());
  if (!m) throw new Error('Expected a #rrggbb colour');
  return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) };
}

/**
 * Returns the colour as '#rrggbb' (lower case), or undefined when the value is not one of the
 * accepted syntaxes. Never throws.
 */
export function normaliseColour(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > MAX_COLOUR_LENGTH) return undefined;
  const v = value.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(SAFE_NAMED, v)) return SAFE_NAMED[v];
  let m = HEX_SHORT.exec(v);
  if (m) return '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3];
  m = HEX_LONG.exec(v);
  if (m) return v;
  m = RGB_FUNC.exec(v);
  if (m) {
    const channels = [m[1], m[2], m[3]].map((s) => parseInt(s, 10));
    if (channels.some((n) => n > 255)) return undefined;
    if (m[4] !== undefined && !isFullAlpha(m[4])) return undefined;
    return rgbToHex({ r: channels[0], g: channels[1], b: channels[2] });
  }
  return undefined;
}
