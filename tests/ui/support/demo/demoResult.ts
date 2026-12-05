/**
 * Static demo assessment (contoso.sharepoint.com, fictitious). Used by the demo data source so the
 * web part works in the local workbench with no tenant. It deliberately includes a partial site,
 * an access-denied site, every disposition and HTML pages of low, medium and high risk.
 * Phase 2 keeps this for the 'demo' data source only.
 */
import type {
  IAssessmentResult,
  IClassicPageFinding,
  IHtmlPageFinding,
  IScanRun,
  IScanSettings,
  IScriptCustomisationFinding,
  ISiteCoverage,
  IWorkItem,
  IPublishingSiteFinding
} from '../../../../src/contracts';

const HOST = 'https://contoso.sharepoint.com';
export const DEMO_SITES = {
  intranet: HOST + '/sites/intranet',
  projects: HOST + '/sites/projects',
  hr: HOST + '/sites/hr',
  finance: HOST + '/sites/finance',
  news: HOST + '/sites/news',
  reports: HOST + '/sites/reports'
};

export const DEMO_SITE_ORDER: string[] = [
  DEMO_SITES.intranet,
  DEMO_SITES.projects,
  DEMO_SITES.hr,
  DEMO_SITES.finance,
  DEMO_SITES.news,
  DEMO_SITES.reports
];

const T0 = '2026-12-04T09:00:00Z';

function site(
  siteUrl: string,
  status: ISiteCoverage['status'],
  title: string,
  webTemplate: string,
  pages: number,
  findings: number,
  reasons: ISiteCoverage['reasons'],
  throttledRequests: number = 0
): ISiteCoverage {
  return {
    siteUrl,
    status,
    discoveredBy: 'configured',
    startedAt: T0,
    finishedAt: T0,
    title,
    webTemplate,
    webs: [
      {
        webUrl: siteUrl,
        webTemplate,
        status,
        listsInspected: status === 'access-denied' ? 0 : 3,
        pagesInspected: pages,
        reasons
      }
    ],
    pagesInspected: pages,
    findingsCount: findings,
    throttledRequests,
    customScript:
      status === 'access-denied'
        ? { state: 'unknown', source: 'none', detail: 'No access to the site.' }
        : { state: 'blocked', source: 'effective-permissions' },
    reasons
  };
}

export function demoSites(): ISiteCoverage[] {
  return [
    site(DEMO_SITES.intranet, 'scanned', 'Contoso Intranet', 'CMSPUBLISHING#0', 42, 9, []),
    site(DEMO_SITES.projects, 'scanned', 'Projects', 'STS#0', 18, 5, []),
    site(
      DEMO_SITES.hr,
      'partial',
      'Human Resources',
      'STS#0',
      7,
      3,
      [
        {
          ruleId: 'COV-LIST-THROTTLED',
          text: 'The Pages library could not be read after the maximum number of retries, so some pages were not inspected.'
        }
      ],
      12
    ),
    site(DEMO_SITES.finance, 'access-denied', 'Finance', 'STS#0', 0, 0, [
      {
        ruleId: 'COV-ACCESS-DENIED',
        text: 'The account running the scan does not have access to this site. Nothing on it was inspected.'
      }
    ]),
    site(DEMO_SITES.news, 'scanned', 'Company News', 'BLOG#0', 11, 2, []),
    site(DEMO_SITES.reports, 'scanned', 'Reports', 'SITEPAGEPUBLISHING#0', 6, 3, [])
  ];
}

export function demoTotals(sites: ISiteCoverage[]): IScanRun['totals'] {
  const count = (s: ISiteCoverage['status']): number => sites.filter((x) => x.status === s).length;
  return {
    sitesInScope: sites.length,
    sitesScanned: count('scanned'),
    sitesPartial: count('partial'),
    sitesSkipped: count('skipped'),
    sitesAccessDenied: count('access-denied'),
    sitesError: count('error'),
    pagesInspected: sites.reduce((n, s) => n + s.pagesInspected, 0)
  };
}

export const DEMO_LIMITATIONS: IScanRun['limitations'] = [
  {
    id: 'LIM-DELEGATED',
    text: 'The scan runs as the signed-in user. Sites the user cannot open are recorded as access denied, not inspected.'
  },
  {
    id: 'LIM-SCRIPT-CONTENT',
    text: 'Script Editor content is read on a best-effort basis; some script may not be visible through the API.'
  },
  {
    id: 'LIM-DEMO',
    text: 'This is demonstration data for contoso.sharepoint.com. It does not describe your tenant.'
  }
];

