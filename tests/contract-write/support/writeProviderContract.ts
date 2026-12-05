/**
 * ONE contract suite for every IWritableSharePointProvider (W3, W4, W6, W8, D-032, D-037, D-041,
 * D-045). It runs against MockWriteProvider and against LiveWriteProvider over FakeWriteRest, with
 * identical data, so both enforce the same safety rails.
 */
import {
  type ICreatedObject,
  type ICreatePageRequest,
  type IModernPageContent,
  type IUploadFileRequest,
  type IWritableSharePointProvider,
  type IWriteSafetyConfig,
  WRITABLE_PROVIDER_METHODS,
  WriteRefusedError,
  stableHash
} from '../../../src/contracts';

export const HOST = 'contoso.sharepoint.com';
export const TARGET = 'https://contoso.sharepoint.com/sites/target';
export const TARGET_SUB = 'https://contoso.sharepoint.com/sites/target/team';
export const OTHER = 'https://contoso.sharepoint.com/sites/other';
export const NO_PAGES_WEB = 'https://contoso.sharepoint.com/sites/target/blog';
export const IMAGE_ID = 'd1d91016-032f-456d-98a4-721247c305e8';
export const LIST_ID = 'f92bf067-bc19-489e-a556-7fe95f508720';

/** Files that exist before any test (originals). */
export const ORIGINALS: Record<string, string> = {
  '/sites/target/SitePages/Home.aspx': 'classic home',
  '/sites/target/SitePages/Team-News-modern.aspx': 'an existing modern page',
  '/sites/target/SitePages/existing.html': '<p>existing</p>',
  "/sites/target/SitePages/O'Brien notes.aspx": 'quoted name',
  '/sites/other/SitePages/Home.aspx': 'other site'
};

export function grantFor(site: string): IWriteSafetyConfig['grant'] {
  return { enabled: true, siteCollectionUrl: site, typedConfirmation: site, grantedAt: '2026-12-05T09:00:00Z' };
}

export function safetyConfig(overrides: Partial<IWriteSafetyConfig> = {}): IWriteSafetyConfig {
  return { grant: grantFor(TARGET), allowList: [TARGET], tenantHosts: [HOST, 'contoso-my.sharepoint.com'], ...overrides };
}

export interface IHarnessOptions {
  config?: IWriteSafetyConfig;
  htmlFiles?: 'enabled' | 'disabled' | 'unknown';
  htmlFeatureActive?: boolean;
  /** Requested base name -> server's file name. */
  serverRenames?: Record<string, string>;
}

export interface IWriteHarness {
  provider: IWritableSharePointProvider;
  /** A person edits the file after creation. */
  editFile(serverRelativeUrl: string): void;
  /** Every server-relative path changed on the "server". */
  mutatedPaths(): string[];
}

export type HarnessFactory = (options: IHarnessOptions) => IWriteHarness;
/** Constructs the provider only (to test constructor refusals). */
export type ProviderConstructor = (config: IWriteSafetyConfig) => IWritableSharePointProvider;

export function sampleContent(title = 'Team News'): IModernPageContent {
  return {
    title,
    description: 'Converted page',
    sections: [
      {
        layout: 'TwoColumn',
        emphasis: 2,
        columns: [
          { factor: 6, controls: [{ type: 'text', html: '<h2>Welcome</h2><p>Converted from the classic page.</p>' }] },
          {
            factor: 6,
            controls: [
              {
                type: 'webpart',
                webPartId: IMAGE_ID,
                name: 'Image',
                title: 'Logo',
                properties: { imageSourceType: 2, altText: 'Logo' },
                serverProcessedContent: { imageSources: { imageSource: '/sites/target/SiteAssets/logo.png' } }
              }
            ]
          }
        ]
      },
      { layout: 'OneColumn', columns: [{ factor: 12, controls: [{ type: 'text', html: '<p>Second section</p>' }] }] }
    ]
  };
}

export function pageRequest(overrides: Partial<ICreatePageRequest> = {}): ICreatePageRequest {
  return {
    runId: 'run-1',
    waveId: 'wave-1',
    webUrl: TARGET,
    fileName: 'Welcome-modern.aspx',
    content: sampleContent(),
    publish: false,
    sourceUrl: TARGET + '/SitePages/Welcome.aspx',
    ...overrides
  };
}

