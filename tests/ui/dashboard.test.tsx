import * as React from 'react';
import {
  act,
  byAction,
  click,
  FakeService,
  flush,
  isDisabled,
  keyDown,
  render,
  tabs,
  textOf,
  type IRendered
} from './helpers';
import { Dashboard } from '../../src/ui/components/Dashboard';
import { createDemoResult, DEMO_SITES } from './support/demo/demoResult';
import { buildScanSettings, type IScanSettingsInput } from '../../src/ui/settings';
import { placeholderWriters } from './support/demo/placeholderWriters';
import type { IReportWriters } from '../../src/ui/types';
import type { IAssessmentResult } from '../../src/contracts';

const CURRENT = 'https://contoso.sharepoint.com/sites/intranet';
const demoResult = (): IAssessmentResult => createDemoResult(buildScanSettings({}, CURRENT).settings);

let mounted: IRendered[] = [];
function mount(
  service: FakeService,
  opts: { settingsInput?: IScanSettingsInput; writers?: IReportWriters; dataSource?: 'demo' | 'live' } = {}
): IRendered {
  const r = render(
    <Dashboard
      service={service}
      writers={opts.writers || placeholderWriters}
      settingsInput={opts.settingsInput || {}}
      currentSiteUrl={CURRENT}
      dataSource={opts.dataSource || 'demo'}
    />
  );
  mounted.push(r);
  return r;
}
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
  document.body.innerHTML = '';
});

function selectTab(r: IRendered, name: string): void {
  const t = tabs(r.container).filter((x) => textOf(x).indexOf(name) >= 0)[0];
  click(t);
}

describe('Dashboard tabs', () => {
  test('renders all six tabs', () => {
    const r = mount(new FakeService());
    const names = tabs(r.container).map((t) => textOf(t).trim());
    expect(names).toEqual([
      'Assessment',
      'Classic findings',
      'Script customisations',
      'HTML pages',
      'Work list',
      'Settings'
    ]);
    expect(r.container.querySelector('[role="tablist"]')).not.toBeNull();
  });

  test('keyboard: arrow keys move focus between tabs and Enter selects', () => {
    const r = mount(new FakeService());
    const all = tabs(r.container);
    // jsdom has no layout; FocusZone navigates by geometry, so lay the tabs out in a row.
    all.forEach((t, i) => {
      (t as unknown as { isVisible: boolean }).isVisible = true; // Fluent's documented test workaround
      t.getBoundingClientRect = () =>
        ({
          left: i * 100,
          right: i * 100 + 90,
          top: 0,
          bottom: 40,
          width: 90,
          height: 40,
          x: i * 100,
          y: 0
        }) as DOMRect;
    });
    act(() => all[0].focus());
    expect(document.activeElement).toBe(all[0]);
    keyDown(all[0], 'ArrowRight', 39);
    const focused = document.activeElement as HTMLElement;
    expect(focused.getAttribute('role')).toBe('tab');
    expect(focused).toBe(all[1]);
    // Activating a focused tab (Enter/Space on a button) fires click.
    click(focused);
    expect(focused.getAttribute('aria-selected')).toBe('true');
    expect(all[0].getAttribute('aria-selected')).toBe('false');
  });

  test('shows a no-results message before any scan and the settings tab always works', () => {
    const r = mount(new FakeService());
    expect(textOf(r.container)).toContain('No results yet');
    selectTab(r, 'Settings');
    expect(r.container.querySelector('[data-testid="tenant-off"]')).not.toBeNull();
    expect(r.container.querySelector('[data-testid="tenant-warning"]')).toBeNull();
    expect(textOf(r.container)).toContain(CURRENT);
    expect(textOf(r.container)).toContain('uses the current site');
    expect(textOf(r.container)).toContain('personal data');
  });

  test('settings tab warns when tenant-wide is on and lists rejected URLs as text', () => {
    const r = mount(new FakeService(), {
      settingsInput: { tenantWide: true, siteUrls: 'https://fabrikam.example/<b>x</b>' }
    });
    selectTab(r, 'Settings');
    expect(r.container.querySelector('[data-testid="tenant-warning"]')).not.toBeNull();
    const issues = r.container.querySelector('[data-testid="settings-issues"]')!;
    expect(textOf(issues)).toContain('https://fabrikam.example/<b>x</b>');
    expect(issues.querySelector('b')).toBeNull();
  });
});

