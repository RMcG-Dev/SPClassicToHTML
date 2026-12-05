/**
 * The write request policy (W3, W4, D-046): only listed GET/POST endpoints, inside the allow-list,
 * on a tenant host; everything else is refused before anything is sent.
 */
import { WriteRefusedError } from '../../src/contracts';
import {
  assertAllowedWriteRequest,
  decodeDecodedUrlParameter,
  encodeDecodedUrlParameter,
  type IWriteRequest
} from '../../src/engine/write/provider/writeRequestPolicy';

const CFG = { allowList: ['https://contoso.sharepoint.com/sites/target'], tenantHosts: ['contoso.sharepoint.com'] };
const T = 'https://contoso.sharepoint.com/sites/target';
const F = "web/GetFileByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2FSitePages%2Fa.aspx')";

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
    {
      method: 'POST',
      url: T + "/_api/web/GetFolderByServerRelativePath(decodedurl='%2Fsites%2Ftarget%2FSitePages')/Files/AddUsingPath(decodedurl='a.html',Overwrite=false)",
      textBody: true
    },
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
      'outside-allow-list'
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

  it('decodedurl quoting round-trips quotes and special characters', () => {
    const p = "/sites/target/SitePages/O'Brien & co #1 100%.aspx";
    const enc = encodeDecodedUrlParameter(p);
    expect(enc).toBe("%2Fsites%2Ftarget%2FSitePages%2FO''Brien%20%26%20co%20%231%20100%25.aspx");
    expect(decodeDecodedUrlParameter(enc)).toBe(p);
    expect(decodeDecodedUrlParameter('%E0%A4%A')).toBeUndefined();
  });
});
