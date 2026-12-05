/**
 * Adapts SPFx SPHttpClient to the engine's read-only IReadOnlyHttp (A2, A3).
 * Only GET and the search POST exist here; LiveProvider additionally allow-lists every URL.
 * SPHttpClient supplies the signed-in user's session; nothing here reads, adds or logs
 * authentication material, and no telemetry headers are added.
 */
import { SPHttpClient, type SPHttpClientResponse } from '@microsoft/sp-http';
import type { IHttpResponse, IReadOnlyHttp } from '../../engine';

const NOMETADATA = 'application/json;odata=nometadata';

function wrap(r: SPHttpClientResponse): IHttpResponse {
  return {
    status: r.status,
    getHeader: (name: string) => r.headers.get(name) || undefined,
    text: () => r.text()
  };
}

export function createSpHttpAdapter(client: SPHttpClient): IReadOnlyHttp {
  return {
    get: (url, accept) =>
      client
        .get(url, SPHttpClient.configurations.v1, {
          headers: { Accept: accept === 'json' ? NOMETADATA : '*/*' }
        })
        .then(wrap),
    postSearch: (url, body) =>
      client
        .post(url, SPHttpClient.configurations.v1, {
          headers: { Accept: NOMETADATA, 'Content-Type': NOMETADATA },
          body: JSON.stringify(body)
        })
        .then(wrap)
  };
}
