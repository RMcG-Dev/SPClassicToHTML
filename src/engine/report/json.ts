import type { IAssessmentResult, WriteJsonReport } from '../../contracts';

/**
 * Canonical JSON (A9): keys in the order the result was built, 2-space indent.
 * JSON.stringify escapes every control character, so the output parses back to the same value.
 */
export const writeJsonReport: WriteJsonReport = (result: IAssessmentResult): string =>
  JSON.stringify(result, undefined, 2);