function loc(
  siteUrl: string,
  page: string,
  listTitle: string = 'Site Pages'
): IClassicPageFinding['location'] {
  const path = siteUrl.replace(HOST, '');
  return {
    siteUrl,
    webUrl: siteUrl,
    pageUrl: siteUrl + '/' + page,
    serverRelativeUrl: path + '/' + page,
    listTitle
  };
}

const classicPages: IClassicPageFinding[] = [
  {
    kind: 'classic-page',
    id: 'cp-intranet-home',
    location: loc(DEMO_SITES.intranet, 'Pages/Home.aspx', 'Pages'),
    pageType: 'PublishingPage',
    title: 'Intranet home',
    pageLayout: { name: 'WelcomeLinks' },
    webParts: [{ typeName: 'ContentEditorWebPart', title: 'Welcome' }],
    textLength: 1800,
    imageCount: 4,
    linkCount: 22,
    author: { displayName: 'Example Author' },
    editor: { displayName: 'Example Editor' },
    modified: '2025-06-11T03:12:00Z',
    scriptFindingIds: ['sc-intranet-weather'],
    notes: []
  },
  {
    kind: 'classic-page',
    id: 'cp-projects-wiki',
    location: loc(DEMO_SITES.projects, 'SitePages/Project-Index.aspx'),
    pageType: 'WikiPage',
    title: 'Project index',
    webParts: [],
    textLength: 950,
    imageCount: 0,
    linkCount: 14,
    modified: '2024-02-01T00:00:00Z',
    scriptFindingIds: [],
    notes: []
  },
  {
    kind: 'classic-page',
    id: 'cp-projects-dashboard',
    location: loc(DEMO_SITES.projects, 'SitePages/Dashboard.aspx'),
    pageType: 'WebPartPage',
    title: 'Project dashboard',
    webParts: [
      { typeName: 'ScriptEditorWebPart', title: 'Status tiles' },
      { typeName: 'XsltListViewWebPart', title: 'Tasks' }
    ],
    modified: '2023-09-14T00:00:00Z',
    scriptFindingIds: ['sc-projects-tiles'],
    notes: []
  },
  {
    kind: 'classic-page',
    id: 'cp-hr-policies',
    location: loc(DEMO_SITES.hr, 'SitePages/Policies.aspx'),
    pageType: 'WikiPage',
    // Deliberately hostile title: must render as text, never as markup.
    title: 'Policies <img src=x onerror=alert(1)>',
    webParts: [],
    textLength: 4200,
    modified: '2022-03-30T00:00:00Z',
    scriptFindingIds: [],
    notes: []
  },
  {
    kind: 'classic-page',
    id: 'cp-news-post',
    location: loc(DEMO_SITES.news, 'Lists/Posts/Post.aspx?ID=3', 'Posts'),
    pageType: 'BlogPage',
    title: 'Welcome to the new news site',
    webParts: [],
    textLength: 2100,
    modified: '2021-07-05T00:00:00Z',
    scriptFindingIds: [],
    notes: []
  },
  {
    kind: 'classic-page',
    id: 'cp-intranet-old',
    location: loc(DEMO_SITES.intranet, 'SitePages/Old-Calendar.aspx'),
    pageType: 'AspxPage',
    title: 'Old calendar (SharePoint Designer)',
    webParts: [],
    modified: '2016-01-20T00:00:00Z',
    scriptFindingIds: [],
    notes: [{ ruleId: 'CLS-ASPX-CUSTOM', text: 'Custom ASPX page created outside the browser.' }]
  }
];

const publishingSites: IPublishingSiteFinding[] = [
  {
    kind: 'publishing-site',
    id: 'ps-intranet',
    location: { siteUrl: DEMO_SITES.intranet, webUrl: DEMO_SITES.intranet },
    webTemplate: 'CMSPUBLISHING#0',
    templateInRetirementList: true,
    publishingSiteFeatureActive: true,
    publishingWebFeatureActive: true,
    publishingPageCount: 12,
    pageLayoutsInUse: ['WelcomeLinks', 'ArticleLeft'],
    notes: []
  }
];

