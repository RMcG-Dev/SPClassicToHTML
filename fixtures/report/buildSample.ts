/**
 * Builds the sample assessment result (contoso.sharepoint.com, fictitious data) used by the report tests.
 * fixtures/report/sample-assessment.json is the committed output of buildSampleAssessment();
 * tests/report/sample.test.ts checks they stay identical.
 * Regenerate: WRITE_SAMPLE=1 npx jest tests/report/sample.test.ts
 */
import type {
  IAssessmentResult,
  IClassicPageFinding,
  IExternalDependency,
  IHtmlPageFinding,
  IPublishingSiteFinding,
  IReason,
  IScanRun,
  IScriptCustomisationFinding,
  IWorkItem
} from '../../src/contracts';
import { CONTRACTS_VERSION, makeFindingId } from '../../src/contracts';
import { buildConversionPlan } from '../../src/engine/convert';
import { DEFAULT_RATE_CARD, priceWorkItems } from '../../src/engine/costing';

export const SAMPLE_GENERATED_AT = '2026-12-04T10:30:00Z';

const HOST = 'https://contoso.sharepoint.com';
const INTRANET = HOST + '/sites/intranet';
const NEWS = HOST + '/sites/news';
const FINANCE = HOST + '/sites/finance';

const r = (ruleId: string, text: string): IReason => ({ ruleId, text });

function loc(
  siteUrl: string,
  serverRelativeUrl: string,
  listTitle: string,
  itemId: number
): IClassicPageFinding['location'] {
  return {
    siteUrl,
    webUrl: siteUrl,
    pageUrl: HOST + serverRelativeUrl,
    serverRelativeUrl,
    listTitle,
    itemId
  };
}

function page(
  siteUrl: string,
  sru: string,
  listTitle: string,
  itemId: number,
  rest: Partial<IClassicPageFinding> & Pick<IClassicPageFinding, 'pageType'>
): IClassicPageFinding {
  return {
    kind: 'classic-page',
    id: makeFindingId('classic-page', HOST + sru),
    location: loc(siteUrl, sru, listTitle, itemId),
    webParts: [],
    scriptFindingIds: [],
    notes: [],
    author: { displayName: 'Megan Bowen', login: 'meganb@contoso.example' },
    editor: { displayName: 'Alex Wilber', login: 'alexw@contoso.example' },
    created: '2019-03-14T02:11:00Z',
    modified: '2024-08-02T05:40:00Z',
    ...rest
  };
}

function script(
  p: IClassicPageFinding | undefined,
  siteUrl: string,
  key: string,
  rest: Partial<IScriptCustomisationFinding> &
    Pick<IScriptCustomisationFinding, 'carrier' | 'scriptLength' | 'profile'>
): IScriptCustomisationFinding {
  return {
    kind: 'script-customisation',
    id: makeFindingId('script-customisation', p ? p.location.pageUrl : siteUrl, key),
    location: p ? { ...p.location } : { siteUrl, webUrl: siteUrl },
    pageFindingId: p ? p.id : undefined,
    dependencies: [],
    notes: [],
    ...rest
  };
}

function dep(
  kind: IExternalDependency['kind'],
  reference: string,
  extra: Partial<IExternalDependency>,
  reason: IReason
): IExternalDependency {
  let host: string | undefined;
  try {
    host = new URL(reference).hostname;
  } catch {
    host = undefined;
  }
  return {
    kind,
    reference,
    resolvedUrl: host ? reference : undefined,
    host,
    originClass: 'same-tenant',
    sandboxIncompatible: false,
    needsAllowList: false,
    reason,
    ...extra
  };
}

