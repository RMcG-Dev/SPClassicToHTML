/**
 * Small read-only DOM helpers for the pre-publish checks (WS-N).
 * The Document always comes from IHtmlParser (DOMParser, inert, A6). These helpers only read.
 */

/** Maximum length of a location snippet or selector (writers escape it later). */
export const SNIPPET_MAX_CHARS = 200;

export function toArray<T>(list: ArrayLike<T>): T[] {
  const out: T[] = [];
  for (let i = 0; i < list.length; i++) out.push(list[i]);
  return out;
}

/** Attributes of an element as a plain array (a copy, safe to iterate while removing). */
export function attributesOf(el: Element): Attr[] {
  return toArray<Attr>(el.attributes);
}

/** Lower-case local name of an element. */
export function tagOf(el: Element): string {
  return (el.localName || el.nodeName || '').toLowerCase();
}

export function attrOf(el: Element, name: string): string | undefined {
  const v = el.getAttribute(name);
  return v === null ? undefined : v;
}

/** Collapses whitespace and trims. */
// eslint-disable-next-line @rushstack/no-new-null -- accepts DOM textContent, which is typed string | null
export function squash(text: string | null | undefined): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

export function cap(text: string, max: number): string {
  return text.length > max ? text.slice(0, Math.max(0, max - 3)) + '...' : text;
}

/** Opening tag of an element as text (attribute values shortened), capped at 200 characters. */
export function snippetOf(el: Element): string {
  let s = '<' + tagOf(el);
  const attrs = el.attributes;
  for (let i = 0; i < attrs.length && s.length < SNIPPET_MAX_CHARS; i++) {
    const v = attrs[i].value;
    s += ' ' + attrs[i].name + '="' + cap(v.replace(/\s+/g, ' '), 60) + '"';
  }
  s += '>';
  const text = squash(el.textContent);
  if (text) s += cap(text, 60);
  return cap(s, SNIPPET_MAX_CHARS);
}

const SIMPLE_IDENT = /^[A-Za-z_][\w-]*$/;

/**
 * A readable selector path such as "body > main > p:nth-of-type(2) > img". An element with a
 * simple id starts the path ("#hero > img"). Capped at 200 characters (the tail is kept).
 */
export function selectorOf(el: Element): string {
  const parts: string[] = [];
  let cur: Element | undefined = el;
  while (cur && parts.length < 12) {
    const tag = tagOf(cur);
    const id = attrOf(cur, 'id');
    if (id && SIMPLE_IDENT.test(id) && cur !== el) {
      parts.unshift('#' + id);
      break;
    }
    if (tag === 'html') {
      parts.unshift('html');
      break;
    }
    let part = tag;
    if (id && SIMPLE_IDENT.test(id)) part += '#' + id;
    else {
      const parent: Element | undefined = cur.parentElement || undefined;
      const self: Element = cur;
      if (parent) {
        const same = toArray(parent.children).filter((c) => tagOf(c) === tag);
        if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(self) + 1) + ')';
      }
    }
    parts.unshift(part);
    cur = cur.parentElement || undefined;
  }
  const s = parts.join(' > ');
  return s.length > SNIPPET_MAX_CHARS ? '...' + s.slice(s.length - (SNIPPET_MAX_CHARS - 3)) : s;
}

export function locationOf(el: Element): { selector: string; snippet: string } {
  return { selector: selectorOf(el), snippet: snippetOf(el) };
}

/** Text of the elements named by an aria-labelledby value. */
export function labelledByText(doc: Document, value: string | undefined): string {
  if (!value) return '';
  return squash(
    value
      .split(/\s+/)
      .filter((id) => !!id)
      .map((id) => {
        const t = doc.getElementById(id);
        return t ? t.textContent || '' : '';
      })
      .join(' ')
  );
}

/** Approximate accessible name from content: text plus alt text of images and titles of SVGs inside. */
export function contentName(el: Element): string {
  let text = squash(el.textContent);
  if (text) return text;
  const bits: string[] = [];
  toArray(el.querySelectorAll('img[alt], input[type="image" i][alt], area[alt]')).forEach((i) =>
    bits.push(attrOf(i, 'alt') || '')
  );
  toArray(el.querySelectorAll('svg')).forEach((s) => {
    bits.push(attrOf(s, 'aria-label') || '');
    const t = toArray(s.children).filter((c) => tagOf(c) === 'title')[0];
    if (t) bits.push(t.textContent || '');
  });
  text = squash(bits.join(' '));
  return text;
}

/** Approximate accessible name of an element (aria-labelledby, aria-label, content, title). */
export function accessibleName(doc: Document, el: Element): string {
  const lb = labelledByText(doc, attrOf(el, 'aria-labelledby'));
  if (lb) return lb;
  const al = squash(attrOf(el, 'aria-label'));
  if (al) return al;
  const c = contentName(el);
  if (c) return c;
  return squash(attrOf(el, 'title'));
}

/** True when the element or an ancestor is hidden with aria-hidden="true" or the hidden attribute. */
export function isHidden(el: Element): boolean {
  let cur: Element | null = el;
  while (cur) {
    if ((attrOf(cur, 'aria-hidden') || '').trim().toLowerCase() === 'true') return true;
    if (cur.hasAttribute('hidden')) return true;
    cur = cur.parentElement;
  }
  return false;
}

/** UTF-8 byte length without TextEncoder. */
export function utf8Bytes(s: string): number {
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        bytes += 4;
        i++;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

/** The longest prefix of s whose UTF-8 encoding fits in maxBytes (never splits a surrogate pair). */
export function utf8Prefix(s: string, maxBytes: number): string {
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    let n = c < 0x80 ? 1 : c < 0x800 ? 2 : 3;
    let step = 1;
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n = 4;
        step = 2;
      }
    }
    if (bytes + n > maxBytes) return s.slice(0, i);
    bytes += n;
    i += step - 1;
  }
  return s;
}
