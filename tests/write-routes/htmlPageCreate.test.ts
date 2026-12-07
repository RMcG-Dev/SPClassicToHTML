/**
 * Round 3 (WS-R, live finding 1): an HTML page in Site Pages is NOT a file upload. LiveWriteProvider
 * must create it with POST sitepages/pages { Name, ContentTypeId }, verify the exact created item,
 * then POST htmlpages/pages(<id>)/save(...) with the BOM-prefixed HTML. These tests would have caught
 * the Round 2 Files/AddUsingPath upload, which does not create an HTML page.
 */
import { type ICreatedObject, ProviderError, WriteRefusedError, stableHash } from '../../src/contracts';
import { LiveWriteProvider } from '../../src/engine/write/provider/LiveWriteProvider';
import { MockWriteProvider } from '../../src/engine/write/provider/MockWriteProvider';
import {
  HTML_PAGE_CONTENT_TYPE_ID,
  HTML_PAGE_MAX_SAVE_BYTES,
  assertAllowedWriteRequest,
  utf8Length,
  withUtf8Bom
} from '../../src/engine/write/provider/writeRequestPolicy';
import { FakeWriteRest, type IFakeWriteRestOptions } from '../contract-write/support/fakeWriteRest';
import { ORIGINALS, TARGET, safetyConfig, uploadRequest } from '../contract-write/support/writeProviderContract';

const BOM = String.fromCharCode(0xfeff);
/** List item id of the first page the fake creates (the five originals take 100-104). */
const ITEM_ID = 105;
const POLICY = { allowList: [TARGET], tenantHosts: ['contoso.sharepoint.com', 'contoso-my.sharepoint.com'] };

function make(opts: IFakeWriteRestOptions = {}): { http: FakeWriteRest; p: LiveWriteProvider } {
  const http = new FakeWriteRest({ existingFiles: ORIGINALS, ...opts });
  let t = Date.parse('2026-12-05T12:00:00Z');
  const p = new LiveWriteProvider({ http, config: safetyConfig(), now: () => new Date((t += 1000)).toISOString() });
  return { http, p };
}

function req(content = '<!DOCTYPE html><title>Plan</title><p>Plan</p>', fileName = 'plan.html'): ReturnType<typeof uploadRequest> {
  return uploadRequest({
    fileName,
    content,
    approval: { approvedAt: '2026-12-05T09:30:00Z', contentHash: stableHash(content), allowHtmlFilesAttested: true }
  });
}

async function caught(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a rejection');
}

