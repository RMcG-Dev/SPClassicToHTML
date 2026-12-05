/**
 * HTML starter file for a script customisation that can become an HTML page (WS-J).
 *
 * The starter is a complete, self-contained HTML5 document (D-042: inline CSS and JS only, no
 * CDN, no library manifest). It does NOT contain the original script code (the assessment does
 * not keep it); it describes what the script did and leaves clearly marked TODOs.
 * Every tenant-derived string is escaped and only ever appears as HTML text (A6).
 */
import {
  type GenerateHtmlStarter,
  type IClassicPageFinding,
  type IHtmlStarterFile,
  type IReason,
  type IScriptCustomisationFinding,
  type IThemeTokens,
  stableHash
} from '../../../contracts';
import { contrastRatio, isHexColour } from './contrast';
import { LIVEDATA_MANIFEST_COMMENT, LIVEDATA_SCRIPT, STATIC_SCRIPT } from './starterScript';
import { displayTitle, escapeHtml, isListsOnly, kebabFromPascal, oneLine, pageFileBase, scriptRequirements, slug } from './text';

export interface IStarterColours {
  background: string;
  text: string;
  subtext: string;
  link: string;
  focus: string;
  card: string;
  border: string;
}

/** Neutral defaults; every text pair meets WCAG 2.2 AA (4.5:1) on both backgrounds. */
export const DEFAULT_STARTER_COLOURS: Readonly<IStarterColours> = Object.freeze({
  background: '#ffffff',
  text: '#1f1f1f',
  subtext: '#505050',
  link: '#0f5ea8',
  focus: '#0f5ea8',
  card: '#f5f5f5',
  border: '#8a8886'
});

const DEFAULT_FONTS = {
  body: "'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif",
  heading: "'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif",
  monospace: "Consolas, 'Courier New', monospace",
  body_size: '16px',
  heading_size: '28px'
};

/** Text pairs checked for 4.5:1 (foreground on background). */
export function starterTextPairs(c: IStarterColours): Array<{ pair: string; fg: string; bg: string }> {
  return [
    { pair: 'text on background', fg: c.text, bg: c.background },
    { pair: 'subtext on background', fg: c.subtext, bg: c.background },
    { pair: 'link on background', fg: c.link, bg: c.background },
    { pair: 'text on card', fg: c.text, bg: c.card },
    { pair: 'subtext on card', fg: c.subtext, bg: c.card },
    { pair: 'link on card', fg: c.link, bg: c.card }
  ];
}

