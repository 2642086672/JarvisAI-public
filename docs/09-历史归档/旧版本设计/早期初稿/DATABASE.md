# JarvisAI — 数据库设计

SQLite，文件 `jarvisai.db`，位于 `FileSystem.documentDirectory + 'sqlite/'`。

开启 `PRAGMA journal_mode = WAL`、`PRAGMA foreign_keys = ON`。

## 1. 表结构

### 1.1 providers — 服务商

```sql
CREATE TABLE IF NOT EXISTS providers (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL UNIQUE,
  base_url       TEXT NOT NULL,
  provider_type  TEXT NOT NULL CHECK (provider_type IN ('deepseek','openai_compatible')),
  -- 兼容能力开关：不同兼容实现支持的参数不一致，逐项声明，不猜
  supports_stream     INTEGER NOT NULL DEFAULT 1,
  supports_usage      INTEGER NOT NULL DEFAULT 1,
  supports_cache      INTEGER NOT NULL DEFAULT 0,
  supports_max_tokens INTEGER NOT NULL DEFAULT 1,
  extra_headers       TEXT,            -- JSON 字符串
  enabled        INTEGER NOT NULL DEFAULT 1,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);
-- API Key 不在此表，走 SecureStore，键名 jarvisai.apikey.<provider_id>
```

### 1.2 models — 模型

```sql
CREATE TABLE IF NOT EXISTS models (
  id               TEXT PRIMARY KEY,
  provider_id      TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  model_id         TEXT NOT NULL,          -- 真实 API model 参数
  display_name     TEXT NOT NULL,
  role_tag         TEXT,                   -- fast / pro / review / reasoning，路由用
  enabled          INTEGER NOT NULL DEFAULT 1,
  is_default       INTEGER NOT NULL DEFAULT 0,
  currency         TEXT NOT NULL DEFAULT 'CNY',
  context_limit    INTEGER NOT NULL DEFAULT 128000,
  max_output_tokens INTEGER NOT NULL DEFAULT 4096,
  timeout_ms       INTEGER NOT NULL DEFAULT 60000,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  UNIQUE (provider_id, model_id)
);
CREATE INDEX IF NOT EXISTS idx_models_provider ON models(provider_id);
CREATE INDEX IF NOT EXISTS idx_models_role ON models(role_tag, enabled);
```

### 1.3 model_prices — 价格（版本化）

单价不进 `models` 表主体，单独成表，按生效时间取最新一条。改价 = 插新行，不改旧行，历史账单可回溯。

```sql
CREATE TABLE IF NOT EXISTS model_prices (
  id              TEXT PRIMARY KEY,
  model_pk        TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  input_price     REAL NOT NULL,      -- 每 1M token
  output_price    REAL NOT NULL,      -- 每 1M token
  cache_read_price REAL,              -- 缓存命中输入价，无则为 NULL
  cache_write_price REAL,
  currency        TEXT NOT NULL,      -- CNY / USD
  effective_from  INTEGER NOT NULL,   -- Unix 秒
  source          TEXT,               -- 官方定价页 URL 或备注
  fetched_at      INTEGER NOT NULL,
  UNIQUE (model_pk, effective_from)
);
CREATE INDEX IF NOT EXISTS idx_prices_lookup ON model_prices(model_pk, effective_from DESC);
```

取价 SQL：

```sql
SELECT * FROM model_prices
WHERE model_pk = ? AND effective_from <= ?
ORDER BY effective_from DESC LIMIT 1;
```

无匹配行 → 抛 `PRICE_NOT_FOUND`，请求前中止并提示用户补价格，不允许按 0 计费放行。

### 1.4 conversations

```sql
CREATE TABLE IF NOT EXISTS conversations (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL DEFAULT '新对话',
  model_pk    TEXT REFERENCES models(id) ON DELETE SET NULL,
  is_archived INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conv_updated ON conversations(is_archived, updated_at DESC);
```

### 1.5 messages

```sql
CREATE TABLE IF NOT EXISTS messages (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('system','user','assistant')),
  content         TEXT NOT NULL,
  model_pk        TEXT,
  input_tokens    INTEGER,
  output_tokens   INTEGER,
  cached_tokens   INTEGER DEFAULT 0,
  cost            REAL,
  is_estimated    INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'done'
                  CHECK (status IN ('streaming','done','stopped','error')),
  error_code      TEXT,
  created_at      INTEGER NOT NULL,
  seq             INTEGER NOT NULL          -- 会话内顺序，避免同毫秒时间戳乱序
);
CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id, seq);
CREATE INDEX IF NOT EXISTS idx_msg_created ON messages(created_at DESC);
```

### 1.6 api_usage_logs — 调用流水

`messages` 记的是内容，本表记的是账。一次调用可能重试多次，每次尝试各记一行。

```sql
CREATE TABLE IF NOT EXISTS api_usage_logs (
  id             TEXT PRIMARY KEY,
  provider_id    TEXT NOT NULL,
  model_pk       TEXT NOT NULL,
  message_id     TEXT,
  usage_type     TEXT NOT NULL CHECK (usage_type IN ('dev','runtime','manual_import')),
  input_tokens   INTEGER NOT NULL DEFAULT 0,
  output_tokens  INTEGER NOT NULL DEFAULT 0,
  cached_tokens  INTEGER NOT NULL DEFAULT 0,
  estimated_cost REAL NOT NULL DEFAULT 0,
  actual_cost    REAL,
  currency       TEXT NOT NULL,
  fx_rate        REAL NOT NULL DEFAULT 1.0,   -- 记账时汇率快照
  request_status TEXT NOT NULL
                 CHECK (request_status IN ('pending','success','failed','aborted')),
  is_estimated   INTEGER NOT NULL DEFAULT 1,
  latency_ms     INTEGER,
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_time ON api_usage_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_model ON api_usage_logs(model_pk, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_type ON api_usage_logs(usage_type, created_at DESC);
```

