/**
 * Deterministic ids (shared by all scanners so findings de-duplicate across resumes).
 * FNV-1a 32-bit hash, hex. Not cryptographic; used for stable identifiers only.
 */
export function stableHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ('00000000' + h.toString(16)).slice(-8);
}

/** makeFindingId('classic-page', url) -> 'classic-page:1a2b3c4d'. Extra parts disambiguate (for example a web part id). */
export function makeFindingId(kind: string, ...parts: Array<string | number | undefined>): string {
  const key = parts
    .filter((p) => p !== undefined)
    .map((p) => String(p).toLowerCase())
    .join('|');
  return kind + ':' + stableHash(key);
}
