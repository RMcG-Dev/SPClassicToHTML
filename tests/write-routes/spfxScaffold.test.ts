/**
 * WS-J: SPFx scaffold bundles (generateSpfxScaffold, bundleToJson, bundleToText).
 */
import * as fs from 'fs';
import * as path from 'path';
import type { IClassicPageFinding, IScriptCustomisationFinding } from '../../src/contracts';
import { bundleToJson, bundleToText, generateSpfxScaffold, placeholderGuid, scaffoldName, textToFiles } from '../../src/engine/write/routes';
import { GENERATED_AT, KINDS, XSS, findings } from './support';

const repoPkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8'));
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function file(bundle: ReturnType<typeof generateSpfxScaffold>, p: string): string {
  const f = bundle.files.filter((x) => x.path === p)[0];
  if (!f) throw new Error('missing ' + p + ' in ' + bundle.files.map((x) => x.path).join(', '));
  return f.content;
}

describe('generateSpfxScaffold', () => {
  const tpl = generateSpfxScaffold({ script: findings['third-party-library'], generatedAt: GENERATED_AT });

  it('produces the expected files', () => {
    expect(tpl.name).toBe('Charts');
    expect(tpl.files.map((f) => f.path)).toEqual([
      'package.json',
      'config/package-solution.json',
      'config/config.json',
      'config/rig.json',
      'tsconfig.json',
      'src/webparts/charts/ChartsWebPart.ts',
      'src/webparts/charts/ChartsWebPart.manifest.json',
      'README.md',
      'REQUIREMENTS.md',
      '.gitignore'
    ]);
    expect(tpl.sourceFindingId).toBe(findings['third-party-library'].id);
    expect(tpl.generatedAt).toBe(GENERATED_AT);
  });

  it('package.json parses and pins @microsoft/sp-* and react to this repository\'s exact versions', () => {
    const pkg = JSON.parse(file(tpl, 'package.json'));
    const all = { ...pkg.dependencies, ...pkg.devDependencies };
    const repoAll = { ...repoPkg.dependencies, ...repoPkg.devDependencies };
    const spKeys = Object.keys(all).filter((k) => /^@microsoft\/sp/.test(k) || k === 'react' || k === 'react-dom');
    expect(spKeys.length).toBeGreaterThanOrEqual(8);
    spKeys.forEach((k) => expect(all[k]).toBe(repoAll[k]));
    expect(pkg.dependencies['@microsoft/sp-webpart-base']).toBe('1.24.2');
    expect(pkg.name).toMatch(/^[a-z0-9-]+$/);
  });

  it('every JSON file parses; ids are deterministic placeholder GUIDs', () => {
    tpl.files.filter((f) => /\.json$/.test(f.path)).forEach((f) => expect(() => JSON.parse(f.content)).not.toThrow());
    const sol = JSON.parse(file(tpl, 'config/package-solution.json'));
    const man = JSON.parse(file(tpl, 'src/webparts/charts/ChartsWebPart.manifest.json'));
    expect(sol.solution.id).toMatch(GUID);
    expect(sol.solution.features[0].id).toMatch(GUID);
    expect(man.id).toMatch(GUID);
    expect(new Set([sol.solution.id, sol.solution.features[0].id, man.id]).size).toBe(3);
    expect(sol.solution.id).toBe(placeholderGuid('solution|' + findings['third-party-library'].id));
    expect(sol.solution.metadata.longDescription.default).toMatch(/Placeholder ids/);
    expect(file(tpl, 'README.md')).toMatch(/Replace the placeholder GUIDs/);
    expect(tpl.requirements.notes.map((n) => n.ruleId)).toContain('SPFX-GUID-PLACEHOLDER');
    const cfg = JSON.parse(file(tpl, 'config/config.json'));
    expect(cfg.bundles['charts-web-part'].components[0].entrypoint).toBe('./lib/webparts/charts/ChartsWebPart.js');
    // Deterministic across calls, different per finding.
    expect(generateSpfxScaffold({ script: findings['third-party-library'], generatedAt: GENERATED_AT })).toEqual(tpl);
    expect(placeholderGuid('a')).not.toBe(placeholderGuid('b'));
  });

  it('the web part source holds TODOs describing the original behaviour and no unsafe calls', () => {
    const ts = file(tpl, 'src/webparts/charts/ChartsWebPart.ts');
    expect(ts).toContain('export default class ChartsWebPart extends BaseClientSideWebPart<IChartsWebPartProps>');
    expect(ts).toContain('TODO');
    expect(ts).toContain('Loads the third-party library chart.js from cdn.example.net');
    expect(ts).not.toMatch(/\beval\s*\(|new Function|innerHTML\s*=|localStorage/);
  });

  it('requirements summarise what the script did, data sources and external calls', () => {
    expect(tpl.requirements.whatTheScriptDid[0]).toBe('Depends on third-party script libraries.');
    expect(tpl.requirements.externalCalls).toEqual(
      expect.arrayContaining(['cdn.example.net', 'script: https://cdn.example.net/chart.js/4.4.0/chart.umd.min.js', 'library: chart.js'])
    );
    const lists = generateSpfxScaffold({ script: findings['lists-only'], generatedAt: GENERATED_AT });
    expect(lists.requirements.dataSources[0]).toBe('SharePoint lists or Excel files (same tenant).');
    expect(file(lists, 'src/webparts/teamTasks/TeamTasksWebPart.ts')).toContain('SPHttpClient');
    ['SPFX-SEC-NO-EVAL', 'SPFX-SEC-CSP', 'SPFX-SEC-HTTP', 'SPFX-SEC-PERMISSIONS'].forEach((id) =>
      expect(lists.requirements.notes.map((n) => n.ruleId)).toContain(id)
    );
  });

  it.each(KINDS)('builds a parseable bundle for the %s profile', (kind) => {
    const b = generateSpfxScaffold({ script: findings[kind], generatedAt: GENERATED_AT });
    expect(b.name).toMatch(/^[A-Z][A-Za-z0-9]{0,39}$/);
    b.files.filter((f) => /\.json$/.test(f.path)).forEach((f) => expect(() => JSON.parse(f.content)).not.toThrow());
    expect(file(b, 'README.md')).toMatch(/^# /);
  });

  it('README snapshot', () => {
    expect(file(tpl, 'README.md')).toMatchSnapshot();
  });

  it('REQUIREMENTS snapshot', () => {
    expect(file(tpl, 'REQUIREMENTS.md')).toMatchSnapshot();
  });

  describe('names', () => {
    it('PascalCase ASCII, at most 40 characters, from the page title first', () => {
      const page = { title: 'Équipe   sales-dashboard 2026!' } as IClassicPageFinding;
      expect(generateSpfxScaffold({ script: findings.static, page, generatedAt: GENERATED_AT }).name).toBe('EquipeSalesDashboard2026');
      expect(scaffoldName(findings.static, 'a'.repeat(80))).toHaveLength(40);
      expect(scaffoldName(findings.static, '2026 report')).toBe('Wp2026Report');
      const noTitles = { ...findings.static, webPartTitle: undefined, location: { ...findings.static.location, pageUrl: undefined } } as IScriptCustomisationFinding;
      expect(scaffoldName(noTitles, '漢字')).toBe('ScriptCustomisation');
    });
  });

  describe('hostile input (A6)', () => {
    const b = generateSpfxScaffold({ script: findings.hostile, generatedAt: GENERATED_AT });

    it('sanitises the name and every path', () => {
      expect(b.name).toBe('ScriptImgSrcXOnerrorAlert1');
      b.files.forEach((f) => expect(f.path).toMatch(/^[A-Za-z0-9./-]+$/));
    });

    it('neutralises */ in TypeScript comments so no payload escapes the comment', () => {
      const ts = file(b, 'src/webparts/' + b.name.charAt(0).toLowerCase() + b.name.slice(1) + '/' + b.name + 'WebPart.ts');
      const opening = ts.indexOf('/**');
      const closing = ts.indexOf('*/', opening);
      // Exactly one block comment; its end is the one this module writes.
      expect(ts.slice(closing, closing + 4)).toBe('*/\ne');
      expect(ts.match(/\*\//g)).toHaveLength(1);
      expect(ts).toContain('* / alert(3); / *');
      // Outside the comment there is no tenant text at all.
      const code = ts.slice(0, opening) + ts.slice(closing + 2);
      expect(code).not.toMatch(/alert|evil|script>|Hostile/);
      // No line terminators other than \n can split a comment line.
      expect(ts).not.toMatch(/[\r\u2028\u2029]/);
    });

    it('JSON stays valid and carries payloads only as string values', () => {
      b.files.filter((f) => /\.json$/.test(f.path)).forEach((f) => expect(() => JSON.parse(f.content)).not.toThrow());
    });

    it('Markdown cannot open HTML, links or code fences', () => {
      ['README.md', 'REQUIREMENTS.md'].forEach((p) => {
        const md = file(b, p);
        // Every payload line sits inside a fenced block whose fence is longer than any backtick run.
        const blocks = md.match(/^(`{3,})text\n[\s\S]*?\n\1$/gm) || [];
        expect(blocks.length).toBeGreaterThan(0);
        let sawLongFence = false;
        blocks.forEach((blk) => {
          const fence = /^`+/.exec(blk)![0];
          const inner = blk.slice(fence.length + 5, blk.length - fence.length - 1);
          (inner.match(/`+/g) || []).forEach((run) => expect(run.length).toBeLessThan(fence.length));
          if (fence.length > 3) sawLongFence = true;
        });
        expect(sawLongFence).toBe(true);
        // Outside fenced blocks, no raw HTML or link syntax from the payloads.
        // Backslash-escaped punctuation is literal text in CommonMark; drop it before looking for syntax.
        const outside = md.replace(/^(`{3,})text\n[\s\S]*?\n\1$/gm, '').replace(/\\[!-/:-@[-`{-~]/g, '');
        expect(outside).not.toMatch(/<script|<img|<svg|\]\(javascript|alert\(/);
        expect(md).not.toContain('\u202e');
      });
      const req = file(b, 'REQUIREMENTS.md');
      expect(req).toContain('# Requirements: \\<\\/script\\>\\*\\/\\<img src\\=x');
    });

    it('bundleToText and bundleToJson round-trip', () => {
      const text = bundleToText(b);
      expect(textToFiles(text)).toEqual(b.files);
      const parsed = JSON.parse(bundleToJson(b));
      expect(parsed.schema).toBe('classic-to-html-pages/spfx-scaffold');
      expect(parsed.files).toEqual(b.files);
      XSS.forEach((x) => expect(text.indexOf('===== FILE ' + x)).toBe(-1));
    });
  });
});