### 1.7 budget_periods — 预算周期

```sql
CREATE TABLE IF NOT EXISTS budget_periods (
  id           TEXT PRIMARY KEY,
  budget_type  TEXT NOT NULL CHECK (budget_type IN ('dev','runtime')),
  period_key   TEXT NOT NULL,        -- 'once' 或 '2026-11'
  total_budget REAL NOT NULL,
  currency     TEXT NOT NULL DEFAULT 'CNY',
  warn_ratio      REAL NOT NULL DEFAULT 0.5,
  restrict_ratio  REAL NOT NULL DEFAULT 0.8,
  stop_ratio      REAL NOT NULL DEFAULT 0.9,
  hard_cap_ratio  REAL NOT NULL DEFAULT 1.0,
  period_start INTEGER NOT NULL,
  period_end   INTEGER,
  enabled      INTEGER NOT NULL DEFAULT 1,
  created_at   INTEGER NOT NULL,
  UNIQUE (budget_type, period_key)
);
```

### 1.8 budget_reservations — 在途预留

并发防超支的核心表。请求前写入，请求结束后删除。启动时清理过期行。

```sql
CREATE TABLE IF NOT EXISTS budget_reservations (
  id          TEXT PRIMARY KEY,
  period_id   TEXT NOT NULL REFERENCES budget_periods(id) ON DELETE CASCADE,
  amount      REAL NOT NULL,
  model_pk    TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL        -- now + timeout_ms + 15s 缓冲
);
CREATE INDEX IF NOT EXISTS idx_resv_period ON budget_reservations(period_id);
CREATE INDEX IF NOT EXISTS idx_resv_expire ON budget_reservations(expires_at);
```

### 1.9 memories

```sql
CREATE TABLE IF NOT EXISTS memories (
  id             TEXT PRIMARY KEY,
  memory_type    TEXT NOT NULL CHECK (memory_type IN
                   ('preference','profile','fact','project','summary','todo','temp')),
  content        TEXT NOT NULL,
  normalized_key TEXT NOT NULL,      -- 归一化指纹，去重用
  importance     INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  source_conversation_id TEXT,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  UNIQUE (memory_type, normalized_key)
);
CREATE INDEX IF NOT EXISTS idx_mem_type ON memories(memory_type, importance DESC);
CREATE INDEX IF NOT EXISTS idx_mem_updated ON memories(updated_at DESC);

-- 全文检索（FTS5 随 expo-sqlite 一起编入）
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  content, memory_type UNINDEXED, content='memories', content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS trg_mem_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, content, memory_type)
  VALUES (new.rowid, new.content, new.memory_type);
END;

CREATE TRIGGER IF NOT EXISTS trg_mem_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, memory_type)
  VALUES ('delete', old.rowid, old.content, old.memory_type);
END;

CREATE TRIGGER IF NOT EXISTS trg_mem_au AFTER UPDATE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, memory_type)
  VALUES ('delete', old.rowid, old.content, old.memory_type);
  INSERT INTO memories_fts(rowid, content, memory_type)
  VALUES (new.rowid, new.content, new.memory_type);
END;
```

中文分词：FTS5 默认 `unicode61` 对中文按整串处理，检索用 `content LIKE` 兜底 + FTS5 做英文关键词。V2 换 `icu` 或上 `simple` 分词器。

### 1.10 app_settings

```sql
CREATE TABLE IF NOT EXISTS app_settings (
  setting_key   TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at    INTEGER NOT NULL
);
```

必须存在的键：`fx.usd_cny`、`route.mode`(manual/auto)、`route.default_model_pk`、`memory.auto_save`、`memory.retrieve_limit`、`chat.context_window`、`theme.mode`。

## 2. 迁移机制

用 `PRAGMA user_version` 做版本号，逐版升级，每版一个事务。

```ts
// src/services/database/migrate.ts
const MIGRATIONS: Array<{ version: number; up: (db: SQLiteDatabase) => void }> = [
  { version: 1, up: v1_initial },
  // { version: 2, up: v2_add_xxx },
];

export async function migrate(db: SQLiteDatabase): Promise<void> {
  const { user_version } = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version').then(r => r ?? { user_version: 0 });
  for (const m of MIGRATIONS) {
    if (m.version <= user_version) continue;
    await db.withTransactionAsync(async () => {
      m.up(db);                                        // 只允许 CREATE / ALTER / 数据搬移
      await db.execAsync(`PRAGMA user_version = ${m.version}`);
    });
  }
}
```

规则：

1. 已发布的迁移块永不修改，只追加新版本。
2. 删列用「建新表 → 搬数据 → 删旧表 → 改名」，全程在一个事务内。
3. 迁移前自动导出一次备份到 `backups/pre_migration_v<n>.db`。
4. 迁移失败回滚事务并保留旧库，App 进只读模式提示用户恢复备份。

## 3. 备份格式

`jarvisai-YYYYMMDD-HHmmss.jvbackup`。明文为 zip 包：

```
manifest.json     # 版本、表计数、导出时间、是否加密
jarvisai.db       # 主库（WAL checkpoint 后复制）
settings.json     # app_settings 快照
```

加密选项：AES-256-GCM，密钥由用户口令经 PBKDF2-SHA256（120000 轮，16 字节 salt）派生。加密后为单文件二进制，前 8 字节魔数 `JVBAK\x01\x00\x00`，随后 16B salt + 12B IV + 密文 + 16B tag。

恢复流程：校验 magic → 解密 → 校验 manifest 表计数 → 当前库改名 `.replacing` → 写入新库 → 成功则删除 `.replacing`，失败则回滚改名。
