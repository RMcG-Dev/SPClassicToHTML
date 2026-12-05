/**
 * Toolkit "Upload to Site Pages" (WS-O). WRITE PATH: loaded only through src/ui/lazyWrite.ts when
 * Convert mode is on.
 *
 * Safety rules shown and enforced here (the provider enforces them again):
 * - 'Allow HTML files' known to be off: the upload is refused. This tool never offers to change the
 *   setting (W4).
 * - State unknown (the usual case, F-12): an explicit tick that the administrator checked the
 *   setting is required (D-041).
 * - Per-file approval bound to the content hash of the exact file shown; any change to the content
 *   clears the approval.
 * - A refusal (for example a file with that name already exists) is shown plainly. There is no retry
 *   and never a retry under another name.
 */
import * as React from 'react';
import { Checkbox, DefaultButton, MessageBar, MessageBarType, PrimaryButton, TextField } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import {
  isWriteRefusedError,
  type ICreatedObject,
  type IHtmlPagesSettings,
  type IToolkitPublishService
} from '../../contracts';
import { datedFileName, downloadText, MIME } from '../download';
import { format } from '../format';
import styles from '../components/Dashboard.module.scss';

export interface IUploadFile {
  fileName: string;
  html: string;
}

export interface IUploadToSitePagesProps {
  service: IToolkitPublishService;
  /** The file to upload (the latest generated template); undefined until one is generated. */
  file: IUploadFile | undefined;
  /** Initial target web URL (the site chosen in the toolkit). */
  defaultWebUrl: string;
  /** Content hash used for the approval binding (stableHash in the product). */
  hash: (content: string) => string;
  /** ISO timestamp source (tests pass a fixed clock). */
  now?: () => string;
}

function label(key: string, fallback: string): string {
  const table = strings as unknown as Record<string, string | undefined>;
  const s = table[key];
  return typeof s === 'string' ? s : fallback;
}

/** Checkbox inputs carry a data-field attribute (for tests and support scripts). */
function fieldProps(name: string): React.ButtonHTMLAttributes<HTMLElement> {
  return { 'data-field': name } as unknown as React.ButtonHTMLAttributes<HTMLElement>;
}

function isHttpsUrl(value: string): boolean {
  return /^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[^\s]*)?$/.test(value.trim());
}

