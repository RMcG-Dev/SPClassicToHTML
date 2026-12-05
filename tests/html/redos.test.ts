import { extractCssReferences, MAX_CSS_CHARS } from '../../src/engine/scan/html/css';

describe('CSS extraction stays linear on hostile input (review H1)', () => {
  it.each([
    ['url( repeated', 'url( '.repeat(40000)],
    ['@import repeated', '@import '.repeat(30000)],
    ['url(" unterminated', 'url("'.repeat(40000)],
    ['import+url pairs', '@import url(a);'.repeat(20000) + 'x{b:url(c)}'.repeat(20000)],
    ['comment opens', '/*'.repeat(50000)]
  ])('%s completes quickly', (_name, css) => {
    const t = Date.now();
    extractCssReferences(css);
    expect(Date.now() - t).toBeLessThan(1500);
  });

  it('analyses at most MAX_CSS_CHARS', () => {
    const css = 'a{}'.repeat(MAX_CSS_CHARS) + 'b{background:url(https://late.example/x.png)}';
    expect(extractCssReferences(css)).toEqual([]);
  });

  it('still extracts quoted and unquoted references', () => {
    const refs = extractCssReferences(
      '@import url(\'https://f.example/a.css\'); @import "https://f.example/b.css"; .x{background:url( "https://i.example/c.png" )}'
    );
    expect(refs.map((r) => r.ref)).toEqual([
      'https://f.example/a.css',
      'https://f.example/b.css',
      'https://i.example/c.png'
    ]);
  });
});
