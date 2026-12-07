import * as React from 'react';
import { byAction, click, isDisabled, render, textOf, type IRendered } from '../ui/helpers';
import { ToolkitTab, type IToolkitUploadContext } from '../../src/ui/toolkit';
import {
  blobText,
  captureDownloads,
  chooseFiles,
  FakeToolkitService,
  field,
  makeReport,
  makeTokens,
  settle,
  SITE,
  typeInto,
  XSS
} from './support';

const SANITISED = '<html><body><h1>Hello</h1><!-- sanitised --></body></html>';

let mounted: IRendered[] = [];
let sanitise: jest.Mock<string, [string]>;

function mount(service: FakeToolkitService, uploadSlot?: (ctx: IToolkitUploadContext) => React.ReactNode): IRendered {
  const r = render(<ToolkitTab service={service} currentSiteUrl={SITE} sanitise={sanitise} uploadSlot={uploadSlot} />);
  mounted.push(r);
  return r;
}

beforeEach(() => {
  sanitise = jest.fn((_html: string) => SANITISED);
});
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
  document.body.innerHTML = '';
});

function radio(root: ParentNode, label: string): HTMLInputElement {
  const inputs = Array.prototype.slice.call(root.querySelectorAll('input[type="radio"]')) as HTMLInputElement[];
  const hit = inputs.filter((i) => {
    const l = i.id ? root.querySelector('label[for="' + i.id + '"]') : null;
    return l && textOf(l).indexOf(label) >= 0;
  })[0];
  if (!hit) throw new Error('No radio ' + label);
  return hit;
}

describe('theme', () => {
  test('defaults the site field to the hosting site and reads the theme for it', async () => {
    const svc = new FakeToolkitService();
    const r = mount(svc);
    expect(field(r.container, 'theme-site-url').value).toBe(SITE);
    click(byAction(r.container, 'read-theme'));
    await settle();
    expect(svc.calls).toContain('getThemeTokens:' + SITE);
    const tokens = r.container.querySelector('[data-testid="theme-tokens"]') as HTMLElement;
    expect(textOf(tokens)).toContain('partly the site theme, partly defaults');
  });

  test('shows palette and semantic swatches with hex text and accessible names, fonts and unavailable notes', async () => {
    const svc = new FakeToolkitService();
    const r = mount(svc);
    click(byAction(r.container, 'read-theme'));
    await settle();
    const palette = r.container.querySelector('[data-testid="theme-palette"]') as HTMLElement;
    expect(palette.querySelectorAll('li').length).toBe(22);
    const swatch = palette.querySelector('[role="img"][aria-label="themePrimary: #0078d4"]') as HTMLElement;
    expect(swatch).not.toBeNull();
    expect(swatch.style.backgroundColor).toBe('rgb(0, 120, 212)');
    expect(textOf(palette)).toContain('themePrimary #0078d4');
    const semantic = r.container.querySelector('[data-testid="theme-semantic"]') as HTMLElement;
    expect(semantic.querySelectorAll('li').length).toBe(11);
    expect(textOf(r.container.querySelector('[data-testid="theme-fonts"]') as HTMLElement)).toContain('Segoe UI Semibold');
    expect(textOf(r.container.querySelector('[data-testid="theme-unavailable"]') as HTMLElement)).toContain(
      'Brand Center fonts were not available'
    );
  });

  test('a hostile colour value is shown as text, never applied as a style', async () => {
    const svc = new FakeToolkitService();
    const tokens = makeTokens({ unavailable: XSS.map((x, i) => ({ ruleId: 'R' + i, text: x })) });
    (tokens.palette as Record<string, string>).themePrimary = 'red;background:url(javascript:alert(1))';
    svc.tokens = tokens;
    const r = mount(svc);
    click(byAction(r.container, 'read-theme'));
    await settle();
    const swatch = r.container.querySelector('[aria-label="themePrimary: not a valid colour"]') as HTMLElement;
    expect(swatch.getAttribute('style')).toBeNull();
    const notes = r.container.querySelector('[data-testid="theme-unavailable"]') as HTMLElement;
    XSS.forEach((x) => expect(notes.textContent).toContain(x));
    expect(r.container.querySelector('script, img')).toBeNull();
  });

  test('an invalid site URL disables Read theme', async () => {
    const r = mount(new FakeToolkitService());
    typeInto(field(r.container, 'theme-site-url'), 'javascript:alert(1)');
    await settle();
    expect(isDisabled(byAction(r.container, 'read-theme'))).toBe(true);
    expect(textOf(r.container)).toContain('Enter an address that starts with https://.');
  });
});

