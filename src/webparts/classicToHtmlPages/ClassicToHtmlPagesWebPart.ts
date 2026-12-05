import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Version } from '@microsoft/sp-core-library';
import {
  type IPropertyPaneConfiguration,
  PropertyPaneDropdown,
  PropertyPaneSlider,
  PropertyPaneTextField,
  PropertyPaneToggle
} from '@microsoft/sp-property-pane';
import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';
import type { IReadonlyTheme } from '@microsoft/sp-component-base';
import type { PartialTheme } from '@fluentui/react';

import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IAssessmentService } from '../../contracts';
import { Dashboard, type IDashboardProps } from '../../ui/components/Dashboard';
import { parseSiteUrlLines, RATE_CARD_OPTIONS, SETTINGS_DEFAULTS, type DataSource } from '../../ui/settings';
import { format } from '../../ui/format';
import { label } from '../../ui/labels';
import { createAssessmentService, createReportWriters } from './serviceFactory';
import { createRound2Host } from './round2Host';
import type { IHtmlCheckReport, IThemeInput } from '../../contracts';
import type { IRound2Host } from '../../ui/round2';
import type { IReportWriters } from '../../ui/types';

export interface IClassicToHtmlPagesWebPartProps {
  /** One site URL per line. Empty (default) means the current site. Never hard-code a tenant here. */
  siteUrls: string;
  includeSubwebs: boolean;
  /** Off by default (A4). */
  tenantWide: boolean;
  concurrency: number;
  maxRetries: number;
  rateCardId: string;
  classicModule: boolean;
  htmlModule: boolean;
  dataSource: DataSource;
}

export default class ClassicToHtmlPagesWebPart extends BaseClientSideWebPart<IClassicToHtmlPagesWebPartProps> {
  private _root: Root | undefined;
  private _theme: IReadonlyTheme | undefined;
  private _service: IAssessmentService | undefined;
  private _serviceSource: DataSource | undefined;
  private _round2: IRound2Host | undefined;
  /** Check reports from the HTML Toolkit this session (by page URL), for the report extras. */
  private _checks = new Map<string, IHtmlCheckReport>();
  private _writers: IReportWriters | undefined;

  public render(): void {
    const dataSource = this._dataSource();
    if (!this._service || this._serviceSource !== dataSource) {
      if (this._service) this._service.cancel();
      this._service = createAssessmentService({ dataSource, context: this.context });
      this._serviceSource = dataSource;
      this._checks.clear();
      this._round2 = createRound2Host({
        dataSource,
        context: this.context,
        getThemeInput: () => this._themeInput(),
        onCheckReport: (r) => {
          if (r.subject.url) this._checks.set(r.subject.url, r);
        }
      });
    }
    if (!this._writers) this._writers = createReportWriters(() => Array.from(this._checks.values()));
    const p = this.properties;
    const element: React.ReactElement<IDashboardProps> = React.createElement(Dashboard, {
      // Re-mount the dashboard when the data source changes so no state leaks between sources.
      key: dataSource,
      service: this._service,
      writers: this._writers,
      settingsInput: {
        siteUrls: p.siteUrls,
        includeSubwebs: p.includeSubwebs,
        tenantWide: p.tenantWide,
        concurrency: p.concurrency,
        maxRetries: p.maxRetries,
        rateCardId: p.rateCardId,
        classicModule: p.classicModule,
        htmlModule: p.htmlModule
      },
      currentSiteUrl: this.context.pageContext.web.absoluteUrl,
      dataSource,
      theme: this._theme as PartialTheme | undefined,
      round2: this._round2
    });

    if (!this._root) {
      this._root = createRoot(this.domElement);
    }
    this._root.render(element);
  }

