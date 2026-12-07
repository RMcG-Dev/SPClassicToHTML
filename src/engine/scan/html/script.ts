/**
 * Static scanning of inline script text. Regex and token based only: the text is never executed,
 * evaluated or passed to any code-loading API. All input is untrusted.
 */
import type { ReferenceRole } from './classify';

export interface IScriptUrlReference {
  ref: string;
  role: ReferenceRole;
  /** The API that used it, for example fetch or WebSocket. */
  api: string;
}

export interface IScriptScanResult {
  urls: IScriptUrlReference[];
  counts: {
    fetch: number;
    xhr: number;
    websocket: number;
    beacon: number;
    /** Network calls whose URL could not be read statically. */
    unresolvedCalls: number;
    eval: number;
    stringTimers: number;
    newFunction: number;
    documentWrite: number;
    localStorage: number;
    sessionStorage: number;
    indexedDb: number;
    cookie: number;
    /** new Worker, new SharedWorker, navigator.serviceWorker.register, importScripts. */
    worker: number;
    /** window.open, top or parent navigation, history.pushState/replaceState. */
    navigation: number;
  };
  /** Length in characters of the longest string literal found. */
  longestStringLiteral: number;
}

/**
 * Replace comments with spaces, keeping string and template literal contents (URLs live there).
 * Also measures the longest string literal. Regex literals are not tokenised (best effort).
 */
export function stripJsComments(src: string): { code: string; codeNoStrings: string; longestString: number } {
  let out = '';
  let blank = '';
  let longest = 0;
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src.charAt(i);
    const next = i + 1 < n ? src.charAt(i + 1) : '';
    if (c === '/' && next === '/') {
      const end = src.indexOf('\n', i);
      const stop = end < 0 ? n : end;
      const pad = new Array(stop - i + 1).join(' ');
      out += pad;
      blank += pad;
      i = stop;
    } else if (c === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      const pad = src.slice(i, stop).replace(/[^\n]/g, ' ');
      out += pad;
      blank += pad;
      i = stop;
    } else if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < n) {
        const d = src.charAt(j);
        if (d === '\\') {
          j += 2;
          continue;
        }
        if (d === c) break;
        if (d === '\n' && c !== '`') break;
        j++;
      }
      const stop = Math.min(j + 1, n);
      longest = Math.max(longest, stop - i - 2);
      out += src.slice(i, stop);
      // Keep the quotes (string timers are detected by them) and blank the contents.
      blank +=
        c +
        src.slice(i + 1, Math.max(i + 1, stop - 1)).replace(/[^\n]/g, ' ') +
        (stop - i >= 2 ? src.charAt(stop - 1) : '');
      i = stop;
    } else {
      out += c;
      blank += c;
      i++;
    }
  }
  return { code: out, codeNoStrings: blank, longestString: longest };
}

/** Count matches of a global (g) regular expression literal. */
function countMatches(re: RegExp, text: string): number {
  re.lastIndex = 0;
  let count = 0;
  while (re.exec(text) !== null) count++;
  return count;
}

/** Literal URL: the static prefix of a string or template literal; undefined when it starts with an expression. */
function literalUrl(raw: string): string | undefined {
  const cut = raw.indexOf('${');
  const s = cut >= 0 ? raw.slice(0, cut) : raw;
  if (!s.trim()) return undefined;
  return s;
}

function collect(
  code: string,
  re: RegExp,
  role: ReferenceRole,
  api: string,
  urls: IScriptUrlReference[],
  urlGroup: number
): number {
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  let found = 0;
  while ((m = re.exec(code)) !== null) {
    const url = literalUrl(m[urlGroup]);
    if (url !== undefined) {
      urls.push({ ref: url, role, api });
      found++;
    }
  }
  return found;
}

