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
| L-16 scanning-account access (seed site only) | PENDING | needs $ScanAccount |
| L-17 reset dry run | PENDING | real run not authorised |
