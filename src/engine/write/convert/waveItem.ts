/**
 * Wave item helpers: target file names, the list field that holds a page's authored text, the
 * content hash an approval binds to, and buildWaveItem (page + plan -> IWaveItem). Pure.
 */
import type {
  IClassicPageFinding,
  IConversionPlan,
  IHtmlParser,
  IModernPageContent,
  IScriptCustomisationFinding,
  IWaveItem
} from '../../../contracts';
import { makeFindingId, stableHash } from '../../../contracts';
import { tryParseUrl } from '../../shared';
import { type IPageContentExtras, buildPageContentWithExtras } from './buildPageContent';

export const TARGET_SUFFIX = '-modern';
const MAX_FILE_NAME = 128;

/** Characters SharePoint does not accept in file names (plus ~ & { } for safety), and control characters. */
// eslint-disable-next-line no-control-regex
const INVALID = /["*:<>?/\\|#%~&{}\u0000-\u001f\u007f]/g;

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function lastSegment(url: string | undefined): string {
  if (!url) return '';
  const clean = url.split('?')[0].split('#')[0].replace(/\/+$/, '');
  return decodeSafe(clean.substring(clean.lastIndexOf('/') + 1));
}

/**
 * Clean a base name: invalid characters to '-', whitespace runs to '-', repeated dashes collapsed,
 * no '..', no leading or trailing dots or dashes. Whitespace becomes '-' because SharePoint names a
 * new modern page from its title that way (LiveWriteProvider.createModernPage saves the base name
 * as the page title; a title with spaces gives a file name with hyphens). The dry-run existence
 * check, the created page and the rollback manifest then all use the same name.
 */
export function sanitiseBaseName(name: string): string {
  return name
    .replace(INVALID, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[.\s-]+|[.\s-]+$/g, '');
}

/** URL slug for a blog post title: letters, digits and single dashes. */
export function slugify(title: string): string {
  return (title || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * '<original base name>-modern.aspx', safe for SharePoint (at most 128 characters).
 * Blog posts (list items such as 1_.000) use the post title slug.
 */
export function targetFileName(page: IClassicPageFinding): string {
  const isBlog = page.pageType === 'BlogPage' || page.pageType === 'DelveBlogPage';
  let base = isBlog
    ? slugify(page.title || '')
    : sanitiseBaseName(
        lastSegment(page.location.serverRelativeUrl || page.location.pageUrl).replace(/\.aspx$/i, '')
      );
  if (!base) base = 'page-' + makeFindingId('name', page.id).split(':')[1];
  const max = MAX_FILE_NAME - (TARGET_SUFFIX + '.aspx').length;
  if (base.length > max) base = base.substring(0, max).replace(/[.\s-]+$/g, '');
  return base + TARGET_SUFFIX + '.aspx';
}

export type AuthoredFieldName = 'WikiField' | 'PublishingPageContent' | 'Body';

/** List fields that hold the page's authored text, read in Phase 2 with the READ provider. */
export function collectAuthoredFields(page: IClassicPageFinding): AuthoredFieldName[] {
  switch (page.pageType) {
    case 'WikiPage':
      return ['WikiField'];
    case 'PublishingPage':
      return ['PublishingPageContent'];
    case 'BlogPage':
    case 'DelveBlogPage':
      return ['Body'];
    default:
      return [];
  }
}

/** The hash an approval binds to (IDryRunDiffEntry.contentHash). */
export function contentHashOf(content: IModernPageContent): string {
  return stableHash(JSON.stringify(content));
}

/** '<web server-relative>/SitePages' (D-037: next to the original, in the source page's web). */
export function sitePagesFolder(webUrl: string): string {
  const u = tryParseUrl(webUrl);
  return (u ? u.pathname.replace(/\/+$/, '') : '') + '/SitePages';
}

export interface IBuildWaveItemOptions {
  runId: string;
  parser: IHtmlParser;
  authoredHtml?: string;
  extras?: IPageContentExtras;
}

export function buildWaveItem(
  page: IClassicPageFinding,
  plan: IConversionPlan,
  scripts: IScriptCustomisationFinding[],
  opts: IBuildWaveItemOptions
): IWaveItem {
  const built = buildPageContentWithExtras({
    page,
    plan,
    scripts,
    runId: opts.runId,
    authoredHtml: opts.authoredHtml,
    parser: opts.parser,
    extras: opts.extras
  });
  return {
    page,
    plan,
    content: built.content,
    targetWebUrl: page.location.webUrl.replace(/\/+$/, ''),
    targetFolderServerRelativeUrl: sitePagesFolder(page.location.webUrl),
    targetFileName: targetFileName(page),
    conversionNotes: built.conversionNotes,
    unmapped: built.unmapped
  };
}
