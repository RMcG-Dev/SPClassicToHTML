/**
 * In-bundle copy of fixtures/rates/default-aud.json (a test asserts they are equal).
 * CALIBRATE: every value is a placeholder. The owner sets real rates; totals stay provisional
 * while calibrate is true.
 */
import type { IRateCard } from '../../contracts';

export const DEFAULT_RATE_CARD: IRateCard = {
  id: 'default-aud',
  name: 'Default rate card (AUD) - CALIBRATE placeholder values',
  currency: 'AUD',
  hourlyRate: 180,
  calibrate: true,
  basePageHours: {
    WikiPage: 1.5,
    WebPartPage: 2,
    PublishingPage: 3,
    BlogPage: 1,
    AspxPage: 4,
    DelveBlogPage: 0.5
  },
  dispositionHours: {
    AutoConvert: 0.25,
    AssistedConvert: 1.5,
    RebuildSPFx: 4,
    HtmlPageCandidate: 3,
    Retire: 0.25,
    ManualReview: 1
  },
  complexityMultiplier: {
    simple: 1,
    moderate: 1.25,
    complex: 1.75
  },
  scriptRebuildTiers: [
    {
      maxScriptLength: 2000,
      hours: 6,
      label: 'Small script (up to 2,000 characters)'
    },
    {
      maxScriptLength: 10000,
      hours: 16,
      label: 'Medium script (up to 10,000 characters)'
    },
    {
      maxScriptLength: 1000000,
      hours: 40,
      label: 'Large script (over 10,000 characters)'
    }
  ],
  publishingSiteHours: 8,
  htmlPageReviewHours: {
    low: 0.5,
    medium: 1.5,
    high: 4
  },
  assessment: {
    baseFee: 2500,
    perSiteFee: 150
  },
  contingencyPercent: 10,
  notes:
    'CALIBRATE: every value in this rate card is a placeholder. Set real rates and effort before quoting; totals are provisional until calibrate is false.'
};
