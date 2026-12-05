/**
 * Pre-publish check for one HTML file (WS-N). Implements CheckHtml (src/contracts/modulesV2.ts).
 *
 * Order: size -> static accessibility rules -> brand rules -> sandbox rules -> optional rendered audit
 * (sanitiseForAudit, then IAxeRunner, implemented by the UI in a sandboxed frame). The page's own
 * scripts never run, so dynamicContentEvaluated is always false and the report says so (A5).
 *
 * Overlap between axe and the static rules: both are kept. When an axe rule has a static twin (for
 * example image-alt and A11Y-IMG-ALT), the axe finding says "Also checked by static rule ...". Keeping
 * both is the lowest-risk choice: the static rules still cover the page when axe cannot run, and the
 * two engines can disagree in useful ways (axe sees computed styles; the static rules see markup only).
 */
import { CONTRACTS_VERSION } from '../../../contracts';
import type {
  AbsoluteUrl,
  CheckHtml,
  HtmlCheckCategory,
  IAxeRunResult,
  IAxeViolation,
  IHtmlCheckFinding,
  IHtmlCheckReport,
  IHtmlCheckSummaryCounts,
  IReason,
  Severity
} from '../../../contracts';
import { HTML_PAGE_MAX_BYTES } from '../../shared/constants';
import { runAccessibilityRules } from './a11yRules';
import { normaliseAxeRunResult } from './auditDocument';
import { runBrandRules } from './brandRules';
import { cap, utf8Bytes, utf8Prefix } from './dom';
import { sanitiseForAudit } from './sanitise';
import { runSandboxRules } from './sandboxRules';

/** Host used for relative references when the check has no page address (treated as this tenant). */
export const LOCAL_CHECK_HOST = 'tenant.invalid';

export const LIMITATION_DYNAMIC_CONTENT: IReason = {
  ruleId: 'CHECK-LIMIT-DYNAMIC',
  text: "The page's own scripts were removed before the audit, so content they would create was not checked."
};

/** axe rule id -> static rule that checks the same thing. */
export const AXE_STATIC_TWINS: Readonly<Record<string, string>> = {
  'image-alt': 'A11Y-IMG-ALT',
  'input-image-alt': 'A11Y-IMG-ALT',
  'svg-img-alt': 'A11Y-IMG-ALT',
  'role-img-alt': 'A11Y-IMG-ALT',
  'html-has-lang': 'A11Y-LANG',
  'html-lang-valid': 'A11Y-LANG',
  'document-title': 'A11Y-TITLE',
  'page-has-heading-one': 'A11Y-HEADINGS',
  'heading-order': 'A11Y-HEADINGS',
  label: 'A11Y-FORM-LABEL',
  'select-name': 'A11Y-FORM-LABEL',
  'link-name': 'A11Y-LINK-TEXT',
  'color-contrast': 'A11Y-CONTRAST',
  'td-has-header': 'A11Y-TABLE-HEADERS',
  'duplicate-id': 'A11Y-DUP-ID',
  'duplicate-id-aria': 'A11Y-DUP-ID',
  'duplicate-id-active': 'A11Y-DUP-ID',
  'button-name': 'A11Y-BUTTON-NAME'
};

/** axe impact -> finding severity. */
export function severityFromImpact(impact: IAxeViolation['impact']): Severity {
  switch (impact) {
    case 'critical':
    case 'serious':
      return 'high';
    case 'moderate':
      return 'medium';
    case 'minor':
      return 'low';
    default:
      return 'medium';
  }
}

/** WCAG criteria from axe tags: wcag143 -> 1.4.3, wcag1410 -> 1.4.10. Level tags (wcag2aa) are ignored. */
export function wcagFromTags(tags: string[]): string[] {
  const out: string[] = [];
  tags.forEach((t) => {
    const m = /^wcag(\d)(\d)(\d{1,2})$/.exec(t);
    if (m) {
      const sc = m[1] + '.' + m[2] + '.' + m[3];
      if (out.indexOf(sc) < 0) out.push(sc);
    }
  });
  return out;
}

