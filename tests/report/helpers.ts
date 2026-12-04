import * as fs from 'fs';
import * as path from 'path';
import Ajv from 'ajv';
import type { IAssessmentResult } from '../../src/contracts';

export const SAMPLE_PATH = path.join(__dirname, '../../fixtures/report/sample-assessment.json');
const SCHEMA_DIR = path.join(__dirname, '../../src/contracts/schemas');

export function loadSample(): IAssessmentResult {
  return JSON.parse(fs.readFileSync(SAMPLE_PATH, 'utf8')) as IAssessmentResult;
}

export function schemaValidator(name: string): (data: unknown) => { valid: boolean; errors: string } {
  const ajv = new Ajv({ strict: false, allErrors: true });
  const validate = ajv.compile(
    JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, name + '.schema.json'), 'utf8'))
  );
  return (data: unknown) => {
    const valid = validate(data) as boolean;
    return { valid, errors: valid ? '' : ajv.errorsText(validate.errors) };
  };
}

/** Minimal RFC 4180 parser for tests: returns rows of cells (BOM removed). */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  let quoted = false;
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell === '') {
      quoted = true;
      i++;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
      i++;
    } else if (ch === '\r' && src[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 2;
    } else {
      cell += ch;
      i++;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
