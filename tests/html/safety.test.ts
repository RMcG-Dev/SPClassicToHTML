import * as fs from 'fs';
import * as path from 'path';
import { analyseFixture, loadFixture } from './support/fixtures';
import { createDomHtmlParser } from '../../src/engine/shared';

type FlagWindow = Window & {
  __c2hExecuted?: boolean;
  __c2hOnError?: boolean;
  __c2hBodyOnload?: boolean;
  __c2hFrame?: boolean;
};

describe('the analyser never executes or inserts scanned content', () => {
  it('scripts and handlers in a scanned page do not run, and window.document is untouched', async () => {
    const w = window as FlagWindow;
    const before = document.documentElement.outerHTML;
    const mutations: MutationRecord[] = [];
    const observer = new MutationObserver((m) => mutations.push(...m));
    observer.observe(document, { childList: true, subtree: true, attributes: true, characterData: true });

    const a = analyseFixture('no-execute.html');
    // Give any (unexpected) async work, such as image error events, a chance to run.
    await new Promise((resolve) => setTimeout(resolve, 50));
    mutations.push(...observer.takeRecords());
    observer.disconnect();

    expect(w.__c2hExecuted).toBeUndefined();
    expect(w.__c2hOnError).toBeUndefined();
    expect(w.__c2hBodyOnload).toBeUndefined();
    expect(w.__c2hFrame).toBeUndefined();
    expect(mutations.length).toBe(0);
    expect(document.documentElement.outerHTML).toBe(before);
    expect(document.querySelectorAll('script').length).toBe(0);
    // It is still analysed as data.
    expect(a.patterns.map((p) => p.kind)).toContain('inline-event-handler');
  });

  it('the parsed document is separate from window.document', () => {
    const doc = createDomHtmlParser().parse(loadFixture('no-execute.html'));
    expect(doc).not.toBe(document);
    expect(doc.defaultView).toBeNull();
  });

  it('analyser source uses no dynamic code or live-DOM insertion APIs', () => {
    const dir = path.join(__dirname, '..', '..', 'src', 'engine', 'scan', 'html');
    const banned = [
      /\beval\s*\(/,
      /new\s+Function\s*\(/,
      /\.innerHTML\s*=/,
      /\.outerHTML\s*=/,
      /insertAdjacentHTML/,
      /appendChild|insertBefore|replaceChild|\.append\(|\.prepend\(/,
      /\bdocument\.(body|head|documentElement)\b/,
      /\bdocument\.(createElement|write)\s*\(/,
      /window\.document/,
      /\bfetch\s*\(\s*[a-z]/,
      /XMLHttpRequest\s*\(/
    ];
    fs.readdirSync(dir)
      .filter((f) => /\.ts$/.test(f))
      .forEach((f) => {
        const src = fs.readFileSync(path.join(dir, f), 'utf8');
        banned.forEach((re) => expect([f, re.test(src)]).toEqual([f, false]));
      });
  });
});
