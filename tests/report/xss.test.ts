import type { IAssessmentResult } from '../../src/contracts';
import { writeCsvReports, writeHtmlReport, writeJsonReport } from '../../src/engine/report';
import { HOSTILE_PAYLOADS, makeHostile, makeHostileFreeText } from './hostile';
import { loadSample, parseCsv } from './helpers';

const sample = loadSample();
const variants: Array<[string, IAssessmentResult]> = [];
for (let k = 0; k < HOSTILE_PAYLOADS.length; k++) {
  variants.push(['all strings, offset ' + k, makeHostile(sample, k)]);
  variants.push(['free text, offset ' + k, makeHostileFreeText(sample, k)]);
}

/** Elements that must never appear in the report, whatever the data. */
const FORBIDDEN_ELEMENTS =
  'script, iframe, frame, object, embed, img, svg, base, form, link, input, button, video, audio, source';

function checkHtml(html: string): void {
  // Raw markup checks.
  expect(html).not.toMatch(/<script/i);
  expect(html.indexOf('\u202e')).toBe(-1);
  expect(html.indexOf('\u0000')).toBe(-1);
  const tags = html.match(/<[^>]*>/g) || [];
  tags.forEach((t) => {
    expect(t).not.toMatch(/\son\w+\s*=/i);
    expect(t).not.toMatch(/javascript:/i);
  });

  // Parsed document checks (inert DOMParser).
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect(doc.querySelectorAll('script').length).toBe(0);
  expect(doc.querySelectorAll(FORBIDDEN_ELEMENTS).length).toBe(0);
  const all = doc.querySelectorAll('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    for (let j = 0; j < el.attributes.length; j++) {
      const a = el.attributes[j];
      expect(a.name.toLowerCase().indexOf('on')).not.toBe(0);
      if (a.name === 'href' || a.name === 'src') {
        expect(a.value.trim().toLowerCase()).not.toMatch(/^javascript:/);
        expect(a.value.charAt(0)).toBe('#');
      }
    }
  }
  // Only the report's own style block.
  expect(doc.querySelectorAll('style').length).toBe(1);
  expect(doc.querySelector('meta[http-equiv="Content-Security-Policy"]')).not.toBeNull();
  expect(doc.documentElement.getAttribute('lang')).toBe('en');
}

describe('reports with hostile strings in every field', () => {
  it.each(variants)('HTML report is inert (%s)', (_name, hostile) => {
    checkHtml(writeHtmlReport(hostile, { title: HOSTILE_PAYLOADS[0] }));
  });

  it('shows hostile markup as visible text, not markup', () => {
    const html = writeHtmlReport(makeHostileFreeText(sample, 0));
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const text = doc.body.textContent || '';
    expect(text).toContain('<script>alert(1)</script>');
    expect(text).toContain('"><img src=x onerror=alert(1)>');
    expect(text).toContain('[U+202E]');
  });

  it.each(variants)('CSV cells never start with a formula character (%s)', (_name, hostile) => {
    const files = writeCsvReports(hostile);
    Object.keys(files).forEach((name) => {
      const text = files[name];
      expect(text.charCodeAt(0)).toBe(0xfeff);
      expect(text.indexOf('\u0000')).toBe(-1);
      const rows = parseCsv(text);
      const width = rows[0].length;
      rows.forEach((row) => {
        expect(row.length).toBe(width);
        row.forEach((cell) => expect(cell).not.toMatch(/^[=+\-@\t\r]/));
      });
    });
  });

  it.each(variants)('JSON round-trips exactly (%s)', (_name, hostile) => {
    expect(JSON.parse(writeJsonReport(hostile))).toEqual(hostile);
  });
});
