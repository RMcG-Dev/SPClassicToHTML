/**
 * Rollback (W6): preview first, then a confirmation dialog that lists exactly the objects that
 * will be recycled. Only those URLs are passed to the service (onlyUrls). Nothing is deleted:
 * objects go to the site recycle bin, and only when unmodified since the run created them.
 */
import * as React from 'react';
import {
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Spinner,
  SpinnerSize
} from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { AbsoluteUrl, IRollbackPreviewItem, IRollbackResultItem } from '../../contracts';
import { format } from '../format';
import { UrlText } from '../components/StatusLabels';
import styles from '../components/Dashboard.module.scss';
import { cvLabel } from './convertLabels';

export interface IRollbackPanelProps {
  waveId: string;
  preview: (waveId: string) => Promise<IRollbackPreviewItem[]>;
  rollback: (waveId: string, onlyUrls: AbsoluteUrl[]) => Promise<IRollbackResultItem[]>;
  /** Disabled while a wave is running. */
  disabled: boolean;
  onDone?: () => void;
}

function errorText(e: unknown): string {
  const m = e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string' ? (e as { message: string }).message : '';
  return m ? format(strings.CvErrorWithDetail, m) : strings.CvErrorGeneric;
}

export const RollbackPanel: React.FC<IRollbackPanelProps> = ({ waveId, preview, rollback, disabled, onDone }) => {
  const [items, setItems] = React.useState<IRollbackPreviewItem[] | undefined>(undefined);
  const [results, setResults] = React.useState<IRollbackResultItem[] | undefined>(undefined);
  const [busy, setBusy] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>(undefined);
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  React.useEffect(() => {
    setItems(undefined);
    setResults(undefined);
    setError(undefined);
    setConfirmOpen(false);
  }, [waveId]);

  const toRecycle = (items || []).filter((i) => i.action === 'recycle');

  const onPreview = (): void => {
    setBusy(true);
    setError(undefined);
    setResults(undefined);
    preview(waveId).then(
      (r) => {
        if (!mounted.current) return;
        setItems(r);
        setBusy(false);
      },
      (e) => {
        if (!mounted.current) return;
        setError(errorText(e));
        setBusy(false);
      }
    );
  };

  const onConfirm = (): void => {
    const urls = toRecycle.map((i) => i.entry.url);
    setConfirmOpen(false);
    setBusy(true);
    setError(undefined);
    rollback(waveId, urls).then(
      (r) => {
        if (!mounted.current) return;
        setResults(r);
        setItems(undefined);
        setBusy(false);
        if (onDone) onDone();
      },
      (e) => {
        if (!mounted.current) return;
        setError(errorText(e));
        setBusy(false);
      }
    );
  };

  return (
    <section className={styles.section} aria-label={strings.CvRollbackHeading} data-testid="rollback">
      <h4>{strings.CvRollbackHeading}</h4>
      <p>{strings.CvRollbackIntro}</p>
      <div className={styles.controls}>
        <DefaultButton
          text={strings.CvRollbackPreview}
          onClick={onPreview}
          disabled={disabled || busy}
          data-action="rollback-preview"
        />
        {busy && <Spinner size={SpinnerSize.small} label={strings.CvWorking} />}
      </div>
      {error && (
        <MessageBar messageBarType={MessageBarType.error} data-testid="rollback-error">
          {error}
        </MessageBar>
      )}
      {items && (
        <>
          {items.length === 0 ? (
            <p data-testid="rollback-empty">{strings.CvRollbackNothing}</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table} data-testid="rollback-preview">
                <caption>{strings.CvRollbackPreviewCaption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{strings.CvColTarget}</th>
                    <th scope="col">{strings.CvColAction}</th>
                    <th scope="col">{strings.CvColReason}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i, n) => (
                    <tr key={n} data-testid="rollback-row">
                      <td>
                        <UrlText url={i.entry.url} />
                      </td>
                      <td>{cvLabel('CvRollbackAction', i.action)}</td>
                      <td>{i.reason.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className={styles.controls}>
            <PrimaryButton
              text={format(strings.CvRollbackRecycleButton, toRecycle.length)}
              disabled={disabled || busy || toRecycle.length === 0}
              onClick={() => setConfirmOpen(true)}
              data-action="rollback-open-confirm"
            />
          </div>
        </>
      )}
      {results && (
        <div className={styles.tableWrap}>
          <table className={styles.table} data-testid="rollback-results">
            <caption>{strings.CvRollbackResultsCaption}</caption>
            <thead>
              <tr>
                <th scope="col">{strings.CvColTarget}</th>
                <th scope="col">{strings.CvColOutcome}</th>
                <th scope="col">{strings.CvColReason}</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r, n) => (
                <tr key={n}>
                  <td>
                    <UrlText url={r.entry.url} />
                  </td>
                  <td>{cvLabel('CvRollbackOutcome', r.outcome)}</td>
                  <td>{r.reason.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog
        hidden={!confirmOpen}
        onDismiss={() => setConfirmOpen(false)}
        dialogContentProps={{
          type: DialogType.normal,
          title: strings.CvRollbackConfirmTitle,
          subText: format(strings.CvRollbackConfirmText, toRecycle.length)
        }}
        modalProps={{ isBlocking: true }}
      >
        <ul className={styles.reasons} data-testid="rollback-confirm-list">
          {toRecycle.map((i, n) => (
            <li key={n}>
              <UrlText url={i.entry.url} />
            </li>
          ))}
        </ul>
        <DialogFooter>
          <PrimaryButton text={strings.CvRollbackConfirmButton} onClick={onConfirm} data-action="rollback-confirm" />
          <DefaultButton text={strings.CvCancel} onClick={() => setConfirmOpen(false)} data-action="rollback-cancel" />
        </DialogFooter>
      </Dialog>
    </section>
  );
};
