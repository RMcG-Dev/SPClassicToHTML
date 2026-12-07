/**
 * Execute a Round 1 dry-run plan (src/engine/convert) into modern page content (Round 2, WS-H).
 * Pure: no I/O. The content is written later by IWritableSharePointProvider.createModernPage.
 *
 * Rules (D-033, D-034, A6, A10):
 * - The first section always holds a visible 'converted from' note with the original URL, the run
 *   id and the original modified date when known. Author and editor names are never written.
 * - Only Text, Image, List (also libraries) and Quick Links are emitted. Everything else becomes a
 *   visible Text placeholder AND an unmapped entry.
 * - Script-bearing web parts are never converted (placeholder pointing to the work list).
 * - Images are re-referenced from their original location, never copied (copying is another write).
 * - Every unmapped item appears in conversionNotes, in unmapped and in the final 'Conversion notes'
 *   section on the page itself: nothing is dropped silently.
 */
import type {
  BuildPageContent,
  IClassicPageFinding,
  IConversionPlan,
  ICanvasColumn,
  ICanvasControl,
  ICanvasSection,
  IHtmlParser,
  IModernPageContent,
  IPlannedWebPart,
  IReason,
  IScriptCustomisationFinding,
  IWebPartInstance,
  ModernSectionLayout
} from '../../../contracts';
import {
  BLOG_BODY_SOURCE,
  PUBLISHING_CONTENT_SOURCE,
  WIKI_TEXT_SOURCE,
  normaliseWebPartType
} from '../../convert';
import { escapeHtml } from '../../report/escape';
import { tenantHostsFor, tryParseUrl } from '../../shared';
import {
  LAYOUT_FACTORS,
  type IQuickLink,
  imageControl,
  linkListControl,
  listControl,
  placeholderControl,
  quickLinksControl,
  textControl
} from './controls';
import {
  type ISanitisedImage,
  checkImage,
  checkLink,
  escapeTextForCanvas,
  hasVisibleContent,
  normaliseGuid,
  sanitiseAuthoredHtml,
  sanitiseHtml
} from './sanitise';

/** The exact placeholder text for script web parts (never converted). */
export const SCRIPT_PLACEHOLDER_TEXT =
  'A script web part was here; see the work list (HtmlPageCandidate / RebuildSPFx).';

export const IMAGE_REREFERENCED_TEXT = 'Image re-referenced from its original location; it was not copied.';

export const CONVERSION_NOTES_HEADING = 'Conversion notes';

/**
 * Optional data the contract input does not carry yet (requested as a contract change):
 * content and links that live in web part properties, list details and tenant hosts.
 */
export interface IPageContentExtras {
  /** This tenant's SharePoint hosts (default: derived from the page's site URL). */
  tenantHosts?: string[];
  /** Content Editor inline HTML, keyed by web part id. Sanitised here. */
  webPartContent?: Record<string, string>;
  /** Summary Links items, keyed by web part id. Untrusted; checked here. */
  quickLinks?: Record<string, IQuickLink[]>;
  /** List details keyed by list id (from the scan's list inventory). */
  lists?: Record<string, { title?: string; isDocumentLibrary?: boolean; serverRelativeUrl?: string }>;
}

export type BuildPageContentInput = Parameters<BuildPageContent>[0] & { extras?: IPageContentExtras };
export type BuildPageContentOutput = ReturnType<BuildPageContent>;

type Unmapped = { source: string; reason: IReason };

const AUTHORED_SOURCES: ReadonlyArray<string> = [
  WIKI_TEXT_SOURCE,
  PUBLISHING_CONTENT_SOURCE,
  BLOG_BODY_SOURCE
];

function r(ruleId: string, text: string): IReason {
  return { ruleId, text };
}

/** Lookup key for a web part or list id: normalised GUID when it is one, else trimmed lower case. */
function idKey(id: string | undefined): string {
  if (!id) return '';
  return normaliseGuid(id) || String(id).trim().toLowerCase();
}

function lookup<T>(map: Record<string, T> | undefined, id: string | undefined): T | undefined {
  if (!map || !id) return undefined;
  const k = idKey(id);
  const keys = Object.keys(map);
  for (let i = 0; i < keys.length; i++) if (idKey(keys[i]) === k) return map[keys[i]];
  return undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.substring(0, max - 1) + '…' : s;
}

function webServerRelative(webUrl: string): string {
  const u = tryParseUrl(webUrl);
  return u ? u.pathname.replace(/\/+$/, '') : '';
}

