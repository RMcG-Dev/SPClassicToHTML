/**
 * Risk rules for HTML pages (WS-C; re-calibrated in Round 3, WS-Q). Exported so reports can list every rule
 * with its level and wording. Rule ids are stable: reports, CSV exports and tests key on them.
 *
 * Platform contract (SharePoint /_html guidance, FINDINGS F-02 and F-10): an HTML page renders in
 * `<iframe sandbox="allow-scripts">` under the Content Security Policy
 * `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:;
 * font-src data: blob:; media-src data: blob:; connect-src 'none'; worker-src 'none'; object-src 'none';
 * base-uri 'none'; form-action 'none'` (plus `frame-src 'none'`). Non-compliant HTML fails silently.
 * No external URL loads from any host (this tenant and Microsoft CDNs included); libraries come only by
 * name through a ka-lib-manifest, and data only through a ka-livedata-manifest.
 *
 * Levels:
 *  - high: the page depends on something that will not load or will not work (a blocked resource, a
 *    network call, storage, workers, form submission, a LiveData manifest over its limit, an oversized page).
 *  - medium: something that will not work as written but may not break the page, or needs a review.
 *  - low: informational; does not raise the page's risk. A page with only inline content and valid
 *    ka manifests is low.
 */
import type { IReason, RiskRating, Severity } from '../../../contracts';

export type HtmlRuleId =
  | 'HTML-DEP-SAME-TENANT'
  | 'HTML-DEP-DATA-URI'
  | 'HTML-DEP-EXTERNAL-SCRIPT'
  | 'HTML-DEP-PUBLIC-CDN-SUPPORTED-LIBRARY'
  | 'HTML-DEP-EXTERNAL-STYLESHEET'
  | 'HTML-DEP-EXTERNAL-FONT'
  | 'HTML-DEP-EXTERNAL-MEDIA'
  | 'HTML-DEP-EMBEDDED-FRAME'
  | 'HTML-DEP-EXTERNAL-OTHER'
  | 'HTML-DEP-OUTBOUND-CALL'
  | 'HTML-DEP-TENANT-DATA-CALL'
  | 'HTML-DEP-EXTERNAL-FORM'
  | 'HTML-DEP-LINK-ALLOW-LIST'
  | 'HTML-DEP-ALLOW-LISTED'
  | 'HTML-DEP-OTHER-TENANT-LINK'
  | 'HTML-CODE-STORAGE'
  | 'HTML-CODE-COOKIE'
  | 'HTML-CODE-WORKER'
  | 'HTML-CODE-NAVIGATION'
  | 'HTML-CODE-FORM'
  | 'HTML-CODE-NETWORK-CALL'
  | 'HTML-CODE-OUTBOUND-UNRESOLVED'
  | 'HTML-CODE-EVAL'
  | 'HTML-CODE-NEW-FUNCTION'
  | 'HTML-CODE-INLINE-HANDLER'
  | 'HTML-CODE-JAVASCRIPT-URL'
  | 'HTML-CODE-DOCUMENT-WRITE'
  | 'HTML-CODE-META-REFRESH'
  | 'HTML-CODE-LARGE-INLINE-DATA'
  | 'HTML-MANIFEST-INVALID'
  | 'HTML-MANIFEST-LIB-UNKNOWN'
  | 'HTML-MANIFEST-LIB-OVER-LIMIT'
  | 'HTML-MANIFEST-LIVEDATA-OVER-LIMIT'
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

/** Shared wording: why a URL does not load. */
const CSP_BLOCKS_URLS =
  "The HTML page Content Security Policy (default-src 'none') blocks every external URL, whatever the host: this tenant, Microsoft CDNs and public CDNs alike, and the page breaks silently.";
/** Shared wording: network calls are blocked; use LiveData. */
const USE_LIVEDATA =
  "The HTML page Content Security Policy (connect-src 'none') blocks every network call, including calls to this tenant and the SharePoint REST API. To show SharePoint file or list data, declare it in a ka-livedata-manifest and read window.__LD_RESULTS__ instead.";

