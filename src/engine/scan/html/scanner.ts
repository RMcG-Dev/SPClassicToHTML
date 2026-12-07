/**
 * HTML page scanner (WS-C, R1-3). Inventories uploaded HTML pages (.html / .htm files in the Site Pages
 * library, list template 119) in every web of a site collection and analyses each one with
 * analyseHtmlDocument. Read-only: it uses only ISharePointProvider read methods.
 *
 * Identification: an HTML page is an item in a list with base template 119 whose file extension is html
 * or htm. .html files in ordinary document libraries are not HTML pages and are not reported. When the
 * item's content type id is read, it is checked against the HTML Page content type id prefix published in
 * the SharePoint /_html guidance (HTML_PAGE_CONTENT_TYPE_ID_PREFIX; child content types also match), and
 * the finding carries a note saying whether the item has that content type.
 */
/* eslint-disable require-atomic-updates -- each web's coverage object is local to one scanWeb call and is
   never shared between concurrent tasks, so updates after an await cannot race. */
import type {
  AbsoluteUrl,
  IHtmlAnalysis,
  IHtmlPageFinding,
  IHtmlPagesSettings,
  IFileText,
  IListInfo,
  IListItemRecord,
  IReason,
  ISiteScanContext,
  ISiteScanResult,
  ISiteScanner,
  IWebCoverage,
  RiskRating
} from '../../../contracts';
import { isProviderError, makeFindingId } from '../../../contracts';
import { HTML_EXTENSIONS, HTML_PAGE_MAX_BYTES, LIST_TEMPLATE, originOf, tenantHostsFor } from '../../shared';
import { analyseHtmlDocument } from './analyse';
import { maxRisk, ruleReason } from './rules';

/**
 * Content type id prefix of the HTML Page content type (SharePoint /_html guidance). An item's content type
 * id equals it or starts with it (child content types are valid).
 */
export const HTML_PAGE_CONTENT_TYPE_ID_PREFIX =
  '0x0101009D1CB255DA76424F860D91F20E6C411800EE3B4FE2C29A4DCDB55229ADEB3DBFE4';

/** True when a content type id is the HTML Page content type or a child of it (case-insensitive hex). */
export function isHtmlPageContentTypeId(contentTypeId: string | undefined): boolean {
  if (!contentTypeId) return false;
  return contentTypeId.trim().toUpperCase().indexOf(HTML_PAGE_CONTENT_TYPE_ID_PREFIX.toUpperCase()) === 0;
}

/** Page size used when listing Site Pages items. */
export const HTML_SCAN_PAGE_SIZE = 100;
/** Safety valve: stop paging a single library after this many pages of results. */
export const HTML_SCAN_MAX_LIST_PAGES = 1000;

function errorText(e: unknown): string {
  if (isProviderError(e)) return e.kind + (e.status ? ' (HTTP ' + e.status + ')' : '');
  return 'unexpected error';
}

function errorKind(e: unknown): string {
  return isProviderError(e) ? e.kind : 'error';
}

function extensionOf(item: IListItemRecord): string {
  if (item.fileType) return item.fileType.toLowerCase().replace(/^\./, '');
  const m = /\.([^.\/]+)$/.exec(item.fileLeafRef || item.fileRef || '');
  return m ? m[1].toLowerCase() : '';
}

function reason(ruleId: string, text: string): IReason {
  return { ruleId, text };
}

/** HTML-NOTE-NOT-READ-SIZE: plain-language note for a file not read because of its size. */
function notReadForSize(sizeBytes: number | undefined, maxBytes: number): IReason {
  return reason(
    'HTML-NOTE-NOT-READ-SIZE',
    (sizeBytes !== undefined ? 'The file is ' + sizeBytes + ' bytes, larger' : 'The file is larger') +
      ' than the ' +
      maxBytes +
      ' bytes this scan reads, so its content was not analysed.'
  );
}

/** COV-SIZE-SKIPPED: per-web coverage reason when files were not read because of their size. */
export function sizeSkippedReason(count: number, maxBytes: number): IReason {
  return reason(
    'COV-SIZE-SKIPPED',
    count +
      ' HTML page file(s) in this web were not read because they are larger than the ' +
      maxBytes +
      ' bytes this scan reads. Their content was not analysed, so findings for them are incomplete.'
  );
}

