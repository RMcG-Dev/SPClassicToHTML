# RATE-CARD-GUIDE — Setting the CALIBRATE rates

The conversion estimate and the fixed assessment fee are calculated from a **rate card**. The product ships one rate card, **Default (AUD, provisional)** (id `default-aud`), whose values are all **CALIBRATE placeholders**. While a rate card has `calibrate: true`, every estimate is labelled provisional: the dashboard shows the **CALIBRATE** badge and “Provisional: the rate card still holds placeholder values.”, and the HTML report says the figures “are indicative only and are not a quote”.

This guide explains every field, what it drives, how to calibrate the values from a pilot wave, and where the rate card is configured.

Sources in the code: the contract `src/contracts/rateCard.ts` (`IRateCard`), the default values `src/engine/costing/defaultRateCard.ts` (identical to `fixtures/rates/default-aud.json`; a test asserts they are equal), the costing `src/engine/costing/priceWorkItems.ts`, validation `src/engine/costing/validateRateCard.ts`, and the complexity rules `src/engine/classify/classifyFindings.ts` and `src/engine/classify/rules.ts`. Decision D-021 records the costing model.

---

## 1. How an estimate is built

Each **work item** in the work list (one classic page, one publishing site, one stand-alone script, or one medium- or high-risk HTML page) is priced like this:

1. Add up the **component hours** for the item (table below).
2. Multiply the sum by the item’s **complexity multiplier** (simple, moderate or complex). The multiplier applies to the whole item, including script rebuild hours.
3. Round hours to the nearest 0.25.
4. **Amount** = hours × `hourlyRate`, rounded to cents.

| Work item | Component hours |
|---|---|
| Classic page (not Retire) | `basePageHours[page type]` + `dispositionHours[disposition]` + (RebuildSPFx only) one `scriptRebuildTiers` entry per script on the page |
| Classic page marked Retire | `dispositionHours.Retire` only (no base page hours; complexity is always simple) |
| Publishing site | `publishingSiteHours` + `dispositionHours[disposition]` |
| Stand-alone script (for example a custom master page script not tied to a page in the scan) | `dispositionHours[disposition]` + (RebuildSPFx only) the script’s rebuild tier |
| HTML page, medium risk | `htmlPageReviewHours.medium` + `dispositionHours.ManualReview`, complexity moderate |
| HTML page, high risk | `htmlPageReviewHours.high` + `dispositionHours.ManualReview`, complexity complex |

Then, for the whole assessment:

- **Conversion subtotal** = sum of item amounts.
- **Contingency** = subtotal × `contingencyPercent` ÷ 100.
- **Conversion total including contingency** = subtotal + contingency.
- **Assessment fee (fixed price)** = `assessment.baseFee` + `assessment.perSiteFee` × sites in scope. It is reported **separately** and is never included in the conversion total.

Every item carries an itemised **breakdown** (for example “Base page effort (WikiPage)”, “Disposition effort (AutoConvert)”, “Script rebuild: Medium script …”, “Complexity adjustment (moderate, x1.25)”), which appears in `worklist.csv` (column `breakdown`) and in the JSON export. The HTML report’s itemised work list shows each item’s hours and amount.

Conservative fallbacks (each is labelled in the breakdown):
- page type not available → the **highest** `basePageHours` value is used;
- HTML risk not available → `htmlPageReviewHours.high` is used;
- script length not available → the **largest** script tier is used;
- an unrecognised disposition → `dispositionHours.ManualReview` is used.

Each script is charged a rebuild tier **once**, even if more than one page uses it.

## 2. Every field, what it drives

Default values are shown for reference only. **All of them are placeholders** and must not be quoted to a customer.

