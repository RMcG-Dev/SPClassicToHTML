# DEMO-GUIDE — Classic to HTML Pages, 20-minute walkthrough on the seed site

This guide walks a presenter through a 20-minute demonstration of the Classic to HTML Pages control centre on **the seed site** (the dedicated test site created by `scripts/SEED-TEST-SITE.ps1`, LIVE-RUN-COMMANDS L-8 and L-12). It covers the assessment, the work list and estimate, one conversion wave, reconciliation, rollback (including the edited-page case), the HTML Toolkit and the HTML page report.

Button and heading names in **bold** are quoted from the web part’s resource file (`src/webparts/classicToHtmlPages/loc/en-us.js`) or, where noted, from the engine. If a label on screen differs, the build on the tenant is older or newer than this guide; please note the difference and update this file.

> **Live status (read before the first demo).** At the time of writing, the Round 2 live runs (LIVE-RUN-COMMANDS L-10 to L-17) had not been reported back. Everything below is built from the code, the automated tests and the seed table. Items marked **UNVERIFIED** in the text (and listed again in “What is still unverified” at the end) must be confirmed in a live rehearsal on the seed site before the first demo to an audience. Never run the demo for the first time in front of people.

---

## 1. Preparation (the day before; not part of the 20 minutes)

Run these steps from LIVE-RUN-COMMANDS.txt. Each step there is labelled LOCAL, READ-ONLY or WRITE; read the label before running it.

| # | What | LIVE-RUN-COMMANDS step | Notes |
|---|---|---|---|
| P1 | Pull main, build and test locally | L-0, L-2 (and L-13a) | `npm test` and `npm run build` must pass. |
| P2 | Deploy the Round 2 package to the app catalog | L-13b, L-13c | WRITE to the app catalog. Confirm no API permission request is pending (none is requested). |
| P3 | The seed site exists with S1–S15 | L-8 (new site) or L-12 (add Round 2 items) | Dry run (`-WhatIf`) first. Keep the new seed manifest; L-17 needs it. |
| P4 | Control-centre page on the seed site | L-13d (L-5 with the seed site URL) | Convert can only confirm the site collection that **hosts** the web part, so the page must be on the seed site. |
| P5 | Web part properties | L-5d | **Data source** = **Live (this tenant, read-only)**. **Site URLs (one per line)** = the seed site URL. **Include subsites** = On (S3 and S4 live in the `/publishing` and `/blog` subsites). **Tenant-wide scan** = Off. **Rate card** = **Default (AUD, provisional)**. Republish the page. |
| P6 | Presenter account access | L-16 (only if you present with a separate scanning account) | The scanning account should be a site collection administrator of the seed site, otherwise the coverage statement shows partial or access-denied rows. Remove the access afterwards (L-16d, L-16e). |
| P7 | Clean slate for Convert | L-17 (dry run 17a first) | Recycle any `*-modern.aspx` pages left from a rehearsal, using the rollback manifests from that rehearsal. Otherwise the dry run shows **Skip (a page with this name already exists)** for those pages (which is correct behaviour, but not the story you want to tell first). |
| P8 | Rehearse once, end to end | L-14 and L-15 | Note the scan duration, the pages in wave 1, and anything that differs from this guide. Then repeat P7. |
| P9 | Files to have ready on the presenting machine | — | A downloaded starter HTML file (for example `seed-clean.html` or a generated template from the rehearsal) in a known folder, for the local-file check. A previous set of exports (JSON, CSV, HTML report) from the rehearsal, in case the live scan misbehaves. Keep them in-tenant (they contain author names). |

**On the day, 15 minutes before:**

1. Open the control-centre page on the seed site in Edge or Chrome, signed in as the presenting account. Close other tabs that show the seed site.
2. Open the **Settings** tab and check **Data source**, **Scope** and **Sites** show the seed site only and **Tenant-wide scan** is off.
3. Run the scan once (**Start scan**) so there is a fresh assessment in this browser tab. Do **not** reload the page afterwards: a reload switches Convert mode off (by design, D-036) and you would need to scan again before converting.
4. In a second browser tab, open the seed site’s **Site Pages** library (you will need it for the edited-page step in segment I).
5. Zoom the browser to 100 % (or 125 % for a projector) and close notifications.

---

## 2. Running order at a glance