export const HTML_RISK_RULES: ReadonlyArray<IHtmlRiskRule> = [
  // ---- high ----
  {
    id: 'HTML-DEP-EXTERNAL-SCRIPT',
    level: 'high',
    severity: 'high',
    title: 'Script loaded from a URL',
    text:
      'The page loads a script file from a URL (script src, a module import or a preload), so the script will not run and the features that depend on it will stop working. ' +
      CSP_BLOCKS_URLS +
      ' Copy the code into an inline <script>, or, for a library SharePoint provides, declare its name in a ka-lib-manifest.'
  },
  {
    id: 'HTML-DEP-PUBLIC-CDN-SUPPORTED-LIBRARY',
    level: 'high',
    severity: 'high',
    title: 'Provided library loaded from a URL',
    text:
      'The page loads, from a URL, a library that SharePoint provides to HTML pages by name, so it will not load. ' +
      CSP_BLOCKS_URLS +
      ' Remove the script src and declare the library name in a <script type="application/json" class="ka-lib-manifest"> block; SharePoint then injects a pinned version.'
  },
  {
    id: 'HTML-DEP-EXTERNAL-STYLESHEET',
    level: 'high',
    severity: 'high',
    title: 'Stylesheet loaded from a URL',
    text:
      'The page loads a stylesheet from a URL (link rel=stylesheet or @import), so the page will lose that styling. ' +
      CSP_BLOCKS_URLS +
      ' Copy the styles into a <style> element or style attributes.'
  },
  {
    id: 'HTML-DEP-EXTERNAL-FONT',
    level: 'high',
    severity: 'high',
    title: 'Font loaded from a URL',
    text:
      'The page loads a web font from a URL, so a fallback font will be shown. ' +
      CSP_BLOCKS_URLS +
      ' Embed the font as a data: URI, or use system or theme fonts.'
  },
  {
    id: 'HTML-DEP-EXTERNAL-MEDIA',
    level: 'high',
    severity: 'high',
    title: 'Image or media loaded from a URL',
    text:
      'The page shows an image, video or audio file from a URL (src, srcset, poster or CSS url()), so it will not appear. ' +
      CSP_BLOCKS_URLS +
      ' Embed it as a data: URI (it counts towards the 10 MB page limit), or use inline SVG.'
  },
  {
    id: 'HTML-DEP-EMBEDDED-FRAME',
    level: 'high',
    severity: 'high',
    title: 'Embedded frame or object',
    text: "The page embeds other content (iframe, frame, embed or object). HTML pages block embedded frames and plugins (frame-src 'none', object-src 'none') for every host, including this tenant, so it will be empty. Replace it with a link."
  },
  {
    id: 'HTML-DEP-OUTBOUND-CALL',
    level: 'high',
    severity: 'high',
    title: 'Network call',
    text:
      'The page script calls a web address (fetch, XMLHttpRequest, beacon, WebSocket or EventSource), so this data will not load. ' +
      USE_LIVEDATA
  },
  {
    id: 'HTML-DEP-TENANT-DATA-CALL',
    level: 'high',
    severity: 'high',
    title: 'Network call to this tenant',
    text:
      'The page script calls this tenant (for example the SharePoint REST API), so this data will not load. ' +
      USE_LIVEDATA
  },
  {
    id: 'HTML-CODE-NETWORK-CALL',
    level: 'high',
    severity: 'high',
    title: 'Network calls in script',
    text:
      'The page script makes network calls (fetch, XMLHttpRequest, jQuery ajax, axios, SharePoint JSOM, beacon, WebSocket or EventSource). ' +
      USE_LIVEDATA
  },
  {
    id: 'HTML-CODE-OUTBOUND-UNRESOLVED',
    level: 'high',
    severity: 'high',
    title: 'Network call with computed address',
    text:
      'The page script makes a network call whose address is built at run time; it is blocked whatever its destination. ' +
      USE_LIVEDATA
  },
  {
    id: 'HTML-DEP-EXTERNAL-FORM',
    level: 'high',
    severity: 'high',
    title: 'Form submits to an address',
    text: "A form on the page submits to an address. HTML pages block form submission to every address, including this tenant (form-action 'none' and a sandbox without forms), so the form will not work as it does today."
  },
  {
    id: 'HTML-CODE-STORAGE',
    level: 'high',
    severity: 'high',
    title: 'Browser storage',
    text: 'The page script uses browser storage (localStorage, sessionStorage or IndexedDB). HTML pages run in an opaque-origin sandbox with no storage, so the calls fail and can stop the script. Keep state in memory, or in location.hash for state that must survive a reload.'
  },
  {
    id: 'HTML-CODE-COOKIE',
    level: 'high',
    severity: 'high',
    title: 'Cookie access',
    text: 'The page script reads or writes document.cookie. HTML pages run in an opaque-origin sandbox with no cookies, so this fails. Keep state in memory or in location.hash.'
  },
  {
    id: 'HTML-CODE-WORKER',
    level: 'high',
    severity: 'high',
    title: 'Web workers',
    text: "The page script starts a web worker or service worker. HTML pages block workers (worker-src 'none'), so this code will not run. Run the work in the page script instead."
  },
  {
    id: 'HTML-MANIFEST-LIVEDATA-OVER-LIMIT',
    level: 'high',
    severity: 'high',
    title: 'LiveData manifest over 32 items',
    text: 'The ka-livedata-manifest blocks on the page list more than 32 distinct items. Over that limit SharePoint drops ALL LiveData results, so no data appears. Reduce the manifests to 32 items or fewer.'
  },
  {
    id: 'HTML-PAGE-OVERSIZE',
    level: 'high',
    severity: 'high',
    title: 'Page over 10 MB',
    text: 'The HTML file is larger than the 10 MB limit for HTML pages. It needs to be reduced, for example by moving embedded data to a SharePoint list or file read through a ka-livedata-manifest.'
  },
  // ---- medium ----
  {
    id: 'HTML-CODE-FORM',
    level: 'medium',
    severity: 'medium',
    title: 'Form element',
    text: 'The page contains a form. HTML pages cannot submit forms, so pressing Enter or a submit button does nothing and submit events do not fire. Handle the inputs with click listeners instead.'
  },
  {
    id: 'HTML-CODE-NAVIGATION',
    level: 'medium',
    severity: 'medium',
    title: 'Popups or top-level navigation',
    text: 'The page script opens windows (window.open), navigates the top or parent page, or calls history.pushState or replaceState. The HTML page sandbox blocks popups and top-level navigation, and the history calls throw an error. Use links, or location.hash for in-page state.'
  },
  {
    id: 'HTML-MANIFEST-LIB-UNKNOWN',
    level: 'medium',
    severity: 'medium',
    title: 'Unknown name in ka-lib-manifest',
    text: 'The ka-lib-manifest names a library SharePoint does not provide. Unknown names are ignored, so script that uses it will fail. Allowed names: babylon, chart.js, d3, topojson-client, world-countries-110m, us-counties-10m, @floating-ui/core, @floating-ui/dom, lucide, gsap, mermaid, react, fluentui.'
  },
  {
    id: 'HTML-MANIFEST-LIB-OVER-LIMIT',
    level: 'medium',
    severity: 'medium',
    title: 'More than 6 libraries in ka-lib-manifest',
    text: 'The ka-lib-manifest blocks on the page name more than 6 libraries, the most SharePoint injects, so some libraries may not be provided. Declare only the libraries the page uses.'
  },
  {
    id: 'HTML-MANIFEST-INVALID',
    level: 'medium',
    severity: 'medium',
    title: 'Manifest is not a JSON list',
    text: 'A ka-lib-manifest or ka-livedata-manifest block is not a valid JSON list, so SharePoint will provide nothing for it. Fix the JSON.'
  },
  {
    id: 'HTML-DEP-LINK-ALLOW-LIST',
    level: 'medium',
    severity: 'medium',
    title: 'Link outside this tenant',
    text: "The page links to a domain outside this tenant. HTML pages open links only to this tenant's SharePoint hosts and a short Microsoft list (microsoft.ghe.com, onedrive.cloud.microsoft, 1drv.ms), so this link may not open. Whether the site's HTML Field Security allow list extends this is not documented; please verify on a live tenant.",
    unverified: true
  },
  {
    id: 'HTML-DEP-OTHER-TENANT-LINK',
    level: 'medium',
    severity: 'medium',
    title: 'Link to another SharePoint tenant',
    text: "The page links to another SharePoint Online tenant. HTML pages open links only to this tenant's SharePoint hosts and a short Microsoft list, so this link may not open; please verify on a live tenant.",
    unverified: true
  },
  {
    id: 'HTML-CODE-JAVASCRIPT-URL',
    level: 'medium',
    severity: 'medium',
    title: 'JavaScript URL links',
    text: 'The page uses links whose address starts with javascript. HTML pages reject javascript: (and data:) link addresses, so these links do nothing. Use buttons with event listeners instead.'
  },
  {
    id: 'HTML-CODE-LARGE-INLINE-DATA',
    level: 'medium',
    severity: 'medium',
    title: 'Large inline data',
    text: 'The page embeds a very large block of data or text. It counts towards the 10 MB page limit and makes the page slow to load; consider a SharePoint list or file read through a ka-livedata-manifest.'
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
    title: 'Link within this tenant',
    text: 'The page links to addresses in this tenant (or names them in a hint that loads nothing). Links to this tenant open normally; files from this tenant are not loaded into the page.'
  },
  {
    id: 'HTML-DEP-DATA-URI',
    level: 'low',
    severity: 'info',
    title: 'Embedded data URI',
    text: 'The page embeds images, fonts or media as data: URIs. HTML pages allow these (they make no external request), but they count towards the 10 MB limit.'
  },
  {
    id: 'HTML-DEP-EXTERNAL-OTHER',
    level: 'low',
    severity: 'info',
    title: 'Other external reference',
    text: 'The page contains an external reference that is not loaded as content (for example a canonical link, an icon or a preconnect hint). It has no effect inside the sandbox.'
  },
  {
    id: 'HTML-DEP-ALLOW-LISTED',
    level: 'low',
    severity: 'info',
    title: 'External link already allowed',
    text: "The page links to a domain on the HTML pages link allow list (microsoft.ghe.com, onedrive.cloud.microsoft, 1drv.ms) or in the site's HTML Field Security allow list."
  },
  {
    id: 'HTML-CODE-EVAL',
    level: 'low',
    severity: 'low',
    title: 'eval or string timers',
    text: "The page script runs code from text (eval, or setTimeout/setInterval with a string). HTML pages allow this ('unsafe-eval'), but it is harder to review."
  },
  {
    id: 'HTML-CODE-NEW-FUNCTION',
    level: 'low',
    severity: 'low',
    title: 'new Function',
    text: "The page script builds functions from text (new Function). HTML pages allow this ('unsafe-eval'), but it is harder to review."
  },
  {
    id: 'HTML-CODE-INLINE-HANDLER',
    level: 'low',
    severity: 'low',
    title: 'Inline event handlers',
    text: 'The page uses inline event handler attributes (for example onclick). HTML pages support them, but they are an injection risk if they template data the author does not control; use addEventListener for such data.'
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

/** Reason for a rule, optionally with a count suffix ("Found 3.") and one extra sentence. */
export function ruleReason(id: HtmlRuleId, count?: number, extra?: string): IReason {
  const rule = RULE_INDEX[id];
  const suffix = count !== undefined && count > 0 ? ' Found ' + count + '.' : '';
  return { ruleId: id, text: rule.text + suffix + (extra ? ' ' + extra : '') };
}
