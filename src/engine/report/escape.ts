/**
 * Shared output escaping for every report (A6). All tenant-derived and page-derived strings are
 * untrusted: they pass through escapeHtml (HTML report) or escapeCsvCell (CSV reports).
 */

/** Bidirectional control characters (for example U+202E RIGHT-TO-LEFT OVERRIDE) that can disguise text. */
const BIDI_CONTROLS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
/** NUL and other C0 control characters except tab, line feed and carriage return, plus DEL. */
// eslint-disable-next-line no-control-regex
const C0_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function hex4(code: number): string {
  return ('0000' + code.toString(16).toUpperCase()).slice(-4);
}

/**
 * Removes NUL and other invisible control characters, and replaces bidirectional controls with a
 * visible marker such as [U+202E] so the text cannot be visually reordered.
 */
export function neutraliseText(value: string): string {
  return value.replace(C0_CONTROLS, '').replace(BIDI_CONTROLS, (ch) => '[U+' + hex4(ch.charCodeAt(0)) + ']');
}

/** Converts any value to display text; undefined and null become an empty string. */
export function toText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number') return isFinite(value) ? String(value) : '';
  return String(value);
}

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;'
};

/** Escapes text for HTML element content and quoted attribute values: & < > " ' and backtick. */
export function escapeHtml(value: unknown): string {
  return neutraliseText(toText(value)).replace(/[&<>"'`]/g, (ch) => HTML_ENTITIES[ch]);
}

/** Characters that make spreadsheet software treat a cell as a formula (CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * One RFC 4180 CSV cell. Strings that start with = + - @ tab or CR get a leading single quote so
 * spreadsheets show them as text; cells with comma, quote, CR or LF are quoted with quotes doubled.
 * Numbers and booleans are written as is.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number') return isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let s = neutraliseText(String(value));
  if (FORMULA_START.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

/** Byte order mark so Excel opens the UTF-8 CSV correctly. */
export const CSV_BOM = '\ufeff';
export const CSV_EOL = '\r\n';

/** Builds a CSV document: BOM, header row, data rows, CRLF after every record. */
export function toCsv(header: string[], rows: unknown[][]): string {
  const lines = [header.map(escapeCsvCell).join(',')];
  rows.forEach((r) => lines.push(r.map(escapeCsvCell).join(',')));
  return CSV_BOM + lines.join(CSV_EOL) + CSV_EOL;
}
