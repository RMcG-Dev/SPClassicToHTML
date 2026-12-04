<%@ Page language="C#" MasterPageFile="~masterurl/default.master" Inherits="Microsoft.SharePoint.WebPartPages.WebPartPage,Microsoft.SharePoint,Version=16.0.0.0,Culture=neutral,PublicKeyToken=71e9bce111e9429c" meta:progid="SharePoint.WebPartPage.Document" %>
<%@ Register Tagprefix="WebPartPages" Namespace="Microsoft.SharePoint.WebPartPages" Assembly="Microsoft.SharePoint, Version=16.0.0.0, Culture=neutral, PublicKeyToken=71e9bce111e9429c" %>
<asp:Content ContentPlaceHolderId="PlaceHolderAdditionalPageHead" runat="server">
	<script type="text/javascript">
	// <![CDATA[
	var navBarHelpOverrideKey = "WSSEndUser";
	// ]]>
	</script>
	<SharePoint:ScriptLink name="sp.ui.dialog.js" LoadAfterUI="true" runat="server"/>
</asp:Content>
<asp:Content ContentPlaceHolderId="PlaceHolderMain" runat="server">
<table width="100%" class="ms-core-tableNoSpace">
	<tr><td colspan="2" valign="top"><WebPartPages:WebPartZone runat="server" Title="loc:Header" ID="Header" FrameType="TitleBarOnly"><ZoneTemplate></ZoneTemplate></WebPartPages:WebPartZone></td></tr>
	<tr>
		<td valign="top" width="70%"><WebPartPages:WebPartZone runat="server" Title="loc:LeftColumn" ID="LeftColumn" FrameType="TitleBarOnly"><ZoneTemplate>
		<WebPartPages:ContentEditorWebPart runat="server" __MarkupType="xmlmarkup" WebPart="true" __WebPartId="{E1E1E1E1-0001-4A5B-8C9D-00000000F001}">
<WebPart xmlns="http://schemas.microsoft.com/WebPart/v2">
  <Title>Welcome text</Title>
  <TypeName>Microsoft.SharePoint.WebPartPages.ContentEditorWebPart</TypeName>
  <ContentLink></ContentLink>
  <Content xmlns="http://schemas.microsoft.com/WebPart/v2/ContentEditor"><![CDATA[<p>Welcome to the <b>zones</b> page.</p><script>if (1 < 2) { document.title = "Zones"; }</script>]]></Content>
</WebPart>
		</WebPartPages:ContentEditorWebPart>
		</ZoneTemplate></WebPartPages:WebPartZone></td>
		<td valign="top" width="30%"><WebPartPages:WebPartZone runat="server" Title="loc:RightColumn" ID="RightColumn" FrameType="TitleBarOnly"><ZoneTemplate></ZoneTemplate></WebPartPages:WebPartZone></td>
	</tr>
	<tr><td colspan="2"><WebPartPages:WebPartZone runat="server" Title="loc:Footer" ID="Footer" FrameType="TitleBarOnly"><ZoneTemplate></ZoneTemplate></WebPartPages:WebPartZone></td></tr>
	<script type="text/javascript" language="javascript">if(typeof(MSOLayout_MakeInvisibleIfEmpty) == "function") {MSOLayout_MakeInvisibleIfEmpty();}</script>
</table>
</asp:Content>