function cancelledCoverage(webUrl: AbsoluteUrl): IWebCoverage {
  return {
    webUrl,
    status: 'cancelled',
    listsInspected: 0,
    pagesInspected: 0,
    reasons: [
      reason('HTML-SCAN-CANCELLED', 'The scan was cancelled before HTML pages in this web were checked.')
    ]
  };
}

class HtmlScanner implements ISiteScanner {
  public readonly id: 'html' = 'html';

  public async scanSite(ctx: ISiteScanContext): Promise<ISiteScanResult> {
    const result: ISiteScanResult = {
      classicPages: [],
      publishingSites: [],
      scriptCustomisations: [],
      htmlPages: [],
      webCoverage: [],
      pagesInspected: 0,
      warnings: []
    };
    const tenantHosts = tenantHostsFor(ctx.siteUrl);

    for (let w = 0; w < ctx.webUrls.length; w++) {
      const webUrl = ctx.webUrls[w];
      if (ctx.signal.aborted) {
        for (let r = w; r < ctx.webUrls.length; r++)
          result.webCoverage.push(cancelledCoverage(ctx.webUrls[r]));
        break;
      }
      const before = result.htmlPages.length;
      const cov = await this.scanWeb(ctx, webUrl, tenantHosts, result);
      const notRead = result.htmlPages
        .slice(before)
        .filter((p) => p.notes.some((n) => n.ruleId === 'HTML-NOTE-NOT-READ-SIZE')).length;
      if (notRead > 0) {
        cov.reasons.push(
          sizeSkippedReason(notRead, Math.min(ctx.settings.maxContentBytes, HTML_PAGE_MAX_BYTES + 1))
        );
      }
      result.webCoverage.push(cov);
      result.pagesInspected += cov.pagesInspected;
    }
    return result;
  }

