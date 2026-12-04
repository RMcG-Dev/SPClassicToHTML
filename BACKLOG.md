# BACKLOG

Round 1 is capped at six committed items (R1-1 to R1-6). Everything here is design notes only: no code in Round 1.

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
