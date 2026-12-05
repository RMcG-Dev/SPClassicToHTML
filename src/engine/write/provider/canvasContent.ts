/**
 * CanvasContent1 serialisation (FINDINGS F-07). Pure functions, no I/O.
 *
 * serialiseCanvas turns the contract's IModernPageContent sections into the JSON string a modern
 * page stores; parseCanvas reads one back, tolerantly. Everything parsed is untrusted tenant data:
 * values are type-checked and copied, nothing is executed or rendered here.
 */
import {
  type CanvasColumnFactor,
  type ICanvasColumn,
  type ICanvasControl,
  type ICanvasSection,
  type ICanvasWebPartControl,
  type ModernSectionLayout,
  stableHash
} from '../../../contracts';

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Friendly names of well-known web parts (F-07). Unknown ids read back as 'Web part'. */
export const KNOWN_WEB_PARTS: Readonly<Record<string, string>> = {
  'd1d91016-032f-456d-98a4-721247c305e8': 'Image',
  'c70391ea-0b10-4ee9-b2b4-006d3fcad0cd': 'Quick Links',
  'f92bf067-bc19-489e-a556-7fe95f508720': 'List',
  '2161a1c6-db61-4731-b97c-3cdb303f7cbb': 'Divider',
  '8654b779-4886-46d4-8ffb-b5ed960ee986': 'Spacer',
  '0f087d7f-520e-42b7-89c0-496aaf979d58': 'Button',
  'df8e44e7-edd5-46d5-90da-aca1539313b8': 'Call to action',
  'b7dd04e1-19ce-4b24-9132-b60a1c2b910d': 'File viewer',
  '7f718435-ee4d-431c-bdbf-9c4ff326f46e': 'People',
  '490d7c76-1824-45b2-9de3-676421c997fa': 'Embed',
  'c4bd7b2f-7b6e-4599-8485-16504575f590': 'Hero',
  'daf0b71c-6de8-4ef7-b511-faae7c388708': 'Highlighted content',
  '8c88f208-6c77-4bdb-86a0-0c47b4316588': 'News',
  '20745d7d-8581-4a6c-bf26-68279bc123fc': 'Events',
  'cf91cf5d-ac23-4a7a-9dbc-cd9ea2a4e859': 'Page properties'
};

export function isGuid(value: unknown): value is string {
  return typeof value === 'string' && GUID_RE.test(value);
}

/** Deterministic GUID-shaped id for a control (no randomness, so serialisation is reproducible). */
export function controlId(seed: string): string {
  const h = stableHash(seed) + stableHash('a|' + seed) + stableHash('b|' + seed) + stableHash('c|' + seed);
  return (
    h.substring(0, 8) + '-' + h.substring(8, 12) + '-4' + h.substring(13, 16) + '-8' + h.substring(17, 20) + '-' + h.substring(20, 32)
  );
}

function emphasisOf(section: ICanvasSection): Record<string, number> {
  return section.emphasis ? { zoneEmphasis: section.emphasis } : {};
}

/** Serialise sections to the CanvasContent1 JSON string (text controlType 4, web part controlType 3). */
export function serialiseCanvas(sections: ICanvasSection[], seed: string): string {
  const controls: unknown[] = [];
  sections.forEach((section, s) => {
    const layoutIndex = section.layout === 'Vertical' ? 2 : 1;
    section.columns.forEach((column, c) => {
      const position = (controlIndex: number): Record<string, number> => ({
        zoneIndex: s + 1,
        sectionIndex: c + 1,
        controlIndex,
        sectionFactor: column.factor,
        layoutIndex
      });
      if (column.controls.length === 0) {
        // An empty column is a control with only its position (F-07).
        controls.push({ displayMode: 2, emphasis: emphasisOf(section), position: position(1) });
        return;
      }
      column.controls.forEach((ctl, i) => {
        const id = controlId(seed + '|' + s + '|' + c + '|' + i);
        if (ctl.type === 'text') {
          controls.push({
            controlType: 4,
            displayMode: 2,
            id,
            anchorComponentId: id,
            editorType: 'CKEditor',
            emphasis: emphasisOf(section),
            innerHTML: ctl.html,
            position: position(i + 1)
          });
        } else {
          const spc = ctl.serverProcessedContent || {};
          controls.push({
            controlType: 3,
            displayMode: 2,
            id,
            webPartId: ctl.webPartId,
            emphasis: emphasisOf(section),
            position: position(i + 1),
            webPartData: {
              id: ctl.webPartId,
              instanceId: id,
              title: ctl.title || ctl.name,
              description: '',
              dataVersion: '1.0',
              // JSON round trip: plain data only (functions and undefined are dropped).
              properties: JSON.parse(JSON.stringify(ctl.properties || {})),
              serverProcessedContent: {
                htmlStrings: spc.htmlStrings || {},
                searchablePlainTexts: spc.searchablePlainTexts || {},
                imageSources: spc.imageSources || {},
                links: spc.links || {}
              }
            }
          });
        }
      });
    });
  });
  controls.push({ controlType: 0, pageSettingsSlice: { isDefaultDescription: true, isDefaultThumbnail: true } });
  return JSON.stringify(controls);
}

// ---- parsing (tolerant) ---------------------------------------------------------------------

export interface IParsedCanvas {
  sections: ICanvasSection[];
  unrecognisedControls: string[];
}

const FACTORS: CanvasColumnFactor[] = [0, 2, 4, 6, 8, 12];

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

function int(v: unknown, fallback: number): number {
  return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= 0 && v < 10000 ? v : fallback;
}

