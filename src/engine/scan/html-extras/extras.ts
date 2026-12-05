/**
 * Extras for the tenant-wide HTML page report (WS-N, D-043). Implements BuildHtmlReportExtras.
 *  - checked: per-page check summaries, matched to scanned pages by URL (latest check wins);
 *  - byCreator: pages grouped by author (personal data, A10: keep in-tenant);
 *  - willNotRender: pages with something the HTML page sandbox is expected to block, with plain reasons.
 * Pure: no I/O. All page data is untrusted and is escaped by the writers.
 */
import type {
  AbsoluteUrl,
  BuildHtmlReportExtras,
  IHtmlCheckReport,
  IHtmlPageCheckSummary,
  IHtmlPageFinding,
  IHtmlReportExtras,
  IReason
} from '../../../contracts';
import { HTML_PAGE_MAX_BYTES } from '../../shared/constants';

export const UNKNOWN_CREATOR = 'Unknown';

/** Address of a scanned page: its page URL, or web URL plus file name. */
export function pageAddress(p: IHtmlPageFinding): AbsoluteUrl {
  if (p.location.pageUrl) return p.location.pageUrl;
  const web = (p.location.webUrl || '').replace(/\/+$/, '');
  return web + '/SitePages/' + p.fileName;
}

/** Comparison key for URLs: trimmed, lower-case, no trailing slash, no fragment. */
export function urlKey(u: string | undefined): string {
  return (u || '').trim().replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase();
}

function plural(n: number, one: string, many: string): string {
  return n + ' ' + (n === 1 ? one : many);
}

/** Plain reasons why a page is expected not to render correctly in the HTML page sandbox. */
export function willNotRenderReasons(p: IHtmlPageFinding): IReason[] {
  const reasons: IReason[] = [];
  const deps = p.dependencies || [];
  const patterns = p.patterns || [];
  const externalScripts = deps.filter((d) => d.kind === 'script' && d.originClass !== 'same-tenant');
  if (externalScripts.length) {
    reasons.push({
      ruleId: 'WNR-EXTERNAL-SCRIPT',
      text: 'Loads ' + plural(externalScripts.length, 'script', 'scripts') + ' from other addresses with <script src>; HTML pages do not load them, so features built on them stop working.'
    });
  }
  const tenantScripts = deps.filter((d) => d.kind === 'script' && d.originClass === 'same-tenant');
  if (tenantScripts.length) {
    reasons.push({
      ruleId: 'WNR-TENANT-SCRIPT',
      text: 'Loads ' + plural(tenantScripts.length, 'script file', 'script files') + ' from this tenant with <script src>; these are reported to be blocked as well (not yet confirmed by Microsoft).'
    });
  }
  const otherBlocked = deps.filter((d) => d.sandboxIncompatible && d.kind !== 'script');
  if (otherBlocked.length) {
    const kinds = otherBlocked.map((d) => d.kind).filter((k, i, a) => a.indexOf(k) === i);
    reasons.push({
      ruleId: 'WNR-BLOCKED-DEPENDENCY',
      text: 'Uses ' + plural(otherBlocked.length, 'reference', 'references') + ' that the sandbox blocks (' + kinds.join(', ') + ').'
    });
  }
  const count = (kinds: string[]): number => patterns.filter((x) => kinds.indexOf(x.kind) >= 0).reduce((n, x) => n + x.count, 0);
  const network = count(['fetch', 'xhr', 'websocket']);
  if (network) {
    reasons.push({
      ruleId: 'WNR-NETWORK',
      text: 'Makes network calls from script (fetch, XMLHttpRequest or WebSocket, ' + network + ' found); HTML pages block outbound calls, so that data will not load.'
    });
  }
  const storage = count(['local-storage']);
  if (storage) {
    reasons.push({
      ruleId: 'WNR-LOCAL-STORAGE',
      text: 'Uses localStorage (' + storage + ' found); the sandbox cannot access it, so saved settings or state will not work.'
    });
  }
  const evalCount = count(['eval', 'new-function']);
  if (evalCount) {
    reasons.push({
      ruleId: 'WNR-EVAL',
      text: 'Builds code from text (eval, new Function or string timers, ' + evalCount + ' found). This often loads code from elsewhere; check the page on a test site.'
    });
  }
  if (p.overSizeCap || (typeof p.sizeBytes === 'number' && p.sizeBytes > HTML_PAGE_MAX_BYTES)) {
    reasons.push({ ruleId: 'WNR-OVERSIZE', text: 'The file is larger than the 10 MB limit for HTML pages.' });
  }
  return reasons;
}

export const buildHtmlReportExtras: BuildHtmlReportExtras = (
  htmlPages: IHtmlPageFinding[],
  checks: IHtmlCheckReport[]
): IHtmlReportExtras => {
  const pages = htmlPages || [];
  // ---- checked: latest check per URL, matched to scanned pages ----
  const latest: Record<string, IHtmlCheckReport> = {};
  (checks || []).forEach((c) => {
    const key = urlKey(c && c.subject ? c.subject.url : undefined);
    if (!key) return;
    const prev = latest[key];
    if (!prev || String(c.generatedAt) > String(prev.generatedAt)) latest[key] = c;
  });
  const checked: IHtmlPageCheckSummary[] = [];
  const done: Record<string, boolean> = {};
  pages.forEach((p) => {
    const addr = pageAddress(p);
    const key = urlKey(addr);
    const c = latest[key];
    if (!c || done[key]) return;
    done[key] = true;
    checked.push({
      pageUrl: addr,
      checkedAt: c.generatedAt,
      accessibility: { ...c.summary.accessibility },
      brand: { ...c.summary.brand }
    });
  });

  // ---- byCreator ----
  const groups: Record<string, AbsoluteUrl[]> = {};
  pages.forEach((p) => {
    const a = p.author;
    const name = ((a && (a.displayName || a.login)) || '').trim() || UNKNOWN_CREATOR;
    (groups[name] = groups[name] || []).push(pageAddress(p));
  });
  const byCreator = Object.keys(groups)
    .sort((x, y) => {
      if (x === UNKNOWN_CREATOR) return 1;
      if (y === UNKNOWN_CREATOR) return -1;
      const a = x.toLowerCase();
      const b = y.toLowerCase();
      return a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0;
    })
    .map((creator) => ({ creator, pageUrls: groups[creator] }));

  // ---- willNotRender ----
  const willNotRender: IHtmlReportExtras['willNotRender'] = [];
  pages.forEach((p) => {
    const reasons = willNotRenderReasons(p);
    if (reasons.length) willNotRender.push({ pageUrl: pageAddress(p), reasons });
  });

  return { checked, byCreator, willNotRender };
};
