/**
 * Classic page and script scanner (WS-B): createClassicScanner(): ISiteScanner (id 'classic').
 * Reads only through ctx.provider (already scoped, throttled and cancellable by the runner).
 * All tenant content is untrusted data: it is parsed inertly and never executed or followed.
 *
 * require-atomic-updates is disabled: the scan is strictly sequential (every await completes before the
 * next step) and the objects updated after an await are local to this scan, so there is no race.
 */
/* eslint-disable require-atomic-updates */
import type {
  ClassicPageType,
  ICustomScriptState,
  IClassicPageFinding,
  IExternalDependency,
  IFileText,
  IFindingLocation,
  IListInfo,
  IListItemRecord,
  IPublishingSiteFinding,
  IReason,
  IScriptCustomisationFinding,
  IScriptProfile,
  ISiteScanContext,
  ISiteScanResult,
  ISiteScanner,
  IWebCoverage,
  IWebInfo,
  IWebPartInstance,
  IWebPartRecord,
  ScriptCarrier
} from '../../../contracts';
import { isProviderError, makeFindingId, stableHash } from '../../../contracts';
import {
  LIST_TEMPLATE,
  PUBLISHING_RETIREMENT_TEMPLATES,
  PUBLISHING_SITE_FEATURE_ID,
  PUBLISHING_WEB_FEATURE_ID,
  tenantHostsFor,
  tryParseUrl
} from '../../shared';
import {
  CANDIDATE_LIST_TEMPLATES,
  CLASSIC_PAGE_FIELDS,
  COPIED_WEB_PART_PROPERTIES,
  DEFAULT_LIST_PAGE_SIZE,
  DEFAULT_MASTER_PAGES,
  HIDDEN_LIST_TEMPLATES_ALLOWED,
  MAX_LINK_DEPTH,
  MAX_LINKED_FILES_PER_SCRIPT,
  PAGE_FILE_EXTENSIONS_DOCUMENT_LIBRARY,
  PAGE_FILE_EXTENSIONS_PAGE_LIBRARY,
  STANDARD_JSLINK_PATTERN
} from './constants';
import {
  analyseAspxFile,
  analyseAuthoredContent,
  IAspxAnalysis,
  IAuthoredContentAnalysis,
  IMarkupWebPart,
  normaliseGuid
} from './markup';
import {
  absoluteFromServerRelative,
  expandUrlTokens,
  isReadableInScope,
  pageLinkKey,
  resolveRef,
  serverRelativeOf
} from './origin';
import { detectPageType, IPageTypeDetection } from './pageType';
import {
  findReadableScriptSources,
  ILinkedText,
  IScriptSource,
  normaliseForHash,
  profileScript,
  ScriptTextMode
} from './scriptProfile';

export interface IClassicScannerOptions {
  /** List item page size (default DEFAULT_LIST_PAGE_SIZE). */
  listPageSize?: number;
}

function r(ruleId: string, text: string): IReason {
  return { ruleId, text };
}

function errorText(e: unknown): string {
  if (isProviderError(e))
    return e.kind === 'access-denied'
      ? 'access denied'
      : e.kind === 'not-found'
        ? 'not found'
        : 'read error (' + e.kind + ')';
  if (e && typeof e === 'object' && (e as { name?: string }).name === 'ScopeViolationError')
    return 'outside the configured scan scope';
  return 'read error';
}

function isAccessDenied(e: unknown): boolean {
  return isProviderError(e) && e.kind === 'access-denied';
}

function prop(props: IWebPartRecord['properties'] | undefined, name: string): string | undefined {
  if (!props) return undefined;
  const lower = name.toLowerCase();
  const keys = Object.keys(props);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === lower) {
      const v = props[keys[i]];
      return v === null || v === undefined ? '' : String(v);
    }
  }
  return undefined;
}

function shortTypeName(typeName: string | undefined, props: IWebPartRecord['properties']): string {
  if (typeName && typeName.trim()) {
    return typeName.split(',')[0].trim().split('.').pop() || typeName;
  }
  // UNVERIFIED inference when the provider gives no type name: Content Editor bags carry ContentLink.
  if (prop(props, 'ContentLink') !== undefined) return 'ContentEditorWebPart';
  if (prop(props, 'Content') !== undefined) return 'ScriptEditorWebPart';
  return 'Unknown';
}

/** F3: at most this many same-tenant link targets are kept per page (IClassicPageFinding.outboundLinks). */
export const MAX_OUTBOUND_LINKS = 500;

/** Plain-language file size, for example "12.5 MB" or "800 KB". */
export function describeBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return (Math.round((bytes / (1024 * 1024)) * 10) / 10).toString() + ' MB';
  if (bytes >= 1024) return Math.round(bytes / 1024).toString() + ' KB';
  return bytes + ' bytes';
}

