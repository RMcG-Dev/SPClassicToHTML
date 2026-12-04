# FINDINGS

Phase 0.1 research for Classic to HTML Pages, Round 1. Every fact is marked **VERIFIED** (source URL and the date it was read) or **UNVERIFIED** (with the risk of building on it). All sources were read on **2026-12-04** unless stated otherwise.

Legend: VERIFIED = confirmed on a Microsoft Learn or Microsoft support page, or in Microsoft/PnP source code. PARTLY VERIFIED = some parts confirmed, other parts from secondary sources. UNVERIFIED = not confirmed; risk noted.

---

## F-01 Classic retirement (MC1464926, MC1464924, MC1565964)

**VERIFIED** - https://learn.microsoft.com/sharepoint/classic-user-created-page-deprecation (read 2026-12-04); https://techcommunity.microsoft.com/blog/spblog/upcoming-changes-to-classic-experiences-in-sharepoint-online/4549091 (published 2026-08-31, read 2026-12-04).

Phase 1, beginning **1 March 2027**, all tenants:
- Creation of new classic publishing sites (site collections and subsites) is disabled.
- Activation of the classic publishing feature (site collections and subsites) is disabled.
- `AllowClassicPublishingSiteCreation` is enforced as `False` and cannot be changed.

Phase 1, additional for tenants created on or after 1 March 2027: no new classic pages; custom script disabled by default; `DenyAddAndCustomizePages` enforced `True`.

Phase 2, beginning **1 October 2028**, all remaining tenants:
- Classic user-created pages become **read-only** (no create or edit).
- Adding or updating custom scripts is disabled; `DenyAddAndCustomizePages` enforced `True` and cannot be changed.

**Nothing is deleted.** Microsoft: the changes "don't delete or modify existing classic page content". Pages remain viewable, read-only.

Page types in scope (classic user-created pages): wiki pages, web part pages, blog pages, publishing pages, and custom ASPX pages created with SharePoint Designer or third-party solutions.

Not in scope (current timeline): list and library views and list form pages ("might be addressed on a separate timeline"); other classic experiences. Custom scripts embedded in those out-of-scope experiences are still subject to the custom script change.

Templates blocked from creation on 1 March 2027 (from the Learn table): `BLANKINTERNETCONTAINER#0` (Publishing Portal), `CMSPUBLISHING#0` (Publishing Site), `BLANKINTERNET#0` (Publishing Site Blank), `ENTERWIKI#0` (Enterprise Wiki), `SRCHCEN#0` (Enterprise Search Center), `SPSSITES#0` (Site Directory), `SPSNHOME#0` (News Home), `PRODUCTCATALOG#0` (Product Catalog), `SPSREPORTCENTER#0` (Report Center), `SPSTOPIC#0` (Topic Area). "Other classic templates aren't affected by this change." Encoded in `src/engine` as `PUBLISHING_RETIREMENT_TEMPLATES`.

Microsoft's own tooling referenced: Microsoft 365 Assessment Tool (classic pages module), Purview audit events `ClassicPageCreated`, `ClassicPageEdited`, `ClassicPageViewed`, PnP page transformation, and the open-source SharePoint Page Migration Agent (preview).

Note (documentation inconsistency, recorded not resolved): for new tenants the Learn page says users "can no longer create new classic pages" in one place and "read-only by default" in the FAQ. Our reports say "blocked for creation and editing".

**What this means for the product:** classic pages keep working as read-only pages after 1 October 2028, but script web parts on them stop being editable and custom script cannot be re-enabled. The commercial driver is editability and script, not data loss. Reports must not say content will be deleted.

## F-02 HTML pages in SharePoint (MC1479517, roadmap 569208)

**VERIFIED** - https://support.microsoft.com/en-us/sharepoint/create-edit-publish-html-pages (read 2026-12-04); https://techcommunity.microsoft.com/blog/spblog/publish-rich-and-interactive-content-with-html-pages-in-sharepoint/4565918 (post 2026-10-22, replies to 2026-11-10, read 2026-12-04).

