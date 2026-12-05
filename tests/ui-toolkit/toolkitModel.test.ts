import * as fs from 'fs';
import * as path from 'path';
import {
  absoluteFileUrl,
  formatBytes,
  isAllowedLink,
  isHttpsUrl,
  readFileText,
  safeColour,
  toTemplateParameters,
  utf8Bytes,
  validateForm,
  EMPTY_FORM
} from '../../src/ui/toolkit/toolkitModel';
import { TEMPLATES, XSS } from './support';

const ROOT = path.resolve(__dirname, '../..');

describe('toolkitModel', () => {
  test('safeColour accepts only #rrggbb', () => {
    expect(safeColour('#0078d4')).toBe('#0078d4');
    ['red', '#fff', 'url(javascript:alert(1))', '#0078d4;x:y', undefined].forEach((v) => expect(safeColour(v)).toBeUndefined());
  });

  test('isHttpsUrl and isAllowedLink reject script, data and protocol-relative links', () => {
    expect(isHttpsUrl('https://contoso.sharepoint.com/sites/a')).toBe(true);
    expect(isHttpsUrl('http://contoso.sharepoint.com')).toBe(false);
    expect(isAllowedLink('/sites/a/SiteAssets/logo.png')).toBe(true);
    expect(isAllowedLink('')).toBe(true);
    ['//evil.example/x', '/\\evil', 'data:text/html,x', 'javascript:alert(1)', ' javascript:alert(1)'].concat(XSS).forEach((v) =>
      expect(isAllowedLink(v)).toBe(false)
    );
  });

  test('validateForm: required flagged only after an attempt; maxLength and maxItems always', () => {
    const t = TEMPLATES[0];
    expect(validateForm(t, EMPTY_FORM, false)).toEqual({});
    expect(Object.keys(validateForm(t, EMPTY_FORM, true))).toEqual(['title']);
    const sections = [1, 2, 3].map(() => ({ heading: 'h', body: 'b' }));
    const errs = validateForm(t, { ...EMPTY_FORM, text: { title: 'x'.repeat(21) }, sections }, false);
    expect(Object.keys(errs).sort()).toEqual(['sections', 'title']);
  });

  test('toTemplateParameters trims and leaves out empty optional values', () => {
    const p = toTemplateParameters(TEMPLATES[0], {
      ...EMPTY_FORM,
      text: { title: ' T ', subtitle: '  ', logoAlt: XSS[0] },
      sections: [{ heading: ' H ', body: ' B ' }]
    });
    expect(p).toEqual({ title: 'T', logoAlt: XSS[0], sections: [{ heading: 'H', body: 'B' }] });
  });

  test('utf8Bytes, formatBytes and absoluteFileUrl', () => {
    expect(utf8Bytes('aé€😀')).toBe(1 + 2 + 3 + 4);
    expect(formatBytes(10)).toBe('10 bytes');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(absoluteFileUrl('https://contoso.sharepoint.com/sites/a', '/sites/a/SitePages/x.html')).toBe(
      'https://contoso.sharepoint.com/sites/a/SitePages/x.html'
    );
    expect(absoluteFileUrl('https://contoso.sharepoint.com/sites/a', '//evil/x')).toBeUndefined();
  });

  test('readFileText reads a File', async () => {
    await expect(readFileText(new File(['<p>é</p>'], 'a.html'))).resolves.toBe('<p>é</p>');
  });
});

describe('WS-O static safety', () => {
  function walk(dir: string): string[] {
    return fs.readdirSync(dir).reduce<string[]>((acc, name) => {
      const p = path.join(dir, name);
      return fs.statSync(p).isDirectory() ? acc.concat(walk(p)) : acc.concat([p]);
    }, []);
  }
  const GENERATED = path.join(ROOT, 'src/ui/toolkit/axe/axeSource.generated.ts');
  const files = walk(path.join(ROOT, 'src/ui/toolkit'))
    .concat(walk(path.join(ROOT, 'src/ui/toolkit-publish')))
    .filter((f) => /\.(ts|tsx)$/.test(f) && f !== GENERATED);

  test('no file in src/ui/toolkit or src/ui/toolkit-publish grants same-origin or other risky sandbox tokens', () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
    files.forEach((f) => {
      const text = fs.readFileSync(f, 'utf8');
      expect({ f, hit: /allow-same-origin|allow-forms|allow-popups|allow-top-navigation|allow-modals|allow-downloads/.test(text) }).toEqual({
        f,
        hit: false
      });
    });
  });

  test('only SandboxFrame.tsx creates a frame', () => {
    files
      .filter((f) => path.basename(f) !== 'SandboxFrame.tsx')
      .forEach((f) => expect({ f, hit: /<iframe|createElement\(\s*['"]iframe/.test(fs.readFileSync(f, 'utf8')) }).toEqual({ f, hit: false }));
  });

  test('the read-side toolkit never references the write folders', () => {
    files
      .filter((f) => f.indexOf(path.join('src', 'ui', 'toolkit') + path.sep) >= 0)
      .forEach((f) => {
        const text = fs.readFileSync(f, 'utf8');
        expect({ f, hit: /toolkit-publish|ui\/convert|engine\/write|lazyWrite/.test(text.replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, '')) }).toEqual({
          f,
          hit: false
        });
      });
  });
});
