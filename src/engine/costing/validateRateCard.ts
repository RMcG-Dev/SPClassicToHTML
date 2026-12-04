/** Rate card validation: every value present, finite and not negative. */
import type { ClassicPageType, Disposition, IRateCard } from '../../contracts';

export const CLASSIC_PAGE_TYPES: ReadonlyArray<ClassicPageType> = [
  'WikiPage',
  'WebPartPage',
  'PublishingPage',
  'BlogPage',
  'AspxPage',
  'DelveBlogPage'
];

export const DISPOSITIONS: ReadonlyArray<Disposition> = [
  'AutoConvert',
  'AssistedConvert',
  'RebuildSPFx',
  'HtmlPageCandidate',
  'Retire',
  'ManualReview'
];

export class RateCardValidationError extends Error {
  public readonly problems: string[];
  constructor(problems: string[]) {
    super('The rate card is not valid: ' + problems.join('; '));
    Object.setPrototypeOf(this, RateCardValidationError.prototype);
    this.name = 'RateCardValidationError';
    this.problems = problems;
  }
}

type Bag = Record<string, unknown>;

function isObject(v: unknown): v is Bag {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function checkNumber(
  problems: string[],
  path: string,
  v: unknown,
  opts?: { positive?: boolean; max?: number }
): void {
  if (typeof v !== 'number' || !isFinite(v)) {
    problems.push(path + ' is missing or not a number');
    return;
  }
  if (v < 0) problems.push(path + ' must not be negative');
  else if (opts && opts.positive && v === 0) problems.push(path + ' must be greater than zero');
  if (opts && opts.max !== undefined && v > opts.max) problems.push(path + ' must not exceed ' + opts.max);
}

function checkString(problems: string[], path: string, v: unknown): void {
  if (typeof v !== 'string' || v.trim() === '') problems.push(path + ' is missing or empty');
}

function checkKeys(problems: string[], path: string, v: unknown, keys: ReadonlyArray<string>): void {
  if (!isObject(v)) {
    problems.push(path + ' is missing');
    return;
  }
  keys.forEach((k) => checkNumber(problems, path + '.' + k, v[k]));
}

/** Throws RateCardValidationError listing every problem found. Returns the card for chaining. */
export function validateRateCard(card: IRateCard): IRateCard {
  const problems: string[] = [];
  if (!isObject(card)) throw new RateCardValidationError(['the rate card is missing']);
  const c = card as unknown as Bag;
  checkString(problems, 'id', c.id);
  checkString(problems, 'name', c.name);
  checkString(problems, 'currency', c.currency);
  if (typeof c.calibrate !== 'boolean') problems.push('calibrate must be true or false');
  checkNumber(problems, 'hourlyRate', c.hourlyRate);
  checkKeys(problems, 'basePageHours', c.basePageHours, CLASSIC_PAGE_TYPES);
  checkKeys(problems, 'dispositionHours', c.dispositionHours, DISPOSITIONS);
  checkKeys(problems, 'complexityMultiplier', c.complexityMultiplier, ['simple', 'moderate', 'complex']);
  checkNumber(problems, 'publishingSiteHours', c.publishingSiteHours);
  checkKeys(problems, 'htmlPageReviewHours', c.htmlPageReviewHours, ['low', 'medium', 'high']);
  checkKeys(problems, 'assessment', c.assessment, ['baseFee', 'perSiteFee']);
  checkNumber(problems, 'contingencyPercent', c.contingencyPercent, { max: 100 });
  const tiers = c.scriptRebuildTiers;
  if (!Array.isArray(tiers) || tiers.length === 0) {
    problems.push('scriptRebuildTiers must list at least one tier');
  } else {
    tiers.forEach((t: unknown, i: number) => {
      const p = 'scriptRebuildTiers[' + i + ']';
      if (!isObject(t)) {
        problems.push(p + ' is missing');
        return;
      }
      checkNumber(problems, p + '.maxScriptLength', t.maxScriptLength, { positive: true });
      checkNumber(problems, p + '.hours', t.hours);
      checkString(problems, p + '.label', t.label);
    });
  }
  if (problems.length > 0) throw new RateCardValidationError(problems);
  return card;
}
