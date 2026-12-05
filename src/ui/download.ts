/**
 * Client-side file download: Blob + object URL + a temporary anchor with a download attribute.
 * No network calls. The object URL is revoked straight after the click.
 */

export const MIME = {
  json: 'application/json;charset=utf-8',
  csv: 'text/csv;charset=utf-8',
  html: 'text/html;charset=utf-8'
} as const;

/** yyyy-mm-dd from a date (local time). */
export function dateStamp(date: Date): string {
  const pad = (n: number): string => (n < 10 ? '0' + n : String(n));
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

/** Keep file names to a safe character set. */
export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|-+$/g, '');
  return cleaned || 'report';
}

/** Insert the run date before the extension: worklist.csv -> classic-to-html-pages-worklist-2026-12-04.csv */
export function datedFileName(base: string, date: Date): string {
  const safe = safeFileName(base);
  const dot = safe.lastIndexOf('.');
  const stem = dot > 0 ? safe.substring(0, dot) : safe;
  const ext = dot > 0 ? safe.substring(dot) : '';
  return 'classic-to-html-pages-' + stem + '-' + dateStamp(date) + ext;
}

export function downloadText(
  fileName: string,
  text: string,
  mimeType: string,
  doc: Document = document
): void {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  doc.body.appendChild(a);
  try {
    a.click();
  } finally {
    doc.body.removeChild(a);
    // Revoke after the browser has started the download (immediate revocation can abort it).
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
