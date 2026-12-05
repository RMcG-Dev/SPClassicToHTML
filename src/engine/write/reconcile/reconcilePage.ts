/**
 * Reconciliation of one created page (WS-I): compares the source (classic page finding, plan and
 * the content that was meant to be written) with the page read back from SharePoint.
 *
 * Every value read back is untrusted (A6). Only reads are made: provider.getFileState for link and
 * image targets inside the allow-list. The checks never change anything.
 */
import type {
  AbsoluteUrl,
  ICanvasControl,
  ICanvasSection,
  ICanvasWebPartControl,
  IModernPageContent,
  IModernPageSnapshot,
  IReason,
  IReconciliationCheck,
  IReconciliationResult,
  IWaveItem,
  IWritableSharePointProvider,
  ReconcilePage,
  ReconciliationStatus
} from '../../../contracts';
import { hostOf, isWithinSite, originOf, tryParseUrl } from '../../shared';
import { countHeadings, linkTargets, splitAfterFirstBlock, tokenise, visibleText, firstHeadingText, type MarkupToken } from './markup';
import { CONVERSION_NOTES_HEADING, CONVERTED_FROM_PREFIX, METADATA_NOT_PRESERVED, RECONCILE_LABELS } from './strings';

/** Image web part (FINDINGS F-07, verified in the Graph supported list). */
export const IMAGE_WEB_PART_ID = 'd1d91016-032f-456d-98a4-721247c305e8';

/** At most this many link targets (and, separately, image sources) are checked per page. */
export const MAX_LINK_CHECKS = 50;

/** Text length tolerances (fraction of the original length). */
export const TEXT_PASS_TOLERANCE = 0.2;
export const TEXT_NOTE_TOLERANCE = 0.5;

/** File extensions treated as checkable file targets (anything else, such as a folder or site, is not checked). */
const FILE_EXTENSIONS = [
  'aspx', 'html', 'htm', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'one', 'vsdx', 'msg',
  'png', 'jpg', 'jpeg', 'gif', 'svg', 'bmp', 'webp', 'mp4', 'zip'
];

const MAX_NAME_LIST = 10;
const MAX_NAME_CHARS = 100;

// ---- page model helpers ---------------------------------------------------------------------

interface ITextControlInfo {
  sectionIndex: number;
  tokens: MarkupToken[];
  text: string;
}

function controlsOf(sections: ICanvasSection[] | undefined): Array<{ sectionIndex: number; control: ICanvasControl }> {
  const out: Array<{ sectionIndex: number; control: ICanvasControl }> = [];
  (sections || []).forEach((s, sectionIndex) =>
    ((s && s.columns) || []).forEach((c) => ((c && c.controls) || []).forEach((control) => control && out.push({ sectionIndex, control })))
  );
  return out;
}

function textControls(sections: ICanvasSection[] | undefined): ITextControlInfo[] {
  return controlsOf(sections)
    .filter((x) => x.control.type === 'text')
    .map((x) => {
      const tokens = tokenise(typeof (x.control as { html?: unknown }).html === 'string' ? (x.control as { html: string }).html : '');
      return { sectionIndex: x.sectionIndex, tokens, text: visibleText(tokens) };
    });
}

function webParts(sections: ICanvasSection[] | undefined): ICanvasWebPartControl[] {
  return controlsOf(sections)
    .map((x) => x.control)
    .filter((c): c is ICanvasWebPartControl => c.type === 'webpart');
}

function lower(v: unknown): string {
  return typeof v === 'string' ? v.toLowerCase() : '';
}

/**
 * The markers WS-H writes (documented contract between WS-H and WS-I):
 * - the "converted from" note is the first Text control whose visible text starts with
 *   "This page was converted from" (WS-H puts it first in the first one-column section);
 * - the conversion notes section is a section whose first Text control starts with a heading
 *   whose text starts with "Conversion notes" (WS-H adds it as the last section).
 */
interface IMarkers {
  note?: ITextControlInfo;
  notesSectionIndex?: number;
}

