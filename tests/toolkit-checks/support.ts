/* eslint-disable no-script-url -- hostile javascript: URLs are deliberate test inputs */
import * as fs from 'fs';
import * as path from 'path';
import type { IThemeTokens } from '../../src/contracts';
import { createDomHtmlParser } from '../../src/engine/shared';

export const parser = createDomHtmlParser();
export const NOW = '2026-12-05T10:00:00Z';
export const TENANT_HOSTS = ['contoso.sharepoint.com', 'contoso-my.sharepoint.com'];
export const PAGE_URL = 'https://contoso.sharepoint.com/sites/team/SitePages/news.html';

export function fixture(name: string): string {
  return fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'checks', name), 'utf8');
}

export function page(body: string, head = '<title>T</title>', lang = 'en'): string {
  return '<!DOCTYPE html><html' + (lang ? ' lang="' + lang + '"' : '') + '><head>' + head + '</head><body>' + body + '</body></html>';
}

export function doc(html: string): Document {
  return parser.parse(html);
}

/** Hostile strings used in output-escaping tests. */
export const XSS = [
  '<img src=x onerror=alert(1)>',
  '"><script>alert(1)</script>',
  "javascript:alert(1)",
  "'><svg onload=alert(1)>",
  '`${alert(1)}`',
  '=cmd|\' /C calc\'!A0',
  '‮evil'
];

export function tokens(overrides: Partial<IThemeTokens> = {}): IThemeTokens {
  return {
    source: 'site-theme',
    capturedAt: NOW,
    isInverted: false,
    palette: {
      themePrimary: '#0078d4',
      themeLighterAlt: '#eff6fc',
      themeLighter: '#deecf9',
      themeLight: '#c7e0f4',
      themeTertiary: '#71afe5',
      themeSecondary: '#2b88d8',
      themeDarkAlt: '#106ebe',
      themeDark: '#005a9e',
      themeDarker: '#004578',
      neutralLighterAlt: '#faf9f8',
      neutralLighter: '#f3f2f1',
      neutralLight: '#edebe9',
      neutralQuaternaryAlt: '#e1dfdd',
      neutralQuaternary: '#d0d0d0',
      neutralTertiaryAlt: '#c8c6c4',
      neutralTertiary: '#a19f9d',
      neutralSecondary: '#605e5c',
      neutralPrimaryAlt: '#3b3a39',
      neutralPrimary: '#323130',
      neutralDark: '#201f1e',
      black: '#000000',
      white: '#ffffff'
    },
    semantic: {
      bodyBackground: '#ffffff',
      bodyText: '#323130',
      bodySubtext: '#605e5c',
      bodyDivider: '#edebe9',
      link: '#0078d4',
      linkHovered: '#004578',
      primaryButtonBackground: '#0078d4',
      primaryButtonText: '#ffffff',
      cardBackground: '#ffffff',
      focusBorder: '#605e5c',
      errorText: '#a4262c'
    },
    fonts: {
      body: '"Segoe UI", "Segoe UI Web (West European)", sans-serif',
      heading: '"Segoe UI", sans-serif',
      monospace: 'Consolas, monospace',
      sizes: { small: '12px', medium: '14px', large: '18px', xLarge: '20px', xxLarge: '28px', superLarge: '42px' }
    },
    unavailable: [],
    ...overrides
  };
}

/** Parses writer output and lists anything active: script-like elements, handlers, links or URLs. */
export function activeContent(html: string): string[] {
  const d = parser.parse(html);
  const out: string[] = [];
  Array.from(d.querySelectorAll('*')).forEach((el) => {
    const tag = el.localName.toLowerCase();
    if (/^(script|img|svg|iframe|object|embed|link|base|form|a|math|template)$/.test(tag)) out.push('element ' + tag);
    Array.from(el.attributes).forEach((a) => {
      const n = a.name.toLowerCase();
      if (n.indexOf('on') === 0 || n === 'href' || n === 'src' || n === 'style' || n === 'srcset' || n === 'action') out.push('attribute ' + n);
    });
  });
  return out;
}
