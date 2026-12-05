/**
 * Small CSS helpers for the pre-publish checks (WS-N): a tolerant, linear-time reader for
 * declarations and simple rules, and the CSS part of the audit sanitiser.
 *
 * This is not a full CSS parser. It reads what the static checks need (colours, fonts, custom
 * properties) and treats anything it does not understand as "not declared". Limits are documented
 * in the check report.
 */

/** Hard cap on CSS text read per block, so a huge style block cannot slow the check down. */
export const CSS_MAX_CHARS = 2 * 1024 * 1024;
/** Hard cap on rules read per block. */
export const CSS_MAX_RULES = 5000;

export interface ICssDeclaration {
  /** Lower-case property name (custom properties keep their case after "--"). */
  property: string;
  value: string;
}

export interface ICssRule {
  selector: string;
  declarations: ICssDeclaration[];
  /** True when the rule sits inside an at-rule such as @media (conditional; not used for contrast). */
  conditional: boolean;
}

/** Removes CSS comments. Unterminated comments run to the end, as in browsers. */
export function stripCssComments(css: string): string {
  let out = '';
  let i = 0;
  const n = css.length;
  while (i < n) {
    const j = css.indexOf('/*', i);
    if (j < 0) {
      out += css.slice(i);
      break;
    }
    out += css.slice(i, j) + ' ';
    const k = css.indexOf('*/', j + 2);
    if (k < 0) break;
    i = k + 2;
  }
  return out;
}

