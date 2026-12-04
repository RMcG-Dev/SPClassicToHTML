import { isWithinSite, normaliseSiteUrl, tenantHostsFor } from '../../src/engine/shared';
import { makeFindingId } from '../../src/contracts';

describe('shared url helpers', () => {
  it('isWithinSite is path-segment aware', () => {
    expect(isWithinSite('https://t.sharepoint.com/sites/a/SitePages/x.aspx', 'https://t.sharepoint.com/sites/a')).toBe(true);
    expect(isWithinSite('https://t.sharepoint.com/sites/ab', 'https://t.sharepoint.com/sites/a')).toBe(false);
    expect(isWithinSite('https://T.sharepoint.com/Sites/A/', 'https://t.sharepoint.com/sites/a')).toBe(true);
    expect(isWithinSite('https://evil.example/sites/a', 'https://t.sharepoint.com/sites/a')).toBe(false);
  });
  it('normaliseSiteUrl strips query, hash and trailing slash', () => {
    expect(normaliseSiteUrl('https://t.sharepoint.com/sites/A/?x=1#y')).toBe('https://t.sharepoint.com/sites/a');
  });
  it('tenantHostsFor returns root, my and admin hosts', () => {
    expect(tenantHostsFor('https://contoso.sharepoint.com/sites/x')).toEqual([
      'contoso.sharepoint.com',
      'contoso-my.sharepoint.com',
      'contoso-admin.sharepoint.com'
    ]);
  });
  it('makeFindingId is deterministic and case-insensitive', () => {
    expect(makeFindingId('classic-page', 'https://T/a')).toBe(makeFindingId('classic-page', 'https://t/A'));
    expect(makeFindingId('classic-page', 'a')).not.toBe(makeFindingId('classic-page', 'b'));
  });
});
