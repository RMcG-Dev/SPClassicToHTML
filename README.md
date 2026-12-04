# Classic to HTML Pages

A licence-free SharePoint Framework (SPFx 1.24.2) solution that assesses a SharePoint Online tenant for classic pages, classic publishing sites, script-based customisations and the new SharePoint HTML pages, and produces a coverage-honest, costed work list.

Round 1 is **read-only**: it never writes to the tenant.

- Product and rules: [CLAUDE.md](CLAUDE.md)
- Research and verified facts: [FINDINGS.md](FINDINGS.md)
- Plan: [BUILD-PLAN.md](BUILD-PLAN.md) - Decisions: [DECISIONS.md](DECISIONS.md) - Backlog: [BACKLOG.md](BACKLOG.md)
- Permissions: [PERMISSIONS.md](PERMISSIONS.md) - Tests: [TEST-PLAN.md](TEST-PLAN.md)
- Commands to run against a tenant: [LIVE-RUN-COMMANDS.txt](LIVE-RUN-COMMANDS.txt)

## Develop
```powershell
npm ci
npm test          # unit, contract, report and security tests
npm run lint
npm run build     # produces sharepoint/solution/classic-to-html-pages.sppkg
npm run start     # hosted workbench (set SPFX_SERVE_TENANT_DOMAIN first)
```
Requires Node.js 22.14+ (or 24, 26).
