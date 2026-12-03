# JME — Jarvis Memory Engine

Local memory service for JarvisAI. JME stores structured long-term memories in
SQLite and exposes them over a token-authenticated HTTP API. It runs entirely
on `127.0.0.1`; no cloud, no embedding model, no vector database in this stage.

SQLite is the single source of truth. A vector index may be added later as a
rebuildable cache, never as the authoritative store.

## Stack

| Component | Version |
| --- | --- |
| Python | 3.12+ (developed on 3.13) |
| FastAPI | >= 0.115 |
| Uvicorn | >= 0.30 |
| Pydantic | >= 2.9 |
| SQLAlchemy | >= 2.0 |
| SQLite | 3.x with FTS5 |
| pytest | >= 8.0 |

## Directory layout

```
jme/
  app/
    main.py              FastAPI app factory + uvicorn entry point
    init_db.py           database-only initialization (no HTTP server)
    config.py            environment-driven settings
    container.py         process-wide settings/db/logger container
    api/
      deps.py            request dependencies (container, token auth)
      errors.py          exception -> JSON handlers
      routes/
        health.py        GET /health
        system.py        GET /api/v1/system/info
        memories.py      memory CRUD
    core/
      errors.py          domain exceptions
      logging.py         logging + API token redaction
      security.py        token extraction and comparison
      timeutils.py       UTC ISO-8601 helpers
    database/
      connection.py      engine, session factory, pragmas
      migrations.py      versioned SQL migrations + runner
      models.py          ORM models
    repositories/
      memory_repository.py
      system_repository.py
    services/
      memory_service.py  memory business logic and transactions
      system_service.py  health / info
    schemas/
      common.py          response envelopes
      memory.py          memory request/response models
      system.py          health/info response models
  tests/                 pytest suite (isolated temp databases)
  scripts/
    start.ps1            full startup: venv, deps, DB, server
    stop.ps1             stop the service by port
  data/                  SQLite database and local token file
  logs/                  log output
  requirements.txt
  pytest.ini
  .env.example
```

## First install

Requires Python 3.12 or newer on PATH.

