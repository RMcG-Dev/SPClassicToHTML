# PERMISSIONS

Round 1 is read-only (A3) and least-privilege (A7).

## Entra ID (Azure AD) API permissions requested by the solution
**None.** `config/package-solution.json` has no `webApiPermissionRequests` (D-009). Nothing needs approving in SharePoint admin center > API access.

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
`GET /_api/web`, `/_api/site`, `/_api/web/webs`, `/_api/web/lists`, `/_api/web/lists(guid)/items`, `/_api/web/features`, `/_api/site/features`, `/_api/web/effectiveBasePermissions`, `/_api/web/currentuser`, `/_api/site/CustomScriptSafeDomains`, `/_api/web/lists(guid)/fields`, `/_api/web/GetFileByServerRelativePath(...)/$value`, `/_api/web/GetFileByServerRelativePath(...)/GetLimitedWebPartManager(scope=1)/WebParts`, and `POST /_api/search/postquery` (a read-only query; POST is required for long queries). The LiveProvider enforces an allow-list of HTTP methods, endpoint patterns and hosts (only this tenant's SharePoint hosts) before any request is sent (`src/engine/providers/live/requestPolicy.ts`).

## Data kept in the browser
Scan checkpoints (used for pause, cancel and resume) contain findings, including author and editor names. They are kept in **sessionStorage** only, keyed by the hosting site and user, and disappear when the browser tab closes (D-024). Exports are files the user downloads; label and keep them in-tenant (A10).

## Future rounds
Round 2 conversion needs write access (create pages side by side). It will be a separate permission set and a separate provider interface (BACKLOG B-01).
