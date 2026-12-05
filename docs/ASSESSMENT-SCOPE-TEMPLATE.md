# ASSESSMENT-SCOPE-TEMPLATE — Classic pages and HTML pages assessment (fixed price)

**How to use this template.** Copy it, replace every placeholder in angle brackets (`<Customer>`, `<number of sites>` and so on), delete the guidance notes in *italics*, and agree the result with the customer before any access is granted. Keep the completed copy with the customer’s engagement records, not in the product repository.

---

## 1. Parties and purpose

| | |
|---|---|
| Customer | `<Customer>` |
| Customer contact (sponsor) | `<name, role>` |
| Customer SharePoint administrator | `<name, role>` |
| Assessor | `<Assessor organisation>` |
| Assessor contact | `<name, role>` |
| Microsoft 365 tenant | `<customer-tenant>.onmicrosoft.com` |
| Scope document version and date | `<version>`, `<date>` |

**Purpose.** Microsoft is retiring classic SharePoint experiences. From **1 March 2027** new classic publishing sites can no longer be created; from **1 October 2028** classic user-created pages (wiki, web part, blog, publishing and custom ASPX pages) become read-only and custom script can no longer be added or updated. Existing content is not deleted. This assessment gives `<Customer>` an evidence-based inventory of classic pages, script customisations and HTML pages in the agreed sites, a recommended disposition for each item, and an itemised estimate for the conversion work.

## 2. Scope

### 2.1 In scope

- The site collections listed in **Appendix A** (`<number of sites>` site collections), including their subsites `<yes / no>`.
- Read-only scanning with the Classic to HTML Pages web part, run as the scanning account described in section 5.
- Classic page inventory: wiki, web part, publishing, blog and custom ASPX pages; publishing sites and page layouts in use.
- Script customisations on classic pages: Script Editor and Content Editor web parts (inline and linked content), custom master pages, inline page scripts. Each is profiled (presentational only, SharePoint data, external service, third-party library, unknown).
- HTML page inventory (uploaded `.html` pages in Site Pages): dependencies, risk rating and reasons, and the HTML page report extras (pages expected not to render correctly, pages by creator).
- A disposition for every item (Auto convert, Assisted convert, Rebuild in SPFx, HTML page candidate, Retire, Manual review), with plain-language reasons.
- An itemised conversion estimate from the agreed rate card (see docs/RATE-CARD-GUIDE.md).
- *Optional, if agreed:* pre-publish accessibility, brand and sandbox checks on up to `<number>` named HTML pages using the HTML Toolkit.
- One read-out session of `<duration>` with `<Customer>` stakeholders.

### 2.2 Out of scope

- Any change to content, pages, sites, libraries or settings. The assessment is read-only. Conversion (creating modern pages, uploading HTML pages) is separate, follow-on work under its own agreement.
- Sites not listed in Appendix A, OneDrive accounts, and tenant-wide discovery `<unless agreed: “Tenant-wide discovery through SharePoint Search, with the caveats in section 4.3”>`.
- List and library views, list forms and other classic experiences outside Microsoft’s classic user-created page retirement, except where they carry script found by the scan.
- JS Link, user custom actions and other script carriers the scanner does not inspect in this version.
- Functional testing of scripts, rebuilding solutions, or legal or records-management advice.
- Usage analytics (for example audit-log page views) `<unless agreed separately>`.
- Remediation of accessibility findings.

## 3. Deliverables

All deliverables are produced by the web part in the browser and handed over as files. They are labelled **keep in-tenant** (section 6).

