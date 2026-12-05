/**
 * Read-path checks (Round 1, kept in Round 2). The primary Round 2 guarantee is the import
 * boundary (tests/boundary/importBoundary.test.ts, F4): write code lives only in src/engine/write,
 * src/ui/convert and src/ui/toolkit-publish and the read path cannot reach it. These checks still
 * prove the READ provider and runner are read-only (A3) in three ways:
 * (a) the provider interface only has get/search methods, checked at compile time and run time;
 * (b) LiveProvider issues only GETs plus POST to /_api/search/postquery, with no method override;
 * (c) the source of LiveProvider, http.ts and the runner contains no write verbs or headers,
 *     and no provider class or the interface declares a write-sounding method.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { SHAREPOINT_PROVIDER_METHODS, type ISharePointProvider } from '../../src/contracts';
import { LiveProvider } from '../../src/engine/providers/live/LiveProvider';
import { FakeSharePointRest } from './support/fakeSharePointRest';
import { createContractTenant, T } from './support/contractTenant';

const ROOT = path.resolve(__dirname, '../..');

// ---- (a) type-level exhaustiveness ------------------------------------------------------------

/** Keys of ISharePointProvider whose values are functions. */
type ProviderMethodName = {
  [K in keyof ISharePointProvider]: ISharePointProvider[K] extends (...args: never[]) => unknown ? K : never;
}[keyof ISharePointProvider];

/**
 * An object literal typed Record<ProviderMethodName, true>: the compiler rejects it if any
 * interface method is missing here or if a name here is not an interface method. Adding a
 * method to the interface therefore breaks compilation of this test until it is reviewed.
 */
const INTERFACE_METHODS: Record<ProviderMethodName, true> = {
  getCurrentUser: true,
  searchSites: true,
  searchFiles: true,
  getSite: true,
  getWeb: true,
  getSubwebs: true,
  getFeatures: true,
  getCustomScriptState: true,
  getLists: true,
  getListItems: true,
  getFileText: true,
  getWebParts: true,
  getHtmlPagesSettings: true
};

describe('read-only provider interface', () => {
  it('every provider method starts with get or search', () => {
    SHAREPOINT_PROVIDER_METHODS.forEach((m) => expect(String(m)).toMatch(/^(get|search)[A-Z]/));
  });

  it('SHAREPOINT_PROVIDER_METHODS equals the compile-time interface method list', () => {
    expect(SHAREPOINT_PROVIDER_METHODS.map(String).sort()).toEqual(Object.keys(INTERFACE_METHODS).sort());
  });
});

// ---- (b) runtime request audit ---------------------------------------------------------------

describe('LiveProvider issues only read requests', () => {
  it('calls every method and sees only GET plus POST to /_api/search/postquery, no method override', async () => {
    const http = new FakeSharePointRest(createContractTenant());
    const p = new LiveProvider({ http, homeSiteUrl: T.classic });
    const calls: Record<ProviderMethodName, () => Promise<unknown>> = {
      getCurrentUser: () => p.getCurrentUser(),
      searchSites: () => p.searchSites({ includeSubwebs: true }, { pageSize: 10 }),
      searchFiles: () =>
        p.searchFiles({ extensions: ['aspx', 'html'], pathContains: 'SitePages' }, { pageSize: 10 }),
      getSite: () => p.getSite(T.classic),
      getWeb: () => p.getWeb(T.classic),
      getSubwebs: () => p.getSubwebs(T.classic),
      getFeatures: () => Promise.all([p.getFeatures(T.classic, 'site'), p.getFeatures(T.classic, 'web')]),
      getCustomScriptState: () => p.getCustomScriptState(T.classic),
      getLists: () => p.getLists(T.classic),
      getListItems: async () => {
        const first = await p.getListItems(
          T.classic,
          T.sitePagesId,
          { fields: ['WikiField'] },
          { pageSize: 2 }
        );
        return p.getListItems(
          T.classic,
          T.sitePagesId,
          { fields: ['WikiField'] },
          { pageSize: 2, continuation: first.continuation }
        );
      },
      getFileText: () => p.getFileText(T.classic, "/sites/classic/SitePages/O'Brien notes.aspx", 100),
      getWebParts: () => p.getWebParts(T.classic, '/sites/classic/SitePages/WebParts.aspx'),
      getHtmlPagesSettings: () => p.getHtmlPagesSettings(T.classic)
    };
    for (const name of SHAREPOINT_PROVIDER_METHODS as ProviderMethodName[]) {
      await calls[name]();
    }
    expect(http.requests.length).toBeGreaterThan(13);
    http.requests.forEach((r) => {
      expect(r.url.indexOf('https://')).toBe(0);
      if (r.method === 'POST') {
        expect(r.url).toMatch(/\/_api\/search\/postquery$/);
      } else {
        expect(r.method).toBe('GET');
        expect(r.url).toContain('/_api/');
      }
      Object.keys(r.headers).forEach((h) => expect(h.toLowerCase()).not.toBe('x-http-method'));
      expect(JSON.stringify(r.body || '')).not.toMatch(/x-http-method/i);
    });
  });
});

