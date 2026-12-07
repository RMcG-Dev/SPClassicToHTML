/**
 * LiveWriteProvider's own request policy (W3, W4, D-046). Every request is checked here BEFORE it
 * is handed to the HTTP client; anything that does not pass throws WriteRefusedError and nothing is
 * sent.
 *
 * - The URL must be https, without credentials or a fragment, on one of this tenant's SharePoint
 *   hosts ('off-tenant' otherwise) and contain `/_api/`.
 * - The site part of the URL (everything before `/_api/`) must be inside the per-run allow-list,
 *   and so must every server-relative path named in a `decodedurl='...'` parameter or an
 *   `@filePath` alias ('outside-allow-list' otherwise).
 * - Only the GET and POST endpoints listed below are allowed ('invalid-request' otherwise). There is
 *   no other verb and no method override on the write path.
 * - HTML pages in Site Pages (Round 3, WS-R) are created ONLY through the documented HTML Pages
 *   sequence: POST sitepages/pages with exactly { Name, ContentTypeId } (the HTML Page content type),
 *   a verifying GET of the created file, then POST htmlpages/pages(<id>)/save(...) with the HTML as a
 *   raw text body. A generic file upload (Files/AddUsingPath) is not on the allow-list at all: it
 *   does not create an HTML page, and it is never used on the write path.
 */
import { type ICreatedObject, WriteRefusedError } from '../../../contracts';
import { isWithinSite } from '../../shared';

export type WriteRequestMethod = 'GET' | 'POST';

export interface IWriteRequest {
  method: WriteRequestMethod;
  url: string;
  /** JSON body (POST only). */
  body?: unknown;
  /** True for a raw text body (the HTML of an HTML page save). */
  textBody?: boolean;
  ifMatch?: string;
}

export interface IWriteRequestPolicyConfig {
  /** Normalised allow-list of site collection URLs. */
  allowList: ReadonlyArray<string>;
  /** Lower-case tenant host names. */
  tenantHosts: ReadonlyArray<string>;
}

/** HtmlPages feature (FINDINGS F-12). */
export const HTML_PAGES_FEATURE_ID = 'b35f1374-dbc0-454a-973c-2a0ab62d5afa';

/**
 * The HTML Page content type, from the tenant's /_html guidance. sitepages/pages creates an HTML page
 * only with exactly this id; a created item must carry it (or a child of it).
 */
export const HTML_PAGE_CONTENT_TYPE_ID = '0x0101009D1CB255DA76424F860D91F20E6C411800EE3B4FE2C29A4DCDB55229ADEB3DBFE4';

/** Query of the verifying read that runs immediately before an HTML page save (exact, from the guidance). */
export const HTML_PAGE_VERIFY_QUERY =
  '$select=UniqueId,ServerRelativeUrl,UIVersion,ListItemAllFields/Id,ListItemAllFields/ContentTypeId,ListItemAllFields/FileLeafRef&$expand=ListItemAllFields';

/** UTF-8 byte order mark. The HTML of an HTML page is always saved with it (tenant /_html guidance). */
export const UTF8_BOM = '\uFEFF';

/** Largest HTML page save: 10 MiB including the three BOM bytes. */
export const HTML_PAGE_MAX_SAVE_BYTES = 10 * 1024 * 1024;

/** The HTML exactly as saved: prefixed by one BOM (an existing leading BOM is not doubled). */
export function withUtf8Bom(html: string): string {
  return html.charAt(0) === UTF8_BOM ? html : UTF8_BOM + html;
}

/** UTF-8 encoded length of a string (lone surrogates count as the three-byte replacement). */
export function utf8Length(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i++;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

/**
 * An HTML page item that sitepages/pages created but that did not complete the verified save (a
 * conflict rename, a failed verification, a 409 or an unknown save outcome). The provider attaches it
 * to the error it throws so every caller can list it in its rollback manifest for a person to review.
 * It is never recyclable: the provider only recycles objects it created AND confirmed in this session,
 * and its version is left empty, so rollback preview always reports it for manual review.
 */
const FOR_REVIEW = 'createdForReview';

export function attachCreatedForReview<E>(error: E, created: ICreatedObject): E {
  if (error && typeof error === 'object') {
    try {
      Object.defineProperty(error, FOR_REVIEW, { value: { ...created }, enumerable: false, configurable: true });
    } catch {
      // a frozen error cannot carry the record; the operation log still has it
    }
  }
  return error;
}

/** The created-but-unconfirmed object carried by a write error, if any (a copy; shape checked). */
export function createdForReviewOf(error: unknown): ICreatedObject | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const c = (error as Record<string, unknown>)[FOR_REVIEW] as ICreatedObject | undefined;
  if (!c || typeof c !== 'object') return undefined;
  if (typeof c.url !== 'string' || typeof c.serverRelativeUrl !== 'string' || typeof c.uniqueId !== 'string' || !c.uniqueId) {
    return undefined;
  }
  return { ...c };
}

