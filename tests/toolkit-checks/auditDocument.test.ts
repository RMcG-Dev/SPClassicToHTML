/* eslint-disable no-script-url -- hostile javascript: URLs are deliberate test inputs */
import * as ts from 'typescript';
import * as vm from 'vm';
import {
  AUDIT_CSP,
  AUDIT_NONCE_PLACEHOLDER,
  AXE_LIMITS,
  AXE_MESSAGE_TYPE,
  AXE_RUNNER_SCRIPT,
  buildAuditDocument,
  escapeInlineScript,
  normaliseAxeRunResult,
  parseAxeMessage,
  sanitiseForAudit
} from '../../src/engine/toolkit/checks';
import { page, parser } from './support';

const NONCE = 'AbCdEf0123456789XyZ';
const sanitised = sanitiseForAudit(page('<h1>Hi</h1><img src="x.png" alt="x">'), parser).html;

describe('buildAuditDocument', () => {
  it('replaces the placeholder with the nonce in the CSP and appends two nonce scripts before </body>', () => {
    const out = buildAuditDocument(sanitised, 'window.axe={};', NONCE);
    expect(out).not.toContain(AUDIT_NONCE_PLACEHOLDER);
    expect(out).toContain("script-src 'nonce-" + NONCE + "'");
    const d = parser.parse(out);
    const scripts = Array.from(d.querySelectorAll('script'));
    expect(scripts.length).toBe(2);
    scripts.forEach((s) => expect(s.getAttribute('nonce')).toBe(NONCE));
    expect(scripts[0].textContent).toBe('window.axe={};');
    expect(scripts[1].textContent).toContain(AXE_MESSAGE_TYPE);
    expect(scripts[1].parentElement && scripts[1].parentElement.localName).toBe('body');
    expect((d.head.firstElementChild as Element).getAttribute('content')).toBe(AUDIT_CSP.replace(AUDIT_NONCE_PLACEHOLDER, NONCE));
    expect(out.trim().endsWith('</body></html>')).toBe(true);
  });

  it.each(['', 'short', 'has space in it 1234', 'abc-def-ghi-jkl-mno', '"onload=x', 'a'.repeat(65), 'ÄbcdefghijklmnopQ'])(
    'rejects the invalid nonce %p',
    (nonce) => {
      expect(() => buildAuditDocument(sanitised, '', nonce)).toThrow(/nonce/);
    }
  );

  it('accepts 16 and 64 character nonces', () => {
    expect(() => buildAuditDocument(sanitised, '', 'a'.repeat(16))).not.toThrow();
    expect(() => buildAuditDocument(sanitised, '', 'A1'.repeat(32))).not.toThrow();
  });

  it('refuses a document that was not sanitised (no placeholder, or more than one)', () => {
    expect(() => buildAuditDocument(page('<p>x</p>'), '', NONCE)).toThrow(/sanitised/);
    expect(() => buildAuditDocument(sanitised + '<p>' + AUDIT_NONCE_PLACEHOLDER + '</p>', '', NONCE)).toThrow(/sanitised/);
    const moved = sanitised.replace(AUDIT_NONCE_PLACEHOLDER, 'x') + '<p>' + AUDIT_NONCE_PLACEHOLDER + '</p>';
    expect(() => buildAuditDocument(moved, '', NONCE)).toThrow(/sanitised/);
  });

  it('escapes </script and <!-- inside the injected axe source', () => {
    const hostile = 'var a="</script><script>alert(1)</script>";var b="</SCRIPT >";var c="<!--<script>";';
    const out = buildAuditDocument(sanitised, hostile, NONCE);
    const d = parser.parse(out);
    const scripts = Array.from(d.querySelectorAll('script'));
    expect(scripts.length).toBe(2);
    expect(scripts[0].textContent).toBe(escapeInlineScript(hostile));
    expect(scripts[0].textContent).not.toMatch(/<\/script/i);
    expect(scripts[0].textContent).not.toContain('<!--');
    // The escaped text is still the same JavaScript.
    const sandbox: Record<string, unknown> = {};
    vm.runInNewContext(escapeInlineScript(hostile), sandbox);
    expect(sandbox.a).toBe('</script><script>alert(1)</script>');
    expect(sandbox.c).toBe('<!--<script>');
  });
});

