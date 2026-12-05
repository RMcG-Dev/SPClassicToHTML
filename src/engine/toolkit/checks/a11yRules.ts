/**
 * Static accessibility rules (WS-N). They read the parsed (inert) document only: nothing is rendered.
 * They complement the rendered axe-core audit, which needs layout and runs in the sandboxed frame.
 *
 * WCAG references are WCAG 2.2 success criteria. The checks are heuristics on markup and declared
 * styles; a pass does not prove conformance, and the report says so.
 */
import type { IHtmlCheckFinding, IReason, Severity } from '../../../contracts';
import { composite, contrastRatio, formatRatio, IRgba, parseColour, toHex } from './colour';
import { accessibleName, attrOf, contentName, isHidden, labelledByText, locationOf, squash, tagOf, toArray } from './dom';
import { createStyleResolver, IStyleResolver, textMetrics } from './styles';

export type A11yRuleId =
  | 'A11Y-LANG'
  | 'A11Y-TITLE'
  | 'A11Y-HEADINGS'
  | 'A11Y-IMG-ALT'
  | 'A11Y-FORM-LABEL'
  | 'A11Y-LINK-TEXT'
  | 'A11Y-CONTRAST'
  | 'A11Y-TABLE-HEADERS'
  | 'A11Y-DUP-ID'
  | 'A11Y-BUTTON-NAME';

/** Rule list with what each checks, for the "what was checked" part of reports. */
export const A11Y_RULES: ReadonlyArray<{ id: A11yRuleId; title: string; wcag: string[] }> = [
  { id: 'A11Y-LANG', title: 'Page language is set and valid', wcag: ['3.1.1'] },
  { id: 'A11Y-TITLE', title: 'Page has a title', wcag: ['2.4.2'] },
  { id: 'A11Y-HEADINGS', title: 'One main heading and no skipped heading levels', wcag: ['1.3.1', '2.4.6'] },
  { id: 'A11Y-IMG-ALT', title: 'Images have alternative text', wcag: ['1.1.1'] },
  { id: 'A11Y-FORM-LABEL', title: 'Form fields have labels', wcag: ['1.3.1', '3.3.2', '4.1.2'] },
  { id: 'A11Y-LINK-TEXT', title: 'Links have meaningful text', wcag: ['2.4.4', '4.1.2'] },
  { id: 'A11Y-CONTRAST', title: 'Declared text colours have enough contrast', wcag: ['1.4.3'] },
  { id: 'A11Y-TABLE-HEADERS', title: 'Data tables have header cells', wcag: ['1.3.1'] },
  { id: 'A11Y-DUP-ID', title: 'Element ids are unique', wcag: ['1.3.1', '4.1.2'] },
  { id: 'A11Y-BUTTON-NAME', title: 'Buttons have an accessible name', wcag: ['4.1.2'] }
];

/** Per-rule cap on findings, so one repeated problem cannot flood the report. */
export const A11Y_MAX_FINDINGS_PER_RULE = 25;

/** Link texts that do not describe the destination (compared in lower case, punctuation removed). */
export const GENERIC_LINK_TEXTS = ['click here', 'here', 'more', 'read more', 'learn more', 'click', 'more info', 'this link', 'link'];

const BCP47 = /^(?:[A-Za-z]{2,3}(?:-[A-Za-z]{3}){0,3}|[A-Za-z]{4,8})(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|\d{3}))?(?:-(?:[A-Za-z\d]{5,8}|\d[A-Za-z\d]{3}))*(?:-[A-WY-Za-wy-z\d](?:-[A-Za-z\d]{2,8})+)*(?:-[Xx](?:-[A-Za-z\d]{1,8})+)?$|^[Xx](?:-[A-Za-z\d]{1,8})+$/;

/** True when a BCP 47 language tag is well formed (structure only; the registry is not consulted). */
export function isValidLangTag(value: string): boolean {
  const v = value.trim();
  return v.length > 0 && v.length <= 64 && BCP47.test(v);
}

interface IAdder {
  (rule: A11yRuleId, severity: Severity, message: string, remediation: string, wcag: string[], el?: Element): void;
}

