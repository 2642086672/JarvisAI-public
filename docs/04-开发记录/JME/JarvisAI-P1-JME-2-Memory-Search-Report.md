# JarvisAI P1 · JME-2 记忆管理与全文检索 — 交付报告

| 项目 | 内容 |
| --- | --- |
| 阶段 | JME-2（检索、来源、审计、归档、导出、备份） |
| 开发类型 | 实际功能开发 |
| 交付时间 | 2026-11-10 |
| 服务版本 | `1.0.0` |
| Schema 版本 | `2`（`search_index_and_sources`） |
| 测试 | 105 passed |
| Git 提交 | 未提交（按要求不提交 Git） |

---

## 0. 开发前处置

### 0.1 JME-1 备份

备份目录：`D:\JarvisAI\jme-backups\JME-1-pre-JME-2-20261110-184231\`

| 内容 | 说明 |
| --- | --- |
| `project/app`、`project/tests`、`project/scripts`、`project/data` | 源码与数据目录副本 |
| `project/requirements.txt`、`pytest.ini`、`.env.example`、`.gitignore`、`README.md` | 配置副本 |
| `database/jme-JME-1-backup.db` | SQLite 在线备份 API 生成的一致性备份 |

`.venv` 未纳入备份（可由 `requirements.txt` 重建）。

### 0.2 Token 轮换

JME-1 报告中曾出现真实 API Token，已执行轮换：

1. 重新生成 `jme/data/.jme_token`，旧 Token 立即失效。
2. 将 `deliverables/reports/JarvisAI-P1-JME-1-Memory-Engine-Report.md` 中的
   Token 替换为 `<<REDACTED-ROTATED>>`。
3. 全仓扫描确认无残留：`no residual token`。

本报告不包含任何真实 Token。

---

## 1. 新增与修改文件

### 1.1 新增（应用）

| 文件 | 作用 |
| --- | --- |
| `app/core/search.py` | 中文分词适配层：CJK 单字 + 重叠二字组，ASCII 整词；查询表达式构造 |
| `app/database/search_index.py` | FTS5 可用性检查、索引重建（`search_text` 回填 + `rebuild`） |
| `app/database/backup.py` | 一致性备份、完整性校验、安全恢复 |
| `app/repositories/source_repository.py` | `memory_sources` 持久化 |
| `app/services/source_service.py` | 来源业务逻辑与事务 |
| `app/schemas/source.py` | 来源请求/响应模型、`SourceType` 枚举 |
| `app/api/routes/sources.py` | 来源 CRUD 路由 |
| `scripts/backup_db.py` | 备份脚本 |
| `scripts/restore_db.py` | 恢复脚本（校验 + 安全备份 + 清理 WAL） |
| `scripts/export_memories.py` | JSON 导出脚本 |
| `scripts/backup.ps1`、`restore.ps1`、`export.ps1` | PowerShell 包装 |

### 1.2 新增（测试）

| 文件 | 覆盖 |
| --- | --- |
| `tests/test_search.py` | 中文/英文检索、筛选、分页、注入、FTS 不可用 |
| `tests/test_sources.py` | 来源 CRUD、非法类型、source_id 校验、删除安全 |
| `tests/test_audit_logs.py` | 审计查询、排序、分页、敏感信息 |
| `tests/test_archive.py` | 归档/恢复/转换校验 |
| `tests/test_export.py` | 导出内容、筛选、无 Token |
| `tests/test_backup_restore.py` | 备份、校验、恢复、安全副本、WAL 清理 |

### 1.3 修改

| 文件 | 修改内容 |
| --- | --- |
| `app/database/migrations.py` | 新增迁移版本 2 |
| `app/database/models.py` | `MemoryRecord` 新增 `search_text` |
| `app/repositories/memory_repository.py` | 新增 `source_exists`、`search` |
| `app/services/memory_service.py` | 写入 `search_text`、`source_id` 校验、状态转换校验、`search`、`audit_logs`、`export_memories` |
| `app/schemas/memory.py` | 新增搜索、审计、导出相关模型 |
| `app/api/routes/memories.py` | 新增 `/search`、`/{id}/audit-logs` |
| `app/api/routes/__init__.py` | 导出 `sources_router` |
| `app/container.py` | 新增 `source_service` |
| `app/core/errors.py` | 新增 `SearchUnavailableError` |
| `app/main.py` | 挂载来源路由、启动时重建检索索引 |
| `README.md`、`.gitignore` | JME-2 文档与忽略规则 |

**未修改 JarvisAI 原有 React Native / Provider / Persona / ChatEngine 任何文件。**

---

## 2. API 接口说明

### 2.1 全文检索

```
GET /api/v1/memories/search
```

| 参数 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `q` | string 1–500 | 必填 | 空串返回 422 |
| `memory_type` | enum | — | 类型筛选 |
| `status` | enum | ACTIVE | 状态筛选 |
| `page` | int ≥ 1 | 1 | |
| `page_size` | int 1–100 | 20 | |

响应 `data` 字段：`memory_id`、`content`、`summary`、`memory_type`、
`importance`、`confidence`、`created_at`、`rank`。按 bm25 相关度升序。

### 2.2 Memory Sources

```
GET    /api/v1/memory-sources?source_type=&page=&page_size=&sort_order=
POST   /api/v1/memory-sources
GET    /api/v1/memory-sources/{source_id}
PATCH  /api/v1/memory-sources/{source_id}
DELETE /api/v1/memory-sources/{source_id}
```

`source_type`：`CHAT` / `FILE` / `IMPORT` / `MANUAL` / `API` / `NOTE` / `OTHER`。
`source_name` 必填（1–255）。`uri` 可空（≤2048）。

删除返回 `{"id": ..., "unlinked_memories": N}`。

### 2.3 审计日志

```
GET /api/v1/memories/{memory_id}/audit-logs?page=&page_size=&sort_order=
```

返回 `action`、`actor`、`detail`、`created_at`。

### 2.4 归档与恢复

`PATCH /api/v1/memories/{id}` 的 `status` 字段：

| 当前状态 | 允许目标 | 说明 |
| --- | --- | --- |
| ACTIVE | ARCHIVED | 归档 |
| ARCHIVED | ACTIVE | 恢复 |
| ACTIVE / ARCHIVED | ACTIVE / ARCHIVED（同值） | 无操作成功 |
| ACTIVE / ARCHIVED | DELETED | 422，用 `DELETE` |
| DELETED | 任意 | 422 |

### 2.5 所有新增接口均需 API Token

未带 Token 一律 401。

---

## 3. 数据库变更说明

迁移 `version=2, name=search_index_and_sources`：

| 变更 | 内容 |
| --- | --- |
| 新增列 | `memory_records.search_text TEXT` |
| 新增表 | `memory_records_fts_zh`（FTS5 外部内容表，`content='memory_records'`，`tokenize='unicode61 remove_diacritics 2'`） |
| 新增触发器 | `memory_records_zh_ai` / `_zh_ad` / `_zh_au` |
| 新增索引 | `idx_memory_sources_type`、`idx_memory_sources_name`、`idx_memory_audit_created_at` |

JME-1 的表结构与索引保持不变，只是新增。服务启动时自动应用迁移并重建检索索引，因此 JME-1 时期的记忆同样可被检索。

### 中文检索适配方案

SQLite FTS5 的 `unicode61` 分词器把整段中文当作一个 token，中文检索必然
返回空。JME-2 用纯 Python 适配层解决：

- **索引**：ASCII 词保留整词并小写；CJK 段展开为单字 + 重叠二字组。
- **查询**：同样规则分词，逐个加双引号后 `AND` 连接。

实测（真实 SQLite）：

| 查询 | 结果 |
| --- | --- |
| `中文交流`（4 字） | 命中 |
| `简洁`（2 字） | 命中 |
| `访`（1 字） | 命中 |
| `机器学习`（4 字） | 命中 |
| `quick`（英文） | 命中 |
| `" OR 1=1 --` | 0 结果，无注入 |
| `量子计算机`（无匹配） | 空列表，`total=0` |