| Field | Default (placeholder) | Unit | What it drives | Calibrate from |
|---|---|---|---|---|
| `id` | `default-aud` | text | Identifies the card in the property pane, the report (“Rate card: {name} ({id}) …”) and every estimate (`rateCardId`). | Give each calibrated card its own id; never reuse an id for different values. |
| `name` | Default rate card (AUD) - CALIBRATE placeholder values | text | Shown in the report’s rate card line and the provisional notice. | A name the customer may see. |
| `currency` | `AUD` | ISO code | Formatting of every amount. No conversion is done. | Your quoting currency. |
| `hourlyRate` | 180 | currency per hour | Multiplies all estimated hours. One blended rate for all work. | Your blended delivery rate (excluding GST, or state which). |
| `calibrate` | `true` | true/false | `true` labels every estimate provisional (badge, notices, `provisional` flag in JSON). | Set to `false` only after section 3 is complete. |
| `basePageHours.WikiPage` | 1.5 | hours per page | Base effort for each wiki page that is not retired. | Pilot: fix-up and review time per wiki page. |
| `basePageHours.WebPartPage` | 2 | hours per page | As above, web part pages. | Pilot: web part pages. |
| `basePageHours.PublishingPage` | 3 | hours per page | As above, publishing pages (page fields, layouts). | Pilot: publishing pages. |
| `basePageHours.BlogPage` | 1 | hours per page | As above, classic blog posts. | Pilot: blog posts. |
| `basePageHours.AspxPage` | 4 | hours per page | As above, custom ASPX pages (always at least moderate complexity). | Pilot, or a sample review; these vary widely. |
| `basePageHours.DelveBlogPage` | 0.5 | hours per page | As above, Delve blog pages. | Sample review. |
| `dispositionHours.AutoConvert` | 0.25 | hours per item | Running the Convert wave for the page and reviewing the side-by-side draft. | Pilot: wave run time plus draft review per page. |
| `dispositionHours.AssistedConvert` | 1.5 | hours per item | As above, plus hand work on unmapped web parts and layouts. | Pilot: assisted pages. |
| `dispositionHours.RebuildSPFx` | 4 | hours per item | Design and requirements for an SPFx rebuild (the build itself is the script tier). | Previous SPFx rebuilds. |
| `dispositionHours.HtmlPageCandidate` | 3 | hours per item | Turning a script page into an HTML page from the starter file, testing data access. | Pilot: one or two starter-file conversions. |
| `dispositionHours.Retire` | 0.25 | hours per item | Confirming with the owner and recording the decision. Retire items get only this. | Owner sign-off time per page. |
| `dispositionHours.ManualReview` | 1 | hours per item | A person deciding what to do (also used for medium and high-risk HTML pages). | Review time per item. |
| `complexityMultiplier.simple` | 1 | factor | Applied to simple items. Keep at 1 so other fields carry the base effort. | Normally leave at 1. |
| `complexityMultiplier.moderate` | 1.25 | factor | Applied to moderate items. | Pilot: actual ÷ estimate for moderate items. |
| `complexityMultiplier.complex` | 1.75 | factor | Applied to complex items (also every high-risk HTML page). | Pilot: actual ÷ estimate for complex items. |
| `scriptRebuildTiers[]` | up to 2,000 characters: 6 h; up to 10,000: 16 h; above: 40 h | characters, hours, label | For RebuildSPFx items only: the first tier whose `maxScriptLength` covers the script length is charged once per script. The last tier is the catch-all and should have a very large `maxScriptLength`. | Past rebuilds grouped by script size. |
| `publishingSiteHours` | 8 | hours per site | Layout mapping and review per publishing site (plus disposition hours). | Pilot: one publishing site. |
| `htmlPageReviewHours.low` | 0.5 | hours per page | **Not used by the current classification**: low-risk HTML pages produce no work item. Keep a sensible value in case that changes. | — |
| `htmlPageReviewHours.medium` | 1.5 | hours per page | Review of a medium-risk HTML page. | Pilot: HTML page checks and fixes. |
| `htmlPageReviewHours.high` | 4 | hours per page | Review and rework of a high-risk HTML page. | As above. |
| `assessment.baseFee` | 2,500 | currency | Fixed part of the assessment fee. | Your fixed engagement cost (kick-off, deployment, read-out). |
| `assessment.perSiteFee` | 150 | currency per site | Per site in scope (scan, coverage follow-up, review). | Time per site in previous assessments. |
| `contingencyPercent` | 10 | percent (0 to 100) | Added to the conversion subtotal. Not applied to the assessment fee. | Your risk appetite; see 3.4. |
| `notes` | CALIBRATE warning | text (optional) | Free text kept with the card. | Record when and how the card was calibrated. |