function makeAdder(findings: IHtmlCheckFinding[], perRule: Record<string, number>): IAdder {
  return (rule, severity, message, remediation, wcag, el) => {
    perRule[rule] = (perRule[rule] || 0) + 1;
    if (perRule[rule] > A11Y_MAX_FINDINGS_PER_RULE) return;
    const f: IHtmlCheckFinding = { category: 'accessibility', severity, ruleId: rule, message, remediation, source: 'static', wcag };
    if (el) f.location = locationOf(el);
    findings.push(f);
  };
}

function langRule(doc: Document, add: IAdder): void {
  const html = doc.documentElement;
  const lang = html ? attrOf(html, 'lang') : undefined;
  if (lang === undefined || !lang.trim()) {
    add('A11Y-LANG', 'medium', 'The page does not declare its language.', 'Add a lang attribute to the html element, for example <html lang="en">, so screen readers use the right pronunciation.', ['3.1.1'], html || undefined);
  } else if (!isValidLangTag(lang)) {
    add('A11Y-LANG', 'medium', 'The page language "' + lang.trim().slice(0, 40) + '" is not a valid language tag.', 'Use a valid BCP 47 language tag such as "en", "en-GB" or "de".', ['3.1.1'], html || undefined);
  }
}

function titleRule(doc: Document, add: IAdder): void {
  const t = doc.querySelector('title');
  if (!t || !squash(t.textContent)) {
    add('A11Y-TITLE', 'medium', t ? 'The page title is empty.' : 'The page has no title.', 'Add a short, descriptive <title> in the head of the page.', ['2.4.2'], t || undefined);
  }
}

function headingsRule(doc: Document, add: IAdder): void {
  const headings = toArray(doc.querySelectorAll('h1, h2, h3, h4, h5, h6')).filter((h) => !isHidden(h));
  const h1s = headings.filter((h) => tagOf(h) === 'h1');
  const wcag = ['1.3.1', '2.4.6'];
  if (h1s.length === 0) {
    add('A11Y-HEADINGS', 'low', 'The page has no main heading (h1).', 'Start the page content with one h1 that says what the page is about.', wcag);
  } else if (h1s.length > 1) {
    add('A11Y-HEADINGS', 'low', 'The page has ' + h1s.length + ' main headings (h1).', 'Use one h1 for the page title and h2 to h6 for sections.', wcag, h1s[1]);
  }
  let prev = 0;
  headings.forEach((h) => {
    const level = parseInt(tagOf(h).charAt(1), 10);
    if (prev > 0 && level > prev + 1) {
      add('A11Y-HEADINGS', 'low', 'A heading level is skipped: h' + prev + ' is followed by h' + level + '.', 'Use heading levels in order (h2 after h1, h3 after h2) so the outline is easy to follow.', wcag, h);
    }
    prev = level;
  });
}

function isPresentational(el: Element): boolean {
  const role = (attrOf(el, 'role') || '').trim().toLowerCase();
  return role === 'presentation' || role === 'none';
}

function imgAltRule(doc: Document, add: IAdder): void {
  toArray(doc.querySelectorAll('img')).forEach((img) => {
    if (isHidden(img) || isPresentational(img)) return;
    if (img.hasAttribute('alt')) return;
    if (squash(attrOf(img, 'aria-label')) || labelledByText(doc, attrOf(img, 'aria-labelledby'))) return;
    add('A11Y-IMG-ALT', 'high', 'An image has no alternative text.', 'Add an alt attribute that describes the image, or alt="" if it is purely decorative.', ['1.1.1'], img);
  });
  toArray(doc.querySelectorAll('input')).forEach((i) => {
    if ((attrOf(i, 'type') || '').trim().toLowerCase() !== 'image' || isHidden(i)) return;
    if (squash(attrOf(i, 'alt')) || squash(attrOf(i, 'aria-label')) || labelledByText(doc, attrOf(i, 'aria-labelledby'))) return;
    add('A11Y-IMG-ALT', 'high', 'An image button has no alternative text.', 'Add an alt attribute that says what the button does, for example alt="Search".', ['1.1.1', '4.1.2'], i);
  });
  toArray(doc.querySelectorAll('svg')).forEach((s) => {
    if ((attrOf(s, 'role') || '').trim().toLowerCase() !== 'img' || isHidden(s)) return;
    const title = toArray(s.children).filter((c) => tagOf(c) === 'title')[0];
    if (squash(attrOf(s, 'aria-label')) || labelledByText(doc, attrOf(s, 'aria-labelledby')) || (title && squash(title.textContent))) return;
    add('A11Y-IMG-ALT', 'high', 'An SVG image (role="img") has no accessible name.', 'Add aria-label to the svg, or a <title> as its first child.', ['1.1.1'], s);
  });
}