class ContentBuilder {
  public readonly notes: IReason[] = [];
  public readonly unmapped: Unmapped[] = [];
  private readonly _consumed: Record<string, true> = {};
  private readonly _partsById: Record<string, IPlannedWebPart> = {};
  private readonly _instances: Record<string, IWebPartInstance> = {};
  private readonly _scriptWebParts: Record<string, true> = {};
  private readonly _hosts: string[];
  private readonly _baseUrl: string;

  public constructor(
    private readonly _page: IClassicPageFinding,
    private readonly _plan: IConversionPlan,
    scripts: IScriptCustomisationFinding[],
    private readonly _parser: IHtmlParser,
    private readonly _authoredHtml: string | undefined,
    private readonly _extras: IPageContentExtras
  ) {
    this._baseUrl = _page.location.pageUrl || _plan.sourcePageUrl || _page.location.webUrl;
    this._hosts = (
      _extras.tenantHosts && _extras.tenantHosts.length > 0
        ? _extras.tenantHosts
        : tenantHostsFor(_page.location.siteUrl || _page.location.webUrl)
    ).map((h) => h.toLowerCase());
    (_page.webParts || []).forEach((wp) => {
      if (wp.id) this._instances[idKey(wp.id)] = wp;
    });
    _plan.sections.forEach((s) =>
      s.columns.forEach((c) =>
        c.webParts.forEach((p) => {
          if (p.sourceWebPartId && !this._partsById[idKey(p.sourceWebPartId)])
            this._partsById[idKey(p.sourceWebPartId)] = p;
        })
      )
    );
    const own: Record<string, true> = {};
    (_page.scriptFindingIds || []).forEach((id) => (own[id] = true));
    (scripts || []).forEach((s) => {
      if ((s.pageFindingId === _page.id || own[s.id]) && s.webPartId)
        this._scriptWebParts[idKey(s.webPartId)] = true;
    });
  }

  public note(n: IReason): void {
    for (let i = 0; i < this.notes.length; i++) {
      if (this.notes[i].ruleId === n.ruleId && this.notes[i].text === n.text) return;
    }
    this.notes.push(n);
  }

  public addUnmapped(source: string, reason: IReason): void {
    this.unmapped.push({ source, reason });
  }

  private _placeholder(source: string, reason: IReason, visible: string): ICanvasControl {
    this.addUnmapped(source, reason);
    return placeholderControl(visible);
  }

  // ---- sections ---------------------------------------------------------------------------

  public sections(): ICanvasSection[] {
    const out: ICanvasSection[] = [];
    const vertical: ICanvasSection[] = [];
    this._plan.sections.forEach((ps) => {
      const isVertical = ps.layout === 'Vertical';
      const layout: ModernSectionLayout = isVertical ? 'OneColumn' : ps.layout;
      const factors = LAYOUT_FACTORS[layout] || LAYOUT_FACTORS.OneColumn;
      const columns: ICanvasColumn[] = factors.map((f) => ({ factor: f, controls: [] }));
      ps.columns.forEach((pc, ci) => {
        const target = columns[Math.min(ci, columns.length - 1)];
        pc.webParts.forEach((part) => {
          if (part.sourceWebPartId && this._consumed[idKey(part.sourceWebPartId)]) return; // placed inline in text
          this._convertPart(part).forEach((c) => target.controls.push(c));
        });
      });
      if (layout === 'FullWidth') {
        this.note(
          r(
            'CONV-LAYOUT-FULLWIDTH',
            'A full-width section was created; full-width sections show only some web parts, so check how it looks.'
          )
        );
      }
      if (isVertical) {
        this.note(
          r(
            'CONV-LAYOUT-VERTICAL',
            'The plan had a vertical section; it was added as an extra one-column section at the end of the page. Move its content if needed.'
          )
        );
        vertical.push({ layout, columns });
      } else {
        out.push({ layout, columns });
      }
    });
    return out.concat(vertical);
  }

  // ---- parts ------------------------------------------------------------------------------