  /**
   * Theme of the hosting page for HTML templates (F-11, D-038): ThemeProvider palette, semantic colours
   * and fonts, plus Brand Center font variables read from computed style (names only; untrusted, the
   * toolkit engine validates every value).
   */
  private _themeInput(): IThemeInput {
    const t = this._theme;
    const brandFontVariables: Record<string, string> = {};
    try {
      const cs = window.getComputedStyle(this.domElement);
      [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700].forEach((n) => {
        const v = cs.getPropertyValue('--fontFamilyCustomFont' + n).trim();
        if (v) brandFontVariables['--fontFamilyCustomFont' + n] = v;
      });
    } catch {
      // No computed style (tests); the toolkit falls back to theme fonts.
    }
    const fonts = t && t.fonts ? t.fonts : undefined;
    return {
      siteUrl: this.context.pageContext.site.absoluteUrl,
      palette: t && t.palette ? (t.palette as IThemeInput['palette']) : undefined,
      semanticColors: t && t.semanticColors ? (t.semanticColors as IThemeInput['semanticColors']) : undefined,
      isInverted: t ? !!t.isInverted : undefined,
      fonts: fonts
        ? {
            body: fonts.medium ? fonts.medium.fontFamily : undefined,
            heading: fonts.xLarge ? fonts.xLarge.fontFamily : undefined
          }
        : undefined,
      brandFontVariables
    };
  }

  protected onThemeChanged(currentTheme: IReadonlyTheme | undefined): void {
    this._theme = currentTheme;
    if (this._root) this.render();
  }

  protected onDispose(): void {
    if (this._service) this._service.cancel();
    this._service = undefined;
    this._root?.unmount();
    this._root = undefined;
  }

  protected get dataVersion(): Version {
    return Version.parse('1.0');
  }

  private _dataSource(): DataSource {
    return this.properties.dataSource === 'live' ? 'live' : 'demo';
  }

  private _validateSiteUrls = (value: string): string => {
    const { issues } = parseSiteUrlLines(value, this.context.pageContext.web.absoluteUrl);
    return issues.map((i) => format(label('Issue', i.code), i.value || '')).join(' ');
  };

  protected getPropertyPaneConfiguration(): IPropertyPaneConfiguration {
    return {
      pages: [
        {
          header: { description: strings.PropertyPaneDescription },
          groups: [
            {
              groupName: strings.ScopeGroupName,
              groupFields: [
                PropertyPaneTextField('siteUrls', {
                  label: strings.SiteUrlsFieldLabel,
                  description: strings.SiteUrlsFieldDescription,
                  multiline: true,
                  rows: 4,
                  resizable: true,
                  onGetErrorMessage: this._validateSiteUrls,
                  deferredValidationTime: 500
                }),
                PropertyPaneToggle('includeSubwebs', {
                  label: strings.IncludeSubwebsLabel,
                  onText: strings.ToggleOn,
                  offText: strings.ToggleOff
                }),
                PropertyPaneToggle('tenantWide', {
                  label: strings.TenantWideLabel,
                  onText: strings.TenantWideOnText,
                  offText: strings.TenantWideOffText
                })
              ]
            },
            {
              groupName: strings.PerformanceGroupName,
              groupFields: [
                PropertyPaneSlider('concurrency', {
                  label: strings.ConcurrencyLabel,
                  min: SETTINGS_DEFAULTS.minConcurrency,
                  max: SETTINGS_DEFAULTS.maxConcurrency,
                  step: 1,
                  showValue: true
                }),
                PropertyPaneSlider('maxRetries', {
                  label: strings.MaxRetriesLabel,
                  min: SETTINGS_DEFAULTS.minRetries,
                  max: SETTINGS_DEFAULTS.maxRetriesLimit,
                  step: 1,
                  showValue: true
                })
              ]
            },
            {
              groupName: strings.CostingGroupName,
              groupFields: [
                PropertyPaneDropdown('rateCardId', {
                  label: strings.RateCardLabel,
                  options: RATE_CARD_OPTIONS.map((id) => ({ key: id, text: label('RateCard', id) }))
                })
              ]
            },
            {
              groupName: strings.ModulesGroupName,
              groupFields: [
                PropertyPaneToggle('classicModule', {
                  label: strings.ClassicModuleLabel,
                  onText: strings.ToggleOn,
                  offText: strings.ToggleOff
                }),
                PropertyPaneToggle('htmlModule', {
                  label: strings.HtmlModuleLabel,
                  onText: strings.ToggleOn,
                  offText: strings.ToggleOff
                })
              ]
            },
            {
              groupName: strings.DataSourceGroupName,
              groupFields: [
                PropertyPaneDropdown('dataSource', {
                  label: strings.DataSourceLabel,
                  options: [
                    { key: 'demo', text: strings.DataSourceDemo },
                    { key: 'live', text: strings.DataSourceLive }
                  ]
                })
              ]
            }
          ]
        }
      ]
    };
  }
}
