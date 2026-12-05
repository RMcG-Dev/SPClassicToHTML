/**
 * Pure helpers for the HTML TOOLKIT tab (WS-O): parameter validation, value shaping and labels.
 * No React, no I/O. Every value handled here is untrusted user input or tenant data and is only
 * ever rendered as text.
 */
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IHtmlTemplate, ITemplateParameterDef, ITemplateParameters } from '../../contracts';
import { format } from '../format';

/** Largest local file the check accepts (10 MB). */
export const MAX_CHECK_FILE_BYTES = 10 * 1024 * 1024;

/** Most findings rendered per category on screen (the downloads always hold every finding). */
export const MAX_FINDINGS_SHOWN = 500;

/** Look up `Tk<prefix>_<value>` in the string table; fall back to the raw value (as text). */
export function tkLabel(prefix: string, value: string): string {
  const table = strings as unknown as Record<string, string | undefined>;
  const s = table['Tk' + prefix + '_' + value];
  return typeof s === 'string' ? s : value;
}

/** A theme colour is shown as a swatch only when it is a plain #rrggbb value. */
export function safeColour(value: string | undefined): string | undefined {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : undefined;
}

/** An https URL with a host. Used for the site and web URL fields. */
export function isHttpsUrl(value: string): boolean {
  return /^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[^\s]*)?$/.test(value.trim());
}

/** Logo and card links: an https URL or a server-relative path (never javascript:, data: or //host). */
export function isAllowedLink(value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  if (/^\/(?![/\\])[^\s]*$/.test(v)) return true;
  return isHttpsUrl(v);
}

export interface ISectionValue {
  heading: string;
  body: string;
}
export interface ICardValue {
  title: string;
  text: string;
  linkUrl: string;
}
export interface IKpiValue {
  label: string;
  value: string;
  note: string;
}

/** Editable form state: plain strings plus three list editors. */
export interface ITemplateFormState {
  text: Record<string, string>;
  sections: ISectionValue[];
  cards: ICardValue[];
  kpis: IKpiValue[];
}

export type ListKind = 'sections' | 'cards' | 'kpis';

export const EMPTY_FORM: ITemplateFormState = { text: {}, sections: [], cards: [], kpis: [] };

export function emptyItem(kind: ListKind): ISectionValue | ICardValue | IKpiValue {
  if (kind === 'sections') return { heading: '', body: '' };
  if (kind === 'cards') return { title: '', text: '', linkUrl: '' };
  return { label: '', value: '', note: '' };
}

/** Sub-fields of a list item, with whether each is required and whether it is a link. */
export const LIST_FIELDS: Record<ListKind, { key: string; required: boolean; link?: boolean; multiline?: boolean }[]> = {
  sections: [
    { key: 'heading', required: true },
    { key: 'body', required: true, multiline: true }
  ],
  cards: [
    { key: 'title', required: true },
    { key: 'text', required: true, multiline: true },
    { key: 'linkUrl', required: false, link: true }
  ],
  kpis: [
    { key: 'label', required: true },
    { key: 'value', required: true },
    { key: 'note', required: false }
  ]
};

export function isListKind(kind: ITemplateParameterDef['kind']): kind is ListKind {
  return kind === 'sections' || kind === 'cards' || kind === 'kpis';
}

/** Validation messages keyed by field path: `title`, `sections.0.heading`, `sections` (list level). */
export type FormErrors = Record<string, string>;

function checkText(
  errors: FormErrors,
  path: string,
  value: string,
  opts: { required: boolean; maxLength?: number; link?: boolean; showRequired: boolean }
): void {
  const v = value.trim();
  if (!v) {
    if (opts.required && opts.showRequired) errors[path] = strings.TkValidationRequired;
    return;
  }
  if (opts.maxLength !== undefined && value.length > opts.maxLength) {
    errors[path] = format(strings.TkValidationMaxLength, opts.maxLength, value.length);
    return;
  }
  if (opts.link && !isAllowedLink(v)) errors[path] = strings.TkValidationLink;
}

