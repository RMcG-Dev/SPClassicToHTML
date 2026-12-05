import {
  MAX_MARKUP_CHARS,
  countHeadings,
  decodeEntities,
  firstHeadingText,
  linkTargets,
  splitAfterFirstBlock,
  tokenise,
  visibleText
} from '../../src/engine/write/reconcile/markup';

describe('bounded markup scanner', () => {
  it('extracts visible text, headings and link targets', () => {
    const t = tokenise('<h2 class=x>Title &amp; more</h2><p>One<br>two&nbsp;three <a href="/a b.aspx?x=1&amp;y=2">link</a></p><img src=\'/i.png\' alt=x><H3>B</H3>');
    expect(visibleText(t)).toBe('Title & more One two three link B');
    expect(countHeadings(t)).toBe(2);
    expect(linkTargets(t)).toEqual(['/a b.aspx?x=1&y=2', '/i.png']);
    expect(firstHeadingText(t)).toBe('Title & more');
  });

  it('ignores comments, declarations and raw-text elements', () => {
    const t = tokenise('<!DOCTYPE html><!-- <a href="/hidden.aspx"> --><script>var a="<a href=/s.aspx>";</script><style>p{}</style><p>ok</p>');
    expect(visibleText(t)).toBe('ok');
    expect(linkTargets(t)).toEqual([]);
  });

  it('copes with malformed and hostile input without throwing', () => {
    ['<', '<a', '<a href="unterminated', '<<>>', 'a < b > c', '<!--', '</', '<a href=>x</a>', '<p\u0000 x>'].forEach((s) => {
      expect(() => visibleText(tokenise(s))).not.toThrow();
    });
    expect(visibleText(tokenise('a < b'))).toBe('a < b');
    expect(decodeEntities('&#x110000; &#65; &bogus; &lt;')).toBe('&#x110000; A &bogus; <');
  });

  it('caps the input and stays linear on large inputs', () => {
    const big = '<p>' + 'x'.repeat(MAX_MARKUP_CHARS * 2);
    expect(visibleText(tokenise(big)).length).toBeLessThanOrEqual(MAX_MARKUP_CHARS);
    const start = Date.now();
    tokenise('<a href="'.repeat(100000));
    tokenise('<'.repeat(500000));
    tokenise('<script>'.repeat(100000));
    tokenise('<a '.repeat(200000));
    expect(Date.now() - start).toBeLessThan(5000);
  });

  it('splits after the first closed block', () => {
    const { first, rest } = splitAfterFirstBlock(tokenise('<p>note</p><p>body</p>'));
    expect(visibleText(first)).toBe('note');
    expect(visibleText(rest)).toBe('body');
    expect(splitAfterFirstBlock(tokenise('plain')).rest).toEqual([]);
  });
});
