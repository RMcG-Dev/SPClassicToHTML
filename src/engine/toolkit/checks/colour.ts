/**
 * Colour parsing and maths for the contrast and brand checks (WS-N). Pure functions.
 *
 * Contrast: WCAG 2.2 relative luminance and contrast ratio
 *   (https://www.w3.org/TR/WCAG22/#dfn-relative-luminance, #dfn-contrast-ratio).
 * Brand distance: CIE76 delta E, the Euclidean distance between two colours in CIELAB
 *   (sRGB, D65 white point). A delta E of about 2.3 is a "just noticeable difference"; the
 *   default brand tolerance of 8 treats colours that look like close shades of a theme colour as on-palette.
 */

export interface IRgba {
  r: number;
  g: number;
  b: number;
  /** 0 to 1. */
  a: number;
}

export interface ILab {
  l: number;
  a: number;
  b: number;
}

/** CSS named colours (CSS Color Module Level 4), lower case. */
export const NAMED_COLOURS: Readonly<Record<string, string>> = {
  aliceblue: '#f0f8ff', antiquewhite: '#faebd7', aqua: '#00ffff', aquamarine: '#7fffd4', azure: '#f0ffff',
  beige: '#f5f5dc', bisque: '#ffe4c4', black: '#000000', blanchedalmond: '#ffebcd', blue: '#0000ff',
  blueviolet: '#8a2be2', brown: '#a52a2a', burlywood: '#deb887', cadetblue: '#5f9ea0', chartreuse: '#7fff00',
  chocolate: '#d2691e', coral: '#ff7f50', cornflowerblue: '#6495ed', cornsilk: '#fff8dc', crimson: '#dc143c',
  cyan: '#00ffff', darkblue: '#00008b', darkcyan: '#008b8b', darkgoldenrod: '#b8860b', darkgray: '#a9a9a9',
  darkgreen: '#006400', darkgrey: '#a9a9a9', darkkhaki: '#bdb76b', darkmagenta: '#8b008b',
  darkolivegreen: '#556b2f', darkorange: '#ff8c00', darkorchid: '#9932cc', darkred: '#8b0000',
  darksalmon: '#e9967a', darkseagreen: '#8fbc8f', darkslateblue: '#483d8b', darkslategray: '#2f4f4f',
  darkslategrey: '#2f4f4f', darkturquoise: '#00ced1', darkviolet: '#9400d3', deeppink: '#ff1493',
  deepskyblue: '#00bfff', dimgray: '#696969', dimgrey: '#696969', dodgerblue: '#1e90ff', firebrick: '#b22222',
  floralwhite: '#fffaf0', forestgreen: '#228b22', fuchsia: '#ff00ff', gainsboro: '#dcdcdc', ghostwhite: '#f8f8ff',
  gold: '#ffd700', goldenrod: '#daa520', gray: '#808080', green: '#008000', greenyellow: '#adff2f',
  grey: '#808080', honeydew: '#f0fff0', hotpink: '#ff69b4', indianred: '#cd5c5c', indigo: '#4b0082',
  ivory: '#fffff0', khaki: '#f0e68c', lavender: '#e6e6fa', lavenderblush: '#fff0f5', lawngreen: '#7cfc00',
  lemonchiffon: '#fffacd', lightblue: '#add8e6', lightcoral: '#f08080', lightcyan: '#e0ffff',
  lightgoldenrodyellow: '#fafad2', lightgray: '#d3d3d3', lightgreen: '#90ee90', lightgrey: '#d3d3d3',
  lightpink: '#ffb6c1', lightsalmon: '#ffa07a', lightseagreen: '#20b2aa', lightskyblue: '#87cefa',
  lightslategray: '#778899', lightslategrey: '#778899', lightsteelblue: '#b0c4de', lightyellow: '#ffffe0',
  lime: '#00ff00', limegreen: '#32cd32', linen: '#faf0e6', magenta: '#ff00ff', maroon: '#800000',
  mediumaquamarine: '#66cdaa', mediumblue: '#0000cd', mediumorchid: '#ba55d3', mediumpurple: '#9370db',
  mediumseagreen: '#3cb371', mediumslateblue: '#7b68ee', mediumspringgreen: '#00fa9a',
  mediumturquoise: '#48d1cc', mediumvioletred: '#c71585', midnightblue: '#191970', mintcream: '#f5fffa',
  mistyrose: '#ffe4e1', moccasin: '#ffe4b5', navajowhite: '#ffdead', navy: '#000080', oldlace: '#fdf5e6',
  olive: '#808000', olivedrab: '#6b8e23', orange: '#ffa500', orangered: '#ff4500', orchid: '#da70d6',
  palegoldenrod: '#eee8aa', palegreen: '#98fb98', paleturquoise: '#afeeee', palevioletred: '#db7093',
  papayawhip: '#ffefd5', peachpuff: '#ffdab9', peru: '#cd853f', pink: '#ffc0cb', plum: '#dda0dd',
  powderblue: '#b0e0e6', purple: '#800080', rebeccapurple: '#663399', red: '#ff0000', rosybrown: '#bc8f8f',
  royalblue: '#4169e1', saddlebrown: '#8b4513', salmon: '#fa8072', sandybrown: '#f4a460', seagreen: '#2e8b57',
  seashell: '#fff5ee', sienna: '#a0522d', silver: '#c0c0c0', skyblue: '#87ceeb', slateblue: '#6a5acd',
  slategray: '#708090', slategrey: '#708090', snow: '#fffafa', springgreen: '#00ff7f', steelblue: '#4682b4',
  tan: '#d2b48c', teal: '#008080', thistle: '#d8bfd8', tomato: '#ff6347', turquoise: '#40e0d0',
  violet: '#ee82ee', wheat: '#f5deb3', white: '#ffffff', whitesmoke: '#f5f5f5', yellow: '#ffff00',
  yellowgreen: '#9acd32'
};

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

