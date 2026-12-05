import type { ICanvasSection, IModernPageContent, IModernPageSnapshot, IReconciliationCheck, IReconciliationResult } from '../../src/contracts';
import { IMAGE_WEB_PART_ID, MAX_LINK_CHECKS, overallStatus, reconcilePage } from '../../src/engine/write/reconcile';
import { BODY_TEXT, LIST_WEB_PART_ID, SITE, SOURCE_URL, TENANT_HOSTS, createAndRead, goodContent, makeItem, makeProvider } from './helpers';
import type { MockWriteProvider } from '../../src/engine/write/provider';

function byId(r: IReconciliationResult, id: string): IReconciliationCheck {
  const c = r.checks.filter((x) => x.id === id)[0];
  if (!c) throw new Error('missing check ' + id);
  return c;
}

/** Content with the body section's text control replaced. */
function withBody(html: string, base?: IModernPageContent): IModernPageContent {
  const c: IModernPageContent = JSON.parse(JSON.stringify(base || goodContent()));
  (c.sections[1].columns[0].controls[0] as { html: string }).html = html;
  return c;
}

async function run(opts: {
  written?: IModernPageContent;
  intended?: IModernPageContent;
  page?: Parameters<typeof makeItem>[1];
  provider?: MockWriteProvider;
  mutate?: (s: IModernPageSnapshot) => void;
  unmapped?: number;
}): Promise<IReconciliationResult> {
  const provider = opts.provider || makeProvider();
  const item = makeItem(opts.intended, opts.page);
  if (opts.unmapped === 0) item.unmapped = [];
  const snapshot = await createAndRead(provider, item, opts.written);
  if (opts.mutate) opts.mutate(snapshot);
  return reconcilePage({ item, snapshot, provider, tenantHosts: TENANT_HOSTS });
}

describe('reconcilePage: a well-converted page', () => {
  it('passes with notes only for the metadata, unmapped and unchecked links; checks have stable ids in order', async () => {
    const r = await run({});
    expect(r.checks.map((c) => c.id)).toEqual([
      'REC-EXISTS',
      'REC-WEBPARTS',
      'REC-UNMAPPED',
      'REC-LINKS',
      'REC-IMAGES',
      'REC-TEXT',
      'REC-HEADINGS',
      'REC-METADATA',
      'REC-NOTE'
    ]);
    expect(r.checks.filter((c) => c.outcome === 'fail')).toEqual([]);
    expect(r.status).toBe('pass-with-notes');
    expect(r.sourceUrl).toBe(SOURCE_URL);
    expect(r.targetUrl).toBe(SITE + '/SitePages/Team News-modern.aspx');
    r.checks.forEach((c) => {
      expect(c.label).toBeTruthy();
      expect(c.reason.text).toBeTruthy();
    });
  });
});

describe('REC-EXISTS', () => {
  it('fails (and stops) when the page cannot be read back', async () => {
    const provider = makeProvider();
    const item = makeItem();
    const snapshot = await provider.getModernPage(SITE, '/sites/intranet/SitePages/Team News-modern.aspx');
    const r = await reconcilePage({ item, snapshot, provider, tenantHosts: TENANT_HOSTS });
    expect(r.status).toBe('fail');
    expect(r.checks).toHaveLength(1);
    expect(byId(r, 'REC-EXISTS').outcome).toBe('fail');
    expect(r.metadata).toEqual(expect.objectContaining({ titleCarried: false, authorPreserved: false, createdPreserved: false }));
  });
});

describe('REC-WEBPARTS', () => {
  it('passes when every mapped web part is present', async () => {
    expect(byId(await run({}), 'REC-WEBPARTS')).toEqual(expect.objectContaining({ outcome: 'pass', expected: 2, found: 2 }));
  });

  it('fails when a mapped web part is missing', async () => {
    const written = goodContent();
    written.sections[1].columns[1].controls.pop();
    const c = byId(await run({ written }), 'REC-WEBPARTS');
    expect(c.outcome).toBe('fail');
    expect(c.reason.text).toContain('List (1)');
    expect(c.found).toBe(1);
  });

  it('notes extra web parts and unrecognised controls', async () => {
    const written = goodContent();
    written.sections[1].columns[1].controls.push({ type: 'webpart', webPartId: LIST_WEB_PART_ID, name: 'List', properties: {} });
    expect(byId(await run({ written }), 'REC-WEBPARTS').outcome).toBe('note');
    const c = byId(await run({ mutate: (s) => s.unrecognisedControls.push('mysteryControl') }), 'REC-WEBPARTS');
    expect(c.outcome).toBe('note');
    expect(c.reason.text).toContain('mysteryControl');
  });
});