/**
 * Validate the form against the template's parameter definitions (required, maxLength, maxItems).
 * `showRequired` is false until the person first tries to generate, so empty required fields are
 * not flagged while they are still being filled in.
 */
export function validateForm(template: IHtmlTemplate, form: ITemplateFormState, showRequired: boolean): FormErrors {
  const errors: FormErrors = {};
  template.parameters.forEach((def) => {
    const name = String(def.name);
    if (isListKind(def.kind)) {
      const items = form[def.kind] as unknown as Record<string, string>[];
      if (def.required && items.length === 0 && showRequired) errors[name] = strings.TkValidationListRequired;
      if (def.maxItems !== undefined && items.length > def.maxItems) {
        errors[name] = format(strings.TkValidationMaxItems, def.maxItems);
      }
      items.forEach((item, i) => {
        LIST_FIELDS[def.kind as ListKind].forEach((f) => {
          checkText(errors, name + '.' + i + '.' + f.key, item[f.key] || '', {
            required: f.required,
            maxLength: def.maxLength,
            link: f.link,
            showRequired
          });
        });
      });
      return;
    }
    checkText(errors, name, form.text[name] || '', {
      required: def.required,
      maxLength: def.maxLength,
      link: def.kind === 'url',
      showRequired
    });
  });
  return errors;
}

function opt(v: string | undefined): string | undefined {
  const t = (v || '').trim();
  return t ? t : undefined;
}

/** Shape the form into ITemplateParameters (trimmed; empty optional values left out). */
export function toTemplateParameters(template: IHtmlTemplate, form: ITemplateFormState): ITemplateParameters {
  const params: ITemplateParameters = { title: (form.text.title || '').trim() };
  const out = params as unknown as Record<string, unknown>;
  template.parameters.forEach((def) => {
    const name = String(def.name);
    if (def.kind === 'sections') {
      out[name] = form.sections.map((s) => ({ heading: s.heading.trim(), body: s.body.trim() }));
    } else if (def.kind === 'cards') {
      out[name] = form.cards.map((c) => {
        const card: { title: string; text: string; linkUrl?: string } = { title: c.title.trim(), text: c.text.trim() };
        const link = opt(c.linkUrl);
        if (link) card.linkUrl = link;
        return card;
      });
    } else if (def.kind === 'kpis') {
      out[name] = form.kpis.map((k) => {
        const kpi: { label: string; value: string; note?: string } = { label: k.label.trim(), value: k.value.trim() };
        const note = opt(k.note);
        if (note) kpi.note = note;
        return kpi;
      });
    } else if (name !== 'title') {
      const v = opt(form.text[name]);
      if (v !== undefined) out[name] = v;
    }
  });
  return params;
}

/** Size in bytes of the UTF-8 encoding of a string. */
export function utf8Bytes(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** Human-readable size, for example '12.3 KB'. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return format(strings.TkBytes, bytes);
  if (bytes < 1024 * 1024) return format(strings.TkKilobytes, (bytes / 1024).toFixed(1));
  return format(strings.TkMegabytes, (bytes / (1024 * 1024)).toFixed(1));
}

/** Read a local file as text: File.text() where available, FileReader otherwise. */
export function readFileText(file: Blob): Promise<string> {
  const withText = file as Blob & { text?: () => Promise<string> };
  if (typeof withText.text === 'function') return withText.text();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsText(file);
  });
}

/** Absolute URL for a server-relative path on the web's host; undefined when it cannot be built. */
export function absoluteFileUrl(webUrl: string, serverRelativeUrl: string): string | undefined {
  if (!/^\/(?![/\\])/.test(serverRelativeUrl)) return undefined;
  const m = /^(https:\/\/[^/]+)/i.exec(webUrl.trim());
  return m ? m[1] + serverRelativeUrl : undefined;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
