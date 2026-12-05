/**
 * F4 import-boundary tests (replace the Round 1 "no write path" checks as the primary guarantee).
 *
 * The read path (scan, classify, report, plan, costing, runner, providers, Round 1 UI, web part)
 * must be statically UNABLE to import or reach any writer:
 *  1. No file outside the write folders imports (statically, type-only included) a write folder.
 *  2. Dynamic import() of a write folder happens only in the single gate, src/ui/lazyWrite.ts.
 *  3. The static import closure of the web part entry (the Round 1 bundle path) contains no write file.
 *  4. The gate refuses without a Convert mode grant and then loads no write module.
 *  5. Write folders never import the read-only LiveProvider's private HTTP path to bypass policy.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'src');
const rel = (f: string): string => path.relative(ROOT, f).split(path.sep).join('/');

export const WRITE_DIRS = ['src/engine/write/', 'src/ui/convert/', 'src/ui/toolkit-publish/'];
const GATE = 'src/ui/lazyWrite.ts';
const ENTRY = 'src/webparts/classicToHtmlPages/ClassicToHtmlPagesWebPart.ts';

const isWrite = (f: string): boolean => WRITE_DIRS.some((d) => rel(f).indexOf(d) === 0);

function walk(dir: string): string[] {
  return fs.readdirSync(dir).reduce<string[]>((acc, name) => {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) return acc.concat(walk(p));
    return /\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name) ? acc.concat([p]) : acc;
  }, []);
}

function resolve(from: string, spec: string): string | undefined {
  if (spec.charAt(0) !== '.') return undefined;
  const base = path.resolve(path.dirname(from), spec);
  const candidates = [base, base + '.ts', base + '.tsx', path.join(base, 'index.ts'), path.join(base, 'index.tsx')];
  return candidates.filter((c) => fs.existsSync(c) && fs.statSync(c).isFile())[0];
}

interface IImports {
  static: { spec: string; file?: string; typeOnly: boolean }[];
  dynamic: { spec: string; file?: string }[];
}

const cache = new Map<string, IImports>();

function importsOf(file: string): IImports {
  const hit = cache.get(file);
  if (hit) return hit;
  const text = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ES2019, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: IImports = { static: [], dynamic: [] };
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      const typeOnly = ts.isImportDeclaration(node)
        ? !!(node.importClause && node.importClause.isTypeOnly)
        : node.isTypeOnly;
      out.static.push({ spec, file: resolve(file, spec), typeOnly });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const e = node.moduleReference.expression;
      if (ts.isStringLiteral(e)) out.static.push({ spec: e.text, file: resolve(file, e.text), typeOnly: false });
    } else if (ts.isCallExpression(node)) {
      const arg = node.arguments[0];
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const spec = arg && ts.isStringLiteralLike(arg) ? arg.text : '<non-literal>';
        out.dynamic.push({ spec, file: arg && ts.isStringLiteralLike(arg) ? resolve(file, spec) : undefined });
      } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        const spec = arg && ts.isStringLiteralLike(arg) ? arg.text : '<non-literal>';
        out.static.push({ spec, file: arg && ts.isStringLiteralLike(arg) ? resolve(file, spec) : undefined, typeOnly: false });
      }
    } else if (ts.isImportTypeNode(node)) {
      const lit = node.argument;
      if (ts.isLiteralTypeNode(lit) && ts.isStringLiteral(lit.literal)) {
        out.static.push({ spec: lit.literal.text, file: resolve(file, lit.literal.text), typeOnly: true });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  cache.set(file, out);
  return out;
}

/** Static closure (runtime imports only, type-only imports are erased by the compiler). */
function staticClosure(entry: string): Set<string> {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const f = stack.pop() as string;
    if (seen.has(f)) continue;
    seen.add(f);
    importsOf(f).static.forEach((i) => {
      if (i.file && !i.typeOnly) stack.push(i.file);
    });
  }
  return seen;
}

const ALL = walk(SRC);

