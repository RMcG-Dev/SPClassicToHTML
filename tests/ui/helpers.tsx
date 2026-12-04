/**
 * Minimal render helpers (no testing-library): react-dom/client + act in jsdom.
 */
import * as React from 'react';
import type { act as ActType } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';
import { setIconOptions } from '@fluentui/react';
import type {
  IAssessmentResult,
  IAssessmentService,
  IScanRun,
  IScanSettings,
  ScanProgressEvent
} from '../../src/contracts';

/** React 18.3 exports act from 'react'; the pinned @types/react (18.2) does not declare it yet. */
export const act: typeof ActType = (React as unknown as { act: typeof ActType }).act;

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// Icons are not registered in tests (SharePoint registers them at runtime).
setIconOptions({ disableWarnings: true });

export interface IRendered {
  container: HTMLDivElement;
  root: Root;
  rerender: (el: React.ReactElement) => void;
  unmount: () => void;
}

export function render(el: React.ReactElement): IRendered {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(el);
  });
  return {
    container,
    root,
    rerender: (next: React.ReactElement) =>
      act(() => {
        root.render(next);
      }),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    }
  };
}

export function click(el: Element | undefined): void {
  if (!el) throw new Error('click: element not found');
  act(() => {
    (el as HTMLElement).click();
  });
}

export function keyDown(el: Element | undefined, key: string, keyCode: number): void {
  if (!el) throw new Error('keyDown: element not found');
  act(() => {
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    // jsdom ignores keyCode/which in the init dictionary; Fluent's FocusZone reads `which`.
    Object.defineProperty(ev, 'keyCode', { get: () => keyCode });
    Object.defineProperty(ev, 'which', { get: () => keyCode });
    el.dispatchEvent(ev);
  });
}

export function byAction(root: ParentNode, action: string): HTMLButtonElement {
  const el = root.querySelector('[data-action="' + action + '"]');
  if (!el) throw new Error('No element with data-action=' + action);
  return el as HTMLButtonElement;
}

export function isDisabled(el: Element): boolean {
  return (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true';
}

export function tabs(root: ParentNode): HTMLElement[] {
  return Array.prototype.slice.call(root.querySelectorAll('[role="tab"]')) as HTMLElement[];
}

export function textOf(root: Element): string {
  return (root.textContent || '').replace(/\s+/g, ' ');
}

/** Service fake that the test drives by emitting events directly. */
export class FakeService implements IAssessmentService {
  public listeners: Array<(e: ScanProgressEvent) => void> = [];
  public calls: string[] = [];
  public result: IAssessmentResult | undefined;
  public checkpoint: boolean = false;
  public startError: Error | undefined;
  public lastSettings: IScanSettings | undefined;

  public start(settings: IScanSettings): Promise<void> {
    this.calls.push('start');
    this.lastSettings = settings;
    if (this.startError) return Promise.reject(this.startError);
    return new Promise<void>(() => undefined);
  }
  public pause(): void {
    this.calls.push('pause');
  }
  public resume(): Promise<void> {
    this.calls.push('resume');
    return new Promise<void>(() => undefined);
  }
  public cancel(): void {
    this.calls.push('cancel');
  }
  public hasCheckpoint(): boolean {
    return this.checkpoint;
  }
  public onProgress(listener: (e: ScanProgressEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }
  public getRun(): IScanRun | undefined {
    return this.result ? this.result.run : undefined;
  }
  public getResult(): IAssessmentResult | undefined {
    return this.result;
  }
  public emit(e: ScanProgressEvent): void {
    act(() => {
      this.listeners.slice().forEach((l) => l(e));
    });
  }
}

export async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}
