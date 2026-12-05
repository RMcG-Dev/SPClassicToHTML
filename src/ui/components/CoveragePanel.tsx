import * as React from 'react';
import { Icon, MessageBar, MessageBarType } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IScanRun } from '../../contracts';
import { format } from '../format';
import { CoverageStatusLabel, ReasonList, UrlText } from './StatusLabels';
import styles from './Dashboard.module.scss';

/** Number of sites that were not fully scanned (anything other than 'scanned'). */
export function incompleteSiteCount(run: IScanRun): number {
  return run.sites.filter((s) => s.status !== 'scanned').length;
}

/**
 * F2: true when a run says 'completed' but no site was scanned (fully or partly), or nothing was in
 * scope. Such a result says nothing about the tenant's content and must not read as "all clear".
 */
export function noSitesScanned(run: IScanRun): boolean {
  if (run.status !== 'completed') return false;
  const t = run.totals;
  if (!t) return run.sites.filter((s) => s.status === 'scanned' || s.status === 'partial').length === 0;
  return t.sitesInScope === 0 || (t.sitesScanned || 0) + (t.sitesPartial || 0) === 0;
}

/**
 * Coverage panel (A5): per-site status with reasons and the run's known limitations.
 * It never implies completeness: it states the scope and says when the scan is incomplete.
 */
export const CoveragePanel: React.FC<{ run: IScanRun }> = ({ run }) => {
  const total = run.sites.length;
  const incomplete = incompleteSiteCount(run);
  const runUnfinished = run.status !== 'completed';
  const nothingScanned = noSitesScanned(run);
  const headingId = React.useId();
  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <h3 id={headingId}>{strings.CoverageHeading}</h3>
      {/* F2: not delayed, so the warning is present at once (and in print); role status via the warning type. */}
      {nothingScanned && (
        <div data-testid="coverage-no-sites">
          <MessageBar messageBarType={MessageBarType.warning} delayedRender={false} isMultiline={true}>
            <strong>{strings.CoverageNoSitesScanned}</strong>
          </MessageBar>
        </div>
      )}
      <p>{format(strings.CoverageStatement, total)}</p>
      {/* Plain text (not a delayed MessageBar) so the statement is always present, including in print. */}
      {incomplete > 0 && (
        <p className={styles.statusLabel} data-testid="coverage-incomplete">
          <Icon iconName="Warning" aria-hidden={true} />
          <strong>{format(strings.CoverageIncomplete, incomplete, total)}</strong>
        </p>
      )}
      {runUnfinished && (
        <p className={styles.statusLabel} data-testid="coverage-unfinished">
          <Icon iconName="Warning" aria-hidden={true} />
          <strong>{strings.CoverageRunNotCompleted}</strong>
        </p>
      )}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption>{strings.CoverageTableCaption}</caption>
          <thead>
            <tr>
              <th scope="col">{strings.CoverageColSite}</th>
              <th scope="col">{strings.CoverageColStatus}</th>
              <th scope="col">{strings.CoverageColPages}</th>
              <th scope="col">{strings.CoverageColReasons}</th>
            </tr>
          </thead>
          <tbody>
            {run.sites.map((s) => (
              <tr key={s.siteUrl} data-site-status={s.status}>
                <th scope="row">
                  {s.title ? <div>{s.title}</div> : undefined}
                  <UrlText url={s.siteUrl} />
                </th>
                <td>
                  <CoverageStatusLabel status={s.status} />
                </td>
                <td>{s.pagesInspected}</td>
                <td>
                  <ReasonList reasons={s.reasons} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {run.limitations.length > 0 && (
        <>
          <h4>{strings.LimitationsHeading}</h4>
          <ul>
            {run.limitations.map((l) => (
              <li key={l.id}>{l.text}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
};
