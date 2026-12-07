/**
 * THE ONLY FRAME IN THE PRODUCT (DECISIONS D-039). Audited exception to "never render scanned HTML".
 *
 * 1. SandboxPreview shows generated template HTML in a frame whose sandbox attribute has NO tokens:
 *    no scripts, no forms, no popups, no navigation, opaque origin. The HTML always goes through the
 *    sanitiser hook first.
 * 2. createSandboxAxeRunner runs the bundled axe-core over a SANITISED copy in a hidden frame whose
 *    sandbox grants scripts only (opaque origin, so it cannot reach this page, its cookies or
 *    storage). The audit document carries a CSP that blocks all network and allows only the script
 *    with the per-run nonce. Results come back by postMessage and are accepted only from that exact
 *    frame's window, then validated by parseMessage.
 *
 * Never add further sandbox tokens here; tests/ui/staticChecks.test.ts fails the build if any of the
 * dangerous ones appear in this file.
 */
import * as React from 'react';
import { MessageBar, MessageBarType, mergeStyleSets, useTheme } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IAxeRunner, IAxeRunResult } from '../../contracts';

// ---- Preview ----------------------------------------------------------------------------------

export interface ISandboxPreviewProps {
  /** Generated template HTML (untrusted user parameters are already escaped by the generator). */
  html: string;
  /** Sanitiser hook (WS-N sanitiseForAudit in the product). The preview never shows unsanitised HTML. */
  sanitise: (html: string) => string;
  /** Accessible name for the frame and its container. */
  title: string;
  /** Fixed frame height in pixels (default 480). */
  height?: number;
}

export const SandboxPreview: React.FC<ISandboxPreviewProps> = ({ html, sanitise, title, height }) => {
  const theme = useTheme();
  const classes = React.useMemo(
    () =>
      mergeStyleSets({
        region: {
          border: '1px solid ' + theme.palette.neutralTertiary,
          padding: 8,
          selectors: { ':focus': { outline: '2px solid ' + theme.palette.themePrimary, outlineOffset: 2 } }
        },
        frame: {
          display: 'block',
          width: '100%',
          border: '1px solid ' + theme.palette.neutralLight,
          // The preview content uses its own colours; keep a neutral white canvas behind it.
          background: '#ffffff'
        }
      }),
    [theme]
  );
  const result = React.useMemo((): { doc?: string; error?: string } => {
    try {
      const doc = sanitise(html);
      return typeof doc === 'string' ? { doc } : { error: strings.TkPreviewFailed };
    } catch {
      return { error: strings.TkPreviewFailed };
    }
  }, [html, sanitise]);

  return (
    <div className={classes.region} role="region" aria-label={title} tabIndex={0} data-testid="sandbox-preview">
      <p>{strings.TkPreviewNote}</p>
      {result.error !== undefined ? (
        <MessageBar messageBarType={MessageBarType.error}>{result.error}</MessageBar>
      ) : (
        <iframe
          className={classes.frame}
          sandbox=""
          srcDoc={result.doc}
          title={title}
          referrerPolicy="no-referrer"
          style={{ height: (height || 480) + 'px' }}
        />
      )}
    </div>
  );
};

// ---- Nonce ------------------------------------------------------------------------------------

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/**
 * 32-character base62 nonce from crypto.getRandomValues. Bytes of 248 and above are discarded so each
 * character is uniformly distributed (248 = 4 * 62). Throws when no secure random source exists:
 * there is deliberately no Math.random fallback.
 */
export function createNonce(length: number = 32): string {
  const c = (typeof globalThis !== 'undefined' ? (globalThis as { crypto?: Crypto }).crypto : undefined) as
    | Crypto
    | undefined;
  if (!c || typeof c.getRandomValues !== 'function') throw new Error('No secure random source is available.');
  let out = '';
  while (out.length < length) {
    const bytes = new Uint8Array(length * 2);
    c.getRandomValues(bytes);
    for (let i = 0; i < bytes.length && out.length < length; i++) {
      if (bytes[i] < 248) out += BASE62.charAt(bytes[i] % 62);
    }
  }
  return out;
}

