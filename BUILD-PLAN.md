# BUILD-PLAN - Classic to HTML Pages

## Round 2 committed items (six)
| ID | Item | Phase / workstream | Status |
|---|---|---|---|
| R2-1 | Round 1 fixes (F1-F5) and write foundation: contracts v2, writable provider, safety rails, import-boundary tests | Phase 0 + WS-G | done (fixtures and mocks; live steps in TEST-PLAN) |
| R2-2 | Page converter with rollback, reconciliation and redirect map | WS-H, WS-I | done (fixtures and mocks; live steps in TEST-PLAN) |
| R2-3 | Script routes: HTML starter files and SPFx scaffolds | WS-J | done (fixtures and mocks; live steps in TEST-PLAN) |
| R2-4 | HTML Toolkit engine: theme tokens, templates, pre-publish accessibility and brand checks, report enhancement | WS-M, WS-N | done (fixtures and mocks; live steps in TEST-PLAN) |
| R2-5 | UI: Convert tab and HTML Toolkit tab | WS-K, WS-O | done (fixtures and mocks; live steps in TEST-PLAN) |
| R2-6 | Integration, write-path security review, live kit and documentation | Phase 2 + WS-L | done (fixtures and mocks; live steps in TEST-PLAN) |

## Round 2 phases
- **Phase 0 (main agent, sequential):** research (FINDINGS F-07 to F-13); fixes F1-F5; contracts v2 (`src/contracts/write.ts`, `conversion.ts`, `toolkit.ts`, `modulesV2.ts`), tag `contracts-v2` (local, D-047); minimal MockWriteProvider and guard; lazy gate and boundary tests; documents.
- **Phase 1 (parallel, one agent, worktree and branch per workstream, from contracts-v2):** merge order G, H, I, J, M, N, K, O, L; after each merge run lint and all tests.
- **Phase 2 (main agent, then a fresh review agent):** wire UI to engine, end-to-end on fixtures and mock providers, package the .sppkg, bundle boundary check, independent write-path and security review, fix high and medium findings, update documents.

## Round 2 workstream ownership (edit only your own paths)
| WS | Branch | Paths |
|---|---|---|
| G | ws-g-write-provider | src/engine/write/provider, src/engine/write/guard, tests/contract-write |
| H | ws-h-converter-rollback | src/engine/write/convert, src/engine/write/rollback, fixtures/convert, tests/write-convert |
| I | ws-i-reconcile-redirects | src/engine/write/reconcile, fixtures/reconcile, tests/write-reconcile |
| J | ws-j-script-routes | src/engine/write/routes, fixtures/routes, tests/write-routes |
| M | ws-m-theme-templates | src/engine/toolkit/theme, src/engine/toolkit/templates, fixtures/toolkit, tests/toolkit-templates |
| N | ws-n-checks-report | src/engine/toolkit/checks, src/engine/scan/html-extras, fixtures/checks, tests/toolkit-checks |
| K | ws-k-convert-ui | src/ui/convert, src/ui/settings-convert, tests/ui-convert |
| O | ws-o-toolkit-ui | src/ui/toolkit, src/ui/toolkit-publish, tests/ui-toolkit |
| L | ws-l-live-kit | scripts (except scripts/dev), LIVE-RUN-COMMANDS.txt, tests/scripts |

Shared, main-agent only: src/contracts, src/engine/index.ts, src/engine/write/index.ts, src/engine/shared, src/ui/lazyWrite.ts, src/ui/components (wiring), src/webparts, loc files (workstreams add strings in their own marked blocks), package.json, config/, root documents.

## Seams
Round 1: `src/contracts/modules.ts`. Round 2: `src/contracts/modulesV2.ts` (BuildDryRunDiff, BuildPageContent, IConversionExecutor, IRollbackExecutor, ReconcilePage, BuildRedirectMap, GenerateHtmlStarter, GenerateSpfxScaffold, ReadThemeTokens, GenerateHtmlTemplate, SanitiseForAudit, CheckHtml, BuildHtmlReportExtras, IConvertService, IToolkitService, IToolkitPublishService).

---

## Round 1 (done)
| ID | Item | Status |
|---|---|---|
| R1-1 | Foundation: scaffold, contracts, providers, runner | done |
| R1-2 | Classic and script scanner with classification | done |
| R1-3 | HTML page inventory and dependency analysis | done |
| R1-4 | Dry-run conversion plan, costed work list and assessment reports | done |
| R1-5 | Admin dashboard web part | done |
| R1-6 | Integration, packaging, test and security review, documentation, seeding script and live-run recipe | done (live run pending, owner) |
