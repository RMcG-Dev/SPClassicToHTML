/**
 * Risk rules for HTML pages (WS-C). Exported so reports can list every rule with its level and wording.
 * Rule ids are stable: reports, CSV exports and tests key on them.
 *
 * Levels (brief, FINDINGS F-02):
 *  - high: something that will not work inside the HTML page sandbox and breaks functionality.
 *  - medium: something that needs an allow-list entry, a review or a check on a live tenant.
 *  - low: informational; does not raise the page's risk.
 */
import type { IReason, RiskRating, Severity } from '../../../contracts';

export type HtmlRuleId =
  | 'HTML-DEP-SAME-TENANT'
  | 'HTML-DEP-DATA-URI'
  | 'HTML-DEP-MICROSOFT-CDN'
  | 'HTML-DEP-EXTERNAL-SCRIPT'
  | 'HTML-DEP-PUBLIC-CDN-SUPPORTED-LIBRARY'
  | 'HTML-DEP-EXTERNAL-STYLESHEET'
  | 'HTML-DEP-EXTERNAL-FONT'
  | 'HTML-DEP-EXTERNAL-MEDIA'
  | 'HTML-DEP-EXTERNAL-OTHER'
  | 'HTML-DEP-OUTBOUND-CALL'
  | 'HTML-DEP-TENANT-DATA-CALL'
  | 'HTML-DEP-EXTERNAL-FORM'
  | 'HTML-DEP-LINK-ALLOW-LIST'
  | 'HTML-DEP-IFRAME-ALLOW-LIST'
  | 'HTML-DEP-ALLOW-LISTED'
  | 'HTML-DEP-OTHER-TENANT-LINK'
  | 'HTML-CODE-STORAGE'
  | 'HTML-CODE-COOKIE'
  | 'HTML-CODE-NETWORK-CALL'
  | 'HTML-CODE-OUTBOUND-UNRESOLVED'
  | 'HTML-CODE-EVAL'
  | 'HTML-CODE-NEW-FUNCTION'
  | 'HTML-CODE-INLINE-HANDLER'
  | 'HTML-CODE-JAVASCRIPT-URL'
  | 'HTML-CODE-DOCUMENT-WRITE'
  | 'HTML-CODE-META-REFRESH'
  | 'HTML-CODE-LARGE-INLINE-DATA'
  | 'HTML-CONTENT-EMBEDDED-INSTRUCTIONS'
  | 'HTML-PAGE-OVERSIZE'
  | 'HTML-CONTENT-NOT-ANALYSED'
  | 'HTML-RISK-LOW';

export interface IHtmlRiskRule {
  id: HtmlRuleId;
  /** Risk level this rule contributes to the page. */
  level: RiskRating;
  /** Severity used for code patterns raised by this rule. */
  severity: Severity;
  /** Short label for report tables. */
  title: string;
  /** Plain-language explanation used in risk reasons. */
  text: string;
  /** True when the rule relies on SharePoint behaviour Microsoft has not documented (verify on a live tenant). */
  unverified?: boolean;
}

