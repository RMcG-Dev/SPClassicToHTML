import * as React from 'react';
import { act, byAction, click, isDisabled, keyDown, render, textOf, type IRendered } from '../ui/helpers';
import { ConvertModeSettings } from '../../src/ui/settings-convert';
import { defaultConvertModeState, type IConvertModeState } from '../../src/ui/settings-convert/settingsConvertModel';
import { XSS } from './support/FakeConvertService';
import { settle } from './support/settle';

const HOSTS = ['contoso.sharepoint.com', 'contoso-my.sharepoint.com'];
const A = 'https://contoso.sharepoint.com/sites/a';
const now = (): string => '2026-12-05T10:00:00.000Z';

/** Set a controlled input's value the way React listens for it. */
function typeInto(el: Element | ReturnType<Document['querySelector']> | undefined, value: string): void {
  if (!el) throw new Error('typeInto: element not found');
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function blur(el: Element): void {
  act(() => {
    (el as HTMLElement).dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    (el as HTMLElement).dispatchEvent(new FocusEvent('blur', { bubbles: false }));
  });
}

interface ISetup extends IRendered {
  changes: IConvertModeState[];
  state: () => IConvertModeState;
  toggle: () => HTMLElement;
  confirmInput: () => HTMLInputElement | undefined;
}

function setup(opts: { siteCollectionUrl?: string; initial?: IConvertModeState } = {}): ISetup {
  const changes: IConvertModeState[] = [];
  let current: IConvertModeState = opts.initial || defaultConvertModeState();
  const Host: React.FC = () => {
    const [v, setV] = React.useState<IConvertModeState>(current);
    return (
      <ConvertModeSettings
        value={v}
        onChange={(n) => {
          changes.push(n);
          current = n;
          setV(n);
        }}
        tenantHosts={HOSTS}
        siteCollectionUrl={opts.siteCollectionUrl}
        now={now}
      />
    );
  };
  const r = render(<Host />);
  const toggle = (): HTMLElement => r.container.querySelector('[data-action="convert-mode-toggle"]') as HTMLElement;
  const confirmInput = (): HTMLInputElement | undefined =>
    (r.container.querySelector('[data-testid="confirm-input"]') as HTMLInputElement) || undefined;
  return { ...r, changes, state: () => current, toggle, confirmInput };
}

describe('ConvertModeSettings', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is off by default and shows the warning, wave size 10, publish off and the manifest note', async () => {
    const t = setup({ siteCollectionUrl: A });
    await settle();
    expect(t.toggle().getAttribute('aria-checked')).toBe('false');
    const text = textOf(t.container);
    expect(text).toContain('Convert mode creates new pages in the sites you list. Originals are never changed or deleted.');
    expect(text).toContain('Convert mode is off');
    expect((t.container.querySelector('[data-testid="wave-size"]') as HTMLInputElement).value).toBe('10');
    expect(byAction(t.container, 'publish-toggle').getAttribute('aria-checked')).toBe('false');
    expect(textOf(t.container.querySelector('[data-testid="manifest-note"]') as Element)).toMatch(/not available in this version/);
    t.unmount();
  });

  it('switching on asks for the typed URL; a wrong URL keeps it off and creates no grant', async () => {
    const t = setup({ siteCollectionUrl: A });
    click(t.toggle());
    expect(t.confirmInput()).toBeDefined();
    expect(t.state().grant).toBeUndefined();
    expect(textOf(t.container.querySelector('[data-testid="expected-url"]') as Element)).toBe(A);
    typeInto(t.confirmInput(), 'https://contoso.sharepoint.com/sites/b');
    expect(isDisabled(byAction(t.container, 'convert-mode-confirm'))).toBe(true);
    // Enter with the wrong text: shows the mismatch, stays off.
    keyDown(t.confirmInput() as Element, 'Enter', 13);
    await settle();
    expect(textOf(t.container)).toContain('does not match');
    expect(t.state().grant).toBeUndefined();
    expect(t.state().settings.enabled).toBe(false);
    expect(t.changes.length).toBe(0);
    t.unmount();
  });

  it('typing the exact URL (case and trailing slash ignored) and confirming creates the grant', () => {
    const t = setup({ siteCollectionUrl: A });
    click(t.toggle());
    typeInto(t.confirmInput(), 'HTTPS://contoso.sharepoint.com/SITES/a/');
    const btn = byAction(t.container, 'convert-mode-confirm');
    expect(isDisabled(btn)).toBe(false);
    click(btn);
    expect(t.state().grant).toEqual({
      enabled: true,
      siteCollectionUrl: A,
      typedConfirmation: 'HTTPS://contoso.sharepoint.com/SITES/a/',
      grantedAt: '2026-12-05T10:00:00.000Z'
    });
    expect(t.state().settings.enabled).toBe(true);
    expect(t.toggle().getAttribute('aria-checked')).toBe('true');
    expect(t.confirmInput()).toBeUndefined();
    t.unmount();
  });

  it('the confirmation works from the keyboard (Enter in the field)', () => {
    const t = setup({ siteCollectionUrl: A });
    click(t.toggle());
    typeInto(t.confirmInput(), A);
    keyDown(t.confirmInput() as Element, 'Enter', 13);
    expect(t.state().grant && t.state().grant!.siteCollectionUrl).toBe(A);
    t.unmount();
  });

  it('cancel leaves Convert mode off', () => {
    const t = setup({ siteCollectionUrl: A });
    click(t.toggle());
    click(byAction(t.container, 'convert-mode-cancel'));
    expect(t.confirmInput()).toBeUndefined();
    expect(t.toggle().getAttribute('aria-checked')).toBe('false');
    expect(t.state().grant).toBeUndefined();
    t.unmount();
  });

  it('turning Convert mode off clears the grant', () => {
    const t = setup({ siteCollectionUrl: A });
    click(t.toggle());
    typeInto(t.confirmInput(), A);
    click(byAction(t.container, 'convert-mode-confirm'));
    expect(t.state().grant).toBeDefined();
    click(t.toggle());
    expect(t.state().grant).toBeUndefined();
    expect(t.state().settings.enabled).toBe(false);
    expect(t.toggle().getAttribute('aria-checked')).toBe('false');
    t.unmount();
  });

  it('without a given site collection, the first allow-list entry must be typed; empty list blocks', () => {
    const t = setup();
    click(t.toggle());
    expect(t.container.querySelector('[data-testid="no-target"]')).not.toBeNull();
    typeInto(t.container.querySelector('[data-testid="allow-list"]'), A + '\n');
    expect(t.state().settings.targetAllowList).toEqual([A]);
    typeInto(t.confirmInput(), A);
    click(byAction(t.container, 'convert-mode-confirm'));
    expect(t.state().grant!.siteCollectionUrl).toBe(A);
    // Changing the first allow-list entry invalidates the grant.
    typeInto(t.container.querySelector('[data-testid="allow-list"]'), 'https://contoso.sharepoint.com/sites/b');
    expect(t.state().grant).toBeUndefined();
    expect(t.state().settings.enabled).toBe(false);
    t.unmount();
  });

  it('shows allow-list errors per line and keeps only valid URLs', () => {
    const t = setup({ siteCollectionUrl: A });
    typeInto(
      t.container.querySelector('[data-testid="allow-list"]'),
      [A, 'http://contoso.sharepoint.com/sites/x', 'https://fabrikam.sharepoint.com/sites/y', A + '/'].join('\n')
    );
    const errors = t.container.querySelector('[data-testid="allow-list-errors"]') as Element;
    expect(errors.getAttribute('role')).toBe('alert');
    const items = Array.prototype.map.call(errors.querySelectorAll('li'), (li: Element) => textOf(li));
    expect(items).toEqual([
      'Line 2: must start with https:// http://contoso.sharepoint.com/sites/x',
      "Line 3: not on this tenant's SharePoint host https://fabrikam.sharepoint.com/sites/y",
      'Line 4: listed more than once https://contoso.sharepoint.com/sites/a/'
    ]);
    expect(t.state().settings.targetAllowList).toEqual([A]);
    t.unmount();
  });

  it('hostile allow-list lines render as text only', () => {
    const t = setup({ siteCollectionUrl: A });
    typeInto(t.container.querySelector('[data-testid="allow-list"]'), XSS.join('\n'));
    const errors = t.container.querySelector('[data-testid="allow-list-errors"]') as Element;
    expect(errors.querySelector('img,script,svg')).toBeNull();
    expect(textOf(errors)).toContain('<img src=x onerror=alert(1)>');
    expect(document.querySelector('script')).toBeNull();
    t.unmount();
  });

  it('wave size accepts 1-50, shows an error outside the range and clamps on blur', async () => {
    const t = setup({ siteCollectionUrl: A });
    const input = t.container.querySelector('[data-testid="wave-size"]') as HTMLInputElement;
    typeInto(input, '25');
    expect(t.state().settings.waveSize).toBe(25);
    typeInto(input, '80');
    await settle();
    expect(t.state().settings.waveSize).toBe(25);
    expect(textOf(t.container)).toContain('Enter a whole number from 1 to 50.');
    blur(input as Element);
    expect(t.state().settings.waveSize).toBe(50);
    expect(input.value).toBe('50');
    t.unmount();
  });

  it('publish pages toggles on and off (default off)', () => {
    const t = setup({ siteCollectionUrl: A });
    click(byAction(t.container, 'publish-toggle'));
    expect(t.state().settings.publishPages).toBe(true);
    click(byAction(t.container, 'publish-toggle'));
    expect(t.state().settings.publishPages).toBe(false);
    t.unmount();
  });

  it('controls are native focusable elements (keyboard reachable)', () => {
    const t = setup({ siteCollectionUrl: A });
    expect(t.toggle().tagName).toBe('BUTTON');
    expect(t.toggle().getAttribute('role')).toBe('switch');
    click(t.toggle());
    const confirm = byAction(t.container, 'convert-mode-confirm');
    expect(confirm.tagName).toBe('BUTTON');
    expect((t.confirmInput() as HTMLInputElement).tagName).toBe('INPUT');
    t.unmount();
  });
});