describe('REC-UNMAPPED', () => {
  it('passes when nothing is unmapped', async () => {
    expect(byId(await run({ unmapped: 0 }), 'REC-UNMAPPED').outcome).toBe('pass');
  });

  it('notes unmapped items and finds the Conversion notes section', async () => {
    const c = byId(await run({}), 'REC-UNMAPPED');
    expect(c).toEqual(expect.objectContaining({ outcome: 'note', expected: 1, found: 1 }));
  });

  it('never fails, but says so when the Conversion notes section is missing', async () => {
    const written = goodContent();
    written.sections.pop();
    const c = byId(await run({ written }), 'REC-UNMAPPED');
    expect(c.outcome).toBe('note');
    expect(c.found).toBe(0);
    expect(c.reason.text).toContain('was not found');
  });
});

describe('REC-LINKS', () => {
  it('passes when the page has no links', async () => {
    const written = goodContent();
    (written.sections[0].columns[0].controls[0] as { html: string }).html = '<p>This page was converted from ' + SOURCE_URL + '.</p>';
    written.sections[1].columns[0].controls = [{ type: 'text', html: '<h2>Updates</h2><p>' + BODY_TEXT + '</p>' }];
    expect(byId(await run({ written }), 'REC-LINKS')).toEqual(expect.objectContaining({ outcome: 'pass', expected: 0 }));
  });

  it('passes when every link is checked and resolves', async () => {
    const written = withBody('<h2>Updates</h2><p>' + BODY_TEXT + ' <a href="../Shared%20Documents/Policy.pdf">P</a></p>');
    const c = byId(await run({ written, intended: written }), 'REC-LINKS');
    expect(c.outcome).toBe('pass');
    expect(c.found).toBe('2 checked, 2 resolve, 0 broken, 0 not checked');
  });

  it('notes broken links when at most half are broken', async () => {
    const written = withBody('<h2>Updates</h2><p>' + BODY_TEXT + ' <a href="/sites/intranet/Gone.pdf">x</a> <a href="/sites/intranet/Shared Documents/Policy.pdf">y</a></p>');
    const c = byId(await run({ written, intended: written }), 'REC-LINKS');
    expect(c.outcome).toBe('note');
    expect(c.reason.text).toContain(SITE + '/Gone.pdf');
  });

  it('fails when more than half of the checked links are broken', async () => {
    const written = withBody('<h2>Updates</h2><p><a href="/sites/intranet/a.pdf">a</a><a href="/sites/intranet/b.docx">b</a><a href="/sites/intranet/c.aspx">c</a></p>');
    const c = byId(await run({ written, intended: written }), 'REC-LINKS');
    expect(c.outcome).toBe('fail');
    expect(c.found).toBe('4 checked, 1 resolve, 3 broken, 0 not checked');
  });

  it('does not check links outside the allow-list or off-tenant (note)', async () => {
    const written = withBody(
      '<p><a href="https://contoso.sharepoint.com/sites/other/x.aspx">o</a><a href="https://www.example.org/x.pdf">e</a>' +
        '<a href="mailto:x@example.org">m</a><a href="#top">t</a></p>'
    );
    const provider = makeProvider();
    const spy = jest.spyOn(provider, 'getFileState');
    const c = byId(await run({ written, intended: written, provider }), 'REC-LINKS');
    expect(c.outcome).toBe('note');
    expect(c.found).toBe('1 checked, 1 resolve, 0 broken, 2 not checked');
    const checked = spy.mock.calls.map((a) => a[1]);
    expect(checked.some((p) => p.indexOf('/sites/other') >= 0)).toBe(false);
  });

  it(`checks at most ${MAX_LINK_CHECKS} links per page`, async () => {
    const links = Array.from({ length: 70 }, (_, i) => '<a href="/sites/intranet/Docs/f' + i + '.pdf">f</a>').join('');
    const written = withBody('<p>' + links + '</p>');
    const provider = makeProvider();
    const item = makeItem(written);
    const snapshot = await createAndRead(provider, item);
    const spy = jest.spyOn(provider, 'getFileState');
    const r = await reconcilePage({ item, snapshot, provider, tenantHosts: TENANT_HOSTS });
    const linkCalls = spy.mock.calls.filter((a) => a[1].indexOf('/Docs/') >= 0 || a[1].indexOf('Team News.aspx') >= 0);
    expect(linkCalls.length).toBe(MAX_LINK_CHECKS);
    expect(byId(r, 'REC-LINKS').outcome).toBe('fail');
    expect(String(byId(r, 'REC-LINKS').found)).toContain('21 not checked');
  });

  it('counts a link it cannot read as not checked rather than broken', async () => {
    const provider = makeProvider();
    const item = makeItem();
    const snapshot = await createAndRead(provider, item);
    jest.spyOn(provider, 'getFileState').mockRejectedValue(new Error('network'));
    const c = byId(await reconcilePage({ item, snapshot, provider, tenantHosts: TENANT_HOSTS }), 'REC-LINKS');
    expect(c.outcome).toBe('note');
    expect(c.found).toBe('0 checked, 0 resolve, 0 broken, 4 not checked');
  });
});

