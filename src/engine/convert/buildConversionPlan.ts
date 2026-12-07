/**
 * Dry-run conversion plan (R1-4). Pure function over findings: no tenant I/O, no provider,
 * no writes. Round 2 creates the modern page next to the original and never overwrites it.
 */
import type {
  BuildConversionPlan,
  Disposition,
  IClassicPageFinding,
  IConversionPlan,
  IPlannedSection,
  IPlannedWebPart,
  IReason,
  IScriptCustomisationFinding,
  IWebPartInstance,
  IWorkItem,
  ModernSectionLayout
} from '../../contracts';
import { makeFindingId } from '../../contracts/ids';
import {
  BLOG_BODY_SOURCE,
  CONTENT_EDITOR_KEY,
  PUBLISHING_CONTENT_SOURCE,
  SCRIPT_EDITOR_KEY,
  SCRIPT_TARGETS,
  WIKI_TEXT_SOURCE,
  WEB_PART_MAPPINGS,
  normaliseWebPartType
} from './mappings';
import {
  ISectionSkeleton,
  LAYOUT_COLUMN_COUNT,
  PUBLISHING_LAYOUTS,
  WIKI_LAYOUTS,
  ZonePosition,
  bodyLayoutForColumns,
  columnIndex,
  normaliseLayoutName,
  parseWikiLayout,
  placeZone
} from './layouts';

