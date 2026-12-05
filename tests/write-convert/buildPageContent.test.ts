import type { IConversionPlan, ICanvasWebPartControl, ModernSectionLayout } from '../../src/contracts';
import { buildConversionPlan } from '../../src/engine/convert';
import { findUnsafeHtml } from '../../src/engine/write/guard';
import {
  CONVERSION_NOTES_HEADING,
  IMAGE_REREFERENCED_TEXT,
  LAYOUT_FACTORS,
  SCRIPT_PLACEHOLDER_TEXT,
  WEB_PART_IDS,
  buildPageContent,
  collectAuthoredFields,
  targetFileName
} from '../../src/engine/write/convert';
import {
  HOSTS,
  RUN,
  SITE,
  build,
  controls,
  fixture,
  page,
  parser,
  script,
  texts,
  webParts,
  wp
} from './helpers';

const LIST_ID = '11111111-1111-4111-8111-111111111111';
const SCRIPT_ID = '22222222-2222-4222-8222-222222222222';

function wikiPage(): ReturnType<typeof page> {
  return page(
    {
      pageType: 'WikiPage',
      title: 'Team handbook',
      modified: '2024-03-01T10:20:30Z',
      author: { displayName: 'Alex Example', login: 'alex@contoso.example' },
      editor: { displayName: 'Sam Sample' },
      webParts: [
        wp('Microsoft.SharePoint.WebPartPages.XsltListViewWebPart', '{' + LIST_ID.toUpperCase() + '}', {
          title: 'Documents',
          properties: {
            ListName: '{A1000000-0000-4000-8000-000000000101}',
            ListUrl: 'Shared Documents',
            ViewGuid: '{B2000000-0000-4000-8000-000000000001}'
          }
        }),
        wp('ScriptEditorWebPart', SCRIPT_ID, { title: 'Script Editor' })
      ]
    },
    'Handbook.aspx'
  );
}

function wikiItem(): ReturnType<typeof build> {
  const p = wikiPage();
  return build(p, {
    authoredHtml: fixture('wiki-with-webparts.html'),
    scripts: [script(p, 'sharepoint-data', SCRIPT_ID)]
  });
}

function noteSectionHtml(item: ReturnType<typeof build>): string {
  const last = item.content.sections[item.content.sections.length - 1];
  const c = last.columns[0].controls[0];
  return c.type === 'text' ? c.html : '';
}

describe('buildPageContent: converted-from note (D-033, A10)', () => {
  it('first section is one column with a visible note naming the original URL (as a link), run id and modified date', () => {
    const item = wikiItem();
    const first = item.content.sections[0];
    expect(first.layout).toBe('OneColumn');
    expect(first.columns).toHaveLength(1);
    expect(first.columns[0].factor).toBe(12);
    const c = first.columns[0].controls[0];
    expect(c.type).toBe('text');
    const html = c.type === 'text' ? c.html : '';
    const url = SITE + '/SitePages/Handbook.aspx';
    expect(html).toContain(
      'This page was converted from <a href="' +
        url +
        '">' +
        url +
        '</a> by Classic to HTML Pages (run ' +
        RUN +
        '). The original page has not been changed.'
    );
    expect(html).toContain('last modified on 2024-03-01');
  });

  it('writes no author or editor names anywhere in the content', () => {
    const json = JSON.stringify(wikiItem().content);
    expect(json).not.toContain('Alex Example');
    expect(json).not.toContain('alex@contoso.example');
    expect(json).not.toContain('Sam Sample');
  });

  it('omits the modified line when the date is unknown', () => {
    const item = build(page({ pageType: 'WikiPage' }), { authoredHtml: '<p>x</p>' });
    expect(texts(item.content)[0]).not.toContain('last modified');
    expect(item.content.title).toBe('Page');
  });
});

