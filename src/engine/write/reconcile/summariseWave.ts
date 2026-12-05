/**
 * Wave summary (WS-I): counts of page outcomes and reconciliation results, and a plain-language
 * message. W7: a wave that created nothing (for example a repeated completed wave) says so.
 */
import type { IConversionWave, IWaveSummary, SummariseWave } from '../../../contracts';

export const summariseWave: SummariseWave = (wave: IConversionWave): IWaveSummary => {
  const results = (wave && wave.results) || [];
  const s: IWaveSummary = {
    created: 0,
    skipped: 0,
    refused: 0,
    failed: 0,
    cancelled: 0,
    reconciliation: { pass: 0, passWithNotes: 0, fail: 0, notRun: 0 },
    createdNothing: false,
    message: { ruleId: 'WAVE-SUMMARY', text: '' }
  };
  let notStarted = 0;
  let alreadyConverted = 0;
  results.forEach((r) => {
    switch (r.status) {
      case 'created':
        s.created++;
        if (!r.reconciliation) s.reconciliation.notRun++;
        else if (r.reconciliation.status === 'pass') s.reconciliation.pass++;
        else if (r.reconciliation.status === 'pass-with-notes') s.reconciliation.passWithNotes++;
        else s.reconciliation.fail++;
        break;
      case 'skipped-already-converted':
        alreadyConverted++;
        s.skipped++;
        break;
      case 'skipped-exists':
        s.skipped++;
        break;
      case 'refused':
        s.refused++;
        break;
      case 'failed':
        s.failed++;
        break;
      case 'cancelled':
        s.cancelled++;
        break;
      default:
        notStarted++;
    }
  });
  s.createdNothing = s.created === 0;
  const total = results.length;
  const counts =
    s.created + ' created, ' + s.skipped + ' skipped, ' + s.refused + ' refused, ' + s.failed + ' failed, ' + s.cancelled + ' cancelled' +
    (notStarted ? ', ' + notStarted + ' not started' : '') + '.';
  if (s.createdNothing) {
    s.message = {
      ruleId: 'WAVE-CREATED-NOTHING',
      text:
        total > 0 && alreadyConverted === total
          ? 'This wave created nothing: all ' + total + ' page(s) were already converted by an earlier run.'
          : 'This wave created nothing. ' + total + ' page(s): ' + counts
    };
  } else {
    const r = s.reconciliation;
    s.message = {
      ruleId: 'WAVE-SUMMARY',
      text:
        total + ' page(s): ' + counts + ' Reconciliation: ' + r.pass + ' passed, ' + r.passWithNotes + ' passed with notes, ' +
        r.fail + ' failed, ' + r.notRun + ' not checked.'
    };
  }
  return s;
};
