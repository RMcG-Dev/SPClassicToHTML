/**
 * The write request policy (W3, W4, D-046): only listed GET/POST endpoints, inside the allow-list,
 * on a tenant host; everything else is refused before anything is sent.
 */
import { WriteRefusedError } from '../../src/contracts';
import {
  assertAllowedWriteRequest,
  HTML_PAGE_CONTENT_TYPE_ID,
  HTML_PAGE_VERIFY_QUERY,
  decodeDecodedUrlParameter,
  decodeFilePathAlias,
  encodeDecodedUrlParameter,
  encodeFilePathAlias,
  type IWriteRequest
} from '../../src/engine/write/provider/writeRequestPolicy';

const CFG = { allowList: ['https://contoso.sharepoint.com/sites/target'], tenantHosts: ['contoso.sharepoint.com'] };
const T = 'https://contoso.sharepoint.com/sites/target';
const F = "web/GetFileByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2FSitePages%2Fa.aspx')";
const CT = HTML_PAGE_CONTENT_TYPE_ID;
const VERIFY = (path: string): string =>
  T + '/_api/web/GetFileByServerRelativePath(DecodedUrl=@filePath)?' + HTML_PAGE_VERIFY_QUERY + '&@filePath=' + encodeFilePathAlias(path);
const SAVE = T + '/_api/htmlpages/pages(12)/save(currentVersion=1,generateNewVersion=true)';
const ADD_USING_PATH =
  T + "/_api/web/GetFolderByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2FSitePages')/Files/AddUsingPath(decodedurl='a.html',Overwrite=false)";

function reason(req: IWriteRequest): string | undefined {
  try {
    assertAllowedWriteRequest(req, CFG);
    return undefined;
  } catch (e) {
    if (e instanceof WriteRefusedError) return e.reason;
    throw e;
  }
}

