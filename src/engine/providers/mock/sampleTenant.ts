import { HTML_PAGES_FEATURE_ID } from '../../shared';
import type { IMockTenant } from './types';

/**
 * A small demo tenant for the workbench: one classic team site on contoso.sharepoint.com
 * with a wiki page, a web part page carrying a Script Editor web part, and an HTML page.
 * The main agent builds a richer demo tenant later from the workstreams' fixtures.
 * All names are fictitious.
 */
export function createSampleTenant(): IMockTenant {
  const site = 'https://contoso.sharepoint.com/sites/classic';
  const pages = '/sites/classic/SitePages';
  const megan = { displayName: 'Megan Bowen', login: 'megan@contoso.example' };
  const alex = { displayName: 'Alex Wilber', login: 'alex@contoso.example' };
  return {
    currentUser: { displayName: 'Adele Vance', login: 'adele@contoso.example' },
    sites: [
      {
        id: '0f4d8b2e-1c3a-4e5f-9a7b-1d2c3e4f5a6b',
        url: site,
        customScriptSafeDomains: ['fabrikam.example'],
        rootWeb: {
          id: '6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d',
          url: site,
          title: 'Classic Team Site',
          webTemplate: 'STS#0',
          uiVersion: 15,
          masterUrl: '/sites/classic/_catalogs/masterpage/seattle.master',
          customMasterUrl: '/sites/classic/_catalogs/masterpage/seattle.master',
          created: '2019-03-14T09:00:00Z',
          lastItemModified: '2026-11-20T10:15:00Z',
          features: [{ id: HTML_PAGES_FEATURE_ID, displayName: 'HtmlPages' }],
          permissions: { manageWeb: true, addAndCustomizePages: true },
          lists: [
            {
              id: '11111111-2222-4333-8444-555555555555',
              title: 'Site Pages',
              baseTemplate: 119,
              rootFolderServerRelativeUrl: pages,
              contentTypeIds: ['0x010108', '0x01010901'],
              fields: ['WikiField', 'HTML_x0020_File_x0020_Type', 'ClientSideApplicationId'],
              items: [
                {
                  id: 1,
                  fileLeafRef: 'Home.aspx',
                  title: 'Home',
                  contentTypeId: '0x010108',
                  contentTypeName: 'Wiki Page',
                  author: megan,
                  editor: alex,
                  created: '2019-03-14T09:05:00Z',
                  modified: '2026-10-01T08:30:00Z',
                  fields: {
                    WikiField: '<div class="ExternalClass"><h1>Welcome</h1><p>Team news and links.</p></div>',
                    HTML_x0020_File_x0020_Type: null,
                    ClientSideApplicationId: null
                  },
                  text: '<%@ Page language="C#" %><html><body><div>Wiki page shell</div></body></html>'
                },
                {
                  id: 2,
                  fileLeafRef: 'Dashboard.aspx',
                  title: 'Dashboard',
                  contentTypeId: '0x01010901',
                  contentTypeName: 'Web Part Page',
                  author: alex,
                  editor: alex,
                  created: '2020-05-02T12:00:00Z',
                  modified: '2026-09-12T14:45:00Z',
                  fields: {
                    WikiField: null,
                    HTML_x0020_File_x0020_Type: 'SharePoint.WebPartPage.Document',
                    ClientSideApplicationId: null
                  },
                  text: '<html><body><div id="zone-main">Dashboard</div></body></html>',
                  webParts: [
                    {
                      id: '9c1b2a3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
                      title: 'Script Editor',
                      zoneId: 'Main',
                      zoneIndex: 0,
                      isClosed: false,
                      hidden: false,
                      properties: {
                        Title: 'Script Editor',
                        Content:
                          '<div id="tasks"></div><script>fetch("/sites/classic/_api/web/lists/getbytitle(\'Tasks\')/items")</script>'
                      }
                    }
                  ]
                },
                {
                  id: 3,
                  fileLeafRef: 'team-report.html',
                  title: 'Team report',
                  author: megan,
                  editor: megan,
                  created: '2026-11-18T09:00:00Z',
                  modified: '2026-11-19T16:20:00Z',
                  fields: {},
                  text:
                    '<!DOCTYPE html><html><head><title>Team report</title>' +
                    '<script src="https://cdn.fabrikam.example/chart.js"></script></head>' +
                    '<body><canvas id="c"></canvas><script>localStorage.setItem("k", "v")</script></body></html>'
                }
              ]
            },
            {
              id: '66666666-7777-4888-9999-aaaaaaaaaaaa',
              title: 'Documents',
              baseTemplate: 101,
              rootFolderServerRelativeUrl: '/sites/classic/Shared Documents',
              fields: [],
              items: [
                {
                  id: 1,
                  fileLeafRef: 'Budget.xlsx',
                  title: 'Budget',
                  author: alex,
                  editor: alex,
                  created: '2024-01-10T10:00:00Z',
                  modified: '2026-06-01T10:00:00Z',
                  sizeBytes: 20480
                }
              ]
            }
          ]
        }
      }
    ]
  };
}