function fileNameOf(url: string): string {
  const clean = url.split(/[?#]/)[0];
  const seg = clean.split('/').pop() || clean;
  return seg.split(',')[0].trim();
}

function modeForUrl(url: string): ScriptTextMode {
  return /\.js(\?|#|$)/i.test(url) ? 'js' : 'html';
}

interface IMergedWebPart {
  instance: IWebPartInstance;
  content?: string;
  contentLink?: string;
  jsLink?: string;
}

class ClassicSiteScan {
  private readonly ctx: ISiteScanContext;
  private readonly pageSize: number;
  private readonly tenantHosts: string[];
  private readonly siteServerRelative: string;
  private readonly result: ISiteScanResult;
  /** F1: files not read in the current web because of the content read limit. */
  private sizeSkipped: number = 0;
  /** F3: navigation link keys of the current web (undefined = navigation not readable). */
  private navKeys: { [key: string]: boolean } | undefined;
  /** F3: link key of the current web's welcome page (undefined = not known). */
  private welcomeKey: string | undefined;

  public constructor(ctx: ISiteScanContext, options: IClassicScannerOptions) {
    this.ctx = ctx;
    this.pageSize =
      options.listPageSize && options.listPageSize > 0 ? options.listPageSize : DEFAULT_LIST_PAGE_SIZE;
    this.tenantHosts = tenantHostsFor(ctx.siteUrl);
    const u = tryParseUrl(ctx.siteUrl);
    this.siteServerRelative = u ? decodeURIComponent(u.pathname).replace(/\/+$/, '') || '/' : '/';
    this.result = {
      classicPages: [],
      publishingSites: [],
      scriptCustomisations: [],
      htmlPages: [],
      webCoverage: [],
      pagesInspected: 0,
      warnings: []
    };
  }

  private get aborted(): boolean {
    return !!this.ctx.signal && this.ctx.signal.aborted;
  }

  public async run(): Promise<ISiteScanResult> {
    const ctx = this.ctx;
    this.result.customScript = await this.readCustomScript();

    let siteFeatureActive: boolean | undefined;
    try {
      const features = await ctx.provider.getFeatures(ctx.siteUrl, 'site');
      siteFeatureActive = features.some((f) => (f.id || '').toLowerCase() === PUBLISHING_SITE_FEATURE_ID);
    } catch (e) {
      this.result.warnings.push(
        r(
          'CLS-SCAN-SITE-FEATURES',
          'Site collection features could not be read (' +
            errorText(e) +
            '); publishing infrastructure state is unknown.'
        )
      );
    }

    const webs = ctx.webUrls.length ? ctx.webUrls : [ctx.siteUrl];
    for (let i = 0; i < webs.length; i++) {
      if (this.aborted) {
        this.result.webCoverage.push({
          webUrl: webs[i],
          status: 'cancelled',
          listsInspected: 0,
          pagesInspected: 0,
          reasons: [r('CLS-SCAN-CANCELLED', 'The scan was cancelled before this web was inspected.')]
        });
        continue;
      }
      await this.scanWeb(webs[i], siteFeatureActive);
    }
    if (siteFeatureActive && !this.aborted && this.result.publishingSites.length === 0) {
      this.result.warnings.push(
        r(
          'CLS-PUB-SITE-FEATURE-ONLY',
          'The publishing infrastructure feature is active on this site collection, but no web has publishing turned on.'
        )
      );
    }
    return this.result;
  }

  private async readCustomScript(): Promise<ICustomScriptState> {
    try {
      return await this.ctx.provider.getCustomScriptState(this.ctx.siteUrl);
    } catch (e) {
      return {
        state: 'unknown',
        source: 'none',
        detail: 'Custom script state could not be read (' + errorText(e) + ').'
      };
    }
  }

  private async scanWeb(webUrl: string, siteFeatureActive: boolean | undefined): Promise<void> {
    const cov: IWebCoverage = {
      webUrl,
      status: 'scanned',
      listsInspected: 0,
      pagesInspected: 0,
      reasons: []
    };
    this.result.webCoverage.push(cov);
    this.sizeSkipped = 0;
    this.navKeys = undefined;
    this.welcomeKey = undefined;
    await this.scanWebInto(cov, webUrl, siteFeatureActive);
    if (this.sizeSkipped > 0) {
      cov.reasons.push(
        r(
          'COV-SIZE-SKIPPED',
          this.sizeSkipped +
            ' file(s) in this web were not read because they are larger than the content read limit of ' +
            describeBytes(this.ctx.settings.maxContentBytes) +
            '. Findings for those files are incomplete.'
        )
      );
    }
  }

  private async scanWebInto(
    cov: IWebCoverage,
    webUrl: string,
    siteFeatureActive: boolean | undefined
  ): Promise<void> {
    const ctx = this.ctx;
    const partial = (reason: IReason): void => {
      if (cov.status === 'scanned') cov.status = 'partial';
      cov.reasons.push(reason);
    };

    let web: IWebInfo;
    try {
      web = await ctx.provider.getWeb(webUrl);
    } catch (e) {
      cov.status = isAccessDenied(e) ? 'access-denied' : 'error';
      cov.reasons.push(
        r('CLS-SCAN-WEB', 'The web could not be read (' + errorText(e) + '); its pages were not inspected.')
      );
      return;
    }
    cov.webTemplate = web.webTemplate;
    this.readWebPageContext(web);

    let webFeatureActive = false;
    try {
      const wf = await ctx.provider.getFeatures(webUrl, 'web');
      webFeatureActive = wf.some((f) => (f.id || '').toLowerCase() === PUBLISHING_WEB_FEATURE_ID);
    } catch (e) {
      partial(
        r(
          'CLS-SCAN-WEB-FEATURES',
          'Web features could not be read (' +
            errorText(e) +
            '); publishing detection relies on the web template only.'
        )
      );
    }

    let lists: IListInfo[] = [];
    try {
      lists = await ctx.provider.getLists(webUrl);
    } catch (e) {
      const why = r(
        'CLS-SCAN-LISTS',
        'The lists of this web could not be read (' + errorText(e) + '); no pages were inspected.'
      );
      if (isAccessDenied(e)) {
        cov.status = 'access-denied';
        cov.reasons.push(why);
      } else partial(why);
      lists = [];
    }

    const candidates = lists.filter(
      (l) =>
        CANDIDATE_LIST_TEMPLATES.indexOf(l.baseTemplate) >= 0 &&
        (!l.hidden || HIDDEN_LIST_TEMPLATES_ALLOWED.indexOf(l.baseTemplate) >= 0)
    );
    const publishingPages: IClassicPageFinding[] = [];
    for (let i = 0; i < candidates.length; i++) {
      if (this.aborted) {
        cov.status = 'cancelled';
        cov.reasons.push(
          r('CLS-SCAN-CANCELLED', 'The scan was cancelled; some lists in this web were not inspected.')
        );
        break;
      }
      await this.scanList(web, candidates[i], cov, partial, publishingPages);
    }
    if (cov.status === 'cancelled') return;

    await this.checkPublishingAndMaster(web, siteFeatureActive, webFeatureActive, publishingPages);
  }

  /**
   * Read and analyse the stored page file. F1: a file whose known size is over the content read
   * limit is not requested at all, and a provider answer of notDownloaded is treated the same way.
   */
  private async readPageFile(
    web: IWebInfo,
    rec: IListItemRecord,
    finding: IClassicPageFinding
  ): Promise<IAspxAnalysis | undefined> {
    const ctx = this.ctx;
    const consequence = 'inline script and web parts in the file were not checked.';
    if (rec.sizeBytes !== undefined && rec.sizeBytes > ctx.settings.maxContentBytes) {
      finding.notes.push(this.sizeNote('The page file', rec.sizeBytes, consequence));
      return undefined;
    }
    let file: IFileText;
    try {
      file = await ctx.provider.getFileText(web.url, rec.fileRef, ctx.settings.maxContentBytes);
    } catch (e) {
      finding.notes.push(
        r(
          'CLS-NOTE-FILE',
          'The page file could not be read (' + errorText(e) + '); inline script in the file was not checked.'
        )
      );
      return undefined;
    }
    if (file.notDownloaded) {
      finding.notes.push(this.sizeNote('The page file', file.sizeBytes, consequence));
      return undefined;
    }
    if (file.truncated)
      finding.notes.push(
        r(
          'CLS-NOTE-TRUNCATED',
          'The page file is larger than the content read limit; only the first part was analysed.'
        )
      );
    try {
      return analyseAspxFile(file.text, ctx.parser, {
        webServerRelative: web.serverRelativeUrl,
        siteServerRelative: this.siteServerRelative
      });
    } catch (e) {
      finding.notes.push(
        r(
          'CLS-NOTE-FILE',
          'The page file could not be read (' + errorText(e) + '); inline script in the file was not checked.'
        )
      );
      return undefined;
    }
  }

  /** F3: remember the welcome page and navigation targets of the web being scanned. */
  private readWebPageContext(web: IWebInfo): void {
    const base = web.url.replace(/\/+$/, '') + '/';
    this.welcomeKey = web.welcomePage
      ? pageLinkKey(absoluteFromServerRelative(web.url, web.welcomePage))
      : undefined;
    if (!web.navigationUrls) {
      this.navKeys = undefined;
      return;
    }
    const keys: { [key: string]: boolean } = {};
    web.navigationUrls.forEach((u) => {
      const k = typeof u === 'string' ? pageLinkKey(u, base) : undefined;
      if (k) keys[k] = true;
    });
    this.navKeys = keys;
  }

  /** F1: note on a finding that a file was not read because of its size. */
  private sizeNote(what: string, sizeBytes: number | undefined, consequence: string): IReason {
    this.sizeSkipped++;
    return r(
      'CLS-NOTE-NOT-READ-SIZE',
      what +
        ' was not read because it is ' +
        (sizeBytes !== undefined ? describeBytes(sizeBytes) + ', ' : '') +
        'larger than the content read limit of ' +
        describeBytes(this.ctx.settings.maxContentBytes) +
        '; ' +
        consequence
    );
  }

  private async scanList(
    web: IWebInfo,
    list: IListInfo,
    cov: IWebCoverage,
    partial: (reason: IReason) => void,
    publishingPages: IClassicPageFinding[]
  ): Promise<void> {
    const ctx = this.ctx;
    cov.listsInspected++;
    const extensions =
      list.baseTemplate === LIST_TEMPLATE.posts
        ? undefined
        : list.baseTemplate === LIST_TEMPLATE.documentLibrary
          ? PAGE_FILE_EXTENSIONS_DOCUMENT_LIBRARY.slice()
          : PAGE_FILE_EXTENSIONS_PAGE_LIBRARY.slice();
    let continuation: string | undefined;
    let guard = 0;
    do {
      if (this.aborted) {
        cov.status = 'cancelled';
        cov.reasons.push(
          r('CLS-SCAN-CANCELLED', "The scan was cancelled while reading the list '" + list.title + "'.")
        );
        return;
      }
      let page;
      try {
        page = await ctx.provider.getListItems(
          web.url,
          list.id,
          { fields: CLASSIC_PAGE_FIELDS.slice(), fileExtensions: extensions },
          { continuation, pageSize: this.pageSize }
        );
      } catch (e) {
        partial(
          r(
            isAccessDenied(e) ? 'CLS-SCAN-LIST-DENIED' : 'CLS-SCAN-LIST-ERROR',
            "The list '" +
              list.title +
              "' could not be " +
              (continuation ? 'fully ' : '') +
              'read (' +
              errorText(e) +
              '); its pages are ' +
              (continuation ? 'only partly' : 'not') +
              ' included.'
          )
        );
        return;
      }
      for (let i = 0; i < page.items.length; i++) {
        if (this.aborted) {
          cov.status = 'cancelled';
          cov.reasons.push(
            r('CLS-SCAN-CANCELLED', "The scan was cancelled while inspecting pages in '" + list.title + "'.")
          );
          return;
        }
        const rec = page.items[i];
        if (extensions) {
          const leaf = (rec.fileLeafRef || '').toLowerCase();
          if (
            !extensions.some(
              (x) => leaf.length > x.length && leaf.lastIndexOf('.' + x) === leaf.length - x.length - 1
            )
          )
            continue;
        }
        cov.pagesInspected++;
        this.result.pagesInspected++;
        const detection = detectPageType(rec, list.baseTemplate);
        if (detection.pageType === 'Modern') continue;
        try {
          const finding = await this.processPage(web, list, rec, detection);
          if (finding.pageType === 'PublishingPage') publishingPages.push(finding);
        } catch (e) {
          partial(
            r(
              'CLS-SCAN-PAGE-ERROR',
              "A page in '" + list.title + "' could not be analysed (" + errorText(e) + ').'
            )
          );
          ctx.logger.warn('Classic scanner: page analysis failed for item ' + rec.id + ' in list ' + list.id);
        }
      }
      continuation = page.continuation;
      guard++;
    } while (continuation && guard < 100000);
  }

  private async processPage(
    web: IWebInfo,
    list: IListInfo,
    rec: IListItemRecord,
    detection: IPageTypeDetection
  ): Promise<IClassicPageFinding> {
    const ctx = this.ctx;
    let pageType = detection.pageType as ClassicPageType;
    const isPost = list.baseTemplate === LIST_TEMPLATE.posts;
    const serverRelative = isPost
      ? list.rootFolderServerRelativeUrl.replace(/\/+$/, '') + '/Post.aspx?ID=' + rec.id
      : rec.fileRef;
    const pageUrl = absoluteFromServerRelative(web.url, serverRelative);
    const location: IFindingLocation = {
      siteUrl: ctx.siteUrl,
      webUrl: web.url,
      pageUrl,
      serverRelativeUrl: rec.fileRef || serverRelative,
      listTitle: list.title,
      listId: list.id,
      itemId: rec.id
    };
    const finding: IClassicPageFinding = {
      kind: 'classic-page',
      id: makeFindingId('classic-page', pageUrl),
      location,
      pageType,
      title: rec.title || rec.fileLeafRef,
      contentTypeId: rec.contentTypeId,
      contentTypeName: rec.contentTypeName,
      webParts: [],
      textLength: 0,
      imageCount: 0,
      linkCount: 0,
      sizeBytes: rec.sizeBytes,
      author: rec.author,
      editor: rec.editor,
      created: rec.created,
      modified: rec.modified,
      scriptFindingIds: [],
      notes: [r('CLS-DETECT', 'Detected as ' + pageType + ' (' + detection.rule + ').')]
    };
    this.result.classicPages.push(finding);

    // F3: is this the web's home page, and does the web's navigation link to it?
    const pageKey = pageLinkKey(pageUrl);
    if (this.welcomeKey !== undefined) finding.isWelcomePage = !!pageKey && pageKey === this.welcomeKey;
    if (this.navKeys !== undefined) finding.inSiteNavigation = !!pageKey && this.navKeys[pageKey] === true;
    const hrefs: string[] = [];
    let linksRead = false;

    // Web parts through the limited web part manager.
    let records: IWebPartRecord[] | undefined;
    if (!isPost && pageType !== 'DelveBlogPage') {
      try {
        records = await ctx.provider.getWebParts(web.url, rec.fileRef);
      } catch (e) {
        finding.notes.push(
          r(
            'CLS-NOTE-WEBPARTS',
            'Web parts could not be read (' +
              errorText(e) +
              '); web parts found in the page markup are listed instead where possible.'
          )
        );
      }
    }

    // Stored page file for web part, custom and publishing pages.
    let aspx: IAspxAnalysis | undefined;
    if (pageType === 'WebPartPage' || pageType === 'AspxPage' || pageType === 'PublishingPage') {
      aspx = await this.readPageFile(web, rec, finding);
      if (aspx && pageType === 'AspxPage' && aspx.isWebPartPageDocument) {
        // Live run (Round 3, L-7d): a web part page uploaded as a file keeps an empty
        // HTML_x0020_File_x0020_Type, so PnP rule 1 misses it; its page directive still names it.
        pageType = 'WebPartPage';
        finding.pageType = pageType;
        finding.notes.push(
          r(
            'CLS-DETECT-WPP-MARKUP',
            'Reclassified as WebPartPage: the HTML file type field is empty, but the page directive declares a web part page document (meta:progid SharePoint.WebPartPage.Document).'
          )
        );
      }
      if (aspx && aspx.zoneIds.length) finding.layoutHint = 'Web part zones: ' + aspx.zoneIds.join(', ');
      if (aspx && pageType === 'AspxPage') {
        linksRead = true;
        aspx.hrefs.forEach((h) => hrefs.push(h));
      }
    }

    // Authored content fields.
    let authored: IAuthoredContentAnalysis | undefined;
    const contentField =
      pageType === 'WikiPage'
        ? 'WikiField'
        : pageType === 'PublishingPage'
          ? 'PublishingPageContent'
          : pageType === 'BlogPage'
            ? 'Body'
            : undefined;
    if (contentField) {
      const raw = rec.fields[contentField];
      authored = analyseAuthoredContent(raw === null || raw === undefined ? '' : String(raw), ctx.parser);
      finding.textLength = authored.textLength;
      finding.imageCount = authored.imageCount;
      finding.linkCount = authored.linkCount;
      linksRead = true;
      authored.hrefs.forEach((h) => hrefs.push(h));
      if (authored.layoutHint) finding.layoutHint = authored.layoutHint;
      if (authored.trivialJavascriptLinks > 0) {
        finding.notes.push(
          r(
            'CLS-NOTE-JS-LINKS',
            authored.trivialJavascriptLinks +
              ' empty javascript: link(s) were found and ignored (they do nothing).'
          )
        );
      }
    } else if (aspx && pageType === 'AspxPage') {
      finding.textLength = aspx.textLength;
      finding.imageCount = aspx.imageCount;
      finding.linkCount = aspx.linkCount;
    }

    if (pageType === 'PublishingPage') {
      const layoutRaw = rec.fields.PublishingPageLayout;
      if (layoutRaw !== undefined && layoutRaw !== null && String(layoutRaw).trim()) {
        const s = String(layoutRaw);
        const comma = s.indexOf(', ');
        const url = (comma >= 0 ? s.substring(0, comma) : s).trim();
        finding.pageLayout = { url, name: fileNameOf(url).replace(/\.aspx$/i, '') };
      } else {
        finding.notes.push(r('CLS-NOTE-LAYOUT', 'The page layout could not be determined.'));
      }
    }

    // Merge web parts from the web part manager and the page markup.
    const merged = this.mergeWebParts(records, aspx, authored, pageType);
    finding.webParts = merged.map((m) => m.instance);
    const closed = finding.webParts.filter((w) => w.isClosed).length;
    if (closed > 0)
      finding.notes.push(
        r(
          'CLS-NOTE-CLOSED',
          closed + ' closed web part(s) are on the page; they are not visible to readers but still stored.'
        )
      );

    // Script customisations.
    const scripts: IScriptCustomisationFinding[] = [];
    const seen: { [k: string]: boolean } = {};
    const addScript = (s: IScriptCustomisationFinding): void => {
      const key = s.carrier + '|' + (s.scriptHash || '') + '|' + (s.linkedUrl || '');
      if (seen[key]) return;
      seen[key] = true;
      scripts.push(s);
    };
    let idx = 0;
    for (let i = 0; i < merged.length; i++) {
      const m = merged[i];
      const t = m.instance.typeName.toLowerCase();
      if (t.indexOf('scripteditorwebpart') >= 0) {
        if (m.content === undefined) {
          addScript(
            this.unknownScript(
              finding,
              'ScriptEditorWebPart',
              idx++,
              m,
              'The Script Editor content was not exposed by SharePoint, so its behaviour is unknown.'
            )
          );
        } else {
          addScript(
            await this.makeScript(finding, 'ScriptEditorWebPart', idx++, { text: m.content, mode: 'html' }, m)
          );
        }
      } else if (t.indexOf('contenteditorwebpart') >= 0) {
        const link = (m.contentLink || '').trim();
        const inline = m.content || '';
        if (inline) {
          const a = analyseAuthoredContent(inline, ctx.parser);
          finding.textLength = (finding.textLength || 0) + a.textLength;
          finding.imageCount = (finding.imageCount || 0) + a.imageCount;
          finding.linkCount = (finding.linkCount || 0) + a.linkCount;
          linksRead = true;
          a.hrefs.forEach((h) => hrefs.push(h));
        }
        if (link) {
          addScript(await this.makeLinkedContentScript(finding, idx++, link, inline, m));
        } else if (inline && /<script\b|<iframe\b|\son[a-z]+\s*=|javascript:/i.test(inline)) {
          addScript(
            await this.makeScript(finding, 'ContentEditorInline', idx++, { text: inline, mode: 'html' }, m)
          );
        }
      }
      const js = (m.jsLink || '').trim();
      if (js) {
        const custom = js
          .split('|')
          .map((x) => x.trim())
          .filter((x) => x && !STANDARD_JSLINK_PATTERN.test(x));
        if (custom.length) {
          const urls = custom.map((x) =>
            absoluteFromServerRelative(
              web.url,
              expandUrlTokens(x, web.serverRelativeUrl, this.siteServerRelative)
            )
          );
          const linked = await this.readLinks(
            urls.map((u) => ({ url: u, mode: modeForUrl(u) })),
            finding.location.pageUrl || web.url
          );
          addScript(this.buildScript(finding, 'JSLink', idx++, { text: '', mode: 'js', linked }, m, urls[0]));
        }
      }
    }
    if (authored) {
      const carrierForContent: ScriptCarrier = pageType === 'WikiPage' ? 'WikiInlineScript' : 'Other';
      for (let i = 0; i < authored.embeddedCodeBlocks.length; i++) {
        const s = await this.makeScript(finding, 'ScriptEditorWebPart', idx++, {
          text: authored.embeddedCodeBlocks[i],
          mode: 'html'
        });
        s.notes.push(r('SCR-NOTE-EMBEDDED', 'Embedded code block stored inside the page content.'));
        addScript(s);
      }
      if (authored.inlineScriptMarkup) {
        const s = await this.makeScript(finding, carrierForContent, idx++, {
          text: authored.inlineScriptMarkup,
          mode: 'html'
        });
        s.notes.push(
          r('SCR-NOTE-CONTENT', 'Script found inside the page content field (' + contentField + ').')
        );
        addScript(s);
      }
    }
    if (aspx) {
      // Web parts declared in the file that the web part manager did not return.
      if (records !== undefined) {
        const known = records.map((w) => normaliseGuid(w.id));
        for (let i = 0; i < aspx.webParts.length; i++) {
          const w = aspx.webParts[i];
          if (w.id && known.indexOf(w.id) >= 0) continue;
          const t = w.typeName.toLowerCase();
          if (t.indexOf('scripteditorwebpart') >= 0 && w.content !== undefined) {
            addScript(
              await this.makeScript(
                finding,
                'ScriptEditorWebPart',
                idx++,
                { text: w.content, mode: 'html' },
                this.markupToMerged(w)
              )
            );
          }
        }
      }
      const pieces = aspx.customScripts.slice();
      aspx.customScriptLinks.forEach((l) =>
        pieces.push('<script src="' + l.replace(/"/g, '&quot;') + '"></script>')
      );
      if (pieces.length) {
        const s = await this.makeScript(finding, 'PageInlineScript', idx++, {
          text: pieces.join('\n'),
          mode: 'html'
        });
        s.notes.push(
          r(
            'SCR-NOTE-PAGE-INLINE',
            'Script added to the page file beyond the standard SharePoint page template. ' +
              aspx.standardScriptCount +
              ' standard SharePoint script block(s) were recognised and ignored.'
          )
        );
        addScript(s);
      }
    }

    scripts.forEach((s) => {
      this.result.scriptCustomisations.push(s);
      finding.scriptFindingIds.push(s.id);
    });
    if (linksRead) finding.outboundLinks = this.sameTenantLinks(hrefs, pageUrl);
    return finding;
  }

  /** F3: absolute same-tenant http(s) link targets, fragment removed, de-duplicated, at most MAX_OUTBOUND_LINKS. */
  private sameTenantLinks(hrefs: string[], pageUrl: string): string[] {
    const out: string[] = [];
    const seen: { [k: string]: boolean } = {};
    for (let i = 0; i < hrefs.length && out.length < MAX_OUTBOUND_LINKS; i++) {
      const res = resolveRef(hrefs[i], pageUrl, this.tenantHosts);
      if (!res.sameTenant || !res.resolvedUrl || (res.scheme !== 'http' && res.scheme !== 'https')) continue;
      const hash = res.resolvedUrl.indexOf('#');
      const url = hash >= 0 ? res.resolvedUrl.substring(0, hash) : res.resolvedUrl;
      if (seen[url]) continue;
      seen[url] = true;
      out.push(url);
    }
    return out;
  }

  private markupToMerged(w: IMarkupWebPart): IMergedWebPart {
    return {
      instance: { id: w.id, title: w.title, typeName: w.typeName, zoneId: w.zoneId },
      content: w.content,
      contentLink: w.contentLink,
      jsLink: w.jsLink
    };
  }

  private mergeWebParts(
    records: IWebPartRecord[] | undefined,
    aspx: IAspxAnalysis | undefined,
    authored: IAuthoredContentAnalysis | undefined,
    pageType: ClassicPageType
  ): IMergedWebPart[] {
    const out: IMergedWebPart[] = [];
    const markupById: { [id: string]: IMarkupWebPart } = {};
    if (aspx) {
      aspx.webParts.forEach((w) => {
        if (w.id) markupById[w.id] = w;
      });
    }
    if (records) {
      records.forEach((rec) => {
        const props = rec.properties || {};
        const id = normaliseGuid(rec.id);
        const fromMarkup = id ? markupById[id] : undefined;
        let typeName = shortTypeName(rec.typeName, props);
        if (typeName === 'Unknown' && fromMarkup) typeName = fromMarkup.typeName;
        const copied: IWebPartRecord['properties'] = {};
        COPIED_WEB_PART_PROPERTIES.forEach((p) => {
          const v = prop(props, p);
          if (v !== undefined && v !== '') copied[p] = v;
        });
        const content = prop(props, 'Content');
        const contentValue =
          content !== undefined && content !== ''
            ? content
            : fromMarkup && fromMarkup.content !== undefined
              ? fromMarkup.content
              : content;
        if (contentValue !== undefined) copied.ContentLength = contentValue.length;
        const isWikiPart = !!authored && authored.webPartPlaceholderIds.indexOf(id || '') >= 0;
        out.push({
          instance: {
            id: rec.id,
            title: rec.title,
            typeName,
            zoneId:
              rec.zoneId ||
              (isWikiPart || pageType === 'WikiPage' ? 'wiki' : fromMarkup ? fromMarkup.zoneId : undefined),
            zoneIndex: rec.zoneIndex,
            isClosed: rec.isClosed,
            isHidden: rec.hidden,
            properties: copied
          },
          content: contentValue,
          contentLink: prop(props, 'ContentLink') || (fromMarkup ? fromMarkup.contentLink : undefined),
          jsLink: prop(props, 'JSLink') || (fromMarkup ? fromMarkup.jsLink : undefined)
        });
      });
      return out;
    }
    // Web part manager unavailable: fall back to markup.
    if (aspx) aspx.webParts.forEach((w) => out.push(this.markupToMerged(w)));
    if (authored && pageType === 'WikiPage') {
      authored.webPartPlaceholderIds.forEach((g) => {
        if (!out.some((o) => normaliseGuid(o.instance.id) === g))
          out.push({ instance: { id: g, typeName: 'Unknown', zoneId: 'wiki' } });
      });
    }
    return out;
  }

  private locationFor(page: IClassicPageFinding): IFindingLocation {
    const l = page.location;
    return {
      siteUrl: l.siteUrl,
      webUrl: l.webUrl,
      pageUrl: l.pageUrl,
      serverRelativeUrl: l.serverRelativeUrl,
      listTitle: l.listTitle,
      listId: l.listId,
      itemId: l.itemId
    };
  }

  private scriptId(
    page: IClassicPageFinding,
    carrier: ScriptCarrier,
    index: number,
    wp?: IMergedWebPart
  ): string {
    return makeFindingId(
      'script-customisation',
      page.location.pageUrl,
      carrier,
      wp && wp.instance.id ? wp.instance.id : 'n' + index
    );
  }

  private unknownScript(
    page: IClassicPageFinding,
    carrier: ScriptCarrier,
    index: number,
    wp: IMergedWebPart | undefined,
    why: string
  ): IScriptCustomisationFinding {
    const profile: IScriptProfile = {
      kind: 'unknown',
      signals: [r('SCR-UNKNOWN', why)],
      sharePointDataScope: 'none',
      usesListsOrExcelOnly: false,
      thirdPartyLibraries: [],
      externalHosts: []
    };
    return {
      kind: 'script-customisation',
      id: this.scriptId(page, carrier, index, wp),
      location: this.locationFor(page),
      carrier,
      pageFindingId: page.id,
      webPartId: wp ? wp.instance.id : undefined,
      webPartTitle: wp ? wp.instance.title : undefined,
      scriptLength: 0,
      profile,
      dependencies: [],
      notes: []
    };
  }

  private buildScript(
    page: IClassicPageFinding,
    carrier: ScriptCarrier,
    index: number,
    source: IScriptSource,
    wp?: IMergedWebPart,
    linkedUrl?: string,
    extraDeps?: IExternalDependency[]
  ): IScriptCustomisationFinding {
    const analysis = profileScript(source, {
      pageUrl: page.location.pageUrl || page.location.webUrl,
      tenantHosts: this.tenantHosts,
      parser: this.ctx.parser
    });
    const notes = analysis.notes;
    const tooLarge = (source.linked || []).filter((l) => l.notReadForSize).length;
    if (tooLarge > 0) {
      notes.push(
        r(
          'CLS-NOTE-NOT-READ-SIZE',
          tooLarge +
            ' linked file(s) were not read because they are larger than the content read limit of ' +
            describeBytes(this.ctx.settings.maxContentBytes) +
            '; what they do is unknown.'
        )
      );
    }
    return {
      kind: 'script-customisation',
      id: this.scriptId(page, carrier, index, wp),
      location: this.locationFor(page),
      carrier,
      pageFindingId: page.id,
      webPartId: wp ? wp.instance.id : undefined,
      webPartTitle: wp ? wp.instance.title : undefined,
      linkedUrl,
      scriptLength: analysis.scriptLength,
      scriptHash: analysis.scriptHash,
      profile: analysis.profile,
      dependencies: (extraDeps || []).concat(analysis.dependencies),
      notes
    };
  }

  private async makeScript(
    page: IClassicPageFinding,
    carrier: ScriptCarrier,
    index: number,
    source: IScriptSource,
    wp?: IMergedWebPart
  ): Promise<IScriptCustomisationFinding> {
    const base = page.location.pageUrl || page.location.webUrl;
    const srcs = findReadableScriptSources(source.text, source.mode, {
      pageUrl: base,
      tenantHosts: this.tenantHosts,
      parser: this.ctx.parser
    });
    const linked = srcs.length
      ? await this.readLinks(
          srcs.map((u) => ({ url: u, mode: 'js' as ScriptTextMode })),
          base
        )
      : undefined;
    return this.buildScript(page, carrier, index, { text: source.text, mode: source.mode, linked }, wp);
  }

  private async makeLinkedContentScript(
    page: IClassicPageFinding,
    index: number,
    link: string,
    inline: string,
    wp: IMergedWebPart
  ): Promise<IScriptCustomisationFinding> {
    const base = page.location.pageUrl || page.location.webUrl;
    const res = resolveRef(link, base, this.tenantHosts);
    const extraDeps: IExternalDependency[] = [];
    let linked: ILinkedText[];
    if (res.resolvedUrl && res.sameTenant) {
      linked = await this.readLinks([{ url: res.resolvedUrl, mode: modeForUrl(res.resolvedUrl) }], base);
    } else {
      linked = [
        {
          url: link,
          mode: 'html',
          error: res.external
            ? 'hosted outside the tenant at ' + res.host + '; not read'
            : 'the address could not be resolved'
        }
      ];
      if (res.external) {
        extraDeps.push({
          kind: 'other',
          reference: link,
          resolvedUrl: res.resolvedUrl,
          host: res.host,
          originClass: 'blocked-other',
          sandboxIncompatible: true,
          needsAllowList: false,
          reason: r('SCR-DEP-CONTENT-LINK-EXTERNAL', 'Content Editor content loaded from outside the tenant.')
        });
      }
    }
    return this.buildScript(
      page,
      'ContentEditorContentLink',
      index,
      { text: inline, mode: 'html', linked },
      wp,
      res.resolvedUrl || link,
      extraDeps
    );
  }

  /** Read same-tenant linked files (and their own tenant script sources) up to the configured limits. */
  private async readLinks(
    initial: { url: string; mode: ScriptTextMode }[],
    baseUrl: string
  ): Promise<ILinkedText[]> {
    const out: ILinkedText[] = [];
    const visited: string[] = [];
    let frontier = initial;
    for (let depth = 0; depth < MAX_LINK_DEPTH && frontier.length; depth++) {
      const next: { url: string; mode: ScriptTextMode }[] = [];
      for (let i = 0; i < frontier.length; i++) {
        const item = frontier[i];
        const key = item.url.toLowerCase();
        if (visited.indexOf(key) >= 0) continue;
        visited.push(key);
        if (out.length >= MAX_LINKED_FILES_PER_SCRIPT) {
          out.push({
            url: item.url,
            mode: item.mode,
            error: 'more linked files than the per-script limit; not read'
          });
          continue;
        }
        if (this.aborted) {
          out.push({ url: item.url, mode: item.mode, error: 'scan cancelled' });
          continue;
        }
        const linked = await this.readOne(item.url, item.mode);
        out.push(linked);
        if (linked.text && linked.mode === 'html') {
          findReadableScriptSources(linked.text, 'html', {
            pageUrl: item.url || baseUrl,
            tenantHosts: this.tenantHosts,
            parser: this.ctx.parser
          }).forEach((u) => next.push({ url: u, mode: 'js' }));
        }
      }
      frontier = next;
    }
    return out;
  }

  private async readOne(url: string, mode: ScriptTextMode): Promise<ILinkedText> {
    if (!isReadableInScope(url, this.ctx.siteUrl)) {
      return { url, mode, error: 'stored in another site collection outside the scan scope; not read' };
    }
    const path = serverRelativeOf(url);
    if (!path) return { url, mode, error: 'the address could not be resolved' };
    // Re-check after decoding: a dot segment could step outside the site collection (review L10).
    if (/(^|\/)\.\.?(\/|$)/.test(path))
      return { url, mode, error: 'the address contains relative path segments; not read' };
    try {
      const f = await this.ctx.provider.getFileText(
        this.ctx.siteUrl,
        path,
        this.ctx.settings.maxContentBytes
      );
      if (f.notDownloaded) {
        this.sizeSkipped++;
        return {
          url,
          mode,
          notReadForSize: true,
          error:
            'the file is ' +
            (f.sizeBytes !== undefined ? describeBytes(f.sizeBytes) + ', ' : '') +
            'larger than the content read limit of ' +
            describeBytes(this.ctx.settings.maxContentBytes) +
            '; not read'
        };
      }
      return { url, mode, text: f.text, truncated: f.truncated };
    } catch (e) {
      return { url, mode, error: errorText(e) };
    }
  }

  private async checkPublishingAndMaster(
    web: IWebInfo,
    siteFeatureActive: boolean | undefined,
    webFeatureActive: boolean,
    publishingPages: IClassicPageFinding[]
  ): Promise<void> {
    const template = (web.webTemplate || '').toUpperCase();
    const inRetirement = PUBLISHING_RETIREMENT_TEMPLATES.indexOf(template) >= 0;
    const masters = [web.customMasterUrl, web.masterUrl].filter(
      (m): m is string => !!m && DEFAULT_MASTER_PAGES.indexOf(fileNameOf(m).toLowerCase()) < 0
    );
    const customMasters: string[] = [];
    masters.forEach((m) => {
      if (customMasters.indexOf(m) < 0) customMasters.push(m);
    });

    for (let i = 0; i < customMasters.length; i++) {
      await this.scanMasterPage(web, customMasters[i]);
    }

    if (webFeatureActive || inRetirement) {
      const notes: IReason[] = [];
      if (webFeatureActive)
        notes.push(
          r('CLS-PUB-WEB-FEATURE', 'The SharePoint Server Publishing feature is active on this web.')
        );
      if (siteFeatureActive)
        notes.push(
          r('CLS-PUB-SITE-FEATURE', 'The publishing infrastructure feature is active on the site collection.')
        );
      if (inRetirement) {
        notes.push(
          r(
            'CLS-PUB-TEMPLATE-RETIRING',
            'The web template ' +
              template +
              ' is on the Microsoft list of classic templates that can no longer be created from 1 March 2027. Existing sites keep working.'
          )
        );
      }
      const layouts: string[] = [];
      publishingPages.forEach((p) => {
        const n = p.pageLayout && p.pageLayout.name;
        if (n && layouts.indexOf(n) < 0) layouts.push(n);
      });
      const finding: IPublishingSiteFinding = {
        kind: 'publishing-site',
        id: makeFindingId('publishing-site', web.url),
        location: { siteUrl: this.ctx.siteUrl, webUrl: web.url },
        webTemplate: web.webTemplate,
        templateInRetirementList: inRetirement,
        publishingSiteFeatureActive: !!siteFeatureActive,
        publishingWebFeatureActive: webFeatureActive,
        publishingPageCount: publishingPages.length,
        pageLayoutsInUse: layouts,
        customMasterPage: customMasters.length ? customMasters[0] : undefined,
        notes
      };
      if (customMasters.length) {
        notes.push(
          r(
            'CLS-PUB-CUSTOM-MASTER',
            'A custom master page (' +
              fileNameOf(customMasters[0]) +
              ') is in use; its branding and any script in it need a modern equivalent.'
          )
        );
      }
      this.result.publishingSites.push(finding);
    }
  }

  /** Inspect a custom master page for custom script. Returns the script finding id when one was recorded. */
  private async scanMasterPage(web: IWebInfo, masterUrl: string): Promise<string | undefined> {
    const name = fileNameOf(masterUrl);
    const absolute = /^https?:/i.test(masterUrl) ? masterUrl : absoluteFromServerRelative(web.url, masterUrl);
    const location: IFindingLocation = {
      siteUrl: this.ctx.siteUrl,
      webUrl: web.url,
      pageUrl: absolute,
      serverRelativeUrl: serverRelativeOf(absolute)
    };
    const id = makeFindingId('script-customisation', web.url, 'CustomMasterPage', masterUrl);
    const unreadable = (why: string, notes: IReason[]): string => {
      this.result.scriptCustomisations.push({
        kind: 'script-customisation',
        id,
        location,
        carrier: 'CustomMasterPage',
        linkedUrl: absolute,
        scriptLength: 0,
        profile: {
          kind: 'unknown',
          signals: [
            r(
              'SCR-UNKNOWN',
              'The custom master page ' + name + ' ' + why + ', so any script in it is unknown.'
            )
          ],
          sharePointDataScope: 'none',
          usesListsOrExcelOnly: false,
          thirdPartyLibraries: [],
          externalHosts: []
        },
        dependencies: [],
        notes
      });
      return id;
    };
    let text: string;
    let truncated = false;
    try {
      const f = await this.ctx.provider.getFileText(
        web.url,
        serverRelativeOf(absolute) || masterUrl,
        this.ctx.settings.maxContentBytes
      );
      if (f.notDownloaded) {
        return unreadable('was not read because of its size', [
          this.sizeNote('The custom master page ' + name, f.sizeBytes, 'any script in it is unknown.')
        ]);
      }
      text = f.text;
      truncated = f.truncated;
    } catch (e) {
      return unreadable('could not be read (' + errorText(e) + ')', []);
    }
    const aspx = analyseAspxFile(text, this.ctx.parser, {
      webServerRelative: web.serverRelativeUrl,
      siteServerRelative: this.siteServerRelative
    });
    const pieces = aspx.customScripts.slice();
    aspx.customScriptLinks.forEach((l) =>
      pieces.push('<script src="' + l.replace(/"/g, '&quot;') + '"></script>')
    );
    if (!pieces.length) {
      this.result.warnings.push(
        r(
          'CLS-MASTER-CUSTOM',
          'The web ' +
            web.url +
            ' uses the custom master page ' +
            name +
            '. No custom script was found in it; its branding needs a modern equivalent.'
        )
      );
      return undefined;
    }
    const snippet = pieces.join('\n');
    const srcs = findReadableScriptSources(snippet, 'html', {
      pageUrl: absolute,
      tenantHosts: this.tenantHosts,
      parser: this.ctx.parser
    });
    const linked = srcs.length
      ? await this.readLinks(
          srcs.map((u) => ({ url: u, mode: 'js' as ScriptTextMode })),
          absolute
        )
      : undefined;
    const analysis = profileScript(
      { text: snippet, mode: 'html', linked },
      { pageUrl: absolute, tenantHosts: this.tenantHosts, parser: this.ctx.parser }
    );
    const notes = analysis.notes.slice();
    notes.push(
      r(
        'SCR-NOTE-MASTER',
        'Script in the custom master page ' +
          name +
          ' runs on every page of the web. ' +
          aspx.standardScriptCount +
          ' standard SharePoint script block(s) were ignored.'
      )
    );
    if (truncated)
      notes.push(
        r(
          'CLS-NOTE-TRUNCATED',
          'The master page is larger than the content read limit; only the first part was analysed.'
        )
      );
    this.result.scriptCustomisations.push({
      kind: 'script-customisation',
      id,
      location,
      carrier: 'CustomMasterPage',
      linkedUrl: absolute,
      scriptLength: analysis.scriptLength,
      scriptHash: analysis.scriptHash || stableHash(normaliseForHash(snippet)),
      profile: analysis.profile,
      dependencies: analysis.dependencies,
      notes
    });
    return id;
  }
}

export function createClassicScanner(options?: IClassicScannerOptions): ISiteScanner {
  return {
    id: 'classic',
    scanSite(ctx: ISiteScanContext): Promise<ISiteScanResult> {
      return new ClassicSiteScan(ctx, options || {}).run();
    }
  };
}