describe('templates', () => {
  test('lists templates as choices and shows the parameters of the selected one', () => {
    const r = mount(new FakeToolkitService());
    expect(radio(r.container, 'Landing page').checked).toBe(true);
    expect(textOf(r.container.querySelector('[data-testid="template-description"]') as HTMLElement)).toBe(
      'A welcome page with sections.'
    );
    expect(r.container.querySelector('[data-testid="list-sections"]')).not.toBeNull();
    click(radio(r.container, 'KPI page'));
    expect(r.container.querySelector('[data-testid="list-kpis"]')).not.toBeNull();
    expect(r.container.querySelector('[data-testid="list-sections"]')).toBeNull();
  });

  test('required and maxLength validation block generation', async () => {
    const svc = new FakeToolkitService();
    const r = mount(svc);
    click(byAction(r.container, 'generate'));
    await settle();
    expect(svc.calls.filter((c) => c.indexOf('generate:') === 0)).toEqual([]);
    expect(textOf(r.container)).toContain('This field is required.');
    expect(textOf(r.container.querySelector('[data-testid="generate-error"]') as HTMLElement)).toContain(
      'Please correct the highlighted fields'
    );
    typeInto(field(r.container, 'title'), 'A title that is far too long');
    await settle();
    expect(textOf(r.container)).toContain('Use 20 characters or fewer (currently 28).');
    typeInto(field(r.container, 'logoUrl'), 'javascript:alert(1)');
    await settle();
    expect(textOf(r.container)).toContain('Use an https:// address or a path that starts with /');
  });

  test('sections editor: keyboard-operable add/remove, maxItems and per-item validation', async () => {
    const svc = new FakeToolkitService();
    const r = mount(svc);
    const add = byAction(r.container, 'add-sections');
    expect(add.tagName).toBe('BUTTON');
    click(add);
    expect(document.activeElement).toBe(field(r.container, 'sections.0.heading'));
    click(byAction(r.container, 'add-sections'));
    expect(isDisabled(byAction(r.container, 'add-sections'))).toBe(true);
    expect(textOf(r.container)).toContain('The maximum number of items has been reached');
    const group = r.container.querySelector('[role="group"][aria-label="section 2"]');
    expect(group).not.toBeNull();
    typeInto(field(r.container, 'sections.0.heading'), 'x'.repeat(51));
    await settle();
    expect(textOf(r.container)).toContain('Use 50 characters or fewer (currently 51).');
    click(byAction(r.container, 'remove-sections-1'));
    expect(r.container.querySelector('[data-field="sections.1.heading"]')).toBeNull();
    expect(isDisabled(byAction(r.container, 'add-sections'))).toBe(false);
    // Empty required sub-fields are flagged after an attempt to generate.
    typeInto(field(r.container, 'sections.0.heading'), 'Welcome');
    typeInto(field(r.container, 'title'), 'Home');
    click(byAction(r.container, 'generate'));
    await settle();
    expect(svc.lastGenerate).toBeUndefined();
    expect(textOf(r.container)).toContain('This field is required.');
  });

  test('a required list (KPIs) needs at least one item', async () => {
    const svc = new FakeToolkitService();
    const r = mount(svc);
    click(radio(r.container, 'KPI page'));
    typeInto(field(r.container, 'title'), 'Figures');
    click(byAction(r.container, 'generate'));
    await settle();
    expect(textOf(r.container.querySelector('[data-testid="error-kpis"]') as HTMLElement)).toBe('Add at least one item.');
    click(byAction(r.container, 'add-kpis'));
    typeInto(field(r.container, 'kpis.0.label'), 'Users');
    typeInto(field(r.container, 'kpis.0.value'), '1200');
    click(byAction(r.container, 'add-cards'));
    typeInto(field(r.container, 'cards.0.title'), 'Card');
    typeInto(field(r.container, 'cards.0.text'), 'Text');
    typeInto(field(r.container, 'cards.0.linkUrl'), '/sites/intranet/SitePages/a.aspx');
    click(byAction(r.container, 'generate'));
    await settle();
    expect(svc.lastGenerate && svc.lastGenerate.params).toEqual({
      title: 'Figures',
      kpis: [{ label: 'Users', value: '1200' }],
      cards: [{ title: 'Card', text: 'Text', linkUrl: '/sites/intranet/SitePages/a.aspx' }]
    });
  });

  test('generate reads the theme when needed, then shows warnings, contrast table, sanitised preview and download', async () => {
    const svc = new FakeToolkitService();
    const r = mount(svc);
    typeInto(field(r.container, 'title'), '  Welcome  ');
    typeInto(field(r.container, 'subtitle'), 'Hello <b>team</b>');
    click(byAction(r.container, 'add-sections'));
    typeInto(field(r.container, 'sections.0.heading'), 'About');
    typeInto(field(r.container, 'sections.0.body'), 'Body text');
    click(byAction(r.container, 'generate'));
    await settle();
    expect(svc.calls).toEqual(['getThemeTokens:' + SITE, 'generate:landing']);
    expect(svc.lastGenerate && svc.lastGenerate.params).toEqual({
      title: 'Welcome',
      subtitle: 'Hello <b>team</b>',
      sections: [{ heading: 'About', body: 'Body text' }]
    });
    expect(svc.lastGenerate && svc.lastGenerate.tokens).toBe(svc.tokens);

    expect(textOf(r.container.querySelector('[data-testid="generate-warnings"]') as HTMLElement)).toContain(
      'The logo was dropped'
    );
    const rows = Array.prototype.slice.call(
      (r.container.querySelector('[data-testid="contrast-table"]') as HTMLElement).querySelectorAll('tbody tr')
    ) as HTMLElement[];
    expect(rows.map((row) => textOf(row))).toEqual([
      'bodyText on bodyBackground#323130 / #ffffff12.63:14.5:1Pass',
      'link on cardBackground#999999 / #ffffff2.85:14.5:1Fail'
    ]);

    const frames = r.container.querySelectorAll('iframe');
    expect(frames.length).toBe(1);
    const frame = frames[0];
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toBe(SANITISED);
    expect(frame.getAttribute('title')).toBe('Preview of landing.html');
    expect(frame.hasAttribute('src')).toBe(false);
    expect(sanitise).toHaveBeenCalledWith(svc.generated.html);
    const region = r.container.querySelector('[data-testid="sandbox-preview"]') as HTMLElement;
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(textOf(region)).toContain('Preview with scripts disabled');

    const cap = captureDownloads();
    try {
      click(byAction(r.container, 'download-generated'));
      expect(cap.downloads.length).toBe(1);
      expect(cap.downloads[0].fileName).toBe('landing.html');
      expect(cap.downloads[0].blob.type).toBe('text/html;charset=utf-8');
      // Round 3: the downloaded bytes start with the UTF-8 BOM (EF BB BF), then exactly the generated html.
      const bytes = new Uint8Array(
        await new Promise<ArrayBuffer>((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result as ArrayBuffer);
          fr.onerror = () => reject(fr.error);
          fr.readAsArrayBuffer(cap.downloads[0].blob);
        })
      );
      expect(Array.from(bytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
      expect(Buffer.from(bytes.subarray(3)).toString('utf8')).toBe(svc.generated.html);
      expect((await blobText(cap.downloads[0].blob)).replace(/^\uFEFF/, '')).toBe(svc.generated.html);
    } finally {
      cap.restore();
    }
  });

  test('the theme is read once and reused for later generations', async () => {
    const svc = new FakeToolkitService();
    const r = mount(svc);
    click(byAction(r.container, 'read-theme'));
    await settle();
    typeInto(field(r.container, 'title'), 'Home');
    click(byAction(r.container, 'generate'));
    await settle();
    click(byAction(r.container, 'generate'));
    await settle();
    expect(svc.calls.filter((c) => c.indexOf('getThemeTokens') === 0).length).toBe(1);
  });

  test('a failing sanitiser shows a message and no frame', async () => {
    const svc = new FakeToolkitService();
    sanitise = jest.fn((_html: string): string => {
      throw new Error('boom');
    });
    const r = mount(svc);
    typeInto(field(r.container, 'title'), 'Home');
    click(byAction(r.container, 'generate'));
    await settle();
    expect(r.container.querySelector('iframe')).toBeNull();
    expect(textOf(r.container)).toContain('The preview could not be prepared.');
  });

  test('a generator error is shown as text', async () => {
    const svc = new FakeToolkitService();
    svc.generate = () => {
      throw new Error(XSS[1]);
    };
    const r = mount(svc);
    typeInto(field(r.container, 'title'), 'Home');
    click(byAction(r.container, 'generate'));
    await settle();
    expect((r.container.querySelector('[data-testid="generate-error"]') as HTMLElement).textContent).toContain(XSS[1]);
    expect(r.container.querySelector('script')).toBeNull();
  });
});

describe('check an HTML page', () => {
  function chooseLocal(r: IRendered): void {
    click(radio(r.container, 'A file on this computer'));
  }

  test('local file: reads the file, checks it and renders the report', async () => {
    const svc = new FakeToolkitService();
    const r = mount(svc);
    chooseLocal(r);
    const input = field(r.container, 'local-file');
    expect(input.getAttribute('accept')).toBe('.html,.htm');
    const label = r.container.querySelector('label[for="' + input.id + '"]');
    expect(label && textOf(label)).toContain('HTML file');
    expect(isDisabled(byAction(r.container, 'check-local-file'))).toBe(true);
    chooseFiles(input, [new File(['<html><body><img src="a.png"></body></html>'], 'news.html', { type: 'text/html' })]);
    click(byAction(r.container, 'check-local-file'));
    await settle();
    expect(svc.lastCheck).toEqual({
      html: '<html><body><img src="a.png"></body></html>',
      fileName: 'news.html',
      url: undefined,
      source: 'local-file',
      tokens: undefined
    });
    const report = r.container.querySelector('[data-testid="check-report"]') as HTMLElement;
    expect(report).not.toBeNull();
    expect(textOf(report.querySelector('[data-testid="check-limitations"]') as HTMLElement)).toContain(
      'Dynamic content was not evaluated'
    );
    expect(textOf(report.querySelector('[data-testid="check-limitations"]') as HTMLElement)).toContain(
      'Only the first frame of animation'
    );
    expect(textOf(report.querySelector('[data-testid="check-axe"]') as HTMLElement)).toContain(
      'Ran (version 4.14.1): 1 violation(s), 2 item(s) needing review.'
    );
    expect(report.querySelector('[data-testid="check-axe-not-run"]')).toBeNull();
    const summaryRows = Array.prototype.slice.call(
      (report.querySelector('[data-testid="check-summary"]') as HTMLElement).querySelectorAll('tbody tr')
    ) as HTMLElement[];
    expect(summaryRows.map((x) => textOf(x))).toEqual(['Accessibility1000', 'Brand0010', 'Sandbox compatibility0100']);
    const a11y = report.querySelector('[data-testid="check-category-accessibility"]') as HTMLElement;
    expect(textOf(a11y)).toContain('A11Y-IMG-ALT');
    expect(textOf(a11y)).toContain('High');
    expect(textOf(a11y)).toContain('Add an alt attribute');
    expect(textOf(a11y)).toContain('img.hero');
    expect((a11y.querySelector('pre') as HTMLElement).textContent).toBe('<img src="hero.png">');
    expect(a11y.querySelector('img')).toBeNull();
    expect(report.querySelector('[data-testid="check-category-brand"]')).not.toBeNull();
    expect(report.querySelector('[data-testid="check-category-sandbox"]')).not.toBeNull();
  });

  test('local file larger than 10 MB is refused with a message', async () => {
    const r = mount(new FakeToolkitService());
    chooseLocal(r);
    const big = new File(['x'], 'big.html', { type: 'text/html' });
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
    chooseFiles(field(r.container, 'local-file'), [big]);
    await settle();
    expect(textOf(r.container.querySelector('[data-testid="file-too-large"]') as HTMLElement)).toContain('10.0 MB');
    expect(isDisabled(byAction(r.container, 'check-local-file'))).toBe(true);
  });

  test('site pages: lists HTML files, reads the chosen one and checks it with its URL and the theme tokens', async () => {
    const svc = new FakeToolkitService();
    svc.read = { html: '<p>partial</p>', truncated: true, sizeBytes: 99 };
    const r = mount(svc);
    click(byAction(r.container, 'read-theme'));
    await settle();
    expect(field(r.container, 'check-web-url').value).toBe(SITE);
    click(byAction(r.container, 'list-html-files'));
    await settle();
    expect(svc.calls).toContain('listSitePagesHtml:' + SITE);
    expect(isDisabled(byAction(r.container, 'check-site-page'))).toBe(true);
    const dd = r.container.querySelector('[data-field="html-file"]') as HTMLElement;
    click(dd);
    const options = Array.prototype.slice.call(document.querySelectorAll('[role="option"]')) as HTMLElement[];
    expect(options.map((o) => textOf(o).trim())).toEqual(['news.html (4.0 KB)', 'team.html']);
    click(options[0]);
    click(byAction(r.container, 'check-site-page'));
    await settle();
    expect(svc.calls).toContain('readSitePagesHtml:/sites/intranet/SitePages/news.html');
    expect(svc.lastCheck).toEqual({
      html: '<p>partial</p>',
      fileName: 'news.html',
      url: 'https://contoso.sharepoint.com/sites/intranet/SitePages/news.html',
      source: 'site-pages',
      tokens: svc.tokens
    });
    expect(textOf(r.container)).toContain('Only the first part of this file could be read');
    expect(r.container.querySelector('[data-testid="check-report"]')).not.toBeNull();
  });

  test('site pages: empty library message', async () => {
    const svc = new FakeToolkitService();
    svc.files = [];
    const r = mount(svc);
    click(byAction(r.container, 'list-html-files'));
    await settle();
    expect(r.container.querySelector('[data-testid="no-html-files"]')).not.toBeNull();
  });

  test('report with hostile strings renders them as text only', async () => {
    const svc = new FakeToolkitService();
    const hostile = makeReport({
      subject: { fileName: XSS[0], url: XSS[2], sizeBytes: 10, source: 'site-pages' },
      findings: XSS.map((x) => ({
        category: 'accessibility' as const,
        severity: 'critical' as const,
        ruleId: x,
        message: x,
        location: { selector: x, snippet: x },
        remediation: x,
        source: 'axe' as const,
        wcag: [x]
      })),
      limitations: XSS.map((x) => ({ ruleId: 'L', text: x })),
      axe: { ran: false, error: XSS[1] }
    });
    svc.report = hostile;
    const r = mount(svc);
    click(radio(r.container, 'A file on this computer'));
    chooseFiles(field(r.container, 'local-file'), [new File(['<p>x</p>'], 'x.html')]);
    click(byAction(r.container, 'check-local-file'));
    await settle();
    const report = r.container.querySelector('[data-testid="check-report"]') as HTMLElement;
    XSS.forEach((x) => expect(report.textContent).toContain(x));
    expect(report.querySelector('script, img, a[href]')).toBeNull();
    expect(report.innerHTML).not.toContain('<img');
    expect(report.innerHTML).not.toContain('<script');
    expect(textOf(report.querySelector('[data-testid="check-axe"]') as HTMLElement)).toContain('Did not run');
    expect(textOf(report.querySelector('[data-testid="check-axe-not-run"]') as HTMLElement)).toContain(
      'static accessibility checks only'
    );
    expect(report.querySelectorAll('[data-testid="check-finding"]').length).toBe(4);
    expect(textOf(report)).toContain('Critical');
  });

  test('report downloads: HTML through the service writer and JSON', async () => {
    const svc = new FakeToolkitService();
    const r = mount(svc);
    click(radio(r.container, 'A file on this computer'));
    chooseFiles(field(r.container, 'local-file'), [new File(['<p>x</p>'], 'news.html')]);
    click(byAction(r.container, 'check-local-file'));
    await settle();
    const cap = captureDownloads();
    try {
      click(byAction(r.container, 'download-check-html'));
      click(byAction(r.container, 'download-check-json'));
      expect(cap.downloads.map((d) => d.fileName)).toEqual([
        'classic-to-html-pages-html-check-news-2026-12-05.html',
        'classic-to-html-pages-html-check-news-2026-12-05.json'
      ]);
      expect(svc.calls).toContain('writeCheckReportHtml:news.html');
      expect(await blobText(cap.downloads[0].blob)).toBe(svc.reportHtml);
      expect(cap.downloads[1].blob.type).toBe('application/json;charset=utf-8');
      expect(JSON.parse(await blobText(cap.downloads[1].blob))).toEqual(svc.report);
    } finally {
      cap.restore();
    }
  });

  test('a failing check shows the error as text', async () => {
    const svc = new FakeToolkitService();
    svc.checkHtml = () => Promise.reject(new Error(XSS[0]));
    const r = mount(svc);
    click(radio(r.container, 'A file on this computer'));
    chooseFiles(field(r.container, 'local-file'), [new File(['<p>x</p>'], 'x.html')]);
    click(byAction(r.container, 'check-local-file'));
    await settle();
    expect((r.container.querySelector('[data-testid="check-error"]') as HTMLElement).textContent).toContain(XSS[0]);
    expect(r.container.querySelector('img')).toBeNull();
  });
});

describe('upload slot', () => {
  test('without a slot the tab explains that uploading needs Convert mode', async () => {
    const r = mount(new FakeToolkitService());
    await settle();
    expect(textOf(r.container.querySelector('[data-testid="upload-needs-convert"]') as HTMLElement)).toContain(
      'Uploading needs Convert mode (Settings)'
    );
  });

  test('with a slot it renders the slot with the latest generated file and site', async () => {
    const svc = new FakeToolkitService();
    const seen: IToolkitUploadContext[] = [];
    const slot = (ctx: IToolkitUploadContext): React.ReactNode => {
      seen.push(ctx);
      return <div data-testid="slot">{ctx.file ? ctx.file.fileName : 'no file'}</div>;
    };
    const r = mount(svc, slot);
    expect(r.container.querySelector('[data-testid="upload-needs-convert"]')).toBeNull();
    expect(textOf(r.container.querySelector('[data-testid="slot"]') as HTMLElement)).toBe('no file');
    typeInto(field(r.container, 'title'), 'Home');
    click(byAction(r.container, 'generate'));
    await settle();
    expect(textOf(r.container.querySelector('[data-testid="slot"]') as HTMLElement)).toBe('landing.html');
    const last = seen[seen.length - 1];
    expect(last).toEqual({ file: { fileName: 'landing.html', html: svc.generated.html }, webUrl: SITE });
  });
});
