# JarvisAI P1 · JME-1 本地记忆引擎基础服务 — 交付报告

| 项目 | 内容 |
| --- | --- |
| 阶段 | JME-1（基础服务） |
| 开发类型 | 实际功能开发 |
| 交付时间 | 2026-11-10 |
| 服务版本 | `1.0.0` |
| Schema 版本 | `1` |
| Git 提交 | 未提交（按要求不提交 Git） |

---

## 1. 新增与修改的文件

新增目录 `D:\JarvisAI\jme`，共 48 个文件（不含 `.venv`）。

### 顶层

| 文件 | 作用 |
| --- | --- |
| `jme/requirements.txt` | 依赖清单 |
| `jme/.env.example` | 环境变量样例 |
| `jme/.gitignore` | 排除 `.venv`、`.env`、数据库文件、日志 |
| `jme/pytest.ini` | pytest 配置 |
| `jme/README.md` | 安装、启动、停止、API、数据库、安全说明 |

### 应用层 `jme/app/`

| 文件 | 作用 |
| --- | --- |
| `app/__init__.py` | 包声明与版本号 |
| `app/__main__.py` | `python -m app` 入口 |
| `app/main.py` | FastAPI 应用工厂、路由挂载、CORS、生命周期 |
| `app/init_db.py` | 仅初始化数据库的脚本（`python -m app.init_db`） |
| `app/config.py` | 从环境变量加载配置，Token 生成/读取 |
| `app/container.py` | 进程级容器（settings / manager / logger / started_at） |
| `app/api/__init__.py` | 包声明 |
| `app/api/deps.py` | 请求依赖：容器获取、`TokenAuth` 认证依赖 |
| `app/api/errors.py` | 异常 → JSON 处理器（JmeError / RequestValidationError / pydantic / SQLAlchemy / Exception） |
| `app/api/routes/__init__.py` | 路由导出 |
| `app/api/routes/health.py` | `GET /health` |
| `app/api/routes/system.py` | `GET /api/v1/system/info` |
| `app/api/routes/memories.py` | 记忆 CRUD |
| `app/core/__init__.py` | 包声明 |
| `app/core/errors.py` | 领域异常定义 |
| `app/core/logging.py` | 日志配置 + Token 脱敏过滤器 |
| `app/core/security.py` | Token 提取与 `hmac.compare_digest` 比较 |
| `app/core/timeutils.py` | UTC ISO-8601 时间工具 |
| `app/database/__init__.py` | 包声明 |
| `app/database/connection.py` | 引擎、会话工厂、SQLite pragma（外键 / WAL / busy_timeout） |
| `app/database/migrations.py` | 版本化迁移与迁移执行器 |
| `app/database/models.py` | ORM 模型 |
| `app/repositories/__init__.py` | 包声明 |
| `app/repositories/memory_repository.py` | 记忆持久化（含审计写入） |
| `app/repositories/system_repository.py` | 系统设置持久化 |
| `app/services/__init__.py` | 包声明 |
| `app/services/memory_service.py` | 记忆业务逻辑与事务边界 |
| `app/services/system_service.py` | 健康检查与系统信息 |
| `app/schemas/__init__.py` | 包声明 |
| `app/schemas/common.py` | 响应信封与错误结构 |
| `app/schemas/memory.py` | 记忆请求/响应模型、枚举、校验器 |
| `app/schemas/system.py` | 健康/系统信息响应模型 |

### 测试与脚本

| 文件 | 作用 |
| --- | --- |
| `tests/conftest.py` | 共享 fixture（临时数据库、app、client、Token） |
| `tests/test_health.py` | 健康检查 3 项 |
| `tests/test_system_info.py` | 系统信息 3 项 |
| `tests/test_auth.py` | Token 认证 6 项 |
| `tests/test_memories_crud.py` | 增删改查与软删除 16 项 |
| `tests/test_memories_query.py` | 筛选、分页、排序 8 项 |
| `tests/test_validation.py` | 非法输入 12 项 |
| `tests/test_db.py` | 初始化、迁移幂等、外键、WAL、FTS5、异常处理 8 项 |
| `scripts/start.ps1` | 完整启动脚本 |
| `scripts/stop.ps1` | 按端口停止服务 |

