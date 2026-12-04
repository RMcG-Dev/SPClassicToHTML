import type { IPersonRef } from '../../../contracts';
import { isWithinSite, normaliseSiteUrl, originOf } from '../../shared';
import { extensionOf } from '../filters';
import { personFieldValue } from '../listFields';
import { utf8ByteLength } from '../text';
import type { IMockList, IMockListItem, IMockSite, IMockTenant, IMockWeb, MockFieldValue } from './types';

/**
 * Pure lookups over an IMockTenant, shared by MockProvider and the fake REST server
 * used in tests/contract, so both providers see exactly the same data.
 */

/** Default effective permissions when a web does not specify them (owner on a NoScript site). */
export const DEFAULT_MOCK_PERMISSIONS = { manageWeb: true, addAndCustomizePages: false };

export interface IWebLocation {
  site: IMockSite;
  web: IMockWeb;
  /** True for the site's root web. */
  isRoot: boolean;
  /** Parent web, undefined for the root web. */
  parent?: IMockWeb;
}

/** All webs of a site, root first, depth-first. */
export function websOfSite(site: IMockSite): IWebLocation[] {
  const out: IWebLocation[] = [];
  const walk = (web: IMockWeb, parent: IMockWeb | undefined): void => {
    out.push({ site, web, isRoot: parent === undefined, parent });
    (web.webs || []).forEach((w) => walk(w, web));
  };
  walk(site.rootWeb, undefined);
  return out;
}

/** The site collection that contains a URL (longest matching site URL). */
export function findSiteFor(tenant: IMockTenant, url: string): IMockSite | undefined {
  let best: IMockSite | undefined;
  tenant.sites.forEach((s) => {
    if (isWithinSite(url, s.url) && (!best || s.url.length > best.url.length)) best = s;
  });
  return best;
}

/** The web whose URL equals `url` (normalised), if any. */
export function findWeb(tenant: IMockTenant, url: string): IWebLocation | undefined {
  const site = findSiteFor(tenant, url);
  if (!site) return undefined;
  const target = normaliseSiteUrl(url);
  let found: IWebLocation | undefined;
  websOfSite(site).forEach((loc) => {
    if (!found && normaliseSiteUrl(loc.web.url) === target) found = loc;
  });
  return found;
}

/** Server-relative path of a URL ('/' for a host root). */
export function serverRelativeOf(url: string): string {
  try {
    const p = new URL(url).pathname.replace(/\/+$/, '');
    return p === '' ? '/' : p;
  } catch {
    return url;
  }
}

/** True when the site is access-denied by data or by fault injection. */
export function isSiteDenied(site: IMockSite, deniedUrls: string[] | undefined): boolean {
  if (site.accessDenied) return true;
  return (deniedUrls || []).some((u) => normaliseSiteUrl(u) === normaliseSiteUrl(site.url));
}

export function fileRefOf(list: IMockList, item: IMockListItem): string {
  return list.rootFolderServerRelativeUrl.replace(/\/+$/, '') + '/' + item.fileLeafRef;
}

export function fileTypeOf(item: IMockListItem): string | undefined {
  const ext = extensionOf(item.fileLeafRef);
  return ext === '' ? undefined : ext;
}

export function sizeOf(item: IMockListItem): number {
  return item.sizeBytes !== undefined ? item.sizeBytes : utf8ByteLength(item.text || '');
}

/** True when the field exists on the list (standard fields always exist). */
export function listHasField(list: IMockList, name: string, standard: ReadonlyArray<string>): boolean {
  return standard.indexOf(name) >= 0 || list.fields.indexOf(name) >= 0;
}

/** Value of an existing field for an item, using the same flattening as LiveProvider. */
export function itemFieldValue(list: IMockList, item: IMockListItem, name: string): MockFieldValue {
  switch (name) {
    case 'FileRef':
      return fileRefOf(list, item);
    case 'FileLeafRef':
      return item.fileLeafRef;
    case 'File_x0020_Type':
      return fileTypeOf(item) || null;
    case 'ContentTypeId':
      return item.contentTypeId === undefined ? null : item.contentTypeId;
    case 'Title':
      return item.title === undefined ? null : item.title;
    case 'Author':
      return personFieldValue(item.author);
    case 'Editor':
      return personFieldValue(item.editor);
    case 'Created':
      return item.created === undefined ? null : item.created;
    case 'Modified':
      return item.modified === undefined ? null : item.modified;
    default: {
      const fields = item.fields || {};
      const v = fields[name];
      return v === undefined ? null : v;
    }
  }
}

/** One entry of the derived search index. DocIds are assigned in tenant order from 1. */
export interface IMockSearchEntry {
  docId: number;
  contentclass: 'STS_Site' | 'STS_Web' | 'STS_ListItem_DocumentLibrary';
  path: string;
  siteUrl: string;
  webUrl: string;
  title?: string;
  /** WebTemplate managed property (template name without configuration). */
  webTemplate?: string;
  siteId: string;
  webId: string;
  fileExtension?: string;
  contentTypeId?: string;
  author?: IPersonRef;
  editor?: IPersonRef;
  modified?: string;
  size?: number;
}

/**
 * Derive the search index from the tenant: one STS_Site entry per site, one STS_Web per
 * subweb and one entry per file. Access-denied sites (security trimming) and NoCrawl
 * sites, webs and lists are excluded, as SharePoint search would.
 */
export function deriveSearchIndex(tenant: IMockTenant, deniedUrls?: string[]): IMockSearchEntry[] {
  const out: IMockSearchEntry[] = [];
  let docId = 0;
  tenant.sites.forEach((site) => {
    if (site.noCrawl || isSiteDenied(site, deniedUrls)) return;
    websOfSite(site).forEach((loc) => {
      if (loc.web.noCrawl) return;
      const template = loc.web.webTemplate.split('#')[0];
      out.push({
        docId: ++docId,
        contentclass: loc.isRoot ? 'STS_Site' : 'STS_Web',
        path: loc.web.url,
        siteUrl: site.url,
        webUrl: loc.web.url,
        title: loc.web.title,
        webTemplate: template,
        siteId: site.id,
        webId: loc.web.id
      });
      const origin = originOf(loc.web.url) || '';
      loc.web.lists.forEach((list) => {
        if (list.noCrawl) return;
        list.items.forEach((item) => {
          out.push({
            docId: ++docId,
            contentclass: 'STS_ListItem_DocumentLibrary',
            path: origin + fileRefOf(list, item),
            siteUrl: site.url,
            webUrl: loc.web.url,
            title: item.title,
            siteId: site.id,
            webId: loc.web.id,
            fileExtension: fileTypeOf(item),
            contentTypeId: item.contentTypeId,
            author: item.author,
            editor: item.editor,
            modified: item.modified,
            size: sizeOf(item)
          });
        });
      });
    });
  });
  return out;
}

/** Deep copy of a JSON-serialisable value. */
export function cloneJson<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}
