import type { IFileSearchHit, IFileSearchQuery, ISiteSearchHit, ISiteSearchQuery } from '../../../contracts';
import { normaliseSiteUrl } from '../../shared';
import type { SearchCursor } from '../searchPaging';

/** Managed properties selected for site discovery. */
export const SITE_SEARCH_PROPERTIES: string[] = [
  'Path',
  'Title',
  'WebTemplate',
  'SPSiteURL',
  'SiteId',
  'WebId',
  'DocId'
];

/** Managed properties selected for file discovery. */
export const FILE_SEARCH_PROPERTIES: string[] = [
  'Path',
  'Title',
  'FileExtension',
  'ContentTypeId',
  'Author',
  'EditorOWSUSER',
  'ModifiedBy',
  'LastModifiedTime',
  'Size',
  'SPSiteURL',
  'SPWebUrl',
  'DocId'
];

/** Quote a value for KQL: wrap in double quotes and drop characters that would break the phrase. */
export function kqlPhrase(value: string): string {
  return '"' + value.replace(/["\\]/g, '') + '"';
}

function orGroup(terms: string[]): string {
  return terms.length === 1 ? terms[0] : '(' + terms.join(' OR ') + ')';
}

function pathRestriction(urls: string[] | undefined): string | undefined {
  if (!urls || urls.length === 0) return undefined;
  return orGroup(urls.map((u) => 'path:' + kqlPhrase(u)));
}

/** KQL for site discovery: contentclass STS_Site (and STS_Web), optional path restrictions. */
export function siteSearchKql(query: ISiteSearchQuery): string {
  const classes = ['contentclass:STS_Site'];
  if (query.includeSubwebs) classes.push('contentclass:STS_Web');
  const parts = [orGroup(classes)];
  const path = pathRestriction(query.withinSiteUrls);
  if (path) parts.push(path);
  return parts.join(' AND ');
}

/** KQL for file discovery: FileExtension restrictions and optional path restrictions. */
export function fileSearchKql(query: IFileSearchQuery): string {
  const exts = query.extensions
    .map((e) => e.replace(/^\./, '').replace(/[^A-Za-z0-9]/g, ''))
    .filter((e) => e.length > 0)
    .map((e) => 'FileExtension:' + e);
  if (exts.length === 0) throw new Error('searchFiles needs at least one file extension.');
  const parts = [orGroup(exts)];
  const path = pathRestriction(query.withinSiteUrls);
  if (path) parts.push(path);
  return parts.join(' AND ');
}

/** Build the postquery body. Results are always sorted by DocId so deep paging stays consistent. */
export function buildSearchBody(
  kql: string,
  cursor: SearchCursor,
  rowLimit: number,
  select: string[]
): unknown {
  const querytext = cursor.mode === 'docid' ? '(' + kql + ') AND IndexDocId>' + cursor.afterDocId : kql;
  return {
    request: {
      Querytext: querytext,
      StartRow: cursor.mode === 'row' ? cursor.startRow : 0,
      RowLimit: rowLimit,
      SelectProperties: select,
      TrimDuplicates: false,
      SortList: [{ Property: '[DocId]', Direction: 0 }]
    }
  };
}

/** One search row as a property map (values are untrusted strings). */
export type SearchRow = Record<string, string | undefined>;

interface IRawCell {
  Key?: string;
  Value?: unknown;
}

function asArray(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object' && Array.isArray((v as { results?: unknown[] }).results)) {
    return (v as { results: unknown[] }).results;
  }
  return [];
}

/** Read rows and TotalRows from a postquery response (nometadata or verbose shape). */
export function parseSearchResponse(json: unknown): { rows: SearchRow[]; totalRows?: number } {
  let root = json as Record<string, unknown> | undefined;
  if (root && typeof root.d === 'object' && root.d) {
    const d = root.d as Record<string, unknown>;
    root = (d.postquery as Record<string, unknown>) || d;
  }
  const primary = root && (root.PrimaryQueryResult as Record<string, unknown> | undefined);
  const relevant = primary && (primary.RelevantResults as Record<string, unknown> | undefined);
  if (!relevant) return { rows: [] };
  const table = relevant.Table as Record<string, unknown> | undefined;
  const rows = asArray(table && table.Rows).map((r) => {
    const row: SearchRow = {};
    asArray((r as { Cells?: unknown }).Cells).forEach((c) => {
      const cell = c as IRawCell;
      if (typeof cell.Key === 'string') {
        row[cell.Key] = cell.Value === null || cell.Value === undefined ? undefined : String(cell.Value);
      }
    });
    return row;
  });
  const total = Number(relevant.TotalRows);
  return { rows, totalRows: isFinite(total) ? total : undefined };
}

function nonEmpty(v: string | undefined): string | undefined {
  return v === undefined || v === '' ? undefined : v;
}

/** DocId of a row, used for deep paging. */
export function rowDocId(row: SearchRow): number | undefined {
  const raw = row.DocId !== undefined ? row.DocId : row.IndexDocId;
  const n = raw === undefined ? NaN : Number(raw);
  return isFinite(n) ? n : undefined;
}

/** Map a site search row to ISiteSearchHit. Returns undefined when Path is missing. */
export function toSiteHit(row: SearchRow): ISiteSearchHit | undefined {
  const url = nonEmpty(row.Path);
  if (!url) return undefined;
  const siteUrl = nonEmpty(row.SPSiteURL) || url;
  return {
    url,
    siteUrl,
    title: nonEmpty(row.Title),
    webTemplate: nonEmpty(row.WebTemplate),
    isSubweb: normaliseSiteUrl(url) !== normaliseSiteUrl(siteUrl)
  };
}

/** EditorOWSUSER looks like "email | Display Name | id claims"; take the display name. */
export function editorFromOwsUser(
  owsUser: string | undefined,
  modifiedBy: string | undefined
): string | undefined {
  if (owsUser) {
    const parts = owsUser.split('|').map((p) => p.trim());
    if (parts.length >= 2 && parts[1]) return parts[1];
  }
  return nonEmpty(modifiedBy);
}

/** Map a file search row to IFileSearchHit. Returns undefined when Path is missing. */
export function toFileHit(row: SearchRow): IFileSearchHit | undefined {
  const url = nonEmpty(row.Path);
  if (!url) return undefined;
  const size = row.Size === undefined ? NaN : Number(row.Size);
  return {
    url,
    siteUrl: nonEmpty(row.SPSiteURL) || url,
    webUrl: nonEmpty(row.SPWebUrl),
    title: nonEmpty(row.Title),
    fileExtension: nonEmpty(row.FileExtension) ? (row.FileExtension as string).toLowerCase() : undefined,
    contentTypeId: nonEmpty(row.ContentTypeId),
    author: nonEmpty(row.Author),
    editor: editorFromOwsUser(row.EditorOWSUSER, row.ModifiedBy),
    modified: nonEmpty(row.LastModifiedTime),
    sizeBytes: isFinite(size) ? size : undefined
  };
}
