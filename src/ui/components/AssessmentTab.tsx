import * as React from 'react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IAssessmentResult } from '../../contracts';
import { countBy, format, formatMoney, formatNumber } from '../format';
import { label, PAGE_TYPE_ORDER, PROFILE_ORDER, RISK_ORDER, type LabelPrefix } from '../labels';
import { CoveragePanel } from './CoveragePanel';
import { RiskLabel } from './StatusLabels';
import styles from './Dashboard.module.scss';

const CountList: React.FC<{ counts: Array<[string, number]>; prefix: LabelPrefix; risk?: boolean }> = ({
  counts,
  prefix,
  risk
}) =>
  counts.length === 0 ? (
    <p>{strings.NoneFound}</p>
  ) : (
    <ul>
      {counts.map(([key, n]) => (
        <li key={key}>
          {risk ? <RiskLabel risk={key as 'low' | 'medium' | 'high'} /> : label(prefix, key)}:{' '}
          {formatNumber(n)}
        </li>
      ))}
    </ul>
  );

export const AssessmentTab: React.FC<{ result: IAssessmentResult }> = ({ result }) => {
  const t = result.run.totals;
  const cost = result.costSummary;
  const provisional = cost ? cost.provisional : false;
  return (
    <div>
      <section className={styles.section}>
        <h3>{strings.SummaryHeading}</h3>
        <div className={styles.cards}>
          <div className={styles.card} data-card="sites">
            <h4>{strings.CardSites}</h4>
            <div className={styles.cardValue}>
              {format(strings.CardSitesValue, t.sitesScanned, t.sitesInScope)}
            </div>
            <p>
              {format(
                strings.CardSitesDetail,
                t.sitesPartial,
                t.sitesAccessDenied,
                t.sitesError,
                t.sitesSkipped
              )}
            </p>
          </div>
          <div className={styles.card} data-card="classic">
            <h4>{strings.CardClassicPages}</h4>
            <CountList
              prefix="PageType"
              counts={countBy(result.classicPages, (p) => p.pageType, PAGE_TYPE_ORDER)}
            />
          </div>
          <div className={styles.card} data-card="scripts">
            <h4>{strings.CardScripts}</h4>
            <CountList
              prefix="Profile"
              counts={countBy(result.scriptCustomisations, (s) => s.profile.kind, PROFILE_ORDER)}
            />
          </div>
          <div className={styles.card} data-card="html">
            <h4>{strings.CardHtmlPages}</h4>
            <CountList
              prefix="Risk"
              risk={true}
              counts={countBy(result.htmlPages, (h) => h.risk, RISK_ORDER)}
            />
          </div>
          <div className={styles.card} data-card="estimate">
            <h4>
              {strings.CardEstimate}
              {provisional && (
                <span className={styles.badge} title={strings.ProvisionalNote}>
                  {strings.CalibrateBadge}
                </span>
              )}
            </h4>
            {cost ? (
              <>
                <div className={styles.cardValue}>{formatMoney(cost.totalAmount, cost.currency)}</div>
                <p>{format(strings.EstimateHours, formatNumber(cost.totalHours, 1))}</p>
                <p>
                  {format(
                    strings.EstimateContingency,
                    formatMoney(cost.contingencyAmount, cost.currency),
                    formatMoney(cost.assessmentFee, cost.currency)
                  )}
                </p>
                {provisional && <p>{strings.ProvisionalNote}</p>}
              </>
            ) : (
              <p>{strings.NoEstimate}</p>
            )}
          </div>
        </div>
      </section>
      <CoveragePanel run={result.run} />
    </div>
  );
};
