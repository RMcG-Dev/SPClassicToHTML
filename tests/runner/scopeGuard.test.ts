import { ScopeViolationError, type IScanScope, type ISharePointProvider } from '../../src/contracts';
import { MockProvider } from '../../src/engine/providers/mock/MockProvider';
import { ScopeGuard } from '../../src/engine/runner/ScopeGuard';
import {
  createDefaultScanSettings,
  normaliseScanSettings,
  validateScope
} from '../../src/engine/runner/settings';
import { createContractTenant, T } from '../contract/support/contractTenant';

function spyProvider(): { inner: ISharePointProvider; calls: string[] } {
  const base = new MockProvider(createContractTenant());
  const calls: string[] = [];
  const inner = new Proxy(base, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      if (typeof v !== 'function') return v;
      return (...args: unknown[]) => {
        calls.push(String(prop));
        return (v as (...a: unknown[]) => unknown).apply(target, args);
      };
    }
  }) as ISharePointProvider;
  return { inner, calls };
}

const sitesScope: IScanScope = { mode: 'sites', siteUrls: [T.classic], includeSubwebs: true };

describe('ScopeGuard in sites mode (default)', () => {
  it('refuses a site outside the allow-list and never calls the provider', async () => {
    const { inner, calls } = spyProvider();
    const g = new ScopeGuard(inner, sitesScope);
    await expect(g.getWeb(T.publishing)).rejects.toBeInstanceOf(ScopeViolationError);
    await expect(g.getSite(T.classic2)).rejects.toBeInstanceOf(ScopeViolationError);
    await expect(g.getLists('https://fabrikam.example/sites/classic')).rejects.toBeInstanceOf(
      ScopeViolationError
    );
    await expect(g.getWeb('http://contoso.sharepoint.com/sites/classic')).rejects.toBeInstanceOf(
      ScopeViolationError
    );
    expect(calls).toEqual([]);
  });

  it('allows the configured site and its subwebs', async () => {
    const g = new ScopeGuard(spyProvider().inner, sitesScope);
    expect((await g.getWeb(T.classic)).url).toBe(T.classic);
    expect((await g.getWeb(T.deep)).url).toBe(T.deep);
  });

  it('refuses a file path outside the site even when the web URL is in scope', async () => {
    const g = new ScopeGuard(spyProvider().inner, sitesScope);
    await expect(g.getFileText(T.classic, '/sites/publishing/Pages/article.aspx', 10)).rejects.toBeInstanceOf(
      ScopeViolationError
    );
    await expect(g.getWebParts(T.classic, '//fabrikam.example/x.aspx')).rejects.toBeInstanceOf(
      ScopeViolationError
    );
    expect((await g.getFileText(T.classic, '/sites/classic/SitePages/Home.aspx', 100)).text).toContain(
      'home'
    );
  });

  it('restricts search to configured sites and refuses other restrictions', async () => {
    const g = new ScopeGuard(spyProvider().inner, sitesScope);
    const sites = await g.searchSites({ includeSubwebs: true }, { pageSize: 50 });
    expect(sites.items.map((h) => h.url)).toEqual([T.classic, T.team, T.deep]);
    const files = await g.searchFiles({ extensions: ['aspx'] }, { pageSize: 50 });
    expect(files.items.every((f) => f.url.indexOf(T.classic + '/') === 0)).toBe(true);
    await expect(
      g.searchSites({ includeSubwebs: false, withinSiteUrls: [T.publishing] }, { pageSize: 5 })
    ).rejects.toBeInstanceOf(ScopeViolationError);
  });
});

describe('ScopeGuard in tenant mode (explicit)', () => {
  it('allows tenant hosts and refuses other hosts', async () => {
    const g = new ScopeGuard(spyProvider().inner, {
      mode: 'tenant',
      siteUrls: [T.classic],
      includeSubwebs: false
    });
    expect((await g.getWeb(T.publishing)).url).toBe(T.publishing);
    expect(g.isInScope('https://contoso-my.sharepoint.com/personal/x')).toBe(true);
    await expect(g.getWeb('https://fabrikam.sharepoint.com/sites/x')).rejects.toBeInstanceOf(
      ScopeViolationError
    );
    const all = await g.searchSites({ includeSubwebs: false }, { pageSize: 50 });
    expect(all.items.length).toBe(4);
  });

  it('narrows hosts further with allowedHosts', () => {
    const g = new ScopeGuard(spyProvider().inner, {
      mode: 'tenant',
      siteUrls: [T.classic],
      includeSubwebs: false,
      allowedHosts: ['contoso.sharepoint.com', 'fabrikam.example']
    });
    expect(g.isInScope(T.publishing)).toBe(true);
    expect(g.isInScope('https://contoso-my.sharepoint.com/personal/x')).toBe(false);
    expect(g.isInScope('https://fabrikam.example/x')).toBe(false);
  });
});

describe('scope defaults', () => {
  it('default settings scan a single site with tenant mode off', () => {
    const s = createDefaultScanSettings(T.classic);
    expect(s.scope).toEqual({ mode: 'sites', siteUrls: [T.classic], includeSubwebs: true });
  });

  it('anything other than an explicit tenant mode is treated as sites mode', () => {
    const s = createDefaultScanSettings(T.classic);
    s.scope.mode = 'TENANT' as unknown as 'tenant';
    expect(normaliseScanSettings(s).scope.mode).toBe('sites');
  });

  it('validates scopes in plain language', () => {
    expect(validateScope({ mode: 'tenant', siteUrls: [], includeSubwebs: false })[0]).toMatch(
      /Tenant-wide mode needs/
    );
    expect(validateScope({ mode: 'sites', siteUrls: ['http://x'], includeSubwebs: false })[0]).toMatch(
      /not a valid https URL/
    );
    expect(validateScope(sitesScope)).toEqual([]);
  });
});
