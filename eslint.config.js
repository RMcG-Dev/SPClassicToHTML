const spfxProfile = require('@microsoft/eslint-config-spfx/lib/flat-profiles/react');

module.exports = [
  { ignores: ['src/ui/toolkit/axe/axeSource.generated.ts'] },
  ...spfxProfile,
  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    languageOptions: {
      parserOptions: {
        tsconfigRootDir: __dirname,
        project: './tsconfig.json'
      }
    }
  },
  {
    files: ['tests/**/*.ts', 'tests/**/*.tsx', 'fixtures/**/*.ts'],
    languageOptions: {
      parserOptions: {
        tsconfigRootDir: __dirname,
        project: './tsconfig.test.json'
      }
    }
  },
  {
    // A6: no eval or dynamic code anywhere in shipped source.
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error'
    }
  }
];