查询 token 全部是带引号的字符串，FTS5 操作符不会被注入。

---

## 4. 全量 pytest 结果

```
105 passed, 1 warning in 8.98s
```

警告为 starlette/httpx 的 `TestClient` 弃用提示，不影响功能。

| 文件 | 数量 |
| --- | --- |
| `test_health.py` | 3 |
| `test_system_info.py` | 3 |
| `test_auth.py` | 6 |
| `test_memories_crud.py` | 16 |
| `test_memories_query.py` | 8 |
| `test_validation.py` | 12 |
| `test_db.py` | 8 |
| `test_search.py` | 13 |
| `test_sources.py` | 12 |
| `test_audit_logs.py` | 7 |
| `test_archive.py` | 8 |
| `test_export.py` | 5 |
| `test_backup_restore.py` | 7 |
| **合计** | **105** |

所有测试使用 pytest `tmp_path` 下的独立临时数据库。

---

## 5. 真实服务运行结果

### 5.1 启动

```
2026-11-10T18:57:04 INFO [jme] Database ready at D:\JarvisAI\jme\data\jme.db (schema version 2, 1 migration(s) applied now)
INFO:     Uvicorn running on http://127.0.0.1:8777 (Press CTRL+C to quit)
```

`GET /health` → `{"status":"ok","version":"1.0.0","database_connected":true,"schema_version":2}`