/** A CSS font-family list from untrusted tokens: a strict character set and balanced quotes. */
function safeFont(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const v = value.trim();
  const ok =
    v.length > 0 &&
    v.length <= 200 &&
    /^[A-Za-z0-9 ,'"_.-]+$/.test(v) &&
    (v.match(/"/g) || []).length % 2 === 0 &&
    (v.match(/'/g) || []).length % 2 === 0;
  return ok ? v : fallback;
}

/** A CSS length from untrusted tokens (px, rem or em only). */
function safeSize(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^\d{1,3}(\.\d{1,2})?(px|rem|em)$/.test(value.trim()) ? value.trim() : fallback;
}

/** Colours from theme tokens when every value is valid and every text pair passes; else defaults. */
export function starterColours(tokens: IThemeTokens | undefined): { colours: IStarterColours; fromTokens: boolean; reason?: IReason } {
  if (!tokens || !tokens.semantic) return { colours: { ...DEFAULT_STARTER_COLOURS }, fromTokens: false };
  const s = tokens.semantic;
  const candidate: IStarterColours = {
    background: s.bodyBackground,
    text: s.bodyText,
    subtext: s.bodySubtext,
    link: s.link,
    focus: s.focusBorder,
    card: s.cardBackground,
    border: s.bodyDivider
  };
  const keys = Object.keys(candidate) as Array<keyof IStarterColours>;
  if (keys.some((k) => !isHexColour(candidate[k]))) {
    return {
      colours: { ...DEFAULT_STARTER_COLOURS },
      fromTokens: false,
      reason: { ruleId: 'STARTER-TODO-COLOURS', text: 'Some theme colours were not valid, so neutral accessible colours were used. Adjust the colours in the style block if needed.' }
    };
  }
  const failing = starterTextPairs(candidate).filter((p) => contrastRatio(p.fg, p.bg) < 4.5);
  if (failing.length) {
    return {
      colours: { ...DEFAULT_STARTER_COLOURS },
      fromTokens: false,
      reason: {
        ruleId: 'STARTER-TODO-COLOURS',
        text: 'The theme colours do not meet the 4.5:1 contrast ratio (' + failing.map((p) => p.pair).join(', ') + '), so neutral accessible colours were used.'
      }
    };
  }
  return { colours: candidate, fromTokens: true };
}

function cssBlock(colours: IStarterColours, tokens: IThemeTokens | undefined): string {
  const f = tokens && tokens.fonts;
  const body = safeFont(f && f.body, DEFAULT_FONTS.body);
  const heading = safeFont(f && f.heading, DEFAULT_FONTS.heading);
  const mono = safeFont(f && f.monospace, DEFAULT_FONTS.monospace);
  const bodySize = safeSize(f && f.sizes && f.sizes.medium, DEFAULT_FONTS.body_size);
  const headingSize = safeSize(f && f.sizes && f.sizes.xxLarge, DEFAULT_FONTS.heading_size);
  return `:root {
  --c2h-background: ${colours.background};
  --c2h-text: ${colours.text};
  --c2h-subtext: ${colours.subtext};
  --c2h-link: ${colours.link};
  --c2h-focus: ${colours.focus};
  --c2h-card: ${colours.card};
  --c2h-border: ${colours.border};
  --c2h-font-body: ${body};
  --c2h-font-heading: ${heading};
  --c2h-font-mono: ${mono};
  --c2h-size-body: ${bodySize};
  --c2h-size-h1: ${headingSize};
}
*, *::before, *::after { box-sizing: border-box; }
html { background: var(--c2h-background); color: var(--c2h-text); }
body { margin: 0; font-family: var(--c2h-font-body); font-size: var(--c2h-size-body); line-height: 1.5; background: var(--c2h-background); color: var(--c2h-text); }
main { max-width: 960px; margin: 0 auto; padding: 24px 16px; }
h1, h2, h3 { font-family: var(--c2h-font-heading); line-height: 1.25; }
h1 { font-size: var(--c2h-size-h1); margin: 0 0 12px; }
a { color: var(--c2h-link); }
a:focus-visible, button:focus-visible, [tabindex]:focus-visible { outline: 2px solid var(--c2h-focus); outline-offset: 2px; }
.lead, footer { color: var(--c2h-subtext); }
.card { background: var(--c2h-card); color: var(--c2h-text); border: 1px solid var(--c2h-border); border-radius: 4px; padding: 16px; margin: 16px 0; }
.card .note { color: var(--c2h-subtext); }
.notice { border-left: 4px solid var(--c2h-link); }
code { font-family: var(--c2h-font-mono); }
table { border-collapse: collapse; width: 100%; }
caption { text-align: left; font-weight: 600; padding: 4px 0; }
th, td { border: 1px solid var(--c2h-border); padding: 6px 8px; text-align: left; vertical-align: top; }
footer { max-width: 960px; margin: 0 auto; padding: 0 16px 24px; font-size: 0.875em; }
.skip { position: absolute; left: -10000px; top: auto; }
.skip:focus { position: static; display: inline-block; margin: 8px; }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }`;
}

function list(items: string[], empty: string): string {
  if (!items.length) return '<p class="note">' + escapeHtml(empty) + '</p>';
  return '<ul>\n' + items.map((i) => '  <li>' + escapeHtml(i) + '</li>').join('\n') + '\n</ul>';
}

function reasonList(items: IReason[], tag: 'ul' | 'ol'): string {
  return '<' + tag + '>\n' + items.map((r) => '  <li>' + escapeHtml(oneLine(r.text, 600)) + '</li>').join('\n') + '\n</' + tag + '>';
}

/** File name `<page base>-<carrier>-starter.html`, safe characters only. */
export function starterFileName(script: IScriptCustomisationFinding, page?: IClassicPageFinding): string {
  const pageUrl = (page && page.location && page.location.pageUrl) || script.location.pageUrl;
  const base = slug(pageFileBase(pageUrl) || (page && page.title) || script.webPartTitle, 50, 'page');
  return base + '-' + kebabFromPascal(script.carrier || 'Other') + '-starter.html';
}

function dataAndTodos(script: IScriptCustomisationFinding, reqs: ReturnType<typeof scriptRequirements>): { dataNotes: IReason[]; todos: IReason[] } {
  const p = script.profile;
  const dataNotes: IReason[] = [];
  const todos: IReason[] = [
    {
      ruleId: 'STARTER-TODO-CONTENT',
      text: 'Rebuild the page content and behaviour from the Requirements section. The original script code is not part of the assessment and was not copied.'
    }
  ];
  if (isListsOnly(script)) {
    dataNotes.push({
      ruleId: 'STARTER-DATA-LIVEDATA',
      text:
        'The original script read SharePoint list or Excel data. HTML pages cannot make network requests; instead SharePoint is described as supplying list and file data through a LiveData manifest and window.__LD_RESULTS__. This is PARTLY VERIFIED (Microsoft sharepoint-html repository) and must be checked against your tenant\'s /_html/llms.txt before use.'
    });
    dataNotes.push({
      ruleId: 'STARTER-DATA-MANIFEST',
      text:
        'A commented-out manifest example and a rendering function (renderListRows) are included. Replace {webUrl}, {listId} and the column names (internal names). Data is read as the person viewing the page and is treated as untrusted (textContent only).'
    });
    todos.push({
      ruleId: 'STARTER-TODO-LIVEDATA',
      text: 'Confirm the LiveData manifest format against /_html/llms.txt, then un-comment and complete the manifest example.'
    });
  } else if (p.kind === 'static-presentational' && !reqs.externalCalls.length && !reqs.libraries.length) {
    dataNotes.push({ ruleId: 'STARTER-DATA-NONE', text: 'No data access was found. The starter has no data connection.' });
  }
  if (p.sharePointDataScope === 'broader-rest' || p.sharePointDataScope === 'csom') {
    dataNotes.push({
      ruleId: 'STARTER-DATA-UNSUPPORTED',
      text: 'The original script used SharePoint APIs beyond list data (REST or CSOM). These calls will not work in an HTML page.'
    });
    todos.push({
      ruleId: 'STARTER-TODO-SP-API',
      text:
        'SharePoint REST or CSOM calls will not work in the HTML page sandbox (no network requests). Use only list or Excel data through the LiveData manifest, or rebuild as an SPFx web part (RebuildSPFx).'
    });
  }
  if (p.kind === 'external-service' || reqs.externalCalls.length) {
    dataNotes.push({ ruleId: 'STARTER-DATA-EXTERNAL', text: 'The original script used resources or services outside SharePoint. They cannot be reached from an HTML page.' });
    todos.push({
      ruleId: 'STARTER-TODO-EXTERNAL',
      text:
        'Calls to outside services' +
        (p.externalHosts && p.externalHosts.length ? ' (' + p.externalHosts.slice(0, 10).map((h) => oneLine(h, 100)).join(', ') + ')' : '') +
        ' will not work: the sandbox blocks network requests and external scripts. Consider rebuilding as an SPFx web part (RebuildSPFx).'
    });
  }
  if (p.kind === 'third-party-library' || reqs.libraries.length) {
    todos.push({
      ruleId: 'STARTER-TODO-LIBRARY',
      text:
        'Third-party libraries' +
        (reqs.libraries.length ? ' (' + reqs.libraries.slice(0, 10).join(', ') + ')' : '') +
        ' cannot be loaded from a CDN or another site. Replace them with plain inline code, SVG or CSS, or rebuild as an SPFx web part (RebuildSPFx). Platform library manifests are UNVERIFIED and are not used.'
    });
  }
  if (p.kind === 'unknown') {
    dataNotes.push({ ruleId: 'STARTER-DATA-UNKNOWN', text: 'What data the script used could not be determined automatically.' });
    todos.push({
      ruleId: 'STARTER-TODO-UNKNOWN',
      text: 'Review the original script in the tenant with its owner to learn what it did before rebuilding it. If it calls APIs or outside services, rebuild as an SPFx web part (RebuildSPFx).'
    });
  }
  if (script.linkedUrl) {
    todos.push({ ruleId: 'STARTER-TODO-LINKED', text: 'The script was loaded from a separate file (' + oneLine(script.linkedUrl, 200) + '). Review that file in the tenant to understand the full behaviour.' });
  }
  return { dataNotes, todos };
}

export const generateHtmlStarter: GenerateHtmlStarter = (input) => {
  const { script, page, tokens, generatedAt } = input;
  const title = displayTitle(script, page);
  const fileName = starterFileName(script, page);
  const reqs = scriptRequirements(script);
  const { dataNotes, todos } = dataAndTodos(script, reqs);
  const colourChoice = starterColours(tokens);
  if (colourChoice.reason) todos.push(colourChoice.reason);
  else if (!tokens) {
    todos.push({ ruleId: 'STARTER-TODO-THEME', text: 'Neutral accessible colours are used. Regenerate with the site theme tokens, or adjust the colours in the style block.' });
  }
  todos.push({
    ruleId: 'STARTER-TODO-REVIEW',
    text: 'Remove the Requirements, Data and To do sections, then run the HTML checks (accessibility, brand and sandbox) before uploading.'
  });
  const listsOnly = isListsOnly(script);
  const pageUrl = (page && page.location && page.location.pageUrl) || script.location.pageUrl;
  const source: Array<[string, string | undefined]> = [
    ['Carrier', script.carrier],
    ['Page', pageUrl],
    ['Web part title', script.webPartTitle],
    ['Linked file', script.linkedUrl],
    ['Site', script.location.webUrl],
    ['Finding', script.id]
  ];
  const sourceHtml = source
    .filter((s) => !!oneLine(s[1]))
    .map((s) => '  <dt>' + escapeHtml(s[0]) + '</dt><dd>' + escapeHtml(oneLine(s[1])) + '</dd>')
    .join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${cssBlock(colourChoice.colours, tokens)}
</style>
</head>
<body>
<a class="skip" href="#main">Skip to main content</a>
<main id="main">
<h1>${escapeHtml(title)}</h1>
<p class="lead">Starter HTML page generated from a classic script customisation. Replace the placeholder content, complete the To do list and remove the working sections before publishing.</p>

<section aria-labelledby="content-heading">
<h2 id="content-heading">Page content</h2>
<p id="starter-status" role="status" aria-live="polite">Loading.</p>
<div id="starter-content"></div>
</section>

<section class="card" aria-labelledby="requirements-heading">
<h2 id="requirements-heading">Requirements</h2>
<p class="note">What the original script did, as found by the assessment. The original code was not copied.</p>
<h3>What the script did</h3>
${list(reqs.whatTheScriptDid, 'Nothing was recorded.')}
<h3>Data sources</h3>
${list(reqs.dataSources, 'No SharePoint data sources were found.')}
<h3>External calls</h3>
${list(reqs.externalCalls, 'No external calls were found.')}
<h3>Third-party libraries</h3>
${list(reqs.libraries, 'No third-party libraries were found.')}
<h3>Source</h3>
<dl>
${sourceHtml}
</dl>
</section>

<section class="card notice" aria-labelledby="data-heading">
<h2 id="data-heading">Data</h2>
${dataNotes.length ? reasonList(dataNotes, 'ul') : '<p class="note">No data notes.</p>'}
</section>

<section class="card" aria-labelledby="todo-heading">
<h2 id="todo-heading">To do before publishing</h2>
${reasonList(todos, 'ol')}
</section>
</main>
<footer>
<p>Generated ${escapeHtml(oneLine(generatedAt, 40))} by Classic to HTML Pages. Keep in-tenant.</p>
</footer>
${listsOnly ? LIVEDATA_MANIFEST_COMMENT + '\n' : ''}<script>
${listsOnly ? LIVEDATA_SCRIPT : STATIC_SCRIPT}</script>
</body>
</html>
`;

  const file: IHtmlStarterFile = {
    id: 'html-starter:' + stableHash(script.id + '|' + fileName),
    sourceFindingId: script.id,
    sourcePageUrl: pageUrl,
    fileName,
    html,
    dataNotes,
    todos,
    generatedAt,
    contentHash: stableHash(html)
  };
  return file;
};
