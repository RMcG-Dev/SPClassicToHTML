/**
 * Audit document builder and result validator (WS-N, D-039, D-040, FINDINGS F-13).
 *
 * The UI renders the document from buildAuditDocument in ONE iframe with sandbox="allow-scripts"
 * (no allow-same-origin) and srcdoc. The only scripts that can run are the two this module adds,
 * because the CSP in the sanitised document allows script only with the per-run nonce. axe-core
 * results come back by postMessage; the UI must check event.source against the frame's window and
 * then pass event.data to parseAxeMessage, which accepts only the expected shape with capped sizes.
 *
 * This module does not import axe-core: the UI passes the axe source text in (generated at build time,
 * D-040), so the engine never holds or runs it.
 */
import type { IAxeRunResult, IAxeViolation } from '../../../contracts';
import { AUDIT_CSP, AUDIT_NONCE_PLACEHOLDER } from './sanitise';

/** Message type posted by the audit runner script. */
export const AXE_MESSAGE_TYPE = 'c2h-axe-result';

/** Caps shared by the runner script (in the frame) and parseAxeMessage (in the web part). */
export const AXE_LIMITS = {
  violations: 200,
  nodesPerViolation: 20,
  targetsPerNode: 5,
  tagsPerViolation: 30,
  idChars: 100,
  helpChars: 300,
  urlChars: 300,
  tagChars: 40,
  targetChars: 300,
  nodeHtmlChars: 300,
  errorChars: 300,
  versionChars: 40,
  maxIncomplete: 100000
} as const;

const NONCE_RE = /^[A-Za-z0-9]{16,64}$/;

/** Makes text safe inside an inline <script>: no "</script" and no "<!--" can appear. */
export function escapeInlineScript(source: string): string {
  return source.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '\\x3C!--');
}

/**
 * The runner script, as ES5 text. It runs axe on the static copy (no frames), keeps only the fields
 * the report needs with the caps above, and posts one message to the parent window.
 */
export const AXE_RUNNER_SCRIPT = [
  '(function(){',
  "var T='" + AXE_MESSAGE_TYPE + "';",
  'function c(s,n){s=String(s==null?"":s);return s.length>n?s.slice(0,n):s;}',
  "function post(m){try{parent.postMessage(m,'*');}catch(e){}}",
  'function fail(e){post({type:T,error:c(e&&e.message||e,' + AXE_LIMITS.errorChars + ')});}',
  'try{',
  "axe.run(document,{iframes:false,resultTypes:['violations','incomplete']}).then(function(r){",
  'var v=(r.violations||[]).slice(0,' + AXE_LIMITS.violations + ').map(function(x){return{',
  'id:c(x.id,' + AXE_LIMITS.idChars + '),',
  'impact:x.impact?c(x.impact,20):undefined,',
  'help:c(x.help,' + AXE_LIMITS.helpChars + '),',
  'helpUrl:x.helpUrl?c(x.helpUrl,' + AXE_LIMITS.urlChars + '):undefined,',
  'tags:(x.tags||[]).slice(0,' + AXE_LIMITS.tagsPerViolation + ').map(function(t){return c(t,' + AXE_LIMITS.tagChars + ');}),',
  'nodes:(x.nodes||[]).slice(0,' + AXE_LIMITS.nodesPerViolation + ').map(function(n){return{',
  'target:(n.target||[]).slice(0,' + AXE_LIMITS.targetsPerNode + ').map(function(t){return c(t,' + AXE_LIMITS.targetChars + ');}),',
  'html:c(n.html,' + AXE_LIMITS.nodeHtmlChars + ')};})};});',
  'post({type:T,version:c(axe.version,' + AXE_LIMITS.versionChars + '),violations:v,incomplete:(r.incomplete||[]).length});',
  '}).catch(fail);',
  '}catch(e){fail(e);}',
  '})();'
].join('');

/**
 * Builds the full srcdoc for the audit frame: the sanitised document with the placeholder replaced by
 * the nonce, plus two nonce'd inline scripts (axe-core, then the runner) before </body>.
 * Throws when the nonce is not 16 to 64 letters and digits, or when the input is not a sanitised document.
 */
export function buildAuditDocument(sanitisedHtml: string, axeSource: string, nonce: string): string {
  if (typeof nonce !== 'string' || !NONCE_RE.test(nonce)) {
    throw new Error('The audit nonce must be 16 to 64 letters and digits.');
  }
  if (typeof sanitisedHtml !== 'string' || typeof axeSource !== 'string') {
    throw new Error('The audit document needs the sanitised page and the axe-core source as text.');
  }
  // Exactly one placeholder, and it must be the one inside our CSP meta (sanitiseForAudit guarantees this).
  const cspAttr = 'content="' + AUDIT_CSP + '"';
  const at = sanitisedHtml.indexOf(AUDIT_NONCE_PLACEHOLDER);
  const cspAt = sanitisedHtml.indexOf(cspAttr);
  if (
    sanitisedHtml.split(AUDIT_NONCE_PLACEHOLDER).length !== 2 ||
    cspAt < 0 ||
    at < cspAt ||
    at > cspAt + cspAttr.length
  ) {
    throw new Error('The audit document is not a sanitised copy (the CSP placeholder is missing or repeated).');
  }
  const doc = sanitisedHtml.slice(0, at) + nonce + sanitisedHtml.slice(at + AUDIT_NONCE_PLACEHOLDER.length);
  const scripts =
    '<script nonce="' + nonce + '">' + escapeInlineScript(axeSource) + '</script>' +
    '<script nonce="' + nonce + '">' + escapeInlineScript(AXE_RUNNER_SCRIPT) + '</script>';
  const lower = doc.toLowerCase();
  const bodyEnd = lower.lastIndexOf('</body>');
  if (bodyEnd >= 0) return doc.slice(0, bodyEnd) + scripts + doc.slice(bodyEnd);
  const htmlEnd = lower.lastIndexOf('</html>');
  if (htmlEnd >= 0) return doc.slice(0, htmlEnd) + scripts + doc.slice(htmlEnd);
  return doc + scripts;
}

