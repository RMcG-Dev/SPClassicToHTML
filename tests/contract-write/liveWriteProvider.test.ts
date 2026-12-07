/**
 * LiveWriteProvider specifics beyond the shared contract: the exact requests it sends (audited
 * against the write request policy), CanvasContent1 shape, error mapping and no retries.
 */
import {
  type IHtmlPagesSettings,
  type IWriteHttp,
  ProviderError,
  WriteRefusedError,
  isProviderError,
  stableHash
} from '../../src/contracts';
import { LiveWriteProvider } from '../../src/engine/write/provider/LiveWriteProvider';
import { assertAllowedWriteRequest } from '../../src/engine/write/provider/writeRequestPolicy';
import { FakeWriteRest, type IFakeWriteRestOptions } from './support/fakeWriteRest';
import { IMAGE_ID, ORIGINALS, OTHER, TARGET, pageRequest, safetyConfig, uploadRequest } from './support/writeProviderContract';

function make(opts: IFakeWriteRestOptions = {}): { http: FakeWriteRest; p: LiveWriteProvider } {
  const http = new FakeWriteRest({ existingFiles: ORIGINALS, ...opts });
  let t = Date.parse('2026-12-05T12:00:00Z');
  const p = new LiveWriteProvider({ http, config: safetyConfig(), now: () => new Date((t += 1000)).toISOString() });
  return { http, p };
}

async function caught(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a rejection');
}

const POLICY = { allowList: [TARGET], tenantHosts: ['contoso.sharepoint.com', 'contoso-my.sharepoint.com'] };

