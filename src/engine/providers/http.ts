/**
 * Minimal read-only HTTP abstraction used by LiveProvider (Round 1 is read-only, A3).
 *
 * It offers exactly two operations: a GET and a POST to the SharePoint search
 * endpoint (`/_api/search/postquery`), which is a read. There is no other verb and no
 * method-override header anywhere in this abstraction. LiveProvider additionally checks
 * every URL against its own allow-list before calling either operation.
 *
 * Adapting SPHttpClient (done later in the web part, outside src/engine):
 *
 * ```ts
 * // SPHttpClient and SPHttpClientResponse come from the SPFx HTTP package (web part only).
 *
 * const NOMETADATA = 'application/json;odata=nometadata';
 * const wrap = (r: SPHttpClientResponse): IHttpResponse => ({
 *   status: r.status,
 *   getHeader: (name) => r.headers.get(name) || undefined,
 *   text: () => r.text()
 * });
 * const http: IReadOnlyHttp = {
 *   get: (url, accept) =>
 *     client
 *       .get(url, SPHttpClient.configurations.v1, {
 *         headers: { Accept: accept === 'json' ? NOMETADATA : 'text/plain' }
 *       })
 *       .then(wrap),
 *   postSearch: (url, body) =>
 *     client
 *       .post(url, SPHttpClient.configurations.v1, {
 *         headers: { Accept: NOMETADATA, 'Content-Type': NOMETADATA },
 *         body: JSON.stringify(body)
 *       })
 *       .then(wrap)
 * };
 * ```
 *
 * SPHttpClient supplies the user's session and the request digest itself; the adapter
 * must not add, read or log any authentication material.
 */

/** What the caller wants back: JSON (odata=nometadata) or the raw text of a file. */
export type HttpAccept = 'json' | 'text';

/** The response surface LiveProvider needs. Bodies are untrusted tenant data. */
export interface IHttpResponse {
  readonly status: number;
  /** Case-insensitive header lookup; undefined when absent. */
  getHeader(name: string): string | undefined;
  text(): Promise<string>;
}

/**
 * Read-only HTTP client. Implementations reject (throw) only for network failures;
 * HTTP error statuses are returned as responses so LiveProvider can map them.
 */
export interface IReadOnlyHttp {
  /** HTTP GET. `accept` 'json' means `application/json;odata=nometadata`. */
  get(url: string, accept: HttpAccept): Promise<IHttpResponse>;
  /** HTTP POST of a JSON body to `<site>/_api/search/postquery` only (a search read). */
  postSearch(url: string, body: unknown): Promise<IHttpResponse>;
}