function parseChannel(v: string): number | undefined {
  const t = v.trim();
  if (/^-?\d*\.?\d+%$/.test(t)) return clamp((parseFloat(t) / 100) * 255, 0, 255);
  if (/^-?\d*\.?\d+$/.test(t)) return clamp(parseFloat(t), 0, 255);
  return undefined;
}

function parseAlpha(v: string | undefined): number | undefined {
  if (v === undefined) return 1;
  const t = v.trim();
  if (/^-?\d*\.?\d+%$/.test(t)) return clamp(parseFloat(t) / 100, 0, 1);
  if (/^-?\d*\.?\d+$/.test(t)) return clamp(parseFloat(t), 0, 1);
  return undefined;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hh = (((h % 360) + 360) % 360) / 360;
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number): number => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(hh + 1 / 3) * 255, f(hh) * 255, f(hh - 1 / 3) * 255];
}

/** Splits CSS function arguments written with commas or spaces (and an optional "/ alpha"). */
function functionArgs(inner: string): string[] {
  const s = inner.trim();
  if (s.indexOf(',') >= 0) return s.split(',').map((x) => x.trim());
  const [main, alpha] = s.split('/');
  const parts = main.trim().split(/\s+/);
  if (alpha !== undefined) parts.push(alpha.trim());
  return parts;
}

/**
 * Parses a CSS colour value: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba(), hsl()/hsla() and named
 * colours. Returns undefined for anything else (currentColor, var(), gradients, system colours).
 */
export function parseColour(value: string | undefined): IRgba | undefined {
  if (!value) return undefined;
  const v = value.trim().toLowerCase().replace(/\s*!important\s*$/, '');
  if (v.length > 80) return undefined;
  if (v === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (Object.prototype.hasOwnProperty.call(NAMED_COLOURS, v)) return parseColour(NAMED_COLOURS[v]);
  let m = /^#([0-9a-f]{3,8})$/.exec(v);
  if (m) {
    const h = m[1];
    if (h.length === 3 || h.length === 4) {
      const c = h.split('').map((x) => parseInt(x + x, 16));
      return { r: c[0], g: c[1], b: c[2], a: h.length === 4 ? c[3] / 255 : 1 };
    }
    if (h.length === 6 || h.length === 8) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
      };
    }
    return undefined;
  }
  m = /^rgba?\(([^()]*)\)$/.exec(v);
  if (m) {
    const a = functionArgs(m[1]);
    if (a.length < 3 || a.length > 4) return undefined;
    const r = parseChannel(a[0]);
    const g = parseChannel(a[1]);
    const b = parseChannel(a[2]);
    const al = parseAlpha(a[3]);
    if (r === undefined || g === undefined || b === undefined || al === undefined) return undefined;
    return { r, g, b, a: al };
  }
  m = /^hsla?\(([^()]*)\)$/.exec(v);
  if (m) {
    const a = functionArgs(m[1]);
    if (a.length < 3 || a.length > 4) return undefined;
    const h = parseFloat(a[0].replace(/deg$/, ''));
    const s = parseFloat(a[1]);
    const l = parseFloat(a[2]);
    const al = parseAlpha(a[3]);
    if (!isFinite(h) || !isFinite(s) || !isFinite(l) || al === undefined) return undefined;
    const [r, g, b] = hslToRgb(h, clamp(s / 100, 0, 1), clamp(l / 100, 0, 1));
    return { r, g, b, a: al };
  }
  return undefined;
}

/** #rrggbb for an opaque colour (alpha ignored). */
export function toHex(c: IRgba): string {
  const h = (n: number): string => ('0' + Math.round(clamp(n, 0, 255)).toString(16)).slice(-2);
  return '#' + h(c.r) + h(c.g) + h(c.b);
}

function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance (0 black to 1 white). WCAG 2.x text uses 0.03928; 0.04045 differs only in theory. */
export function relativeLuminance(c: IRgba): number {
  return 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
}

/** WCAG contrast ratio, 1 to 21. */
export function contrastRatio(a: IRgba, b: IRgba): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** Composites a (possibly translucent) colour over an opaque background. */
export function composite(fg: IRgba, bg: IRgba): IRgba {
  const a = fg.a;
  return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 };
}

/** sRGB (D65) to CIELAB. */
export function toLab(c: IRgba): ILab {
  const r = linear(c.r);
  const g = linear(c.g);
  const b = linear(c.b);
  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
  const z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/** CIE76 delta E between two colours. */
export function deltaE76(a: IRgba, b: IRgba): number {
  const p = toLab(a);
  const q = toLab(b);
  return Math.sqrt((p.l - q.l) * (p.l - q.l) + (p.a - q.a) * (p.a - q.a) + (p.b - q.b) * (p.b - q.b));
}

/** Rounds a ratio down to two decimals, so 4.499 is never shown as a pass of 4.5. */
export function formatRatio(n: number): string {
  return (Math.floor(n * 100) / 100).toFixed(2);
}
