# BACKLOG

Each round is capped at six committed items. Everything here is design notes only. Round 2 built B-01 to B-04, B-06, B-10 and B-11 (see BUILD-PLAN.md); the notes below are kept for history and the new items are at the end.

## Round 2 - CONVERT
- **B-01 Live conversion, side by side.** Create the modern page next to the original (`<name>-modern.aspx` or a configurable folder); never overwrite or delete the original. Needs the first write scopes: add a separate `IWritableSharePointProvider` interface and a separate, explicitly enabled "Convert" permission set, so the Round 1 read-only guarantee stays testable.
- **B-02 Rollback manifest.** Every conversion writes a manifest (source, target, created item ids, timestamps) so new pages can be removed and originals restored to their navigation positions.
- **B-03 Post-conversion reconciliation.** Compare source and target: web parts mapped, links rewritten and resolving, images copied, metadata (title, description, banner) carried. Report differences per page.
- **B-04 Script to HTML page and SPFx scaffolds.** For `HtmlPageCandidate`, generate a starter .html (inline script, supported CDN libraries only, list/Excel data notes). For `RebuildSPFx`, generate an SPFx web part scaffold with the extracted logic as comments and a requirements note.
- **B-05 Known limits.** Author and created metadata cannot be set to historical values through normal page APIs; document and offer a "converted from" note on the page. Publishing page layout field mapping needs per-layout mapping files.
- **B-06 Batch waves.** Plan and run conversion in waves by site, disposition and business priority, with pause/resume using the Round 1 checkpoint model.

## Round 3 - HTML TOOLKIT
- **B-10 Brand-matched templates** built from site theme tokens; fonts and colours baked in because uploaded HTML does not inherit the theme (F-02).
- **B-11 Pre-publish accessibility check** with axe-core run in an isolated document, plus a brand check (colours, fonts, logo usage).
- **B-12 Optional Site Pages ListView Command Set** ("Check this HTML page"), using the same engine (A1 leaves room for it).
- **B-13 XLSX export** (deferred from A9).

## Other ideas raised in Round 1
- **B-07 Admin API discovery.** Use the SharePoint admin Tenant API for authoritative site lists and DenyAddAndCustomizePages when the user is a SharePoint administrator (needs a cross-host call to the -admin host; evaluate CORS and token behaviour).
- **B-08 Node CLI / Azure Function host** for the engine (A2 already allows it) with app-only Sites.Read.All for complete tenant coverage.
- **B-09 Purview audit usage** (`ClassicPageViewed`) to prioritise pages by usage (needs audit permissions; out of SPFx scope).
- **B-14 JS Link, user custom actions and custom master pages** as additional script carriers (contracts already include the carrier names; scanners in Round 1 detect custom master pages and inline page scripts only).

## Deferred from Round 2 (design notes only)
- **B-15 Site-level conversion** (publishing site to communication site): create a new communication site, map page layouts per site, move navigation. Needs site creation rights and a separate approval flow; not side by side.
- **B-16 Automatic redirects.** Round 2 produces a redirect map and an inbound-link list only. A later round could replace the classic page body with a link to the new page, or use a redirect page, which modifies originals and needs its own decision.
- **B-17 Node CLI or Azure Function runner for very large tenants** (also B-08), with app-only permissions and a separate consent.
- **B-18 XLSX export** (also B-13).
- **B-19 Checkpoint export and import across browsers** for scans and conversion runs (sessionStorage today, D-024).
- **B-20 ListView Command Set "Check HTML page"** on the Site Pages library, reusing the WS-N engine (stretch item of WS-O, not built).
- **B-21 Preserve author and dates (opt-in).** ValidateUpdateListItem with bNewDocumentUpdate after publish, then re-read and report per page (F-08). Needs a live probe of permissions and behaviour.
- **B-22 Manifest copy in the target site** (W6 optional, OFF by default): one JSON file in Site Assets per wave, recorded in the manifest itself.
- **B-23 Embed, Hero, Highlighted content, Events and News mappings** once property schemas are confirmed (F-07, D-034).
- **B-24 Theme capture for other sites** without POST reads (D-038), for example by hosting the web part on each target site or a documented GET if Microsoft adds one.

## From the Round 2 review (low severity, not fixed in Round 2)
- **B-25** `findUnsafeHtml` is a regex backstop and misses `<svg/onload>`, `<img/src/onerror>` and entity-encoded `javascript:`; replace with an `IHtmlParser` attribute walk (the converter already rebuilds from an allow-list).
- **B-26** Approvals and diff ids use 32-bit FNV-1a; move to SHA-256 (`crypto.subtle`) at the UI edge.
- **B-27** Rollback cannot be cancelled and is not paced after throttling (safe: throttled items are listed as failed).
- **B-28** `lazyWrite.requireGrant` checks the grant exists only; the provider and service validate it. Add `grantMatches` there too.
- **B-29** `SEED-TEST-SITE.ps1 -ExistingSeedSite` rewrites S1 content and always sets custom script back to "deny"; record the prior state or fix the wording in L-12.
- **B-30** `RESET-SEED-SITE.ps1` should reject `..` segments and compare `modifiedAt` as well as the version label (the UniqueId check already protects).
- **B-31** If SharePoint's page CSP blocks axe in the `srcdoc` sandbox (F-13a, L-15), move the audit document to a Blob URL or a packaged asset, keeping `sandbox="allow-scripts"` without same-origin.

## Round 3 (from the WS-T read-through; not committed items)
- **B-32** Convert: changing the allow-list, wave size or publish setting after planning starts a fresh, empty run (`loadConvert` caches by grant plus settings). Warn before the change, or keep the plan.
- **B-33** Convert: the "manifest downloaded" flag is component state in `ConvertTab` and is lost on a tab switch, so the manifest gate can ask again. Keep it with the run.
- **B-34** Costing: `htmlPageReviewHours.low` is never used because low-risk HTML pages create no work item. Use it or remove it.
- **B-35** Rate card: the property pane only selects `default-aud`; calibrated rates need a code change and redeploy. Add an editable or importable rate card (keep commercial rates out of the repository).
- **B-36** Accessibility "watch" items from ACCESSIBILITY-CHECKLIST.md: toggle shows On while the typed confirmation is pending; no announcement when the Convert tab appears; Toolkit headings skip from h3 to h5; disabled-button hints not linked with `aria-describedby`; repeated button names per row ("Show checks", "Generate…"); `role="status"` regions inserted with their text; scrollable table wrappers not keyboard-focusable; no reduced-motion handling in our styles.

## Round 3 (from the live run; not committed items)
- **B-37** Convert: two-column wiki content is written into ONE text web part in the left column of a two-column section (L-14d). Split the wiki layout's columns into the section's columns.
- **B-38** Convert: load a saved rollback manifest into the web part, so a wave can be rolled back after a page reload or in another session (today only the same browser session, or RESET-SEED-SITE.ps1 for seed sites).
- **B-39** Exports and manifests: in the Claude desktop browser pane each download opens a Save dialog on the owner's desktop, so an unattended run cannot save them; the live run read them from the page instead. Real browsers are unaffected; consider an optional "copy to clipboard" for the rollback manifest.
- **B-40** Control-centre header: show the data source and scan scope next to the title, so a reader can tell a live scan from demo data at a glance.
- **B-41** Seed script: wait for the HtmlPages feature on a new site (it arrives some minutes after creation) before S8, or re-run S8 with -ExistingSeedSite; record a list id for S9 so RESET can remove the list.
- **B-42** Toolkit: Card gallery and Key figures were not generated live (need at least one item); include them in the next live check.
