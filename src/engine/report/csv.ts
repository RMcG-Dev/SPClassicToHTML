/**
 * CSV reports (RFC 4180, CRLF, UTF-8 with BOM). Every cell goes through escapeCsvCell, which
 * also protects against formula injection.
 */
import type { IAssessmentResult, IPersonRef, IReason, WriteCsvReports } from '../../contracts';
import { toCsv } from './escape';
import { noSitesScanned } from './coverage';
import { REPORT_STRINGS } from './strings';

export const CSV_FILE_NAMES = [
  'worklist.csv',
  'classic-pages.csv',
  'scripts.csv',
  'html-pages.csv',
  'html-dependencies.csv',
  'publishing-sites.csv',
  'coverage.csv'
] as const;

const LIST_SEPARATOR = ' | ';

function reasonsText(reasons: IReason[] | undefined): string {
  return (reasons || []).map((r) => r.text).join(LIST_SEPARATOR);
}

function reasonIds(reasons: IReason[] | undefined): string {
  return (reasons || []).map((r) => r.ruleId).join(LIST_SEPARATOR);
}

function person(p: IPersonRef | undefined): string {
  if (!p) return '';
  return p.displayName || p.login || '';
}

function list(values: Array<string | undefined> | undefined): string {
  return (values || []).filter((v) => v !== undefined && v !== '').join(LIST_SEPARATOR);
}

function worklist(r: IAssessmentResult): string {
  const header = [
    'id',
    'site_url',
    'page_url',
    'subject',
    'title',
    'disposition',
    'complexity',
    'reason_rule_ids',
    'reasons',
    'data_source_note',
    'finding_ids',
    'hours',
    'amount',
    'currency',
    'provisional',
    'breakdown'
  ];
  const rows = (r.workItems || []).map((w) => {
    const e = w.estimate;
    return [
      w.id,
      w.siteUrl,
      w.pageUrl,
      w.subject,
      w.title,
      w.disposition,
      w.complexity,
      reasonIds(w.reasons),
      reasonsText(w.reasons),
      w.dataSourceNote,
      list(w.findingIds),
      e ? e.hours : undefined,
      e ? e.amount.toFixed(2) : undefined,
      e ? e.currency : undefined,
      e ? e.provisional : undefined,
      e ? e.breakdown.map((b) => b.label + ': ' + b.hours).join(LIST_SEPARATOR) : undefined
    ];
  });
  return toCsv(header, rows);
}

function classicPages(r: IAssessmentResult): string {
  const header = [
    'id',
    'site_url',
    'web_url',
    'page_url',
    'page_type',
    'title',
    'layout_hint',
    'page_layout',
    'web_part_count',
    'web_part_types',
    'script_count',
    'text_length',
    'image_count',
    'link_count',
    'size_bytes',
    'author',
    'editor',
    'created',
    'modified',
    'notes'
  ];
  const rows = (r.classicPages || []).map((p) => [
    p.id,
    p.location.siteUrl,
    p.location.webUrl,
    p.location.pageUrl,
    p.pageType,
    p.title,
    p.layoutHint,
    p.pageLayout ? p.pageLayout.name || p.pageLayout.url : undefined,
    (p.webParts || []).length,
    list((p.webParts || []).map((w) => w.typeName)),
    (p.scriptFindingIds || []).length,
    p.textLength,
    p.imageCount,
    p.linkCount,
    p.sizeBytes,
    person(p.author),
    person(p.editor),
    p.created,
    p.modified,
    reasonsText(p.notes)
  ]);
  return toCsv(header, rows);
}

function scripts(r: IAssessmentResult): string {
  const header = [
    'id',
    'site_url',
    'page_url',
    'carrier',
    'page_finding_id',
    'web_part_id',
    'web_part_title',
    'linked_url',
    'script_length',
    'script_hash',
    'profile_kind',
    'sharepoint_data_scope',
    'uses_lists_or_excel_only',
    'third_party_libraries',
    'external_hosts',
    'dependency_count',
    'signals',
    'notes'
  ];
  const rows = (r.scriptCustomisations || []).map((s) => [
    s.id,
    s.location.siteUrl,
    s.location.pageUrl,
    s.carrier,
    s.pageFindingId,
    s.webPartId,
    s.webPartTitle,
    s.linkedUrl,
    s.scriptLength,
    s.scriptHash,
    s.profile.kind,
    s.profile.sharePointDataScope,
    s.profile.usesListsOrExcelOnly,
    list(s.profile.thirdPartyLibraries),
    list(s.profile.externalHosts),
    (s.dependencies || []).length,
    reasonsText(s.profile.signals),
    reasonsText(s.notes)
  ]);
  return toCsv(header, rows);
}