  private async scanWeb(
    ctx: ISiteScanContext,
    webUrl: AbsoluteUrl,
    tenantHosts: string[],
    result: ISiteScanResult
  ): Promise<IWebCoverage> {
    const cov: IWebCoverage = {
      webUrl,
      status: 'scanned',
      listsInspected: 0,
      pagesInspected: 0,
      reasons: []
    };
    const markPartial = (r: IReason): void => {
      if (cov.status === 'scanned') cov.status = 'partial';
      cov.reasons.push(r);
    };

    // HTML pages settings (feature and 'Allow HTML files').
    let settings: IHtmlPagesSettings | undefined;
    try {
      settings = await ctx.provider.getHtmlPagesSettings(webUrl);
      cov.htmlPagesSettings = settings;
    } catch (e) {
      cov.reasons.push(
        reason(
          'HTML-SCAN-SETTINGS-UNREADABLE',
          'The HTML pages settings for this web could not be read (' +
            errorText(e) +
            '); they are reported as unknown.'
        )
      );
    }

    // Web: template and HTML Field Security allow list.
    let allowListDomains: string[] | undefined;
    try {
      const web = await ctx.provider.getWeb(webUrl);
      cov.webTemplate = web.webTemplate;
      allowListDomains = web.htmlFieldSecurityDomains;
      if (!allowListDomains) {
        cov.reasons.push(
          reason(
            'HTML-SCAN-ALLOWLIST-UNKNOWN',
            'The HTML Field Security allow list could not be read; external links are reported as needing an allow-list entry.'
          )
        );
      }
    } catch (e) {
      if (errorKind(e) === 'access-denied') {
        cov.status = 'access-denied';
        cov.reasons.push(
          reason(
            'HTML-SCAN-WEB-ACCESS-DENIED',
            'You do not have access to this web, so its HTML pages were not checked.'
          )
        );
        return cov;
      }
      markPartial(
        reason(
          'HTML-SCAN-WEB-UNREADABLE',
          'Web details could not be read (' + errorText(e) + '); the allow list is unknown.'
        )
      );
    }

    if (ctx.signal.aborted) {
      cov.status = 'cancelled';
      cov.reasons.push(
        reason('HTML-SCAN-CANCELLED', 'The scan was cancelled while this web was being checked.')
      );
      return cov;
    }

    let lists: IListInfo[];
    try {
      lists = await ctx.provider.getLists(webUrl);
    } catch (e) {
      const kind = errorKind(e);
      cov.status = kind === 'access-denied' ? 'access-denied' : 'error';
      cov.reasons.push(
        reason(
          kind === 'access-denied' ? 'HTML-SCAN-LISTS-ACCESS-DENIED' : 'HTML-SCAN-LISTS-ERROR',
          'The libraries in this web could not be listed (' +
            errorText(e) +
            '), so its HTML pages were not checked.'
        )
      );
      return cov;
    }

    const sitePages = lists.filter((l) => l.baseTemplate === LIST_TEMPLATE.wikiPageLibrary);
    cov.reasons.push(
      reason(
        'HTML-SCAN-SITEPAGES-ONLY',
        'Only the Site Pages library is checked for HTML pages. Microsoft stores HTML pages there; .html files in other document libraries are ordinary files, not HTML pages, and are not reported.'
      )
    );
    if (sitePages.length === 0) {
      cov.reasons.push(
        reason('HTML-SCAN-NO-SITEPAGES', 'This web has no Site Pages library, so it has no HTML pages.')
      );
    }

    for (let li = 0; li < sitePages.length; li++) {
      const list = sitePages[li];
      if (ctx.signal.aborted) {
        cov.status = 'cancelled';
        cov.reasons.push(
          reason('HTML-SCAN-CANCELLED', 'The scan was cancelled while this web was being checked.')
        );
        return cov;
      }
      cov.listsInspected++;
      let continuation: string | undefined;
      let pages = 0;
      do {
        let page;
        try {
          page = await ctx.provider.getListItems(
            webUrl,
            list.id,
            { fields: [], fileExtensions: HTML_EXTENSIONS.slice() },
            { pageSize: HTML_SCAN_PAGE_SIZE, continuation }
          );
        } catch (e) {
          const kind = errorKind(e);
          const text =
            kind === 'access-denied'
              ? 'You do not have access to the library "' +
                list.title +
                '", so its HTML pages were not checked.'
              : kind === 'not-found'
                ? 'The library "' +
                  list.title +
                  '" was not found when its items were read; it may have been removed.'
                : 'Items in the library "' +
                  list.title +
                  '" could not be read (' +
                  errorText(e) +
                  '); some HTML pages may be missing.';
          markPartial(reason('HTML-SCAN-LIST-' + kind.toUpperCase(), text));
          break;
        }
        for (let i = 0; i < page.items.length; i++) {
          if (ctx.signal.aborted) {
            cov.status = 'cancelled';
            cov.reasons.push(
              reason(
                'HTML-SCAN-CANCELLED',
                'The scan was cancelled while this web was being checked; results for it are incomplete.'
              )
            );
            return cov;
          }
          const item = page.items[i];
          if (HTML_EXTENSIONS.indexOf(extensionOf(item)) < 0) continue;
          const finding = await this.inspectPage(
            ctx,
            webUrl,
            list,
            item,
            settings,
            tenantHosts,
            allowListDomains
          );
          result.htmlPages.push(finding);
          cov.pagesInspected++;
        }
        continuation = page.continuation;
        pages++;
        if (continuation && pages >= HTML_SCAN_MAX_LIST_PAGES) {
          markPartial(
            reason(
              'HTML-SCAN-PAGING-LIMIT',
              'The library "' +
                list.title +
                '" has more items than this scan reads; some HTML pages may be missing.'
            )
          );
          break;
        }
      } while (continuation);
    }
    return cov;
  }