| Deliverable | File(s) | Content |
|---|---|---|
| HTML assessment report | `classic-to-html-pages-report-<date>.html` | Coverage statement first; fixed-price assessment summary; per-site conversion quote; itemised work list; classic findings and script customisations; HTML page inventory; HTML pages: checks, creators and rendering; retirement context. Static, script-free. |
| Full results | `classic-to-html-pages-assessment-<date>.json` | Machine-readable assessment result (schema-validated). |
| CSV exports | `worklist.csv`, `classic-pages.csv`, `scripts.csv`, `html-pages.csv`, `html-dependencies.csv`, `publishing-sites.csv`, `coverage.csv`; when HTML pages are found also `html-pages-checks.csv`, `html-pages-by-creator.csv`, `html-pages-will-not-render.csv` (each prefixed `classic-to-html-pages-` and dated) | One file per table, for filtering and planning. |
| *Optional:* HTML check reports | `classic-to-html-pages-html-check-<page>-<date>.html` and `.json` | Accessibility, brand and sandbox findings per checked page. |
| Scanning-account audit trail | `scan-access-audit.csv` | Every add and remove of the scanning account (section 5). Contains an account name. |
| Read-out | `<slides or document>` | Summary of findings, recommended waves and next steps. |

The estimate in the report is **indicative, not a quote**, until the rate card has been calibrated and its `calibrate` flag set to false (the report then stops showing the “Provisional” label). The fixed assessment fee is shown separately from the conversion estimate.

## 4. Coverage prerequisites and caveats

The report always opens with a coverage statement that lists scanned, partial, skipped, access-denied and error sites with reasons. The assessment can only be as complete as the access below allows.

### 4.1 Scanning account must be a site collection administrator

The scan runs **as the signed-in scanning account**, with that account’s SharePoint permissions. To see every page, web part and setting, that account must be a **site collection administrator of every site in scope**. A SharePoint Administrator is not automatically a member of every site. Sites the account cannot read are reported as access-denied or partial; they are never silently dropped.

### 4.2 Custom script state

Whether custom script is allowed on a site (`DenyAddAndCustomizePages`) is shown per site with its **source**:
- `effective-permissions`: inferred from the scanning account’s effective permissions as a site owner or administrator (a documented heuristic, not an authoritative read);
- `tenant-admin`: authoritative, from the SharePoint admin API (not used by this version);
- unknown (`none`): the state could not be determined; the report says so.

*Optional, recommended:* `<Customer>`’s SharePoint Administrator provides the authoritative state for the sites in scope (for example from `Get-SPOSite`), and the assessor records it alongside the report.

### 4.3 Search index caveats (only if tenant-wide discovery is agreed)

Tenant-wide discovery uses SharePoint Search. Search results are security-trimmed to the scanning account, may lag behind recent changes, and exclude sites, libraries and lists marked as not to be crawled. Tenant-wide results can therefore be incomplete, and the report says so. A listed set of sites (Appendix A) is the recommended scope.

### 4.4 Other limits

- Script Editor content may be only partly exposed through the SharePoint REST API; script analysis is best effort and labelled.
- HTML pages larger than the configured content size limit (10 MB in the current build) are listed but not analysed in full; the coverage records how many were skipped.
- Dynamic content (content built by a page’s own scripts at run time) is not evaluated by the HTML checks.
- SharePoint throttling may lengthen the scan; it does not reduce coverage.

## 5. Scanning-account access (grant, scan, remove)

Access is granted only for the assessment window, removed afterwards, and both actions are recorded in an audit CSV. The steps mirror LIVE-RUN-COMMANDS L-16 and use `scripts/SCAN-ACCOUNT-ACCESS.ps1`, run by `<Customer>`’s SharePoint Administrator (or by the assessor with that role, if agreed).

