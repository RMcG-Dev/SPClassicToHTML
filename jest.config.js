/**
 * Jest configuration for engine, contract, UI and security tests (D-004).
 * Tests live under tests/ so they never ship in the SPFx bundle.
 * jsdom supplies DOMParser, which the engine uses for inert HTML parsing.
 */
module.exports = {
  testEnvironment: 'jsdom',
  globalSetup: '<rootDir>/tests/support/globalSetup.js',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.test.json', diagnostics: { warnOnly: false } }]
  },
  moduleNameMapper: {
    '\\.(scss|css)$': '<rootDir>/tests/support/styleMock.js',
    '^@microsoft/sp-http$': '<rootDir>/tests/support/spHttpMock.js',
    '^ClassicToHtmlPagesWebPartStrings$': '<rootDir>/src/webparts/classicToHtmlPages/loc/en-us.js'
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'json'],
  collectCoverageFrom: ['src/engine/**/*.ts', 'src/contracts/**/*.ts']
};
