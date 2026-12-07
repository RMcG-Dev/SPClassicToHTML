/**
 * Convert tab (WS-K). WRITE-PATH UI: loaded only through src/ui/lazyWrite.ts.
 *
 * Flow per wave: plan -> dry-run diff -> review tick -> approve and run -> progress with pause,
 * resume and cancel -> results with reconciliation -> downloads (rollback manifest first) ->
 * optional rollback (preview, then a confirmation that lists exactly what will be recycled).
 *
 * All tenant values (titles, URLs, notes, messages) are untrusted and rendered as React text only.
 * The service and the write provider enforce every safety rule again; this UI is a first line.
 */
import * as React from 'react';
import {
  Checkbox,
  DefaultButton,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  ProgressIndicator,
  Spinner,
  SpinnerSize
} from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type {
  AbsoluteUrl,
  ConversionProgressEvent,
  Disposition,
  IConversionRun,
  IConversionWave,
  IConvertModeGrant,
  IConvertService,
  IDownload,
  IDryRunDiff,
  IPageConversionResult,
  WaveStatus
} from '../../contracts';
import { downloadText } from '../download';
import { format } from '../format';
import { label } from '../labels';
import { UrlText } from '../components/StatusLabels';
import styles from '../components/Dashboard.module.scss';
import { cvLabel } from './convertLabels';
import { DiffReview } from './DiffReview';
import { DownloadsPanel, type DownloadFn } from './DownloadsPanel';
import { ResultsTable } from './ResultsTable';
import { RollbackPanel } from './RollbackPanel';
import type { IConvertHistoryService } from './convertService';

export interface IConvertTabProps {
  service: IConvertService;
  grant: IConvertModeGrant | undefined;
  /** Site collections offered for planning; defaults to the settings allow-list. */
  siteUrls?: AbsoluteUrl[];
  /** File download (tests inject one); defaults to the Round 1 client-side helper. */
  download?: DownloadFn;
}

/** Dispositions the Convert module can convert (selectable, on by default). */
export const CONVERTIBLE: ReadonlyArray<Disposition> = ['AutoConvert', 'AssistedConvert'];

/** Dispositions listed but never converted here, with the reason shown to the administrator. */
export const NOT_CONVERTIBLE: ReadonlyArray<{ disposition: Disposition; reason: () => string }> = [
  { disposition: 'HtmlPageCandidate', reason: () => strings.CvDispReasonScriptRoute },
  { disposition: 'RebuildSPFx', reason: () => strings.CvDispReasonScriptRoute },
  { disposition: 'Retire', reason: () => strings.CvDispReasonRetire },
  { disposition: 'ManualReview', reason: () => strings.CvDispReasonManual }
];

const ACTIVE: ReadonlyArray<WaveStatus> = ['running', 'paused'];
const FINISHED: ReadonlyArray<WaveStatus> = ['completed', 'cancelled', 'failed'];

/** True when the grant has the shape the gate requires (the provider validates it fully). */
export function grantLooksValid(grant: IConvertModeGrant | undefined): boolean {
  return !!grant && grant.enabled === true && !!grant.siteCollectionUrl && !!grant.typedConfirmation;
}

function errorText(e: unknown): string {
  const m = e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string' ? (e as { message: string }).message : '';
  return m ? format(strings.CvErrorWithDetail, m) : strings.CvErrorGeneric;
}

/** Finished waves of earlier runs in this session, when the service keeps them (ConvertService does). */
export function earlierWavesOf(service: IConvertService): { plan: number; wave: IConversionWave }[] {
  const h = service as IConvertService & Partial<IConvertHistoryService>;
  if (typeof h.getEarlierRuns !== 'function') return [];
  const out: { plan: number; wave: IConversionWave }[] = [];
  h.getEarlierRuns().forEach((r, i) =>
    r.waves.forEach((w) => {
      if (FINISHED.indexOf(w.status) >= 0) out.push({ plan: i + 1, wave: w });
    })
  );
  return out;
}

function toggleIn<T>(list: T[], v: T, on: boolean): T[] {
  if (on) return list.indexOf(v) >= 0 ? list : list.concat([v]);
  return list.filter((x) => x !== v);
}

interface IProgress {
  waveId: string;
  index: number;
  total: number;
  done: number;
  sourceUrl?: string;
  paused: boolean;
  results: IPageConversionResult[];
}