function utf8Bytes(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

function errorMessage(e: unknown): string {
  if (isWriteRefusedError(e)) {
    return format(strings.TkUpRefused, label('TkUpRefusal_' + e.reason, e.reason), e.message);
  }
  return format(strings.TkUpFailed, e instanceof Error ? e.message : String(e));
}

export const UploadToSitePages: React.FC<IUploadToSitePagesProps> = ({ service, file, defaultWebUrl, hash, now }) => {
  const [webUrl, setWebUrl] = React.useState(defaultWebUrl);
  const [settings, setSettings] = React.useState<{ webUrl: string; value: IHtmlPagesSettings } | undefined>(undefined);
  const [attested, setAttested] = React.useState(false);
  const [approvedHash, setApprovedHash] = React.useState<string | undefined>(undefined);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [created, setCreated] = React.useState<ICreatedObject | undefined>(undefined);
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const contentHash = React.useMemo(() => (file ? hash(file.html) : undefined), [file, hash]);
  const approved = !!contentHash && approvedHash === contentHash;
  const target = webUrl.trim();
  const urlError = target && !isHttpsUrl(target) ? strings.TkUrlInvalid : undefined;
  const state = settings && settings.webUrl === target ? settings.value : undefined;
  const allow = state ? state.allowHtmlFiles : undefined;

  // A new file (different content) is a new approval and a new upload.
  React.useEffect(() => {
    setCreated(undefined);
    setError(undefined);
  }, [contentHash]);

  const readSettings = async (): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      const value = await service.getHtmlFilesState(target);
      if (mounted.current) {
        setSettings({ webUrl: target, value });
        setAttested(false);
      }
    } catch (e) {
      if (mounted.current) setError(errorMessage(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const canUpload =
    !busy &&
    !created &&
    !!file &&
    !urlError &&
    approved &&
    (allow === 'enabled' || (allow === 'unknown' && attested));

  const upload = async (): Promise<void> => {
    if (!file || !canUpload) return;
    // Bind the approval to the content being sent right now, not to what was on screen earlier.
    const sendHash = hash(file.html);
    if (sendHash !== approvedHash) {
      setApprovedHash(undefined);
      setError(strings.TkUpContentChanged);
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const result = await service.upload({
        webUrl: target,
        fileName: file.fileName,
        html: file.html,
        approval: {
          approvedAt: now ? now() : new Date().toISOString(),
          contentHash: sendHash,
          allowHtmlFilesAttested: allow === 'unknown' && attested
        }
      });
      if (mounted.current) setCreated(result);
    } catch (e) {
      if (mounted.current) setError(errorMessage(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const downloadManifest = (): void => {
    try {
      const manifest = service.getManifest();
      downloadText(datedFileName('toolkit-upload-manifest.json', new Date()), JSON.stringify(manifest, null, 2), MIME.json);
    } catch (e) {
      setError(format(strings.TkDownloadFailed, e instanceof Error ? e.message : String(e)));
    }
  };

  return (
    <div data-testid="upload-to-site-pages">
      <p>{strings.TkUpIntro}</p>
      <TextField
        label={strings.TkUpWebUrl}
        value={webUrl}
        errorMessage={urlError}
        onChange={(_, v) => {
          setWebUrl(v || '');
          setAttested(false);
        }}
        data-field="upload-web-url"
      />
      <div className={styles.controls}>
        <DefaultButton
          text={strings.TkUpCheckSettings}
          data-action="upload-check-settings"
          disabled={busy || !target || !!urlError}
          onClick={() => {
                readSettings().catch(() => undefined);
              }}
        />
      </div>

      {state && allow === 'disabled' && (
        <MessageBar messageBarType={MessageBarType.blocked} data-testid="upload-disabled">
          {strings.TkUpDisabled}
          {state.detail ? ' ' + state.detail : ''}
        </MessageBar>
      )}
      {state && allow === 'enabled' && (
        <MessageBar messageBarType={MessageBarType.success} data-testid="upload-enabled">
          {strings.TkUpEnabled}
        </MessageBar>
      )}
      {state && allow === 'unknown' && (
        <div data-testid="upload-unknown">
          <MessageBar messageBarType={MessageBarType.warning}>
            {strings.TkUpUnknown}
            {state.detail ? ' ' + state.detail : ''}
          </MessageBar>
          <Checkbox
            label={strings.TkUpAttest}
            checked={attested}
            onChange={(_, c) => setAttested(!!c)}
            inputProps={fieldProps('upload-attest')}
          />
        </div>
      )}
      {state && state.htmlPagesFeature === 'inactive' && (
        <MessageBar messageBarType={MessageBarType.warning} data-testid="upload-feature-inactive">
          {strings.TkUpFeatureInactive}
        </MessageBar>
      )}

      {state && allow !== 'disabled' && (
        <>
          {!file ? (
            <p data-testid="upload-no-file">{strings.TkUpNoFile}</p>
          ) : (
            <div data-testid="upload-file">
              <dl>
                <dt>{strings.TkUpFileName}</dt>
                <dd>{file.fileName}</dd>
                <dt>{strings.TkUpFileSize}</dt>
                <dd>{format(strings.TkBytes, utf8Bytes(file.html))}</dd>
                <dt>{strings.TkUpContentHash}</dt>
                <dd>
                  <code data-testid="upload-hash">{contentHash}</code>
                </dd>
              </dl>
              <Checkbox
                label={strings.TkUpApprove}
                checked={approved}
                disabled={!!created}
                onChange={(_, c) => setApprovedHash(c ? contentHash : undefined)}
                inputProps={fieldProps('upload-approve')}
              />
              <div className={styles.controls}>
                <PrimaryButton
                  text={busy ? strings.TkUpUploading : strings.TkUpUpload}
                  iconProps={{ iconName: 'Upload' }}
                  data-action="upload"
                  disabled={!canUpload}
                  onClick={() => {
                upload().catch(() => undefined);
              }}
                />
              </div>
              {!created && !canUpload && <p data-testid="upload-requirements">{strings.TkUpRequirements}</p>}
            </div>
          )}
        </>
      )}

      {error && (
        <MessageBar messageBarType={MessageBarType.error} data-testid="upload-error">
          {error}
        </MessageBar>
      )}
      {created && (
        <div data-testid="upload-result" role="status">
          <MessageBar messageBarType={MessageBarType.success}>{strings.TkUpDone}</MessageBar>
          <p>
            {strings.TkUpCreatedUrl} <span className={styles.urlText}>{created.url}</span>
          </p>
          <DefaultButton
            text={strings.TkUpDownloadManifest}
            iconProps={{ iconName: 'Download' }}
            data-action="upload-download-manifest"
            onClick={downloadManifest}
          />
          <p>{strings.TkReportKeepInTenant}</p>
        </div>
      )}
    </div>
  );
};