| Segment | Time | Topic | Tab |
|---|---|---|---|
| A | 0:00–1:00 | Why this matters | — |
| B | 1:00–4:00 | Assess: scan and coverage statement | **Assessment** |
| C | 4:00–5:30 | Inventory: classic pages, scripts, HTML pages | **Classic findings**, **Script customisations**, **HTML pages** |
| D | 5:30–7:00 | Work list and estimate | **Work list**, **Assessment** |
| E | 7:00–8:30 | Switch Convert mode on (typed URL, allow-list) | **Settings** |
| F | 8:30–11:00 | Plan a wave and review the dry run | **Convert** |
| G | 11:00–13:00 | Run the wave and download the manifest | **Convert** |
| H | 13:00–14:00 | Reconciliation | **Convert** |
| I | 14:00–16:30 | Rollback, including the edited-page “manual” case | **Convert** |
| J | 16:30–19:00 | HTML Toolkit: theme, template, checks | **HTML Toolkit** |
| K | 19:00–20:00 | HTML page report and close | Export bar |

---

## 3. The walkthrough

### A. Why this matters (0:00–1:00)

**Say:** Microsoft is retiring classic SharePoint experiences in two phases. From 1 March 2027 new classic publishing sites can no longer be created. From 1 October 2028 classic user-created pages become read-only and custom script can no longer be added or updated. Nothing is deleted, but pages with script stop being maintainable. This control centre tells you what you have, what it will take, and then helps you move it safely, one reviewed wave at a time.

**Show:** the web part heading **Classic to HTML Pages - assessment** and the line under it (“The scan is read-only.”).

### B. Assess: scan and coverage statement (1:00–4:00)

**Click:** **Start scan** (in the scan controls). If you already scanned during preparation, point at the finished status instead and only rescan if the rehearsal showed the seed site scans in well under a minute.

**Show:**
- The status line (for example **Scan finished: {n} of {n} sites processed.**) and that **Pause**, **Resume** and **Cancel** exist for large scopes.
- On the **Assessment** tab, the **Coverage** section: “This assessment covers only the {n} sites listed below…”, the **Per-site scan status** table (**Site**, **Status**, **Pages inspected**, **Reasons**) and **Known limitations**.
- The **Summary** cards: **Sites**, **Classic pages by type**, **Scripts by profile**, **HTML pages by risk**, **Total estimate** with the **CALIBRATE** badge.

**Say:**
- The scan only reads. It runs as the signed-in person, with that person’s permissions, so it can only report what that account can see. That is why the report opens with a coverage statement and never claims more than it read.
- Before an assessment the scanning account is made a site collection administrator of each site in scope, with a script that keeps an audit trail and takes the access away again afterwards.
- The **CALIBRATE** badge means the rate card still holds placeholder values; the figures are indicative and not a quote.

**Recovery tips:**
- **Status shows Access denied or Partial:** the presenting account lacks access. Say so plainly (“this is the coverage statement doing its job”) and switch to the prepared exports. Fix with L-16 afterwards.
- **“SharePoint asked the scan to slow down…”:** throttling; the scan retries on its own. Carry on talking about coverage.
- **The scan cannot start (“There is no valid site to scan…”):** the **Site URLs** property is empty or on another host. Check the **Settings** tab, **Settings problems** list.
- **Everything shows fictitious data and a blue notice:** the data source is **Demo data**. Either continue in demo mode (the full pipeline runs over a fictitious tenant and nothing is contacted) or edit the web part and set **Data source** to **Live (this tenant, read-only)**.

### C. Inventory (4:00–5:30)

**Click:** **Classic findings**, then **Script customisations**, then **HTML pages**.

**Show (seed table in LIVE-RUN-COMMANDS L-8):**
- Classic findings: **Wiki page** (S1 Seed-Wiki, S10 Seed-TwoColumns, S13, S14), **Web part page** (S2, S11), **Publishing page** (S3, S12), **Blog page** (S4).
- Script customisations: S5 (**Presentational only**), S6 (**SharePoint data**, lists only), S7 (**Third-party library**, attached as a Content Editor link).
- HTML pages: S8 `seed-clean.html` (**Low**), `seed-chart.html` (**Medium**), `seed-external.html` (**High**). Open **Details** on the high-risk page to show **Why this risk rating** and **Dependencies**.

**Say:** Every finding carries plain-language reasons. HTML pages are rated by what will and will not work inside SharePoint’s HTML page sandbox.

**Recovery tips:**
- **No HTML pages listed:** S8 is only seeded when the HTML pages feature is active on the seed site (L-8 table). Say that, and move on.
- **A seed page shows a different disposition from the table:** do not improvise an explanation; note it and check it against L-8c/L-12d afterwards (this comparison is **UNVERIFIED** until the live run reports back).

### D. Work list and estimate (5:30–7:00)