  private _convertPart(part: IPlannedWebPart): ICanvasControl[] {
    const wpKey = idKey(part.sourceWebPartId);
    if (wpKey) this._consumed[wpKey] = true;
    const instance = wpKey ? this._instances[wpKey] : undefined;
    const label = this._label(part, instance);
    // Script carriers are never converted, whatever the plan target says.
    if (
      part.target === 'HtmlPageLink' ||
      part.target === 'SPFxCustom' ||
      (wpKey && this._scriptWebParts[wpKey]) ||
      normaliseWebPartType(part.source) === 'scripteditor'
    ) {
      return [
        this._placeholder(
          part.source,
          r(
            'CONV-SCRIPT',
            label +
              ' carries script and was not converted. It is on the work list (HtmlPageCandidate or RebuildSPFx).'
          ),
          SCRIPT_PLACEHOLDER_TEXT
        )
      ];
    }
    if (part.target === 'Text' && AUTHORED_SOURCES.indexOf(part.source) >= 0) return this._authoredText(part);
    const key = normaliseWebPartType(part.source);
    if (part.target === 'Text' && key === 'contenteditor') return this._contentEditor(part, instance, label);
    if (part.target === 'Image') return this._imageWebPart(part, instance, label);
    if (part.target === 'List') return this._list(part, instance, label);
    const links = instance && instance.id ? lookup(this._extras.quickLinks, instance.id) : undefined;
    if (part.target === 'QuickLinks') return this._quickLinks(part, instance, label, links, true);
    if (links && links.length > 0) return this._quickLinks(part, instance, label, links, false);
    return [
      this._placeholder(
        part.source,
        r(
          'CONV-UNMAPPED',
          label +
            ' (planned target: ' +
            part.target +
            ') has no automatic conversion in this release; rebuild it by hand.'
        ),
        label + ' was not converted automatically; see the conversion notes at the end of the page.'
      )
    ];
  }

  private _label(part: IPlannedWebPart, instance: IWebPartInstance | undefined): string {
    const type = normaliseWebPartType(part.source) || 'unknown';
    const title = instance && instance.title ? ' "' + truncate(instance.title, 80) + '"' : '';
    return 'The ' + truncate(type, 60) + ' web part' + title;
  }

  /** Wiki, publishing or blog text, split at embedded web parts, with images after each block. */
  private _authoredText(part: IPlannedWebPart): ICanvasControl[] {
    if (this._authoredHtml === undefined) {
      return [
        this._placeholder(
          part.source,
          r(
            'CONV-TEXT-MISSING',
            'The page text could not be read for this conversion; copy it from the original page.'
          ),
          'The page text could not be read for this conversion; copy it from the original page.'
        )
      ];
    }
    const res = sanitiseAuthoredHtml(this._authoredHtml, this._parser, {
      baseUrl: this._baseUrl,
      tenantHosts: this._hosts
    });
    this._removedNotes(res.removed);
    const out: ICanvasControl[] = [];
    res.segments.forEach((seg) => {
      if (seg.kind === 'html') {
        if (seg.html) out.push(textControl(seg.html));
        this._images(seg.images).forEach((c) => out.push(c));
        return;
      }
      this._embedded(seg.id).forEach((c) => out.push(c));
    });
    if (out.length === 0) this.note(r('CONV-TEXT-EMPTY', 'The original page text was empty.'));
    return out;
  }

  /** A web part embedded in wiki text, emitted at its original position. */
  private _embedded(id: string): ICanvasControl[] {
    if (this._consumed[id]) return [];
    const part = this._partsById[id];
    if (part) return this._convertPart(part);
    this._consumed[id] = true;
    const instance = this._instances[id];
    if (instance && instance.isClosed) return []; // listed by the plan as closed (PLAN-WP-CLOSED)
    if (instance) {
      const label = 'The ' + truncate(normaliseWebPartType(instance.typeName) || 'unknown', 60) + ' web part';
      return [
        this._placeholder(
          instance.typeName || 'unknown',
          r('CONV-UNMAPPED', label + ' has no automatic conversion; rebuild it by hand.'),
          label +
            ' was here and was not converted automatically; see the conversion notes at the end of the page.'
        )
      ];
    }
    return [
      this._placeholder(
        'wiki-embedded-web-part',
        r(
          'CONV-EMBEDDED-UNKNOWN',
          'An embedded web part in the page text could not be identified; check the original page.'
        ),
        'An embedded web part was here and could not be identified; check the original page.'
      )
    ];
  }

