/**
 * Font family sanitising (A6). Font names come from the site theme or Brand Center CSS variables
 * (F-11) and are untrusted. The output may contain only letters (ASCII and Latin accented letters),
 * digits, spaces, hyphens, commas and double quotes, so it is safe inside a CSS declaration:
 * no url(), var(), semicolons, braces, angle brackets or backslashes can survive.
 */

const GENERIC_FAMILIES = [
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace'
];
const MAX_INPUT_LENGTH = 512;
const MAX_FAMILY_LENGTH = 64;
const MAX_FAMILIES = 8;
/** Characters a family name may keep once quotes are removed. */
const DISALLOWED = /[^A-Za-z0-9À-ɏ \-]/g;

/** Unquoted names that are CSS keywords, never font names. */
const KEYWORDS = ['inherit', 'initial', 'unset', 'revert', 'revert-layer', 'default'];

/**
 * Returns the families from `value` as a CSS font-family list (names quoted, generic families bare),
 * or '' when nothing usable is left. A family containing a parenthesis is dropped entirely when it is
 * a function such as url(), var() or expression() (a name directly followed by '('); a descriptive parenthesis inside a name (for
 * example 'Segoe UI Web (West European)') is simply removed.
 */
export function sanitiseFontFamily(value: unknown): string {
  if (typeof value !== 'string') return '';
  const raw = value.slice(0, MAX_INPUT_LENGTH);
  const out: string[] = [];
  raw.split(',').forEach((part) => {
    if (out.length >= MAX_FAMILIES) return;
    // A function call (name immediately followed by '(') is never a font name.
    if (/[A-Za-z0-9-]\(/.test(part)) return;
    const name = part
      .replace(/["']/g, '')
      .replace(DISALLOWED, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_FAMILY_LENGTH)
      .trim();
    if (!name || /^-+$/.test(name) || /^--/.test(name)) return;
    const lower = name.toLowerCase();
    if (KEYWORDS.indexOf(lower) >= 0) return;
    if (GENERIC_FAMILIES.indexOf(lower) >= 0) out.push(lower);
    else if (lower === '-apple-system' || lower === 'blinkmacsystemfont') out.push(name);
    else out.push('"' + name + '"');
  });
  return dedupe(out).join(', ');
}

function familyKey(f: string): string {
  return f.replace(/"/g, '').toLowerCase();
}

function dedupe(list: string[]): string[] {
  const seen: Record<string, boolean> = {};
  return list.filter((f) => {
    const k = familyKey(f);
    if (seen[k]) return false;
    seen[k] = true;
    return true;
  });
}

/**
 * Joins a sanitised family list with a fallback stack, removing duplicates. Generic families in the
 * first list are moved after the named fonts of the fallback so the system stack still applies.
 */
export function withFallbackStack(families: string, stack: string): string {
  const named = families
    ? families.split(', ').filter((f) => GENERIC_FAMILIES.indexOf(familyKey(f)) < 0)
    : [];
  return dedupe(named.concat(stack.split(', '))).join(', ');
}