/** Characters SharePoint does not allow in file names, plus control characters. */
// eslint-disable-next-line no-control-regex
const INVALID_FILE_CHARS = /["*:<>?/\\|#%\u0000-\u001f\u007f]/g;

function reason(ruleId: string, text: string): IReason {
  return { ruleId, text };
}

function lastPathSegment(url: string | undefined): string {
  if (!url) return '';
  const clean = url.split('?')[0].split('#')[0].replace(/\/+$/, '');
  const i = clean.lastIndexOf('/');
  const seg = i >= 0 ? clean.substring(i + 1) : clean;
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

/**
 * '<original-name>-modern.aspx'. The original page is never overwritten. Whitespace runs become a
 * single '-' and repeated dashes collapse, because SharePoint names a new modern page that way (the
 * title 'How To Use' gives 'How-To-Use.aspx'), so the plan names the page SharePoint will create.
 */
export function proposeTargetName(page: IClassicPageFinding): string {
  const seg = lastPathSegment(page.location.serverRelativeUrl || page.location.pageUrl);
  let base = seg
    .replace(/\.aspx$/i, '')
    .replace(INVALID_FILE_CHARS, '-')
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-');
  base = base.replace(/^[.\s-]+|[.\s-]+$/g, '');
  if (!base) base = 'page-' + makeFindingId('name', page.id).split(':')[1];
  if (base.length > 120) base = base.substring(0, 120).replace(/[.\s-]+$/g, '');
  return base + '-modern.aspx';
}

type ScriptRoute = 'htmlPage' | 'spfx';

/** Script route when the page disposition does not decide it: lists/Excel-only or static script -> HTML page. */
function routeFromProfile(script: IScriptCustomisationFinding): ScriptRoute {
  const p = script.profile;
  if (p.kind === 'static-presentational') return 'htmlPage';
  if (p.kind === 'sharepoint-data' && p.usesListsOrExcelOnly === true) return 'htmlPage';
  return 'spfx';
}

function scriptRoute(script: IScriptCustomisationFinding, disposition: Disposition | undefined): ScriptRoute {
  if (disposition === 'HtmlPageCandidate') return 'htmlPage';
  if (disposition === 'RebuildSPFx') return 'spfx';
  return routeFromProfile(script);
}

interface IPlacedPart {
  pos: ZonePosition;
  order: number;
  part: IPlannedWebPart;
}

interface IPlanState {
  placed: IPlacedPart[];
  unmapped: { source: string; reason: IReason }[];
  fidelityNotes: IReason[];
}

function addFidelityNote(state: IPlanState, r: IReason): void {
  for (let i = 0; i < state.fidelityNotes.length; i++) {
    if (state.fidelityNotes[i].ruleId === r.ruleId && state.fidelityNotes[i].text === r.text) return;
  }
  state.fidelityNotes.push(r);
}

function planScriptPart(
  state: IPlanState,
  source: string,
  script: IScriptCustomisationFinding | undefined,
  route: ScriptRoute,
  pos: ZonePosition,
  order: number,
  wpId?: string
): void {
  const t = SCRIPT_TARGETS[route];
  const notes: IReason[] = [reason(t.ruleId, t.note)];
  if (script && route === 'htmlPage' && script.profile.externalHosts.length > 0) {
    notes.push(
      reason(
        'PLAN-WP-SCRIPT-EXTERNAL',
        'The script references external hosts; HTML pages block arbitrary outbound calls, so these need review.'
      )
    );
  }
  state.placed.push({
    pos,
    order,
    part: { target: t.target, source, sourceWebPartId: wpId, fidelity: t.fidelity, notes }
  });
  if (route === 'spfx') {
    state.unmapped.push({ source, reason: reason(t.ruleId, t.note) });
  }
}

function planWebPart(
  state: IPlanState,
  wp: IWebPartInstance,
  scriptsByWebPart: Record<string, IScriptCustomisationFinding[]>,
  disposition: Disposition | undefined,
  order: number
): void {
  const key = normaliseWebPartType(wp.typeName);
  const source = wp.typeName || 'unknown';
  const pos = placeZone(wp.zoneId);
  if (wp.isClosed) {
    state.unmapped.push({
      source,
      reason: reason(
        'PLAN-WP-CLOSED',
        'The web part is closed on the classic page, so it is not carried over; confirm whether it is still needed.'
      )
    });
    return;
  }
  const scripts = wp.id ? scriptsByWebPart[wp.id.toLowerCase()] || [] : [];
  if (key === SCRIPT_EDITOR_KEY || (key === CONTENT_EDITOR_KEY && scripts.length > 0)) {
    // One planned part per web part; the strictest route of its scripts wins (spfx over htmlPage).
    let route: ScriptRoute = 'htmlPage';
    if (scripts.length === 0) {
      route = disposition === 'HtmlPageCandidate' ? 'htmlPage' : 'spfx';
      addFidelityNote(
        state,
        reason(
          'PLAN-SCRIPT-UNPROFILED',
          'A Script Editor web part had no analysed script; it is planned conservatively.'
        )
      );
    } else {
      for (let i = 0; i < scripts.length; i++) {
        if (scriptRoute(scripts[i], disposition) === 'spfx') route = 'spfx';
      }
    }
    planScriptPart(state, source, scripts[0], route, pos, order, wp.id);
    return;
  }
  const mapping = Object.prototype.hasOwnProperty.call(WEB_PART_MAPPINGS, key)
    ? WEB_PART_MAPPINGS[key]
    : undefined;
  if (!mapping) {
    state.unmapped.push({
      source,
      reason: reason(
        'PLAN-WP-UNKNOWN',
        'There is no automatic mapping for this web part type; it needs to be reviewed and rebuilt or replaced by hand.'
      )
    });
    return;
  }
  const notes: IReason[] = [reason(mapping.ruleId, mapping.note)];
  if (wp.isHidden) {
    notes.push(
      reason(
        'PLAN-WP-HIDDEN',
        'The web part is hidden on the classic page; confirm whether it should be shown.'
      )
    );
  }
  state.placed.push({
    pos,
    order,
    part: { target: mapping.target, source, sourceWebPartId: wp.id, fidelity: mapping.fidelity, notes }
  });
}

function fixedPart(source: string): IPlannedWebPart {
  const m = WEB_PART_MAPPINGS[source];
  return { target: m.target, source, fidelity: m.fidelity, notes: [reason(m.ruleId, m.note)] };
}

function skeletonFor(
  page: IClassicPageFinding,
  state: IPlanState
): { skeleton: ISectionSkeleton[]; derived: boolean } {
  if (page.pageType === 'WikiPage') {
    const key = normaliseLayoutName(page.layoutHint);
    if (key && WIKI_LAYOUTS[key]) return { skeleton: WIKI_LAYOUTS[key], derived: false };
    const parsed = parseWikiLayout(key);
    if (parsed) return { skeleton: parsed, derived: false };
    addFidelityNote(
      state,
      reason(
        'PLAN-LAYOUT-DEFAULT',
        'The wiki layout was not recognised, so a single column is planned; adjust the sections during conversion.'
      )
    );
    return { skeleton: [{ role: 'body', layout: 'OneColumn' }], derived: false };
  }
  if (page.pageType === 'PublishingPage') {
    const layout = page.pageLayout || {};
    const keys = [
      normaliseLayoutName(layout.name),
      normaliseLayoutName(layout.url),
      normaliseLayoutName(page.layoutHint)
    ];
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] && PUBLISHING_LAYOUTS[keys[i]])
        return { skeleton: PUBLISHING_LAYOUTS[keys[i]], derived: false };
    }
    addFidelityNote(
      state,
      reason(
        'PLAN-LAYOUT-CUSTOM',
        'The page uses a custom or unrecognised page layout; sections are planned from its web part zones and need review.'
      )
    );
  }
  // Web part pages, custom ASPX pages and unrecognised publishing layouts: derive from the zones used.
  const roles = { header: false, footer: false };
  const cols = { left: false, middle: false, right: false };
  state.placed.forEach((p) => {
    if (p.pos.role === 'header') roles.header = true;
    else if (p.pos.role === 'footer') roles.footer = true;
    else if (p.pos.column === 'left') cols.left = true;
    else if (p.pos.column === 'right') cols.right = true;
    else if (p.pos.column === 'middle') cols.middle = true;
    else cols.left = true; // unplaced body content goes to the first (main) column
  });
  const out: ISectionSkeleton[] = [];
  if (roles.header) out.push({ role: 'header', layout: 'OneColumn' });
  out.push({ role: 'body', layout: bodyLayoutForColumns(cols) });
  if (roles.footer) out.push({ role: 'footer', layout: 'OneColumn' });
  return { skeleton: out, derived: true };
}

