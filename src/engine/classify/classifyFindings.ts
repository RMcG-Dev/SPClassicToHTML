/**
 * classifyFindings (WS-B): turns findings into work items with a disposition, plain-language
 * reasons (stable rule ids from rules.ts) and a complexity. Pure and deterministic.
 */
import type {
  ClassifyFindings,
  Disposition,
  IClassicPageFinding,
  IClassificationInput,
  IHtmlPageFinding,
  IPublishingSiteFinding,
  IReason,
  IScriptCustomisationFinding,
  IWorkItem
} from '../../contracts';
import { classifyDataFile, classifySharePointEndpoint } from '../scan/classic/dataSources';
import {
  DISPOSITION_RANK,
  FURNITURE_WEB_PARTS,
  LARGE_PAGE_IMAGES,
  LARGE_PAGE_TEXT_LENGTH,
  LARGE_PAGE_WEB_PARTS,
  MAPPABLE_WEB_PARTS,
  PUBLISHING_LAYOUTS_MODERATE_MAX,
  PUBLISHING_LAYOUTS_SIMPLE_MAX,
  PUBLISHING_PAGES_MODERATE_MAX,
  PUBLISHING_PAGES_SIMPLE_MAX,
  RULE,
  ruleById,
  SCRIPT_COUNT_MODERATE_MAX,
  SCRIPT_LENGTH_MODERATE_MAX,
  SCRIPT_LENGTH_SIMPLE_MAX,
  TEXT_LENGTH_MODERATE_MAX,
  TEXT_LENGTH_SIMPLE_MAX,
  WEB_PARTS_MODERATE_MAX,
  WEB_PARTS_SIMPLE_MAX
} from './rules';
import { OOB_PAGE_LAYOUTS } from '../scan/classic/constants';
import { pageLinkKey } from '../scan/classic/origin';

type Complexity = IWorkItem['complexity'];
const LEVELS: Complexity[] = ['simple', 'moderate', 'complex'];

interface IHit {
  ruleId: string;
  disposition: Disposition;
  /** Optional extra detail appended to the rule text. */
  detail?: string;
}

function hit(ruleId: string, detail?: string): IHit {
  return { ruleId, disposition: ruleById(ruleId).disposition, detail };
}

function toReason(h: IHit): IReason {
  return { ruleId: h.ruleId, text: ruleById(h.ruleId).text + (h.detail ? ' ' + h.detail : '') };
}

/** Pick the most demanding hit; reasons list the decider first, then the rest by rank (stable). */
function decide(hits: IHit[]): { disposition: Disposition; reasons: IReason[] } {
  const ordered = hits
    .map((h, i) => ({ h, i }))
    .sort((a, b) => DISPOSITION_RANK[b.h.disposition] - DISPOSITION_RANK[a.h.disposition] || a.i - b.i)
    .map((x) => x.h);
  const reasons: IReason[] = [];
  const seen: { [k: string]: boolean } = {};
  ordered.forEach((h) => {
    const key = h.ruleId + '|' + (h.detail || '');
    if (seen[key]) return;
    seen[key] = true;
    reasons.push(toReason(h));
  });
  return { disposition: ordered[0].disposition, reasons };
}

/** Script rule for one script finding. */
export function scriptRule(s: IScriptCustomisationFinding): IHit {
  const p = s.profile;
  if (p.kind === 'external-service') return hit(RULE.SCRIPT_EXTERNAL, p.externalHosts.length ? 'Outside hosts: ' + p.externalHosts.join(', ') + '.' : undefined);
  if (p.kind === 'third-party-library') return hit(RULE.SCRIPT_THIRD_PARTY, p.thirdPartyLibraries.length ? 'Libraries: ' + p.thirdPartyLibraries.join(', ') + '.' : undefined);
  if (p.kind === 'sharepoint-data') {
    if (p.sharePointDataScope === 'csom') return hit(RULE.SCRIPT_SP_CSOM);
    if (p.sharePointDataScope === 'lists-only') return hit(RULE.SCRIPT_SP_LISTS);
    return hit(RULE.SCRIPT_SP_BROADER);
  }
  if (p.kind === 'unknown') return hit(RULE.SCRIPT_UNKNOWN);
  if (s.carrier === 'CustomMasterPage') return hit(RULE.SCRIPT_MASTER);
  return hit(RULE.SCRIPT_STATIC);
}

