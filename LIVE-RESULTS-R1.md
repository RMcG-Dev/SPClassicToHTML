# LIVE-RESULTS-R1 — Round 1 live steps, run in Round 3

Recorded by the Round 3 build session on the owner's Windows machine. This file holds counts, findings and
PASS / FAIL / NOT PERFORMED only. Raw output (scans, manifests, snapshots, logs) stays in the owner's local
folder outside the repository, because it contains personal data and tenant values. "The test site" and
"the seed site" stand for the two sites named in the owner's local variables file.

## 1.1 Capability check (2026-12-05)

| Check | Result | Evidence |
|---|---|---|
| Local session on the owner's Windows machine (not cloud) | PASS | Windows 11, local folder C:\Projects\SPClassicToHTML |
| PowerShell 7+ | PASS | pwsh 7.7.0 |
| git | PASS | git 2.55 |
| node | PASS | Node 26.13.1 (supported: 22.14+, 24, 26) |
| PnP.PowerShell | PASS | 3.4.1 installed for the current user |
| C:\Projects\LIVE-RUN-VARS.ps1 exists and dot-sources | PASS | all ten variables defined; values not copied here |
| $ClientId and $ScanAccount filled in | FAIL (2026-12-05), PASS (2026-12-08) | 2026-12-05: both still held the "PASTE-" placeholder. 2026-12-08: $ClientId is a GUID and $ScanAccount is set. The vars file carries a downloaded-file mark, so RemoteSigned refused to dot-source it; batch runs use `pwsh -ExecutionPolicy Bypass -File` (process scope only, D-065). |
| Tenant host reachable | PASS | HTTPS answered 302 (sign-in redirect) |

## Steps

