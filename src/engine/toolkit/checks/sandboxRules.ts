/**
 * Sandbox compatibility rules (WS-N, FINDINGS F-02, F-10, D-043; Round 3 WS-R).
 *
 * Reuses the Round 1 analyser (src/engine/scan/html, analyseHtmlDocument) unchanged and maps its
 * dependencies, code patterns and risk reasons to check findings (keeping the Round 1 rule ids).
 *
 * Round 3: the toolkit applies the SharePoint HTML pages contract from the tenant's /_html guidance
 * itself, whatever severity the analyser gives (so it stays right as the scanner's classifier
 * changes). The page renders in `<iframe sandbox="allow-scripts">` under a CSP with
 * `default-src 'none'`, `connect-src 'none'`, `img-src`/`font-src`/`media-src data: blob:`,
 * inline scripts and styles only, `form-action 'none'`:
 *  - every external resource of any host (this tenant and Microsoft CDNs included) is an error (high);
 *    a data: or blob: image, font or media is fine; a data: script, stylesheet or frame is an error;
 *  - every network call (fetch, XMLHttpRequest, WebSocket, sendBeacon, EventSource), worker, module
 *    import and storage use is an error; form submission, popups and history URL changes do nothing
 *    or throw (medium);
 *  - curated libraries come only by name from a ka-lib-manifest, data only from a ka-livedata-manifest.
 * Manifest contents are untrusted: they are parsed with JSON.parse only, listed as capped text, and
 * never acted on. Navigation links keep the Round 1 handling.
 */
import type { AbsoluteUrl, IExternalDependency, IHtmlAnalysis, IHtmlCheckFinding, IReason, Severity } from '../../../contracts';
import { analyseHtmlDocument, getHtmlRule } from '../../scan/html';
import type { HtmlRuleId } from '../../scan/html';
import { cap, locationOf, toArray } from './dom';

export const SANDBOX_MAX_DEPENDENCY_FINDINGS = 60;
/** LiveData manifest cap reported by Microsoft's repository: over 32 items, all results are dropped (F-10). */
export const LIVEDATA_MAX_ITEMS = 32;
/** ka-lib-manifest: at most six entries in total (tenant /_html guidance). */
export const LIB_MANIFEST_MAX_ENTRIES = 6;

/**
 * Curated library names the host injects from a ka-lib-manifest (tenant /_html guidance). Names
 * only, without versions: the host chooses the version. Unknown names are ignored by the host.
 */
export const CURATED_LIBRARIES: ReadonlyArray<string> = [
  'babylon',
  'chart.js',
  'd3',
  'topojson-client',
  'world-countries-110m',
  'us-counties-10m',
  '@floating-ui/core',
  '@floating-ui/dom',
  'lucide',
  'gsap',
  'mermaid',
  'react',
  'fluentui'
];

/** One sentence for every message: what the host enforces. */
const CSP_TEXT =
  'SharePoint HTML pages load nothing from any address, including this tenant (the page CSP is default-src ’none’; images, fonts and media only from data: or blob:), so this will not load.';

/** Dependency kinds that are navigation, not a resource the page loads. */
const NAVIGATION_KINDS = ['link'];

/** Roles for which a data: address is allowed by the CSP. */
const DATA_URI_OK_ROLES = ['image', 'font', 'media', 'css-url'];

/** Round 1 rules for references that are harmless when they are navigation links. */
const SKIP_LINK_RULES = ['HTML-DEP-SAME-TENANT', 'HTML-DEP-DATA-URI', 'HTML-DEP-ALLOW-LISTED'];

/** Code pattern kinds that the CSP or the sandbox block outright. */
const BLOCKED_PATTERN_KINDS = ['fetch', 'xhr', 'websocket', 'local-storage', 'session-storage', 'indexed-db', 'cookie-access'];

function ruleSeverity(ruleId: string, fallback: Severity): Severity {
  const rule = getHtmlRule(ruleId as HtmlRuleId);
  return rule ? rule.severity : fallback;
}