const UNLABELLED_INPUT_TYPES_IGNORED = ['hidden', 'submit', 'button', 'reset', 'image'];

function formLabelRule(doc: Document, add: IAdder): void {
  const labelsFor: Record<string, Element[]> = {};
  toArray(doc.querySelectorAll('label[for]')).forEach((l) => {
    const f = attrOf(l, 'for') || '';
    (labelsFor[f] = labelsFor[f] || []).push(l);
  });
  toArray(doc.querySelectorAll('input, select, textarea')).forEach((el) => {
    const tag = tagOf(el);
    if (tag === 'input' && UNLABELLED_INPUT_TYPES_IGNORED.indexOf((attrOf(el, 'type') || 'text').trim().toLowerCase()) >= 0) return;
    if (isHidden(el)) return;
    if (squash(attrOf(el, 'aria-label')) || labelledByText(doc, attrOf(el, 'aria-labelledby')) || squash(attrOf(el, 'title'))) return;
    const id = attrOf(el, 'id');
    if (id && (labelsFor[id] || []).some((l) => !!contentName(l))) return;
    const wrap = el.closest('label');
    if (wrap && squash(wrap.textContent)) return;
    const placeholder = squash(attrOf(el, 'placeholder'));
    add(
      'A11Y-FORM-LABEL',
      'high',
      'A form field (' + tag + ') has no label.' + (placeholder ? ' Placeholder text alone is not a label.' : ''),
      'Add a <label for="..."> that matches the field id, or an aria-label.',
      ['1.3.1', '3.3.2', '4.1.2'],
      el
    );
  });
}

