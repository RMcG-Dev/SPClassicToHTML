/**
 * WS-J: routeFor, and the routes end to end over the seed site fixtures (S5, S6, S7).
 */
import * as fs from 'fs';
import * as path from 'path';
import type { Disposition, IScriptCustomisationFinding, ISiteScanResult, IWorkItem } from '../../src/contracts';
import { generateHtmlStarter, generateSpfxScaffold, routeFor } from '../../src/engine/write/routes';
import { FakeProvider } from '../classic/support/fakeProvider';
import { classify, itemFor, scan } from '../classic/support/context';
import { FORBIDDEN_IN_SCRIPT, GENERATED_AT, scriptTexts } from './support';

describe('routeFor', () => {
  it.each([
    ['HtmlPageCandidate', 'html-starter'],
    ['RebuildSPFx', 'spfx-scaffold'],
    ['AutoConvert', 'none'],
    ['AssistedConvert', 'none'],
    ['Retire', 'none'],
    ['ManualReview', 'none']
  ] as Array<[Disposition, string]>)('%s -> %s', (disposition, route) => {
    expect(routeFor({ disposition })).toBe(route);
  });

  it('returns none for a missing or unexpected disposition', () => {
    expect(routeFor({ disposition: 'Other' as Disposition })).toBe('none');
    expect(routeFor(undefined as unknown as IWorkItem)).toBe('none');
  });
});

describe('routes over the seed site (S5, S6, S7)', () => {
  let result: ISiteScanResult;
  let items: IWorkItem[];
  const scriptOn = (end: string): IScriptCustomisationFinding => {
    const page = result.classicPages.filter((p) => (p.location.pageUrl || '').endsWith(end))[0];
    return result.scriptCustomisations.filter((s) => s.pageFindingId === page.id)[0];
  };
  const pageOn = (end: string): ISiteScanResult['classicPages'][0] => result.classicPages.filter((p) => (p.location.pageUrl || '').endsWith(end))[0];

  beforeAll(async () => {
    result = await scan(FakeProvider.load('seed/seed-site.json'));
    items = classify(result);
  });

  it('S5 static Script Editor -> HTML starter without data connection', () => {
    expect(routeFor(itemFor(items, '/SitePages/Seed-ScriptStatic.aspx'))).toBe('html-starter');
    const f = generateHtmlStarter({ script: scriptOn('/SitePages/Seed-ScriptStatic.aspx'), page: pageOn('/SitePages/Seed-ScriptStatic.aspx'), generatedAt: GENERATED_AT });
    expect(f.fileName).toMatch(/^seed-scriptstatic-script-editor-web-part-starter\.html$/);
    expect(f.html).not.toContain('ka-livedata-manifest');
    const doc = new DOMParser().parseFromString(f.html, 'text/html');
    scriptTexts(doc).forEach((t) => FORBIDDEN_IN_SCRIPT.forEach((re) => expect(t).not.toMatch(re)));
  });

  it('S6 REST Script Editor (lists only) -> HTML starter with the LiveData example', () => {
    expect(routeFor(itemFor(items, '/SitePages/Seed-ScriptRest.aspx'))).toBe('html-starter');
    const script = scriptOn('/SitePages/Seed-ScriptRest.aspx');
    const f = generateHtmlStarter({ script, page: pageOn('/SitePages/Seed-ScriptRest.aspx'), generatedAt: GENERATED_AT });
    expect(f.html).toContain('ka-livedata-manifest');
    expect(f.html).toContain('SeedTasks');
    expect(f.dataNotes[0].ruleId).toBe('STARTER-DATA-LIVEDATA');
    // The original script code is never copied into the starter.
    const original = fs.readFileSync(path.resolve(__dirname, '../../fixtures/classic/seed/content/s6-script-rest.html'), 'utf8');
    expect(f.html).not.toContain('getElementById("seed-tasks")');
    expect(original).toContain('getElementById("seed-tasks")');
  });

  it('S7 jQuery from code.jquery.com -> SPFx scaffold listing the library and host', () => {
    expect(routeFor(itemFor(items, '/SitePages/Seed-CEWP.aspx'))).toBe('spfx-scaffold');
    const b = generateSpfxScaffold({ script: scriptOn('/SitePages/Seed-CEWP.aspx'), page: pageOn('/SitePages/Seed-CEWP.aspx'), generatedAt: GENERATED_AT });
    expect(b.name).toMatch(/^[A-Z][A-Za-z0-9]{0,39}$/);
    expect(b.requirements.externalCalls.join('\n')).toContain('code.jquery.com');
    expect(b.requirements.externalCalls).toContain('library: jquery');
    const readme = b.files.filter((f) => f.path === 'README.md')[0].content;
    expect(readme).toContain('code.jquery.com');
  });
});
