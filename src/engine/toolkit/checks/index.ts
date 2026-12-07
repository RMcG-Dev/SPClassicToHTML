/**
 * HTML Toolkit pre-publish checks (WS-N). Public API; the main agent wires it into the toolkit service.
 * Engine code: no React, Fluent UI or SPFx imports (A2), and no write path.
 */
export { sanitiseForAudit, AUDIT_NONCE_PLACEHOLDER, AUDIT_CSP, AUDIT_IMAGE_PLACEHOLDER, findAuditHazards, isScriptUrl } from './sanitise';
export {
  buildAuditDocument,
  parseAxeMessage,
  normaliseAxeRunResult,
  escapeInlineScript,
  AXE_RUNNER_SCRIPT,
  AXE_MESSAGE_TYPE,
  AXE_LIMITS
} from './auditDocument';
export {
  checkHtml,
  mapAxeViolations,
  severityFromImpact,
  wcagFromTags,
  summarise,
  AXE_STATIC_TWINS,
  LIMITATION_DYNAMIC_CONTENT,
  LOCAL_CHECK_HOST
} from './checkHtml';
export { runAccessibilityRules, isValidLangTag, A11Y_RULES, GENERIC_LINK_TEXTS, A11Y_MAX_FINDINGS_PER_RULE } from './a11yRules';
export type { A11yRuleId } from './a11yRules';
export { runBrandRules, normaliseTolerance, extractColours, BRAND_RULES, DEFAULT_BRAND_TOLERANCE, BRAND_MAX_OFF_PALETTE } from './brandRules';
export type { BrandRuleId } from './brandRules';
export {
  runSandboxRules,
  mapAnalysis,
  manifestFindings,
  blockedApiFindings,
  CURATED_LIBRARIES,
  LIB_MANIFEST_MAX_ENTRIES,
  LIVEDATA_MAX_ITEMS
} from './sandboxRules';
export { writeCheckReportHtml, writeCheckReportJson, CHECK_REPORT_CSP } from './report';
export { parseColour, contrastRatio, relativeLuminance, deltaE76, toLab, toHex, composite, formatRatio, NAMED_COLOURS } from './colour';
export type { IRgba, ILab } from './colour';