- .html files stored in the **Site Pages** library; non-HTML assets go to Site Assets. VERIFIED.
- Rendered in a **sandboxed iframe**, separate from the SharePoint header, footer and navigation, with Content Security Policy isolation. VERIFIED.
- **10 MB** maximum HTML file size, excluding supporting images and video. VERIFIED.
- Inline JavaScript in the same file works. VERIFIED.
- Only **Chart.js, Mermaid, React, Fluent UI and Babylon** from a Microsoft-managed CDN; "Other CDN-hosted libraries aren't supported." VERIFIED. **UNVERIFIED:** the exact CDN host names and URL patterns are not published on the page. Risk: we cannot distinguish a Microsoft-managed CDN URL from a public CDN URL with certainty. Mitigation: `microsoft-cdn-supported` is assigned only to the five named libraries on Microsoft-owned hosts listed in `src/engine/scan/html` config, every other script host is `blocked-other`, and the rule set is configurable. To confirm on a live tenant (LIVE-RUN-COMMANDS step L-6).
- "SharePoint blocks arbitrary fetch requests and outbound API calls from HTML pages." VERIFIED.
- "The sandbox can't access the browser localStorage." VERIFIED.
- Live data from SharePoint **lists and Excel**: VERIFIED on the support page. **CSV**: PARTLY VERIFIED, stated by a third-party summary of MC1479517 (tenantcraft.ca) but not on the support page. Risk: low; we treat CSV like Excel and label it.
- External links: same site, tenant, or another tenant work; other domains need the site's **HTML Field Security** allow list (Site settings > HTML Field Security). VERIFIED.
- **"Allow HTML files"** is a per-site setting on the Site Pages library (File types); no tenant switch; disabling hides +New > HTML. Microsoft (2026-11-10 reply): "currently no plans to move the setting location" and no Microsoft script to check the toggle. VERIFIED.
- Uploaded HTML does **not** inherit site branding; Copilot-created pages use the site theme and font. VERIFIED.
- Feature detection: `Get-PnPFeature` shows **HtmlPages**, ID **b35f1374-dbc0-454a-973c-2a0ab62d5afa**, when enabled. VERIFIED (support page and blog).
- Licensing: Copilot licence only for Copilot authoring; upload, edit, publish and view need none. VERIFIED.
- Rollout: GA "mid-November to late December 2026" per MC1479517 as quoted by third parties (tenantcraft.ca, read 2026-12-04). The Microsoft support page gives no dates. PARTLY VERIFIED.
- **Identification via REST / Graph / Search: UNVERIFIED.** No Microsoft page documents a content type, page property or managed property for HTML pages. Working assumption: an HTML page is a list item in the Site Pages library (list template 119) whose `File_x0020_Type` is `html` (or `htm`), and in Search `FileExtension:html` with a path in `/SitePages/`. Author and editor are the standard `Author` and `Editor` fields (Search: `Author`, `EditorOWSUSER`, `ModifiedBy`). Risk: Microsoft may add a dedicated content type; the scanner records the content type id it sees so a later version can key on it. To confirm live (step L-5).
- **Whether HTML pages have reached the test tenant: UNVERIFIED.** We do not run anything against the tenant. Read-only check for Bob: LIVE-RUN-COMMANDS step L-1 (`Get-PnPFeature -Identity b35f1374-dbc0-454a-973c-2a0ab62d5afa -Scope Web`).
- Not supported in HTML pages (support page): co-authoring, private drafts, comments, save as template, mobile editing, inline Office/PDF display.

## F-03 SPFx version and toolchain

**VERIFIED** - https://learn.microsoft.com/sharepoint/dev/spfx/release-1.24.2 and https://learn.microsoft.com/en-us/sharepoint/dev/spfx/compatibility (read 2026-12-04); npm registry `@microsoft/generator-sharepoint` dist-tag latest = 1.24.2 (checked 2026-12-04).