### 5.2 接口实测汇总

| 操作 | 结果 |
| --- | --- |
| `POST /api/v1/memory-sources` | 201，返回 `id`、`source_type=CHAT`、`source_name=用户访谈` |
| `GET /api/v1/memory-sources` | 200，`total=1` |
| `POST /api/v1/memories`（中文，带 source_id） | 201，`source_id` 正确写入 |
| `GET /api/v1/memories/search?q=中文交流` | 1 条，`rank=-2.40e-6` |
| `GET /api/v1/memories/search?q=简洁` | 1 条 |
| `GET /api/v1/memories/search?q=quick` | 1 条 |
| `GET /api/v1/memories/search?q=` | 422 |
| `GET /api/v1/memories/search?q=" OR 1=1 --` | 0 条，无注入 |
| `POST /api/v1/memories`（source_id 不存在） | 422 |
| `PATCH /api/v1/memories/{id}` `ACTIVE→ARCHIVED` | 200，`status=ARCHIVED` |
| `PATCH /api/v1/memories/{id}` `ARCHIVED→ACTIVE` | 200，`status=ACTIVE` |
| `PATCH /api/v1/memories/{id}` `ACTIVE→DELETED` | 422 |
| `GET /api/v1/memories/{id}/audit-logs` | 200，含 CREATE/UPDATE/SOFT_DELETE |
| `DELETE /api/v1/memory-sources/{id}` | 200，`unlinked_memories=1` |
| 删除来源后读取记忆 | 200，记录仍在，`source_id=null` |
| 删除来源后中文检索 | 仍命中 |

### 5.3 停止

```
[JME] Stopped process 23168 (python3.13) listening on port 8777.
```

---

## 6. 记忆搜索实测

在真实 `data/jme.db`（schema v2）上执行：

```
q=中文交流  → total=1  memory_id=7b5b9b06...  content=用户偏好使用中文交流，喜欢简洁直接的回答
q=简洁      → total=1  同上
q=quick     → total=1  memory_id=f0cc714c...  content=the quick brown fox jumps over the lazy dog
q=量子计算机 → total=0  data=[]
```

备份恢复后再次执行 `q=中文交流`，仍然命中同一条记录。

---

## 7. JSON 导出实测

```
$ .venv/Scripts/python.exe scripts/export_memories.py -o exports/jme-live-export.json
OK: 2 memories, 1 sources -> exports\jme-live-export.json
```

