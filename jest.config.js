module.exports = {
  preset: 'jest-expo',
  testPathIgnorePatterns: [
    '/node_modules/',
    '/tools/',
    '/docs/',
    '/deliverables/',
    '/scripts/',
    '/.workbuddy/',
    '/jme-backups/',
    '/.expo/',
    '/dist/',
  ],
  // Local agent state and backup snapshots contain their own package.json;
  // without this Jest reports a haste module naming collision with the repo.
  modulePathIgnorePatterns: [
    '<rootDir>/.workbuddy/',
    '<rootDir>/jme-backups/',
    '<rootDir>/dist/',
  ],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/types/**',
  ],
};