**Validation.** A rate card is refused (and no estimate is produced) unless every number is present, finite and not negative, `contingencyPercent` is at most 100, every page type, disposition, complexity and HTML risk key is present, and there is at least one script tier with a positive `maxScriptLength` and a label.

**How complexity is assigned** (from `src/engine/classify`, for reference when reading pilot results): a classic page is simple, moderate or complex by the highest of its web part count (up to 3 simple, up to 8 moderate), text length (up to 5,000 characters simple, up to 30,000 moderate) and scripts (one script up to 2,000 characters simple; up to 3 scripts and 10,000 characters moderate). Unmappable web parts, custom layouts and custom ASPX pages are at least moderate. Publishing sites go by page count (up to 10 simple, up to 100 moderate) and layouts in use (up to 2 simple, up to 5 moderate), at least moderate with a custom master page or custom layouts.

## 3. Calibrating from a pilot wave

The aim is to replace each placeholder with a value measured on real work, so that the estimate for the rest of the portfolio is defensible.

### 3.1 Choose the pilot

- One wave of 10 to 20 pages on one site, chosen to cover the dispositions and page types that dominate the work list (filter the **Work list** tab by disposition and look at the counts).
- Include at least a few moderate and complex items, one publishing site if there are any, and one or two HTML page candidates if they are common.
- Record the rate card id and values used for the estimate before you start.

### 3.2 Measure

1. Before the wave, export `worklist.csv` (export bar, **Download CSV**). It holds each item’s disposition, complexity, estimated hours and breakdown.
2. During the work, record actual time **per page**, split into the same components as the estimate:
   - **conversion run and draft review** → compares with `dispositionHours` (AutoConvert, AssistedConvert);
   - **page fix-up** (content, layout, unmapped web parts, images, links) → compares with `basePageHours`;
   - **script rebuild** (RebuildSPFx) → compares with the script tier;
   - **HTML page work** → compares with `dispositionHours.HtmlPageCandidate` or `htmlPageReviewHours`;
   - **owner decisions** (Retire, Manual review) → compares with those disposition hours.
3. Keep the wave’s downloads (`conversion-run.json`, the reconciliation report): pages that reconciled with notes or failed explain outliers.
4. Exclude one-off set-up time (learning the tool, deployment, access) from per-page figures; it belongs in `assessment.baseFee` or your project overhead.

### 3.3 Adjust

Compare actual with estimated hours **per component and per group** (page type × disposition × complexity), not just in total:

- If one **disposition** is off across all page types, change that `dispositionHours` value.
- If one **page type** is off across dispositions, change that `basePageHours` value.
- If **moderate or complex** items are off but simple ones are right, change the multiplier: new multiplier ≈ (actual hours ÷ the item’s hours before the multiplier).
- If script rebuilds are off, move the tier hours or the tier boundaries (`maxScriptLength`).
- Use averages over several pages; do not tune to a single outlier. Round to the nearest 0.25 hour.
- Keep `complexityMultiplier.simple` at 1.

Then re-price the pilot with the new values (rescan, or compare by hand) and check the estimate is now close to the actuals. Run a second wave before setting `calibrate` to `false` if the first pilot was small or one-sided.

### 3.4 Contingency

Contingency is for genuine unknowns (content owners unavailable, pages that change during the project), not for correcting a biased rate. Fix systematic differences in the component hours first; then set `contingencyPercent` from the spread you still see across the pilot pages.

### 3.5 When to clear the CALIBRATE flag

Set `calibrate` to `false` only when every value the customer’s work list actually uses has been measured or reviewed, and record the date and the basis in `notes`. The report then drops the provisional wording, so the figures will be read as a quote.

## 4. Worked example (ILLUSTRATIVE ONLY)

> **All numbers in this section are made up, rounded for readability, and are not recommended rates.** They show the arithmetic only.

### 4.1 An illustrative calibrated card

`hourlyRate` 200 (AUD); `basePageHours` WikiPage 2, WebPartPage 2; `dispositionHours` AutoConvert 0.5, AssistedConvert 2, RebuildSPFx 4, HtmlPageCandidate 3, Retire 0.25, ManualReview 1; multipliers 1 / 1.25 / 1.75; script tiers 6 / 16 / 40 hours; `publishingSiteHours` 8; `htmlPageReviewHours` medium 2, high 4; `contingencyPercent` 10; `assessment` base fee 3,000, per site 200.