/** Names of the list / Excel / CSV data sources used by lists-only scripts. */
export function dataSourceNames(scripts: IScriptCustomisationFinding[]): string[] {
  const names: string[] = [];
  scripts.forEach((s) => {
    if (s.profile.kind !== 'sharepoint-data' || s.profile.sharePointDataScope !== 'lists-only') return;
    s.dependencies.forEach((d) => {
      if (d.originClass !== 'same-tenant') return;
      const c = classifySharePointEndpoint(d.reference) || classifyDataFile(d.reference);
      if (c && c.scope !== 'broader' && c.sourceName && names.indexOf(c.sourceName) < 0) names.push(c.sourceName);
    });
  });
  return names;
}

function dataSourceNote(scripts: IScriptCustomisationFinding[]): string | undefined {
  if (!scripts.some((s) => s.profile.kind === 'sharepoint-data' && s.profile.sharePointDataScope === 'lists-only')) return undefined;
  const names = dataSourceNames(scripts);
  if (names.length) return 'Live data from ' + names.join(', ') + '. Re-point to the HTML page list or Excel data connection.';
  return 'Live data from SharePoint lists or Excel; the source names are built at run time and should be confirmed during conversion.';
}

function level(value: number, simpleMax: number, moderateMax: number): number {
  return value <= simpleMax ? 0 : value <= moderateMax ? 1 : 2;
}

function scriptLevel(scripts: IScriptCustomisationFinding[]): number {
  if (!scripts.length) return 0;
  const total = scripts.reduce((n, s) => n + (s.scriptLength || 0), 0);
  if (scripts.length <= 1 && total <= SCRIPT_LENGTH_SIMPLE_MAX) return 0;
  if (scripts.length <= SCRIPT_COUNT_MODERATE_MAX && total <= SCRIPT_LENGTH_MODERATE_MAX) return 1;
  return 2;
}

function typeKey(t: string): string {
  return t.split(',')[0].trim().split('.').pop()!.toLowerCase();
}

function isUnmappable(t: string): boolean {
  return MAPPABLE_WEB_PARTS.indexOf(typeKey(t)) < 0;
}

/**
 * F3: an empty page is retired only when nothing points to it. The site's home page, a page in the
 * site's navigation or a page linked from other scanned pages goes to ManualReview instead.
 */
function emptyPageHits(page: IClassicPageFinding, inboundLinks: number): IHit[] {
  const keep: IHit[] = [];
  if (page.isWelcomePage === true) keep.push(hit(RULE.PAGE_EMPTY_DEFAULT));
  if (page.inSiteNavigation === true) keep.push(hit(RULE.PAGE_EMPTY_NAV));
  if (inboundLinks > 0) keep.push(hit(RULE.PAGE_EMPTY_LINKED, 'Linked from ' + inboundLinks + ' other page(s).'));
  if (keep.length) return keep;
  const retire = [hit(RULE.PAGE_EMPTY)];
  if (page.inSiteNavigation === undefined) retire.push(hit(RULE.PAGE_EMPTY_NAV_UNKNOWN));
  return retire;
}

/**
 * F3: number of OTHER classic pages whose outbound links point at each page, keyed by page id.
 * Addresses are compared with pageLinkKey (case-insensitive, fragment and query dropped except a
 * blog post id, %20 decoded).
 */
export function inboundLinkCounts(pages: IClassicPageFinding[]): { [pageId: string]: number } {
  const byKey: { [key: string]: string[] } = {};
  pages.forEach((p) => {
    const k = p.location.pageUrl ? pageLinkKey(p.location.pageUrl) : undefined;
    if (k) (byKey[k] = byKey[k] || []).push(p.id);
  });
  const sources: { [pageId: string]: { [sourceId: string]: boolean } } = {};
  pages.forEach((src) => {
    (src.outboundLinks || []).forEach((link) => {
      const k = typeof link === 'string' ? pageLinkKey(link) : undefined;
      if (!k || !byKey[k]) return;
      byKey[k].forEach((target) => {
        if (target === src.id) return;
        (sources[target] = sources[target] || {})[src.id] = true;
      });
    });
  });
  const counts: { [pageId: string]: number } = {};
  Object.keys(sources).forEach((id) => {
    counts[id] = Object.keys(sources[id]).length;
  });
  return counts;
}

