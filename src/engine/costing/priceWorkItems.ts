/**
 * Costing (R1-4): estimates hours and amounts for work items from a rate card.
 * Pure function: no I/O. Input items are not mutated; priced copies are returned.
 *
 * Per item: (component hours) x complexity multiplier, where components are
 *   classic page: base page hours (by page type; not applied to Retire) + disposition hours
 *                 + script rebuild tiers (RebuildSPFx only)
 *   script customisation: disposition hours + script rebuild tier (RebuildSPFx only)
 *   publishing site: publishing site hours + disposition hours
 *   HTML page: review hours by risk + disposition hours
 * Hours round to 0.25, money to 2 decimal places.
 */
import type {
  ClassicPageType,
  Disposition,
  IClassicPageFinding,
  ICostSummary,
  IHtmlPageFinding,
  IRateCard,
  IScriptCustomisationFinding,
  IWorkItem,
  IWorkItemEstimate,
  PriceWorkItems,
  RiskRating
} from '../../contracts';
import { CLASSIC_PAGE_TYPES, DISPOSITIONS, validateRateCard } from './validateRateCard';

/** Findings the costing needs beyond IWorkItem (page type, script length, HTML risk). */
export interface IPricingLookup {
  classicPages?: IClassicPageFinding[];
  scriptCustomisations?: IScriptCustomisationFinding[];
  htmlPages?: IHtmlPageFinding[];
}

/** PriceWorkItems context, plus an optional findings lookup. Without it, conservative defaults apply. */
export interface IPricingContext {
  sitesInScope: number;
  findings?: IPricingLookup;
}

export function roundHours(h: number): number {
  return Math.round(h * 4) / 4;
}