/** Splits a declaration block on semicolons outside strings and parentheses. */
export function parseDeclarations(block: string): ICssDeclaration[] {
  const out: ICssDeclaration[] = [];
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < block.length; i++) {
    const ch = block.charAt(i);
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ';' && depth === 0) {
      parts.push(block.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(block.slice(start));
  parts.forEach((p) => {
    const c = p.indexOf(':');
    if (c <= 0) return;
    let prop = p.slice(0, c).trim();
    const value = p.slice(c + 1).trim();
    if (!prop || !value) return;
    if (!/^-{0,2}[A-Za-z_][\w-]*$/.test(prop)) return;
    if (prop.indexOf('--') !== 0) prop = prop.toLowerCase();
    out.push({ property: prop, value: value.replace(/\s*!important\s*$/i, '') });
  });
  return out;
}

/** Reads the rules of a style sheet text. At-rule blocks are read as conditional; @import etc. are skipped. */
export function parseRules(cssText: string): ICssRule[] {
  const css = stripCssComments(cssText.length > CSS_MAX_CHARS ? cssText.slice(0, CSS_MAX_CHARS) : cssText);
  const rules: ICssRule[] = [];
  const read = (from: number, to: number, conditional: boolean): void => {
    let i = from;
    while (i < to && rules.length < CSS_MAX_RULES) {
      // Find the next '{' or ';' at this level.
      let j = i;
      let quote = '';
      while (j < to) {
        const ch = css.charAt(j);
        if (quote) {
          if (ch === '\\') j++;
          else if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '{' || ch === ';' || ch === '}') break;
        j++;
      }
      if (j >= to) return;
      const prelude = css.slice(i, j).trim();
      if (css.charAt(j) !== '{') {
        i = j + 1; // statement at-rule (@import ...;) or stray character
        continue;
      }
      // Find the matching '}'.
      let depth = 1;
      let k = j + 1;
      quote = '';
      while (k < to && depth > 0) {
        const ch = css.charAt(k);
        if (quote) {
          if (ch === '\\') k++;
          else if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '{') depth++;
        else if (ch === '}') depth--;
        k++;
      }
      const bodyEnd = depth === 0 ? k - 1 : to;
      if (prelude.charAt(0) === '@') {
        const name = prelude.slice(1).split(/[\s({]/)[0].toLowerCase();
        if (name === 'media' || name === 'supports' || name === 'layer' || name === 'container' || name === 'document') {
          read(j + 1, bodyEnd, true);
        } else if (name === 'font-face') {
          rules.push({ selector: '@font-face', declarations: parseDeclarations(css.slice(j + 1, bodyEnd)), conditional: true });
        }
      } else if (prelude) {
        rules.push({ selector: prelude, declarations: parseDeclarations(css.slice(j + 1, bodyEnd)), conditional });
      }
      i = k;
    }
  };
  read(0, css.length, false);
  return rules;
}

// ---- sanitiser -------------------------------------------------------------------------------------

export interface ICssSanitiseCounts {
  imports: number;
  urls: number;
  expressions: number;
}

/**
 * Decodes CSS escapes (\75 rl( -> url() so that hidden function names are seen. Escapes that decode to
 * quotes, backslash or control characters stay encoded so that strings keep their meaning.
 */
export function decodeCssEscapes(css: string): string {
  return css.replace(/\\([0-9a-fA-F]{1,6})[ \t\n\r\f]?|\\([^\n\r\f0-9a-fA-F])/g, (m: string, hex?: string, ch?: string) => {
    const code = hex !== undefined ? parseInt(hex, 16) : (ch as string).charCodeAt(0);
    if (!isFinite(code) || code <= 0x20 || code === 0x7f || code > 0x10ffff) return m;
    if (code >= 0xd800 && code <= 0xdfff) return m;
    const c = String.fromCodePoint(code);
    if (c === '"' || c === "'" || c === '\\') return m;
    return c;
  });
}

/** data: URLs that are safe to keep inside the audit copy (images and fonts only). */
export function isSafeDataUrl(value: string): boolean {
  // eslint-disable-next-line no-control-regex
  const v = value.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
  return /^data:(image\/|font\/|application\/(x-)?font)/.test(v);
}

const KEEP_MARK = '\u0001';

/**
 * Makes CSS inert for the audit copy: removes comments and @import, replaces every url(...) that is
 * not an image or font data: URL with none, and neutralises expression(), behavior, -moz-binding,
 * image-set() and javascript:. The CSP in the audit copy blocks network loads as well (defence in depth).
 */
export function sanitiseCss(cssText: string, counts: ICssSanitiseCounts): string {
  // eslint-disable-next-line no-control-regex
  let css = decodeCssEscapes(stripCssComments(cssText)).replace(/[\u0000\u0001]/g, '');
  css = css.replace(/@import\b[^;{}]*;?/gi, () => {
    counts.imports++;
    return '';
  });
  const kept: string[] = [];
  css = css.replace(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi, (m: string, a?: string, b?: string, c?: string) => {
    const u = (a !== undefined ? a : b !== undefined ? b : c || '').trim();
    if (isSafeDataUrl(u)) {
      kept.push(m);
      return KEEP_MARK + (kept.length - 1) + KEEP_MARK;
    }
    counts.urls++;
    return 'none';
  });
  // Anything still shaped like a loader (unterminated url(, image-set with bare strings, src()).
  const loader = /\b(?:url|src|(?:-webkit-)?image-set|image|cross-fade|element)\s*\(/;
  if (loader.test(css)) {
    // Whole function with simple arguments -> none; anything left (nested or unterminated) -> none(.
    css = css.replace(/\b(?:url|src|(?:-webkit-)?image-set|image|cross-fade|element)\s*\([^()]{0,2000}\)/gi, () => {
      counts.urls++;
      return 'none';
    });
    css = css.replace(/\b(?:url|src|(?:-webkit-)?image-set|image|cross-fade|element)\s*\(/gi, () => {
      counts.urls++;
      return 'none(';
    });
  }
  css = css.replace(/expression\s*\(/gi, () => {
    counts.expressions++;
    return 'none(';
  });
  css = css.replace(/(?:-moz-binding|behavior)\s*:/gi, () => {
    counts.expressions++;
    return 'x-removed:';
  });
  css = css.replace(/(?:java|vb)script\s*:/gi, () => {
    counts.expressions++;
    return 'removed:';
  });
  // Restore the safe data: URLs that were set aside.
  // eslint-disable-next-line no-control-regex
  css = css.replace(/\u0001(\d+)\u0001/g, (m: string, i: string) => kept[parseInt(i, 10)] || 'none');
  // A decoded escape could spell "</style>"; encode every "<" as a CSS escape so style text can never
  // close its element when serialised (the escape means the same character to CSS).
  return css.replace(/</g, '\\3c ');
}
