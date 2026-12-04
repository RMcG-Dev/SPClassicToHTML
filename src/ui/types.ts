/** Shared UI types. The UI consumes only the contracts (IAssessmentService and report writer types). */
import type { WriteCsvReports, WriteHtmlReport, WriteJsonReport } from '../contracts';

/** Report writers injected into the dashboard (Phase 2 supplies the WS-D writers). */
export interface IReportWriters {
  json: WriteJsonReport;
  csv: WriteCsvReports;
  html: WriteHtmlReport;
}
