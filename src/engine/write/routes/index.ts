/**
 * Script routes (WS-J): HTML starter files, SPFx scaffolds and the approved starter upload.
 * Part of the write engine; loaded only through the lazy gate (F4).
 */
export { generateHtmlStarter, starterFileName, starterColours, starterTextPairs, DEFAULT_STARTER_COLOURS } from './htmlStarter';
export type { IStarterColours } from './htmlStarter';
export {
  generateSpfxScaffold,
  bundleToJson,
  bundleToText,
  textToFiles,
  placeholderGuid,
  scaffoldName,
  SCAFFOLD_SPFX_VERSION,
  SCAFFOLD_REACT_VERSION
} from './spfxScaffold';
export { uploadHtmlStarter } from './uploadHtmlStarter';
export { routeFor } from './routeFor';
export type { ScriptRoute } from './routeFor';
export { contrastRatio, relativeLuminance, isHexColour } from './contrast';