| Step | Who | What | Label |
|---|---|---|---|
| 5.1 | `<Customer>` | Provide the explicit site list (Appendix A) as a text file, one URL per line, kept outside any code repository. No wildcards; all on `<customer-tenant>`. | LOCAL |
| 5.2 | `<Customer>` admin | **Dry run of Add:** `SCAN-ACCOUNT-ACCESS.ps1 -Action Add -SiteListPath <file> -Account <scanning account UPN> -AdminUrl https://<tenant>-admin.sharepoint.com -ClientId <app id> -AuditLogPath <audit csv> -WhatIf`. Reads only; writes “would add” rows to the audit CSV. Sites whose current administrators cannot be read are refused. | READ-ONLY |
| 5.3 | `<Customer>` admin | **Add:** the same command without `-WhatIf`. The script asks for the **number of sites** to be typed, then confirms each change. It adds the account as an **additional** site collection administrator (existing administrators stay). Only if 5.2 refused sites and it is known the account is not already an administrator there: add `-AllowUnknownPriorState`. | WRITE |
| 5.4 | Assessor | Run the scan signed in as the scanning account; export the deliverables. | READ-ONLY |
| 5.5 | `<Customer>` admin | **Dry run of Remove:** `-Action Remove -RespectPriorState … -WhatIf` (add `-RemoveWhereUnknown` if 5.3 used `-AllowUnknownPriorState`). | READ-ONLY |
| 5.6 | `<Customer>` admin | **Remove:** the same command without `-WhatIf`, signed in as an account that can read each site’s administrators (for example the scanning account). `-RespectPriorState` removes the account only where the audit log shows this script added it, and never removes a site’s primary administrator. Any “kept” row means the account still has access there; remove it by hand in the SharePoint admin centre. | WRITE |
| 5.7 | Both | Review the audit CSV (`TimestampUtc, Action, Site, Account, Result, PreviousState, Operator, WhatIf`). It names an account: keep it in-tenant. | LOCAL |

Target dates: access granted `<date>`, scan completed by `<date>`, access removed by `<date>`.

## 6. Personal data and confidentiality (“keep in-tenant”)

- Scan results include the names of people who created and edited pages. This is personal data.
- The web part sends nothing outside `<Customer>`’s tenant: no telemetry, no external services, no API permissions requested. Scan checkpoints live in the browser session only and disappear when the tab closes.
- All exports, reports, manifests and the audit CSV are labelled **keep in-tenant**. They are stored in `<agreed in-tenant location, for example a restricted SharePoint library>` and shared only with the people named in section 1.
- The assessor deletes any local copies by `<date>` and confirms deletion in writing.
- `<Customer>`’s own data handling policies apply in addition to this section.

## 7. Assumptions

- The sites in Appendix A exist, are reachable, and are not locked or archived during the scan window.
- The web part package is deployed to `<Customer>`’s app catalog (or a site collection app catalog) by `<Customer>` before the scan date; it requests no Entra API permissions.
- The scanning account has a Microsoft 365 licence with SharePoint access and can sign in interactively.
- Each site in scope is scanned once in the window. A rescan after `<Customer>` changes content is a change request.
- Fewer than `<number>` pages per site on average; materially larger sites may extend the scan duration but not the fee, unless they exceed `<threshold>`.
- The rate card used for the estimate is the one agreed in section 9; changing it after delivery is a change request.
- Behaviour that Microsoft has not documented (for example how some HTML page dependencies render inside the HTML page sandbox) is reported as such and not guaranteed.

## 8. Customer responsibilities

- Name a sponsor and a SharePoint Administrator, available during the scan window.
- Provide and confirm the site list (Appendix A).
- Deploy the package, create the control-centre page on an agreed site, and set its properties (data source Live, scope = the agreed sites, tenant-wide off unless agreed).
- Grant and later remove the scanning account’s access (section 5), and keep the audit CSV.
- Provide the authoritative custom script state if wanted (section 4.2).
- Store deliverables in-tenant and control who sees them (section 6).
- Review the draft report within `<number>` business days.

## 9. Fees, timeline and acceptance

| Item | Value |
|---|---|
| Fixed assessment fee | `<currency> <base fee> + <per-site fee> × <number of sites> = <total>` (excluding GST) |
| Rate card for the conversion estimate | `<rate card name and id>`, calibrated on `<date>` |
| Kick-off | `<date>` |
| Scan window | `<start date>` to `<end date>` |
| Draft report | `<date>` |
| Read-out | `<date>` |
| Acceptance | Deliverables are accepted on `<Customer>`’s written confirmation, or `<number>` business days after the read-out if no material issue is raised. |

Change requests (more sites, rescans, tenant-wide discovery, extra HTML checks, conversion work) are quoted separately.

## Appendix A — Sites in scope

| # | Site URL | Include subsites | Notes |
|---|---|---|---|
| 1 | `https://<tenant>.sharepoint.com/sites/<site>` | `<yes / no>` | |
| 2 | | | |
| … | | | |
| `<number of sites>` | | | |
