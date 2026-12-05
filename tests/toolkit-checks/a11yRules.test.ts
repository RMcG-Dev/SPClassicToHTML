import type { IHtmlCheckFinding } from '../../src/contracts';
import { A11Y_MAX_FINDINGS_PER_RULE, A11Y_RULES, isValidLangTag, runAccessibilityRules } from '../../src/engine/toolkit/checks';
import { doc, fixture, page } from './support';

const GOOD_HEAD = '<title>Good page</title>';
const run = (html: string): IHtmlCheckFinding[] => runAccessibilityRules(doc(html)).findings;
const ids = (html: string): string[] => run(html).map((f) => f.ruleId);
const only = (html: string, rule: string): IHtmlCheckFinding[] => run(html).filter((f) => f.ruleId === rule);
/** A minimal page that passes every rule, with extra body content. */
const good = (body: string, head = GOOD_HEAD): string => page('<h1>Main</h1>' + body, head);

describe('static accessibility rules', () => {
  it('the accessible fixture passes every rule', () => {
    expect(run(fixture('accessible.html'))).toEqual([]);
  });

  it('every finding carries category, source, WCAG list and plain remediation', () => {
    const f = run(page('<img src="a.png"><a href="/x"></a>', '', ''));
    expect(f.length).toBeGreaterThan(2);
    f.forEach((x) => {
      expect(x.category).toBe('accessibility');
      expect(x.source).toBe('static');
      expect(Array.isArray(x.wcag)).toBe(true);
      expect(x.remediation.length).toBeGreaterThan(10);
      if (x.location && x.location.snippet) expect(x.location.snippet.length).toBeLessThanOrEqual(200);
      if (x.location && x.location.selector) expect(x.location.selector.length).toBeLessThanOrEqual(200);
    });
    expect(A11Y_RULES.map((r) => r.id).sort()).toEqual(
      ['A11Y-BUTTON-NAME', 'A11Y-CONTRAST', 'A11Y-DUP-ID', 'A11Y-FORM-LABEL', 'A11Y-HEADINGS', 'A11Y-IMG-ALT', 'A11Y-LANG', 'A11Y-LINK-TEXT', 'A11Y-TABLE-HEADERS', 'A11Y-TITLE'].sort()
    );
  });

  describe('A11Y-LANG', () => {
    it('fails without lang, with empty lang and with an invalid tag', () => {
      expect(only(page('<h1>x</h1>', GOOD_HEAD, ''), 'A11Y-LANG')[0].message).toMatch(/does not declare/);
      expect(only(page('<h1>x</h1>', GOOD_HEAD, ' '), 'A11Y-LANG')).toHaveLength(1);
      expect(only(page('<h1>x</h1>', GOOD_HEAD, 'english language'), 'A11Y-LANG')[0].message).toMatch(/not a valid/);
      expect(only(page('<h1>x</h1>', GOOD_HEAD, 'en'), 'A11Y-LANG')).toEqual([]);
    });
    it('validates BCP 47 structure', () => {
      ['en', 'en-GB', 'de-CH-1996', 'zh-Hant-TW', 'sr-Latn', 'es-419', 'x-private', 'en-x-test'].forEach((t) => expect(isValidLangTag(t)).toBe(true));
      ['', 'e', 'english language', 'en_GB', '123', 'en-', '<script>'].forEach((t) => expect(isValidLangTag(t)).toBe(false));
    });
  });

  describe('A11Y-TITLE', () => {
    it('fails when missing or empty and passes with text', () => {
      expect(only(page('<h1>x</h1>', ''), 'A11Y-TITLE')[0].message).toMatch(/no title/);
      expect(only(page('<h1>x</h1>', '<title>  </title>'), 'A11Y-TITLE')[0].message).toMatch(/empty/);
      expect(only(page('<h1>x</h1>', '<title>Hello</title>'), 'A11Y-TITLE')).toEqual([]);
    });
  });

  describe('A11Y-HEADINGS', () => {
    it('no h1', () => expect(only(page('<h2>x</h2>', GOOD_HEAD), 'A11Y-HEADINGS')[0].message).toMatch(/no main heading/));
    it('more than one h1', () => expect(only(page('<h1>a</h1><h1>b</h1>', GOOD_HEAD), 'A11Y-HEADINGS')[0].message).toMatch(/2 main headings/));
    it('skipped levels', () => {
      const f = only(page('<h1>a</h1><h3>b</h3><h4>c</h4><h6>d</h6>', GOOD_HEAD), 'A11Y-HEADINGS');
      expect(f.map((x) => x.message)).toEqual([
        'A heading level is skipped: h1 is followed by h3.',
        'A heading level is skipped: h4 is followed by h6.'
      ]);
    });
    it('passes for an ordered outline (going back up is fine)', () => {
      expect(only(page('<h1>a</h1><h2>b</h2><h3>c</h3><h2>d</h2>', GOOD_HEAD), 'A11Y-HEADINGS')).toEqual([]);
    });
  });

  describe('A11Y-IMG-ALT', () => {
    it('fails for img without alt, input image without alt, svg role=img without name', () => {
      expect(only(good('<img src="a.png">'), 'A11Y-IMG-ALT')).toHaveLength(1);
      expect(only(good('<input type="image" src="a.png">'), 'A11Y-IMG-ALT')).toHaveLength(1);
      expect(only(good('<input type="IMAGE" src="a.png" alt="">'), 'A11Y-IMG-ALT')).toHaveLength(1);
      expect(only(good('<svg role="img"><rect/></svg>'), 'A11Y-IMG-ALT')).toHaveLength(1);
    });
    it('passes for alt text, decorative alt, aria-label, presentation, hidden and titled svg', () => {
      const body =
        '<img src="a.png" alt="A chart"><img src="b.png" alt=""><img src="c.png" aria-label="C">' +
        '<img src="d.png" role="presentation"><div aria-hidden="true"><img src="e.png"></div>' +
        '<input type="image" src="f.png" alt="Search"><svg role="img"><title>Logo</title></svg><svg role="img" aria-label="Chart"></svg>' +
        '<span id="lbl">Label</span><svg role="img" aria-labelledby="lbl"></svg><svg><rect/></svg>';
      expect(only(good(body), 'A11Y-IMG-ALT')).toEqual([]);
    });
  });

  describe('A11Y-FORM-LABEL', () => {
    it('fails for unlabelled input, select and textarea; notes placeholder', () => {
      const f = only(good('<input type="text" placeholder="Name"><select></select><textarea></textarea><input>'), 'A11Y-FORM-LABEL');
      expect(f).toHaveLength(4);
      expect(f[0].message).toMatch(/Placeholder text alone/);
      expect(f[0].severity).toBe('high');
    });
    it('passes for label for, wrapping label, aria-label, aria-labelledby, title; ignores hidden/submit/button', () => {
      const body =
        '<label for="a">Name</label><input id="a"><label>Email <input type="email"></label><input aria-label="Phone">' +
        '<span id="l">City</span><input aria-labelledby="l"><input title="Zip"><input type="hidden"><input type="submit">' +
        '<input type="button" value="Go"><input type="reset"><select aria-label="Country"></select><textarea title="Notes"></textarea>';
      expect(only(good(body), 'A11Y-FORM-LABEL')).toEqual([]);
    });
    it('fails when the label for points nowhere or is empty', () => {
      expect(only(good('<label for="zz">Name</label><input id="a">'), 'A11Y-FORM-LABEL')).toHaveLength(1);
      expect(only(good('<label for="a"> </label><input id="a">'), 'A11Y-FORM-LABEL')).toHaveLength(1);
    });
  });

  describe('A11Y-LINK-TEXT', () => {
    it('fails for empty links (high) and generic text (low), case-insensitive', () => {
      const f = only(good('<a href="/a"></a><a href="/b"><img src="x.png"></a><a href="/c">Click Here</a><a href="/d">here</a><a href="/e">MORE...</a><a href="/f">Read more »</a>'), 'A11Y-LINK-TEXT');
      expect(f.map((x) => x.severity)).toEqual(['high', 'high', 'low', 'low', 'low', 'low']);
    });
    it('passes for descriptive text, image alt in link, and aria-label overriding generic text', () => {
      expect(only(good('<a href="/a">Travel policy</a><a href="/b"><img src="x.png" alt="Home"></a><a href="/c" aria-label="Read more about travel">Read more</a><a name="anchor"></a>'), 'A11Y-LINK-TEXT')).toEqual([]);
    });
  });

  describe('A11Y-CONTRAST', () => {
    it('fails for a low-contrast inline pair, with the ratio in the message', () => {
      const f = only(good('<p style="color:#777777;background-color:#ffffff">Grey text</p>'), 'A11Y-CONTRAST');
      expect(f).toHaveLength(1);
      expect(f[0].message).toMatch(/#777777 on background #ffffff has a contrast ratio of 4\.4\d:1; at least 4\.5:1/);
      expect(f[0].wcag).toEqual(['1.4.3']);
      expect(f[0].severity).toBe('high');
    });
    it('uses the nearest ancestor background and assumes white when none is declared', () => {
      expect(only(good('<div style="background:#000"><p><span style="color:#333">dark on black</span></p></div>'), 'A11Y-CONTRAST')).toHaveLength(1);
      expect(only(good('<p style="color:#aaaaaa">light grey</p>'), 'A11Y-CONTRAST')[0].message).toMatch(/default white background/);
    });
    it('applies the large-text threshold (24px, or 18.66px bold)', () => {
      // #8a8a8a on white is about 3.4:1: passes for large text only.
      const grey = '#8a8a8a';
      expect(only(good('<p style="color:' + grey + ';font-size:24px">big</p>'), 'A11Y-CONTRAST')).toEqual([]);
      expect(only(good('<p style="color:' + grey + ';font-size:19px;font-weight:bold">bold</p>'), 'A11Y-CONTRAST')).toEqual([]);
      expect(only(good('<p style="color:' + grey + ';font-size:19px">not bold</p>'), 'A11Y-CONTRAST')).toHaveLength(1);
      expect(only(good('<h2 style="color:' + grey + '">heading default size</h2>'), 'A11Y-CONTRAST')).toEqual([]);
      expect(only(good('<p style="color:#bbbbbb;font-size:30px">too light even when large</p>'), 'A11Y-CONTRAST')[0].message).toMatch(/at least 3:1 is needed for large text/);
    });
    it('reads simple <style> rules and CSS custom properties', () => {
      const head = GOOD_HEAD + '<style>:root{--t:#999999}body{background:#ffffff}p.note{color:var(--t)}a{color:#0078d4}</style>';
      const f = only(good('<p class="note">x</p><p>fine</p><a href="/x">link</a>', head), 'A11Y-CONTRAST');
      expect(f).toHaveLength(1);
      expect(f[0].message).toMatch(/#999999/);
    });
    it('groups repeated pairs into one finding with a count', () => {
      const f = only(good('<p style="color:#aaa">a</p><p style="color:#aaa">b</p><p style="color:#aaa">c</p>'), 'A11Y-CONTRAST');
      expect(f).toHaveLength(1);
      expect(f[0].message).toMatch(/\(3 elements\)/);
    });
    it('skips background images, @media rules and undeclared colours, and says so', () => {
      const head = GOOD_HEAD + '<style>@media (prefers-color-scheme: dark){p{color:#111;background:#000}}</style>';
      const r = runAccessibilityRules(doc(good('<div style="background:url(x.png)"><p style="color:#eee">on image</p></div><p>plain</p>', head)));
      expect(r.findings.filter((f) => f.ruleId === 'A11Y-CONTRAST')).toEqual([]);
      expect(r.limitations.map((l) => l.ruleId)).toEqual(
        expect.arrayContaining(['CHECK-LIMIT-CONTRAST-DECLARED', 'CHECK-LIMIT-CONTRAST-IMAGE', 'CHECK-LIMIT-CSS-RULES'])
      );
    });
    it('passes for good pairs', () => {
      expect(only(good('<p style="color:#323130;background:#ffffff">ok</p><p style="color:#fff;background:#0078d4">ok</p>'), 'A11Y-CONTRAST')).toEqual([]);
    });
  });

  describe('A11Y-TABLE-HEADERS', () => {
    it('fails for a data table without th', () => {
      expect(only(good('<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>'), 'A11Y-TABLE-HEADERS')).toHaveLength(1);
    });
    it('passes for th, scope, role=presentation and tiny tables', () => {
      const body =
        '<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table>' +
        '<table><tr><td scope="col">a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>' +
        '<table role="presentation"><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>' +
        '<table><tr><td>only</td><td>one row</td></tr></table>';
      expect(only(good(body), 'A11Y-TABLE-HEADERS')).toEqual([]);
    });
  });

  describe('A11Y-DUP-ID', () => {
    it('low when unreferenced, medium when a label or ARIA attribute references it', () => {
      expect(only(good('<p id="a">1</p><p id="a">2</p>'), 'A11Y-DUP-ID')[0].severity).toBe('low');
      const f = only(good('<label for="n">Name</label><input id="n"><input id="n" aria-label="x">'), 'A11Y-DUP-ID');
      expect(f[0].severity).toBe('medium');
      expect(f[0].wcag).toEqual(['1.3.1', '4.1.2']);
    });
    it('passes with unique ids', () => expect(only(good('<p id="a">1</p><p id="b">2</p>'), 'A11Y-DUP-ID')).toEqual([]));
  });

  describe('A11Y-BUTTON-NAME', () => {
    it('fails for empty buttons, icon-only buttons and role=button without a name', () => {
      expect(only(good('<button></button><button><svg></svg></button><div role="button"></div><input type="button">'), 'A11Y-BUTTON-NAME')).toHaveLength(4);
    });
    it('passes for text, aria-label, img alt, svg title and value', () => {
      expect(only(good('<button>Save</button><button aria-label="Close"><svg></svg></button><button><img src="x" alt="Print"></button><button><svg><title>Menu</title></svg></button><input type="button" value="Go">'), 'A11Y-BUTTON-NAME')).toEqual([]);
    });
  });

  it('caps findings per rule and records a limitation', () => {
    const imgs = Array.from({ length: A11Y_MAX_FINDINGS_PER_RULE + 5 }, () => '<img src="a.png">').join('');
    const r = runAccessibilityRules(doc(good(imgs)));
    expect(r.findings.filter((f) => f.ruleId === 'A11Y-IMG-ALT')).toHaveLength(A11Y_MAX_FINDINGS_PER_RULE);
    expect(r.limitations.some((l) => l.ruleId === 'CHECK-LIMIT-CAPPED' && /A11Y-IMG-ALT found 30/.test(l.text))).toBe(true);
  });

  it('never executes or loads anything from hostile markup (ids only for sanity)', () => {
    expect(ids(fixture('hostile-sanitiser.html'))).toEqual(expect.arrayContaining(['A11Y-LANG', 'A11Y-HEADINGS']));
  });
});