const scriptCustomisations: IScriptCustomisationFinding[] = [
  {
    kind: 'script-customisation',
    id: 'sc-intranet-weather',
    location: loc(DEMO_SITES.intranet, 'Pages/Home.aspx', 'Pages'),
    carrier: 'ContentEditorContentLink',
    pageFindingId: 'cp-intranet-home',
    webPartTitle: 'Welcome',
    linkedUrl: DEMO_SITES.intranet + '/SiteAssets/weather.js',
    scriptLength: 2400,
    profile: {
      kind: 'external-service',
      signals: [{ ruleId: 'SCR-EXT-FETCH', text: 'Calls an external weather service with fetch.' }],
      sharePointDataScope: 'none',
      thirdPartyLibraries: [],
      externalHosts: ['api.fabrikam.example']
    },
    dependencies: [],
    notes: []
  },
  {
    kind: 'script-customisation',
    id: 'sc-projects-tiles',
    location: loc(DEMO_SITES.projects, 'SitePages/Dashboard.aspx'),
    carrier: 'ScriptEditorWebPart',
    pageFindingId: 'cp-projects-dashboard',
    webPartTitle: 'Status tiles',
    scriptLength: 5200,
    profile: {
      kind: 'sharepoint-data',
      signals: [
        { ruleId: 'SCR-SP-LISTS', text: 'Reads list items through _api/web/lists.' },
        { ruleId: 'SCR-LIB-JQUERY', text: 'Loads jQuery from a public CDN.' }
      ],
      sharePointDataScope: 'lists-only',
      usesListsOrExcelOnly: true,
      thirdPartyLibraries: ['jquery'],
      externalHosts: ['code.jquery.com']
    },
    dependencies: [],
    notes: []
  },
  {
    kind: 'script-customisation',
    id: 'sc-intranet-banner',
    location: { siteUrl: DEMO_SITES.intranet, webUrl: DEMO_SITES.intranet },
    carrier: 'UserCustomAction',
    scriptLength: 300,
    profile: {
      kind: 'static-presentational',
      signals: [{ ruleId: 'SCR-STATIC', text: 'Only changes page styling; no data access.' }],
      sharePointDataScope: 'none',
      thirdPartyLibraries: [],
      externalHosts: []
    },
    dependencies: [],
    notes: []
  }
];

const htmlPages: IHtmlPageFinding[] = [
  {
    kind: 'html-page',
    id: 'hp-reports-summary',
    location: loc(DEMO_SITES.reports, 'SitePages/summary.html'),
    title: 'Quarterly summary',
    fileName: 'summary.html',
    sizeBytes: 18000,
    allowHtmlFiles: 'enabled',
    dependencies: [
      {
        kind: 'script',
        reference: 'https://res-1.cdn.office.net/chartjs/chart.umd.js',
        host: 'res-1.cdn.office.net',
        originClass: 'microsoft-cdn-supported',
        sandboxIncompatible: false,
        needsAllowList: false,
        library: 'chart.js',
        reason: { ruleId: 'HTML-DEP-MSCDN', text: 'Chart.js from a Microsoft-managed CDN is supported.' }
      }
    ],
    patterns: [],
    risk: 'low',
    riskReasons: [{ ruleId: 'HTML-RISK-LOW', text: 'Uses only supported libraries and same-tenant data.' }],
    contentAnalysed: true,
    notes: []
  },
  {
    kind: 'html-page',
    id: 'hp-reports-links',
    location: loc(DEMO_SITES.reports, 'SitePages/partner-links.html'),
    title: 'Partner links',
    fileName: 'partner-links.html',
    sizeBytes: 6000,
    allowHtmlFiles: 'enabled',
    dependencies: [
      {
        kind: 'link',
        reference: 'https://www.fabrikam.example/partners',
        host: 'www.fabrikam.example',
        originClass: 'allow-list-required',
        sandboxIncompatible: false,
        needsAllowList: true,
        reason: {
          ruleId: 'HTML-DEP-ALLOWLIST',
          text: 'Links to another domain need an HTML Field Security allow-list entry.'
        }
      }
    ],
    patterns: [],
    risk: 'medium',
    riskReasons: [{ ruleId: 'HTML-RISK-ALLOWLIST', text: 'One external domain needs an allow-list entry.' }],
    contentAnalysed: true,
    notes: []
  },
  {
    kind: 'html-page',
    id: 'hp-reports-live',
    location: loc(DEMO_SITES.reports, 'SitePages/live-feed.html'),
    title: 'Live feed <script>alert(1)</script>',
    fileName: 'live-feed.html',
    sizeBytes: 42000,
    allowHtmlFiles: 'enabled',
    dependencies: [
      {
        kind: 'script',
        reference: 'https://cdn.fabrikam.example/widget.js',
        host: 'cdn.fabrikam.example',
        originClass: 'blocked-other',
        sandboxIncompatible: true,
        needsAllowList: false,
        reason: {
          ruleId: 'HTML-DEP-BLOCKED',
          text: 'Scripts from other CDNs are not supported in HTML pages.'
        }
      },
      {
        kind: 'fetch',
        reference: 'https://api.fabrikam.example/feed',
        host: 'api.fabrikam.example',
        originClass: 'blocked-other',
        sandboxIncompatible: true,
        needsAllowList: false,
        reason: { ruleId: 'HTML-DEP-FETCH', text: 'Outbound fetch calls are blocked in HTML pages.' }
      }
    ],
    patterns: [
      {
        kind: 'local-storage',
        count: 2,
        severity: 'high',
        reason: { ruleId: 'HTML-PAT-STORAGE', text: 'The sandbox cannot use localStorage.' }
      }
    ],
    risk: 'high',
    riskReasons: [
      { ruleId: 'HTML-RISK-BLOCKED', text: 'Depends on an unsupported CDN and outbound API calls.' },
      { ruleId: 'HTML-RISK-STORAGE', text: 'Uses localStorage, which the sandbox does not allow.' }
    ],
    contentAnalysed: true,
    notes: []
  }
];