// ---- result validation -------------------------------------------------------------------------------

const IMPACTS = ['minor', 'moderate', 'serious', 'critical'];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function own(o: Record<string, unknown>, k: string): unknown {
  return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;
}

function str(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  return v.length > max ? v.slice(0, max) : v;
}

/** Returns the array, or undefined when it is not an array or is longer than the hard limit. */
function arr(v: unknown, max: number): unknown[] | undefined {
  if (!Array.isArray(v) || v.length > max) return undefined;
  return v;
}

function parseViolation(v: unknown): IAxeViolation | undefined {
  if (!isRecord(v)) return undefined;
  const id = str(own(v, 'id'), AXE_LIMITS.idChars);
  if (!id || !/^[A-Za-z0-9-]+$/.test(id)) return undefined;
  const help = str(own(v, 'help'), AXE_LIMITS.helpChars);
  if (help === undefined) return undefined;
  const tagsRaw = arr(own(v, 'tags'), AXE_LIMITS.tagsPerViolation);
  const nodesRaw = arr(own(v, 'nodes'), AXE_LIMITS.nodesPerViolation);
  if (!tagsRaw || !nodesRaw) return undefined;
  const tags = tagsRaw
    .map((t) => str(t, AXE_LIMITS.tagChars))
    .filter((t): t is string => t !== undefined && /^[A-Za-z0-9._-]+$/.test(t));
  const nodes: IAxeViolation['nodes'] = [];
  for (let i = 0; i < nodesRaw.length; i++) {
    const n = nodesRaw[i];
    if (!isRecord(n)) return undefined;
    const targetRaw = arr(own(n, 'target'), AXE_LIMITS.targetsPerNode);
    if (!targetRaw) return undefined;
    const target = targetRaw.map((t) => str(t, AXE_LIMITS.targetChars)).filter((t): t is string => t !== undefined);
    const node: { target: string[]; html?: string } = { target };
    const html = str(own(n, 'html'), AXE_LIMITS.nodeHtmlChars);
    if (html !== undefined) node.html = html;
    nodes.push(node);
  }
  const out: IAxeViolation = { id, help, tags, nodes };
  const impact = own(v, 'impact');
  if (typeof impact === 'string' && IMPACTS.indexOf(impact) >= 0) out.impact = impact as IAxeViolation['impact'];
  const helpUrl = str(own(v, 'helpUrl'), AXE_LIMITS.urlChars);
  if (helpUrl && /^https:\/\/[A-Za-z0-9.-]+\/[^\s"'<>]*$/.test(helpUrl)) out.helpUrl = helpUrl;
  return out;
}

/**
 * Strictly validates a message from the audit frame. Returns undefined for anything that is not an
 * audit result message, has the wrong shape, or exceeds the caps (arrays longer than the runner ever
 * sends). Strings are capped, unknown fields are dropped, and impact must be one of axe's four values.
 */
export function parseAxeMessage(data: unknown): IAxeRunResult | undefined {
  if (!isRecord(data) || own(data, 'type') !== AXE_MESSAGE_TYPE) return undefined;
  const versionRaw = str(own(data, 'version'), AXE_LIMITS.versionChars);
  const version = versionRaw && /^\d+\.\d+\.\d+[A-Za-z0-9.-]*$/.test(versionRaw) ? versionRaw : undefined;
  const errorRaw = own(data, 'error');
  if (errorRaw !== undefined) {
    const error = str(errorRaw, AXE_LIMITS.errorChars);
    if (error === undefined) return undefined;
    const failed: IAxeRunResult = { ran: false, violations: [], incomplete: 0, error };
    if (version) failed.version = version;
    return failed;
  }
  const raw = arr(own(data, 'violations'), AXE_LIMITS.violations);
  if (!raw) return undefined;
  const violations: IAxeViolation[] = [];
  for (let i = 0; i < raw.length; i++) {
    const v = parseViolation(raw[i]);
    if (!v) return undefined;
    violations.push(v);
  }
  const inc = own(data, 'incomplete');
  if (typeof inc !== 'number' || !isFinite(inc) || inc < 0 || Math.floor(inc) !== inc || inc > AXE_LIMITS.maxIncomplete) {
    return undefined;
  }
  const result: IAxeRunResult = { ran: true, violations, incomplete: inc };
  if (version) result.version = version;
  return result;
}

/**
 * Normalises a result returned by an IAxeRunner (already parsed by the UI) through the same validator,
 * so the engine never trusts its shape. Returns undefined when it does not validate.
 */
export function normaliseAxeRunResult(r: unknown): IAxeRunResult | undefined {
  if (!isRecord(r)) return undefined;
  if (own(r, 'ran') === false || own(r, 'error') !== undefined) {
    const error = str(own(r, 'error'), AXE_LIMITS.errorChars) || 'The accessibility audit did not run.';
    const out: IAxeRunResult = { ran: false, violations: [], incomplete: 0, error };
    const version = str(own(r, 'version'), AXE_LIMITS.versionChars);
    if (version && /^\d+\.\d+\.\d+[A-Za-z0-9.-]*$/.test(version)) out.version = version;
    return out;
  }
  return parseAxeMessage({
    type: AXE_MESSAGE_TYPE,
    version: own(r, 'version'),
    violations: own(r, 'violations'),
    incomplete: own(r, 'incomplete')
  });
}
