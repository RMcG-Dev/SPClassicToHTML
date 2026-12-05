/**
 * Static CSS reference extraction (@import and url()). Regex based on untrusted text; never applied to a document.
 */

export interface ICssReference {
  ref: string;
  role: 'css-import' | 'css-url' | 'font';
}

/** Replace comments with same-length blanks (indexOf scanning: linear on hostile input). */
function stripCssComments(css: string): string {
  let out = '';
  let pos = 0;
  for (;;) {
    const open = css.indexOf('/*', pos);
    if (open < 0) return out + css.slice(pos);
    const close = css.indexOf('*/', open + 2);
    const end = close < 0 ? css.length : close + 2;
    out += css.slice(pos, open) + new Array(end - open + 1).join(' ');
    if (close < 0) return out;
    pos = end;
  }
}

/** Case-insensitive indexOf over a pre-lowered copy. */
function findAll(lower: string, needle: string, from: number): number {
  return lower.indexOf(needle, from);
}

/** Character ranges [start, end) of @font-face blocks. */
function fontFaceRanges(css: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const re = /@font-face\s*\{/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css)) !== null) {
    const start = m.index;
    let depth = 0;
    let end = css.length;
    for (let i = m.index + m[0].length - 1; i < css.length; i++) {
      const c = css.charAt(i);
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    ranges.push([start, end]);
    re.lastIndex = end;
  }
  return ranges;
}

/** Maximum CSS characters analysed per <style> element or style attribute (bounds work on hostile input). */
export const MAX_CSS_CHARS = 256 * 1024;

function unquote(v: string): string {
  const t = v.trim();
  if (t.length >= 2 && (t[0] === '"' || t[0] === "'") && t[t.length - 1] === t[0])
    return t.slice(1, -1).trim();
  return t;
}

/**
 * Extract @import and url() references from CSS text (a <style> element or a style attribute).
 * Regexes are deliberately simple (no overlapping quantifiers) so hostile CSS runs in linear time;
 * quoting is handled in code. Input beyond MAX_CSS_CHARS is not analysed.
 */
export function extractCssReferences(cssText: string): ICssReference[] {
  const out: ICssReference[] = [];
  const css = stripCssComments(cssText.length > MAX_CSS_CHARS ? cssText.slice(0, MAX_CSS_CHARS) : cssText);
  const lower = css.toLowerCase();
  const importSpans: Array<[number, number]> = [];

  // @import statements: value runs to the next ';' (or the end). Each character is visited once.
  let pos = 0;
  for (;;) {
    const at = findAll(lower, '@import', pos);
    if (at < 0) break;
    const semi = css.indexOf(';', at);
    const end = semi < 0 ? css.length : semi + 1;
    let v = css.slice(at + 7, semi < 0 ? css.length : semi).trim();
    if (v.toLowerCase().indexOf('url(') === 0) {
      const close = v.indexOf(')');
      v = close > 0 ? v.slice(4, close) : '';
    } else if (v[0] === '"' || v[0] === "'") {
      const close = v.indexOf(v[0], 1);
      v = close > 0 ? v.slice(0, close + 1) : '';
    } else v = '';
    const ref = unquote(v);
    if (ref) out.push({ ref, role: 'css-import' });
    importSpans.push([at, end]);
    pos = end;
  }

  // url(...) references outside @import statements.
  const fonts = fontFaceRanges(css);
  pos = 0;
  let span = 0;
  let font = 0;
  for (;;) {
    const at = findAll(lower, 'url(', pos);
    if (at < 0) break;
    const close = css.indexOf(')', at + 4);
    if (close < 0) break; // unterminated: nothing further can close either
    pos = close + 1;
    // Spans are sorted and positions only increase, so advance cursors instead of rescanning.
    while (span < importSpans.length && importSpans[span][1] <= at) span++;
    if (span < importSpans.length && importSpans[span][0] <= at) continue;
    while (font < fonts.length && fonts[font][1] <= at) font++;
    const inFont = font < fonts.length && fonts[font][0] <= at;
    const ref = unquote(css.slice(at + 4, close));
    if (!ref) continue;
    out.push({ ref, role: inFont ? 'font' : 'css-url' });
  }
  return out;
}
