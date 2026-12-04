/**
 * Hostile variant generator: replaces every string in an assessment result with hostile payloads,
 * rotating so that across variants every field receives every payload.
 */
import type { IAssessmentResult } from '../../src/contracts';

export const HOSTILE_PAYLOADS: string[] = [
  '<script>alert(1)</script>',
  '"><img src=x onerror=alert(1)>',
  // Hostile test data only; never executed.
  // eslint-disable-next-line no-script-url
  'javascript:alert(1)',
  '</style><script>alert(2)</script>',
  '\'"`',
  '=HYPERLINK("http://x")',
  "+cmd|' /C calc'!A0",
  '@SUM(1)',
  '-2+3',
  '\tTAB=1',
  '\rCR=1',
  'abc\u202etxt.exe',
  'nul\u0000byte',
  '<svg onload=alert(3)>',
  '<a href="javascript:alert(4)">x</a>',
  '<iframe src="https://evil.example"></iframe>',
  '{runId}{name}',
  '<!--',
  ']]><base href="https://evil.example/">'
];

/** Deep copy with every string value replaced. offset rotates the payload assignment. */
export function makeHostile(result: IAssessmentResult, offset: number): IAssessmentResult {
  let i = offset;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return HOSTILE_PAYLOADS[i++ % HOSTILE_PAYLOADS.length];
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      Object.keys(v as object).forEach((k) => (out[k] = walk((v as Record<string, unknown>)[k])));
      return out;
    }
    return v;
  };
  return walk(result) as IAssessmentResult;
}

/** Variant that keeps enum-like fields (so every report branch renders) and replaces all free text. */
const ENUM_KEYS = [
  'schema',
  'kind',
  'status',
  'pageType',
  'disposition',
  'risk',
  'complexity',
  'subject',
  'carrier',
  'originClass',
  'mode',
  'discoveredBy',
  'state',
  'source',
  'severity',
  'allowHtmlFiles',
  'htmlPagesFeature',
  'sharePointDataScope',
  'fidelity',
  'layout',
  'currency'
];

export function makeHostileFreeText(result: IAssessmentResult, offset: number): IAssessmentResult {
  let i = offset;
  const walk = (v: unknown, key: string): unknown => {
    if (typeof v === 'string')
      return ENUM_KEYS.indexOf(key) >= 0 ? v : HOSTILE_PAYLOADS[i++ % HOSTILE_PAYLOADS.length];
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      Object.keys(v as object).forEach((k) => (out[k] = walk((v as Record<string, unknown>)[k], k)));
      return out;
    }
    return v;
  };
  return walk(result, '') as IAssessmentResult;
}