describe('LiveWriteProvider request audit', () => {
  it('a full create, upload and recycle sends only allowed GET and POST requests', async () => {
    const { http, p } = make();
    const page = await p.createModernPage(pageRequest({ publish: true }));
    const file = await p.uploadFile(uploadRequest());
    await p.recycleCreated(page);
    await p.recycleCreated(file);
    expect(http.unexpected).toEqual([]);
    expect(http.requests.length).toBeGreaterThan(10);
    http.requests.forEach((r) => {
      expect(['GET', 'POST']).toContain(r.method);
      expect(() =>
        assertAllowedWriteRequest(
          { method: r.method, url: r.url, body: r.method === 'POST' && !r.contentType ? r.body : undefined, ifMatch: r.ifMatch, textBody: !!r.contentType },
          POLICY
        )
      ).not.toThrow();
      expect(r.url).not.toMatch(/Overwrite=true|EnsureUniqueFileName|X-HTTP-Method/i);
    });
    const posts = http.requests.filter((r) => r.method === 'POST').map((r) => r.url.replace(/^.*\/_api\//, ''));
    expect(posts).toEqual([
      'sitepages/pages',
      expect.stringMatching(/^sitepages\/pages\(\d+\)\/checkoutpage$/),
      expect.stringMatching(/^sitepages\/pages\(\d+\)\/savepage$/),
      expect.stringMatching(/^sitepages\/pages\(\d+\)\/savepage$/),
      expect.stringMatching(/^sitepages\/pages\(\d+\)\/publish$/),
      // Round 3: an HTML page is created with sitepages/pages and saved with htmlpages, never uploaded.
      'sitepages/pages',
      expect.stringMatching(/^htmlpages\/pages\(\d+\)\/save\(currentVersion=1,generateNewVersion=true\)$/),
      "web/GetFileByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2FSitePages%2FWelcome-modern.aspx')/recycle()",
      "web/GetFileByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2FSitePages%2Fstarter.html')/recycle()"
    ]);
    const creates = http.requests.filter((r) => /\/sitepages\/pages$/.test(r.url));
    expect(creates.map((c) => c.body)).toEqual([
      { PageLayoutType: 'Article', PromotedState: 0 },
      { Name: 'starter.html', ContentTypeId: '0x0101009D1CB255DA76424F860D91F20E6C411800EE3B4FE2C29A4DCDB55229ADEB3DBFE4' }
    ]);
    expect(http.requests.some((r) => /AddUsingPath/i.test(r.url))).toBe(false);
    const saves = http.requests.filter((r) => /savepage$/.test(r.url));
    saves.forEach((s) => expect(s.ifMatch).toBe('*'));
    // First save names the file from the base name; the content goes only into the second save.
    expect(saves[0].body).toEqual({ Title: 'Welcome-modern' });
    expect(Object.keys(saves[1].body as object).sort()).toEqual(['CanvasContent1', 'Description', 'Title']);
  });

  it('the existence check comes first: an existing name sends no POST at all', async () => {
    const { http, p } = make();
    await caught(p.createModernPage(pageRequest({ fileName: 'Home.aspx' })));
    expect(http.postCount()).toBe(0);
    expect(http.requests.every((r) => r.method === 'GET')).toBe(true);
  });

  it('a target outside the allow-list sends no request at all', async () => {
    const { http, p } = make();
    await caught(p.createModernPage(pageRequest({ webUrl: OTHER })));
    await caught(p.uploadFile(uploadRequest({ webUrl: OTHER, folderServerRelativeUrl: '/sites/other/SitePages' })));
    await caught(p.getHtmlFilesState('https://fabrikam.example.com/sites/target'));
    expect(http.requests).toEqual([]);
  });

  it('encodes quotes and special characters in decodedurl', async () => {
    const { http, p } = make();
    await p.getFileState(TARGET, "/sites/target/SitePages/O'Brien & co #1.aspx");
    expect(http.requests[0].url).toContain("decodedurl='%2Fsites%2Ftarget%2FSitePages%2FO''Brien%20%26%20co%20%231.aspx'");
  });
});

describe('LiveWriteProvider CanvasContent1', () => {
  it('serialises text (controlType 4) and web parts (controlType 3) with positions and emphasis', async () => {
    const { http, p } = make();
    await p.createModernPage(pageRequest());
    const save = http.requests.filter((r) => /savepage$/.test(r.url))[1];
    const controls = JSON.parse((save.body as { CanvasContent1: string }).CanvasContent1) as Record<string, unknown>[];
    expect(controls).toHaveLength(4);
    expect(controls[0]).toMatchObject({
      controlType: 4,
      displayMode: 2,
      editorType: 'CKEditor',
      innerHTML: '<h2>Welcome</h2><p>Converted from the classic page.</p>',
      emphasis: { zoneEmphasis: 2 },
      position: { zoneIndex: 1, sectionIndex: 1, controlIndex: 1, sectionFactor: 6, layoutIndex: 1 }
    });
    expect(controls[1]).toMatchObject({
      controlType: 3,
      webPartId: IMAGE_ID,
      emphasis: { zoneEmphasis: 2 },
      position: { zoneIndex: 1, sectionIndex: 2, controlIndex: 1, sectionFactor: 6, layoutIndex: 1 },
      webPartData: {
        id: IMAGE_ID,
        title: 'Logo',
        properties: { imageSourceType: 2, altText: 'Logo' },
        serverProcessedContent: { imageSources: { imageSource: '/sites/target/SiteAssets/logo.png' } }
      }
    });
    expect(controls[2]).toMatchObject({ controlType: 4, emphasis: {}, position: { zoneIndex: 2, sectionIndex: 1, sectionFactor: 12 } });
    expect(controls[3]).toEqual({ controlType: 0, pageSettingsSlice: { isDefaultDescription: true, isDefaultThumbnail: true } });
  });
});

describe('LiveWriteProvider error mapping (no retries)', () => {
  it('429 with Retry-After becomes ProviderError throttled with retryAfterMs, sent once, logged as failed', async () => {
    const { http, p } = make({ faults: [{ match: /\/sitepages\/pages$/, method: 'POST', status: 429, headers: { 'Retry-After': '7' } }] });
    const e = await caught(p.createModernPage(pageRequest()));
    expect(isProviderError(e)).toBe(true);
    expect((e as ProviderError).kind).toBe('throttled');
    expect((e as ProviderError).retryAfterMs).toBe(7000);
    expect(http.requests.filter((r) => /\/sitepages\/pages$/.test(r.url))).toHaveLength(1);
    expect(p.getOperationLog()[0]).toMatchObject({ status: 'failed' });
    expect(p.getOperationLog()[0].reason).toMatchObject({ text: expect.stringMatching(/429/) });
  });

  it('503 after the page was created still records the created draft for rollback', async () => {
    const { http, p } = make({ faults: [{ match: /\/publish$/, status: 503 }] });
    const e = await caught(p.createModernPage(pageRequest({ publish: true })));
    expect((e as ProviderError).kind).toBe('throttled');
    const op = p.getOperationLog()[0];
    expect(op.status).toBe('failed');
    expect(op.created && op.created.serverRelativeUrl).toBe('/sites/target/SitePages/Welcome-modern.aspx');
    expect((await p.recycleCreated(op.created as NonNullable<typeof op.created>)).outcome).toBe('recycled');
    expect(http.unexpected).toEqual([]);
  });

  it('when the read-back after a failure also fails, the page is still recorded and rollback leaves it for review (review M1)', async () => {
    const { p } = make({
      faults: [
        { match: /\/savepage$/, status: 429, headers: { 'Retry-After': '3' } },
        { match: /\/sitepages\/pages\(\d+\)\?/, method: 'GET', status: 429, times: 5 }
      ]
    });
    const e = await caught(p.createModernPage(pageRequest()));
    expect((e as ProviderError).kind).toBe('throttled');
    const op = p.getOperationLog()[0];
    expect(op.created).toBeDefined();
    const created = op.created as NonNullable<typeof op.created>;
    expect(created.uniqueId).toBe('');
    expect(created.listItemId).toBeGreaterThan(0);
    expect(created.serverRelativeUrl).toBe('/sites/target/SitePages/Welcome-modern.aspx');
    const r = await p.recycleCreated(created);
    expect(r.outcome).not.toBe('recycled');
  });

  it('refuses to recycle an object this instance did not create, even with a matching live state (review M3)', async () => {
    const { http, p } = make();
    const original = Object.keys(ORIGINALS)[0];
    const state = await p.getFileState(TARGET, original);
    const before = http.requests.length;
    const r = await p.recycleCreated({
      kind: 'modern-page',
      siteUrl: TARGET,
      webUrl: TARGET,
      url: 'https://contoso.sharepoint.com' + original,
      serverRelativeUrl: original,
      uniqueId: state.uniqueId || '',
      createdAt: '2026-12-05T12:00:00Z',
      version: state.version || '',
      modifiedAt: state.modifiedAt || '',
      published: true
    });
    expect(r.outcome).toBe('refused-not-ours');
    expect(http.requests.length).toBe(before);
  });

  it('403 is a failure with a reason, not a refusal', async () => {
    const { p } = make({ faults: [{ match: /\/sitepages\/pages$/, method: 'POST', status: 403 }] });
    const e = await caught(p.createModernPage(pageRequest()));
    expect((e as ProviderError).kind).toBe('access-denied');
    expect(p.getOperationLog()[0]).toMatchObject({ status: 'failed', reason: { ruleId: 'WRITE-FAILED' } });
  });

  it('a name taken meanwhile (the service conflict-renames) is a name-changed refusal and the original is untouched', async () => {
    const { http, p } = make({
      // The existence read says "free", then the create finds the name taken: a race.
      faults: [{ match: /existing\.html'\)\?\$select=Exists/, method: 'GET', status: 404 }]
    });
    const content = 'x';
    const e = await caught(
      p.uploadFile(uploadRequest({ fileName: 'existing.html', content, approval: { approvedAt: 'x', contentHash: stableHash(content), allowHtmlFilesAttested: true } }))
    );
    expect(e).toBeInstanceOf(WriteRefusedError);
    expect((e as WriteRefusedError).reason).toBe('name-changed-by-server');
    expect(http.fileState('/sites/target/SitePages/existing.html')).toMatchObject({ text: '<p>existing</p>', version: '1.0' });
    expect(http.requests.some((r) => /htmlpages/.test(r.url))).toBe(false);
  });

  it('a network failure becomes a transient ProviderError', async () => {
    const http: IWriteHttp = {
      get: () => Promise.reject(new Error('offline')),
      postJson: () => Promise.reject(new Error('offline')),
      postText: () => Promise.reject(new Error('offline'))
    };
    const p = new LiveWriteProvider({ http, config: safetyConfig() });
    const e = await caught(p.getFileState(TARGET, '/sites/target/SitePages/Home.aspx'));
    expect((e as ProviderError).kind).toBe('transient');
  });

  it('a throttled recycle is thrown (the caller decides on a retry) and logged as failed', async () => {
    const { p } = make({ faults: [{ match: /recycle\(\)$/, status: 429 }] });
    const created = await p.createModernPage(pageRequest());
    const e = await caught(p.recycleCreated(created));
    expect((e as ProviderError).kind).toBe('throttled');
    expect(p.getOperationLog().slice(-1)[0]).toMatchObject({ kind: 'recycle', status: 'failed' });
  });

  it('getHtmlFilesState reports unknown when the features cannot be read', async () => {
    const { p } = make({ faults: [{ match: /web\/features/, status: 403 }] });
    expect(await p.getHtmlFilesState(TARGET)).toMatchObject({ htmlPagesFeature: 'unknown', allowHtmlFiles: 'unknown' });
  });

  it('refuses an upload when Allow HTML files is known to be disabled', async () => {
    class DisabledLive extends LiveWriteProvider {
      public async getHtmlFilesState(): Promise<IHtmlPagesSettings> {
        return { htmlPagesFeature: 'active', allowHtmlFiles: 'disabled' };
      }
    }
    const http = new FakeWriteRest({ existingFiles: ORIGINALS });
    const p = new DisabledLive({ http, config: safetyConfig() });
    const e = await caught(p.uploadFile(uploadRequest()));
    expect((e as WriteRefusedError).reason).toBe('html-files-disabled');
    expect(http.postCount()).toBe(0);
  });

  it('refuses construction without an HTTP client', () => {
    expect(() => new LiveWriteProvider({ http: undefined as unknown as IWriteHttp, config: safetyConfig() })).toThrow(WriteRefusedError);
  });
});
