import type { IConversionRun } from '../../src/contracts';
import {
  NO_AUTOMATIC_REDIRECTS,
  RECONCILIATION_REPORT_CSP,
  buildRedirectMap,
  writeInboundLinksCsv,
  writeReconciliationReport,
  writeRedirectMapCsv
} from '../../src/engine/write/reconcile';
import { HOSTILE_PAYLOADS } from '../report/hostile';
import { parseCsv } from '../report/helpers';
import { loadPages, makeRun } from './helpers';

/** Keys whose values stay as built, so the report follows its normal paths (status-driven sections). */
const KEEP = ['status', 'outcome', 'waveId', 'kind'];

/** Deep copy with every string replaced by a hostile payload (rotating). keep=false replaces every string. */
function hostile<T>(value: T, offset: number, keep: boolean): T {
  let i = offset;
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === 'string') return keep && key && KEEP.indexOf(key) >= 0 ? v : HOSTILE_PAYLOADS[i++ % HOSTILE_PAYLOADS.length];
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      Object.keys(v as object).forEach((k) => (out[k] = walk((v as Record<string, unknown>)[k], k)));
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

const FORBIDDEN = 'script, iframe, frame, object, embed, img, svg, base, form, link, input, button, video, audio, source, meta[http-equiv="refresh"]';

function checkHtml(html: string): void {
  expect(html).not.toMatch(/<script/i);
  expect(html.indexOf('‮')).toBe(-1);
  expect(html.indexOf('\u0000')).toBe(-1);
  (html.match(/<[^>]*>/g) || []).forEach((t) => {
    expect(t).not.toMatch(/\son\w+\s*=/i);
    expect(t).not.toMatch(/javascript:/i);
  });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect(doc.querySelectorAll(FORBIDDEN).length).toBe(0);
  const all = doc.querySelectorAll('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    for (let j = 0; j < el.attributes.length; j++) {
      const a = el.attributes[j];
      expect(a.name.toLowerCase().indexOf('on')).not.toBe(0);
      if (a.name === 'href' || a.name === 'src') expect(a.value).toMatch(/^#page-\d+$/);
    }
  }
  expect(doc.querySelectorAll('style').length).toBe(1);
  expect(doc.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content')).toBe(RECONCILIATION_REPORT_CSP);
  expect(doc.documentElement.getAttribute('lang')).toBe('en');
}

describe('writeReconciliationReport', () => {
  let run: IConversionRun;
  beforeAll(async () => {
    run = await makeRun();
  });

  it('opens with the keep in-tenant label and a coverage statement, then pages, checks and redirects', () => {
    const html = writeReconciliationReport(run, 'wave-1');
    checkHtml(html);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const text = (doc.body.textContent || '').replace(/\s+/g, ' ');
    expect(text.indexOf('Keep in-tenant')).toBeLessThan(text.indexOf('What this report covers'));
    expect(text).toContain('Wave 1 of conversion run run-1 had 5 pages: 1 created, 1 skipped, 1 refused, 1 failed, 0 cancelled and 1 not started.');
    expect(text).toContain('Reconciliation of created pages: 0 passed, 1 passed with notes, 0 failed and 0 not checked.');
    expect(text).toContain(NO_AUTOMATIC_REDIRECTS);
    // Headings in order: one h1, then h2 sections, h3 per checked page.
    const headings = Array.from(doc.querySelectorAll('h1, h2, h3')).map((h) => h.tagName);
    expect(headings[0]).toBe('H1');
    expect(headings.filter((h) => h === 'H1')).toHaveLength(1);
    expect(headings.indexOf('H3')).toBeGreaterThan(headings.indexOf('H2'));
    // Tables have captions and header cells with scope.
    doc.querySelectorAll('table').forEach((t) => {
      expect(t.querySelector('caption')).not.toBeNull();
      t.querySelectorAll('th').forEach((th) => expect(['col', 'row']).toContain(th.getAttribute('scope')));
    });
    // URLs are text, never links.
    expect(doc.querySelectorAll('a[href^="http"]').length).toBe(0);
    expect(doc.querySelectorAll('a').length).toBe(1);
    expect(html).toMatchSnapshot();
  });

  it('reports a missing wave honestly', () => {
    const html = writeReconciliationReport(run, 'nope');
    checkHtml(html);
    expect(html).toContain('The wave nope was not found');
  });

  it('computes the summary when the wave has none, and handles an empty wave', () => {
    const empty: IConversionRun = { ...run, waves: [{ ...run.waves[0], results: [] }] };
    const html = writeReconciliationReport(empty, 'wave-1');
    checkHtml(html);
    expect(html).toContain('This wave created nothing');
    expect(html).toContain('This wave has no redirect entries.');
  });

  const variants: Array<[string, number, boolean]> = [];
  for (let k = 0; k < HOSTILE_PAYLOADS.length; k++) {
    variants.push(['statuses kept, offset ' + k, k, true]);
    variants.push(['every string, offset ' + k, k, false]);
  }

  it.each(variants)('is inert with hostile strings in every field (%s)', (_name, offset, keep) => {
    const h = hostile(run, offset, keep);
    const waveId = h.waves[0].waveId;
    checkHtml(writeReconciliationReport(h, waveId));
    checkHtml(writeReconciliationReport(h, HOSTILE_PAYLOADS[offset]));
  });

  it('shows hostile markup as visible text', () => {
    const h = hostile(run, 0, true);
    const doc = new DOMParser().parseFromString(writeReconciliationReport(h, 'wave-1'), 'text/html');
    const text = doc.body.textContent || '';
    expect(text).toContain('<script>alert(1)</script>');
    expect(text).toContain('"><img src=x onerror=alert(1)>');
    expect(text).toContain('[U+202E]');
  });

  it.each(variants)('redirect CSVs never start a cell with a formula character (%s)', (_name, offset, keep) => {
    const map = buildRedirectMap(hostile(run, offset, keep), hostile(loadPages(), offset, false), '2026-12-02T00:00:00Z');
    // Hostile links do not match converted pages, so also add hostile inbound rows directly.
    map.inboundLinks.push(hostile({ fromPageUrl: 'a', fromPageFindingId: 'b', linksTo: 'c', replaceWith: 'd' }, offset, false));
    [writeRedirectMapCsv(map), writeInboundLinksCsv(map)].forEach((csv) => {
      expect(csv.indexOf('\u0000')).toBe(-1);
      const rows = parseCsv(csv);
      rows.forEach((row) => {
        expect(row.length).toBe(rows[0].length);
        row.forEach((cell) => expect(cell).not.toMatch(/^[=+\-@\t\r]/));
      });
    });
  });
});
