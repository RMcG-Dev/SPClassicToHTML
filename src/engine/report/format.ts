/** Deterministic number and date formatting for reports (no locale dependence). */

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

function groupThousands(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 1234.5 -> '1,234.50'. */
export function formatAmount(value: number): string {
  if (typeof value !== 'number' || !isFinite(value)) return '';
  const neg = value < 0;
  const fixed = Math.abs(value).toFixed(2);
  const parts = fixed.split('.');
  return (neg ? '-' : '') + groupThousands(parts[0]) + '.' + parts[1];
}

/** 'AUD', 1234.5 -> 'AUD 1,234.50'. */
export function formatMoney(value: number, currency: string): string {
  const a = formatAmount(value);
  return a ? (currency ? currency + ' ' : '') + a : '';
}

/** Hours with up to two decimals: 1.25 -> '1.25', 2 -> '2'. */
export function formatHours(value: number): string {
  if (typeof value !== 'number' || !isFinite(value)) return '';
  return String(Math.round(value * 100) / 100);
}

/** '2027-03-01' -> '1 March 2027'. Falls back to the input when it is not a plain date. */
export function formatLongDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate || '');
  if (!m) return isoDate || '';
  const month = MONTHS[parseInt(m[2], 10) - 1];
  if (!month) return isoDate;
  return parseInt(m[3], 10) + ' ' + month + ' ' + m[1];
}