```powershell
cd D:\JarvisAI\jme
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

The script:

1. verifies Python is available,
2. creates `.venv` if it does not exist,
3. installs `requirements.txt`,
4. initializes the SQLite database,
5. prints the API token,
6. starts the service.

## Configuration

Copy `.env.example` to `.env` or set the variables in your shell. The service
reads the process environment directly (no dotenv loader is required).

| Variable | Default | Meaning |
| --- | --- | --- |
| `JME_HOST` | `127.0.0.1` | Bind address |
| `JME_PORT` | `8777` | Bind port |
| `JME_DATA_DIR` | `./data` | Database directory |
| `JME_API_TOKEN` | _(generated)_ | API token |
| `JME_CORS_ORIGINS` | _(empty)_ | Comma-separated allowed origins |
| `JME_ALLOW_REMOTE` | `0` | Required to bind to `0.0.0.0` |
| `JME_LOG_LEVEL` | `INFO` | Logging level |
| `JME_DB_ECHO` | `0` | Log every SQL statement |

### API token

If `JME_API_TOKEN` is set, that value is used. Otherwise JME generates a random
token on first start and writes it to `data/.jme_token` (mode `0600` on
POSIX). The token is never logged and never written to Git.

Send it as either header:

```
X-API-Token: <token>
Authorization: Bearer <token>
```

`/health` is the only endpoint that does not require the token.

### Remote access

Binding to anything other than loopback requires an explicit opt-in:

```powershell
$env:JME_ALLOW_REMOTE = "1"
$env:JME_HOST = "0.0.0.0"
$env:JME_CORS_ORIGINS = "http://192.168.1.20:3000"
```

CORS is disabled unless `JME_CORS_ORIGINS` lists at least one origin.

## API

All `/api/v1` endpoints require the token. Responses use these envelopes:

```json
{ "data": { ... } }
{ "data": [ ... ], "meta": { "page": 1, "page_size": 20, "total": 1, "total_pages": 1 } }
{ "error": { "code": "validation_error", "message": "...", "details": null } }
```

### GET /health

Unauthenticated.

```json
{
  "status": "ok",
  "version": "1.0.0",
  "database_connected": true,
  "schema_version": 1
}
```

### GET /api/v1/system/info

Service version, Python version, database type, data directory, supported
memory types and statuses, uptime.

### GET /api/v1/memories

Query parameters:

| Parameter | Type | Default | Notes |
| --- | --- | --- | --- |
| `memory_type` | enum | — | `PROFILE` `SEMANTIC` `EPISODIC` `PROJECT` `WORKING` `REFLECTION` |
| `status` | enum | `ACTIVE` | `ACTIVE` `ARCHIVED` `DELETED` |
| `page` | int >= 1 | `1` | |
| `page_size` | int 1–100 | `20` | |
| `sort_by` | enum | `created_at` | `created_at` `updated_at` `importance` `memory_type` `status` |
| `sort_order` | enum | `desc` | `asc` `desc` |

### POST /api/v1/memories

Request:

```json
{
  "memory_type": "SEMANTIC",
  "content": "The user prefers short, direct answers.",
  "summary": "Answer style preference",
  "importance": 7.5,
  "confidence": 0.9,
  "status": "ACTIVE",
  "source_id": null,
  "expires_at": null,
  "metadata": { "origin": "chat" }
}
```

| Field | Required | Constraints |
| --- | --- | --- |
| `memory_type` | yes | one of the six memory types |
| `content` | yes | 1–100,000 characters |
| `summary` | no | up to 5,000 characters |
| `importance` | no | 0.0–10.0, default 5.0 |
| `confidence` | no | 0.0–1.0, default 0.5 |
| `status` | no | default `ACTIVE` |
| `source_id` | no | up to 128 characters |
| `expires_at` | no | ISO-8601 timestamp |
| `metadata` | no | JSON object, stored as `metadata_json` |

Unknown fields are rejected with `422`. Returns `201` with the stored record.

### GET /api/v1/memories/{memory_id}

Returns the record and updates `accessed_at`. Returns `404` when the id is
unknown. Deleted records are still readable by direct id.

### PATCH /api/v1/memories/{memory_id}

Accepts any subset of `content`, `summary`, `importance`, `confidence`,
`status`, `source_id`, `expires_at`, `metadata`. An empty body is rejected.
`status` cannot be set to `DELETED` here; use `DELETE`. Deleted records cannot
be modified.

### DELETE /api/v1/memories/{memory_id}

Soft delete: the row is kept, `status` becomes `DELETED`, and a
`SOFT_DELETE` entry is written to `memory_audit_logs`. Default listings hide
it; query `?status=DELETED` to see it.

## Examples

```powershell
$token = (Get-Content .\data\.jme_token -Raw).Trim()
$headers = @{ "X-API-Token" = $token }

# health
Invoke-RestMethod http://127.0.0.1:8777/health

# create
$body = @{ memory_type = "SEMANTIC"; content = "User prefers PowerShell" } | ConvertTo-Json
$new = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8777/api/v1/memories `
    -Headers $headers -ContentType "application/json" -Body $body

# read
Invoke-RestMethod -Uri "http://127.0.0.1:8777/api/v1/memories/$($new.data.id)" -Headers $headers

# update
$patch = @{ importance = 9.0 } | ConvertTo-Json
Invoke-RestMethod -Method Patch -Uri "http://127.0.0.1:8777/api/v1/memories/$($new.data.id)" `
    -Headers $headers -ContentType "application/json" -Body $patch

# list with filter + paging
Invoke-RestMethod -Uri "http://127.0.0.1:8777/api/v1/memories?memory_type=SEMANTIC&page=1&page_size=10" -Headers $headers

