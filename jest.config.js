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
    // Agent worktrees are full checkouts of this repo. Without this, running
    // Jest from the repo root also executes every worktree's copy of the suite
    // (3x the tests, and the stale ones fail against the root's mocks).
    // Must be <rootDir>-anchored: an absolute `/.agents/` fragment also matches
    // when Jest itself runs *inside* a worktree (its own path contains .agents),
    // which silently discovered zero tests there.
    '<rootDir>/.agents/',
  ],
  // Local agent state and backup snapshots contain their own package.json;
  // without this Jest reports a haste module naming collision with the repo.
  modulePathIgnorePatterns: [
    '<rootDir>/.workbuddy/',
    '<rootDir>/jme-backups/',
    '<rootDir>/dist/',
    '<rootDir>/.agents/',
  ],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/types/**',
  ],
};
