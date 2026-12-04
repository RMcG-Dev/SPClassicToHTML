import * as React from 'react';
import { MessageBar, MessageBarType } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IBuildSettingsResult, DataSource } from '../settings';
import { format } from '../format';
import { label } from '../labels';
import { UrlText } from './StatusLabels';
import styles from './Dashboard.module.scss';

/** Read-only view of the effective scan settings. Settings are changed in the property pane. */
export const SettingsTab: React.FC<{ build: IBuildSettingsResult; dataSource: DataSource }> = ({
  build,
  dataSource
}) => {
  const s = build.settings;
  const tenant = s.scope.mode === 'tenant';
  const yesNo = (b: boolean): string => (b ? strings.SettingsYes : strings.SettingsNo);
  const modules = [
    s.modules.classic ? strings.SettingsModuleClassic : '',
    s.modules.html ? strings.SettingsModuleHtml : ''
  ].filter((m) => m);
  return (
    <section className={styles.section}>
      <h3>{strings.SettingsHeading}</h3>
      <MessageBar messageBarType={MessageBarType.info}>{strings.SettingsChangeNote}</MessageBar>
      {tenant ? (
        <MessageBar messageBarType={MessageBarType.severeWarning} data-testid="tenant-warning">
          {strings.TenantWideWarning}
        </MessageBar>
      ) : (
        <p data-testid="tenant-off">{strings.TenantWideOffNote}</p>
      )}
      <dl>
        <dt>{strings.SettingsScopeMode}</dt>
        <dd>{tenant ? strings.SettingsScopeTenant : strings.SettingsScopeSites}</dd>
        <dt>{strings.SettingsSites}</dt>
        <dd>
          {s.scope.siteUrls.length === 0 ? (
            strings.SettingsNone
          ) : (
            <ul>
              {s.scope.siteUrls.map((u) => (
                <li key={u}>
                  <UrlText url={u} />
                </li>
              ))}
            </ul>
          )}
          {build.usedCurrentSite && <p>{strings.SettingsCurrentSiteNote}</p>}
        </dd>
        <dt>{strings.SettingsIncludeSubwebs}</dt>
        <dd>{yesNo(s.scope.includeSubwebs)}</dd>
        <dt>{strings.SettingsConcurrency}</dt>
        <dd>{s.concurrency}</dd>
        <dt>{strings.SettingsMaxRetries}</dt>
        <dd>{s.maxRetries}</dd>
        <dt>{strings.SettingsRateCard}</dt>
        <dd>{label('RateCard', s.rateCardId)}</dd>
        <dt>{strings.SettingsModules}</dt>
        <dd>{modules.length ? modules.join(', ') : strings.SettingsNone}</dd>
        <dt>{strings.SettingsDataSource}</dt>
        <dd>{dataSource === 'live' ? strings.DataSourceLive : strings.DataSourceDemo}</dd>
      </dl>
      {build.issues.length > 0 && (
        <>
          <h4>{strings.SettingsIssuesHeading}</h4>
          <ul data-testid="settings-issues">
            {build.issues.map((i, n) => (
              <li key={n}>{format(label('Issue', i.code), i.value || '')}</li>
            ))}
          </ul>
        </>
      )}
      <h4>{strings.PersonalDataHeading}</h4>
      <p>{strings.PersonalDataNotice}</p>
    </section>
  );
};
