import * as React from 'react';
import {
  MessageBar,
  MessageBarType,
  type PartialTheme,
  Pivot,
  PivotItem,
  ThemeProvider
} from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IAssessmentResult, IAssessmentService } from '../../contracts';
import { buildScanSettings, type DataSource, type IScanSettingsInput } from '../settings';
import { initialScanState, scanReducer } from '../scanState';
import type { IReportWriters } from '../types';
import { ScanControlBar } from './ScanControlBar';
import { AssessmentTab } from './AssessmentTab';
import { ClassicFindingsTab, HtmlPagesTab, ScriptsTab, WorkListTab } from './FindingsTabs';
import { SettingsTab } from './SettingsTab';
import { ExportBar } from './ExportBar';
import styles from './Dashboard.module.scss';
import type { IRound2Host } from '../round2';
import { ConvertModeSettings, defaultConvertModeState, type IConvertModeState } from '../settings-convert';
import { ConvertPanel, ToolkitPanel } from './Round2Panels';

export interface IDashboardProps {
  service: IAssessmentService;
  writers: IReportWriters;
  settingsInput: IScanSettingsInput;
  /** Absolute URL of the site hosting the web part (default scope when no URLs are configured). */
  currentSiteUrl: string;
  dataSource: DataSource;
  /** SPFx theme (theme variants). When absent the Fluent default theme is used. */
  theme?: PartialTheme;
  /** Round 2 (Convert and HTML Toolkit). When absent only the Round 1 assessment is shown. */
  round2?: IRound2Host;
}

