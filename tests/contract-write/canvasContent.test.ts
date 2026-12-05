/**
 * CanvasContent1 serialisation and tolerant parsing (F-07). Parsed values are untrusted data:
 * hostile strings are carried as plain data and never interpreted.
 */
import type { ICanvasSection } from '../../src/contracts';
import { controlId, layoutFromFactors, parseCanvas, serialiseCanvas } from '../../src/engine/write/provider/canvasContent';
import { IMAGE_ID, LIST_ID, sampleContent } from './support/writeProviderContract';

describe('serialiseCanvas / parseCanvas', () => {
  it('round-trips every supported layout, emphasis and control kind', () => {
    const sections: ICanvasSection[] = [
      ...sampleContent().sections,
      {
        layout: 'ThreeColumn',
        emphasis: 3,
        columns: [
          { factor: 4, controls: [{ type: 'text', html: '<p>a</p>' }, { type: 'text', html: '<p>b</p>' }] },
          { factor: 4, controls: [] },
          { factor: 4, controls: [{ type: 'webpart', webPartId: LIST_ID, name: 'List', title: 'Documents', properties: { isDocumentLibrary: true } }] }
        ]
      },
      { layout: 'OneThirdLeftColumn', columns: [{ factor: 4, controls: [] }, { factor: 8, controls: [{ type: 'text', html: '<p>c</p>' }] }] },
      { layout: 'OneThirdRightColumn', columns: [{ factor: 8, controls: [{ type: 'text', html: '<p>d</p>' }] }, { factor: 4, controls: [] }] },
      { layout: 'FullWidth', columns: [{ factor: 0, controls: [{ type: 'webpart', webPartId: IMAGE_ID, name: 'Image', title: 'Banner', properties: {} }] }] },
      { layout: 'Vertical', columns: [{ factor: 12, controls: [{ type: 'text', html: '<p>v</p>' }] }] }
    ];
    const json = serialiseCanvas(sections, 'seed');
    const parsed = parseCanvas(json);
    expect(parsed.unrecognisedControls).toEqual([]);
    expect(parsed.sections).toEqual(sections);
  });

  it('uses the friendly name as the title when none is given', () => {
    const json = serialiseCanvas([{ layout: 'OneColumn', columns: [{ factor: 12, controls: [{ type: 'webpart', webPartId: IMAGE_ID, name: 'Image', properties: {} }] }] }], 's');
    expect(parseCanvas(json).sections[0].columns[0].controls[0]).toMatchObject({ name: 'Image', title: 'Image' });
  });

  it('is deterministic and gives each control a GUID-shaped id', () => {
    const a = serialiseCanvas(sampleContent().sections, 'run|page');
    expect(serialiseCanvas(sampleContent().sections, 'run|page')).toBe(a);
    expect(controlId('x')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('drops functions and undefined from web part properties (JSON only)', () => {
    const json = serialiseCanvas(
      [{ layout: 'OneColumn', columns: [{ factor: 12, controls: [{ type: 'webpart', webPartId: IMAGE_ID, name: 'Image', properties: { f: () => 1, u: undefined, ok: 1 } }] }] }],
      's'
    );
    expect(json).not.toMatch(/"f"|"u"/);
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['empty string', '']
  ])('treats %s as an empty page', (_l, raw) => {
    expect(parseCanvas(raw)).toEqual({ sections: [], unrecognisedControls: [] });
  });

  it.each([
    ['broken JSON', '[{'],
    ['an object instead of an array', '{"a":1}'],
    ['a number', 42]
  ])('reports %s as unreadable without throwing', (_l, raw) => {
    expect(parseCanvas(raw)).toEqual({ sections: [], unrecognisedControls: ['unreadable canvas content'] });
  });

  it('lists unknown controls instead of dropping them silently, and tolerates bad positions', () => {
    const raw = JSON.stringify([
      { controlType: 4, innerHTML: '<p>ok</p>', position: { zoneIndex: 1, sectionIndex: 1, controlIndex: 1, sectionFactor: 12 } },
      { controlType: 7, position: { zoneIndex: 1, sectionIndex: 1, controlIndex: 2, sectionFactor: 12 } },
      { controlType: 3, webPartData: {}, position: { zoneIndex: 1, sectionIndex: 1, controlIndex: 3 } },
      { controlType: 4, innerHTML: '<p>no position</p>' },
      'string control',
      { controlType: 3, webPartId: 'AF8BE689-990E-492A-81F7-BA3E4CD3ED9C', webPartData: { title: 'Gallery', properties: [1] }, position: { zoneIndex: 'x', sectionFactor: 5, controlIndex: 9 } },
      { controlType: 0, pageSettingsSlice: {} }
    ]);
    const parsed = parseCanvas(raw);
    expect(parsed.unrecognisedControls).toEqual([
      'controlType 7',
      'web part without an id',
      'control without position (controlType 4)',
      'non-object control'
    ]);
    expect(parsed.sections).toHaveLength(2);
    expect(parsed.sections[0].columns[0].controls[0]).toEqual({
      type: 'webpart',
      webPartId: 'af8be689-990e-492a-81f7-ba3e4cd3ed9c',
      name: 'Web part',
      title: 'Gallery',
      properties: {}
    });
    expect(parsed.sections[1].columns[0].controls).toEqual([{ type: 'text', html: '<p>ok</p>' }]);
  });

  it('carries hostile strings as inert data (never interpreted here)', () => {
    const hostile = '"><script>alert(1)</script><img src=x onerror=alert(1)>';
    const raw = JSON.stringify([
      { controlType: 4, innerHTML: hostile, position: { zoneIndex: 1, sectionIndex: 1, controlIndex: 1, sectionFactor: 12 } },
      {
        controlType: 3,
        webPartId: IMAGE_ID,
        // eslint-disable-next-line no-script-url -- hostile input under test
        webPartData: { title: hostile, properties: { __proto__: { polluted: true }, url: 'javascript:alert(1)' }, serverProcessedContent: { htmlStrings: { a: hostile, b: 5 } } },
        position: { zoneIndex: 1, sectionIndex: 1, controlIndex: 2, sectionFactor: 12 }
      }
    ]);
    const parsed = parseCanvas(raw);
    const [text, wp] = parsed.sections[0].columns[0].controls;
    expect(text).toEqual({ type: 'text', html: hostile });
    expect(wp).toMatchObject({ title: hostile, serverProcessedContent: { htmlStrings: { a: hostile } } });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('infers layouts from factors', () => {
    expect(layoutFromFactors([12], 1)).toBe('OneColumn');
    expect(layoutFromFactors([6, 6], 1)).toBe('TwoColumn');
    expect(layoutFromFactors([2, 10], 1)).toBe('OneColumn');
    expect(layoutFromFactors([12], 2)).toBe('Vertical');
  });
});