### 数据与日志

| 文件 | 说明 |
| --- | --- |
| `data/jme.db` | SQLite 权威数据源 |
| `data/jme.db-shm` / `data/jme.db-wal` | WAL 模式附属文件 |
| `data/.jme_token` | 首次启动生成的 API Token（`JME_API_TOKEN` 未设置时） |
| `logs/` | 日志目录 |

**未修改 JarvisAI 既有工程任何文件**（React Native / Expo / 聊天 / Provider /
Persona / SQLite 结构均未触碰）。

---

## 2. 工程目录结构

```
D:\JarvisAI\jme\
├── .env.example
├── .gitignore
├── README.md
├── pytest.ini
├── requirements.txt
├── app\
│   ├── __init__.py
│   ├── __main__.py
│   ├── main.py
│   ├── init_db.py
│   ├── config.py
│   ├── container.py
│   ├── api\
│   │   ├── __init__.py
│   │   ├── deps.py
│   │   ├── errors.py
│   │   └── routes\
│   │       ├── __init__.py
│   │       ├── health.py
│   │       ├── system.py
│   │       └── memories.py
│   ├── core\
│   │   ├── __init__.py
│   │   ├── errors.py
│   │   ├── logging.py
│   │   ├── security.py
│   │   └── timeutils.py
│   ├── database\
│   │   ├── __init__.py
│   │   ├── connection.py
│   │   ├── migrations.py
│   │   └── models.py
│   ├── repositories\
│   │   ├── __init__.py
│   │   ├── memory_repository.py
│   │   └── system_repository.py
│   ├── services\
│   │   ├── __init__.py
│   │   ├── memory_service.py
│   │   └── system_service.py
│   └── schemas\
│       ├── __init__.py
│       ├── common.py
│       ├── memory.py
│       └── system.py
├── tests\
│   ├── conftest.py
│   ├── test_auth.py
│   ├── test_db.py
│   ├── test_health.py
│   ├── test_memories_crud.py
│   ├── test_memories_query.py
│   ├── test_system_info.py
│   └── test_validation.py
├── scripts\
│   ├── start.ps1
│   └── stop.ps1
├── data\
│   ├── jme.db
│   └── .jme_token
└── logs\
```

---

## 3. 数据库 Schema

数据库文件：`D:\JarvisAI\jme\data\jme.db`（SQLite 3.50.4）。

连接级 pragma：`foreign_keys=ON`、`journal_mode=WAL`、`busy_timeout=5000`。

### schema_migrations

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `version` | INTEGER PK | 迁移版本号 |
| `name` | TEXT | 迁移名称 |
| `applied_at` | TEXT | 应用时间（UTC ISO-8601） |

当前记录：`version=1, name=initial_schema, applied_at=2026-11-10T10:26:02.755562+00:00`

### system_settings

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `key` | TEXT PK | 设置键 |
| `value` | TEXT | 设置值 |
| `updated_at` | TEXT | 更新时间 |

当前键：`jme.fts5_enabled=1`、`jme.schema_version=1`

### memory_sources

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `id` | TEXT PK | |
| `source_type` | TEXT | 来源类型 |
| `source_name` | TEXT | 来源名称 |
| `uri` | TEXT | 可选 URI |
| `created_at` | TEXT | |
| `updated_at` | TEXT | |

### memory_records

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `id` | TEXT PK | UUID4 hex |
| `memory_type` | TEXT | 六种类型 |
| `content` | TEXT | 正文 |
| `summary` | TEXT | 摘要，可空 |
| `importance` | REAL | 0.0–10.0，默认 5.0 |
| `confidence` | REAL | 0.0–1.0，默认 0.5 |
| `status` | TEXT | ACTIVE / ARCHIVED / DELETED |
| `source_id` | TEXT FK → `memory_sources.id` | `ON DELETE SET NULL` |
| `created_at` | TEXT | |
| `updated_at` | TEXT | |
| `accessed_at` | TEXT | 最后一次读取时间 |
| `expires_at` | TEXT | 可空 |
| `metadata_json` | TEXT | JSON 文本 |

