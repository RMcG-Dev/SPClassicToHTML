# PERMISSIONS

The assessment (Round 1) is read-only (A3). Round 2 adds a separate, opt-in write path for Convert and the HTML Toolkit upload. Both are least-privilege (A7).

## Entra ID (Azure AD) API permissions requested by the solution
**None, in Round 1 and Round 2.** `config/package-solution.json` has no `webApiPermissionRequests` (D-009, D-031). Nothing needs approving in SharePoint admin center > API access. Microsoft Graph is not used for reads or writes (Graph page creation would need Sites.ReadWrite.All, tenant-wide; FINDINGS F-07).

Why none is needed: the web part calls SharePoint REST and SharePoint Search on the same tenant through SPFx `SPHttpClient`, which runs **as the signed-in user** with that user's SharePoint permissions. Microsoft Graph is not used. Graph `sites/getAllSites` would need application permissions, which SPFx cannot use (FINDINGS F-04).

## What the scanning user needs
| Need | Why | How to grant |
|---|---|---|
| Read access to every site in scope | Lists, pages, web parts, features are read as the user | Site collection admin or Site Visitor/Member on each site. For an assessment, a SharePoint Administrator adds themselves as site collection admin on the sites in scope. |
| Site owner (or admin) on each site | Custom script state is inferred from effective permissions for owners only (F-04); otherwise reported as unknown | Same as above |
| Search access | Tenant-wide discovery (opt-in) | Any user; results are security-trimmed |

## Deploying the package
| Action | Role |
|---|---|
| Upload `.sppkg` to the tenant app catalog and deploy (tenant-wide deployment on) | SharePoint Administrator or app catalog site owner |
| Add the web part to a page on the control-centre site | Site owner of that site |

## Requests made (all read)
`GET /_api/web`, `/_api/site`, `/_api/web/webs`, `/_api/web/lists`, `/_api/web/lists(guid)/items`, `/_api/web/features`, `/_api/site/features`, `/_api/web/effectiveBasePermissions`, `/_api/web/currentuser`, `/_api/site/CustomScriptSafeDomains`, `/_api/web/lists(guid)/fields`, `/_api/web/GetFileByServerRelativePath(...)/$value` (after `?$select=Length` to check the size first, F1), `/_api/web/navigation/QuickLaunch` and `/_api/web/navigation/TopNavigationBar` (F3), `/_api/web/GetFileByServerRelativePath(...)/GetLimitedWebPartManager(scope=1)/WebParts`, and `POST /_api/search/postquery` (a read-only query; POST is required for long queries). The LiveProvider enforces an allow-list of HTTP methods, endpoint patterns and hosts (only this tenant's SharePoint hosts) before any request is sent (`src/engine/providers/live/requestPolicy.ts`).

## Data kept in the browser
Scan checkpoints (used for pause, cancel and resume) contain findings, including author and editor names. They are kept in **sessionStorage** only, keyed by the hosting site and user, and disappear when the browser tab closes (D-024). Exports are files the user downloads; label and keep them in-tenant (A10).

## Writes (Round 2): what the signed-in user needs
Writes run as the signed-in user through SPHttpClient, so SharePoint itself limits them to that user's rights. The web part adds its own rails on top (CLAUDE.md W1-W8): Convert mode off by default and per session, typed confirmation of the site collection, per-run allow-list enforced inside the provider and limited to that site collection (D-052), never overwrite, never delete originals, never change settings.

| Write | SharePoint right needed on the target web | Notes |
|---|---|---|
| Create a modern page in Site Pages (`/_api/sitepages/pages`, checkoutpage, savepage) | Add Items and Edit Items on Site Pages (Edit or Contribute permission level; Members have it) | Exact minimum is UNVERIFIED (F-07); a site owner always has it. The page is created as a draft. |
| Publish the created page (optional, off by default) | Approve Items when Site Pages requires content approval; otherwise Edit Items | `publishPages` setting (D-035). |
| Upload an .html file to Site Pages (`Files/AddUsingPath`, Overwrite false) | Add Items on Site Pages | Only after per-file approval; refused when Allow HTML files is known off (D-041). |
| Recycle an object the run created (rollback, `POST .../recycle()`) | Delete Items on Site Pages | Only objects in the run's manifest and only if unmodified (D-045). Goes to the site recycle bin (restorable). |
| Read-back for diff, reconciliation and rollback checks | Read | GET only: `GetFileByServerRelativePath(...)` with `ListItemAllFields`, `web/lists?$filter=BaseTemplate eq 119` (find Site Pages), `sitepages/pages(id)?$select=...` (after create and for reconciliation). |

What the web part never does: change site or library settings (Allow HTML files, custom script, versioning, content approval), create libraries or sites, delete anything, overwrite any file, modify an original page, set author or created metadata (D-033).

Recommended practice: run Convert on the seed site first, with an account that is a Member (not owner) of the target site, so SharePoint's own permissions also bound what the tool can do.

## Data the write path keeps
- Conversion run, wave diffs and rollback manifests live in memory for the session and are downloaded as JSON by the user at the end of every wave (required). They contain page URLs and no author names; label them "keep in-tenant".
- Optional copy of the manifest stored in the target site: **OFF by default and not built in Round 2** (D-044, BACKLOG B-22). If built later it will be a further write (one JSON file in Site Assets) and will be listed in the table above.
