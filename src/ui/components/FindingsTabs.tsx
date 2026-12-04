import * as React from 'react';
import {
  DefaultButton,
  DetailsList,
  DetailsListLayoutMode,
  Dropdown,
  type IColumn,
  type IDropdownOption,
  Panel,
  PanelType,
  Selection,
  SelectionMode
} from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type {
  IAssessmentResult,
  IClassicPageFinding,
  IHtmlPageFinding,
  IScriptCustomisationFinding,
  IWorkItem
} from '../../contracts';
import { format, formatDate, formatMoney, formatNumber } from '../format';
import { DISPOSITION_ORDER, label } from '../labels';
import { ReasonList, RiskLabel, UrlText } from './StatusLabels';
import styles from './Dashboard.module.scss';

function col<T>(
  key: string,
  name: string,
  render: (item: T) => React.ReactNode,
  minWidth: number = 100,
  maxWidth?: number
): IColumn {
  return {
    key,
    name,
    minWidth,
    maxWidth,
    isResizable: true,
    isMultiline: true,
    onRender: (item: T) => render(item)
  };
}

interface IResultsListProps<T> {
  items: T[];
  columns: IColumn[];
  ariaLabel: string;
  selection?: Selection;
  onItemInvoked?: (item: T) => void;
}

/** DetailsList with consistent accessibility settings and horizontal scrolling on narrow widths. */
function ResultsList<T>(props: IResultsListProps<T>): React.ReactElement {
  if (props.items.length === 0) return <p>{strings.NoItems}</p>;
  return (
    <div className={styles.tableWrap}>
      <DetailsList
        items={props.items}
        columns={props.columns}
        layoutMode={DetailsListLayoutMode.justified}
        selectionMode={props.selection ? SelectionMode.single : SelectionMode.none}
        selection={props.selection}
        selectionPreservedOnEmptyClick={true}
        ariaLabelForGrid={props.ariaLabel}
        ariaLabelForSelectionColumn={strings.SelectRow}
        checkButtonAriaLabel={strings.SelectRow}
        onItemInvoked={props.onItemInvoked}
        // Render every row: keeps keyboard and screen reader navigation predictable.
        // Phase 2 can switch virtualisation back on for very large result sets.
        onShouldVirtualize={() => false}
        compact={false}
      />
    </div>
  );
}

export const ClassicFindingsTab: React.FC<{ result: IAssessmentResult }> = ({ result }) => {
  const columns: IColumn[] = [
    col<IClassicPageFinding>(
      'title',
      strings.ColTitle,
      (p) => p.title || p.location.serverRelativeUrl || '',
      140
    ),
    col<IClassicPageFinding>('type', strings.ColPageType, (p) => label('PageType', p.pageType), 110, 160),
    col<IClassicPageFinding>('url', strings.ColPageUrl, (p) => <UrlText url={p.location.pageUrl} />, 180),
    col<IClassicPageFinding>('wp', strings.ColWebParts, (p) => formatNumber(p.webParts.length), 70, 90),
    col<IClassicPageFinding>(
      'scripts',
      strings.ColScripts,
      (p) => formatNumber(p.scriptFindingIds.length),
      60,
      80
    ),
    col<IClassicPageFinding>('modified', strings.ColModified, (p) => formatDate(p.modified), 90, 110)
  ];
  return (
    <section className={styles.section}>
      <h3>{strings.TabClassic}</h3>
      <ResultsList items={result.classicPages} columns={columns} ariaLabel={strings.ClassicListLabel} />
    </section>
  );
};

export const ScriptsTab: React.FC<{ result: IAssessmentResult }> = ({ result }) => {
  const columns: IColumn[] = [
    col<IScriptCustomisationFinding>(
      'where',
      strings.ColPageUrl,
      (s) => <UrlText url={s.location.pageUrl || s.location.webUrl} />,
      180
    ),
    col<IScriptCustomisationFinding>('carrier', strings.ColCarrier, (s) => s.carrier, 120, 170),
    col<IScriptCustomisationFinding>(
      'profile',
      strings.ColProfile,
      (s) => label('Profile', s.profile.kind),
      110,
      160
    ),
    col<IScriptCustomisationFinding>(
      'reasons',
      strings.ColReasons,
      (s) => <ReasonList reasons={s.profile.signals.concat(s.notes)} />,
      200
    ),
    col<IScriptCustomisationFinding>(
      'hosts',
      strings.ColExternalHosts,
      (s) => s.profile.externalHosts.join(', '),
      120
    )
  ];
  return (
    <section className={styles.section}>
      <h3>{strings.TabScripts}</h3>
      <ResultsList
        items={result.scriptCustomisations}
        columns={columns}
        ariaLabel={strings.ScriptsListLabel}
      />
    </section>
  );
};

