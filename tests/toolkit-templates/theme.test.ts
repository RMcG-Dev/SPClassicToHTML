/* eslint-disable no-script-url -- hostile javascript: URLs are test inputs, never executed. */
import {
  CONTRAST_TEXT,
  FLUENT_DARK_PALETTE,
  FLUENT_LIGHT_PALETTE,
  PALETTE_SLOTS,
  SYSTEM_FONT_STACK,
  contrastRatio,
  ensureContrast,
  normaliseColour,
  readThemeTokens,
  relativeLuminance,
  sanitiseFontFamily
} from '../../src/engine/toolkit';
import {
  BAD_BRAND,
  DARK_INVERTED,
  FLUENT_DEFAULT_LIGHT,
  HIGH_CONTRAST,
  TEAL
} from '../../fixtures/toolkit/themes';

const NOW = '2026-12-05T10:00:00.000Z';

describe('normaliseColour', () => {
  it.each([
    ['#FFF', '#ffffff'],
    ['#0078D4', '#0078d4'],
    ['  #abc  ', '#aabbcc'],
    ['rgb(0, 120, 212)', '#0078d4'],
    ['rgb(0 120 212)', '#0078d4'],
    ['rgba(255,255,255,1)', '#ffffff'],
    ['rgba(0, 0, 0, 1.0)', '#000000'],
    ['rgba(0 0 0 / 100%)', '#000000'],
    ['white', '#ffffff'],
    ['BLACK', '#000000']
  ])('accepts %s as %s', (input, expected) => {
    expect(normaliseColour(input)).toBe(expected);
  });

  it.each([
    'red;}</style><script>alert(1)</script>',
    'url(javascript:alert(1))',
    'expression(alert(1))',
    'var(--themePrimary)',
    'calc(1px)',
    'hsl(0, 100%, 50%)',
    'red',
    'transparent',
    'rgba(0,0,0,0.5)',
    'rgba(0,0,0,0)',
    'rgb(256,0,0)',
    'rgb(0,0)',
    '#12345',
    '#1234567',
    '#ggg',
    '#0078d4;background:url(x)',
    '#0078d4 !important',
    '',
    '#' + 'a'.repeat(100),
    'rgb(' + ' '.repeat(80) + '0,0,0)'
  ])('rejects %s', (input) => {
    expect(normaliseColour(input)).toBeUndefined();
  });

  it.each([undefined, null, 42, {}, ['#fff']])('rejects non-string %p', (input) => {
    expect(normaliseColour(input)).toBeUndefined();
  });
});

describe('contrast maths (WCAG 2.2)', () => {
  it('luminance of black and white', () => {
    expect(relativeLuminance('#000')).toBe(0);
    expect(relativeLuminance('#fff')).toBeCloseTo(1, 10);
  });

  it.each([
    ['#000000', '#ffffff', 21],
    ['#777777', '#ffffff', 4.48],
    ['#767676', '#ffffff', 4.54],
    ['#0078d4', '#ffffff', 4.53],
    ['#595959', '#ffffff', 7.0],
    ['#ffff00', '#000000', 19.56],
    ['#ffffff', '#ffffff', 1]
  ])('%s on %s is %s:1', (fg, bg, expected) => {
    expect(contrastRatio(fg, bg)).toBeCloseTo(expected, 2);
    expect(contrastRatio(bg, fg)).toBeCloseTo(expected, 2);
  });

  it('#777 on white fails AA text, #767676 passes', () => {
    expect(contrastRatio('#777', '#fff')).toBeLessThan(4.5);
    expect(contrastRatio('#767676', '#fff')).toBeGreaterThanOrEqual(4.5);
  });

  it('refuses unsupported colour values', () => {
    expect(() => contrastRatio('url(x)', '#fff')).toThrow();
  });
});

