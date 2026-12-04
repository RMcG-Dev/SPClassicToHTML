/**
 * Classic layout to modern section mapping (dry-run plan only).
 * A section skeleton is a list of sections, each with a role so zones can be placed.
 */
import type { ModernSectionLayout } from '../../contracts';

export type SectionRole = 'header' | 'body' | 'footer';

export interface ISectionSkeleton {
  role: SectionRole;
  layout: ModernSectionLayout;
}

/** Number of columns in each modern section layout. */
export const LAYOUT_COLUMN_COUNT: Readonly<Record<ModernSectionLayout, number>> = {
  OneColumn: 1,
  TwoColumn: 2,
  ThreeColumn: 3,
  TwoColumnLeft: 2,
  TwoColumnRight: 2,
  OneThirdLeftColumn: 2,
  OneThirdRightColumn: 2,
  FullWidth: 1,
  Vertical: 1
};

function sk(role: SectionRole, layout: ModernSectionLayout): ISectionSkeleton {
  return { role, layout };
}

/**
 * Wiki page layouts (the Add-PnPWikiPage -Layout names, normalised: lower case, letters only).
 * A sidebar layout maps to a wide main column with a narrow right column.
 */
export const WIKI_LAYOUTS: Readonly<Record<string, ISectionSkeleton[]>> = {
  onecolumn: [sk('body', 'OneColumn')],
  onecolumnsidebar: [sk('body', 'TwoColumnLeft')],
  twocolumns: [sk('body', 'TwoColumn')],
  twocolumnsheader: [sk('header', 'OneColumn'), sk('body', 'TwoColumn')],
  twocolumnsheaderfooter: [sk('header', 'OneColumn'), sk('body', 'TwoColumn'), sk('footer', 'OneColumn')],
  threecolumns: [sk('body', 'ThreeColumn')],
  threecolumnsheader: [sk('header', 'OneColumn'), sk('body', 'ThreeColumn')],
  threecolumnsheaderfooter: [sk('header', 'OneColumn'), sk('body', 'ThreeColumn'), sk('footer', 'OneColumn')]
};

/**
 * Keyword fallback for wiki layout hints not in WIKI_LAYOUTS, for example
 * 'two columns with header and footer'. Returns undefined when no column count is found.
 */
export function parseWikiLayout(normalised: string): ISectionSkeleton[] | undefined {
  const n = normalised || '';
  let body: ModernSectionLayout | undefined;
  if (/three|3col/.test(n)) body = 'ThreeColumn';
  else if (/two|2col/.test(n)) body = 'TwoColumn';
  else if (/one|1col|single/.test(n)) body = /sidebar/.test(n) ? 'TwoColumnLeft' : 'OneColumn';
  if (!body) return undefined;
  const out: ISectionSkeleton[] = [];
  if (/header/.test(n)) out.push(sk('header', 'OneColumn'));
  out.push(sk('body', body));
  if (/footer/.test(n)) out.push(sk('footer', 'OneColumn'));
  return out;
}

/**
 * Out-of-the-box publishing page layouts (FINDINGS F-04, PnP Constants), normalised.
 * ArticleLeft has the page image on the left; ArticleRight on the right; ArticleLinks has a links column on the right.
 */
export const PUBLISHING_LAYOUTS: Readonly<Record<string, ISectionSkeleton[]>> = {
  articleleft: [sk('body', 'OneThirdLeftColumn')],
  articleright: [sk('body', 'OneThirdRightColumn')],
  articlelinks: [sk('body', 'OneThirdRightColumn')],
  welcomelinks: [sk('header', 'OneColumn'), sk('body', 'TwoColumn')],
  welcomesplash: [sk('header', 'OneColumn'), sk('body', 'TwoColumn')],
  blankwebpartpage: [sk('header', 'OneColumn'), sk('body', 'ThreeColumn'), sk('footer', 'OneColumn')],
  projectpage: [sk('header', 'OneColumn'), sk('body', 'TwoColumnLeft')],
  pagefromdoclayout: [sk('body', 'OneColumn')],
  enterprisewiki: [sk('body', 'OneColumn')]
};

/** Normalise a layout hint or layout file name: 'ArticleLeft.aspx' -> 'articleleft'. */
export function normaliseLayoutName(name: string | undefined): string {
  if (!name) return '';
  let n = name.split('?')[0];
  const slash = n.lastIndexOf('/');
  if (slash >= 0) n = n.substring(slash + 1);
  n = n.replace(/\.aspx$/i, '');
  return n.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export type ZonePosition = { role: SectionRole; column: 'left' | 'middle' | 'right' | 'any' };

/**
 * Place a web part zone. Web part page zones: Header, LeftColumn, MiddleColumn, RightColumn, Footer
 * (plus Body/Row/Main). Publishing zones vary (TopZone, CenterLeftColumn, RightColumnZone ...), so the
 * placement is by keyword.
 */
export function placeZone(zoneId: string | undefined): ZonePosition {
  const z = (zoneId || '').toLowerCase();
  if (/header|titlebar|^top(zone)?$/.test(z)) return { role: 'header', column: 'any' };
  if (/footer|bottom/.test(z)) return { role: 'footer', column: 'any' };
  if (/left/.test(z)) return { role: 'body', column: 'left' };
  if (/right/.test(z)) return { role: 'body', column: 'right' };
  if (/middle|center|centre/.test(z)) return { role: 'body', column: 'middle' };
  return { role: 'body', column: 'any' };
}

/** Body layout for a web part page from the body columns actually used. */
export function bodyLayoutForColumns(cols: {
  left: boolean;
  middle: boolean;
  right: boolean;
}): ModernSectionLayout {
  const n = (cols.left ? 1 : 0) + (cols.middle ? 1 : 0) + (cols.right ? 1 : 0);
  if (n >= 3) return 'ThreeColumn';
  if (n === 2) return 'TwoColumn';
  return 'OneColumn';
}

/** Layouts whose wide (main) column is on the right. */
const MAIN_COLUMN_RIGHT: ReadonlyArray<ModernSectionLayout> = ['TwoColumnRight', 'OneThirdLeftColumn'];

/** Index of the main (widest, or first) column of a layout. */
export function mainColumnIndex(layout: ModernSectionLayout): number {
  return MAIN_COLUMN_RIGHT.indexOf(layout) >= 0 ? 1 : 0;
}

/** Column index for a body column hint within a layout. Unplaced and centre content goes to the main column. */
export function columnIndex(column: ZonePosition['column'], layout: ModernSectionLayout): number {
  const count = LAYOUT_COLUMN_COUNT[layout] || 1;
  if (count <= 1) return 0;
  if (column === 'right') return count - 1;
  if (column === 'left') return 0;
  if (column === 'middle' && count >= 3) return 1;
  return mainColumnIndex(layout);
}
