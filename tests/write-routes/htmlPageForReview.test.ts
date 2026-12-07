/**
 * Round 3 review fixes (WS-R): an HTML page item created by sitepages/pages that does not complete the
 * verified save must reach BOTH callers' rollback manifests as a review-only entry; the web part of
 * the returned path is compared case-insensitively; and the read-back after the save must be the
 * item created in step 1.
 */
import { type ICreatedObject, type IHtmlStarterFile, ProviderError, WriteRefusedError, stableHash } from '../../src/contracts';
import { createdForReviewOf } from '../../src/engine/write';
import { LiveWriteProvider } from '../../src/engine/write/provider/LiveWriteProvider';
import { createConvertService } from '../../src/ui/convert/convertService';
import { ToolkitPublishService } from '../../src/ui/toolkit-publish/toolkitPublishService';
import { createDomHtmlParser } from '../../src/engine/shared';
import { MockProvider, createDemoTenant } from '../../src/engine';
import { FakeWriteRest, type IFakeWriteRestOptions } from '../contract-write/support/fakeWriteRest';
import { ORIGINALS, TARGET, grantFor, safetyConfig } from '../contract-write/support/writeProviderContract';

const HTML = '<!DOCTYPE html><title>Plan</title><p>Plan</p>';
const approval = { approvedAt: '2026-12-05T09:30:00Z', contentHash: stableHash(HTML), allowHtmlFilesAttested: true };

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

