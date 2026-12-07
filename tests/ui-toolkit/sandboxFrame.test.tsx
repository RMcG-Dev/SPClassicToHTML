import * as React from 'react';
import { render } from '../ui/helpers';
import { createNonce, createSandboxAxeRunner, SandboxPreview, DEFAULT_AXE_TIMEOUT_MS } from '../../src/ui/toolkit';
import type { IAxeRunResult } from '../../src/contracts';
import { settle } from './support';

const RESULT: IAxeRunResult = { ran: true, version: '4.14.1', violations: [], incomplete: 0 };

function frames(): HTMLIFrameElement[] {
  return Array.prototype.slice.call(document.querySelectorAll('iframe')) as HTMLIFrameElement[];
}

function post(source: MessageEventSource | null, data: unknown, origin: string = 'null'): void {
  window.dispatchEvent(new MessageEvent('message', { data, source, origin }));
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  document.body.innerHTML = '';
});

function runner(overrides: Partial<Parameters<typeof createSandboxAxeRunner>[0]> = {}) {
  const build = jest.fn((html: string, axe: string, nonce: string) => '<html data-n="' + nonce + '">' + html + axe + '</html>');
  const parse = jest.fn((data: unknown, _nonce: string): IAxeRunResult | undefined =>
    data && (data as { kind?: string }).kind === 'axe-result' ? RESULT : undefined
  );
  const r = createSandboxAxeRunner({ axeSource: '/*axe*/', buildAuditDocument: build, parseMessage: parse, ...overrides });
  return { r, build, parse };
}

describe('createNonce', () => {
  test('32 base62 characters from crypto.getRandomValues, discarding biased bytes', () => {
    const spy = jest.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(a: T): T => {
      const bytes = a as unknown as Uint8Array;
      for (let i = 0; i < bytes.length; i++) bytes[i] = i % 2 === 0 ? 250 : i % 62; // 250 is discarded
      return a;
    });
    const n = createNonce();
    expect(spy).toHaveBeenCalled();
    expect(n).toMatch(/^[0-9A-Za-z]{32}$/);
    expect(n.charAt(0)).toBe('1');
  });

  test('real nonces differ', () => {
    expect(createNonce()).not.toBe(createNonce());
  });
});