  private _removedNotes(removed: {
    elements: Record<string, number>;
    externalLinks: number;
    unsafeLinks: number;
  }): void {
    const names = Object.keys(removed.elements).sort();
    if (names.length > 0) {
      this.note(
        r(
          'CONV-TEXT-REMOVED',
          'Some content in the text was removed because modern Text web parts cannot hold it safely (' +
            names.join(', ') +
            ').'
        )
      );
    }
    if (names.indexOf('script') >= 0) {
      this.note(
        r('CONV-TEXT-SCRIPT', 'Script in the page text was removed and not converted; see the work list.')
      );
    }
    if (removed.externalLinks > 0) {
      this.note(
        r(
          'CONV-LINK-EXTERNAL',
          removed.externalLinks +
            ' link(s) to other sites were kept as plain text; add them again after review.'
        )
      );
    }
    if (removed.unsafeLinks > 0) {
      this.note(
        r(
          'CONV-LINK-UNSAFE',
          removed.unsafeLinks + ' link(s) with an unsafe or unknown address were kept as plain text.'
        )
      );
    }
  }

  private _images(images: ISanitisedImage[]): ICanvasControl[] {
    const out: ICanvasControl[] = [];
    images.forEach((img) => {
      if (img.sameTenant && img.url) {
        out.push(imageControl(img.url, img.alt));
        this.note(r('CONV-IMAGE-REREF', IMAGE_REREFERENCED_TEXT + ' (' + truncate(img.url, 300) + ')'));
      } else {
        out.push(
          this._placeholder(
            'Image (' + truncate(img.original || 'no source', 200) + ')',
            r(
              'CONV-IMAGE-FOREIGN',
              'An image from outside this tenant (or with an unsupported address) was not converted; add it again after review.'
            ),
            'An image from outside this tenant was not converted; see the conversion notes.'
          )
        );
      }
    });
    return out;
  }

  private _contentEditor(
    part: IPlannedWebPart,
    instance: IWebPartInstance | undefined,
    label: string
  ): ICanvasControl[] {
    const content = instance && instance.id ? lookup(this._extras.webPartContent, instance.id) : undefined;
    if (content === undefined || !hasVisibleContent(content.replace(/<img\b/gi, 'x<img'))) {
      const linked = instance && instance.properties ? str(instance.properties.ContentLink) : undefined;
      return [
        this._placeholder(
          part.source,
          r(
            'CONV-CEWP-CONTENT',
            label +
              (linked
                ? ' loads its content from a linked file, which is not copied automatically; recreate the content by hand.'
                : ' content was not available to the converter; copy it from the original page.')
          ),
          label + ' content was not converted; see the conversion notes.'
        )
      ];
    }
    const res = sanitiseHtml(content, this._parser, { baseUrl: this._baseUrl, tenantHosts: this._hosts });
    this._removedNotes(res.removed);
    if (res.removed.elements.script) {
      // Defence in depth: the plan should already route this to a script target.
      return [
        this._placeholder(
          part.source,
          r(
            'CONV-SCRIPT',
            label +
              ' carries script and was not converted. It is on the work list (HtmlPageCandidate or RebuildSPFx).'
          ),
          SCRIPT_PLACEHOLDER_TEXT
        )
      ];
    }
    const out: ICanvasControl[] = [];
    if (res.html) out.push(textControl(res.html));
    this._images(res.images).forEach((c) => out.push(c));
    this.note(
      r('CONV-CEWP', label + ' was converted to a Text web part; custom HTML and styles were simplified.')
    );
    return out;
  }

  private _imageWebPart(
    part: IPlannedWebPart,
    instance: IWebPartInstance | undefined,
    label: string
  ): ICanvasControl[] {
    const src = instance && instance.properties ? str(instance.properties.ImageLink) : undefined;
    if (!src) {
      return [
        this._placeholder(
          part.source,
          r('CONV-IMAGE-MISSING', label + ' has no readable image address; add the image again by hand.'),
          label + ' was not converted; see the conversion notes.'
        )
      ];
    }
    const alt = instance && instance.properties ? str(instance.properties.AlternativeText) || '' : '';
    if (!alt) this.note(r('CONV-IMAGE-ALT', 'Check the alternative text of converted images.'));
    return this._images([checkImage(src, alt, { baseUrl: this._baseUrl, tenantHosts: this._hosts })]);
  }

