/** Localised labels for contract enum values (page types, dispositions, risk, statuses). */
import * as strings from 'ClassicToHtmlPagesWebPartStrings';

export type LabelPrefix =
  | 'Status'
  | 'Risk'
  | 'PageType'
  | 'Profile'
  | 'Disposition'
  | 'Complexity'
  | 'Issue'
  | 'RateCard';

/** Look up `${prefix}_${value}` in the string table; fall back to the raw value (as text). */
export function label(prefix: LabelPrefix, value: string): string {
  const table = strings as unknown as Record<string, string | undefined>;
  const s = table[prefix + '_' + value];
  return typeof s === 'string' ? s : value;
}

export const DISPOSITION_ORDER: ReadonlyArray<string> = [
  'AutoConvert',
  'AssistedConvert',
  'HtmlPageCandidate',
  'RebuildSPFx',
  'Retire',
  'ManualReview'
];
export const RISK_ORDER: ReadonlyArray<string> = ['high', 'medium', 'low'];
export const PAGE_TYPE_ORDER: ReadonlyArray<string> = [
  'WikiPage',
  'WebPartPage',
  'PublishingPage',
  'BlogPage',
  'AspxPage',
  'DelveBlogPage'
];
export const PROFILE_ORDER: ReadonlyArray<string> = [
  'static-presentational',
  'sharepoint-data',
  'third-party-library',
  'external-service',
  'unknown'
];