function zoneColumnIndex(
  derived: boolean,
  placed: IPlacedPart[],
  pos: ZonePosition,
  layout: ModernSectionLayout
): number {
  const count = LAYOUT_COLUMN_COUNT[layout] || 1;
  if (!derived || pos.column === 'any') return columnIndex(pos.column, layout);
  // Derived body: index among the columns actually used, in left, middle, right order.
  const used: string[] = [];
  ['left', 'middle', 'right'].forEach((c) => {
    for (let i = 0; i < placed.length; i++) {
      if (placed[i].pos.role === 'body' && placed[i].pos.column === c) {
        used.push(c);
        return;
      }
    }
  });
  const idx = used.indexOf(pos.column);
  return idx < 0 ? 0 : Math.min(idx, count - 1);
}

function assemble(skeleton: ISectionSkeleton[], derived: boolean, state: IPlanState): IPlannedSection[] {
  const sections: IPlannedSection[] = skeleton.map((s) => {
    const n = LAYOUT_COLUMN_COUNT[s.layout as ModernSectionLayout] || 1;
    const columns: { webParts: IPlannedWebPart[] }[] = [];
    for (let i = 0; i < n; i++) columns.push({ webParts: [] });
    return { layout: s.layout, columns };
  });
  const firstBody = (): number => {
    for (let i = 0; i < skeleton.length; i++) if (skeleton[i].role === 'body') return i;
    return 0;
  };
  const sorted = state.placed.slice().sort((a, b) => a.order - b.order);
  sorted.forEach((p) => {
    let si = -1;
    for (let i = 0; i < skeleton.length; i++) {
      if (skeleton[i].role === p.pos.role) {
        si = i;
        break;
      }
    }
    if (si < 0) si = firstBody();
    const col =
      skeleton[si].role === 'body' ? zoneColumnIndex(derived, state.placed, p.pos, skeleton[si].layout) : 0;
    sections[si].columns[col].webParts.push(p.part);
  });
  return sections;
}

function deriveDisposition(state: IPlanState, scripts: IScriptCustomisationFinding[]): Disposition {
  if (state.unmapped.length > 0) {
    for (let i = 0; i < scripts.length; i++)
      if (routeFromProfile(scripts[i]) === 'spfx') return 'RebuildSPFx';
    return 'ManualReview';
  }
  if (scripts.length > 0) return 'HtmlPageCandidate';
  let allClose = true;
  state.placed.forEach((p) => {
    if (p.part.fidelity !== 'exact' && p.part.fidelity !== 'close') allClose = false;
  });
  return allClose ? 'AutoConvert' : 'AssistedConvert';
}

function metadataNotesFor(page: IClassicPageFinding): IReason[] {
  const notes: IReason[] = [
    reason(
      'PLAN-META-AUTHOR',
      'Author, editor, created and modified values cannot be carried over automatically; the new page shows the account that creates it. The original page keeps its author, editor and dates, and the note at the top of the new page links to it and gives its last modified date when it is known.'
    ),
    reason(
      'PLAN-META-VERSIONS',
      'Version history stays with the original classic page, which is kept and becomes read-only.'
    )
  ];
  if (page.pageType === 'PublishingPage') {
    notes.push(
      reason(
        'PLAN-META-PUBLISHING',
        'Publishing fields (page image, byline, scheduling dates, audiences and custom layout fields) need a field mapping to modern page properties.'
      )
    );
  }
  if (page.pageType === 'BlogPage' || page.pageType === 'DelveBlogPage') {
    notes.push(
      reason(
        'PLAN-META-BLOG',
        'Blog comments, likes and categories are not carried over to a modern news post automatically; export them separately if they are needed.'
      )
    );
  }
  return notes;
}

