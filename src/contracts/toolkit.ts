/**
 * Contracts 2.0 - HTML TOOLKIT (Round 2) and script routes: theme tokens, templates,
 * pre-publish checks, HTML starter files and SPFx scaffolds.
 */
import type { AbsoluteUrl, FindingId, IReason, IsoDateTime, Severity } from './common';

// ---- Theme tokens (WS-M) --------------------------------------------------------------------

/** Fluent palette slots captured from the site theme. */
export type ThemePaletteSlot =
  | 'themePrimary'
  | 'themeLighterAlt'
  | 'themeLighter'
  | 'themeLight'
  | 'themeTertiary'
  | 'themeSecondary'
  | 'themeDarkAlt'
  | 'themeDark'
  | 'themeDarker'
  | 'neutralLighterAlt'
  | 'neutralLighter'
  | 'neutralLight'
  | 'neutralQuaternaryAlt'
  | 'neutralQuaternary'
  | 'neutralTertiaryAlt'
  | 'neutralTertiary'
  | 'neutralSecondary'
  | 'neutralPrimaryAlt'
  | 'neutralPrimary'
  | 'neutralDark'
  | 'black'
  | 'white';

export type ThemeSemanticSlot =
  | 'bodyBackground'
  | 'bodyText'
  | 'bodySubtext'
  | 'bodyDivider'
  | 'link'
  | 'linkHovered'
  | 'primaryButtonBackground'
  | 'primaryButtonText'
  | 'cardBackground'
  | 'focusBorder'
  | 'errorText';

/** Plain values the UI reads from the SPFx ThemeProvider and CSS variables (F-11). Untrusted strings. */
export interface IThemeInput {
  siteUrl?: AbsoluteUrl;
  palette?: Partial<Record<ThemePaletteSlot, string>>;
  semanticColors?: Partial<Record<ThemeSemanticSlot, string>>;
  isInverted?: boolean;
  /** Font family names from the theme (fonts.medium.fontFamily and so on). */
  fonts?: { body?: string; heading?: string; monospace?: string };
  /** Brand Center font CSS variables read with getComputedStyle (--fontFamilyCustomFont100 and so on). */
  brandFontVariables?: Record<string, string>;
}

export interface IThemeTokens {
  /** 'site-theme' when every value came from the site; 'partial' when some fell back; 'fallback' when none did. */
  source: 'site-theme' | 'partial' | 'fallback';
  siteUrl?: AbsoluteUrl;
  capturedAt: IsoDateTime;
  isInverted: boolean;
  /** Validated colours (#rrggbb). */
  palette: Record<ThemePaletteSlot, string>;
  semantic: Record<ThemeSemanticSlot, string>;
  fonts: {
    body: string;
    heading: string;
    monospace: string;
    /** CSS sizes, for example '14px'. */
    sizes: { small: string; medium: string; large: string; xLarge: string; xxLarge: string; superLarge: string };
  };
  /** Values that were unavailable and fell back, in plain language. */
  unavailable: IReason[];
}

// ---- Templates (WS-M) -------------------------------------------------------------------------

export type HtmlTemplateId = 'landing' | 'article' | 'card-gallery' | 'kpi';

export interface ITemplateParameterDef {
  name: keyof ITemplateParameters;
  label: string;
  kind: 'text' | 'multiline' | 'url' | 'sections' | 'cards' | 'kpis';
  required: boolean;
  maxLength?: number;
  maxItems?: number;
}

export interface IHtmlTemplate {
  id: HtmlTemplateId;
  name: string;
  description: string;
  parameters: ITemplateParameterDef[];
}

/** Template parameters. Every string is untrusted user input: validated and escaped by the generator. */
export interface ITemplateParameters {
  title: string;
  subtitle?: string;
  /** Logo reference: a same-tenant absolute URL or a server-relative URL (Site Assets). Not embedded. */
  logoUrl?: string;
  logoAlt?: string;
  sections?: { heading: string; body: string }[];
  cards?: { title: string; text: string; linkUrl?: string }[];
  kpis?: { label: string; value: string; note?: string }[];
  /** BCP 47 language tag for <html lang>; default 'en'. */
  lang?: string;
}

