import type { ClassicPageType, IListItemRecord } from '../../../contracts';
import { LIST_TEMPLATE, MODERN_PAGE_APPLICATION_ID } from '../../shared';
import { DELVE_BLOG_FILE_TYPE, WEB_PART_PAGE_DOCUMENT_TYPE } from './constants';

/** Result of page type detection: a classic page type, or 'Modern' (not classic, never reported). */
export type DetectedPageType = ClassicPageType | 'Modern';

export interface IPageTypeDetection {
  pageType: DetectedPageType;
  /** Rule that decided, for example 'F-04 rule 2: WikiField present and not empty'. */
  rule: string;
}

function hasField(record: IListItemRecord, name: string): boolean {
  return Object.prototype.hasOwnProperty.call(record.fields, name);
}

function fieldText(record: IListItemRecord, name: string): string {
  const v = record.fields[name];
  if (v === null || v === undefined) return '';
  return String(v);
}

function notEmpty(record: IListItemRecord, name: string): boolean {
  return fieldText(record, name).trim().length > 0;
}

/**
 * Classic page type detection in exactly the PnP order (FINDINGS F-04):
 *   1 WebPartPage, 2 WikiPage, 3 BlogPage, 4 modern (skip), 5 PublishingPage,
 *   6 WikiPage (empty WikiField), 7 DelveBlogPage, 8 AspxPage.
 * Field contract (provider.ts): a missing field is absent from record.fields; an existing empty
 * field is present with null or ''. Items in a Posts list (301) that reach rule 8 are blog posts
 * with an empty body, so they are reported as BlogPage.
 */
export function detectPageType(record: IListItemRecord, listBaseTemplate?: number): IPageTypeDetection {
  if (fieldText(record, 'HTML_x0020_File_x0020_Type') === WEB_PART_PAGE_DOCUMENT_TYPE) {
    return { pageType: 'WebPartPage', rule: 'F-04 rule 1: HTML file type is SharePoint.WebPartPage.Document' };
  }
  if (hasField(record, 'WikiField') && notEmpty(record, 'WikiField')) {
    return { pageType: 'WikiPage', rule: 'F-04 rule 2: WikiField present and not empty' };
  }
  if (hasField(record, 'Body') && notEmpty(record, 'Body')) {
    return { pageType: 'BlogPage', rule: 'F-04 rule 3: Body present and not empty' };
  }
  if (fieldText(record, 'ClientSideApplicationId').toLowerCase() === MODERN_PAGE_APPLICATION_ID) {
    return { pageType: 'Modern', rule: 'F-04 rule 4: modern page application id' };
  }
  if (hasField(record, 'PublishingRollupImage') && hasField(record, 'Audience')) {
    return { pageType: 'PublishingPage', rule: 'F-04 rule 5: publishing fields exist' };
  }
  if (hasField(record, 'WikiField')) {
    return { pageType: 'WikiPage', rule: 'F-04 rule 6: WikiField exists (empty)' };
  }
  if (fieldText(record, 'File_x0020_Type').toLowerCase() === DELVE_BLOG_FILE_TYPE) {
    return { pageType: 'DelveBlogPage', rule: 'F-04 rule 7: file type pointpub' };
  }
  if (listBaseTemplate === LIST_TEMPLATE.posts) {
    return { pageType: 'BlogPage', rule: 'Posts list item with an empty body' };
  }
  return { pageType: 'AspxPage', rule: 'F-04 rule 8: no other rule matched' };
}