- Current GA: **SPFx 1.24.2** (released 2026-11-20, maintenance fix for React 18 dependency conflicts). The compatibility page still "recommends 1.24.1 for new projects"; 1.24.2 supersedes it with fixes only, so we use 1.24.2 (D-002).
- Node.js: **v22 (>= 22.14.0), v24, v26**; Node 26 LTS recommended. Scaffold `engines` field confirms. Our build machine used Node 22.23.
- TypeScript **v5.8** (scaffold `~5.8.0`). React **18.3.1** exactly (pin with `--save-exact`).
- Toolchain: **Heft** from SPFx 1.22 onward (gulp is legacy, 1.0 to 1.21.1). Commands: `npm run build` (heft test + package-solution), `npm run start` (heft start).
- Fluent UI: the compatibility page names no version. The 1.24.2 generator scaffolds **@fluentui/react ^8.106.4** (Fluent UI v8). We use v8 (D-003).
- SharePoint Online only; SPFx 1.22+ is not supported on SharePoint Server.
- Tenant-wide deployment: `skipFeatureDeployment: true` in `config/package-solution.json` (generator option used). Doc: https://learn.microsoft.com/sharepoint/dev/spfx/tenant-scoped-deployment (search result, read 2026-12-04).
- API permission requests: declared in `webApiPermissionRequests` in package-solution.json; approved in SharePoint admin center > **API access**; granted to the **"SharePoint Online Client Extensibility Web Application Principal"**; **Global Administrator** needed to approve Microsoft Graph scopes; approvals are organisation-wide unless the solution is isolated; cmdlets `Get-SPOTenantServicePrincipalPermissionRequests`, `Approve-SPOTenantServicePrincipalPermissionRequest`, `Deny-SPOTenantServicePrincipalPermissionRequest`, `Revoke-SPOTenantServicePrincipalPermission`. VERIFIED - https://learn.microsoft.com/sharepoint/api-access (read 2026-12-04).

## F-04 Enumeration, detection and limits

### Site collections
- **Graph `sites/getAllSites` supports application permissions only** (Sites.Read.All); delegated is "Not supported". VERIFIED - https://learn.microsoft.com/en-us/graph/api/site-getallsites (read 2026-12-04). **Consequence (architecture):** an SPFx web part runs with **delegated** permissions only, so it cannot use getAllSites. Tenant-wide discovery from SPFx must use SharePoint Search (`contentclass:STS_Site`, `contentclass:STS_Web` for subwebs), which is **security-trimmed to the signed-in user**. Recorded as D-008.
- Search REST: `/_api/search/query` (GET) and `/_api/search/postquery` (POST); `StartRow` max **50,000**; `TrimDuplicates` defaults to true (we set false for inventory); JSON via `accept: application/json;odata=nometadata`; managed properties must be retrievable. VERIFIED - https://learn.microsoft.com/sharepoint/dev/general-development/sharepoint-search-rest-api-overview (read 2026-12-04). Paging beyond 50,000 uses `IndexDocId` sorting ("Pagination for large result sets"); implemented in LiveProvider as the continuation strategy.
- **Security trimming:** search only returns what the running user can read. Not explicitly stated on that page; it is standard SharePoint search behaviour. UNVERIFIED on the page read; risk: none for correctness (we assume trimming, the conservative case).
- **Index lag and NoCrawl:** content appears in search only after crawl (minutes, sometimes longer); sites, libraries or lists set to not appear in search results (NoCrawl) are absent from search. Source: https://learn.microsoft.com/sharepoint/make-site-content-searchable (search result, not fully read). PARTLY VERIFIED. Mitigation: search is used only for candidates (A4); configured sites are always enumerated by REST, and every report states these limits (A5).
- Admin-level enumeration: SharePoint admin `Tenant` API (`/_api/Microsoft.Online.SharePoint.TenantAdministration.Tenant/...` on the -admin host) needs the SharePoint Administrator role and is reached from the admin host; not used in Round 1 (cross-host call from a content site page, admin role required). UNVERIFIED for SPFx use; deferred (BACKLOG B-07).

