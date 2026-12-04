/**
 * CDN configuration for the HTML page analyser (WS-C).
 *
 * PLACEHOLDER - UNVERIFIED (FINDINGS F-02). Microsoft states that HTML pages support only
 * Chart.js, Mermaid, React (and ReactDOM), Fluent UI and Babylon.js "from a Microsoft-managed CDN",
 * but it does not publish the CDN host names or URL patterns. The host list below is a conservative
 * placeholder of Microsoft-owned hosts. It must be confirmed on a live tenant (LIVE-RUN-COMMANDS
 * step L-6) and edited here; nothing else in the analyser needs to change.
 *
 * Rules applied by the analyser:
 *  - 'microsoft-cdn-supported' only when BOTH the host is in MICROSOFT_CDN_HOSTS AND the file is
 *    recognised as one of the five supported libraries.
 *  - The same library on any other host (for example cdnjs, jsDelivr, unpkg) is 'blocked-other', with a
 *    reason suggesting the Microsoft-managed CDN build.
 */

/** Microsoft-owned hosts treated as the Microsoft-managed CDN. PLACEHOLDER, see the file header. */
export const MICROSOFT_CDN_HOSTS: ReadonlyArray<string> = [
  'res.cdn.office.net',
  'res-1.cdn.office.net',
  'static2.sharepointonline.com',
  'appsforoffice.microsoft.com'
];

/**
 * Well-known public CDNs. Used only to word reasons ("public CDN"); classification does not depend on it.
 * ajax.aspnetcdn.com is Microsoft-operated but is a general-purpose public CDN, not the HTML pages CDN.
 */
export const PUBLIC_CDN_HOSTS: ReadonlyArray<string> = [
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'code.jquery.com',
  'ajax.googleapis.com',
  'ajax.aspnetcdn.com',
  'stackpath.bootstrapcdn.com',
  'maxcdn.bootstrapcdn.com',
  'esm.sh',
  'cdn.skypack.dev',
  'cdn.babylonjs.com'
];

export interface ILibraryPattern {
  /** Normalised library name reported in IExternalDependency.library. */
  name: string;
  /** True for the five libraries Microsoft supports in HTML pages (F-02). */
  supported: boolean;
  /** Tested against the lower-cased URL path (no query or hash). */
  patterns: RegExp[];
}

/** Library detection by file name / path. Order matters: more specific names first (react-dom before react). */
export const LIBRARY_PATTERNS: ReadonlyArray<ILibraryPattern> = [
  {
    name: 'chart.js',
    supported: true,
    patterns: [/\/chart\.js(@[^\/]*)?\//, /\/chart(\.umd|\.bundle|\.esm)?(\.min)?\.m?js$/]
  },
  {
    name: 'mermaid',
    supported: true,
    patterns: [/\/mermaid(@[^\/]*)?\//, /\/mermaid(\.esm|\.core)?(\.min)?\.m?js$/]
  },
  {
    name: 'react-dom',
    supported: true,
    patterns: [/\/react-dom(@[^\/]*)?\//, /\/react-dom(\.production|\.development)?(\.min)?\.m?js$/]
  },
  {
    name: 'react',
    supported: true,
    patterns: [/\/react(@[^\/]*)?\//, /\/react(\.production|\.development)?(\.min)?\.m?js$/]
  },
  {
    name: 'fluent-ui',
    supported: true,
    patterns: [
      /\/@fluentui\//,
      /\/fluentui[^\/]*\//,
      /\/fluent(ui)?[-.\w]*\.(m?js|css)$/,
      /\/office-ui-fabric[^\/]*\//,
      /\/fabric(\.min)?\.css$/
    ]
  },
  {
    name: 'babylon.js',
    supported: true,
    patterns: [/\/babylonjs(@[^\/]*)?\//, /\/babylon(\.max|\.min)?\.js$/, /\/babylon\.[\w.-]*\.js$/]
  },
  // Common libraries that are NOT supported in HTML pages; named only to make reasons clearer.
  { name: 'jquery', supported: false, patterns: [/\/jquery(@[^\/]*)?\//, /\/jquery([-.][\w.]*)?\.js$/] },
  {
    name: 'bootstrap',
    supported: false,
    patterns: [/\/bootstrap(@[^\/]*)?\//, /\/bootstrap([-.][\w.]*)?\.(js|css)$/]
  },
  { name: 'd3', supported: false, patterns: [/\/d3(@[^\/]*)?\//, /\/d3(\.v\d+)?(\.min)?\.js$/] },
  { name: 'lodash', supported: false, patterns: [/\/lodash(@[^\/]*)?\//, /\/lodash(\.min)?\.js$/] },
  { name: 'moment', supported: false, patterns: [/\/moment(@[^\/]*)?\//, /\/moment(\.min)?\.js$/] },
  {
    name: 'vue',
    supported: false,
    patterns: [/\/vue(@[^\/]*)?\//, /\/vue(\.global|\.runtime)?(\.prod)?(\.min)?\.js$/]
  },
  { name: 'angular', supported: false, patterns: [/\/angular(js)?(@[^\/]*)?\//, /\/angular(\.min)?\.js$/] },
  { name: 'font-awesome', supported: false, patterns: [/font-?awesome/] }
];

export interface ILibraryMatch {
  name: string;
  supported: boolean;
  /** Version when it can be read from the path (name@1.2.3 or /1.2.3/). */
  version?: string;
}

/** Recognise a library from a URL path. Pure string matching on untrusted input; never fetches anything. */
export function detectLibrary(pathname: string): ILibraryMatch | undefined {
  const p = pathname.toLowerCase();
  for (let i = 0; i < LIBRARY_PATTERNS.length; i++) {
    const lib = LIBRARY_PATTERNS[i];
    for (let j = 0; j < lib.patterns.length; j++) {
      if (lib.patterns[j].test(p)) {
        const v =
          /@(\d+(?:\.\d+){0,2})/.exec(p) ||
          /\/v?(\d+\.\d+(?:\.\d+)?)\//.exec(p) ||
          /[-.]v?(\d+\.\d+(?:\.\d+)?)(?:\.min|\.slim\.min|\.slim)?\.m?js$/.exec(p);
        return { name: lib.name, supported: lib.supported, version: v ? v[1] : undefined };
      }
    }
  }
  return undefined;
}

export function isMicrosoftCdnHost(host: string): boolean {
  return MICROSOFT_CDN_HOSTS.indexOf(host.toLowerCase()) >= 0;
}

export function isPublicCdnHost(host: string): boolean {
  return PUBLIC_CDN_HOSTS.indexOf(host.toLowerCase()) >= 0;
}
