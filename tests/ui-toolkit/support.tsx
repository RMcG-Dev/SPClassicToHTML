/** Fakes and DOM helpers for the toolkit UI tests (WS-O). */
import type {
  HtmlTemplateId,
  IAssessmentResult,
  IGeneratedHtml,
  IHtmlCheckReport,
  IHtmlTemplate,
  ISitePagesHtmlFile,
  ITemplateParameters,
  IThemeTokens,
  IToolkitService,
  ThemePaletteSlot,
  ThemeSemanticSlot
} from '../../src/contracts';
import { act } from '../ui/helpers';

export const SITE = 'https://contoso.sharepoint.com/sites/intranet';

export const XSS = [
  '<img src=x onerror=alert(1)>',
  '"><script>alert(1)</script>',
  'javascript:alert(1)',
  "=cmd|' /C calc'!A0"
];

const PALETTE_SLOTS: ThemePaletteSlot[] = [
  'themePrimary',
  'themeLighterAlt',
  'themeLighter',
  'themeLight',
  'themeTertiary',
  'themeSecondary',
  'themeDarkAlt',
  'themeDark',
  'themeDarker',
  'neutralLighterAlt',
  'neutralLighter',
  'neutralLight',
  'neutralQuaternaryAlt',
  'neutralQuaternary',
  'neutralTertiaryAlt',
  'neutralTertiary',
  'neutralSecondary',
  'neutralPrimaryAlt',
  'neutralPrimary',
  'neutralDark',
  'black',
  'white'
];
const SEMANTIC_SLOTS: ThemeSemanticSlot[] = [
  'bodyBackground',
  'bodyText',
  'bodySubtext',
  'bodyDivider',
  'link',
  'linkHovered',
  'primaryButtonBackground',
  'primaryButtonText',
  'cardBackground',
  'focusBorder',
  'errorText'
];

export function makeTokens(overrides: Partial<IThemeTokens> = {}): IThemeTokens {
  const palette = {} as Record<ThemePaletteSlot, string>;
  PALETTE_SLOTS.forEach((s) => (palette[s] = '#0078d4'));
  palette.white = '#ffffff';
  palette.black = '#000000';
  const semantic = {} as Record<ThemeSemanticSlot, string>;
  SEMANTIC_SLOTS.forEach((s) => (semantic[s] = '#323130'));
  semantic.bodyBackground = '#ffffff';
  return {
    source: 'partial',
    siteUrl: SITE,
    capturedAt: '2026-12-05T10:00:00Z',
    isInverted: false,
    palette,
    semantic,
    fonts: {
      body: 'Segoe UI',
      heading: 'Segoe UI Semibold',
      monospace: 'Consolas',
      sizes: { small: '12px', medium: '14px', large: '18px', xLarge: '20px', xxLarge: '28px', superLarge: '42px' }
    },
    unavailable: [{ ruleId: 'THEME-FONT-BRAND', text: 'Brand Center fonts were not available; Segoe UI is used.' }],
    ...overrides
  };
}

export const TEMPLATES: IHtmlTemplate[] = [
  {
    id: 'landing',
    name: 'Landing page',
    description: 'A welcome page with sections.',
    parameters: [
      { name: 'title', label: 'Title', kind: 'text', required: true, maxLength: 20 },
      { name: 'subtitle', label: 'Subtitle', kind: 'multiline', required: false, maxLength: 200 },
      { name: 'logoUrl', label: 'Logo URL', kind: 'url', required: false },
      { name: 'logoAlt', label: 'Logo text alternative', kind: 'text', required: false, maxLength: 100 },
      { name: 'sections', label: 'Sections', kind: 'sections', required: false, maxItems: 2, maxLength: 50 }
    ]
  },
  {
    id: 'kpi',
    name: 'KPI page',
    description: 'Key figures.',
    parameters: [
      { name: 'title', label: 'Title', kind: 'text', required: true, maxLength: 80 },
      { name: 'kpis', label: 'Figures', kind: 'kpis', required: true, maxItems: 4 },
      { name: 'cards', label: 'Cards', kind: 'cards', required: false, maxItems: 3 }
    ]
  }
];

export function makeReport(overrides: Partial<IHtmlCheckReport> = {}): IHtmlCheckReport {
  return {
    schema: 'classic-to-html-pages/html-check',
    contractsVersion: '2.0.0',
    generatedAt: '2026-12-05T10:00:00Z',
    subject: { fileName: 'news.html', sizeBytes: 2048, source: 'local-file' },
    findings: [
      {
        category: 'accessibility',
        severity: 'high',
        ruleId: 'A11Y-IMG-ALT',
        message: 'An image has no text alternative.',
        location: { selector: 'img.hero', line: 12, snippet: '<img src="hero.png">' },
        remediation: 'Add an alt attribute that describes the image.',
        source: 'static',
        wcag: ['1.1.1']
      },
      {
        category: 'brand',
        severity: 'low',
        ruleId: 'BRAND-OFF-PALETTE',
        message: 'A colour is not in the site palette.',
        remediation: 'Use a theme colour.',
        source: 'static'
      },
      {
        category: 'sandbox',
        severity: 'medium',
        ruleId: 'HTML-DEP-SCRIPT-EXTERNAL',
        message: 'An external script will not load in the sandbox.',
        remediation: 'Bundle the script inline.',
        source: 'sandbox-rules'
      }
    ],
    summary: {
      accessibility: { high: 1, medium: 0, low: 0, info: 0 },
      brand: { high: 0, medium: 0, low: 1, info: 0 },
      sandbox: { high: 0, medium: 1, low: 0, info: 0 },
      total: 3
    },
    axe: { ran: true, version: '4.14.1', violations: 1, incomplete: 2 },
    dynamicContentEvaluated: false,
    brandTokensSource: 'none',
    limitations: [{ ruleId: 'CHECK-LIMIT-1', text: 'Only the first frame of animation is considered.' }],
    ...overrides
  };
}

