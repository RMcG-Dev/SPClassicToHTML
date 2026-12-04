/**
 * Static CSS reference extraction (@import and url()). Regex based on untrusted text; never applied to a document.
 */

export interface ICssReference {
  ref: string;
  role: 'css-import' | 'css-url' | 'font';
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, ' ');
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

function inRanges(pos: number, ranges: Array<[number, number]>): boolean {
  for (let i = 0; i < ranges.length; i++) {
    if (pos >= ranges[i][0] && pos < ranges[i][1]) return true;
  }
  return false;
}

/** Extract @import and url() references from CSS text (a <style> element or a style attribute). */
export function extractCssReferences(cssText: string): ICssReference[] {
  const out: ICssReference[] = [];
  let css = stripCssComments(cssText);

  const importRe = /@import\s+(?:url\(\s*(['"]?)([^'")]*)\1\s*\)|(['"])([^'"]*)\3)[^;]*;?/gi;
  let m: RegExpExecArray | null;
  while ((m = importRe.exec(css)) !== null) {
    const ref = m[2] !== undefined ? m[2] : m[4];
    if (ref) out.push({ ref: ref.trim(), role: 'css-import' });
  }
  // Blank out @import statements so their url() is not counted twice (same length keeps offsets).
  css = css.replace(importRe, (s) => new Array(s.length + 1).join(' '));

  const fonts = fontFaceRanges(css);
  const urlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]*))\s*\)/gi;
  while ((m = urlRe.exec(css)) !== null) {
    const ref = m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3];
    if (!ref || !ref.trim()) continue;
    out.push({ ref: ref.trim(), role: inRanges(m.index, fonts) ? 'font' : 'css-url' });
  }
  return out;
}
