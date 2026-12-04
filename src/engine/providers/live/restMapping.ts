import type {
  ICurrentUser,
  IFeatureInfo,
  FeatureScope,
  IListInfo,
  IListItemRecord,
  IPersonRef,
  ISiteInfo,
  IWebInfo,
  IWebPartRecord
} from '../../../contracts';
import { isStandardItemField, personFieldValue } from '../listFields';

/** Mapping of SharePoint REST (odata=nometadata) JSON to contract shapes. All input is untrusted. */

export type Json = Record<string, unknown>;
// SharePoint REST returns null for empty values; the contract keeps null for existing empty fields.
// eslint-disable-next-line @rushstack/no-new-null
export type Scalar = string | number | boolean | null;

export function str(v: unknown): string | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return undefined;
}

export function num(v: unknown): number | undefined {
  if (v === null || v === undefined || v === '') return undefined;
  const n = Number(v);
  return isFinite(n) ? n : undefined;
}

export function bool(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  return undefined;
}

function obj(v: unknown): Json | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined;
}

/** Collection items from `{ value: [...] }` (nometadata) or `{ d: { results: [...] } }` (verbose). */
export function collection(json: unknown): Json[] {
  const root = obj(json);
  if (!root) return [];
  if (Array.isArray(root.value)) return root.value.filter((x) => obj(x) !== undefined) as Json[];
  const d = obj(root.d);
  if (d && Array.isArray(d.results)) return d.results.filter((x) => obj(x) !== undefined) as Json[];
  return [];
}

/** Single entity from nometadata or verbose JSON. */
export function entity(json: unknown): Json {
  const root = obj(json) || {};
  return obj(root.d) || root;
}

/** Flatten a field value to a scalar: URLs become "url, description", lookups their title. */
export function flattenValue(v: unknown): Scalar {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) {
    return v
      .map((x) => flattenValue(x))
      .filter((x) => x !== null)
      .map(String)
      .join('; ');
  }
  const o = obj(v);
  if (!o) return null;
  if (typeof o.Url === 'string') {
    return typeof o.Description === 'string' && o.Description ? o.Url + ', ' + o.Description : o.Url;
  }
  const label = str(o.Title) || str(o.Label) || str(o.LookupValue);
  return label === undefined ? null : label;
}

/** Scalar properties only (web part property bags); metadata keys are skipped. */
export function flattenScalars(v: unknown): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  const o = obj(v);
  if (!o) return out;
  Object.keys(o).forEach((k) => {
    if (k.indexOf('odata.') === 0 || k.indexOf('__') === 0) return;
    const val = o[k];
    if (val === null || typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      out[k] = val;
    }
  });
  return out;
}

export function toPerson(v: unknown): IPersonRef | undefined {
  const o = obj(v);
  if (!o) return undefined;
  const displayName = str(o.Title);
  const login = str(o.EMail) || str(o.Email) || str(o.Name) || str(o.LoginName);
  if (displayName === undefined && login === undefined) return undefined;
  return { displayName, login };
}

export function toSiteInfo(json: unknown): ISiteInfo {
  const e = entity(json);
  const root = obj(e.RootWeb);
  const template = root ? str(root.WebTemplate) : undefined;
  return {
    id: str(e.Id) || '',
    url: str(e.Url) || '',
    serverRelativeUrl: str(e.ServerRelativeUrl) || '',
    rootWebTemplate:
      template === undefined ? undefined : template + '#' + (str(root && root.Configuration) || '0'),
    isHubSite: bool(e.IsHubSite),
    readOnly: bool(e.ReadOnly)
  };
}

export function toWebInfo(e: Json): IWebInfo {
  return {
    id: str(e.Id) || '',
    url: str(e.Url) || '',
    serverRelativeUrl: str(e.ServerRelativeUrl) || '',
    title: str(e.Title) || '',
    webTemplate: (str(e.WebTemplate) || '') + '#' + (str(e.Configuration) || '0'),
    uiVersion: num(e.UIVersion),
    masterUrl: str(e.MasterUrl),
    customMasterUrl: str(e.CustomMasterUrl),
    created: str(e.Created),
    lastItemModified: str(e.LastItemModifiedDate)
  };
}

export function toFeature(e: Json, scope: FeatureScope): IFeatureInfo {
  return { id: (str(e.DefinitionId) || '').toLowerCase(), displayName: str(e.DisplayName), scope };
}

export function toListInfo(e: Json): IListInfo {
  const rootFolder = obj(e.RootFolder);
  return {
    id: (str(e.Id) || '').toLowerCase(),
    title: str(e.Title) || '',
    baseTemplate: num(e.BaseTemplate) || 0,
    baseType: num(e.BaseType) || 0,
    rootFolderServerRelativeUrl: (rootFolder && str(rootFolder.ServerRelativeUrl)) || '',
    itemCount: num(e.ItemCount) || 0,
    hidden: bool(e.Hidden) === true,
    contentTypeIds: collection({ value: e.ContentTypes })
      .map((ct) => str(ct.StringId))
      .filter((id): id is string => id !== undefined)
  };
}

/** Value of a requested field taken from a REST item row (standard fields included). */
function requestedFieldValue(row: Json, name: string): Scalar {
  if (name === 'Author' || name === 'Editor') return personFieldValue(toPerson(row[name]));
  return flattenValue(row[name]);
}

/** Map a REST list item row; `requested` are fields that exist on the list. */
export function toListItem(row: Json, requested: string[]): IListItemRecord {
  const fields: Record<string, Scalar> = {};
  requested.forEach((f) => {
    fields[f] = requestedFieldValue(row, f);
  });
  const file = obj(row.File);
  const ct = obj(row.ContentType);
  return {
    id: num(row.Id !== undefined ? row.Id : row.ID) || 0,
    fileRef: str(row.FileRef) || '',
    fileLeafRef: str(row.FileLeafRef) || '',
    fileType: str(row.File_x0020_Type) || undefined,
    contentTypeId: str(row.ContentTypeId),
    contentTypeName: ct ? str(ct.Name) : undefined,
    title: str(row.Title),
    author: toPerson(row.Author),
    editor: toPerson(row.Editor),
    created: str(row.Created),
    modified: str(row.Modified),
    sizeBytes: file ? num(file.Length) : undefined,
    fields
  };
}

export function toWebPart(def: Json): IWebPartRecord {
  const wp = obj(def.WebPart) || {};
  return {
    id: (str(def.Id) || '').toLowerCase(),
    title: str(wp.Title),
    zoneId: str(def.ZoneId),
    zoneIndex: num(wp.ZoneIndex),
    isClosed: bool(wp.IsClosed),
    hidden: bool(wp.Hidden),
    properties: flattenScalars(wp.Properties)
  };
}

export function toCurrentUser(json: unknown): ICurrentUser {
  const e = entity(json);
  return { displayName: str(e.Title), login: str(e.Email) || str(e.LoginName) };
}

/** True for standard fields LiveProvider always selects (used to avoid duplicate $select entries). */
export function isAlwaysSelected(name: string): boolean {
  return isStandardItemField(name);
}