/** String values of an object; undefined when there are none (empty maps are not kept). */
function stringMap(v: unknown): Record<string, string> | undefined {
  const r = asRecord(v);
  if (!r) return undefined;
  const out: Record<string, string> = {};
  Object.keys(r).forEach((k) => {
    if (typeof r[k] === 'string') out[k] = r[k] as string;
  });
  return Object.keys(out).length ? out : undefined;
}

/** Infer the section layout from its column factors (F-07); vertical sections use layoutIndex 2. */
export function layoutFromFactors(factors: number[], layoutIndex: number): ModernSectionLayout {
  if (layoutIndex === 2) return 'Vertical';
  const key = factors.join('+');
  switch (key) {
    case '0':
      return 'FullWidth';
    case '6+6':
      return 'TwoColumn';
    case '4+4+4':
      return 'ThreeColumn';
    case '4+8':
      return 'OneThirdLeftColumn';
    case '8+4':
      return 'OneThirdRightColumn';
    default:
      return 'OneColumn';
  }
}

interface IPlaced {
  zone: number;
  column: number;
  index: number;
  factor: CanvasColumnFactor;
  layoutIndex: number;
  emphasis: number;
  control?: ICanvasControl;
  order: number;
}

/** Parse CanvasContent1 back to sections. Never throws; unknown controls are listed, not dropped silently. */
export function parseCanvas(raw: unknown): IParsedCanvas {
  const unrecognised: string[] = [];
  let data: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.trim() === '') return { sections: [], unrecognisedControls: [] };
    try {
      data = JSON.parse(raw);
    } catch {
      return { sections: [], unrecognisedControls: ['unreadable canvas content'] };
    }
  }
  if (raw === undefined || raw === null) return { sections: [], unrecognisedControls: [] };
  if (!Array.isArray(data)) return { sections: [], unrecognisedControls: ['unreadable canvas content'] };

  const placed: IPlaced[] = [];
  data.forEach((item, order) => {
    const c = asRecord(item);
    if (!c) {
      unrecognised.push('non-object control');
      return;
    }
    const ct = c.controlType;
    if (ct === 0) return; // page settings slice
    const pos = asRecord(c.position);
    if (!pos) {
      unrecognised.push('control without position (controlType ' + String(ct) + ')');
      return;
    }
    const factorRaw = int(pos.sectionFactor, 12);
    const factor = (FACTORS.indexOf(factorRaw as CanvasColumnFactor) >= 0 ? factorRaw : 12) as CanvasColumnFactor;
    const em = asRecord(c.emphasis);
    const emphasis = em ? int(em.zoneEmphasis, 0) : 0;
    const p: IPlaced = {
      zone: int(pos.zoneIndex, 0),
      column: int(pos.sectionIndex, 0),
      index: int(pos.controlIndex, 0),
      factor,
      layoutIndex: int(pos.layoutIndex, 1),
      emphasis: emphasis >= 0 && emphasis <= 3 ? emphasis : 0,
      order
    };
    if (ct === 4) {
      p.control = { type: 'text', html: typeof c.innerHTML === 'string' ? c.innerHTML : '' };
    } else if (ct === 3) {
      const wpd = asRecord(c.webPartData) || {};
      const idRaw = isGuid(c.webPartId) ? c.webPartId : isGuid(wpd.id) ? (wpd.id as string) : undefined;
      if (!idRaw) {
        unrecognised.push('web part without an id');
        return;
      }
      const id = idRaw.toLowerCase();
      const spc = asRecord(wpd.serverProcessedContent);
      const wp: ICanvasWebPartControl = {
        type: 'webpart',
        webPartId: id,
        name: KNOWN_WEB_PARTS[id] || 'Web part',
        properties: asRecord(wpd.properties) ? JSON.parse(JSON.stringify(wpd.properties)) : {}
      };
      if (typeof wpd.title === 'string') wp.title = wpd.title;
      if (spc) {
        const out: NonNullable<ICanvasWebPartControl['serverProcessedContent']> = {};
        (['htmlStrings', 'searchablePlainTexts', 'imageSources', 'links'] as const).forEach((k) => {
          const m = stringMap(spc[k]);
          if (m) out[k] = m;
        });
        if (Object.keys(out).length) wp.serverProcessedContent = out;
      }
      p.control = wp;
    } else if (ct !== undefined) {
      unrecognised.push('controlType ' + String(ct));
      return;
    }
    // ct undefined with a position: an empty column placeholder.
    placed.push(p);
  });

  placed.sort((a, b) => a.zone - b.zone || a.column - b.column || a.index - b.index || a.order - b.order);
  const sections: ICanvasSection[] = [];
  let currentZone: number | undefined;
  let currentColumn: number | undefined;
  let section: ICanvasSection | undefined;
  let column: ICanvasColumn | undefined;
  const meta: { factors: number[]; layoutIndex: number }[] = [];
  placed.forEach((p) => {
    if (!section || p.zone !== currentZone) {
      section = { layout: 'OneColumn', columns: [] };
      if (p.emphasis) section.emphasis = p.emphasis as 1 | 2 | 3;
      sections.push(section);
      meta.push({ factors: [], layoutIndex: p.layoutIndex });
      currentZone = p.zone;
      currentColumn = undefined;
    }
    if (!column || p.column !== currentColumn) {
      column = { factor: p.factor, controls: [] };
      section.columns.push(column);
      meta[meta.length - 1].factors.push(p.factor);
      currentColumn = p.column;
    }
    if (p.control) column.controls.push(p.control);
  });
  sections.forEach((s, i) => {
    s.layout = layoutFromFactors(meta[i].factors, meta[i].layoutIndex);
  });
  return { sections, unrecognisedControls: unrecognised };
}
