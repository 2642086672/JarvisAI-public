// T1.8 migration: model metadata provenance and user-override protection.
// Every synced field carries a source/status; existing models and prices are
// marked user_modified so the first metadata sync can never overwrite them.
export const V005_MODEL_METADATA_SQL = String.raw`
ALTER TABLE models
  ADD COLUMN supports_images INTEGER NOT NULL DEFAULT 0
  CHECK (supports_images IN (0,1));
ALTER TABLE models
  ADD COLUMN supports_tools INTEGER NOT NULL DEFAULT 0
  CHECK (supports_tools IN (0,1));
ALTER TABLE models ADD COLUMN reasoning_options_json TEXT;
ALTER TABLE models ADD COLUMN default_thinking_level TEXT;
ALTER TABLE models ADD COLUMN metadata_source TEXT;
ALTER TABLE models ADD COLUMN metadata_updated_at INTEGER;
ALTER TABLE models ADD COLUMN metadata_verified_at INTEGER;
ALTER TABLE models ADD COLUMN context_status TEXT;
ALTER TABLE models ADD COLUMN reasoning_status TEXT;
ALTER TABLE models
  ADD COLUMN is_user_modified INTEGER NOT NULL DEFAULT 0
  CHECK (is_user_modified IN (0,1));
ALTER TABLE models ADD COLUMN metadata_note TEXT;

ALTER TABLE model_prices ADD COLUMN cache_write_price_per_mtok REAL;
ALTER TABLE model_prices ADD COLUMN price_source TEXT;
ALTER TABLE model_prices ADD COLUMN price_status TEXT;

-- 既有模型与价格都是用户手工录入：标记为用户定义，首次同步不得覆盖。
UPDATE models
SET is_user_modified = 1,
    metadata_source = COALESCE(metadata_source, 'user'),
    context_status = COALESCE(context_status, 'user_defined'),
    reasoning_status = COALESCE(reasoning_status, 'unknown');

UPDATE model_prices
SET price_source = COALESCE(price_source, source_type),
    price_status = COALESCE(price_status, 'user_defined');

PRAGMA user_version = 5;
`;