### Classic page types
**VERIFIED** from PnP Framework source, `src/lib/PnP.Framework/Modernization/Extensions/ListItemExtensions.cs` and `Constants.cs` (github.com/pnp/pnpframework, dev branch, read 2026-12-04). Detection order used by Microsoft's PnP page transformation and the assessment tool:
1. `HTML_x0020_File_x0020_Type` = `SharePoint.WebPartPage.Document` -> **WebPartPage**
2. `WikiField` present and non-empty -> **WikiPage**
3. `Body` present and non-empty -> **BlogPage**
4. `ClientSideApplicationId` = `b6917cb1-93a0-4b97-a84d-7cf49975d4ec` -> modern page (not classic)
5. fields `PublishingRollupImage` and `Audience` exist -> **PublishingPage** (layout from `PublishingPageLayout` URL/description)
6. `WikiField` exists (even empty) -> **WikiPage**
7. `File_x0020_Type` = `pointpub` -> **DelveBlogPage**
8. otherwise -> **AspxPage**

Content type ids: modern page `0x0101009D1CB255DA76424F860D91F20E6C4118`; page layout base `0x01010007FF3E057FA8AB4AA42FCB67B453FFC1` (VERIFIED, same source). Wiki page `0x010108`, Web Part Page `0x01010901`, publishing Page `0x010100C568DB52D9D0A14D9B2FDCC96666E9F2...` and blog Post `0x0110`: UNVERIFIED (well-known values, not re-read); used only as secondary signals after the field rules above.
Assessment tool page types `WikiPage`, `WebPartPage`, `PublishingPage`, `BlogPage`, `ASPXPage`, `DelveBlogPage` (Delve blog excluded from counts): VERIFIED - https://learn.microsoft.com/en-us/sharepoint/dev/transform/assessment-tool-classic-pages.
OOB publishing layouts (ArticleLeft, ArticleLinks, ArticleRight, BlankWebPartPage, ProjectPage, WelcomeLinks, PageFromDocLayout, WelcomeSplash, EnterpriseWiki, ...): VERIFIED (PnP Constants.cs).

### Web parts on classic pages
- REST: `/_api/web/GetFileByServerRelativePath(decodedurl='...')/GetLimitedWebPartManager(scope=1)/WebParts?$expand=WebPart/Properties` returns web part definitions and a property bag. UNVERIFIED on Learn in this session (well-known endpoint used by PnPjs). Risk: Script Editor `Content` may not be exposed in the property bag. Mitigation: the classic scanner also reads the stored page file (`$value`) and the `WikiField` HTML and parses them inertly with DOMParser to find embedded Script Editor / Content Editor markup and inline `<script>`. Live check: step L-7.
- Wiki pages embed web parts inline (`ms-rte-wpbox` placeholders referencing web part ids) in `WikiField`. Known PnP behaviour; UNVERIFIED here.

### Custom script setting per site (DenyAddAndCustomizePages)
**VERIFIED** - https://learn.microsoft.com/sharepoint/allow-or-prevent-custom-script (read 2026-12-04):
- Custom script blocked by default on admin-created sites, `New-SPOSite`, OneDrive, modern team and communication sites and the root site.
- Allow per site: `Set-SPOSite <url> -DenyAddAndCustomizePages 0` or PnP `Set-PnPSite -Identity <url> -NoScriptSite:$false`.
- **Changes to allow custom script reset to Not allowed within 24 hours.** (Important for the seeding script: seed within 24 hours of enabling.)
- When blocked: Script Editor and Content Editor web parts unavailable; new custom actions denied; .aspx/.ascx/.master/.htc/.jar/.swf/.xap/.xsf/.asmx cannot be uploaded; SPFx parts with `requiresCustomScript: true` hidden. JS Link not mentioned (UNVERIFIED).
- Reading the state without admin rights: no documented REST property on a content site. Heuristic used by PnP (`IsNoScriptSite`): a site owner lacking `AddAndCustomizePages` in effective permissions means NoScript. Recorded as `source: 'effective-permissions'`; authoritative only via the admin API (`source: 'tenant-admin'`). Risk: for non-owners the state is `unknown`; reports say so.