export type DashboardTabKey =
  | 'assessment'
  | 'classic'
  | 'scripts'
  | 'html'
  | 'worklist'
  | 'toolkit'
  | 'convert'
  | 'settings';

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export const Dashboard: React.FC<IDashboardProps> = (props) => {
  const { service, writers, settingsInput, currentSiteUrl, dataSource, theme, round2 } = props;
  const [scan, dispatch] = React.useReducer(scanReducer, initialScanState);
  const [result, setResult] = React.useState<IAssessmentResult | undefined>(() => service.getResult());
  const [hasCheckpoint, setHasCheckpoint] = React.useState<boolean>(() => service.hasCheckpoint());
  const [tab, setTab] = React.useState<DashboardTabKey>('assessment');
  const mounted = React.useRef(true);
  // Convert mode lives in memory only: OFF on every page load (D-036).
  const [convertMode, setConvertMode] = React.useState<IConvertModeState>(() => defaultConvertModeState());
  const getAssessment = React.useCallback(() => service.getResult(), [service]);
  const convertOn = !!(round2 && convertMode.grant && convertMode.settings.enabled);

  const build = React.useMemo(
    () => buildScanSettings(settingsInput, currentSiteUrl),
    [settingsInput, currentSiteUrl]
  );

  React.useEffect(() => {
    mounted.current = true;
    const unsubscribe = service.onProgress((e) => {
      if (!mounted.current) return;
      dispatch({ type: 'event', event: e });
      if (e.type === 'run-finished') setResult(service.getResult());
      setHasCheckpoint(service.hasCheckpoint());
    });
    setResult(service.getResult());
    setHasCheckpoint(service.hasCheckpoint());
    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, [service]);

  // The runner emits 'run-finished' before the service has built the result (Round 3 live run: the
  // scan finished but the tabs kept saying 'No results yet'), so read the result again when the run's
  // promise settles.
  const refreshResult = (): void => {
    if (!mounted.current) return;
    setResult(service.getResult());
    setHasCheckpoint(service.hasCheckpoint());
  };

  const fail = (e: unknown): void => {
    if (mounted.current) dispatch({ type: 'request-failed', message: errorText(e) });
  };

  const onStart = (): void => {
    if (!build.canStart) return;
    setResult(undefined);
    dispatch({ type: 'start-requested' });
    try {
      service.start(build.settings).then(refreshResult).catch(fail);
    } catch (e) {
      fail(e);
    }
  };
  const onResumeAny = (): void => {
    dispatch({ type: 'resume-requested' });
    try {
      service.resume().then(refreshResult).catch(fail);
    } catch (e) {
      fail(e);
    }
  };

  const cannotStartReason =
    !build.settings.modules.classic && !build.settings.modules.html
      ? strings.CannotStartNoModules
      : strings.CannotStartNoSites;

  const noResults = <p>{strings.NoResultsYet}</p>;
  const withResult = (render: (r: IAssessmentResult) => React.ReactNode): React.ReactNode =>
    result ? render(result) : noResults;

  return (
    <ThemeProvider theme={theme} className={styles.dashboard}>
      <h2>{strings.DashboardTitle}</h2>
      <p>{strings.DashboardIntro}</p>
      {dataSource === 'demo' && (
        <MessageBar messageBarType={MessageBarType.info} data-testid="demo-notice">
          {strings.DemoModeNotice}
        </MessageBar>
      )}
      <ScanControlBar
        state={scan}
        hasCheckpoint={hasCheckpoint}
        canStart={build.canStart}
        cannotStartReason={cannotStartReason}
        onStart={onStart}
        onPause={() => service.pause()}
        onResume={onResumeAny}
        onCancel={() => service.cancel()}
        onResumePrevious={onResumeAny}
      />
      {result && <ExportBar result={result} writers={writers} />}
      <Pivot
        aria-label={strings.TabsAriaLabel}
        selectedKey={tab}
        onLinkClick={(item?: PivotItem) => {
          if (item && item.props.itemKey) setTab(item.props.itemKey as DashboardTabKey);
        }}
        styles={{ root: { display: 'flex', flexWrap: 'wrap' }, link: { minHeight: 44 } }}
      >
        <PivotItem headerText={strings.TabAssessment} itemKey="assessment">
          {withResult((r) => (
            <AssessmentTab result={r} />
          ))}
        </PivotItem>
        <PivotItem headerText={strings.TabClassic} itemKey="classic">
          {withResult((r) => (
            <ClassicFindingsTab result={r} />
          ))}
        </PivotItem>
        <PivotItem headerText={strings.TabScripts} itemKey="scripts">
          {withResult((r) => (
            <ScriptsTab result={r} />
          ))}
        </PivotItem>
        <PivotItem headerText={strings.TabHtml} itemKey="html">
          {withResult((r) => (
            <HtmlPagesTab result={r} />
          ))}
        </PivotItem>
        <PivotItem headerText={strings.TabWorkList} itemKey="worklist">
          {withResult((r) => (
            <WorkListTab result={r} />
          ))}
        </PivotItem>
        {round2 && (
          <PivotItem headerText={strings.TabToolkit} itemKey="toolkit">
            {tab === 'toolkit' && <ToolkitPanel host={round2} convert={convertMode} getAssessment={getAssessment} />}
          </PivotItem>
        )}
        {round2 && convertOn && (
          <PivotItem headerText={strings.TabConvert} itemKey="convert">
            {tab === 'convert' && <ConvertPanel host={round2} convert={convertMode} getAssessment={getAssessment} />}
          </PivotItem>
        )}
        <PivotItem headerText={strings.TabSettings} itemKey="settings">
          <SettingsTab build={build} dataSource={dataSource} />
          {round2 && (
            <section className={styles.section} aria-label={strings.ConvertSettingsHeading}>
              <ConvertModeSettings
                value={convertMode}
                onChange={(next) => {
                  setConvertMode(next);
                  if (!next.grant && tab === 'convert') setTab('settings');
                }}
                tenantHosts={round2.tenantHosts}
                siteCollectionUrl={round2.siteCollectionUrl}
              />
            </section>
          )}
        </PivotItem>
      </Pivot>
    </ThemeProvider>
  );
};
