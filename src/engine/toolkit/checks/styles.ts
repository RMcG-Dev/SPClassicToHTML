/**
 * Declared-style resolver for the static contrast check (WS-N).
 *
 * Reads ONLY colours and font settings declared in the page itself: inline style attributes and
 * simple rules in <style> elements (type, class, id and :root selectors, optionally combined, such
 * as "p", ".note", "a.cta", "#hero"). Rules inside @media and other at-rules, complex selectors,
 * external stylesheets, scripts and images are not considered. Later rules win over earlier ones and
 * inline styles win over rules; selector specificity is not modelled. CSS custom properties
 * declared on :root, html or body are substituted into var(). These limits are stated in the report.
 */
import { CSS_MAX_RULES, ICssDeclaration, parseDeclarations, parseRules } from './css';
import { attrOf, tagOf, toArray } from './dom';

const SIMPLE_SELECTOR = /^(?::root|\*|[a-z][a-z0-9-]*)?(?:[.#][A-Za-z_][\w-]*){0,4}$/i;

interface ISimpleRule {
  selector: string;
  declarations: ICssDeclaration[];
}

export interface IStyleResolver {
  /** Declared value of a property on the element itself (inline style, then the last matching rule). */
  own(el: Element, property: string): string | undefined;
  /** Substitutes var(--x[, fallback]) with root custom properties. */
  resolveVars(value: string): string;
  /** Number of rules that were not simple enough to apply. */
  skippedRules: number;
  /** Custom properties found anywhere (name -> last value). */
  customProperties: Record<string, string>;
}

export function createStyleResolver(doc: Document): IStyleResolver {
  const rules: ISimpleRule[] = [];
  let skipped = 0;
  toArray(doc.querySelectorAll('style')).forEach((s) => {
    parseRules(s.textContent || '').forEach((r) => {
      if (rules.length >= CSS_MAX_RULES) return;
      if (r.conditional) {
        skipped++;
        return;
      }
      r.selector.split(',').forEach((sel) => {
        const t = sel.trim();
        if (SIMPLE_SELECTOR.test(t) && t) rules.push({ selector: t, declarations: r.declarations });
        else skipped++;
      });
    });
  });

  // Root custom properties (:root, html, body rules and inline styles on html and body).
  const custom: Record<string, string> = {};
  rules.forEach((r) => {
    if (/^(:root|html|body)$/i.test(r.selector)) {
      r.declarations.forEach((d) => {
        if (d.property.indexOf('--') === 0) custom[d.property] = d.value;
      });
    }
  });
  [doc.documentElement, doc.body].forEach((el) => {
    if (!el) return;
    parseDeclarations(attrOf(el, 'style') || '').forEach((d) => {
      if (d.property.indexOf('--') === 0) custom[d.property] = d.value;
    });
  });

  const inlineCache = new Map<Element, ICssDeclaration[]>();
  const inline = (el: Element): ICssDeclaration[] => {
    let d = inlineCache.get(el);
    if (!d) {
      d = parseDeclarations(attrOf(el, 'style') || '');
      inlineCache.set(el, d);
    }
    return d;
  };

  const matches = (el: Element, selector: string): boolean => {
    if (selector === ':root') return el === doc.documentElement;
    try {
      return el.matches(selector);
    } catch {
      return false;
    }
  };

  const resolveVars = (value: string): string => {
    let v = value;
    for (let i = 0; i < 4 && v.indexOf('var(') >= 0; i++) {
      v = v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (m: string, name: string, fallback?: string) => {
        if (Object.prototype.hasOwnProperty.call(custom, name)) return custom[name];
        return fallback !== undefined ? fallback.trim() : m;
      });
    }
    return v;
  };

  const own = (el: Element, property: string): string | undefined => {
    const inl = inline(el);
    for (let i = inl.length - 1; i >= 0; i--) if (inl[i].property === property) return resolveVars(inl[i].value);
    for (let i = rules.length - 1; i >= 0; i--) {
      const r = rules[i];
      let hit: ICssDeclaration | undefined;
      for (let j = r.declarations.length - 1; j >= 0; j--) {
        if (r.declarations[j].property === property) {
          hit = r.declarations[j];
          break;
        }
      }
      if (hit && matches(el, r.selector)) return resolveVars(hit.value);
    }
    return undefined;
  };

  // Every custom property declared anywhere (for the brand check).
  const allCustom: Record<string, string> = {};
  rules.forEach((r) => r.declarations.forEach((d) => {
    if (d.property.indexOf('--') === 0) allCustom[d.property] = d.value;
  }));
  toArray(doc.querySelectorAll('[style]')).forEach((el) =>
    inline(el).forEach((d) => {
      if (d.property.indexOf('--') === 0) allCustom[d.property] = d.value;
    })
  );

  return { own, resolveVars, skippedRules: skipped, customProperties: allCustom };
}

/** Default font sizes (px) and weights for headings when the page declares none. */
export const DEFAULT_HEADING_PX: Record<string, number> = { h1: 32, h2: 24, h3: 18.72, h4: 16, h5: 13.28, h6: 10.72 };

/** Converts a CSS font-size to px (relative units against the given parent size). */
export function fontSizePx(value: string | undefined, parentPx: number): number | undefined {
  if (!value) return undefined;
  const v = value.trim().toLowerCase();
  const m = /^(\d*\.?\d+)(px|pt|rem|em|%)?$/.exec(v);
  if (m) {
    const n = parseFloat(m[1]);
    switch (m[2]) {
      case 'pt':
        return (n * 4) / 3;
      case 'rem':
        return n * 16;
      case 'em':
        return n * parentPx;
      case '%':
        return (n / 100) * parentPx;
      default:
        return m[2] === 'px' || n === 0 ? n : undefined;
    }
  }
  const keywords: Record<string, number> = {
    'xx-small': 9,
    'x-small': 10,
    small: 13,
    medium: 16,
    large: 18,
    'x-large': 24,
    'xx-large': 32,
    'xxx-large': 48
  };
  return Object.prototype.hasOwnProperty.call(keywords, v) ? keywords[v] : undefined;
}

/** Effective font size (px) and boldness from declared values and heading defaults. */
export function textMetrics(el: Element, styles: IStyleResolver): { px: number; bold: boolean } {
  const chain: Element[] = [];
  let cur: Element | null = el;
  while (cur) {
    chain.unshift(cur);
    cur = cur.parentElement;
  }
  let px = 16;
  let bold = false;
  chain.forEach((e) => {
    const tag = tagOf(e);
    if (Object.prototype.hasOwnProperty.call(DEFAULT_HEADING_PX, tag)) {
      px = DEFAULT_HEADING_PX[tag];
      bold = true;
    }
    if (tag === 'b' || tag === 'strong' || tag === 'th') bold = true;
    const fs = fontSizePx(styles.own(e, 'font-size'), px);
    if (fs !== undefined) px = fs;
    const fw = (styles.own(e, 'font-weight') || '').trim().toLowerCase();
    if (fw) bold = fw === 'bold' || fw === 'bolder' || (/^\d+$/.test(fw) && parseInt(fw, 10) >= 700);
  });
  return { px, bold };
}
