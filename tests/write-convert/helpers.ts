import * as fs from 'fs';
import * as path from 'path';
import type {
  ICanvasControl,
  ICanvasTextControl,
  ICanvasWebPartControl,
  IClassicPageFinding,
  IConversionWave,
  IDryRunDiff,
  IModernPageContent,
  IScriptCustomisationFinding,
  IWaveItem,
  IWebPartInstance,
  ScriptProfileKind
} from '../../src/contracts';
import { makeFindingId } from '../../src/contracts';
import { buildConversionPlan } from '../../src/engine/convert';
import { createDomHtmlParser } from '../../src/engine/shared';
import {
  MockWriteProvider,
  type IMockWriteProviderOptions
} from '../../src/engine/write/provider/MockWriteProvider';
import { buildWaveItem, contentHashOf, targetUrlOf } from '../../src/engine/write/convert';
import type { IPageContentExtras } from '../../src/engine/write/convert';

export const SITE = 'https://contoso.sharepoint.com/sites/convert';
export const HOSTS = ['contoso.sharepoint.com', 'contoso-my.sharepoint.com'];
export const parser = createDomHtmlParser();
export const RUN = 'run-0001';

export function fixture(name: string): string {
  return fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'convert', name), 'utf8');
}

export function page(
  over: Partial<IClassicPageFinding> & Pick<IClassicPageFinding, 'pageType'>,
  name = 'Page.aspx',
  web = SITE
): IClassicPageFinding {
  const folder = over.pageType === 'PublishingPage' ? '/Pages/' : '/SitePages/';
  const webPath = new URL(web).pathname;
  const sru = webPath + folder + name;
  return {
    kind: 'classic-page',
    id: makeFindingId('classic-page', web + folder + name),
    location: {
      siteUrl: SITE,
      webUrl: web,
      pageUrl: 'https://contoso.sharepoint.com' + sru,
      serverRelativeUrl: sru
    },
    webParts: [],
    scriptFindingIds: [],
    notes: [],
    ...over
  };
}

export function wp(typeName: string, id: string, extra?: Partial<IWebPartInstance>): IWebPartInstance {
  return { id, typeName, zoneId: 'wiki', zoneIndex: 0, ...extra };
}

export function script(
  p: IClassicPageFinding,
  kind: ScriptProfileKind,
  webPartId?: string
): IScriptCustomisationFinding {
  return {
    kind: 'script-customisation',
    id: makeFindingId('script-customisation', p.id, webPartId || 'inline', kind),
    location: { ...p.location },
    carrier: webPartId ? 'ScriptEditorWebPart' : 'WikiInlineScript',
    pageFindingId: p.id,
    webPartId,
    scriptLength: 100,
    profile: { kind, signals: [], thirdPartyLibraries: [], externalHosts: [] },
    dependencies: [],
    notes: []
  };
}

export function build(
  p: IClassicPageFinding,
  opts: { authoredHtml?: string; scripts?: IScriptCustomisationFinding[]; extras?: IPageContentExtras } = {}
): IWaveItem {
  const scripts = opts.scripts || [];
  const plan = buildConversionPlan(p, scripts);
  return buildWaveItem(p, plan, scripts, {
    runId: RUN,
    parser,
    authoredHtml: opts.authoredHtml,
    extras: { tenantHosts: HOSTS, ...(opts.extras || {}) }
  });
}

export function controls(content: IModernPageContent): ICanvasControl[] {
  const out: ICanvasControl[] = [];
  content.sections.forEach((s) => s.columns.forEach((c) => c.controls.forEach((x) => out.push(x))));
  return out;
}

export function texts(content: IModernPageContent): string[] {
  return controls(content)
    .filter((c): c is ICanvasTextControl => c.type === 'text')
    .map((c) => c.html);
}

export function webParts(content: IModernPageContent): ICanvasWebPartControl[] {
  return controls(content).filter((c): c is ICanvasWebPartControl => c.type === 'webpart');
}

export function provider(extra?: Partial<IMockWriteProviderOptions>): MockWriteProvider {
  let t = 0;
  return new MockWriteProvider({
    grant: {
      enabled: true,
      siteCollectionUrl: SITE,
      typedConfirmation: SITE,
      grantedAt: '2026-12-05T00:00:00Z'
    },
    allowList: [SITE],
    tenantHosts: HOSTS,
    now: () => new Date(Date.UTC(2026, 11, 5, 0, 0, t++)).toISOString(),
    ...extra
  });
}

/** An approved wave and diff over items (diff entries 'create' unless overridden). */
export function approvedWave(
  items: IWaveItem[],
  opts: {
    maxPages?: number;
    actions?: Record<string, IDryRunDiff['entries'][number]['action']>;
    waveId?: string;
  } = {}
): IConversionWave {
  const waveId = opts.waveId || 'wave-1';
  const diff: IDryRunDiff = {
    id: 'diff-' + waveId,
    runId: RUN,
    waveId,
    generatedAt: '2026-12-05T00:00:00Z',
    entries: items.map((it) => ({
      pageFindingId: it.page.id,
      sourceUrl: it.plan.sourcePageUrl,
      targetUrl: targetUrlOf(it),
      targetFileName: it.targetFileName,
      action: (opts.actions || {})[it.page.id] || 'create',
      sections: [],
      mappedWebParts: [],
      unmapped: it.unmapped,
      notes: [],
      contentHash: contentHashOf(it.content)
    })),
    totals: { create: items.length, skip: 0, refuse: 0 }
  };
  return {
    waveId,
    runId: RUN,
    index: 1,
    siteUrl: SITE,
    dispositions: ['AutoConvert'],
    pageFindingIds: items.map((i) => i.page.id),
    maxPages: opts.maxPages || 10,
    status: 'approved',
    diff,
    approval: { approvedAt: '2026-12-05T00:00:00Z', diffId: diff.id },
    operations: [],
    results: []
  };
}

export const instantClock = { now: () => Date.parse('2026-12-05T01:00:00Z'), sleep: () => Promise.resolve() };
