import type { ClassicPageType, Disposition } from './common';

/**
 * Configurable rate card (WS-D). Seed values are placeholders marked CALIBRATE;
 * the owner sets real rates. Currency defaults to AUD.
 */
export interface IRateCard {
  id: string;
  name: string;
  currency: string;
  /** Hourly rate applied to all estimated hours. */
  hourlyRate: number;
  /** True while any value is a placeholder; reports then label totals as provisional. */
  calibrate: boolean;
  /** Base effort in hours per classic page type. */
  basePageHours: Record<ClassicPageType, number>;
  /** Base effort in hours per disposition (applied in addition to page base effort). */
  dispositionHours: Record<Disposition, number>;
  /** Multipliers by complexity. */
  complexityMultiplier: { simple: number; moderate: number; complex: number };
  /** Script rebuild tiers (hours) by script profile size. */
  scriptRebuildTiers: { maxScriptLength: number; hours: number; label: string }[];
  /** Fixed hours per publishing site (layout mapping and review). */
  publishingSiteHours: number;
  /** Fixed hours per HTML page review by risk. */
  htmlPageReviewHours: { low: number; medium: number; high: number };
  /** Fixed assessment fee components. */
  assessment: { baseFee: number; perSiteFee: number };
  /** Optional contingency percentage applied to the total, for example 10. */
  contingencyPercent: number;
  notes?: string;
}
