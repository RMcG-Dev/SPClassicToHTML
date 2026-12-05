/**
 * A small, linear, bounded tag scanner for the sanitised HTML held in modern page Text controls.
 *
 * Choice (documented for WS-I): ReconcilePage has no IHtmlParser argument, and the engine must
 * behave the same in the browser and in Node, so reconciliation does NOT use DOMParser. Instead it
 * walks the markup once, character by character, and records only what the checks need: visible
 * text, heading tags and href/src attribute values. Nothing is rendered or executed; the input is
 * untrusted tenant data (A6). Each loop iteration advances the cursor, so the cost is linear in
 * the input, and the input is capped at MAX_MARKUP_CHARS.
 */

/** Longest markup examined per control (characters); anything beyond is ignored. */
export const MAX_MARKUP_CHARS = 1000000;

export type MarkupToken =
  | { kind: 'text'; text: string }
  | { kind: 'open'; name: string; attrs: Record<string, string> }
  | { kind: 'close'; name: string };

function isNameChar(c: string): boolean {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '-' || c === ':' || c === '_';
}

function isSpace(c: string): boolean {
  return c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';
}

/** Elements whose content is never visible text. */
const RAW_TEXT = ['script', 'style', 'template', 'noscript', 'textarea', 'title'];

/** Splits markup into text, open-tag and close-tag tokens. Comments and declarations are dropped. */
export function tokenise(markup: string): MarkupToken[] {
  const s = (markup || '').slice(0, MAX_MARKUP_CHARS);
  const n = s.length;
  const out: MarkupToken[] = [];
  let i = 0;
  let textStart = 0;
  // Lower-cased copy, made once on the first raw-text element (keeps the scan linear).
  let lower: string | undefined;
  const flushText = (end: number): void => {
    if (end > textStart) out.push({ kind: 'text', text: s.slice(textStart, end) });
  };
  while (i < n) {
    if (s[i] !== '<') {
      i++;
      continue;
    }
    const next = s[i + 1] || '';
    // Comment: skip to the closing -->.
    if (s.substr(i, 4) === '<!--') {
      flushText(i);
      const end = s.indexOf('-->', i + 4);
      i = end < 0 ? n : end + 3;
      textStart = i;
      continue;
    }
    // Declaration or processing instruction: skip to '>'.
    if (next === '!' || next === '?') {
      flushText(i);
      const end = s.indexOf('>', i + 2);
      i = end < 0 ? n : end + 1;
      textStart = i;
      continue;
    }
    const closing = next === '/';
    let j = i + (closing ? 2 : 1);
    if (!(s[j] && ((s[j] >= 'a' && s[j] <= 'z') || (s[j] >= 'A' && s[j] <= 'Z')))) {
      // A literal '<' in text.
      i++;
      continue;
    }
    flushText(i);
    const nameStart = j;
    while (j < n && isNameChar(s[j])) j++;
    const name = s.slice(nameStart, j).toLowerCase();
    const attrs: Record<string, string> = {};
    // Attributes: name, name=value, name="value", name='value'.
    while (j < n && s[j] !== '>') {
      if (isSpace(s[j]) || s[j] === '/') {
        j++;
        continue;
      }
      const an = j;
      while (j < n && !isSpace(s[j]) && s[j] !== '=' && s[j] !== '>' && s[j] !== '/') j++;
      const attrName = s.slice(an, j).toLowerCase();
      if (j === an) {
        j++;
        continue;
      }
      while (j < n && isSpace(s[j])) j++;
      let value = '';
      if (s[j] === '=') {
        j++;
        while (j < n && isSpace(s[j])) j++;
        const q = s[j];
        if (q === '"' || q === "'") {
          const end = s.indexOf(q, j + 1);
          const stop = end < 0 ? n : end;
          value = s.slice(j + 1, stop);
          j = end < 0 ? n : end + 1;
        } else {
          const vs = j;
          while (j < n && !isSpace(s[j]) && s[j] !== '>') j++;
          value = s.slice(vs, j);
        }
      }
      if (attrName && !Object.prototype.hasOwnProperty.call(attrs, attrName)) attrs[attrName] = decodeEntities(value);
    }
    i = j < n ? j + 1 : n;
    textStart = i;
    if (closing) {
      out.push({ kind: 'close', name });
    } else {
      out.push({ kind: 'open', name, attrs });
      if (RAW_TEXT.indexOf(name) >= 0) {
        // Skip raw-text content up to the matching close tag (case-insensitive).
        if (lower === undefined) lower = s.toLowerCase();
        const end = lower.indexOf('</' + name, i);
        i = end < 0 ? n : end;
        textStart = i;
      }
    }
  }
  flushText(n);
  return out;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Decodes the common named entities and numeric references (enough for lengths and URLs). */
export function decodeEntities(value: string): string {
  if (value.indexOf('&') < 0) return value;
  return value.replace(/&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/g, (m: string, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    const k = body.toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED, k) ? NAMED[k] : m;
  });
}

/** Elements after which visible text is separated (so words do not run together). */
const BLOCK = ['p', 'div', 'br', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'td', 'th', 'blockquote', 'pre', 'ul', 'ol', 'table', 'section'];

/** Visible text: entity-decoded, zero-width spaces removed, whitespace collapsed, trimmed (as Round 1). */
export function visibleText(tokens: MarkupToken[]): string {
  const parts: string[] = [];
  tokens.forEach((t) => {
    if (t.kind === 'text') parts.push(decodeEntities(t.text));
    else if (BLOCK.indexOf(t.name) >= 0) parts.push(' ');
  });
  return normaliseSpace(parts.join(''));
}

export function normaliseSpace(text: string): string {
  return text.replace(/​/g, '').replace(/\s+/g, ' ').trim();
}

/** Number of h2, h3 and h4 opening tags. */
export function countHeadings(tokens: MarkupToken[]): number {
  return tokens.filter((t) => t.kind === 'open' && (t.name === 'h2' || t.name === 'h3' || t.name === 'h4')).length;
}

/** href values of anchors and src values of images, in document order (untrusted, unresolved). */
export function linkTargets(tokens: MarkupToken[]): string[] {
  const out: string[] = [];
  tokens.forEach((t) => {
    if (t.kind !== 'open') return;
    if (t.name === 'a' && t.attrs.href !== undefined) out.push(t.attrs.href.trim());
    else if (t.name === 'img' && t.attrs.src !== undefined) out.push(t.attrs.src.trim());
  });
  return out;
}

/** Text of the first heading (h1 to h6) in the tokens, or ''. */
export function firstHeadingText(tokens: MarkupToken[]): string {
  let inside = '';
  const parts: string[] = [];
  for (const t of tokens) {
    if (!inside) {
      if (t.kind === 'open' && /^h[1-6]$/.test(t.name)) inside = t.name;
      continue;
    }
    if (t.kind === 'close' && t.name === inside) break;
    if (t.kind === 'text') parts.push(decodeEntities(t.text));
  }
  return normaliseSpace(parts.join(''));
}

/**
 * Splits the tokens after the first block that ends (closing p, div, h1-h6 or li), so the
 * "converted from" paragraph can be excluded from the text comparison while any content that
 * follows it in the same control is still counted.
 */
export function splitAfterFirstBlock(tokens: MarkupToken[]): { first: MarkupToken[]; rest: MarkupToken[] } {
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.kind === 'close' && (t.name === 'p' || t.name === 'div' || t.name === 'li' || /^h[1-6]$/.test(t.name))) {
      return { first: tokens.slice(0, k + 1), rest: tokens.slice(k + 1) };
    }
  }
  return { first: tokens, rest: [] };
}