  private _list(
    part: IPlannedWebPart,
    instance: IWebPartInstance | undefined,
    label: string
  ): ICanvasControl[] {
    const props = (instance && instance.properties) || {};
    const listId = normaliseGuid(props.ListId) || normaliseGuid(props.ListName);
    if (!listId) {
      return [
        this._placeholder(
          part.source,
          r(
            'CONV-LIST-UNKNOWN',
            label + ' does not name its list by id; add a List or Document library web part by hand.'
          ),
          label + ' was not converted because its list could not be identified; see the conversion notes.'
        )
      ];
    }
    const info = lookup(this._extras.lists, listId);
    const webSr = webServerRelative(this._page.location.webUrl);
    let serverRelativeUrl = info && info.serverRelativeUrl ? info.serverRelativeUrl : undefined;
    const listUrl = str(props.ListUrl);
    if (!serverRelativeUrl && listUrl) {
      const u = tryParseUrl(listUrl, this._page.location.webUrl + '/');
      serverRelativeUrl = u ? decodeSafe(u.pathname).replace(/\/+$/, '') : undefined;
    }
    let webRelativeUrl: string | undefined;
    if (serverRelativeUrl && serverRelativeUrl.toLowerCase().indexOf(webSr.toLowerCase() + '/') === 0) {
      webRelativeUrl = serverRelativeUrl.substring(webSr.length);
    }
    let isDocumentLibrary: boolean;
    if (info && typeof info.isDocumentLibrary === 'boolean') {
      isDocumentLibrary = info.isDocumentLibrary;
    } else {
      // Lists live under /Lists/; libraries at the web root. Without a URL, assume a list and say so.
      isDocumentLibrary = !!webRelativeUrl && !/^\/lists\//i.test(webRelativeUrl);
      this.note(
        r(
          'CONV-LIST-KIND',
          'Whether a list web part shows a list or a document library was inferred from its address; check it.'
        )
      );
    }
    const title = (info && info.title) || (instance && instance.title) || 'List';
    this.note(
      r(
        'CONV-LIST',
        'List views were converted to the modern List web part; custom views and formatting may differ.'
      )
    );
    return [
      listControl({
        listId,
        title,
        isDocumentLibrary,
        serverRelativeUrl,
        webRelativeUrl,
        viewId: normaliseGuid(props.ViewGuid)
      })
    ];
  }

  private _quickLinks(
    part: IPlannedWebPart,
    instance: IWebPartInstance | undefined,
    label: string,
    links: IQuickLink[] | undefined,
    asQuickLinks: boolean
  ): ICanvasControl[] {
    const safe: IQuickLink[] = [];
    let dropped = 0;
    (links || []).forEach((l) => {
      const c = checkLink(String(l.url || ''), { baseUrl: this._baseUrl, tenantHosts: this._hosts });
      if (c.ok && c.href.charAt(0) !== '#')
        safe.push({ title: truncate(String(l.title || c.href), 255), url: c.href });
      else dropped++;
    });
    if (dropped > 0) {
      this.note(
        r(
          'CONV-LINK-EXTERNAL',
          dropped +
            ' link(s) in ' +
            label +
            ' point to other sites or unsafe addresses and were not carried over; add them again after review.'
        )
      );
    }
    if (safe.length === 0) {
      return [
        this._placeholder(
          part.source,
          r(
            'CONV-LINKS-MISSING',
            label + ' links were not available to the converter; recreate them in a Quick links web part.'
          ),
          label + ' was not converted; see the conversion notes.'
        )
      ];
    }
    const title = (instance && instance.title) || 'Links';
    if (asQuickLinks) {
      this.note(
        r('CONV-QUICKLINKS', 'Summary links were converted to Quick links; groups and styles need review.')
      );
      return [quickLinksControl(title, safe, this._page.location.webUrl)];
    }
    this.note(r('CONV-LINKLIST', label + ' links were converted to a list of links in a Text web part.'));
    return [linkListControl(title, safe)];
  }

  // ---- notes --------------------------------------------------------------------------------

  /** Merge the plan's unmapped items (unknown and closed web parts) without duplicating ours. */
  public mergePlanUnmapped(): void {
    const covered: Record<string, number> = {};
    this.unmapped.forEach((u) => (covered[u.source] = (covered[u.source] || 0) + 1));
    this._plan.unmapped.forEach((u) => {
      if (covered[u.source] > 0) covered[u.source]--;
      else this.unmapped.push({ source: u.source, reason: u.reason });
    });
  }

