# THIRD-PARTY NOTICES

Classic to HTML Pages bundles the following third-party component unmodified. Other runtime dependencies (React, Fluent UI, SPFx packages) are listed in package.json under their own licences.

## axe-core 4.14.1
- Licence: Mozilla Public License 2.0 (MPL-2.0). Full text: https://mozilla.org/MPL/2.0/ and `node_modules/axe-core/LICENSE`.
- Copyright (c) 2015 - 2026 Deque Systems, Inc.
- Source Code Form (MPL-2.0 section 3.2(a)): https://github.com/dequelabs/axe-core/tree/v4.14.1 (unmodified; the npm package `axe-core@4.14.1` is the exact source used).
- axe-core itself includes MIT-licensed components listed in `node_modules/axe-core/LICENSE-3RD-PARTY.txt`.
- How it is used: `scripts/dev/generate-axe-source.js` copies `axe.min.js`, with its copyright banner, into a git-ignored TypeScript string at build time. The string is loaded lazily and injected only into the sandboxed audit frame of the HTML Toolkit (DECISIONS D-039, D-040). Our own files remain under the project's terms (MPL-2.0 copyleft is file-level).
