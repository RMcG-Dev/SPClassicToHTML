export { buildConversionPlan, proposeTargetName } from './buildConversionPlan';
export {
  WEB_PART_MAPPINGS,
  SCRIPT_TARGETS,
  WIKI_TEXT_SOURCE,
  PUBLISHING_CONTENT_SOURCE,
  BLOG_BODY_SOURCE,
  normaliseWebPartType,
  lookupWebPartMapping
} from './mappings';
export type { IWebPartMapping, PlannedFidelity } from './mappings';
export {
  WIKI_LAYOUTS,
  PUBLISHING_LAYOUTS,
  LAYOUT_COLUMN_COUNT,
  normaliseLayoutName,
  placeZone,
  mainColumnIndex
} from './layouts';
export type { ISectionSkeleton, SectionRole, ZonePosition } from './layouts';
