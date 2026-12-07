# HTML PAGE CSP OPTIONS — how the toolkit previews and checks pages

Status: options for the owner's decision (Round 3, WS-R). Nothing in this document is built beyond option (a) and the existing template preview.

## 1. The contract the checks apply

A SharePoint HTML page (Site Pages, HTML Page content type) is shown by SharePoint in `iframe sandbox="allow-scripts"` with this Content Security Policy (from the tenant's `/_html` guidance):

`default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`

So a page can run its own inline scripts and styles, and it can show embedded (`data:`) images, fonts and media. It cannot load anything from any address, including this tenant and Microsoft CDNs, and it cannot make network calls. Libraries come only through a `ka-lib-manifest` (curated names, no versions), and data only through a `ka-livedata-manifest`. The file is saved as UTF-8 with a byte order mark, 10 MiB at most.

Because SharePoint applies this policy when the page is shown, the page must not carry its own CSP. The generated templates have none (tested in `tests/toolkit-templates/sitePagesContract.test.ts`).

## 2. What the toolkit does today

- **Static checks (always run).** The page is parsed, never executed. Accessibility rules on the markup, brand rules against the site theme tokens, and the contract rules in `src/engine/toolkit/checks/sandboxRules.ts`. Any external resource or network call is an error (high). Forms, `window.open` and `history.pushState` are medium. Both manifests are recognised and checked.
- **Rendered accessibility audit (axe-core).** axe runs over a sanitised copy (scripts and handlers removed) in a hidden `srcdoc` frame with `sandbox="allow-scripts"` and a nonce'd inline script.
- **Template preview.** Generated template HTML, sanitised, in a `srcdoc` frame whose `sandbox` attribute has no tokens (no scripts at all).

**Live finding (Round 3, L-15).** On a SharePoint page the axe audit does not run. A `srcdoc` frame inherits the embedding page's policy container, so SharePoint's own header CSP (trusted script sources, MC1193419) applies inside our frame and blocks the inline axe script. The audit then times out and only the static rules run. The template preview is not affected because it runs no script.

The report now says this plainly: the check report shows a warning ("The rendered accessibility audit (axe-core) did not run, so this report has the static accessibility checks only…"), the timeout reason names the host page's Content Security Policy, and the downloadable HTML report says "DID NOT RUN" with the same advice.

## 3. Options

### (a) Static only

- **What it shows.** Everything a parser can see: missing alternative text, headings, labels, language, link names, colours declared in CSS against the theme, every external reference and network call, blocked APIs, forms, manifest problems, size. It cannot see what scripts draw, computed colours after the cascade, layout, focus order or content that appears later.
- **Risks.** Lowest. No page content is rendered and no page script runs anywhere. The risk is coverage: a scripted page can pass the static checks and still fail in use.
- **Effort.** Done. This is today's behaviour on SharePoint.

### (b) Sanitised render in a shadow root on the host page

- **What it shows.** The page's markup and styles, with scripts and handlers removed, rendered inside a shadow root in the web part. axe-core can then run from the web part's own bundle (a trusted script source, so the host CSP allows it) and see computed colours, hidden content and layout for the first, script-free state. It does not show anything the page's scripts would add.
- **Risks.** High. The rendered copy shares the SharePoint page's origin, so any gap in the sanitiser becomes script injection into SharePoint as the signed-in user. A shadow root isolates styles only, not scripts or events. Page CSS can still affect the host through inheritance, `@font-face` and `:host`, and every `url()` must be removed. The sanitiser becomes a security boundary instead of a convenience.
- **Effort.** Medium to large. The sanitiser and axe bundle exist, but a security-grade sanitiser review, CSS containment and tests that try to break out are needed. DECISIONS D-039 would need to change, because it makes the sandboxed frame the only place page content is rendered.

### (c) Local download-and-run

- **What it shows.** The whole page as SharePoint would run it, scripts included. The toolkit offers a download of the page (with the byte order mark) and a small, self-contained harness file. The owner opens the harness on their own computer, outside SharePoint. It loads the page into `iframe sandbox="allow-scripts"` with the contract CSP, so blocked loads and calls show in the browser console just as they would on SharePoint, and runs axe there. The harness can produce a JSON result the owner uploads back into the toolkit for the report.
- **Risks.** Medium. The page's own scripts run on the owner's computer, contained by the sandbox (opaque origin) and the CSP (`connect-src 'none'`). Opening the files from disk (`file:`) behaves differently between browsers; a local web server avoids that but adds a step. The result depends on the owner doing the run, and an uploaded result is evidence supplied by a person, not a check the toolkit ran.
- **Effort.** Medium. A harness template, a download flow (each download needs the user's agreement), a result upload with validation, and guidance in the demo guide.

### The B-31 alternatives for the in-product axe audit

BACKLOG B-31 lists two ways to bring axe back inside the web part, keeping `sandbox="allow-scripts"` without `allow-same-origin`:

- **Blob-URL document.** Build the audit document as a Blob and load its `blob:` address in the frame. Small change. Caution: under the HTML specification a `blob:` document also takes its policy container from the document that created it, so SharePoint's CSP may still apply. Needs a live check before any build.
- **Packaged asset.** Ship the audit harness as an HTML file inside the `.sppkg` (served from the app's client-side assets) with axe as a separate script file next to it. The frame then has its own response and its own CSP, not SharePoint's page CSP, and the sanitised page is sent in by `postMessage`. Larger change: the asset must be served with suitable headers, its location differs between tenants, and the message channel must be locked to that frame (as it is today).

Either alternative still renders only a sanitised, script-free copy, so it improves the accessibility audit but does not show scripted behaviour.

## 4. Recommendation

1. Keep (a) as the baseline that always runs. It is the only option with no rendering risk, and it applies the contract exactly.
2. Run a live check of the two B-31 alternatives (Blob URL first, as it is the smaller change). Build the packaged asset only if the Blob URL is blocked. This brings back the rendered accessibility audit without changing the security model.
3. Offer (c) as the way to see a scripted page working before it is uploaded, if owners ask for it.
4. Do not build (b). It turns the sanitiser into a security boundary on the SharePoint page itself, for a gain that the B-31 alternatives give with less risk.

Rendering the page's own scripts on the host (SharePoint) page is not offered, in any of these options, without the owner's decision.
