import * as React from 'react';
import { byAction, click, isDisabled, render, textOf, type IRendered } from '../ui/helpers';
import { ConvertTab } from '../../src/ui/convert';
import DefaultConvertTab from '../../src/ui/convert/ConvertTab';
import type { IConvertModeGrant } from '../../src/contracts';
import { FakeConvertService, NOW, SITE_A, SITE_B, XSS, pageUrl, result, settings } from './support/FakeConvertService';
import { settle } from './support/settle';

const GRANT: IConvertModeGrant = { enabled: true, siteCollectionUrl: SITE_A, typedConfirmation: SITE_A, grantedAt: NOW };

interface IHarness extends IRendered {
  svc: FakeConvertService;
  downloads: Array<{ name: string; text: string; mime: string }>;
}

function setup(svc: FakeConvertService = new FakeConvertService(), grant: IConvertModeGrant | 'none' = GRANT): IHarness {
  const downloads: IHarness['downloads'] = [];
  const r = render(
    <ConvertTab service={svc} grant={grant === 'none' ? undefined : grant} download={(name, text, mime) => downloads.push({ name, text, mime })} />
  );
  return { ...r, svc, downloads };
}

const q = (root: ParentNode, sel: string): Element => {
  const el = root.querySelector(sel);
  if (!el) throw new Error('not found: ' + sel);
  return el;
};
const all = (root: ParentNode, sel: string): Element[] => Array.prototype.slice.call(root.querySelectorAll(sel));
const checkbox = (root: ParentNode, testId: string): HTMLInputElement =>
  q(root, '[data-testid="' + testId + '"] input[type="checkbox"], input[type="checkbox"][data-testid="' + testId + '"]') as HTMLInputElement;

async function planAndDiff(t: IHarness): Promise<void> {
  click(byAction(t.container, 'plan'));
  click(all(t.container, '[data-action="prepare"]')[0]);
  await settle();
}

async function runWave(t: IHarness): Promise<void> {
  await planAndDiff(t);
  click(checkbox(t.container, 'reviewed'));
  click(byAction(t.container, 'approve-run'));
  await settle();
}