/** A bare .html file name: no separators, traversal, control or reserved characters. */
export function isBareHtmlName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length > 5 &&
    name.length <= 128 &&
    /\.html$/i.test(name) &&
    // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
    !/[\u0000-\u001f\\/:*?"<>|#%]/.test(name) &&
    name.charAt(0) !== '.' &&
    name.charAt(0) !== ' ' &&
    name.trim() === name
  );
}

/** The value of @filePath: the server-relative path as a quoted OData literal, then percent-encoded. */
export function encodeFilePathAlias(serverRelativeUrl: string): string {
  return encodeURIComponent("'" + serverRelativeUrl.replace(/'/g, "''") + "'");
}

/** Decode an @filePath value back to the path it names; undefined unless it is exactly one quoted literal. */
export function decodeFilePathAlias(value: string): string | undefined {
  let text: string;
  try {
    text = decodeURIComponent(value);
  } catch {
    return undefined;
  }
  const m = /^'((?:[^']|'')*)'$/.exec(text);
  return m ? m[1].replace(/''/g, "'") : undefined;
}

/**
 * Allowed GET endpoints (path after `/_api/`). A `decodedurl='...'` value is percent-encoded with
 * each single quote doubled: `((?:[^']|'')*)`. Select lists are plain field names.
 */
const GET_PATTERNS: RegExp[] = [
  /^web\?\$select=[A-Za-z0-9,/]+$/i,
  /^web\/lists\?\$filter=BaseTemplate%20eq%20119&\$select=Id,RootFolder\/ServerRelativeUrl&\$expand=RootFolder$/i,
  /^web\/features\?\$select=DefinitionId$/i,
  /^web\/GetFileByServerRelativePath\(decodedurl='((?:[^']|'')*)'\)\?\$select=Exists,UniqueId,UIVersionLabel,TimeLastModified,ServerRelativeUrl$/i,
  /^web\/GetFileByServerRelativePath\(decodedurl='((?:[^']|'')*)'\)\/ListItemAllFields\?\$select=Id$/i,
  /^sitepages\/pages\([1-9][0-9]{0,9}\)\?\$select=[A-Za-z0-9,/]+$/i
];