### Throttling
Honour `Retry-After` on HTTP 429 and 503, back off exponentially otherwise, decorate traffic with a User-Agent. Source: https://learn.microsoft.com/sharepoint/dev/general-development/how-to-avoid-getting-throttled-or-blocked-in-sharepoint-online (search result, read 2026-12-04; content consistent with long-standing guidance). PARTLY VERIFIED. Note: browser `fetch` cannot set the `User-Agent` header; SPFx calls inherit the browser's agent (D-010).

## F-05 Coverage limits of an admin-context SPFx scan (summary for reports)

1. The scan runs **as the signed-in user** (delegated). A SharePoint administrator is not automatically a member of every site; sites where the user has no access are recorded as `access-denied`, never silently dropped.
2. Search discovery is security-trimmed, subject to index lag, and excludes NoCrawl sites, libraries and lists. Tenant-wide mode therefore cannot promise completeness; every report says so.
3. Microsoft Graph tenant-wide enumeration (`getAllSites`) is application-only and unavailable to SPFx.
4. Custom script state is authoritative only for site owners (heuristic) or administrators (admin API, deferred).
5. Script Editor content may be partially exposed through REST; content analysis is best effort and labelled.

## F-06 PnP.PowerShell cmdlets used by scripts/SEED-TEST-SITE.ps1

**VERIFIED** from the PnP.PowerShell documentation source (github.com/pnp/powershell, `documentation/*.md`, dev branch, read 2026-12-04):
`Connect-PnPOnline -Interactive -ClientId` (own Entra app registration required since 9 September 2024; `Register-PnPEntraIDApp`), `New-PnPTenantSite -Title -Url -Owner -Template -TimeZone -Wait` (TimeZone required), `New-PnPWeb -Title -Url -Template`, `Set-PnPSite -Identity -NoScriptSite` (switch; alias `DenyAndAddCustomizePages`), `Enable-PnPFeature -Identity -Scope -Force`, `Get-PnPFeature`, `Add-PnPWikiPage -ServerRelativePageUrl -Layout|-Content`, `Add-PnPWebPartToWikiPage -ServerRelativePageUrl -Xml -Row -Column`, `Add-PnPWebPartToWebPartPage -ServerRelativePageUrl -Xml -ZoneId -ZoneIndex`, `Add-PnPPublishingPage -PageName -PageTemplateName -Title -Publish`, `Add-PnPFile -Path|-Content -Folder`, `Add-PnPListItem`, `Get-PnPTenantSite`. PnP cmdlets do not implement `-WhatIf` themselves; the script implements `SupportsShouldProcess` and wraps every write in `$PSCmdlet.ShouldProcess` (D-012).
`New-PnPSite` creates only modern sites (`CommunicationSite`, `TeamSite`, `TeamSiteWithoutMicrosoft365Group`); classic templates need `New-PnPTenantSite`. VERIFIED (pnp.github.io/powershell/cmdlets/New-PnPSite, read 2026-12-04).
Publishing features: Site `f6924d36-2fa8-4f0b-b16d-06b7250180fa` (SharePoint Server Publishing Infrastructure), Web `94c94ca6-b32f-4da9-a9e3-1f3d343d7ecb` (SharePoint Server Publishing). UNVERIFIED in this session (well-known ids). Publishing activation is blocked from 1 March 2027 (F-01): the script refuses the publishing step on or after that date.

Which classic templates are still creatable today (2026-12-04): all, including publishing (blocked from 2027-03-01). After 2027-03-01 the ten templates in F-01 cannot be created; STS#0 (classic team site), BLOG#0 and wiki/web part page creation remain possible on existing tenants until 2028-10-01, subject to custom script for script web parts. STS#0 and BLOG#0 creatability is not explicitly listed by Microsoft (UNVERIFIED); the script checks `Get-PnPWebTemplates`-style failures and reports them.
