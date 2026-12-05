/**
 * Public surface of the engine's WRITE modules (Round 2). Imported ONLY through the lazy gate
 * (src/ui/lazyWrite.ts) when Convert mode is on, never by the read path (F4).
 */
export * from './guard';
export * from './provider';
export * from './convert';
export * from './rollback';
export {
  reconcilePage,
  overallStatus,
  summariseWave,
  buildRedirectMap,
  normalisePageUrl,
  redirectEntries,
  writeRedirectMapCsv,
  writeInboundLinksCsv,
  writeRedirectMapJson,
  writeReconciliationReport,
  CONVERTED_FROM_PREFIX,
  NO_AUTOMATIC_REDIRECTS
} from './reconcile';
export {
  generateHtmlStarter,
  generateSpfxScaffold,
  bundleToJson,
  bundleToText,
  uploadHtmlStarter,
  routeFor
} from './routes';
export type { ScriptRoute } from './routes';
