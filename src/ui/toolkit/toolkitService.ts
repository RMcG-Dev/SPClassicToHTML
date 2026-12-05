/**
 * IToolkitService over the Round 2 toolkit engine (Phase 2 wiring). NOT write code: it reads Site Pages
 * through the READ provider (GET only), generates templates and runs checks. The axe-core audit runs
 * only inside the single sandboxed frame (SandboxFrame.tsx, D-039).
 */
import {
  type AbsoluteUrl,
  type HtmlTemplateId,
  type IAssessmentResult,
  type IGeneratedHtml,
  type IHtmlCheckReport,
  type IHtmlParser,
  type IHtmlTemplate,
  type ISharePointProvider,
  type ISitePagesHtmlFile,
  type ITemplateParameters,
  type IThemeInput,
  type IThemeTokens,
  type IToolkitService
} from '../../contracts';
import { HTML_TEMPLATES, generateHtmlTemplate, readThemeTokens } from '../../engine/toolkit';
import {
  buildAuditDocument,
  checkHtml,
  parseAxeMessage,
  sanitiseForAudit,
  writeCheckReportHtml
} from '../../engine/toolkit/checks';
import { isWithinSite, normaliseSiteUrl } from '../../engine/shared';
import { createSandboxAxeRunner } from './SandboxFrame';
import { AXE_SOURCE } from './axe/axeSource.generated';

const MAX_HTML_BYTES = 10 * 1024 * 1024;
const SITE_PAGES_TEMPLATE = 119;

export interface IToolkitServiceDeps {
  readProvider: ISharePointProvider;
  parser: IHtmlParser;
  tenantHosts: string[];
  /** Theme of the hosting page (ThemeProvider + Brand Center font variables). */
  themeInput: IThemeInput;
  /** Site collection hosting the web part: only its theme is readable (D-038). */
  siteCollectionUrl: AbsoluteUrl;
  getAssessment: () => IAssessmentResult | undefined;
  /** Receives every check report of a Site Pages file, for the HTML page report extras. */
  onCheckReport?: (report: IHtmlCheckReport) => void;
  /** Disable the sandboxed axe audit (tests, or hosts without a DOM). */
  disableAxe?: boolean;
  now?: () => string;
}

export class ToolkitService implements IToolkitService {
  private readonly _d: IToolkitServiceDeps;
  private readonly _now: () => string;

  public constructor(deps: IToolkitServiceDeps) {
    this._d = deps;
    this._now = deps.now || ((): string => new Date().toISOString());
  }

  public async getThemeTokens(siteUrl?: AbsoluteUrl): Promise<IThemeTokens> {
    const same = !siteUrl || isWithinSite(siteUrl, this._d.siteCollectionUrl);
    if (same) return readThemeTokens({ ...this._d.themeInput, siteUrl: siteUrl || this._d.siteCollectionUrl }, this._now());
    const tokens = readThemeTokens({ siteUrl }, this._now());
    return {
      ...tokens,
      unavailable: [
        {
          ruleId: 'THEME-OTHER-SITE',
          text:
            "This site's theme can only be read on a page in that site. Default colours and fonts are used; add the web part to a page in " +
            normaliseSiteUrl(siteUrl) +
            ' to use its theme (D-038).'
        }
      ].concat(tokens.unavailable)
    };
  }

  public listTemplates(): IHtmlTemplate[] {
    return HTML_TEMPLATES.slice();
  }

  public generate(templateId: HtmlTemplateId, params: ITemplateParameters, tokens: IThemeTokens): IGeneratedHtml {
    return generateHtmlTemplate(templateId, params, tokens, { tenantHosts: this._d.tenantHosts });
  }

  public async listSitePagesHtml(webUrl: AbsoluteUrl): Promise<ISitePagesHtmlFile[]> {
    const lists = await this._d.readProvider.getLists(webUrl);
    const sitePages = lists.filter((l) => l.baseTemplate === SITE_PAGES_TEMPLATE)[0];
    if (!sitePages) return [];
    const out: ISitePagesHtmlFile[] = [];
    let continuation: string | undefined;
    let guard = 0;
    do {
      const page = await this._d.readProvider.getListItems(
        webUrl,
        sitePages.id,
        { fields: [], fileExtensions: ['html', 'htm'] },
        { pageSize: 500, continuation }
      );
      page.items.forEach((i) => out.push({ fileName: i.fileLeafRef, serverRelativeUrl: i.fileRef, sizeBytes: i.sizeBytes }));
      continuation = page.continuation;
    } while (continuation && ++guard < 100);
    return out;
  }

  public async readSitePagesHtml(
    webUrl: AbsoluteUrl,
    serverRelativeUrl: string
  ): Promise<{ html: string; truncated: boolean; sizeBytes?: number }> {
    const f = await this._d.readProvider.getFileText(webUrl, serverRelativeUrl, MAX_HTML_BYTES);
    return { html: f.text, truncated: f.truncated, sizeBytes: f.sizeBytes };
  }

  public async checkHtml(input: {
    html: string;
    fileName: string;
    url?: AbsoluteUrl;
    source: IHtmlCheckReport['subject']['source'];
    tokens?: IThemeTokens;
  }): Promise<IHtmlCheckReport> {
    const axe = this._d.disableAxe
      ? undefined
      : createSandboxAxeRunner({ axeSource: AXE_SOURCE, buildAuditDocument, parseMessage: (data: unknown) => parseAxeMessage(data) });
    const report = await checkHtml({
      html: input.html,
      fileName: input.fileName,
      url: input.url,
      source: input.source,
      parser: this._d.parser,
      tokens: input.tokens,
      tenantHosts: this._d.tenantHosts,
      axe,
      now: this._now()
    });
    if (input.url && this._d.onCheckReport) this._d.onCheckReport(report);
    return report;
  }

  public writeCheckReportHtml(report: IHtmlCheckReport): string {
    return writeCheckReportHtml(report);
  }

  public getAssessment(): IAssessmentResult | undefined {
    return this._d.getAssessment();
  }

  /** Preview sanitiser (SandboxPreview): the same sanitiser as the audit. */
  public sanitise(html: string): string {
    return sanitiseForAudit(html, this._d.parser).html;
  }
}
