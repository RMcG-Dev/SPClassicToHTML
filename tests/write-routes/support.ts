/**
 * Shared helpers for the script route tests (WS-J).
 */
import * as fs from 'fs';
import * as path from 'path';
import type { IScriptCustomisationFinding, IThemeTokens } from '../../src/contracts';

const ROUTES = path.resolve(__dirname, '../../fixtures/routes');

type FindingFixtures = Record<
  'static' | 'lists-only' | 'broader-rest' | 'csom' | 'external-service' | 'third-party-library' | 'unknown' | 'hostile',
  IScriptCustomisationFinding
> & { hostileXss: string[] };

export const findings: FindingFixtures = JSON.parse(fs.readFileSync(path.join(ROUTES, 'script-findings.json'), 'utf8'));
export const themes: Record<'good' | 'lowContrast' | 'hostile', IThemeTokens> = JSON.parse(
  fs.readFileSync(path.join(ROUTES, 'theme-tokens.json'), 'utf8')
);

export const KINDS = ['static', 'lists-only', 'broader-rest', 'csom', 'external-service', 'third-party-library', 'unknown'] as const;

export const GENERATED_AT = '2026-12-05T10:00:00.000Z';

/** The XSS payloads used throughout, plus the comment and script terminators. */
export const XSS: string[] = findings.hostileXss;

/** WCAG relative luminance, computed independently of the code under test. */
export function luminance(hex: string): number {
  const v = [1, 3, 5].map((i) => parseInt(hex.substr(i, 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}

export function ratio(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Every <script> element's text (excluding JSON data blocks). */
export function scriptTexts(doc: Document): string[] {
  return Array.prototype.slice
    .call(doc.querySelectorAll('script'))
    .filter((s: HTMLScriptElement) => !s.type || /javascript|module/i.test(s.type))
    .map((s: HTMLScriptElement) => s.textContent || '');
}

export const FORBIDDEN_IN_SCRIPT: RegExp[] = [
  /\bfetch\b/,
  /XMLHttpRequest/,
  /\beval\b/,
  /new\s+Function/,
  /localStorage|sessionStorage|indexedDB|document\.cookie/,
  /innerHTML|outerHTML|insertAdjacentHTML|document\.write/,
  /setTimeout|setInterval/,
  /WebSocket|navigator\.sendBeacon|importScripts/,
  /https?:\/\//
];