describe('REC-IMAGES', () => {
  const image = (src: unknown, extra?: Record<string, unknown>): IModernPageContent => {
    const c = goodContent();
    c.sections[1].columns[1].controls[0] = { type: 'webpart', webPartId: IMAGE_WEB_PART_ID, name: 'Image', properties: { imageSource: src, ...(extra || {}) } };
    return c;
  };

  it('passes when the image file exists, also via serverProcessedContent', async () => {
    expect(byId(await run({}), 'REC-IMAGES').outcome).toBe('pass');
    const c = goodContent();
    c.sections[1].columns[1].controls[0] = {
      type: 'webpart',
      webPartId: IMAGE_WEB_PART_ID,
      name: 'Image',
      properties: {},
      serverProcessedContent: { imageSources: { imageSource: '/sites/intranet/SiteAssets/banner.png' } }
    };
    expect(byId(await run({ written: c, intended: c }), 'REC-IMAGES').outcome).toBe('pass');
  });

  it('fails when the image file is missing', async () => {
    const c = image('/sites/intranet/SiteAssets/missing.png');
    const r = byId(await run({ written: c, intended: c }), 'REC-IMAGES');
    expect(r.outcome).toBe('fail');
    expect(r.reason.text).toContain('missing.png');
  });

  it('fails when an Image web part has no source', async () => {
    const c = image('');
    expect(byId(await run({ written: c, intended: c }), 'REC-IMAGES').outcome).toBe('fail');
  });

  it('notes an image outside this tenant (not checked)', async () => {
    const c = image('https://images.example.org/x.png');
    expect(byId(await run({ written: c, intended: c }), 'REC-IMAGES').outcome).toBe('note');
  });
});

describe('REC-TEXT', () => {
  it('excludes the converted-from note and the Conversion notes section', async () => {
    const c = byId(await run({}), 'REC-TEXT');
    expect(c.found).toBe(('Updates ' + BODY_TEXT + ' Policy Home External Mail').length);
    expect(c.outcome).toBe('pass');
  });

  it('counts content that follows the note paragraph in the same control', async () => {
    const written = goodContent();
    const note = written.sections[0].columns[0].controls[0] as { html: string };
    note.html += '<p>12345</p>';
    const c = byId(await run({ written, intended: written }), 'REC-TEXT');
    expect(c.found).toBe(('12345 Updates ' + BODY_TEXT + ' Policy Home External Mail').length);
  });

  it('notes an unknown original length', async () => {
    expect(byId(await run({ page: { textLength: undefined } }), 'REC-TEXT').outcome).toBe('note');
  });

  it('notes a difference of 20% to 50% from the original', async () => {
    const written = withBody('<h2>Updates</h2><p>' + BODY_TEXT.slice(0, 90) + '</p>');
    const c = byId(await run({ written }), 'REC-TEXT');
    expect(c.outcome).toBe('note');
    expect(c.reason.text).toContain('between 20% and 50%');
  });

  it('fails a difference over 50% that is not explained by the planned content', async () => {
    const written = withBody('<p>Short.</p>');
    expect(byId(await run({ written }), 'REC-TEXT').outcome).toBe('fail');
  });

  it('notes (not fails) a large difference when the page matches the content that was written', async () => {
    const c = byId(await run({ page: { textLength: 1000 } }), 'REC-TEXT');
    expect(c.outcome).toBe('note');
    expect(c.reason.text).toContain('matches the content that was written');
  });

  it('passes an empty original with an empty body', async () => {
    const written = withBody('');
    expect(byId(await run({ written, intended: written, page: { textLength: 0 } }), 'REC-TEXT').outcome).toBe('pass');
  });
});