function htmlPages(r: IAssessmentResult): string {
  const header = [
    'id',
    'site_url',
    'web_url',
    'page_url',
    'file_name',
    'title',
    'size_bytes',
    'over_size_cap',
    'allow_html_files',
    'content_analysed',
    'risk',
    'risk_rule_ids',
    'risk_reasons',
    'dependency_count',
    'sandbox_incompatible_count',
    'allow_list_required_count',
    'pattern_count',
    'patterns',
    'author',
    'editor',
    'created',
    'modified',
    'notes'
  ];
  const rows = (r.htmlPages || []).map((h) => {
    const deps = h.dependencies || [];
    return [
      h.id,
      h.location.siteUrl,
      h.location.webUrl,
      h.location.pageUrl,
      h.fileName,
      h.title,
      h.sizeBytes,
      h.overSizeCap,
      h.allowHtmlFiles,
      h.contentAnalysed,
      h.risk,
      reasonIds(h.riskReasons),
      reasonsText(h.riskReasons),
      deps.length,
      deps.filter((d) => d.sandboxIncompatible).length,
      deps.filter((d) => d.needsAllowList).length,
      (h.patterns || []).length,
      list((h.patterns || []).map((p) => p.kind + ' x' + p.count)),
      person(h.author),
      person(h.editor),
      h.created,
      h.modified,
      reasonsText(h.notes)
    ];
  });
  return toCsv(header, rows);
}

function htmlDependencies(r: IAssessmentResult): string {
  const header = [
    'page_id',
    'page_url',
    'kind',
    'reference',
    'resolved_url',
    'host',
    'origin_class',
    'sandbox_incompatible',
    'needs_allow_list',
    'library',
    'reason_rule_id',
    'reason'
  ];
  const rows: unknown[][] = [];
  (r.htmlPages || []).forEach((h) => {
    (h.dependencies || []).forEach((d) => {
      rows.push([
        h.id,
        h.location.pageUrl,
        d.kind,
        d.reference,
        d.resolvedUrl,
        d.host,
        d.originClass,
        d.sandboxIncompatible,
        d.needsAllowList,
        d.library,
        d.reason ? d.reason.ruleId : undefined,
        d.reason ? d.reason.text : undefined
      ]);
    });
  });
  return toCsv(header, rows);
}

function publishingSites(r: IAssessmentResult): string {
  const header = [
    'id',
    'site_url',
    'web_url',
    'web_template',
    'template_in_retirement_list',
    'publishing_site_feature_active',
    'publishing_web_feature_active',
    'publishing_page_count',
    'page_layouts_in_use',
    'custom_master_page',
    'notes'
  ];
  const rows = (r.publishingSites || []).map((p) => [
    p.id,
    p.location.siteUrl,
    p.location.webUrl,
    p.webTemplate,
    p.templateInRetirementList,
    p.publishingSiteFeatureActive,
    p.publishingWebFeatureActive,
    p.publishingPageCount,
    list(p.pageLayoutsInUse),
    p.customMasterPage,
    reasonsText(p.notes)
  ]);
  return toCsv(header, rows);
}

function coverage(r: IAssessmentResult): string {
  const header = [
    'site_url',
    'title',
    'status',
    'discovered_by',
    'web_template',
    'webs',
    'pages_inspected',
    'findings_count',
    'throttled_requests',
    'custom_script_state',
    'custom_script_source',
    'started_at',
    'finished_at',
    'reasons'
  ];
  const rows = ((r.run && r.run.sites) || []).map((s) => [
    s.siteUrl,
    s.title,
    s.status,
    s.discoveredBy,
    s.webTemplate,
    (s.webs || []).length,
    s.pagesInspected,
    s.findingsCount,
    s.throttledRequests,
    s.customScript ? s.customScript.state : undefined,
    s.customScript ? s.customScript.source : undefined,
    s.startedAt,
    s.finishedAt,
    reasonsText(s.reasons)
  ]);
  if (noSitesScanned(r.run)) {
    // F2: say so in the file itself, so an empty table never reads as "nothing to do".
    rows.push([
      '',
      'Coverage statement',
      'no-sites-scanned',
      '',
      '',
      '',
      0,
      0,
      '',
      '',
      '',
      r.run.startedAt,
      r.run.finishedAt,
      REPORT_STRINGS.coverageNoSitesScanned
    ]);
  }
  return toCsv(header, rows);
}

/** Returns file name -> CSV text for every CSV report. */
export const writeCsvReports: WriteCsvReports = (result: IAssessmentResult): Record<string, string> => ({
  'worklist.csv': worklist(result),
  'classic-pages.csv': classicPages(result),
  'scripts.csv': scripts(result),
  'html-pages.csv': htmlPages(result),
  'html-dependencies.csv': htmlDependencies(result),
  'publishing-sites.csv': publishingSites(result),
  'coverage.csv': coverage(result)
});