describe('createSandboxAxeRunner', () => {
  test('creates one hidden off-screen frame with sandbox exactly allow-scripts and the nonce in srcdoc', async () => {
    jest.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(a: T): T => {
      const bytes = a as unknown as Uint8Array;
      for (let i = 0; i < bytes.length; i++) bytes[i] = 10; // 'A'
      return a;
    });
    const { r, build } = runner();
    const p = r.run('<p>sanitised</p>');
    const fs = frames();
    expect(fs.length).toBe(1);
    const f = fs[0];
    expect(f.getAttribute('sandbox')).toBe('allow-scripts');
    expect(f.getAttribute('aria-hidden')).toBe('true');
    expect(f.tabIndex).toBe(-1);
    expect(f.style.position).toBe('absolute');
    expect(f.style.left).toBe('-10000px');
    expect(f.style.width).toBe('1024px');
    expect(f.style.height).toBe('768px');
    expect(f.style.display).not.toBe('none');
    expect(f.hasAttribute('src')).toBe(false);
    const nonce = 'A'.repeat(32);
    expect(build).toHaveBeenCalledWith('<p>sanitised</p>', '/*axe*/', nonce);
    expect(f.getAttribute('srcdoc')).toContain(nonce);
    post(f.contentWindow, { kind: 'axe-result' });
    await expect(p).resolves.toEqual(RESULT);
  });

  test('ignores messages from other sources or origins, accepts the frame, then cleans up', async () => {
    const add = jest.spyOn(window, 'addEventListener');
    const remove = jest.spyOn(window, 'removeEventListener');
    const { r, parse } = runner();
    let settled: IAxeRunResult | undefined;
    const p = r.run('<p>x</p>').then((v) => (settled = v));
    const f = frames()[0];
    const listener = add.mock.calls.filter((c) => c[0] === 'message')[0][1];

    post(window, { kind: 'axe-result' }); // this page itself
    post(null, { kind: 'axe-result' });
    post(f.contentWindow, { kind: 'axe-result' }, 'https://contoso.sharepoint.com'); // wrong origin
    await settle(1);
    expect(settled).toBeUndefined();
    expect(parse).not.toHaveBeenCalled();

    post(f.contentWindow, { kind: 'progress' }); // right source, not a result: keep waiting
    await settle(1);
    expect(settled).toBeUndefined();
    expect(parse).toHaveBeenCalledTimes(1);
    expect(parse.mock.calls[0][1]).toMatch(/^[0-9A-Za-z]{32}$/);

    post(f.contentWindow, { kind: 'axe-result' });
    await p;
    expect(settled).toEqual(RESULT);
    expect(frames().length).toBe(0);
    expect(remove).toHaveBeenCalledWith('message', listener);

    // A late duplicate is ignored (resolves once, listener gone).
    post(f.contentWindow, { kind: 'axe-result' });
    expect(parse).toHaveBeenCalledTimes(2);
  });

  test('a throwing parser is treated as not our message', async () => {
    const { r } = runner({
      timeoutMs: 50,
      parseMessage: () => {
        throw new Error('bad');
      }
    });
    jest.useFakeTimers();
    const p = r.run('<p>x</p>');
    post(frames()[0].contentWindow, { kind: 'axe-result' });
    jest.advanceTimersByTime(50);
    await expect(p).resolves.toMatchObject({ ran: false });
  });

  test('times out (default 30 s) with ran:false and an error, and removes the frame and listener', async () => {
    jest.useFakeTimers();
    const remove = jest.spyOn(window, 'removeEventListener');
    const { r } = runner();
    const p = r.run('<p>x</p>');
    expect(frames().length).toBe(1);
    jest.advanceTimersByTime(DEFAULT_AXE_TIMEOUT_MS - 1);
    expect(frames().length).toBe(1);
    jest.advanceTimersByTime(1);
    const result = await p;
    expect(result).toEqual({ ran: false, violations: [], incomplete: 0, error: expect.stringMatching(/^the rendered audit did not finish in time/) });
    // Round 3 live finding: on SharePoint the srcdoc frame inherits the host header CSP, so say so.
    expect(result.error).toMatch(/Content Security Policy/);
    expect(frames().length).toBe(0);
    expect(remove.mock.calls.some((c) => c[0] === 'message')).toBe(true);
  });

  test('uses the given container and a custom timeout', async () => {
    jest.useFakeTimers();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { r } = runner({ container: host, timeoutMs: 1000 });
    const p = r.run('<p>x</p>');
    expect(host.querySelectorAll('iframe').length).toBe(1);
    jest.advanceTimersByTime(1000);
    await expect(p).resolves.toMatchObject({ ran: false });
    expect(host.querySelectorAll('iframe').length).toBe(0);
  });

  test('a failing document builder resolves ran:false and creates no frame', async () => {
    const { r } = runner({
      buildAuditDocument: () => {
        throw new Error('cannot build');
      }
    });
    await expect(r.run('<p>x</p>')).resolves.toEqual({ ran: false, violations: [], incomplete: 0, error: 'cannot build' });
    expect(frames().length).toBe(0);
  });
});

describe('SandboxPreview', () => {
  test('renders a token-less sandbox with sanitised srcdoc, title, fixed height and focusable container', () => {
    const sanitise = jest.fn((h: string) => '[clean]' + h.length);
    const r = render(<SandboxPreview html="<script>alert(1)</script>" sanitise={sanitise} title="Preview of a.html" height={300} />);
    const f = r.container.querySelector('iframe') as HTMLIFrameElement;
    expect(f.getAttribute('sandbox')).toBe('');
    expect(f.getAttribute('srcdoc')).toBe('[clean]25');
    expect(f.getAttribute('title')).toBe('Preview of a.html');
    expect(f.style.height).toBe('300px');
    expect(sanitise).toHaveBeenCalledWith('<script>alert(1)</script>');
    const region = r.container.querySelector('[role="region"]') as HTMLElement;
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(region.getAttribute('aria-label')).toBe('Preview of a.html');
    expect(region.textContent).toContain('Preview with scripts disabled');
    r.unmount();
  });
});
