/**
 * Per-page results of a wave with reconciliation status, expandable to the individual checks.
 * Every value is tenant data rendered as text.
 */
import * as React from 'react';
import { ActionButton } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IPageConversionResult } from '../../contracts';
import { format } from '../format';
import { ReasonList, UrlText } from '../components/StatusLabels';
import styles from '../components/Dashboard.module.scss';
import { cvLabel } from './convertLabels';

const Row: React.FC<{ result: IPageConversionResult; index: number; idBase: string }> = ({ result, index, idBase }) => {
  const [open, setOpen] = React.useState(false);
  const detailsId = idBase + '-d' + index;
  const rec = result.reconciliation;
  return (
    <>
      <tr data-testid="result-row">
        <td>
          <UrlText url={result.sourceUrl} />
        </td>
        <td>
          <UrlText url={result.targetUrl} />
        </td>
        <td data-testid="result-status">
          {cvLabel('CvPageStatus', result.status)}
          {result.refusal ? ' - ' + cvLabel('CvRefusal', result.refusal) : ''}
        </td>
        <td data-testid="result-rec">{rec ? cvLabel('CvRecStatus', rec.status) : strings.CvRecNotRun}</td>
        <td>
          <ActionButton
            iconProps={{ iconName: open ? 'ChevronUp' : 'ChevronDown' }}
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen(!open)}
            data-action="toggle-details"
          >
            {open ? strings.CvHideDetails : strings.CvShowDetails}
          </ActionButton>
        </td>
      </tr>
      {open && (
        <tr id={detailsId} data-testid="result-details">
          <td colSpan={5}>
            {rec && rec.checks.length > 0 ? (
              <table className={styles.table}>
                <caption>{strings.CvChecksCaption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{strings.CvColCheck}</th>
                    <th scope="col">{strings.CvColOutcome}</th>
                    <th scope="col">{strings.CvColExpected}</th>
                    <th scope="col">{strings.CvColFound}</th>
                    <th scope="col">{strings.CvColReason}</th>
                  </tr>
                </thead>
                <tbody>
                  {rec.checks.map((c, i) => (
                    <tr key={c.id + '-' + i}>
                      <td>{c.label}</td>
                      <td>{cvLabel('CvCheckOutcome', c.outcome)}</td>
                      <td>{c.expected === undefined ? '' : String(c.expected)}</td>
                      <td>{c.found === undefined ? '' : String(c.found)}</td>
                      <td>{c.reason.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>{strings.CvNoChecks}</p>
            )}
            {rec && rec.metadata.notes.length > 0 && <ReasonList reasons={rec.metadata.notes} />}
            {result.conversionNotes.length > 0 && (
              <>
                <h5>{strings.CvDiffNotes}</h5>
                <ReasonList reasons={result.conversionNotes} />
              </>
            )}
            {result.unmapped.length > 0 && (
              <>
                <h5>{strings.CvDiffUnmapped}</h5>
                <ul className={styles.reasons}>
                  {result.unmapped.map((u, i) => (
                    <li key={i}>{format(strings.CvDiffUnmappedItem, u.source, u.reason.text)}</li>
                  ))}
                </ul>
              </>
            )}
          </td>
        </tr>
      )}
    </>
  );
};

export const ResultsTable: React.FC<{ results: IPageConversionResult[] }> = ({ results }) => {
  const idBase = 'c2h-res-' + React.useId().replace(/[^A-Za-z0-9_-]/g, '');
  if (results.length === 0) return <p data-testid="results-empty">{strings.CvResultsEmpty}</p>;
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table} data-testid="results-table">
        <caption>{strings.CvResultsHeading}</caption>
        <thead>
          <tr>
            <th scope="col">{strings.CvColSource}</th>
            <th scope="col">{strings.CvColTarget}</th>
            <th scope="col">{strings.CvColStatus}</th>
            <th scope="col">{strings.CvColReconciliation}</th>
            <th scope="col">{strings.CvColDetails}</th>
          </tr>
        </thead>
        <tbody>
          {results.map((r, i) => (
            <Row key={r.pageFindingId + '-' + i} result={r} index={i} idBase={idBase} />
          ))}
        </tbody>
      </table>
    </div>
  );
};
