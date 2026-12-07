# TEST-PLAN

## Round 2
Round 2 status: **2,010 tests in 81 suites passing, 1 skipped** (`npm test`, 2026-12-05). The skipped test is by design: LiveWriteProvider never knows "Allow HTML files" is off, because no API exposes it (D-041). `npm run lint`: 0 errors (warnings only, in tests). `npm run build` produces `sharepoint/solution/classic-to-html-pages.sppkg` and `scripts/dev/check-bundle-boundary.js` confirms the entry bundle carries no write code (the write marker is only in the lazy `c2h-write-engine` and `c2h-toolkit-publish` chunks).

### Tested against fixtures and mocks (automated, Round 2 additions)
| Area (tests/...) | Tests | What is covered |
|---|---|---|
| boundary | 20 | F4: no Round 1 file imports write code; only `src/ui/lazyWrite.ts` loads it, and refuses without a grant; the built entry bundle has no write marker |
| contract-write | 229 | One contract suite for MockWriteProvider and LiveWriteProvider: grant and allow-list refusals (including targets outside the confirmed site collection, D-052), off-tenant, never overwrite, server rename, originals never modified, rollback of unchanged and refusal of modified objects, recycle only of own objects (D-055), unverified drafts recorded (D-053); request policy (GET/POST only, endpoint allow-list, encoded traversal); canvas content; dry-run diff |
| write-convert | 112 | Every layout and web part mapping rule, sanitiser, wave items, executor (approval bound to content and target, wave limit, pause/resume/cancel, throttling pause D-054, repeated wave creates nothing), rollback manifest and executor, seed fixtures |
| write-reconcile | 129 | Every reconciliation check, wave summary, redirect map and inbound links CSV/JSON, reconciliation report (escaped, CSP) |
| write-routes | 66 | HTML starter files and SPFx scaffolds (snapshots), upload approval bound to the content hash |
| toolkit-templates | 223 | Theme tokens, contrast checks for every template and palette, template generation (snapshots), hostile parameters |
| toolkit-checks | 185 | Every accessibility and brand rule, sanitise-for-audit (scripts, handlers, frames, base, meta refresh, `javascript:` and more), audit document CSP and nonce, axe message parsing, HTML report extras |
| ui-convert | 64 | Convert mode settings (off by default, typed confirmation, allow-list validation), Convert tab flow, manifest gate (D-056), hostile strings as text, SPHttpClient write adapter |
| ui-toolkit | 50 | Toolkit tab, sandbox frame (`allow-scripts` only, origin and source checks), upload to Site Pages |
| ui | 54 | Round 1 tabs unchanged without Round 2; Toolkit tab; Convert tab hidden until the site collection URL is typed |
| integration | 23 | Round 2 end to end over the demo tenant: plan, dry run reads only, approve and run, side-by-side pages reconciled with originals untouched, manifest and downloads, repeated wave creates nothing, rollback, never overwrite, allow-list refusal, script routes, toolkit theme to template to check |
| scripts | 97 | Static checks on all PowerShell scripts (ShouldProcess around every write, target assertions, typed confirmation, labels, no tenant names) |