describe('AXE_RUNNER_SCRIPT', () => {
  it('is valid ES5-compatible script with no syntax errors', () => {
    const sf = ts.createSourceFile('runner.js', AXE_RUNNER_SCRIPT, ts.ScriptTarget.ES5, true, ts.ScriptKind.JS);
    expect((sf as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics).toEqual([]);
    expect(AXE_RUNNER_SCRIPT).not.toMatch(/=>|`|\blet\b|\bconst\b/);
  });

  async function runWith(axe: unknown): Promise<unknown[]> {
    const posted: unknown[] = [];
    const ctx = { axe, document: {}, parent: { postMessage: (m: unknown, origin: string) => posted.push({ m, origin }) } };
    vm.runInNewContext(AXE_RUNNER_SCRIPT, ctx);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    return posted;
  }

  it('posts a capped result that parseAxeMessage accepts', async () => {
    const many = Array.from({ length: 250 }, (_, i) => ({
      id: 'rule-' + i,
      impact: 'serious',
      help: 'h'.repeat(1000),
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/rule',
      tags: ['wcag2aa', 'wcag143'],
      nodes: Array.from({ length: 30 }, () => ({ target: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], html: '<p>' + 'x'.repeat(1000) + '</p>', extra: 1 })),
      description: 'dropped'
    }));
    const posted = await runWith({ version: '4.14.1', run: () => Promise.resolve({ violations: many, incomplete: [1, 2, 3], passes: [] }) });
    expect(posted.length).toBe(1);
    const { m, origin } = posted[0] as { m: Record<string, unknown>; origin: string };
    expect(origin).toBe('*');
    const parsed = parseAxeMessage(JSON.parse(JSON.stringify(m)));
    expect(parsed).toBeDefined();
    expect(parsed!.ran).toBe(true);
    expect(parsed!.version).toBe('4.14.1');
    expect(parsed!.incomplete).toBe(3);
    expect(parsed!.violations.length).toBe(AXE_LIMITS.violations);
    expect(parsed!.violations[0].help.length).toBe(AXE_LIMITS.helpChars);
    expect(parsed!.violations[0].nodes.length).toBe(AXE_LIMITS.nodesPerViolation);
    expect(parsed!.violations[0].nodes[0].target.length).toBe(AXE_LIMITS.targetsPerNode);
    expect(parsed!.violations[0].nodes[0].html!.length).toBe(AXE_LIMITS.nodeHtmlChars);
  });

  it('posts an error when axe rejects or is missing', async () => {
    const rejected = await runWith({ version: '4.14.1', run: () => Promise.reject(new Error('boom ' + 'x'.repeat(500))) });
    const r1 = parseAxeMessage((rejected[0] as { m: unknown }).m);
    expect(r1!.ran).toBe(false);
    expect(r1!.error!.indexOf('boom')).toBe(0);
    expect(r1!.error!.length).toBeLessThanOrEqual(AXE_LIMITS.errorChars);
    const missing = await runWith(undefined);
    expect(parseAxeMessage((missing[0] as { m: unknown }).m)!.ran).toBe(false);
  });
});

describe('parseAxeMessage', () => {
  const good = (): Record<string, unknown> => ({
    type: AXE_MESSAGE_TYPE,
    version: '4.14.1',
    violations: [
      {
        id: 'image-alt',
        impact: 'critical',
        help: 'Images must have alternative text',
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/image-alt',
        tags: ['wcag2a', 'wcag111'],
        nodes: [{ target: ['img'], html: '<img src="x">' }]
      }
    ],
    incomplete: 2
  });

  it('accepts a well-formed message and drops unknown fields', () => {
    const m = good();
    m.extra = 'x';
    ((m.violations as Record<string, unknown>[])[0] as Record<string, unknown>).description = 'dropped';
    const r = parseAxeMessage(m)!;
    expect(r).toEqual({
      ran: true,
      version: '4.14.1',
      incomplete: 2,
      violations: [
        {
          id: 'image-alt',
          impact: 'critical',
          help: 'Images must have alternative text',
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/image-alt',
          tags: ['wcag2a', 'wcag111'],
          nodes: [{ target: ['img'], html: '<img src="x">' }]
        }
      ]
    });
  });

  it.each<[string, (m: Record<string, unknown>) => unknown]>([
    ['not an object', () => 'c2h-axe-result'],
    ['null', () => null],
    ['array', () => [good()]],
    ['wrong type', (m) => ({ ...m, type: 'other' })],
    ['violations not an array', (m) => ({ ...m, violations: {} })],
    ['too many violations', (m) => ({ ...m, violations: Array.from({ length: 201 }, () => (m.violations as unknown[])[0]) })],
    ['violation id with markup', (m) => ({ ...m, violations: [{ ...(m.violations as Record<string, unknown>[])[0], id: '<img onerror=x>' }] })],
    ['violation without help', (m) => ({ ...m, violations: [{ ...(m.violations as Record<string, unknown>[])[0], help: 5 }] })],
    ['too many nodes', (m) => ({ ...m, violations: [{ ...(m.violations as Record<string, unknown>[])[0], nodes: Array.from({ length: 21 }, () => ({ target: [] })) }] })],
    ['too many targets', (m) => ({ ...m, violations: [{ ...(m.violations as Record<string, unknown>[])[0], nodes: [{ target: ['a', 'b', 'c', 'd', 'e', 'f'] }] }] })],
    ['node not an object', (m) => ({ ...m, violations: [{ ...(m.violations as Record<string, unknown>[])[0], nodes: ['x'] }] })],
    ['incomplete negative', (m) => ({ ...m, incomplete: -1 })],
    ['incomplete not integer', (m) => ({ ...m, incomplete: 1.5 })],
    ['incomplete huge', (m) => ({ ...m, incomplete: 1e9 })],
    ['incomplete missing', (m) => ({ ...m, incomplete: undefined })],
    ['error not a string', (m) => ({ type: m.type, error: { message: 'x' } })]
  ])('rejects %s', (_n, make) => {
    expect(parseAxeMessage(make(good()))).toBeUndefined();
  });

  it('caps strings and drops invalid impact, version and help URLs', () => {
    const m = good();
    const v = (m.violations as Record<string, unknown>[])[0];
    v.impact = 'catastrophic';
    v.helpUrl = 'javascript:alert(1)';
    v.help = 'x'.repeat(5000);
    v.tags = ['wcag111', '<script>', 'ok-tag'];
    m.version = '<b>4</b>';
    const r = parseAxeMessage(m)!;
    expect(r.violations[0].impact).toBeUndefined();
    expect(r.violations[0].helpUrl).toBeUndefined();
    expect(r.violations[0].help.length).toBe(AXE_LIMITS.helpChars);
    expect(r.violations[0].tags).toEqual(['wcag111', 'ok-tag']);
    expect(r.version).toBeUndefined();
  });

  it('turns an error message into a failed result with a capped error', () => {
    const r = parseAxeMessage({ type: AXE_MESSAGE_TYPE, error: 'e'.repeat(1000), violations: 'ignored' })!;
    expect(r.ran).toBe(false);
    expect(r.error!.length).toBe(AXE_LIMITS.errorChars);
    expect(r.violations).toEqual([]);
  });

  it('normaliseAxeRunResult validates runner results the same way', () => {
    expect(normaliseAxeRunResult({ ran: true, violations: 'x', incomplete: 0 })).toBeUndefined();
    expect(normaliseAxeRunResult({ ran: false, violations: [], incomplete: 0 })!.error).toMatch(/did not run/);
    expect(normaliseAxeRunResult({ ran: true, version: '4.14.1', violations: [], incomplete: 0 })).toEqual({
      ran: true,
      version: '4.14.1',
      violations: [],
      incomplete: 0
    });
  });
});
