/**
 * Plain-language strings for reconciliation, the wave summary, the redirect map and the
 * reconciliation report. {placeholders} are filled with escaped values by the report.
 */

/** Text that opens the visible "converted from" note (WS-H puts it in the first Text control). */
export const CONVERTED_FROM_PREFIX = 'This page was converted from';

/** Heading of the final "Conversion notes" section (WS-H). */
export const CONVERSION_NOTES_HEADING = 'Conversion notes';

export const NO_AUTOMATIC_REDIRECTS = 'No automatic redirects are created; update these links or add redirects yourself.';

export const METADATA_NOT_PRESERVED =
  'The original author and created date are not preserved in Round 2 (decision D-033); the "converted from" note on the page records the original address.';

export const RECONCILE_LABELS: Record<string, string> = {
  'REC-EXISTS': 'New page exists',
  'REC-WEBPARTS': 'Web parts',
  'REC-UNMAPPED': 'Items needing a person',
  'REC-LINKS': 'Links',
  'REC-IMAGES': 'Images',
  'REC-TEXT': 'Text length',
  'REC-HEADINGS': 'Headings',
  'REC-METADATA': 'Title and metadata',
  'REC-NOTE': '"Converted from" note'
};

export const REPORT_TEXT = {
  title: 'Conversion wave reconciliation report',
  keepInTenant:
    'Keep in-tenant: this report lists page addresses from your SharePoint tenant. Share it only inside your organisation.',
  coverageHeading: 'What this report covers',
  waveNotFound: 'The wave {waveId} was not found in conversion run {runId}. Nothing is reported.',
  coverage:
    'Wave {index} of conversion run {runId} had {total} pages: {created} created, {skipped} skipped, {refused} refused, {failed} failed, {cancelled} cancelled and {notStarted} not started.',
  reconciliationCoverage:
    'Reconciliation of created pages: {pass} passed, {passWithNotes} passed with notes, {fail} failed and {notRun} not checked.',
  limits:
    'Reconciliation compares the new page with the plan and the original page finding. It checks at most 50 links per page, does not check links outside the allow-list or outside this tenant, and does not compare the visual layout.',
  draftNote: 'New pages are side-by-side copies; the original pages were not changed.',
  summaryHeading: 'Summary',
  pagesHeading: 'Pages in this wave',
  pagesCaption: 'Each page in the wave, its conversion status and its reconciliation status',
  checksHeading: 'Reconciliation checks',
  checksCaption: 'Checks for {page}',
  noChecks: 'No reconciliation was run for this page.',
  redirectsHeading: 'Redirect map for this wave',
  redirectsCaption: 'Old page address and the new page address',
  noRedirects: 'This wave has no redirect entries.',
  colPage: 'Original page',
  colTarget: 'New page',
  colStatus: 'Conversion status',
  colReconciliation: 'Reconciliation',
  colNotes: 'Notes',
  colCheck: 'Check',
  colOutcome: 'Outcome',
  colExpected: 'Expected',
  colFound: 'Found',
  colReason: 'Reason',
  colOld: 'Old address',
  colNew: 'New address',
  colCreated: 'Created',
  metric: 'Measure',
  value: 'Count',
  generated: 'Generated from run {runId}, wave {waveId}.'
};

export const STATUS_LABELS: Record<string, string> = {
  created: 'Created',
  'skipped-exists': 'Skipped: a page with the new name already exists',
  'skipped-already-converted': 'Skipped: already converted',
  refused: 'Refused',
  failed: 'Failed',
  cancelled: 'Cancelled',
  'not-started': 'Not started',
  pass: 'Pass',
  'pass-with-notes': 'Pass with notes',
  fail: 'Fail',
  note: 'Note'
};
