/**
 * Minimal SPFx 1.24.2 web part scaffold for a script customisation that needs a rebuild (WS-J).
 *
 * The bundle is a set of text files for a developer to start from. It holds no original script
 * code (the assessment does not keep it); it records what the script did, which data it used and
 * which outside calls it made, with TODO comments. Untrusted text is neutralised for each file
 * type: JSON through JSON.stringify, TypeScript only inside block comments with the terminator
 * broken up, Markdown escaped or fenced. No zip library: bundleToText gives one download.
 */
import {
  type GenerateSpfxScaffold,
  type IReason,
  type IScriptCustomisationFinding,
  type ISpfxScaffoldBundle,
  stableHash
} from '../../../contracts';
import { commentText, displayTitle, isListsOnly, markdownFence, markdownText, oneLine, pascalName, scriptRequirements, slug } from './text';

/** Versions matching this repository's package.json (a test checks they stay in step). */
export const SCAFFOLD_SPFX_VERSION = '1.24.2';
export const SCAFFOLD_REACT_VERSION = '18.3.1';

/** A GUID-shaped (version 4 layout) placeholder derived deterministically from a seed. */
export function placeholderGuid(seed: string): string {
  const hex = [1, 2, 3, 4].map((i) => stableHash(seed + '|' + i)).join('');
  const variant = '89ab'.charAt(parseInt(hex.charAt(16), 16) % 4);
  return (
    hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-4' + hex.slice(13, 16) + '-' + variant + hex.slice(17, 20) + '-' + hex.slice(20, 32)
  );
}

