/**
 * @jest-environment node
 */
import * as fs from 'fs';
import * as path from 'path';
import Ajv from 'ajv';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { generate } = require('../../scripts/dev/generate-schemas.js');

const dir = path.join(__dirname, '../../src/contracts/schemas');

describe('contract JSON schemas', () => {
  const generated: Record<string, string> = generate();

  it.each(Object.keys(generated))('%s.schema.json is committed and current', (name) => {
    // Compare line content, not line endings: a Windows checkout (core.autocrlf) may hold CRLF.
    const committed = fs.readFileSync(path.join(dir, name + '.schema.json'), 'utf8').replace(/\r\n/g, '\n');
    expect(committed).toBe(generated[name].replace(/\r\n/g, '\n'));
  });

  it.each(Object.keys(generated))('%s.schema.json compiles under Ajv', (name) => {
    const ajv = new Ajv({ strict: false, allErrors: true });
    expect(() => ajv.compile(JSON.parse(generated[name]))).not.toThrow();
  });
});