/**
 * Build the dry-run plan for one classic page. scripts may include scripts from other pages;
 * only those linked to this page are used. workItem, when given, supplies the disposition.
 */
export const buildConversionPlan: BuildConversionPlan = (
  page: IClassicPageFinding,
  scripts: IScriptCustomisationFinding[],
  workItem?: IWorkItem
): IConversionPlan => {
  const pageScriptIds: Record<string, boolean> = {};
  (page.scriptFindingIds || []).forEach((id) => (pageScriptIds[id] = true));
  const own = (scripts || []).filter((s) => s.pageFindingId === page.id || pageScriptIds[s.id] === true);

  const webPartIds: Record<string, boolean> = {};
  (page.webParts || []).forEach((wp) => {
    if (wp.id) webPartIds[wp.id.toLowerCase()] = true;
  });
  const scriptsByWebPart: Record<string, IScriptCustomisationFinding[]> = {};
  const looseScripts: IScriptCustomisationFinding[] = [];
  own.forEach((s) => {
    const k = s.webPartId ? s.webPartId.toLowerCase() : '';
    if (k && webPartIds[k]) {
      (scriptsByWebPart[k] = scriptsByWebPart[k] || []).push(s);
    } else {
      looseScripts.push(s);
    }
  });

  const disposition: Disposition | undefined = workItem ? workItem.disposition : undefined;
  const state: IPlanState = { placed: [], unmapped: [], fidelityNotes: [] };
  const body: ZonePosition = { role: 'body', column: 'any' };
  let order = 0;

  // Authored content first.
  if (page.pageType === 'WikiPage') {
    state.placed.push({ pos: body, order: order++, part: fixedPart(WIKI_TEXT_SOURCE) });
  } else if (page.pageType === 'PublishingPage') {
    state.placed.push({ pos: body, order: order++, part: fixedPart(PUBLISHING_CONTENT_SOURCE) });
  } else if (page.pageType === 'BlogPage' || page.pageType === 'DelveBlogPage') {
    state.placed.push({ pos: body, order: order++, part: fixedPart(BLOG_BODY_SOURCE) });
  }

  const parts = (page.webParts || []).slice().sort((a, b) => {
    const za = (a.zoneId || '').toLowerCase();
    const zb = (b.zoneId || '').toLowerCase();
    if (za !== zb) return za < zb ? -1 : 1;
    return (a.zoneIndex || 0) - (b.zoneIndex || 0);
  });
  parts.forEach((wp) => planWebPart(state, wp, scriptsByWebPart, disposition, order++));

  // Scripts not attached to a web part on this page (inline wiki or page script, JS Link and similar).
  looseScripts.forEach((s) => {
    planScriptPart(state, s.carrier, s, scriptRoute(s, disposition), body, order++, s.webPartId);
  });

  if (page.pageType === 'WikiPage' && (page.webParts || []).length > 0) {
    addFidelityNote(
      state,
      reason(
        'PLAN-WIKI-PLACEMENT',
        'Wiki pages mix text and web parts inside the same columns; the plan places them in the main column, so check their position during conversion.'
      )
    );
  }
  if (page.pageType === 'AspxPage') {
    addFidelityNote(
      state,
      reason(
        'PLAN-ASPX-CUSTOM',
        'Custom ASPX pages can contain markup and controls that are not web parts; review the page by hand.'
      )
    );
  }
  if (disposition === 'Retire') {
    addFidelityNote(
      state,
      reason(
        'PLAN-RETIRE',
        'The work item marks this page for retirement; the plan is shown for reference only.'
      )
    );
  }

  const shape = skeletonFor(page, state);
  const sections = assemble(shape.skeleton, shape.derived, state);
  const finalDisposition: Disposition = disposition || deriveDisposition(state, own);
  if (!disposition) {
    addFidelityNote(
      state,
      reason(
        'PLAN-DISPOSITION-DERIVED',
        'No work item was supplied, so the disposition is derived from the plan and should be confirmed.'
      )
    );
  }

  return {
    id: makeFindingId('plan', page.id),
    pageFindingId: page.id,
    sourcePageUrl: page.location.pageUrl || page.location.webUrl,
    proposedTargetName: proposeTargetName(page),
    disposition: finalDisposition,
    sections,
    unmapped: state.unmapped,
    fidelityNotes: state.fidelityNotes,
    metadataNotes: metadataNotesFor(page),
    dryRun: true
  };
};
