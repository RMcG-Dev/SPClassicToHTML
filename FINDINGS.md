# FINDINGS

Phase 0.1 research for Classic to HTML Pages. Round 1: F-01 to F-06 (read 2026-12-04). Round 2: F-07 to F-13 (read 2026-12-05), plus the Round 2 notes added to F-02 below. Every fact is marked **VERIFIED** (source URL and the date it was read) or **UNVERIFIED** (with the risk of building on it). All sources were read on **2026-12-04** unless stated otherwise.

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
- **Round 2 update (2026-12-05, see F-10):** no CDN URL is published anywhere, and Microsoft's own sharepoint-html repository says HTML pages use no `<script src>` and no CDN; observers report a `ka-lib-manifest` JSON block through which SharePoint injects fixed library versions. The `microsoft-cdn-supported` origin class can therefore match no known URL; it is kept (configurable) and Round 2 adds manifest detection (D-043). LIVE-RESULTS-R1.md does not exist yet, so every live-dependent Round 2 assumption is a capability probe with a fallback.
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

---

# Round 2 research (Phase 0.1, read 2026-12-05)

No LIVE-RESULTS-R1.md exists in the repository, so nothing below is confirmed on the owner's tenant. Each live-dependent item names its capability probe (LIVE-RUN-COMMANDS.txt, Round 2 section) and its fallback.

## F-07 Modern page creation through SharePoint REST (delegated, SPHttpClient)

