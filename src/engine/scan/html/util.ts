/** Small helpers for the HTML analyser. Pure functions. */

/** UTF-8 byte length of a string, without TextEncoder (not available in every host). */
export function utf8ByteLength(s: string): number {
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

/**
 * Parse a srcset attribute into URL candidates (HTML spec algorithm, simplified).
 * URLs end at whitespace; a trailing comma on a URL is removed; descriptors run to the next comma.
 */
export function parseSrcset(srcset: string): string[] {
  const urls: string[] = [];
  let i = 0;
  const n = srcset.length;
  const isSpace = (ch: string): boolean =>
    ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
  while (i < n) {
    while (i < n && (isSpace(srcset.charAt(i)) || srcset.charAt(i) === ',')) i++;
    if (i >= n) break;
    const start = i;
    while (i < n && !isSpace(srcset.charAt(i))) i++;
    let url = srcset.slice(start, i);
    let hadTrailingComma = false;
    while (url.length > 0 && url.charAt(url.length - 1) === ',') {
      url = url.slice(0, -1);
      hadTrailingComma = true;
    }
    if (url) urls.push(url);
    if (!hadTrailingComma) {
      // Skip descriptors up to the next comma, respecting parentheses.
      let depth = 0;
      while (i < n) {
        const ch = srcset.charAt(i);
        if (ch === '(') depth++;
        else if (ch === ')') depth = Math.max(0, depth - 1);
        else if (ch === ',' && depth === 0) break;
        i++;
      }
    }
  }
  return urls;
}

/** Parse the url part of a meta refresh content value, for example "5; url=https://x". */
export function parseMetaRefreshUrl(content: string): string | undefined {
  const m = /^\s*[\d.]*\s*[;,]?\s*(?:url\s*=\s*)?(['"]?)([^'"]*)\1\s*$/i.exec(content);
  if (!m) return undefined;
  const url = m[2].trim();
  return url || undefined;
}
