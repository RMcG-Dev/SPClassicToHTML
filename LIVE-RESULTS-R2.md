# LIVE-RESULTS-R2 — Round 2 live steps, run in Round 3

Counts, findings and PASS / FAIL / NOT PERFORMED only; raw output stays in the owner's local folder.

| Step | Result | Notes |
|---|---|---|
| L-10 /_html guidance | PENDING | needs the owner's browser sign-in |
| L-11a Site Pages probes (seed) | PASS | List (`$select=*`) and RootFolder/Properties read; /Properties on the list returned "Cannot find resource for the request Properties." (harmless, as documented). Neither response has any property mentioning HTML, so "Allow HTML files" is not readable through these endpoints (F-12 stays: setting not exposed). |
| L-11c HTML features (seed) | PASS | HtmlPages b35f1374 is ACTIVE at web scope on the seed site when read about 30 minutes after creation; it was NOT active during seeding, so the feature is switched on asynchronously after a new site is created (S8 was skipped for that reason). |
| L-11d CustomScriptSafeDomains (seed) | PASS | returns an empty list. |
| L-11b "Allow HTML files" toggle | NOT PERFORMED | not authorised in Round 3 |
| L-12 re-seed | NOT PERFORMED | not needed: L-8 seeds S1–S15 on a new site |
| L-13 seed-site control-centre page | PASS | see LIVE-RESULTS-R1 (L-5 / L-13). |
| L-14 Convert on the seed site | PENDING | |
| L-15 Toolkit checks | PENDING | 15b upload only if the owner confirms Allow HTML files is on |
| L-16 scanning-account access (seed site only) | PASS (no-op path only) | Site list held the seed site only. Verify: 1 site collection admin, the scan account, which is also the primary owner (the vars file sets $SeedOwner = $ScanAccount). -WhatIf Add: "no-op (already admin)". Add (typed confirmation): "no-op (already admin)". -WhatIf Remove -RespectPriorState and Remove: "kept (primary site collection administrator)". Verify after: unchanged. The add-and-remove path itself was NOT exercised, because that needs a scanning account that is not already an admin of the seed site (a second account; not authorised to create). Audit CSV kept in the local folder. |
| L-17 reset dry run | PENDING | real run not authorised |