导出结构：

```json
{
  "format": "jme-export",
  "version": 1,
  "generated_at": "2026-11-10T10:58:10.761307+00:00",
  "filters": { "memory_type": null, "status": "ACTIVE" },
  "counts": { "memories": 2, "sources": 1 },
  "memories": [ { "id": "...", "memory_type": "SEMANTIC", "content": "用户偏好...", "source_id": "...", "...": "..." } ],
  "sources": [ { "id": "...", "source_type": "CHAT", "source_name": "用户访谈", "uri": "chat://session-001" } ]
}
```

导出包含来源关系，不含 API Token（由 `test_export_contains_no_token` 保证）。

---

## 8. 数据库备份恢复实测

### 8.1 备份

```
$ .venv/Scripts/python.exe scripts/backup_db.py -o backups/jme-live-backup.db
{
  "path": "backups\jme-live-backup.db",
  "integrity": "ok",
  "schema_version": 2,
  "counts": {
    "schema_migrations": 2, "system_settings": 2, "memory_records": 3,
    "memory_sources": 1, "memory_audit_logs": 7
  }
}
```

使用 SQLite 在线备份 API（`Connection.backup`），不是简单复制主文件，因此
WAL 写入期间也不会产生撕裂副本。

### 8.2 恢复前校验

```
$ .venv/Scripts/python.exe scripts/restore_db.py backups/jme-live-backup.db --dry-run
BACKUP VERIFIED: integrity=ok, schema_version=2, counts={...}
Dry run: nothing was written.
```

### 8.3 恢复

```
$ .venv/Scripts/python.exe scripts/restore_db.py backups/jme-live-backup.db --force
Safety copy of previous database: D:\JarvisAI\jme\data\backups\jme.db.pre-restore-20261110-185837
OK: restored schema v2 (3 memories) -> D:\JarvisAI\jme\data\jme.db
integrity after restore: ok
```

恢复后重启服务：

- 中文记忆 `source_id` 恢复为 `3469acb29dcb43879121cecce2c91862`（删除来源后
  被置空，恢复后回来了）。
- `GET /api/v1/memory-sources` 返回该来源。
- `q=中文交流` 检索再次命中。

未加 `--force` 时若目标已存在，脚本拒绝执行并返回非零退出码。

---

## 9. Git 状态

```
$ git status --short
?? jme/                         # 新增未跟踪目录（JME-1 + JME-2）
?? jme-backups/                 # JME-1 备份
?? deliverables/reports/JarvisAI-P1-JME-2-Memory-Search-Report.md
```

按要求**未执行任何 Git 提交**，未执行 `reset`、`clean` 或强制 `checkout`。
JarvisAI 既有工作区的修改保持原样。

---

## 10. 已知问题

1. 中文分词是字符 bigram/unigram 方案，不是真正的语义分词。单字查询
   （如 `的`）会命中大量记录，这是无真正分词器时的预期行为。
2. 检索只匹配 `content` 与 `summary`，不匹配 `metadata`。
3. `memory_records_fts`（JME-1 的 unicode61 表）仍保留但检索接口不使用它；
   中文检索走 `memory_records_fts_zh`。
4. 索引重建在启动时执行，数据量极大时会有可感知的启动延迟。当前为本地规模，
   可接受。
5. 恢复数据库需要先停止服务；脚本不会替你停止进程。
6. 导出为全量分页读取（单次最多 1,000,000 条），超大规模数据需要流式导出。
7. 备份文件本身不加密，依赖文件系统权限保护。

### 下一阶段建议（JME-3）

1. 增加检索接口的高亮片段（snippet）返回。
2. 支持 `metadata` 与来源名称参与检索。
3. 增加审计日志的全局查询接口（跨记忆）。
4. 导出改为流式写入并支持增量导出。
5. 备份加密与保留策略（自动清理旧备份）。
6. 真正的中文分词器（如 jieba 预分词后写入 `search_text`），替换现有
   bigram 适配层而不改动接口。
