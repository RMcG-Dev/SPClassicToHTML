/**
 * Scan control state machine (pure). The dashboard feeds it ScanProgressEvents from
 * IAssessmentService.onProgress plus a few local actions (start requested, start failed).
 */
import type { ScanProgressEvent, ScanRunStatus } from '../contracts';

export type ScanUiStatus = 'idle' | 'starting' | 'running' | 'paused' | 'completed' | 'cancelled' | 'failed';

export interface IScanMessage {
  level: 'info' | 'warning' | 'error';
  text: string;
}

export interface IScanUiState {
  status: ScanUiStatus;
  /** Sites in scope reported by the runner (0 until known). */
  total: number;
  /** Sites whose scan has finished, whatever the outcome. */
  completed: number;
  /** 1-based position of the most recently started site. */
  currentPosition: number;
  currentSite?: string;
  /** Last throttling notice: retry delay in ms and attempt number. */
  throttle?: { retryAfterMs: number; attempt: number };
  /** Most recent runner messages (newest last, at most MAX_MESSAGES). */
  messages: IScanMessage[];
  /** Error from start/resume itself (not from a site). */
  error?: string;
}

export const MAX_MESSAGES = 5;

export const initialScanState: IScanUiState = {
  status: 'idle',
  total: 0,
  completed: 0,
  currentPosition: 0,
  messages: []
};

export type ScanAction =
  | { type: 'start-requested' }
  | { type: 'resume-requested' }
  | { type: 'request-failed'; message: string }
  | { type: 'event'; event: ScanProgressEvent };

function statusFromRun(status: ScanRunStatus): ScanUiStatus {
  switch (status) {
    case 'completed':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    case 'failed':
      return 'failed';
    case 'paused':
      return 'paused';
    case 'running':
      return 'running';
    default:
      return 'idle';
  }
}

function pushMessage(messages: IScanMessage[], m: IScanMessage): IScanMessage[] {
  const next = messages.concat([m]);
  return next.length > MAX_MESSAGES ? next.slice(next.length - MAX_MESSAGES) : next;
}

export function scanReducer(state: IScanUiState, action: ScanAction): IScanUiState {
  switch (action.type) {
    case 'start-requested':
      return { ...initialScanState, status: 'starting' };
    case 'resume-requested':
      return { ...state, status: 'starting', error: undefined, throttle: undefined };
    case 'request-failed':
      return { ...state, status: 'failed', error: action.message };
    case 'event':
      return applyEvent(state, action.event);
    default:
      return state;
  }
}

function applyEvent(state: IScanUiState, e: ScanProgressEvent): IScanUiState {
  switch (e.type) {
    case 'run-started':
      return { ...state, status: 'running', total: e.sitesInScope, error: undefined };
    case 'site-started': {
      // ASSUMPTION (recorded in the WS-E report): `index` is 0-based.
      const position = Math.min(Math.max(e.index, 1), Math.max(e.total, 1)); // index is 1-based
      return {
        ...state,
        status: state.status === 'paused' ? 'paused' : 'running',
        total: e.total || state.total,
        currentPosition: position,
        currentSite: e.siteUrl
      };
    }
    case 'site-finished':
      return {
        ...state,
        completed: state.total > 0 ? Math.min(state.completed + 1, state.total) : state.completed + 1
      };
    case 'throttled':
      return { ...state, throttle: { retryAfterMs: e.retryAfterMs, attempt: e.attempt } };
    case 'paused':
      return { ...state, status: 'paused' };
    case 'resumed':
      return { ...state, status: 'running' };
    case 'checkpoint-saved':
      return state;
    case 'run-finished':
      return { ...state, status: statusFromRun(e.status), currentSite: undefined, throttle: undefined };
    case 'message':
      return { ...state, messages: pushMessage(state.messages, { level: e.level, text: e.text }) };
    default:
      return state;
  }
}

/** Which controls are available in each state. */
export function controlsFor(
  status: ScanUiStatus,
  hasCheckpoint: boolean,
  canStart: boolean
): { start: boolean; pause: boolean; resume: boolean; cancel: boolean; resumePrevious: boolean } {
  const active = status === 'running' || status === 'paused' || status === 'starting';
  return {
    start: !active && canStart,
    pause: status === 'running',
    resume: status === 'paused',
    cancel: active,
    resumePrevious: !active && hasCheckpoint
  };
}

/** Fraction complete (0..1), or undefined while the total is unknown. */
export function progressFraction(state: IScanUiState): number | undefined {
  if (state.total <= 0) return undefined;
  return Math.min(1, state.completed / state.total);
}
