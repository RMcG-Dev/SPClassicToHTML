# RESUME-NOTES — Round 3 live run

Read this first in any new session, then LIVE-RESULTS-R1.md and LIVE-RESULTS-R2.md. Continue from the first
step that is not PASS. Never repeat a completed WRITE step: check the tenant state read-only first.

## How the live steps are run
- Batch scripts live OUTSIDE the repository in C:\Projects\c2h-local\run and write transcripts to
  C:\Projects\c2h-local\logs. They dot-source C:\Projects\LIVE-RUN-VARS.ps1.
- Run them with `pwsh -NoProfile -ExecutionPolicy Bypass -File <script>` (the vars file has a
  downloaded-file mark that RemoteSigned refuses; D-065).
- The PnP sign-in token is cached. A deploy once stalled at sign-in with no prompt; stopping it and re-running
  the deploy step alone (DEPLOY-ONLY.ps1) reused the cached sign-in.
- In the built-in browser pane a download opens a Save dialog on the owner's desktop. Exports and manifests were
  read from the page and saved to the local folder by hand.

## Done
- L-0, L-1a, L-2 (2026-12-05). L-1c to L-1g, L-3b, L-4, L-8a, L-8b, L-3, L-5, L-13, L-7, L-11a/c/d, L-10,
  L-16 (no-op path), L-3 redeploy, L-6, L-14 (a to f, see R2), L-15a/c, L-17a (2026-12-08).

## Next
- Phase F fixes: WS-P (Convert names, titles, run history, two-column split), WS-Q (HTML classifier per the
  page CSP), WS-R (toolkit save path, BOM, host theme), WS-S (RESET modified-time check). Then rebuild,
  redeploy and re-run only the affected live steps (L-14e dry run, L-17a).

## Tenant state created by Round 3
- Seed site (new classic team site, seed marker in its description) with S1, S2, S5, S6, S7, S9, S10, S11, S13, S14, S15. No S3, S4, S8, S12 (tenant blocks publishing and subsites; HTML pages feature not on the site at seeding).
- App classic-to-html-pages-client-side-solution 1.0.0.0 deployed tenant-wide in the app catalog (redeployed 2026-12-08 with the results fix).
- Page Classic-to-HTML-Control-Centre.aspx (published) on the test site and on the seed site.
- Seed site, Site Pages: three DRAFT pages created by Convert wave 1 (run cv-4c040dfc):
  How-To-Use-This-Library-modern.aspx, Seed-Wiki-modern.aspx, Seed-TwoColumns-modern.aspx (the last one edited
  by hand in L-14f). All three are in the rollback manifest in the local folder.
- Local: seed manifest, rollback manifest (wave 1), scan summary, snapshots, transcripts and batch scripts in C:\Projects\c2h-local.

## Open questions
- S8 (HTML pages on the seed site) needs the -ExistingSeedSite mode (L-12), which Round 3 did not authorise.
- D-063 (machine real-time protection removes fixtures/toolkit/params.ts) is still open for the owner; the
  file shows as deleted in the working tree again. Do not commit that deletion.
- Removing the wave-1 pages needs L-17b (not authorised) or the web part's rollback in the same browser session.