/** The verifying read before an HTML page save; group 1 is the percent-encoded @filePath alias value. */
const HTML_PAGE_VERIFY_RE =
  /^web\/GetFileByServerRelativePath\(DecodedUrl=@filePath\)\?\$select=UniqueId,ServerRelativeUrl,UIVersion,ListItemAllFields\/Id,ListItemAllFields\/ContentTypeId,ListItemAllFields\/FileLeafRef&\$expand=ListItemAllFields&@filePath=([A-Za-z0-9%._~!*()'-]+)$/;

/** Allowed POST endpoints (path after `/_api/`). `text` marks the only endpoint that takes a raw text body. */
const POST_PATTERNS: { re: RegExp; text?: boolean; check?: (r: IWriteRequest) => string | undefined }[] = [
  {
    re: /^sitepages\/pages$/i,
    check: (r) => {
      const b = r.body as Record<string, unknown> | undefined;
      if (!b || typeof b !== 'object') return 'a page is created only as an unpromoted Article or as an HTML page.';
      const keys = Object.keys(b).sort().join(',');
      if (keys === 'PageLayoutType,PromotedState' && b.PageLayoutType === 'Article' && b.PromotedState === 0) return undefined;
      // An HTML page (Round 3): exactly a plain .html name and the HTML Page content type.
      if (keys === 'ContentTypeId,Name' && b.ContentTypeId === HTML_PAGE_CONTENT_TYPE_ID && isBareHtmlName(b.Name)) return undefined;
      return 'a page is created only as an unpromoted Article, or as an HTML page with a plain .html name.';
    }
  },
  { re: /^sitepages\/pages\([1-9][0-9]{0,9}\)\/checkoutpage$/i },
  {
    re: /^sitepages\/pages\([1-9][0-9]{0,9}\)\/savepage$/i,
    check: (r) => {
      if (r.ifMatch !== '*') return "savepage needs IF-MATCH '*'.";
      const b = r.body as Record<string, unknown> | undefined;
      const allowed = ['Title', 'Description', 'CanvasContent1'];
      if (!b || typeof b !== 'object' || Object.keys(b).some((k) => allowed.indexOf(k) < 0)) {
        return 'savepage only sets the title, description and canvas content.';
      }
      return undefined;
    }
  },
  { re: /^sitepages\/pages\([1-9][0-9]{0,9}\)\/publish$/i },
  {
    // HTML page save (Round 3): a positive version token (never -1) and always a new version.
    re: /^htmlpages\/pages\([1-9][0-9]{0,9}\)\/save\(currentVersion=[1-9][0-9]{0,9},generateNewVersion=true\)$/,
    text: true,
    check: (r) =>
      r.textBody && r.body === undefined && r.ifMatch === undefined ? undefined : 'an HTML page save carries only the HTML as a text body.'
  },
  { re: /^web\/GetFileByServerRelativePath\(decodedurl='((?:[^']|'')*)'\)\/recycle\(\)$/i }
];

function refuse(reason: 'off-tenant' | 'outside-allow-list' | 'invalid-request', url: string, why: string): WriteRefusedError {
  return new WriteRefusedError(reason, 'Request refused by the write request policy: ' + why, url);
}

/** Decode a `decodedurl` value back to the server-relative path it names. */
export function decodeDecodedUrlParameter(value: string): string | undefined {
  try {
    return decodeURIComponent(value).replace(/''/g, "'");
  } catch {
    return undefined;
  }
}

/** Escape a server-relative path for `decodedurl='...'`: double single quotes, then percent-encode (same as the read provider). */
export function encodeDecodedUrlParameter(serverRelativeUrl: string): string {
  return encodeURIComponent(serverRelativeUrl.replace(/'/g, "''"));
}

/** A server-relative path named by a request: plain, no traversal, and inside the allow-list. */
function assertNamedPath(path: string | undefined, parsed: URL, url: string, config: IWriteRequestPolicyConfig): void {
  const origin = parsed.protocol + '//' + parsed.host;
  if (!path || path.charAt(0) !== '/' || path.indexOf('//') === 0 || /(^|\/)\.\.?(\/|$)/.test(path) || path.indexOf('\\') >= 0) {
    throw refuse('invalid-request', url, 'a server-relative path is not valid.');
  }
  if (!config.allowList.some((site) => isWithinSite(origin + path, site))) {
    throw refuse('outside-allow-list', url, 'a path in the request is outside the allow-list for this run.');
  }
}

/**
 * Throws WriteRefusedError unless the request is on the write endpoint allow-list and every URL it
 * names is inside the run's allow-list on a tenant host. Never sends anything.
 */
export function assertAllowedWriteRequest(req: IWriteRequest, config: IWriteRequestPolicyConfig): void {
  const url = String(req.url || '');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw refuse('invalid-request', url, 'the URL could not be parsed.');
  }
  if (parsed.protocol !== 'https:') throw refuse('outside-allow-list', url, 'only https URLs are allowed.');
  if (parsed.username || parsed.password) throw refuse('outside-allow-list', url, 'URLs with credentials are not allowed.');
  if (parsed.hash || url.indexOf('#') >= 0) throw refuse('invalid-request', url, 'URLs with a fragment are not allowed.');
  if (config.tenantHosts.indexOf(parsed.hostname.toLowerCase()) < 0) {
    throw refuse('off-tenant', url, "the host is not one of this tenant's SharePoint hosts.");
  }
  const marker = url.toLowerCase().indexOf('/_api/');
  if (marker < 0) throw refuse('invalid-request', url, 'only SharePoint REST (/_api/) URLs are allowed.');
  const siteUrl = url.substring(0, marker);
  const apiPath = url.substring(marker + '/_api/'.length);
  // Review L2: also refuse encoded separators or dots and backslashes in the site part.
  if (/[?#\\]/.test(siteUrl) || /\/\.\.?(\/|$)/.test(siteUrl) || /%(2f|5c|2e)/i.test(siteUrl)) {
    throw refuse('invalid-request', url, 'the site part of the URL is not plain.');
  }
  if (!config.allowList.some((site) => isWithinSite(siteUrl, site))) {
    throw refuse('outside-allow-list', url, 'the site is outside the allow-list for this run.');
  }

  let match: RegExpExecArray | null = null;
  if (req.method === 'GET') {
    if (req.body !== undefined || req.ifMatch !== undefined || req.textBody) {
      throw refuse('invalid-request', url, 'a read carries no body.');
    }
    for (const re of GET_PATTERNS) {
      match = re.exec(apiPath);
      if (match) break;
    }
    if (!match) {
      const verify = HTML_PAGE_VERIFY_RE.exec(apiPath);
      if (verify) {
        assertNamedPath(decodeFilePathAlias(verify[1]), parsed, url, config);
        return;
      }
    }
  } else if (req.method === 'POST') {
    for (const p of POST_PATTERNS) {
      match = p.re.exec(apiPath);
      if (match) {
        if (!p.text && req.textBody) throw refuse('invalid-request', url, 'only an HTML page save carries a text body.');
        const problem = p.check ? p.check(req) : undefined;
        if (problem) throw refuse('invalid-request', url, problem);
        if (!p.check && req.ifMatch !== undefined) throw refuse('invalid-request', url, 'IF-MATCH is only sent with savepage.');
        break;
      }
    }
  } else {
    throw refuse('invalid-request', url, 'only GET and POST are used on the write path.');
  }
  if (!match) throw refuse('invalid-request', url, 'this endpoint is not on the write endpoint allow-list.');

  // Every path named in a decodedurl parameter (group 1) must be inside the allow-list too.
  if (match[1] !== undefined) assertNamedPath(decodeDecodedUrlParameter(match[1]), parsed, url, config);
}
