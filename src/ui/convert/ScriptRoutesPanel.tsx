/**
 * Script routes (WS-J, R2-3) in the Convert tab. Starter .html files and SPFx scaffolds are generated
 * as reviewable downloads (no tenant write). Uploading a starter to Site Pages is a write: it needs an
 * explicit per-file approval bound to the content hash and, when the setting cannot be read, the
 * administrator's confirmation that Allow HTML files is on (D-041). Nothing is retried under another name.
 */
import * as React from 'react';
import { Checkbox, DefaultButton, MessageBar, MessageBarType, PrimaryButton, TextField } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import { type ICreatedObject, type IHtmlStarterFile, stableHash } from '../../contracts';
import { downloadText } from '../download';
import { UrlText } from '../components/StatusLabels';
import type { IScriptRoutesService } from './convertService';
import styles from '../components/Dashboard.module.scss';

export interface IScriptRoutesPanelProps {
  service: IScriptRoutesService;
  defaultWebUrl: string;
  download?: (fileName: string, text: string, mimeType: string) => void;
  now?: () => string;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export const ScriptRoutesPanel: React.FC<IScriptRoutesPanelProps> = ({ service, defaultWebUrl, download, now }) => {
  const save = download || ((f: string, t: string, m: string) => downloadText(f, t, m));
  const clock = now || ((): string => new Date().toISOString());
  const routes = React.useMemo(() => service.listScriptRoutes(), [service]);
  const [starter, setStarter] = React.useState<IHtmlStarterFile | undefined>();
  const [webUrl, setWebUrl] = React.useState(defaultWebUrl);
  const [approved, setApproved] = React.useState(false);
  const [attested, setAttested] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [created, setCreated] = React.useState<ICreatedObject | undefined>();
  const [error, setError] = React.useState<string | undefined>();

  const pickStarter = (id: string): void => {
    setError(undefined);
    setCreated(undefined);
    setApproved(false);
    setAttested(false);
    try {
      const file = service.generateStarter(id);
      setStarter(file);
      save(file.fileName, file.html, 'text/html');
    } catch (e) {
      setError(errorText(e));
    }
  };

  const scaffold = (id: string): void => {
    setError(undefined);
    try {
      const { bundle, text } = service.generateScaffold(id);
      save(bundle.name + '-spfx-scaffold.txt', text, 'text/plain');
    } catch (e) {
      setError(errorText(e));
    }
  };

  const upload = async (): Promise<void> => {
    if (!starter || !approved) return;
    setBusy(true);
    setError(undefined);
    try {
      const c = await service.uploadStarter(starter, webUrl.trim(), {
        approvedAt: clock(),
        contentHash: stableHash(starter.html),
        allowHtmlFilesAttested: attested
      });
      setCreated(c);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.section} aria-labelledby="c2h-routes-heading" data-testid="script-routes">
      <h4 id="c2h-routes-heading">{strings.CvRoutesHeading}</h4>
      <p>{strings.CvRoutesIntro}</p>
      {routes.length === 0 ? (
        <p data-testid="routes-empty">{strings.CvRoutesNone}</p>
      ) : (
        <table className={styles.table}>
          <caption className={styles.visuallyHidden}>{strings.CvRoutesHeading}</caption>
          <thead>
            <tr>
              <th scope="col">{strings.CvRoutesColItem}</th>
              <th scope="col">{strings.CvRoutesColRoute}</th>
              <th scope="col">{strings.CvRoutesColAction}</th>
            </tr>
          </thead>
          <tbody>
            {routes.map((r) => (
              <tr key={r.scriptFindingId}>
                <td>
                  {r.title}
                  {r.pageUrl && (
                    <>
                      <br />
                      <UrlText url={r.pageUrl} />
                    </>
                  )}
                </td>
                <td>{r.route === 'html-starter' ? strings.CvRoutesHtml : strings.CvRoutesSpfx}</td>
                <td>
                  {r.route === 'html-starter' ? (
                    <DefaultButton text={strings.CvRoutesGenerateStarter} onClick={() => pickStarter(r.scriptFindingId)} />
                  ) : (
                    <DefaultButton text={strings.CvRoutesGenerateScaffold} onClick={() => scaffold(r.scriptFindingId)} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {error && (
        <MessageBar messageBarType={MessageBarType.error} role="alert">
          {error}
        </MessageBar>
      )}
      {starter && (
        <div data-testid="starter-upload">
          <h5>{strings.CvRoutesUploadHeading}</h5>
          <p>
            {strings.CvRoutesUploadFile} {starter.fileName} ({starter.contentHash})
          </p>
          <ul>
            {starter.dataNotes.concat(starter.todos).map((n, i) => (
              <li key={i}>{n.text}</li>
            ))}
          </ul>
          <TextField label={strings.CvRoutesUploadWeb} value={webUrl} onChange={(_e, v) => setWebUrl(v || '')} />
          <Checkbox label={strings.CvRoutesApprove} checked={approved} onChange={(_e, c) => setApproved(!!c)} />
          <Checkbox label={strings.CvRoutesAttest} checked={attested} onChange={(_e, c) => setAttested(!!c)} />
          <PrimaryButton text={strings.CvRoutesUpload} disabled={!approved || busy} onClick={() => { upload().catch(() => undefined); }} />
          {created && (
            <MessageBar messageBarType={MessageBarType.success} data-testid="starter-created">
              {strings.CvRoutesUploaded} <UrlText url={created.url} />
            </MessageBar>
          )}
        </div>
      )}
    </section>
  );
};