describe('F4 import boundary: the read path cannot reach any writer', () => {
  it('found the source tree, the gate and every write folder', () => {
    expect(ALL.length).toBeGreaterThan(60);
    expect(fs.existsSync(path.join(ROOT, GATE))).toBe(true);
    WRITE_DIRS.forEach((d) => expect(fs.existsSync(path.join(ROOT, d))).toBe(true));
  });

  it('no file outside the write folders imports a write folder (type-only imports included), except the gate', () => {
    const offenders: string[] = [];
    ALL.filter((f) => !isWrite(f) && rel(f) !== GATE).forEach((f) => {
      importsOf(f).static.forEach((i) => {
        if (i.file && isWrite(i.file)) offenders.push(rel(f) + ' -> ' + i.spec);
      });
    });
    expect(offenders).toEqual([]);
  });

  it('the gate imports write folders only as types or through dynamic import()', () => {
    const gate = path.join(ROOT, GATE);
    importsOf(gate).static.forEach((i) => {
      if (i.file && isWrite(i.file)) expect({ spec: i.spec, typeOnly: i.typeOnly }).toEqual({ spec: i.spec, typeOnly: true });
    });
    const dyn = importsOf(gate).dynamic;
    expect(dyn.length).toBeGreaterThanOrEqual(3);
    dyn.forEach((d) => expect(d.file && isWrite(d.file)).toBe(true));
  });

  it('dynamic import() of a write folder appears nowhere but the gate', () => {
    const offenders: string[] = [];
    ALL.filter((f) => !isWrite(f) && rel(f) !== GATE).forEach((f) => {
      importsOf(f).dynamic.forEach((d) => {
        if (!d.file || isWrite(d.file)) offenders.push(rel(f) + ' -> import(' + d.spec + ')');
      });
    });
    expect(offenders).toEqual([]);
  });

  it('the static closure of the web part entry (Round 1 bundle path) contains no write file', () => {
    const closure = Array.from(staticClosure(path.join(ROOT, ENTRY))).map(rel);
    expect(closure.length).toBeGreaterThan(20);
    expect(closure.filter((f) => WRITE_DIRS.some((d) => f.indexOf(d) === 0))).toEqual([]);
  });

  it.each([
    'src/engine/providers/live/LiveProvider.ts',
    'src/engine/scan/classic/index.ts',
    'src/engine/scan/html/index.ts',
    'src/engine/classify/index.ts',
    'src/engine/report/index.ts',
    'src/engine/convert/index.ts',
    'src/engine/runner/index.ts',
    'src/engine/index.ts'
  ])('read module %s cannot reach a write file', (file) => {
    const closure = Array.from(staticClosure(path.join(ROOT, file))).map(rel);
    expect(closure.filter((f) => WRITE_DIRS.some((d) => f.indexOf(d) === 0))).toEqual([]);
  });

  it('write folders do not import the read-only LiveProvider internals (no bypass of its request policy)', () => {
    const offenders: string[] = [];
    ALL.filter(isWrite).forEach((f) => {
      importsOf(f).static.forEach((i) => {
        if (i.file && rel(i.file).indexOf('src/engine/providers/live/') === 0) offenders.push(rel(f) + ' -> ' + i.spec);
      });
    });
    expect(offenders).toEqual([]);
  });

  it('engine write code imports no React, Fluent UI or SPFx package (A2)', () => {
    const offenders: string[] = [];
    ALL.filter((f) => rel(f).indexOf('src/engine/') === 0 || rel(f).indexOf('src/contracts/') === 0).forEach((f) => {
      importsOf(f).static.concat(importsOf(f).dynamic.map((d) => ({ ...d, typeOnly: false }))).forEach((i) => {
        if (/^(react|react-dom|@fluentui\/|@microsoft\/sp-)/.test(i.spec)) offenders.push(rel(f) + ' -> ' + i.spec);
      });
    });
    expect(offenders).toEqual([]);
  });
});

describe('F4 lazy gate: Convert mode off means no write module loads', () => {
  const writeModulesLoaded = (): string[] =>
    Object.keys(require.cache).filter((k) => isWrite(k) || k.indexOf(path.join('src', 'engine', 'write')) >= 0);

  it.each(['loadWriteEngine', 'loadConvertUi', 'loadToolkitPublishUi'] as const)(
    '%s refuses without a grant and loads nothing',
    async (loader) => {
      await jest.isolateModulesAsync(async () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const gate = require('../../src/ui/lazyWrite') as typeof import('../../src/ui/lazyWrite');
        await expect(gate[loader](undefined)).rejects.toThrow(/Convert mode is off/);
        await expect(
          gate[loader]({ enabled: true, siteCollectionUrl: '', typedConfirmation: '', grantedAt: '' })
        ).rejects.toThrow(/Convert mode is off/);
        expect(writeModulesLoaded()).toEqual([]);
      });
    }
  );

  it('with a grant the gate loads the write engine (as a separate module)', async () => {
    await jest.isolateModulesAsync(async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const gate = require('../../src/ui/lazyWrite') as typeof import('../../src/ui/lazyWrite');
      const mod = await gate.loadWriteEngine({
        enabled: true,
        siteCollectionUrl: 'https://contoso.sharepoint.com/sites/a',
        typedConfirmation: 'https://contoso.sharepoint.com/sites/a',
        grantedAt: '2026-12-05T00:00:00Z'
      });
      expect(typeof mod.MockWriteProvider).toBe('function');
      expect(mod.WRITE_MODULE_MARKER).toMatch(/^c2h-write-module/);
    });
  });
});

describe('F4 built bundle (runs when dist/ exists after npm run build)', () => {
  const dist = path.join(ROOT, 'dist');
  const has = fs.existsSync(dist);
  (has ? it : it.skip)('the web part entry bundle does not contain the write-module marker', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { checkBundleBoundary } = require('../../scripts/dev/check-bundle-boundary.js');
    const r = checkBundleBoundary(dist);
    expect(r.entryFiles.length).toBeGreaterThan(0);
    expect(r.entryOffenders).toEqual([]);
  });
});
