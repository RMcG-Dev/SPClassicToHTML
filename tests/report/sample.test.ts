import * as fs from 'fs';
import { buildSampleAssessment } from '../../fixtures/report/buildSample';
import { writeJsonReport } from '../../src/engine/report';
import { SAMPLE_PATH, loadSample, schemaValidator } from './helpers';

describe('sample assessment fixture', () => {
  const built = buildSampleAssessment();

  if (process.env.WRITE_SAMPLE === '1') {
    it('writes fixtures/report/sample-assessment.json', () => {
      fs.writeFileSync(SAMPLE_PATH, writeJsonReport(built) + '\n', 'utf8');
    });
    return;
  }

  it('matches the committed JSON fixture (regenerate with WRITE_SAMPLE=1)', () => {
    expect(loadSample()).toEqual(JSON.parse(JSON.stringify(built)));
  });

  it('validates against AssessmentResult.schema.json', () => {
    const v = schemaValidator('AssessmentResult')(loadSample());
    expect(v.errors).toBe('');
    expect(v.valid).toBe(true);
  });

  it('covers every disposition, script profile, risk and coverage status the reports need', () => {
    const s = loadSample();
    const dispositions = new Set(s.workItems.map((w) => w.disposition));
    ['AutoConvert', 'AssistedConvert', 'RebuildSPFx', 'HtmlPageCandidate', 'Retire', 'ManualReview'].forEach(
      (d) => expect(dispositions.has(d as never)).toBe(true)
    );
    const profiles = new Set(s.scriptCustomisations.map((x) => x.profile.kind));
    [
      'static-presentational',
      'sharepoint-data',
      'external-service',
      'third-party-library',
      'unknown'
    ].forEach((k) => expect(profiles.has(k as never)).toBe(true));
    expect(s.htmlPages.map((h) => h.risk).sort()).toEqual(['high', 'low', 'medium']);
    const statuses = s.run.sites.map((x) => x.status);
    expect(statuses).toEqual(expect.arrayContaining(['scanned', 'partial', 'access-denied']));
    const types = new Set(s.classicPages.map((p) => p.pageType));
    ['WikiPage', 'WebPartPage', 'PublishingPage', 'BlogPage', 'AspxPage'].forEach((t) =>
      expect(types.has(t as never)).toBe(true)
    );
    const planValidator = schemaValidator('ConversionPlan');
    s.conversionPlans.forEach((p) => expect(planValidator(p).errors).toBe(''));
  });
});