| Step | Result | Notes |
|---|---|---|
| L-0 sync | PASS | The local folder was an empty repository; fetched origin and checked out main at 1270a49. |
| L-0 tags | PASS | contracts-v1 (34575cf) and contracts-v2 (65c9215) created as annotated tags and pushed; `git ls-remote` lists both. |
| L-1a PnP.PowerShell | PASS | already installed (3.4.1). |
| L-1b app registration | NOT PERFORMED | not authorised in Round 3; no Entra app is registered by the build session. |
| L-1c sign-in (test site) | PASS | 2026-12-08; the cached sign-in was reused, no prompt shown. |
| L-1d HTML features | PASS | Feature "HtmlPages" b35f1374-dbc0-454a-973c-2a0ab62d5afa is ACTIVE at WEB scope on the test site (not at site scope). DisplayName is populated. 18 web and 11 site features in total. |
| L-1e Site Pages | PASS | BaseTemplate 119, 3 items. |
| L-1f HTML pages in Site Pages | PASS | 0 html/htm files on the test site. |
| L-1g custom script state | PASS | test site template SITEPAGEPUBLISHING#0 (communication site), DenyAddAndCustomizePages Enabled (custom script not allowed). |
| L-2 build | PASS (with one blocked suite) | `npm ci` and `npm run build` succeeded and produced the .sppkg (about 516 KB). First `npm test`: 23 failures, 22 of them because generated schema and demo files were checked out with CRLF (fixed, D-062) and 1 suite that could not run because the machine's real-time protection removed `fixtures/toolkit/params.ts` (D-063, open). After the fix: lint 0 errors (10 existing warnings); tests 1869 passed, 1 skipped, 1 suite blocked. |
| L-3b app catalog | PASS | tenant app catalog found; no classic-to-html-pages app deployed before this round. |
| L-3 deploy | PASS | Add-PnPApp -Scope Tenant -Publish -SkipFeatureDeployment -Overwrite: classic-to-html-pages-client-side-solution 1.0.0.0, Deployed True. Package rebuilt the same day (production build passed, bundle boundary OK). |
| L-3 redeploy (results fix) | PASS | Rebuilt with the Dashboard results fix and web part page markup detection (production build exit 0, bundle boundary OK), then Add-PnPApp -Overwrite: 1.0.0.0, Deployed True; the browser then loaded the new entry bundle. First attempt stalled at sign-in with no prompt shown; stopped and re-ran the deploy step alone, which reused the cached sign-in. |
| L-4 permission requests (before deploy) | PASS | no pending API permission requests at all. |
| L-4 permission requests (after deploy) | PASS | still none pending. |
| L-5 control-centre page (test site) | PASS (second attempt) | First attempt created the page, then stopped: Get-PnPPageComponent returns Id as "{4F9CA698-...}" (braces, upper case), so `$_.Id -eq '4f9ca698-...'` never matches (L-13b had the same bug; 5b only matched by name). Fixed in LIVE-RUN-COMMANDS (Trim braces) with a test; the existing empty draft page then got the web part (Data source live, scope the test site only, tenant-wide off) and was published. Properties set at creation, so no browser property editing was needed. |
| L-13 control-centre page (seed site) | PASS | created and published with the web part (live, seed site only, tenant-wide off). |
| L-6 scan (test site) | PASS | After the results fix: 1 of 1 sites scanned, 4 pages inspected, 0 classic pages, 0 scripts, 0 HTML pages; partial, denied, errors and skipped all 0. Coverage statement and per-site status shown. Before the fix the scan finished but no results ever appeared (Dashboard read the result before the service built it; fixed with a test). |
| L-6 scan (seed site) vs S1–S15 | PASS (seeded items) | 12 pages inspected, 11 classic pages (9 wiki, 2 web part pages), 3 scripts, 0 HTML pages. S1 and S10 Auto convert; S2 and S11 now Web part page (reclassified from markup, note CLS-DETECT-WPP-MARKUP) and Assisted convert (allowed by the table); S13 Assisted convert; S14 Manual review; S5 and S6 HTML page candidate (S6 SharePoint lists); S7 Rebuild in SPFx (third-party library, Content Editor link). Two out-of-box site pages also listed (one Auto, one Assisted). S3, S4, S12 not seeded (tenant blocks publishing activation and subsites) and S8 not seeded, so not checked. Totals: Auto 3, Assisted 4, Rebuild 1, HTML candidate 2, Manual review 1; estimate provisional. JSON (about 68 KB) and HTML report (about 20 KB) exports were generated; the browser pane hands downloads to a Save dialog on the owner's desktop, so a summary was read from the JSON in the page and saved locally. |
| L-7a Script Editor Content (seed S5) | PASS | GetLimitedWebPartManager(scope=1)/WebParts?$expand=WebPart/Properties returns 1 web part whose Properties include **Content** (1353 characters, the full script HTML). F-04 Script Editor exposure: VERIFIED exposed. The wiki page WikiField also holds the ms-rte-wpbox placeholder. |
| L-7b .html identification (test site) | PASS (no .html present) | the test site has 4 Site Pages items, all modern .aspx (ClientSideApplicationId b6917cb1-..., Site Page content type 0x0101009D1CB255DA...). No .html file to identify, so the content type of an uploaded .html page stays UNVERIFIED. |
| L-7c CustomScriptSafeDomains (test site) | PASS | endpoint exists and is readable by the signed-in admin; returns an empty list (`value: []`). |
| L-7d web part page identification (seed) | PASS (unexpected result) | Seed-WebPartPage.aspx (S2) and Seed-WebPartZones.aspx (S11) have an EMPTY HTML_x0020_File_x0020_Type and the plain Document content type, although the file markup carries meta:progid="SharePoint.WebPartPage.Document" and Inherits WebPartPage. A page uploaded as a file is therefore not recognised by PnP rule 1; the scanner would call it AspxPage (WS-Q). |
| L-7 (extra) seed Site Pages | PASS | classic wiki pages carry the Wiki Page content type 0x010108...; the control-centre page is a modern Site Page. |
| L-8 pre-check | PASS | seed site URL does not exist (read-only Get-PnPTenantSite). |
| L-8a seed dry run | PASS | -WhatIf listed create site, seed marker, custom script on, S9, S1, S2, S3 (feature, subsite, page), S4 (subsite, post), S5, S6, S7 (two writes), S8 (three HTML uploads), S10, S11, S12, S13, S14 (page, Quick Launch link), S15, custom script back off, manifest. Matches the S1-S15 table. |
| L-8b seed | PASS (partial by platform) | 2026-12-08, run with -Confirm:$false after the dry run (D-067). New classic team site (STS#0) created with the seed marker; custom script allowed for the run and blocked again at the end. Created: S9, S1, S2, S5, S6, S7 (file + page), S10, S11, S13, S14 (page + Quick Launch link), S15. FAILED by tenant policy: S3 feature ("Activation of classic publishing feature is not allowed."), S3 and S4 subsites ("New subsites are not available for your organization."), so S3 page, S4 post and S12 page failed with 404 (their parent web does not exist). SKIPPED: S8, because the HtmlPages feature b35f1374 is NOT active on the new classic site (it is active on the communication test site). Manifest written to the local folder. Summary table labels failed file items as ObjectType "setting" (WS-S fix). |
| L-9 clean-up | NOT PERFORMED | not authorised in Round 3. |
