import {
  controlsFor,
  initialScanState,
  MAX_MESSAGES,
  progressFraction,
  scanReducer,
  type IScanUiState,
  type ScanAction
} from '../../src/ui/scanState';

const run = (actions: ScanAction[], from: IScanUiState = initialScanState): IScanUiState =>
  actions.reduce(scanReducer, from);
const ev = (event: Extract<ScanAction, { type: 'event' }>['event']): ScanAction => ({ type: 'event', event });

describe('scanReducer', () => {
  test('start -> running -> pause -> resume -> completed', () => {
    let s = run([{ type: 'start-requested' }]);
    expect(s.status).toBe('starting');
    s = run([ev({ type: 'run-started', runId: 'r', sitesInScope: 3 })], s);
    expect(s.status).toBe('running');
    expect(s.total).toBe(3);
    s = run(
      [ev({ type: 'site-started', siteUrl: 'https://contoso.sharepoint.com/sites/a', index: 0, total: 3 })],
      s
    );
    expect(s.currentPosition).toBe(1);
    s = run(
      [ev({ type: 'site-finished', siteUrl: 'https://contoso.sharepoint.com/sites/a', status: 'scanned' })],
      s
    );
    expect(s.completed).toBe(1);
    expect(progressFraction(s)).toBeCloseTo(1 / 3);
    s = run([ev({ type: 'paused' })], s);
    expect(s.status).toBe('paused');
    s = run([ev({ type: 'resumed' })], s);
    expect(s.status).toBe('running');
    s = run([ev({ type: 'run-finished', status: 'completed' })], s);
    expect(s.status).toBe('completed');
  });

  test('cancel and failures', () => {
    expect(run([{ type: 'start-requested' }, ev({ type: 'run-finished', status: 'cancelled' })]).status).toBe(
      'cancelled'
    );
    const f = run([{ type: 'start-requested' }, { type: 'request-failed', message: 'boom' }]);
    expect(f.status).toBe('failed');
    expect(f.error).toBe('boom');
  });

  test('throttling and bounded messages', () => {
    let s = run([ev({ type: 'throttled', url: 'u', retryAfterMs: 3000, attempt: 2 })]);
    expect(s.throttle).toEqual({ retryAfterMs: 3000, attempt: 2 });
    for (let i = 0; i < 10; i++) s = run([ev({ type: 'message', level: 'warning', text: 'm' + i })], s);
    expect(s.messages.length).toBe(MAX_MESSAGES);
    expect(s.messages[MAX_MESSAGES - 1].text).toBe('m9');
  });

  test('completed never exceeds total', () => {
    let s = run([ev({ type: 'run-started', runId: 'r', sitesInScope: 1 })]);
    s = run(
      [
        ev({ type: 'site-finished', siteUrl: 'a', status: 'scanned' }),
        ev({ type: 'site-finished', siteUrl: 'b', status: 'scanned' })
      ],
      s
    );
    expect(s.completed).toBe(1);
  });
});

describe('controlsFor', () => {
  test('enables controls by state', () => {
    expect(controlsFor('idle', false, true)).toEqual({
      start: true,
      pause: false,
      resume: false,
      cancel: false,
      resumePrevious: false
    });
    expect(controlsFor('running', true, true)).toEqual({
      start: false,
      pause: true,
      resume: false,
      cancel: true,
      resumePrevious: false
    });
    expect(controlsFor('paused', true, true)).toEqual({
      start: false,
      pause: false,
      resume: true,
      cancel: true,
      resumePrevious: false
    });
    expect(controlsFor('cancelled', true, true)).toEqual({
      start: true,
      pause: false,
      resume: false,
      cancel: false,
      resumePrevious: true
    });
    expect(controlsFor('idle', false, false).start).toBe(false);
  });
});
