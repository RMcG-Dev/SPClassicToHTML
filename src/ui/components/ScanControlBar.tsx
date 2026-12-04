import * as React from 'react';
import { DefaultButton, MessageBar, MessageBarType, PrimaryButton, ProgressIndicator } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import { controlsFor, progressFraction, type IScanUiState } from '../scanState';
import { format } from '../format';
import styles from './Dashboard.module.scss';

export interface IScanControlBarProps {
  state: IScanUiState;
  hasCheckpoint: boolean;
  canStart: boolean;
  /** Plain-language reason shown when a scan cannot start. */
  cannotStartReason?: string;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onResumePrevious: () => void;
}

/** Status sentence used both visibly and in the polite live region. */
export function statusText(state: IScanUiState): string {
  const total = String(state.total);
  switch (state.status) {
    case 'idle':
      return strings.StatusIdle;
    case 'starting':
      return strings.StatusStarting;
    case 'running':
      return state.total > 0 && state.currentPosition > 0
        ? format(strings.StatusRunning, state.currentPosition, total)
        : strings.StatusRunningUnknown;
    case 'paused':
      return format(strings.StatusPaused, state.completed, total);
    case 'completed':
      return format(strings.StatusCompleted, state.completed, total);
    case 'cancelled':
      return format(strings.StatusCancelled, state.completed, total);
    case 'failed':
      return strings.StatusFailed;
    default:
      return '';
  }
}

export const ScanControlBar: React.FC<IScanControlBarProps> = (props) => {
  const { state, hasCheckpoint, canStart, cannotStartReason } = props;
  const c = controlsFor(state.status, hasCheckpoint, canStart);
  const fraction = progressFraction(state);
  const active = state.status === 'running' || state.status === 'paused' || state.status === 'starting';
  const text = statusText(state);
  const [dismissedThrottle, setDismissedThrottle] = React.useState<unknown>(undefined);
  const showThrottle = state.throttle !== undefined && dismissedThrottle !== state.throttle;
  const warnings = state.messages.filter((m) => m.level !== 'info');

  return (
    <section className={styles.section} aria-label={strings.ScanControlsLabel}>
      <div className={styles.controls} role="group" aria-label={strings.ScanControlsLabel}>
        <PrimaryButton
          text={strings.StartScan}
          disabled={!c.start}
          onClick={props.onStart}
          data-action="start"
        />
        <DefaultButton
          text={strings.PauseScan}
          disabled={!c.pause}
          onClick={props.onPause}
          data-action="pause"
        />
        <DefaultButton
          text={strings.ResumeScan}
          disabled={!c.resume}
          onClick={props.onResume}
          data-action="resume"
        />
        <DefaultButton
          text={strings.CancelScan}
          disabled={!c.cancel}
          onClick={props.onCancel}
          data-action="cancel"
        />
        {c.resumePrevious && (
          <DefaultButton
            text={strings.ResumePrevious}
            onClick={props.onResumePrevious}
            iconProps={{ iconName: 'Refresh' }}
            data-action="resume-previous"
          />
        )}
      </div>

      {!canStart && !active && cannotStartReason && (
        <MessageBar messageBarType={MessageBarType.warning}>{cannotStartReason}</MessageBar>
      )}

      {(active || state.total > 0) && (
        <ProgressIndicator
          label={strings.ProgressLabel}
          description={
            state.total > 0
              ? format(strings.ProgressCompleted, state.completed, state.total) +
                (state.currentPosition > 0 && active
                  ? ' - ' + format(strings.ProgressSiteOfTotal, state.currentPosition, state.total)
                  : '')
              : strings.StatusRunningUnknown
          }
          percentComplete={fraction}
          progressHidden={!active && fraction === undefined}
        />
      )}

      <p data-testid="scan-status">{text}</p>
      {/* Polite live region: announces progress to screen readers without stealing focus. */}
      <div
        className={styles.visuallyHidden}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="live-region"
      >
        {text}
      </div>

      {showThrottle && state.throttle && (
        <MessageBar
          messageBarType={MessageBarType.warning}
          onDismiss={() => setDismissedThrottle(state.throttle)}
          dismissButtonAriaLabel={strings.DismissLabel}
        >
          {format(
            strings.ThrottledMessage,
            Math.max(1, Math.round(state.throttle.retryAfterMs / 1000)),
            state.throttle.attempt
          )}
        </MessageBar>
      )}
      {state.error && (
        <MessageBar messageBarType={MessageBarType.error}>{strings.ErrorPrefix + state.error}</MessageBar>
      )}
      {warnings.map((m, i) => (
        <MessageBar
          key={i + '-' + m.text}
          messageBarType={m.level === 'error' ? MessageBarType.error : MessageBarType.warning}
        >
          {m.text}
        </MessageBar>
      ))}
    </section>
  );
};
