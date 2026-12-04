<%@ Page language="C#" MasterPageFile="~masterurl/default.master" Inherits="Microsoft.SharePoint.WebPartPages.WebPartPage,Microsoft.SharePoint,Version=16.0.0.0,Culture=neutral,PublicKeyToken=71e9bce111e9429c" meta:webpartpageexpansion="full" meta:progid="SharePoint.WebPartPage.Document" %>
<%@ Register Tagprefix="WebPartPages" Namespace="Microsoft.SharePoint.WebPartPages" Assembly="Microsoft.SharePoint, Version=16.0.0.0, Culture=neutral, PublicKeyToken=71e9bce111e9429c" %>
<asp:Content ContentPlaceHolderId="PlaceHolderPageTitle" runat="server">Seed web part page</asp:Content>
<asp:Content ContentPlaceHolderId="PlaceHolderPageTitleInTitleArea" runat="server">Seed web part page</asp:Content>
<asp:Content ContentPlaceHolderId="PlaceHolderMain" runat="server">
<table width="100%" cellpadding="0" cellspacing="0">
<tr><td valign="top">
<WebPartPages:WebPartZone runat="server" FrameType="TitleBarOnly" ID="Main" Title="Main" />
</td></tr>
</table>
</asp:Content>