/** Contract remediation for a blocked resource, by what it is. */
function resourceRemediation(kind: string): string {
  switch (kind) {
    case 'script':
      return 'Put the code in an inline <script>. For a curated library (for example d3, chart.js or mermaid), declare its name, without a version, in a ka-lib-manifest instead of loading a file.';
    case 'stylesheet':
    case 'css-import':
      return 'Copy the styles into a <style> element or style attributes in the page.';
    case 'font':
      return 'Use system fonts or the host theme font (var(--fontFamily, "Segoe UI")), or embed the font as a data: address.';
    case 'image':
    case 'css-url':
    case 'media':
      return 'Embed the image or media as a data: address, or draw it with inline SVG or CSS.';
    case 'iframe':
      return 'HTML pages cannot embed frames, objects or other pages. Link to the content instead.';
    case 'form-action':
      return 'HTML pages cannot submit forms. Link to a SharePoint list form or another supported form instead.';
    case 'fetch':
    case 'xhr':
    case 'websocket':
      return 'Declare the SharePoint list or file in a ka-livedata-manifest; the host reads it as the viewer and injects the results. HTML pages make no network calls.';
    default:
      return 'Remove the reference, or embed the content in the page.';
  }
}

function ruleRemediation(ruleId: string, kind?: string): string {
  if (kind) return resourceRemediation(kind);
  if (ruleId === 'HTML-DEP-OUTBOUND-CALL' || ruleId === 'HTML-CODE-NETWORK-CALL' || ruleId === 'HTML-DEP-TENANT-DATA-CALL' || ruleId === 'HTML-CODE-OUTBOUND-UNRESOLVED') {
    return resourceRemediation('fetch');
  }
  if (ruleId === 'HTML-CODE-STORAGE' || ruleId === 'HTML-CODE-COOKIE') {
    return 'Keep state in memory for the current visit (location.hash for state across reloads), or store it in a SharePoint list through a supported route.';
  }
  if (ruleId === 'HTML-PAGE-OVERSIZE') return 'Reduce the file below 10 MiB including the byte order mark, for example by removing large embedded images or data.';
  if (ruleId.indexOf('ALLOW-LIST') >= 0) return 'Link to a SharePoint location in this tenant instead; HTML pages open links only to this tenant and a short Microsoft list.';
  if (ruleId === 'HTML-CONTENT-EMBEDDED-INSTRUCTIONS') return 'Review the text; it appears to address an automated reader rather than people.';
  return 'Review this item and test the page in a test site before publishing.';
}

/** Plain words for a dependency kind. */
function kindText(kind: string): string {
  switch (kind) {
    case 'script':
      return 'a script';
    case 'stylesheet':
      return 'a stylesheet';
    case 'css-import':
      return 'a stylesheet (@import)';
    case 'css-url':
      return 'an image in CSS (url())';
    case 'image':
      return 'an image';
    case 'font':
      return 'a font';
    case 'media':
      return 'audio or video';
    case 'iframe':
      return 'a frame or embedded object';
    case 'form-action':
      return 'a form target';
    default:
      return 'a resource';
  }
}

/** The curated library name for a detected library such as 'chart.js@4.4.0', when it is one. */
function curatedName(library: string | undefined): string | undefined {
  if (!library) return undefined;
  const at = library.lastIndexOf('@');
  const name = (at > 0 ? library.substring(0, at) : library).trim().toLowerCase();
  return CURATED_LIBRARIES.indexOf(name) >= 0 ? name : undefined;
}

/** The role a data: reference was used as, from the analyser's reason ("Used as: image."). */
function dataUriRole(d: IExternalDependency): string | undefined {
  const m = /Used as: ([a-z-]+)\./.exec(d.reason.text || '');
  return m ? m[1] : undefined;
}