### Is `/_api/sitepages/pages` documented by Microsoft?
- **UNVERIFIED as official documentation.** No Microsoft Learn page documenting the `SP.Publishing.SitePage` REST endpoints (`/_api/sitepages/pages`, `checkoutpage`, `savepage`, `publish`, `promoteToNews`) was found. Searches return only the Microsoft Graph `sitePage` API. Microsoft's own documented route is Graph (below). Risk: the endpoint is the one the modern page editor itself uses and is relied on by PnPjs, PnP Core SDK and CLI for Microsoft 365, so it is stable in practice, but Microsoft can change it without notice. Fallback: wrap all calls in one `PageWriter` adapter so Graph can be swapped in; add a contract test against recorded responses.
- **VERIFIED (PnP source)** - exact calls in PnPjs `packages/sp/clientside-pages/types.ts` (github.com/pnp/pnpjs, branch `version-4`, read 2026-12-05):
  - Create: `POST _api/sitepages/pages` body `{ PageLayoutType, PromotedState }` (`PageLayoutType` one of `"Article" | "Home" | "SingleWebPartAppPage" | "RepostPage"`; `PromotedState` 0 = not promoted, 1 = promote on publish, 2 = promoted). The comment in source says: "at this point a checked-out page with a junk filename will be created."
  - Load: `GET _api/sitepages/pages({itemId})`.
  - Check out: `POST _api/sitepages/pages({id})/checkoutpage` (only if `IsPageCheckedOutToCurrentUser` is false).
  - Save: `POST _api/sitepages/pages({id})/savepage` with header `if-match: *` and body `{ AuthorByline, CanvasContent1, Description, LayoutWebpartsContent, Title, TopicHeader, BannerImageUrl }`. **Note:** PnPjs v4 uses `savepage`, **not** `SavePageAsDraft`. `SavePageAsDraft` appears in browser traces of the page editor but is not used by PnPjs v4 and is not documented: **UNVERIFIED**. Use `savepage` (well-trodden) unless a live probe shows a difference.
  - Publish: `POST _api/sitepages/pages({id})/publish`. Discard: `.../discardPage`. Schedule: `.../SchedulePublish` body `{ sitePage: { PublishStartDate } }`.
  - Promote to news: `POST _api/sitepages/pages({id})/promoteToNews` (PnPjs publishes first if the page was never published, per its bug #858 note). Demote is commented out in PnPjs.
  - Pages library bootstrap: `GET /_api/lists/EnsureClientRenderedSitePagesLibrary` (a write-capable "ensure" call; avoid, the library exists on any site with modern pages).

### File name selection and collisions
- **VERIFIED (PnP source):** PnPjs `CreateClientsidePage` strips `.aspx`, creates the page (junk name), then sets `title = pageName` and calls `save(false)`; the server derives the file name from the Title on that first save, after which PnPjs sets the real title and the caller saves again. So the file name is **not** passed explicitly; it is inferred server-side from the first saved title.
- **UNVERIFIED:** what the server does when the derived name already exists (fail vs auto-suffix such as `name(1).aspx`). The PnPjs docs (pnp.github.io/pnpjs/sp/clientside-pages) are silent. Risk: silent auto-rename, or worse, a future change to overwrite. Mitigation (required anyway by our "never overwrite" rule): (1) GET `/_api/web/GetFileByServerRelativePath(decodedurl='.../SitePages/<name>.aspx')?$select=Exists` (404 or `Exists:false` = free) before creating; (2) after the first save, re-read `FileName` from `GET _api/sitepages/pages({id})` and, if it differs from the expected name, stop, leave the draft for review (do not save content) and report it. Live probe for the owner: create two drafts with the same title in a test site and record the second `FileName` (WRITE, test site only).
- Alternative with an explicit file name: `POST .../Files/AddTemplateFile(urlOfFile='...',templateFileType=3)` - PnP Core SDK creates modern pages this way (`Page.cs`, read 2026-12-05) and notes the server "can alter the page name (# is replaced by -)". `templateFileType` 0-2 are documented in the legacy REST reference (learn.microsoft.com/previous-versions/office/developer/sharepoint-rest-reference/dn450841(v=office.15)); value 3 (ClientSidePage) is **UNVERIFIED** on Learn. PnP Core treats an existing page as "update existing" (that is, overwrite), so if this route is used, the existence check is mandatory.

### Microsoft Graph alternative
- **VERIFIED** - https://learn.microsoft.com/en-us/graph/api/sitepage-create: `POST /sites/{site-id}/pages` with `@odata.type #microsoft.graph.sitePage`, `name` ("test.aspx"), `title`, `pageLayout` ("article"), `titleArea`, `canvasLayout.horizontalSections[].columns[].webparts[]`. The example uses layout `oneThirdRightColumn` with column widths 8 and 4; a text web part is `{ id, innerHtml }`; the Image part has `webPartType: d1d91016-032f-456d-98a4-721247c305e8`. Duplicate-name behaviour is not documented.
- **VERIFIED** - https://learn.microsoft.com/en-us/graph/api/sitepage-create-webpart: permissions **Sites.ReadWrite.All** (delegated and application; no lower scope). PARTLY VERIFIED that page create needs the same: the create page did not render its permissions table. **Consequence:** Graph needs a tenant-wide write scope approved by a Global Administrator (F-03). REST via SPHttpClient needs no Entra permission and is limited to the user's own rights. Choice: REST (lowest privilege, matches A7).

### CanvasContent1 shape (VERIFIED from PnPjs source unless noted)
- `CanvasContent1` is a JSON **string** of an array of controls.
- Text: `{ controlType: 4, displayMode: 2, id, anchorComponentId, editorType: "CKEditor", emphasis: {}, innerHTML: "<p>..</p>", position: {...} }`. No web part id.
- Web part: `{ controlType: 3, displayMode: 2, id, webPartId: "<guid>", webPartData: { id, instanceId, title, description, dataVersion, properties, serverProcessedContent: { htmlStrings, searchablePlainTexts, imageSources, links } }, emphasis: {}, reservedHeight, reservedWidth, position: {...} }`.
- Page settings slice: `{ controlType: 0, pageSettingsSlice: { isDefaultDescription, isDefaultThumbnail } }`.
- `position`: `{ zoneIndex, sectionIndex, controlIndex, sectionFactor, layoutIndex }`; `layoutIndex` 1 = normal section, 2 = vertical section. An empty column is a control with only `position` (and `displayMode`, `emphasis`).
- `sectionFactor` (`CanvasColumnFactor`): `0 | 2 | 4 | 6 | 8 | 12`; 0 = full width. Layouts: one column 12; two columns 6+6; three columns 4+4+4; one-third left 4+8; one-third right 8+4. PnP Core `CanvasSectionTemplate` also lists vertical-section variants and `OneColumnFullWidth` ("only works for communication sites ... with image or hero web parts"). The "flexible" section layout is newer and its JSON is **UNVERIFIED**; do not generate it.
- Emphasis: section background is `emphasis: { zoneEmphasis: 0..3 }` on each control in the zone (0 none, 1 neutral, 2 soft, 3 strong; PnP names None/Neutral/Soft/Strong, per the publishing mapping doc in F-09).
- `LayoutWebpartsContent`: JSON string holding the title area (page header) web part. PnPjs reads and writes it as `ILayoutPartsContent[]`.

### Well-known web part IDs

| Web part | ID | Documented by Microsoft? |
|---|---|---|
| Text | none, `controlType: 4` | Graph example shows `{id, innerHtml}`; REST JSON shape from PnP source only |
| Image | `d1d91016-032f-456d-98a4-721247c305e8` | **VERIFIED** (Graph supported list) |
| Quick Links | `c70391ea-0b10-4ee9-b2b4-006d3fcad0cd` | **VERIFIED** (Graph) |
| Divider | `2161a1c6-db61-4731-b97c-3cdb303f7cbb` | **VERIFIED** (Graph) |
| Spacer | `8654b779-4886-46d4-8ffb-b5ed960ee986` | **VERIFIED** (Graph) |
| Button / Call to action | `0f087d7f-520e-42b7-89c0-496aaf979d58` / `df8e44e7-edd5-46d5-90da-aca1539313b8` | **VERIFIED** (Graph) |
| Image gallery / Document embed (File viewer) / Link preview / People / YouTube / Bing Maps / Org chart / Title area | `af8be689-...`, `b7dd04e1-19ce-4b24-9132-b60a1c2b910d`, `6410b3b6-...`, `7f718435-ee4d-431c-bdbf-9c4ff326f46e`, `544dd15b-...`, `e377ea37-...`, `e84a8ca2-...`, `cbe7b0a9-3504-44dd-a3a3-0e5cacd07788` | **VERIFIED** (Graph) |
| List **and** Document library | `f92bf067-bc19-489e-a556-7fe95f508720` (same part; `properties.isDocumentLibrary` true/false) | PnP source only (PnP Core `DefaultWebPart.List`; PnP Framework `webpartmapping.xml`) |
| Embed | `490d7c76-1824-45b2-9de3-676421c997fa` | PnP source only (`ContentEmbed`) |
| Hero | `c4bd7b2f-7b6e-4599-8485-16504575f590` | PnP source only |
| Highlighted content / News / Events / Page properties | `daf0b71c-6de8-4ef7-b511-faae7c388708` / `8c88f208-6c77-4bdb-86a0-0c47b4316588` / `20745d7d-8581-4a6c-bf26-68279bc123fc` / `cf91cf5d-ac23-4a7a-9dbc-cd9ea2a4e859` | PnP source only |

Sources: Graph table of 14 supported `standardWebPart` types at https://learn.microsoft.com/en-us/graph/api/sitepage-create-webpart ("Attempting to add unsupported web parts will result in a failure or exception"); PnP Core SDK `src/sdk/PnP.Core/Model/SharePoint/Pages/Internal/Page.cs` (`DefaultWebPart` to ID map, github.com/pnp/pnpcore `dev`). **Property schemas** (`webPartData.properties`) for any web part are **not documented by Microsoft** (the Graph `standardWebPart` and `webPartData` pages list only generic properties). Templates in PnP Framework `Modernization/webpartmapping.xml` (List: `isDocumentLibrary, selectedListId, listTitle, selectedListUrl, webRelativeListUrl, webpartHeightKey, selectedViewId, selectedFolderPath, hideCommandBar`) are the best available reference. Recommendation: Round 2 emits only Text (controlType 4) plus List, Image and Quick Links with property sets copied from PnP mappings, and a golden-file test for each.

---

## F-08 Setting Author, Editor, Created, Modified on a created page

- **VERIFIED** - `ValidateUpdateListItem(formValues, bNewDocumentUpdate, checkInComment)` exists. MS-CSOMSPT: "Validates and sets the values of the specified collection of fields ... and, if successfully validated, commits all changes"; `bNewDocumentUpdate` "Specifies whether the list item is a document being updated after upload"; `checkInComment` applies only when checked out. https://learn.microsoft.com/en-us/openspecs/sharepoint_protocols/ms-csomspt/652ab52f-8f47-4eec-95fd-743af5ee38cc. The spec does **not** say that system fields can be set, and it does not say which permission is needed.
- **PARTLY VERIFIED** - REST form: `POST {web}/_api/web/lists('{id}')/items({itemId})/ValidateUpdateListItem()` body `{ formValues: [{FieldName:'Author', FieldValue:"[{'Key':'i:0#.f|membership|user@...'}]"}, {FieldName:'Created', FieldValue:'<date in the web locale>'} ...], bNewDocumentUpdate: true }`. Microsoft Q&A (https://learn.microsoft.com/en-us/answers/questions/293328, moderator answers 2021-03) reports **inconsistent results**: it worked on a classic team site but **failed silently (HTTP 200) on a modern group site**, and a 2022 reply says Author did not change in a document library. A Microsoft Support engineer's techcommunity post (2020) covers this method for on-premises only; we could not read the body (proxy blocked).
- **VERIFIED** that Microsoft's own PnP tooling can keep the original author and dates: `ConvertTo-PnPPage -KeepPageCreationModificationInformation` "retains the original author, editor, and created and modified information" (https://learn.microsoft.com/en-us/sharepoint/dev/transform/modernize-blogs). **VERIFIED (source)** that it does this with CSOM `ListItem.UpdateOverwriteVersion()` after setting all four fields ("All 4 fields have to be set!"), in PnP Framework `Modernization/Transform/BasePageTransformator.cs`, not with ValidateUpdateListItem. `UpdateOverwriteVersion` has no documented REST equivalent (UNVERIFIED).
- **VERIFIED** limit: "when pages are promoted as news or published during transformation, the Editor field is set to the account running the transformation" (https://learn.microsoft.com/en-us/sharepoint/dev/transform/modernize-userinterface-site-pages-model-publishing). So any metadata write must come **after** publish and promote, and a later publish resets Editor and Modified.
- **UNVERIFIED** - required permission. Working assumption: Edit items (Contribute) on Site Pages for Editor and Modified; setting Author and Created may need more, or may be silently ignored. No Microsoft page states it. App-only versus delegated differences are not documented.
- **Recommendation:** treat preserving the original author and dates as **best effort**. Write a page property (for example, "Originally created by ... on ...") in page content or a custom column, which is always possible. Attempt ValidateUpdateListItem only as an opt-in step, then **re-read** the four fields and record "preserved / not preserved" per page in the report (A5 honesty). Author names are personal data (A10). Live probe (WRITE, test site): on one draft page, run ValidateUpdateListItem with `bNewDocumentUpdate:true` as a site member (Contribute) and as an owner; GET `Author/Title,Editor/Title,Created,Modified` afterwards.

---

## F-09 Mapping rules from PnP page transformation (Microsoft Learn)

**VERIFIED** - https://learn.microsoft.com/en-us/sharepoint/dev/transform/modernize-userinterface-site-pages-webparts (updated 2023-02-23):
- XsltListView / ListView: document library to **Library**, list or issue list to **List**, calendar to **Events**; task list, discussion board and survey become a Text part explaining they could not be mapped. The engine tries to keep the view.
- ContentEditor: link to an .aspx file becomes **Embed**; other file links and content without JavaScript become **Text**; content with script becomes the community Script Editor (if configured) or a Text part saying it could not be mapped.
- ScriptEditor and SimpleForm: **not transformed** ("no OOB modern script editor ... because embedded script carries security risks"); Text placeholder by default; community script editor (`3a328f0a-99c4-4b28-95ab-fe0847f657a3`) only if `UseCommunityScriptEditor=true`.
- Image to **Image**; SiteFeed to **News**; ClientSideWebPart (SPFx) and ClientWebPart (add-in) kept as they are; Media to **File viewer**; ContentByQuery, ContentBySearch and ResultScript to **Highlighted content**; ExcelWebRenderer and VisioWebAccess to **File viewer**; PageViewer to **Embed**; PictureLibrarySlideshow to **Image gallery**; SummaryLink to **Quick Links** (default) or Text HTML; ContactFieldControl to **People**; UserDocs to Highlighted content.
- **Removed** (Text part explains why): XmlWebPart, DataFormWebPart, WikiContentWebpart, Silverlight, Members. **Removed silently**: InfoPath BrowserForm, GettingStarted, SPUserCode (sandbox), TableOfContents.
- Any other web part: Text part "Web part xxx was not transformed."
- The full model (about 90 classic types) is in PnP Framework `src/lib/PnP.Framework/Modernization/webpartmapping.xml` (VERIFIED, read 2026-12-05); targets used: List, Image, ImageGallery, QuickLinks, ContentEmbed, DocumentEmbed, ContentRollup, Events, News, People, PageFields, Spacer, ClientWebPart, Custom.

**VERIFIED** layouts - https://learn.microsoft.com/en-us/sharepoint/dev/transform/modernize-userinterface-site-pages-layout (read via the ja-jp locale, updated 2023-04-08):
- Wiki: 1 col to One column; 2 cols to Two column; 2 cols left to Two column left; header + 2 cols to One + Two; header + 2 cols + footer to One + Two + One; 3 cols to Three; header + 3 cols to One + Three; header + 3 cols + footer to One + Three + One. Custom to One column (default).
- Web part page: Full page vertical to One column; header, left column, body to One + Two column left; header, right column, body to One + Two column right; header, footer, 3 cols (also 3 cols 4 rows, 4 cols) to One + Three + One; left or right column, header, footer, top row to One + One + Three + One. A header or footer becomes its own one-column section.
- Publishing pages: rows and columns are built from web part positions (`PageLayoutTemplate="AutoDetect"` by default).
- Wiki text is split into one or more text parts at embedded web parts (VERIFIED, modernize-userinterface-site-pages-model).

**VERIFIED** publishing - https://learn.microsoft.com/en-us/sharepoint/dev/transform/modernize-userinterface-site-pages-model-publishing ("as of June 2019 version", updated 2023-02-23): a page layout mapping (`PageLayout`, `SectionEmphasis`, `Header` with `FullWidthImage|ColorBlock|CutInShape|NoImage`, defaults `PublishingRollupImage` to banner, `ArticleByLine` to topic header, `PublishingContact` to authors; `MetaData` fields to `TargetFieldName` with optional Page Properties web part; `WebParts` fields such as `PublishingPageContent` to `WikiTextPart`, image fields to `WikiImagePart`, SummaryLinks to Quick Links, each with Row, Column and Order; `WebPartZones`; `FixedWebParts` declared by hand). OOB layouts have built-in mappings; custom layouts need `Export-PnPPageMapping`, otherwise "all content ends up in one section and column". Functions do not work on taxonomy fields. Columns 1-3 (4 with a vertical column).

**VERIFIED** blogs - https://learn.microsoft.com/en-us/sharepoint/dev/transform/modernize-blogs: posts become modern pages in a **separate modern communication site** (`-TargetWebUrl`), optionally news (`-PostAsNews`), author in header (`-SetAuthorInPageHeader`), metadata only where the same fields exist (`PostCategory` should be a multi-choice column). Comments are not mentioned (treat as not migrated).

**VERIFIED** scope caveats - https://learn.microsoft.com/en-us/sharepoint/dev/transform/modernize-userinterface-site-pages (updated 2026-07-30): wave scripts accept only Wiki and Web Part pages in `SitePages`; publishing, blog and home pages "require separate advanced procedures"; the engine "doesn't have a Microsoft support SLA"; `MappingPercentage=100` "doesn't guarantee successful transformation"; an error-free page "can be blank or incomplete"; the first wave should not use `-Overwrite`. These fit our dry-run-first plan.

---

## F-10 HTML pages: data access, libraries, guidance

- **VERIFIED** (support page, metadata updated 2026-12-03): live data from lists and Excel is supported; "Doesn't support arbitrary fetch requests and outbound API calls"; "The sandbox doesn't support cross-tenant communication"; branding "cannot be automatically pulled from the SharePoint brand center" nor the organisation asset library. The support page documents **no** data API, CDN URL or host name. https://support.microsoft.com/en-us/sharepoint/create-edit-publish-html-pages. (The techcommunity blog body could not be read by our tools; F-02 already summarises it.)
- **VERIFIED (Microsoft open-source repo)** - github.com/SharePoint/sharepoint-html (MIT, "Copyright (c) 2026 Microsoft Corporation", last commit 2026-07-30), `SKILL.md`, `references/contract.md`, `references/live-data.md`:
  - Rendered in `<iframe sandbox="allow-scripts">` (opaque origin) under CSP `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; connect-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`, plus `frame-src 'none'`. The CSP "fails silently".
  - **Data mechanism: a LiveData manifest, no runtime API.** `<script type="application/json" class="ka-livedata-manifest">[ ... ]</script>`. File items: `{ "spItemUrl": ".../_api/v2.0/drives/{driveId}/items/{itemId}", "fileName": "data.csv" }` (fileName picks the `csv` / `xlsx-sheets` / `text` decoder). List items: `{ "kind": "list", "spItemUrl": "list:{webUrl}/{listId}", "webUrl", "listId", "viewId"?, "select": [INTERNAL names] }`. The host fetches server-side **as the viewer** and injects `window.__LD_RESULTS__[spItemUrl] = { format, content (string), error?, errorCode?, warning?, metadata }`; lists arrive as `format:"rows"` with `content` = JSON `{headers, rows}` (up to 100,000 rows). Limits: 32 items per page (over the cap, **all** results are dropped), 50 MB per item. Refresh: `parent.postMessage({type:'ka-html-viewer-refresh'}, '*')` (debounced 5 s) reloads the iframe. "access-denied is sometimes reported as not-found." Treat content as untrusted (use `textContent`).
  - Authoritative, tenant-specific guidance: `https://<host>/_html` (human), `/_html/llms.txt` ("generated from the live viewer source"; "When they disagree, trust /_html/llms.txt"), `/_html/help.json`. The owner should fetch these (READ-ONLY) and we should re-check our templates against them.
- **Libraries / CDN: UNVERIFIED and contradictory.** The support page says Chart.js, Mermaid, React, Fluent UI and Babylon come "from a Microsoft-managed CDN". The Microsoft repo contract says "no `<script src>` ... or CDNs" and CSP has no script host. Independent observation (n8d.at, 2026-10/11; spdenis.com, 2026-10-28; not Microsoft) reports a **library manifest** `<script type="application/json" class="ka-lib-manifest">["chart.js","mermaid","react","fluentui","babylon"]</script>` with SharePoint injecting fixed versions (reported chart.js 2.9.4, mermaid 11.x, react 17.0.1, fluentui 9.x, babylon 4.2.1; version requests ignored; at most six per page; seven more libraries reported in November), and `<script src>` to any CDN or Site Assets being blocked. **No CDN URL is documented anywhere.** Consequences: (1) our F-02 scanner rule `microsoft-cdn-supported` cannot match a real URL; re-classify: any external `<script src>` is `blocked-external`, `ka-lib-manifest` entries are `platform-library` (label UNVERIFIED); (2) templates must not depend on a library manifest or a CDN: inline all code, or use plain SVG/CSS charts; (3) the owner confirms via `/_html/llms.txt` (step to add to LIVE-RUN-COMMANDS, READ-ONLY).
- Theme: Copilot copies theme values as fixed snapshots; `font-src data: blob:` blocks Brand Center fonts (n8d.at, observation; consistent with the CSP above). Templates should carry their own colour tokens, generated at creation from the site theme (F-11).

---

## F-11 Site theme tokens in an SPFx web part

- **VERIFIED** - `ThemeProvider` (`@microsoft/sp-component-base`): `serviceKey`, `tryGetTheme(): IReadonlyTheme | undefined`, `themeChangedEvent: SPEvent<ThemeChangedEventArgs>`, and also `tryGetThemeV2(): Theme | undefined` (Fluent `@fluentui/tokens`, no description). https://learn.microsoft.com/en-us/javascript/api/sp-component-base/themeprovider. Usage with `supportsThemeVariants: true` in the manifest, `serviceScope.consume(ThemeProvider.serviceKey)`, `semanticColors.bodyBackground`: https://learn.microsoft.com/en-us/sharepoint/dev/spfx/web-parts/guidance/supporting-section-backgrounds (updated 2026-10-28; notes the React 18 single-root pattern). `IReadonlyTheme` has `palette`, `semanticColors`, `fonts`, `effects`, `spacing`, `isInverted` (Fluent v8 `ITheme` shape): PARTLY VERIFIED (known type; the property list was not read on Learn this session).
- **VERIFIED** - `"[theme: themePrimary, default: #0078d7]"` tokens in CSS via `@microsoft/load-themed-styles`, plus a documented token table. `window.__themeState__.theme` is mentioned by Microsoft only as a developer-console way to **inspect** the full list (https://learn.microsoft.com/sharepoint/dev/spfx/use-theme-colors-in-your-customizations, 2022-06-29). It is not a supported API: **do not read it in code** (UNVERIFIED stability).
- **VERIFIED** - Theme REST: all `/_api/thememanager/*` samples are **POST**, including `GetTenantThemingOptions` (read). There is no documented GET for the current site theme and no documented response schema. https://learn.microsoft.com/sharepoint/dev/declarative-customization/site-theming/sharepoint-site-theming-rest-api (2026-03-20). **Consequence:** our read-only rule (GET plus search `postquery`) would need a second POST-read exception. Not needed: `ThemeProvider` already gives the effective site and section theme. `/_api/web/GetSiteTheme` was not found in any Microsoft source (UNVERIFIED; do not use). `SP.Utilities.ThemeManager` (JSOM) is legacy and not considered.
- **VERIFIED** - Brand Center fonts in SPFx: CSS custom properties only, `--fontFamilyCustomFont100` to `--fontFamilyCustomFont1700` (body 100-900, headline 1000-1400, title 1500-1700), used as `var(--fontFamilyCustomFont100, var(--fontFamilyBase))`. There is no JavaScript/TypeScript API, and the hosted workbench does not support them. https://learn.microsoft.com/en-us/sharepoint/dev/design/use-brand-center-fonts-in-spfx-components (2026-02-18). To capture a font name for an HTML template, read `getComputedStyle(el).getPropertyValue('--fontFamilyCustomFont...')` at runtime (PARTLY VERIFIED: standard CSS, the variables are documented). Font **files** cannot be used inside HTML pages (F-10, `font-src data: blob:`).
- **Unavailable:** a documented REST GET for the applied site theme; a typed brand-font API; Brand Center colour palettes through any SPFx API (none found).

---

## F-12 Uploading .html to Site Pages; reading "Allow HTML files"; rollback

- **PARTLY VERIFIED** - Upload endpoint. Learn documents `.../Files/add(url='a.txt',overwrite=true)` (https://learn.microsoft.com/en-us/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest, 2026-10-28) and the ResourcePath family, `GetFolderByServerRelativePath(decodedUrl=...)` and `Files/AddStubUsingPath(decodedurl=...)` (https://learn.microsoft.com/en-us/sharepoint/dev/solution-guidance/supporting-and-in-file-and-folder-with-the-resourcepath-api). The REST form `Files/AddUsingPath(decodedurl='x.html',Overwrite=false)` is **not on Learn**. Its CSOM twin `Files.AddUsingPath(path, FileCollectionAddParameters{Overwrite}, stream)` is. PnPjs v4 uses `AddUsingPath(decodedurl='...'[,Overwrite=true][,EnsureUniqueFileName=..][,AutoCheckoutOnInvalidData=true])`, and the **default is Overwrite false** (`packages/sp/files/types.ts`, VERIFIED source). We must never send `EnsureUniqueFileName=true` (it silently renames).
- **PARTLY VERIFIED** - `overwrite=false` on an existing file: the legacy REST reference defines overwrite as "true to overwrite the file if it already exists; otherwise false" without stating the failure. A Microsoft employee answer on Q&A reports **HTTP 400** when the file exists with Overwrite false (https://learn.microsoft.com/en-us/answers/questions/1020782, 2022-09-26). Keep the GET existence check first anyway, and treat any non-2xx as "not created".
- File-type blocking: `.html` is allowed. The Microsoft repo notes `.json`, `.ashx`, `.asmx`, `.soap`, `.svc`, `.xamlx` are blocked (github.com/SharePoint/sharepoint-html `references/api.md`). Whether an upload to Site Pages succeeds while **Allow HTML files** is off (and how it then renders) is **UNVERIFIED**; probe below.
- **"Allow HTML files" readability: UNVERIFIED.** No documented list or web property. Microsoft says there is no script to check the toggle (F-02). No `DisallowedFileExtensions`-style property was found. Risk: we cannot pre-check. Fallback: (1) treat HtmlPages feature `b35f1374-dbc0-454a-973c-2a0ab62d5afa` active (`GET /_api/web/features?$filter=DefinitionId eq guid'...'`) as "may be allowed"; (2) owner probe (READ-ONLY): on a test site, `GET /_api/web/lists/getbytitle('Site Pages')?$select=*` with the toggle on and again off, and diff the JSON (also `/Properties` and `RootFolder/Properties`). If a property changes, record it as UNVERIFIED-observed and read it only for display. Never change it.
- **VERIFIED** - Rollback: `POST .../GetFileByServerRelativePath(...)/recycle()` (legacy REST reference: "Moves the file to the Recycle Bin and returns the identifier of the new Recycle Bin item", returns GUID) and Folder `recycle` likewise (dn450841). List item `recycle()` is used by PnPjs (`packages/sp/items/types.ts`, `spPost(Item(this,"recycle"))`), so it is VERIFIED in source and UNVERIFIED on Learn. Recycling keeps the file restorable for 93 days (standard retention, not re-read: UNVERIFIED). Rollback should only ever recycle items **this tool created** (match the recorded unique id from the create response), never delete.

---

## F-13 Accessibility engine (axe-core)

- **VERIFIED** - Licence **MPL-2.0** (github.com/dequelabs/axe-core `LICENSE`, develop branch; npm `license: MPL-2.0`). Latest **4.14.1** (npm dist-tag `latest`, published 2026-11-16; `next` 4.14.1-canary). The package ships `axe.js`, `axe.min.js` (about 654 KB), `axe.d.ts`, `locales/`, `LICENSE`, and `LICENSE-3RD-PARTY.txt` (MIT components: colorjs.io, core-js-pure, css-selector-parser, doT.js, emoji-regex, es6-promise and others).
- **VERIFIED** - MPL-2.0 obligations for unmodified bundling (LICENSE text): §3.2(a) Executable Form must be accompanied by availability of the Source Code Form and recipients must be told how to get it; §3.3 the Larger Work (our .sppkg) may use our own terms; §3.4 do not remove licence or copyright notices. The axe banner adds: "This entire copyright notice must appear in every copy of this file you distribute or in any file that contains substantial portions of this source code." Copyleft is **file-level**: our own files stay under our licence. Actions: keep the banner (do not let the minifier strip it: preserve `/*!` comments or emit a licence file next to the bundle), ship `THIRD-PARTY-NOTICES` with MPL-2.0 and the 3rd-party MIT texts, and state the exact axe-core version and the upstream source URL (unmodified, so a link to the tagged release meets §3.2(a); keep the tarball in our release artefacts to be safe). Not legal advice: record in DECISIONS.md.
- **VERIFIED (source)** - `axe.source` exists: `axe.source = '(' + axeFunction.toString() + ')(...)'` in `axe.js` (string form for injection), typed in `axe.d.ts`. `axe.run(context, options, cb)` / Promise; options `iframes` (default true), `frameWaitTime` 60000; axe must be loaded **in every frame** and only talks to same-origin frames unless `allowedOrigins` is set in every frame; the default frame messenger is `window.postMessage` (doc/API.md).
- **Important policy finding - VERIFIED (source):** `axe.js` contains `new Function(...)` (doT template compiler, used when locale strings contain doT templates or when `axe.configure` receives function strings; and a `memoizee` helper). CLAUDE.md bans `new Function` in our code. Bundling axe into the web part would ship those code paths in our `.sppkg` and could trip the review test. Most of these paths are not hit with default English messages, but that is UNVERIFIED for every path.
- **Design implication (sandbox without allow-same-origin):** with `sandbox="allow-scripts"` and no `allow-same-origin`, the parent cannot reach `contentDocument`, so axe cannot be injected or run from the parent. axe must be embedded **inside** the `srcdoc` as an inline `<script>` (from `axe.source` or the raw file text), run `axe.run(document, {iframes:false, resultTypes:['violations','incomplete']})` and `parent.postMessage(results, '*')`. The parent accepts only messages where `event.source === iframe.contentWindow` (origin is `"null"`), validates the result schema, caps its size, and escapes every string before display. Further consequences:
  1. CLAUDE.md says "never render or execute scanned HTML". Auditing a page in an iframe renders it. This needs a DECISIONS.md entry. The lowest-risk form: parse with `IHtmlParser`, **remove all `<script>`, `on*` attributes, `javascript:` URLs, `<iframe>`, `<object>`, `<embed>` and `<base>`** before building `srcdoc`, and add a `<meta http-equiv="Content-Security-Policy">` with `default-src 'none'; script-src 'nonce-<random>'; style-src 'unsafe-inline'; img-src data:` so that only our axe script runs and nothing loads from the network. Do not remove the network block to "fix" images; contrast checks on images then report as `incomplete`, and the report says so.
  2. Because scanned scripts are stripped, the audit covers the static DOM only. Pages that build content with JavaScript (common in HTML pages) will be under-audited; the report must say "static audit; dynamic content not evaluated" (A5).
  3. Running axe on a DOMParser document without rendering is not viable (axe needs layout and `getComputedStyle`); rendering in the sandbox is the practical path.
  4. Keeping axe out of the main bundle (load the file text as an asset string and inject it only into the sandbox) keeps `new Function` out of the web part's own execution context. Note that the sandbox CSP must then allow `'unsafe-eval'` or accept that doT paths fail. Whether any Content Security Policy that SharePoint applies to pages hosting SPFx affects this is UNVERIFIED; probe on a real page (the workbench may differ).

---

## Sources (all read 2026-12-05)
Microsoft Learn: graph/api/sitepage-create; graph/api/sitepage-create-webpart; graph/api/resources/standardwebpart; openspecs ms-csomspt 652ab52f; answers/questions/293328 and 1020782; sharepoint/dev/transform/modernize-userinterface-site-pages, -webparts, -layout, -model, -model-publishing, modernize-blogs; javascript/api/sp-component-base/themeprovider; spfx/web-parts/guidance/supporting-section-backgrounds; spfx/use-theme-colors-in-your-customizations; declarative-customization/site-theming/sharepoint-site-theming-rest-api; dev/design/use-brand-center-fonts-in-spfx-components; sp-add-ins/working-with-folders-and-files-with-rest; solution-guidance/supporting-and-in-file-and-folder-with-the-resourcepath-api; previous-versions sharepoint-rest-reference dn450841. Microsoft Support: create-edit-publish-html-pages. Microsoft GitHub: github.com/SharePoint/sharepoint-html. PnP: pnp/pnpjs (version-4) clientside-pages/types.ts, files/types.ts, items/types.ts; pnp.github.io/pnpjs/sp/clientside-pages; pnp/pnpcore Page.cs, CanvasSectionTemplate.cs; pnp/pnpframework webpartmapping.xml, BasePageTransformator.cs. Third party (observation only): n8d.at "Anatomy of SharePoint HTML pages"; spdenis.com parts 1 and 2. axe-core: github.com/dequelabs/axe-core LICENSE, doc/API.md; npm registry axe-core 4.14.1 tarball.

### F-13a Page CSP and the sandbox frame (UNVERIFIED, added at the end of Round 2)
SharePoint Online now enforces a Content Security Policy for script sources (Message center MC1193419; https://learn.microsoft.com/sharepoint/dev/spfx/content-securty-policy-trusted-script-sources). Under the HTML specification a `srcdoc` iframe inherits the embedding page's policy container, so SharePoint's CSP may also apply inside our sandbox frame and block the nonce'd inline axe script and inline template previews. The Chromium check in this session ran outside SharePoint. Fallback already in place: static accessibility and brand rules always run, and the report says when axe did not run. Live check: L-15. If axe is blocked, options for Round 3: serve the audit document from a Blob URL or a packaged asset instead of `srcdoc` (BACKLOG B-31).

---

# Round 3 live verification (2026-12-08)

Checked on the owner's test tenant (the test site and a new seed site) during the Round 3 live steps. Evidence is in LIVE-RESULTS-R1.md and LIVE-RESULTS-R2.md; raw output stays in the owner's local folder.

## Moved from UNVERIFIED to VERIFIED
- **F-02 HTML pages on the tenant: VERIFIED.** Feature HtmlPages (b35f1374-dbc0-454a-973c-2a0ab62d5afa) is active at WEB scope on the test site (L-1d) and on the seed site (L-11c). On a newly created site it arrived asynchronously, some minutes after creation, so a seed run straight after site creation does not see it.
- **F-04 Script Editor content: VERIFIED exposed.** GetLimitedWebPartManager(scope=1) returns the Script Editor's Content property (L-7a), and the live scan found both seeded Script Editor scripts and the Content Editor content link (L-6).
- **F-04 custom script state: VERIFIED readable.** DenyAddAndCustomizePages reads as Enabled on the test site (L-1g); CustomScriptSafeDomains is readable and empty (L-7c, L-11d).
- **F-04 web part page detection: CORRECTED.** A web part page uploaded as a file has an EMPTY HTML_x0020_File_x0020_Type and the plain Document content type (L-7d), so PnP rule 1 misses it. The scanner now also reads `meta:progid="SharePoint.WebPartPage.Document"` from the page directive; the live scan reports both seeded web part pages as Web part page (L-6).
- **F-07 modern page creation with delegated REST: VERIFIED.** The Convert module created two draft modern pages through `/_api/sitepages/pages` as the signed-in user, and reconciliation read them back (L-14). New fact: SharePoint turns spaces in the requested file name into hyphens ("How To Use This Library-modern.aspx" became "How-To-Use-This-Library-modern.aspx").
- **F-12 "Allow HTML files" through REST: VERIFIED not exposed.** Neither the Site Pages list nor its root folder properties expose it (L-11a).
- **F-12 and F-10 how an HTML page is saved: CORRECTED.** The tenant's /_html guidance (L-10) says an HTML page in Site Pages is created with `POST /_api/sitepages/pages` (Name `<x>.html`, the HTML Page content type `0x0101009D1CB255DA76424F860D91F20E6C411800EE3B4FE2C29A4DCDB55229ADEB3DBFE4`) and then saved with `POST /_api/htmlpages/pages(<id>)/save(...)`, UTF-8 with BOM, at most 10 MiB. A document-library upload does not create an HTML page.
- **F-13a page CSP: VERIFIED.** (1) HTML pages run in `<iframe sandbox="allow-scripts">` with `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; ...` (L-10): no external URL of any kind loads, same tenant and Microsoft CDNs included. (2) On a SharePoint page hosting the web part, a sandboxed `srcdoc` frame with its own nonce'd inline script did NOT run (probe on the seed site's control-centre page): the host page's header CSP applies, so the toolkit's axe check cannot run in a `srcdoc` frame there; the static rules still run.
- **F-01 classic publishing on this tenant: OBSERVED.** The tenant already refuses classic publishing feature activation and subsite creation (L-8b), before the 1 March 2027 date in F-01. Treat that date as the latest, not the earliest, a tenant may block it.

## Still UNVERIFIED
- F-08 setting Author, Editor, Created and Modified on a created page (not exercised; B-21).
- How an `.html` file renders in Site Pages with "Allow HTML files" off, and the content type an HTML page carries (L-15b not authorised; no HTML page on either site).
- Publishing pages and blog posts on a live scan (S3, S4, S12 could not be seeded) and HTML page risk on real HTML pages (S8 not seeded).
- The web part's rollback against live pages (L-14f/g not performed; the panel was lost after re-planning, fixed in Round 3 Phase F).
- Granting and removing scan-account access (L-16 ran the no-op path only).
- Throttling and coverage on a large tenant; the tenant-wide scan (not authorised).
