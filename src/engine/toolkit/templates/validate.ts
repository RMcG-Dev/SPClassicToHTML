/**
 * Parameter validation for HTML templates (A6). Every value is untrusted user input: it is type
 * checked, trimmed, length capped and later escaped by the generator. Anything dropped or shortened
 * is reported as a plain-language warning.
 */
import type { IReason } from '../../../contracts/common';
import type { ITemplateParameters } from '../../../contracts/toolkit';

export const LIMITS = {
  title: 120,
  subtitle: 300,
  heading: 120,
  text: 4000,
  kpiValue: 40,
  kpiNote: 300,
  logoAlt: 150,
  url: 2048,
  /** Largest embedded logo (data: address), in characters: 256 KB of base64 text. */
  logoDataChars: 256 * 1024,
  sections: 20,
  cards: 24,
  kpis: 12
};

export interface ICleanSection {
  heading: string;
  body: string;
}
export interface ICleanCard {
  title: string;
  text: string;
  linkUrl?: string;
}
export interface ICleanKpi {
  label: string;
  value: string;
  note?: string;
  /** Numeric value parsed from `value` for the chart, when it starts with a number. */
  numeric?: number;
}
export interface ICleanLogo {
  src: string;
  alt: string;
}

export interface ICleanParameters {
  title: string;
  subtitle: string;
  lang: string;
  logo?: ICleanLogo;
  sections: ICleanSection[];
  cards: ICleanCard[];
  kpis: ICleanKpi[];
}

/** BCP 47-ish: a 2-3 letter language, then up to three 2-8 character subtags (en, en-GB, zh-Hant-TW). */
const LANG_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function asString(value: unknown): string {
  return typeof value === 'string'
    ? value
    : typeof value === 'number' && isFinite(value)
      ? String(value)
      : '';
}

/**
 * Trims, collapses line breaks for single-line fields and caps the length.
 * `label` names the field in warnings (for example 'Section 3 heading').
 */
function cleanText(
  value: unknown,
  max: number,
  label: string,
  warnings: IReason[],
  multiline = false
): string {
  let s = asString(value).replace(/\r\n?/g, '\n');
  s = multiline
    ? s
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    : s.replace(/\s+/g, ' ').trim();
  if (s.length > max) {
    warnings.push({
      ruleId: 'TPL-PARAM-TRUNCATED',
      text: `${label} was longer than ${max} characters and was shortened.`
    });
    s = s.slice(0, max).trim();
  }
  return s;
}

/** True for absolute https URLs and for relative references (no scheme, not protocol-relative). */
export function classifyUrl(
  raw: string
): { kind: 'https'; host: string } | { kind: 'relative' } | { kind: 'rejected' } {
  if (
    !raw ||
    raw.length > LIMITS.url ||
    CONTROL_CHARS.test(raw) ||
    /\s/.test(raw) ||
    raw.indexOf('\\') >= 0
  ) {
    return { kind: 'rejected' };
  }
  if (/^https:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return { kind: 'rejected' };
      return { kind: 'https', host: u.hostname.toLowerCase() };
    } catch {
      return { kind: 'rejected' };
    }
  }
  // Any other scheme (javascript:, data:, vbscript:, http:, mailto: ...) or a protocol-relative URL.
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(raw) || /^\/\//.test(raw)) return { kind: 'rejected' };
  // A colon before the first '/', '?' or '#' would be read as a scheme by some parsers.
  const firstSep = raw.search(/[/?#]/);
  const head = firstSep < 0 ? raw : raw.slice(0, firstSep);
  if (head.indexOf(':') >= 0) return { kind: 'rejected' };
  return { kind: 'relative' };
}

/**
 * An embedded raster logo: `data:image/(png|jpeg|gif|webp);base64,<base64>` within the size cap.
 * SVG is not accepted (it can carry markup); nothing else is ever fetched or embedded here.
 */
export function isEmbeddedLogo(raw: string): boolean {
  if (!raw || raw.length > LIMITS.logoDataChars) return false;
  const m = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw);
  return !!m && m[2].length % 4 === 0;
}

/** Parses a leading number from a KPI value such as '1,234', '-5.5 %', '$12k' ('12'). */
export function parseKpiNumber(value: string): number | undefined {
  const m = /^[^0-9-]{0,4}(-?\d{1,15}(?:,\d{3}){0,5}(?:\.\d{1,6})?)/.exec(value);
  if (!m) return undefined;
  const n = parseFloat(m[1].replace(/,/g, ''));
  return isFinite(n) ? n : undefined;
}

function cap<T>(list: unknown, max: number, label: string, warnings: IReason[]): T[] {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) {
    warnings.push({ ruleId: 'TPL-PARAM-INVALID', text: `${label} must be a list, so it was ignored.` });
    return [];
  }
  if (list.length > max) {
    warnings.push({
      ruleId: 'TPL-PARAM-TOO-MANY',
      text: `Only the first ${max} ${label.toLowerCase()} are used; ${list.length - max} were left out.`
    });
  }
  return list.slice(0, max).filter((x) => x && typeof x === 'object') as T[];
}

function hostAllowed(host: string, tenantHosts: string[]): boolean {
  return tenantHosts.some((h) => typeof h === 'string' && h.trim().toLowerCase() === host);
}