export const HtmlPageDetails: React.FC<{ page: IHtmlPageFinding }> = ({ page }) => (
  <div data-testid="html-details">
    <p>
      <strong>{page.title || page.fileName}</strong>
    </p>
    <p>
      <UrlText url={page.location.pageUrl} />
    </p>
    <p>
      {strings.ColRisk}: <RiskLabel risk={page.risk} />
    </p>
    {!page.contentAnalysed && <p>{strings.HtmlPanelNotAnalysed}</p>}
    <h4>{strings.HtmlPanelRiskReasons}</h4>
    <ReasonList reasons={page.riskReasons} />
    <h4>{strings.HtmlPanelDependencies}</h4>
    {page.dependencies.length === 0 ? (
      <p>{strings.HtmlPanelNoDependencies}</p>
    ) : (
      <ul>
        {page.dependencies.map((d, i) => (
          <li key={i}>
            <UrlText url={format(strings.DependencyLine, d.reference, d.kind, d.originClass)} />
            <div>{d.reason.text}</div>
          </li>
        ))}
      </ul>
    )}
    {page.patterns.length > 0 && (
      <>
        <h4>{strings.HtmlPanelPatterns}</h4>
        <ul>
          {page.patterns.map((p, i) => (
            <li key={i}>
              {p.kind} ({p.count}): {p.reason.text}
            </li>
          ))}
        </ul>
      </>
    )}
  </div>
);

export const HtmlPagesTab: React.FC<{ result: IAssessmentResult }> = ({ result }) => {
  const [selected, setSelected] = React.useState<IHtmlPageFinding | undefined>(undefined);
  const selection = React.useMemo(
    () =>
      new Selection({
        onSelectionChanged: () => {
          const items = selection.getSelection() as IHtmlPageFinding[];
          if (items.length > 0) setSelected(items[0]);
        }
      }),
    []
  );
  const close = (): void => {
    setSelected(undefined);
    selection.setAllSelected(false);
  };
  const columns: IColumn[] = [
    col<IHtmlPageFinding>('file', strings.ColFileName, (h) => h.fileName, 120, 180),
    col<IHtmlPageFinding>('title', strings.ColTitle, (h) => h.title || '', 140),
    col<IHtmlPageFinding>('risk', strings.ColRisk, (h) => <RiskLabel risk={h.risk} />, 80, 110),
    col<IHtmlPageFinding>(
      'deps',
      strings.ColDependencies,
      (h) => formatNumber(h.dependencies.length),
      90,
      110
    ),
    col<IHtmlPageFinding>('patterns', strings.ColPatterns, (h) => formatNumber(h.patterns.length), 90, 110),
    col<IHtmlPageFinding>(
      'details',
      strings.ColDetails,
      (h) => (
        <DefaultButton
          text={strings.ShowDetails}
          ariaLabel={format(strings.ShowDetailsFor, h.fileName)}
          onClick={() => setSelected(h)}
          data-action="html-details"
        />
      ),
      90,
      120
    )
  ];
  return (
    <section className={styles.section}>
      <h3>{strings.TabHtml}</h3>
      <ResultsList
        items={result.htmlPages}
        columns={columns}
        ariaLabel={strings.HtmlListLabel}
        selection={selection}
        onItemInvoked={(item: IHtmlPageFinding) => setSelected(item)}
      />
      <Panel
        isOpen={selected !== undefined}
        onDismiss={close}
        type={PanelType.medium}
        headerText={strings.HtmlPanelHeading}
        closeButtonAriaLabel={strings.HtmlPanelClose}
        isLightDismiss={true}
      >
        {selected && <HtmlPageDetails page={selected} />}
      </Panel>
    </section>
  );
};

export const WorkListTab: React.FC<{ result: IAssessmentResult }> = ({ result }) => {
  const [filter, setFilter] = React.useState<string>('all');
  const options: IDropdownOption[] = [{ key: 'all', text: strings.WorkListFilterAll }].concat(
    DISPOSITION_ORDER.map((d) => ({ key: d, text: label('Disposition', d) }))
  );
  const items =
    filter === 'all' ? result.workItems : result.workItems.filter((w) => w.disposition === filter);
  const columns: IColumn[] = [
    col<IWorkItem>('title', strings.ColTitle, (w) => w.title, 140),
    col<IWorkItem>(
      'disposition',
      strings.ColDisposition,
      (w) => label('Disposition', w.disposition),
      110,
      160
    ),
    col<IWorkItem>('reasons', strings.ColReasons, (w) => <ReasonList reasons={w.reasons} />, 200),
    col<IWorkItem>('complexity', strings.ColComplexity, (w) => label('Complexity', w.complexity), 80, 110),
    col<IWorkItem>(
      'estimate',
      strings.ColEstimate,
      (w) =>
        w.estimate
          ? format(strings.EstimateHours, formatNumber(w.estimate.hours, 2)) +
            ' / ' +
            formatMoney(w.estimate.amount, w.estimate.currency) +
            (w.estimate.provisional ? ' (' + strings.CalibrateBadge + ')' : '')
          : '',
      120,
      200
    ),
    col<IWorkItem>('site', strings.ColSite, (w) => <UrlText url={w.siteUrl} />, 160)
  ];
  return (
    <section className={styles.section}>
      <h3>{strings.TabWorkList}</h3>
      <div className={styles.wrap}>
        <Dropdown
          label={strings.WorkListFilterLabel}
          options={options}
          selectedKey={filter}
          onChange={(_e, o) => setFilter(o ? String(o.key) : 'all')}
          styles={{ root: { minWidth: 220 } }}
          data-testid="worklist-filter"
        />
      </div>
      <p aria-live="polite">{format(strings.WorkListCount, items.length, result.workItems.length)}</p>
      <ResultsList items={items} columns={columns} ariaLabel={strings.WorkListLabel} />
    </section>
  );
};
