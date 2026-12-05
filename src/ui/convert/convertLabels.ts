/** Localised labels for Convert enum values. Unknown values fall back to the raw value (as text). */
import * as strings from 'ClassicToHtmlPagesWebPartStrings';

export type ConvertLabelPrefix =
  | 'CvWaveStatus'
  | 'CvAction'
  | 'CvPageStatus'
  | 'CvRecStatus'
  | 'CvCheckOutcome'
  | 'CvRollbackAction'
  | 'CvRollbackOutcome'
  | 'CvRefusal';

export function cvLabel(prefix: ConvertLabelPrefix, value: string | undefined): string {
  if (value === undefined) return '';
  const table = strings as unknown as Record<string, string | undefined>;
  const s = table[prefix + '_' + value];
  return typeof s === 'string' ? s : value;
}