/** Maps validated axe violations to findings. */
export function mapAxeViolations(violations: IAxeViolation[]): IHtmlCheckFinding[] {
  return violations.map((v) => {
    const twin = AXE_STATIC_TWINS[v.id];
    const n = v.nodes.length;
    const first = v.nodes[0];
    const f: IHtmlCheckFinding = {
      category: 'accessibility',
      severity: severityFromImpact(v.impact),
      ruleId: 'axe:' + v.id,
      message:
        cap(v.help, 300) + ' (' + n + ' element' + (n === 1 ? '' : 's') + (n >= 20 ? ' or more' : '') + ').' +
        (twin ? ' Also checked by static rule ' + twin + '.' : ''),
      remediation:
        'Fix each listed element as the rule describes' + (v.helpUrl ? ' (axe-core guidance: ' + v.helpUrl + ')' : '') + '.',
      source: 'axe',
      wcag: wcagFromTags(v.tags)
    };
    if (first) {
      const loc: { selector?: string; snippet?: string } = {};
      if (first.target.length) loc.selector = cap(first.target.join(' '), 200);
      if (first.html) loc.snippet = cap(first.html, 200);
      f.location = loc;
    }
    return f;
  });
}

function emptySummary(): IHtmlCheckSummaryCounts {
  return { high: 0, medium: 0, low: 0, info: 0 };
}

/** Summary counts per category; 'critical' counts as high. */
export function summarise(findings: IHtmlCheckFinding[]): IHtmlCheckReport['summary'] {
  const s: Record<HtmlCheckCategory, IHtmlCheckSummaryCounts> = {
    accessibility: emptySummary(),
    brand: emptySummary(),
    sandbox: emptySummary()
  };
  findings.forEach((f) => {
    const bucket = s[f.category];
    if (!bucket) return;
    const sev = f.severity === 'critical' ? 'high' : f.severity;
    bucket[sev]++;
  });
  return { accessibility: s.accessibility, brand: s.brand, sandbox: s.sandbox, total: findings.length };
}

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
const CATEGORY_ORDER: Record<HtmlCheckCategory, number> = { accessibility: 0, brand: 1, sandbox: 2 };

function sortFindings(findings: IHtmlCheckFinding[]): IHtmlCheckFinding[] {
  return findings
    .map((f, i) => ({ f, i }))
    .sort(
      (a, b) =>
        CATEGORY_ORDER[a.f.category] - CATEGORY_ORDER[b.f.category] ||
        SEVERITY_ORDER[a.f.severity] - SEVERITY_ORDER[b.f.severity] ||
        a.i - b.i
    )
    .map((x) => x.f);
}

