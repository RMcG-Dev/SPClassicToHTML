/**
 * HTML templates (WS-M, D-042): complete, self-contained HTML5 documents for SharePoint HTML pages.
 *
 * Rules every template follows:
 * - Every parameter is validated (validate.ts) and every string is escaped with escapeHtml.
 * - No external resources: no <link>, no <script>, no web fonts, no url() in CSS, no image address.
 *   SharePoint HTML pages run under a CSP that loads nothing from any address (img-src data: blob:),
 *   so an optional logo is accepted only as an embedded data: image (validate.ts).
 * - Host theme opt-in (<meta name="ms-sp-host-theme" content="live">): colours and the body font read
 *   the host's Fluent CSS variables, with the site colours as fallbacks (styles.ts).
 * - No page-level CSP meta: the SharePoint host enforces its own CSP on HTML pages.
 * - The generated `html` has no byte order mark (it feeds the preview and the checks). Files saved or
 *   downloaded for Site Pages must be UTF-8 WITH a BOM: use withHtmlPageBom().
 * - Landmarks (header, main, footer), a skip link, one h1, headings in order, focus-visible outlines,
 *   reduced-motion and forced-colors support, and reflow at 320px.
 * - Colours come from the theme tokens after ensureContrast, and every pair used is returned in
 *   `contrast` (all pass by construction).
 */
import type { IReason } from '../../../contracts/common';
import type { HtmlTemplateId, IHtmlTemplate, ITemplateParameterDef } from '../../../contracts/toolkit';
import type { GenerateHtmlTemplate } from '../../../contracts/modulesV2';
import { escapeHtml } from '../../report/escape';
import { buildCss, contrastChecks, resolveStyle } from './styles';
import {
  LIMITS,
  fileNameFromTitle,
  validateParameters,
  type ICleanCard,
  type ICleanKpi,
  type ICleanParameters,
  type ICleanSection
} from './validate';

const P_TITLE: ITemplateParameterDef = {
  name: 'title',
  label: 'Page title',
  kind: 'text',
  required: true,
  maxLength: LIMITS.title
};
const P_SUBTITLE: ITemplateParameterDef = {
  name: 'subtitle',
  label: 'Subtitle',
  kind: 'text',
  required: false,
  maxLength: LIMITS.subtitle
};
// Round 3: the "Logo address (this tenant)" field was removed from every template. HTML pages block
// every image address (CSP img-src data: blob:), so a tenant address produced a broken image. A
// caller may still pass logoUrl as an embedded data: image (validate.ts); a picker that embeds a
// chosen image is a later decision for the owner.
const P_LANG: ITemplateParameterDef = {
  name: 'lang',
  label: 'Page language (for example en-GB)',
  kind: 'text',
  required: false,
  maxLength: 35
};
const P_SECTIONS: ITemplateParameterDef = {
  name: 'sections',
  label: 'Sections',
  kind: 'sections',
  required: false,
  maxLength: LIMITS.text,
  maxItems: LIMITS.sections
};
const P_CARDS: ITemplateParameterDef = {
  name: 'cards',
  label: 'Cards',
  kind: 'cards',
  required: false,
  maxLength: LIMITS.text,
  maxItems: LIMITS.cards
};
const P_KPIS: ITemplateParameterDef = {
  name: 'kpis',
  label: 'Key figures',
  kind: 'kpis',
  required: true,
  maxLength: LIMITS.kpiValue,
  maxItems: LIMITS.kpis
};

