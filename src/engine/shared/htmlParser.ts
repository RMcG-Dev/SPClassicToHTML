import type { IHtmlParser } from '../../contracts';

/**
 * Inert HTML parsing with DOMParser (A6). DOMParser documents do not run scripts,
 * do not load subresources and are not attached to the page.
 * Never insert the result (or any of its nodes) into the live document.
 */
export function createDomHtmlParser(factory?: () => { parseFromString(s: string, t: 'text/html'): Document }): IHtmlParser {
  return {
    parse(html: string): Document {
      const p = factory ? factory() : new DOMParser();
      return p.parseFromString(html, 'text/html');
    }
  };
}