/** Maps the Round 1 analysis to check findings, applying the HTML pages contract. */
export function mapAnalysis(analysis: IHtmlAnalysis): { findings: IHtmlCheckFinding[]; limitations: IReason[] } {
  const findings: IHtmlCheckFinding[] = [];
  const limitations: IReason[] = [];
  const covered: Record<string, boolean> = {};
  let depCount = 0;
  let depOverflow = 0;
  const push = (f: IHtmlCheckFinding): void => {
    if (depCount >= SANDBOX_MAX_DEPENDENCY_FINDINGS) {
      depOverflow++;
      return;
    }
    depCount++;
    findings.push(f);
  };
  analysis.dependencies.forEach((d) => {
    const ruleId = d.reason.ruleId;
    covered[ruleId] = true;
    const where = cap(d.kind + ': ' + (d.resolvedUrl || d.reference), 200);

    // A data: address is fine for images, fonts and media; not for scripts, styles or frames.
    if (d.kind === 'data-uri') {
      const role = dataUriRole(d);
      if (!role || DATA_URI_OK_ROLES.indexOf(role) >= 0) return;
      push({
        category: 'sandbox',
        severity: role === 'link' ? 'medium' : 'high',
        ruleId: 'HTML-CSP-DATA-URI-BLOCKED',
        message:
          role === 'link'
            ? 'A link uses a data: address; SharePoint HTML pages reject data:, javascript: and vbscript: links.'
            : 'A data: address is used as ' + cap(role, 20) + '. The page CSP allows data: only for images, fonts and media, so this will not load.',
        location: { snippet: cap(role + ': ' + d.reference, 200) },
        remediation: role === 'link' ? 'Link to an https address in this tenant.' : resourceRemediation(role === 'form' ? 'form-action' : role),
        source: 'sandbox-rules'
      });
      return;
    }

    // Navigation links keep the Round 1 handling (they are not loaded by the page).
    if (NAVIGATION_KINDS.indexOf(d.kind) >= 0) {
      if (SKIP_LINK_RULES.indexOf(ruleId) >= 0 && !d.sandboxIncompatible) return;
      push({
        category: 'sandbox',
        severity: ruleSeverity(ruleId, d.sandboxIncompatible ? 'high' : 'medium'),
        ruleId,
        message: d.reason.text,
        location: { snippet: where },
        remediation: ruleRemediation(ruleId),
        source: 'sandbox-rules'
      });
      return;
    }

    // Every other reference is something the page would load: blocked by the CSP, whatever the host.
    if (d.kind === 'script' && d.originClass === 'same-tenant') {
      push({
        category: 'sandbox',
        severity: 'high',
        ruleId: 'HTML-DEP-SCRIPT-SRC-TENANT',
        message: 'The page loads a script file from this tenant. ' + CSP_TEXT + ' Scripts must be inline.',
        location: { snippet: where },
        remediation: resourceRemediation('script'),
        source: 'sandbox-rules'
      });
      return;
    }
    // The contract's own wording replaces the analyser's text (its CDN and Site Assets advice does
    // not apply to HTML pages); the Round 1 rule id is kept so findings stay comparable.
    const from = d.originClass === 'same-tenant' ? 'this tenant' : d.host ? cap(d.host, 80) : 'another address';
    const network = d.kind === 'fetch' || d.kind === 'xhr' || d.kind === 'websocket';
    const curated = curatedName(d.library);
    push({
      category: 'sandbox',
      severity: 'high',
      ruleId,
      message: network
        ? 'The page script calls ' + from + ' (' + d.kind + '). SharePoint HTML pages make no network calls (connect-src ’none’), so this call fails.'
        : 'The page loads ' + kindText(d.kind) + ' from ' + from + (d.library ? ' (library ' + cap(d.library, 60) + ')' : '') + '. ' + CSP_TEXT,
      location: { snippet: where },
      remediation: curated
        ? 'Remove the file reference and declare "' + curated + '" (no version) in a ka-lib-manifest before your scripts; the host injects the supported version.'
        : ruleRemediation(ruleId, d.kind),
      source: 'sandbox-rules'
    });
  });
  if (depOverflow > 0) {
    limitations.push({
      ruleId: 'CHECK-LIMIT-CAPPED',
      text: depOverflow + ' more external reference(s) were found but are not listed individually.'
    });
  }
  analysis.patterns.forEach((p) => {
    covered[p.reason.ruleId] = true;
    const blocked = BLOCKED_PATTERN_KINDS.indexOf(p.kind) >= 0;
    findings.push({
      category: 'sandbox',
      severity: blocked ? 'high' : p.severity,
      ruleId: p.reason.ruleId,
      message:
        p.reason.text +
        ' (' + p.kind + ', ' + p.count + ' occurrence' + (p.count === 1 ? '' : 's') + ').' +
        (blocked ? ' SharePoint HTML pages block this (no network calls and no storage in the sandbox).' : ''),
      remediation: ruleRemediation(p.reason.ruleId),
      source: 'sandbox-rules'
    });
  });
  analysis.riskReasons.forEach((r) => {
    if (covered[r.ruleId] || r.ruleId === 'HTML-RISK-LOW') return;
    covered[r.ruleId] = true;
    findings.push({
      category: 'sandbox',
      severity: ruleSeverity(r.ruleId, 'medium'),
      ruleId: r.ruleId,
      message: r.text,
      remediation: ruleRemediation(r.ruleId),
      source: 'sandbox-rules'
    });
  });
  return { findings, limitations };
}