describe('ensureContrast', () => {
  it('returns a passing colour unchanged', () => {
    expect(ensureContrast('#323130', '#ffffff', 4.5)).toEqual({
      colour: '#323130',
      ratio: contrastRatio('#323130', '#fff'),
      adjusted: false,
      original: '#323130'
    });
  });

  it('darkens a light foreground on a light background, keeping the hue direction', () => {
    const r = ensureContrast('#fff59d', '#ffffff', 4.5);
    expect(r.adjusted).toBe(true);
    expect(contrastRatio(r.colour, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(relativeLuminance(r.colour)).toBeLessThan(relativeLuminance('#fff59d'));
  });

  it('lightens a dark foreground on a dark background', () => {
    const r = ensureContrast('#333333', '#1e1e1e', 4.5);
    expect(r.adjusted).toBe(true);
    expect(contrastRatio(r.colour, '#1e1e1e')).toBeGreaterThanOrEqual(4.5);
    expect(relativeLuminance(r.colour)).toBeGreaterThan(relativeLuminance('#333333'));
  });

  it('turns around when the first direction cannot reach the minimum', () => {
    // White text on light yellow: cannot get lighter, must darken.
    const r = ensureContrast('#ffffff', '#fff59d', 4.5);
    expect(contrastRatio(r.colour, '#fff59d')).toBeGreaterThanOrEqual(4.5);
    // Black on mid grey #777 cannot reach 7 darker (4.69 max) and white gives 4.48: best effort is black.
    const worst = ensureContrast('#000000', '#777777', 7);
    expect(worst.colour).toBe('#000000');
  });

  it.each(['#777777', '#808080', '#959595', '#5a5a5a', '#ff0000', '#00ff00', '#0000ff'])(
    'always reaches 4.5 and 3 on %s',
    (bg) => {
      ['#777777', '#808080', '#ffffff', '#000000', '#ff00ff'].forEach((fg) => {
        expect(contrastRatio(ensureContrast(fg, bg, 4.5).colour, bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(ensureContrast(fg, bg, 3).colour, bg)).toBeGreaterThanOrEqual(3);
      });
    }
  );
});

describe('sanitiseFontFamily', () => {
  it('keeps names, quotes them and keeps generic families bare', () => {
    expect(sanitiseFontFamily("'Segoe UI', Arial, sans-serif")).toBe('"Segoe UI", "Arial", sans-serif');
    expect(sanitiseFontFamily('-apple-system, BlinkMacSystemFont')).toBe('-apple-system, BlinkMacSystemFont');
  });

  it('removes descriptive parentheses but drops function calls', () => {
    expect(sanitiseFontFamily("'Segoe UI Web (West European)', serif")).toBe(
      '"Segoe UI Web West European", serif'
    );
    expect(sanitiseFontFamily('url(javascript:alert(1)), Arial')).toBe('"Arial"');
    expect(sanitiseFontFamily('var(--fontFamilyBase), Arial')).toBe('"Arial"');
    expect(sanitiseFontFamily('expression(alert(1))')).toBe('');
  });

  it.each([
    'Arial;}</style><script>alert(1)</script>',
    'Arial; background: url(x)',
    '"Arial\\"; }',
    'Arial{color:red}',
    '<img src=x onerror=alert(1)>',
    '"><script>alert(1)</script>',
    'Arial\u0000‮'
  ])('neutralises hostile value %s', (input) => {
    const out = sanitiseFontFamily(input);
    expect(out).toMatch(/^[A-Za-z0-9À-ɏ ,"-]*$/);
    expect(out).not.toMatch(/[;{}<>()\\/:']/);
  });

  it('drops keywords, CSS variable names and empty entries', () => {
    expect(sanitiseFontFamily('inherit, --x, , ""')).toBe('');
    expect(sanitiseFontFamily(42)).toBe('');
  });

  it('caps the number of families', () => {
    const many = Array.from({ length: 20 }, (_, i) => 'Font' + i).join(',');
    expect(sanitiseFontFamily(many).split(', ').length).toBe(8);
  });
});

describe('readThemeTokens', () => {
  it('reads a complete Fluent default theme as site-theme with no fallbacks', () => {
    const t = readThemeTokens(FLUENT_DEFAULT_LIGHT, NOW);
    expect(t.source).toBe('site-theme');
    expect(t.capturedAt).toBe(NOW);
    expect(t.siteUrl).toBe('https://contoso.sharepoint.com/sites/intranet');
    expect(t.palette).toEqual(FLUENT_LIGHT_PALETTE);
    expect(t.unavailable).toEqual([]);
    expect(t.semantic).toEqual({
      bodyBackground: '#ffffff',
      bodyText: '#323130',
      bodySubtext: '#605e5c',
      bodyDivider: '#edebe9',
      link: '#0078d4',
      linkHovered: '#004578',
      primaryButtonBackground: '#0078d4',
      primaryButtonText: '#ffffff',
      cardBackground: '#ffffff',
      focusBorder: '#605e5c',
      errorText: '#a4262c'
    });
    expect(t.fonts.body.indexOf('"Segoe UI Web West European"')).toBe(0);
    expect(t.fonts.body).toContain('sans-serif');
    expect(t.fonts.heading).toBe(t.fonts.body);
    expect(t.fonts.sizes).toEqual({
      small: '12px',
      medium: '14px',
      large: '18px',
      xLarge: '20px',
      xxLarge: '28px',
      superLarge: '42px'
    });
  });

  it('falls back completely with one plain-language note when no theme is available', () => {
    const t = readThemeTokens({}, NOW);
    expect(t.source).toBe('fallback');
    expect(t.palette).toEqual(FLUENT_LIGHT_PALETTE);
    expect(t.fonts.body).toBe(SYSTEM_FONT_STACK);
    expect(t.unavailable.map((u) => u.ruleId)).toEqual(['THEME-PALETTE-UNAVAILABLE', 'THEME-FONT-FALLBACK']);
    expect(t.unavailable[0].text).toMatch(/Fluent UI default palette/);
  });

  it('records each missing or invalid slot and reports partial', () => {
    const t = readThemeTokens(
      {
        palette: { themePrimary: '#03787c', white: 'url(javascript:alert(1))' },
        fonts: { body: 'Segoe UI' }
      },
      NOW
    );
    expect(t.source).toBe('partial');
    expect(t.palette.themePrimary).toBe('#03787c');
    expect(t.palette.white).toBe('#ffffff');
    const invalid = t.unavailable.filter((u) => u.ruleId === 'THEME-COLOUR-INVALID');
    expect(invalid).toHaveLength(1);
    expect(invalid[0].text).toContain('white');
    expect(invalid[0].text).not.toContain('javascript');
    expect(t.unavailable.filter((u) => u.ruleId === 'THEME-COLOUR-FALLBACK')).toHaveLength(
      PALETTE_SLOTS.length - 2
    );
  });

  it('rejects hostile semantic values and derives them from the palette instead', () => {
    const t = readThemeTokens(
      {
        ...TEAL,
        semanticColors: { bodyText: 'red;}</style><script>alert(1)</script>', link: 'expression(alert(1))' }
      },
      NOW
    );
    expect(t.semantic.bodyText).toBe('#333333');
    expect(t.semantic.link).toBe('#03787c');
    expect(t.source).toBe('partial');
    expect(JSON.stringify(t)).not.toMatch(/script|expression/);
  });

  it('uses themeDarkAlt for links when themePrimary is below 4.5:1', () => {
    const t = readThemeTokens({ palette: { themePrimary: '#71afe5', themeDarkAlt: '#005a9e' } }, NOW);
    expect(t.semantic.link).toBe('#005a9e');
  });

  it('honours inverted themes and uses the dark fallback ramp', () => {
    const t = readThemeTokens({ isInverted: true }, NOW);
    expect(t.isInverted).toBe(true);
    expect(t.palette).toEqual(FLUENT_DARK_PALETTE);
    expect(t.semantic.bodyBackground).toBe('#1f1f1f');
    expect(t.semantic.errorText).toBe('#f1707b');
    expect(contrastRatio(t.semantic.bodyText, t.semantic.bodyBackground)).toBeGreaterThanOrEqual(
      CONTRAST_TEXT
    );
    const d = readThemeTokens(DARK_INVERTED, NOW);
    expect(d.semantic.bodyBackground).toBe('#1e1e1e');
    expect(d.source).toBe('site-theme');
  });

  it('prefers Brand Center fonts (100 for body, 1000 then 1500 for headings) and notes font files', () => {
    const t = readThemeTokens(BAD_BRAND, NOW);
    expect(t.fonts.body.indexOf('"Contoso Sans"')).toBe(0);
    expect(t.fonts.heading.indexOf('"Contoso Display"')).toBe(0);
    expect(t.fonts.heading).toContain('"Segoe UI"');
    expect(t.fonts.heading.split(', ').pop()).toBe('sans-serif');
    expect(t.unavailable.map((u) => u.ruleId)).toContain('THEME-FONT-FILES');
    const title = readThemeTokens({ brandFontVariables: { fontFamilyCustomFont1500: 'Title Face' } }, NOW);
    expect(title.fonts.heading.indexOf('"Title Face"')).toBe(0);
    expect(title.fonts.body).toBe(SYSTEM_FONT_STACK);
  });

  it('sanitises hostile font names from every source', () => {
    const t = readThemeTokens(
      {
        fonts: {
          body: 'x;}</style><script>alert(1)</script>',
          heading: 'url(javascript:alert(1))',
          monospace: '"><img src=x>'
        },
        brandFontVariables: { '--fontFamilyCustomFont100': 'Brand}; body{background:url(//evil.example)}' }
      },
      NOW
    );
    [t.fonts.body, t.fonts.heading, t.fonts.monospace].forEach((f) =>
      expect(f).toMatch(/^[A-Za-z0-9 ,"-]*$/)
    );
  });

  it('tolerates junk input', () => {
    expect(readThemeTokens(null as unknown as object, NOW).source).toBe('fallback');
    expect(
      readThemeTokens({ palette: 'x' as unknown as object, siteUrl: 'javascript:alert(1)' }, NOW).siteUrl
    ).toBeUndefined();
  });

  it('high contrast theme is read as given', () => {
    const t = readThemeTokens(HIGH_CONTRAST, NOW);
    expect(t.semantic.bodyBackground).toBe('#000000');
    expect(t.semantic.link).toBe('#ffff00');
    expect(t.source).toBe('partial');
  });
});
