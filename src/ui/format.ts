/** Small formatting helpers for UI text. */

/** Replace {0}, {1}, ... in a localised template. Values are inserted as plain text. */
export function format(template: string, ...args: Array<string | number>): string {
  return template.replace(/\{(\d+)\}/g, (match: string, i: string) => {
    const v = args[Number(i)];
    return v === undefined ? match : String(v);
  });
}

export function formatNumber(n: number, maxFractionDigits: number = 0): string {
  try {
    return n.toLocaleString(undefined, { maximumFractionDigits: maxFractionDigits });
  } catch {
    return String(n);
  }
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return amount.toLocaleString(undefined, { style: 'currency', currency, maximumFractionDigits: 0 });
  } catch {
    return currency + ' ' + formatNumber(amount);
  }
}

/** Count items by a key, returning [key, count] pairs sorted by key order given (unknown keys last). */
export function countBy<T>(
  items: T[],
  key: (item: T) => string,
  order?: ReadonlyArray<string>
): Array<[string, number]> {
  const counts: Record<string, number> = {};
  items.forEach((item) => {
    const k = key(item);
    counts[k] = (counts[k] || 0) + 1;
  });
  const keys = Object.keys(counts);
  if (order) {
    keys.sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || (a < b ? -1 : a > b ? 1 : 0);
    });
  } else {
    keys.sort();
  }
  return keys.map((k) => [k, counts[k]] as [string, number]);
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toISOString().substring(0, 10);
}
