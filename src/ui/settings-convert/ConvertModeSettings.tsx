/**
 * Convert mode settings for the Settings tab (W3, D-035, D-036, D-044).
 *
 * READ-PATH component: the Round 1 Settings tab may import it statically. It holds no write code
 * and must never import src/ui/convert, src/ui/toolkit-publish or src/engine/write
 * (tests/boundary). It only produces an IConvertModeGrant; the gate (src/ui/lazyWrite.ts) and the
 * write provider check that grant again.
 *
 * Convert mode is per browser session: the host keeps this state in memory only.
 * Every typed value is shown as plain text (React text nodes), never as HTML.
 */
import * as React from 'react';
import { MessageBar, MessageBarType, PrimaryButton, DefaultButton, TextField, Toggle } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IsoDateTime } from '../../contracts';
import { format } from '../format';
import styles from '../components/Dashboard.module.scss';
import {
  ALLOW_LIST_MAX,
  WAVE_SIZE_MAX,
  WAVE_SIZE_MIN,
  clampWaveSize,
  createGrant,
  expectedConfirmationUrl,
  grantMatches,
  grantStillValid,
  turnOff,
  validateAllowList,
  type AllowListErrorCode,
  type IConvertModeState
} from './settingsConvertModel';

export interface IConvertModeSettingsProps {
  value: IConvertModeState;
  onChange: (next: IConvertModeState) => void;
  /** This tenant's SharePoint hosts (root and -my); allow-list entries must be on one of them. */
  tenantHosts: string[];
  /**
   * The site collection the administrator types to switch Convert mode on (normally the hosting
   * site collection). When omitted, the first allow-list entry is used.
   */
  siteCollectionUrl?: string;
  /** Clock for grantedAt (tests inject one). */
  now?: () => IsoDateTime;
}

const ERROR_TEXT: Record<AllowListErrorCode, () => string> = {
  'invalid-url': () => strings.CvSetAllowListErrInvalid,
  'not-https': () => strings.CvSetAllowListErrHttps,
  'off-tenant': () => strings.CvSetAllowListErrTenant,
  'has-query': () => strings.CvSetAllowListErrQuery,
  duplicate: () => strings.CvSetAllowListErrDuplicate,
  'too-many': () => format(strings.CvSetAllowListErrTooMany, ALLOW_LIST_MAX),
  'outside-site-collection': () => strings.CvSetAllowListErrOutside
};

const defaultNow = (): IsoDateTime => new Date().toISOString();