**Click:** **Work list**. Use **Filter by disposition** to show **Auto convert**, then **All dispositions**.

**Show:** the **Disposition**, **Complexity** and **Estimate** columns. Expected on the seed site: S1 and S10 **Auto convert**; S2 and S11 **Auto convert** or **Assisted convert**; S3, S4, S12, S13 **Assisted convert**; S5 and S6 **HTML page candidate**; S7 **Rebuild in SPFx**; S14 **Manual review** (it is linked from navigation, so it is not retired).

**Say:** The work list is the plan. Each disposition has a reason, and the estimate is itemised so the customer can see exactly where the hours come from. The fixed-price assessment fee is reported separately from the conversion estimate. (See docs/RATE-CARD-GUIDE.md for how the rates are set.)

**Optional (if time):** on the export bar, **Download CSV** > `worklist.csv`.

### E. Switch Convert mode on (7:00–8:30)

**Click:** **Settings**. Scroll to the **Convert mode** section.

1. Read out the warning: “Convert mode creates new pages in the sites you list. Originals are never changed or deleted.”
2. In **Target allow-list (one site URL per line, inside this site collection)** type the seed site URL. Check the line **1 of 20 site collections listed.**
3. Leave **Wave size (pages per wave)** at 10 and **Publish created pages** at **Off - pages stay as drafts for review**.
4. Switch **Convert mode (this browser session only)** on. A confirmation group appears: “To switch Convert mode on, type this site collection URL exactly:” followed by the URL.
5. Type the URL into **Target site collection URL** and select **Confirm** (the button stays disabled until the text matches).
6. Show **Confirmed site collection:** and the new **Convert** tab that has appeared next to **HTML Toolkit**.

**Say:** Convert is off on every page load. Switching it on needs the site collection URL typed out, and every page the tool creates must sit inside the allow-list, which itself must sit inside that confirmed site collection. The provider re-checks all of this on every write, not just the screen.

**Recovery tips:**
- **Set the allow-list, wave size and publish option before you confirm, and do not change them afterwards.** Changing a Convert setting after planning reloads the Convert tab with a fresh, empty run (the plan, dry run and progress are kept per setting combination).
- **“The URL you typed does not match. Convert mode stays off.”:** type the URL shown in the confirmation text. Differences in letter case, surrounding spaces and a trailing slash are tolerated; anything else (for example `http` instead of `https`, or a subsite path) is not.
- **An allow-list line shows “outside the site collection you confirm below…”:** the URL is not inside the hosting site collection; the line is ignored. Use the seed site URL itself.
- **No Convert tab:** Convert mode is not on (check **Convert mode is on for this browser session…** under the toggle) or the page was reloaded.

### F. Plan a wave and review the dry run (8:30–11:00)

**Click:** **Convert**.

1. Under **1. Plan waves**: in **Site collections** keep the seed site ticked. In **Dispositions to convert**, keep **Auto convert** and untick **Assisted convert** for a short first wave. Point out the greyed dispositions and their reasons (script routes, Retire, Manual review).
2. Point at **New pages stay as drafts for review (they are not visible to readers).**
3. Select **Plan waves**. Under **2. Waves** the **Planned waves (n)** table appears.
4. Select **Prepare dry run** on wave 1. The spinner says **Preparing the dry run (reading only)...**.
5. Under **3. Review the dry run**, show the totals line (**Create: n. Skip: n. Refuse: n.**) and one page card: **Action**, **Original page**, **New page** (`<name>-modern.aspx` next to the original), **Sections**, **Mapped web parts**, **Items without an automatic mapping**, **Notes**.

**Say:** Nothing has been written yet. The dry run reads the original pages and shows exactly what will be created, where, and what could not be mapped automatically. New pages go next to the originals as `-modern` drafts. If a page of that name already exists the tool skips it; it never overwrites.

**Expected wave 1 on the seed site:** S1 `Seed-Wiki` and S10 `Seed-TwoColumns`, plus S2/S11 if they were classified **Auto convert** (L-14b). Confirm in the rehearsal.

**Recovery tips:**
- **Prepare dry run is disabled:** a previous wave’s rollback manifest has not been downloaded (yellow bar “Download the rollback manifest for wave {n}…”). Download it from that wave’s **6. Downloads** section.
- **“No pages matched the sites and dispositions you selected. Nothing to convert.”:** the assessment in this tab is empty or from another scope; run **Start scan** again on the seed site.
- **A card says Refuse with “Target is outside the allow-list”:** the allow-list does not contain the site of that page (for example the `/publishing` subsite). That is the safety rail working; say so.

### G. Run the wave and download the manifest (11:00–13:00)

