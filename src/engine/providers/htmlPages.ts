import type { IHtmlPagesSettings } from '../../contracts';
import { HTML_PAGES_FEATURE_ID } from '../shared';

const MAPPING_NOTE =
  'The link between the HtmlPages feature and the "Allow HTML files" setting comes from the Microsoft support page on HTML pages (FINDINGS F-02).';

/** Derive HTML pages settings from the web's active feature ids (FINDINGS F-02). */
export function htmlPagesSettingsFromFeatures(webFeatureIds: string[]): IHtmlPagesSettings {
  const target = HTML_PAGES_FEATURE_ID.toLowerCase();
  const active = webFeatureIds.some((id) => id.toLowerCase() === target);
  return active
    ? {
        htmlPagesFeature: 'active',
        allowHtmlFiles: 'enabled',
        detail: 'The HtmlPages web feature is active, so HTML files are treated as allowed. ' + MAPPING_NOTE
      }
    : {
        htmlPagesFeature: 'inactive',
        allowHtmlFiles: 'disabled',
        detail:
          'The HtmlPages web feature is not active, so HTML files are treated as not allowed. ' + MAPPING_NOTE
      };
}

/** Settings when the web features could not be read. */
export function unknownHtmlPagesSettings(reason: string): IHtmlPagesSettings {
  return {
    htmlPagesFeature: 'unknown',
    allowHtmlFiles: 'unknown',
    detail: 'The web features could not be read (' + reason + '), so the HTML pages settings are unknown.'
  };
}
