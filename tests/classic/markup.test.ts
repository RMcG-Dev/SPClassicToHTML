/**
 * Inert markup analysis: authored content counts, embedded code, page-file web parts and the
 * standard SharePoint page-shell script filter.
 */
import { analyseAspxFile, analyseAuthoredContent, isStandardInlineScript } from '../../src/engine/scan/classic';
import { parser } from './support/context';

const urls = { webServerRelative: '/sites/A', siteServerRelative: '/sites/A' };

describe('analyseAuthoredContent', () => {
  it('counts visible text, images and links, ignoring zero-width spaces and hidden layout data', () => {
    const a = analyseAuthoredContent('<p>Hello&#8203; <a href="/x">world</a></p><img src="a.png"><span id="layoutsData" style="display:none">false,false,1</span>', parser);
    expect(a.textLength).toBe('Hello world'.length);
    expect(a.imageCount).toBe(1);
    expect(a.linkCount).toBe(1);
  });
  it('finds wiki web part placeholders', () => {
    const a = analyseAuthoredContent('<div class="ms-rte-wpbox"><div class="ms-rte-wpbox" id="div_3A1F0C2E-6A7B-4C1D-9E8F-1234567890AB"></div></div>', parser);
    expect(a.webPartPlaceholderIds).toEqual(['3a1f0c2e-6a7b-4c1d-9e8f-1234567890ab']);
  });
  it('separates embedded code blocks from inline script', () => {
    const a = analyseAuthoredContent('<div class="ms-rte-embedcode"><script>x()</script></div><script src="https://cdn.jsdelivr.net/x.js"></script><p onclick="y()">p</p>', parser);
    expect(a.embeddedCodeBlocks).toHaveLength(1);
    expect(a.inlineScriptCount).toBe(2);
    expect(a.inlineScriptMarkup).toContain('cdn.jsdelivr.net');
    expect(a.inlineScriptMarkup).not.toContain('x()');
  });
  it('ignores trivial javascript: links but reports real ones', () => {
    const a = analyseAuthoredContent('<a href="javascript:void(0)">a</a><a href="javascript:;">b</a><a href="javascript:doIt()">c</a>', parser);
    expect(a.trivialJavascriptLinks).toBe(2);
    expect(a.inlineScriptCount).toBe(1);
  });
  it('broken and unclosed markup does not throw', () => {
    expect(() => analyseAuthoredContent('<div><p>unclosed <b><table><tr><td>x<script>if (a < b', parser)).not.toThrow();
    expect(() => analyseAuthoredContent('', parser)).not.toThrow();
  });
  it('scanned script never runs', () => {
    (window as unknown as { __ran?: boolean }).__ran = false;
    analyseAuthoredContent('<script>window.__ran = true;</script><img src="x" onerror="window.__ran = true">', parser);
    expect((window as unknown as { __ran?: boolean }).__ran).toBe(false);
  });
});

describe('analyseAspxFile', () => {
  it('reads zones, web part markup with CDATA content and ignores standard shell script', () => {
    const aspx =
      '<%@ Page language="C#" %><asp:Content runat="server"><script type="text/javascript">// <![CDATA[\nvar navBarHelpOverrideKey = "WSSEndUser";\n// ]]>\n</script>' +
      '<WebPartPages:WebPartZone runat="server" ID="Left"><ZoneTemplate>' +
      '<WebPartPages:ContentEditorWebPart runat="server" __WebPartId="{AAAAAAAA-0000-4000-8000-000000000001}"><WebPart xmlns="http://schemas.microsoft.com/WebPart/v2"><Title>Hi</Title>' +
      '<Content xmlns="http://schemas.microsoft.com/WebPart/v2/ContentEditor"><![CDATA[<p>x</p><script>if (a < b) {}</script>]]></Content></WebPart></WebPartPages:ContentEditorWebPart>' +
      '<WebPartPages:ScriptEditorWebPart runat="server" Content="&lt;script&gt;go()&lt;/script&gt;" Title="SE" __WebPartId="{BBBBBBBB-0000-4000-8000-000000000002}"></WebPartPages:ScriptEditorWebPart>' +
      '</ZoneTemplate></WebPartPages:WebPartZone>' +
      '<script>if(typeof(MSOLayout_MakeInvisibleIfEmpty) == "function") {MSOLayout_MakeInvisibleIfEmpty();}</script></asp:Content>';
    const a = analyseAspxFile(aspx, parser, urls);
    expect(a.zoneIds).toEqual(['Left']);
    expect(a.webParts.map((w) => w.typeName)).toEqual(['ContentEditorWebPart', 'ScriptEditorWebPart']);
    expect(a.webParts[0]).toEqual(expect.objectContaining({ id: 'aaaaaaaa-0000-4000-8000-000000000001', zoneId: 'Left', title: 'Hi' }));
    expect(a.webParts[0].content).toContain('<script>if (a < b) {}</script>');
    expect(a.webParts[1].content).toBe('<script>go()</script>');
    expect(a.customScripts).toHaveLength(0);
    expect(a.standardScriptCount).toBe(2);
  });
  it('reports custom inline script and custom ScriptLink files', () => {
    const a = analyseAspxFile('<asp:Content><script>alert(1)</script><SharePoint:ScriptLink name="~sitecollection/SiteAssets/a.js" runat="server"/><SharePoint:ScriptLink name="sp.js" runat="server"/></asp:Content>', parser, urls);
    expect(a.customScripts).toHaveLength(1);
    expect(a.customScriptLinks).toEqual(['/sites/A/SiteAssets/a.js']);
  });
  it('only web parts declared with a WebPartPages tag count (loose v3 XML is not a page web part)', () => {
    const a = analyseAspxFile(
      '<webParts><webPart xmlns="http://schemas.microsoft.com/WebPart/v3"><metaData><type name="Microsoft.SharePoint.WebPartPages.ScriptEditorWebPart, Microsoft.SharePoint" /></metaData><data><properties><property name="Content" type="string">&lt;script&gt;x()&lt;/script&gt;</property></properties></data></webPart></webParts>' +
        '<WebPartPages:XsltListViewWebPart runat="server" ID="g_1"></WebPartPages:XsltListViewWebPart>',
      parser,
      urls
    );
    expect(a.webParts.map((w) => w.typeName)).toEqual(['XsltListViewWebPart']);
  });
  it('custom ASPX body text excludes directives, script and web parts', () => {
    const a = analyseAspxFile('<%@ Page language="C#" %><asp:Content><h1>Title</h1><script>var x = 1;</script></asp:Content>', parser, urls);
    expect(a.textLength).toBe('Title'.length);
  });
});

describe('isStandardInlineScript', () => {
  it('recognises SharePoint page-shell scripts', () => {
    expect(isStandardInlineScript('if(typeof(MSOLayout_MakeInvisibleIfEmpty) == "function") {MSOLayout_MakeInvisibleIfEmpty();}')).toBe(true);
    expect(isStandardInlineScript('//<![CDATA[\nvar g_pageLoadAnimationParams = { elementSlideIn : "sideNavBox" };\n//]]>')).toBe(true);
    expect(isStandardInlineScript('')).toBe(true);
  });
  it('is conservative: any unrecognised statement makes it custom', () => {
    expect(isStandardInlineScript('var navBarHelpOverrideKey = "x"; document.title = "hacked";')).toBe(false);
    expect(isStandardInlineScript('alert(1)')).toBe(false);
  });
});