describe('Scan control bar', () => {
  test('state machine: start -> running -> pause -> resume -> completed', async () => {
    const s = new FakeService();
    const r = mount(s);
    const start = byAction(r.container, 'start');
    expect(isDisabled(start)).toBe(false);
    expect(isDisabled(byAction(r.container, 'pause'))).toBe(true);
    expect(isDisabled(byAction(r.container, 'cancel'))).toBe(true);

    click(start);
    expect(s.calls).toEqual(['start']);
    expect(s.lastSettings!.scope.siteUrls).toEqual([CURRENT]);
    s.emit({ type: 'run-started', runId: 'r1', sitesInScope: 3 });
    s.emit({ type: 'site-started', siteUrl: DEMO_SITES.intranet, index: 1, total: 3 });
    expect(isDisabled(byAction(r.container, 'start'))).toBe(true);
    expect(isDisabled(byAction(r.container, 'pause'))).toBe(false);
    expect(isDisabled(byAction(r.container, 'resume'))).toBe(true);
    expect(isDisabled(byAction(r.container, 'cancel'))).toBe(false);

    click(byAction(r.container, 'pause'));
    expect(s.calls).toContain('pause');
    s.emit({ type: 'paused' });
    expect(isDisabled(byAction(r.container, 'pause'))).toBe(true);
    expect(isDisabled(byAction(r.container, 'resume'))).toBe(false);

    click(byAction(r.container, 'resume'));
    expect(s.calls).toContain('resume');
    s.emit({ type: 'resumed' });
    expect(isDisabled(byAction(r.container, 'pause'))).toBe(false);

    s.result = demoResult();
    s.emit({ type: 'site-finished', siteUrl: DEMO_SITES.intranet, status: 'scanned' });
    s.emit({ type: 'run-finished', status: 'completed' });
    await flush();
    expect(isDisabled(byAction(r.container, 'start'))).toBe(false);
    expect(isDisabled(byAction(r.container, 'cancel'))).toBe(true);
    expect(textOf(r.container)).toContain('Scan finished');
    // Results are now shown.
    expect(r.container.querySelector('[data-card="sites"]')).not.toBeNull();
  });

  test('shows results when run-finished arrives before the service has built the result (live run order)', async () => {
    // EngineAssessmentService: the runner emits run-finished, then the service builds the result,
    // then the start() promise resolves. Round 3 live run: the tabs kept saying "No results yet".
    let finish: () => void = () => undefined;
    class EngineOrderService extends FakeService {
      public start(settings: Parameters<FakeService['start']>[0]): Promise<void> {
        void super.start(settings);
        return new Promise<void>((resolve) => {
          finish = () => {
            this.emit({ type: 'run-finished', status: 'completed' });
            this.result = demoResult();
            resolve();
          };
        });
      }
    }
    const s = new EngineOrderService();
    const r = mount(s);
    click(byAction(r.container, 'start'));
    s.emit({ type: 'run-started', runId: 'r1', sitesInScope: 1 });
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    await flush();
    expect(textOf(r.container)).toContain('Scan finished');
    expect(textOf(r.container)).not.toContain('No results yet');
    expect(r.container.querySelector('[data-card="sites"]')).not.toBeNull();
  });

  test('cancel, then "Resume previous scan" when a checkpoint exists', () => {
    const s = new FakeService();
    const r = mount(s);
    click(byAction(r.container, 'start'));
    s.emit({ type: 'run-started', runId: 'r1', sitesInScope: 6 });
    click(byAction(r.container, 'cancel'));
    expect(s.calls).toContain('cancel');
    expect(r.container.querySelector('[data-action="resume-previous"]')).toBeNull();
    s.checkpoint = true;
    s.emit({ type: 'run-finished', status: 'cancelled' });
    expect(textOf(r.container)).toContain('Scan cancelled');
    const resumePrev = byAction(r.container, 'resume-previous');
    click(resumePrev);
    expect(s.calls[s.calls.length - 1]).toBe('resume');
  });

  test('progress is announced in a polite live region', () => {
    const s = new FakeService();
    const r = mount(s);
    const live = r.container.querySelector('[data-testid="live-region"]')!;
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.getAttribute('role')).toBe('status');
    click(byAction(r.container, 'start'));
    s.emit({ type: 'run-started', runId: 'r1', sitesInScope: 4 });
    s.emit({ type: 'site-started', siteUrl: DEMO_SITES.projects, index: 2, total: 4 });
    expect(textOf(live)).toContain('Scanning site 2 of 4');
    s.emit({ type: 'site-finished', siteUrl: DEMO_SITES.projects, status: 'scanned' });
    s.emit({ type: 'site-started', siteUrl: DEMO_SITES.hr, index: 3, total: 4 });
    expect(textOf(live)).toContain('Scanning site 3 of 4');
    const bar = r.container.querySelector('[role="progressbar"]');
    expect(bar).not.toBeNull();
  });

  test('start failure is reported, not swallowed', async () => {
    const s = new FakeService();
    s.startError = new Error('Live scanning is not available');
    const r = mount(s, { dataSource: 'live' });
    click(byAction(r.container, 'start'));
    await flush();
    expect(textOf(r.container)).toContain('The scan stopped because of an error');
    expect(isDisabled(byAction(r.container, 'start'))).toBe(false);
  });

  test('start is disabled when no site URL is valid', () => {
    const r = mount(new FakeService(), {
      settingsInput: { siteUrls: 'http://contoso.sharepoint.com/sites/x' }
    });
    expect(isDisabled(byAction(r.container, 'start'))).toBe(true);
  });
});

