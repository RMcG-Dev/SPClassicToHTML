import type { IPersonRef } from '../../contracts';

/**
 * Standard fields every file-backed list item has. LiveProvider always selects them;
 * MockProvider treats them as existing on every list. When a caller also requests one
 * of them in IListItemQuery.fields, both providers return the same flattened value.
 */
export const STANDARD_ITEM_FIELDS: ReadonlyArray<string> = [
  'FileRef',
  'FileLeafRef',
  'File_x0020_Type',
  'ContentTypeId',
  'Title',
  'Author',
  'Editor',
  'Created',
  'Modified'
];

/** Internal names that are safe to place in an OData $select. */
export const SAFE_FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,254}$/;

export function isStandardItemField(name: string): boolean {
  return STANDARD_ITEM_FIELDS.indexOf(name) >= 0;
}

/** Requested field names, de-duplicated, in order, keeping only safe internal names. */
export function cleanRequestedFields(fields: string[]): string[] {
  const seen: Record<string, boolean> = {};
  const out: string[] = [];
  fields.forEach((f) => {
    if (typeof f === 'string' && SAFE_FIELD_NAME.test(f) && !seen[f]) {
      seen[f] = true;
      out.push(f);
    }
  });
  return out;
}

/** Flatten a person reference to the scalar used when a person field is requested by name (null when empty). */
// eslint-disable-next-line @rushstack/no-new-null
export function personFieldValue(p: IPersonRef | undefined): string | null {
  if (!p) return null;
  return p.displayName || p.login || null;
}