### Needs a live tenant run (steps in LIVE-RUN-COMMANDS.txt)
- L-10, L-11: tenant HTML page guidance (`/_html/llms.txt`), whether "Allow HTML files" is readable anywhere, HTML-related features, CustomScriptSafeDomains.
- L-12: re-seed a Round 1 seed site with Round 2 items (dry run first); not needed for a site seeded with L-8 in Round 3.
- L-13: control-centre page on the SEED site (the deploy is the single step L-3, D5 in Round 3).
- L-14: Convert on the SEED site only: page creation through `/_api/sitepages/pages` (UNVERIFIED on Learn, F-07), exact rights needed, server renames, CanvasContent1 accepted as generated, publish, reconciliation on real pages, rollback, repeated wave.
- L-15: Toolkit checks in the browser (axe in the sandbox inside SharePoint's own CSP), one optional upload of an .html file.
- L-16, L-17: scan account access and seed reset.
- Manual: Convert and Toolkit tabs in Edge and Chrome inside SharePoint, keyboard and screen reader, high contrast and 320 px reflow.

Required proofs (brief section 8) and where they are tested: writes outside the allow-list are refused (contract-write, integration); an existing page name is never overwritten (contract-write, integration); originals are never modified (contract-write, write-convert, integration); rollback of an unchanged page works and a modified page is refused (contract-write, write-convert, integration); a repeated wave creates nothing (write-convert, integration); Convert mode off means no write module loads (boundary, ui).

Required proofs (brief section 8): writes outside the allow-list are refused; an existing page name is never overwritten; originals are never modified; rollback of an unchanged page works and a modified page is refused; a repeated wave creates nothing; Convert mode off means no write module loads (tests/boundary).

## Round 1
Round 1 status: **800 tests in 35 suites, all passing** (`npm test`, 2026-12-05). `npm run lint` clean; `npm run build` produces `sharepoint/solution/classic-to-html-pages.sppkg`.

## Tested against fixtures (automated)
| Area (tests/...) | Tests | What is covered |
|---|---|---|
| contracts | 22 | JSON schemas are current and compile |
| contract | 105 | One contract suite run against BOTH MockProvider and LiveProvider (over an in-memory fake SharePoint REST server built from the same tenant): every method, paging and continuations (incl. switch to DocId paging past StartRow 50,000), field-existence rule, truncation, error mapping (403, 404, 429 + Retry-After); request allow-list; host pin; **no write operations** (type-level method list, runtime audit of verbs, static scan, AST check for write-sounding names) |
| runner | 45 | Throttling and backoff, Retry-After, retries exhausted, concurrency cap, **scope enforcement refuses sites outside the allow-list**, tenant mode off by default, checkpoint and resume, storage quota, pause/resume, cancellation, coverage totals, access-denied, limitations |
| classic | 153 | Every PnP page-type rule and order, every script profile and data scope, **every classifier rule id** and precedence, seed sites S1-S9 end to end with expected dispositions, hostile text as data, broken markup, very large page, cancellation, modern pages excluded |
| html | 105 | Every dependency extractor and code pattern, each origin class, allow-list handling, every risk rule id, hostile AI-directed text flagged but not obeyed, malformed HTML, no script execution or DOM insertion, scanner end to end, **linear-time CSS scanning on hostile input** |
| convert | 53 | Layout and web part mapping, unmapped items, script routes, dry-run only, no I/O imports |
| costing | 51 | Every rate card component, rounding, contingency, assessment fee, provisional flag, validation, default card equals fixture and schema |
| report | 168 | **Snapshot tests** (JSON, 7 CSVs, HTML), schema validation, **XSS test feeding 19 hostile payloads into every string field of every writer**, CSV formula-injection protection, CSP, coverage statement first, personal-data label |
| ui | 46 | Six tabs, keyboard tab switching, scan state machine, live-region progress, coverage panel, exports and MIME types, hostile strings render as text, settings builder (single-site default, tenant toggle off, URL validation), engine wiring of demo and live data sources |
| integration | 12 | Full pipeline over the demo tenant: coverage with an access-denied site, seed dispositions, HTML risk ratings, costing, plans, schema-valid JSON, script-free HTML report, cancel then resume equals uninterrupted run, scope refusal, resume guard, seed HTML content identical to analysed fixtures |
| scripts | 36 | Static checks on SEED-TEST-SITE.ps1 (every write inside ShouldProcess with a target assertion, protected-site refusal, existing-site refusal, publishing date guard, no tenant names) and LIVE-RUN-COMMANDS.txt labels |
| shared | 4 | URL helpers and deterministic ids |

## Needs a live tenant run (steps in LIVE-RUN-COMMANDS.txt)
- L-1: whether the HTML pages feature (b35f1374-...) is on the test site; HTML page count via PnP.
- L-3 to L-6: deploy, add the web part, run a **live, read-only** scan of the test site; check the coverage statement, HTML page inventory and exports.
- L-6: check that a page with any `<script src>` (including this tenant or a Microsoft CDN) is reported high, and that a Copilot-generated chart page declares its library in a `ka-lib-manifest` (Round 3: no CDN URL is allowed, so `cdnConfig.ts` no longer needs calibrating).
- L-7 (after L-8; 7a and 7d on the SEED site): whether REST exposes Script Editor `Content`, Content Editor `ContentLink` and `ZoneId` through GetLimitedWebPartManager; content type of uploaded .html pages; readability of `CustomScriptSafeDomains`; search postquery response shape and DocId paging; `effectiveBasePermissions` on a NoScript site.
- L-8: seed a NEW dedicated site (first with -WhatIf), scan it and compare with the expected dispositions table (classic detection cannot be validated on the modern test site).
- Workbench/manual: theme variants and Windows high contrast, 320 px reflow, screen reader progress announcements, downloads in Edge and Chrome inside SharePoint.
- CSP behaviour inside HTML pages for external images, fonts, eval and inline handlers (UNVERIFIED, see FINDINGS F-02).
- PowerShell parse of the .ps1 scripts (pwsh was not available to the build agent; run `pwsh -File .\scripts\CHECK-PREREQS.ps1` and the seed script with `-WhatIf` first).
