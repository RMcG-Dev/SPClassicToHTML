# BUILD-PLAN - Classic to HTML Pages, Round 1

## Committed items (six)
| ID | Item | Phase / workstream | Status |
|---|---|---|---|
| R1-1 | Foundation: scaffold, contracts, providers, runner | Phase 0 + WS-A | done |
| R1-2 | Classic and script scanner with classification | WS-B | done |
| R1-3 | HTML page inventory and dependency analysis | WS-C | done |
| R1-4 | Dry-run conversion plan, costed work list and assessment reports | WS-D | done |
| R1-5 | Admin dashboard web part | WS-E | done |
| R1-6 | Integration, packaging, test and security review, documentation, seeding script and live-run recipe | Phase 2 + WS-F | done (live run pending, owner) |

## Phases
- **Phase 0 (sequential, main agent):** 0.1 FINDINGS.md; 0.2 SPFx 1.24.2 scaffold with lint, prettier, Jest, .gitignore, CLAUDE.md; 0.3 contracts and JSON schemas, tag `contracts-v1`; 0.4 document skeletons.
- **Phase 1 (parallel, one agent and worktree per workstream, branched from `contracts-v1`):** WS-A to WS-F. Merge order A, B, C, D, E, F; after each merge run build, lint and all tests.
- **Phase 2 (main agent, then a fresh review agent):** wire UI to engine, end-to-end run on fixtures, package the .sppkg, independent code and security review, update all documents.

## Workstream ownership (edit only your own paths)
| WS | Branch | Paths |
|---|---|---|
| A | ws-a-engine-core | src/engine/providers, src/engine/runner, tests/contract, tests/runner |
| B | ws-b-classic-scanner | src/engine/scan/classic, src/engine/classify, fixtures/classic, tests/classic |
| C | ws-c-html-analyser | src/engine/scan/html, fixtures/html, tests/html |
| D | ws-d-plan-costing-reports | src/engine/convert, src/engine/costing, src/engine/report, fixtures/rates, tests/report |
| E | ws-e-dashboard | src/webparts/classicToHtmlPages, src/ui, tests/ui |
| F | ws-f-seeding-docs | scripts (except scripts/dev), LIVE-RUN-COMMANDS.txt |

Shared, main-agent only: src/contracts, src/engine/index.ts, src/engine/shared, package.json, config/, root documents.

## Seams
See `src/contracts/modules.ts`: `ISiteScanner` (classic, html), `ClassifyFindings`, `AnalyseHtmlDocument`, `BuildConversionPlan`, `PriceWorkItems`, `WriteJsonReport`, `WriteCsvReports`, `WriteHtmlReport`, `IAssessmentService`.
