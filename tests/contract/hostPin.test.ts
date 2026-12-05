import { LiveProvider } from '../../src/engine/providers';
import type { IReadOnlyHttp } from '../../src/engine/providers';
import { assertAllowedGet } from '../../src/engine/providers/live/requestPolicy';

describe('LiveProvider host pin (review M2)', () => {
  it('refuses a GET to a host outside the tenant before sending', async () => {
    const sent: string[] = [];
    const http: IReadOnlyHttp = {
      get: (url) => {
        sent.push(url);
        return Promise.resolve({
          status: 200,
          getHeader: () => undefined,
          text: () => Promise.resolve('{}')
        });
      },
      postSearch: (url) => {
        sent.push(url);
        return Promise.resolve({
          status: 200,
          getHeader: () => undefined,
          text: () => Promise.resolve('{}')
        });
      }
    };
    const p = new LiveProvider({ http, homeSiteUrl: 'https://contoso.sharepoint.com/sites/a' });
    await expect(p.getWeb('https://evil.example/sites/a')).rejects.toThrow(/host/);
    await expect(p.getWeb('https://fabrikam.sharepoint.com/sites/a')).rejects.toThrow(/host/);
    expect(sent).toEqual([]);
  });

  it('the policy accepts tenant hosts and refuses others', () => {
    const hosts = ['contoso.sharepoint.com', 'contoso-my.sharepoint.com'];
    expect(() => assertAllowedGet('https://contoso.sharepoint.com/sites/a/_api/web', hosts)).not.toThrow();
    expect(() => assertAllowedGet('https://contoso.sharepoint.com.evil.example/_api/web', hosts)).toThrow();
  });
});
