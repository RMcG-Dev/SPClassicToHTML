import * as React from 'react';
import { Icon } from '@fluentui/react';
import type { RiskRating, SiteCoverageStatus } from '../../contracts';
import { label } from '../labels';
import styles from './Dashboard.module.scss';

const RISK_ICON: Record<RiskRating, string> = {
  low: 'CompletedSolid',
  medium: 'Warning',
  high: 'ErrorBadge'
};

const STATUS_ICON: Record<SiteCoverageStatus, string> = {
  scanned: 'CompletedSolid',
  partial: 'Warning',
  skipped: 'Blocked2',
  'access-denied': 'Lock',
  error: 'ErrorBadge',
  cancelled: 'Cancel'
};

/** Risk shown as icon plus text, so colour is never the only signal. */
export const RiskLabel: React.FC<{ risk: RiskRating }> = ({ risk }) => (
  <span className={styles.statusLabel} data-risk={risk}>
    <Icon iconName={RISK_ICON[risk] || 'Info'} aria-hidden={true} />
    <span>{label('Risk', risk)}</span>
  </span>
);

export const CoverageStatusLabel: React.FC<{ status: SiteCoverageStatus }> = ({ status }) => (
  <span className={styles.statusLabel} data-status={status}>
    <Icon iconName={STATUS_ICON[status] || 'Info'} aria-hidden={true} />
    <span>{label('Status', status)}</span>
  </span>
);

/** Plain-language reasons as a list of text items. */
export const ReasonList: React.FC<{ reasons: { ruleId: string; text: string }[] }> = ({ reasons }) =>
  reasons.length === 0 ? null : (
    <ul className={styles.reasons}>
      {reasons.map((r, i) => (
        <li key={r.ruleId + '-' + i}>{r.text}</li>
      ))}
    </ul>
  );

/** URLs are shown as text only (never as live links) to keep untrusted values inert. */
export const UrlText: React.FC<{ url?: string }> = ({ url }) => (
  <span className={styles.urlText}>{url || ''}</span>
);