/** Fake toolkit service recording calls; each method's result can be replaced per test. */
export class FakeToolkitService implements IToolkitService {
  public calls: string[] = [];
  public tokens: IThemeTokens = makeTokens();
  public templates: IHtmlTemplate[] = TEMPLATES;
  public lastGenerate: { id: HtmlTemplateId; params: ITemplateParameters; tokens: IThemeTokens } | undefined;
  public generated: IGeneratedHtml = {
    templateId: 'landing',
    fileName: 'landing.html',
    html: '<!DOCTYPE html><html><body><h1>Hello</h1><script>alert(1)</script></body></html>',
    warnings: [{ ruleId: 'TPL-LOGO-DROPPED', text: 'The logo was dropped because it is not on this tenant.' }],
    contrast: [
      { pair: 'bodyText on bodyBackground', foreground: '#323130', background: '#ffffff', ratio: 12.6312, required: 4.5, passes: true },
      { pair: 'link on cardBackground', foreground: '#999999', background: '#ffffff', ratio: 2.8467, required: 4.5, passes: false }
    ]
  };
  public files: ISitePagesHtmlFile[] = [
    { fileName: 'news.html', serverRelativeUrl: '/sites/intranet/SitePages/news.html', sizeBytes: 4096 },
    { fileName: 'team.html', serverRelativeUrl: '/sites/intranet/SitePages/team.html' }
  ];
  public read = { html: '<html><body><p>Site page</p></body></html>', truncated: false, sizeBytes: 44 };
  public report: IHtmlCheckReport = makeReport();
  public lastCheck: Parameters<IToolkitService['checkHtml']>[0] | undefined;
  public reportHtml = '<!DOCTYPE html><html><body>report</body></html>';

  public getThemeTokens(siteUrl?: string): Promise<IThemeTokens> {
    this.calls.push('getThemeTokens:' + (siteUrl || ''));
    return Promise.resolve(this.tokens);
  }
  public listTemplates(): IHtmlTemplate[] {
    return this.templates;
  }
  public generate(id: HtmlTemplateId, params: ITemplateParameters, tokens: IThemeTokens): IGeneratedHtml {
    this.calls.push('generate:' + id);
    this.lastGenerate = { id, params, tokens };
    return this.generated;
  }
  public listSitePagesHtml(webUrl: string): Promise<ISitePagesHtmlFile[]> {
    this.calls.push('listSitePagesHtml:' + webUrl);
    return Promise.resolve(this.files);
  }
  public readSitePagesHtml(webUrl: string, serverRelativeUrl: string): Promise<{ html: string; truncated: boolean; sizeBytes?: number }> {
    this.calls.push('readSitePagesHtml:' + serverRelativeUrl);
    return Promise.resolve(this.read);
  }
  public checkHtml(input: Parameters<IToolkitService['checkHtml']>[0]): Promise<IHtmlCheckReport> {
    this.calls.push('checkHtml:' + input.source);
    this.lastCheck = input;
    return Promise.resolve(this.report);
  }
  public writeCheckReportHtml(report: IHtmlCheckReport): string {
    this.calls.push('writeCheckReportHtml:' + report.subject.fileName);
    return this.reportHtml;
  }
  public getAssessment(): IAssessmentResult | undefined {
    return undefined;
  }
}

/** Set a React-controlled input or textarea value and fire the input event. */
export function typeInto(el: Element | null, value: string): void {
  if (!el) throw new Error('typeInto: element not found');
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  act(() => {
    if (desc && desc.set) desc.set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** Input (or textarea) carrying data-field=name. */
export function field(root: ParentNode, name: string): HTMLInputElement {
  const el = root.querySelector('[data-field="' + name + '"]');
  if (!el) throw new Error('No field ' + name);
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el as HTMLInputElement;
  const inner = el.querySelector('input,textarea');
  if (!inner) throw new Error('No input in field ' + name);
  return inner as HTMLInputElement;
}

/** Pick files on an input type=file. */
export function chooseFiles(input: HTMLInputElement, files: File[]): void {
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  act(() => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

export interface ICapturedDownload {
  fileName: string;
  blob: Blob;
}

/** Capture Blob downloads made through src/ui/download.ts. Call restore() afterwards. */
export function captureDownloads(): { downloads: ICapturedDownload[]; restore: () => void } {
  const downloads: ICapturedDownload[] = [];
  const blobs: Blob[] = [];
  const U = URL as unknown as { createObjectURL: unknown; revokeObjectURL: unknown };
  const oldC = U.createObjectURL;
  const oldR = U.revokeObjectURL;
  U.createObjectURL = (b: Blob) => {
    blobs.push(b);
    return 'blob:mock-' + blobs.length;
  };
  U.revokeObjectURL = () => undefined;
  const spy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ fileName: this.download, blob: blobs[blobs.length - 1] });
  });
  return {
    downloads,
    restore: () => {
      spy.mockRestore();
      U.createObjectURL = oldC;
      // download.ts revokes on a 1 s timer; keep a no-op where jsdom has none so a late timer cannot throw.
      U.revokeObjectURL = oldR || (() => undefined);
    }
  };
}

export function blobText(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(b);
  });
}

/** Let pending promises (and React updates) settle. */
export async function settle(times: number = 4): Promise<void> {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}
