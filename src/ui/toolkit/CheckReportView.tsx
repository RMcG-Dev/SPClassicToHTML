/**
 * Pre-publish check report view. Every value in the report (messages, selectors, snippets, file
 * names) is untrusted and rendered as React text only. The coverage statement comes first and
 * always says that dynamic content was not evaluated (A5).
 */
import * as React from 'react';
import { DefaultButton, MessageBar, MessageBarType } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { HtmlCheckCategory, IHtmlCheckFinding, IHtmlCheckReport } from '../../contracts';
import { datedFileName, downloadText, MIME } from '../download';
import { format } from '../format';
import styles from '../components/Dashboard.module.scss';
import { errorText, formatBytes, MAX_FINDINGS_SHOWN, tkLabel } from './toolkitModel';

const CATEGORIES: HtmlCheckCategory[] = ['accessibility', 'brand', 'sandbox'];
const SEVERITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

function stem(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.substring(0, dot) : fileName;
}

const FindingItem: React.FC<{ f: IHtmlCheckFinding }> = ({ f }) => {
  const loc = f.location;
  return (
    <li data-testid="check-finding">
      <p>
        <span className={styles.badge}>{tkLabel('Severity', f.severity)}</span> <code>{f.ruleId}</code> {f.message}
      </p>
      {loc && (loc.selector || loc.line !== undefined || loc.snippet) && (
        <dl>
          {loc.selector && (
            <>
              <dt>{strings.TkFindingSelector}</dt>
              <dd>
                <code>{loc.selector}</code>
              </dd>
            </>
          )}
          {loc.line !== undefined && (
            <>
              <dt>{strings.TkFindingLine}</dt>
              <dd>{loc.line}</dd>
            </>
          )}
          {loc.snippet && (
            <>
              <dt>{strings.TkFindingSnippet}</dt>
              <dd>
                <pre className={styles.wrap}>{loc.snippet}</pre>
              </dd>
            </>
          )}
        </dl>
      )}
      <p>
        <strong>{strings.TkFindingRemediation}</strong> {f.remediation}
      </p>
      {f.wcag && f.wcag.length > 0 && <p>{format(strings.TkFindingWcag, f.wcag.join(', '))}</p>}
      <p>{format(strings.TkFindingSource, tkLabel('FindingSource', f.source))}</p>
    </li>
  );
};

export const CheckReportView: React.FC<{ report: IHtmlCheckReport; writeHtml: (r: IHtmlCheckReport) => string }> = ({
  report,
  writeHtml
}) => {
  const [dlError, setDlError] = React.useState<string | undefined>(undefined);
  const s = report.subject;
  const date = new Date(report.generatedAt);
  const when = isNaN(date.getTime()) ? new Date() : date;
  const base = 'html-check-' + stem(s.fileName || 'page');

  const download = (fn: () => void): void => {
    try {
      setDlError(undefined);
      fn();
    } catch (e) {
      setDlError(format(strings.TkDownloadFailed, errorText(e)));
    }
  };

  return (
    <section aria-label={strings.TkReportHeading} data-testid="check-report">
      <h4>{strings.TkReportHeading}</h4>
      <h5>{strings.TkReportCoverageHeading}</h5>
      <dl data-testid="check-subject">
        <dt>{strings.TkReportFile}</dt>
        <dd>{s.fileName}</dd>
        {s.url && (
          <>
            <dt>{strings.TkReportUrl}</dt>
            <dd className={styles.urlText}>{s.url}</dd>
          </>
        )}
        <dt>{strings.TkReportSize}</dt>
        <dd>{formatBytes(s.sizeBytes)}</dd>
        <dt>{strings.TkReportSource}</dt>
        <dd>{tkLabel('CheckSource', s.source)}</dd>
        <dt>{strings.TkReportGenerated}</dt>
        <dd>{report.generatedAt}</dd>
        <dt>{strings.TkReportBrandTokens}</dt>
        <dd>{tkLabel('BrandTokens', report.brandTokensSource)}</dd>
        <dt>{strings.TkReportAxe}</dt>
        <dd data-testid="check-axe">
          {report.axe.ran
            ? format(strings.TkAxeRan, report.axe.version || '-', report.axe.violations || 0, report.axe.incomplete || 0)
            : format(strings.TkAxeNotRun, report.axe.error || strings.TkAxeNoReason)}
        </dd>
      </dl>
      {!report.axe.ran && (
        <MessageBar messageBarType={MessageBarType.warning} data-testid="check-axe-not-run">
          {strings.TkAxeNotRunWarning}
        </MessageBar>
      )}
      <MessageBar messageBarType={MessageBarType.info}>
        <span>{strings.TkLimitationsHeading}</span>
        <ul data-testid="check-limitations">
          <li>{strings.TkDynamicNotEvaluated}</li>
          {report.limitations.map((l, i) => (
            <li key={i}>{l.text}</li>
          ))}
        </ul>
      </MessageBar>

      <h5>{strings.TkSummaryHeading}</h5>
      <div className={styles.tableWrap}>
        <table className={styles.table} data-testid="check-summary">
          <caption>{format(strings.TkSummaryCaption, report.summary.total)}</caption>
          <thead>
            <tr>
              <th scope="col">{strings.TkSummaryCategory}</th>
              <th scope="col">{tkLabel('Severity', 'high')}</th>
              <th scope="col">{tkLabel('Severity', 'medium')}</th>
              <th scope="col">{tkLabel('Severity', 'low')}</th>
              <th scope="col">{tkLabel('Severity', 'info')}</th>
            </tr>
          </thead>
          <tbody>
            {CATEGORIES.map((c) => {
              const n = report.summary[c];
              return (
                <tr key={c}>
                  <th scope="row">{tkLabel('Category', c)}</th>
                  <td>{n.high}</td>
                  <td>{n.medium}</td>
                  <td>{n.low}</td>
                  <td>{n.info}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h5>{strings.TkFindingsHeading}</h5>
      {report.findings.length === 0 && <p>{strings.TkNoFindings}</p>}
      {CATEGORIES.map((c) => {
        const items = report.findings
          .filter((f) => f.category === c)
          .sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9));
        if (items.length === 0) return null;
        return (
          <section key={c} aria-label={tkLabel('Category', c)} data-testid={'check-category-' + c}>
            <h6>{format(strings.TkCategoryCount, tkLabel('Category', c), items.length)}</h6>
            <ul className={styles.reasons}>
              {items.slice(0, MAX_FINDINGS_SHOWN).map((f, i) => (
                <FindingItem key={i} f={f} />
              ))}
            </ul>
            {items.length > MAX_FINDINGS_SHOWN && <p>{format(strings.TkFindingsCapped, MAX_FINDINGS_SHOWN, items.length)}</p>}
          </section>
        );
      })}

      <div className={styles.controls}>
        <DefaultButton
          text={strings.TkDownloadReportHtml}
          iconProps={{ iconName: 'Download' }}
          data-action="download-check-html"
          onClick={() => download(() => downloadText(datedFileName(base + '.html', when), writeHtml(report), MIME.html))}
        />
        <DefaultButton
          text={strings.TkDownloadReportJson}
          iconProps={{ iconName: 'Download' }}
          data-action="download-check-json"
          onClick={() =>
            download(() => downloadText(datedFileName(base + '.json', when), JSON.stringify(report, null, 2), MIME.json))
          }
        />
      </div>
      <p>{strings.TkReportKeepInTenant}</p>
      {dlError && <MessageBar messageBarType={MessageBarType.error}>{dlError}</MessageBar>}
    </section>
  );
};