export const ConvertTab: React.FC<IConvertTabProps> = ({ service, grant, siteUrls, download }) => {
  const settings = React.useMemo(() => service.getSettings(), [service]);
  const sites = siteUrls && siteUrls.length ? siteUrls : settings.targetAllowList;
  const save: DownloadFn = download || ((n, t, m) => downloadText(n, t, m));

  const [run, setRun] = React.useState<IConversionRun | undefined>(() => service.getRun());
  const [, setTick] = React.useState(0);
  const [selectedSites, setSelectedSites] = React.useState<string[]>(() => sites.slice());
  const [dispositions, setDispositions] = React.useState<Disposition[]>(() => CONVERTIBLE.slice());
  const [activeWaveId, setActiveWaveId] = React.useState<string | undefined>(undefined);
  const [diffs, setDiffs] = React.useState<Record<string, IDryRunDiff>>({});
  const [reviewedDiffId, setReviewedDiffId] = React.useState<string | undefined>(undefined);
  const [busy, setBusy] = React.useState<string | undefined>(undefined);
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [progress, setProgress] = React.useState<IProgress | undefined>(undefined);
  const [messages, setMessages] = React.useState<{ level: 'info' | 'warning' | 'error'; text: string }[]>([]);
  const [manifestSaved, setManifestSaved] = React.useState<Record<string, boolean>>({});
  const mounted = React.useRef(true);

  const refresh = React.useCallback((): void => {
    if (!mounted.current) return;
    setRun(service.getRun());
    setTick((t) => t + 1);
  }, [service]);

  React.useEffect(() => {
    mounted.current = true;
    const off = service.onProgress((e: ConversionProgressEvent) => {
      if (!mounted.current) return;
      switch (e.type) {
        case 'wave-started':
          setProgress({ waveId: e.waveId, index: 0, total: e.total, done: 0, paused: false, results: [] });
          break;
        case 'page-started':
          setProgress((p) => ({
            ...(p && p.waveId === e.waveId ? p : { waveId: e.waveId, done: 0, paused: false, results: [] }),
            index: e.index,
            total: e.total,
            sourceUrl: e.sourceUrl
          }));
          break;
        case 'page-finished':
          setProgress((p) =>
            p && p.waveId === e.waveId ? { ...p, done: p.done + 1, results: p.results.concat([e.result]) } : p
          );
          break;
        case 'paused':
          setProgress((p) => (p ? { ...p, paused: true } : p));
          break;
        case 'resumed':
          setProgress((p) => (p ? { ...p, paused: false } : p));
          break;
        case 'wave-finished':
          setProgress((p) => (p ? { ...p, paused: false } : p));
          refresh();
          break;
        case 'message':
          setMessages((m) => m.concat([{ level: e.level, text: String(e.text) }]).slice(-20));
          break;
        default:
          break;
      }
    });
    return () => {
      mounted.current = false;
      off();
    };
  }, [service, refresh]);

  if (!grantLooksValid(grant)) {
    return (
      <section className={styles.section} data-testid="convert-off">
        <h3>{strings.CvHeading}</h3>
        <MessageBar messageBarType={MessageBarType.info}>{strings.CvModeOffMessage}</MessageBar>
      </section>
    );
  }

  const waves = run ? run.waves : [];
  // Earlier runs of this session keep their downloads and rollback after "Plan waves" again.
  const earlier = earlierWavesOf(service);
  const allWaves = earlier.map((e) => e.wave).concat(waves);
  const wave: IConversionWave | undefined = allWaves.filter((w) => w.waveId === activeWaveId)[0];
  const diff = wave ? diffs[wave.waveId] || wave.diff : undefined;
  const anyActive = waves.some((w) => ACTIVE.indexOf(w.status) >= 0) || busy === 'run';
  // Review M4: the manifest of a finished wave that created anything must be downloaded before the
  // next dry run or run (it lives only in memory, D-044).
  const unsavedManifestWave = allWaves.filter(
    (w) => FINISHED.indexOf(w.status) >= 0 && (w.results || []).some((r) => !!r.created || r.status === 'created') && !manifestSaved[w.waveId]
  )[0];
  const live = progress && wave && progress.waveId === wave.waveId ? progress : undefined;

  const onPlan = (): void => {
    setError(undefined);
    try {
      const r = service.planWaves({
        siteUrls: sites.length ? selectedSites : undefined,
        dispositions,
        waveSize: settings.waveSize
      });
      setRun(r);
      setDiffs({});
      setReviewedDiffId(undefined);
      setProgress(undefined);
      setActiveWaveId(r.waves.length ? r.waves[0].waveId : undefined);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const onPrepare = (waveId: string): void => {
    setActiveWaveId(waveId);
    setError(undefined);
    setBusy('diff');
    setReviewedDiffId(undefined);
    service.buildDiff(waveId).then(
      (d) => {
        if (!mounted.current) return;
        setDiffs((m) => ({ ...m, [waveId]: d }));
        setBusy(undefined);
        refresh();
      },
      (e) => {
        if (!mounted.current) return;
        setError(errorText(e));
        setBusy(undefined);
      }
    );
  };

  const onApproveAndRun = (): void => {
    if (!wave || !diff || reviewedDiffId !== diff.id) return;
    const waveId = wave.waveId;
    setError(undefined);
    try {
      service.approveWave(waveId, diff.id);
    } catch (e) {
      setError(errorText(e));
      return;
    }
    setBusy('run');
    setProgress({ waveId, index: 0, total: diff.entries.length, done: 0, paused: false, results: [] });
    refresh();
    service.runWave(waveId).then(
      () => {
        if (!mounted.current) return;
        setBusy(undefined);
        refresh();
      },
      (e) => {
        if (!mounted.current) return;
        setError(errorText(e));
        setBusy(undefined);
        refresh();
      }
    );
  };

  const call = (fn: () => void): void => {
    try {
      fn();
    } catch (e) {
      setError(errorText(e));
    }
    refresh();
  };

  const status: WaveStatus | undefined = wave ? wave.status : undefined;
  const running = !!wave && (busy === 'run' || (status !== undefined && ACTIVE.indexOf(status) >= 0));
  const paused = running && ((live && live.paused) || status === 'paused');
  const finished = !!wave && status !== undefined && FINISHED.indexOf(status) >= 0 && busy !== 'run';
  const results = wave && wave.results.length ? wave.results : live ? live.results : [];

  let downloads: IDownload[] = [];
  let downloadsError: string | undefined;
  if (wave && finished) {
    try {
      downloads = service.getDownloads(wave.waveId);
    } catch (e) {
      downloadsError = errorText(e);
    }
  }

  let liveText = '';
  if (live && running) {
    liveText = paused
      ? format(strings.CvProgressPaused, live.done, live.total)
      : live.index > 0
        ? format(strings.CvProgressPage, live.index, live.total)
        : strings.CvProgressStarting;
  } else if (wave && finished) {
    liveText = format(strings.CvProgressFinished, wave.index, cvLabel('CvWaveStatus', wave.status));
  }

  return (
    <section className={styles.section} aria-label={strings.CvHeading} data-testid="convert-tab">
      <h3>{strings.CvHeading}</h3>
      <MessageBar messageBarType={MessageBarType.warning}>{strings.CvIntro}</MessageBar>
      <p data-testid="convert-grant">
        {strings.CvGrantFor} <UrlText url={grant ? grant.siteCollectionUrl : ''} />
      </p>

      {error && (
        <MessageBar messageBarType={MessageBarType.error} data-testid="convert-error" onDismiss={() => setError(undefined)}>
          {error}
        </MessageBar>
      )}

      {/* (a) Plan waves */}
      <section className={styles.section} aria-labelledby="c2h-cv-plan-h">
        <h4 id="c2h-cv-plan-h">{strings.CvPlanHeading}</h4>
        <fieldset>
          <legend>{strings.CvPlanSites}</legend>
          {sites.length === 0 ? (
            <p data-testid="no-sites">{strings.CvPlanAllSites}</p>
          ) : (
            sites.map((s) => (
              <div key={s} data-testid="site-checkbox">
                <Checkbox
                  label={s}
                  checked={selectedSites.indexOf(s) >= 0}
                  onChange={(_e, c) => setSelectedSites((l) => toggleIn(l, s, !!c))}
                  disabled={anyActive}
                />
              </div>
            ))
          )}
        </fieldset>
        <fieldset>
          <legend>{strings.CvPlanDispositions}</legend>
          {CONVERTIBLE.map((d) => (
            <div key={d} data-testid={'disp-' + d}>
              <Checkbox
                label={label('Disposition', d)}
                checked={dispositions.indexOf(d) >= 0}
                onChange={(_e, c) => setDispositions((l) => toggleIn(l, d, !!c))}
                disabled={anyActive}
              />
            </div>
          ))}
          {NOT_CONVERTIBLE.map((d) => (
            <div key={d.disposition} data-testid={'disp-' + d.disposition}>
              <Checkbox
                label={label('Disposition', d.disposition)}
                checked={false}
                disabled={true}
                ariaDescribedBy={'c2h-cv-disp-' + d.disposition}
              />
              <p id={'c2h-cv-disp-' + d.disposition}>{d.reason()}</p>
            </div>
          ))}
        </fieldset>
        <p data-testid="wave-size">{format(strings.CvPlanWaveSize, settings.waveSize)}</p>
        <p>{settings.publishPages ? strings.CvPlanPublishOn : strings.CvPlanPublishOff}</p>
        <div className={styles.controls}>
          <PrimaryButton
            text={strings.CvPlanButton}
            onClick={onPlan}
            disabled={anyActive || dispositions.length === 0 || (sites.length > 0 && selectedSites.length === 0)}
            data-action="plan"
          />
        </div>
      </section>

      {/* Wave list */}
      {run && (
        <section className={styles.section} aria-labelledby="c2h-cv-waves-h">
          <h4 id="c2h-cv-waves-h">{strings.CvWavesHeading}</h4>
          {waves.length === 0 ? (
            <p data-testid="waves-empty">{strings.CvWavesEmpty}</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table} data-testid="waves-table">
                <caption>{format(strings.CvWavesCaption, waves.length)}</caption>
                <thead>
                  <tr>
                    <th scope="col">{strings.CvColWave}</th>
                    <th scope="col">{strings.CvColSite}</th>
                    <th scope="col">{strings.CvColPages}</th>
                    <th scope="col">{strings.CvColStatus}</th>
                    <th scope="col">{strings.CvColActions}</th>
                  </tr>
                </thead>
                <tbody>
                  {waves.map((w) => (
                    <tr key={w.waveId} data-testid="wave-row" aria-current={w.waveId === activeWaveId ? 'true' : undefined}>
                      <td>{w.index}</td>
                      <td>
                        <UrlText url={w.siteUrl} />
                      </td>
                      <td>{w.pageFindingIds.length}</td>
                      <td data-testid="wave-status">{cvLabel('CvWaveStatus', w.status)}</td>
                      <td>
                        <DefaultButton
                          text={strings.CvPrepareDryRun}
                          ariaLabel={format(strings.CvPrepareDryRunFor, w.index)}
                          onClick={() => onPrepare(w.waveId)}
                          disabled={anyActive || busy === 'diff' || FINISHED.indexOf(w.status) >= 0 || !!unsavedManifestWave}
                          data-action="prepare"
                        />{' '}
                        <DefaultButton
                          text={strings.CvSelectWave}
                          ariaLabel={format(strings.CvSelectWaveFor, w.index)}
                          onClick={() => setActiveWaveId(w.waveId)}
                          data-action="select-wave"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Earlier waves of this session */}
      {earlier.length > 0 && (
        <section className={styles.section} aria-labelledby="c2h-cv-earlier-h" data-testid="earlier-waves">
          <h4 id="c2h-cv-earlier-h">{strings.CvEarlierHeading}</h4>
          <p>{strings.CvEarlierIntro}</p>
          <div className={styles.tableWrap}>
            <table className={styles.table} data-testid="earlier-waves-table">
              <caption>{format(strings.CvEarlierCaption, earlier.length)}</caption>
              <thead>
                <tr>
                  <th scope="col">{strings.CvColWave}</th>
                  <th scope="col">{strings.CvColSite}</th>
                  <th scope="col">{strings.CvColPages}</th>
                  <th scope="col">{strings.CvColStatus}</th>
                  <th scope="col">{strings.CvColActions}</th>
                </tr>
              </thead>
              <tbody>
                {earlier.map((e) => (
                  <tr key={e.wave.waveId} data-testid="earlier-wave-row" aria-current={e.wave.waveId === activeWaveId ? 'true' : undefined}>
                    <td>{format(strings.CvEarlierWave, e.plan, e.wave.index)}</td>
                    <td>
                      <UrlText url={e.wave.siteUrl} />
                    </td>
                    <td>{e.wave.pageFindingIds.length}</td>
                    <td>{cvLabel('CvWaveStatus', e.wave.status)}</td>
                    <td>
                      <DefaultButton
                        text={strings.CvSelectWave}
                        ariaLabel={format(strings.CvSelectEarlierWaveFor, e.plan, e.wave.index)}
                        onClick={() => setActiveWaveId(e.wave.waveId)}
                        data-action="select-earlier-wave"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {unsavedManifestWave && (
        <MessageBar messageBarType={MessageBarType.warning} data-testid="manifest-gate">
          {format(strings.CvManifestGate, unsavedManifestWave.index)}
        </MessageBar>
      )}

      {busy === 'diff' && <Spinner size={SpinnerSize.small} label={strings.CvPreparing} />}

      {/* (b) Dry-run diff review */}
      {wave && diff && !finished && (
        <DiffReview
          key={diff.id}
          diff={diff}
          reviewed={reviewedDiffId === diff.id}
          onReviewedChange={(r) => setReviewedDiffId(r ? diff.id : undefined)}
          onApproveAndRun={onApproveAndRun}
          busy={running || busy !== undefined || !!unsavedManifestWave}
        />
      )}

      {/* (c) Progress */}
      {wave && (running || live || finished) && (
        <section className={styles.section} aria-label={strings.CvProgressHeading} data-testid="progress">
          <h4>{format(strings.CvProgressHeadingWave, wave.index)}</h4>
          {running && live && (
            <ProgressIndicator
              label={strings.CvProgressHeading}
              description={live.sourceUrl ? live.sourceUrl : undefined}
              percentComplete={live.total > 0 ? Math.min(1, live.done / live.total) : undefined}
            />
          )}
          <div className={styles.controls} role="group" aria-label={strings.CvRunControls}>
            <DefaultButton text={strings.CvPause} disabled={!running || paused} onClick={() => call(() => service.pause())} data-action="pause" />
            <DefaultButton text={strings.CvResume} disabled={!running || !paused} onClick={() => call(() => service.resume())} data-action="resume" />
            <DefaultButton text={strings.CvCancelRun} disabled={!running} onClick={() => call(() => service.cancel())} data-action="cancel" />
          </div>
          <p data-testid="progress-text">{liveText}</p>
        </section>
      )}
      {/* Polite live region: announces progress without moving focus. */}
      <div className={styles.visuallyHidden} role="status" aria-live="polite" aria-atomic="true" data-testid="convert-live">
        {liveText}
      </div>

      {messages.length > 0 && (
        <ul className={styles.reasons} data-testid="convert-messages">
          {messages.map((m, i) => (
            <li key={i}>
              {format(strings.CvMessage, m.level === 'error' ? strings.CvLevelError : m.level === 'warning' ? strings.CvLevelWarning : strings.CvLevelInfo, m.text)}
            </li>
          ))}
        </ul>
      )}

      {/* (d) Results */}
      {wave && (running || finished || results.length > 0) && (
        <section className={styles.section} aria-label={strings.CvResultsHeading}>
          <h4>{strings.CvResultsHeading}</h4>
          {wave.summary && <p data-testid="wave-summary">{wave.summary.message.text}</p>}
          <ResultsTable results={results} />
        </section>
      )}

      {/* (e) Downloads */}
      {wave && finished && (
        <>
          {downloadsError && (
            <MessageBar messageBarType={MessageBarType.error}>
              {downloadsError}
            </MessageBar>
          )}
          <DownloadsPanel
            downloads={downloads}
            download={save}
            manifestDownloaded={!!manifestSaved[wave.waveId]}
            onManifestDownloaded={() => setManifestSaved((m) => ({ ...m, [wave.waveId]: true }))}
          />
        </>
      )}

      {/* (f) Rollback */}
      {wave && finished && (
        <RollbackPanel
          waveId={wave.waveId}
          preview={(id) => service.previewRollback(id)}
          rollback={(id, urls) => service.rollback(id, urls)}
          disabled={anyActive}
          onDone={refresh}
        />
      )}
    </section>
  );
};

export default ConvertTab;
