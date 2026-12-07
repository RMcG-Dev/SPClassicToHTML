/**
 * Library and host configuration for the HTML page analyser (WS-C; corrected in Round 3, WS-Q).
 *
 * Platform contract (SharePoint /_html guidance, FINDINGS F-02 and F-10): HTML pages render in
 * `<iframe sandbox="allow-scripts">` under a Content Security Policy with `default-src 'none'`,
 * `script-src 'unsafe-inline' 'unsafe-eval'`, `style-src 'unsafe-inline'`, `img-src`/`font-src`/`media-src`
 * `data: blob:` and `connect-src 'none'`. No external URL of any kind loads: not a public CDN, not a
 * Microsoft CDN and not this tenant. Libraries are available only BY NAME through a
 * `<script type="application/json" class="ka-lib-manifest">` block; the host injects pinned bytes inline.
 *
 * Nothing in this file allows a URL. The host lists are used only to word reasons ("a Microsoft CDN",
 * "a public CDN"); the library patterns recognise a library loaded by URL so the reason can name the
 * ka-lib-manifest entry to use instead.
 */

/** Names accepted in a ka-lib-manifest (exact, lower case; versions are ignored by the host). */
export const KA_LIB_NAMES: ReadonlyArray<string> = [
  'babylon',
  'chart.js',
  'd3',
  'topojson-client',
  'world-countries-110m',
  'us-counties-10m',
  '@floating-ui/core',
  '@floating-ui/dom',
  'lucide',
  'gsap',
  'mermaid',
  'react',
  'fluentui'
];

/** At most this many ka-lib-manifest entries per page. */
export const KA_LIB_MAX_ENTRIES = 6;
/** At most this many ka-livedata-manifest items per page (union of all blocks); over it, ALL results are dropped. */
export const KA_LIVEDATA_MAX_ITEMS = 32;

export function isKnownKaLibName(name: string): boolean {
  return KA_LIB_NAMES.indexOf(name) >= 0;
}

/**
 * Microsoft-owned CDN hosts. Used ONLY to word reasons: a reference to these hosts is blocked like any
 * other URL. (Round 1 treated them as an allowed "Microsoft-managed CDN"; the platform has no such CDN.)
 */
export const MICROSOFT_CDN_HOSTS: ReadonlyArray<string> = [
  'res.cdn.office.net',
  'res-1.cdn.office.net',
  'static2.sharepointonline.com',
  'appsforoffice.microsoft.com',
  'ajax.aspnetcdn.com'
];

/** Well-known public CDNs. Used only to word reasons; classification does not depend on it. */
export const PUBLIC_CDN_HOSTS: ReadonlyArray<string> = [
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'code.jquery.com',
  'ajax.googleapis.com',
  'stackpath.bootstrapcdn.com',
  'maxcdn.bootstrapcdn.com',
  'esm.sh',
  'cdn.skypack.dev',
  'cdn.babylonjs.com'
];

export interface ILibraryPattern {
  /** Normalised library name reported in IExternalDependency.library. */
  name: string;
  /** True when SharePoint provides the library to HTML pages by name (ka-lib-manifest). */
  supported: boolean;
  /** The ka-lib-manifest name to declare instead of the URL (supported libraries only). */
  manifestName?: string;
  /** Tested against the lower-cased URL path (no query or hash). */
  patterns: RegExp[];
}

/**
 * Library detection by file name / path. Order matters: more specific names first (Fluent UI, whose paths
 * contain /react/, before react-dom, and react-dom before react).
 */
export const LIBRARY_PATTERNS: ReadonlyArray<ILibraryPattern> = [
  {
    name: 'chart.js',
    supported: true,
    manifestName: 'chart.js',
    patterns: [/\/chart\.js(@[^\/]*)?\//, /\/chart(\.umd|\.bundle|\.esm)?(\.min)?\.m?js$/]
  },
  {
    name: 'mermaid',
    supported: true,
    manifestName: 'mermaid',
    patterns: [/\/mermaid(@[^\/]*)?\//, /\/mermaid(\.esm|\.core)?(\.min)?\.m?js$/]
  },
  {
    name: 'fluent-ui',
    supported: true,
    manifestName: 'fluentui',
    patterns: [
      /\/@fluentui\//,
      /\/fluentui[^\/]*\//,
      /\/fluent(ui)?[-.\w]*\.(m?js|css)$/,
      /\/office-ui-fabric[^\/]*\//,
      /\/fabric(\.min)?\.css$/
    ]
  },
  {
    name: 'react-dom',
    supported: true,
    manifestName: 'react',
    patterns: [/\/react-dom(@[^\/]*)?\//, /\/react-dom(\.production|\.development)?(\.min)?\.m?js$/]
  },
  {
    name: 'react',
    supported: true,
    manifestName: 'react',
    patterns: [/\/react(@[^\/]*)?\//, /\/react(\.production|\.development)?(\.min)?\.m?js$/]
  },
  {
    name: 'babylon.js',
    supported: true,
    manifestName: 'babylon',
    patterns: [/\/babylonjs(@[^\/]*)?\//, /\/babylon(\.max|\.min)?\.js$/, /\/babylon\.[\w.-]*\.js$/]
  },
  {
    name: 'd3',
    supported: true,
    manifestName: 'd3',
    patterns: [/\/d3(@[^\/]*)?\//, /\/d3(\.v\d+)?(\.min)?\.js$/]
  },
  {
    name: 'topojson-client',
    supported: true,
    manifestName: 'topojson-client',
    patterns: [/\/topojson(-client)?(@[^\/]*)?\//, /\/topojson(-client)?(\.min)?\.js$/]
  },
  {
    name: '@floating-ui/dom',
    supported: true,
    manifestName: '@floating-ui/dom',
    patterns: [/\/@floating-ui\/dom(@[^\/]*)?\//, /\/floating-ui\.dom(\.umd)?(\.min)?\.m?js$/]
  },
  {
    name: '@floating-ui/core',
    supported: true,
    manifestName: '@floating-ui/core',
    patterns: [/\/@floating-ui\/core(@[^\/]*)?\//, /\/floating-ui\.core(\.umd)?(\.min)?\.m?js$/]
  },
  {
    name: 'lucide',
    supported: true,
    manifestName: 'lucide',
    patterns: [/\/lucide(@[^\/]*)?\//, /\/lucide(\.min)?\.js$/]
  },
  {
    name: 'gsap',
    supported: true,
    manifestName: 'gsap',
    patterns: [/\/gsap(@[^\/]*)?\//, /\/gsap(\.min)?\.js$/]
  },
  // Common libraries that SharePoint does NOT provide; named only to make reasons clearer.
  { name: 'jquery', supported: false, patterns: [/\/jquery(@[^\/]*)?\//, /\/jquery([-.][\w.]*)?\.js$/] },
  {
    name: 'bootstrap',
    supported: false,
    patterns: [/\/bootstrap(@[^\/]*)?\//, /\/bootstrap([-.][\w.]*)?\.(js|css)$/]
  },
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
  /** The ka-lib-manifest name to declare instead (supported libraries only). */
  manifestName?: string;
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
        const match: ILibraryMatch = { name: lib.name, supported: lib.supported, version: v ? v[1] : undefined };
        if (lib.manifestName) match.manifestName = lib.manifestName;
        return match;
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