describe('ConvertTab', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('exports the component as default and named', () => {
    expect(DefaultConvertTab).toBe(ConvertTab);
  });

  it('shows only an "off" message without a valid grant', () => {
    const t = setup(new FakeConvertService(), 'none');
    expect(t.container.querySelector('[data-testid="convert-off"]')).not.toBeNull();
    expect(t.container.querySelector('[data-action="plan"]')).toBeNull();
    t.unmount();
    const t2 = setup(new FakeConvertService(), { ...GRANT, typedConfirmation: '' });
    expect(t2.container.querySelector('[data-testid="convert-off"]')).not.toBeNull();
    t2.unmount();
  });

  it('plans waves by site and disposition: convertible on by default, others disabled with reasons', () => {
    const t = setup();
    expect(checkbox(t.container, 'disp-AutoConvert').checked).toBe(true);
    expect(checkbox(t.container, 'disp-AssistedConvert').checked).toBe(true);
    ['HtmlPageCandidate', 'RebuildSPFx', 'Retire', 'ManualReview'].forEach((d) => {
      const cb = checkbox(t.container, 'disp-' + d);
      expect(cb.checked).toBe(false);
      expect(cb.disabled).toBe(true);
    });
    const text = textOf(t.container);
    expect(text).toContain('script routes');
    expect(text).toContain('Retire are candidates for removal');
    expect(text).toContain('need a person to decide');
    expect(textOf(q(t.container, '[data-testid="wave-size"]'))).toContain('10');

    // Untick site B and AssistedConvert.
    const sites = all(t.container, '[data-testid="site-checkbox"] input, input[data-testid="site-checkbox"]');
    expect(sites.length).toBe(2);
    click(sites[1]);
    click(checkbox(t.container, 'disp-AssistedConvert'));
    click(byAction(t.container, 'plan'));
    expect(t.svc.lastPlan).toEqual({ siteUrls: [SITE_A], dispositions: ['AutoConvert'], waveSize: 10 });
    const rows = all(t.container, '[data-testid="wave-row"]');
    expect(rows.length).toBe(1);
    expect(textOf(rows[0])).toContain(SITE_A);
    expect(textOf(q(rows[0], '[data-testid="wave-status"]'))).toBe('Planned');
    t.unmount();
  });

  it('cannot plan with no disposition selected; shows an empty state when nothing matched', () => {
    const svc = new FakeConvertService();
    svc.pagesPerWave = 0;
    svc.settingsValue = settings({ targetAllowList: [] });
    const t = setup(svc);
    expect(t.container.querySelector('[data-testid="no-sites"]')).not.toBeNull();
    click(byAction(t.container, 'plan'));
    expect(svc.lastPlan!.siteUrls).toBeUndefined();
    click(checkbox(t.container, 'disp-AutoConvert'));
    click(checkbox(t.container, 'disp-AssistedConvert'));
    expect(isDisabled(byAction(t.container, 'plan'))).toBe(true);
    t.unmount();

    const svc2 = new FakeConvertService();
    svc2.planWaves = () => ({ ...new FakeConvertService().planWaves({ dispositions: [], waveSize: 1 }), waves: [] });
    const t2 = setup(svc2);
    click(byAction(t2.container, 'plan'));
    expect(t2.container.querySelector('[data-testid="waves-empty"]')).not.toBeNull();
    t2.unmount();
  });

  it('shows the dry-run diff and gates approval on the review tick', async () => {
    const t = setup();
    await planAndDiff(t);
    expect(t.svc.calls).toContain('buildDiff:w1');
    const review = q(t.container, '[data-testid="diff-review"]');
    expect(textOf(q(review, '[data-testid="diff-totals"]'))).toBe('Create: 1. Skip: 1. Refuse: 0.');
    const entries = all(review, '[data-testid="diff-entry"]');
    expect(entries.length).toBe(2);
    expect(textOf(entries[0])).toContain('Team news 1');
    expect(textOf(entries[0])).toContain(SITE_A + '/SitePages/Page-1-modern.aspx');
    expect(textOf(entries[0])).toContain('TwoColumn: 2 column(s), 1 text block(s), web parts: List');
    expect(textOf(entries[0])).toContain('ListViewWebPart becomes List (fidelity: close)');
    expect(textOf(entries[0])).toContain('Custom web part: No modern equivalent.');
    expect(textOf(entries[0])).toContain('Author is not preserved.');
    expect(textOf(q(entries[1], '[data-testid="diff-action"]'))).toContain('Skip');
    expect(textOf(q(t.container, '[data-testid="wave-status"]'))).toBe('Dry run ready');

    const approve = byAction(t.container, 'approve-run');
    expect(isDisabled(approve)).toBe(true);
    click(approve);
    expect(t.svc.calls.filter((c) => /approveWave|runWave/.test(c))).toEqual([]);

    click(checkbox(t.container, 'reviewed'));
    expect(isDisabled(byAction(t.container, 'approve-run'))).toBe(false);
    // Unticking disables it again.
    click(checkbox(t.container, 'reviewed'));
    expect(isDisabled(byAction(t.container, 'approve-run'))).toBe(true);
    t.unmount();
  });

  it('shows an error when the dry run fails', async () => {
    const svc = new FakeConvertService();
    svc.diffError = new Error('Target outside the allow-list');
    const t = setup(svc);
    await planAndDiff(t);
    await settle();
    expect(textOf(q(t.container, '[data-testid="convert-error"]'))).toContain('Target outside the allow-list');
    expect(t.container.querySelector('[data-testid="diff-review"]')).toBeNull();
    t.unmount();
  });

  it('approve and run: approves the exact diff, then runs, with progress announced politely', async () => {
    const t = setup();
    await runWave(t);
    expect(t.svc.calls.filter((c) => /approveWave|runWave/.test(c))).toEqual(['approveWave:w1:diff-w1', 'runWave:w1']);
    const live = q(t.container, '[data-testid="convert-live"]');
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.getAttribute('role')).toBe('status');

    t.svc.emit({ type: 'wave-started', waveId: 'w1', total: 2 });
    t.svc.emit({ type: 'page-started', waveId: 'w1', sourceUrl: pageUrl(SITE_A, 1), index: 1, total: 2 });
    expect(textOf(live)).toBe('Converting page 1 of 2');
    expect(t.container.querySelector('[role="progressbar"]')).not.toBeNull();
    t.svc.emit({ type: 'page-finished', waveId: 'w1', result: result(SITE_A, 1) });
    t.svc.emit({ type: 'page-started', waveId: 'w1', sourceUrl: pageUrl(SITE_A, 2), index: 2, total: 2 });
    expect(textOf(live)).toBe('Converting page 2 of 2');
    // Results appear as pages finish.
    expect(all(t.container, '[data-testid="result-row"]').length).toBe(1);
    // Approval controls are disabled while running.
    expect(isDisabled(byAction(t.container, 'approve-run'))).toBe(true);
    expect(isDisabled(byAction(t.container, 'plan'))).toBe(true);
    t.unmount();
  });

  it('pause, resume and cancel are wired to the service and enabled by state', async () => {
    const t = setup();
    await runWave(t);
    const pause = (): HTMLButtonElement => byAction(t.container, 'pause');
    const resume = (): HTMLButtonElement => byAction(t.container, 'resume');
    const cancel = (): HTMLButtonElement => byAction(t.container, 'cancel');
    expect(isDisabled(pause())).toBe(false);
    expect(isDisabled(resume())).toBe(true);
    expect(isDisabled(cancel())).toBe(false);
    [pause(), resume(), cancel()].forEach((b) => expect(b.tagName).toBe('BUTTON'));

    click(pause());
    expect(t.svc.calls).toContain('pause');
    t.svc.emit({ type: 'wave-started', waveId: 'w1', total: 2 });
    t.svc.emit({ type: 'paused', waveId: 'w1' });
    expect(isDisabled(pause())).toBe(true);
    expect(isDisabled(resume())).toBe(false);
    expect(textOf(q(t.container, '[data-testid="convert-live"]'))).toBe('Paused after 0 of 2 pages');

    click(resume());
    expect(t.svc.calls).toContain('resume');
    t.svc.emit({ type: 'resumed', waveId: 'w1' });
    expect(isDisabled(pause())).toBe(false);

    click(cancel());
    expect(t.svc.calls).toContain('cancel');
    await t.svc.finishRun('w1', 'cancelled');
    expect(isDisabled(cancel())).toBe(true);
    expect(textOf(q(t.container, '[data-testid="convert-live"]'))).toBe('Wave 1 finished: Cancelled');
    t.unmount();
  });

  it('shows results with reconciliation status, expandable to the checks', async () => {
    const t = setup();
    await runWave(t);
    await t.svc.finishRun('w1');
    expect(textOf(q(t.container, '[data-testid="wave-status"]'))).toBe('Completed');
    expect(textOf(q(t.container, '[data-testid="wave-summary"]'))).toBe('Created 2 pages.');
    const rows = all(t.container, '[data-testid="result-row"]');
    expect(rows.length).toBe(2);
    expect(textOf(q(rows[0], '[data-testid="result-status"]'))).toBe('Created');
    expect(textOf(q(rows[0], '[data-testid="result-rec"]'))).toBe('Pass');
    expect(textOf(q(rows[1], '[data-testid="result-rec"]'))).toBe('Pass with notes');
    const toggle = q(rows[0], '[data-action="toggle-details"]');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const details = q(t.container, '[data-testid="result-details"]');
    expect(details.id).toBe(toggle.getAttribute('aria-controls'));
    expect(textOf(details)).toContain('One link points to a retired page.');
    expect(textOf(details)).toContain('Note');
    click(toggle);
    expect(t.container.querySelector('[data-testid="result-details"]')).toBeNull();
    t.unmount();
  });

  it('offers downloads with the manifest first and a required-download warning; names and MIME types pass through', async () => {
    const t = setup();
    await runWave(t);
    await t.svc.finishRun('w1');
    await settle();
    expect(t.svc.calls).toContain('getDownloads:w1');
    const warning = q(t.container, '[data-testid="manifest-warning"]');
    expect(textOf(warning)).toContain('Download the rollback manifest now; it is required to undo this wave.');
    const buttons = all(q(t.container, '[data-testid="downloads"]'), 'button');
    expect(buttons[0].getAttribute('data-action')).toBe('download-manifest');
    expect(buttons.length).toBe(5);
    buttons.forEach((b) => click(b));
    expect(t.downloads.map((d) => [d.name, d.mime])).toEqual([
      ['classic-to-html-pages-run1-w1-rollback-manifest.json', 'application/json;charset=utf-8'],
      ['classic-to-html-pages-run1-w1-redirect-map.csv', 'text/csv;charset=utf-8'],
      ['classic-to-html-pages-run1-w1-redirect-map.json', 'application/json;charset=utf-8'],
      ['classic-to-html-pages-run1-w1-reconciliation.html', 'text/html;charset=utf-8'],
      ['classic-to-html-pages-run1-w1-run.json', 'application/json;charset=utf-8']
    ]);
    expect(JSON.parse(t.downloads[0].text).schema).toBe('classic-to-html-pages/rollback-manifest');
    await settle();
    expect(textOf(q(t.container, '[data-testid="manifest-warning"]'))).toContain('Rollback manifest downloaded');
    t.unmount();
  });

  it('blocks the next dry run until the finished wave\'s rollback manifest is downloaded (review M4)', async () => {
    const t = setup();
    await runWave(t);
    await t.svc.finishRun('w1');
    await settle();
    const prepares = (): HTMLElement[] => all(t.container, '[data-action="prepare"]') as HTMLElement[];
    expect(q(t.container, '[data-testid="manifest-gate"]')).not.toBeNull();
    expect(isDisabled(prepares()[1])).toBe(true);
    click(byAction(q(t.container, '[data-testid="downloads"]'), 'download-manifest'));
    await settle();
    expect(t.container.querySelector('[data-testid="manifest-gate"]')).toBeNull();
    expect(isDisabled(prepares()[1])).toBe(false);
    t.unmount();
  });

  it('sanitises download file names and unexpected MIME types', async () => {
    const svc = new FakeConvertService();
    svc.getDownloads = () => [{ fileName: '../../evil<script>.json', mimeType: 'text/javascript', content: 'x' }];
    const t = setup(svc);
    await runWave(t);
    await svc.finishRun('w1');
    click(all(q(t.container, '[data-testid="downloads"]'), 'button')[0]);
    expect(t.downloads[0].name).toBe('evil-script-.json');
    expect(t.downloads[0].mime).toBe('text/plain;charset=utf-8');
    t.unmount();
  });

  it('rollback: preview lists recycle, manual and already gone; the confirm dialog lists exactly what will be recycled', async () => {
    const t = setup();
    await runWave(t);
    await t.svc.finishRun('w1');
    click(byAction(t.container, 'rollback-preview'));
    await settle();
    expect(t.svc.calls).toContain('previewRollback:w1');
    const rows = all(t.container, '[data-testid="rollback-row"]');
    expect(rows.map((r) => textOf(r))).toEqual([
      SITE_A + '/SitePages/Page-1-modern.aspxRecycleUnchanged since creation.',
      SITE_A + '/SitePages/Page-2-modern.aspxManual action neededEdited after creation.',
      SITE_A + '/SitePages/Page-3-modern.aspxAlready goneNo longer exists.'
    ]);
    const open = byAction(t.container, 'rollback-open-confirm');
    expect(textOf(open)).toContain('Recycle 1 page(s)');
    click(open);
    await settle();
    const list = q(document.body, '[data-testid="rollback-confirm-list"]');
    expect(all(list, 'li').map((li) => textOf(li))).toEqual([SITE_A + '/SitePages/Page-1-modern.aspx']);
    expect(t.svc.calls.filter((c) => c.indexOf('rollback:') === 0)).toEqual([]);

    // Cancel first: nothing happens.
    click(q(document.body, '[data-action="rollback-cancel"]'));
    await settle();
    expect(t.svc.calls.filter((c) => c.indexOf('rollback:') === 0)).toEqual([]);

    click(byAction(t.container, 'rollback-open-confirm'));
    await settle();
    click(q(document.body, '[data-action="rollback-confirm"]'));
    await settle();
    expect(t.svc.lastRollback).toEqual({ waveId: 'w1', onlyUrls: [SITE_A + '/SitePages/Page-1-modern.aspx'] });
    expect(textOf(q(t.container, '[data-testid="rollback-results"]'))).toContain('Recycled');
    t.unmount();
  });

  it('renders hostile strings in titles, URLs, notes and messages as text only', async () => {
    for (const payload of XSS) {
      const svc = new FakeConvertService();
      svc.hostile = payload;
      const t = setup(svc);
      await planAndDiff(t);
      svc.emit({ type: 'message', level: 'warning', text: payload });
      click(checkbox(t.container, 'reviewed'));
      click(byAction(t.container, 'approve-run'));
      await settle();
      svc.emit({ type: 'page-started', waveId: 'w1', sourceUrl: payload, index: 1, total: 2 });
      await svc.finishRun('w1');
      click(all(t.container, '[data-action="toggle-details"]')[0]);
      const text = textOf(t.container);
      expect(text).toContain(payload);
      expect(t.container.querySelector('img, script, svg, iframe, object, embed')).toBeNull();
      expect(t.container.querySelector('[onerror], [onload]')).toBeNull();
      expect(all(t.container, 'a[href]').filter((a) => /javascript:/i.test(a.getAttribute('href') || ''))).toEqual([]);
      t.unmount();
      document.body.innerHTML = '';
    }
  });

  it('second wave can be selected and prepared independently', async () => {
    const t = setup();
    click(byAction(t.container, 'plan'));
    expect(all(t.container, '[data-testid="wave-row"]').length).toBe(2);
    click(all(t.container, '[data-action="prepare"]')[1]);
    await settle();
    expect(t.svc.calls).toContain('buildDiff:w2');
    expect(textOf(q(t.container, '[data-testid="diff-review"]'))).toContain(SITE_B);
    t.unmount();
  });
});