# soft delete
Invoke-RestMethod -Method Delete -Uri "http://127.0.0.1:8777/api/v1/memories/$($new.data.id)" -Headers $headers
```

## Database

The database file is `data/jme.db`. Schema is created and upgraded
automatically at startup; `python -m app.init_db` does it without starting the
server. Migrations live in `app/database/migrations.py` and are tracked in the
`schema_migrations` table.

Tables:

| Table | Purpose |
| --- | --- |
| `schema_migrations` | applied migration versions |
| `system_settings` | service settings key/value |
| `memory_sources` | origin of a memory (chat, file, import) |
| `memory_records` | the memories themselves |
| `memory_audit_logs` | create/update/soft-delete history |
| `memory_records_fts` | FTS5 index over content + summary |

Foreign keys are enforced, WAL mode is enabled, and every write runs inside a
transaction. Database errors are never silently swallowed.

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest
```

54 tests. Each test uses its own temporary database under pytest's `tmp_path`;
the real `data/jme.db` is never touched.

## Stopping

Press `Ctrl+C` in the console running the service, or:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stop.ps1
```

## Security notes

- The token comes from `JME_API_TOKEN` or `data/.jme_token`, never from Git.
- Token values are redacted from log records.
- The default bind is loopback only.
- CORS is disabled by default and must be listed explicitly.
- Error responses never include tracebacks, SQL, file paths, or request bodies.
- Input length and types are validated at the schema layer.

## Known limitations (JME-1)

- No vector search and no embedding generation. `memory_records_fts` provides
  keyword search at the SQL level but no search endpoint yet.
- `memory_sources` exists but there is no API to manage it.
- No background jobs, retention policies, or memory decay.
- No TLS; the service is loopback-only by default.

## Next stage

- JME-2: memory source API, FTS search endpoint, retention/archival jobs.
- JME-3: import/export, bulk operations, backup tooling.
- JME-4: optional Qdrant index as a rebuildable cache over SQLite.

---

# JME-2 新增能力

## 中文全文检索

SQLite FTS5 的 `unicode61` 分词器把一整段中文当作一个 token，中文检索会返回
空结果。JME-2 增加了一个可替换的分词适配层 `app/core/search.py`：

- 索引时：ASCII 词保留整词并小写；CJK 字符段展开为**单字 + 重叠二字组**。
- 查询时：把用户输入转成同样规则的 token，逐个加引号后用 `AND` 连接。

因此 `机器学习`、`深度`、`访` 都能命中，英文单词正常命中。查询 token 全部
是带引号的字符串，FTS5 操作符（`AND`/`OR`/`*`/`NEAR`）不会被注入。

索引落在独立的 `memory_records_fts_zh` 表（外部内容表，`content='memory_records'`），
由触发器自动同步；`memory_records.search_text` 保存分段后的文本。服务启动时
会重建索引，因此迁移前写入的记忆同样可被检索。

若 SQLite 构建缺少 FTS5，`GET /api/v1/memories/search` 返回
`503 {"error":{"code":"search_unavailable"}}`，不会伪装成功。

## 搜索 API

```
GET /api/v1/memories/search
```

| 参数 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `q` | string 1–500 | 必填 | 关键词，空串返回 422 |
| `memory_type` | enum | — | 类型筛选 |
| `status` | enum | ACTIVE | 状态筛选 |
| `page` | int ≥ 1 | 1 | |
| `page_size` | int 1–100 | 20 | |

结果字段：`memory_id`、`content`、`summary`、`memory_type`、`importance`、
`confidence`、`created_at`、`rank`。按 bm25 相关度升序（越靠前越相关）。

## Memory Sources API

```
GET    /api/v1/memory-sources
POST   /api/v1/memory-sources
GET    /api/v1/memory-sources/{source_id}
PATCH  /api/v1/memory-sources/{source_id}
DELETE /api/v1/memory-sources/{source_id}
```

`source_type` 取值：`CHAT`、`FILE`、`IMPORT`、`MANUAL`、`API`、`NOTE`、`OTHER`。
`source_name` 必填（1–255 字符）。

创建记忆时若 `source_id` 非空，服务会在同一事务内校验来源是否存在，不存在返回
`422`。删除来源时，引用它的记忆不会被删除：外键 `ON DELETE SET NULL` 把
`source_id` 置空，响应中返回 `unlinked_memories` 数量。

## 审计日志 API

```
GET /api/v1/memories/{memory_id}/audit-logs?page=1&page_size=20&sort_order=desc
```

返回 `action`、`actor`、`detail`、`created_at`。不含 Token、SQL、密钥。

## 归档与恢复

`PATCH /api/v1/memories/{id}` 支持 `ACTIVE ↔ ARCHIVED`。重复设置当前状态为
无操作成功；任何状态都不能通过 PATCH 改成 `DELETED`（用 `DELETE`）；
`DELETED` 记录不能通过 PATCH 恢复。

## 数据导出

```powershell
.\.venv\Scripts\python.exe scripts\export_memories.py -o exports\jme.json
.\.venv\Scripts\python.exe scripts\export_memories.py --memory-type PROJECT --status ACTIVE
```

导出的 JSON 含 `format`、`version`、`generated_at`、`filters`、`counts`、
`memories`、`sources`。支持按类型和状态筛选，包含来源关系，不含 API Token。

## 数据库备份与恢复

```powershell
# 备份（SQLite 在线备份 API，WAL 写入期间也安全）
.\.venv\Scripts\python.exe scripts\backup_db.py -o backups\jme-20261110.db

