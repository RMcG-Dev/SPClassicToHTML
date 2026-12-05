/**
 * D-046 static check: the write provider and guard sources use GET and POST only. No other HTTP
 * verb, no method override, no overwrite flag and no unique-name flag appears anywhere in them.
 */
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const DIRS = ['src/engine/write/provider', 'src/engine/write/guard'];

function files(): string[] {
  return DIRS.reduce<string[]>(
    (acc, d) => acc.concat(fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith('.ts')).map((f) => path.join(ROOT, d, f))),
    []
  );
}

const FORBIDDEN_WORDS = ['MERGE', 'PUT', 'PATCH', 'DELETE', 'X-HTTP-Method'];
const FORBIDDEN_TEXT = [/Overwrite\s*=\s*true/i, /EnsureUniqueFileName/i, /AddTemplateFile/i, /ValidateUpdateListItem/i, /discardPage/i];

describe('write sources use GET and POST only (D-046)', () => {
  it('found the provider and guard sources', () => {
    const names = files().map((f) => path.basename(f));
    expect(names).toEqual(expect.arrayContaining(['LiveWriteProvider.ts', 'writeRequestPolicy.ts', 'MockWriteProvider.ts', 'index.ts']));
  });

  it.each(FORBIDDEN_WORDS)('no source file contains the word %s', (word) => {
    // eslint-disable-next-line @rushstack/security/no-unsafe-regexp
    const re = new RegExp('(^|[^A-Za-z0-9_-])' + word.replace(/-/g, '\\-') + '(?![A-Za-z0-9_-])', 'i');
    files().forEach((file) => {
      const text = fs.readFileSync(file, 'utf8');
      const hit = re.exec(text);
      if (hit) throw new Error(path.relative(ROOT, file) + ' contains "' + word + '" near: ' + text.substr(hit.index, 60));
    });
  });

  it.each(FORBIDDEN_TEXT.map((r) => [r.source, r] as const))('no source file contains %s', (_label, re) => {
    files().forEach((file) => {
      expect({ file: path.relative(ROOT, file), hit: re.test(fs.readFileSync(file, 'utf8')) }).toEqual({ file: path.relative(ROOT, file), hit: false });
    });
  });

  it('no source uses eval, new Function, string timers or innerHTML assignment', () => {
    files().forEach((file) => {
      const text = fs.readFileSync(file, 'utf8');
      expect(text).not.toMatch(/\beval\s*\(|new\s+Function\s*\(|setTimeout\s*\(\s*['"`]|\.innerHTML\s*=(?!=)/);
    });
  });
});