function isCustomLayout(page: IClassicPageFinding): boolean {
  const n = page.pageLayout && page.pageLayout.name;
  return !!n && OOB_PAGE_LAYOUTS.indexOf(n.toLowerCase()) < 0;
}

/**
 * Classify one classic page with its script findings. inboundLinks (F3) is the number of other
 * scanned classic pages whose content links to this page (0 or omitted when none or unknown).
 */
export function classifyClassicPage(page: IClassicPageFinding, scripts: IScriptCustomisationFinding[], inboundLinks?: number): IWorkItem {
  const hits: IHit[] = scripts.map(scriptRule);
  const contentParts = page.webParts.filter((w) => FURNITURE_WEB_PARTS.indexOf(typeKey(w.typeName)) < 0);
  const unmappable = page.webParts.filter((w) => isUnmappable(w.typeName));
  const text = page.textLength || 0;
  const images = page.imageCount || 0;
  const links = page.linkCount || 0;
  const large = text > LARGE_PAGE_TEXT_LENGTH || page.webParts.length > LARGE_PAGE_WEB_PARTS || images > LARGE_PAGE_IMAGES;
  const empty = scripts.length === 0 && contentParts.length === 0 && text === 0 && images === 0 && links === 0;

  if (page.pageType === 'AspxPage') hits.push(hit(RULE.PAGE_ASPX));
  else if (page.pageType === 'DelveBlogPage') hits.push(hit(RULE.PAGE_DELVE));
  else if (empty) emptyPageHits(page, inboundLinks || 0).forEach((h) => hits.push(h));
  else {
    if (page.pageType === 'PublishingPage') {
      hits.push(hit(RULE.PAGE_PUBLISHING, page.pageLayout && page.pageLayout.name ? 'Layout: ' + page.pageLayout.name + '.' : undefined));
      if (isCustomLayout(page)) hits.push(hit(RULE.PAGE_PUBLISHING_CUSTOM_LAYOUT));
    } else if (page.pageType === 'BlogPage') hits.push(hit(RULE.PAGE_BLOG));
    if (unmappable.length) {
      const names: string[] = [];
      unmappable.forEach((w) => {
        if (names.indexOf(w.typeName) < 0) names.push(w.typeName);
      });
      hits.push(hit(RULE.PAGE_UNMAPPABLE, 'Web parts: ' + names.join(', ') + '.'));
    }
    if (large) hits.push(hit(RULE.PAGE_LARGE));
    if (page.pageType === 'WikiPage') hits.push(hit(RULE.PAGE_WIKI_SIMPLE));
    if (page.pageType === 'WebPartPage') hits.push(hit(RULE.PAGE_WEBPART_SIMPLE));
  }
  const d = decide(hits);

  let lvl = Math.max(level(page.webParts.length, WEB_PARTS_SIMPLE_MAX, WEB_PARTS_MODERATE_MAX), scriptLevel(scripts), level(text, TEXT_LENGTH_SIMPLE_MAX, TEXT_LENGTH_MODERATE_MAX));
  if (unmappable.length || isCustomLayout(page) || page.pageType === 'AspxPage') lvl = Math.max(lvl, 1);
  if (d.disposition === 'Retire') lvl = 0;

  const item: IWorkItem = {
    id: 'wi-' + page.id,
    subject: 'classic-page',
    findingIds: [page.id].concat(scripts.map((s) => s.id)),
    siteUrl: page.location.siteUrl,
    pageUrl: page.location.pageUrl,
    title: page.title || page.location.serverRelativeUrl || page.location.pageUrl || page.id,
    disposition: d.disposition,
    reasons: d.reasons,
    complexity: LEVELS[lvl]
  };
  if (d.disposition === 'HtmlPageCandidate') {
    const note = dataSourceNote(scripts);
    if (note) item.dataSourceNote = note;
  }
  return item;
}