export const HTML_TEMPLATES: IHtmlTemplate[] = [
  {
    id: 'landing',
    name: 'Landing page',
    description: 'A banner with the title, a set of content sections and optional quick-link cards.',
    parameters: [P_TITLE, P_SUBTITLE, P_LANG, P_SECTIONS, P_CARDS]
  },
  {
    id: 'article',
    name: 'Article',
    description: 'A single readable article: title, lead paragraph and headed sections.',
    parameters: [P_TITLE, P_SUBTITLE, P_LANG, P_SECTIONS]
  },
  {
    id: 'card-gallery',
    name: 'Card gallery',
    description: 'A responsive grid of cards, each with a title, short text and an optional link.',
    parameters: [P_TITLE, P_SUBTITLE, P_LANG, { ...P_CARDS, required: true }]
  },
  {
    id: 'kpi',
    name: 'Key figures',
    description:
      'Key figures as tiles, a simple bar chart drawn with CSS (with a data table) and optional commentary.',
    parameters: [P_TITLE, P_SUBTITLE, P_LANG, P_KPIS, P_SECTIONS]
  }
];

/** Escaped multi-paragraph text: blank lines start a new paragraph, single line breaks become <br>. */
function paragraphs(text: string, cls?: string): string {
  if (!text) return '';
  const attr = cls ? ` class="${cls}"` : '';
  return text
    .split(/\n{2,}/)
    .map((para) => `<p${attr}>${para.split('\n').map(escapeHtml).join('<br>')}</p>`)
    .join('\n');
}

function sectionsHtml(sections: ICleanSection[], idPrefix: string): string {
  return sections
    .map(
      (s, i) =>
        `<section class="c2h-section" aria-labelledby="${idPrefix}-${i + 1}">\n<h2 id="${idPrefix}-${i + 1}">${escapeHtml(s.heading)}</h2>\n${paragraphs(s.body)}\n</section>`
    )
    .join('\n');
}

function cardsHtml(cards: ICleanCard[], headingTag: 'h2' | 'h3'): string {
  const items = cards.map((c) => {
    const title = c.linkUrl
      ? `<a href="${escapeHtml(c.linkUrl)}">${escapeHtml(c.title)}</a>`
      : escapeHtml(c.title);
    return `<li class="c2h-card">\n<${headingTag}>${title}</${headingTag}>\n${paragraphs(c.text)}\n</li>`;
  });
  return `<ul class="c2h-cards">\n${items.join('\n')}\n</ul>`;
}

function kpiTiles(kpis: ICleanKpi[]): string {
  const items = kpis.map(
    (k) =>
      `<li class="c2h-card">\n<h3>${escapeHtml(k.label)}</h3>\n<p class="c2h-kpi-value">${escapeHtml(k.value)}</p>` +
      (k.note ? `\n<p class="c2h-kpi-note">${escapeHtml(k.note)}</p>` : '') +
      '\n</li>'
  );
  return `<ul class="c2h-kpis">\n${items.join('\n')}\n</ul>`;
}

/**
 * CSS bar chart with no script and no style attributes: each bar's width is a generated CSS rule.
 * The bars sit in a role="img" element whose aria-label lists every value; the data table that
 * follows is the full text alternative (and the only view in print).
 */
