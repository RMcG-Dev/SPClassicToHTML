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
| $ClientId and $ScanAccount filled in | FAIL | both still held the "PASTE-" placeholder; Phase L stopped and the owner was asked |
| Tenant host reachable | PASS | HTTPS answered 302 (sign-in redirect) |

## Steps

| Step | Result | Notes |
|---|---|---|
| L-0 sync | PASS | The local folder was an empty repository; fetched origin and checked out main at 1270a49. |
| L-0 tags | PASS | contracts-v1 (34575cf) and contracts-v2 (65c9215) created as annotated tags and pushed; `git ls-remote` lists both. |
| L-1a PnP.PowerShell | PASS | already installed (3.4.1). |
| L-1b app registration | NOT PERFORMED | not authorised in Round 3; no Entra app is registered by the build session. |
| L-1c to L-1g | PENDING | needs $ClientId and the owner's sign-in. |
| L-2 build | PASS (with one blocked suite) | `npm ci` and `npm run build` succeeded and produced the .sppkg (about 516 KB). First `npm test`: 23 failures, 22 of them because generated schema and demo files were checked out with CRLF (fixed, D-062) and 1 suite that could not run because the machine's real-time protection removed `fixtures/toolkit/params.ts` (D-063, open). After the fix: lint 0 errors (10 existing warnings); tests 1869 passed, 1 skipped, 1 suite blocked. |
| L-3 deploy | PENDING | |
| L-4 permission requests | PENDING | |
| L-5 control-centre page (test site) | PENDING | |
| L-6 scan (test site, then seed site) | PENDING | |
| L-7 checks | PENDING | |
| L-8 seed | PENDING | |
| L-9 clean-up | NOT PERFORMED | not authorised in Round 3. |
