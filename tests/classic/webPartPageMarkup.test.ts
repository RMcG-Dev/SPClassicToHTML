/**
 * Round 3 live run (L-7d): a web part page uploaded as a file has an EMPTY HTML_x0020_File_x0020_Type
 * and the plain Document content type, so PnP rule 1 misses it. The scanner must still report it as a
 * WebPartPage from its page directive.
 */
import { FakeProvider } from './support/fakeProvider';
import { classify, itemFor, scan } from './support/context';
import { declaresWebPartPage } from '../../src/engine/scan/classic/markup';

describe('declaresWebPartPage', () => {
  it('accepts meta:progid SharePoint.WebPartPage.Document', () => {
    expect(declaresWebPartPage('<%@ Page language="C#" meta:progid="SharePoint.WebPartPage.Document" %><html/>')).toBe(true);
  });
  it('does not accept Inherits WebPartPage alone (custom ASPX pages inherit it too)', () => {
    expect(declaresWebPartPage('<%@ Page language="C#" Inherits="Microsoft.SharePoint.WebPartPages.WebPartPage,Microsoft.SharePoint" %>')).toBe(false);
  });
  it('rejects other pages, other directives and markers outside the page directive', () => {
    expect(declaresWebPartPage('<%@ Page language="C#" Inherits="Microsoft.SharePoint.Publishing.PublishingLayoutPage" %>')).toBe(false);
    expect(declaresWebPartPage('<%@ Register Tagprefix="x" %><p>meta:progid="SharePoint.WebPartPage.Document"</p>')).toBe(false);
    expect(declaresWebPartPage('')).toBe(false);
  });
});

describe('classic scanner: uploaded web part page with an empty HTML file type (live seed S2)', () => {
  it('reports WebPartPage with a reclassification note and classifies it like a web part page', async () => {
    const provider = FakeProvider.load('seed/seed-site.json');
    const docs = provider.data.webs[0].lists.filter((l) => l.items.some((i) => i.fileLeafRef === 'Seed-WebPartPage.aspx'))[0];
    const s2 = docs.items.filter((i) => i.fileLeafRef === 'Seed-WebPartPage.aspx')[0];
    s2.fields.HTML_x0020_File_x0020_Type = '';
    const result = await scan(provider);
    const p = result.classicPages.filter((x) => (x.location.pageUrl || '').endsWith('/Shared%20Documents/Seed-WebPartPage.aspx'))[0];
    expect(p.pageType).toBe('WebPartPage');
    expect(p.notes.map((n) => n.ruleId)).toEqual(expect.arrayContaining(['CLS-DETECT', 'CLS-DETECT-WPP-MARKUP']));
    expect(p.layoutHint).toContain('Web part zones');
    const wi = itemFor(classify(result), '/Shared%20Documents/Seed-WebPartPage.aspx');
    expect(wi.disposition).toBe('AutoConvert');
  });
});