describe('Coverage panel', () => {
  test('shows access-denied and partial sites with reasons and the incomplete-scan sentence', () => {
    const s = new FakeService();
    s.result = demoResult();
    const r = mount(s);
    const denied = r.container.querySelector('tr[data-site-status="access-denied"]')!;
    const partial = r.container.querySelector('tr[data-site-status="partial"]')!;
    expect(textOf(denied)).toContain('Access denied');
    expect(textOf(denied)).toContain(DEMO_SITES.finance);
    expect(textOf(denied)).toContain('does not have access');
    expect(textOf(partial)).toContain('Partial');
    expect(textOf(partial)).toContain('some pages were not inspected');
    const incomplete = r.container.querySelector('[data-testid="coverage-incomplete"]')!;
    expect(textOf(incomplete)).toContain('This scan is incomplete: 2 of 6 sites');
    expect(textOf(r.container)).toContain('Known limitations');
    expect(textOf(r.container)).toContain('covers only the 6 sites');
  });

  test('a fully scanned run still states its scope and shows no incomplete sentence', () => {
    const s = new FakeService();
    const res = demoResult();
    res.run.sites = res.run.sites.filter((x) => x.status === 'scanned');
    s.result = res;
    const r = mount(s);
    expect(r.container.querySelector('[data-testid="coverage-incomplete"]')).toBeNull();
    expect(textOf(r.container)).toContain('covers only the 4 sites');
  });

  test('F2: a completed run with no site scanned shows a clear warning', () => {
    const s = new FakeService();
    const res = demoResult();
    res.run.status = 'completed';
    res.run.sites = [];
    res.run.totals = { ...res.run.totals, sitesInScope: 0, sitesScanned: 0, sitesPartial: 0 };
    s.result = res;
    const r = mount(s);
    const warning = r.container.querySelector('[data-testid="coverage-no-sites"]')!;
    expect(warning).not.toBeNull();
    expect(textOf(warning)).toContain('The scan completed but no sites were scanned.');
    expect(textOf(warning)).toContain("this result says nothing about the tenant's content");
    expect(warning.querySelector('[role="status"]')).not.toBeNull();
  });

  test('F2: sites in scope but none scanned (all access denied) also shows the warning', () => {
    const s = new FakeService();
    const res = demoResult();
    res.run.status = 'completed';
    res.run.sites.forEach((x) => (x.status = 'access-denied'));
    res.run.totals = { ...res.run.totals, sitesScanned: 0, sitesPartial: 0 };
    s.result = res;
    const r = mount(s);
    expect(r.container.querySelector('[data-testid="coverage-no-sites"]')).not.toBeNull();
  });

  test('F2: no warning when sites were scanned', () => {
    const s = new FakeService();
    s.result = demoResult();
    const r = mount(s);
    expect(r.container.querySelector('[data-testid="coverage-no-sites"]')).toBeNull();
  });

  test('assessment cards show the CALIBRATE badge for provisional estimates', () => {
    const s = new FakeService();
    s.result = demoResult();
    const r = mount(s);
    expect(textOf(r.container.querySelector('[data-card="estimate"]')!)).toContain('CALIBRATE');
    expect(textOf(r.container.querySelector('[data-card="html"]')!)).toMatch(/High: 1/);
  });
});