// ---- axe runner -------------------------------------------------------------------------------

export interface ISandboxAxeRunnerOptions {
  /** The bundled axe-core source (src/ui/toolkit/axe/axeSource.generated.ts, AXE_SOURCE). */
  axeSource: string;
  /** Builds the srcdoc: sanitised page + CSP + the nonce'd axe script and reporter (WS-N). */
  buildAuditDocument: (sanitisedHtml: string, axeSource: string, nonce: string) => string;
  /** Validates and caps a posted message (WS-N parseAxeMessage). Undefined means "not our message". */
  parseMessage: (data: unknown, nonce: string) => IAxeRunResult | undefined;
  /** Default 30 000 ms. */
  timeoutMs?: number;
  /** Where the hidden frame is attached (default document.body). */
  container?: HTMLElement;
}

export const DEFAULT_AXE_TIMEOUT_MS = 30000;

function failed(error: string): IAxeRunResult {
  return { ran: false, violations: [], incomplete: 0, error };
}

/**
 * Creates an IAxeRunner that audits each document in its own hidden sandboxed frame. The frame is
 * kept in layout (off-screen, 1024 x 768) because axe needs computed styles and geometry; it is
 * hidden from assistive technology and from the tab order. Each run resolves exactly once, then
 * removes the frame and the message listener.
 */
export function createSandboxAxeRunner(options: ISandboxAxeRunnerOptions): IAxeRunner {
  const timeoutMs = options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_AXE_TIMEOUT_MS;
  return {
    run(sanitisedHtml: string): Promise<IAxeRunResult> {
      return new Promise<IAxeRunResult>((resolve) => {
        const host = options.container || document.body;
        const doc = host.ownerDocument || document;
        const win = doc.defaultView || window;

        let nonce: string;
        let srcdoc: string;
        try {
          nonce = createNonce(32);
          srcdoc = options.buildAuditDocument(sanitisedHtml, options.axeSource, nonce);
        } catch (e) {
          resolve(failed(e instanceof Error ? e.message : String(e)));
          return;
        }

        const frame = doc.createElement('iframe');
        // Scripts only: no same-origin, forms, popups, navigation, modals or downloads.
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.setAttribute('aria-hidden', 'true');
        frame.setAttribute('title', strings.TkAuditFrameTitle);
        frame.setAttribute('referrerpolicy', 'no-referrer');
        frame.tabIndex = -1;
        frame.style.position = 'absolute';
        frame.style.left = '-10000px';
        frame.style.top = '0';
        frame.style.width = '1024px';
        frame.style.height = '768px';
        frame.style.border = '0';

        let settled = false;
        const timer: { id?: ReturnType<typeof setTimeout> } = {};
        const finish = (result: IAxeRunResult): void => {
          if (settled) return;
          settled = true;
          if (timer.id !== undefined) clearTimeout(timer.id);
          win.removeEventListener('message', onMessage);
          if (frame.parentNode) frame.parentNode.removeChild(frame);
          resolve(result);
        };

        function onMessage(event: MessageEvent): void {
          // Only the audit frame itself may answer. A sandboxed frame without same-origin always has
          // the opaque origin "null"; anything else (this page, other frames, extensions) is ignored.
          if (!event.source || event.source !== frame.contentWindow) return;
          if (event.origin !== 'null') return;
          let parsed: IAxeRunResult | undefined;
          try {
            parsed = options.parseMessage(event.data, nonce);
          } catch {
            parsed = undefined;
          }
          if (parsed) finish(parsed);
        }

        win.addEventListener('message', onMessage);
        timer.id = setTimeout(() => finish(failed(strings.TkAuditTimeoutHostCsp)), timeoutMs);
        frame.setAttribute('srcdoc', srcdoc);
        host.appendChild(frame);
      });
    }
  };
}
