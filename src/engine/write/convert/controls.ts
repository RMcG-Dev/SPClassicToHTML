/**
 * Builders for the only controls Round 2 emits (D-034): Text, Image, List (also libraries) and
 * Quick Links. Property sets follow PnP Framework webpartmapping.xml (FINDINGS F-07); Microsoft does
 * not document web part property schemas. Every string placed in Text HTML is escaped here.
 */
import type {
  CanvasColumnFactor,
  ICanvasTextControl,
  ICanvasWebPartControl,
  ModernSectionLayout
} from '../../../contracts';
import { escapeHtml } from '../../report/escape';
import { tryParseUrl } from '../../shared';
import { escapeTextForCanvas } from './sanitise';

/** Well-known modern web part ids (FINDINGS F-07). */
export const WEB_PART_IDS = {
  image: 'd1d91016-032f-456d-98a4-721247c305e8',
  quickLinks: 'c70391ea-0b10-4ee9-b2b4-006d3fcad0cd',
  list: 'f92bf067-bc19-489e-a556-7fe95f508720'
} as const;

/**
 * Column factors (twelfths) per section layout, following PnP naming (F-07): the 'Left'/'Right'
 * suffix on TwoColumn names the WIDE column (TwoColumnLeft = 8+4, TwoColumnRight = 4+8, as in
 * src/engine/convert/layouts.ts mainColumnIndex); OneThirdLeftColumn = 4+8, OneThirdRightColumn =
 * 8+4 (the Graph example uses oneThirdRightColumn with widths 8 and 4). FullWidth is factor 0.
 * Vertical is not generated (its JSON is unverified); the converter emits it as an extra
 * one-column section with a note.
 */
export const LAYOUT_FACTORS: Readonly<Record<ModernSectionLayout, CanvasColumnFactor[]>> = {
  OneColumn: [12],
  TwoColumn: [6, 6],
  ThreeColumn: [4, 4, 4],
  TwoColumnLeft: [8, 4],
  TwoColumnRight: [4, 8],
  OneThirdLeftColumn: [4, 8],
  OneThirdRightColumn: [8, 4],
  FullWidth: [0],
  Vertical: [12]
};

export function textControl(html: string): ICanvasTextControl {
  return { type: 'text', html };
}

/** A visible placeholder paragraph: 'Not converted: <message>'. message is escaped. */
export function placeholderControl(message: string): ICanvasTextControl {
  return textControl('<p><strong>Not converted:</strong> ' + escapeTextForCanvas(message) + '</p>');
}

/** Server-relative path of an absolute URL (images and lists on this tenant). */
export function serverRelativeOf(url: string): string {
  const u = tryParseUrl(url);
  return u ? u.pathname : url;
}

/** Image web part that re-references (does not copy) a same-tenant image. */
export function imageControl(url: string, altText: string, captionText?: string): ICanvasWebPartControl {
  const source = serverRelativeOf(url);
  return {
    type: 'webpart',
    webPartId: WEB_PART_IDS.image,
    name: 'Image',
    title: 'Image',
    properties: {
      imageSourceType: 2,
      imageSource: source,
      altText: altText || '',
      captionText: captionText || ''
    },
    serverProcessedContent: {
      imageSources: { imageSource: source },
      searchablePlainTexts: { captionText: captionText || '' }
    }
  };
}

export interface IListTarget {
  listId: string;
  title: string;
  isDocumentLibrary: boolean;
  /** Server-relative list URL, when known. */
  serverRelativeUrl?: string;
  /** Web-relative list URL beginning with '/', when known. */
  webRelativeUrl?: string;
  viewId?: string;
}

/** List web part (also used for document libraries, isDocumentLibrary true). */
export function listControl(t: IListTarget): ICanvasWebPartControl {
  const properties: Record<string, unknown> = {
    isDocumentLibrary: t.isDocumentLibrary,
    selectedListId: t.listId,
    listTitle: t.title,
    hideCommandBar: false
  };
  if (t.serverRelativeUrl) properties.selectedListUrl = t.serverRelativeUrl;
  if (t.webRelativeUrl) properties.webRelativeListUrl = t.webRelativeUrl;
  if (t.viewId) properties.selectedViewId = t.viewId;
  return {
    type: 'webpart',
    webPartId: WEB_PART_IDS.list,
    name: t.isDocumentLibrary ? 'Document library' : 'List',
    title: t.title,
    properties
  };
}

export interface IQuickLink {
  title: string;
  /** Checked absolute or mailto URL. */
  url: string;
}

/** Quick Links web part in the plain 'List' layout. Titles and URLs are data, never HTML. */
export function quickLinksControl(
  title: string,
  links: IQuickLink[],
  baseUrl: string
): ICanvasWebPartControl {
  const searchable: Record<string, string> = { title };
  const linkMap: Record<string, string> = { baseUrl };
  const items = links.map((l, i) => {
    searchable['items[' + i + '].title'] = l.title;
    linkMap['items[' + i + '].sourceItem.url'] = l.url;
    return {
      sourceItem: { itemType: 2, fileExtension: '', progId: '' },
      thumbnailType: 3,
      id: i + 1,
      description: '',
      altText: ''
    };
  });
  return {
    type: 'webpart',
    webPartId: WEB_PART_IDS.quickLinks,
    name: 'Quick links',
    title,
    properties: {
      items,
      isMigrated: true,
      layoutId: 'List',
      shouldShowThumbnail: true,
      hideWebPartWhenEmpty: true,
      dataProviderId: 'QuickLinks',
      listLayoutOptions: { showDescription: false, showIcon: true },
      imageWidth: 100
    },
    serverProcessedContent: { searchablePlainTexts: searchable, links: linkMap }
  };
}

/** Text list of links (used when Quick Links is not the planned target). */
export function linkListControl(heading: string | undefined, links: IQuickLink[]): ICanvasTextControl {
  const items = links
    .map(
      (l) => '<li><a href="' + escapeHtml(l.url) + '">' + escapeTextForCanvas(l.title || l.url) + '</a></li>'
    )
    .join('');
  return textControl(
    (heading ? '<h3>' + escapeTextForCanvas(heading) + '</h3>' : '') + '<ul>' + items + '</ul>'
  );
}