1. Tick **I have reviewed this dry run**. **Approve and run** becomes available.
2. Select **Approve and run**. Under **4. Progress for wave 1** show the progress bar, **Converting page {n} of {n}**, and the **Pause**, **Resume** and **Cancel wave** buttons.
3. When the status reads **Wave 1 finished: Completed**, go to **6. Downloads**. The red bar says **Download the rollback manifest now; it is required to undo this wave.** Select **Download rollback manifest (rollback-manifest-wave-1.json)**. The bar turns green.
4. Point at the other downloads: `redirect-map.csv`, `redirect-map.json`, `inbound-links-to-update.csv`, `conversion-run.json` and `reconciliation-report-wave-1.html`.

**Say:** Waves are deliberately small and can be paused or cancelled between pages. The rollback manifest lists every object this run created; the next wave cannot start until it has been downloaded. The redirect map and inbound-link list tell the site owner which links to update; the tool does not change any original page.

**Recovery tips:**
- **A page shows Failed:** read **Details**. Throttling pauses the wave for the time SharePoint asks and does not retry the page (so there is never a second draft); the page can go in a later wave.
- **“SharePoint changed the file name”:** the created draft is in the manifest and can be rolled back; report it after the demo.
- **Page creation fails for every page:** the page creation endpoint (`/_api/sitepages/pages`) is **UNVERIFIED** live (FINDINGS F-07). Switch to the prepared rehearsal outputs, or switch the data source to **Demo data** to show the same flow over the fictitious tenant.

### H. Reconciliation (13:00–14:00)

**Show:** under **5. Results**, the table (**Original page**, **New page**, **Status**, **Reconciliation**, **Details**). Select **Show checks** on one row to open **Reconciliation checks** (**Check**, **Outcome**, **Expected**, **Found**, **Reason**). Optionally open `reconciliation-report-wave-1.html` from the downloads.

**Say:** After each page is created the tool reads it back and compares it with the original: sections, text, web parts mapped, links and images. The best possible result is **Pass with notes**, because author and dates are intentionally not carried across (the new page carries a visible “converted from” note instead). The links between S1, S10 and S11 (seed item S15) show how internal links are handled.

**Optional (30 seconds):** in the second browser tab, refresh **Site Pages** and show the new `*-modern.aspx` drafts next to the untouched originals.

### I. Rollback, including the edited-page “manual” case (14:00–16:30)

1. **In the second browser tab** (Site Pages on the seed site), open one of the new `*-modern.aspx` drafts, edit one word, and save it as a draft. Note its name. (Rehearse this; it takes about 40 seconds.)
2. Back in the control centre, under **7. Roll back this wave**, read the intro (“Rollback moves pages this wave created to the site recycle bin, only when nobody has changed them since. Originals are never touched.”).
3. Select **Preview rollback**. The **Rollback preview** table lists each created page with **Action**: **Recycle** for the untouched pages and **Manual action needed** for the page you edited, with the reason.
4. Select **Recycle {n} page(s)**. The confirmation dialog **Recycle these pages?** lists exactly the pages that will be recycled. Select **Recycle**.
5. Show **Rollback results** (**Recycled**, and **Manual action needed** for the edited page).

**Say:** Rollback only ever recycles objects this run created, and only when they are exactly as the run left them. Someone edited that page, so the tool leaves it for a person to decide. Recycled pages stay in the site recycle bin and can be restored. Originals are never touched.

**Recovery tips:**
- **The edited page shows Recycle instead of Manual action needed:** the edit was not saved (check the version in Site Pages) or the preview ran before the save. Preview again. If it still says Recycle, stop and record it: this case is covered by automated tests but is **UNVERIFIED** live until L-14f reports back.
- **The page was reloaded before rollback:** the in-memory run is gone and rollback from the screen is no longer possible (by design, D-055). Use LIVE-RUN-COMMANDS L-17 with the downloaded rollback manifest after the demo.
- **After the demo:** the edited page remains. L-17 can recycle it with `-RollbackManifestPath` and `-IncludeModified`, after checking it.

### J. HTML Toolkit: theme, template, checks (16:30–19:00)

**Click:** **HTML Toolkit**.