// ---- (c) static source checks ----------------------------------------------------------------

function sourceFiles(): string[] {
  const runnerDir = path.join(ROOT, 'src/engine/runner');
  const runner = fs
    .readdirSync(runnerDir)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => path.join(runnerDir, f));
  return [
    path.join(ROOT, 'src/engine/providers/live/LiveProvider.ts'),
    path.join(ROOT, 'src/engine/providers/live/requestPolicy.ts'),
    path.join(ROOT, 'src/engine/providers/live/searchRequest.ts'),
    path.join(ROOT, 'src/engine/providers/live/restMapping.ts'),
    path.join(ROOT, 'src/engine/providers/http.ts')
  ].concat(runner);
}

const FORBIDDEN_WORDS = ['MERGE', 'PATCH', 'PUT', 'DELETE', 'X-HTTP-Method', 'IF-MATCH'];

describe('static read-only checks', () => {
  it('found the runner sources', () => {
    expect(sourceFiles().filter((f) => f.indexOf('runner') >= 0).length).toBeGreaterThanOrEqual(5);
  });

  it.each(FORBIDDEN_WORDS)('no source file contains the word %s', (word) => {
    // eslint-disable-next-line @rushstack/security/no-unsafe-regexp
    const re = new RegExp('(^|[^A-Za-z0-9_-])' + word.replace(/-/g, '\\-') + '(?![A-Za-z0-9_-])', 'i');
    sourceFiles().forEach((file) => {
      const text = fs.readFileSync(file, 'utf8');
      const hit = re.exec(text);
      if (hit)
        throw new Error(
          path.relative(ROOT, file) + ' contains "' + word + '" near: ' + text.substr(hit.index, 60)
        );
    });
  });

  const WRITE_VERBS = [
    'add',
    'create',
    'update',
    'delete',
    'remove',
    'upload',
    'set',
    'recycle',
    'move',
    'copy',
    'checkIn',
    'checkOut',
    'publish',
    'approve'
  ];

  function isWriteSounding(name: string): boolean {
    const n = name.replace(/^_+/, '');
    return WRITE_VERBS.some((v) => {
      if (n.toLowerCase() === v.toLowerCase()) return true;
      if (n.indexOf(v) !== 0) return false;
      const next = n.charAt(v.length);
      return next >= 'A' && next <= 'Z';
    });
  }

  function declaredMembers(file: string, kind: 'class' | 'interface', target?: string): string[] {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ES2019, true);
    const names: string[] = [];
    const visit = (node: ts.Node): void => {
      const isClass = kind === 'class' && ts.isClassDeclaration(node);
      const isIface =
        kind === 'interface' && ts.isInterfaceDeclaration(node) && (!target || node.name.text === target);
      if (isClass || isIface) {
        (node as ts.ClassDeclaration | ts.InterfaceDeclaration).members.forEach(
          (m: ts.ClassElement | ts.TypeElement) => {
            if (
              (ts.isMethodDeclaration(m) ||
                ts.isMethodSignature(m) ||
                ts.isPropertyDeclaration(m) ||
                ts.isPropertySignature(m)) &&
              m.name &&
              ts.isIdentifier(m.name)
            ) {
              names.push(m.name.text);
            }
          }
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return names;
  }

  it('the self-check recognises write-sounding names', () => {
    expect(['addItem', 'update', '_setValue', 'checkIn', 'recycle']).toEqual(
      ['addItem', 'update', '_setValue', 'checkIn', 'recycle'].filter(isWriteSounding)
    );
    expect(
      ['getSite', 'settle', 'address', 'searchSites', '_send', 'copyright'].filter(isWriteSounding)
    ).toEqual([]);
  });

  it.each([
    ['src/contracts/provider.ts', 'interface', 'ISharePointProvider'],
    ['src/engine/providers/live/LiveProvider.ts', 'class', undefined],
    ['src/engine/providers/mock/MockProvider.ts', 'class', undefined],
    ['src/engine/runner/ThrottlingProvider.ts', 'class', undefined],
    ['src/engine/runner/ScopeGuard.ts', 'class', undefined]
  ] as const)('%s declares no write-sounding members', (file, kind, target) => {
    const names = declaredMembers(file, kind, target);
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter(isWriteSounding)).toEqual([]);
  });
});