export function uploadRequest(overrides: Partial<IUploadFileRequest> = {}): IUploadFileRequest {
  const content = '<!doctype html><title>Starter</title><p>Hello</p>';
  return {
    runId: 'run-1',
    webUrl: TARGET,
    folderServerRelativeUrl: '/sites/target/SitePages',
    fileName: 'starter.html',
    content,
    approval: { approvedAt: '2026-12-05T09:30:00Z', contentHash: stableHash(content), allowHtmlFilesAttested: true },
    ...overrides
  };
}

async function refusal(p: Promise<unknown>): Promise<WriteRefusedError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof WriteRefusedError) return e;
    throw new Error('Expected WriteRefusedError, got ' + String(e));
  }
  throw new Error('Expected a refusal, but the call succeeded.');
}

export interface IContractCapabilities {
  /** The provider can know 'Allow HTML files' is disabled (Mock); Live always reports unknown (F-12). */
  canReportHtmlFilesDisabled: boolean;
}

export function runWriteProviderContract(
  name: string,
  makeHarness: HarnessFactory,
  construct: ProviderConstructor,
  capabilities: IContractCapabilities
): void {
  describe(name + ' - write provider contract', () => {
    const originalPaths = Object.keys(ORIGINALS).map((p) => p.toLowerCase());
    const touchesOriginal = (h: IWriteHarness): string[] => h.mutatedPaths().filter((p) => originalPaths.indexOf(p.toLowerCase()) >= 0);

    // ---- construction (W3) ----------------------------------------------------------------
    describe('constructor refuses without a valid grant and allow-list', () => {
      it('accepts a valid configuration', () => {
        const p = construct(safetyConfig());
        expect(p.allowList).toEqual([TARGET]);
        WRITABLE_PROVIDER_METHODS.forEach((m) => expect(m in p).toBe(true));
      });
      it.each([
        ['missing grant', { grant: undefined as unknown as IWriteSafetyConfig['grant'] }, 'convert-mode-off'],
        ['grant switched off', { grant: { ...grantFor(TARGET), enabled: false as unknown as true } }, 'convert-mode-off'],
        ['typed confirmation mismatch', { grant: { ...grantFor(TARGET), typedConfirmation: OTHER } }, 'invalid-grant'],
        ['empty typed confirmation', { grant: { ...grantFor(TARGET), typedConfirmation: '' } }, 'invalid-grant'],
        ['empty allow-list', { allowList: [] }, 'invalid-grant'],
        ['off-tenant allow-list entry', { allowList: ['https://fabrikam.example.com/sites/x'] }, 'off-tenant'],
        ['http allow-list entry', { allowList: ['http://contoso.sharepoint.com/sites/target'] }, 'invalid-grant'],
        ['allow-list entry with credentials', { allowList: ['https://u:p@contoso.sharepoint.com/sites/target'] }, 'invalid-grant'],
        ['no tenant hosts', { tenantHosts: [] }, 'invalid-grant'],
        // D-052 (review H1): the typed site collection must cover every allow-list entry.
        ['allow-list entry outside the confirmed site collection', { allowList: [TARGET, OTHER] }, 'invalid-grant'],
        ['allow-list entry sharing only a prefix with the confirmed site', { allowList: [TARGET + 'x'] }, 'invalid-grant']
      ] as const)('%s', (_label, overrides, reason) => {
        let err: unknown;
        try {
          construct(safetyConfig(overrides as Partial<IWriteSafetyConfig>));
        } catch (e) {
          err = e;
        }
        expect(err).toBeInstanceOf(WriteRefusedError);
        expect((err as WriteRefusedError).reason).toBe(reason);
      });
      it('the allow-list is frozen after construction', () => {
        const p = construct(safetyConfig());
        expect(Object.isFrozen(p.allowList)).toBe(true);
      });
    });

    it('isAllowedTarget never throws and accepts only https URLs inside the allow-list on a tenant host', () => {
      const p = makeHarness({}).provider;
      expect(p.isAllowedTarget(TARGET + '/SitePages/x.aspx')).toBe(true);
      expect(p.isAllowedTarget(TARGET_SUB)).toBe(true);
      [
        OTHER,
        'https://contoso.sharepoint.com/sites/targetX',
        'http://contoso.sharepoint.com/sites/target',
        'https://user:pw@contoso.sharepoint.com/sites/target',
        'https://fabrikam.example.com/sites/target',
        // eslint-disable-next-line no-script-url -- hostile input under test
        'javascript:alert(1)',
        '"><script>alert(1)</script>',
        '',
        undefined as unknown as string
      ].forEach((u) => expect(p.isAllowedTarget(u)).toBe(false));
    });

    // ---- create (W3, W4, W8) -----------------------------------------------------------------
    describe('createModernPage', () => {
      it('creates a new page side by side, records it and reads it back', async () => {
        const h = makeHarness({});
        const created = await h.provider.createModernPage(pageRequest());
        expect(created.kind).toBe('modern-page');
        expect(created.serverRelativeUrl).toBe('/sites/target/SitePages/Welcome-modern.aspx');
        expect(created.url).toBe('https://contoso.sharepoint.com/sites/target/SitePages/Welcome-modern.aspx');
        expect(created.siteUrl).toBe(TARGET);
        expect(created.published).toBe(false);
        expect(created.uniqueId).toBeTruthy();
        const state = await h.provider.getFileState(TARGET, created.serverRelativeUrl);
        expect(state.exists).toBe(true);
        expect(state.uniqueId).toBe(created.uniqueId);
        expect(state.version).toBe(created.version);
        expect(state.modifiedAt).toBe(created.modifiedAt);
        const snap = await h.provider.getModernPage(TARGET, created.serverRelativeUrl);
        expect(snap.title).toBe('Team News');
        expect(snap.sections).toEqual(sampleContent().sections);
        expect(snap.unrecognisedControls).toEqual([]);
        expect(touchesOriginal(h)).toEqual([]);
        const log = h.provider.getOperationLog();
        expect(log).toHaveLength(1);
        expect(log[0]).toMatchObject({ kind: 'create-page', status: 'succeeded', runId: 'run-1', waveId: 'wave-1', created });
        expect(log[0].sourceUrl).toBe(TARGET + '/SitePages/Welcome.aspx');
      });

      it('publishes only when asked', async () => {
        const h = makeHarness({});
        const created = await h.provider.createModernPage(pageRequest({ publish: true }));
        expect(created.published).toBe(true);
        expect(created.version).toBe('1.0');
      });

      it('creates in a subweb inside the allow-list', async () => {
        const h = makeHarness({});
        const created = await h.provider.createModernPage(pageRequest({ webUrl: TARGET_SUB }));
        expect(created.serverRelativeUrl).toBe('/sites/target/team/SitePages/Welcome-modern.aspx');
        expect(created.siteUrl).toBe(TARGET);
      });

      it.each([
        ['another site collection', OTHER, 'outside-allow-list'],
        ['a look-alike prefix', 'https://contoso.sharepoint.com/sites/targetX', 'outside-allow-list'],
        ['an off-tenant host', 'https://fabrikam.example.com/sites/target', 'off-tenant'],
        ['http://', 'http://contoso.sharepoint.com/sites/target', 'outside-allow-list'],
        ['a URL with credentials', 'https://user:pw@contoso.sharepoint.com/sites/target', 'outside-allow-list']
      ])('refuses a write to %s and changes nothing', async (_label, webUrl, reason) => {
        const h = makeHarness({});
        const err = await refusal(h.provider.createModernPage(pageRequest({ webUrl })));
        expect(err.reason).toBe(reason);
        expect(h.mutatedPaths()).toEqual([]);
        const log = h.provider.getOperationLog();
        expect(log).toHaveLength(1);
        expect(log[0]).toMatchObject({ kind: 'create-page', status: 'refused', refusal: reason });
      });

      it('never overwrites an existing page name: refusal, nothing changed, no retry under another name', async () => {
        const h = makeHarness({});
        const before = await h.provider.getFileState(TARGET, '/sites/target/SitePages/Team-News-modern.aspx');
        const err = await refusal(h.provider.createModernPage(pageRequest({ fileName: 'Team-News-modern.aspx' })));
        expect(err.reason).toBe('target-exists');
        expect(h.mutatedPaths()).toEqual([]);
        const after = await h.provider.getFileState(TARGET, '/sites/target/SitePages/Team-News-modern.aspx');
        expect(after).toEqual(before);
        const log = h.provider.getOperationLog();
        expect(log.filter((o) => o.kind === 'create-page')).toHaveLength(1);
        expect(log[0]).toMatchObject({ status: 'refused', refusal: 'target-exists' });
        expect(log[0].created).toBeUndefined();
      });

      it('treats an existing name case-insensitively and with a quote in it', async () => {
        const h = makeHarness({});
        expect((await refusal(h.provider.createModernPage(pageRequest({ fileName: 'team-news-MODERN.aspx' })))).reason).toBe(
          'target-exists'
        );
        expect((await refusal(h.provider.createModernPage(pageRequest({ fileName: "O'Brien notes.aspx" })))).reason).toBe(
          'target-exists'
        );
        expect(h.mutatedPaths()).toEqual([]);
      });

      it.each([
        ['an event handler', '<img src=x onerror=alert(1)>'],
        ['a script element', '"><script>alert(1)</script>'],
        ['a javascript: URL', '<a href="javascript:alert(1)">x</a>'],
        ['an iframe', '<iframe src="https://example.com"></iframe>']
      ])('refuses text HTML with %s', async (_label, html) => {
        const h = makeHarness({});
        const content = sampleContent();
        content.sections[0].columns[0].controls = [{ type: 'text', html }];
        const err = await refusal(h.provider.createModernPage(pageRequest({ content })));
        expect(err.reason).toBe('unsafe-content');
        expect(h.mutatedPaths()).toEqual([]);
        expect(h.provider.getOperationLog()[0]).toMatchObject({ status: 'refused', refusal: 'unsafe-content' });
      });

      it('refuses unsafe HTML inside web part content and an invalid web part id', async () => {
        const h = makeHarness({});
        const bad = sampleContent();
        bad.sections[0].columns[1].controls = [
          { type: 'webpart', webPartId: LIST_ID, name: 'List', properties: {}, serverProcessedContent: { htmlStrings: { x: '<img src=x onerror=alert(1)>' } } }
        ];
        expect((await refusal(h.provider.createModernPage(pageRequest({ content: bad })))).reason).toBe('unsafe-content');
        const badId = sampleContent();
        badId.sections[0].columns[1].controls = [{ type: 'webpart', webPartId: "x') or 1=1", name: 'X', properties: {} }];
        expect((await refusal(h.provider.createModernPage(pageRequest({ content: badId })))).reason).toBe('invalid-request');
        expect(h.mutatedPaths()).toEqual([]);
      });

      it.each(['../Home.aspx', 'a/b.aspx', 'page.html', 'x#y.aspx', '.aspx', '', 'name%2F.aspx'])(
        'refuses the file name %p',
        async (fileName) => {
          const h = makeHarness({});
          expect((await refusal(h.provider.createModernPage(pageRequest({ fileName })))).reason).toBe('invalid-request');
          expect(h.mutatedPaths()).toEqual([]);
        }
      );

      it('refuses a web without a Site Pages library (D-037)', async () => {
        const h = makeHarness({});
        const err = await refusal(h.provider.createModernPage(pageRequest({ webUrl: NO_PAGES_WEB })));
        expect(err.reason).toBe('invalid-request');
        expect(err.message).toMatch(/no Site Pages library/);
        expect(h.mutatedPaths()).toEqual([]);
      });

      it('handles a server rename: stops, records the created draft, and rollback can recycle it', async () => {
        const h = makeHarness({ serverRenames: { 'Welcome-modern': 'Welcome-modern(1).aspx' } });
        const err = await refusal(h.provider.createModernPage(pageRequest()));
        expect(err.reason).toBe('name-changed-by-server');
        const log = h.provider.getOperationLog();
        expect(log[0]).toMatchObject({ status: 'refused', refusal: 'name-changed-by-server' });
        const created = log[0].created as ICreatedObject;
        expect(created).toBeDefined();
        expect(created.serverRelativeUrl).toBe('/sites/target/SitePages/Welcome-modern(1).aspx');
        expect(err.url).toBe(created.url);
        // The content was not saved to the renamed draft.
        const snap = await h.provider.getModernPage(TARGET, created.serverRelativeUrl);
        expect(snap.sections).toEqual([]);
        // The requested name was never used.
        expect((await h.provider.getFileState(TARGET, '/sites/target/SitePages/Welcome-modern.aspx')).exists).toBe(false);
        expect(touchesOriginal(h)).toEqual([]);
        const r = await h.provider.recycleCreated(created);
        expect(r.outcome).toBe('recycled');
      });
    });

    // ---- originals (W4) ---------------------------------------------------------------------
    it('never modifies an original: a full sequence of operations only touches new paths', async () => {
      const h = makeHarness({ htmlFiles: 'unknown' });
      const states = await Promise.all(Object.keys(ORIGINALS).map((p) => h.provider.getFileState(p.indexOf('/sites/other') === 0 ? OTHER : TARGET, p).catch(() => undefined)));
      const a = await h.provider.createModernPage(pageRequest());
      await h.provider.createModernPage(pageRequest({ fileName: 'Home.aspx' })).catch(() => undefined);
      await h.provider.createModernPage(pageRequest({ webUrl: OTHER, fileName: 'Home.aspx' })).catch(() => undefined);
      await h.provider.uploadFile(uploadRequest());
      await h.provider.uploadFile(uploadRequest({ fileName: 'existing.html', content: 'x', approval: { approvedAt: 'x', contentHash: stableHash('x'), allowHtmlFilesAttested: true } })).catch(() => undefined);
      await h.provider.recycleCreated({ ...a, serverRelativeUrl: '/sites/target/SitePages/Home.aspx', url: TARGET + '/SitePages/Home.aspx' });
      await h.provider.recycleCreated(a);
      expect(touchesOriginal(h)).toEqual([]);
      const after = await Promise.all(Object.keys(ORIGINALS).map((p) => h.provider.getFileState(p.indexOf('/sites/other') === 0 ? OTHER : TARGET, p).catch(() => undefined)));
      expect(after).toEqual(states);
    });

    // ---- recycle (W6, D-045) ---------------------------------------------------------------
    describe('recycleCreated', () => {
      it('recycles an unchanged page it created, then reports not-found', async () => {
        const h = makeHarness({});
        const created = await h.provider.createModernPage(pageRequest());
        const r = await h.provider.recycleCreated(created);
        expect(r.outcome).toBe('recycled');
        expect(r.reason.ruleId).toBe('RB-RECYCLED');
        expect((await h.provider.getFileState(TARGET, created.serverRelativeUrl)).exists).toBe(false);
        expect((await h.provider.recycleCreated(created)).outcome).toBe('not-found');
        const log = h.provider.getOperationLog().filter((o) => o.kind === 'recycle');
        expect(log.map((o) => o.status)).toEqual(['succeeded', 'refused']);
      });

      it('recycles an unchanged uploaded file', async () => {
        const h = makeHarness({ htmlFiles: 'unknown' });
        const created = await h.provider.uploadFile(uploadRequest());
        expect((await h.provider.recycleCreated(created)).outcome).toBe('recycled');
      });

      it('refuses a page modified since creation and leaves it in place', async () => {
        const h = makeHarness({});
        const created = await h.provider.createModernPage(pageRequest());
        h.editFile(created.serverRelativeUrl);
        const r = await h.provider.recycleCreated(created);
        expect(r.outcome).toBe('refused-modified');
        expect((await h.provider.getFileState(TARGET, created.serverRelativeUrl)).exists).toBe(true);
      });

      it('refuses an object that is not ours (different UniqueId) and leaves the original untouched', async () => {
        const h = makeHarness({});
        const created = await h.provider.createModernPage(pageRequest());
        const forged: ICreatedObject = {
          ...created,
          serverRelativeUrl: '/sites/target/SitePages/Home.aspx',
          url: TARGET + '/SitePages/Home.aspx'
        };
        const r = await h.provider.recycleCreated(forged);
        expect(r.outcome).toBe('refused-not-ours');
        expect((await h.provider.getFileState(TARGET, '/sites/target/SitePages/Home.aspx')).exists).toBe(true);
        expect(touchesOriginal(h)).toEqual([]);
      });

      it('refuses (failed, logged as refused) an entry outside the allow-list without touching anything', async () => {
        const h = makeHarness({});
        const created = await h.provider.createModernPage(pageRequest());
        const before = h.mutatedPaths().length;
        const outside: ICreatedObject = {
          ...created,
          webUrl: OTHER,
          url: OTHER + '/SitePages/Home.aspx',
          serverRelativeUrl: '/sites/other/SitePages/Home.aspx'
        };
        const r = await h.provider.recycleCreated(outside);
        expect(r.outcome).toBe('failed');
        expect(h.mutatedPaths().length).toBe(before);
        const op = h.provider.getOperationLog().slice(-1)[0];
        expect(op).toMatchObject({ kind: 'recycle', status: 'refused', refusal: 'outside-allow-list' });
        // A URL inside the allow-list but a path outside it is refused too.
        const mixed: ICreatedObject = { ...created, serverRelativeUrl: '/sites/other/SitePages/Home.aspx' };
        expect((await h.provider.recycleCreated(mixed)).outcome).toBe('failed');
        expect(h.mutatedPaths().length).toBe(before);
      });
    });

    // ---- upload (D-041) ------------------------------------------------------------------------
    describe('uploadFile', () => {
      it('uploads approved content when the setting is unknown and attested', async () => {
        const h = makeHarness({ htmlFiles: 'unknown' });
        const created = await h.provider.uploadFile(uploadRequest());
        expect(created.kind).toBe('html-file');
        expect(created.serverRelativeUrl).toBe('/sites/target/SitePages/starter.html');
        const op = h.provider.getOperationLog()[0];
        expect(op).toMatchObject({ kind: 'upload-file', status: 'succeeded', created });
      });

      it('refuses when the content hash differs from the approval', async () => {
        const h = makeHarness({ htmlFiles: 'unknown' });
        const req = uploadRequest();
        const err = await refusal(h.provider.uploadFile({ ...req, content: req.content + '<script>alert(1)</script>' }));
        expect(err.reason).toBe('not-approved');
        expect(h.mutatedPaths()).toEqual([]);
      });

      it('refuses when the setting is unknown and not attested', async () => {
        const h = makeHarness({ htmlFiles: 'unknown' });
        const req = uploadRequest();
        const err = await refusal(h.provider.uploadFile({ ...req, approval: { ...req.approval, allowHtmlFilesAttested: false } }));
        expect(err.reason).toBe('not-approved');
        expect(h.mutatedPaths()).toEqual([]);
      });

      (capabilities.canReportHtmlFilesDisabled ? it : it.skip)('refuses when Allow HTML files is known to be disabled, even if attested', async () => {
        const h = makeHarness({ htmlFiles: 'disabled' });
        const err = await refusal(h.provider.uploadFile(uploadRequest()));
        expect(err.reason).toBe('html-files-disabled');
        expect(h.mutatedPaths()).toEqual([]);
      });

      it('never overwrites an existing file', async () => {
        const h = makeHarness({ htmlFiles: 'unknown' });
        const content = 'new';
        const err = await refusal(
          h.provider.uploadFile(
            uploadRequest({ fileName: 'existing.html', content, approval: { approvedAt: 'x', contentHash: stableHash(content), allowHtmlFilesAttested: true } })
          )
        );
        expect(err.reason).toBe('target-exists');
        expect(h.mutatedPaths()).toEqual([]);
      });

      it.each([
        ['outside the allow-list', { webUrl: OTHER, folderServerRelativeUrl: '/sites/other/SitePages' }, 'outside-allow-list'],
        ['a folder outside the allow-list', { folderServerRelativeUrl: '/sites/other/SitePages' }, 'outside-allow-list'],
        ['a traversal folder', { folderServerRelativeUrl: '/sites/target/../other/SitePages' }, 'invalid-request'],
        ['a non-HTML name', { fileName: 'script.js' }, 'invalid-request'],
        ['a name with a path', { fileName: '../x.html' }, 'invalid-request']
      ] as const)('refuses %s', async (_label, overrides, reason) => {
        const h = makeHarness({ htmlFiles: 'unknown' });
        const err = await refusal(h.provider.uploadFile(uploadRequest(overrides as Partial<IUploadFileRequest>)));
        expect(err.reason).toBe(reason);
        expect(h.mutatedPaths()).toEqual([]);
      });
    });

    // ---- reads ---------------------------------------------------------------------------------
    it('getHtmlFilesState reports the feature where readable and refuses outside the allow-list', async () => {
      const h = makeHarness({ htmlFeatureActive: true, htmlFiles: 'unknown' });
      const s = await h.provider.getHtmlFilesState(TARGET);
      expect(s.htmlPagesFeature).toBe('active');
      expect(s.allowHtmlFiles).toBe('unknown');
      expect((await refusal(h.provider.getHtmlFilesState(OTHER))).reason).toBe('outside-allow-list');
    });

    it('getFileState and getModernPage of a missing file report exists false; reads outside the allow-list are refused', async () => {
      const h = makeHarness({});
      expect(await h.provider.getFileState(TARGET, '/sites/target/SitePages/missing.aspx')).toEqual({
        exists: false,
        serverRelativeUrl: '/sites/target/SitePages/missing.aspx'
      });
      const snap = await h.provider.getModernPage(TARGET, '/sites/target/SitePages/missing.aspx');
      expect(snap.state.exists).toBe(false);
      expect(snap.sections).toEqual([]);
      expect((await refusal(h.provider.getFileState(OTHER, '/sites/other/SitePages/Home.aspx'))).reason).toBe('outside-allow-list');
      expect((await refusal(h.provider.getFileState(TARGET, '/sites/other/SitePages/Home.aspx'))).reason).toBe('outside-allow-list');
      expect((await refusal(h.provider.getFileState(TARGET, 'relative.aspx'))).reason).toBe('invalid-request');
      expect(h.provider.getOperationLog()).toEqual([]);
    });

    // ---- operation log -------------------------------------------------------------------------
    it('logs every write attempt in order with outcome, times and created objects', async () => {
      const h = makeHarness({ htmlFiles: 'unknown' });
      const a = await h.provider.createModernPage(pageRequest());
      await h.provider.createModernPage(pageRequest({ webUrl: OTHER })).catch(() => undefined);
      await h.provider.createModernPage(pageRequest({ fileName: 'Home.aspx' })).catch(() => undefined);
      await h.provider.uploadFile(uploadRequest());
      await h.provider.uploadFile(uploadRequest({ content: 'changed' })).catch(() => undefined);
      h.editFile(a.serverRelativeUrl);
      await h.provider.recycleCreated(a);
      const log = h.provider.getOperationLog();
      expect(log.map((o) => [o.kind, o.status, o.refusal])).toEqual([
        ['create-page', 'succeeded', undefined],
        ['create-page', 'refused', 'outside-allow-list'],
        ['create-page', 'refused', 'target-exists'],
        ['upload-file', 'succeeded', undefined],
        ['upload-file', 'refused', 'not-approved'],
        ['recycle', 'refused', undefined]
      ]);
      expect(new Set(log.map((o) => o.id)).size).toBe(log.length);
      log.forEach((o) => {
        expect(o.startedAt).toBeTruthy();
        expect(Date.parse(o.finishedAt)).toBeGreaterThanOrEqual(Date.parse(o.startedAt));
        expect(o.targetUrl).toMatch(/^https?:\/\//);
        expect(o.reason && o.reason.text).toBeTruthy();
        if (o.status === 'succeeded' && o.kind !== 'recycle') expect(o.created).toBeDefined();
      });
      expect(log[5].reason && log[5].reason.ruleId).toBe('RB-MODIFIED');
      // The log is a copy: callers cannot rewrite history.
      (log as unknown as unknown[]).length = 0;
      expect(h.provider.getOperationLog()).toHaveLength(6);
    });
  });
}