# 恢复前校验（不写任何数据）
.\.venv\Scripts\python.exe scripts\restore_db.py backups\jme-20261110.db --dry-run

# 恢复（目标已存在时必须加 --force；恢复前会先自动做一份安全备份）
.\.venv\Scripts\python.exe scripts\restore_db.py backups\jme-20261110.db --force
```

恢复前会执行 `PRAGMA integrity_check` 并校验必需表是否存在；目标数据库已存在
且未指定 `--force` 时拒绝执行。安全备份写入 `data/backups/`。恢复前会清理
过期的 `-wal`/`-shm`，避免回放不属于该库的页面。

PowerShell 包装脚本：`scripts\backup.ps1`、`scripts\restore.ps1`、
`scripts\export.ps1`。

## JME-2 迁移

`schema_migrations` 版本 `2`（`search_index_and_sources`）：

- `memory_records` 新增 `search_text` 列
- 新增 `memory_records_fts_zh` FTS5 外部内容表与 3 个同步触发器
- 新增 `memory_sources(source_type)`、`memory_sources(source_name)`、
  `memory_audit_logs(created_at)` 索引

服务启动时自动应用，并对旧数据重建检索索引。

---

# JME-3 自动记忆提取与初始记忆导入

## 架构

```
对话内容
   │
   ▼
POST /api/v1/memories/extract
   │
   ├─ 敏感信息扫描/脱敏 (app/core/sensitive.py)
   │
   ├─ 提取引擎选择
   │     ├─ LLM provider（已配置且预算允许）
   │     └─ 本地确定性规则引擎（默认）
   │
   ├─ 重复 / 冲突检测 (app/core/dedup.py)
   │
   ├─ 写入 memory_candidates
   │     ├─ 置信度 ≥ 阈值且无冲突 → APPROVED → 写入 memory_records
   │     ├─ 重复 / 敏感        → REJECTED
   │     └─ 其余               → PENDING（等待人工确认）
   │
   └─ 返回候选列表与统计