function findMarkers(texts: ITextControlInfo[]): IMarkers {
  const out: IMarkers = {};
  const prefix = CONVERTED_FROM_PREFIX.toLowerCase();
  out.note = texts.filter((t) => t.text.toLowerCase().indexOf(prefix) === 0)[0];
  const firstInSection: Record<number, ITextControlInfo> = {};
  texts.forEach((t) => {
    if (!firstInSection[t.sectionIndex]) firstInSection[t.sectionIndex] = t;
  });
  Object.keys(firstInSection).forEach((k) => {
    const t = firstInSection[Number(k)];
    if (firstHeadingText(t.tokens).toLowerCase().indexOf(CONVERSION_NOTES_HEADING.toLowerCase()) === 0) {
      out.notesSectionIndex = Math.max(out.notesSectionIndex === undefined ? -1 : out.notesSectionIndex, t.sectionIndex);
    }
  });
  return out;
}

/** Visible text length of the page body, excluding the "converted from" note and the conversion notes section. */
function bodyTextLength(texts: ITextControlInfo[], markers: IMarkers): number {
  const parts: string[] = [];
  texts.forEach((t) => {
    if (markers.notesSectionIndex !== undefined && t.sectionIndex === markers.notesSectionIndex) return;
    if (t === markers.note) {
      const rest = visibleText(splitAfterFirstBlock(t.tokens).rest);
      if (rest) parts.push(rest);
      return;
    }
    if (t.text) parts.push(t.text);
  });
  return parts.join(' ').length;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function clip(s: unknown): string {
  const t = typeof s === 'string' ? s : String(s);
  return t.length > MAX_NAME_CHARS ? t.slice(0, MAX_NAME_CHARS) + '...' : t;
}

function nameList(names: string[]): string {
  const shown = names.slice(0, MAX_NAME_LIST).map(clip);
  return shown.join(', ') + (names.length > MAX_NAME_LIST ? ' and ' + (names.length - MAX_NAME_LIST) + ' more' : '');
}

function check(id: string, outcome: IReconciliationCheck['outcome'], text: string, expected?: string | number, found?: string | number): IReconciliationCheck {
  const c: IReconciliationCheck = { id, label: RECONCILE_LABELS[id] || id, outcome, reason: { ruleId: id, text } };
  if (expected !== undefined) c.expected = expected;
  if (found !== undefined) c.found = found;
  return c;
}

/** any fail -> fail; any note -> pass-with-notes; else pass. */
export function overallStatus(checks: IReconciliationCheck[]): ReconciliationStatus {
  if (checks.some((c) => c.outcome === 'fail')) return 'fail';
  if (checks.some((c) => c.outcome === 'note')) return 'pass-with-notes';
  return 'pass';
}

// ---- target resolution ----------------------------------------------------------------------

type TargetClass =
  | { kind: 'check'; url: string; webUrl: string; serverRelativeUrl: string; key: string }
  | { kind: 'skip'; why: 'not-web' | 'off-tenant' | 'outside-allow-list' | 'not-a-file' };

function classifyTarget(
  raw: string,
  base: string,
  provider: IWritableSharePointProvider,
  tenantHosts: string[],
  fallbackWebUrl: string
): TargetClass {
  if (!raw || raw.charAt(0) === '#') return { kind: 'skip', why: 'not-web' };
  const u = tryParseUrl(raw, base);
  if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) return { kind: 'skip', why: 'not-web' };
  const host = u.hostname.toLowerCase();
  if (tenantHosts.map((h) => h.toLowerCase()).indexOf(host) < 0) return { kind: 'skip', why: 'off-tenant' };
  const abs = u.protocol + '//' + u.host + u.pathname;
  let allowed = false;
  try {
    allowed = provider.isAllowedTarget(abs);
  } catch {
    allowed = false;
  }
  if (!allowed) return { kind: 'skip', why: 'outside-allow-list' };
  const path = safeDecode(u.pathname);
  const last = path.split('/').pop() || '';
  const dot = last.lastIndexOf('.');
  const ext = dot > 0 ? last.slice(dot + 1).toLowerCase() : '';
  if (FILE_EXTENSIONS.indexOf(ext) < 0) return { kind: 'skip', why: 'not-a-file' };
  const site = provider.allowList.filter((s) => isWithinSite(abs, s)).sort((a, b) => b.length - a.length)[0];
  return { kind: 'check', url: abs, webUrl: site || fallbackWebUrl, serverRelativeUrl: path, key: abs.toLowerCase() };
}

