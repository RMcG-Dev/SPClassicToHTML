/**
 * Page type detection follows the PnP order exactly (FINDINGS F-04). One test per rule plus
 * order tests where two rules would both match.
 */
import type { IListItemRecord } from '../../src/contracts';
import { detectPageType } from '../../src/engine/scan/classic';
import { MODERN_PAGE_APPLICATION_ID } from '../../src/engine/shared';

function rec(fields: IListItemRecord['fields']): IListItemRecord {
  return { id: 1, fileRef: '/sites/a/SitePages/p.aspx', fileLeafRef: 'p.aspx', fields };
}

describe('detectPageType (PnP order, FINDINGS F-04)', () => {
  it('rule 1: HTML file type SharePoint.WebPartPage.Document -> WebPartPage', () => {
    expect(detectPageType(rec({ HTML_x0020_File_x0020_Type: 'SharePoint.WebPartPage.Document' })).pageType).toBe('WebPartPage');
  });
  it('rule 1 wins over a non-empty WikiField', () => {
    expect(detectPageType(rec({ HTML_x0020_File_x0020_Type: 'SharePoint.WebPartPage.Document', WikiField: '<p>x</p>' })).pageType).toBe('WebPartPage');
  });
  it('rule 2: non-empty WikiField -> WikiPage', () => {
    const d = detectPageType(rec({ WikiField: '<p>Hello</p>', HTML_x0020_File_x0020_Type: null }));
    expect(d.pageType).toBe('WikiPage');
    expect(d.rule).toContain('rule 2');
  });
  it('rule 3: non-empty Body -> BlogPage', () => {
    expect(detectPageType(rec({ Body: '<p>post</p>' })).pageType).toBe('BlogPage');
  });
  it('rule 2 wins over rule 3 (WikiField before Body)', () => {
    expect(detectPageType(rec({ WikiField: '<p>w</p>', Body: '<p>b</p>' })).pageType).toBe('WikiPage');
  });
  it('rule 4: modern application id -> Modern (not classic)', () => {
    expect(detectPageType(rec({ ClientSideApplicationId: MODERN_PAGE_APPLICATION_ID, WikiField: null })).pageType).toBe('Modern');
    expect(detectPageType(rec({ ClientSideApplicationId: MODERN_PAGE_APPLICATION_ID.toUpperCase() })).pageType).toBe('Modern');
  });
  it('rule 4 is checked before publishing fields and the empty WikiField rule', () => {
    expect(detectPageType(rec({ ClientSideApplicationId: MODERN_PAGE_APPLICATION_ID, PublishingRollupImage: null, Audience: null, WikiField: '' })).pageType).toBe('Modern');
  });
  it('rule 5: PublishingRollupImage and Audience exist (even empty) -> PublishingPage', () => {
    expect(detectPageType(rec({ PublishingRollupImage: null, Audience: '' })).pageType).toBe('PublishingPage');
  });
  it('rule 5 needs both publishing fields', () => {
    expect(detectPageType(rec({ PublishingRollupImage: null })).pageType).toBe('AspxPage');
  });
  it('rule 6: WikiField exists but empty -> WikiPage', () => {
    const d = detectPageType(rec({ WikiField: '' }));
    expect(d.pageType).toBe('WikiPage');
    expect(d.rule).toContain('rule 6');
    expect(detectPageType(rec({ WikiField: null })).pageType).toBe('WikiPage');
  });
  it('rule 5 wins over rule 6', () => {
    expect(detectPageType(rec({ WikiField: '', PublishingRollupImage: null, Audience: null })).pageType).toBe('PublishingPage');
  });
  it('rule 7: File_x0020_Type pointpub -> DelveBlogPage', () => {
    expect(detectPageType(rec({ File_x0020_Type: 'pointpub' })).pageType).toBe('DelveBlogPage');
  });
  it('rule 8: nothing matches -> AspxPage', () => {
    expect(detectPageType(rec({ File_x0020_Type: 'aspx', HTML_x0020_File_x0020_Type: null })).pageType).toBe('AspxPage');
  });
  it('Posts list item with an empty body -> BlogPage', () => {
    expect(detectPageType(rec({ Body: '' }), 301).pageType).toBe('BlogPage');
    expect(detectPageType(rec({ Body: '' })).pageType).toBe('AspxPage');
  });
  it('whitespace-only WikiField counts as empty', () => {
    expect(detectPageType(rec({ WikiField: '   ', Body: '<p>b</p>' })).pageType).toBe('BlogPage');
  });
});