function kpiChart(kpis: ICleanKpi[], warnings: IReason[]): { html: string; css: string } {
  const numeric = kpis.filter((k) => k.numeric !== undefined);
  const max = numeric.reduce((m, k) => Math.max(m, k.numeric as number), 0);
  kpis
    .filter((k) => k.numeric === undefined)
    .forEach((k) =>
      warnings.push({
        ruleId: 'TPL-KPI-NOT-NUMERIC',
        text: `The value of "${k.label}" does not start with a number, so it is not drawn in the chart.`
      })
    );
  if (numeric.some((k) => (k.numeric as number) < 0)) {
    warnings.push({
      ruleId: 'TPL-KPI-NEGATIVE',
      text: 'Negative values are shown with an empty bar; the data table lists the exact values.'
    });
  }
  const table =
    `<div class="c2h-table-wrap" role="region" aria-labelledby="c2h-kpi-table-caption" tabindex="0">\n<table>\n` +
    `<caption id="c2h-kpi-table-caption">Key figures as a table</caption>\n<thead><tr><th scope="col">Measure</th><th scope="col">Value</th><th scope="col">Note</th></tr></thead>\n<tbody>\n` +
    kpis
      .map(
        (k) =>
          `<tr><th scope="row">${escapeHtml(k.label)}</th><td>${escapeHtml(k.value)}</td><td>${escapeHtml(k.note || '')}</td></tr>`
      )
      .join('\n') +
    `\n</tbody>\n</table>\n</div>`;
  if (!numeric.length || max <= 0) {
    return { html: `<h2 id="c2h-chart-heading">Key figures table</h2>\n${table}`, css: '' };
  }
  const label = 'Bar chart of key figures. ' + numeric.map((k) => `${k.label}: ${k.value}`).join('; ') + '.';
  const css: string[] = [];
  const rows = numeric.map((k, i) => {
    const pct = Math.max(0, Math.round(((k.numeric as number) / max) * 1000) / 10);
    css.push(`.c2h-bar-${i + 1} { width: ${pct}%; }`);
    return (
      `<div class="c2h-bar-row"><span class="c2h-bar-label">${escapeHtml(k.label)}</span>` +
      `<span class="c2h-bar-track"><span class="c2h-bar-fill c2h-bar-${i + 1}"></span></span>` +
      `<span class="c2h-bar-value">${escapeHtml(k.value)}</span></div>`
    );
  });
  const html =
    `<h2 id="c2h-chart-heading">Chart</h2>\n<figure class="c2h-chart" aria-labelledby="c2h-chart-caption">\n` +
    `<div class="c2h-bars" role="img" aria-label="${escapeHtml(label)}">\n${rows.join('\n')}\n</div>\n` +
    `<figcaption id="c2h-chart-caption">Bars are scaled to the largest value. The table below lists every value.</figcaption>\n</figure>\n${table}`;
  return { html, css: css.join('\n') };
}

function ignore(templateName: string, what: string, present: boolean, warnings: IReason[]): void {
  if (present) {
    warnings.push({
      ruleId: 'TPL-PARAM-IGNORED',
      text: `The ${templateName} template does not use ${what}, so they were left out.`
    });
  }
}

interface IBody {
  main: string;
  css: string;
  pairs: string[];
}

const BASE_PAIRS = ['text', 'subtext', 'link', 'link-hover', 'header', 'focus', 'footer'];
const CARD_PAIRS = ['card-text', 'card-link', 'card-focus'];

function placeholder(): string {
  return '<p>Content to be added.</p>';
}

function buildBody(id: HtmlTemplateId, c: ICleanParameters, warnings: IReason[]): IBody {
  switch (id) {
    case 'landing': {
      ignore('landing', 'key figures', c.kpis.length > 0, warnings);
      const parts = [sectionsHtml(c.sections, 'c2h-section')];
      const pairs = BASE_PAIRS.concat(c.sections.length ? ['heading'] : []);
      if (c.cards.length) {
        parts.push(
          `<section class="c2h-section" aria-labelledby="c2h-links-heading">\n<h2 id="c2h-links-heading">Quick links</h2>\n${cardsHtml(c.cards, 'h3')}\n</section>`
        );
        pairs.push('heading', ...CARD_PAIRS);
      }
      const main = parts.filter((x) => !!x).join('\n') || placeholder();
      return { main, css: '', pairs: unique(pairs) };
    }
    case 'article': {
      ignore('article', 'cards', c.cards.length > 0, warnings);
      ignore('article', 'key figures', c.kpis.length > 0, warnings);
      const main = `<article>\n${sectionsHtml(c.sections, 'c2h-section') || placeholder()}\n</article>`;
      return { main, css: '', pairs: BASE_PAIRS.concat(c.sections.length ? ['heading'] : []) };
    }
    case 'card-gallery': {
      ignore('card gallery', 'sections', c.sections.length > 0, warnings);
      ignore('card gallery', 'key figures', c.kpis.length > 0, warnings);
      if (!c.cards.length) {
        warnings.push({
          ruleId: 'TPL-PARAM-MISSING',
          text: 'The card gallery has no cards yet; add at least one card.'
        });
        return { main: placeholder(), css: '', pairs: BASE_PAIRS };
      }
      return { main: cardsHtml(c.cards, 'h2'), css: '', pairs: BASE_PAIRS.concat(CARD_PAIRS) };
    }
    case 'kpi': {
      ignore('key figures', 'cards', c.cards.length > 0, warnings);
      if (!c.kpis.length) {
        warnings.push({
          ruleId: 'TPL-PARAM-MISSING',
          text: 'The key figures page has no figures yet; add at least one.'
        });
        const rest = sectionsHtml(c.sections, 'c2h-section');
        return { main: rest || placeholder(), css: '', pairs: BASE_PAIRS.concat(rest ? ['heading'] : []) };
      }
      const chart = kpiChart(c.kpis, warnings);
      const main = [
        `<section class="c2h-section" aria-labelledby="c2h-kpi-heading">\n<h2 id="c2h-kpi-heading">Key figures</h2>\n${kpiTiles(c.kpis)}\n</section>`,
        `<section class="c2h-section" aria-labelledby="c2h-chart-heading">\n${chart.html}\n</section>`,
        sectionsHtml(c.sections, 'c2h-section')
      ]
        .filter((x) => !!x)
        .join('\n');
      return {
        main,
        css: chart.css,
        pairs: unique(BASE_PAIRS.concat(['heading'], CARD_PAIRS, chart.css ? ['accent'] : []))
      };
    }
  }
}