const api = (url: string): string => url.replace(/^.*\/_api\//, '');
const saves = (http: FakeWriteRest): number => http.requests.filter((r) => /\/htmlpages\//.test(r.url)).length;

describe('HTML page creation (sitepages/pages + verify + htmlpages save)', () => {
  it('sends exactly the documented sequence and saves the approved HTML with a UTF-8 BOM as a draft', async () => {
    const { http, p } = make();
    const r = req();
    const created = await p.uploadFile(r);

    const writes = http.requests.filter((x) => x.method === 'POST');
    expect(writes.map((x) => api(x.url))).toEqual([
      'sitepages/pages',
      expect.stringMatching(/^htmlpages\/pages\(\d+\)\/save\(currentVersion=1,generateNewVersion=true\)$/)
    ]);
    expect(writes[0].body).toEqual({ Name: 'plan.html', ContentTypeId: HTML_PAGE_CONTENT_TYPE_ID });
    expect(writes[1].contentType).toBe('text/html; charset=utf-8');
    expect(writes[1].body).toBe(BOM + r.content);
    // The save names the verified item id, and the verifying read ran immediately before it.
    const id = /^sitepages\/pages$/.test(api(writes[0].url)) ? created.listItemId : undefined;
    expect(api(writes[1].url)).toContain('htmlpages/pages(' + id + ')');
    const before = http.requests[http.requests.indexOf(writes[1]) - 1];
    expect(before.method).toBe('GET');
    expect(api(before.url)).toBe(
      'web/GetFileByServerRelativePath(DecodedUrl=@filePath)?$select=UniqueId,ServerRelativeUrl,UIVersion,ListItemAllFields/Id,ListItemAllFields/ContentTypeId,ListItemAllFields/FileLeafRef&$expand=ListItemAllFields&@filePath=' +
        encodeURIComponent("'/sites/target/SitePages/plan.html'")
    );

    // Saved bytes: BOM first, then exactly the approved content.
    const stored = http.fileState('/sites/target/SitePages/plan.html');
    expect(stored && stored.text).toBe(BOM + r.content);
    expect(stored && stored.contentTypeId && stored.contentTypeId.indexOf(HTML_PAGE_CONTENT_TYPE_ID)).toBe(0);

    // Manifest entry: identity, version and modified time of the saved draft.
    expect(created).toMatchObject({
      kind: 'html-file',
      serverRelativeUrl: '/sites/target/SitePages/plan.html',
      url: 'https://contoso.sharepoint.com/sites/target/SitePages/plan.html',
      version: '0.2',
      published: false
    });
    expect(created.uniqueId).toBe(stored && stored.uniqueId);
    expect(created.modifiedAt).toBe(stored && stored.modifiedAt);
    expect(created.listItemId).toBe(stored && stored.listItemId);

    // Every request passed the policy; no generic upload, no other endpoint.
    expect(http.unexpected).toEqual([]);
    http.requests.forEach((x) => {
      expect(() =>
        assertAllowedWriteRequest(
          { method: x.method, url: x.url, body: x.method === 'POST' && !x.contentType ? x.body : undefined, textBody: !!x.contentType, ifMatch: x.ifMatch },
          POLICY
        )
      ).not.toThrow();
      expect(x.url).not.toMatch(/AddUsingPath|\/Files\/add|Overwrite/i);
    });

    // The completed page is this session's own: rollback may recycle it while unchanged.
    expect((await p.recycleCreated(created)).outcome).toBe('recycled');
  });

  it('does not double a BOM that the content already carries', async () => {
    const { http, p } = make();
    await p.uploadFile(req(BOM + '<!DOCTYPE html><title>x</title>'));
    const body = http.requests.filter((x) => /htmlpages/.test(x.url))[0].body as string;
    expect(body.charAt(0)).toBe(BOM);
    expect(body.charAt(1)).toBe('<');
  });

  it('a conflict-renamed page is a refusal with a record, never a success; nothing is saved into it and it is not auto-recycled', async () => {
    const { http, p } = make({ htmlRenames: { 'plan.html': 'plan(2).html' } });
    const e = await caught(p.uploadFile(req()));
    expect(e).toBeInstanceOf(WriteRefusedError);
    const err = e as WriteRefusedError;
    expect(err.reason).toBe('name-changed-by-server');
    expect(err.message).toMatch(/plan\(2\)\.html/);
    expect(err.message).toMatch(/UniqueId/);
    expect(err.message).toMatch(/remains/);
    expect(saves(http)).toBe(0);
    const renamed = http.fileState('/sites/target/SitePages/plan(2).html');
    expect(renamed && renamed.text).toBe('');
    expect(http.fileState('/sites/target/SitePages/plan.html')).toBeUndefined();

    const op = p.getOperationLog()[0];
    expect(op).toMatchObject({ kind: 'upload-file', status: 'refused', refusal: 'name-changed-by-server' });
    const record = op.created as ICreatedObject;
    expect(record).toMatchObject({ serverRelativeUrl: '/sites/target/SitePages/plan(2).html', published: false });
    expect(record.uniqueId).toBe(renamed && renamed.uniqueId);
    expect(record.listItemId).toBe(renamed && renamed.listItemId);
    // The guidance requires a person to confirm before the renamed item is removed.
    expect((await p.recycleCreated(record)).outcome).toBe('refused-not-ours');
    expect(http.fileState('/sites/target/SitePages/plan(2).html')).toBeDefined();
  });

  it.each([
    ['a different UniqueId', { UniqueId: '99999999-1111-4222-8333-999999999999' }, 'UniqueId'],
    ['a different item id', { ListItemAllFields: { Id: 4242, ContentTypeId: HTML_PAGE_CONTENT_TYPE_ID, FileLeafRef: 'plan.html' } }, 'item id'],
    ['another content type', { ListItemAllFields: { Id: ITEM_ID, ContentTypeId: '0x0101', FileLeafRef: 'plan.html' } }, 'content type'],
    ['a different FileLeafRef', { ListItemAllFields: { Id: ITEM_ID, ContentTypeId: HTML_PAGE_CONTENT_TYPE_ID, FileLeafRef: 'Plan.html' } }, 'file name'],
    ['a different location', { ServerRelativeUrl: '/sites/target/SitePages/other/plan.html' }, 'location'],
    ['no UIVersion', { UIVersion: undefined }, 'version'],
    ['UIVersion -1', { UIVersion: -1 }, 'version']
  ] as const)('a verifying read with %s stops before the save', async (_label, overrides, problem) => {
    const { http, p } = make({ htmlVerifyOverrides: overrides });
    const e = await caught(p.uploadFile(req()));
    expect(saves(http)).toBe(0);
    expect(e).toBeInstanceOf(WriteRefusedError);
    expect((e as WriteRefusedError).message).toMatch(/did not verify/);
    expect((e as WriteRefusedError).message).toContain('(' + problem + ' did not match)');
    // The created item is recorded for review, and this session will not recycle it.
    const record = p.getOperationLog()[0].created as ICreatedObject;
    expect(record.serverRelativeUrl).toBe('/sites/target/SitePages/plan.html');
    expect((await p.recycleCreated(record)).outcome).toBe('refused-not-ours');
  });

  it('accepts a child of the HTML Page content type and the AbsoluteUrl fallback for the location', async () => {
    const { http, p } = make({ htmlCreateOverrides: { Path: undefined, Url: undefined } });
    const created = await p.uploadFile(req());
    expect(created.serverRelativeUrl).toBe('/sites/target/SitePages/plan.html');
    expect(saves(http)).toBe(1);
  });

  it.each([
    ['no UniqueId', { UniqueId: undefined }],
    ['no item id', { Id: undefined }],
    ['a location outside this web', { Path: undefined, Url: undefined, AbsoluteUrl: 'https://contoso.sharepoint.com/sites/other/SitePages/plan.html' }],
    ['a traversal location', { Path: { DecodedUrl: 'SitePages/../../other/plan.html' } }]
  ])('a create response with %s saves nothing', async (_label, overrides) => {
    const { http, p } = make({ htmlCreateOverrides: overrides });
    const e = await caught(p.uploadFile(req()));
    expect(saves(http)).toBe(0);
    expect(e instanceof ProviderError || e instanceof WriteRefusedError).toBe(true);
  });

  it('a 409 on save is reported as a conflict and never retried or cleaned up', async () => {
    const { http, p } = make({ faults: [{ match: /\/htmlpages\//, method: 'POST', status: 409 }] });
    const e = await caught(p.uploadFile(req()));
    expect(e).toBeInstanceOf(ProviderError);
    expect((e as ProviderError).status).toBe(409);
    expect((e as Error).message).toMatch(/not retried/);
    expect(saves(http)).toBe(1);
    expect(http.requests.some((x) => /recycle/.test(x.url))).toBe(false);
    const record = p.getOperationLog()[0].created as ICreatedObject;
    expect(record).toBeDefined();
    expect((await p.recycleCreated(record)).outcome).toBe('refused-not-ours');
  });

  it('a save with no response is an unknown outcome, sent once', async () => {
    const http = new FakeWriteRest({ existingFiles: ORIGINALS });
    const flaky = {
      get: http.get.bind(http),
      postJson: http.postJson.bind(http),
      postText: (): Promise<never> => Promise.reject(new Error('offline'))
    };
    const p = new LiveWriteProvider({ http: flaky, config: safetyConfig() });
    const e = await caught(p.uploadFile(req()));
    expect((e as ProviderError).kind).toBe('transient');
    expect((e as Error).message).toMatch(/unknown/);
    expect(p.getOperationLog()[0].created).toBeDefined();
  });

  it('a save result without UIVersion is not treated as success', async () => {
    const { p } = make({ htmlSaveResponse: {} });
    const e = await caught(p.uploadFile(req()));
    expect((e as ProviderError).kind).toBe('invalid');
    expect(p.getOperationLog()[0].status).toBe('failed');
  });

  it('refuses more than 10 MiB including the BOM before any request is sent', async () => {
    const { http, p } = make();
    const limit = HTML_PAGE_MAX_SAVE_BYTES - 3;
    const over = 'a'.repeat(limit + 1);
    const e = await caught(p.uploadFile(req(over)));
    expect((e as WriteRefusedError).reason).toBe('invalid-request');
    expect(http.requests).toEqual([]);
    expect(utf8Length(withUtf8Bom('a'.repeat(limit)))).toBe(HTML_PAGE_MAX_SAVE_BYTES);
    expect(utf8Length(withUtf8Bom('é'))).toBe(5);
  });

  it.each([
    ['a .htm name', { fileName: 'plan.htm' }],
    ['a folder that is not Site Pages', { folderServerRelativeUrl: '/sites/target/Shared Documents' }],
    ['a sub-folder of Site Pages', { folderServerRelativeUrl: '/sites/target/SitePages/sub' }]
  ])('refuses %s without any write', async (_label, overrides) => {
    const { http, p } = make();
    const e = await caught(p.uploadFile({ ...req(), ...overrides }));
    expect((e as WriteRefusedError).reason).toBe('invalid-request');
    expect(http.postCount()).toBe(0);
  });

  it('MockWriteProvider follows the same rules: BOM saved, draft result, Site Pages only, 10 MiB cap', async () => {
    const m = new MockWriteProvider({ ...safetyConfig(), existingFiles: ORIGINALS, now: () => '2026-12-05T12:00:00Z' });
    const r = req();
    const created = await m.uploadFile(r);
    expect(created).toMatchObject({ kind: 'html-file', published: false, version: '0.2' });
    const stored = m.files().filter((f) => f.serverRelativeUrl === '/sites/target/SitePages/plan.html')[0];
    expect(stored.text).toBe(BOM + r.content);
    await expect(m.uploadFile({ ...req(), fileName: 'other.html', folderServerRelativeUrl: '/sites/target/Shared Documents' })).rejects.toMatchObject({
      reason: 'invalid-request'
    });
    await expect(m.uploadFile(req('a'.repeat(HTML_PAGE_MAX_SAVE_BYTES), 'big.html'))).rejects.toMatchObject({ reason: 'invalid-request' });
  });
});
