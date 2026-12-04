<%@ Page Language="C#" Inherits="Microsoft.SharePoint.WebPartPages.WebPartPage, Microsoft.SharePoint, Version=16.0.0.0, Culture=neutral, PublicKeyToken=71e9bce111e9429c" MasterPageFile="~masterurl/default.master" %>
<asp:Content ContentPlaceHolderId="PlaceHolderMain" runat="server">
  <h1>People finder</h1>
  <p>Type a name to search the directory.</p>
  <input id="q" type="text" />
  <ul id="results"></ul>
  <script type="text/javascript">
    function findPeople(term) {
      var url = _spPageContextInfo.webAbsoluteUrl + "/_api/search/query?querytext='" + encodeURIComponent(term) + "'&sourceid='b09a7990-05ea-4af9-81ef-edfab16c4e31'";
      return fetch(url, { headers: { Accept: "application/json;odata=nometadata" } });
    }
    document.getElementById("q").addEventListener("change", function (e) { findPeople(e.target.value); });
  </script>
  <SharePoint:ScriptLink name="~sitecollection/SiteAssets/people-helpers.js" runat="server" />
</asp:Content>
