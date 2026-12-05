/**
 * Fake IConvertService for the Convert tab tests. The test drives progress by calling emit() and
 * settles runWave by calling finishRun(). No I/O.
 */
import type {
  AbsoluteUrl,
  ConversionProgressEvent,
  Disposition,
  IConversionRun,
  IConversionWave,
  IConvertService,
  IConvertSettings,
  IDownload,
  IDryRunDiff,
  IPageConversionResult,
  IRedirectMap,
  IRollbackManifest,
  IRollbackPreviewItem,
  IRollbackResultItem,
  IWaveSummary
} from '../../../src/contracts';
import { act } from '../../ui/helpers';

export const SITE_A = 'https://contoso.sharepoint.com/sites/a';
export const SITE_B = 'https://contoso.sharepoint.com/sites/b';
export const NOW = '2026-12-05T10:00:00.000Z';

export const XSS = [
  '<img src=x onerror=alert(1)>',
  '"><script>alert(1)</script>',
  ['javascript', 'alert(1)'].join(':'),
  "=cmd|' /C calc'!A0",
  '<svg onload=alert(1)>'
];

export function settings(over: Partial<IConvertSettings> = {}): IConvertSettings {
  return {
    enabled: true,
    targetAllowList: [SITE_A, SITE_B],
    waveSize: 10,
    publishPages: false,
    targetNameSuffix: '-modern',
    storeManifestInSite: false,
    ...over
  };
}

export function pageUrl(site: string, n: number): string {
  return site + '/SitePages/Page-' + n + '.aspx';
}

export function result(site: string, n: number, over: Partial<IPageConversionResult> = {}): IPageConversionResult {
  return {
    pageFindingId: 'p' + n,
    sourceUrl: pageUrl(site, n),
    targetUrl: site + '/SitePages/Page-' + n + '-modern.aspx',
    status: 'created',
    conversionNotes: [{ ruleId: 'CNV-NOTE', text: 'Converted from a classic page.' }],
    unmapped: [],
    reconciliation: {
      pageFindingId: 'p' + n,
      sourceUrl: pageUrl(site, n),
      targetUrl: site + '/SitePages/Page-' + n + '-modern.aspx',
      status: n % 2 === 0 ? 'pass-with-notes' : 'pass',
      checks: [
        { id: 'REC-WEBPARTS', label: 'Web parts', expected: 2, found: 2, outcome: 'pass', reason: { ruleId: 'REC-WEBPARTS', text: 'All web parts present.' } },
        { id: 'REC-LINKS', label: 'Links', expected: 3, found: 2, outcome: 'note', reason: { ruleId: 'REC-LINKS', text: 'One link points to a retired page.' } }
      ],
      metadata: { titleCarried: true, authorPreserved: false, createdPreserved: false, notes: [] }
    },
    ...over
  };
}

const SUMMARY: IWaveSummary = {
  created: 2,
  skipped: 0,
  refused: 0,
  failed: 0,
  cancelled: 0,
  reconciliation: { pass: 1, passWithNotes: 1, fail: 0, notRun: 0 },
  createdNothing: false,
  message: { ruleId: 'WAVE-SUMMARY', text: 'Created 2 pages.' }
};

export class FakeConvertService implements IConvertService {
  public calls: string[] = [];
  public listeners: Array<(e: ConversionProgressEvent) => void> = [];
  public run: IConversionRun | undefined;
  public settingsValue: IConvertSettings = settings();
  public lastPlan: { siteUrls?: AbsoluteUrl[]; dispositions: Disposition[]; waveSize: number } | undefined;
  public hostile: string | undefined;
  public diffError: Error | undefined;
  public pagesPerWave: number = 2;
  public lastRollback: { waveId?: string; onlyUrls?: AbsoluteUrl[] } | undefined;
  private resolveRun: ((w: IConversionWave) => void) | undefined;

