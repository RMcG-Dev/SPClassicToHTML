import * as fs from 'fs';
import * as path from 'path';
import type { IExternalDependency, IHtmlAnalysis } from '../../../src/contracts';
import { createDomHtmlParser } from '../../../src/engine/shared';
import { analyseHtmlDocument } from '../../../src/engine/scan/html';

export const SITE_URL = 'https://contoso.sharepoint.com/sites/seed';
export const PAGE_URL = SITE_URL + '/SitePages/test.html';
export const TENANT_HOSTS = [
  'contoso.sharepoint.com',
  'contoso-my.sharepoint.com',
  'contoso-admin.sharepoint.com'
];

export function loadFixture(name: string): string {
  return fs.readFileSync(path.join(__dirname, '..', '..', '..', 'fixtures', 'html', name), 'utf8');
}

export function analyseHtml(
  html: string,
  opts?: { allowListDomains?: string[]; pageUrl?: string }
): IHtmlAnalysis {
  const doc = createDomHtmlParser().parse(html);
  return analyseHtmlDocument(doc, html, (opts && opts.pageUrl) || PAGE_URL, {
    tenantHosts: TENANT_HOSTS,
    allowListDomains: opts && opts.allowListDomains
  });
}

export function analyseFixture(name: string, opts?: { allowListDomains?: string[] }): IHtmlAnalysis {
  return analyseHtml(loadFixture(name), opts);
}

export function depBy(a: IHtmlAnalysis, predicate: (d: IExternalDependency) => boolean): IExternalDependency {
  const d = a.dependencies.filter(predicate)[0];
  if (!d)
    throw new Error(
      'dependency not found in ' + JSON.stringify(a.dependencies.map((x) => x.kind + ' ' + x.reference))
    );
  return d;
}

export function ruleIds(a: { riskReasons: { ruleId: string }[] }): string[] {
  return a.riskReasons.map((r) => r.ruleId);
}

export function patternCount(a: IHtmlAnalysis, kind: string): number {
  const p = a.patterns.filter((x) => x.kind === kind)[0];
  return p ? p.count : 0;
}
