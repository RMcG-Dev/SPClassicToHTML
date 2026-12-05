import {
  ALLOW_LIST_MAX,
  clampWaveSize,
  createGrant,
  defaultConvertSettings,
  defaultConvertModeState,
  expectedConfirmationUrl,
  grantMatches,
  grantStillValid,
  turnOff,
  validateAllowList
} from '../../src/ui/settings-convert/settingsConvertModel';

const HOSTS = ['contoso.sharepoint.com', 'contoso-my.sharepoint.com'];
const A = 'https://contoso.sharepoint.com/sites/a';
const now = (): string => '2026-12-05T10:00:00.000Z';

describe('defaultConvertSettings', () => {
  it('is off, drafts, wave size 10, no in-site manifest (D-035, D-036, D-044)', () => {
    expect(defaultConvertSettings()).toEqual({
      enabled: false,
      targetAllowList: [],
      waveSize: 10,
      publishPages: false,
      targetNameSuffix: '-modern',
      storeManifestInSite: false
    });
    expect(defaultConvertModeState().grant).toBeUndefined();
  });
});

describe('clampWaveSize', () => {
  it.each([
    [10, 10],
    [1, 1],
    [50, 50],
    [0, 1],
    [-5, 1],
    [51, 50],
    [1000, 50],
    [7.4, 7],
    [7.6, 8],
    ['12', 12],
    ['', 10],
    ['abc', 10],
    [NaN, 10],
    [Infinity, 10],
    [undefined, 10],
    [null, 10]
  ])('%p -> %p', (input, expected) => {
    expect(clampWaveSize(input)).toBe(expected);
  });
});

describe('grantMatches', () => {
  it('matches case-insensitively and ignores trailing slashes and surrounding spaces', () => {
    expect(grantMatches(A, A)).toBe(true);
    expect(grantMatches(A, 'HTTPS://CONTOSO.sharepoint.com/Sites/A/')).toBe(true);
    expect(grantMatches(A + '/', '  ' + A + '  ')).toBe(true);
  });
  it('does not match different, partial, empty or non-https input', () => {
    expect(grantMatches(A, A + 'b')).toBe(false);
    expect(grantMatches(A, 'https://contoso.sharepoint.com/sites')).toBe(false);
    expect(grantMatches(A, '')).toBe(false);
    expect(grantMatches(A, '   ')).toBe(false);
    expect(grantMatches(undefined, A)).toBe(false);
    expect(grantMatches('http://contoso.sharepoint.com/sites/a', 'http://contoso.sharepoint.com/sites/a')).toBe(false);
    expect(grantMatches('not a url', 'not a url')).toBe(false);
    expect(grantMatches('https://user:pw@contoso.sharepoint.com/sites/a', 'https://user:pw@contoso.sharepoint.com/sites/a')).toBe(false);
  });
});

describe('createGrant', () => {
  it('returns a grant only when the typed URL matches', () => {
    expect(createGrant(A, 'https://contoso.sharepoint.com/sites/b', now)).toBeUndefined();
    expect(createGrant(undefined, A, now)).toBeUndefined();
    expect(createGrant(A + '/', A.toUpperCase() + ' ', now)).toEqual({
      enabled: true,
      siteCollectionUrl: A,
      typedConfirmation: A.toUpperCase(),
      grantedAt: '2026-12-05T10:00:00.000Z'
    });
  });
});

describe('validateAllowList', () => {
  it('accepts https tenant URLs, strips trailing slashes, ignores blank lines', () => {
    const r = validateAllowList(A + '/\r\n\n  https://contoso-my.sharepoint.com/personal/x  \n', HOSTS);
    expect(r.errors).toEqual([]);
    expect(r.urls).toEqual([A, 'https://contoso-my.sharepoint.com/personal/x']);
  });

  it('reports each invalid line with its line number and code', () => {
    const text = [
      'http://contoso.sharepoint.com/sites/a',
      'https://fabrikam.sharepoint.com/sites/a',
      'not a url',
      A,
      A.toUpperCase() + '/',
      A + '?x=1',
      ['javascript', 'alert(1)'].join(':'),
      'https://contoso.sharepoint.com:8443/sites/a',
      '<img src=x onerror=alert(1)>'
    ].join('\n');
    const r = validateAllowList(text, HOSTS);
    expect(r.urls).toEqual([A]);
    expect(r.errors.map((e) => [e.line, e.code])).toEqual([
      [1, 'not-https'],
      [2, 'off-tenant'],
      [3, 'invalid-url'],
      [5, 'duplicate'],
      [6, 'has-query'],
      [7, 'not-https'],
      [8, 'off-tenant'],
      [9, 'invalid-url']
    ]);
  });

  it('rejects everything when no tenant host is known', () => {
    expect(validateAllowList(A, []).errors[0].code).toBe('off-tenant');
  });

  it('caps the list at 20 entries', () => {
    const lines = Array.from({ length: ALLOW_LIST_MAX + 2 }, (_v, i) => 'https://contoso.sharepoint.com/sites/s' + i);
    const r = validateAllowList(lines.join('\n'), HOSTS);
    expect(r.urls.length).toBe(20);
    expect(r.errors.map((e) => e.code)).toEqual(['too-many', 'too-many']);
    expect(r.errors[0].line).toBe(21);
  });

  it('rejects credentials in the URL', () => {
    expect(validateAllowList('https://u:p@contoso.sharepoint.com/sites/a', HOSTS).errors[0].code).toBe('invalid-url');
  });
});

describe('expected URL and grant validity', () => {
  it('prefers the given site collection, else the first allow-list entry', () => {
    expect(expectedConfirmationUrl(A + '/', [])).toBe(A);
    expect(expectedConfirmationUrl(undefined, ['https://contoso.sharepoint.com/sites/b'])).toBe('https://contoso.sharepoint.com/sites/b');
    expect(expectedConfirmationUrl('', [])).toBeUndefined();
  });
  it('a grant is valid only for the URL it was typed for', () => {
    const g = createGrant(A, A, now);
    expect(grantStillValid(g, A + '/')).toBe(true);
    expect(grantStillValid(g, 'https://contoso.sharepoint.com/sites/b')).toBe(false);
    expect(grantStillValid(undefined, A)).toBe(false);
  });
  it('turnOff clears the grant and the enabled flag only', () => {
    const s = { settings: { ...defaultConvertSettings(), enabled: true, waveSize: 7, targetAllowList: [A] }, grant: createGrant(A, A, now) };
    const off = turnOff(s);
    expect(off.grant).toBeUndefined();
    expect(off.settings).toEqual({ ...s.settings, enabled: false });
  });
});

describe('validateAllowList with a confirmed site collection (D-052)', () => {
  it('accepts the site collection and its subsites, refuses other site collections and prefix look-alikes', () => {
    const SC = 'https://contoso.sharepoint.com/sites/a';
    const r = validateAllowList(
      [SC, SC + '/team', 'https://contoso.sharepoint.com/sites/ab', 'https://contoso.sharepoint.com/sites/b'].join('\n'),
      HOSTS,
      SC
    );
    expect(r.urls).toEqual([SC, SC + '/team']);
    expect(r.errors.map((e) => e.code)).toEqual(['outside-site-collection', 'outside-site-collection']);
  });
});
