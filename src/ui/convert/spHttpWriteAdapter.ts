/**
 * Adapts SPFx SPHttpClient to the write provider's IWriteHttp (contracts/write.ts, D-046).
 *
 * GET and POST only: no other verbs and no X-HTTP-Method override. SPHttpClient supplies the
 * signed-in user's session and request digest; nothing here reads, adds or logs authentication
 * material, and no telemetry headers are added. HTTP error statuses are returned, not thrown;
 * the write provider decides what they mean. Response bodies are untrusted tenant data.
 */
import { SPHttpClient, type SPHttpClientResponse } from '@microsoft/sp-http';
import type { IWriteHttp, IWriteHttpResponse } from '../../contracts';

const NOMETADATA = 'application/json;odata=nometadata';

function wrap(r: SPHttpClientResponse): IWriteHttpResponse {
  return {
    status: r.status,
    getHeader: (name: string) => (r.headers ? r.headers.get(name) || undefined : undefined),
    text: () => r.text()
  };
}

export function createSpHttpWriteAdapter(client: SPHttpClient): IWriteHttp {
  return {
    get: (url, accept) =>
      client
        .get(url, SPHttpClient.configurations.v1, {
          headers: { Accept: accept === 'json' ? NOMETADATA : '*/*' }
        })
        .then(wrap),
    postJson: (url, body, options) => {
      const headers: Record<string, string> = { Accept: NOMETADATA, 'Content-Type': NOMETADATA };
      if (options && typeof options.ifMatch === 'string' && options.ifMatch) headers['IF-MATCH'] = options.ifMatch;
      return client
        .post(url, SPHttpClient.configurations.v1, { headers, body: JSON.stringify(body) })
        .then(wrap);
    },
    postText: (url, body, contentType) =>
      client
        .post(url, SPHttpClient.configurations.v1, {
          headers: { Accept: NOMETADATA, 'Content-Type': contentType },
          body
        })
        .then(wrap)
  };
}
