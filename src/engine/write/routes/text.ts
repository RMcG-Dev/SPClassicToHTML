/**
 * Text helpers for the script routes (WS-J). Every string taken from a finding is untrusted
 * tenant data (A6): these helpers neutralise it for the file type it is written into.
 */
import type { IClassicPageFinding, IReason, IScriptCustomisationFinding } from '../../../contracts';
import { escapeHtml, neutraliseText } from '../../report/escape';

/** Longest single requirement line kept in generated files (characters). */
export const MAX_LINE = 300;
/** Most entries kept per requirements list. */
export const MAX_ITEMS = 40;

/** One line of plain text: control and bidi characters neutralised, line breaks collapsed, capped. */
export function oneLine(value: unknown, max: number = MAX_LINE): string {
  const s = neutraliseText(value === undefined || value === null ? '' : String(value))
    // Every line terminator JavaScript and Markdown recognise, plus tabs.
    .replace(/[\r\n\t\u0085\u2028\u2029]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s.length > max ? s.slice(0, max - 3) + '...' : s;
}

/** De-duplicated, capped list of one-line strings (empty entries dropped). */
export function cleanList(values: ReadonlyArray<unknown>, max: number = MAX_ITEMS): string[] {
  const out: string[] = [];
  values.forEach((v) => {
    const s = oneLine(v);
    if (s && out.indexOf(s) < 0 && out.length < max) out.push(s);
  });
  return out;
}

export { escapeHtml };

/**
 * Text safe inside a TypeScript or JavaScript block comment: one line, and the comment
 * terminator is broken up so the text cannot close the comment and inject code.
 */
export function commentText(value: unknown): string {
  return oneLine(value).replace(/\*\//g, '* /').replace(/\/\*/g, '/ *');
}

/**
 * Markdown inline text: every ASCII punctuation character is backslash-escaped (CommonMark allows
 * this for all of them), so the text cannot open links, images, HTML, emphasis or headings.
 */
export function markdownText(value: unknown): string {
  return oneLine(value).replace(/[!-/:-@[-`{-~]/g, (ch) => '\\' + ch);
}

/**
 * A fenced Markdown code block for a list of untrusted lines. The fence is longer than any
 * backtick run in the content, so the content cannot close it.
 */
export function markdownFence(lines: ReadonlyArray<string>): string {
  const body = lines.map((l) => oneLine(l));
  let longest = 0;
  body.forEach((l) => {
    const runs = l.match(/`+/g) || [];
    runs.forEach((r) => (longest = Math.max(longest, r.length)));
  });
  const fence = new Array(Math.max(3, longest + 1) + 1).join('`');
  return fence + 'text\n' + (body.length ? body.join('\n') : '(none found)') + '\n' + fence;
}

/** ASCII words from untrusted text (accents removed where Unicode normalisation allows). */
function asciiWords(value: string): string[] {
  const s = typeof value.normalize === 'function' ? value.normalize('NFKD') : value;
  return s
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => !!w);
}

/** kebab-case slug, ASCII letters, digits and hyphens only; fallback when nothing is left. */
export function slug(value: string | undefined, max: number, fallback: string): string {
  const words = asciiWords(value || '').map((w) => w.toLowerCase());
  let s = words.join('-');
  if (s.length > max) s = s.slice(0, max).replace(/-+$/, '');
  return s || fallback;
}

/** CamelCase split into kebab-case, for example ScriptEditorWebPart -> script-editor-web-part. */
export function kebabFromPascal(value: string): string {
  return slug(value.replace(/([a-z0-9])([A-Z])/g, '$1 $2'), 40, 'script');
}

/** PascalCase ASCII identifier (letters and digits), starting with a letter, at most max characters. */
export function pascalName(value: string | undefined, max: number, fallback: string): string {
  const words = asciiWords(value || '');
  let s = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
  if (s && !/^[A-Za-z]/.test(s)) s = 'Wp' + s;
  s = s.slice(0, max);
  return s || fallback;
}

/** Decoded last path segment of a page URL without its extension (for example 'Team-News'). */
export function pageFileBase(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const path = url.split(/[?#]/)[0];
  const last = path.split('/').filter((p) => !!p).pop();
  if (!last) return undefined;
  let decoded = last;
  try {
    decoded = decodeURIComponent(last);
  } catch {
    // Malformed escapes: keep the raw segment.
  }
  return decoded.replace(/\.[A-Za-z0-9]{1,5}$/, '');
}

/** Best human title for the page or web part that carried the script (untrusted). */
export function displayTitle(script: IScriptCustomisationFinding, page?: IClassicPageFinding): string {
  const pageUrl = (page && page.location && page.location.pageUrl) || script.location.pageUrl;
  return (
    oneLine(page && page.title, 120) ||
    oneLine(pageFileBase(pageUrl), 120) ||
    oneLine(script.webPartTitle, 120) ||
    'Script customisation'
  );
}

/** Plain-language summary of the profile kind (our own text, no tenant data). */
export function describeKind(script: IScriptCustomisationFinding): string {
  const p = script.profile;
  switch (p.kind) {
    case 'static-presentational':
      return 'Changes how the page looks (markup and styling); no data calls were found.';
    case 'sharepoint-data':
      if (p.sharePointDataScope === 'lists-only' || p.usesListsOrExcelOnly) {
        return 'Reads SharePoint list or Excel data and shows it on the page.';
      }
      if (p.sharePointDataScope === 'csom') return 'Uses the SharePoint JavaScript object model (CSOM/JSOM).';
      return 'Calls SharePoint REST endpoints beyond list data.';
    case 'external-service':
      return 'Calls one or more services outside SharePoint.';
    case 'third-party-library':
      return 'Depends on third-party script libraries.';
    default:
      return 'What the script does could not be determined automatically.';
  }
}

/** True when the original script reads only lists or Excel data (the documented LiveData route). */
export function isListsOnly(script: IScriptCustomisationFinding): boolean {
  return script.profile.sharePointDataScope === 'lists-only' || script.profile.usesListsOrExcelOnly === true;
}

export interface IScriptRequirements {
  whatTheScriptDid: string[];
  dataSources: string[];
  externalCalls: string[];
  libraries: string[];
}

/** Requirements derived from a finding (one-line, neutralised, but NOT yet escaped for output). */
export function scriptRequirements(script: IScriptCustomisationFinding): IScriptRequirements {
  const p = script.profile;
  const deps = script.dependencies || [];
  const what = [describeKind(script)].concat((p.signals || []).map((s: IReason) => s.text));
  if (script.linkedUrl) what.push('The script was loaded from a linked file: ' + script.linkedUrl);
  const dataSources: string[] = [];
  if (p.sharePointDataScope === 'lists-only' || p.usesListsOrExcelOnly) dataSources.push('SharePoint lists or Excel files (same tenant).');
  if (p.sharePointDataScope === 'broader-rest') dataSources.push('SharePoint REST endpoints beyond list data.');
  if (p.sharePointDataScope === 'csom') dataSources.push('SharePoint JavaScript object model (CSOM/JSOM).');
  deps
    .filter((d) => (d.kind === 'fetch' || d.kind === 'xhr') && d.originClass === 'same-tenant')
    .forEach((d) => dataSources.push(d.resolvedUrl || d.reference));
  const externalCalls = (p.externalHosts || []).slice();
  deps
    .filter((d) => d.originClass !== 'same-tenant' && d.kind !== 'link')
    .forEach((d) => externalCalls.push(d.kind + ': ' + (d.resolvedUrl || d.reference)));
  const libraries = (p.thirdPartyLibraries || []).slice();
  deps.filter((d) => !!d.library).forEach((d) => libraries.push(String(d.library)));
  return {
    whatTheScriptDid: cleanList(what),
    dataSources: cleanList(dataSources),
    externalCalls: cleanList(externalCalls),
    libraries: cleanList(libraries)
  };
}
