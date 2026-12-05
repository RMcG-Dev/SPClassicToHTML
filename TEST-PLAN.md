# TEST-PLAN

## Round 2
Status: in progress (Phase 0 done). Filled in at the end of Phase 2.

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
- L-6: record the real Microsoft CDN URL used by a Copilot-generated chart page, to calibrate `cdnConfig.ts`.
- L-7: whether REST exposes Script Editor `Content`, Content Editor `ContentLink` and `ZoneId` through GetLimitedWebPartManager; content type of uploaded .html pages; readability of `CustomScriptSafeDomains`; search postquery response shape and DocId paging; `effectiveBasePermissions` on a NoScript site.
- L-8: seed a NEW dedicated site (first with -WhatIf), scan it and compare with the expected dispositions table (classic detection cannot be validated on the modern test site).
- Workbench/manual: theme variants and Windows high contrast, 320 px reflow, screen reader progress announcements, downloads in Edge and Chrome inside SharePoint.
- CSP behaviour inside HTML pages for external images, fonts, eval and inline handlers (UNVERIFIED, see FINDINGS F-02).
- PowerShell parse of the .ps1 scripts (pwsh was not available to the build agent; run `pwsh -File .\scripts\CHECK-PREREQS.ps1` and the seed script with `-WhatIf` first).