function unique(list: string[]): string[] {
  return list.filter((x, i) => list.indexOf(x) === i);
}

/** UTF-8 byte order mark: SharePoint HTML pages are saved as UTF-8 WITH a BOM. */
export const HTML_PAGE_BOM = String.fromCharCode(0xfeff);

/**
 * The text of a generated page as it is saved or downloaded for Site Pages: one leading BOM (never
 * doubled). The preview and the checks use the html without it.
 */
export function withHtmlPageBom(html: string): string {
  return html.charAt(0) === HTML_PAGE_BOM ? html : HTML_PAGE_BOM + html;
}

export const generateHtmlTemplate: GenerateHtmlTemplate = (templateId, params, tokens, options) => {
  const template = HTML_TEMPLATES.filter((t) => t.id === templateId)[0];
  if (!template) throw new Error('Unknown template id');
  const warnings: IReason[] = [];
  const tenantHosts = options && Array.isArray(options.tenantHosts) ? options.tenantHosts : [];
  const clean = validateParameters(params, tenantHosts, warnings);
  const body = buildBody(template.id, clean, warnings);
  const style = resolveStyle(tokens);
  Object.keys(style.adjustments).forEach((k) => warnings.push(style.adjustments[k]));
  const css = buildCss(style, !!(tokens && tokens.isInverted), body.css);

  const logo = clean.logo
    ? `<img class="c2h-logo" src="${escapeHtml(clean.logo.src)}" alt="${escapeHtml(clean.logo.alt)}">\n`
    : '';
  const subtitle = clean.subtitle ? `<p class="c2h-subtitle">${escapeHtml(clean.subtitle)}</p>\n` : '';

  const html = `<!DOCTYPE html>
<html lang="${escapeHtml(clean.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="ms-sp-host-theme" content="live">
<title>${escapeHtml(clean.title)}</title>
<style>
${css}
</style>
</head>
<body>
<a class="c2h-skip" href="#main">Skip to main content</a>
<header class="c2h-header">
<div class="c2h-wrap">
${logo}<h1>${escapeHtml(clean.title)}</h1>
${subtitle}</div>
</header>
<main id="main" tabindex="-1">
<div class="c2h-wrap">
${body.main}
</div>
</main>
<footer class="c2h-footer">
<div class="c2h-wrap">
<p>Created from the ${escapeHtml(template.name)} template. This page is self-contained and loads no external files.</p>
</div>
</footer>
</body>
</html>
`;

  return {
    templateId: template.id,
    fileName: fileNameFromTitle(clean.title),
    html,
    warnings,
    contrast: contrastChecks(style, body.pairs)
  };
};