export function buildSampleAssessment(): IAssessmentResult {
  // Classic pages, intranet (classic team site).
  const home = page(INTRANET, '/sites/intranet/SitePages/Home.aspx', 'Site Pages', 1, {
    pageType: 'WikiPage',
    title: 'Home',
    layoutHint: 'TwoColumnsHeader',
    textLength: 1840,
    imageCount: 2,
    linkCount: 14,
    webParts: [
      {
        id: 'a1b2c3d4-0001-4000-8000-000000000001',
        title: 'Banner',
        typeName: 'Microsoft.SharePoint.WebPartPages.ImageWebPart',
        zoneId: 'wiki',
        zoneIndex: 0
      },
      {
        id: 'a1b2c3d4-0001-4000-8000-000000000002',
        title: 'Announcements',
        typeName: 'Microsoft.SharePoint.WebPartPages.XsltListViewWebPart',
        zoneId: 'wiki',
        zoneIndex: 1
      },
      {
        id: 'a1b2c3d4-0001-4000-8000-000000000003',
        title: 'Countdown banner',
        typeName: 'Microsoft.SharePoint.WebPartPages.ScriptEditorWebPart',
        zoneId: 'wiki',
        zoneIndex: 2
      }
    ]
  });
  const policies = page(INTRANET, '/sites/intranet/SitePages/Policies.aspx', 'Site Pages', 2, {
    pageType: 'WikiPage',
    title: 'Policies',
    layoutHint: 'OneColumnSideBar',
    textLength: 5210,
    linkCount: 22
  });
  const dashboard = page(INTRANET, '/sites/intranet/SitePages/Dashboard.aspx', 'Site Pages', 3, {
    pageType: 'WebPartPage',
    title: 'Team dashboard',
    layoutHint: 'spstd2',
    webParts: [
      {
        id: 'b1b2c3d4-0001-4000-8000-000000000001',
        title: 'Welcome note',
        typeName: 'Microsoft.SharePoint.WebPartPages.ContentEditorWebPart',
        zoneId: 'Header',
        zoneIndex: 0
      },
      {
        id: 'b1b2c3d4-0001-4000-8000-000000000002',
        title: 'Tasks',
        typeName: 'Microsoft.SharePoint.WebPartPages.XsltListViewWebPart',
        zoneId: 'LeftColumn',
        zoneIndex: 0
      },
      {
        id: 'b1b2c3d4-0001-4000-8000-000000000003',
        title: 'Exchange rates',
        typeName: 'Microsoft.SharePoint.WebPartPages.ScriptEditorWebPart',
        zoneId: 'RightColumn',
        zoneIndex: 0
      },
      {
        id: 'b1b2c3d4-0001-4000-8000-000000000004',
        title: 'Status board',
        typeName: 'Microsoft.SharePoint.WebPartPages.PageViewerWebPart',
        zoneId: 'Footer',
        zoneIndex: 0
      }
    ]
  });
  const teamLinks = page(INTRANET, '/sites/intranet/SitePages/Team-Links.aspx', 'Site Pages', 4, {
    pageType: 'WebPartPage',
    title: 'Team links',
    webParts: [
      {
        id: 'c1b2c3d4-0001-4000-8000-000000000001',
        title: 'Useful links',
        typeName: 'Microsoft.SharePoint.Publishing.WebControls.SummaryLinkWebPart',
        zoneId: 'LeftColumn',
        zoneIndex: 0
      },
      {
        id: 'c1b2c3d4-0001-4000-8000-000000000002',
        title: 'Recent documents',
        typeName: 'Microsoft.SharePoint.Publishing.WebControls.ContentByQueryWebPart',
        zoneId: 'MiddleColumn',
        zoneIndex: 0
      },
      {
        id: 'c1b2c3d4-0001-4000-8000-000000000003',
        title: 'Weather',
        typeName: 'Contoso.Intranet.WebParts.WeatherWebPart, Contoso.Intranet',
        zoneId: 'RightColumn',
        zoneIndex: 0
      }
    ]
  });
  const blogPost = page(INTRANET, '/sites/intranet/blog/Lists/Posts/Post.aspx?ID=7', 'Posts', 7, {
    pageType: 'BlogPage',
    title: 'Office move 2019',
    textLength: 940,
    modified: '2019-11-20T00:00:00Z'
  });
  const legacyForm = page(INTRANET, '/sites/intranet/SitePages/Legacy-Form.aspx', 'Site Pages', 5, {
    pageType: 'AspxPage',
    title: 'Leave request (legacy)',
    sizeBytes: 48211
  });

  // Classic pages, news (publishing site).
  const welcome = page(NEWS, '/sites/news/Pages/Welcome.aspx', 'Pages', 1, {
    pageType: 'PublishingPage',
    title: 'News home',
    pageLayout: { url: HOST + '/sites/news/_catalogs/masterpage/WelcomeLinks.aspx', name: 'WelcomeLinks' },
    textLength: 620,
    webParts: [
      {
        id: 'd1b2c3d4-0001-4000-8000-000000000001',
        title: 'Quick links',
        typeName: 'SummaryLinkWebPart',
        zoneId: 'TopLeftZone',
        zoneIndex: 0
      },
      {
        id: 'd1b2c3d4-0001-4000-8000-000000000002',
        title: 'Latest news',
        typeName: 'ContentByQueryWebPart',
        zoneId: 'RightColumnZone',
        zoneIndex: 0
      }
    ]
  });
  const article = page(NEWS, '/sites/news/Pages/Quarterly-Results.aspx', 'Pages', 2, {
    pageType: 'PublishingPage',
    title: 'Quarterly results',
    pageLayout: { url: HOST + '/sites/news/_catalogs/masterpage/ArticleLeft.aspx', name: 'ArticleLeft' },
    textLength: 3120,
    imageCount: 1,
    webParts: [
      {
        id: 'e1b2c3d4-0001-4000-8000-000000000001',
        title: 'Results table',
        typeName: 'Microsoft.SharePoint.WebPartPages.ContentEditorWebPart',
        zoneId: 'CenterColumn',
        zoneIndex: 0
      }
    ]
  });

  // Scripts, one for each profile.
  const sHome = script(home, INTRANET, 'countdown', {
    carrier: 'ScriptEditorWebPart',
    webPartId: home.webParts[2].id,
    webPartTitle: 'Countdown banner',
    scriptLength: 820,
    scriptHash: '5be0c1a2',
    profile: {
      kind: 'static-presentational',
      signals: [
        r('CLS-SCRIPT-STATIC', 'The script only changes how content on the page looks; it reads no data.')
      ],
      sharePointDataScope: 'none',
      thirdPartyLibraries: [],
      externalHosts: []
    }
  });
  const sDash = script(dashboard, INTRANET, 'rates', {
    carrier: 'ScriptEditorWebPart',
    webPartId: dashboard.webParts[2].id,
    webPartTitle: 'Exchange rates',
    scriptLength: 6400,
    scriptHash: '91c3aa07',
    profile: {
      kind: 'external-service',
      signals: [
        r('CLS-SCRIPT-EXTERNAL', 'The script calls an external web service, which HTML pages block.')
      ],
      sharePointDataScope: 'none',
      thirdPartyLibraries: [],
      externalHosts: ['api.fabrikam.example']
    },
    dependencies: [
      dep(
        'fetch',
        'https://api.fabrikam.example/rates',
        { originClass: 'blocked-other', sandboxIncompatible: true },
        r('HTML-DEP-FETCH', 'Outbound calls to other services are blocked in HTML pages.')
      )
    ]
  });
  const sArticle = script(article, NEWS, 'results', {
    carrier: 'ContentEditorContentLink',
    webPartId: article.webParts[0].id,
    webPartTitle: 'Results table',
    linkedUrl: NEWS + '/SiteAssets/results.txt',
    scriptLength: 1500,
    scriptHash: '0d4e7731',
    profile: {
      kind: 'sharepoint-data',
      signals: [r('CLS-SCRIPT-LISTS', 'The script reads a SharePoint list only, which HTML pages support.')],
      sharePointDataScope: 'lists-only',
      usesListsOrExcelOnly: true,
      thirdPartyLibraries: [],
      externalHosts: []
    }
  });
  const sLegacy = script(legacyForm, INTRANET, 'inline', {
    carrier: 'PageInlineScript',
    scriptLength: 14800,
    scriptHash: '7f2210be',
    profile: {
      kind: 'sharepoint-data',
      signals: [
        r('CLS-SCRIPT-REST', 'The script writes to SharePoint through the REST API, beyond reading lists.')
      ],
      sharePointDataScope: 'broader-rest',
      usesListsOrExcelOnly: false,
      thirdPartyLibraries: [],
      externalHosts: []
    }
  });
  const sJsLink = script(undefined, INTRANET, 'jslink', {
    carrier: 'JSLink',
    linkedUrl: INTRANET + '/SiteAssets/js/tasks-colours.js',
    scriptLength: 3100,
    scriptHash: 'c09d2e44',
    profile: {
      kind: 'third-party-library',
      signals: [r('CLS-SCRIPT-LIB', 'The script loads jQuery 1.12 from a public CDN.')],
      sharePointDataScope: 'none',
      thirdPartyLibraries: ['jquery@1.12'],
      externalHosts: ['code.jquery.com']
    },
    dependencies: [
      dep(
        'script',
        'https://code.jquery.com/jquery-1.12.4.min.js',
        { originClass: 'blocked-other', sandboxIncompatible: true, library: 'jquery' },
        r('HTML-DEP-CDN', 'Only five Microsoft-hosted libraries are supported in HTML pages.')
      )
    ]
  });
  const sAction = script(undefined, NEWS, 'customaction', {
    carrier: 'UserCustomAction',
    linkedUrl: NEWS + '/Style Library/analytics.js',
    scriptLength: 0,
    profile: {
      kind: 'unknown',
      signals: [
        r('CLS-SCRIPT-UNREAD', 'The linked script file could not be read, so its behaviour is unknown.')
      ],
      thirdPartyLibraries: [],
      externalHosts: []
    }
  });
  home.scriptFindingIds = [sHome.id];
  dashboard.scriptFindingIds = [sDash.id];
  article.scriptFindingIds = [sArticle.id];
  legacyForm.scriptFindingIds = [sLegacy.id];

  const classicPages = [home, policies, dashboard, teamLinks, blogPost, legacyForm, welcome, article];
  const scriptCustomisations = [sHome, sDash, sArticle, sLegacy, sJsLink, sAction];

  const publishing: IPublishingSiteFinding = {
    kind: 'publishing-site',
    id: makeFindingId('publishing-site', NEWS),
    location: { siteUrl: NEWS, webUrl: NEWS },
    webTemplate: 'CMSPUBLISHING#0',
    templateInRetirementList: true,
    publishingSiteFeatureActive: true,
    publishingWebFeatureActive: true,
    publishingPageCount: 2,
    pageLayoutsInUse: ['WelcomeLinks', 'ArticleLeft'],
    customMasterPage: '/sites/news/_catalogs/masterpage/contoso-news.master',
    notes: [
      r(
        'PUB-TEMPLATE',
        'The site uses a publishing template that can no longer be created from 1 March 2027.'
      )
    ]
  };

  const htmlLoc = (siteUrl: string, file: string, itemId: number): IHtmlPageFinding['location'] => ({
    siteUrl,
    webUrl: siteUrl,
    pageUrl: siteUrl + '/SitePages/' + file,
    serverRelativeUrl: siteUrl.replace(HOST, '') + '/SitePages/' + file,
    listTitle: 'Site Pages',
    itemId
  });
  const htmlBase = (
    siteUrl: string,
    file: string,
    itemId: number
  ): Pick<
    IHtmlPageFinding,
    | 'kind'
    | 'id'
    | 'location'
    | 'fileName'
    | 'author'
    | 'editor'
    | 'created'
    | 'modified'
    | 'allowHtmlFiles'
    | 'contentAnalysed'
    | 'notes'
  > => ({
    kind: 'html-page',
    id: makeFindingId('html-page', siteUrl + '/SitePages/' + file),
    location: htmlLoc(siteUrl, file, itemId),
    fileName: file,
    author: { displayName: 'Diego Siciliani', login: 'diegos@contoso.example' },
    editor: { displayName: 'Diego Siciliani', login: 'diegos@contoso.example' },
    created: '2026-11-25T01:00:00Z',
    modified: '2026-11-28T03:15:00Z',
    allowHtmlFiles: 'enabled',
    contentAnalysed: true,
    notes: []
  });
  const htmlLow: IHtmlPageFinding = {
    ...htmlBase(INTRANET, 'sales-chart.html', 40),
    title: 'Sales chart',
    sizeBytes: 18400,
    overSizeCap: false,
    dependencies: [
      dep(
        'script',
        'https://res.cdn.office.net/chartjs/4.4.0/chart.umd.js',
        { originClass: 'microsoft-cdn-supported', library: 'chart.js@4' },
        r('HTML-DEP-MSCDN', 'Chart.js from the Microsoft-managed CDN is supported.')
      ),
      dep(
        'fetch',
        INTRANET + "/_api/web/lists/getbytitle('Sales')/items",
        {},
        r('HTML-DEP-LIST', 'Reads a SharePoint list in this tenant, which HTML pages support.')
      )
    ],
    patterns: [],
    risk: 'low',
    riskReasons: [r('HTML-RISK-LOW', 'Uses only supported libraries and SharePoint list data.')]
  };
  const htmlMedium: IHtmlPageFinding = {
    ...htmlBase(NEWS, 'kpi-board.html', 41),
    title: 'KPI board',
    sizeBytes: 220000,
    overSizeCap: false,
    dependencies: [
      dep(
        'link',
        'https://www.fabrikam.example/reports',
        { originClass: 'allow-list-required', needsAllowList: true },
        r('HTML-DEP-ALLOWLIST', 'Links to another domain need an HTML Field Security allow-list entry.')
      ),
      dep('image', NEWS + '/SiteAssets/logo.png', {}, r('HTML-DEP-SAME', 'Image in this tenant.'))
    ],
    patterns: [
      {
        kind: 'large-inline-data',
        count: 1,
        severity: 'low',
        reason: r('HTML-PAT-DATA', 'Contains a large inline data block.')
      }
    ],
    risk: 'medium',
    riskReasons: [r('HTML-RISK-ALLOWLIST', 'One link needs an allow-list entry before it works.')]
  };
  const htmlHigh: IHtmlPageFinding = {
    ...htmlBase(INTRANET, 'legacy-widget.html', 42),
    sizeBytes: 64000,
    overSizeCap: false,
    allowHtmlFiles: 'unknown',
    dependencies: [
      dep(
        'script',
        'https://cdnjs.cloudflare.com/ajax/libs/jquery/3.7.1/jquery.min.js',
        { originClass: 'blocked-other', sandboxIncompatible: true, library: 'jquery' },
        r('HTML-DEP-CDN', 'Libraries from other CDNs are not supported in HTML pages.')
      ),
      dep(
        'fetch',
        'https://api.fabrikam.example/v1/stock',
        { originClass: 'blocked-other', sandboxIncompatible: true },
        r('HTML-DEP-FETCH', 'Outbound calls to other services are blocked in HTML pages.')
      )
    ],
    patterns: [
      {
        kind: 'local-storage',
        count: 3,
        severity: 'high',
        reason: r('HTML-PAT-STORAGE', 'The page uses browser local storage, which the sandbox blocks.')
      },
      {
        kind: 'inline-event-handler',
        count: 4,
        severity: 'low',
        reason: r('HTML-PAT-HANDLER', 'Inline event handler attributes found.')
      }
    ],
    risk: 'high',
    riskReasons: [
      r(
        'HTML-RISK-BLOCKED',
        'Loads a library from an unsupported CDN and calls an external service; both are blocked.'
      ),
      r('HTML-RISK-STORAGE', 'Relies on local storage, which is not available in the sandbox.')
    ]
  };
  const htmlPages = [htmlLow, htmlMedium, htmlHigh];

  const wi = (
    subject: IWorkItem['subject'],
    f: { id: string; location: { siteUrl: string; pageUrl?: string } },
    title: string,
    disposition: IWorkItem['disposition'],
    complexity: IWorkItem['complexity'],
    reasons: IReason[],
    dataSourceNote?: string
  ): IWorkItem => ({
    id: makeFindingId('work-item', f.id),
    subject,
    findingIds: [f.id],
    siteUrl: f.location.siteUrl,
    pageUrl: f.location.pageUrl,
    title,
    disposition,
    reasons,
    complexity,
    dataSourceNote
  });

  const workItems: IWorkItem[] = [
    wi('classic-page', home, 'Home', 'HtmlPageCandidate', 'moderate', [
      r('CLS-DISP-HTML', 'The only script is presentational, so it can move to an HTML page.')
    ]),
    wi('classic-page', policies, 'Policies', 'AutoConvert', 'simple', [
      r('CLS-DISP-AUTO', 'Wiki text only; converts automatically.')
    ]),
    wi('classic-page', dashboard, 'Team dashboard', 'RebuildSPFx', 'complex', [
      r(
        'CLS-DISP-SPFX',
        'A script calls an external service, which HTML pages block; it needs an SPFx web part.'
      )
    ]),
    wi('classic-page', teamLinks, 'Team links', 'ManualReview', 'moderate', [
      r('CLS-DISP-REVIEW', 'A custom web part has no modern equivalent.')
    ]),
    wi('classic-page', blogPost, 'Office move 2019', 'Retire', 'simple', [
      r('CLS-DISP-RETIRE', 'Not edited for over five years; can stay as a read-only page.')
    ]),
    wi('classic-page', legacyForm, 'Leave request (legacy)', 'RebuildSPFx', 'complex', [
      r('CLS-DISP-SPFX', 'The page writes to SharePoint through REST; it needs an SPFx solution.')
    ]),
    wi('classic-page', welcome, 'News home', 'AssistedConvert', 'moderate', [
      r('CLS-DISP-ASSISTED', 'Summary Links and Content Query need manual adjustment after conversion.')
    ]),
    wi(
      'classic-page',
      article,
      'Quarterly results',
      'HtmlPageCandidate',
      'moderate',
      [r('CLS-DISP-HTML', 'The script reads one SharePoint list only.')],
      'Reads the Results list in this site (lists only).'
    ),
    wi('script-customisation', sJsLink, 'JS Link on Tasks view', 'RebuildSPFx', 'moderate', [
      r('CLS-DISP-SPFX', 'View formatting through JS Link and jQuery needs to be rebuilt.')
    ]),
    wi('script-customisation', sAction, 'Custom action script (news)', 'ManualReview', 'simple', [
      r('CLS-DISP-REVIEW', 'The script could not be read, so it needs a manual review.')
    ]),
    wi('publishing-site', publishing, 'Contoso News publishing site', 'AssistedConvert', 'complex', [
      r('PUB-DISP', 'Publishing layouts and a custom master page need mapping to modern pages.')
    ]),
    wi(
      'html-page',
      htmlLow,
      'sales-chart.html',
      'HtmlPageCandidate',
      'simple',
      [r('HTML-DISP-KEEP', 'Already compatible with HTML pages; light review.')],
      'Reads the Sales list (lists only).'
    ),
    wi('html-page', htmlMedium, 'kpi-board.html', 'ManualReview', 'simple', [
      r('HTML-DISP-ALLOW', 'Needs an allow-list entry for one external link.')
    ]),
    wi('html-page', htmlHigh, 'legacy-widget.html', 'ManualReview', 'moderate', [
      r('HTML-DISP-BLOCKED', 'Uses blocked libraries and services; needs rework.')
    ])
  ];

  const run: IScanRun = {
    runId: 'run-20261204-0001',
    contractsVersion: CONTRACTS_VERSION,
    engineVersion: '0.0.1',
    startedAt: '2026-12-04T10:00:00Z',
    finishedAt: '2026-12-04T10:28:41Z',
    status: 'completed',
    runAs: { displayName: 'Patti Fernandez', login: 'pattif@contoso.example' },
    settings: {
      scope: { mode: 'sites', siteUrls: [INTRANET, NEWS, FINANCE], includeSubwebs: true },
      concurrency: 4,
      maxRetries: 5,
      baseBackoffMs: 500,
      maxContentBytes: 2097152,
      modules: { classic: true, html: true },
      rateCardId: DEFAULT_RATE_CARD.id
    },
    sites: [
      {
        siteUrl: INTRANET,
        status: 'scanned',
        discoveredBy: 'configured',
        startedAt: '2026-12-04T10:00:02Z',
        finishedAt: '2026-12-04T10:14:10Z',
        webs: [
          {
            webUrl: INTRANET,
            webTemplate: 'STS#0',
            htmlPagesSettings: { htmlPagesFeature: 'active', allowHtmlFiles: 'enabled' },
            status: 'scanned',
            listsInspected: 4,
            pagesInspected: 9,
            reasons: []
          }
        ],
        pagesInspected: 9,
        findingsCount: 13,
        throttledRequests: 2,
        customScript: {
          state: 'allowed',
          source: 'effective-permissions',
          detail: 'Inferred from the scanning account\u2019s permissions.'
        },
        title: 'Contoso Intranet',
        webTemplate: 'STS#0',
        reasons: [r('COV-SCANNED', 'All lists and libraries in scope were read.')]
      },
      {
        siteUrl: NEWS,
        status: 'partial',
        discoveredBy: 'configured',
        startedAt: '2026-12-04T10:14:11Z',
        finishedAt: '2026-12-04T10:28:40Z',
        webs: [
          {
            webUrl: NEWS,
            webTemplate: 'CMSPUBLISHING#0',
            htmlPagesSettings: { htmlPagesFeature: 'active', allowHtmlFiles: 'enabled' },
            status: 'scanned',
            listsInspected: 3,
            pagesInspected: 4,
            reasons: []
          },
          {
            webUrl: NEWS + '/archive',
            webTemplate: 'CMSPUBLISHING#0',
            status: 'access-denied',
            listsInspected: 0,
            pagesInspected: 0,
            reasons: [r('COV-WEB-DENIED', 'The scanning account cannot read the archive subsite.')]
          }
        ],
        pagesInspected: 4,
        findingsCount: 6,
        throttledRequests: 0,
        customScript: {
          state: 'unknown',
          source: 'none',
          detail: 'The scanning account is not a site owner, so the custom script setting could not be read.'
        },
        title: 'Contoso News',
        webTemplate: 'CMSPUBLISHING#0',
        reasons: [
          r('COV-PARTIAL', 'One subsite could not be read (access denied); its pages are not included.')
        ]
      },
      {
        siteUrl: FINANCE,
        status: 'access-denied',
        discoveredBy: 'configured',
        startedAt: '2026-12-04T10:00:02Z',
        finishedAt: '2026-12-04T10:00:03Z',
        webs: [],
        pagesInspected: 0,
        findingsCount: 0,
        throttledRequests: 0,
        reasons: [
          r('COV-DENIED', 'The scanning account has no access to this site (HTTP 403). Nothing was read.')
        ]
      }
    ],
    totals: {
      sitesInScope: 3,
      sitesScanned: 1,
      sitesPartial: 1,
      sitesSkipped: 0,
      sitesAccessDenied: 1,
      sitesError: 0,
      pagesInspected: 13
    },
    limitations: [
      {
        id: 'LIM-DELEGATED',
        text: 'The scan runs as the signed-in user; sites and content that user cannot read are recorded as access denied, not scanned.'
      },
      {
        id: 'LIM-SCRIPT-CONTENT',
        text: 'Script Editor content may be only partly exposed through REST; script analysis is best effort.'
      }
    ],
    resumeCount: 0
  };

  const priced = priceWorkItems(workItems, DEFAULT_RATE_CARD, {
    sitesInScope: run.totals.sitesInScope,
    findings: { classicPages, scriptCustomisations, htmlPages }
  });
  const itemByFinding: Record<string, IWorkItem> = {};
  priced.items.forEach((w) => w.findingIds.forEach((id) => (itemByFinding[id] = w)));
  const conversionPlans = classicPages.map((p) =>
    buildConversionPlan(p, scriptCustomisations, itemByFinding[p.id])
  );

  return {
    schema: 'classic-to-html-pages/assessment',
    contractsVersion: CONTRACTS_VERSION,
    generatedAt: SAMPLE_GENERATED_AT,
    run,
    classicPages,
    publishingSites: [publishing],
    scriptCustomisations,
    htmlPages,
    workItems: priced.items,
    conversionPlans,
    rateCard: DEFAULT_RATE_CARD,
    costSummary: priced.summary
  };
}
