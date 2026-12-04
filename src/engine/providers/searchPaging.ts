/**
 * Search paging shared by LiveProvider and MockProvider so both produce identical pages
 * and continuation tokens (FINDINGS F-04).
 *
 * SharePoint search caps StartRow at 50,000. Results are always sorted by DocId ascending,
 * so when the next StartRow would pass the cap the continuation switches to
 * "IndexDocId greater than the last DocId seen", which continues the same ordering.
 * Tokens are opaque to callers: `row:<startRow>` or `docid:<lastDocId>`.
 */

/** Largest StartRow SharePoint search accepts (FINDINGS F-04). */
export const SEARCH_START_ROW_LIMIT = 50000;
/** Largest RowLimit requested per search page. */
export const SEARCH_MAX_ROW_LIMIT = 500;

export type SearchCursor = { mode: 'row'; startRow: number } | { mode: 'docid'; afterDocId: number };

/** Decode a continuation token; undefined (first page) and unreadable tokens start at row 0. */
export function parseSearchContinuation(token: string | undefined): SearchCursor {
  if (token) {
    const m = /^(row|docid):(\d+)$/.exec(token);
    if (m) {
      const n = parseInt(m[2], 10);
      return m[1] === 'row' ? { mode: 'row', startRow: n } : { mode: 'docid', afterDocId: n };
    }
  }
  return { mode: 'row', startRow: 0 };
}

/** Clamp a page size hint to 1..500. */
export function clampRowLimit(pageSize: number): number {
  const n = Math.floor(pageSize);
  if (!(n > 0)) return 1;
  return Math.min(SEARCH_MAX_ROW_LIMIT, n);
}

/**
 * Work out the continuation after a page of raw search rows.
 * @param cursor the cursor used to fetch this page
 * @param rowCount rows returned (before any client-side filtering)
 * @param rowLimit rows requested
 * @param lastDocId DocId of the last row returned, when known
 * @param totalRows TotalRows reported for the query (row mode only)
 * @param startRowLimit StartRow cap (50,000; lower in tests)
 */
export function nextSearchContinuation(
  cursor: SearchCursor,
  rowCount: number,
  rowLimit: number,
  lastDocId: number | undefined,
  totalRows: number | undefined,
  startRowLimit: number
): string | undefined {
  if (rowCount === 0) return undefined;
  if (cursor.mode === 'docid') {
    if (rowCount < rowLimit || lastDocId === undefined) return undefined;
    return 'docid:' + lastDocId;
  }
  const nextStart = cursor.startRow + rowCount;
  if (rowCount < rowLimit) return undefined;
  if (totalRows !== undefined && nextStart >= totalRows) return undefined;
  if (nextStart > startRowLimit) {
    return lastDocId === undefined ? undefined : 'docid:' + lastDocId;
  }
  return 'row:' + nextStart;
}
