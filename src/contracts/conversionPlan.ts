import type { AbsoluteUrl, Disposition, FindingId, IReason } from './common';

/** Modern page section layouts available on modern pages. */
export type ModernSectionLayout =
  | 'OneColumn'
  | 'TwoColumn'
  | 'ThreeColumn'
  | 'TwoColumnLeft'
  | 'TwoColumnRight'
  | 'OneThirdLeftColumn'
  | 'OneThirdRightColumn'
  | 'FullWidth'
  | 'Vertical';

export interface IPlannedWebPart {
  /** Target modern web part, for example Text, Image, List, QuickLinks, HtmlPageLink, SPFxCustom. */
  target: string;
  /** Source classic web part type or 'wiki-text'. */
  source: string;
  sourceWebPartId?: string;
  fidelity: 'exact' | 'close' | 'partial' | 'none';
  notes: IReason[];
}

export interface IPlannedSection {
  layout: ModernSectionLayout;
  columns: { webParts: IPlannedWebPart[] }[];
}

/**
 * Dry-run conversion plan for one classic page (Round 1: plan only, no writes).
 * Round 2 creates the new page side by side and never overwrites the original.
 */
export interface IConversionPlan {
  id: string;
  pageFindingId: FindingId;
  sourcePageUrl: AbsoluteUrl;
  /** Proposed name for the new modern page created next to the original in Round 2. */
  proposedTargetName: string;
  disposition: Disposition;
  sections: IPlannedSection[];
  /** Items that have no automatic mapping and go to the work list. */
  unmapped: { source: string; reason: IReason }[];
  fidelityNotes: IReason[];
  /** Metadata that cannot be carried over automatically (for example author and created date). */
  metadataNotes: IReason[];
  dryRun: true;
}