```

## LLM Provider 抽象

`app/services/llm/` 定义了与厂商无关的接口，不写死任何模型厂商：

| 文件 | 作用 |
| --- | --- |
| `base.py` | `LLMProvider` 抽象、`LLMResult`、`LLMError` |
| `openai_compatible.py` | 基于 httpx 的 OpenAI chat-completions 客户端（超时、401/429 处理、错误不回显响应体） |
| `budget.py` | 30 天滚动预算，花费写入 `system_settings`，超预算抛出 `BudgetExceededError` |
| `factory.py` | 未配置时返回 `None`，服务退回本地引擎 |

配置项见 `.env.example`。**未配置 LLM 时服务照常运行**，提取由本地确定性
引擎完成，不冒充 LLM 提取。

## 接口

```
POST /api/v1/memories/extract
GET  /api/v1/memories/candidates?status=&memory_type=&conversation_id=&page=&page_size=
GET  /api/v1/memories/candidates/{candidate_id}
POST /api/v1/memories/candidates/{candidate_id}/approve
POST /api/v1/memories/candidates/{candidate_id}/reject
GET  /api/v1/memories/extraction/status
```

全部需要 API Token。

### 提取请求

```json
{
  "conversation": "我从事物流快运行业，负责省区客服质管和理赔工作。",
  "conversation_id": "conv-001",
  "source_id": "可选",
  "context": "可选补充上下文",
  "mode": "auto"
}
```

`mode` 取值：`auto`（默认，有 LLM 用 LLM，否则本地）、`llm`（强制 LLM，未配置
报错）、`local`（强制本地）。

### 候选响应字段

`id`、`memory_type`、`content`、`summary`、`importance`、`confidence`、
`status`（`PENDING`/`APPROVED`/`REJECTED`）、`duplicate_of`、
`conflicts_with`、`extraction_engine`、`reject_reason`、
`sensitive_categories`、`extracted_at`、`decided_at`、`decided_by`。

## 敏感信息过滤

`app/core/sensitive.py` 使用固定规则识别并脱敏：私钥块、JWT、OpenAI 风格
key、GitHub token、AWS access key、Slack token、Bearer token、
`password/api_key/secret=...` 赋值、身份证号、银行卡号、手机号、邮箱。
命中的类别会记录在候选的 `sensitive_categories` 中，原始值绝不入库。

## 重复与冲突

- **重复**：归一化后完全相同、互为子串、Jaccard ≥ 0.82，或较短文本的 token
  被新文本覆盖 ≥ 65%。重复候选直接 `REJECTED` 并记录 `duplicate_of`。
- **冲突**：共享 ≥ 2 个显著 token（或 1 个 ≥3 字符的 ASCII 标识符）但整体
  相似度低于重复阈值。冲突候选保持 `PENDING` 并记录 `conflicts_with`，
  **不会被自动保存**，历史记忆也不会被覆盖。

## 初始记忆导入

```powershell
# 预演，不写库
.\.venv\Scripts\python.exe scripts\import_initial_memories.py --dry-run

# 正式导入
.\.venv\Scripts\python.exe scripts\import_initial_memories.py
```

数据来源 `app/data/initial_memories.json`，共 29 条，来源类型 `IMPORT`、
来源名称「ChatGPT 历史长期记忆整理」。每条独立保存，带 `content_hash`
与 `pending_confirmation` 标记。重复导入会被去重跳过，不会覆盖或删除已有记忆。

## 真机测试（iPhone）

```powershell
# 1. 打开受控局域网测试模式（需要管理员权限）
$env:JME_LAN_TEST = "1"
powershell -ExecutionPolicy Bypass -File .\scripts\start_lan_test.ps1

# 2. 在 iPhone Safari 打开脚本打印的 http://<电脑局域网IP>:8777/api-test
#    在页面里输入 data\.jme_token 的内容（Token 不进入 URL）

# 3. 测试结束后恢复 localhost 监听并删除防火墙规则
powershell -ExecutionPolicy Bypass -File .\scripts\stop_lan_test.ps1
```

防火墙规则只允许 Private 网络的 TCP 8777，可选用 `-Subnet` 限定网段。
`/api-test` 仅在 `JME_LAN_TEST=1` 时注册，其余情况返回 404。

### 真机测试页鉴权模型（JME-3 修复轮次）

- Token 只保存在页面内存的 `TokenState` 对象中，**不写入 URL、
  localStorage、sessionStorage 或 Cookie**；页面刷新后必须重新输入。
- 所有鉴权请求统一经过 `apiFetch()`，从同一个 `TokenState` 读取 Token 并
  附带 `X-API-Token` 头。
- 401/403 会立即把状态置为未验证、显示红色横幅并抛出错误；
  候选列表不会再出现「401 被静默显示为 0」的情况。
- 页面新增「状态」行：未输入 / 已输入未验证 / 已验证。
- 后端 Token 校验始终开启，未因测试而放宽。