/** Scan JavaScript source text for network calls, dynamic code and storage use. */
export function scanScriptText(source: string): IScriptScanResult {
  const stripped = stripJsComments(source);
  const code = stripped.code;
  // Keyword counts use the text with string contents blanked, so the word eval inside a string is not a call.
  const bare = stripped.codeNoStrings;
  const urls: IScriptUrlReference[] = [];

  // --- network calls ---
  const fetchCalls = countMatches(/(^|[^\w$.])(?:(?:window|self|globalThis)\.)?fetch\s*\(/g, bare);
  const fetchLits = collect(
    code,
    /(?:^|[^\w$.])(?:(?:window|self|globalThis)\.)?fetch\s*\(\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g,
    'fetch',
    'fetch',
    urls,
    2
  );

  const beaconCalls = countMatches(/navigator\.sendBeacon\s*\(/g, bare);
  const beaconLits = collect(
    code,
    /navigator\.sendBeacon\s*\(\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g,
    'fetch',
    'navigator.sendBeacon',
    urls,
    2
  );

  const xhrNew = countMatches(/new\s+XMLHttpRequest\b/g, bare);
  const xhrOpenLits = collect(
    code,
    /\.open\s*\(\s*(['"`])[A-Za-z]+\1\s*,\s*(['"`])((?:(?!\2)[^\\\n]|\\.)*)\2/g,
    'xhr',
    'XMLHttpRequest',
    urls,
    3
  );
  const jqCalls = countMatches(/(?:\$|jQuery)\.(?:ajax|get|getJSON|post|getScript)\s*\(/g, bare);
  const jqLits = collect(
    code,
    /(?:\$|jQuery)\.(?:ajax|get|getJSON|post|getScript)\s*\(\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g,
    'xhr',
    'jQuery',
    urls,
    2
  );
  const axiosCalls = countMatches(/\baxios(?:\.(?:get|post|put|delete|patch|request))?\s*\(/g, bare);
  const axiosLits = collect(
    code,
    /\baxios(?:\.(?:get|post|put|delete|patch|request))?\s*\(\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g,
    'xhr',
    'axios',
    urls,
    2
  );

  const wsCalls = countMatches(/new\s+(?:WebSocket|EventSource)\s*\(/g, bare);
  const wsLits =
    collect(
      code,
      /new\s+WebSocket\s*\(\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g,
      'websocket',
      'WebSocket',
      urls,
      2
    ) +
    collect(
      code,
      /new\s+EventSource\s*\(\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g,
      'websocket',
      'EventSource',
      urls,
      2
    );

  // --- module and worker loading (dependencies only) ---
  collect(code, /\bimport\s*\(\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g, 'script', 'import()', urls, 2);
  collect(
    code,
    /\bimport\s+[\w${}*,\s]*?\bfrom\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g,
    'script',
    'import',
    urls,
    2
  );
  collect(code, /\bimport\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g, 'script', 'import', urls, 2);
  const isRe = /\bimportScripts\s*\(([^)]*)\)/g;
  let m: RegExpExecArray | null;
  while ((m = isRe.exec(code)) !== null) {
    const strRe = /(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g;
    let s: RegExpExecArray | null;
    while ((s = strRe.exec(m[1])) !== null) {
      const url = literalUrl(s[2]);
      if (url !== undefined) urls.push({ ref: url, role: 'script', api: 'importScripts' });
    }
  }

  // SharePoint JSOM and the cross-domain RequestExecutor make network calls with no readable address.
  const jsomCalls =
    countMatches(/\.executeQueryAsync\s*\(/g, bare) + countMatches(/\bnew\s+SP\.RequestExecutor\b/g, bare);

  const xhrCalls = Math.max(xhrNew, xhrOpenLits) + jqCalls + axiosCalls + jsomCalls;
  const unresolved =
    Math.max(0, fetchCalls - fetchLits) +
    Math.max(0, beaconCalls - beaconLits) +
    Math.max(0, xhrNew - xhrOpenLits) +
    Math.max(0, jqCalls - jqLits) +
    Math.max(0, axiosCalls - axiosLits) +
    Math.max(0, wsCalls - wsLits) +
    jsomCalls;

  return {
    urls,
    counts: {
      fetch: fetchCalls,
      xhr: xhrCalls,
      websocket: wsCalls,
      beacon: beaconCalls,
      unresolvedCalls: unresolved,
      eval: countMatches(/(^|[^\w$.])(?:(?:window|self|globalThis)\.)?eval\s*\(/g, bare),
      stringTimers: countMatches(/\bset(?:Timeout|Interval)\s*\(\s*['"`]/g, bare),
      newFunction: countMatches(/\bnew\s+Function\s*\(/g, bare),
      documentWrite: countMatches(/\bdocument\.write(?:ln)?\s*\(/g, bare),
      localStorage: countMatches(/\blocalStorage\b/g, code),
      sessionStorage: countMatches(/\bsessionStorage\b/g, code),
      indexedDb: countMatches(/\bindexedDB\b/g, code),
      cookie: countMatches(/\bdocument\.cookie\b/g, code),
      worker:
        countMatches(/\bnew\s+(?:Shared)?Worker\s*\(/g, bare) +
        countMatches(/\bnavigator\.serviceWorker\.register\s*\(/g, bare) +
        countMatches(/(^|[^\w$.])importScripts\s*\(/g, bare),
      navigation:
        countMatches(/\b(?:window|self|globalThis)\.open\s*\(/g, bare) +
        countMatches(/(^|[^\w$.])(?:window\.)?(?:top|parent)\.location\b/g, bare) +
        countMatches(/\bhistory\.(?:pushState|replaceState)\s*\(/g, bare)
    },
    longestStringLiteral: stripped.longestString
  };
}