describe('REC-HEADINGS', () => {
  it('passes when the counts match and notes a difference', async () => {
    expect(byId(await run({}), 'REC-HEADINGS')).toEqual(expect.objectContaining({ outcome: 'pass', expected: 2, found: 2 }));
    const written = withBody('<p>' + BODY_TEXT + '</p><h3>Extra</h3><h4>More</h4><h5>Not counted</h5>');
    expect(byId(await run({ written }), 'REC-HEADINGS')).toEqual(expect.objectContaining({ outcome: 'note', expected: 2, found: 3 }));
  });
});

describe('REC-METADATA', () => {
  it('notes that author and created are not preserved (D-033) when the title is carried', async () => {
    const r = await run({});
    const c = byId(r, 'REC-METADATA');
    expect(c.outcome).toBe('note');
    expect(c.reason.text).toContain('D-033');
    expect(r.metadata).toEqual(expect.objectContaining({ titleCarried: true, authorPreserved: false, createdPreserved: false }));
  });

  it('fails when the title was not carried', async () => {
    const r = await run({ written: goodContent({ title: 'Something else' }) });
    expect(byId(r, 'REC-METADATA').outcome).toBe('fail');
    expect(r.metadata.titleCarried).toBe(false);
    expect(r.status).toBe('fail');
  });
});

describe('REC-NOTE', () => {
  it('passes when the note names the original address (encoded or not)', async () => {
    expect(byId(await run({}), 'REC-NOTE').outcome).toBe('pass');
  });

  it('fails when the note is missing', async () => {
    const written = goodContent();
    written.sections.shift();
    expect(byId(await run({ written }), 'REC-NOTE').outcome).toBe('fail');
  });

  it('fails when the note does not contain the original address', async () => {
    const written = goodContent();
    (written.sections[0].columns[0].controls[0] as { html: string }).html = '<p>This page was converted from another page.</p>';
    const c = byId(await run({ written }), 'REC-NOTE');
    expect(c.outcome).toBe('fail');
    expect(c.found).toBe('address missing');
  });
});

describe('overall status', () => {
  const c = (outcome: IReconciliationCheck['outcome']): IReconciliationCheck => ({ id: 'X', label: 'X', outcome, reason: { ruleId: 'X', text: 'x' } });
  it('any fail -> fail; any note -> pass-with-notes; else pass', () => {
    expect(overallStatus([c('pass'), c('pass')])).toBe('pass');
    expect(overallStatus([c('pass'), c('note')])).toBe('pass-with-notes');
    expect(overallStatus([c('note'), c('fail'), c('pass')])).toBe('fail');
    expect(overallStatus([])).toBe('pass');
  });
});

describe('hostile read-back content (A6)', () => {
  it('treats hostile markup and malformed snapshot data as data and does not throw', async () => {
    const r = await run({
      mutate: (s) => {
        const sections = s.sections as ICanvasSection[];
        sections[1].columns[0].controls.push(
          { type: 'text', html: '<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a><a href=\'"><script>\'>y' },
          { type: 'text', html: '<<<>>><a href' + '<'.repeat(5000) + '<!-- unterminated' },
          { type: 'text', html: undefined as unknown as string }
        );
        s.unrecognisedControls.push('<img src=x onerror=alert(1)>');
      }
    });
    expect(r.checks).toHaveLength(9);
  });
});