1. **Site theme:** keep **Site URL** as the seed site and select **Read theme**. Show **Theme source: the site theme.** (or the partial/fallback text), the **Palette** and **Semantic colours** swatches and **Fonts**.
2. **Page templates:** in **Template** choose **Key figures** (template names come from the engine: **Landing page**, **Article**, **Card gallery**, **Key figures**). Fill **Page title** and one KPI (**Label**, **Value**). Select **Generate**.
3. Show **Generated page**: **Colour contrast against WCAG 2.2 AA** table, then **Preview** (“Preview with scripts disabled…”). Select **Download .html**.
4. **Check an HTML page:** under **Page to check** choose **An HTML file in a site’s Site Pages library**, select **List HTML files**, pick `seed-external.html` in **HTML file**, select **Check this file**. Alternatively choose **A file on this computer** and check the file you just downloaded.
5. Show the **Check report**: **What was checked**, the limitations note (“Dynamic content was not evaluated…”), the **Summary** table by **Accessibility**, **Brand** and **Sandbox compatibility**, and one finding with **How to fix:** and **WCAG success criteria**. Point at **Rendered accessibility audit (axe-core)**.

**Say:** Uploaded HTML pages do not inherit the site theme, so the templates bake the theme’s colours and fonts in and are fully self-contained. Before anything is published, the check runs accessibility, brand and sandbox rules on a sanitised copy; the page’s own scripts are removed and never run.

**Upload (mention only):** **Upload to Site Pages** needs Convert mode, a per-file approval (**Approve this exact file**) and, because the “Allow HTML files” library setting cannot be read, a confirmation that an administrator checked it. Do not upload in the demo unless the rehearsal (L-15b) did it successfully.

**Recovery tips:**
- **“Did not run: … Only the static checks are included.”** next to **Rendered accessibility audit (axe-core)**, or an empty preview: SharePoint’s own Content Security Policy may block the sandboxed audit inside the page. This is **UNVERIFIED** (FINDINGS F-13a, L-15). Say: “the static rules still ran and the report says plainly that the rendered audit did not”. That is the honest fallback by design.
- **Theme source shows default colours:** the theme can only be read for the site hosting the web part (D-038). Use the seed site URL.
- **No HTML files listed:** S8 was not seeded (HTML pages feature not active). Use the local-file option.

### K. HTML page report and close (19:00–20:00)

**Click:** on the export bar, **Download HTML report**. Open the downloaded file.

**Show:** the report opens with the **Coverage statement**, then the **Fixed-price assessment summary** (marked provisional while the rate card is CALIBRATE), **Per-site conversion quote**, **Itemised work list**, **HTML page inventory** and the section **HTML pages: checks, creators and rendering** (**Pages that will not render correctly**, **Pre-publish check results**, which now includes the Site Pages file you just checked, and **Pages by creator**). These report headings come from the engine (`src/engine/report/strings.ts`, `src/engine/scan/html-extras/writers.ts`).

**Say:** Every report is static, script-free and labelled “keep in-tenant”, because it includes author and editor names. That is the assessment deliverable; the conversion waves are the follow-on work, priced from the same work list.

**Close:** “Read-only assessment, honest coverage, reviewed waves, nothing overwritten, nothing deleted, and every change can be rolled back.”

---

## 4. After the demo

1. Download any manifests you have not saved, then close the tab (Convert mode switches off).
2. Reset the seed site (L-17, dry run first) using the seed manifest and the rollback manifest from the demo.
3. If a separate scanning account was given access, remove it (L-16d, L-16e) and keep the audit CSV.
4. Delete local exports when no longer needed (they contain personal data).
5. Record anything that differed from this guide, and update this file.

## 5. What is still unverified (confirm in the live run before the first demo)

| Item | Where it shows in the demo | How to confirm |
|---|---|---|
| Page creation through `/_api/sitepages/pages`, exact rights, server renames, CanvasContent1 accepted as generated (F-07) | G | L-14b–L-14d |
| Reconciliation results on real pages, including S15 links | H | L-14b step 5 |
| Edited page listed as **Manual action needed**; rollback recycles only unmodified pages | I | L-14f, L-14g |
| A repeated completed wave creates nothing (W7) | Optional in F | L-14e |
| axe-core running inside SharePoint’s page CSP; template preview rendering (F-13a) | J | L-15a |
| Seed dispositions match the L-8 table (S1–S15) on a live scan | C, D | L-8c, L-12d |
| S8 HTML pages present (depends on the HTML pages feature) | C, J | L-1d, L-11c |
| Custom script state source on the coverage statement (owner heuristic or unknown) | B | L-6 step 5 |
| Scan duration on the seed site (decides whether to scan live in segment B) | B | L-6 step 3 |
| Upload of a generated file to Site Pages, and whether “Allow HTML files” is readable anywhere (F-12) | J (mention only) | L-11, L-15b |
| Whether the scan result survives a page reload in the same tab (assumed not; do not reload) | Preparation | Rehearsal |