export function classifyPublishingSite(site: IPublishingSiteFinding, extraScripts: IScriptCustomisationFinding[]): IWorkItem {
  const hits: IHit[] = [hit(RULE.PUB_SITE, site.webTemplate ? 'Template: ' + site.webTemplate + '.' : undefined)];
  if (site.customMasterPage) hits.push(hit(RULE.PUB_SITE_CUSTOM_MASTER));
  const d = decide(hits);
  const pages = site.publishingPageCount || 0;
  const layouts = site.pageLayoutsInUse.length;
  let lvl = pages <= PUBLISHING_PAGES_SIMPLE_MAX && layouts <= PUBLISHING_LAYOUTS_SIMPLE_MAX ? 0 : pages <= PUBLISHING_PAGES_MODERATE_MAX && layouts <= PUBLISHING_LAYOUTS_MODERATE_MAX ? 1 : 2;
  if (site.customMasterPage || site.pageLayoutsInUse.some((l) => OOB_PAGE_LAYOUTS.indexOf(l.toLowerCase()) < 0)) lvl = Math.max(lvl, 1);
  return {
    id: 'wi-' + site.id,
    subject: 'publishing-site',
    findingIds: [site.id].concat(extraScripts.map((s) => s.id)),
    siteUrl: site.location.siteUrl,
    pageUrl: site.location.webUrl,
    title: 'Publishing site ' + site.location.webUrl,
    disposition: d.disposition,
    reasons: d.reasons,
    complexity: LEVELS[lvl]
  };
}

export function classifyHtmlPage(page: IHtmlPageFinding): IWorkItem | undefined {
  if (page.risk === 'low') return undefined;
  const ruleId = page.risk === 'high' ? RULE.HTML_RISK_HIGH : RULE.HTML_RISK_MEDIUM;
  const reasons: IReason[] = [toReason(hit(ruleId))].concat(page.riskReasons);
  return {
    id: 'wi-' + page.id,
    subject: 'html-page',
    findingIds: [page.id],
    siteUrl: page.location.siteUrl,
    pageUrl: page.location.pageUrl,
    title: page.title || page.fileName,
    disposition: 'ManualReview',
    reasons,
    complexity: page.risk === 'high' ? 'complex' : 'moderate'
  };
}

/** Script finding not attached to any classic page in the input (for example a custom master page). */
export function classifyStandaloneScript(s: IScriptCustomisationFinding): IWorkItem {
  const d = decide([scriptRule(s)]);
  return {
    id: 'wi-' + s.id,
    subject: 'script-customisation',
    findingIds: [s.id],
    siteUrl: s.location.siteUrl,
    pageUrl: s.location.pageUrl || s.location.webUrl,
    title: (s.carrier === 'CustomMasterPage' ? 'Custom master page script ' : s.carrier + ' script ') + (s.location.pageUrl || s.location.webUrl),
    disposition: d.disposition,
    reasons: d.reasons,
    complexity: LEVELS[Math.max(1, scriptLevel([s]))]
  };
}

function norm(u: string | undefined): string {
  return (u || '').toLowerCase().replace(/\/+$/, '');
}

export const classifyFindings: ClassifyFindings = (input: IClassificationInput): IWorkItem[] => {
  const items: IWorkItem[] = [];
  const pageIds: { [id: string]: boolean } = {};
  input.classicPages.forEach((p) => {
    pageIds[p.id] = true;
  });
  const byPage: { [id: string]: IScriptCustomisationFinding[] } = {};
  const orphans: IScriptCustomisationFinding[] = [];
  input.scriptCustomisations.forEach((s) => {
    if (s.pageFindingId && pageIds[s.pageFindingId]) {
      (byPage[s.pageFindingId] = byPage[s.pageFindingId] || []).push(s);
    } else orphans.push(s);
  });

  const inbound = inboundLinkCounts(input.classicPages);
  input.classicPages.forEach((p) => items.push(classifyClassicPage(p, byPage[p.id] || [], inbound[p.id] || 0)));

  const attached: { [id: string]: boolean } = {};
  input.publishingSites.forEach((site) => {
    const extra = orphans.filter((s) => s.carrier === 'CustomMasterPage' && norm(s.location.webUrl) === norm(site.location.webUrl));
    extra.forEach((s) => {
      attached[s.id] = true;
    });
    items.push(classifyPublishingSite(site, extra));
  });
  orphans.forEach((s) => {
    if (!attached[s.id]) items.push(classifyStandaloneScript(s));
  });

  input.htmlPages.forEach((h) => {
    const wi = classifyHtmlPage(h);
    if (wi) items.push(wi);
  });
  return items;
};
