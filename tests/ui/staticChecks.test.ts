import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const LOC = path.join(ROOT, 'src', 'webparts', 'classicToHtmlPages', 'loc');

function walk(dir: string): string[] {
  return fs.readdirSync(dir).reduce<string[]>((acc, name) => {
    const p = path.join(dir, name);
    return fs.statSync(p).isDirectory() ? acc.concat(walk(p)) : acc.concat([p]);
  }, []);
}

test('every declared string has an en-us value and vice versa', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const values = require(path.join(LOC, 'en-us.js')) as Record<string, string>;
  const dts = fs.readFileSync(path.join(LOC, 'mystrings.d.ts'), 'utf8');
  const declared = (dts.match(/^\s+["']?[A-Za-z0-9_-]+["']?: string;/gm) || []).map((l) =>
    l.trim().replace(/["']/g, '').replace(': string;', '')
  );
  expect(declared.slice().sort()).toEqual(Object.keys(values).sort());
  Object.keys(values).forEach((k) => expect(typeof values[k]).toBe('string'));
});

test('UI source never injects raw HTML, evaluates code or frames content', () => {
  const files = walk(path.join(ROOT, 'src', 'ui'))
    .concat(walk(path.join(ROOT, 'src', 'webparts')))
    .filter((f) => /\.(ts|tsx)$/.test(f));
  expect(files.length).toBeGreaterThan(5);
  // Round 2 (D-039): exactly ONE audited component may create a frame: the sandboxed audit/preview
  // frame. The generated axe-core source string is injected only into that frame and is exempt.
  const SANDBOX_FRAME = path.join(ROOT, 'src', 'ui', 'toolkit', 'SandboxFrame.tsx');
  const GENERATED_AXE = path.join(ROOT, 'src', 'ui', 'toolkit', 'axe', 'axeSource.generated.ts');
  files
    .filter((f) => f !== GENERATED_AXE)
    .forEach((f) => {
      const text = fs.readFileSync(f, 'utf8');
      const frameAllowed = f === SANDBOX_FRAME;
      expect({
        f,
        hit:
          /dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(|setTimeout\(\s*['"`]|setInterval\(\s*['"`]/.test(text) ||
          (!frameAllowed && /<iframe|createElement\(\s*['"]iframe/.test(text))
      }).toEqual({
        f,
        hit: false
      });
    });
});

test('the single sandbox frame (when present) never grants same-origin, forms, popups or navigation', () => {
  const f = path.join(ROOT, 'src', 'ui', 'toolkit', 'SandboxFrame.tsx');
  if (!fs.existsSync(f)) return;
  const text = fs.readFileSync(f, 'utf8');
  expect(text).toMatch(/sandbox=["'{]/);
  expect(text).not.toMatch(/allow-same-origin|allow-forms|allow-popups|allow-top-navigation|allow-modals|allow-downloads/);
  expect(text).toMatch(/srcDoc=/);
  expect(text).not.toMatch(/\ssrc=\{/);
});

test('manifest: no requiresCustomScript, SharePoint web part host only, safe defaults', () => {
  const raw = fs.readFileSync(
    path.join(ROOT, 'src', 'webparts', 'classicToHtmlPages', 'ClassicToHtmlPagesWebPart.manifest.json'),
    'utf8'
  );
  const json = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, '').replace(/,\s*\/\/[^\n]*/g, ','));
  expect(json.id).toBe('4f9ca698-f654-4c2d-a3f3-de407180af51');
  expect(json.requiresCustomScript).toBeUndefined();
  expect(json.supportedHosts).toEqual(['SharePointWebPart']);
  const props = json.preconfiguredEntries[0].properties;
  expect(props.siteUrls).toBe('');
  expect(props.tenantWide).toBe(false);
  expect(props.dataSource).toBe('demo');
  expect(props.concurrency).toBe(4);
});
