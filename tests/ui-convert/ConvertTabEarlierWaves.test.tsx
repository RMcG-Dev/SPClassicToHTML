/**
 * Live-run defect (Round 3): after a completed wave, "Plan waves" again must keep that wave's
 * downloads and rollback in the Convert tab (earlier waves of this session).
 */
import * as React from 'react';
import { byAction, click, render, textOf } from '../ui/helpers';
import { ConvertTab } from '../../src/ui/convert';
import { earlierWavesOf } from '../../src/ui/convert/ConvertTab';
import type { IConvertHistoryService } from '../../src/ui/convert/convertService';
import type { AbsoluteUrl, Disposition, IConversionRun, IConversionWave, IConvertModeGrant } from '../../src/contracts';
import { FakeConvertService, NOW, SITE_A } from './support/FakeConvertService';
import { settle } from './support/settle';

const GRANT: IConvertModeGrant = { enabled: true, siteCollectionUrl: SITE_A, typedConfirmation: SITE_A, grantedAt: NOW };

/** Fake that keeps earlier runs, as ConvertService does; each plan gets its own wave ids. */
class HistoryFakeConvertService extends FakeConvertService implements IConvertHistoryService {
  public earlier: IConversionRun[] = [];
  private _plans = 0;
  public getEarlierRuns(): IConversionRun[] {
    return this.earlier.slice();
  }
  public planWaves(input: { siteUrls?: AbsoluteUrl[]; dispositions: Disposition[]; waveSize: number }): IConversionRun {
    if (this.run && this.run.waves.some((w) => w.status === 'completed')) this.earlier.push(this.run);
    const run = super.planWaves(input);
    this._plans++;
    if (this._plans > 1) {
      const runId = 'run' + this._plans;
      run.runId = runId;
      run.waves.forEach((w) => {
        w.runId = runId;
        w.waveId = runId + '-' + w.waveId;
      });
    }
    return run;
  }
  public wave(id: string): IConversionWave {
    const runs = this.earlier.concat(this.run ? [this.run] : []);
    for (const r of runs) {
      const w = r.waves.filter((x) => x.waveId === id)[0];
      if (w) return w;
    }
    throw new Error('no wave ' + id);
  }
}

const q = (root: ParentNode, sel: string): Element => {
  const el = root.querySelector(sel);
  if (!el) throw new Error('not found: ' + sel);
  return el;
};
const all = (root: ParentNode, sel: string): Element[] => Array.prototype.slice.call(root.querySelectorAll(sel));

describe('ConvertTab: earlier waves of the session', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('earlierWavesOf is empty for a service without history', () => {
    expect(earlierWavesOf(new FakeConvertService())).toEqual([]);
  });

  it('after planning again, the completed wave keeps its downloads and rollback preview', async () => {
    const svc = new HistoryFakeConvertService();
    const downloads: string[] = [];
    const t = render(<ConvertTab service={svc} grant={GRANT} download={(name) => downloads.push(name)} />);
    click(byAction(t.container, 'plan'));
    click(all(t.container, '[data-action="prepare"]')[0]);
    await settle();
    click(q(t.container, '[data-testid="reviewed"] input[type="checkbox"], input[type="checkbox"][data-testid="reviewed"]'));
    click(byAction(t.container, 'approve-run'));
    await settle();
    await svc.finishRun('w1');
    await settle();
    click(byAction(q(t.container, '[data-testid="downloads"]'), 'download-manifest'));
    await settle();
    expect(t.container.querySelector('[data-testid="earlier-waves"]')).toBeNull();

    // Plan again: a new run; the completed wave is listed under earlier waves.
    click(byAction(t.container, 'plan'));
    await settle();
    expect(svc.getRun()?.runId).toBe('run2');
    const rows = all(t.container, '[data-testid="earlier-wave-row"]');
    expect(rows.length).toBe(1);
    expect(textOf(rows[0])).toContain('Plan 1, wave 1');

    click(byAction(rows[0], 'select-earlier-wave'));
    await settle();
    expect(svc.calls).toContain('getDownloads:w1');
    click(byAction(q(t.container, '[data-testid="downloads"]'), 'download-manifest'));
    expect(downloads[downloads.length - 1]).toBe('classic-to-html-pages-run1-w1-rollback-manifest.json');

    click(byAction(t.container, 'rollback-preview'));
    await settle();
    expect(svc.calls).toContain('previewRollback:w1');
    expect(all(t.container, '[data-testid="rollback-row"]').length).toBeGreaterThan(0);
    t.unmount();
  });
});
