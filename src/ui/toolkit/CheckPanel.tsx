/**
 * "Check an HTML page": pick an HTML file from a site's Site Pages library (read through the
 * toolkit service) or a local file, then run the pre-publish checks. Reads only.
 */
import * as React from 'react';
import {
  ChoiceGroup,
  DefaultButton,
  Dropdown,
  type IDropdownOption,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  TextField,
  useTheme
} from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IHtmlCheckReport, ISitePagesHtmlFile, IThemeTokens, IToolkitService } from '../../contracts';
import { format } from '../format';
import styles from '../components/Dashboard.module.scss';
import { CheckReportView } from './CheckReportView';
import {
  absoluteFileUrl,
  errorText,
  formatBytes,
  isHttpsUrl,
  MAX_CHECK_FILE_BYTES,
  readFileText,
  utf8Bytes
} from './toolkitModel';

export interface ICheckPanelProps {
  service: IToolkitService;
  defaultWebUrl: string;
  /** Theme tokens read in the theme section, if any (used for the brand check). */
  tokens: IThemeTokens | undefined;
}

type Source = 'site-pages' | 'local-file';

export const CheckPanel: React.FC<ICheckPanelProps> = ({ service, defaultWebUrl, tokens }) => {
  const theme = useTheme();
  const fileInputId = 'tk-file-' + React.useId().replace(/[^A-Za-z0-9_-]/g, '');
  const [source, setSource] = React.useState<Source>('site-pages');
  const [webUrl, setWebUrl] = React.useState(defaultWebUrl);
  const [files, setFiles] = React.useState<ISitePagesHtmlFile[] | undefined>(undefined);
  const [selected, setSelected] = React.useState<string | undefined>(undefined);
  const [localFile, setLocalFile] = React.useState<File | undefined>(undefined);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [note, setNote] = React.useState<string | undefined>(undefined);
  const [report, setReport] = React.useState<IHtmlCheckReport | undefined>(undefined);
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const webUrlError = webUrl && !isHttpsUrl(webUrl) ? strings.TkUrlInvalid : undefined;
  const tooBig = !!localFile && localFile.size > MAX_CHECK_FILE_BYTES;

  const run = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      if (mounted.current) setError(format(strings.TkCheckFailed, errorText(e)));
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const listFiles = (): Promise<void> =>
    run(async () => {
      setFiles(undefined);
      setSelected(undefined);
      const list = await service.listSitePagesHtml(webUrl.trim());
      if (mounted.current) setFiles(list);
    });

  const check = (html: string, fileName: string, src: Source, url?: string): Promise<IHtmlCheckReport> =>
    service.checkHtml({ html, fileName, url, source: src, tokens });

  const checkSitePage = (): Promise<void> =>
    run(async () => {
      const file = (files || []).filter((f) => f.serverRelativeUrl === selected)[0];
      if (!file) return;
      setReport(undefined);
      setNote(undefined);
      const read = await service.readSitePagesHtml(webUrl.trim(), file.serverRelativeUrl);
      if (read.truncated) setNote(strings.TkTruncatedNote);
      const r = await check(read.html, file.fileName, 'site-pages', absoluteFileUrl(webUrl, file.serverRelativeUrl));
      if (mounted.current) setReport(r);
    });

  const checkLocal = (): Promise<void> =>
    run(async () => {
      if (!localFile || tooBig) return;
      setReport(undefined);
      setNote(undefined);
      const html = await readFileText(localFile);
      // Recheck the size on the decoded text too (a file can change between picking and reading).
      if (utf8Bytes(html) > MAX_CHECK_FILE_BYTES) {
        setError(format(strings.TkFileTooLarge, formatBytes(MAX_CHECK_FILE_BYTES)));
        return;
      }
      const r = await check(html, localFile.name, 'local-file');
      if (mounted.current) setReport(r);
    });

  const fileOptions: IDropdownOption[] = (files || []).map((f) => ({
    key: f.serverRelativeUrl,
    text: f.sizeBytes !== undefined ? f.fileName + ' (' + formatBytes(f.sizeBytes) + ')' : f.fileName
  }));

  return (
    <div data-testid="check-panel">
      <ChoiceGroup
        label={strings.TkCheckSourceLabel}
        selectedKey={source}
        options={[
          { key: 'site-pages', text: strings.TkCheckSourceSitePages },
          { key: 'local-file', text: strings.TkCheckSourceLocal }
        ]}
        onChange={(_, o) => {
          if (!o) return;
          setSource(o.key as Source);
          setError(undefined);
          setNote(undefined);
        }}
      />
      {source === 'site-pages' ? (
        <div data-testid="check-site-pages">
          <TextField
            label={strings.TkWebUrlLabel}
            value={webUrl}
            onChange={(_, v) => {
              setWebUrl(v || '');
              setFiles(undefined);
              setSelected(undefined);
            }}
            errorMessage={webUrlError}
            data-field="check-web-url"
          />
          <div className={styles.controls}>
            <DefaultButton
              text={strings.TkListHtmlFiles}
              data-action="list-html-files"
              disabled={busy || !webUrl || !!webUrlError}
              onClick={() => {
                listFiles().catch(() => undefined);
              }}
            />
          </div>
          {files && files.length === 0 && <p data-testid="no-html-files">{strings.TkNoHtmlFiles}</p>}
          {files && files.length > 0 && (
            <>
              <Dropdown
                label={strings.TkPickHtmlFile}
                options={fileOptions}
                selectedKey={selected || null}
                onChange={(_, o) => setSelected(o ? String(o.key) : undefined)}
                data-field="html-file"
              />
              <div className={styles.controls}>
                <PrimaryButton
                  text={strings.TkCheckThisFile}
                  data-action="check-site-page"
                  disabled={busy || !selected}
                  onClick={() => {
                checkSitePage().catch(() => undefined);
              }}
                />
              </div>
            </>
          )}
        </div>
      ) : (
        <div data-testid="check-local">
          <label htmlFor={fileInputId} style={{ display: 'block', fontWeight: 600, margin: '8px 0 4px' }}>
            {strings.TkLocalFileLabel}
          </label>
          <input
            id={fileInputId}
            type="file"
            accept=".html,.htm"
            data-field="local-file"
            style={{ color: theme.semanticColors.bodyText }}
            onChange={(e) => {
              const f = e.target.files && e.target.files[0];
              setLocalFile(f || undefined);
              setError(undefined);
              setReport(undefined);
            }}
          />
          <p>{format(strings.TkLocalFileNote, formatBytes(MAX_CHECK_FILE_BYTES))}</p>
          {tooBig && (
            <MessageBar messageBarType={MessageBarType.error} data-testid="file-too-large">
              {format(strings.TkFileTooLarge, formatBytes(MAX_CHECK_FILE_BYTES))}
            </MessageBar>
          )}
          <div className={styles.controls}>
            <PrimaryButton
              text={strings.TkCheckThisFile}
              data-action="check-local-file"
              disabled={busy || !localFile || tooBig}
              onClick={() => {
                checkLocal().catch(() => undefined);
              }}
            />
          </div>
        </div>
      )}
      {busy && <p role="status">{strings.TkWorking}</p>}
      {note && <MessageBar messageBarType={MessageBarType.warning}>{note}</MessageBar>}
      {error && (
        <MessageBar messageBarType={MessageBarType.error} data-testid="check-error">
          {error}
        </MessageBar>
      )}
      {report && <CheckReportView report={report} writeHtml={(r) => service.writeCheckReportHtml(r)} />}
    </div>
  );
};
