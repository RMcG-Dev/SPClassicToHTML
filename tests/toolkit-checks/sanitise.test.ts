/* eslint-disable no-script-url -- hostile javascript: URLs are deliberate test inputs */
import {
  AUDIT_CSP,
  AUDIT_IMAGE_PLACEHOLDER,
  AUDIT_NONCE_PLACEHOLDER,
  findAuditHazards,
  isScriptUrl,
  sanitiseForAudit
} from '../../src/engine/toolkit/checks';
import { fixture, page, parser } from './support';

const URL_ATTRS = ['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'background', 'data', 'to', 'values'];

/** Independent scan of a re-parsed document for anything that could run or load. */
function dangers(html: string): string[] {
  const d = parser.parse(html);
  const out: string[] = [];
  const scan = (root: ParentNode): void => {
    Array.from(root.querySelectorAll('*')).forEach((el) => {
      const tag = el.localName.toLowerCase();
      if (/^(script|noscript|iframe|frame|frameset|object|embed|applet|base|link|portal|set|animate)$/.test(tag)) out.push(tag);
      if (tag === 'meta' && el.hasAttribute('http-equiv') && el !== d.head.firstElementChild) out.push('meta ' + el.getAttribute('http-equiv'));
      Array.from(el.attributes).forEach((a) => {
        const n = a.name.toLowerCase();
        if (n.indexOf('on') === 0) out.push('handler ' + n);
        if (n === 'srcset' || n === 'srcdoc' || n === 'nonce' || n === 'action' || n === 'formaction') out.push('attr ' + n);
        if (URL_ATTRS.indexOf(n) >= 0) {
          // eslint-disable-next-line no-control-regex
          const v = a.value.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
          if (/^(javascript|vbscript):|^data:text\/html/.test(v)) out.push('script url ' + n);
          if ((n === 'src' || n === 'poster' || n === 'background' || n === 'data') && !/^data:image\//.test(v)) out.push('loads ' + n + '=' + v);
          if (n === 'href' && tag !== 'a' && tag !== 'area' && v.charAt(0) !== '#' && !/^data:image\//.test(v)) out.push('href on ' + tag);
          if (n === 'href' && (tag === 'a' || tag === 'area') && v !== '#' && v.charAt(0) !== '#') out.push('navigable link ' + v);
        }
        if (n === 'style' && /url\(\s*(?!['"]?data:image)|@import|expression\(/i.test(a.value)) out.push('style attr ' + a.value);
      });
      if (tag === 'style' && /@import|url\(\s*(?!['"]?data:(image|font))|expression\(|<\/style/i.test(el.textContent || '')) out.push('style text');
      if (tag === 'template') scan((el as HTMLTemplateElement).content);
    });
  };
  scan(d);
  return out;
}

describe('sanitiseForAudit: hostile corpus', () => {
  const html = fixture('hostile-sanitiser.html');
  const r = sanitiseForAudit(html, parser);

  it('leaves nothing that can run or load when the output is parsed again', () => {
    expect(dangers(r.html)).toEqual([]);
    expect(findAuditHazards(r.html, parser)).toEqual([]);
  });

  it('puts the CSP meta first in head, with the nonce placeholder exactly once', () => {
    const d = parser.parse(r.html);
    const first = d.head.firstElementChild as Element;
    expect(first.localName).toBe('meta');
    expect(first.getAttribute('http-equiv')).toBe('Content-Security-Policy');
    expect(first.getAttribute('content')).toBe(AUDIT_CSP);
    expect(AUDIT_CSP).toContain("default-src 'none'");
    expect(AUDIT_CSP).toContain("script-src 'nonce-" + AUDIT_NONCE_PLACEHOLDER + "'");
    expect(AUDIT_CSP).toContain('img-src data:');
    expect(AUDIT_CSP).not.toMatch(/unsafe-eval|https?:|\*/);
    expect(r.html.split(AUDIT_NONCE_PLACEHOLDER).length).toBe(2);
    expect(r.html.indexOf('<!DOCTYPE html>')).toBe(0);
  });

  it('keeps images with their alt text but replaces external sources', () => {
    const d = parser.parse(r.html);
    const img = Array.from(d.querySelectorAll('img')).filter((i) => i.getAttribute('alt') === 'Product photo')[0];
    expect(img.getAttribute('src')).toBe(AUDIT_IMAGE_PLACEHOLDER);
    const btn = d.querySelector('input[type="image"]') as Element;
    expect(btn.getAttribute('alt')).toBe('Search');
    expect(btn.getAttribute('src')).toBe(AUDIT_IMAGE_PLACEHOLDER);
  });

  it('keeps link text and fragment links, neutralises every other link', () => {
    const d = parser.parse(r.html);
    const links = Array.from(d.querySelectorAll('a[href]'));
    expect(links.map((a) => a.textContent)).toEqual(
      expect.arrayContaining(['plain', 'case', 'entity encoded', 'external link', 'fragment'])
    );
    links.forEach((a) => expect(a.getAttribute('href') === '#' || a.getAttribute('href') === '#top').toBe(true));
  });

  it('keeps safe CSS and data: images, neutralises @import, url(), expression and escapes', () => {
    expect(r.html).toContain('url("data:image/png;base64,iVBORw0KGgo=")');
    expect(r.html).not.toMatch(/evil\.example\/(i|j|bg|esc|is)\./);
    expect(r.html).not.toMatch(/expression\s*\(/i);
    expect(r.html).not.toMatch(/-moz-binding|behavior\s*:/i);
    // An escaped "</style>" inside a CSS string cannot close the element.
    expect(r.html).toContain('.close { content: "\\3c /style>\\3c script>');
    const d = parser.parse(r.html);
    expect(r.html.toLowerCase().split('</style>').length - 1).toBe(d.querySelectorAll('style').length);
  });

  it('removes the placeholder text the page itself contains', () => {
    expect(r.html).toContain('Placeholder in text: [removed]');
  });

  it('reports what it removed, in plain language with counts', () => {
    const ids = r.removed.map((x) => x.ruleId);
    [
      'AUDIT-REMOVED-SCRIPT',
      'AUDIT-REMOVED-FRAME',
      'AUDIT-REMOVED-OBJECT',
      'AUDIT-REMOVED-BASE',
      'AUDIT-REMOVED-META-REFRESH',
      'AUDIT-REMOVED-META-CSP',
      'AUDIT-REMOVED-LINK',
      'AUDIT-REMOVED-HANDLER',
      'AUDIT-REMOVED-SCRIPT-URL',
      'AUDIT-REMOVED-SRCSET',
      'AUDIT-REMOVED-FORM-ACTION',
      'AUDIT-REMOVED-IMAGE',
      'AUDIT-REMOVED-CSS-IMPORT',
      'AUDIT-REMOVED-CSS-URL',
      'AUDIT-REMOVED-CSS-EXPRESSION',
      'AUDIT-REMOVED-PLACEHOLDER'
    ].forEach((id) => expect(ids).toContain(id));
    r.removed.forEach((x) => expect(x.text).toMatch(/\d/));
    expect(r.removed.filter((x) => x.ruleId === 'AUDIT-REMOVED-SCRIPT')[0].text).toMatch(/^Removed 8 script/);
  });

  it('is stable: sanitising the output again removes nothing new', () => {
    const again = sanitiseForAudit(r.html, parser);
    expect(dangers(again.html)).toEqual([]);
    // Only our own CSP meta is found and replaced.
    expect(again.removed.map((x) => x.ruleId)).toEqual(['AUDIT-REMOVED-META-CSP']);
  });
});

describe('sanitiseForAudit: individual vectors', () => {
  const vectors: Array<[string, string]> = [
    ['script', '<script>alert(1)</script>'],
    ['script with type', '<script type="text/x-template">x</script>'],
    ['onerror', '<img src=x onerror=alert(1) alt="a">'],
    ['upper-case handler', '<div ONCLICK="alert(1)">x</div>'],
    ['svg onload', '<svg onload=alert(1)></svg>'],
    ['svg script', '<svg><script>alert(1)</script></svg>'],
    ['javascript href', '<a href="javascript:alert(1)">x</a>'],
    ['entity javascript', '<a href="&#x6A;avascript:alert(1)">x</a>'],
    ['tab-split javascript', '<a href="jav\tascript:alert(1)">x</a>'],
    ['null-split javascript', '<a href="jav&#0;ascript:alert(1)">x</a>'],
    ['meta refresh', '<meta http-equiv="refresh" content="0;url=javascript:alert(1)">'],
    ['base', '<base href="https://evil.example/">'],
    ['iframe srcdoc', '<iframe srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"></iframe>'],
    ['object', '<object data="javascript:alert(1)"></object>'],
    ['embed', '<embed src="https://evil.example/x">'],
    ['css url', '<div style="background:url(https://evil.example/x.png)">x</div>'],
    ['css import', '<style>@import "https://evil.example/x.css";</style>'],
    ['css expression', '<div style="width:expression(alert(1))">x</div>'],
    ['srcset', '<img alt="a" srcset="https://evil.example/a.png 2x">'],
    ['form action', '<form action="https://evil.example/"><input name="a"></form>'],
    ['formaction', '<form><button formaction="javascript:alert(1)">b</button></form>'],
    ['svg use', '<svg><use href="https://evil.example/s.svg#a"/></svg>'],
    ['svg xlink use', '<svg><use xlink:href="https://evil.example/s.svg#a"/></svg>'],
    ['svg animate', '<svg><a><animate attributeName="href" values="javascript:alert(1)"/><text>x</text></a></svg>'],
    ['noscript mutation', '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>'],
    ['math style mutation', '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)></style></mglyph></table></mtext></math>'],
    ['svg style mutation', '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">'],
    ['template', '<template><img src=x onerror=alert(1)></template>'],
    ['video poster', '<video poster="https://evil.example/p.png"></video>'],
    ['input image', '<input type="image" src="https://evil.example/b.png" alt="Go">'],
    ['link stylesheet', '<link rel="stylesheet" href="https://evil.example/s.css">'],
    ['data html link', '<a href="data:text/html,<script>alert(1)</script>">x</a>'],
    ['vbscript', '<a href="vbscript:msgbox(1)">x</a>']
  ];
  it.each(vectors)('%s', (_name, markup) => {
    const r = sanitiseForAudit(page(markup), parser);
    expect(dangers(r.html)).toEqual([]);
    expect(findAuditHazards(r.html, parser)).toEqual([]);
    expect(r.html.split(AUDIT_NONCE_PLACEHOLDER).length).toBe(2);
  });

  it('creates a head when the input has none and handles empty input', () => {
    [ '', 'just text', '<p>no head</p>' ].forEach((h) => {
      const r = sanitiseForAudit(h, parser);
      const d = parser.parse(r.html);
      expect((d.head.firstElementChild as Element).getAttribute('content')).toBe(AUDIT_CSP);
    });
  });

  it('keeps ordinary content untouched apart from the CSP', () => {
    const r = sanitiseForAudit(page('<h1>Hello</h1><p style="color:#333">Text <a href="#x">jump</a></p>', '<title>T</title>'), parser);
    expect(r.removed).toEqual([]);
    expect(r.html).toContain('<h1>Hello</h1>');
    expect(r.html).toContain('style="color:#333"');
  });
});

describe('isScriptUrl and findAuditHazards', () => {
  it('recognises script URLs with case and whitespace tricks', () => {
    ['javascript:x', ' JAVASCRIPT:x', 'java\nscript:x', 'vbscript:x', 'data:text/html,x', 'DATA:TEXT/HTML;base64,x', 'data:image/svg+xml,<svg>'].forEach((u) =>
      expect(isScriptUrl(u)).toBe(true)
    );
    ['https://x', '#a', '/a', 'data:image/png;base64,x', 'mailto:a@b'].forEach((u) => expect(isScriptUrl(u)).toBe(false));
  });

  it('flags a document that was not sanitised', () => {
    const problems = findAuditHazards(page('<script>x</script><img src="https://x/y.png" onerror="z">'), parser);
    expect(problems.length).toBeGreaterThan(2);
    expect(problems.join(' ')).toMatch(/CSP meta/);
  });
});