  private async inspectPage(
    ctx: ISiteScanContext,
    webUrl: AbsoluteUrl,
    list: IListInfo,
    item: IListItemRecord,
    settings: IHtmlPagesSettings | undefined,
    tenantHosts: string[],
    allowListDomains: string[] | undefined
  ): Promise<IHtmlPageFinding> {
    const pageUrl = (originOf(webUrl) || '') + item.fileRef;
    const notes: IReason[] = [];
    const finding: IHtmlPageFinding = {
      kind: 'html-page',
      id: makeFindingId('html-page', pageUrl),
      location: {
        siteUrl: ctx.siteUrl,
        webUrl,
        pageUrl,
        serverRelativeUrl: item.fileRef,
        listTitle: list.title,
        listId: list.id,
        itemId: item.id
      },
      fileName: item.fileLeafRef,
      allowHtmlFiles: settings ? settings.allowHtmlFiles : 'unknown',
      dependencies: [],
      patterns: [],
      risk: 'medium',
      riskReasons: [],
      contentAnalysed: false,
      notes
    };
    if (item.title) finding.title = item.title;
    if (item.author) finding.author = item.author;
    if (item.editor) finding.editor = item.editor;
    if (item.created) finding.created = item.created;
    if (item.modified) finding.modified = item.modified;
    if (item.sizeBytes !== undefined) {
      finding.sizeBytes = item.sizeBytes;
      finding.overSizeCap = item.sizeBytes > HTML_PAGE_MAX_BYTES;
    }
    if (item.contentTypeId) {
      notes.push(
        isHtmlPageContentTypeId(item.contentTypeId)
          ? reason(
              'HTML-NOTE-HTML-PAGE-CONTENT-TYPE',
              'The item has the HTML Page content type, so SharePoint renders it as an HTML page under the HTML page sandbox rules.'
            )
          : reason(
              'HTML-NOTE-NOT-HTML-PAGE-CONTENT-TYPE',
              'The item does not have the HTML Page content type (content type id ' +
                (item.contentTypeId.length > 200 ? item.contentTypeId.slice(0, 200) + '...' : item.contentTypeId) +
                '), so SharePoint may not render it as an HTML page. The sandbox findings apply once it is created as an HTML page.'
            )
      );
    }
    if (settings && settings.htmlPagesFeature === 'inactive') {
      notes.push(
        reason(
          'HTML-NOTE-FEATURE-INACTIVE',
          'The HTML pages feature is not active on this web, so this file may not display as an HTML page (not yet confirmed by Microsoft).'
        )
      );
    }
    if (settings && settings.allowHtmlFiles === 'disabled') {
      notes.push(
        reason(
          'HTML-NOTE-HTML-FILES-DISABLED',
          "'Allow HTML files' is turned off for this site's Site Pages library."
        )
      );
    }

    const maxBytes = Math.min(ctx.settings.maxContentBytes, HTML_PAGE_MAX_BYTES + 1);
    let analysis: IHtmlAnalysis | undefined;
    let truncated = false;

    if (item.sizeBytes !== undefined && item.sizeBytes > maxBytes) {
      truncated = true;
      notes.push(notReadForSize(item.sizeBytes, maxBytes));
    } else {
      let file: IFileText | undefined;
      try {
        file = await ctx.provider.getFileText(webUrl, item.fileRef, maxBytes);
        truncated = file.truncated;
        if (file.sizeBytes !== undefined && finding.sizeBytes === undefined) {
          finding.sizeBytes = file.sizeBytes;
          finding.overSizeCap = file.sizeBytes > HTML_PAGE_MAX_BYTES;
        }
        if (file.notDownloaded) {
          // F1: the provider learned the size first and did not download the file.
          truncated = true;
          notes.push(notReadForSize(file.sizeBytes, maxBytes));
        } else {
          const doc = ctx.parser.parse(file.text);
          analysis = analyseHtmlDocument(doc, file.text, pageUrl, { tenantHosts, allowListDomains });
          if (truncated) {
            notes.push(
              reason(
                'HTML-NOTE-TRUNCATED',
                'Only the first ' + maxBytes + ' bytes of the file were read; findings cover that part only.'
              )
            );
          }
        }
      } catch (e) {
        truncated = true;
        notes.push(
          reason(
            'HTML-NOTE-READ-FAILED',
            'The file content could not be read or analysed (' + errorText(e) + ').'
          )
        );
        ctx.logger.warn('HTML page could not be analysed: ' + pageUrl + ' (' + errorText(e) + ')');
      }
    }

    if (analysis) {
      finding.dependencies = analysis.dependencies;
      finding.patterns = analysis.patterns;
      finding.risk = analysis.risk;
      finding.riskReasons = analysis.riskReasons.slice();
      if (!finding.title && analysis.title) finding.title = analysis.title;
    }

    if (finding.overSizeCap && !finding.riskReasons.some((r) => r.ruleId === 'HTML-PAGE-OVERSIZE')) {
      finding.risk = 'high';
      finding.riskReasons.unshift(ruleReason('HTML-PAGE-OVERSIZE'));
    }

    finding.contentAnalysed = !truncated && analysis !== undefined;
    if (!finding.contentAnalysed) {
      // Provisional: at least medium until the page is reviewed.
      const provisional: RiskRating = maxRisk(finding.risk, 'medium');
      finding.risk = provisional;
      finding.riskReasons = finding.riskReasons.filter((r) => r.ruleId !== 'HTML-RISK-LOW');
      finding.riskReasons.push(ruleReason('HTML-CONTENT-NOT-ANALYSED'));
    }
    return finding;
  }
}

export function createHtmlScanner(): ISiteScanner {
  return new HtmlScanner();
}