describe('Exports', () => {
  let create: jest.Mock;
  let revoke: jest.Mock;
  let clickSpy: jest.SpyInstance;
  const U = URL as unknown as { createObjectURL: unknown; revokeObjectURL: unknown };
  const orig = { c: U.createObjectURL, r: U.revokeObjectURL };
  beforeEach(() => {
    create = jest.fn((_b: Blob) => 'blob:mock');
    revoke = jest.fn();
    U.createObjectURL = create;
    U.revokeObjectURL = revoke;
    clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });
  afterEach(() => {
    clickSpy.mockRestore();
    U.createObjectURL = orig.c;
    U.revokeObjectURL = orig.r;
  });

  test('JSON, CSV and HTML downloads use the right MIME types and revoke URLs', () => {
    jest.useFakeTimers();
    const s = new FakeService();
    s.result = demoResult();
    const r = mount(s);
    expect(textOf(r.container)).toContain('Exports contain personal data');

    click(byAction(r.container, 'export-json'));
    expect((create.mock.calls[0][0] as Blob).type).toBe('application/json;charset=utf-8');

    click(byAction(r.container, 'export-html'));
    expect((create.mock.calls[1][0] as Blob).type).toBe('text/html;charset=utf-8');

    click(byAction(r.container, 'export-csv'));
    const items = Array.prototype.slice.call(document.querySelectorAll('[role="menuitem"]')) as HTMLElement[];
    expect(items.map((i) => textOf(i).trim())).toContain('worklist.csv');
    click(items.filter((i) => textOf(i).indexOf('worklist.csv') >= 0)[0]);
    expect((create.mock.calls[2][0] as Blob).type).toBe('text/csv;charset=utf-8');

    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
    expect(revoke).toHaveBeenCalledTimes(3);
    const names = clickSpy.mock.instances.map((a) => (a as unknown as HTMLAnchorElement).download);
    expect(names).toEqual([
      'classic-to-html-pages-assessment-2026-12-04.json',
      'classic-to-html-pages-report-2026-12-04.html',
      'classic-to-html-pages-worklist-2026-12-04.csv'
    ]);
  });
});

describe('Security: hostile tenant strings render as text', () => {
  const HOSTILE = '<img src=x onerror=alert(1)>';

  test('classic finding titles, work items and html titles never create elements', () => {
    const s = new FakeService();
    const res = demoResult();
    res.classicPages[0].title = HOSTILE;
    res.htmlPages[0].title = '<script>alert(1)</script>';
    res.workItems[0].title = HOSTILE;
    res.run.sites[0].reasons = [{ ruleId: 'X', text: HOSTILE }];
    s.result = res;
    const r = mount(s);
    for (const name of ['Classic findings', 'HTML pages', 'Work list', 'Assessment']) {
      selectTab(r, name);
      expect(r.container.querySelector('img')).toBeNull();
      expect(r.container.querySelector('script')).toBeNull();
    }
    selectTab(r, 'Classic findings');
    expect(textOf(r.container)).toContain(HOSTILE);
    expect(r.container.innerHTML).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('iframe')).toBeNull();
  });
});

describe('HTML pages and work list', () => {
  test('details button opens a panel with dependencies and risk reasons', () => {
    const s = new FakeService();
    s.result = demoResult();
    const r = mount(s);
    selectTab(r, 'HTML pages');
    expect(textOf(r.container)).toContain('High');
    const buttons = Array.prototype.slice.call(
      r.container.querySelectorAll('[data-action="html-details"]')
    ) as HTMLElement[];
    expect(buttons.length).toBe(3);
    expect(buttons[2].getAttribute('aria-label')).toBe('Show details for live-feed.html');
    click(buttons[2]);
    const details = document.querySelector('[data-testid="html-details"]')!;
    expect(details).not.toBeNull();
    expect(textOf(details)).toContain('https://cdn.fabrikam.example/widget.js');
    expect(textOf(details)).toContain('Outbound fetch calls are blocked');
    expect(textOf(details)).toContain('localStorage');
    expect(details.querySelector('a')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
  });

  test('work list filters by disposition', () => {
    const s = new FakeService();
    s.result = demoResult();
    const r = mount(s);
    selectTab(r, 'Work list');
    expect(textOf(r.container)).toContain('Showing 6 of 6 items');
    const dropdown = r.container.querySelector('.ms-Dropdown') as HTMLElement;
    click(dropdown);
    const option = (
      Array.prototype.slice.call(document.querySelectorAll('[role="option"]')) as HTMLElement[]
    ).filter((o) => textOf(o).indexOf('Retire') >= 0)[0];
    click(option);
    expect(textOf(r.container)).toContain('Showing 1 of 6 items');
    expect(textOf(r.container)).toContain('Old calendar');
  });
});