索引：

- `idx_memory_records_type` (memory_type)
- `idx_memory_records_status` (status)
- `idx_memory_records_created_at` (created_at)
- `idx_memory_records_updated_at` (updated_at)
- `idx_memory_records_source` (source_id)

### memory_audit_logs

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `id` | TEXT PK | |
| `memory_id` | TEXT | 关联记忆 id |
| `action` | TEXT | CREATE / UPDATE / SOFT_DELETE |
| `actor` | TEXT | 可空 |
| `detail_json` | TEXT | JSON 文本 |
| `created_at` | TEXT | |

索引：`idx_memory_audit_memory` (memory_id)

### memory_records_fts（FTS5）

```sql
CREATE VIRTUAL TABLE memory_records_fts USING fts5(
    content, summary,
    content='memory_records',
    content_rowid='rowid'
);
```

同步触发器：`memory_records_ai`（INSERT）、`memory_records_ad`（DELETE）、
`memory_records_au`（UPDATE）。FTS5 不可用时迁移自动跳过该部分并在
`system_settings` 记录 `jme.fts5_enabled=0`，服务照常运行。

原始对话与长期记忆分表存储：本阶段 `memory_records` 只存结构化记忆，不存
原始对话内容。

---

## 4. API 接口说明

### 通用约定

- 除 `/health` 外，所有 `/api/v1` 接口需要 API Token。
- 请求头：`X-API-Token: <token>` 或 `Authorization: Bearer <token>`。
- 响应信封：
  - 单对象：`{"data": {...}}`
  - 列表：`{"data": [...], "meta": {page, page_size, total, total_pages}}`
  - 错误：`{"error": {"code", "message", "details"}}`

### GET /health

无需认证。返回：

```json
{
  "status": "ok",
  "version": "1.0.0",
  "database_connected": true,
  "schema_version": 1
}
```

### GET /api/v1/system/info

返回 JME 版本、Python 版本、数据库类型、数据目录、数据库文件路径、支持的
记忆类型与状态、运行状态、运行时长。

### GET /api/v1/memories

| 参数 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `memory_type` | enum | — | PROFILE / SEMANTIC / EPISODIC / PROJECT / WORKING / REFLECTION |
| `status` | enum | ACTIVE | ACTIVE / ARCHIVED / DELETED |
| `page` | int ≥ 1 | 1 | |
| `page_size` | int 1–100 | 20 | |
| `sort_by` | enum | created_at | created_at / updated_at / importance / memory_type / status |
| `sort_order` | enum | desc | asc / desc |

### POST /api/v1/memories

| 字段 | 必填 | 约束 |
| --- | --- | --- |
| `memory_type` | 是 | 六种类型之一 |
| `content` | 是 | 1–100,000 字符 |
| `summary` | 否 | ≤ 5,000 字符 |
| `importance` | 否 | 0.0–10.0，默认 5.0 |
| `confidence` | 否 | 0.0–1.0，默认 0.5 |
| `status` | 否 | 默认 ACTIVE |
| `source_id` | 否 | ≤ 128 字符 |
| `expires_at` | 否 | ISO-8601 |
| `metadata` | 否 | JSON 对象 |

未知字段返回 `422`。成功返回 `201`。

### GET /api/v1/memories/{memory_id}

返回单条记忆，并更新 `accessed_at`。未知 id 返回 `404`。已软删除的记录
仍可按 id 读取。

### PATCH /api/v1/memories/{memory_id}

接受 `content` / `summary` / `importance` / `confidence` / `status` /
`source_id` / `expires_at` / `metadata` 的任意子集。空请求体返回 `422`。
`status` 不可通过 PATCH 改为 `DELETED`。已删除记录不可修改。

### DELETE /api/v1/memories/{memory_id}

软删除：`status` 置为 `DELETED`，行保留，写入 `SOFT_DELETE` 审计记录。默认
列表不再返回，`?status=DELETED` 可查到。

---

## 5. 启动方式

### 完整启动（PowerShell）

