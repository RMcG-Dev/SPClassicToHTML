import * as fs from 'fs';
import * as path from 'path';
import { SPHttpClient } from '@microsoft/sp-http';
import { createSpHttpWriteAdapter } from '../../src/ui/convert/spHttpWriteAdapter';

interface ICall {
  method: string;
  url: string;
  config: unknown;
  options: { headers: Record<string, string>; body?: string; method?: string };
}

/** SPHttpClient fake that records every member access, so any method other than get/post shows up. */
function fakeClient(status = 200): { client: SPHttpClient; calls: ICall[]; accessed: string[] } {
  const calls: ICall[] = [];
  const accessed: string[] = [];
  const response = {
    status,
    headers: { get: (n: string) => (n.toLowerCase() === 'etag' ? '"1,2"' : null) },
    text: () => Promise.resolve('{"ok":true}')
  };
  const impl = {
    get: (url: string, config: unknown, options: ICall['options']) => {
      calls.push({ method: 'get', url, config, options });
      return Promise.resolve(response);
    },
    post: (url: string, config: unknown, options: ICall['options']) => {
      calls.push({ method: 'post', url, config, options });
      return Promise.resolve(response);
    }
  };
  const client = new Proxy(impl, {
    get(target, prop) {
      accessed.push(String(prop));
      return (target as Record<string | symbol, unknown>)[prop];
    }
  }) as unknown as SPHttpClient;
  return { client, calls, accessed };
}

const URL_A = 'https://contoso.sharepoint.com/sites/a/_api/web';
const NOMETA = 'application/json;odata=nometadata';

describe('createSpHttpWriteAdapter', () => {
  it('GET json asks for odata=nometadata; GET text asks for */*', async () => {
    const f = fakeClient();
    const http = createSpHttpWriteAdapter(f.client);
    const r = await http.get(URL_A, 'json');
    await http.get(URL_A + '/file', 'text');
    expect(f.calls.map((c) => [c.method, c.url, c.options.headers])).toEqual([
      ['get', URL_A, { Accept: NOMETA }],
      ['get', URL_A + '/file', { Accept: '*/*' }]
    ]);
    expect(f.calls[0].config).toBe(SPHttpClient.configurations.v1);
    expect(r.status).toBe(200);
    expect(r.getHeader('ETag')).toBe('"1,2"');
    expect(r.getHeader('X-Missing')).toBeUndefined();
    expect(await r.text()).toBe('{"ok":true}');
  });

  it('postJson sends JSON with nometadata Accept and Content-Type, IF-MATCH only when given', async () => {
    const f = fakeClient();
    const http = createSpHttpWriteAdapter(f.client);
    await http.postJson(URL_A + '/a', { Title: '<b>x</b>' });
    await http.postJson(URL_A + '/b', {}, { ifMatch: '*' });
    await http.postJson(URL_A + '/c', {}, { ifMatch: '' });
    expect(f.calls[0].options).toEqual({ headers: { Accept: NOMETA, 'Content-Type': NOMETA }, body: '{"Title":"<b>x</b>"}' });
    expect(f.calls[1].options.headers).toEqual({ Accept: NOMETA, 'Content-Type': NOMETA, 'IF-MATCH': '*' });
    expect(f.calls[2].options.headers).toEqual({ Accept: NOMETA, 'Content-Type': NOMETA });
    f.calls.forEach((c) => expect(c.method).toBe('post'));
  });

  it('postText sends the raw body with the given content type', async () => {
    const f = fakeClient();
    const http = createSpHttpWriteAdapter(f.client);
    await http.postText(URL_A + '/upload', '<!doctype html><p>x</p>', 'text/html');
    expect(f.calls[0]).toMatchObject({
      method: 'post',
      options: { headers: { Accept: NOMETA, 'Content-Type': 'text/html' }, body: '<!doctype html><p>x</p>' }
    });
  });

  it('returns HTTP error statuses instead of throwing', async () => {
    const f = fakeClient(409);
    const r = await createSpHttpWriteAdapter(f.client).postJson(URL_A, {});
    expect(r.status).toBe(409);
  });

  it('uses only get and post, never another verb, method override or auth header', async () => {
    const f = fakeClient();
    const http = createSpHttpWriteAdapter(f.client);
    await http.get(URL_A, 'json');
    await http.get(URL_A, 'text');
    await http.postJson(URL_A, {}, { ifMatch: '*' });
    await http.postText(URL_A, 'x', 'text/plain');
    expect(Array.from(new Set(f.accessed)).sort()).toEqual(['get', 'post']);
    f.calls.forEach((c) => {
      const keys = Object.keys(c.options.headers).map((k) => k.toLowerCase());
      expect(keys.filter((k) => /x-http-method|authorization|cookie|x-requestdigest|telemetry/.test(k))).toEqual([]);
      expect(c.options.method).toBeUndefined();
    });
  });

  it('source has no other verbs, no method override and no auth handling', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../src/ui/convert/spHttpWriteAdapter.ts'), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/\.(fetch|put|patch|delete|merge)\s*\(/i);
    expect(code).not.toMatch(/X-HTTP-Method|Authorization|fetch\(|XMLHttpRequest|console\./i);
  });
});