  public getSettings(): IConvertSettings {
    return this.settingsValue;
  }
  public getRun(): IConversionRun | undefined {
    return this.run;
  }
  public planWaves(input: { siteUrls?: AbsoluteUrl[]; dispositions: Disposition[]; waveSize: number }): IConversionRun {
    this.calls.push('planWaves');
    this.lastPlan = input;
    const sites = input.siteUrls || [SITE_A];
    const waves: IConversionWave[] = sites.map((s, i) => ({
      waveId: 'w' + (i + 1),
      runId: 'run1',
      index: i + 1,
      siteUrl: s,
      dispositions: input.dispositions,
      pageFindingIds: Array.from({ length: this.pagesPerWave }, (_v, n) => 'p' + (n + 1)),
      maxPages: input.waveSize,
      status: 'planned',
      operations: [],
      results: []
    }));
    this.run = {
      schema: 'classic-to-html-pages/conversion-run',
      contractsVersion: '2.0.0',
      runId: 'run1',
      createdAt: NOW,
      assessmentRunId: 'scan1',
      settings: this.settingsValue,
      waves,
      status: 'planning',
      label: 'keep in-tenant'
    };
    return this.run;
  }
  public wave(id: string): IConversionWave {
    const w = (this.run as IConversionRun).waves.filter((x) => x.waveId === id)[0];
    if (!w) throw new Error('no wave ' + id);
    return w;
  }
  public buildDiff(waveId: string): Promise<IDryRunDiff> {
    this.calls.push('buildDiff:' + waveId);
    if (this.diffError) return Promise.reject(this.diffError);
    const w = this.wave(waveId);
    const h = this.hostile;
    const diff: IDryRunDiff = {
      id: 'diff-' + waveId,
      runId: 'run1',
      waveId,
      generatedAt: NOW,
      entries: w.pageFindingIds.map((id, n) => ({
        pageFindingId: id,
        sourceUrl: h ? pageUrl(w.siteUrl, n + 1) + '?' + h : pageUrl(w.siteUrl, n + 1),
        sourceTitle: h ? h : 'Team news ' + (n + 1),
        targetUrl: h ? ['javascript', 'alert(1)'].join(':') : w.siteUrl + '/SitePages/Page-' + (n + 1) + '-modern.aspx',
        targetFileName: 'Page-' + (n + 1) + '-modern.aspx',
        action: n === 0 ? 'create' : 'skip-exists',
        sections: [{ layout: 'TwoColumn', columns: 2, textControls: 1, webParts: [h || 'List'] }],
        mappedWebParts: [{ source: h || 'ListViewWebPart', target: 'List', fidelity: 'close' }],
        unmapped: [{ source: h || 'Custom web part', reason: { ruleId: 'UNMAPPED', text: h || 'No modern equivalent.' } }],
        notes: [{ ruleId: 'NOTE', text: h || 'Author is not preserved.' }],
        contentHash: 'hash' + n
      })),
      totals: { create: 1, skip: w.pageFindingIds.length - 1, refuse: 0 }
    };
    w.diff = diff;
    w.status = 'diff-ready';
    return Promise.resolve(diff);
  }
  public approveWave(waveId: string, diffId: string): void {
    this.calls.push('approveWave:' + waveId + ':' + diffId);
    const w = this.wave(waveId);
    w.approval = { approvedAt: NOW, diffId };
    w.status = 'approved';
  }
  public runWave(waveId: string): Promise<IConversionWave> {
    this.calls.push('runWave:' + waveId);
    this.wave(waveId).status = 'running';
    return new Promise<IConversionWave>((resolve) => {
      this.resolveRun = resolve;
    });
  }
  /** Complete the running wave with the given results. */
  public async finishRun(waveId: string, status: 'completed' | 'cancelled' = 'completed'): Promise<void> {
    const w = this.wave(waveId);
    const h = this.hostile;
    w.results = [
      result(w.siteUrl, 1, h ? { sourceUrl: h, targetUrl: h, conversionNotes: [{ ruleId: 'X', text: h }] } : {}),
      result(w.siteUrl, 2)
    ];
    w.status = status;
    w.summary = SUMMARY;
    this.emit({ type: 'wave-finished', waveId, status, summary: SUMMARY });
    await act(async () => {
      if (this.resolveRun) this.resolveRun(w);
      await Promise.resolve();
    });
  }
  public pause(): void {
    this.calls.push('pause');
  }
  public resume(): void {
    this.calls.push('resume');
  }
  public cancel(): void {
    this.calls.push('cancel');
  }
  public onProgress(listener: (e: ConversionProgressEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }
  public emit(e: ConversionProgressEvent): void {
    act(() => {
      this.listeners.slice().forEach((l) => l(e));
    });
  }
  public getManifest(waveId?: string): IRollbackManifest {
    return {
      schema: 'classic-to-html-pages/rollback-manifest',
      contractsVersion: '2.0.0',
      runId: 'run1',
      waveId,
      generatedAt: NOW,
      label: 'keep in-tenant',
      entries: []
    };
  }
  public getRedirectMap(): IRedirectMap {
    return {
      schema: 'classic-to-html-pages/redirect-map',
      contractsVersion: '2.0.0',
      runId: 'run1',
      generatedAt: NOW,
      entries: [],
      inboundLinks: [],
      notes: []
    };
  }
  public getDownloads(waveId?: string): IDownload[] {
    this.calls.push('getDownloads:' + waveId);
    const stem = 'classic-to-html-pages-run1-' + waveId;
    return [
      { fileName: stem + '-redirect-map.csv', mimeType: 'text/csv;charset=utf-8', content: 'oldUrl,newUrl\n' },
      { fileName: stem + '-rollback-manifest.json', mimeType: 'application/json;charset=utf-8', content: JSON.stringify(this.getManifest(waveId)) },
      { fileName: stem + '-redirect-map.json', mimeType: 'application/json;charset=utf-8', content: '{}' },
      { fileName: stem + '-reconciliation.html', mimeType: 'text/html;charset=utf-8', content: '<!doctype html><title>r</title>' },
      { fileName: stem + '-run.json', mimeType: 'application/json;charset=utf-8', content: '{}' }
    ];
  }
  public previewRollback(waveId?: string): Promise<IRollbackPreviewItem[]> {
    this.calls.push('previewRollback:' + waveId);
    const w = this.wave(waveId as string);
    const entry = (n: number): IRollbackPreviewItem['entry'] => ({
      kind: 'modern-page',
      siteUrl: w.siteUrl,
      webUrl: w.siteUrl,
      url: w.siteUrl + '/SitePages/Page-' + n + '-modern.aspx',
      serverRelativeUrl: '/sites/x/SitePages/Page-' + n + '-modern.aspx',
      uniqueId: 'u' + n,
      createdAt: NOW,
      version: '0.2',
      modifiedAt: NOW,
      published: false,
      runId: 'run1',
      waveId
    });
    return Promise.resolve([
      { entry: entry(1), action: 'recycle', reason: { ruleId: 'RB-OK', text: 'Unchanged since creation.' } },
      { entry: entry(2), action: 'manual', reason: { ruleId: 'RB-MOD', text: 'Edited after creation.' } },
      { entry: entry(3), action: 'already-gone', reason: { ruleId: 'RB-GONE', text: 'No longer exists.' } }
    ]);
  }
  public rollback(waveId?: string, onlyUrls?: AbsoluteUrl[]): Promise<IRollbackResultItem[]> {
    this.calls.push('rollback:' + waveId);
    this.lastRollback = { waveId, onlyUrls };
    return this.previewRollback(waveId).then((items) =>
      items
        .filter((i) => !onlyUrls || onlyUrls.indexOf(i.entry.url) >= 0)
        .map((i) => ({ entry: i.entry, outcome: 'recycled' as const, reason: { ruleId: 'RB-DONE', text: 'Moved to the recycle bin.' } }))
    );
  }
}
