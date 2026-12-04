import type { ICoverageLimitation, IScanSettings } from '../../contracts';

/**
 * Known blind spots recorded on every run so reports never overstate completeness
 * (A5, FINDINGS F-05). Texts are customer-facing and plain language.
 */
export const LIMITATION_TEXT = {
  delegated:
    'The scan runs with the permissions of the signed-in account. Content that this account cannot read is not included, and sites it cannot open are listed as access denied rather than scanned.',
  customScript:
    "Whether custom script is allowed on a site is inferred from the signed-in account's permissions. The result is reliable only where the account can manage the site; elsewhere it is reported as unknown.",
  scriptEditor:
    'Script Editor and Content Editor content is analysed on a best-effort basis. SharePoint does not always expose this content through its read interfaces, so some embedded scripts may not be analysed.',
  searchTrimming:
    'Tenant-wide discovery uses SharePoint Search, which only returns sites the signed-in account can read. Sites the account cannot see are not listed at all.',
  searchIndexLag:
    'Search results depend on the search index. Sites created or changed recently may not appear until they have been crawled.',
  searchNoCrawl:
    'Sites, libraries and lists that are set not to appear in search results are not discovered through search.',
  noTenantEnumeration:
    'A complete tenant-wide site list (Microsoft Graph getAllSites) needs application permissions that a SharePoint web part does not have, so discovery relies on search plus the configured sites.'
} as const;

/** Limitations that apply to a run with these settings. */
export function limitationsFor(settings: IScanSettings): ICoverageLimitation[] {
  const out: ICoverageLimitation[] = [
    { id: 'LIM-DELEGATED-USER', text: LIMITATION_TEXT.delegated },
    { id: 'LIM-CUSTOM-SCRIPT-HEURISTIC', text: LIMITATION_TEXT.customScript },
    { id: 'LIM-SCRIPT-EDITOR-BEST-EFFORT', text: LIMITATION_TEXT.scriptEditor }
  ];
  if (settings.scope.mode === 'tenant') {
    out.push(
      { id: 'LIM-SEARCH-SECURITY-TRIMMING', text: LIMITATION_TEXT.searchTrimming },
      { id: 'LIM-SEARCH-INDEX-LAG', text: LIMITATION_TEXT.searchIndexLag },
      { id: 'LIM-SEARCH-NOCRAWL', text: LIMITATION_TEXT.searchNoCrawl },
      { id: 'LIM-NO-TENANT-ENUMERATION', text: LIMITATION_TEXT.noTenantEnumeration }
    );
  }
  return out;
}

/** Limitation added when tenant discovery stopped at the maxSites safety limit. */
export function maxSitesLimitation(maxSites: number): ICoverageLimitation {
  return {
    id: 'LIM-MAX-SITES',
    text:
      'Discovery stopped at the configured limit of ' +
      maxSites +
      ' site collections. Further sites may exist that were not scanned.'
  };
}

/** Limitation added when tenant discovery through search failed. */
export function searchFailedLimitation(): ICoverageLimitation {
  return {
    id: 'LIM-SEARCH-FAILED',
    text: 'Site discovery through SharePoint Search did not complete, so only the configured sites and any sites found before the failure were scanned.'
  };
}
