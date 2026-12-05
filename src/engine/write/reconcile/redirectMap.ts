/**
 * Redirect map (WS-I): old page address -> new page address for every converted page, and the
 * scanned pages whose links point at a converted page. No automatic redirects are created.
 */
import {
  CONTRACTS_VERSION,
  type BuildRedirectMap,
  type IClassicPageFinding,
  type IConversionRun,
  type IInboundLinkToUpdate,
  type IReason,
  type IRedirectMap,
  type IRedirectMapEntry,
  type IsoDateTime,
  type WriteRedirectMapCsv
} from '../../../contracts';
import { toCsv } from '../../report/escape';
import { tryParseUrl } from '../../shared';
import { NO_AUTOMATIC_REDIRECTS } from './strings';

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s.replace(/%20/gi, ' ');
  }
}

/**
 * Normalises a page address for matching: lower-case host and path (SharePoint addresses are
 * case-insensitive), fragment removed, percent-encoding decoded (so %20 equals a space), trailing
 * slash removed, and the query dropped except an ID parameter (blog posts are Post.aspx?ID=n).
 * Returns undefined for anything that is not an http(s) URL.
 */
export function normalisePageUrl(url: string): string | undefined {
  const u = tryParseUrl(typeof url === 'string' ? url.trim() : '');
  if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) return undefined;
  let id = '';
  u.searchParams.forEach((v, k) => {
    if (!id && k.toLowerCase() === 'id' && v) id = v.trim();
  });
  const path = safeDecode(u.pathname).replace(/\/+$/, '');
  return (u.protocol + '//' + u.host.toLowerCase() + path).toLowerCase() + (id ? '?id=' + id.toLowerCase() : '');
}

/** Entries for one run, in wave order then result order; first entry wins for a repeated old URL. */
export function redirectEntries(run: IConversionRun, now: IsoDateTime, waveId?: string): IRedirectMapEntry[] {
  const out: IRedirectMapEntry[] = [];
  const seen: Record<string, boolean> = {};
  ((run && run.waves) || []).forEach((w) => {
    if (waveId !== undefined && w.waveId !== waveId) return;
    (w.results || []).forEach((r) => {
      const include = r.status === 'created' || r.status === 'skipped-already-converted';
      const newUrl = (r.created && r.created.url) || r.targetUrl;
      if (!include || !newUrl || !r.sourceUrl) return;
      const k = normalisePageUrl(r.sourceUrl) || r.sourceUrl;
      if (seen[k]) return;
      seen[k] = true;
      out.push({
        oldUrl: r.sourceUrl,
        newUrl,
        pageFindingId: r.pageFindingId,
        runId: run.runId,
        waveId: w.waveId,
        createdAt: (r.created && r.created.createdAt) || w.finishedAt || w.startedAt || now
      });
    });
  });
  return out;
}

export const buildRedirectMap: BuildRedirectMap = (run: IConversionRun, scannedPages: IClassicPageFinding[], now: IsoDateTime): IRedirectMap => {
  const entries = redirectEntries(run, now);
  const byOld: Record<string, IRedirectMapEntry> = {};
  entries.forEach((e) => {
    const k = normalisePageUrl(e.oldUrl);
    if (k) byOld[k] = e;
  });

  const inboundLinks: IInboundLinkToUpdate[] = [];
  const seen: Record<string, boolean> = {};
  (scannedPages || []).forEach((p) => {
    const from = p && p.location && p.location.pageUrl;
    if (!from || !Array.isArray(p.outboundLinks)) return;
    const fromKey = normalisePageUrl(from);
    p.outboundLinks.forEach((link) => {
      const k = typeof link === 'string' ? normalisePageUrl(link) : undefined;
      if (!k || k === fromKey) return;
      const e = byOld[k];
      if (!e) return;
      const dedupe = p.id + '|' + k;
      if (seen[dedupe]) return;
      seen[dedupe] = true;
      inboundLinks.push({ fromPageUrl: from, fromPageFindingId: p.id, linksTo: link, replaceWith: e.newUrl });
    });
  });

  const notes: IReason[] = [
    { ruleId: 'REDIRECT-NONE', text: NO_AUTOMATIC_REDIRECTS },
    {
      ruleId: 'REDIRECT-COVERAGE',
      text:
        'Inbound links are found only in the authored content of the ' + (scannedPages || []).length +
        ' scanned classic page(s). Links in navigation, modern pages, documents, other sites and other systems are not included.'
    }
  ];
  return {
    schema: 'classic-to-html-pages/redirect-map',
    contractsVersion: CONTRACTS_VERSION,
    runId: run.runId,
    generatedAt: now,
    entries,
    inboundLinks,
    notes
  };
};

export const REDIRECT_CSV_HEADER = ['old_url', 'new_url', 'page_id', 'run_id', 'wave_id', 'created_at'];
export const INBOUND_CSV_HEADER = ['from_page_url', 'from_page_id', 'links_to', 'replace_with'];

/** Redirect entries as CSV (RFC 4180, CRLF, UTF-8 BOM, formula-injection safe). */
export const writeRedirectMapCsv: WriteRedirectMapCsv = (map: IRedirectMap): string =>
  toCsv(
    REDIRECT_CSV_HEADER,
    (map.entries || []).map((e) => [e.oldUrl, e.newUrl, e.pageFindingId, e.runId, e.waveId, e.createdAt])
  );

/** Inbound links to update, as CSV (same rules as writeRedirectMapCsv). */
export function writeInboundLinksCsv(map: IRedirectMap): string {
  return toCsv(
    INBOUND_CSV_HEADER,
    (map.inboundLinks || []).map((l) => [l.fromPageUrl, l.fromPageFindingId, l.linksTo, l.replaceWith])
  );
}

/** The redirect map as JSON: fixed key order (the contract order), 2-space indent. */
export function writeRedirectMapJson(map: IRedirectMap): string {
  const ordered: IRedirectMap = {
    schema: map.schema,
    contractsVersion: map.contractsVersion,
    runId: map.runId,
    generatedAt: map.generatedAt,
    entries: (map.entries || []).map((e) => ({
      oldUrl: e.oldUrl,
      newUrl: e.newUrl,
      pageFindingId: e.pageFindingId,
      runId: e.runId,
      waveId: e.waveId,
      createdAt: e.createdAt
    })),
    inboundLinks: (map.inboundLinks || []).map((l) => ({
      fromPageUrl: l.fromPageUrl,
      fromPageFindingId: l.fromPageFindingId,
      linksTo: l.linksTo,
      replaceWith: l.replaceWith
    })),
    notes: (map.notes || []).map((n) => ({ ruleId: n.ruleId, text: n.text }))
  };
  return JSON.stringify(ordered, undefined, 2);
}
