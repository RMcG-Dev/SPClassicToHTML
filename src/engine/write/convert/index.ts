/** WS-H page converter: public surface (wired by the main agent through src/engine/write/index.ts). */
export {
  buildPageContent,
  buildPageContentWithExtras,
  convertedFromHtml,
  SCRIPT_PLACEHOLDER_TEXT,
  IMAGE_REREFERENCED_TEXT,
  CONVERSION_NOTES_HEADING
} from './buildPageContent';
export type { IPageContentExtras, BuildPageContentInput, BuildPageContentOutput } from './buildPageContent';
export {
  buildWaveItem,
  collectAuthoredFields,
  contentHashOf,
  sitePagesFolder,
  slugify,
  sanitiseBaseName,
  targetFileName,
  TARGET_SUFFIX
} from './waveItem';
export type { AuthoredFieldName, IBuildWaveItemOptions } from './waveItem';
export { createConversionExecutor, summariseResults, targetUrlOf, REPEATED_WAVE_MESSAGE } from './executor';
export {
  sanitiseAuthoredHtml,
  sanitiseHtml,
  checkLink,
  checkImage,
  escapeTextForCanvas,
  normaliseGuid
} from './sanitise';
export type { ISanitiseOptions, ISanitiseResult, ISanitisedImage, SanitisedSegment } from './sanitise';
export { LAYOUT_FACTORS, WEB_PART_IDS } from './controls';
export type { IQuickLink } from './controls';