function normaliseLinkText(t: string): string {
  return t
    .toLowerCase()
    .replace(/[….:!?,;»›>→\-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function linkTextRule(doc: Document, add: IAdder): void {
  toArray(doc.querySelectorAll('a[href]')).forEach((a) => {
    if (isHidden(a)) return;
    const name = accessibleName(doc, a);
    if (!name) {
      add('A11Y-LINK-TEXT', 'high', 'A link has no text, so screen reader users cannot tell where it goes.', 'Add link text, or alt text to the image inside the link, that describes the destination.', ['2.4.4', '4.1.2'], a);
      return;
    }
    const norm = normaliseLinkText(name);
    if (GENERIC_LINK_TEXTS.indexOf(norm) >= 0) {
      add('A11Y-LINK-TEXT', 'low', 'A link uses the generic text "' + name.slice(0, 40) + '".', 'Use link text that makes sense on its own, for example "Read the travel policy".', ['2.4.4'], a);
    }
  });
}

function tableHeadersRule(doc: Document, add: IAdder): void {
  toArray(doc.querySelectorAll('table')).forEach((t) => {
    if (isPresentational(t) || isHidden(t)) return;
    const rows = toArray(t.querySelectorAll('tr')).filter((r) => r.closest('table') === t);
    if (rows.length < 2) return;
    const maxCells = Math.max(...rows.map((r) => toArray(r.children).filter((c) => /^t[dh]$/.test(tagOf(c))).length));
    if (maxCells < 2) return;
    const cells = toArray(t.querySelectorAll('th, td')).filter((c) => c.closest('table') === t);
    const hasHeader = cells.some((c) => {
      const role = (attrOf(c, 'role') || '').toLowerCase();
      return tagOf(c) === 'th' || role === 'columnheader' || role === 'rowheader' || c.hasAttribute('scope');
    });
    if (!hasHeader) {
      add('A11Y-TABLE-HEADERS', 'medium', 'A table with ' + rows.length + ' rows has no header cells.', 'Mark the header row or column with <th> (and scope="col" or scope="row"). If the table is only for layout, add role="presentation".', ['1.3.1'], t);
    }
  });
}

function dupIdRule(doc: Document, add: IAdder): void {
  const seen: Record<string, Element[]> = {};
  toArray(doc.querySelectorAll('[id]')).forEach((el) => {
    const id = attrOf(el, 'id') || '';
    if (!id) return;
    if (!Object.prototype.hasOwnProperty.call(seen, id)) seen[id] = [];
    seen[id].push(el);
  });
  const referenced = (id: string): boolean => {
    if (toArray(doc.querySelectorAll('label[for]')).some((l) => attrOf(l, 'for') === id)) return true;
    return toArray(doc.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls], [headers]')).some((el) =>
      ['aria-labelledby', 'aria-describedby', 'aria-controls', 'headers'].some((n) => (attrOf(el, n) || '').split(/\s+/).indexOf(id) >= 0)
    );
  };
  Object.keys(seen).forEach((id) => {
    const list = seen[id];
    if (list.length < 2) return;
    const shown = id.length > 40 ? id.slice(0, 40) + '...' : id;
    if (referenced(id)) {
      add('A11Y-DUP-ID', 'medium', 'The id "' + shown + '" is used ' + list.length + ' times and is referenced by a label or ARIA attribute, so assistive technology may announce the wrong element.', 'Give every element a unique id and update the references.', ['1.3.1', '4.1.2'], list[1]);
    } else {
      add('A11Y-DUP-ID', 'low', 'The id "' + shown + '" is used ' + list.length + ' times.', 'Give every element a unique id. (Duplicate ids are no longer a WCAG 2.2 failure on their own, but they break labels and in-page links.)', [], list[1]);
    }
  });
}

function buttonNameRule(doc: Document, add: IAdder): void {
  const candidates = toArray(doc.querySelectorAll('button, [role="button"], input[type="button" i]'));
  candidates.forEach((b) => {
    if (isHidden(b)) return;
    if (tagOf(b) === 'input') {
      if (squash(attrOf(b, 'value')) || squash(attrOf(b, 'aria-label')) || labelledByText(doc, attrOf(b, 'aria-labelledby')) || squash(attrOf(b, 'title'))) return;
    } else if (accessibleName(doc, b)) return;
    add('A11Y-BUTTON-NAME', 'high', 'A button has no accessible name.', 'Add visible text to the button, or an aria-label that says what it does (for icon-only buttons).', ['4.1.2'], b);
  });
}

// ---- contrast ----------------------------------------------------------------------------------------

const WHITE: IRgba = { r: 255, g: 255, b: 255, a: 1 };
const BLACK: IRgba = { r: 0, g: 0, b: 0, a: 1 };
const SKIP_TAGS = ['script', 'style', 'template', 'noscript', 'head', 'title', 'svg', 'math'];

function hasOwnText(el: Element): boolean {
  for (let i = 0; i < el.childNodes.length; i++) {
    const n = el.childNodes[i];
    if (n.nodeType === 3 && (n.textContent || '').trim()) return true;
  }
  return false;
}

/** Colour from a background or background-color value; 'image' when it uses an image or gradient. */
function backgroundOf(el: Element, styles: IStyleResolver): IRgba | 'image' | undefined {
  const bgc = styles.own(el, 'background-color');
  const bg = styles.own(el, 'background');
  const bgi = styles.own(el, 'background-image');
  if ((bg && /(?:url|gradient|image-set)\s*\(/i.test(bg)) || (bgi && bgi.trim().toLowerCase() !== 'none')) return 'image';
  const direct = parseColour(bgc);
  if (direct) return direct;
  if (bg) {
    const tokens = bg.split(/\s+(?![^(]*\))/);
    for (let i = 0; i < tokens.length; i++) {
      const c = parseColour(tokens[i]);
      if (c) return c;
    }
  }
  return undefined;
}

export interface IContrastStats {
  checked: number;
  skippedImageBackground: number;
}

function contrastRule(doc: Document, add: IAdder, styles: IStyleResolver): IContrastStats {
  const stats: IContrastStats = { checked: 0, skippedImageBackground: 0 };
  const pairs: Record<string, { fg: string; bg: string; ratio: number; required: number; count: number; el: Element; assumedBg: boolean }> = {};
  const order: string[] = [];
  const root = doc.body || doc.documentElement;
  if (!root) return stats;
  [root].concat(toArray(root.querySelectorAll('*'))).forEach((el) => {
    const tag = tagOf(el);
    if (SKIP_TAGS.indexOf(tag) >= 0 || el.closest('svg, math, template') || !hasOwnText(el) || isHidden(el)) return;
    // Foreground: nearest declared colour.
    let fg: IRgba | undefined;
    for (let cur: Element | null = el; cur && !fg; cur = cur.parentElement) fg = parseColour(styles.own(cur, 'color'));
    // Background layers up to the first opaque one.
    const layers: IRgba[] = [];
    let image = false;
    for (let cur: Element | null = el; cur; cur = cur.parentElement) {
      const b = backgroundOf(cur, styles);
      if (b === 'image') {
        image = true;
        break;
      }
      if (b && b.a > 0) {
        layers.push(b);
        if (b.a >= 1) break;
      }
    }
    if (image) {
      stats.skippedImageBackground++;
      return;
    }
    if (!fg && layers.length === 0) return; // nothing declared: browser defaults (black on white)
    let bg = WHITE;
    const assumedBg = layers.length === 0 || layers[layers.length - 1].a < 1;
    for (let i = layers.length - 1; i >= 0; i--) bg = composite(layers[i], bg);
    const text = composite(fg || BLACK, bg);
    stats.checked++;
    const ratio = contrastRatio(text, bg);
    const m = textMetrics(el, styles);
    const large = m.px >= 24 || (m.bold && m.px >= 18.66);
    const required = large ? 3 : 4.5;
    if (ratio >= required) return;
    const key = toHex(text) + '|' + toHex(bg) + '|' + required;
    if (!pairs[key]) {
      pairs[key] = { fg: toHex(text), bg: toHex(bg), ratio, required, count: 0, el, assumedBg };
      order.push(key);
    }
    pairs[key].count++;
  });
  order.forEach((k) => {
    const p = pairs[k];
    add(
      'A11Y-CONTRAST',
      'high',
      'Text colour ' + p.fg + ' on ' + (p.assumedBg ? 'the default white background' : 'background ' + p.bg) +
        ' has a contrast ratio of ' + formatRatio(p.ratio) + ':1; at least ' + p.required + ':1 is needed' +
        (p.required === 3 ? ' for large text' : '') + ' (' + p.count + ' element' + (p.count === 1 ? '' : 's') + ').',
      'Darken the text or lighten the background (or the reverse) until the ratio is at least ' + p.required + ':1.',
      ['1.4.3'],
      p.el
    );
  });
  return stats;
}

export interface IAccessibilityRulesResult {
  findings: IHtmlCheckFinding[];
  limitations: IReason[];
}

/** Runs every static accessibility rule on an inert parsed document. */
export function runAccessibilityRules(doc: Document): IAccessibilityRulesResult {
  const findings: IHtmlCheckFinding[] = [];
  const limitations: IReason[] = [];
  const perRule: Record<string, number> = {};
  const add = makeAdder(findings, perRule);
  const styles = createStyleResolver(doc);
  langRule(doc, add);
  titleRule(doc, add);
  headingsRule(doc, add);
  imgAltRule(doc, add);
  formLabelRule(doc, add);
  linkTextRule(doc, add);
  const stats = contrastRule(doc, add, styles);
  tableHeadersRule(doc, add);
  dupIdRule(doc, add);
  buttonNameRule(doc, add);
  limitations.push({
    ruleId: 'CHECK-LIMIT-CONTRAST-DECLARED',
    text:
      'The static contrast check uses only colours declared in the page (inline styles and simple style rules). ' +
      'Colours from external stylesheets, @media rules, complex selectors, images and scripts were not checked.'
  });
  if (stats.skippedImageBackground > 0) {
    limitations.push({
      ruleId: 'CHECK-LIMIT-CONTRAST-IMAGE',
      text: stats.skippedImageBackground + ' text element(s) sit on a background image or gradient; their contrast could not be checked statically.'
    });
  }
  if (styles.skippedRules > 0) {
    limitations.push({
      ruleId: 'CHECK-LIMIT-CSS-RULES',
      text: styles.skippedRules + ' style rule(s) were too complex or conditional for the static check and were ignored.'
    });
  }
  Object.keys(perRule).forEach((rule) => {
    if (perRule[rule] > A11Y_MAX_FINDINGS_PER_RULE) {
      limitations.push({
        ruleId: 'CHECK-LIMIT-CAPPED',
        text: rule + ' found ' + perRule[rule] + ' problems; only the first ' + A11Y_MAX_FINDINGS_PER_RULE + ' are listed.'
      });
    }
  });
  return { findings, limitations };
}
