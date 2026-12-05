import {
  csvField,
  placeholderCsv,
  placeholderHtml,
  placeholderJson
} from './support/demo/placeholderWriters';
import { createDemoResult } from './support/demo/demoResult';
import { buildScanSettings } from '../../src/ui/settings';
import { datedFileName, downloadText, MIME, safeFileName } from '../../src/ui/download';

const result = createDemoResult(buildScanSettings({}, 'https://contoso.sharepoint.com/sites/a').settings);

describe('placeholder writers', () => {
  test('JSON round-trips', () => {
    expect(JSON.parse(placeholderJson(result)).schema).toBe('classic-to-html-pages/assessment');
  });

  test('CSV quoting and formula neutralisation', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('line\nbreak')).toBe('"line\nbreak"');
    expect(csvField('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvField('+1')).toBe("'+1");
    expect(csvField(undefined)).toBe('');
  });

  test('CSV files are produced for each table', () => {
    expect(Object.keys(placeholderCsv(result)).sort()).toEqual([
      'classic-pages.csv',
      'coverage.csv',
      'html-pages.csv',
      'scripts.csv',
      'worklist.csv'
    ]);
  });

  test('HTML report escapes hostile titles and has no script', () => {
    const html = placeholderHtml(result);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('keep in-tenant');
  });
});

describe('download helpers', () => {
  test('file names carry the run date and a safe character set', () => {
    expect(datedFileName('worklist.csv', new Date(2026, 11, 4))).toBe(
      'classic-to-html-pages-worklist-2026-12-04.csv'
    );
    expect(safeFileName('../../etc/passwd')).toBe('etc-passwd');
  });

  test('downloadText creates and revokes an object URL and removes the anchor', () => {
    const create = jest.fn((_b: Blob) => 'blob:mock-1');
    const revoke = jest.fn();
    const U = URL as unknown as { createObjectURL: unknown; revokeObjectURL: unknown };
    const oldC = U.createObjectURL;
    const oldR = U.revokeObjectURL;
    U.createObjectURL = create;
    U.revokeObjectURL = revoke;
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    jest.useFakeTimers();
    try {
      downloadText('a.json', '{}', MIME.json);
      jest.advanceTimersByTime(1000);
      expect(create).toHaveBeenCalledTimes(1);
      expect(create.mock.calls[0][0].type).toBe('application/json;charset=utf-8');
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revoke).toHaveBeenCalledWith('blob:mock-1');
      expect(document.querySelectorAll('a[download]').length).toBe(0);
    } finally {
      jest.useRealTimers();
      clickSpy.mockRestore();
      U.createObjectURL = oldC;
      U.revokeObjectURL = oldR;
    }
  });
});