// ---- checks ---------------------------------------------------------------------------------

function webPartCheck(intended: IModernPageContent, snapshot: IModernPageSnapshot): IReconciliationCheck {
  const count = (parts: ICanvasWebPartControl[]): { byId: Record<string, number>; names: Record<string, string> } => {
    const byId: Record<string, number> = {};
    const names: Record<string, string> = {};
    parts.forEach((p) => {
      const id = lower(p.webPartId);
      byId[id] = (byId[id] || 0) + 1;
      if (!names[id]) names[id] = typeof p.name === 'string' && p.name ? p.name : id;
    });
    return { byId, names };
  };
  const want = count(webParts(intended.sections));
  const got = count(webParts(snapshot.sections));
  const wantTotal = Object.keys(want.byId).reduce((a, k) => a + want.byId[k], 0);
  const gotTotal = Object.keys(got.byId).reduce((a, k) => a + got.byId[k], 0);
  const missing: string[] = [];
  Object.keys(want.byId).forEach((id) => {
    const short = want.byId[id] - (got.byId[id] || 0);
    if (short > 0) missing.push(want.names[id] + ' (' + short + ')');
  });
  const extra: string[] = [];
  Object.keys(got.byId).forEach((id) => {
    const more = got.byId[id] - (want.byId[id] || 0);
    if (more > 0) extra.push(got.names[id] + ' (' + more + ')');
  });
  const unrecognised = (snapshot.unrecognisedControls || []).filter((x) => typeof x === 'string');
  if (missing.length) {
    return check('REC-WEBPARTS', 'fail', 'Mapped web parts are missing from the new page: ' + nameList(missing) + '.', wantTotal, gotTotal);
  }
  if (extra.length || unrecognised.length) {
    const bits: string[] = [];
    if (extra.length) bits.push('the new page has web parts that were not in the plan: ' + nameList(extra));
    if (unrecognised.length) bits.push('some controls could not be recognised: ' + nameList(unrecognised));
    return check('REC-WEBPARTS', 'note', 'Every mapped web part is present, but ' + bits.join('; and ') + '.', wantTotal, gotTotal);
  }
  return check('REC-WEBPARTS', 'pass', 'Every mapped web part is present on the new page.', wantTotal, gotTotal);
}

function unmappedCheck(item: IWaveItem, markers: IMarkers): IReconciliationCheck {
  const n = (item.unmapped || []).length;
  if (n === 0) return check('REC-UNMAPPED', 'pass', 'Every item on the original page had an automatic mapping.', 0, 0);
  if (markers.notesSectionIndex !== undefined) {
    return check(
      'REC-UNMAPPED',
      'note',
      n + ' item(s) had no automatic mapping and need a person; they are listed in the "Conversion notes" section of the new page.',
      n,
      n
    );
  }
  return check(
    'REC-UNMAPPED',
    'note',
    n + ' item(s) had no automatic mapping and need a person, but the "Conversion notes" section was not found on the new page. Use the conversion report instead.',
    n,
    0
  );
}

