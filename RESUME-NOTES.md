# RESUME-NOTES — Round 3 live run

Read this first in any new session, then LIVE-RESULTS-R1.md and LIVE-RESULTS-R2.md. Continue from the first
step that is not PASS. Never repeat a completed WRITE step: check the tenant state read-only first.

## How the live steps are run
- Batch scripts live OUTSIDE the repository in C:\Projects\c2h-local\run and write transcripts to
  C:\Projects\c2h-local\logs. They dot-source C:\Projects\LIVE-RUN-VARS.ps1.
- Run them in a Terminal tab with `pwsh -NoProfile -ExecutionPolicy Bypass -File <script>` (the vars file has a
  downloaded-file mark that RemoteSigned refuses; D-065).
- The PnP sign-in token was cached; no prompt appeared for the test site, admin centre or app catalog.

## Done
- L-0, L-1a, L-2 (2026-12-05). L-1c to L-1g, L-3b, L-4, L-8a, L-8b, L-3, L-5, L-13, L-7, L-11a/c/d (2026-12-08).

## Next
- L-6 scans in the built-in browser (test site, then seed site): waiting for the owner to sign in in the Browser pane. Then L-10, L-14, L-15, L-16, L-17 dry run.

## Tenant state created by Round 3
- Seed site (new classic team site, seed marker in its description) with S1, S2, S5, S6, S7, S9, S10, S11, S13, S14, S15. No S3, S4, S8, S12 (tenant blocks publishing and subsites; HTML pages feature not on the site).
- App classic-to-html-pages-client-side-solution 1.0.0.0 deployed tenant-wide in the app catalog.
- Page Classic-to-HTML-Control-Centre.aspx (published) on the test site and on the seed site.
- Local: seed manifest, transcripts and batch scripts in C:\Projects\c2h-local.

## Open questions
- S8 (HTML pages on the seed site) was skipped because the HtmlPages feature arrived after creation. Adding it needs the -ExistingSeedSite mode (L-12), which Round 3 did not authorise: ask the owner.
- Web part pages uploaded as files have no HTML_x0020_File_x0020_Type (L-7d): WS-Q.
- D-063 (machine real-time protection removes fixtures/toolkit/params.ts) is still open for the owner.