export function validateParameters(
  params: ITemplateParameters,
  tenantHosts: string[],
  warnings: IReason[]
): ICleanParameters {
  const p: Partial<ITemplateParameters> = params && typeof params === 'object' ? params : {};

  let title = cleanText(p.title, LIMITS.title, 'The title', warnings);
  if (!title) {
    warnings.push({
      ruleId: 'TPL-PARAM-MISSING',
      text: 'The title is required; "Untitled page" is used until one is entered.'
    });
    title = 'Untitled page';
  }
  const subtitle = cleanText(p.subtitle, LIMITS.subtitle, 'The subtitle', warnings);

  let lang = 'en';
  const rawLang = asString(p.lang).trim();
  if (rawLang) {
    if (LANG_PATTERN.test(rawLang)) lang = rawLang;
    else
      warnings.push({
        ruleId: 'TPL-LANG-INVALID',
        text: 'The page language is not a valid language tag (for example en or en-GB), so "en" is used.'
      });
  }

  // ---- Logo ----
  let logo: ICleanLogo | undefined;
  // Round 3: SharePoint HTML pages load images only from data: or blob: (CSP img-src data: blob:), so
  // any address, including this tenant's, would show a broken image. Only an embedded raster image is
  // accepted (isEmbeddedLogo); everything else is left out with a warning.
  const rawLogo = asString(p.logoUrl).trim();
  if (rawLogo) {
    if (isEmbeddedLogo(rawLogo)) {
      const alt = cleanText(p.logoAlt, LIMITS.logoAlt, 'The logo description', warnings);
      if (!alt) {
        warnings.push({
          ruleId: 'TPL-LOGO-ALT-MISSING',
          text: 'The logo has no text alternative, so it is marked as decorative (alt=""). Add a description if the logo carries meaning.'
        });
      }
      logo = { src: rawLogo, alt };
    } else {
      warnings.push({
        ruleId: 'TPL-LOGO-REJECTED',
        text:
          'SharePoint HTML pages show only embedded images: every image address is blocked, including addresses in this tenant. ' +
          'The logo must be an embedded PNG, JPEG, GIF or WebP image (a data: address) of at most ' +
          Math.floor(LIMITS.logoDataChars / 1024) +
          ' KB of text, so it was left out.'
      });
    }
  }

  const sections = cap<{ heading: unknown; body: unknown }>(p.sections, LIMITS.sections, 'Sections', warnings)
    .map((s, i) => ({
      heading: cleanText(s.heading, LIMITS.heading, `Section ${i + 1} heading`, warnings),
      body: cleanText(s.body, LIMITS.text, `Section ${i + 1} text`, warnings, true)
    }))
    .filter((s, i) => {
      if (s.heading) return true;
      warnings.push({
        ruleId: 'TPL-PARAM-MISSING',
        text: `Section ${i + 1} has no heading, so it was left out.`
      });
      return false;
    });

  const cards = cap<{ title: unknown; text: unknown; linkUrl?: unknown }>(
    p.cards,
    LIMITS.cards,
    'Cards',
    warnings
  )
    .map((c, i): ICleanCard | undefined => {
      const card: ICleanCard = {
        title: cleanText(c.title, LIMITS.heading, `Card ${i + 1} title`, warnings),
        text: cleanText(c.text, LIMITS.text, `Card ${i + 1} text`, warnings, true)
      };
      if (!card.title) {
        warnings.push({
          ruleId: 'TPL-PARAM-MISSING',
          text: `Card ${i + 1} has no title, so it was left out.`
        });
        return undefined;
      }
      const rawLink = asString(c.linkUrl).trim();
      if (rawLink) {
        const kind = classifyUrl(rawLink);
        if (kind.kind === 'rejected') {
          warnings.push({
            ruleId: 'TPL-LINK-REJECTED',
            text: `The link on card ${i + 1} is not an https or relative address, so the card is shown without a link.`
          });
        } else {
          card.linkUrl = rawLink;
          if (kind.kind === 'https' && !hostAllowed(kind.host, tenantHosts || [])) {
            warnings.push({
              ruleId: 'TPL-LINK-EXTERNAL',
              text: `The link on card ${i + 1} goes outside this tenant. SharePoint HTML pages open links only to this tenant's SharePoint and a short Microsoft list, so it will probably not open.`
            });
          }
        }
      }
      return card;
    })
    .filter((c): c is ICleanCard => !!c);

  const kpis = cap<{ label: unknown; value: unknown; note?: unknown }>(p.kpis, LIMITS.kpis, 'KPIs', warnings)
    .map((k, i): ICleanKpi | undefined => {
      const kpi: ICleanKpi = {
        label: cleanText(k.label, LIMITS.heading, `KPI ${i + 1} label`, warnings),
        value: cleanText(k.value, LIMITS.kpiValue, `KPI ${i + 1} value`, warnings)
      };
      if (!kpi.label || !kpi.value) {
        warnings.push({
          ruleId: 'TPL-PARAM-MISSING',
          text: `KPI ${i + 1} needs both a label and a value, so it was left out.`
        });
        return undefined;
      }
      const note = cleanText(k.note, LIMITS.kpiNote, `KPI ${i + 1} note`, warnings);
      if (note) kpi.note = note;
      const n = parseKpiNumber(kpi.value);
      if (n !== undefined) kpi.numeric = n;
      return kpi;
    })
    .filter((k): k is ICleanKpi => !!k);

  return { title, subtitle, lang, logo, sections, cards, kpis };
}

/** File name from the title: lower-case ASCII slug (max 60 characters) plus '.html'. */
export function fileNameFromTitle(title: string): string {
  let slug = asString(title)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  if (!slug) slug = 'page';
  // Windows reserved device names stay unusable even with an extension.
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(slug)) slug = 'page-' + slug;
  return slug + '.html';
}