async function linksCheck(
  snapshotTexts: ITextControlInfo[],
  snapshot: IModernPageSnapshot,
  base: string,
  input: { provider: IWritableSharePointProvider; tenantHosts: string[]; item: IWaveItem }
): Promise<IReconciliationCheck> {
  const raws: string[] = [];
  snapshotTexts.forEach((t) => linkTargets(t.tokens).forEach((h) => raws.push(h)));
  // Quick Links and similar web parts carry their links in serverProcessedContent.links.
  webParts(snapshot.sections).forEach((p) => {
    if (lower(p.webPartId) === IMAGE_WEB_PART_ID) return;
    const links = p.serverProcessedContent && p.serverProcessedContent.links;
    if (links && typeof links === 'object') {
      Object.keys(links).forEach((k) => typeof links[k] === 'string' && raws.push(links[k]));
    }
  });
  if (raws.length === 0) return check('REC-LINKS', 'pass', 'The new page has no links to check.', 0, 0);

  const seen: Record<string, boolean> = {};
  const toCheck: Array<Extract<TargetClass, { kind: 'check' }>> = [];
  let notChecked = 0;
  raws.forEach((raw) => {
    const t = classifyTarget(raw, base, input.provider, input.tenantHosts, input.item.targetWebUrl);
    if (t.kind === 'skip') {
      if (t.why !== 'not-web') notChecked++;
      return;
    }
    if (seen[t.key]) return;
    seen[t.key] = true;
    if (toCheck.length >= MAX_LINK_CHECKS) notChecked++;
    else toCheck.push(t);
  });

  let broken = 0;
  let unreadable = 0;
  const brokenUrls: string[] = [];
  for (const t of toCheck) {
    try {
      const state = await input.provider.getFileState(t.webUrl, t.serverRelativeUrl);
      if (!state || !state.exists) {
        broken++;
        brokenUrls.push(t.url);
      }
    } catch {
      unreadable++;
    }
  }
  const checked = toCheck.length - unreadable;
  const found = checked + ' checked, ' + (checked - broken) + ' resolve, ' + broken + ' broken, ' + (notChecked + unreadable) + ' not checked';
  const notCheckedText =
    notChecked + unreadable > 0
      ? ' ' + (notChecked + unreadable) + ' link(s) were not checked (outside the allow-list, outside this tenant, not a file, over the limit of ' + MAX_LINK_CHECKS + ' or not readable).'
      : '';
  if (checked > 0 && broken * 2 > checked) {
    return check('REC-LINKS', 'fail', 'More than half of the checked links do not resolve: ' + nameList(brokenUrls) + '.' + notCheckedText, raws.length, found);
  }
  if (broken > 0) {
    return check('REC-LINKS', 'note', broken + ' checked link(s) do not resolve: ' + nameList(brokenUrls) + '.' + notCheckedText, raws.length, found);
  }
  if (notCheckedText) return check('REC-LINKS', 'note', 'Every checked link resolves.' + notCheckedText, raws.length, found);
  return check('REC-LINKS', 'pass', 'Every link on the new page resolves.', raws.length, found);
}

function imageSourceOf(p: ICanvasWebPartControl): string {
  const props = (p.properties || {}) as Record<string, unknown>;
  if (typeof props.imageSource === 'string' && props.imageSource.trim()) return props.imageSource.trim();
  const sources = p.serverProcessedContent && p.serverProcessedContent.imageSources;
  if (sources && typeof sources.imageSource === 'string' && sources.imageSource.trim()) return sources.imageSource.trim();
  return '';
}

