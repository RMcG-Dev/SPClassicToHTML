import { buildScanSettings, parseSiteUrlLines, SETTINGS_DEFAULTS } from '../../src/ui/settings';

const CURRENT = 'https://contoso.sharepoint.com/sites/intranet';

describe('buildScanSettings', () => {
  test('defaults to the single current site when no URLs are configured', () => {
    const r = buildScanSettings({}, CURRENT);
    expect(r.settings.scope.mode).toBe('sites');
    expect(r.settings.scope.siteUrls).toEqual([CURRENT]);
    expect(r.usedCurrentSite).toBe(true);
    expect(r.canStart).toBe(true);
    expect(r.issues).toEqual([]);
  });

  test('tenant-wide is off by default and only on when the toggle is explicitly true', () => {
    expect(buildScanSettings({}, CURRENT).settings.scope.mode).toBe('sites');
    expect(buildScanSettings({ tenantWide: undefined }, CURRENT).settings.scope.mode).toBe('sites');
    expect(buildScanSettings({ tenantWide: false }, CURRENT).settings.scope.mode).toBe('sites');
    const t = buildScanSettings({ tenantWide: true }, CURRENT).settings.scope;
    expect(t.mode).toBe('tenant');
    expect(t.allowedHosts).toEqual(['contoso.sharepoint.com']);
    expect(t.maxSites).toBe(SETTINGS_DEFAULTS.maxSitesTenantMode);
  });

  test('applies documented defaults', () => {
    const s = buildScanSettings({}, CURRENT).settings;
    expect(s.concurrency).toBe(4);
    expect(s.maxRetries).toBe(5);
    expect(s.scope.includeSubwebs).toBe(true);
    expect(s.modules).toEqual({ classic: true, html: true });
    expect(s.rateCardId).toBe('default-aud');
  });

  test('clamps concurrency to 1..16 and retries to 0..10', () => {
    expect(buildScanSettings({ concurrency: 0 }, CURRENT).settings.concurrency).toBe(1);
    expect(buildScanSettings({ concurrency: 99 }, CURRENT).settings.concurrency).toBe(16);
    expect(buildScanSettings({ concurrency: NaN }, CURRENT).settings.concurrency).toBe(4);
    expect(buildScanSettings({ maxRetries: -3 }, CURRENT).settings.maxRetries).toBe(0);
    expect(buildScanSettings({ maxRetries: 50 }, CURRENT).settings.maxRetries).toBe(10);
  });

  test('unknown rate card ids fall back to the default', () => {
    expect(buildScanSettings({ rateCardId: 'nope' }, CURRENT).settings.rateCardId).toBe('default-aud');
  });

  test('cannot start with no modules', () => {
    const r = buildScanSettings({ classicModule: false, htmlModule: false }, CURRENT);
    expect(r.canStart).toBe(false);
    expect(r.issues.map((i) => i.code)).toContain('no-modules');
  });

  test('does not fall back to the current site when every typed URL is invalid', () => {
    const r = buildScanSettings({ siteUrls: 'http://contoso.sharepoint.com/sites/a' }, CURRENT);
    expect(r.settings.scope.siteUrls).toEqual([]);
    expect(r.usedCurrentSite).toBe(false);
    expect(r.canStart).toBe(false);
    expect(r.issues.map((i) => i.code)).toEqual(['not-https', 'no-sites']);
  });
});

describe('parseSiteUrlLines', () => {
  test('trims, normalises, de-duplicates and keeps order', () => {
    const text = [
      '  https://contoso.sharepoint.com/sites/b/  ',
      '',
      'https://contoso.sharepoint.com/sites/a?x=1#y',
      'https://CONTOSO.sharepoint.com/sites/B',
      '\t'
    ].join('\r\n');
    const r = parseSiteUrlLines(text, CURRENT);
    expect(r.urls).toEqual([
      'https://contoso.sharepoint.com/sites/b',
      'https://contoso.sharepoint.com/sites/a'
    ]);
    expect(r.issues).toEqual([{ code: 'duplicate', value: 'https://CONTOSO.sharepoint.com/sites/B' }]);
  });

  test('rejects http URLs', () => {
    const r = parseSiteUrlLines('http://contoso.sharepoint.com/sites/a', CURRENT);
    expect(r.urls).toEqual([]);
    expect(r.issues[0].code).toBe('not-https');
  });

  test('rejects other hosts, including look-alike and -my hosts', () => {
    const r = parseSiteUrlLines(
      [
        'https://fabrikam.sharepoint.com/sites/a',
        'https://contoso.sharepoint.com.fabrikam.example/sites/a',
        'https://contoso-my.sharepoint.com/personal/x',
        'https://contoso.sharepoint.com:8443/sites/a'
      ].join('\n'),
      CURRENT
    );
    expect(r.urls).toEqual([]);
    expect(r.issues.map((i) => i.code)).toEqual(['other-host', 'other-host', 'other-host', 'other-host']);
  });

  test('rejects invalid URLs and script URLs', () => {
    const r = parseSiteUrlLines('not a url\njavascript:alert(1)\n/sites/relative', CURRENT);
    expect(r.urls).toEqual([]);
    expect(r.issues.map((i) => i.code)).toEqual(['invalid-url', 'invalid-url', 'invalid-url']);
  });

  test('rejects everything when the current site URL cannot be parsed', () => {
    const r = parseSiteUrlLines('https://contoso.sharepoint.com/sites/a', '');
    expect(r.issues[0].code).toBe('other-host');
  });
});