function wi(
  id: string,
  subject: IWorkItem['subject'],
  findingId: string,
  siteUrl: string,
  title: string,
  disposition: IWorkItem['disposition'],
  reason: string,
  complexity: IWorkItem['complexity'],
  hours: number
): IWorkItem {
  return {
    id,
    subject,
    findingIds: [findingId],
    siteUrl,
    title,
    disposition,
    reasons: [{ ruleId: 'DEMO-' + disposition.toUpperCase(), text: reason }],
    complexity,
    estimate: {
      hours,
      amount: hours * 150,
      currency: 'AUD',
      rateCardId: 'default-aud',
      breakdown: [{ label: 'Estimated effort', hours }],
      provisional: true
    }
  };
}

const workItems: IWorkItem[] = [
  wi(
    'wi-1',
    'classic-page',
    'cp-projects-wiki',
    DEMO_SITES.projects,
    'Project index',
    'AutoConvert',
    'Wiki page with text and links only; maps directly to a modern page.',
    'simple',
    0.5
  ),
  wi(
    'wi-2',
    'classic-page',
    'cp-intranet-home',
    DEMO_SITES.intranet,
    'Intranet home',
    'AssistedConvert',
    'Publishing page with a standard layout; layout mapping needs review.',
    'moderate',
    3
  ),
  wi(
    'wi-3',
    'script-customisation',
    'sc-intranet-weather',
    DEMO_SITES.intranet,
    'Weather script on Intranet home',
    'RebuildSPFx',
    'Calls an external service, which HTML pages cannot do; rebuild as an SPFx web part.',
    'complex',
    16
  ),
  {
    ...wi(
      'wi-4',
      'script-customisation',
      'sc-projects-tiles',
      DEMO_SITES.projects,
      'Status tiles on Project dashboard',
      'HtmlPageCandidate',
      'Reads SharePoint list data only, which HTML pages support.',
      'moderate',
      6
    ),
    dataSourceNote: 'Uses SharePoint list data only.'
  },
  wi(
    'wi-5',
    'classic-page',
    'cp-intranet-old',
    DEMO_SITES.intranet,
    'Old calendar (SharePoint Designer)',
    'Retire',
    'Not modified for over five years; confirm with the owner before retiring.',
    'simple',
    0.25
  ),
  wi(
    'wi-6',
    'classic-page',
    'cp-hr-policies',
    DEMO_SITES.hr,
    'Policies <img src=x onerror=alert(1)>',
    'ManualReview',
    'The site was only partly scanned, so this page needs a manual check.',
    'moderate',
    2
  )
];

export function createDemoResult(
  settings: IScanSettings,
  status: IScanRun['status'] = 'completed'
): IAssessmentResult {
  const sites = demoSites();
  const totalHours = workItems.reduce((n, w) => n + (w.estimate ? w.estimate.hours : 0), 0);
  const run: IScanRun = {
    runId: 'demo-run-0001',
    contractsVersion: '1.0.0',
    engineVersion: 'demo',
    startedAt: T0,
    finishedAt: '2026-12-04T09:04:30Z',
    status,
    runAs: { displayName: 'Demo user' },
    settings,
    sites,
    totals: demoTotals(sites),
    limitations: DEMO_LIMITATIONS.slice(),
    resumeCount: 0
  };
  return {
    schema: 'classic-to-html-pages/assessment',
    contractsVersion: '1.0.0',
    generatedAt: '2026-12-04T09:04:31Z',
    run,
    classicPages: classicPages.slice(),
    publishingSites: publishingSites.slice(),
    scriptCustomisations: scriptCustomisations.slice(),
    htmlPages: htmlPages.slice(),
    workItems: workItems.slice(),
    conversionPlans: [],
    costSummary: {
      currency: 'AUD',
      rateCardId: 'default-aud',
      provisional: true,
      totalHours,
      totalAmount: totalHours * 150,
      contingencyAmount: Math.round(totalHours * 150 * 0.1),
      assessmentFee: 1500,
      bySite: [],
      byDisposition: []
    }
  };
}
