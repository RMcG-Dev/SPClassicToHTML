import * as React from 'react';
import { byAction, click, isDisabled, render, textOf, type IRendered } from '../ui/helpers';
import { UploadToSitePages, TOOLKIT_PUBLISH_MARKER, type IUploadFile } from '../../src/ui/toolkit-publish';
import {
  stableHash,
  WriteRefusedError,
  type ICreatedObject,
  type IHtmlPagesSettings,
  type IRollbackManifest,
  type IToolkitPublishService,
  type IUploadApproval
} from '../../src/contracts';
import { blobText, captureDownloads, field, settle, SITE, typeInto, XSS } from './support';

const FILE: IUploadFile = { fileName: 'landing.html', html: '<!DOCTYPE html><html><body>Hello é</body></html>' };
const NOW = '2026-12-05T12:00:00Z';

const CREATED: ICreatedObject = {
  kind: 'html-file',
  siteUrl: SITE,
  webUrl: SITE,
  url: SITE + '/SitePages/landing.html',
  serverRelativeUrl: '/sites/intranet/SitePages/landing.html',
  uniqueId: '00000000-0000-0000-0000-000000000001',
  createdAt: NOW,
  version: '1.0',
  modifiedAt: NOW,
  published: true
} as ICreatedObject;

const MANIFEST: IRollbackManifest = {
  schema: 'classic-to-html-pages/rollback-manifest',
  contractsVersion: '2.0.0',
  runId: 'run-1',
  generatedAt: NOW,
  label: 'keep in-tenant',
  entries: []
};

class FakePublish implements IToolkitPublishService {
  public state: IHtmlPagesSettings = { htmlPagesFeature: 'active', allowHtmlFiles: 'unknown' };
  public uploads: { webUrl: string; fileName: string; html: string; approval: IUploadApproval }[] = [];
  public stateCalls: string[] = [];
  public uploadError: unknown;
  public getHtmlFilesState(webUrl: string): Promise<IHtmlPagesSettings> {
    this.stateCalls.push(webUrl);
    return Promise.resolve(this.state);
  }
  public upload(input: { webUrl: string; fileName: string; html: string; approval: IUploadApproval }): Promise<ICreatedObject> {
    this.uploads.push(input);
    if (this.uploadError) return Promise.reject(this.uploadError);
    return Promise.resolve(CREATED);
  }
  public getManifest(): IRollbackManifest {
    return MANIFEST;
  }
}

let mounted: IRendered[] = [];
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
  document.body.innerHTML = '';
});

function mount(svc: FakePublish, file: IUploadFile | null = FILE): IRendered {
  const r = render(<UploadToSitePages service={svc} file={file || undefined} defaultWebUrl={SITE} hash={stableHash} now={() => NOW} />);
  mounted.push(r);
  return r;
}

async function checkSettings(r: IRendered): Promise<void> {
  click(byAction(r.container, 'upload-check-settings'));
  await settle();
}

function checkbox(r: IRendered, name: string): HTMLInputElement {
  return field(r.container, name);
}

test('exports a write-module marker for the bundle boundary check', () => {
  expect(TOOLKIT_PUBLISH_MARKER).toMatch(/^c2h-write-module-7e1f/);
});

test('reads the Allow HTML files state for the target web', async () => {
  const svc = new FakePublish();
  const r = mount(svc);
  expect(field(r.container, 'upload-web-url').value).toBe(SITE);
  await checkSettings(r);
  expect(svc.stateCalls).toEqual([SITE]);
});

test('disabled state refuses with an explanation and never offers to change the setting', async () => {
  const svc = new FakePublish();
  svc.state = { htmlPagesFeature: 'active', allowHtmlFiles: 'disabled' };
  const r = mount(svc);
  await checkSettings(r);
  const msg = r.container.querySelector('[data-testid="upload-disabled"]') as HTMLElement;
  expect(textOf(msg)).toContain('the upload is refused');
  expect(textOf(msg)).toContain('This tool never changes that setting');
  expect(r.container.querySelector('[data-action="upload"]')).toBeNull();
  expect(r.container.querySelector('[data-field="upload-approve"]')).toBeNull();
  expect(textOf(r.container)).not.toMatch(/turn on|enable it|change the setting for you/i);
  expect(svc.uploads).toEqual([]);
});

test('unknown state requires the attestation and the per-file approval', async () => {
  const svc = new FakePublish();
  const r = mount(svc);
  await checkSettings(r);
  expect(r.container.querySelector('[data-testid="upload-unknown"]')).not.toBeNull();
  expect(textOf(r.container)).toContain("I have checked that 'Allow HTML files' is on for this site's Site Pages library");
  const hash = stableHash(FILE.html);
  expect(textOf(r.container.querySelector('[data-testid="upload-hash"]') as HTMLElement)).toBe(hash);
  expect(textOf(r.container.querySelector('[data-testid="upload-file"]') as HTMLElement)).toContain('landing.html');
  expect(textOf(r.container.querySelector('[data-testid="upload-file"]') as HTMLElement)).toContain('49 bytes');
  expect(isDisabled(byAction(r.container, 'upload'))).toBe(true);

  click(checkbox(r, 'upload-approve'));
  expect(isDisabled(byAction(r.container, 'upload'))).toBe(true); // attestation still missing
  click(checkbox(r, 'upload-attest'));
  expect(isDisabled(byAction(r.container, 'upload'))).toBe(false);
  click(checkbox(r, 'upload-approve'));
  expect(isDisabled(byAction(r.container, 'upload'))).toBe(true); // approval withdrawn
  click(checkbox(r, 'upload-approve'));

  click(byAction(r.container, 'upload'));
  await settle();
  expect(svc.uploads).toEqual([
    {
      webUrl: SITE,
      fileName: 'landing.html',
      html: FILE.html,
      approval: { approvedAt: NOW, contentHash: hash, allowHtmlFilesAttested: true }
    }
  ]);
});