/** Suggested web part name: PascalCase ASCII, at most 40 characters (page title, page file name, web part title). */
export function scaffoldName(script: IScriptCustomisationFinding, pageTitle?: string): string {
  const candidates = [pageTitle, displayTitle(script)];
  for (const c of candidates) {
    const n = pascalName(c, 40, '');
    if (n) return n;
  }
  return 'ScriptReplacement';
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n';
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function securityNotes(script: IScriptCustomisationFinding, externalCalls: string[]): IReason[] {
  const notes: IReason[] = [
    { ruleId: 'SPFX-SEC-NO-EVAL', text: 'Do not use eval, new Function, string timers or innerHTML with data; write text with textContent or React.' },
    { ruleId: 'SPFX-SEC-CSP', text: 'Assume a strict Content Security Policy: bundle every library with the solution instead of loading scripts from a CDN at run time.' },
    { ruleId: 'SPFX-SEC-HTTP', text: 'Call SharePoint with SPHttpClient and Entra-protected APIs with AadHttpClient; never handle tokens or secrets in code.' },
    { ruleId: 'SPFX-SEC-PERMISSIONS', text: 'Request only the API permissions the web part needs (webApiPermissionRequests), and record each one for the administrator to approve.' },
    { ruleId: 'SPFX-SEC-UNTRUSTED', text: 'Treat all list, file and service data as untrusted: validate and escape it before display.' }
  ];
  if (externalCalls.length) {
    notes.push({ ruleId: 'SPFX-EXTERNAL', text: 'The original script called outside services. Confirm each one is still needed and approved, and how it authenticates.' });
  }
  if (script.profile.kind === 'unknown') {
    notes.push({ ruleId: 'SPFX-UNKNOWN', text: 'What the script did could not be determined automatically. Review it with its owner before rebuilding.' });
  }
  notes.push({ ruleId: 'SPFX-GUID-PLACEHOLDER', text: 'The solution and component ids are placeholders derived from the finding id. Replace them with new GUIDs before you deploy.' });
  return notes;
}

function webPartTs(name: string, title: string, script: IScriptCustomisationFinding, reqs: ReturnType<typeof scriptRequirements>): string {
  const bullet = (s: string): string => ' *   - ' + commentText(s);
  const section = (heading: string, items: string[]): string[] =>
    [' * ' + heading + ':'].concat(items.length ? items.map(bullet) : [' *   (none found)']);
  const lines = [
    "import { Version } from '@microsoft/sp-core-library';",
    "import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';",
    "// TODO: import { SPHttpClient } from '@microsoft/sp-http'; when the web part reads SharePoint data.",
    '',
    '/**',
    ' * Replacement for a classic script customisation.',
    ' * Source page: ' + commentText(title),
    ' * Carrier: ' + commentText(script.carrier),
    ' *',
    ' * The original script code was not copied. Rebuild the behaviour from this list',
    ' * (also in REQUIREMENTS.md).',
    ' *'
  ]
    .concat(section('What the script did', reqs.whatTheScriptDid))
    .concat(section('Data sources', reqs.dataSources))
    .concat(section('External calls', reqs.externalCalls))
    .concat(section('Third-party libraries', reqs.libraries))
    .concat([
      ' */',
      'export interface I' + name + 'WebPartProps {',
      '  description: string;',
      '}',
      '',
      'export default class ' + name + 'WebPart extends BaseClientSideWebPart<I' + name + 'WebPartProps> {',
      '  public render(): void {',
      "    this.domElement.textContent = '';",
      "    const heading = document.createElement('h2');",
      "    heading.textContent = '" + name + "';",
      '    this.domElement.appendChild(heading);',
      "    const status = document.createElement('p');",
      "    status.textContent = 'TODO: rebuild the original behaviour (see REQUIREMENTS.md).';",
      '    this.domElement.appendChild(status);',
      isListsOnly(script)
        ? '    // TODO: read the list data with this.context.spHttpClient (SPHttpClient.configurations.v1).'
        : '    // TODO: load data only through SPHttpClient (SharePoint) or AadHttpClient (Entra-protected APIs).',
      '    // TODO: write text with textContent (or React); never set innerHTML from data.',
      '  }',
      '',
      '  protected get dataVersion(): Version {',
      "    return Version.parse('1.0');",
      '  }',
      '}',
      ''
    ]);
  return lines.join('\n');
}

function requirementsMd(title: string, script: IScriptCustomisationFinding, reqs: ReturnType<typeof scriptRequirements>, notes: IReason[]): string {
  const pageUrl = script.location.pageUrl;
  return [
    '# Requirements: ' + markdownText(title),
    '',
    'Keep in-tenant. Generated by Classic to HTML Pages from a classic script customisation. The original script code was not copied.',
    '',
    '## Source',
    '',
    markdownFence(
      [
        'Carrier: ' + script.carrier,
        pageUrl ? 'Page: ' + pageUrl : '',
        script.webPartTitle ? 'Web part title: ' + script.webPartTitle : '',
        script.linkedUrl ? 'Linked file: ' + script.linkedUrl : '',
        'Finding: ' + script.id
      ].filter((l) => !!l)
    ),
    '',
    '## What the script did',
    '',
    markdownFence(reqs.whatTheScriptDid),
    '',
    '## Data sources',
    '',
    markdownFence(reqs.dataSources),
    '',
    '## External calls',
    '',
    markdownFence(reqs.externalCalls),
    '',
    '## Third-party libraries',
    '',
    markdownFence(reqs.libraries),
    '',
    '## Notes',
    '',
    notes.map((n) => '- ' + n.text).join('\n'),
    ''
  ].join('\n');
}

function readmeMd(name: string, title: string, script: IScriptCustomisationFinding, reqs: ReturnType<typeof scriptRequirements>, notes: IReason[]): string {
  return [
    '# ' + name + ' (SPFx ' + SCAFFOLD_SPFX_VERSION + ' starter)',
    '',
    'A minimal SharePoint Framework web part to replace a classic script customisation on: ' + markdownText(title) + '.',
    '',
    '> Starting point only. It builds an empty web part with TODO comments; the behaviour still has to be written. Keep in-tenant.',
    '',
    '## What the script did',
    '',
    markdownFence(reqs.whatTheScriptDid),
    '',
    '## Data sources',
    '',
    markdownFence(reqs.dataSources),
    '',
    '## External calls',
    '',
    markdownFence(reqs.externalCalls),
    '',
    '## Security notes',
    '',
    notes.map((n) => '- ' + n.text).join('\n'),
    '',
    '## Getting started',
    '',
    '1. Replace the placeholder GUIDs in config/package-solution.json and the web part manifest.',
    '2. Run npm install, then npm run build (Node 22.14 or later).',
    '3. Rebuild the behaviour listed in REQUIREMENTS.md and test on a development site first.',
    ''
  ].join('\n');
}

export const generateSpfxScaffold: GenerateSpfxScaffold = (input) => {
  const { script, page, generatedAt } = input;
  const title = displayTitle(script, page);
  const name = scaffoldName(script, page && page.title);
  const folder = lowerFirst(name);
  const kebab = slug(name.replace(/([a-z0-9])([A-Z])/g, '$1 $2'), 60, 'script-replacement');
  const solutionId = placeholderGuid('solution|' + script.id);
  const featureId = placeholderGuid('feature|' + script.id);
  const componentId = placeholderGuid('component|' + script.id);
  const reqs = scriptRequirements(script);
  const notes = securityNotes(script, reqs.externalCalls);
  const sp = SCAFFOLD_SPFX_VERSION;

  const packageJson = {
    name: kebab + '-webpart',
    version: '0.0.1',
    private: true,
    engines: { node: '>=22.14.0 <23.0.0 || >=24.0.0 <25.0.0 || >=26.0.0 <27.0.0' },
    scripts: {
      build: 'heft test --clean --production && heft package-solution --production',
      start: 'heft start --clean',
      clean: 'heft clean'
    },
    dependencies: {
      '@microsoft/sp-core-library': sp,
      '@microsoft/sp-http': sp,
      '@microsoft/sp-property-pane': sp,
      '@microsoft/sp-webpart-base': sp,
      react: SCAFFOLD_REACT_VERSION,
      'react-dom': SCAFFOLD_REACT_VERSION,
      tslib: '2.3.1'
    },
    devDependencies: {
      '@microsoft/eslint-config-spfx': sp,
      '@microsoft/eslint-plugin-spfx': sp,
      '@microsoft/sp-module-interfaces': sp,
      '@microsoft/spfx-heft-plugins': sp,
      '@microsoft/spfx-web-build-rig': sp,
      '@rushstack/heft': '1.3.2',
      '@types/react': '18.2.79',
      '@types/react-dom': '18.2.25',
      eslint: '9.37.0',
      typescript: '~5.8.0'
    }
  };

  const packageSolution = {
    $schema: 'https://developer.microsoft.com/json-schemas/spfx-build/package-solution.schema.json',
    solution: {
      name: kebab + '-client-side-solution',
      id: solutionId,
      version: '1.0.0.0',
      includeClientSideAssets: true,
      skipFeatureDeployment: true,
      developer: { name: '', websiteUrl: '', privacyUrl: '', termsOfUseUrl: '', mpnId: 'Undefined-' + sp },
      metadata: {
        shortDescription: { default: oneLine('Replacement for a classic script customisation: ' + title, 200) },
        longDescription: { default: 'Placeholder ids: replace solution.id, the feature id and the web part id with new GUIDs before deployment.' },
        screenshotPaths: [],
        videoUrl: '',
        categories: []
      },
      features: [
        {
          title: kebab + ' Feature',
          description: 'Activates the ' + name + ' web part.',
          id: featureId,
          version: '1.0.0.0'
        }
      ]
    },
    paths: { zippedPackage: 'solution/' + kebab + '.sppkg' }
  };

  const manifest = {
    $schema: 'https://developer.microsoft.com/json-schemas/spfx/client-side-web-part-manifest.schema.json',
    id: componentId,
    alias: name + 'WebPart',
    componentType: 'WebPart',
    version: '*',
    manifestVersion: 2,
    supportedHosts: ['SharePointWebPart'],
    supportsThemeVariants: true,
    preconfiguredEntries: [
      {
        groupId: '5c03119e-3074-46fd-976b-c60198311f70',
        group: { default: 'Advanced' },
        title: { default: oneLine(title, 100) },
        description: { default: 'Replacement for a classic script customisation (TODO: describe it).' },
        officeFabricIconFontName: 'Code',
        properties: { description: '' }
      }
    ]
  };

  const config = {
    $schema: 'https://developer.microsoft.com/json-schemas/spfx-build/config.2.0.schema.json',
    version: '2.0',
    bundles: {
      [kebab + '-web-part']: {
        components: [
          {
            entrypoint: './lib/webparts/' + folder + '/' + name + 'WebPart.js',
            manifest: './src/webparts/' + folder + '/' + name + 'WebPart.manifest.json'
          }
        ]
      }
    },
    externals: {},
    localizedResources: {}
  };

  const files: ISpfxScaffoldBundle['files'] = [
    { path: 'package.json', content: json(packageJson) },
    { path: 'config/package-solution.json', content: json(packageSolution) },
    { path: 'config/config.json', content: json(config) },
    { path: 'config/rig.json', content: json({ $schema: 'https://developer.microsoft.com/json-schemas/rig-package/rig.schema.json', rigPackageName: '@microsoft/spfx-web-build-rig' }) },
    {
      path: 'tsconfig.json',
      content: json({ extends: './node_modules/@microsoft/spfx-web-build-rig/profiles/default/tsconfig-base.json', compilerOptions: { lib: ['dom', 'dom.iterable', 'es2017'] } })
    },
    { path: 'src/webparts/' + folder + '/' + name + 'WebPart.ts', content: webPartTs(name, title, script, reqs) },
    { path: 'src/webparts/' + folder + '/' + name + 'WebPart.manifest.json', content: json(manifest) },
    { path: 'README.md', content: readmeMd(name, title, script, reqs, notes) },
    { path: 'REQUIREMENTS.md', content: requirementsMd(title, script, reqs, notes) },
    { path: '.gitignore', content: ['node_modules', 'lib', 'lib-commonjs', 'dist', 'temp', 'release', 'solution', '*.sppkg', '.heft', ''].join('\n') }
  ];

  return {
    id: 'spfx-scaffold:' + stableHash(script.id + '|' + name),
    sourceFindingId: script.id,
    sourcePageUrl: (page && page.location && page.location.pageUrl) || script.location.pageUrl,
    name,
    files,
    requirements: {
      whatTheScriptDid: reqs.whatTheScriptDid,
      dataSources: reqs.dataSources,
      externalCalls: reqs.externalCalls.concat(reqs.libraries.map((l) => 'library: ' + l)),
      notes
    },
    generatedAt
  };
};

/** The bundle as JSON (for download). */
export function bundleToJson(bundle: ISpfxScaffoldBundle): string {
  return JSON.stringify({ schema: 'classic-to-html-pages/spfx-scaffold', ...bundle }, null, 2) + '\n';
}

/**
 * The bundle as one text file. Each file starts with a separator line that names the path and
 * the number of lines that follow, so the text splits back into files unambiguously.
 */
export function bundleToText(bundle: ISpfxScaffoldBundle): string {
  const out: string[] = [
    '# SPFx scaffold: ' + bundle.name + ' (' + bundle.files.length + ' files). Keep in-tenant.',
    '# Each file starts with a line "===== FILE <path> (<n> lines) =====" followed by exactly n lines.',
    ''
  ];
  bundle.files.forEach((f) => {
    const content = f.content.replace(/\r\n?/g, '\n').replace(/\n$/, '');
    const lines = content.split('\n');
    out.push('===== FILE ' + f.path + ' (' + lines.length + ' lines) =====');
    lines.forEach((l) => out.push(l));
  });
  out.push('===== END =====', '');
  return out.join('\n');
}

/** Splits bundleToText output back into files (used by tests and by anyone unpacking by script). */
export function textToFiles(text: string): { path: string; content: string }[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const files: { path: string; content: string }[] = [];
  let i = 0;
  while (i < lines.length) {
    const m = /^===== FILE (.+) \((\d+) lines\) =====$/.exec(lines[i]);
    if (m) {
      const n = parseInt(m[2], 10);
      files.push({ path: m[1], content: lines.slice(i + 1, i + 1 + n).join('\n') + '\n' });
      i += n + 1;
    } else {
      i++;
    }
  }
  return files;
}
