/**
 * T1.4 migration v2: persist the T1.3 mock-assistant marker.
 * The original v1 schema remains unchanged; this migration is additive.
 */
export const V002_ADD_MOCK_FLAG_SQL = `
ALTER TABLE messages
  ADD COLUMN is_mock INTEGER NOT NULL DEFAULT 0 CHECK (is_mock IN (0, 1));
`;
