/**
 * LiveWriteProvider's own request policy (W3, W4, D-046). Every request is checked here BEFORE it
 * is handed to the HTTP client; anything that does not pass throws WriteRefusedError and nothing is
 * sent.
 *
 * - The URL must be https, without credentials or a fragment, on one of this tenant's SharePoint
 *   hosts ('off-tenant' otherwise) and contain `/_api/`.
 * - The site part of the URL (everything before `/_api/`) must be inside the per-run allow-list,
 *   and so must every server-relative path named in a `decodedurl='...'` parameter
 *   ('outside-allow-list' otherwise).
 * - Only the GET and POST endpoints listed below are allowed ('invalid-request' otherwise). There is
 *   no other verb and no method override on the write path. Uploads always carry Overwrite=false;
 *   the unique-name option is never sent (it would silently rename).
 */
import { WriteRefusedError } from '../../../contracts';
import { isWithinSite } from '../../shared';

export type WriteRequestMethod = 'GET' | 'POST';

export interface IWriteRequest {
  method: WriteRequestMethod;
  url: string;
  /** JSON body (POST only). */
  body?: unknown;
  /** True for a raw text body (file upload). */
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

/** Allowed POST endpoints (path after `/_api/`). */
const POST_PATTERNS: { re: RegExp; check?: (r: IWriteRequest) => string | undefined }[] = [
  {
    re: /^sitepages\/pages$/i,
    check: (r) => {
      const b = r.body as Record<string, unknown> | undefined;
      const ok =
        !!b &&
        typeof b === 'object' &&
        Object.keys(b).sort().join(',') === 'PageLayoutType,PromotedState' &&
        b.PageLayoutType === 'Article' &&
        b.PromotedState === 0;
      return ok ? undefined : 'a page is created only as an unpromoted Article.';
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
    re: /^web\/GetFolderByServerRelativePath\(decodedurl='((?:[^']|'')*)'\)\/Files\/AddUsingPath\(decodedurl='((?:[^']|'')*)',Overwrite=false\)$/,
    check: (r) => (r.textBody ? undefined : 'an upload carries a text body.')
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
    if (req.body !== undefined || req.ifMatch !== undefined) throw refuse('invalid-request', url, 'a read carries no body.');
    for (const re of GET_PATTERNS) {
      match = re.exec(apiPath);
      if (match) break;
    }
  } else if (req.method === 'POST') {
    for (const p of POST_PATTERNS) {
      match = p.re.exec(apiPath);
      if (match) {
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

  // Every path named in a decodedurl parameter must be inside the allow-list too.
  const origin = parsed.protocol + '//' + parsed.host;
  const named: string[] = [];
  // Groups 1 and 2 hold decodedurl values; for AddUsingPath group 2 is the new file name.
  const isUpload = /\/AddUsingPath\(/i.test(apiPath);
  if (match[1] !== undefined) named.push(match[1]);
  if (match[2] !== undefined && !isUpload) named.push(match[2]);
  named.forEach((raw) => {
    const path = decodeDecodedUrlParameter(raw);
    if (!path || path.charAt(0) !== '/' || path.indexOf('//') === 0 || /(^|\/)\.\.?(\/|$)/.test(path)) {
      throw refuse('invalid-request', url, 'a server-relative path is not valid.');
    }
    if (!config.allowList.some((site) => isWithinSite(origin + path, site))) {
      throw refuse('outside-allow-list', url, 'a path in the request is outside the allow-list for this run.');
    }
  });
  if (isUpload) {
    const name = decodeDecodedUrlParameter(match[2] || '');
    // The new file's name is a bare name: no separators or traversal.
    if (!name || /[\\/:*?"<>|#%]/.test(name) || name === '.' || name === '..') {
      throw refuse('invalid-request', url, 'the upload file name is not valid.');
    }
  }
}
