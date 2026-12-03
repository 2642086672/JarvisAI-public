// T1.5 migration. Adds provider runtime configuration support on top of the
// frozen v1 cost-center schema (providers/models/model_prices/budget_* are
// reused, never re-created).
export const V003_PROVIDER_RUNTIME_SQL = String.raw`
-- ---------------------------------------------------------------------
-- v3.1 providers 表重建
--   SQLite 无法修改 CHECK 约束，需要整表重建：
--   1) vendor_preset 增加 'zhipu'（智谱 GLM 官方 API 预设）。
--   2) 新增 allow_insecure_http：连接测试对 http:// Base URL 的显式放行开关，
--      仅用于本机开发环境联调；正式配置默认 0（拒绝非 HTTPS）。
--   重建期间外键已关闭（由迁移器控制），完成后执行 foreign_key_check。
-- ---------------------------------------------------------------------
CREATE TABLE providers_v3 (
  id                       TEXT PRIMARY KEY,
  name                     TEXT NOT NULL CHECK (length(trim(name)) > 0),
  vendor_preset            TEXT NOT NULL CHECK (vendor_preset IN ('deepseek','openai','zhipu','custom')),
  protocol                 TEXT NOT NULL DEFAULT 'openai_chat' CHECK (protocol IN ('openai_chat')),
  base_url                 TEXT NOT NULL CHECK (base_url LIKE 'https://%' OR base_url LIKE 'http://%'),
  chat_completions_path    TEXT NOT NULL DEFAULT '/chat/completions' CHECK (chat_completions_path LIKE '/%'),
  models_path              TEXT NOT NULL DEFAULT '/models' CHECK (models_path LIKE '/%'),
  enabled                  INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  allow_insecure_http      INTEGER NOT NULL DEFAULT 0 CHECK (allow_insecure_http IN (0,1)),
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

INSERT INTO providers_v3 (
  id, name, vendor_preset, protocol, base_url, chat_completions_path,
  models_path, enabled, supports_stream, supports_usage, supports_stream_usage,
  supports_models_endpoint, peak_schedule_json, extra_headers_json,
  health_status, health_checked_at, health_latency_ms, health_error_code,
  sort_order, created_at, updated_at
)
SELECT
  id, name, vendor_preset, protocol, base_url, chat_completions_path,
  models_path, enabled, supports_stream, supports_usage, supports_stream_usage,
  supports_models_endpoint, peak_schedule_json, extra_headers_json,
  health_status, health_checked_at, health_latency_ms, health_error_code,
  sort_order, created_at, updated_at
FROM providers;

DROP TABLE providers;
ALTER TABLE providers_v3 RENAME TO providers;

CREATE UNIQUE INDEX ux_providers_name ON providers(name);

-- ---------------------------------------------------------------------
-- v3.2 api_usage_logs 增列（不重建表，代价字段为可空快照，旧行补 NULL/0）
--   reasoning_tokens：供应商返回时记录，缺省 0。
--   provider_request_id：供应商响应 id，便于对账，不保存任何密钥。
--   *_snapshot：发起请求时的价格快照，价格表后续改版不影响历史流水。
-- ---------------------------------------------------------------------
ALTER TABLE api_usage_logs
  ADD COLUMN reasoning_tokens INTEGER NOT NULL DEFAULT 0 CHECK (reasoning_tokens >= 0);
ALTER TABLE api_usage_logs
  ADD COLUMN provider_request_id TEXT;
ALTER TABLE api_usage_logs
  ADD COLUMN input_price_per_mtok_snapshot REAL;
ALTER TABLE api_usage_logs
  ADD COLUMN cache_hit_price_per_mtok_snapshot REAL;
ALTER TABLE api_usage_logs
  ADD COLUMN output_price_per_mtok_snapshot REAL;

-- ---------------------------------------------------------------------
-- v3.3 全局测试预算收敛为 20 CNY
--   v1 种子行 bp_dev_once 是 200000000 micro（200 元）；T1.5 起所有厂商
--   真实 API 测试共用 20 元硬顶，与指令第九节一致。
-- ---------------------------------------------------------------------
UPDATE budget_periods
SET total_micro_cny = 20000000, updated_at = 0
WHERE id = 'bp_dev_once' AND ledger = 'dev';

-- ---------------------------------------------------------------------
-- v3.4 设置项
--   fx.usd_cny_source：美元->人民币汇率来源（manual = 手动维护），
--   汇率值仍存在 fx.usd_cny，更新时间用 app_settings.updated_at。
--   provider.default_id：默认 Provider（空 = 未设置）。
-- ---------------------------------------------------------------------
INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at) VALUES
  ('fx.usd_cny_source',   'manual', 'string', 0),
  ('provider.default_id', '',       'string', 0);

PRAGMA user_version = 3;
`;