const saves = (http: FakeWriteRest): number => http.requests.filter((r) => /\/htmlpages\//.test(r.url)).length;
const RENAME: IFakeWriteRestOptions = { htmlRenames: { 'plan.html': 'plan(2).html' } };

function convertService(p: LiveWriteProvider): ReturnType<typeof createConvertService> {
  return createConvertService({
    grant: grantFor(TARGET),
    settings: { enabled: true, targetAllowList: [TARGET], waveSize: 10, publishPages: false, targetNameSuffix: '-modern', storeManifestInSite: false },
    tenantHosts: ['contoso.sharepoint.com'],
    getAssessment: () => undefined,
    readProvider: new MockProvider(createDemoTenant()),
    writeProvider: p,
    parser: createDomHtmlParser(),
    clock: { now: () => Date.parse('2026-12-05T00:00:00Z'), sleep: () => Promise.resolve() },
    now: () => '2026-12-05T13:00:00.000Z'
  });
}

const starter: IHtmlStarterFile = {
  id: 'st-1',
  sourceFindingId: 'f-1',
  fileName: 'plan.html',
  html: HTML,
  dataNotes: [],
  todos: [],
  generatedAt: '2026-12-05T09:00:00Z',
  contentHash: stableHash(HTML)
};

describe('a created but unconfirmed HTML page reaches the rollback manifest (review only)', () => {
  it.each([
    ['a conflict rename', RENAME, '/sites/target/SitePages/plan(2).html'],
    ['a failed verification', { htmlVerifyOverrides: { UIVersion: undefined } }, '/sites/target/SitePages/plan.html'],
    ['a 409 on save', { faults: [{ match: /\/htmlpages\//, method: 'POST', status: 409 }] }, '/sites/target/SitePages/plan.html'],
    ['a save result without a version', { htmlSaveResponse: {} }, '/sites/target/SitePages/plan.html']
  ] as [string, IFakeWriteRestOptions, string][])('%s: the error carries the record', async (_label, opts, path) => {
    const { http, p } = make(opts);
    const e = await caught(
      p.uploadFile({ runId: 'r', webUrl: TARGET, folderServerRelativeUrl: '/sites/target/SitePages', fileName: 'plan.html', content: HTML, approval })
    );
    expect(e instanceof WriteRefusedError || e instanceof ProviderError).toBe(true);
    const record = createdForReviewOf(e) as ICreatedObject;
    expect(record).toMatchObject({ kind: 'html-file', serverRelativeUrl: path, version: '', published: false });
    expect(record.uniqueId).toBe((http.fileState(path) as { uniqueId: string }).uniqueId);
    // Review only: never recyclable by this session.
    expect((await p.recycleCreated(record)).outcome).toBe('refused-not-ours');
  });

  it('nothing is attached when the refusal happens before anything was created', async () => {
    const { p } = make();
    const e = await caught(
      p.uploadFile({ runId: 'r', webUrl: TARGET, folderServerRelativeUrl: '/sites/target/SitePages', fileName: 'Home.aspx', content: HTML, approval })
    );
    expect(createdForReviewOf(e)).toBeUndefined();
    expect(createdForReviewOf(new Error('x'))).toBeUndefined();
    expect(createdForReviewOf(undefined)).toBeUndefined();
  });

  it('ToolkitPublishService lists the renamed item in its manifest, and the message is true', async () => {
    const { p } = make(RENAME);
    const svc = new ToolkitPublishService(p, () => '2026-12-05T13:00:00.000Z');
    const e = await caught(svc.upload({ webUrl: TARGET, fileName: 'plan.html', html: HTML, approval }));
    expect((e as WriteRefusedError).reason).toBe('name-changed-by-server');
    expect((e as Error).message).toMatch(/listed in the manifest/);
    const entries = svc.getManifest().entries;
    expect(entries.map((x) => x.serverRelativeUrl)).toEqual(['/sites/target/SitePages/plan(2).html']);
    expect(entries[0].version).toBe('');
  });

  it('ConvertService.uploadStarter lists the renamed item in its manifest', async () => {
    const { p } = make(RENAME);
    const svc = convertService(p);
    const e = await caught(svc.uploadStarter(starter, TARGET, approval));
    expect((e as WriteRefusedError).reason).toBe('name-changed-by-server');
    expect(svc.getManifest().entries.map((x) => x.serverRelativeUrl)).toEqual(['/sites/target/SitePages/plan(2).html']);
  });
});

describe('web path case', () => {
  it('a web URL typed in another case than the server spelling creates and saves the page (no false rename)', async () => {
    // The server spells the web /sites/Target; the request (and allow-list) use /sites/target.
    const { http, p } = make({ webPathCasing: { '/sites/target': '/sites/Target' } });
    const created = await p.uploadFile({
      runId: 'r',
      webUrl: TARGET,
      folderServerRelativeUrl: '/sites/target/SitePages',
      fileName: 'plan.html',
      content: HTML,
      approval
    });
    expect(saves(http)).toBe(1);
    expect(created.serverRelativeUrl).toBe('/sites/Target/SitePages/plan.html');
    expect(created.version).not.toBe('');
  });

  it('a file name that differs only in case is still a rename', async () => {
    const { http, p } = make({ htmlRenames: { 'plan.html': 'Plan.html' } });
    const e = await caught(
      p.uploadFile({ runId: 'r', webUrl: TARGET, folderServerRelativeUrl: '/sites/target/SitePages', fileName: 'plan.html', content: HTML, approval })
    );
    expect((e as WriteRefusedError).reason).toBe('name-changed-by-server');
    expect(saves(http)).toBe(0);
  });
});

describe('read-back after the save', () => {
  it('a different UniqueId at the address after the save is refused with a record and is not recyclable', async () => {
    const { http, p } = make({ htmlSaveSwapsUniqueId: true });
    const e = await caught(
      p.uploadFile({ runId: 'r', webUrl: TARGET, folderServerRelativeUrl: '/sites/target/SitePages', fileName: 'plan.html', content: HTML, approval })
    );
    expect(e).toBeInstanceOf(WriteRefusedError);
    expect((e as Error).message).toMatch(/not the HTML page that was created/);
    const record = createdForReviewOf(e) as ICreatedObject;
    const now = http.fileState('/sites/target/SitePages/plan.html') as { uniqueId: string };
    expect(record.uniqueId).not.toBe(now.uniqueId);
    expect((await p.recycleCreated({ ...record, uniqueId: now.uniqueId })).outcome).toBe('refused-not-ours');
    expect((await p.recycleCreated(record)).outcome).toBe('refused-not-ours');
  });
});
