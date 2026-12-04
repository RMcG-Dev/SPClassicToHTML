/** UTF-8 helpers shared by both providers so getFileText truncation is identical. */

function codePointByteLength(cp: number): number {
  if (cp < 0x80) return 1;
  if (cp < 0x800) return 2;
  if (cp < 0x10000) return 3;
  return 4;
}

/** Iterate code points of a string (ES5-safe; lone surrogates count as one code unit). */
function forEachCodePoint(text: string, visit: (cp: number, unitLength: number) => boolean): void {
  let i = 0;
  while (i < text.length) {
    const hi = text.charCodeAt(i);
    let cp = hi;
    let units = 1;
    if (hi >= 0xd800 && hi <= 0xdbff && i + 1 < text.length) {
      const lo = text.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        cp = (hi - 0xd800) * 0x400 + (lo - 0xdc00) + 0x10000;
        units = 2;
      }
    }
    if (!visit(cp, units)) return;
    i += units;
  }
}

/** Number of bytes the string occupies when encoded as UTF-8. */
export function utf8ByteLength(text: string): number {
  let total = 0;
  forEachCodePoint(text, (cp) => {
    total += codePointByteLength(cp);
    return true;
  });
  return total;
}

/** Cut a string so its UTF-8 encoding fits in maxBytes, never splitting a character. */
export function truncateUtf8(text: string, maxBytes: number): { text: string; truncated: boolean } {
  const limit = Math.max(0, Math.floor(maxBytes));
  let bytes = 0;
  let end = 0;
  let truncated = false;
  forEachCodePoint(text, (cp, units) => {
    const size = codePointByteLength(cp);
    if (bytes + size > limit) {
      truncated = true;
      return false;
    }
    bytes += size;
    end += units;
    return true;
  });
  return { text: truncated ? text.substring(0, end) : text, truncated };
}
