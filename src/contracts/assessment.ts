import type { IConversionPlan } from './conversionPlan';
import type {
  IClassicPageFinding,
  IHtmlPageFinding,
  IPublishingSiteFinding,
  IScriptCustomisationFinding,
  IWorkItem
} from './findings';
import type { IRateCard } from './rateCard';
import type { IScanRun } from './scanRun';

export interface ICostSummary {
  currency: string;
  rateCardId: string;
  provisional: boolean;
  totalHours: number;
  /** Work-item amounts plus contingency. Excludes assessmentFee, which is reported separately. */
  totalAmount: number;
  contingencyAmount: number;
  assessmentFee: number;
  bySite: { siteUrl: string; hours: number; amount: number; itemCount: number }[];
  byDisposition: { disposition: string; hours: number; amount: number; itemCount: number }[];
}

/** Canonical JSON output of an assessment (A9). CSV and HTML reports derive from this. */
export interface IAssessmentResult {
  schema: 'classic-to-html-pages/assessment';
  contractsVersion: string;
  generatedAt: string;
  /** Always present: reports open with this (A5) and carry the personal-data label (A10). */
  run: IScanRun;
  classicPages: IClassicPageFinding[];
  publishingSites: IPublishingSiteFinding[];
  scriptCustomisations: IScriptCustomisationFinding[];
  htmlPages: IHtmlPageFinding[];
  workItems: IWorkItem[];
  conversionPlans: IConversionPlan[];
  rateCard?: IRateCard;
  costSummary?: ICostSummary;
}
