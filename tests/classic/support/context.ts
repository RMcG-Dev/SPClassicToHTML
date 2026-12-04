import type { ICancellationSignal, IScanSettings, ISiteScanContext, ISiteScanResult, IWorkItem } from '../../../src/contracts';
import { createDomHtmlParser } from '../../../src/engine/shared';
import { createClassicScanner, IClassicScannerOptions } from '../../../src/engine/scan/classic';
import { classifyFindings } from '../../../src/engine/classify';
import { FakeProvider } from './fakeProvider';

export const parser = createDomHtmlParser();

export function settings(overrides?: Partial<IScanSettings>): IScanSettings {
  return {
    scope: { mode: 'sites', siteUrls: [], includeSubwebs: true },
    concurrency: 4,
    maxRetries: 3,
    baseBackoffMs: 10,
    maxContentBytes: 2 * 1024 * 1024,
    modules: { classic: true, html: false },
    rateCardId: 'default',
    ...overrides
  };
}

export function makeContext(provider: FakeProvider, opts?: { signal?: ICancellationSignal; maxContentBytes?: number }): ISiteScanContext {
  const data = provider.data;
  return {
    siteUrl: data.siteUrl,
    provider,
    settings: settings(opts && opts.maxContentBytes ? { maxContentBytes: opts.maxContentBytes } : undefined),
    parser,
    signal: (opts && opts.signal) || { aborted: false },
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    webUrls: data.webs.map((w) => w.info.url)
  };
}

export async function scan(provider: FakeProvider, opts?: { signal?: ICancellationSignal; maxContentBytes?: number; scanner?: IClassicScannerOptions; webUrls?: string[] }): Promise<ISiteScanResult> {
  const ctx = makeContext(provider, opts);
  if (opts && opts.webUrls) ctx.webUrls = opts.webUrls;
  return createClassicScanner(opts && opts.scanner).scanSite(ctx);
}

export function classify(result: ISiteScanResult): IWorkItem[] {
  return classifyFindings({
    classicPages: result.classicPages,
    publishingSites: result.publishingSites,
    scriptCustomisations: result.scriptCustomisations,
    htmlPages: result.htmlPages
  });
}

export function itemFor(items: IWorkItem[], urlEnd: string): IWorkItem {
  const found = items.filter((i) => (i.pageUrl || '').toLowerCase().endsWith(urlEnd.toLowerCase()));
  if (found.length !== 1) throw new Error('Expected one work item ending with ' + urlEnd + ', found ' + found.length + ': ' + items.map((i) => i.pageUrl).join(', '));
  return found[0];
}
