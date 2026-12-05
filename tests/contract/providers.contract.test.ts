import type { ISharePointProvider } from '../../src/contracts';
import { LiveProvider } from '../../src/engine/providers/live/LiveProvider';
import { MockProvider } from '../../src/engine/providers/mock/MockProvider';
import { FakeSharePointRest } from './support/fakeSharePointRest';
import { runProviderContract } from './support/providerContract';

runProviderContract(
  'MockProvider',
  (tenant, options) =>
    new MockProvider(tenant, {
      faults: options && options.faults,
      searchStartRowLimit: options && options.searchStartRowLimit
    })
);

const fakes: WeakMap<ISharePointProvider, FakeSharePointRest> = new WeakMap();

runProviderContract(
  'LiveProvider over fake SharePoint REST',
  (tenant, options) => {
    const http = new FakeSharePointRest(tenant, { faults: options && options.faults });
    const provider = new LiveProvider({
      http,
      homeSiteUrl: 'https://contoso.sharepoint.com/sites/classic',
      searchStartRowLimit: options && options.searchStartRowLimit
    });
    fakes.set(provider, http);
    return provider;
  },
  (provider) => {
    const http = fakes.get(provider);
    return http ? http.requests.map((r) => r.url) : undefined;
  }
);