export const ConvertModeSettings: React.FC<IConvertModeSettingsProps> = (props) => {
  const { value, onChange, tenantHosts, siteCollectionUrl } = props;
  const now = props.now || defaultNow;
  const settings = value.settings;
  const on = settings.enabled && !!value.grant;

  const [allowText, setAllowText] = React.useState<string>(() => settings.targetAllowList.join('\n'));
  const [waveText, setWaveText] = React.useState<string>(() => String(settings.waveSize));
  const [confirming, setConfirming] = React.useState<boolean>(false);
  const [typed, setTyped] = React.useState<string>('');
  const [mismatch, setMismatch] = React.useState<boolean>(false);

  const allow = React.useMemo(() => validateAllowList(allowText, tenantHosts, siteCollectionUrl), [allowText, tenantHosts, siteCollectionUrl]);
  const expected = expectedConfirmationUrl(siteCollectionUrl, allow.urls);
  const n = React.useId().replace(/[^A-Za-z0-9_-]/g, '');
  const ids = { warning: 'c2h-cv-warn-' + n, expected: 'c2h-cv-exp-' + n, errors: 'c2h-cv-err-' + n, note: 'c2h-cv-note-' + n };

  const emit = (next: IConvertModeState): void => {
    // A grant is only valid for the URL it was typed for; drop it if that URL changed.
    const exp = expectedConfirmationUrl(siteCollectionUrl, next.settings.targetAllowList);
    if (next.grant && !grantStillValid(next.grant, exp)) {
      onChange(turnOff(next));
      return;
    }
    onChange(next);
  };

  const onToggle = (_e: unknown, checked?: boolean): void => {
    if (checked) {
      setConfirming(true);
      setTyped('');
      setMismatch(false);
      return;
    }
    setConfirming(false);
    setTyped('');
    setMismatch(false);
    onChange(turnOff(value));
  };

  const onConfirm = (): void => {
    const grant = createGrant(expected, typed, now);
    if (!grant) {
      setMismatch(true);
      return;
    }
    setConfirming(false);
    setTyped('');
    setMismatch(false);
    onChange({ settings: { ...settings, enabled: true }, grant });
  };

  const onCancelConfirm = (): void => {
    setConfirming(false);
    setTyped('');
    setMismatch(false);
  };

  const onAllowChange = (_e: unknown, text?: string): void => {
    const t = text || '';
    setAllowText(t);
    const r = validateAllowList(t, tenantHosts, siteCollectionUrl);
    emit({ settings: { ...settings, targetAllowList: r.urls }, grant: value.grant });
  };

  const waveNumber = Number(waveText);
  const waveValid = /^\s*\d+\s*$/.test(waveText) && waveNumber >= WAVE_SIZE_MIN && waveNumber <= WAVE_SIZE_MAX;
  const onWaveChange = (_e: unknown, text?: string): void => {
    const t = text || '';
    setWaveText(t);
    const n = Number(t);
    if (/^\s*\d+\s*$/.test(t) && n >= WAVE_SIZE_MIN && n <= WAVE_SIZE_MAX) {
      emit({ settings: { ...settings, waveSize: n }, grant: value.grant });
    }
  };
  const onWaveBlur = (): void => {
    const n = clampWaveSize(waveText);
    setWaveText(String(n));
    if (n !== settings.waveSize) emit({ settings: { ...settings, waveSize: n }, grant: value.grant });
  };

  const onPublish = (_e: unknown, checked?: boolean): void => {
    emit({ settings: { ...settings, publishPages: !!checked }, grant: value.grant });
  };

  const matches = grantMatches(expected, typed);

  return (
    <section className={styles.section} aria-labelledby={ids.warning + '-h'} data-testid="convert-mode-settings">
      <h4 id={ids.warning + '-h'}>{strings.CvSetHeading}</h4>
      <MessageBar messageBarType={MessageBarType.warning} id={ids.warning}>
        {strings.CvSetWarning}
      </MessageBar>

      <Toggle
        label={strings.CvSetModeLabel}
        onText={strings.CvSetModeOn}
        offText={strings.CvSetModeOff}
        checked={on || confirming}
        onChange={onToggle}
        aria-describedby={ids.warning}
        data-action="convert-mode-toggle"
      />
      <p data-testid="convert-mode-status">{on ? strings.CvSetStatusOn : strings.CvSetStatusOff}</p>
      {on && value.grant && (
        <p data-testid="convert-mode-granted">
          {strings.CvSetGrantedFor} <span className={styles.urlText}>{value.grant.siteCollectionUrl}</span>
        </p>
      )}

      {confirming && !on && (
        <div role="group" aria-label={strings.CvSetConfirmGroup} data-testid="convert-mode-confirm">
          {expected ? (
            <>
              <p id={ids.expected}>
                {strings.CvSetTypeToConfirm} <span className={styles.urlText} data-testid="expected-url">{expected}</span>
              </p>
              <TextField
                label={strings.CvSetConfirmLabel}
                value={typed}
                onChange={(_e, t) => {
                  setTyped(t || '');
                  setMismatch(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onConfirm();
                  }
                }}
                aria-describedby={ids.expected + ' ' + ids.warning}
                autoComplete="off"
                spellCheck={false}
                errorMessage={mismatch ? strings.CvSetConfirmMismatch : undefined}
                data-testid="confirm-input"
              />
              <div className={styles.controls}>
                <PrimaryButton
                  text={strings.CvSetConfirmButton}
                  onClick={onConfirm}
                  disabled={!matches}
                  data-action="convert-mode-confirm"
                />
                <DefaultButton text={strings.CvSetCancelButton} onClick={onCancelConfirm} data-action="convert-mode-cancel" />
              </div>
            </>
          ) : (
            <MessageBar messageBarType={MessageBarType.blocked} data-testid="no-target">
              {strings.CvSetNoTarget}
            </MessageBar>
          )}
        </div>
      )}

      <TextField
        label={strings.CvSetAllowListLabel}
        description={format(strings.CvSetAllowListHelp, ALLOW_LIST_MAX)}
        multiline={true}
        rows={4}
        value={allowText}
        onChange={onAllowChange}
        spellCheck={false}
        aria-describedby={allow.errors.length ? ids.errors : undefined}
        aria-invalid={allow.errors.length > 0}
        data-testid="allow-list"
      />
      {allow.errors.length > 0 && (
        <div id={ids.errors} role="alert" data-testid="allow-list-errors">
          <ul className={styles.reasons}>
            {allow.errors.map((e) => (
              <li key={e.line + '-' + e.code}>
                {format(strings.CvSetAllowListErrLine, e.line, ERROR_TEXT[e.code]())}{' '}
                <span className={styles.urlText}>{e.value}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p data-testid="allow-list-count">{format(strings.CvSetAllowListCount, allow.urls.length, ALLOW_LIST_MAX)}</p>

      <TextField
        label={strings.CvSetWaveSizeLabel}
        type="number"
        min={WAVE_SIZE_MIN}
        max={WAVE_SIZE_MAX}
        step={1}
        value={waveText}
        onChange={onWaveChange}
        onBlur={onWaveBlur}
        errorMessage={waveValid ? undefined : format(strings.CvSetWaveSizeError, WAVE_SIZE_MIN, WAVE_SIZE_MAX)}
        description={format(strings.CvSetWaveSizeHelp, WAVE_SIZE_MIN, WAVE_SIZE_MAX)}
        data-testid="wave-size"
      />

      <Toggle
        label={strings.CvSetPublishLabel}
        onText={strings.CvSetPublishOn}
        offText={strings.CvSetPublishOff}
        checked={settings.publishPages}
        onChange={onPublish}
        data-action="publish-toggle"
      />

      <p id={ids.note} data-testid="manifest-note">
        {strings.CvSetManifestNote}
      </p>
    </section>
  );
};

export default ConvertModeSettings;
