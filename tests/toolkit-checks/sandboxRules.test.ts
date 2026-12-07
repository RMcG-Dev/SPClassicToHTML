import { manifestFindings, mapAnalysis, runSandboxRules, LIVEDATA_MAX_ITEMS } from '../../src/engine/toolkit/checks';
import { doc, fixture, page, PAGE_URL, TENANT_HOSTS } from './support';

const run = (html: string): ReturnType<typeof runSandboxRules> => runSandboxRules(doc(html), html, PAGE_URL, { tenantHosts: TENANT_HOSTS });

describe('sandbox rules', () => {
  const html = fixture('sandbox-blockers.html');
  const r = run(html);
  const ids = r.findings.map((f) => f.ruleId);

  it('maps Round 1 dependencies and patterns to sandbox findings, keeping their rule ids', () => {
    expect(ids).toEqual(
      expect.arrayContaining([
        'HTML-DEP-PUBLIC-CDN-SUPPORTED-LIBRARY',
        'HTML-DEP-EXTERNAL-STYLESHEET',
        'HTML-CODE-NETWORK-CALL',
        'HTML-CODE-STORAGE',
        'HTML-DEP-SCRIPT-SRC-TENANT',
        'HTML-PLATFORM-LIB-MANIFEST',
        'HTML-LIVEDATA-MANIFEST'
      ])
    );
    r.findings.forEach((f) => {
      expect(f.category).toBe('sandbox');
      expect(f.source).toBe('sandbox-rules');
      expect(f.remediation.length).toBeGreaterThan(10);
    });
    const storage = r.findings.filter((f) => f.ruleId === 'HTML-CODE-STORAGE')[0];
    expect(storage.severity).toBe('high');
  });

  it('does not repeat a risk reason already covered by a dependency or pattern, and skips HTML-RISK-LOW', () => {
    const counts: Record<string, number> = {};
    ids.forEach((i) => (counts[i] = (counts[i] || 0) + 1));
    expect(counts['HTML-CODE-STORAGE']).toBe(1);
    expect(run(page('<p>Hello</p>')).findings).toEqual([]);
  });

  // Round 3: both manifests are documented in the tenant's /_html guidance.
  it('lists curated library manifest entries as info', () => {
    const f = r.findings.filter((x) => x.ruleId === 'HTML-PLATFORM-LIB-MANIFEST')[0];
    expect(f.severity).toBe('info');
    expect(f.message).toMatch(/chart\.js, mermaid/);
    expect(f.message).toMatch(/tenant \/_html guidance/);
    expect(f.message).not.toMatch(/UNVERIFIED|Problems/);
  });

  it('lists valid LiveData manifest kinds as info', () => {
    const f = r.findings.filter((x) => x.ruleId === 'HTML-LIVEDATA-MANIFEST')[0];
    expect(f.severity).toBe('info');
    expect(f.message).toMatch(/2 items \(file x1, list x1\)/);
    expect(f.message).toMatch(/tenant \/_html guidance/);
    expect(f.message).not.toMatch(/Problems/);
  });

  it('flags malformed manifests and an over-limit LiveData manifest as medium', () => {
    const bad = manifestFindings(
      doc(page('<script type="application/json" class="ka-livedata-manifest">[{"kind":</script><script type="application/json" class="x ka-lib-manifest">{"a":1}</script>'))
    );
    expect(bad.map((f) => [f.ruleId, f.severity])).toEqual([
      ['HTML-PLATFORM-LIB-MANIFEST', 'medium'],
      ['HTML-LIVEDATA-MANIFEST', 'medium']
    ]);
    const items = JSON.stringify(Array.from({ length: LIVEDATA_MAX_ITEMS + 1 }, () => ({ kind: 'list' })));
    const over = manifestFindings(doc(page('<script type="application/json" class="ka-livedata-manifest">' + items + '</script>')));
    expect(over[0].severity).toBe('medium');
    expect(over[0].message).toMatch(/More than 32 items/);
  });

  it('ignores scripts that are not JSON manifests and treats manifest text as data only', () => {
    expect(manifestFindings(doc(page('<script class="ka-lib-manifest">["x"]</script>')))).toEqual([]);
    const hostile = manifestFindings(doc(page('<script type="application/json" class="ka-lib-manifest">["<img src=x onerror=alert(1)>", {"name": "' + 'a'.repeat(100) + '"}]</script>')));
    expect(hostile[0].message).toContain('<img src=x onerror=alert(1)>'); // escaped later by writers
    expect(hostile[0].message).toContain('a'.repeat(37) + '...');
  });

  it('caps dependency findings and records the overflow', () => {
    const links = Array.from({ length: 70 }, (_, i) => '<a href="https://site' + i + '.fabrikam.example/">l</a>').join('');
    const res = run(page(links));
    expect(res.findings.length).toBe(60);
    expect(res.limitations[0].text).toMatch(/10 more external reference/);
  });

  it('mapAnalysis maps an oversize risk reason when no pattern covers it', () => {
    const m = mapAnalysis({ dependencies: [], patterns: [], risk: 'high', riskReasons: [{ ruleId: 'HTML-PAGE-OVERSIZE', text: 'Too big' }] });
    expect(m.findings).toEqual([
      expect.objectContaining({ ruleId: 'HTML-PAGE-OVERSIZE', severity: 'high', category: 'sandbox', message: 'Too big' })
    ]);
  });
});
