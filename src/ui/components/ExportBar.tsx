import * as React from 'react';
import { DefaultButton, type IContextualMenuItem, MessageBar, MessageBarType } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IAssessmentResult } from '../../contracts';
import type { IReportWriters } from '../types';
import { datedFileName, downloadText, MIME } from '../download';
import { format } from '../format';
import styles from './Dashboard.module.scss';

export interface IExportBarProps {
  result: IAssessmentResult;
  writers: IReportWriters;
}

function runDate(result: IAssessmentResult): Date {
  const d = new Date(result.run.startedAt || result.generatedAt);
  return isNaN(d.getTime()) ? new Date() : d;
}

/** Client-side exports only (Blob downloads). No network calls. */
export const ExportBar: React.FC<IExportBarProps> = ({ result, writers }) => {
  const [error, setError] = React.useState<string | undefined>(undefined);
  const date = runDate(result);

  const guard = (fn: () => void): void => {
    try {
      setError(undefined);
      fn();
    } catch (e) {
      setError(format(strings.ExportFailed, e instanceof Error ? e.message : String(e)));
    }
  };

  const csvFiles = React.useMemo(() => {
    try {
      return writers.csv(result);
    } catch {
      return {} as Record<string, string>;
    }
  }, [writers, result]);

  const csvItems: IContextualMenuItem[] = Object.keys(csvFiles).map((name) => ({
    key: name,
    text: name,
    onClick: () => {
      guard(() => downloadText(datedFileName(name, date), csvFiles[name], MIME.csv));
    }
  }));

  return (
    <section className={styles.section} aria-label={strings.ExportHeading}>
      <h3>{strings.ExportHeading}</h3>
      <div className={styles.controls}>
        <DefaultButton
          text={strings.ExportJson}
          iconProps={{ iconName: 'Download' }}
          data-action="export-json"
          onClick={() =>
            guard(() => downloadText(datedFileName('assessment.json', date), writers.json(result), MIME.json))
          }
        />
        <DefaultButton
          text={strings.ExportCsv}
          iconProps={{ iconName: 'Download' }}
          data-action="export-csv"
          disabled={csvItems.length === 0}
          menuProps={{ items: csvItems, ariaLabel: strings.ExportCsvMenuLabel }}
        />
        <DefaultButton
          text={strings.ExportHtml}
          iconProps={{ iconName: 'Download' }}
          data-action="export-html"
          onClick={() =>
            guard(() =>
              downloadText(
                datedFileName('report.html', date),
                writers.html(result, { title: strings.ExportReportTitle }),
                MIME.html
              )
            )
          }
        />
      </div>
      <p>{strings.ExportPersonalData}</p>
      {error && <MessageBar messageBarType={MessageBarType.error}>{error}</MessageBar>}
    </section>
  );
};
