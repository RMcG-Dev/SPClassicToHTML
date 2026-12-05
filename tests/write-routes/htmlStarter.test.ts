/**
 * WS-J: HTML starter files (generateHtmlStarter).
 */
import { stableHash } from '../../src/contracts';
import type { IClassicPageFinding, IHtmlStarterFile } from '../../src/contracts';
import { assertSafeFileName, findUnsafeHtml } from '../../src/engine/write/guard';
import { DEFAULT_STARTER_COLOURS, generateHtmlStarter, starterColours, starterTextPairs } from '../../src/engine/write/routes';
import { FORBIDDEN_IN_SCRIPT, GENERATED_AT, KINDS, XSS, findings, ratio, scriptTexts, themes } from './support';

const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

const ALLOWED_TAGS = ['html', 'head', 'meta', 'title', 'style', 'body', 'a', 'main', 'h1', 'h2', 'h3', 'p', 'section', 'div', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'footer', 'script'];

function assertSafeStructure(file: IHtmlStarterFile): Document {
  const doc = parse(file.html);
  expect(file.html.indexOf('<!DOCTYPE html>')).toBe(0);
  expect(doc.documentElement.getAttribute('lang')).toBe('en');
  expect(doc.querySelector('meta[charset]')!.getAttribute('charset')).toBe('utf-8');
  expect(doc.querySelector('meta[name="viewport"]')).not.toBeNull();
  expect(doc.title.length).toBeGreaterThan(0);
  expect(doc.querySelectorAll('main')).toHaveLength(1);
  expect(doc.querySelectorAll('h1')).toHaveLength(1);
  expect(doc.querySelector('main h1')).not.toBeNull();
  // Only the elements the template writes, no external resources, no event handlers.
  Array.prototype.forEach.call(doc.querySelectorAll('*'), (el: Element) => {
    expect(ALLOWED_TAGS).toContain(el.tagName.toLowerCase());
    Array.prototype.forEach.call(el.attributes, (a: Attr) => {
      expect(a.name.toLowerCase().indexOf('on')).not.toBe(0);
      expect(a.name.toLowerCase()).not.toBe('src');
    });
  });
  const scripts = doc.querySelectorAll('script');
  expect(scripts).toHaveLength(1);
  expect(scripts[0].hasAttribute('src')).toBe(false);
  expect(doc.querySelectorAll('link, iframe, img, object, embed, form, base')).toHaveLength(0);
  expect(file.html).not.toMatch(/<script[^>]*\ssrc\s*=/i);
  scriptTexts(doc).forEach((t) => FORBIDDEN_IN_SCRIPT.forEach((re) => expect(t).not.toMatch(re)));
  // Styles carry no imports or remote URLs.
  const css = doc.querySelector('style')!.textContent || '';
  expect(css).not.toMatch(/@import|url\(|expression\(|<\/?\w/i);
  expect(file.contentHash).toBe(stableHash(file.html));
  assertSafeFileName(file.fileName, ['html']);
  expect(file.fileName).toMatch(/^[a-z0-9-]+-starter\.html$/);
  return doc;
}

describe('generateHtmlStarter', () => {
  it.each(KINDS)('builds a safe, valid, deterministic starter for the %s profile', (kind) => {
    const script = findings[kind];
    const a = generateHtmlStarter({ script, generatedAt: GENERATED_AT });
    const b = generateHtmlStarter({ script, generatedAt: GENERATED_AT });
    expect(a).toEqual(b);
    const doc = assertSafeStructure(a);
    expect(a.sourceFindingId).toBe(script.id);
    expect(a.generatedAt).toBe(GENERATED_AT);
    expect(a.todos.length).toBeGreaterThan(0);
    expect(a.todos.map((t) => t.ruleId)).toEqual(expect.arrayContaining(['STARTER-TODO-CONTENT', 'STARTER-TODO-REVIEW']));
    // The Requirements section is visible and lists each signal.
    const req = doc.getElementById('requirements-heading')!.parentElement!;
    script.profile.signals.forEach((s) => expect(req.textContent).toContain(s.text));
    expect(a.html).toMatchSnapshot();
  });

  it('names files <page base>-<carrier>-starter.html', () => {
    expect(generateHtmlStarter({ script: findings.static, generatedAt: GENERATED_AT }).fileName).toBe('welcome-banner-script-editor-web-part-starter.html');
    expect(generateHtmlStarter({ script: findings['third-party-library'], generatedAt: GENERATED_AT }).fileName).toBe(
      'charts-content-editor-content-link-starter.html'
    );
  });

  it('lists-only: commented-out LiveData manifest, guarded __LD_RESULTS__ reader and PARTLY VERIFIED notes', () => {
    const f = generateHtmlStarter({ script: findings['lists-only'], generatedAt: GENERATED_AT });
    const doc = parse(f.html);
    // The manifest example is inside a comment, so it is not an active element.
    expect(doc.querySelector('script.ka-livedata-manifest')).toBeNull();
    expect(f.html).toMatch(/<!--[\s\S]*class="ka-livedata-manifest"[\s\S]*"kind": "list"[\s\S]*"spItemUrl": "list:\{webUrl\}\/\{listId\}"[\s\S]*-->/);
    const js = scriptTexts(doc)[0];
    expect(js).toContain('window.__LD_RESULTS__');
    expect(js).toMatch(/typeof all !== 'object'/);
    expect(js).toMatch(/typeof window === 'undefined'/);
    expect(js).toContain('function renderListRows');
    expect(js).toContain('textContent');
    expect(f.dataNotes.map((n) => n.ruleId)).toEqual(['STARTER-DATA-LIVEDATA', 'STARTER-DATA-MANIFEST']);
    expect(f.dataNotes[0].text).toContain('PARTLY VERIFIED');
    expect(f.dataNotes[0].text).toContain('/_html/llms.txt');
    expect(f.todos.map((t) => t.ruleId)).toContain('STARTER-TODO-LIVEDATA');
  });

  it('the lists-only skeleton renders injected rows as text and survives missing or hostile data', () => {
    const f = generateHtmlStarter({ script: findings['lists-only'], generatedAt: GENERATED_AT });
    const run = (results: unknown): Document => {
      const page = parse(f.html);
      Array.prototype.forEach.call(page.querySelectorAll('script'), (s: Element) => s.parentNode!.removeChild(s));
      document.replaceChild(document.importNode(page.documentElement, true), document.documentElement);
      (window as unknown as { __LD_RESULTS__?: unknown }).__LD_RESULTS__ = results;
      // The skeleton is a fixed string written by this module; running it here is the point of the test.
      const js = scriptTexts(parse(f.html))[0];
      const el = document.createElement('script');
      el.textContent = js;
      document.body.appendChild(el);
      delete (window as unknown as { __LD_RESULTS__?: unknown }).__LD_RESULTS__;
      return document;
    };
    let d = run(undefined);
    expect(d.getElementById('starter-status')!.textContent).toMatch(/No list data/);
    d = run({ 'list:{webUrl}/{listId}': { format: 'rows', content: JSON.stringify({ headers: ['Title'], rows: [['<img src=x onerror=alert(1)>'], { Title: 'B' }] }) } });
    expect(d.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(d.querySelector('img')).toBeNull();
    expect(d.querySelector('tbody td')!.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(d.getElementById('starter-status')!.textContent).toBe('Showing 2 of 2 items.');
    d = run({ 'list:{webUrl}/{listId}': { format: 'rows', content: '{not json', error: undefined } });
    expect(d.getElementById('starter-status')!.textContent).toMatch(/could not be read/);
    d = run({ 'list:{webUrl}/{listId}': { error: '<b>denied</b>' } });
    expect(d.getElementById('starter-status')!.textContent).toContain('<b>denied</b>');
    expect(d.querySelector('b')).toBeNull();
  });

  it('static: no data connection and no manifest', () => {
    const f = generateHtmlStarter({ script: findings.static, generatedAt: GENERATED_AT });
    expect(f.html).not.toContain('ka-livedata-manifest');
    expect(f.html).not.toContain('__LD_RESULTS__');
    expect(f.dataNotes.map((n) => n.ruleId)).toEqual(['STARTER-DATA-NONE']);
  });

  it.each([
    ['broader-rest', 'STARTER-TODO-SP-API'],
    ['csom', 'STARTER-TODO-SP-API'],
    ['external-service', 'STARTER-TODO-EXTERNAL'],
    ['third-party-library', 'STARTER-TODO-LIBRARY'],
    ['unknown', 'STARTER-TODO-UNKNOWN']
  ] as const)('%s: explains what will not work in the sandbox and suggests RebuildSPFx', (kind, ruleId) => {
    const f = generateHtmlStarter({ script: findings[kind], generatedAt: GENERATED_AT });
    const todo = f.todos.filter((t) => t.ruleId === ruleId)[0];
    expect(todo).toBeDefined();
    expect(todo.text).toContain('RebuildSPFx');
    expect(f.html).not.toContain('ka-livedata-manifest');
  });

  it('third-party library with a content link: library, host and linked file are listed as text', () => {
    const f = generateHtmlStarter({ script: findings['third-party-library'], generatedAt: GENERATED_AT });
    const doc = parse(f.html);
    const req = doc.getElementById('requirements-heading')!.parentElement!.textContent!;
    expect(req).toContain('chart.js');
    expect(req).toContain('cdn.example.net');
    expect(req).toContain('https://contoso.sharepoint.com/sites/Routes/SiteAssets/charts.html');
    expect(f.todos.map((t) => t.ruleId)).toContain('STARTER-TODO-LINKED');
  });

  it('uses the page finding title when given', () => {
    const page = { kind: 'classic-page', id: 'classic-page:r0000001', title: 'Welcome & news', location: findings.static.location } as unknown as IClassicPageFinding;
    const f = generateHtmlStarter({ script: findings.static, page, generatedAt: GENERATED_AT });
    const doc = parse(f.html);
    expect(doc.title).toBe('Welcome & news');
    expect(doc.querySelector('h1')!.textContent).toBe('Welcome & news');
    expect(f.html).toContain('<h1>Welcome &amp; news</h1>');
  });

  describe('hostile input (A6)', () => {
    const f = generateHtmlStarter({ script: findings.hostile, generatedAt: GENERATED_AT });

    it('stays structurally safe', () => {
      assertSafeStructure(f);
      expect(parse(f.html).querySelectorAll('img, svg, b')).toHaveLength(0);
    });

    it('never writes a payload unescaped', () => {
      XSS.filter((x) => /[<>"'`&]/.test(x)).forEach((x) => expect(f.html).not.toContain(x));
      const outsideComments = f.html.replace(/<!--[\s\S]*?-->/g, '');
      expect(outsideComments.match(/<\/script>/g)).toHaveLength(1);
      expect(outsideComments.match(/<script>/g)).toHaveLength(1);
      expect(f.html.match(/<\/style>/g)).toHaveLength(1);
      // Bidi override shown as a visible marker, not applied.
      expect(f.html).not.toContain('‮');
      expect(f.html).toContain('[U+202E]evil.exe');
    });

    it('keeps payloads out of the script element and the comment', () => {
      const js = scriptTexts(parse(f.html))[0];
      expect(js).not.toMatch(/alert|evil|Hostile/);
      const comment = /<!--[\s\S]*?-->/.exec(f.html)![0];
      expect(comment).not.toMatch(/alert|evil|Hostile/);
    });

    it('shows payloads as text', () => {
      const req = parse(f.html).getElementById('requirements-heading')!.parentElement!.textContent!;
      expect(req).toContain('<img src=x onerror=alert(1)>');
      expect(req).toContain('"><script>alert(1)</script>');
    });

    it('produces a safe file name from a hostile page URL', () => {
      expect(f.fileName).toBe('script-img-src-x-onerror-alert-1-script-editor-web-part-starter.html');
      expect(findUnsafeHtml(f.fileName)).toBeUndefined();
    });
  });

  describe('colours', () => {
    it('default colours meet 4.5:1 for every text pair (WCAG relative luminance)', () => {
      starterTextPairs({ ...DEFAULT_STARTER_COLOURS }).forEach((p) => expect(ratio(p.fg, p.bg)).toBeGreaterThanOrEqual(4.5));
      const f = generateHtmlStarter({ script: findings.static, generatedAt: GENERATED_AT });
      expect(f.html).toContain('--c2h-text: #1f1f1f;');
      expect(f.todos.map((t) => t.ruleId)).toContain('STARTER-TODO-THEME');
    });

    it('uses theme tokens as CSS custom properties when they pass', () => {
      const f = generateHtmlStarter({ script: findings.static, tokens: themes.good, generatedAt: GENERATED_AT });
      expect(f.html).toContain('--c2h-background: #ffffff;');
      expect(f.html).toContain('--c2h-text: #323130;');
      expect(f.html).toContain('--c2h-link: #03787c;');
      expect(f.html).toContain("--c2h-font-body: 'Segoe UI', sans-serif;");
      expect(f.html).toContain('--c2h-size-body: 14px;');
      starterTextPairs(starterColours(themes.good).colours).forEach((p) => expect(ratio(p.fg, p.bg)).toBeGreaterThanOrEqual(4.5));
      expect(f.todos.map((t) => t.ruleId)).not.toContain('STARTER-TODO-COLOURS');
    });

    it('falls back to accessible defaults when theme colours fail contrast', () => {
      const f = generateHtmlStarter({ script: findings.static, tokens: themes.lowContrast, generatedAt: GENERATED_AT });
      expect(f.html).toContain('--c2h-subtext: #505050;');
      const todo = f.todos.filter((t) => t.ruleId === 'STARTER-TODO-COLOURS')[0];
      expect(todo.text).toContain('subtext on background');
    });

    it('rejects hostile token values (CSS injection)', () => {
      const f = generateHtmlStarter({ script: findings.static, tokens: themes.hostile, generatedAt: GENERATED_AT });
      assertSafeStructure(f);
      expect(f.html).not.toContain('alert');
      expect(f.html).not.toContain('evil.example');
      expect(f.html).toContain('--c2h-text: #1f1f1f;');
      expect(f.html).toContain('--c2h-size-body: 16px;');
      expect(f.html).toContain("--c2h-font-mono: Consolas, 'Courier New', monospace;");
    });
  });
});