export const checkHtml: CheckHtml = async (input) => {
  const limitations: IReason[] = [];
  const findings: IHtmlCheckFinding[] = [];
  const raw = typeof input.html === 'string' ? input.html : '';
  const sizeBytes = utf8Bytes(raw);

  // ---- size ----
  let html = raw;
  if (sizeBytes > HTML_PAGE_MAX_BYTES) {
    html = utf8Prefix(raw, HTML_PAGE_MAX_BYTES);
    findings.push({
      category: 'sandbox',
      severity: 'high',
      ruleId: 'HTML-PAGE-OVERSIZE',
      message: 'The file is ' + sizeBytes + ' bytes, over the 10 MB limit for HTML pages (images and video excluded). SharePoint will not accept it as an HTML page.',
      remediation: 'Reduce the file below 10 MB, for example by moving embedded images or data to Site Assets.',
      source: 'sandbox-rules'
    });
    limitations.push({
      ruleId: 'CHECK-LIMIT-TRUNCATED',
      text: 'Only the first 10 MB of the file were checked.'
    });
  }

  const doc = input.parser.parse(html);

  // ---- static accessibility ----
  const a11y = runAccessibilityRules(doc);
  findings.push(...a11y.findings);
  limitations.push(...a11y.limitations);

  // ---- brand ----
  const brand = runBrandRules(doc, input.tokens, input.brandTolerance);
  findings.push(...brand.findings);
  limitations.push(...brand.limitations);

  // ---- sandbox ----
  let pageUrl: AbsoluteUrl | undefined = input.url;
  const tenantHosts = (input.tenantHosts || []).slice();
  if (!pageUrl) {
    pageUrl = 'https://' + LOCAL_CHECK_HOST + '/SitePages/' + encodeURIComponent(input.fileName || 'page.html');
    tenantHosts.push(LOCAL_CHECK_HOST);
    limitations.push({
      ruleId: 'CHECK-LIMIT-NO-URL',
      text: 'No page address was given, so relative references were treated as belonging to this tenant.'
    });
  }
  const sandbox = runSandboxRules(doc, html, pageUrl, { tenantHosts, allowListDomains: input.allowListDomains });
  sandbox.findings.forEach((f) => {
    // The size finding above already covers an oversize file.
    if (f.ruleId === 'HTML-PAGE-OVERSIZE' && findings.some((g) => g.ruleId === 'HTML-PAGE-OVERSIZE')) return;
    findings.push(f);
  });
  limitations.push(...sandbox.limitations);

  // ---- rendered audit (optional) ----
  const axe: IHtmlCheckReport['axe'] = { ran: false };
  if (input.axe) {
    const sanitised = sanitiseForAudit(html, input.parser);
    let result: IAxeRunResult | undefined;
    let failure: string | undefined;
    try {
      result = normaliseAxeRunResult(await input.axe.run(sanitised.html));
      if (!result) failure = 'The accessibility audit returned a result in an unexpected format, so it was ignored.';
    } catch (e) {
      failure = cap('The accessibility audit failed: ' + String((e && (e as Error).message) || e), 300);
    }
    if (result && result.ran) {
      axe.ran = true;
      if (result.version) axe.version = result.version;
      axe.violations = result.violations.length;
      axe.incomplete = result.incomplete;
      findings.push(...mapAxeViolations(result.violations));
      if (result.incomplete > 0) {
        limitations.push({
          ruleId: 'CHECK-LIMIT-AXE-INCOMPLETE',
          text: 'axe-core could not decide ' + result.incomplete + ' check(s) (for example contrast over images); these need a manual review.'
        });
      }
      if (sanitised.removed.length) {
        limitations.push({
          ruleId: 'CHECK-LIMIT-AUDIT-COPY',
          text: 'The rendered audit used a cleaned copy of the page: ' + sanitised.removed.map((r) => r.text).join(' ')
        });
      }
    } else {
      axe.ran = false;
      if (result && result.version) axe.version = result.version;
      axe.error = cap(failure || (result && result.error) || 'The accessibility audit did not run.', 300);
      limitations.push({
        ruleId: 'CHECK-LIMIT-AXE-FAILED',
        text: 'The rendered accessibility audit (axe-core) did not complete, so only the static rules were applied. Reason: ' + axe.error
      });
    }
  } else {
    limitations.push({
      ruleId: 'CHECK-LIMIT-AXE-NOT-RUN',
      text: 'The rendered accessibility audit (axe-core) was not run, so only the static rules were applied.'
    });
  }
  limitations.push(LIMITATION_DYNAMIC_CONTENT);

  const sorted = sortFindings(findings);
  const report: IHtmlCheckReport = {
    schema: 'classic-to-html-pages/html-check',
    contractsVersion: CONTRACTS_VERSION,
    generatedAt: input.now,
    subject: { fileName: input.fileName, sizeBytes, source: input.source },
    findings: sorted,
    summary: summarise(sorted),
    axe,
    dynamicContentEvaluated: false,
    brandTokensSource: input.tokens ? input.tokens.source : 'none',
    limitations
  };
  if (input.url) report.subject.url = input.url;
  return report;
};
