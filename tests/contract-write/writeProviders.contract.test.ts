/**
 * Runs the shared write provider contract against MockWriteProvider and against LiveWriteProvider
 * over the in-memory FakeWriteRest server (no network).
 */
import { LiveWriteProvider } from '../../src/engine/write/provider/LiveWriteProvider';
import { MockWriteProvider } from '../../src/engine/write/provider/MockWriteProvider';
import { FakeWriteRest } from './support/fakeWriteRest';
import { NO_PAGES_WEB, ORIGINALS, TARGET, runWriteProviderContract, safetyConfig, type IHarnessOptions, type IWriteHarness } from './support/writeProviderContract';

function clock(): () => string {
  let t = Date.parse('2026-12-05T12:00:00Z');
  return () => new Date((t += 1000)).toISOString();
}

function mockHarness(o: IHarnessOptions): IWriteHarness {
  const renames: Record<string, string> = {};
  Object.keys(o.serverRenames || {}).forEach((base) => (renames[base + '.aspx'] = (o.serverRenames || {})[base]));
  const provider = new MockWriteProvider({
    ...(o.config || safetyConfig()),
    existingFiles: ORIGINALS,
    htmlFiles: o.htmlFiles ? { [TARGET]: o.htmlFiles } : undefined,
    htmlPagesFeature: { [TARGET]: o.htmlFeatureActive ? 'active' : 'inactive' },
    websWithoutSitePages: [NO_PAGES_WEB],
    serverRenames: renames,
    now: clock()
  });
  return { provider, editFile: (p) => provider.simulateEdit(p), mutatedPaths: () => provider.mutatedPaths() };
}

function liveHarness(o: IHarnessOptions): IWriteHarness {
  // The live provider cannot read 'Allow HTML files' (F-12): it always reports 'unknown'.
  const http = new FakeWriteRest({
    existingFiles: ORIGINALS,
    websWithoutSitePages: [NO_PAGES_WEB],
    htmlFeatureWebs: o.htmlFeatureActive ? [TARGET] : [],
    serverRenames: o.serverRenames
  });
  const provider = new LiveWriteProvider({ http, config: o.config || safetyConfig(), now: clock() });
  return {
    provider,
    editFile: (p) => http.editFile(p),
    mutatedPaths: () => http.mutatedPaths()
  };
}

runWriteProviderContract('MockWriteProvider', mockHarness, (config) => new MockWriteProvider({ ...config, existingFiles: ORIGINALS }), {
  canReportHtmlFilesDisabled: true
});
runWriteProviderContract('LiveWriteProvider', liveHarness, (config) => new LiveWriteProvider({ http: new FakeWriteRest(), config }), {
  // F-12: the live provider reports 'unknown'; its disabled branch is tested in liveWriteProvider.test.ts.
  canReportHtmlFilesDisabled: false
});
