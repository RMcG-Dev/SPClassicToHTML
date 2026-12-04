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

runProviderContract(
  'LiveProvider over fake SharePoint REST',
  (tenant, options) =>
    new LiveProvider({
      http: new FakeSharePointRest(tenant, { faults: options && options.faults }),
      homeSiteUrl: 'https://contoso.sharepoint.com/sites/classic',
      searchStartRowLimit: options && options.searchStartRowLimit
    })
);