describe('buildPageContent: wiki text, embedded web parts, images and links', () => {
  const item = wikiItem();
  const all = controls(item.content);

  it('splits the wiki text so embedded web parts appear in their original order', () => {
    const kinds = all.map((c) => (c.type === 'text' ? 'text:' + c.html : 'wp:' + c.name));
    const expected: RegExp[] = [
      /^text:<p>This page was converted/,
      /^text:<h2>Team handbook/,
      /^wp:Document library$/,
      /^text:<h4>Small print/,
      /^wp:Image$/,
      /^text:<p><strong>Not converted:<\/strong> An image from outside this tenant/,
      /^text:<p><strong>Not converted:<\/strong> A script web part was here; see the work list \(HtmlPageCandidate \/ RebuildSPFx\)\./,
      /^text:<ul><li>First/,
      /^text:<h2>Conversion notes/
    ];
    expect(kinds).toHaveLength(expected.length);
    kinds.forEach((k, i) => expect(k).toMatch(expected[i]));
  });

  it('does not emit an embedded web part twice', () => {
    expect(webParts(item.content).filter((w) => w.webPartId === WEB_PART_IDS.list)).toHaveLength(1);
    expect(texts(item.content).filter((h) => h.indexOf(SCRIPT_PLACEHOLDER_TEXT) >= 0)).toHaveLength(1);
  });

  it('sanitises the text: headings mapped, attributes dropped, same-tenant links resolved, external link as text', () => {
    const t = texts(item.content)[1];
    expect(t).toContain('<h2>Team handbook</h2>');
    expect(t).not.toMatch(/style=|onclick|class=|target=/);
    expect(t).toContain(
      '<a href="https://contoso.sharepoint.com/sites/convert/SitePages/Policies.aspx">policies</a>'
    );
    expect(t).toContain(
      '<a href="https://contoso.sharepoint.com/sites/convert/SitePages/Rota.aspx">rota</a>'
    );
    expect(t).toContain('the partner site.');
    expect(t).toContain('<a href="mailto:helpdesk@contoso.example">the helpdesk</a>');
    expect(item.conversionNotes.map((n) => n.ruleId)).toContain('CONV-LINK-EXTERNAL');
  });

  it('re-references same-tenant images in an Image web part with a note; foreign images become a note and unmapped', () => {
    const img = webParts(item.content).filter((w) => w.webPartId === WEB_PART_IDS.image)[0];
    expect(img.properties).toEqual({
      imageSourceType: 2,
      imageSource: '/sites/convert/SiteAssets/logo.png',
      altText: 'Team logo',
      captionText: ''
    });
    expect(img.serverProcessedContent?.imageSources).toEqual({
      imageSource: '/sites/convert/SiteAssets/logo.png'
    });
    expect(
      item.conversionNotes.some(
        (n) => n.ruleId === 'CONV-IMAGE-REREF' && n.text.indexOf(IMAGE_REREFERENCED_TEXT) === 0
      )
    ).toBe(true);
    expect(
      item.unmapped.some(
        (u) => u.reason.ruleId === 'CONV-IMAGE-FOREIGN' && u.source.indexOf('cdn.fabrikam.example') >= 0
      )
    ).toBe(true);
    expect(JSON.stringify(item.content)).not.toContain('"imageSource":"https://cdn.fabrikam.example');
  });

  it('maps an XsltListView to the List web part with classic properties', () => {
    const list = webParts(item.content).filter((w) => w.webPartId === WEB_PART_IDS.list)[0];
    expect(list.properties).toEqual({
      isDocumentLibrary: true,
      selectedListId: 'a1000000-0000-4000-8000-000000000101',
      listTitle: 'Documents',
      selectedListUrl: '/sites/convert/Shared Documents',
      webRelativeListUrl: '/Shared Documents',
      selectedViewId: 'b2000000-0000-4000-8000-000000000001',
      hideCommandBar: false
    });
  });

  it('never converts the script web part and lists it as unmapped', () => {
    expect(item.unmapped.some((u) => u.reason.ruleId === 'CONV-SCRIPT')).toBe(true);
    expect(JSON.stringify(item.content)).not.toMatch(/<script/i);
  });

  it('every text control passes the write guard', () => {
    texts(item.content).forEach((h) => expect(findUnsafeHtml(h)).toBeUndefined());
  });
});