export interface IContrastCheck {
  /** For example 'bodyText on bodyBackground'. */
  pair: string;
  foreground: string;
  background: string;
  ratio: number;
  /** WCAG 2.2 AA: 4.5 for normal text, 3 for large text and UI components. */
  required: number;
  passes: boolean;
}

export interface IGeneratedHtml {
  templateId: HtmlTemplateId;
  fileName: string;
  html: string;
  /** Validation and fallback notes (for example a parameter that was dropped). */
  warnings: IReason[];
  contrast: IContrastCheck[];
}

// ---- Pre-publish checks (WS-N) ------------------------------------------------------------------

export type HtmlCheckCategory = 'accessibility' | 'brand' | 'sandbox';

export interface IHtmlCheckFinding {
  category: HtmlCheckCategory;
  severity: Severity;
  /** Stable rule id, for example A11Y-IMG-ALT, BRAND-OFF-PALETTE, axe:color-contrast, HTML-DEP-SCRIPT-EXTERNAL. */
  ruleId: string;
  /** Plain-language description (escaped on output). */
  message: string;
  location?: { selector?: string; line?: number; snippet?: string };
  remediation: string;
  source: 'axe' | 'static' | 'sandbox-rules';
  /** WCAG success criteria, for example ['1.1.1']. */
  wcag?: string[];
}

export interface IHtmlCheckSummaryCounts {
  high: number;
  medium: number;
  low: number;
  info: number;
}

export interface IHtmlCheckReport {
  schema: 'classic-to-html-pages/html-check';
  contractsVersion: string;
  generatedAt: IsoDateTime;
  subject: {
    fileName: string;
    url?: AbsoluteUrl;
    sizeBytes: number;
    source: 'site-pages' | 'local-file' | 'template';
  };
  findings: IHtmlCheckFinding[];
  summary: {
    accessibility: IHtmlCheckSummaryCounts;
    brand: IHtmlCheckSummaryCounts;
    sandbox: IHtmlCheckSummaryCounts;
    total: number;
  };
  axe: { ran: boolean; version?: string; error?: string; violations?: number; incomplete?: number };
  /** Always false: the page's own scripts are stripped before the audit (A5). */
  dynamicContentEvaluated: false;
  /** Theme tokens source used for the brand check, or 'none' when no tokens were supplied. */
  brandTokensSource: IThemeTokens['source'] | 'none';
  limitations: IReason[];
}

/** One axe result as returned from the sandboxed audit frame (validated, capped, untrusted). */
export interface IAxeViolation {
  id: string;
  impact?: 'minor' | 'moderate' | 'serious' | 'critical';
  help: string;
  helpUrl?: string;
  tags: string[];
  nodes: { target: string[]; html?: string }[];
}

export interface IAxeRunResult {
  ran: boolean;
  version?: string;
  violations: IAxeViolation[];
  incomplete: number;
  error?: string;
}

/** Runs axe-core on a SANITISED document inside an isolated sandbox (implemented in the UI). */
export interface IAxeRunner {
  run(sanitisedHtml: string): Promise<IAxeRunResult>;
}

/** Per-page summary added to the tenant-wide HTML page report when a check has been run. */
export interface IHtmlPageCheckSummary {
  pageUrl: AbsoluteUrl;
  checkedAt: IsoDateTime;
  accessibility: IHtmlCheckSummaryCounts;
  brand: IHtmlCheckSummaryCounts;
}

// ---- Script routes (WS-J) -------------------------------------------------------------------------

export interface IHtmlStarterFile {
  id: string;
  sourceFindingId: FindingId;
  sourcePageUrl?: AbsoluteUrl;
  fileName: string;
  html: string;
  /** Data-access notes (documented LiveData manifest, F-10) or TODOs where undocumented. */
  dataNotes: IReason[];
  todos: IReason[];
  generatedAt: IsoDateTime;
  /** stableHash of html; an upload approval binds to it. */
  contentHash: string;
}

export interface ISpfxScaffoldBundle {
  id: string;
  sourceFindingId: FindingId;
  sourcePageUrl?: AbsoluteUrl;
  /** Suggested web part name, for example 'SalesDashboard'. */
  name: string;
  files: { path: string; content: string }[];
  requirements: {
    whatTheScriptDid: string[];
    dataSources: string[];
    externalCalls: string[];
    notes: IReason[];
  };
  generatedAt: IsoDateTime;
}