```powershell
cd D:\JarvisAI\jme
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

脚本依次执行：检查 Python → 创建 `.venv`（不存在时）→ 安装依赖 →
初始化数据库 → 打印 API Token → 启动服务。

### 停止

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stop.ps1
```

或在服务控制台按 `Ctrl+C`。

### 仅初始化数据库

```powershell
cd D:\JarvisAI\jme
.venv\Scripts\python.exe -m app.init_db
```

### 直接启动（开发）

```powershell
cd D:\JarvisAI\jme
.venv\Scripts\python.exe -m app
```

### 运行测试

```powershell
cd D:\JarvisAI\jme
.venv\Scripts\python.exe -m pytest
```

---

## 6. 实际运行结果

### 6.1 启动脚本实测

```
[JME] Project root: D:\JarvisAI\jme
[JME] System Python: 3.13.14
[JME] Installing dependencies...
[JME] Initializing database...
2026-11-10T18:27:25 INFO [jme] Database ready at D:\JarvisAI\jme\data\jme.db (schema version 1, 0 migration(s) applied now)
[JME] API token (from data\.jme_token): <<REDACTED-ROTATED>>
[JME] Starting FastAPI service. Press Ctrl+C to stop.
2026-11-10T18:27:26 INFO [jme] Database ready at D:\JarvisAI\jme\data\jme.db (0 migration(s) applied)
INFO:     Started server process [9192]
INFO:     Application startup complete.
INFO:     Uvicorn running on http://127.0.0.1:8777 (Press CTRL+C to quit)
```

### 6.2 接口实测

| 操作 | 结果 |
| --- | --- |
| `GET /health` | `200` → `{"status":"ok","version":"1.0.0","database_connected":true,"schema_version":1}` |
| `GET /api/v1/system/info` | `200`，返回 Python 3.13.14、sqlite、数据目录、六种类型、三种状态 |
| `POST /api/v1/memories` | `201`，返回完整记录，id `16e7b519ae1b499b89479b395fed4389` |
| `GET /api/v1/memories/{id}` | `200`，`accessed_at` 被更新 |
| `PATCH /api/v1/memories/{id}` | `200`，`importance` 8.5 → 9.5，`updated_at` 变化 |
| `GET /api/v1/memories?memory_type=PROJECT` | `200`，`meta.total=1` |
| `DELETE /api/v1/memories/{id}` | `200`，`status=DELETED` |
| `GET /api/v1/memories?status=DELETED` | `200`，记录仍在 |
| 无 Token / 错误 Token | `401` |
| 正确 Token | `200` |

### 6.3 持久化验收（关键）

1. 启动服务（`JME_API_TOKEN=<显式设置的测试值>`）。
2. `POST` 创建一条 `PROJECT` 记忆。
3. `PATCH` 修改该记忆。
4. 停止服务（连接被拒绝确认已停止）。
5. 重新启动服务。
6. `GET /api/v1/memories/{id}` → 记录完整返回，内容与修改后的值一致。

**结论：SQLite 持久化与服务重启后数据可读，验收标准达成。**

### 6.4 数据库实测

```
TABLES: memory_audit_logs, memory_records, memory_records_fts,
        memory_records_fts_config, memory_records_fts_data,
        memory_records_fts_docsize, memory_records_fts_idx,
        memory_sources, schema_migrations, system_settings
TRIGGERS: memory_records_ad, memory_records_ai, memory_records_au
MIGRATIONS: version=1, name=initial_schema
SETTINGS: jme.fts5_enabled=1, jme.schema_version=1
AUDIT: CREATE, UPDATE, SOFT_DELETE
FTS MATCH 'restart' → rowid 1
journal_mode=wal
```

### 6.5 停止脚本实测

```
[JME] Stopped process 9192 (python3.13) listening on port 8777.
```

随后 `/health` 连接被拒绝，服务确实退出。

---

## 7. pytest 测试结果

```
54 passed, 1 warning in 3.84s
```

警告为 starlette/httpx 的 `TestClient` 弃用提示，不影响功能。

测试分布：