export function roundMoney(v: number): number {
  const r = Math.round((v + (v >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100) / 100;
  return r === 0 ? 0 : r;
}

function byId<T extends { id: string }>(list: T[] | undefined): Record<string, T> {
  const m: Record<string, T> = {};
  (list || []).forEach((f) => (m[f.id] = f));
  return m;
}

/** Tier for a script length: the first tier (ascending) that covers it, else the largest tier. */
export function scriptTierFor(
  card: IRateCard,
  scriptLength: number | undefined
): { hours: number; label: string } {
  const tiers = card.scriptRebuildTiers.slice().sort((a, b) => a.maxScriptLength - b.maxScriptLength);
  const largest = tiers[tiers.length - 1];
  if (scriptLength === undefined || !isFinite(scriptLength)) {
    return { hours: largest.hours, label: largest.label + ' (script size not available; largest tier used)' };
  }
  for (let i = 0; i < tiers.length; i++) {
    if (scriptLength <= tiers[i].maxScriptLength) return tiers[i];
  }
  return largest;
}

function maxOf(values: number[]): number {
  let m = 0;
  values.forEach((v) => (m = v > m ? v : m));
  return m;
}

interface IPricingState {
  card: IRateCard;
  lookup?: IPricingLookup;
  pages: Record<string, IClassicPageFinding>;
  scripts: Record<string, IScriptCustomisationFinding>;
  html: Record<string, IHtmlPageFinding>;
  /** Script finding ids that have their own script-customisation work item. */
  scriptsWithOwnItem: Record<string, boolean>;
  /** Script finding ids already charged a rebuild tier (charged once only). */
  charged: Record<string, boolean>;
}

type Line = { label: string; hours: number };

function line(label: string, hours: number): Line {
  return { label, hours: roundHours(hours) };
}

function scriptLines(state: IPricingState, item: IWorkItem, page: IClassicPageFinding | undefined): Line[] {
  const lines: Line[] = [];
  const ids: string[] = [];
  const add = (id: string): void => {
    if (ids.indexOf(id) < 0) ids.push(id);
  };
  if (item.subject === 'script-customisation') {
    item.findingIds.forEach(add);
  } else {
    item.findingIds.forEach((id) => {
      if (state.scripts[id]) add(id);
    });
    if (page) page.scriptFindingIds.forEach(add);
  }
  const known =
    item.subject === 'script-customisation' ||
    (state.lookup !== undefined && state.lookup.scriptCustomisations !== undefined);
  if (ids.length === 0 && !known) {
    // No script detail supplied: charge one conservative tier.
    const t = scriptTierFor(state.card, undefined);
    lines.push(line('Script rebuild: ' + t.label, t.hours));
    return lines;
  }
  ids.forEach((id) => {
    if (state.charged[id]) return;
    if (item.subject !== 'script-customisation' && state.scriptsWithOwnItem[id]) return;
    state.charged[id] = true;
    const s = state.scripts[id];
    const t = scriptTierFor(state.card, s ? s.scriptLength : undefined);
    lines.push(line('Script rebuild: ' + t.label, t.hours));
  });
  return lines;
}

function componentLines(state: IPricingState, item: IWorkItem): Line[] {
  const card = state.card;
  const lines: Line[] = [];
  const disposition: Disposition = item.disposition;
  let page: IClassicPageFinding | undefined;
  if (item.subject === 'classic-page') {
    for (let i = 0; i < item.findingIds.length && !page; i++) page = state.pages[item.findingIds[i]];
    if (disposition !== 'Retire') {
      if (page && Object.prototype.hasOwnProperty.call(card.basePageHours, page.pageType)) {
        const pt: ClassicPageType = page.pageType;
        lines.push(line('Base page effort (' + pt + ')', card.basePageHours[pt]));
      } else {
        const highest = maxOf(CLASSIC_PAGE_TYPES.map((t) => card.basePageHours[t]));
        lines.push(line('Base page effort (page type not available; highest page rate used)', highest));
      }
    }
  } else if (item.subject === 'publishing-site') {
    lines.push(line('Publishing site layout mapping and review', card.publishingSiteHours));
  } else if (item.subject === 'html-page') {
    let risk: RiskRating | undefined;
    for (let i = 0; i < item.findingIds.length && !risk; i++) {
      const h = state.html[item.findingIds[i]];
      if (h) risk = h.risk;
    }
    if (risk && Object.prototype.hasOwnProperty.call(card.htmlPageReviewHours, risk)) {
      lines.push(line('HTML page review (' + risk + ' risk)', card.htmlPageReviewHours[risk]));
    } else {
      lines.push(
        line('HTML page review (risk not available; high risk rate used)', card.htmlPageReviewHours.high)
      );
    }
  }
  if (Object.prototype.hasOwnProperty.call(card.dispositionHours, disposition)) {
    lines.push(line('Disposition effort (' + disposition + ')', card.dispositionHours[disposition]));
  } else {
    lines.push(
      line(
        'Disposition effort (unrecognised disposition; manual review rate used)',
        card.dispositionHours.ManualReview
      )
    );
  }
  if (
    disposition === 'RebuildSPFx' &&
    (item.subject === 'classic-page' || item.subject === 'script-customisation')
  ) {
    scriptLines(state, item, page).forEach((l) => lines.push(l));
  }
  return lines;
}

function estimate(state: IPricingState, item: IWorkItem): IWorkItemEstimate {
  const card = state.card;
  const lines = componentLines(state, item);
  let subtotal = 0;
  lines.forEach((l) => (subtotal += l.hours));
  subtotal = roundHours(subtotal);
  const complexity = item.complexity;
  const mult = Object.prototype.hasOwnProperty.call(card.complexityMultiplier, complexity)
    ? card.complexityMultiplier[complexity]
    : card.complexityMultiplier.complex;
  const hours = roundHours(subtotal * mult);
  const adjustment = roundHours(hours - subtotal);
  if (adjustment !== 0) {
    lines.push({ label: 'Complexity adjustment (' + complexity + ', x' + mult + ')', hours: adjustment });
  }
  return {
    hours,
    amount: roundMoney(hours * card.hourlyRate),
    currency: card.currency,
    rateCardId: card.id,
    breakdown: lines,
    provisional: card.calibrate
  };
}

type Group = { hours: number; amount: number; itemCount: number };

function addTo(map: Record<string, Group>, key: string, e: IWorkItemEstimate): void {
  const g = map[key] || (map[key] = { hours: 0, amount: 0, itemCount: 0 });
  g.hours = roundHours(g.hours + e.hours);
  g.amount = roundMoney(g.amount + e.amount);
  g.itemCount++;
}

/**
 * Price work items. Satisfies PriceWorkItems; also accepts an optional findings lookup in the
 * context so base hours follow the page type, script tiers follow script length and HTML
 * review follows risk. Throws RateCardValidationError for an invalid rate card.
 */
export function priceWorkItems(
  items: IWorkItem[],
  rateCard: IRateCard,
  context: IPricingContext
): { items: IWorkItem[]; summary: ICostSummary } {
  const card = validateRateCard(rateCard);
  const sitesInScope = context && typeof context.sitesInScope === 'number' ? context.sitesInScope : NaN;
  if (!isFinite(sitesInScope) || sitesInScope < 0) {
    throw new RangeError('sitesInScope must be a number that is zero or more.');
  }
  const lookup = context.findings;
  const state: IPricingState = {
    card,
    lookup,
    pages: byId(lookup && lookup.classicPages),
    scripts: byId(lookup && lookup.scriptCustomisations),
    html: byId(lookup && lookup.htmlPages),
    scriptsWithOwnItem: {},
    charged: {}
  };
  (items || []).forEach((it) => {
    if (it.subject === 'script-customisation')
      it.findingIds.forEach((id) => (state.scriptsWithOwnItem[id] = true));
  });

  const bySite: Record<string, Group> = {};
  const byDisposition: Record<string, Group> = {};
  let totalHours = 0;
  let itemsAmount = 0;
  const priced = (items || []).map((it) => {
    const e = estimate(state, it);
    totalHours = roundHours(totalHours + e.hours);
    itemsAmount = roundMoney(itemsAmount + e.amount);
    addTo(bySite, it.siteUrl, e);
    addTo(byDisposition, it.disposition, e);
    const copy: IWorkItem = { ...it, estimate: e };
    return copy;
  });

  const contingencyAmount = roundMoney((itemsAmount * card.contingencyPercent) / 100);
  const siteKeys = Object.keys(bySite).sort();
  const dispKeys: string[] = DISPOSITIONS.filter((d) => !!byDisposition[d]).map((d) => d as string);
  Object.keys(byDisposition)
    .sort()
    .forEach((d) => {
      if (dispKeys.indexOf(d) < 0) dispKeys.push(d);
    });

  const summary: ICostSummary = {
    currency: card.currency,
    rateCardId: card.id,
    provisional: card.calibrate,
    totalHours,
    totalAmount: roundMoney(itemsAmount + contingencyAmount),
    contingencyAmount,
    assessmentFee: roundMoney(card.assessment.baseFee + card.assessment.perSiteFee * sitesInScope),
    bySite: siteKeys.map((k) => ({
      siteUrl: k,
      hours: bySite[k].hours,
      amount: bySite[k].amount,
      itemCount: bySite[k].itemCount
    })),
    byDisposition: dispKeys.map((k) => ({
      disposition: k,
      hours: byDisposition[k].hours,
      amount: byDisposition[k].amount,
      itemCount: byDisposition[k].itemCount
    }))
  };
  return { items: priced, summary };
}

/** Compile-time check that priceWorkItems satisfies the module contract. */
export const priceWorkItemsContract: PriceWorkItems = priceWorkItems;
