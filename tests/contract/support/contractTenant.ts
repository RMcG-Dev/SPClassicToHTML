import type { IMockTenant } from '../../../src/engine/providers/mock/types';
import { HTML_PAGES_FEATURE_ID, PUBLISHING_SITE_FEATURE_ID } from '../../../src/engine/shared';

/** Hosts and URLs of the contract tenant (fictitious contoso tenant). */
export const T = {
  classic: 'https://contoso.sharepoint.com/sites/classic',
  team: 'https://contoso.sharepoint.com/sites/classic/team',
  deep: 'https://contoso.sharepoint.com/sites/classic/team/deep',
  classic2: 'https://contoso.sharepoint.com/sites/classic2',
  publishing: 'https://contoso.sharepoint.com/sites/publishing',
  secret: 'https://contoso.sharepoint.com/sites/secret',
  visitor: 'https://contoso.sharepoint.com/sites/visitor',
  hidden: 'https://contoso.sharepoint.com/sites/hidden',
  sitePagesId: 'aaaaaaaa-0000-4000-8000-000000000001',
  documentsId: 'aaaaaaaa-0000-4000-8000-000000000002',
  teamPagesId: 'aaaaaaaa-0000-4000-8000-000000000003',
  /** Text with 1, 2, 3 and 4 byte UTF-8 characters. */
  unicodeText: 'abé✓😀cd'
};

const megan = { displayName: 'Megan Bowen', login: 'megan@contoso.example' };
const alex = { displayName: 'Alex Wilber', login: 'alex@contoso.example' };

function simpleSite(
  url: string,
  id: string,
  extra?: Partial<IMockTenant['sites'][number]>
): IMockTenant['sites'][number] {
  return Object.assign(
    {
      id,
      url,
      rootWeb: {
        id: id.replace(/^.{4}/, 'beef'),
        url,
        title: url.split('/').pop() || '',
        webTemplate: 'STS#0',
        lists: []
      }
    },
    extra || {}
  );
}

