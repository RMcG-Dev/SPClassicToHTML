/**
 * Dry-run diff review (W5). Every value from the diff is tenant data and is rendered as text only.
 */
import * as React from 'react';
import { Checkbox, MessageBar, MessageBarType, PrimaryButton } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IDiffSectionSummary, IDryRunDiff, IDryRunDiffEntry } from '../../contracts';
import { format } from '../format';
import { ReasonList, UrlText } from '../components/StatusLabels';
import styles from '../components/Dashboard.module.scss';
import { cvLabel } from './convertLabels';

export interface IDiffReviewProps {
  diff: IDryRunDiff;
  reviewed: boolean;
  onReviewedChange: (reviewed: boolean) => void;
  /** Approve and run; disabled until reviewed. */
  onApproveAndRun: () => void;
  /** True while a run is in progress or approval is not possible. */
  busy: boolean;
}

export function sectionText(s: IDiffSectionSummary): string {
  return format(
    strings.CvDiffSection,
    s.layout,
    s.columns,
    s.textControls,
    s.webParts.length ? s.webParts.join(', ') : strings.CvNone
  );
}

const Entry: React.FC<{ entry: IDryRunDiffEntry; index: number }> = ({ entry, index }) => (
  <li className={styles.card} data-testid="diff-entry">
    <h5>{format(strings.CvDiffEntryHeading, index + 1, entry.sourceTitle || entry.targetFileName)}</h5>
    <dl>
      <dt>{strings.CvDiffAction}</dt>
      <dd data-testid="diff-action">
        {cvLabel('CvAction', entry.action)}
        {entry.refusal ? ' - ' + cvLabel('CvRefusal', entry.refusal) : ''}
      </dd>
      <dt>{strings.CvDiffSource}</dt>
      <dd>
        <UrlText url={entry.sourceUrl} />
      </dd>
      <dt>{strings.CvDiffTarget}</dt>
      <dd>
        <UrlText url={entry.targetUrl} />
      </dd>
      <dt>{strings.CvDiffSections}</dt>
      <dd>
        {entry.sections.length === 0 ? (
          strings.CvNone
        ) : (
          <ul className={styles.reasons}>
            {entry.sections.map((s, i) => (
              <li key={i}>{sectionText(s)}</li>
            ))}
          </ul>
        )}
      </dd>
      <dt>{strings.CvDiffMapped}</dt>
      <dd>
        {entry.mappedWebParts.length === 0 ? (
          strings.CvNone
        ) : (
          <ul className={styles.reasons}>
            {entry.mappedWebParts.map((m, i) => (
              <li key={i}>{format(strings.CvDiffMappedItem, m.source, m.target, m.fidelity)}</li>
            ))}
          </ul>
        )}
      </dd>
      <dt>{strings.CvDiffUnmapped}</dt>
      <dd>
        {entry.unmapped.length === 0 ? (
          strings.CvNone
        ) : (
          <ul className={styles.reasons} data-testid="diff-unmapped">
            {entry.unmapped.map((u, i) => (
              <li key={i}>{format(strings.CvDiffUnmappedItem, u.source, u.reason.text)}</li>
            ))}
          </ul>
        )}
      </dd>
      <dt>{strings.CvDiffNotes}</dt>
      <dd>{entry.notes.length === 0 ? strings.CvNone : <ReasonList reasons={entry.notes} />}</dd>
    </dl>
  </li>
);

export const DiffReview: React.FC<IDiffReviewProps> = ({ diff, reviewed, onReviewedChange, onApproveAndRun, busy }) => (
  <section className={styles.section} aria-label={strings.CvDiffHeading} data-testid="diff-review">
    <h4>{strings.CvDiffHeading}</h4>
    <p data-testid="diff-totals">{format(strings.CvDiffTotals, diff.totals.create, diff.totals.skip, diff.totals.refuse)}</p>
    <MessageBar messageBarType={MessageBarType.info}>{strings.CvDiffSideBySide}</MessageBar>
    {diff.entries.length === 0 ? (
      <p>{strings.CvDiffEmpty}</p>
    ) : (
      <ul className={styles.cards} style={{ listStyle: 'none', padding: 0 }}>
        {diff.entries.map((e, i) => (
          <Entry key={e.pageFindingId + '-' + i} entry={e} index={i} />
        ))}
      </ul>
    )}
    <div data-testid="reviewed">
      <Checkbox
        label={strings.CvDiffReviewed}
        checked={reviewed}
        onChange={(_e, c) => onReviewedChange(!!c)}
        disabled={busy}
      />
    </div>
    <div className={styles.controls}>
      <PrimaryButton
        text={strings.CvApproveAndRun}
        disabled={!reviewed || busy}
        onClick={onApproveAndRun}
        data-action="approve-run"
      />
    </div>
    {!reviewed && <p>{strings.CvApproveHint}</p>}
  </section>
);