async function imagesCheck(
  snapshot: IModernPageSnapshot,
  base: string,
  input: { provider: IWritableSharePointProvider; tenantHosts: string[]; item: IWaveItem }
): Promise<IReconciliationCheck> {
  const images = webParts(snapshot.sections).filter((p) => lower(p.webPartId) === IMAGE_WEB_PART_ID);
  if (images.length === 0) return check('REC-IMAGES', 'pass', 'The new page has no Image web parts.', 0, 0);
  let noSource = 0;
  let missing = 0;
  let notChecked = 0;
  let ok = 0;
  const missingUrls: string[] = [];
  let checks = 0;
  for (const p of images) {
    const src = imageSourceOf(p);
    if (!src) {
      noSource++;
      continue;
    }
    const t = classifyTarget(src, base, input.provider, input.tenantHosts, input.item.targetWebUrl);
    if (t.kind === 'skip' || checks >= MAX_LINK_CHECKS) {
      notChecked++;
      continue;
    }
    checks++;
    try {
      const state = await input.provider.getFileState(t.webUrl, t.serverRelativeUrl);
      if (state && state.exists) ok++;
      else {
        missing++;
        missingUrls.push(t.url);
      }
    } catch {
      notChecked++;
    }
  }
  const found = ok + ' found, ' + (missing + noSource) + ' missing, ' + notChecked + ' not checked';
  if (noSource || missing) {
    const bits: string[] = [];
    if (noSource) bits.push(noSource + ' Image web part(s) have no image source');
    if (missing) bits.push(missing + ' image file(s) were not found: ' + nameList(missingUrls));
    return check('REC-IMAGES', 'fail', bits.join('; ') + '.', images.length, found);
  }
  if (notChecked) {
    return check('REC-IMAGES', 'note', notChecked + ' image source(s) are outside the allow-list or this tenant and were not checked.', images.length, found);
  }
  return check('REC-IMAGES', 'pass', 'Every image file was found.', images.length, found);
}

function ratioOutcome(expected: number, found: number): 'pass' | 'note' | 'fail' {
  const diff = Math.abs(found - expected) / Math.max(expected, 1);
  if (diff <= TEXT_PASS_TOLERANCE) return 'pass';
  if (diff <= TEXT_NOTE_TOLERANCE) return 'note';
  return 'fail';
}

function textCheck(item: IWaveItem, foundLength: number, intendedLength: number): IReconciliationCheck {
  const original = item.page && typeof item.page.textLength === 'number' && isFinite(item.page.textLength) ? item.page.textLength : undefined;
  if (original === undefined) {
    return check('REC-TEXT', 'note', 'The text length of the original page is not known, so it could not be compared.', undefined, foundLength);
  }
  const vsOriginal = ratioOutcome(original, foundLength);
  if (vsOriginal === 'pass') {
    return check('REC-TEXT', 'pass', 'The new page has about the same amount of text as the original (within 20%).', original, foundLength);
  }
  // Placeholders for unmapped items add text the original did not have: if the page matches
  // what was meant to be written, the difference comes from the plan, not from the save.
  if (ratioOutcome(intendedLength, foundLength) === 'pass') {
    return check(
      'REC-TEXT',
      'note',
      'The amount of text differs from the original by more than 20%, but matches the content that was written (placeholders and notes for unmapped items change the length).',
      original,
      foundLength
    );
  }
  if (vsOriginal === 'note') {
    return check('REC-TEXT', 'note', 'The amount of text differs from the original by between 20% and 50%. Please compare the pages.', original, foundLength);
  }
  return check('REC-TEXT', 'fail', 'The amount of text differs from the original by more than 50%. Please compare the pages.', original, foundLength);
}

function headingsCheck(intendedTexts: ITextControlInfo[], snapshotTexts: ITextControlInfo[]): IReconciliationCheck {
  const want = intendedTexts.reduce((a, t) => a + countHeadings(t.tokens), 0);
  const got = snapshotTexts.reduce((a, t) => a + countHeadings(t.tokens), 0);
  if (want === got) return check('REC-HEADINGS', 'pass', 'The new page has the planned number of headings (levels 2 to 4).', want, got);
  return check('REC-HEADINGS', 'note', 'The number of headings (levels 2 to 4) differs from the plan. Please check the page structure.', want, got);
}

function metadataCheck(item: IWaveItem, snapshot: IModernPageSnapshot): { check: IReconciliationCheck; metadata: IReconciliationResult['metadata'] } {
  const intended = typeof item.content.title === 'string' ? item.content.title.trim() : '';
  const found = typeof snapshot.title === 'string' ? snapshot.title.trim() : '';
  const titleCarried = !!intended && intended === found;
  const notes: IReason[] = [{ ruleId: 'REC-METADATA-D033', text: METADATA_NOT_PRESERVED }];
  if (!titleCarried) notes.unshift({ ruleId: 'REC-METADATA-TITLE', text: 'The page title was not carried over as planned.' });
  const c = titleCarried
    ? check('REC-METADATA', 'note', 'The title was carried over. ' + METADATA_NOT_PRESERVED, intended, found)
    : check('REC-METADATA', 'fail', 'The title of the new page does not match the planned title. ' + METADATA_NOT_PRESERVED, intended, found);
  return { check: c, metadata: { titleCarried, authorPreserved: false, createdPreserved: false, notes } };
}