  public conversionNotesSection(): ICanvasSection {
    let html = '<h2>' + escapeTextForCanvas(CONVERSION_NOTES_HEADING) + '</h2>';
    if (this.unmapped.length === 0) {
      html +=
        '<p>Every item on the original page had an automatic mapping. Compare the two pages before publishing.</p>';
    } else {
      html += '<p>These items were not converted automatically and need a person to review them:</p><ul>';
      this.unmapped.forEach((u) => {
        html +=
          '<li><strong>' +
          escapeTextForCanvas(truncate(u.source, 200)) +
          ':</strong> ' +
          escapeTextForCanvas(u.reason.text) +
          '</li>';
      });
      html += '</ul>';
    }
    const other = this.notes.filter((n) => !/^CONV-(UNMAPPED|SCRIPT)$/.test(n.ruleId));
    if (other.length > 0) {
      html += '<p>Other notes:</p><ul>';
      other.forEach((n) => (html += '<li>' + escapeTextForCanvas(n.text) + '</li>'));
      html += '</ul>';
    }
    return { layout: 'OneColumn', columns: [{ factor: 12, controls: [textControl(html)] }] };
  }
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** The visible first-section note. No author or editor names (A10, D-033). */
export function convertedFromHtml(
  sourceUrl: string,
  runId: string,
  modified: string | undefined,
  tenantHosts: string[]
): string {
  const link = checkLink(sourceUrl, { tenantHosts });
  const urlHtml = link.ok
    ? '<a href="' + escapeHtml(link.href) + '">' + escapeTextForCanvas(sourceUrl) + '</a>'
    : escapeTextForCanvas(sourceUrl);
  let html =
    '<p>This page was converted from ' +
    urlHtml +
    ' by Classic to HTML Pages (run ' +
    escapeTextForCanvas(runId) +
    '). The original page has not been changed.</p>';
  const m = modified ? /^(\d{4}-\d{2}-\d{2})/.exec(modified) : undefined;
  if (m) html += '<p>The original page was last modified on ' + escapeTextForCanvas(m[1]) + '.</p>';
  return html;
}

function pageTitle(page: IClassicPageFinding, plan: IConversionPlan): string {
  // Classic wiki and web part pages often carry the file name as their Title ('Home.aspx'), so a
  // trailing '.aspx' is removed and the stem that is left ('Home') becomes the title.
  const t = (str(page.title) || '').replace(/\.aspx$/i, '').trim();
  if (t) return truncate(t, 255);
  const p = page.location.serverRelativeUrl || plan.sourcePageUrl || '';
  const seg = decodeSafe(p.split('?')[0].replace(/\/+$/, '').split('/').pop() || '').replace(/\.aspx$/i, '');
  return truncate(seg || 'Converted page', 255);
}

/** buildPageContent with optional extras (see IPageContentExtras). */
export function buildPageContentWithExtras(input: BuildPageContentInput): BuildPageContentOutput {
  const { page, plan, scripts, runId, authoredHtml, parser } = input;
  const b = new ContentBuilder(page, plan, scripts, parser, authoredHtml, input.extras || {});
  const hosts =
    (input.extras && input.extras.tenantHosts) ||
    tenantHostsFor(page.location.siteUrl || page.location.webUrl);
  const noteSection: ICanvasSection = {
    layout: 'OneColumn',
    columns: [
      {
        factor: 12,
        controls: [
          textControl(
            convertedFromHtml(plan.sourcePageUrl || page.location.pageUrl || '', runId, page.modified, hosts)
          )
        ]
      }
    ]
  };
  const body = b.sections();
  b.mergePlanUnmapped();
  const content: IModernPageContent = {
    title: pageTitle(page, plan),
    sections: [noteSection].concat(body, [b.conversionNotesSection()])
  };
  const conversionNotes: IReason[] = [];
  const push = (n: IReason): void => {
    for (let i = 0; i < conversionNotes.length; i++) {
      if (conversionNotes[i].ruleId === n.ruleId && conversionNotes[i].text === n.text) return;
    }
    conversionNotes.push(n);
  };
  (plan.fidelityNotes || []).forEach(push);
  (plan.metadataNotes || []).forEach(push);
  b.notes.forEach(push);
  // Every unmapped item is also a conversion note, named by its source.
  b.unmapped.forEach((u) =>
    conversionNotes.push({ ruleId: u.reason.ruleId, text: truncate(u.source, 200) + ': ' + u.reason.text })
  );
  return { content, conversionNotes, unmapped: b.unmapped.slice() };
}

/** WS-H seam: map a plan to modern page content (pure). */
export const buildPageContent: BuildPageContent = (input) => buildPageContentWithExtras(input);
