/**
 * WS-K boundaries: src/ui/settings-convert is read-path code (the Round 1 Settings tab imports it
 * statically), so its static import closure must contain no write folder. src/ui/convert is
 * reachable through the lazy gate only.
 */
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const WRITE = ['src/engine/write/', 'src/ui/convert/', 'src/ui/toolkit-publish/'];
const rel = (f: string): string => path.relative(ROOT, f).split(path.sep).join('/');

function resolve(from: string, spec: string): string | undefined {
  if (spec.charAt(0) !== '.') return undefined;
  const base = path.resolve(path.dirname(from), spec);
  return [base, base + '.ts', base + '.tsx', path.join(base, 'index.ts'), path.join(base, 'index.tsx')].filter(
    (c) => fs.existsSync(c) && fs.statSync(c).isFile()
  )[0];
}

/** Closure over every import form (type-only included, dynamic included): stricter than needed. */
function closure(entry: string): string[] {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const f = stack.pop() as string;
    if (seen.has(f)) continue;
    seen.add(f);
    const text = fs.readFileSync(f, 'utf8');
    const re = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const r = resolve(f, m[1]);
      if (r) stack.push(r);
    }
  }
  return Array.from(seen).map(rel);
}

describe('WS-K import boundaries', () => {
  it('src/ui/settings-convert reaches no write folder (any import form)', () => {
    const files = closure(path.join(ROOT, 'src/ui/settings-convert/index.ts'));
    expect(files).toContain('src/ui/settings-convert/ConvertModeSettings.tsx');
    expect(files.filter((f) => WRITE.some((w) => f.indexOf(w) === 0))).toEqual([]);
  });

  it('the lazy gate loads the Convert UI only with a grant, and it exposes the tab and the adapter', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const gate = require('../../src/ui/lazyWrite') as typeof import('../../src/ui/lazyWrite');
    await expect(gate.loadConvertUi(undefined)).rejects.toThrow(/Convert mode is off/);
    const url = 'https://contoso.sharepoint.com/sites/a';
    const mod = await gate.loadConvertUi({ enabled: true, siteCollectionUrl: url, typedConfirmation: url, grantedAt: '2026-12-05T00:00:00Z' });
    expect(typeof mod.ConvertTab).toBe('function');
    expect(typeof mod.createSpHttpWriteAdapter).toBe('function');
  });
});
