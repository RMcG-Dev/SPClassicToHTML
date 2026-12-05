import { composite, contrastRatio, deltaE76, formatRatio, parseColour, relativeLuminance, toHex, toLab } from '../../src/engine/toolkit/checks';

describe('parseColour', () => {
  it.each([
    ['#fff', '#ffffff'],
    ['#FFF', '#ffffff'],
    ['#0078d4', '#0078d4'],
    ['#0078d480', '#0078d4'],
    ['rgb(0, 120, 212)', '#0078d4'],
    ['rgba(0,120,212,0.5)', '#0078d4'],
    ['rgb(0 120 212 / 50%)', '#0078d4'],
    ['rgb(100%, 0%, 0%)', '#ff0000'],
    ['hsl(0, 100%, 50%)', '#ff0000'],
    ['hsl(120deg 100% 25%)', '#008000'],
    ['RebeccaPurple', '#663399'],
    ['red !important', '#ff0000']
  ])('%s -> %s', (input, hex) => {
    expect(toHex(parseColour(input)!)).toBe(hex);
  });

  it('reads alpha', () => {
    expect(parseColour('#0008')!.a).toBeCloseTo(0x88 / 255, 5);
    expect(parseColour('rgba(0,0,0,.25)')!.a).toBe(0.25);
    expect(parseColour('transparent')!.a).toBe(0);
  });

  it.each(['', 'currentColor', 'var(--x)', 'linear-gradient(red, blue)', '#12345', 'rgb(1,2)', 'notacolour', 'x'.repeat(200)])(
    'returns undefined for %p',
    (v) => expect(parseColour(v)).toBeUndefined()
  );
});

describe('WCAG contrast', () => {
  const c = (v: string): ReturnType<typeof parseColour> & object => parseColour(v)!;
  it('matches the reference values', () => {
    expect(relativeLuminance(c('#ffffff'))).toBeCloseTo(1, 6);
    expect(relativeLuminance(c('#000000'))).toBe(0);
    expect(contrastRatio(c('#000'), c('#fff'))).toBeCloseTo(21, 6);
    expect(contrastRatio(c('#fff'), c('#fff'))).toBeCloseTo(1, 6);
    // Well-known pairs (WebAIM contrast checker values).
    expect(contrastRatio(c('#767676'), c('#ffffff'))).toBeCloseTo(4.54, 2);
    expect(contrastRatio(c('#777777'), c('#ffffff'))).toBeCloseTo(4.48, 2);
    expect(contrastRatio(c('#0078d4'), c('#ffffff'))).toBeCloseTo(4.53, 2);
    expect(contrastRatio(c('#ffffff'), c('#0078d4'))).toBeCloseTo(contrastRatio(c('#0078d4'), c('#ffffff')), 10);
  });

  it('formats ratios rounding down so a near miss never shows as a pass', () => {
    expect(formatRatio(4.4999)).toBe('4.49');
    expect(formatRatio(21)).toBe('21.00');
  });

  it('composites translucent colours over a background', () => {
    expect(toHex(composite(c('rgba(0,0,0,0.5)'), c('#ffffff')))).toBe('#808080');
  });
});

describe('CIE76 delta E', () => {
  it('converts sRGB to Lab with the D65 white point', () => {
    const w = toLab(parseColour('#ffffff')!);
    expect(w.l).toBeCloseTo(100, 3);
    expect(w.a).toBeCloseTo(0, 2);
    expect(w.b).toBeCloseTo(0, 2);
    const r = toLab(parseColour('#ff0000')!);
    expect(r.l).toBeCloseTo(53.24, 1);
    expect(r.a).toBeCloseTo(80.09, 1);
    expect(r.b).toBeCloseTo(67.2, 1);
  });

  it('is zero for equal colours, symmetric, and large for very different colours', () => {
    const a = parseColour('#0078d4')!;
    const b = parseColour('#0a7fd9')!;
    expect(deltaE76(a, a)).toBe(0);
    expect(deltaE76(a, b)).toBeCloseTo(deltaE76(b, a), 10);
    expect(deltaE76(a, b)).toBeLessThan(8);
    expect(deltaE76(parseColour('#000')!, parseColour('#fff')!)).toBeCloseTo(100, 1);
    expect(deltaE76(a, parseColour('#ff00aa')!)).toBeGreaterThan(50);
  });
});