test('enabled state needs only the per-file approval (not attested)', async () => {
  const svc = new FakePublish();
  svc.state = { htmlPagesFeature: 'active', allowHtmlFiles: 'enabled' };
  const r = mount(svc);
  await checkSettings(r);
  expect(r.container.querySelector('[data-field="upload-attest"]')).toBeNull();
  expect(isDisabled(byAction(r.container, 'upload'))).toBe(true);
  click(checkbox(r, 'upload-approve'));
  click(byAction(r.container, 'upload'));
  await settle();
  expect(svc.uploads.length).toBe(1);
  expect(svc.uploads[0].approval.allowHtmlFilesAttested).toBe(false);
});

test('a changed file clears the approval', async () => {
  const svc = new FakePublish();
  svc.state = { htmlPagesFeature: 'active', allowHtmlFiles: 'enabled' };
  const r = mount(svc);
  await checkSettings(r);
  click(checkbox(r, 'upload-approve'));
  expect(isDisabled(byAction(r.container, 'upload'))).toBe(false);
  r.rerender(
    <UploadToSitePages service={svc} file={{ ...FILE, html: FILE.html + ' ' }} defaultWebUrl={SITE} hash={stableHash} now={() => NOW} />
  );
  expect(checkbox(r, 'upload-approve').checked).toBe(false);
  expect(isDisabled(byAction(r.container, 'upload'))).toBe(true);
});

test('changing the target web asks for the settings again', async () => {
  const svc = new FakePublish();
  const r = mount(svc);
  await checkSettings(r);
  typeInto(field(r.container, 'upload-web-url'), 'https://contoso.sharepoint.com/sites/other');
  expect(r.container.querySelector('[data-testid="upload-unknown"]')).toBeNull();
  expect(r.container.querySelector('[data-action="upload"]')).toBeNull();
});

test('success shows the created URL as text and downloads the manifest', async () => {
  const svc = new FakePublish();
  svc.state = { htmlPagesFeature: 'active', allowHtmlFiles: 'enabled' };
  const r = mount(svc);
  await checkSettings(r);
  click(checkbox(r, 'upload-approve'));
  click(byAction(r.container, 'upload'));
  await settle();
  const result = r.container.querySelector('[data-testid="upload-result"]') as HTMLElement;
  expect(textOf(result)).toContain(CREATED.url);
  expect(result.querySelector('a')).toBeNull();
  expect(isDisabled(byAction(r.container, 'upload'))).toBe(true); // no second upload of the same approval
  const cap = captureDownloads();
  try {
    click(byAction(r.container, 'upload-download-manifest'));
    expect(cap.downloads.length).toBe(1);
    expect(cap.downloads[0].fileName).toMatch(/^classic-to-html-pages-toolkit-upload-manifest-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(await blobText(cap.downloads[0].blob))).toEqual(MANIFEST);
  } finally {
    cap.restore();
  }
});

test('a refusal (target exists) is shown plainly and is not retried', async () => {
  const svc = new FakePublish();
  svc.state = { htmlPagesFeature: 'active', allowHtmlFiles: 'enabled' };
  svc.uploadError = new WriteRefusedError('target-exists', 'A file named landing.html already exists.', CREATED.url);
  const r = mount(svc);
  await checkSettings(r);
  click(checkbox(r, 'upload-approve'));
  click(byAction(r.container, 'upload'));
  await settle();
  const err = r.container.querySelector('[data-testid="upload-error"]') as HTMLElement;
  expect(textOf(err)).toContain('a file with this name already exists; it was not replaced');
  expect(textOf(err)).toContain('A file named landing.html already exists.');
  expect(svc.uploads.length).toBe(1);
  expect(svc.uploads[0].fileName).toBe('landing.html');
});

test('hostile strings in file names, details and errors are text only', async () => {
  const svc = new FakePublish();
  svc.state = { htmlPagesFeature: 'inactive', allowHtmlFiles: 'unknown', detail: XSS[0] };
  svc.uploadError = new Error(XSS[1]);
  const r = mount(svc, { fileName: XSS[0], html: '<p>x</p>' });
  await checkSettings(r);
  expect(r.container.querySelector('[data-testid="upload-feature-inactive"]')).not.toBeNull();
  click(checkbox(r, 'upload-approve'));
  click(checkbox(r, 'upload-attest'));
  click(byAction(r.container, 'upload'));
  await settle();
  expect(r.container.textContent).toContain(XSS[0]);
  expect(r.container.textContent).toContain(XSS[1]);
  expect(r.container.querySelector('img, script')).toBeNull();
});

test('without a generated file it asks for one first', async () => {
  const svc = new FakePublish();
  const r = mount(svc, null);
  await checkSettings(r);
  expect(r.container.querySelector('[data-testid="upload-no-file"]')).not.toBeNull();
  expect(r.container.querySelector('[data-action="upload"]')).toBeNull();
});
