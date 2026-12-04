import {
  makeFindingId,
  type ICancellationSignal,
  type IClassicPageFinding,
  type IClock,
  type IHtmlPageFinding,
  type IKeyValueStore,
  type ILogger,
  type ISiteScanContext,
  type ISiteScanResult,
  type ISiteScanner,
  type IWebCoverage
} from '../../../src/contracts';
import { originOf } from '../../../src/engine/shared';

/** Instant clock: sleep records the delay, advances time and resolves on the next microtask. */
export class FakeClock implements IClock {
  public time: number = Date.parse('2026-12-04T09:00:00Z');
  public readonly sleeps: number[] = [];
  public onSleep?: (ms: number) => void;
  public now(): number {
    return this.time;
  }
  public sleep(ms: number, _signal?: ICancellationSignal): Promise<void> {
    this.sleeps.push(ms);
    this.time += ms;
    if (this.onSleep) this.onSleep(ms);
    return Promise.resolve();
  }
}

export class MemoryStore implements IKeyValueStore {
  public readonly data: Record<string, string> = {};
  public failWrites: boolean = false;
  // IKeyValueStore mirrors the Web Storage API, which returns null for a missing key.
  // eslint-disable-next-line @rushstack/no-new-null
  public getItem(key: string): string | null {
    return key in this.data ? this.data[key] : null;
  }
  public setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.data[key] = value;
  }
  public removeItem(key: string): void {
    delete this.data[key];
  }
}

export const silentLogger: ILogger = { info: () => undefined, warn: () => undefined, error: () => undefined };

export interface IFakeScannerOptions {
  /** Called at the start of every scanSite (for hooks such as pausing or cancelling). */
  before?: (ctx: ISiteScanContext) => Promise<void> | void;
  /** Throw this error for sites whose URL matches. */
  failFor?: { match: RegExp; error: () => unknown };
  /** Add this warning to every site. */
  warning?: string;
  /** Also try to read this URL (to test scope refusals); the error is reported as a warning. */
  probeUrl?: string;
}

/**
 * A small scanner that walks Site Pages and Pages libraries through ctx.provider and
 * reports one finding per page: classic pages for .aspx (id 'classic') or html pages for
 * .html/.htm (id 'html'). Stands in for WS-B and WS-C scanners in runner tests.
 */
export function createFakeScanner(
  id: 'classic' | 'html',
  options?: IFakeScannerOptions
): ISiteScanner & { calls: string[] } {
  const calls: string[] = [];
  const o = options || {};
  return {
    id,
    calls,
    async scanSite(ctx: ISiteScanContext): Promise<ISiteScanResult> {
      calls.push(ctx.siteUrl);
      if (o.before) await o.before(ctx);
      if (o.failFor && o.failFor.match.test(ctx.siteUrl)) throw o.failFor.error();
      const result: ISiteScanResult = {
        classicPages: [],
        publishingSites: [],
        scriptCustomisations: [],
        htmlPages: [],
        webCoverage: [],
        pagesInspected: 0,
        warnings: o.warning ? [{ ruleId: 'TEST-WARN', text: o.warning }] : []
      };
      if (o.probeUrl) {
        try {
          await ctx.provider.getWeb(o.probeUrl);
        } catch (e) {
          result.warnings.push({ ruleId: 'TEST-PROBE', text: (e as Error).name });
        }
      }
      if (id === 'classic') result.customScript = await ctx.provider.getCustomScriptState(ctx.siteUrl);
      for (const webUrl of ctx.webUrls) {
        const lists = await ctx.provider.getLists(webUrl);
        const web: IWebCoverage = {
          webUrl,
          status: 'scanned',
          listsInspected: 0,
          pagesInspected: 0,
          reasons: []
        };
        for (const list of lists.filter((l) => l.baseTemplate === 119 || l.baseTemplate === 850)) {
          web.listsInspected++;
          let continuation: string | undefined;
          do {
            const page = await ctx.provider.getListItems(
              webUrl,
              list.id,
              { fields: [], fileExtensions: id === 'classic' ? ['aspx'] : ['html', 'htm'] },
              { pageSize: 2, continuation }
            );
            for (const item of page.items) {
              const pageUrl = (originOf(webUrl) || '') + item.fileRef;
              web.pagesInspected++;
              const location = {
                siteUrl: ctx.siteUrl,
                webUrl,
                pageUrl,
                serverRelativeUrl: item.fileRef,
                listId: list.id,
                itemId: item.id
              };
              if (id === 'classic') {
                const f: IClassicPageFinding = {
                  kind: 'classic-page',
                  id: makeFindingId('classic-page', pageUrl),
                  location,
                  pageType: 'WikiPage',
                  webParts: [],
                  scriptFindingIds: [],
                  notes: []
                };
                result.classicPages.push(f);
              } else {
                const f: IHtmlPageFinding = {
                  kind: 'html-page',
                  id: makeFindingId('html-page', pageUrl),
                  location,
                  fileName: item.fileLeafRef,
                  dependencies: [],
                  patterns: [],
                  risk: 'low',
                  riskReasons: [],
                  contentAnalysed: false,
                  notes: []
                };
                result.htmlPages.push(f);
              }
            }
            continuation = page.continuation;
          } while (continuation);
        }
        result.pagesInspected += web.pagesInspected;
        result.webCoverage.push(web);
      }
      return result;
    }
  };
}

/** Let pending promise callbacks and timers run. */
export function flush(ms?: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms || 0));
}
