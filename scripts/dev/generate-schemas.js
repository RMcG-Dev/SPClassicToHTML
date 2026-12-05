/* Generates JSON schemas in src/contracts/schemas from the TypeScript contracts.
 * Run: npm run schemas. A test checks the committed schemas are current. */
const fs = require('fs');
const path = require('path');
const { createGenerator } = require('ts-json-schema-generator');

const TYPES = {
  ScanRun: 'IScanRun',
  SiteCoverage: 'ISiteCoverage',
  ClassicPageFinding: 'IClassicPageFinding',
  PublishingSiteFinding: 'IPublishingSiteFinding',
  ScriptCustomisationFinding: 'IScriptCustomisationFinding',
  HtmlPageFinding: 'IHtmlPageFinding',
  ExternalDependency: 'IExternalDependency',
  WorkItem: 'IWorkItem',
  RateCard: 'IRateCard',
  ConversionPlan: 'IConversionPlan',
  AssessmentResult: 'IAssessmentResult',
  // Contracts 2.0 (Round 2)
  ConversionRun: 'IConversionRun',
  DryRunDiff: 'IDryRunDiff',
  RollbackManifest: 'IRollbackManifest',
  RedirectMap: 'IRedirectMap',
  ReconciliationResult: 'IReconciliationResult',
  WriteOperation: 'IWriteOperation',
  ThemeTokens: 'IThemeTokens',
  HtmlCheckReport: 'IHtmlCheckReport',
  HtmlStarterFile: 'IHtmlStarterFile',
  TemplateParameters: 'ITemplateParameters'
};

function generate() {
  const out = {};
  for (const [name, type] of Object.entries(TYPES)) {
    const schema = createGenerator({
      path: path.join(__dirname, '../../src/contracts/index.ts'),
      tsconfig: path.join(__dirname, '../../tsconfig.test.json'),
      type,
      expose: 'export',
      topRef: true,
      skipTypeCheck: true,
      additionalProperties: false
    }).createSchema(type);
    schema.$id = 'https://schemas.local/classic-to-html-pages/v1/' + name + '.schema.json';
    out[name] = JSON.stringify(schema, null, 2) + '\n';
  }
  return out;
}

module.exports = { generate, TYPES };

if (require.main === module) {
  const dir = path.join(__dirname, '../../src/contracts/schemas');
  fs.mkdirSync(dir, { recursive: true });
  const out = generate();
  for (const [name, text] of Object.entries(out)) {
    fs.writeFileSync(path.join(dir, name + '.schema.json'), text);
  }
  console.log('Wrote ' + Object.keys(out).length + ' schemas to ' + dir);
}