describe('write request policy', () => {
  it.each<IWriteRequest>([
    { method: 'GET', url: T + '/_api/web?$select=Id,ServerRelativeUrl' },
    { method: 'GET', url: T + '/_api/web/lists?$filter=BaseTemplate%20eq%20119&$select=Id,RootFolder/ServerRelativeUrl&$expand=RootFolder' },
    { method: 'GET', url: T + '/team/_api/web/features?$select=DefinitionId' },
    { method: 'GET', url: T + '/_api/' + F + '?$select=Exists,UniqueId,UIVersionLabel,TimeLastModified,ServerRelativeUrl' },
    { method: 'GET', url: T + '/_api/' + F + '/ListItemAllFields?$select=Id' },
    { method: 'GET', url: T + '/_api/sitepages/pages(12)?$select=Title,CanvasContent1,FileName' },
    { method: 'POST', url: T + '/_api/sitepages/pages', body: { PageLayoutType: 'Article', PromotedState: 0 } },
    { method: 'POST', url: T + '/_api/sitepages/pages(12)/checkoutpage', body: {} },
    { method: 'POST', url: T + '/_api/sitepages/pages(12)/savepage', body: { Title: 'x', CanvasContent1: '[]' }, ifMatch: '*' },
    { method: 'POST', url: T + '/_api/sitepages/pages(12)/publish', body: {} },
    { method: 'POST', url: T + '/_api/sitepages/pages', body: { Name: 'plan.html', ContentTypeId: CT } },
    { method: 'POST', url: T + '/_api/sitepages/pages', body: { ContentTypeId: CT, Name: 'release.v2.html' } },
    { method: 'GET', url: VERIFY('/sites/target/SitePages/plan.html') },
    { method: 'GET', url: VERIFY("/sites/target/SitePages/Director's plan #1.html") },
    { method: 'POST', url: SAVE, textBody: true },
    { method: 'POST', url: T + '/_api/' + F + '/recycle()', body: {} }
  ])('allows %j', (req) => {
    expect(reason(req)).toBeUndefined();
  });

  it.each<[string, IWriteRequest, string]>([
    ['http', { method: 'GET', url: 'http://contoso.sharepoint.com/sites/target/_api/web?$select=Id' }, 'outside-allow-list'],
    ['credentials', { method: 'GET', url: 'https://u:p@contoso.sharepoint.com/sites/target/_api/web?$select=Id' }, 'outside-allow-list'],
    ['fragment', { method: 'GET', url: T + '/_api/web?$select=Id#x' }, 'invalid-request'],
    ['off-tenant host', { method: 'GET', url: 'https://fabrikam.example.com/sites/target/_api/web?$select=Id' }, 'off-tenant'],
    ['other site', { method: 'GET', url: 'https://contoso.sharepoint.com/sites/other/_api/web?$select=Id' }, 'outside-allow-list'],
    ['look-alike site', { method: 'GET', url: 'https://contoso.sharepoint.com/sites/targetX/_api/web?$select=Id' }, 'outside-allow-list'],
    ['traversal in site part', { method: 'GET', url: T + '/../other/_api/web?$select=Id' }, 'invalid-request'],
    ['no /_api/', { method: 'GET', url: T + '/SitePages/a.aspx' }, 'invalid-request'],
    ['unparseable', { method: 'GET', url: 'not a url' }, 'invalid-request'],
    ['unknown GET endpoint', { method: 'GET', url: T + '/_api/web/lists/getbytitle(\'Site Pages\')' }, 'invalid-request'],
    ['file content read', { method: 'GET', url: T + '/_api/' + F + '/$value' }, 'invalid-request'],
    ['GET with a body', { method: 'GET', url: T + '/_api/web?$select=Id', body: {} }, 'invalid-request'],
    ['other verb', { method: 'PATCH' as 'POST', url: T + '/_api/sitepages/pages(1)/publish' }, 'invalid-request'],
    ['promoted page', { method: 'POST', url: T + '/_api/sitepages/pages', body: { PageLayoutType: 'Article', PromotedState: 2 } }, 'invalid-request'],
    ['extra create field', { method: 'POST', url: T + '/_api/sitepages/pages', body: { PageLayoutType: 'Article', PromotedState: 0, FileName: 'x.aspx' } }, 'invalid-request'],
    ['savepage without IF-MATCH', { method: 'POST', url: T + '/_api/sitepages/pages(1)/savepage', body: { Title: 'x' } }, 'invalid-request'],
    ['savepage with other fields', { method: 'POST', url: T + '/_api/sitepages/pages(1)/savepage', body: { Title: 'x', AuthorByline: ['a'] }, ifMatch: '*' }, 'invalid-request'],
    ['IF-MATCH elsewhere', { method: 'POST', url: T + '/_api/sitepages/pages(1)/publish', body: {}, ifMatch: '*' }, 'invalid-request'],
    ['page id 0', { method: 'POST', url: T + '/_api/sitepages/pages(0)/publish', body: {} }, 'invalid-request'],
    ['page id expression', { method: 'POST', url: T + '/_api/sitepages/pages(1%2B1)/publish', body: {} }, 'invalid-request'],
    ['discardPage', { method: 'POST', url: T + '/_api/sitepages/pages(1)/discardPage', body: {} }, 'invalid-request'],
    ['promoteToNews', { method: 'POST', url: T + '/_api/sitepages/pages(1)/promoteToNews', body: {} }, 'invalid-request'],
    // Round 3: a generic upload never creates an HTML page, so it is off the allow-list entirely.
    ['AddUsingPath (any form)', { method: 'POST', url: ADD_USING_PATH, textBody: true }, 'invalid-request'],
    ['HTML page with another content type', { method: 'POST', url: T + '/_api/sitepages/pages', body: { Name: 'a.html', ContentTypeId: '0x0101' } }, 'invalid-request'],
    ['HTML page with an extra field', { method: 'POST', url: T + '/_api/sitepages/pages', body: { Name: 'a.html', ContentTypeId: CT, Title: 'x' } }, 'invalid-request'],
    ['HTML page name with a path', { method: 'POST', url: T + '/_api/sitepages/pages', body: { Name: '../a.html', ContentTypeId: CT } }, 'invalid-request'],
    ['HTML page name that is not .html', { method: 'POST', url: T + '/_api/sitepages/pages', body: { Name: 'a.aspx', ContentTypeId: CT } }, 'invalid-request'],
    ['HTML page name .htm', { method: 'POST', url: T + '/_api/sitepages/pages', body: { Name: 'a.htm', ContentTypeId: CT } }, 'invalid-request'],
    ['create with a text body', { method: 'POST', url: T + '/_api/sitepages/pages', textBody: true }, 'invalid-request'],
    ['save with currentVersion=-1', { method: 'POST', url: T + '/_api/htmlpages/pages(12)/save(currentVersion=-1,generateNewVersion=true)', textBody: true }, 'invalid-request'],
    ['save with currentVersion=0', { method: 'POST', url: T + '/_api/htmlpages/pages(12)/save(currentVersion=0,generateNewVersion=true)', textBody: true }, 'invalid-request'],
    ['save without a new version', { method: 'POST', url: T + '/_api/htmlpages/pages(12)/save(currentVersion=1,generateNewVersion=false)', textBody: true }, 'invalid-request'],
    ['save with a JSON body', { method: 'POST', url: SAVE, body: { html: 'x' } }, 'invalid-request'],
    ['save with IF-MATCH', { method: 'POST', url: SAVE, textBody: true, ifMatch: '*' }, 'invalid-request'],
    ['save of item 0', { method: 'POST', url: T + '/_api/htmlpages/pages(0)/save(currentVersion=1,generateNewVersion=true)', textBody: true }, 'invalid-request'],
    ['other htmlpages action', { method: 'POST', url: T + '/_api/htmlpages/pages(12)/publish', textBody: true }, 'invalid-request'],
    ['text body on publish', { method: 'POST', url: T + '/_api/sitepages/pages(12)/publish', textBody: true }, 'invalid-request'],
    ['verify outside the allow-list', { method: 'GET', url: VERIFY('/sites/other/SitePages/a.html') }, 'outside-allow-list'],
    ['verify with traversal', { method: 'GET', url: VERIFY('/sites/target/../other/a.html') }, 'invalid-request'],
    ['verify with a relative path', { method: 'GET', url: VERIFY('SitePages/a.html') }, 'invalid-request'],
    ['verify alias not quoted', { method: 'GET', url: VERIFY('/x').replace(/@filePath=.*$/, '@filePath=%2Fsites%2Ftarget%2Fa.html') }, 'invalid-request'],
    ['verify with another select', { method: 'GET', url: VERIFY('/sites/target/SitePages/a.html').replace('UIVersion,', '') }, 'invalid-request'],
    ['verify with an extra parameter', { method: 'GET', url: VERIFY('/sites/target/SitePages/a.html') + '&$top=1' }, 'invalid-request'],
    ['GET with a text body', { method: 'GET', url: VERIFY('/sites/target/SitePages/a.html'), textBody: true }, 'invalid-request'],
    [
      'Overwrite=true',
      { method: 'POST', url: T + "/_api/web/GetFolderByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2FSitePages')/Files/AddUsingPath(decodedurl='a.html',Overwrite=true)", textBody: true },
      'invalid-request'
    ],
    [
      'EnsureUniqueFileName',
      { method: 'POST', url: T + "/_api/web/GetFolderByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2FSitePages')/Files/AddUsingPath(decodedurl='a.html',Overwrite=false,EnsureUniqueFileName=true)", textBody: true },
      'invalid-request'
    ],
    [
      'legacy add with overwrite',
      { method: 'POST', url: T + "/_api/web/GetFolderByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2FSitePages')/Files/add(url='a.html',overwrite=true)", textBody: true },
      'invalid-request'
    ],
    [
      'upload to a folder outside the allow-list',
      { method: 'POST', url: T + "/_api/web/GetFolderByServerRelativePath(decodedurl='%2Fsites%2Fother%2FSitePages')/Files/AddUsingPath(decodedurl='a.html',Overwrite=false)", textBody: true },
      'invalid-request' // Round 3: AddUsingPath is off the allow-list whatever the folder
    ],
    [
      'upload name with a path',
      { method: 'POST', url: T + "/_api/web/GetFolderByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2FSitePages')/Files/AddUsingPath(decodedurl='..%2Fx.html',Overwrite=false)", textBody: true },
      'invalid-request'
    ],
    ['recycle outside the allow-list', { method: 'POST', url: T + "/_api/web/GetFileByServerRelativePath(decodedurl='%2Fsites%2Fother%2FSitePages%2FHome.aspx')/recycle()", body: {} }, 'outside-allow-list'],
    ['recycle with traversal', { method: 'POST', url: T + "/_api/web/GetFileByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2F..%2Fother%2FHome.aspx')/recycle()", body: {} }, 'invalid-request'],
    ['folder recycle', { method: 'POST', url: T + "/_api/web/GetFolderByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2FSitePages')/recycle()", body: {} }, 'invalid-request'],
    ['list item recycle', { method: 'POST', url: T + "/_api/web/lists(guid'11111111-2222-4333-8444-555555555555')/items(1)/recycle()", body: {} }, 'invalid-request'],
    ['method override in query', { method: 'POST', url: T + '/_api/sitepages/pages(1)/publish?X-HTTP-Method=MERGE', body: {} }, 'invalid-request'],
    ['injected quote', { method: 'GET', url: T + "/_api/web/GetFileByServerRelativePath(decodedurl='/sites/target/a')/recycle()?x='" }, 'invalid-request']
  ])('refuses %s', (_label, req, expected) => {
    expect(reason(req)).toBe(expected);
  });

  it('@filePath quoting round-trips quotes, # and % and refuses anything but one quoted literal', () => {
    const p = "/sites/target/SitePages/Director's plan #1 100%.html";
    expect(decodeFilePathAlias(encodeFilePathAlias(p))).toBe(p);
    expect(encodeFilePathAlias(p)).toBe(encodeURIComponent("'/sites/target/SitePages/Director''s plan #1 100%.html'"));
    expect(decodeFilePathAlias(encodeURIComponent("'a'b'"))).toBeUndefined();
    expect(decodeFilePathAlias(encodeURIComponent('/a'))).toBeUndefined();
    expect(decodeFilePathAlias('%E0%A4%A')).toBeUndefined();
  });

  it('decodedurl quoting round-trips quotes and special characters', () => {
    const p = "/sites/target/SitePages/O'Brien & co #1 100%.aspx";
    const enc = encodeDecodedUrlParameter(p);
    expect(enc).toBe("%2Fsites%2Ftarget%2FSitePages%2FO''Brien%20%26%20co%20%231%20100%25.aspx");
    expect(decodeDecodedUrlParameter(enc)).toBe(p);
    expect(decodeDecodedUrlParameter('%E0%A4%A')).toBeUndefined();
  });
});
