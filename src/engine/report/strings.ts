/**
 * Report strings (English). Kept in one table so the reports can be localised later.
 * Templates are plain text: {name} placeholders are filled with escaped values.
 */
export const REPORT_STRINGS = {
  lang: 'en',
  defaultTitle: 'Classic pages and HTML pages assessment',
  generatedAt: 'Generated {generatedAt}. Run {runId}, contracts version {contractsVersion}.',
  skipLink: 'Skip to the coverage statement',

  coverageHeading: 'Coverage statement',
  coverageCounts:
    'Sites in scope: {inScope}. Scanned: {scanned}. Partial: {partial}. Skipped: {skipped}. Access denied: {denied}. Error: {error}. Cancelled: {cancelled}. Not reached: {notReached}.',
  coverageRunStatus:
    'Run status: {status}. Started {startedAt}; finished {finishedAt}. Pages inspected: {pages}.',
  coverageRunAs: 'The scan ran as {runAs}, with that account\u2019s permissions.',
  coverageScopeSites: 'Scope: the configured sites only.',
  coverageScopeTenant:
    'Scope: tenant-wide discovery. Discovery uses SharePoint Search, which only returns sites the scanning account can read and depends on the search index.',
  coverageIncomplete:
    'This scan is incomplete. The findings, counts and costs in this report cover only the content that was read; they are not a complete picture of the sites in scope.',
  coverageNoSitesScanned:
    'The scan completed but no sites were scanned. Check the scope and your access; this result says nothing about the tenant\u2019s content.',
  coverageAllScanned:
    'Every site in scope has a scanned status. This does not guarantee that every page was found; please read the limitations below.',
  coverageSitesCaption: 'Coverage by site',
  coverageLimitationsHeading: 'Limitations of this run',
  coverageNoLimitations: 'The run recorded no specific limitations.',
  coveragePermissionsNote:
    'The scan reads SharePoint with the permissions of the signed-in account. Content that account cannot read is not included.',

  personalDataHeading: 'Personal data',
  personalDataLabel:
    'Contains author and editor names (personal data). Keep this report within your Microsoft 365 tenant.',

  summaryHeading: 'Fixed-price assessment summary',
  summaryCaption: 'Assessment fee and estimated conversion effort',
  summaryNoCost: 'No cost estimate was produced for this run.',
  summaryProvisional:
    'Provisional: the rate card \u201c{name}\u201d still holds CALIBRATE placeholder values. These figures are indicative only and are not a quote.',
  summaryIncompleteCost:
    'Because the scan is incomplete, the conversion estimate covers only the content that was read.',
  summaryAssessmentFee: 'Assessment fee (fixed price, {sites} sites in scope)',
  summaryWorkItems: 'Work items',
  summaryHours: 'Estimated conversion hours',
  summarySubtotal: 'Conversion subtotal',
  summaryContingency: 'Contingency ({percent}%)',
  summaryContingencyNoPercent: 'Contingency',
  summaryConversionTotal: 'Conversion total including contingency',
  summaryRateCard: 'Rate card: {name} ({id}), {currency} {rate} per hour.',
  byDispositionCaption: 'Estimate by disposition',

  perSiteHeading: 'Per-site conversion quote',
  perSiteCaption: 'Estimated conversion effort by site',
  perSiteNone: 'No site has priced work items.',

  workListHeading: 'Itemised work list',
  workListCaption: 'Work items with disposition, reasons and estimate',
  workListNone: 'No work items were produced.',

  classicHeading: 'Classic findings and script customisations',
  classicPagesCaption: 'Classic pages',
  classicPagesNone: 'No classic pages were found in the content that was read.',
  scriptsCaption: 'Script customisations',
  scriptsNone: 'No script customisations were found in the content that was read.',
  publishingCaption: 'Publishing sites',
  publishingNone: 'No publishing sites were found in the content that was read.',

  htmlHeading: 'HTML page inventory',
  htmlPagesCaption: 'HTML pages with dependencies and risk',
  htmlPagesNone: 'No HTML pages were found in the content that was read.',
  htmlDepsCaption: 'HTML page dependencies',
  htmlDepsNone: 'No external dependencies were recorded for HTML pages.',

  retirementHeading: 'Retirement context',
  retirementPhase1:
    'From {date}, creating new classic publishing sites and activating the publishing feature is disabled in all tenants.',
  retirementPhase2:
    'From {date}, classic user-created pages (wiki, web part, blog, publishing and custom ASPX pages) become read-only, and adding or updating custom scripts is disabled.',
  retirementNotDeleted:
    'Existing content is not deleted. Classic pages stay viewable as read-only pages; the change affects editing and script, not the content itself.',
  retirementSource: 'Source: Microsoft Learn, classic user-created page deprecation (see FINDINGS F-01).',

  footer: 'Read-only assessment. Nothing in SharePoint was changed to produce this report.',
  yes: 'Yes',
  no: 'No',
  none: 'None',
  notAvailable: 'Not available',

  col: {
    site: 'Site',
    siteTitle: 'Title',
    status: 'Status',
    discoveredBy: 'Discovered by',
    pages: 'Pages inspected',
    findings: 'Findings',
    reasons: 'Reasons',
    item: 'Item',
    value: 'Value',
    disposition: 'Disposition',
    items: 'Items',
    hours: 'Hours',
    amount: 'Amount',
    title: 'Title',
    subject: 'Subject',
    complexity: 'Complexity',
    page: 'Page',
    pageType: 'Page type',
    layout: 'Layout',
    webParts: 'Web parts',
    scripts: 'Scripts',
    author: 'Author',
    editor: 'Editor',
    modified: 'Modified',
    carrier: 'Carrier',
    webPart: 'Web part',
    profile: 'Profile',
    length: 'Length (characters)',
    libraries: 'Libraries',
    hosts: 'External hosts',
    signals: 'Signals',
    template: 'Template',
    retirementList: 'In retirement list',
    publishingPages: 'Publishing pages',
    layoutsInUse: 'Layouts in use',
    fileName: 'File name',
    risk: 'Risk',
    dependencies: 'Dependencies',
    sandboxIncompatible: 'Blocked in sandbox',
    allowList: 'Needs allow list',
    kind: 'Kind',
    reference: 'Reference',
    origin: 'Origin',
    reason: 'Reason'
  },

  status: {
    scanned: 'Scanned',
    partial: 'Partial',
    skipped: 'Skipped',
    'access-denied': 'Access denied',
    error: 'Error',
    cancelled: 'Cancelled',
    pending: 'Pending',
    running: 'Running',
    paused: 'Paused',
    completed: 'Completed',
    failed: 'Failed'
  } as Record<string, string>,

  disposition: {
    AutoConvert: 'Automatic conversion',
    AssistedConvert: 'Assisted conversion',
    RebuildSPFx: 'Rebuild as SPFx web part',
    HtmlPageCandidate: 'HTML page candidate',
    Retire: 'Retire',
    ManualReview: 'Manual review'
  } as Record<string, string>,

  risk: { low: 'Low', medium: 'Medium', high: 'High' } as Record<string, string>
};

export type ReportStrings = typeof REPORT_STRINGS;