export const HTML_RISK_RULES: ReadonlyArray<IHtmlRiskRule> = [
  // ---- high ----
  {
    id: 'HTML-DEP-EXTERNAL-SCRIPT',
    level: 'high',
    severity: 'high',
    title: 'External script',
    text: 'The page loads script from outside this tenant. HTML pages support only Chart.js, Mermaid, React, Fluent UI and Babylon.js from the Microsoft-managed CDN, so this script will not load and the features that depend on it will stop working.'
  },
  {
    id: 'HTML-DEP-PUBLIC-CDN-SUPPORTED-LIBRARY',
    level: 'high',
    severity: 'high',
    title: 'Supported library from a non-Microsoft CDN',
    text: 'The page loads a library that HTML pages support (Chart.js, Mermaid, React, Fluent UI or Babylon.js) from a public CDN. Only the Microsoft-managed CDN build is supported; switching the reference to that build should fix it.'
  },
  {
    id: 'HTML-DEP-OUTBOUND-CALL',
    level: 'high',
    severity: 'high',
    title: 'Outbound network call',
    text: 'The page script calls an external service (fetch, XMLHttpRequest, beacon, WebSocket or EventSource). SharePoint blocks arbitrary fetch requests and outbound API calls from HTML pages, so this data will not load.'
  },
  {
    id: 'HTML-DEP-EXTERNAL-FORM',
    level: 'high',
    severity: 'high',
    title: 'Form submits to an external site',
    text: 'A form on the page submits to a site outside this tenant. Outbound requests are blocked in HTML pages, so the form will not work as it does today.'
  },
  {
    id: 'HTML-CODE-STORAGE',
    level: 'high',
    severity: 'high',
    title: 'Browser storage',
    text: 'The page script uses browser storage (localStorage, sessionStorage or IndexedDB). The HTML page sandbox cannot access localStorage, so saved state and settings will not work. Session storage and IndexedDB are expected to behave the same way (not yet confirmed by Microsoft).',
    unverified: true
  },
  {
    id: 'HTML-CODE-COOKIE',
    level: 'high',
    severity: 'high',
    title: 'Cookie access',
    text: 'The page script reads or writes document.cookie. A sandboxed page has no access to cookies, so this is expected to fail (not yet confirmed by Microsoft).',
    unverified: true
  },
  {
    id: 'HTML-PAGE-OVERSIZE',
    level: 'high',
    severity: 'high',
    title: 'Page over 10 MB',
    text: 'The HTML file is larger than the 10 MB limit for HTML pages (images and video excluded). It needs to be reduced, for example by moving embedded data or images to Site Assets.'
  },
  // ---- medium ----
  {
    id: 'HTML-DEP-EXTERNAL-STYLESHEET',
    level: 'medium',
    severity: 'medium',
    title: 'External stylesheet',
    text: 'The page loads a stylesheet from outside this tenant. Content Security Policy isolation is expected to block it, so the page will look different. Copy the styles into the page or Site Assets.'
  },
  {
    id: 'HTML-DEP-EXTERNAL-FONT',
    level: 'medium',
    severity: 'medium',
    title: 'Remote font',
    text: 'The page loads a web font from outside this tenant. Content Security Policy isolation is expected to block it, so a fallback font will be shown.'
  },
  {
    id: 'HTML-DEP-EXTERNAL-MEDIA',
    level: 'medium',
    severity: 'medium',
    title: 'External image or media',
    text: 'The page shows images or media hosted outside this tenant. These are likely blocked by the page Content Security Policy; please verify on a live tenant, and consider moving them to Site Assets.',
    unverified: true
  },
  {
    id: 'HTML-DEP-LINK-ALLOW-LIST',
    level: 'medium',
    severity: 'medium',
    title: 'External link needs allow-list entry',
    text: "The page links to a domain outside SharePoint. Links to other domains work only when the domain is in the site's HTML Field Security allow list."
  },
  {
    id: 'HTML-DEP-IFRAME-ALLOW-LIST',
    level: 'medium',
    severity: 'medium',
    title: 'Embedded external content',
    text: 'The page embeds content from another site (iframe, embed or object). We expect it to need an HTML Field Security allow-list entry; this is not documented by Microsoft for HTML pages, so please verify on a live tenant.',
    unverified: true
  },
  {
    id: 'HTML-CODE-OUTBOUND-UNRESOLVED',
    level: 'medium',
    severity: 'medium',
    title: 'Network call with computed address',
    text: 'The page script makes a network call whose address is built at run time, so its destination could not be determined. If it targets an external service it will be blocked; please review.'
  },
  {
    id: 'HTML-CODE-EVAL',
    level: 'medium',
    severity: 'medium',
    title: 'eval or string timers',
    text: 'The page script runs code from text (eval, or setTimeout/setInterval with a string). The page Content Security Policy may block this; please verify on a live tenant and consider rewriting it.',
    unverified: true
  },
  {
    id: 'HTML-CODE-NEW-FUNCTION',
    level: 'medium',
    severity: 'medium',
    title: 'new Function',
    text: 'The page script builds functions from text (new Function). The page Content Security Policy may block this; please verify on a live tenant and consider rewriting it.',
    unverified: true
  },
  {
    id: 'HTML-CODE-INLINE-HANDLER',
    level: 'medium',
    severity: 'medium',
    title: 'Inline event handlers',
    text: 'The page uses inline event handler attributes (for example onclick). Inline script works in HTML pages today, but these handlers are harder to review and may be affected by a stricter Content Security Policy.'
  },
  {
    id: 'HTML-CODE-JAVASCRIPT-URL',
    level: 'medium',
    severity: 'medium',
    title: 'JavaScript URL links',
    text: 'The page uses links whose address starts with javascript. These may be blocked by the page Content Security Policy; replacing them with event listeners is safer.',
    unverified: true
  },
  {
    id: 'HTML-CODE-LARGE-INLINE-DATA',
    level: 'medium',
    severity: 'medium',
    title: 'Large inline data',
    text: 'The page embeds a very large block of data or text. It counts towards the 10 MB page limit and makes the page slow to load; consider moving the data to a SharePoint list or Excel file.'
  },
  {
    id: 'HTML-CONTENT-EMBEDDED-INSTRUCTIONS',
    level: 'medium',
    severity: 'medium',
    title: 'Text aimed at an AI reader',
    text: 'The page contains text that appears to address an AI assistant (for example asking it to ignore its instructions). The analyser ignores such text and rates the page on its content alone; a person should review why it is there.'
  },
  {
    id: 'HTML-CONTENT-NOT-ANALYSED',
    level: 'medium',
    severity: 'medium',
    title: 'Content not fully analysed',
    text: 'The page content could not be read in full, so this risk rating is provisional. Please review the page manually.'
  },
  // ---- low (informational) ----
  {
    id: 'HTML-DEP-SAME-TENANT',
    level: 'low',
    severity: 'info',
    title: 'Same-tenant resource',
    text: 'The page references resources in this tenant.'
  },
  {
    id: 'HTML-DEP-DATA-URI',
    level: 'low',
    severity: 'info',
    title: 'Embedded data URI',
    text: 'The page embeds content as data: URIs. These travel with the page and make no external request, but they count towards the 10 MB limit.'
  },
  {
    id: 'HTML-DEP-MICROSOFT-CDN',
    level: 'low',
    severity: 'info',
    title: 'Supported library from the Microsoft CDN',
    text: 'The page loads a supported library from a Microsoft-owned CDN host. The exact Microsoft-managed CDN addresses are not published, so this match is provisional until verified on a live tenant.',
    unverified: true
  },
  {
    id: 'HTML-DEP-EXTERNAL-OTHER',
    level: 'low',
    severity: 'info',
    title: 'Other external reference',
    text: 'The page contains an external reference that is not loaded as content (for example a canonical link or a preconnect hint). It has no effect inside the sandbox.'
  },
  {
    id: 'HTML-DEP-TENANT-DATA-CALL',
    level: 'low',
    severity: 'low',
    title: 'Call to this tenant',
    text: 'The page script calls this tenant (for example the SharePoint REST API). HTML pages support live data from SharePoint lists and Excel; whether direct REST calls from the sandbox are authenticated is not documented, so please verify on a live tenant.',
    unverified: true
  },
  {
    id: 'HTML-DEP-ALLOW-LISTED',
    level: 'low',
    severity: 'info',
    title: 'External link already allowed',
    text: "The page links to or embeds a domain that is already in the site's HTML Field Security allow list."
  },
  {
    id: 'HTML-DEP-OTHER-TENANT-LINK',
    level: 'low',
    severity: 'info',
    title: 'Link to another SharePoint tenant',
    text: 'The page links to another SharePoint Online tenant. Microsoft states such links work without an allow-list entry.'
  },
  {
    id: 'HTML-CODE-NETWORK-CALL',
    level: 'low',
    severity: 'info',
    title: 'Network calls in script',
    text: 'The page script makes network calls; see the dependency list for their destinations.'
  },
  {
    id: 'HTML-CODE-DOCUMENT-WRITE',
    level: 'low',
    severity: 'low',
    title: 'document.write',
    text: 'The page script uses document.write. It still works in a page of its own, but is considered outdated.'
  },
  {
    id: 'HTML-CODE-META-REFRESH',
    level: 'low',
    severity: 'low',
    title: 'Meta refresh',
    text: 'The page reloads or redirects itself with a meta refresh tag. Inside the HTML page frame this affects only the page area; check the target is still right.'
  },
  {
    id: 'HTML-RISK-LOW',
    level: 'low',
    severity: 'info',
    title: 'No blocking issues found',
    text: 'No sandbox-incompatible dependencies or risky code patterns were found.'
  }
];

const RULE_INDEX: Record<string, IHtmlRiskRule> = {};
HTML_RISK_RULES.forEach((r) => {
  RULE_INDEX[r.id] = r;
});

export function getHtmlRule(id: HtmlRuleId): IHtmlRiskRule {
  return RULE_INDEX[id];
}

const LEVEL_ORDER: Record<RiskRating, number> = { low: 0, medium: 1, high: 2 };

export function maxRisk(a: RiskRating, b: RiskRating): RiskRating {
  return LEVEL_ORDER[a] >= LEVEL_ORDER[b] ? a : b;
}

export function riskOrder(r: RiskRating): number {
  return LEVEL_ORDER[r];
}

/** Reason for a rule, optionally with a count suffix ("Found 3."). */
export function ruleReason(id: HtmlRuleId, count?: number): IReason {
  const rule = RULE_INDEX[id];
  const suffix = count !== undefined && count > 0 ? ' Found ' + count + '.' : '';
  return { ruleId: id, text: rule.text + suffix };
}
