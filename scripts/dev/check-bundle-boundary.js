/* F4 bundle boundary check, run after `heft package-solution` (npm run build) and by tests when dist/ exists.
 * The web part's entry bundle (the Round 1 path) must not contain the write-module marker; write code
 * may only appear in lazily loaded chunks (c2h-write-engine, c2h-convert-ui, c2h-toolkit-publish). */
const fs = require('fs');
const path = require('path');

const MARKER = 'c2h-write-module-7e1f';
const LAZY_CHUNK = /c2h-(write-engine|convert-ui|toolkit-publish)/i;

function checkBundleBoundary(distDir) {
  const files = fs.existsSync(distDir) ? fs.readdirSync(distDir).filter((f) => f.endsWith('.js')) : [];
  const entryFiles = files.filter((f) => /classic-to-html-pages-web-part/i.test(f) && !LAZY_CHUNK.test(f));
  const entryOffenders = entryFiles.filter((f) => fs.readFileSync(path.join(distDir, f), 'utf8').indexOf(MARKER) >= 0);
  const lazyWithMarker = files.filter((f) => LAZY_CHUNK.test(f) && fs.readFileSync(path.join(distDir, f), 'utf8').indexOf(MARKER) >= 0);
  const otherWithMarker = files.filter(
    (f) => !LAZY_CHUNK.test(f) && entryFiles.indexOf(f) < 0 && fs.readFileSync(path.join(distDir, f), 'utf8').indexOf(MARKER) >= 0
  );
  return { files, entryFiles, entryOffenders, lazyWithMarker, otherWithMarker };
}

module.exports = { checkBundleBoundary, MARKER };

if (require.main === module) {
  const dist = path.join(__dirname, '../../dist');
  const r = checkBundleBoundary(dist);
  console.log('Entry bundles: ' + r.entryFiles.join(', '));
  console.log('Lazy write chunks containing the marker: ' + (r.lazyWithMarker.join(', ') || '(none)'));
  if (!r.entryFiles.length) {
    console.error('No entry bundle found in dist/. Run the build first.');
    process.exit(1);
  }
  if (r.entryOffenders.length || r.otherWithMarker.length) {
    console.error('Write code reached a non-lazy bundle: ' + r.entryOffenders.concat(r.otherWithMarker).join(', '));
    process.exit(1);
  }
  console.log('Bundle boundary OK: no write code in the Round 1 bundle path.');
}
