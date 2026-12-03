// Generated from docs/spec/schema/v1_init.sql. Do not edit by hand.
export const V001_INIT_SQL = String.raw`
-- =====================================================================
-- JarvisAI V1.0 数据库结构 v1（草案，P2 冻结前可修订）
-- 对应文档：docs/spec/03-数据库设计.md
-- 执行方式：由迁移器在一个事务内执行。本文件不包含 PRAGMA foreign_keys /
--           journal_mode（连接级设置由代码完成）。文件末尾写入 user_version = 1。
--
-- 全局约定
--   * 主键 id：TEXT，UUID v4（expo-crypto randomUUID）。memories 额外使用 rid 作为 FTS 行号。
--   * 时间：INTEGER，Unix 毫秒（UTC）。
--   * 金额：INTEGER，micro-CNY（1 元 = 1000000）。单价 REAL，单位 “每 100 万 token 的原币种金额”。
--   * 布尔：INTEGER 0/1。枚举：TEXT + CHECK。
--   * 本库任何表都不保存 API Key、Authorization 头、请求体或响应体原文。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 应用设置（键值对，值统一存 TEXT，value_type 决定解析方式）
-- ---------------------------------------------------------------------
CREATE TABLE app_settings (
  setting_key   TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  value_type    TEXT NOT NULL CHECK (value_type IN ('string','integer','real','boolean','json')),
  updated_at    INTEGER NOT NULL
);

-- ---------------------------------------------------------------------
-- 2. 服务商（不含 API Key，Key 存于 SecureStore，键名 jarvisai.apikey.<providers.id>）
--    V1 只支持 openai_chat 协议；Responses API 暂不支持。
--    LongCat、OpenCode Go 等一律用 vendor_preset='custom' 接入，能力逐项配置并验证。
-- ---------------------------------------------------------------------
CREATE TABLE providers (
  id                       TEXT PRIMARY KEY,
  name                     TEXT NOT NULL CHECK (length(trim(name)) > 0),
  vendor_preset            TEXT NOT NULL CHECK (vendor_preset IN ('deepseek','openai','custom')),
  protocol                 TEXT NOT NULL DEFAULT 'openai_chat' CHECK (protocol IN ('openai_chat')),
  base_url                 TEXT NOT NULL CHECK (base_url LIKE 'https://%' OR base_url LIKE 'http://%'),
  chat_completions_path    TEXT NOT NULL DEFAULT '/chat/completions' CHECK (chat_completions_path LIKE '/%'),
  models_path              TEXT NOT NULL DEFAULT '/models' CHECK (models_path LIKE '/%'),
  enabled                  INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  supports_stream          INTEGER NOT NULL DEFAULT 1 CHECK (supports_stream IN (0,1)),
  supports_usage           INTEGER NOT NULL DEFAULT 1 CHECK (supports_usage IN (0,1)),
  supports_stream_usage    INTEGER NOT NULL DEFAULT 0 CHECK (supports_stream_usage IN (0,1)),
  supports_models_endpoint INTEGER NOT NULL DEFAULT 1 CHECK (supports_models_endpoint IN (0,1)),
  peak_schedule_json       TEXT CHECK (peak_schedule_json IS NULL OR json_valid(peak_schedule_json)),
  extra_headers_json       TEXT CHECK (extra_headers_json IS NULL OR json_valid(extra_headers_json)),
  health_status            TEXT NOT NULL DEFAULT 'unknown' CHECK (health_status IN ('unknown','ok','failed')),
  health_checked_at        INTEGER,
  health_latency_ms        INTEGER CHECK (health_latency_ms IS NULL OR health_latency_ms >= 0),
  health_error_code        TEXT,
  sort_order               INTEGER NOT NULL DEFAULT 0,
  created_at               INTEGER NOT NULL,
  updated_at               INTEGER NOT NULL
);
CREATE UNIQUE INDEX ux_providers_name ON providers(name);

-- ---------------------------------------------------------------------
-- 3. 模型（display_name 只给 UI 看；api_model_id 才会发送给服务商）
-- ---------------------------------------------------------------------
CREATE TABLE models (
  id                     TEXT PRIMARY KEY,
  provider_id            TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  api_model_id           TEXT NOT NULL CHECK (length(trim(api_model_id)) > 0),
  display_name           TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  role_tag               TEXT CHECK (role_tag IS NULL OR role_tag IN ('fast','pro','reasoning','review')),
  enabled                INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  context_window_tokens  INTEGER NOT NULL DEFAULT 32768 CHECK (context_window_tokens > 0),
  max_output_tokens      INTEGER NOT NULL DEFAULT 2048 CHECK (max_output_tokens BETWEEN 1 AND 393216),
  max_tokens_field       TEXT NOT NULL DEFAULT 'max_tokens' CHECK (max_tokens_field IN ('max_tokens','max_completion_tokens','omit')),
  thinking_mode          TEXT NOT NULL DEFAULT 'omit' CHECK (thinking_mode IN ('omit','enabled','disabled')),
  supports_temperature   INTEGER NOT NULL DEFAULT 1 CHECK (supports_temperature IN (0,1)),
  first_token_timeout_ms INTEGER NOT NULL DEFAULT 60000 CHECK (first_token_timeout_ms BETWEEN 5000 AND 600000),
  idle_timeout_ms        INTEGER NOT NULL DEFAULT 45000 CHECK (idle_timeout_ms BETWEEN 5000 AND 600000),
  id_source              TEXT NOT NULL DEFAULT 'manual' CHECK (id_source IN ('manual','probed')),
  params_source          TEXT NOT NULL DEFAULT 'manual' CHECK (params_source IN ('manual','probed','preset')),
  created_at             INTEGER NOT NULL,
  updated_at             INTEGER NOT NULL,
  UNIQUE (provider_id, api_model_id)
);
CREATE INDEX ix_models_route ON models(enabled, role_tag);

-- ---------------------------------------------------------------------
-- 4. 价格（版本化，只追加不修改；time_band 支持峰谷价）
-- ---------------------------------------------------------------------
CREATE TABLE model_prices (
  id                       TEXT PRIMARY KEY,
  model_id                 TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  time_band                TEXT NOT NULL DEFAULT 'all_day' CHECK (time_band IN ('all_day','peak','off_peak')),
  currency                 TEXT NOT NULL CHECK (currency IN ('CNY','USD')),
  input_price_per_mtok     REAL NOT NULL CHECK (input_price_per_mtok >= 0),
  cache_hit_price_per_mtok REAL CHECK (cache_hit_price_per_mtok IS NULL OR cache_hit_price_per_mtok >= 0),
  output_price_per_mtok    REAL NOT NULL CHECK (output_price_per_mtok >= 0),
  effective_from           INTEGER NOT NULL,
  source_type              TEXT NOT NULL CHECK (source_type IN ('official_page','manual','imported')),
  source_note              TEXT,
  created_at               INTEGER NOT NULL,
  UNIQUE (model_id, time_band, effective_from)
);

-- ---------------------------------------------------------------------
-- 5. 会话
-- ---------------------------------------------------------------------
CREATE TABLE conversations (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL DEFAULT '新对话' CHECK (length(trim(title)) > 0),
  model_id        TEXT REFERENCES models(id) ON DELETE SET NULL,
  ledger          TEXT NOT NULL DEFAULT 'runtime' CHECK (ledger IN ('runtime','dev')),
  memory_mode     TEXT NOT NULL DEFAULT 'normal' CHECK (memory_mode IN ('normal','off')),
  is_archived     INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1)),
  last_message_at INTEGER,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX ix_conv_list ON conversations(is_archived, updated_at DESC);

-- ---------------------------------------------------------------------
-- 6. 消息（不保存 token 与费用，费用只以 api_usage_logs 为准）
-- ---------------------------------------------------------------------
CREATE TABLE messages (
  id                  TEXT PRIMARY KEY,
  conversation_id     TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  seq                 INTEGER NOT NULL CHECK (seq >= 1),
  role                TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content             TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('streaming','done','stopped','error')),
  model_id            TEXT REFERENCES models(id) ON DELETE SET NULL,
  model_name_snapshot TEXT,
  route_reason        TEXT,
  error_code          TEXT,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  UNIQUE (conversation_id, seq),
  CHECK (role = 'assistant' OR status = 'done')
);

-- ---------------------------------------------------------------------
-- 7. 预算周期（dev = 'once'；runtime = 'YYYY-MM'，月份只允许 01–12）
-- ---------------------------------------------------------------------
CREATE TABLE budget_periods (
  id              TEXT PRIMARY KEY,
  ledger          TEXT NOT NULL CHECK (ledger IN ('dev','runtime')),
  period_key      TEXT NOT NULL,
  period_start_at INTEGER NOT NULL,
  period_end_at   INTEGER,
  total_micro_cny INTEGER NOT NULL CHECK (total_micro_cny > 0),
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  UNIQUE (ledger, period_key),
  CHECK ((ledger = 'dev' AND period_key = 'once')
      OR (ledger = 'runtime'
          AND period_key GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'
          AND CAST(substr(period_key, 6, 2) AS INTEGER) BETWEEN 1 AND 12)),
  CHECK (period_end_at IS NULL OR period_end_at > period_start_at)
);

-- ---------------------------------------------------------------------
-- 8. 调用流水（账本，只追加；会话/消息删除后保留，字段置空）
--    原则：每次尝试一行，不得把多次尝试合并成一行。
--    V1 不自动重试，因此一次用户请求 = 一次尝试 = 一行流水；手动重试视为新请求。
--    attempt_no 保留给未来的协议级重试，V1 恒为 1。
--    手动登记 entry_source='manual'，可作废（voided_at）。
-- ---------------------------------------------------------------------
CREATE TABLE api_usage_logs (
  id                    TEXT PRIMARY KEY,
  created_at            INTEGER NOT NULL,
  period_id             TEXT NOT NULL REFERENCES budget_periods(id) ON DELETE RESTRICT,
  ledger                TEXT NOT NULL CHECK (ledger IN ('dev','runtime')),
  entry_source          TEXT NOT NULL CHECK (entry_source IN ('app','manual')),
  request_status        TEXT NOT NULL CHECK (request_status IN ('success','failed','aborted','interrupted')),
  usage_source          TEXT NOT NULL CHECK (usage_source IN ('provider','estimated','reserved','manual','none')),
  provider_id           TEXT REFERENCES providers(id) ON DELETE SET NULL,
  provider_name         TEXT NOT NULL,
  model_id              TEXT REFERENCES models(id) ON DELETE SET NULL,
  model_name            TEXT NOT NULL,
  api_model_id          TEXT NOT NULL,
  conversation_id       TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  message_id            TEXT REFERENCES messages(id) ON DELETE SET NULL,
  attempt_no            INTEGER NOT NULL DEFAULT 1 CHECK (attempt_no >= 1),
  input_tokens          INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  cached_input_tokens   INTEGER NOT NULL DEFAULT 0 CHECK (cached_input_tokens >= 0),
  output_tokens         INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  original_currency     TEXT NOT NULL CHECK (original_currency IN ('CNY','USD')),
  original_amount_micro INTEGER NOT NULL DEFAULT 0 CHECK (original_amount_micro >= 0),
  fx_usd_cny            REAL CHECK (fx_usd_cny IS NULL OR fx_usd_cny > 0),
  cost_micro_cny        INTEGER NOT NULL DEFAULT 0 CHECK (cost_micro_cny >= 0),
  reserved_micro_cny    INTEGER NOT NULL DEFAULT 0 CHECK (reserved_micro_cny >= 0),
  latency_ms            INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
  note                  TEXT,
  voided_at             INTEGER,
  CHECK ((entry_source = 'manual') = (usage_source = 'manual')),
  CHECK (entry_source = 'app' OR request_status = 'success'),
  CHECK (original_currency = 'CNY' OR fx_usd_cny IS NOT NULL),
  CHECK (voided_at IS NULL OR entry_source = 'manual'),
  CHECK (cached_input_tokens <= input_tokens)
);
CREATE INDEX ix_usage_period ON api_usage_logs(period_id, voided_at);
CREATE INDEX ix_usage_created ON api_usage_logs(created_at DESC);
CREATE INDEX ix_usage_model ON api_usage_logs(model_id, created_at DESC);

-- ---------------------------------------------------------------------
-- 9. 在途预留（请求前写入，结算时删除并写入 api_usage_logs；启动时清理过期行）
-- ---------------------------------------------------------------------
CREATE TABLE budget_reservations (
  id                     TEXT PRIMARY KEY,
  period_id              TEXT NOT NULL REFERENCES budget_periods(id) ON DELETE RESTRICT,
  ledger                 TEXT NOT NULL CHECK (ledger IN ('dev','runtime')),
  provider_id            TEXT REFERENCES providers(id) ON DELETE SET NULL,
  provider_name          TEXT NOT NULL,
  model_id               TEXT REFERENCES models(id) ON DELETE SET NULL,
  model_name             TEXT NOT NULL,
  api_model_id           TEXT NOT NULL,
  conversation_id        TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  price_id               TEXT,
  time_band              TEXT NOT NULL CHECK (time_band IN ('all_day','peak','off_peak')),
  price_currency         TEXT NOT NULL CHECK (price_currency IN ('CNY','USD')),
  input_price_per_mtok   REAL NOT NULL CHECK (input_price_per_mtok >= 0),
  cache_hit_price_per_mtok REAL NOT NULL CHECK (cache_hit_price_per_mtok >= 0),
  output_price_per_mtok  REAL NOT NULL CHECK (output_price_per_mtok >= 0),
  fx_usd_cny             REAL CHECK (fx_usd_cny IS NULL OR fx_usd_cny > 0),
  reserved_micro_cny     INTEGER NOT NULL CHECK (reserved_micro_cny >= 0),
  input_tokens_estimated INTEGER NOT NULL CHECK (input_tokens_estimated >= 0),
  max_output_tokens      INTEGER NOT NULL CHECK (max_output_tokens >= 1),
  attempt_no             INTEGER NOT NULL DEFAULT 1 CHECK (attempt_no >= 1),
  created_at             INTEGER NOT NULL,
  expires_at             INTEGER NOT NULL,
  CHECK (expires_at > created_at),
  CHECK (price_currency = 'CNY' OR fx_usd_cny IS NOT NULL)
);
CREATE INDEX ix_resv_period ON budget_reservations(period_id);
CREATE INDEX ix_resv_expires ON budget_reservations(expires_at);

-- ---------------------------------------------------------------------
-- 10. 临时解除 80% 限制（仅解除路由限制；100% 停止不可解除）
-- ---------------------------------------------------------------------
CREATE TABLE budget_overrides (
  id          TEXT PRIMARY KEY,
  period_id   TEXT NOT NULL REFERENCES budget_periods(id) ON DELETE CASCADE,
  scope       TEXT NOT NULL DEFAULT 'restrict_80' CHECK (scope IN ('restrict_80')),
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  note        TEXT,
  CHECK (expires_at > created_at)
);
CREATE INDEX ix_override_period ON budget_overrides(period_id, expires_at);

-- ---------------------------------------------------------------------
-- 11. 长期记忆
--     rid：INTEGER PRIMARY KEY（rowid 别名，VACUUM 后稳定），供 FTS5 外部内容表使用
-- ---------------------------------------------------------------------
CREATE TABLE memories (
  rid                    INTEGER PRIMARY KEY,
  id                     TEXT NOT NULL UNIQUE,
  memory_type            TEXT NOT NULL CHECK (memory_type IN ('profile','preference','project','fact','todo','temp')),
  content                TEXT NOT NULL CHECK (length(trim(content)) BETWEEN 1 AND 500),
  normalized_key         TEXT NOT NULL CHECK (length(normalized_key) BETWEEN 1 AND 500),
  slot_key               TEXT,
  importance             INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  origin                 TEXT NOT NULL CHECK (origin IN ('manual','rule','auto')),
  source_conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  source_message_id      TEXT REFERENCES messages(id) ON DELETE SET NULL,
  access_count           INTEGER NOT NULL DEFAULT 0 CHECK (access_count >= 0),
  last_used_at           INTEGER,
  expires_at             INTEGER,
  created_at             INTEGER NOT NULL,
  updated_at             INTEGER NOT NULL,
  UNIQUE (memory_type, normalized_key)
);
CREATE UNIQUE INDEX ux_memories_slot ON memories(slot_key) WHERE slot_key IS NOT NULL;
CREATE INDEX ix_memories_list ON memories(memory_type, importance DESC, updated_at DESC);
CREATE INDEX ix_memories_expires ON memories(expires_at) WHERE expires_at IS NOT NULL;

-- 全文检索：trigram 分词，可匹配中文子串。查询词少于 3 个字符时改用 LIKE（见 05 文档）。
CREATE VIRTUAL TABLE memories_fts USING fts5(
  content,
  content='memories',
  content_rowid='rid',
  tokenize='trigram'
);

CREATE TRIGGER trg_memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, content) VALUES (new.rid, new.content);
END;

CREATE TRIGGER trg_memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content) VALUES ('delete', old.rid, old.content);
END;

CREATE TRIGGER trg_memories_au AFTER UPDATE OF content ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content) VALUES ('delete', old.rid, old.content);
  INSERT INTO memories_fts(rowid, content) VALUES (new.rid, new.content);
END;

-- ---------------------------------------------------------------------
-- 12. 记忆候选（待确认 / 冲突 / 自动保存可撤销）
-- ---------------------------------------------------------------------
CREATE TABLE memory_candidates (
  id                     TEXT PRIMARY KEY,
  content                TEXT NOT NULL CHECK (length(trim(content)) BETWEEN 1 AND 500),
  memory_type            TEXT NOT NULL CHECK (memory_type IN ('profile','preference','project','fact','todo','temp')),
  normalized_key         TEXT NOT NULL CHECK (length(normalized_key) BETWEEN 1 AND 500),
  slot_key               TEXT,
  suggested_importance   INTEGER NOT NULL DEFAULT 3 CHECK (suggested_importance BETWEEN 1 AND 5),
  confidence             REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  rule_code              TEXT NOT NULL,
  status                 TEXT NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending','conflict','accepted','auto_saved','merged','rejected','undone')),
  conflict_memory_id     TEXT REFERENCES memories(id) ON DELETE SET NULL,
  resolved_memory_id     TEXT REFERENCES memories(id) ON DELETE SET NULL,
  source_conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  source_message_id      TEXT REFERENCES messages(id) ON DELETE SET NULL,
  created_at             INTEGER NOT NULL,
  resolved_at            INTEGER
);
CREATE INDEX ix_cand_status ON memory_candidates(status, created_at DESC);
CREATE INDEX ix_cand_key ON memory_candidates(memory_type, normalized_key, status);

-- ---------------------------------------------------------------------
-- 初始数据（仅默认值；服务商、模型、价格由用户录入）
-- ---------------------------------------------------------------------
INSERT INTO budget_periods (id, ledger, period_key, period_start_at, period_end_at, total_micro_cny, created_at, updated_at)
VALUES ('bp_dev_once', 'dev', 'once', 0, NULL, 200000000, 0, 0);

INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at) VALUES
  ('ui.theme_mode',                'system',  'string',  0),
  ('route.mode',                   'manual',  'string',  0),
  ('route.default_model_id',       '',        'string',  0),
  ('route.suggest_upgrade',        'true',    'boolean', 0),
  ('fx.usd_cny',                   '7.2',     'real',    0),
  ('budget.runtime.monthly_micro_cny', '100000000', 'integer', 0),
  ('memory.enabled',               'true',    'boolean', 0),
  ('memory.auto_save',             'false',   'boolean', 0),
  ('memory.inject_limit',          '8',       'integer', 0),
  ('memory.inject_max_tokens',     '600',     'integer', 0),
  ('memory.temp_ttl_days',         '7',       'integer', 0),
  ('memory.suppress_rejected_days','30',      'integer', 0),
  ('chat.max_history_tokens',      '6000',    'integer', 0),
  ('chat.default_max_output_tokens','2048',   'integer', 0),
  ('chat.temperature',             '0.7',     'real',    0),
  ('chat.system_prompt',           '你是 JarvisAI，一个安静、可靠、简洁的个人助手。', 'string', 0),
  ('security.app_lock_enabled',    'false',   'boolean', 0);

PRAGMA user_version = 1;

`;
