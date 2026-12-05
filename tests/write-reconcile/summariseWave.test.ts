import type { IConversionWave, IPageConversionResult, PageConversionStatus, ReconciliationStatus } from '../../src/contracts';
import { summariseWave } from '../../src/engine/write/reconcile';

function result(status: PageConversionStatus, rec?: ReconciliationStatus): IPageConversionResult {
  const r: IPageConversionResult = { pageFindingId: 'p', sourceUrl: 'https://contoso.sharepoint.com/sites/a/SitePages/p.aspx', status, conversionNotes: [], unmapped: [] };
  if (rec) {
    r.reconciliation = {
      pageFindingId: 'p',
      sourceUrl: r.sourceUrl,
      targetUrl: r.sourceUrl,
      status: rec,
      checks: [],
      metadata: { titleCarried: true, authorPreserved: false, createdPreserved: false, notes: [] }
    };
  }
  return r;
}

function wave(results: IPageConversionResult[]): IConversionWave {
  return {
    waveId: 'w',
    runId: 'r',
    index: 1,
    siteUrl: 'https://contoso.sharepoint.com/sites/a',
    dispositions: [],
    pageFindingIds: [],
    maxPages: 10,
    status: 'completed',
    operations: [],
    results
  };
}

describe('summariseWave', () => {
  it('counts every status and reconciliation outcome', () => {
    const s = summariseWave(
      wave([
        result('created', 'pass'),
        result('created', 'pass-with-notes'),
        result('created', 'pass-with-notes'),
        result('created', 'fail'),
        result('created'),
        result('skipped-exists'),
        result('skipped-already-converted'),
        result('refused'),
        result('failed'),
        result('cancelled'),
        result('cancelled'),
        result('not-started')
      ])
    );
    expect(s).toEqual(
      expect.objectContaining({
        created: 5,
        skipped: 2,
        refused: 1,
        failed: 1,
        cancelled: 2,
        reconciliation: { pass: 1, passWithNotes: 2, fail: 1, notRun: 1 },
        createdNothing: false
      })
    );
    expect(s.message.ruleId).toBe('WAVE-SUMMARY');
    expect(s.message.text).toContain('12 page(s)');
    expect(s.message.text).toContain('1 not started');
  });

  it('flags a repeated completed wave that created nothing (W7)', () => {
    const s = summariseWave(wave([result('skipped-already-converted'), result('skipped-already-converted')]));
    expect(s.createdNothing).toBe(true);
    expect(s.skipped).toBe(2);
    expect(s.message.ruleId).toBe('WAVE-CREATED-NOTHING');
    expect(s.message.text).toContain('already converted');
  });

  it('flags a wave that created nothing for other reasons, and an empty wave', () => {
    const s = summariseWave(wave([result('refused'), result('failed')]));
    expect(s.createdNothing).toBe(true);
    expect(s.message.text).toContain('1 refused, 1 failed');
    const e = summariseWave(wave([]));
    expect(e.createdNothing).toBe(true);
    expect(e.reconciliation).toEqual({ pass: 0, passWithNotes: 0, fail: 0, notRun: 0 });
  });
});