/** Tenant used by the provider contract suite (both providers see exactly this data). */
export function createContractTenant(): IMockTenant {
  return withVisitorPermissions({
    currentUser: { displayName: 'Adele Vance', login: 'adele@contoso.example' },
    sites: [
      {
        id: '10000000-0000-4000-8000-000000000001',
        url: T.classic,
        customScriptSafeDomains: ['fabrikam.example', 'cdn.fabrikam.example'],
        features: [{ id: PUBLISHING_SITE_FEATURE_ID.toUpperCase(), displayName: 'PublishingSite' }],
        isHubSite: false,
        readOnly: false,
        rootWeb: {
          id: '20000000-0000-4000-8000-000000000001',
          url: T.classic,
          title: 'Classic',
          webTemplate: 'STS#0',
          uiVersion: 15,
          masterUrl: '/sites/classic/_catalogs/masterpage/seattle.master',
          customMasterUrl: '/sites/classic/_catalogs/masterpage/custom.master',
          created: '2019-01-01T00:00:00Z',
          lastItemModified: '2026-11-01T00:00:00Z',
          features: [{ id: HTML_PAGES_FEATURE_ID, displayName: 'HtmlPages' }],
          permissions: { manageWeb: true, addAndCustomizePages: true },
          welcomePage: 'SitePages/Home.aspx',
          navigation: [
            '/sites/classic/SitePages/Home.aspx',
            T.classic + '/SitePages/WebParts.aspx',
            '/sites/classic/team'
          ],
          lists: [
            {
              id: T.sitePagesId,
              title: 'Site Pages',
              baseTemplate: 119,
              rootFolderServerRelativeUrl: '/sites/classic/SitePages',
              contentTypeIds: ['0x010108', '0x01010901'],
              fields: ['WikiField', 'HTML_x0020_File_x0020_Type'],
              items: [
                {
                  id: 1,
                  fileLeafRef: 'Home.aspx',
                  title: 'Home',
                  contentTypeId: '0x010108',
                  contentTypeName: 'Wiki Page',
                  author: megan,
                  editor: alex,
                  created: '2019-01-02T00:00:00Z',
                  modified: '2026-10-01T00:00:00Z',
                  fields: { WikiField: '<p>Hello</p>', HTML_x0020_File_x0020_Type: null },
                  text: '<html><body>home</body></html>'
                },
                {
                  id: 2,
                  fileLeafRef: 'Empty.aspx',
                  contentTypeId: '0x010108',
                  contentTypeName: 'Wiki Page',
                  author: megan,
                  editor: megan,
                  fields: { WikiField: null },
                  text: ''
                },
                {
                  id: 3,
                  fileLeafRef: 'report.html',
                  title: 'Report',
                  author: megan,
                  editor: alex,
                  created: '2026-11-01T00:00:00Z',
                  modified: '2026-11-02T00:00:00Z',
                  text: T.unicodeText
                },
                {
                  id: 4,
                  fileLeafRef: "O'Brien notes.aspx",
                  title: "O'Brien notes",
                  contentTypeId: '0x01010901',
                  author: alex,
                  editor: alex,
                  fields: { HTML_x0020_File_x0020_Type: 'SharePoint.WebPartPage.Document' },
                  text: 'quote page'
                },
                {
                  id: 5,
                  fileLeafRef: 'legacy.htm',
                  title: 'Legacy',
                  author: alex,
                  editor: megan,
                  text: '<html>legacy</html>'
                },
                {
                  id: 6,
                  fileLeafRef: 'WebParts.aspx',
                  title: 'Web parts',
                  contentTypeId: '0x01010901',
                  author: alex,
                  editor: alex,
                  fields: { HTML_x0020_File_x0020_Type: 'SharePoint.WebPartPage.Document' },
                  text: '<html>wp</html>',
                  webParts: [
                    {
                      id: 'ABCDEF00-0000-4000-8000-000000000001',
                      title: 'Script Editor',
                      zoneId: 'Main',
                      zoneIndex: 0,
                      isClosed: false,
                      hidden: false,
                      properties: {
                        Title: 'Script Editor',
                        Content: '<script>var a = 1;</script>',
                        ChromeType: 2
                      }
                    },
                    {
                      id: 'abcdef00-0000-4000-8000-000000000002',
                      title: 'Content Editor',
                      zoneId: 'Right',
                      zoneIndex: 1,
                      isClosed: true,
                      hidden: true,
                      properties: {
                        ContentLink: '/sites/classic/SiteAssets/x.txt',
                        Visible: false,
                        Empty: null
                      }
                    }
                  ]
                }
              ]
            },
            {
              id: T.documentsId,
              title: 'Documents',
              baseTemplate: 101,
              baseType: 1,
              rootFolderServerRelativeUrl: '/sites/classic/Shared Documents',
              fields: [],
              items: [
                {
                  id: 1,
                  fileLeafRef: 'Plan.docx',
                  title: 'Plan',
                  sizeBytes: 1000,
                  author: alex,
                  editor: alex
                }
              ]
            },
            {
              id: 'aaaaaaaa-0000-4000-8000-000000000009',
              title: 'Hidden Catalog',
              baseTemplate: 100,
              baseType: 0,
              hidden: true,
              noCrawl: true,
              rootFolderServerRelativeUrl: '/sites/classic/Lists/HiddenCatalog',
              fields: [],
              items: []
            }
          ],
          webs: [
            {
              id: '20000000-0000-4000-8000-000000000002',
              url: T.team,
              title: 'Team',
              webTemplate: 'STS#0',
              lists: [
                {
                  id: T.teamPagesId,
                  title: 'Site Pages',
                  baseTemplate: 119,
                  rootFolderServerRelativeUrl: '/sites/classic/team/SitePages',
                  fields: ['WikiField'],
                  items: [
                    { id: 1, fileLeafRef: 'Team.aspx', title: 'Team home', fields: { WikiField: '<p>t</p>' } }
                  ]
                }
              ],
              webs: [
                {
                  id: '20000000-0000-4000-8000-000000000003',
                  url: T.deep,
                  title: 'Deep',
                  webTemplate: 'BLOG#0',
                  lists: [
                    {
                      id: 'aaaaaaaa-0000-4000-8000-000000000004',
                      title: 'Site Pages',
                      baseTemplate: 119,
                      rootFolderServerRelativeUrl: '/sites/classic/team/deep/SitePages',
                      fields: [],
                      items: [{ id: 7, fileLeafRef: 'Deep.aspx' }]
                    }
                  ]
                }
              ]
            }
          ]
        }
      },
      {
        id: '10000000-0000-4000-8000-000000000002',
        url: T.publishing,
        rootWeb: {
          id: '20000000-0000-4000-8000-000000000010',
          url: T.publishing,
          title: 'Publishing',
          webTemplate: 'CMSPUBLISHING#0',
          permissions: { manageWeb: true, addAndCustomizePages: false },
          lists: [
            {
              id: 'aaaaaaaa-0000-4000-8000-000000000010',
              title: 'Pages',
              baseTemplate: 850,
              rootFolderServerRelativeUrl: '/sites/publishing/Pages',
              fields: ['PublishingPageContent', 'PublishingPageLayout'],
              items: [
                {
                  id: 1,
                  fileLeafRef: 'article.aspx',
                  title: 'Article',
                  fields: {
                    PublishingPageContent: '<p>Article</p>',
                    PublishingPageLayout: '/_catalogs/masterpage/ArticleLeft.aspx, Article left'
                  }
                }
              ]
            }
          ]
        }
      },
      simpleSite(T.secret, '10000000-0000-4000-8000-000000000003', { accessDenied: true }),
      simpleSite(T.visitor, '10000000-0000-4000-8000-000000000004'),
      simpleSite(T.hidden, '10000000-0000-4000-8000-000000000005', { noCrawl: true }),
      simpleSite(T.classic2, '10000000-0000-4000-8000-000000000006')
    ]
  });
}

/** The visitor site's root web: the signed-in user cannot manage it. */
function withVisitorPermissions(tenant: IMockTenant): IMockTenant {
  tenant.sites.forEach((s) => {
    if (s.url === T.visitor) s.rootWeb.permissions = { manageWeb: false, addAndCustomizePages: false };
  });
  return tenant;
}