### 4.2 An illustrative portfolio of 5 sites

| Items | Disposition, complexity | Hours per item | Hours |
|---|---|---|---|
| 40 wiki pages | Auto convert, simple | (2 + 0.5) × 1 = 2.5 | 100 |
| 10 web part pages | Assisted convert, moderate | (2 + 2) × 1.25 = 5 | 50 |
| 2 wiki pages, one 5,000-character script each | Rebuild in SPFx, complex | (2 + 4 + 16) × 1.75 = 38.5 | 77 |
| 1 publishing site | Assisted convert, moderate | (8 + 2) × 1.25 = 12.5 | 12.5 |
| 3 high-risk HTML pages | Manual review, complex | (4 + 1) × 1.75 = 8.75 | 26.25 |
| 5 empty, unlinked pages | Retire, simple | 0.25 | 1.25 |
| **Total** | | | **267** |

- Conversion subtotal: 267 × 200 = **AUD 53,400**
- Contingency (10 %): **AUD 5,340**
- Conversion total including contingency: **AUD 58,740**
- Assessment fee (separate): 3,000 + 200 × 5 = **AUD 4,000**

### 4.3 An illustrative pilot adjustment

The pilot converts 10 simple wiki pages with Auto convert. The card above estimates 10 × 2.5 = 25 hours. The timesheets show:

| Component | Estimated per page | Measured total | Measured per page |
|---|---|---|---|
| Conversion run and draft review (`dispositionHours.AutoConvert`) | 0.5 | 8 h | 0.8 |
| Page fix-up (`basePageHours.WikiPage`) | 2 | 27 h | 2.7 |
| **Total** | **2.5** | **35 h** | **3.5** |

Adjustment: `dispositionHours.AutoConvert` 0.5 → **0.75** (0.8 rounded to the nearest 0.25) and `basePageHours.WikiPage` 2 → **2.75** (2.7 rounded). The new estimate for the 40 wiki pages in 4.2 becomes (2.75 + 0.75) × 1 × 40 = 140 hours instead of 100. Because the fix-up time is the larger gap, look at the reconciliation notes for those pages too: if most of it was one recurring issue (for example images), it may be cheaper to fix that once than to carry it in the rate.

## 5. Where the rate card is configured

- **Choosing a card (property pane).** Edit the control-centre page, select the web part, open **Edit properties**, group **Costing**, field **Rate card**. The options come from `RATE_CARD_OPTIONS` in `src/ui/settings.ts`; today the only option is **Default (AUD, provisional)**. The **Settings** tab shows the effective **Rate card**. A new scan is needed for a changed card to take effect.
- **Changing values.** The values are not editable in the user interface in this version. They live in code:
  - to change the default card: edit `src/engine/costing/defaultRateCard.ts` **and** `fixtures/rates/default-aud.json` identically (a test checks they match; the JSON must validate against `src/contracts/schemas/RateCard.schema.json`);
  - to add a calibrated card alongside the default: add it to `RATE_CARDS` in `src/engine/assessment.ts`, add its id to `RATE_CARD_OPTIONS` in `src/ui/settings.ts`, and add a label `RateCard_<id>` to `src/webparts/classicToHtmlPages/loc/en-us.js` and `mystrings.d.ts`.
  - Then run `npm test` and `npm run build`, and redeploy the package (LIVE-RUN-COMMANDS L-13).
- **Before committing real rates,** consider whether your commercial rates should be in this repository at all. Rates are not customer data, but they may be commercially sensitive; keeping calibrated cards out of a shared repository (and the decision on how to load them) is the owner’s call. The repository must never contain customer names in card ids or names.

## 6. Checklist

- [ ] Every value in the card used for the customer was measured in a pilot or reviewed against past work.
- [ ] `id` and `name` identify the card version; `notes` records the date and basis.
- [ ] Currency and GST treatment are stated in the quote.
- [ ] Pilot actuals and estimates agree per component within the tolerance you accept.
- [ ] `contingencyPercent` reflects remaining uncertainty, not a known bias.
- [ ] `calibrate` is `false` only for a card you are prepared to quote from.
- [ ] The package was rebuilt, tested and redeployed, and the web part’s **Rate card** property selects the new card.
