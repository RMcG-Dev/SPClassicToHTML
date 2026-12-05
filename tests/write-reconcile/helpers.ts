/**
 * Test helpers for WS-I: a MockWriteProvider on contoso.sharepoint.com, a well-formed wave item
 * whose content follows the WS-H markers, and a conversion run built from fixtures.
 */
import * as fs from 'fs';
import * as path from 'path';
import type {
  IClassicPageFinding,
  IConversionRun,
  IConversionWave,
  IModernPageContent,
  IModernPageSnapshot,
  IPageConversionResult,
  IWaveItem
} from '../../src/contracts';
import { MockWriteProvider } from '../../src/engine/write/provider';
import { IMAGE_WEB_PART_ID, reconcilePage } from '../../src/engine/write/reconcile';

export const SITE = 'https://contoso.sharepoint.com/sites/intranet';
export const TENANT_HOSTS = ['contoso.sharepoint.com', 'contoso-my.sharepoint.com'];
export const LIST_WEB_PART_ID = 'f92bf067-bc19-489e-a556-7fe95f508720';
export const SOURCE_URL = SITE + '/SitePages/Team News.aspx';

export function loadPages(): IClassicPageFinding[] {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '../../fixtures/reconcile/classic-pages.json'), 'utf8'));
}

export function makeProvider(existingFiles?: Record<string, string>): MockWriteProvider {
  let t = 0;
  return new MockWriteProvider({
    grant: { enabled: true, siteCollectionUrl: SITE, typedConfirmation: SITE, grantedAt: '2026-12-01T00:00:00Z' },
    allowList: [SITE],
    tenantHosts: TENANT_HOSTS,
    now: () => '2026-12-01T10:00:' + String(t++ % 60).padStart(2, '0') + 'Z',
    existingFiles: existingFiles || {
      '/sites/intranet/SitePages/Team News.aspx': 'original',
      '/sites/intranet/SitePages/Home.aspx': 'original',
      '/sites/intranet/Shared Documents/Policy.pdf': 'pdf',
      '/sites/intranet/SiteAssets/banner.png': 'png'
    }
  });
}

/** About 120 characters of body text, matching the fixture's textLength for Team News. */
export const BODY_TEXT =
  'Welcome to the team news page. Here we share updates about projects, events and people across the organisation each week.';

export function goodContent(overrides?: Partial<IModernPageContent>): IModernPageContent {
  return {
    title: 'Team News',
    sections: [
      {
        layout: 'OneColumn',
        columns: [
          {
            factor: 12,
            controls: [
              {
                type: 'text',
                html:
                  '<p>This page was converted from <a href="' + SOURCE_URL.replace(/ /g, '%20') + '">' + SOURCE_URL +
                  '</a> by run run-1 on 2026-12-01.</p>'
              }
            ]
          }
        ]
      },
      {
        layout: 'TwoColumn',
        columns: [
          {
            factor: 6,
            controls: [
              {
                type: 'text',
                html:
                  '<h2>Updates</h2><p>' + BODY_TEXT + '</p><p><a href="/sites/intranet/Shared%20Documents/Policy.pdf">Policy</a> ' +
                  '<a href="https://contoso.sharepoint.com/sites/intranet/SitePages/Home.aspx#top">Home</a> ' +
                  '<a href="https://www.example.org/x">External</a> <a href="mailto:a@b.c">Mail</a></p>'
              }
            ]
          },
          {
            factor: 6,
            controls: [
              {
                type: 'webpart',
                webPartId: IMAGE_WEB_PART_ID,
                name: 'Image',
                properties: { imageSource: '/sites/intranet/SiteAssets/banner.png' }
              },
              {
                type: 'webpart',
                webPartId: LIST_WEB_PART_ID,
                name: 'List',
                properties: { isDocumentLibrary: true }
              }
            ]
          }
        ]
      },
      {
        layout: 'OneColumn',
        columns: [
          {
            factor: 12,
            controls: [
              {
                type: 'text',
                html: '<h2>Conversion notes</h2><ul><li>Content Editor web part "Weather" needs a person: no automatic mapping.</li></ul>'
              }
            ]
          }
        ]
      }
    ],
    ...(overrides || {})
  };
}

