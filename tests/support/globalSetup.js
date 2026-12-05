// Generates git-ignored build inputs before the test run (axe-core source string, D-039).
module.exports = async () => {
  require('../../scripts/dev/generate-axe-source.js').generate();
};