describe('buildPageContent: unmapped items are never dropped', () => {
  it('each unmapped item is in unmapped, in conversionNotes and in the final Conversion notes section', () => {
    const p = page({
      pageType: 'WebPartPage',
      webParts: [
        wp('Microsoft.SharePoint.WebPartPages.DataFormWebPart', 'aaaaaaaa-0000-4000-8000-000000000001', {
          zoneId: 'Main'
        }),
        wp('ContentByQueryWebPart', 'aaaaaaaa-0000-4000-8000-000000000002', {
          zoneId: 'Main',
          zoneIndex: 1,
          title: 'Latest news'
        }),
        wp('PageViewerWebPart', 'aaaaaaaa-0000-4000-8000-000000000003', {
          zoneId: 'Main',
          zoneIndex: 2,
          isClosed: true
        })
      ]
    });
    const item = build(p);
    const notes = noteSectionHtml(item);
    expect(notes).toContain('<h2>' + CONVERSION_NOTES_HEADING + '</h2>');
    expect(item.unmapped.length).toBeGreaterThanOrEqual(3);
    item.unmapped.forEach((u) => {
      expect(item.conversionNotes.some((n) => n.text.indexOf(u.reason.text) >= 0)).toBe(true);
      expect(notes).toContain(u.reason.text.replace(/"/g, '&quot;').replace(/=/g, '&#61;'));
    });
    const sources = item.unmapped.map((u) => u.source);
    expect(sources).toEqual(
      expect.arrayContaining([
        'Microsoft.SharePoint.WebPartPages.DataFormWebPart',
        'ContentByQueryWebPart',
        'PageViewerWebPart'
      ])
    );
    // The Content Query web part (HighlightedContent target, not emitted in Round 2: D-034) is a visible placeholder.
    expect(
      texts(item.content).some(
        (h) => h.indexOf('contentbyquery web part &quot;Latest news&quot; was not converted') >= 0
      )
    ).toBe(true);
    // D-034: only Text, List, Image and Quick Links are emitted.
    webParts(item.content).forEach((w) =>
      expect([WEB_PART_IDS.image, WEB_PART_IDS.list, WEB_PART_IDS.quickLinks]).toContain(w.webPartId)
    );
  });

  it('a page whose text could not be read gets a placeholder and an unmapped entry', () => {
    const item = build(page({ pageType: 'WikiPage' }));
    expect(texts(item.content)[1]).toContain('The page text could not be read');
    expect(item.unmapped.map((u) => u.reason.ruleId)).toContain('CONV-TEXT-MISSING');
  });

  it('says so when everything mapped', () => {
    const item = build(page({ pageType: 'WikiPage' }), { authoredHtml: '<p>Hello</p>' });
    expect(item.unmapped).toEqual([]);
    expect(noteSectionHtml(item)).toContain('Every item on the original page had an automatic mapping');
  });
});

describe('buildPageContent: web part rules', () => {
  it('list web part: list (not library), extras override, unknown id -> placeholder', () => {
    const p = page({
      pageType: 'WebPartPage',
      webParts: [
        wp('XsltListViewWebPart', 'bbbbbbbb-0000-4000-8000-000000000001', {
          zoneId: 'Main',
          title: 'Tasks',
          properties: { ListId: 'C3000000-0000-4000-8000-000000000001', ListUrl: 'Lists/Tasks' }
        }),
        wp('ListViewWebPart', 'bbbbbbbb-0000-4000-8000-000000000002', {
          zoneId: 'Main',
          zoneIndex: 1,
          title: 'Old',
          properties: { ListName: 'Announcements' }
        }),
        wp('XsltListViewWebPart', 'bbbbbbbb-0000-4000-8000-000000000003', {
          zoneId: 'Main',
          zoneIndex: 2,
          properties: { ListId: 'c3000000-0000-4000-8000-000000000003' }
        })
      ]
    });
    const item = build(p, {
      extras: {
        lists: {
          '{C3000000-0000-4000-8000-000000000003}': {
            title: 'Policies',
            isDocumentLibrary: true,
            serverRelativeUrl: '/sites/convert/Policies'
          }
        }
      }
    });
    const lists = webParts(item.content);
    expect(lists).toHaveLength(2);
    expect(lists[0].properties).toEqual(
      expect.objectContaining({
        isDocumentLibrary: false,
        selectedListId: 'c3000000-0000-4000-8000-000000000001',
        listTitle: 'Tasks',
        selectedListUrl: '/sites/convert/Lists/Tasks',
        webRelativeListUrl: '/Lists/Tasks'
      })
    );
    expect(lists[0].properties.selectedViewId).toBeUndefined();
    expect(lists[1].properties).toEqual(
      expect.objectContaining({
        isDocumentLibrary: true,
        listTitle: 'Policies',
        selectedListUrl: '/sites/convert/Policies',
        webRelativeListUrl: '/Policies'
      })
    );
    expect(item.unmapped.map((u) => u.reason.ruleId)).toContain('CONV-LIST-UNKNOWN');
    expect(texts(item.content).some((h) => h.indexOf('its list could not be identified') >= 0)).toBe(true);
  });

  it('Summary Links -> Quick Links when items are available; unsafe and external links dropped with a note', () => {
    const id = 'cccccccc-0000-4000-8000-000000000001';
    const p = page({
      pageType: 'WebPartPage',
      webParts: [wp('SummaryLinkWebPart', id, { zoneId: 'Main', title: 'Useful links' })]
    });
    const item = build(p, {
      extras: {
        quickLinks: {
          [id]: [
            { title: 'Policies', url: '/sites/convert/SitePages/Policies.aspx' },
            // eslint-disable-next-line no-script-url -- hostile input under test
            { title: 'Evil', url: 'javascript:alert(1)' },
            { title: 'Partner', url: 'https://www.fabrikam.example/' }
          ]
        }
      }
    });
    const ql = webParts(item.content)[0] as ICanvasWebPartControl;
    expect(ql.webPartId).toBe(WEB_PART_IDS.quickLinks);
    expect(ql.title).toBe('Useful links');
    expect((ql.properties.items as unknown[]).length).toBe(1);
    expect(ql.serverProcessedContent?.links).toEqual({
      baseUrl: SITE,
      'items[0].sourceItem.url': 'https://contoso.sharepoint.com/sites/convert/SitePages/Policies.aspx'
    });
    expect(ql.serverProcessedContent?.searchablePlainTexts?.['items[0].title']).toBe('Policies');
    // eslint-disable-next-line no-script-url -- hostile input under test
    expect(JSON.stringify(item.content)).not.toContain('javascript:');
    expect(item.conversionNotes.some((n) => n.ruleId === 'CONV-LINK-EXTERNAL')).toBe(true);
  });

  it('Summary Links with no items -> Text placeholder and unmapped', () => {
    const p = page({
      pageType: 'WebPartPage',
      webParts: [wp('SummaryLinkWebPart', 'cccccccc-0000-4000-8000-000000000002', { zoneId: 'Main' })]
    });
    const item = build(p);
    expect(webParts(item.content)).toHaveLength(0);
    expect(item.unmapped.map((u) => u.reason.ruleId)).toContain('CONV-LINKS-MISSING');
  });

  it('links on a web part not planned as Quick Links become a Text list of links', () => {
    const id = 'cccccccc-0000-4000-8000-000000000003';
    const p = page({
      pageType: 'WebPartPage',
      webParts: [wp('PageViewerWebPart', id, { zoneId: 'Main', title: 'Links' })]
    });
    const item = build(p, {
      extras: { quickLinks: { [id]: [{ title: 'A <b>', url: '/sites/convert/a.aspx' }] } }
    });
    expect(texts(item.content)[1]).toBe(
      '<h3>Links</h3><ul><li><a href="https://contoso.sharepoint.com/sites/convert/a.aspx">A &lt;b&gt;</a></li></ul>'
    );
  });

  it('Content Editor without script: sanitised Text when content is available, else placeholder', () => {
    const id = 'dddddddd-0000-4000-8000-000000000001';
    const p = page({
      pageType: 'WebPartPage',
      webParts: [wp('ContentEditorWebPart', id, { zoneId: 'Main', title: 'Contacts' })]
    });
    const withContent = build(p, { extras: { webPartContent: { [id]: fixture('cewp-content.html') } } });
    expect(texts(withContent.content)[1]).toBe(
      '<h3>Contacts</h3><p>Call the <a href="https://contoso.sharepoint.com/sites/convert/SitePages/Contacts.aspx">contacts page</a>.</p>'
    );
    expect(withContent.unmapped).toEqual([]);
    const linked = page({
      pageType: 'WebPartPage',
      webParts: [
        wp('ContentEditorWebPart', id, {
          zoneId: 'Main',
          properties: { ContentLink: '/sites/convert/SiteAssets/x.html' }
        })
      ]
    });
    const without = build(linked);
    expect(without.unmapped.map((u) => u.reason.ruleId)).toEqual(['CONV-CEWP-CONTENT']);
    expect(without.unmapped[0].reason.text).toContain('linked file');
  });

  it('Content Editor with script and Script Editor are never converted', () => {
    const cewp = 'dddddddd-0000-4000-8000-000000000002';
    const se = 'dddddddd-0000-4000-8000-000000000003';
    const p = page({
      pageType: 'WebPartPage',
      webParts: [
        wp('ContentEditorWebPart', cewp, { zoneId: 'Main' }),
        wp('ScriptEditorWebPart', se, { zoneId: 'Main', zoneIndex: 1 })
      ]
    });
    const item = build(p, {
      scripts: [script(p, 'static-presentational', cewp), script(p, 'unknown', se)],
      extras: { webPartContent: { [cewp]: '<p>Hi</p><script>alert(1)</script>' } }
    });
    const placeholders = texts(item.content).filter((h) => h.indexOf(SCRIPT_PLACEHOLDER_TEXT) >= 0);
    expect(placeholders).toHaveLength(2);
    expect(JSON.stringify(item.content)).not.toContain('Hi</p>');
    expect(item.unmapped.filter((u) => u.reason.ruleId === 'CONV-SCRIPT')).toHaveLength(2);
  });

  it('Content Editor content with script but no script finding is still not converted (defence in depth)', () => {
    const id = 'dddddddd-0000-4000-8000-000000000004';
    const p = page({
      pageType: 'WebPartPage',
      webParts: [wp('ContentEditorWebPart', id, { zoneId: 'Main' })]
    });
    const item = build(p, { extras: { webPartContent: { [id]: '<p>Hi</p><script>alert(1)</script>' } } });
    expect(texts(item.content)[1]).toContain(SCRIPT_PLACEHOLDER_TEXT);
  });

  it('Image web part: same-tenant ImageLink re-referenced; foreign ImageLink not', () => {
    const p = page({
      pageType: 'WebPartPage',
      webParts: [
        wp('ImageWebPart', 'eeeeeeee-0000-4000-8000-000000000001', {
          zoneId: 'Main',
          properties: { ImageLink: '/sites/convert/SiteAssets/a.jpg' }
        }),
        wp('ImageWebPart', 'eeeeeeee-0000-4000-8000-000000000002', {
          zoneId: 'Main',
          zoneIndex: 1,
          properties: { ImageLink: 'https://cdn.fabrikam.example/b.jpg' }
        }),
        wp('ImageWebPart', 'eeeeeeee-0000-4000-8000-000000000003', { zoneId: 'Main', zoneIndex: 2 })
      ]
    });
    const item = build(p);
    const imgs = webParts(item.content);
    expect(imgs).toHaveLength(1);
    expect(imgs[0].properties.imageSource).toBe('/sites/convert/SiteAssets/a.jpg');
    expect(item.unmapped.map((u) => u.reason.ruleId).sort()).toEqual([
      'CONV-IMAGE-FOREIGN',
      'CONV-IMAGE-MISSING'
    ]);
  });

  it('an unknown web part embedded in wiki text gets a placeholder at its position', () => {
    const id = 'ffffffff-0000-4000-8000-000000000001';
    const p = page({ pageType: 'WikiPage', webParts: [wp('XmlWebPart', id)] });
    const item = build(p, { authoredHtml: '<p>before</p><div id="div_' + id + '"></div><p>after</p>' });
    const t = texts(item.content);
    expect(t[1]).toBe('<p>before</p>');
    expect(t[2]).toContain('xml web part was here');
    expect(t[3]).toBe('<p>after</p>');
    expect(item.unmapped.filter((u) => u.source === 'XmlWebPart')).toHaveLength(1);
  });
});

describe('buildPageContent: page types', () => {
  it('publishing page: PublishingPageContent in the main column of the layout, script removed with a note', () => {
    const p = page(
      { pageType: 'PublishingPage', title: 'Quarterly update', pageLayout: { name: 'ArticleLeft' } },
      'Q3.aspx',
      SITE + '/news'
    );
    const item = build(p, { authoredHtml: fixture('publishing-content.html') });
    const body = item.content.sections[1];
    expect(body.layout).toBe('OneThirdLeftColumn');
    expect(body.columns.map((c) => c.factor)).toEqual([4, 8]);
    const main = body.columns[1].controls;
    expect(main[0].type === 'text' && main[0].html).toBe(
      '<h2>Quarterly update</h2><p>Read the <a href="https://contoso.sharepoint.com/sites/convert/news/Pages/Archive.aspx">archive</a>.</p>'
    );
    expect(main[1].type === 'webpart' && main[1].properties.imageSource).toBe(
      '/sites/convert/news/PublishingImages/q3.jpg'
    );
    expect(item.conversionNotes.map((n) => n.ruleId)).toEqual(
      expect.arrayContaining(['CONV-TEXT-SCRIPT', 'PLAN-META-PUBLISHING'])
    );
    expect(item.targetFolderServerRelativeUrl).toBe('/sites/convert/news/SitePages');
    expect(item.targetWebUrl).toBe(SITE + '/news');
    expect(item.targetFileName).toBe('Q3-modern.aspx');
    expect(collectAuthoredFields(p)).toEqual(['PublishingPageContent']);
  });

  it('blog post: Body text, title slug file name', () => {
    const p = page({ pageType: 'BlogPage', title: 'What we learned: Q3 (2026)!' }, '1_.000', SITE + '/blog');
    const item = build(p, { authoredHtml: fixture('blog-body.html') });
    expect(texts(item.content)[1]).toBe(
      '<p>This post shares <em>what we learned</em> this quarter.</p><h4>Footnote</h4>'
    );
    expect(item.targetFileName).toBe('What-we-learned-Q3-2026-modern.aspx');
    expect(collectAuthoredFields(p)).toEqual(['Body']);
    expect(item.conversionNotes.map((n) => n.ruleId)).toContain('PLAN-META-BLOG');
  });

  it('collectAuthoredFields for wiki and web part pages', () => {
    expect(collectAuthoredFields(page({ pageType: 'WikiPage' }))).toEqual(['WikiField']);
    expect(collectAuthoredFields(page({ pageType: 'WebPartPage' }))).toEqual([]);
  });
});

describe('buildPageContent: layouts', () => {
  it('column factors follow PnP naming', () => {
    expect(LAYOUT_FACTORS).toEqual({
      OneColumn: [12],
      TwoColumn: [6, 6],
      ThreeColumn: [4, 4, 4],
      TwoColumnLeft: [8, 4],
      TwoColumnRight: [4, 8],
      OneThirdLeftColumn: [4, 8],
      OneThirdRightColumn: [8, 4],
      FullWidth: [0],
      Vertical: [12]
    });
  });

  it.each([
    ['twocolumnsheaderfooter', ['OneColumn', 'OneColumn', 'TwoColumn', 'OneColumn', 'OneColumn']],
    ['threecolumns', ['OneColumn', 'ThreeColumn', 'OneColumn']],
    ['onecolumnsidebar', ['OneColumn', 'TwoColumnLeft', 'OneColumn']]
  ])('wiki layout %s -> note + plan sections + notes', (hint, layouts) => {
    const item = build(page({ pageType: 'WikiPage', layoutHint: hint }), { authoredHtml: '<p>x</p>' });
    expect(item.content.sections.map((s) => s.layout)).toEqual(layouts);
  });

  it('every plan layout maps to its factors; Vertical becomes an extra one-column section at the end with a note', () => {
    const p = page({ pageType: 'WikiPage' });
    const base = buildConversionPlan(p, []);
    const layouts: ModernSectionLayout[] = [
      'Vertical',
      'TwoColumn',
      'TwoColumnRight',
      'FullWidth',
      'OneThirdRightColumn'
    ];
    const plan: IConversionPlan = {
      ...base,
      sections: layouts.map((l) => ({ layout: l, columns: [{ webParts: [] }] }))
    };
    plan.sections[1].columns = [{ webParts: [] }, { webParts: [base.sections[0].columns[0].webParts[0]] }];
    const res = buildPageContent({
      page: p,
      plan,
      scripts: [],
      runId: RUN,
      authoredHtml: '<p>x</p>',
      parser
    });
    const s = res.content.sections;
    expect(s.map((x) => x.layout)).toEqual([
      'OneColumn',
      'TwoColumn',
      'TwoColumnRight',
      'FullWidth',
      'OneThirdRightColumn',
      'OneColumn',
      'OneColumn'
    ]);
    expect(s.map((x) => x.columns.map((c) => c.factor))).toEqual([
      [12],
      [6, 6],
      [4, 8],
      [0],
      [8, 4],
      [12],
      [12]
    ]);
    expect(s[1].columns[1].controls[0]).toEqual({ type: 'text', html: '<p>x</p>' });
    expect(res.conversionNotes.map((n) => n.ruleId)).toEqual(
      expect.arrayContaining(['CONV-LAYOUT-VERTICAL', 'CONV-LAYOUT-FULLWIDTH'])
    );
  });

  it('the tenant hosts default to the page site host when not supplied', () => {
    const p = page({ pageType: 'WikiPage' });
    const res = buildPageContent({
      page: p,
      plan: buildConversionPlan(p, []),
      scripts: [],
      runId: RUN,
      parser,
      authoredHtml: '<a href="/x">x</a>'
    });
    expect(res.content.sections[1].columns[0].controls[0]).toEqual({
      type: 'text',
      html: '<a href="https://contoso.sharepoint.com/x">x</a>'
    });
    expect(HOSTS[0]).toBe('contoso.sharepoint.com');
  });
});

describe('targetFileName', () => {
  it.each([
    ['Home.aspx', 'Home-modern.aspx'],
    ['Team%20News.aspx', 'Team News-modern.aspx'],
    ['a%23b%25c~d&e{f}.aspx', 'a-b-c-d-e-f-modern.aspx'],
    ['..hidden..aspx', 'hidden-modern.aspx']
  ])('%s -> %s', (name, expected) => {
    expect(targetFileName(page({ pageType: 'WikiPage' }, name))).toBe(expected);
  });

  it('is at most 128 characters and passes the guard rules', () => {
    const n = targetFileName(page({ pageType: 'WikiPage' }, 'x'.repeat(300) + '.aspx'));
    expect(n.length).toBeLessThanOrEqual(128);
    expect(n).toMatch(/-modern\.aspx$/);
  });

  it('falls back to a stable name when nothing usable is left', () => {
    expect(targetFileName(page({ pageType: 'BlogPage', title: '!!!' }, '1_.000'))).toMatch(
      /^page-[0-9a-f]{8}-modern\.aspx$/
    );
  });
});