// ---- APIs the Round 1 analyser does not report ---------------------------------------------------

interface IApiRule {
  re: RegExp;
  label: string;
  severity: Severity;
  remediation: string;
}

const API_RULES: IApiRule[] = [
  { re: /\bsendBeacon\s*\(/, label: 'navigator.sendBeacon', severity: 'high', remediation: resourceRemediation('fetch') },
  { re: /\bnew\s+EventSource\s*\(/, label: 'EventSource', severity: 'high', remediation: resourceRemediation('fetch') },
  {
    re: /\bnew\s+(?:Shared)?Worker\s*\(|\bimportScripts\s*\(/,
    label: 'a web worker',
    severity: 'high',
    remediation: 'Run the code on the page itself; HTML pages allow no workers.'
  },
  {
    re: /(^|[^.\w$])import\s*\(/,
    label: 'a dynamic import()',
    severity: 'high',
    remediation: 'Put the code in an inline <script>; for a curated library, declare its name in a ka-lib-manifest.'
  },
  {
    re: /\bhistory\s*\.\s*(?:pushState|replaceState)\s*\(/,
    label: 'history.pushState or replaceState',
    severity: 'medium',
    remediation: 'Set location.hash directly to keep state across reloads (for example location.hash = "#slide=3").'
  },
  {
    re: /\bwindow\s*\.\s*open\s*\(/,
    label: 'window.open',
    severity: 'medium',
    remediation: 'Use an ordinary link to a SharePoint address in this tenant; HTML pages allow no popups.'
  }
];

function isExecutableScript(s: Element): boolean {
  if (s.hasAttribute('src')) return false;
  const type = (s.getAttribute('type') || '').split(';')[0].trim().toLowerCase();
  return type === '' || type === 'module' || /^(text|application)\/(x-)?(java|ecma)script$/.test(type);
}

/** Network, worker, module and navigation APIs the sandbox blocks, found in inline scripts and handlers. */
export function blockedApiFindings(doc: Document): IHtmlCheckFinding[] {
  const findings: IHtmlCheckFinding[] = [];
  const code: string[] = [];
  const scripts = toArray(doc.querySelectorAll('script'));
  scripts.filter(isExecutableScript).forEach((s) => code.push(s.textContent || ''));
  toArray(doc.getElementsByTagName('*')).forEach((el) => {
    toArray(el.attributes).forEach((a) => {
      if (a.name.length > 2 && a.name.toLowerCase().indexOf('on') === 0) code.push(a.value);
    });
  });
  const text = code.join('\n');
  API_RULES.forEach((r) => {
    if (!r.re.test(text)) return;
    findings.push({
      category: 'sandbox',
      severity: r.severity,
      ruleId: 'HTML-CSP-BLOCKED-API',
      message:
        'The page uses ' +
        r.label +
        '. SharePoint HTML pages run in a sandbox (scripts only) under a CSP with no network, so this does nothing or fails.',
      remediation: r.remediation,
      source: 'sandbox-rules'
    });
  });
  const modules = scripts.filter((s) => (s.getAttribute('type') || '').trim().toLowerCase() === 'module');
  if (modules.length) {
    findings.push({
      category: 'sandbox',
      severity: 'high',
      ruleId: 'HTML-CSP-BLOCKED-API',
      message: 'The page uses a module script (type="module"). SharePoint HTML pages allow only classic inline scripts, with no module imports.',
      location: locationOf(modules[0]),
      remediation: 'Remove type="module" and any import statements; keep the code in an inline <script>.',
      source: 'sandbox-rules'
    });
  }
  const forms = toArray(doc.querySelectorAll('form'));
  if (forms.length) {
    findings.push({
      category: 'sandbox',
      severity: 'medium',
      ruleId: 'HTML-CSP-FORM',
      message:
        'The page has ' +
        forms.length +
        ' form' +
        (forms.length === 1 ? '' : 's') +
        '. SharePoint HTML pages cannot submit forms (sandbox without forms; form-action ’none’).',
      location: locationOf(forms[0]),
      remediation: 'Handle the input with an inline script (for example filter the page), or link to a SharePoint list form instead.',
      source: 'sandbox-rules'
    });
  }
  return findings;
}

// ---- Manifests -----------------------------------------------------------------------------------

function manifestScripts(doc: Document, className: string): Element[] {
  return toArray(doc.querySelectorAll('script')).filter(
    (s) =>
      (s.getAttribute('type') || '').trim().toLowerCase() === 'application/json' &&
      (' ' + (s.getAttribute('class') || '') + ' ').replace(/\s+/g, ' ').indexOf(' ' + className + ' ') >= 0
  );
}

function tryJson(text: string): { ok: true; value: unknown } | { ok: false } {
  if (text.length > 1024 * 1024) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

function str(o: Record<string, unknown>, key: string): string | undefined {
  return typeof o[key] === 'string' && (o[key] as string).trim() ? (o[key] as string) : undefined;
}

/** Problems with one LiveData item (field rules from the tenant /_html guidance). */
function liveDataItemProblem(x: unknown): string | undefined {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return 'an entry is not an object';
  const o = x as Record<string, unknown>;
  const kind = str(o, 'kind');
  if (kind === 'list') {
    const key = str(o, 'spItemUrl');
    if (!key || key.indexOf('list:') !== 0) return 'a list entry needs spItemUrl "list:{webUrl}/{listId}"';
    if (!str(o, 'webUrl') || !str(o, 'listId')) return 'a list entry needs webUrl and listId';
    return undefined;
  }
  if (kind !== undefined && kind !== 'file') return 'an entry has an unknown kind';
  const url = str(o, 'spItemUrl');
  if (!url || !/\/drives\/[^/]+\/items\/[^/?#]+/.test(url)) return 'a file entry needs spItemUrl with /drives/{driveId}/items/{itemId}';
  if (!str(o, 'fileName')) return 'a file entry needs fileName (with its extension)';
  return undefined;
}

/** D-043, Round 3: ka-lib-manifest and ka-livedata-manifest, checked against the tenant /_html guidance. */
export function manifestFindings(doc: Document): IHtmlCheckFinding[] {
  const findings: IHtmlCheckFinding[] = [];
  const libs = manifestScripts(doc, 'ka-lib-manifest');
  libs.forEach((s) => {
    const parsed = tryJson(s.textContent || '');
    if (!parsed.ok || !Array.isArray(parsed.value)) {
      findings.push({
        category: 'sandbox',
        severity: 'medium',
        ruleId: 'HTML-PLATFORM-LIB-MANIFEST',
        message: 'The page has a platform library manifest (ka-lib-manifest) that is not a valid JSON list, so no library would be provided.',
        location: locationOf(s),
        remediation: 'Write the manifest as a JSON list of library names without versions, for example ["chart.js"], or inline the code you need.',
        source: 'sandbox-rules'
      });
      return;
    }
    const entries = parsed.value as unknown[];
    const names = entries
      .map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' && typeof (x as Record<string, unknown>).name === 'string' ? ((x as Record<string, unknown>).name as string) : ''))
      .filter((x) => !!x);
    const shown = names.slice(0, 20).map((x) => cap(x, 40));
    const problems: string[] = [];
    const unknown = names.filter((n) => CURATED_LIBRARIES.indexOf(n.trim().toLowerCase()) < 0);
    if (unknown.length) {
      problems.push(
        'not a curated library name (the host ignores it; versions are not part of the name): ' + unknown.slice(0, 10).map((x) => cap(x, 40)).join(', ')
      );
    }
    if (entries.some((x) => typeof x !== 'string')) problems.push('entries must be plain name strings');
    if (entries.length > LIB_MANIFEST_MAX_ENTRIES) problems.push('more than ' + LIB_MANIFEST_MAX_ENTRIES + ' entries');
    // The manifest must come before every authored executable script.
    const all: Element[] = toArray(doc.querySelectorAll('script'));
    const at = all.indexOf(s);
    if (all.slice(0, at).some(isExecutableScript)) problems.push('it comes after an authored script, so the libraries are not ready when that script runs');
    findings.push({
      category: 'sandbox',
      severity: problems.length ? 'medium' : 'info',
      ruleId: 'HTML-PLATFORM-LIB-MANIFEST',
      message:
        'The page asks SharePoint for curated libraries through a ka-lib-manifest: ' +
        (shown.join(', ') || 'none listed') +
        '. The host chooses each version and injects it inline (tenant /_html guidance).' +
        (problems.length ? ' Problems: ' + problems.join('; ') + '.' : ''),
      location: locationOf(s),
      remediation: problems.length
        ? 'Declare only names from the curated list (for example d3, chart.js, mermaid, lucide, gsap), without versions, at most ' +
          LIB_MANIFEST_MAX_ENTRIES +
          ', in one manifest before your scripts.'
        : 'Test the page on a test site before publishing.',
      source: 'sandbox-rules'
    });
  });
  if (libs.length > 1) {
    findings.push({
      category: 'sandbox',
      severity: 'low',
      ruleId: 'HTML-PLATFORM-LIB-MANIFEST',
      message: 'The page has ' + libs.length + ' ka-lib-manifest blocks; the guidance asks for one.',
      remediation: 'Merge them into one manifest before your scripts.',
      source: 'sandbox-rules'
    });
  }
  manifestScripts(doc, 'ka-livedata-manifest').forEach((s) => {
    const parsed = tryJson(s.textContent || '');
    if (!parsed.ok || !Array.isArray(parsed.value)) {
      findings.push({
        category: 'sandbox',
        severity: 'medium',
        ruleId: 'HTML-LIVEDATA-MANIFEST',
        message: 'The page has a LiveData manifest (ka-livedata-manifest) that is not a valid JSON list, so no data would be loaded.',
        location: locationOf(s),
        remediation: 'Fix the JSON. Each entry is a file ("spItemUrl" with /drives/{driveId}/items/{itemId}, and "fileName") or a list ("kind": "list", "spItemUrl", "webUrl", "listId").',
        source: 'sandbox-rules'
      });
      return;
    }
    const items = parsed.value as unknown[];
    const kinds: Record<string, number> = {};
    const problems: string[] = [];
    items.forEach((x) => {
      const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : {};
      const kind = typeof o.kind === 'string' ? cap(o.kind, 20) : 'file';
      kinds[kind] = (kinds[kind] || 0) + 1;
      const problem = liveDataItemProblem(x);
      if (problem && problems.indexOf(problem) < 0) problems.push(problem);
    });
    const kindText = Object.keys(kinds)
      .sort()
      .map((k) => k + ' x' + kinds[k])
      .join(', ');
    const over = items.length > LIVEDATA_MAX_ITEMS;
    findings.push({
      category: 'sandbox',
      severity: over || problems.length ? 'medium' : 'info',
      ruleId: 'HTML-LIVEDATA-MANIFEST',
      message:
        'The page loads SharePoint data through a LiveData manifest with ' + items.length + ' item' + (items.length === 1 ? '' : 's') +
        (kindText ? ' (' + kindText + ')' : '') + '. The host reads each item as the viewer and injects the results before the page scripts run (tenant /_html guidance).' +
        (problems.length ? ' Problems: ' + problems.join('; ') + '.' : '') +
        (over ? ' More than ' + LIVEDATA_MAX_ITEMS + ' items are listed; over that limit all results are reported to be dropped (PARTLY VERIFIED, Microsoft’s sharepoint-html repository).' : ''),
      location: locationOf(s),
      remediation: over
        ? 'Reduce the manifest to ' + LIVEDATA_MAX_ITEMS + ' items or fewer.'
        : problems.length
          ? 'Fix each entry as described; render the injected data with textContent, never innerHTML.'
          : 'Check that every viewer can read the listed lists and files; test on a test site before publishing.',
      source: 'sandbox-rules'
    });
  });
  return findings;
}

/** Runs the Round 1 analyser on the parsed document, then the HTML pages contract rules and manifests. */
export function runSandboxRules(
  doc: Document,
  rawHtml: string,
  pageUrl: AbsoluteUrl,
  options: { tenantHosts: string[]; allowListDomains?: string[] }
): { findings: IHtmlCheckFinding[]; limitations: IReason[]; analysis: IHtmlAnalysis } {
  const analysis = analyseHtmlDocument(doc, rawHtml, pageUrl, options);
  const mapped = mapAnalysis(analysis);
  return {
    findings: mapped.findings.concat(blockedApiFindings(doc), manifestFindings(doc)),
    limitations: mapped.limitations,
    analysis
  };
}
