import * as React from 'react';
import { act, click, FakeService, render, tabs, textOf, type IRendered } from './helpers';
import { Dashboard } from '../../src/ui/components/Dashboard';
import { placeholderWriters } from './support/demo/placeholderWriters';
import type { IRound2Host } from '../../src/ui/round2';
import type { IConvertModeState } from '../../src/ui/settings-convert';
import { settle } from '../ui-convert/support/settle';

const CURRENT = 'https://contoso.sharepoint.com/sites/intranet';

function typeInto(el: Element | null, value: string): void {
  if (!el) throw new Error('typeInto: element not found');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

interface IFakeHost extends IRound2Host {
  convertLoads: IConvertModeState[];
  publishLoads: IConvertModeState[];
}

function fakeHost(): IFakeHost {
  const convertLoads: IConvertModeState[] = [];
  const publishLoads: IConvertModeState[] = [];
  return {
    tenantHosts: ['contoso.sharepoint.com'],
    siteCollectionUrl: CURRENT,
    currentSiteUrl: CURRENT,
    convertLoads,
    publishLoads,
    loadToolkit: () => Promise.resolve({ render: () => <div data-testid="fake-toolkit">toolkit</div> }),
    loadConvert: (state) => {
      convertLoads.push(state);
      if (!state.grant) return Promise.reject(new Error('Convert mode is off'));
      return Promise.resolve({ render: () => <div data-testid="fake-convert">convert</div> });
    },
    loadToolkitPublish: (state) => {
      publishLoads.push(state);
      return Promise.resolve({ renderUpload: () => null });
    }
  };
}

let mounted: IRendered[] = [];
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
  document.body.innerHTML = '';
});

function mount(host?: IRound2Host): IRendered {
  const r = render(
    <Dashboard
      service={new FakeService()}
      writers={placeholderWriters}
      settingsInput={{}}
      currentSiteUrl={CURRENT}
      dataSource="demo"
      round2={host}
    />
  );
  mounted.push(r);
  return r;
}

const tabNames = (r: IRendered): string[] => tabs(r.container).map((t) => textOf(t).trim());
function selectTab(r: IRendered, name: string): void {
  click(tabs(r.container).filter((x) => textOf(x).indexOf(name) >= 0)[0]);
}

describe('Dashboard Round 2 tabs', () => {
  test('without a Round 2 host the Round 1 tabs are unchanged', () => {
    const r = mount();
    expect(tabNames(r)).not.toContain('HTML Toolkit');
    expect(tabNames(r).some((n) => /convert/i.test(n))).toBe(false);
  });

  test('HTML Toolkit tab shows; Convert tab is hidden and nothing write-related loads while Convert mode is off', async () => {
    const host = fakeHost();
    const r = mount(host);
    const names = tabNames(r);
    expect(names.some((n) => /toolkit/i.test(n))).toBe(true);
    expect(names.some((n) => /^convert$/i.test(n))).toBe(false);
    selectTab(r, 'Toolkit');
    await settle();
    expect(r.container.querySelector('[data-testid="fake-toolkit"]')).not.toBeNull();
    expect(host.convertLoads).toHaveLength(0);
    expect(host.publishLoads).toHaveLength(0);
  });

  test('Settings shows the Convert mode section, off by default', async () => {
    const r = mount(fakeHost());
    selectTab(r, 'Settings');
    await settle();
    const section = r.container.querySelector('[data-testid="convert-mode-settings"]');
    expect(section).not.toBeNull();
    const toggle = r.container.querySelector('[data-action="convert-mode-toggle"]') as HTMLElement;
    expect(toggle.getAttribute('aria-checked')).toBe('false');
  });

  test('typing the site collection URL turns Convert mode on and reveals the Convert tab, which then loads', async () => {
    const host = fakeHost();
    const r = mount(host);
    selectTab(r, 'Settings');
    await settle();
    click(r.container.querySelector('[data-action="convert-mode-toggle"]') as HTMLElement);
    await settle();
    // A wrong URL is not accepted.
    typeInto(r.container.querySelector('[data-testid="confirm-input"]'), CURRENT + '/other');
    const confirm = (): HTMLButtonElement =>
      r.container.querySelector('[data-action="convert-mode-confirm"]') as HTMLButtonElement;
    expect(confirm().disabled || confirm().getAttribute('aria-disabled') === 'true').toBe(true);
    expect(tabNames(r).some((n) => /^convert$/i.test(n))).toBe(false);

    typeInto(r.container.querySelector('[data-testid="confirm-input"]'), CURRENT);
    click(confirm());
    await settle();
    expect(tabNames(r).some((n) => /^convert$/i.test(n))).toBe(true);
    expect(host.convertLoads).toHaveLength(0);

    selectTab(r, 'Convert');
    await settle();
    expect(host.convertLoads).toHaveLength(1);
    expect(host.convertLoads[0].grant && host.convertLoads[0].grant.siteCollectionUrl).toBe(CURRENT);
    expect(r.container.querySelector('[data-testid="fake-convert"]')).not.toBeNull();
  });
});
