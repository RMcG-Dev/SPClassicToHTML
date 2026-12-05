/**
 * Sandbox compatibility rules (WS-N, FINDINGS F-02, F-10, D-043).
 *
 * Reuses the Round 1 analyser (src/engine/scan/html, analyseHtmlDocument) unchanged and maps its
 * dependencies, code patterns and risk reasons to check findings (keeping the Round 1 rule ids), then
 * adds detection of the two JSON manifests reported for HTML pages:
 *  - ka-lib-manifest: platform libraries. UNVERIFIED (observed by third parties, not documented by Microsoft).
 *  - ka-livedata-manifest: list and file data. PARTLY VERIFIED (Microsoft's sharepoint-html repository).
 * Manifest contents are untrusted: they are parsed with JSON.parse only, listed as capped text, and
 * never acted on.
 */
import type { AbsoluteUrl, IHtmlAnalysis, IHtmlCheckFinding, IReason, Severity } from '../../../contracts';
import { analyseHtmlDocument, getHtmlRule } from '../../scan/html';
import type { HtmlRuleId } from '../../scan/html';
import { cap, locationOf, toArray } from './dom';

export const SANDBOX_MAX_DEPENDENCY_FINDINGS = 60;
/** LiveData manifest cap reported by Microsoft's repository: over 32 items, all results are dropped (F-10). */
export const LIVEDATA_MAX_ITEMS = 32;

const SKIP_DEPENDENCY_RULES = ['HTML-DEP-SAME-TENANT', 'HTML-DEP-DATA-URI', 'HTML-DEP-ALLOW-LISTED'];

function ruleSeverity(ruleId: string, fallback: Severity): Severity {
  const rule = getHtmlRule(ruleId as HtmlRuleId);
  return rule ? rule.severity : fallback;
}

function ruleRemediation(ruleId: string): string {
  if (ruleId.indexOf('HTML-DEP-EXTERNAL-SCRIPT') === 0 || ruleId === 'HTML-DEP-PUBLIC-CDN-SUPPORTED-LIBRARY' || ruleId === 'HTML-DEP-MICROSOFT-CDN') {
    return 'Copy the code into the page as an inline script, or replace it with plain HTML, CSS or SVG. HTML pages do not load scripts from other addresses.';
  }
  if (ruleId === 'HTML-DEP-OUTBOUND-CALL' || ruleId === 'HTML-CODE-NETWORK-CALL' || ruleId === 'HTML-DEP-TENANT-DATA-CALL' || ruleId === 'HTML-CODE-OUTBOUND-UNRESOLVED') {
    return 'Load SharePoint list or Excel data with the LiveData manifest instead of network calls, or rebuild the feature as an SPFx web part.';
  }
  if (ruleId === 'HTML-CODE-STORAGE' || ruleId === 'HTML-CODE-COOKIE') {
    return 'Keep state in memory for the current visit, or store it in a SharePoint list through a supported route.';
  }
  if (ruleId === 'HTML-PAGE-OVERSIZE') return 'Reduce the file below 10 MB, for example by moving embedded images or data to Site Assets.';
  if (ruleId.indexOf('ALLOW-LIST') >= 0) return 'Ask a site owner to add the domain to the site’s HTML Field Security list, or link to a SharePoint location instead.';
  if (ruleId === 'HTML-DEP-EXTERNAL-STYLESHEET' || ruleId === 'HTML-DEP-EXTERNAL-FONT') return 'Copy the styles into a <style> element in the page; use system or theme fonts.';
  if (ruleId === 'HTML-DEP-EXTERNAL-MEDIA') return 'Move images and media to Site Assets in this tenant.';
  if (ruleId === 'HTML-CONTENT-EMBEDDED-INSTRUCTIONS') return 'Review the text; it appears to address an automated reader rather than people.';
  return 'Review this item and test the page in a test site before publishing.';
}

