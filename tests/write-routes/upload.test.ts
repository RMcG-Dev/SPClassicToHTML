/**
 * WS-J: approved upload of HTML starter files (uploadHtmlStarter) against MockWriteProvider.
 */
import { stableHash, isWriteRefusedError } from '../../src/contracts';
import type { IHtmlStarterFile, IUploadApproval } from '../../src/contracts';
import { MockWriteProvider } from '../../src/engine/write/provider';
import type { IMockWriteProviderOptions } from '../../src/engine/write/provider';
import { generateHtmlStarter, uploadHtmlStarter } from '../../src/engine/write/routes';
import { GENERATED_AT, findings } from './support';

const SITE = 'https://contoso.sharepoint.com/sites/Routes';
const FOLDER = '/sites/Routes/SitePages';

function provider(extra?: Partial<IMockWriteProviderOptions>): MockWriteProvider {
  return new MockWriteProvider({
    grant: { enabled: true, siteCollectionUrl: SITE, typedConfirmation: SITE, grantedAt: '2026-12-05T09:00:00Z' },
    allowList: [SITE],
    tenantHosts: ['contoso.sharepoint.com'],
    now: () => '2026-12-05T10:00:00Z',
    ...extra
  });
}

const file: IHtmlStarterFile = generateHtmlStarter({ script: findings['lists-only'], generatedAt: GENERATED_AT });
const approval = (over?: Partial<IUploadApproval>): IUploadApproval => ({
  approvedAt: '2026-12-05T09:30:00Z',
  contentHash: stableHash(file.html),
  allowHtmlFilesAttested: false,
  ...over
});

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (isWriteRefusedError(e)) return e.reason;
    throw e;
  }
  throw new Error('expected a refusal');
}

describe('uploadHtmlStarter', () => {
  it('uploads an approved file when Allow HTML files is enabled', async () => {
    const p = provider({ htmlFiles: { [SITE.toLowerCase()]: 'enabled' } });
    const created = await uploadHtmlStarter({ file, approval: approval(), runId: 'run-1', webUrl: SITE, sitePagesFolder: FOLDER, provider: p });
    expect(created.kind).toBe('html-file');
    expect(created.serverRelativeUrl).toBe(FOLDER + '/' + file.fileName);
    expect(created.url).toBe('https://contoso.sharepoint.com' + FOLDER + '/' + file.fileName);
    // Round 3: an HTML page is saved with the UTF-8 BOM in front of exactly the approved content.
    expect(p.files().filter((f) => f.createdHere)[0].text).toBe(String.fromCharCode(0xfeff) + file.html);
    const log = p.getOperationLog();
    expect(log).toHaveLength(1);
    expect(log[0]).toEqual(expect.objectContaining({ kind: 'upload-file', status: 'succeeded', runId: 'run-1' }));
  });

  it('uploads when the state is unknown and the administrator attested it (D-041)', async () => {
    const p = provider();
    const created = await uploadHtmlStarter({ file, approval: approval({ allowHtmlFilesAttested: true }), runId: 'run-1', webUrl: SITE, sitePagesFolder: FOLDER + '/', provider: p });
    expect(created.serverRelativeUrl).toBe(FOLDER + '/' + file.fileName);
  });

  it('refuses unknown state without attestation', async () => {
    const p = provider();
    expect(await refusal(uploadHtmlStarter({ file, approval: approval(), runId: 'r', webUrl: SITE, sitePagesFolder: FOLDER, provider: p }))).toBe('not-approved');
    expect(p.files()).toHaveLength(0);
  });

  it('refuses when Allow HTML files is disabled, even with attestation', async () => {
    const p = provider({ htmlFiles: { [SITE.toLowerCase()]: 'disabled' } });
    expect(
      await refusal(uploadHtmlStarter({ file, approval: approval({ allowHtmlFilesAttested: true }), runId: 'r', webUrl: SITE, sitePagesFolder: FOLDER, provider: p }))
    ).toBe('html-files-disabled');
    expect(p.files()).toHaveLength(0);
  });

  it('refuses when the content hash does not match the approval', async () => {
    const p = provider({ htmlFiles: { [SITE.toLowerCase()]: 'enabled' } });
    expect(await refusal(uploadHtmlStarter({ file, approval: approval({ contentHash: 'deadbeef' }), runId: 'r', webUrl: SITE, sitePagesFolder: FOLDER, provider: p }))).toBe('not-approved');
    const changed = { ...file, html: file.html.replace('Loading.', 'Changed.') };
    expect(await refusal(uploadHtmlStarter({ file: changed, approval: approval(), runId: 'r', webUrl: SITE, sitePagesFolder: FOLDER, provider: p }))).toBe('not-approved');
    expect(p.files()).toHaveLength(0);
    expect(p.getOperationLog()).toHaveLength(0);
  });

  it('refuses without approvedAt', async () => {
    const p = provider({ htmlFiles: { [SITE.toLowerCase()]: 'enabled' } });
    expect(await refusal(uploadHtmlStarter({ file, approval: approval({ approvedAt: '' }), runId: 'r', webUrl: SITE, sitePagesFolder: FOLDER, provider: p }))).toBe('not-approved');
  });

  it('never overwrites an existing file', async () => {
    const existing = FOLDER + '/' + file.fileName;
    const p = provider({ htmlFiles: { [SITE.toLowerCase()]: 'enabled' }, existingFiles: { [existing]: 'original content' } });
    expect(await refusal(uploadHtmlStarter({ file, approval: approval(), runId: 'r', webUrl: SITE, sitePagesFolder: FOLDER, provider: p }))).toBe('target-exists');
    expect(p.files()).toHaveLength(1);
    expect(p.files()[0].text).toBe('original content');
  });

  it('a second upload of the same file is refused (no overwrite of what this run created)', async () => {
    const p = provider({ htmlFiles: { [SITE.toLowerCase()]: 'enabled' } });
    await uploadHtmlStarter({ file, approval: approval(), runId: 'r', webUrl: SITE, sitePagesFolder: FOLDER, provider: p });
    expect(await refusal(uploadHtmlStarter({ file, approval: approval(), runId: 'r', webUrl: SITE, sitePagesFolder: FOLDER, provider: p }))).toBe('target-exists');
  });

  it('refuses targets outside the allow-list, unsafe folders and unsafe file names', async () => {
    const p = provider({ htmlFiles: { 'https://contoso.sharepoint.com/sites/other': 'enabled' } });
    expect(
      await refusal(uploadHtmlStarter({ file, approval: approval(), runId: 'r', webUrl: 'https://contoso.sharepoint.com/sites/Other', sitePagesFolder: '/sites/Other/SitePages', provider: p }))
    ).toBe('outside-allow-list');
    expect(await refusal(uploadHtmlStarter({ file, approval: approval(), runId: 'r', webUrl: SITE, sitePagesFolder: '/sites/Routes/../Other/SitePages', provider: p }))).toBe('invalid-request');
    expect(await refusal(uploadHtmlStarter({ file, approval: approval(), runId: 'r', webUrl: SITE, sitePagesFolder: 'SitePages', provider: p }))).toBe('invalid-request');
    const bad = { ...file, fileName: '../evil.html' };
    expect(await refusal(uploadHtmlStarter({ file: bad, approval: approval(), runId: 'r', webUrl: SITE, sitePagesFolder: FOLDER, provider: p }))).toBe('invalid-request');
    expect(p.files()).toHaveLength(0);
  });
});