function noteCheck(markers: IMarkers, sourceUrl: string): IReconciliationCheck {
  if (!markers.note) {
    return check('REC-NOTE', 'fail', 'The "converted from" note was not found on the new page.', sourceUrl, 'missing');
  }
  const haystack = safeDecode([markers.note.text].concat(linkTargets(markers.note.tokens)).join(' ')).toLowerCase();
  const needles = [sourceUrl, safeDecode(sourceUrl)].map((s) => s.toLowerCase()).filter((s) => !!s);
  if (needles.length && needles.some((s) => haystack.indexOf(s) >= 0)) {
    return check('REC-NOTE', 'pass', 'The "converted from" note is present and names the original page address.', sourceUrl, 'present');
  }
  return check('REC-NOTE', 'fail', 'The "converted from" note is present but does not contain the original page address.', sourceUrl, 'address missing');
}

function targetUrlOf(item: IWaveItem, snapshot: IModernPageSnapshot): AbsoluteUrl {
  const origin = originOf(item.targetWebUrl) || '';
  if (snapshot.state && snapshot.state.serverRelativeUrl && origin) return origin + snapshot.state.serverRelativeUrl;
  return origin + (item.targetFolderServerRelativeUrl || '').replace(/\/+$/, '') + '/' + item.targetFileName;
}

// ---- the seam -------------------------------------------------------------------------------

export const reconcilePage: ReconcilePage = async (input): Promise<IReconciliationResult> => {
  const { item, snapshot } = input;
  const sourceUrl = (item.page && item.page.location && item.page.location.pageUrl) || item.plan.sourcePageUrl;
  const targetUrl = targetUrlOf(item, snapshot);
  const tenantHosts = (input.tenantHosts || []).map((h) => h.toLowerCase());
  const base = hostOf(targetUrl) ? targetUrl : item.targetWebUrl;

  const exists = !!(snapshot && snapshot.state && snapshot.state.exists);
  if (!exists) {
    const checks = [check('REC-EXISTS', 'fail', 'The new page could not be found when it was read back.', 'exists', 'not found')];
    return {
      pageFindingId: item.page.id,
      sourceUrl,
      targetUrl,
      status: 'fail',
      checks,
      metadata: {
        titleCarried: false,
        authorPreserved: false,
        createdPreserved: false,
        notes: [{ ruleId: 'REC-METADATA-D033', text: METADATA_NOT_PRESERVED }]
      }
    };
  }

  const snapshotTexts = textControls(snapshot.sections);
  const intendedTexts = textControls(item.content.sections);
  const markers = findMarkers(snapshotTexts);
  const intendedMarkers = findMarkers(intendedTexts);
  const ctx = { provider: input.provider, tenantHosts, item };

  const meta = metadataCheck(item, snapshot);
  const checks: IReconciliationCheck[] = [
    check('REC-EXISTS', 'pass', 'The new page exists.', 'exists', 'exists'),
    webPartCheck(item.content, snapshot),
    unmappedCheck(item, markers),
    await linksCheck(snapshotTexts, snapshot, base, ctx),
    await imagesCheck(snapshot, base, ctx),
    textCheck(item, bodyTextLength(snapshotTexts, markers), bodyTextLength(intendedTexts, intendedMarkers)),
    headingsCheck(intendedTexts, snapshotTexts),
    meta.check,
    noteCheck(markers, sourceUrl)
  ];
  return {
    pageFindingId: item.page.id,
    sourceUrl,
    targetUrl,
    status: overallStatus(checks),
    checks,
    metadata: meta.metadata
  };
};
