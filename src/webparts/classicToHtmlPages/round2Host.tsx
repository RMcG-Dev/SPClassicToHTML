/**
 * Round 2 host (Phase 2 wiring). Builds the Convert and HTML Toolkit services for the Dashboard.
 *
 * - The toolkit (not write code) is lazy loaded with a normal dynamic import.
 * - Everything that can write (write engine, Convert UI, toolkit upload) is loaded ONLY through
 *   src/ui/lazyWrite.ts, which refuses without a Convert mode grant (F4, D-048).
 * - 'demo' uses the fictitious contoso demo tenant and an in-memory write provider: nothing leaves
 *   the browser. 'live' uses SPHttpClient as the signed-in user, read path and write path separate.
 */
import * as React from 'react';
import type { WebPartContext } from '@microsoft/sp-webpart-base';
import type {
  IAssessmentResult,
  IConvertModeGrant,
  IHtmlCheckReport,
  ISharePointProvider,
  IThemeInput,
  IWritableSharePointProvider,
  IWriteSafetyConfig
} from '../../contracts';
import { DEMO_SITE_URLS, LiveProvider, MockProvider, createDemoTenant } from '../../engine';
import { createDomHtmlParser, tenantHostsFor } from '../../engine/shared';
import { systemClock } from '../../engine/runner';
import type { IRound2Host, IToolkitUploadSlotContext } from '../../ui/round2';
import type { IConvertModeState } from '../../ui/settings-convert';
import { loadConvertUi, loadToolkitPublishUi, loadWriteEngine } from '../../ui/lazyWrite';
import type { DataSource } from '../../ui/settings';
import { createSpHttpAdapter } from './spHttpAdapter';
import { stableHash } from '../../contracts';

export interface IRound2HostOptions {
  dataSource: DataSource;
  context: WebPartContext;
  /** Theme of the hosting page, read from ThemeProvider and Brand Center font variables (F-11). */
  getThemeInput: () => IThemeInput;
  /** Receives Site Pages check reports for the HTML page report extras. */
  onCheckReport?: (report: IHtmlCheckReport) => void;
}

function writeHosts(hosts: string[]): string[] {
  // Writes never go to the -admin or the OneDrive (-my) host (review L6).
  return hosts.filter((h) => h.indexOf('-admin.') < 0 && h.indexOf('-my.') < 0);
}

export function createRound2Host(options: IRound2HostOptions): IRound2Host {
  const live = options.dataSource === 'live';
  const ctx = options.context;
  const currentSiteUrl = live ? ctx.pageContext.web.absoluteUrl : DEMO_SITE_URLS[0];
  const siteCollectionUrl = live ? ctx.pageContext.site.absoluteUrl : DEMO_SITE_URLS[0];
  const tenantHosts = writeHosts(tenantHostsFor(currentSiteUrl));
  const parser = createDomHtmlParser();
  const readProvider: ISharePointProvider = live
    ? new LiveProvider({ http: createSpHttpAdapter(ctx.spHttpClient), homeSiteUrl: currentSiteUrl })
    : new MockProvider(createDemoTenant());

  // One write provider per grant and allow-list, shared by Convert and the toolkit upload.
  const writers = new Map<string, Promise<IWritableSharePointProvider>>();
  const writerFor = (state: IConvertModeState, getAssessment?: () => IAssessmentResult | undefined): Promise<IWritableSharePointProvider> => {
    const grant = state.grant as IConvertModeGrant;
    const config: IWriteSafetyConfig = { grant, allowList: state.settings.targetAllowList.slice(), tenantHosts };
    const key = stableHash(JSON.stringify([grant, config.allowList]));
    let p = writers.get(key);
    if (!p) {
      p = (async () => {
        const engine = await loadWriteEngine(grant);
        if (live) {
          const ui = await loadConvertUi(grant);
          return new engine.LiveWriteProvider({ http: ui.createSpHttpWriteAdapter(ctx.spHttpClient), config });
        }
        // Demo: the originals exist in memory so the never-overwrite and rollback rules are exercised.
        const r = getAssessment ? getAssessment() : undefined;
        const existingFiles: Record<string, string> = {};
        (r ? r.classicPages : []).forEach((page) => {
          if (page.location.serverRelativeUrl) existingFiles[page.location.serverRelativeUrl] = '';
        });
        return new engine.MockWriteProvider({ ...config, existingFiles });
      })();
      // Review L8: a failed load is not cached, so the next attempt can try again.
      p.catch(() => writers.delete(key));
      writers.set(key, p);
    }
    return p;
  };

  const converts = new Map<string, Promise<{ render: () => React.ReactElement }>>();

  return {
    tenantHosts,
    siteCollectionUrl,
    currentSiteUrl,

    async loadToolkit(getAssessment) {
      const tk = await import(/* webpackChunkName: 'c2h-toolkit' */ '../../ui/toolkit');
      const service = new tk.ToolkitService({
        readProvider,
        parser,
        tenantHosts,
        themeInput: options.getThemeInput(),
        siteCollectionUrl,
        getAssessment,
        onCheckReport: options.onCheckReport
      });
      return {
        render: (uploadSlot?: (c: IToolkitUploadSlotContext) => React.ReactNode) => (
          <tk.ToolkitTab
            service={service}
            currentSiteUrl={currentSiteUrl}
            sanitise={(html: string) => service.sanitise(html)}
            uploadSlot={uploadSlot}
          />
        )
      };
    },

    loadConvert(state, getAssessment) {
      const grant = state.grant;
      const key = stableHash(JSON.stringify([grant, state.settings]));
      let p = converts.get(key);
      if (!p) {
        p = (async () => {
          const ui = await loadConvertUi(grant);
          const writeProvider = await writerFor(state, getAssessment);
          const service = ui.createConvertService({
            grant: grant as IConvertModeGrant,
            settings: state.settings,
            tenantHosts,
            getAssessment,
            readProvider,
            writeProvider,
            parser,
            clock: systemClock
          });
          return {
            render: () => (
              <>
                <ui.ConvertTab service={service} grant={grant} />
                <ui.ScriptRoutesPanel service={service} defaultWebUrl={currentSiteUrl} />
              </>
            )
          };
        })();
        p.catch(() => converts.delete(key));
        converts.set(key, p);
      }
      return p;
    },

    async loadToolkitPublish(state) {
      const ui = await loadToolkitPublishUi(state.grant);
      const writeProvider = await writerFor(state);
      const service = new ui.ToolkitPublishService(writeProvider);
      return {
        renderUpload: (c: IToolkitUploadSlotContext) => (
          <ui.UploadToSitePages service={service} file={c.file} defaultWebUrl={c.webUrl} hash={stableHash} />
        )
      };
    }
  };
}