export function makeItem(content?: IModernPageContent, pageOverrides?: Partial<IClassicPageFinding>): IWaveItem {
  const page = { ...loadPages()[1], ...(pageOverrides || {}) };
  return {
    page,
    plan: {
      id: 'plan-news',
      pageFindingId: page.id,
      sourcePageUrl: SOURCE_URL,
      proposedTargetName: 'Team News-modern.aspx',
      disposition: 'AutoConvert',
      sections: [],
      unmapped: [],
      fidelityNotes: [],
      metadataNotes: [],
      dryRun: true
    },
    content: content || goodContent(),
    targetWebUrl: SITE,
    targetFolderServerRelativeUrl: '/sites/intranet/SitePages',
    targetFileName: 'Team News-modern.aspx',
    conversionNotes: [],
    unmapped: [{ source: 'Weather', reason: { ruleId: 'MAP-NONE', text: 'No automatic mapping.' } }]
  };
}

/** Creates the page with the mock provider (optionally with different written content) and reads it back. */
export async function createAndRead(
  provider: MockWriteProvider,
  item: IWaveItem,
  written?: IModernPageContent
): Promise<IModernPageSnapshot> {
  const created = await provider.createModernPage({
    runId: 'run-1',
    waveId: 'wave-1',
    webUrl: item.targetWebUrl,
    fileName: item.targetFileName,
    content: written || item.content,
    publish: false,
    sourceUrl: item.plan.sourcePageUrl
  });
  return provider.getModernPage(item.targetWebUrl, created.serverRelativeUrl);
}

export async function reconcileGood(): Promise<{ item: IWaveItem; result: IPageConversionResult }> {
  const provider = makeProvider();
  const item = makeItem();
  const snapshot = await createAndRead(provider, item);
  const reconciliation = await reconcilePage({ item, snapshot, provider, tenantHosts: TENANT_HOSTS });
  const created = provider.getOperationLog()[0].created;
  return {
    item,
    result: {
      pageFindingId: item.page.id,
      sourceUrl: SOURCE_URL,
      targetUrl: created && created.url,
      status: 'created',
      created,
      conversionNotes: [{ ruleId: 'MAP-NONE', text: 'Weather needs a person.' }],
      unmapped: item.unmapped,
      reconciliation
    }
  };
}

/** A run with one wave: news created (reconciled), blog post already converted, policies refused, home failed, about not started. */
export async function makeRun(): Promise<IConversionRun> {
  const { result } = await reconcileGood();
  const results: IPageConversionResult[] = [
    result,
    {
      pageFindingId: 'cp-blog-3',
      sourceUrl: SITE + '/blog/Lists/Posts/Post.aspx?ID=3',
      targetUrl: SITE + '/blog/SitePages/Welcome-post-modern.aspx',
      status: 'skipped-already-converted',
      conversionNotes: [],
      unmapped: []
    },
    {
      pageFindingId: 'cp-policies',
      sourceUrl: SITE + '/SitePages/Policies.aspx',
      targetUrl: SITE + '/SitePages/Policies-modern.aspx',
      status: 'refused',
      refusal: 'target-exists',
      conversionNotes: [],
      unmapped: []
    },
    {
      pageFindingId: 'cp-home',
      sourceUrl: SITE + '/SitePages/Home.aspx',
      status: 'failed',
      conversionNotes: [{ ruleId: 'WRITE-FAILED', text: 'Simulated server error (500).' }],
      unmapped: []
    },
    { pageFindingId: 'cp-no-links', sourceUrl: SITE + '/SitePages/About.aspx', status: 'not-started', conversionNotes: [], unmapped: [] }
  ];
  const wave: IConversionWave = {
    waveId: 'wave-1',
    runId: 'run-1',
    index: 1,
    siteUrl: SITE,
    dispositions: ['AutoConvert'],
    pageFindingIds: results.map((r) => r.pageFindingId),
    maxPages: 10,
    status: 'completed',
    operations: [],
    results,
    startedAt: '2026-12-01T10:00:00Z',
    finishedAt: '2026-12-01T10:05:00Z'
  };
  return {
    schema: 'classic-to-html-pages/conversion-run',
    contractsVersion: '2.0.0',
    runId: 'run-1',
    createdAt: '2026-12-01T09:00:00Z',
    assessmentRunId: 'assess-1',
    settings: {
      enabled: true,
      targetAllowList: [SITE],
      waveSize: 10,
      publishPages: false,
      targetNameSuffix: '-modern',
      storeManifestInSite: false
    },
    waves: [wave],
    status: 'completed',
    label: 'keep in-tenant'
  };
}