| 文件 | 数量 | 覆盖 |
| --- | --- | --- |
| `test_health.py` | 3 | 服务启动、健康检查、数据库不可用降级 |
| `test_system_info.py` | 3 | 系统信息、Token 需求、Bearer 认证 |
| `test_auth.py` | 6 | 缺失/错误 Token、Token 不回显、写操作需认证 |
| `test_memories_crud.py` | 16 | 新建、读取、修改、软删除、审计、双重删除 |
| `test_memories_query.py` | 8 | 类型筛选、状态筛选、分页、排序、空结果 |
| `test_validation.py` | 12 | 非法类型、超长内容、越界数值、未知字段、非法排序、错误不泄露内部信息 |
| `test_db.py` | 8 | 初始化、迁移幂等、外键、WAL、FTS5 建表与索引、异常路径、API 503 |

所有测试使用 pytest `tmp_path` 下的独立临时数据库，不触碰
`data/jme.db`。

---

## 8. Python 环境与依赖信息

| 组件 | 版本 |
| --- | --- |
| Python | 3.13.14 |
| fastapi | 0.162.2 |
| uvicorn | 0.54.0 |
| pydantic | 2.14.3 |
| SQLAlchemy | 2.1.8 |
| pytest | 9.2.0 |
| httpx | 0.28.1 |
| SQLite | 3.50.4（启用 FTS5） |

虚拟环境：`D:\JarvisAI\jme\.venv`（独立，未污染系统 Python）。

`requirements.txt` 使用下限约束，实际安装版本如上。

---

## 9. 安全配置说明

| 项 | 实现 |
| --- | --- |
| API Token | 环境变量 `JME_API_TOKEN` 优先；未设置时首次启动生成随机 Token 写入 `data/.jme_token` |
| Token 存储 | 不写入 Git（`.gitignore` 排除），不打印到日志 |
| Token 比较 | `hmac.compare_digest`，防时序侧信道 |
| 日志脱敏 | `TokenRedactingFilter` 替换日志中的 Token |
| 监听地址 | 默认 `127.0.0.1`；绑定 `0.0.0.0` 必须显式设置 `JME_ALLOW_REMOTE=1` |
| CORS | 默认关闭；仅在 `JME_CORS_ORIGINS` 显式列出时启用 |
| 输入校验 | 长度、类型、枚举、ISO-8601 时间、未知字段全部在 schema 层拒绝 |
| 错误响应 | 不包含堆栈、SQL、文件路径、请求体；数据库异常统一返回 `503 database_error` |
| 数据库 | 外键约束开启，写入使用事务，异常不静默吞掉 |

---

## 10. Git 工作区状态

```
$ git status --short -- jme
?? jme/
```

`jme/` 为新增未跟踪目录。按要求**未执行任何 Git 提交**，未执行 `reset`、
`clean` 或强制 `checkout`。

既有工作区状态未被本轮改动影响（`app/`、`src/`、`tests/` 等既有修改保持
原样）。

---

## 11. 已知问题与下一阶段建议

### 已知问题

1. `memory_records_fts` 已建好并验证可查，但尚未暴露搜索接口。
2. `memory_sources` 表已建，但无管理接口，`source_id` 目前只能由调用方直接
   传入字符串。
3. 无记忆衰减、保留策略、归档任务。
4. 无 TLS；设计上仅用于本机或显式配置的受控网络。
5. `GET /{id}` 会写入 `accessed_at`，因此不是严格幂等的读操作。
6. 数据库无加密；文件级保护依赖操作系统权限。
7. `data/jme.db-wal` 在服务停止后可能短暂残留，属 WAL 正常行为。

### 下一阶段建议（JME-2）

1. 增加 `GET /api/v1/memories/search?q=...`，基于 FTS5 返回匹配结果。
2. 增加 `memory_sources` 的 CRUD 接口，并在创建记忆时校验 `source_id` 存在。
3. 增加归档/保留策略与后台清理任务。
4. 增加审计日志查询接口。
5. 增加导入/导出与备份工具。
6. JME-4 再接入 Qdrant 作为可重建索引，SQLite 仍为唯一权威数据源。