/** Write guard rails (W3, W8): grant validation, allow-list, page content and file name checks. */
import { WriteRefusedError, type IModernPageContent } from '../../src/contracts';
import {
  assertAllowedTarget,
  assertSafeFileName,
  assertSafePageContent,
  findUnsafeHtml,
  isAllowedTarget,
  normaliseAllowList,
  validateConvertModeGrant,
  validateSafetyConfig
} from '../../src/engine/write/guard';
import { IMAGE_ID, TARGET, grantFor, safetyConfig, sampleContent } from './support/writeProviderContract';

function reasonOf(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (e) {
    if (e instanceof WriteRefusedError) return e.reason;
    throw e;
  }
}

describe('write guard', () => {
  it('validateConvertModeGrant accepts a matching typed confirmation (case and trailing slash ignored)', () => {
    expect(reasonOf(() => validateConvertModeGrant({ ...grantFor(TARGET), typedConfirmation: TARGET.toUpperCase() + '/' }, [TARGET]))).toBeUndefined();
    expect(reasonOf(() => validateConvertModeGrant(undefined, [TARGET]))).toBe('convert-mode-off');
    expect(reasonOf(() => validateConvertModeGrant({ ...grantFor('http://contoso.sharepoint.com/sites/target') }, [TARGET]))).toBe('invalid-grant');
  });

  it('validateSafetyConfig normalises and de-duplicates the allow-list', () => {
    expect(validateSafetyConfig(safetyConfig({ allowList: [TARGET + '/', TARGET.toUpperCase().replace('HTTPS', 'https')] }))).toEqual([TARGET]);
    expect(normaliseAllowList([TARGET, TARGET + '/'])).toEqual([TARGET]);
    expect(reasonOf(() => validateSafetyConfig(undefined as never))).toBe('convert-mode-off');
    expect(reasonOf(() => validateSafetyConfig(safetyConfig({ allowList: [TARGET + '?x=1'] })))).toBe('invalid-grant');
    // eslint-disable-next-line no-script-url -- hostile input under test
    expect(reasonOf(() => validateSafetyConfig(safetyConfig({ allowList: ['javascript:alert(1)'] })))).toBe('invalid-grant');
  });

  it('isAllowedTarget and assertAllowedTarget distinguish off-tenant from outside the allow-list', () => {
    const cfg = { allowList: [TARGET], tenantHosts: ['contoso.sharepoint.com'] };
    expect(isAllowedTarget(TARGET + '/SitePages/a.aspx', cfg)).toBe(true);
    expect(reasonOf(() => assertAllowedTarget('https://fabrikam.example.com/sites/target', cfg))).toBe('off-tenant');
    expect(reasonOf(() => assertAllowedTarget('https://contoso.sharepoint.com/sites/other', cfg))).toBe('outside-allow-list');
  });

  it.each([
    ['<img src=x onerror=alert(1)>', 'event handler attribute'],
    ['"><script>alert(1)</script>', 'script element'],
    ['<a href="javascript:alert(1)">x</a>', 'unsafe URL scheme'],
    ['<a href=" data:text/html,x">x</a>', 'unsafe URL scheme'],
    ['<div style="width:expression(alert(1))">', 'CSS expression'],
    ['<form action="x">', 'disallowed element'],
    ['<p>Plain <strong>text</strong> and <a href="https://contoso.sharepoint.com">a link</a></p>', undefined]
  ])('findUnsafeHtml(%p)', (html, expected) => {
    expect(findUnsafeHtml(html)).toBe(expected);
  });

  it('assertSafePageContent checks text, web part HTML strings, web part ids and structure', () => {
    expect(reasonOf(() => assertSafePageContent(sampleContent()))).toBeUndefined();
    expect(reasonOf(() => assertSafePageContent(undefined as never))).toBe('invalid-request');
    expect(reasonOf(() => assertSafePageContent({ title: 'x' } as IModernPageContent))).toBe('invalid-request');
    const unknown = sampleContent();
    unknown.sections[0].columns[0].controls = [{ type: 'embed' } as never];
    expect(reasonOf(() => assertSafePageContent(unknown))).toBe('invalid-request');
    const wp = sampleContent();
    wp.sections[0].columns[1].controls = [
      { type: 'webpart', webPartId: IMAGE_ID, name: 'Image', properties: {}, serverProcessedContent: { htmlStrings: { a: '<script>alert(1)</script>' } } }
    ];
    expect(reasonOf(() => assertSafePageContent(wp))).toBe('unsafe-content');
  });

  it.each(['a.aspx', 'Team News-modern.aspx', "O'Brien.aspx"])('assertSafeFileName accepts %p', (n) => {
    expect(reasonOf(() => assertSafeFileName(n, ['aspx']))).toBeUndefined();
  });

  it.each(['../a.aspx', 'a\\b.aspx', 'a.aspx ', '.a.aspx', 'a..b.aspx', 'a.html', 'a\u0000.aspx', 'x'.repeat(130) + '.aspx'])(
    'assertSafeFileName refuses %p',
    (n) => {
      expect(reasonOf(() => assertSafeFileName(n, ['aspx']))).toBe('invalid-request');
    }
  );
});