/** Maps the Round 1 analysis to check findings. */
export function mapAnalysis(analysis: IHtmlAnalysis): { findings: IHtmlCheckFinding[]; limitations: IReason[] } {
  const findings: IHtmlCheckFinding[] = [];
  const limitations: IReason[] = [];
  const covered: Record<string, boolean> = {};
  let depCount = 0;
  let depOverflow = 0;
  analysis.dependencies.forEach((d) => {
    if (d.kind === 'script' && d.originClass === 'same-tenant') {
      covered[d.reason.ruleId] = true;
      // F-10: Microsoft's repository says HTML pages use no <script src>; observers report Site Assets scripts blocked.
      findings.push({
        category: 'sandbox',
        severity: 'medium',
        ruleId: 'HTML-DEP-SCRIPT-SRC-TENANT',
        message:
          'The page loads a script file from this tenant. Microsoft\u2019s HTML pages guidance says pages use no <script src>, and independent observers report that such scripts are blocked (UNVERIFIED).',
        location: { snippet: cap('script: ' + (d.resolvedUrl || d.reference), 200) },
        remediation: 'Copy the script into the page as an inline <script>, then test the page on a test site.',
        source: 'sandbox-rules'
      });
      return;
    }
    const ruleId = d.reason.ruleId;
    covered[ruleId] = true;
    if (SKIP_DEPENDENCY_RULES.indexOf(ruleId) >= 0 && !d.sandboxIncompatible) return;
    if (depCount >= SANDBOX_MAX_DEPENDENCY_FINDINGS) {
      depOverflow++;
      return;
    }
    depCount++;
    findings.push({
      category: 'sandbox',
      severity: ruleSeverity(ruleId, d.sandboxIncompatible ? 'high' : 'medium'),
      ruleId,
      message: d.reason.text + (d.library ? ' Library: ' + cap(d.library, 60) + '.' : ''),
      location: { snippet: cap(d.kind + ': ' + (d.resolvedUrl || d.reference), 200) },
      remediation: ruleRemediation(ruleId),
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
    findings.push({
      category: 'sandbox',
      severity: p.severity,
      ruleId: p.reason.ruleId,
      message: p.reason.text + ' (' + p.kind + ', ' + p.count + ' occurrence' + (p.count === 1 ? '' : 's') + ').',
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

/** D-043: detects ka-lib-manifest and ka-livedata-manifest blocks. */
export function manifestFindings(doc: Document): IHtmlCheckFinding[] {
  const findings: IHtmlCheckFinding[] = [];
  manifestScripts(doc, 'ka-lib-manifest').forEach((s) => {
    const parsed = tryJson(s.textContent || '');
    if (!parsed.ok || !Array.isArray(parsed.value)) {
      findings.push({
        category: 'sandbox',
        severity: 'medium',
        ruleId: 'HTML-PLATFORM-LIB-MANIFEST',
        message: 'The page has a platform library manifest (ka-lib-manifest) that is not a valid JSON list, so no library would be provided.',
        location: locationOf(s),
        remediation: 'Write the manifest as a JSON list of library names, for example ["chart.js"], or inline the code you need.',
        source: 'sandbox-rules'
      });
      return;
    }
    const names = (parsed.value as unknown[])
      .map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' && typeof (x as Record<string, unknown>).name === 'string' ? ((x as Record<string, unknown>).name as string) : ''))
      .filter((x) => !!x)
      .slice(0, 20)
      .map((x) => cap(x, 40));
    findings.push({
      category: 'sandbox',
      severity: 'info',
      ruleId: 'HTML-PLATFORM-LIB-MANIFEST',
      message:
        'The page asks SharePoint for platform libraries through a ka-lib-manifest: ' + (names.join(', ') || 'none listed') +
        '. UNVERIFIED: this mechanism is reported by independent observers but not documented by Microsoft; versions are chosen by SharePoint.',
      location: locationOf(s),
      remediation: 'Test the page on a test site before publishing. For lasting pages, prefer inline code or plain SVG and CSS that do not depend on the manifest.',
      source: 'sandbox-rules'
    });
  });
  manifestScripts(doc, 'ka-livedata-manifest').forEach((s) => {
    const parsed = tryJson(s.textContent || '');
    if (!parsed.ok || !Array.isArray(parsed.value)) {
      findings.push({
        category: 'sandbox',
        severity: 'medium',
        ruleId: 'HTML-LIVEDATA-MANIFEST',
        message: 'The page has a LiveData manifest (ka-livedata-manifest) that is not a valid JSON list, so no data would be loaded.',
        location: locationOf(s),
        remediation: 'Fix the JSON. Each entry names a SharePoint list ("kind": "list") or a file ("spItemUrl" and "fileName").',
        source: 'sandbox-rules'
      });
      return;
    }
    const items = parsed.value as unknown[];
    const kinds: Record<string, number> = {};
    items.forEach((x) => {
      const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : {};
      const kind = typeof o.kind === 'string' ? cap(o.kind, 20) : typeof o.fileName === 'string' ? 'file' : 'unknown';
      kinds[kind] = (kinds[kind] || 0) + 1;
    });
    const kindText = Object.keys(kinds)
      .sort()
      .map((k) => k + ' x' + kinds[k])
      .join(', ');
    findings.push({
      category: 'sandbox',
      severity: items.length > LIVEDATA_MAX_ITEMS ? 'medium' : 'info',
      ruleId: 'HTML-LIVEDATA-MANIFEST',
      message:
        'The page loads SharePoint data through a LiveData manifest with ' + items.length + ' item' + (items.length === 1 ? '' : 's') +
        (kindText ? ' (' + kindText + ')' : '') + '. PARTLY VERIFIED: documented in Microsoft’s sharepoint-html repository; data is read as the viewer.' +
        (items.length > LIVEDATA_MAX_ITEMS ? ' More than ' + LIVEDATA_MAX_ITEMS + ' items are listed, and over that limit all results are reported to be dropped.' : ''),
      location: locationOf(s),
      remediation:
        items.length > LIVEDATA_MAX_ITEMS
          ? 'Reduce the manifest to ' + LIVEDATA_MAX_ITEMS + ' items or fewer.'
          : 'Check that every viewer can read the listed lists and files; test on a test site before publishing.',
      source: 'sandbox-rules'
    });
  });
  return findings;
}

/** Runs the Round 1 analyser on the parsed document and the D-043 manifest detection. */
export function runSandboxRules(
  doc: Document,
  rawHtml: string,
  pageUrl: AbsoluteUrl,
  options: { tenantHosts: string[]; allowListDomains?: string[] }
): { findings: IHtmlCheckFinding[]; limitations: IReason[]; analysis: IHtmlAnalysis } {
  const analysis = analyseHtmlDocument(doc, rawHtml, pageUrl, options);
  const mapped = mapAnalysis(analysis);
  return { findings: mapped.findings.concat(manifestFindings(doc)), limitations: mapped.limitations, analysis };
}
