# JME 当前实现状态核查（只读实证）

- 核查对象：`D:/JarvisAI` 当前磁盘状态（非历史报告描述）
- 核查方式：只读文件读取 + 静态分析 + 只读命令（`git status` / `git log` / `pytest --collect-only`）
- 核查约束：未修改任何生产代码、数据库、环境变量、Git 状态；未连接或写入 `jme/data/jme.db`；未执行 `git commit/push/reset/clean`；未执行任何 pytest 用例（仅收集）
- Python 环境：`python --version` = Python 3.13.14（全局，缺 fastapi）；`jme/.venv/Scripts/python.exe` 存在且依赖齐全 [实测结果]

## 0. 证据等级标注体系

每条结论后标注其一：

- `[源码证据]` 直接来自当前源码，必带 `文件路径:行号`
- `[实测结果]` 本机本次实际运行命令的真实输出
- `[项目文档]` 来自仓库内既有报告/文档（须区分「报告声称」与「代码现状」）
- `[未验证]` 本次未核实、或需要连接生产库/执行用例才能确认

---

## 1. 数据库迁移与表清单

### 1.1 迁移版本与运行器现状

- `MIGRATIONS` 是纯数据元组，定义 v1..v6 共 6 个版本；`code_version = MIGRATIONS[-1].version` = 6 [源码证据] `jme/app/database/migrations.py:47-490`、`jme/app/database/migrations.py:656`
- 各版本名：v1 `initial_schema`、v2 `search_index_and_sources`、v3 `memory_candidates`、v4 `hybrid_vector_index`、v5 `memory_lifecycle`、v6 `memory_security_gate` [源码证据] `jme/app/database/migrations.py:48-336`
- **当前处于「第一阶段：只读检视 + 全量阻断」状态**：`apply_pending()` / `initialize()` / `rollback_v6()` / `initialize_database()` 一律抛 `MigrationBlocked`；`apply_pending()` 仅在抛异常前做一次只读 `inspect_schema()` [源码证据] `jme/app/database/migrations.py:1-13`、`jme/app/database/migrations.py:728-753`
- `current_version()` 纯 SELECT 读 `schema_migrations`，不建表 [源码证据] `jme/app/database/migrations.py:627-642`
- `inspect_schema()` 用 sqlite3 只读 URI（`file:...?mode=ro`）打开库，只读 `sqlite_master` / `schema_migrations`，检测 v6 部分残留（`PARTIAL_V6`）与缺号（`MISSING_MIDDLE`）[源码证据] `jme/app/database/migrations.py:608-618`、`jme/app/database/migrations.py:644-726`
- `MIGRATION_V6_ROLLBACK_SQL` 定义了人工回滚 v6 的 19 条 DROP/DELETE 语句，但无任何执行入口 [源码证据] `jme/app/database/migrations.py:496-516`、`jme/app/database/migrations.py:746-748`
- 启动链 `create_app()` 不打开任何 DB 连接、不初始化/迁移/建索引 [源码证据] `jme/app/main.py:30-53`
- `init_db.py` 的 `main()` 打印禁用说明后 `sys.exit(2)` [源码证据] `jme/app/init_db.py:7-20`
- 生产库实际 `MAX(version)`（报告基线称 v5）本次未连接核实 [未验证]

### 1.2 全部正式表（20 张，含版本辅助表）

| # | 表名 | 引入版本 | 关键列 / 约束 | 证据 |
|---|---|---|---|---|
| 1 | `schema_migrations` | 常量 SQL | `version` PK, `name`, `applied_at` | [源码证据] `jme/app/database/migrations.py:29-35` |
| 2 | `system_settings` | v1 | `key` PK, `value`, `updated_at` | [源码证据] `jme/app/database/migrations.py:53-57` |
| 3 | `memory_sources` | v1 | `id` PK, `source_type`, `source_name`, `uri`, `created_at`, `updated_at` | [源码证据] `jme/app/database/migrations.py:60-67` |
| 4 | `memory_records` | v1 | `id` PK, `memory_type`, `content`, `summary`, `importance`(默认5.0), `confidence`(默认0.5), `status`(默认ACTIVE), `source_id` FK→memory_sources ON DELETE SET NULL, 时间戳, `expires_at`, `metadata_json` | [源码证据] `jme/app/database/migrations.py:70-85` |
| 5 | `memory_audit_logs` | v1 | `id` PK, `memory_id`, `action`, `actor`, `detail_json`, `created_at` | [源码证据] `jme/app/database/migrations.py:88-95` |
| 6 | `memory_candidates` | v3 | `id` PK, `conversation_id`, `source_id` FK, `memory_type`, `content`, `summary`, `importance`, `confidence`, `status`(默认PENDING), `duplicate_of`, `conflicts_with`, `extraction_engine`, `extracted_at`, `decided_at`, `decided_by`, `reject_reason`, `metadata_json` | [源码证据] `jme/app/database/migrations.py:182-201` |
| 7 | `vector_index_meta` | v4 | `key` PK, `value`, `updated_at` | [源码证据] `jme/app/database/migrations.py:216-220` |
| 8 | `memory_summaries` | v5 | `id` PK, `title`, `content`, `summary_type`, `memory_type`, `memory_ids_json`, `source_ids_json`, `status`(默认PENDING), `confidence`, `engine`(默认local), `confirmed_at/by`, `rejected_at/by`, `reject_reason`, `metadata_json` | [源码证据] `jme/app/database/migrations.py:230-249` |
| 9 | `memory_corrections` | v5 | `id` PK, `memory_id_a`, `memory_id_b`, `detected_at`, `status`(默认PENDING), `chosen_memory_id`, `corrected_content`, `reason`, `source`, `before_state_json`, `after_state_json`, `resolved_at/by`, `metadata_json` | [源码证据] `jme/app/database/migrations.py:256-272` |
| 10 | `memory_merges` | v5 | `id` PK, `status`(默认PENDING), `target_memory_id`, `merged_memory_ids_json`, `new_content`, `new_summary`, `reason`, `resolved_at/by` | [源码证据] `jme/app/database/migrations.py:279-292` |
| 11 | `memory_archive_records` | v5 | `id` PK, `memory_id`, `reason`, `source`, `previous_status`, `archived_at`, `restored_at/by` | [源码证据] `jme/app/database/migrations.py:297-307` |
| 12 | `memory_lifecycle_reviews` | v5 | `id` PK, `memory_id`, `review_type`, `action`, `previous_expires_at`, `new_expires_at`, `note`, `actor`, `created_at` | [源码证据] `jme/app/database/migrations.py:313-323` |
| 13 | `block_events` | v6 | `block_event_id` PK, `conversation_id`, `message_id`, `turn_id`, `category`, `hit_length`, `ruleset_version`, `created_at`；唯一索引 `uq_block_events_turn(conversation_id,message_id,turn_id,category)` | [源码证据] `jme/app/database/migrations.py:362-374` |
| 14 | `extraction_events` | v6 | `event_id` PK, `conversation_id`, `message_id`, `turn_id`, `event_type`, `ignore_reason_enum`, `app_decision_reported`, `server_security_result`, `final_result`, `ruleset_version`, `created_at`；唯一索引 `(conversation_id,message_id,turn_id,event_type,ignore_reason_enum)` | [源码证据] `jme/app/database/migrations.py:378-394` |
| 15 | `approval_events` | v6 | `event_id` PK, `candidate_id` NOT NULL, `decision`, `decision_version`, `content_fingerprint`, `ruleset_version`, `idempotency_key`, `memory_id`, `actor_label`, `client_actor_claim`, `authentication_level`(默认API_TOKEN_SHARED), `device_id`, `interaction_id`, `authorization_verification_result`(默认NOT_VERIFIED), `transaction_result`(默认UNKNOWN), `operation_result`(默认INDETERMINATE), `error_code`, `created_at`, `confirmed_at`；偏唯一索引 `uq_approval_success` | [源码证据] `jme/app/database/migrations.py:398-426` |
| 16 | `grants` | v6（预留 003-C） | `grant_id` PK, `grant_type`, `candidate_id` FK ON DELETE SET NULL, `decision_version`, `content_fingerprint`, `ruleset_version`, `device_id`, `key_version`, `nonce` UNIQUE, `signature`, `pii_categories_json`, `disclosure_version`, `policy_id`, `scope_json`, `policy_version`, `issued_at`, `expires_at`, `status`(默认ISSUED), `consumed_at`, `revoked_at`, `invalidated_reason`, `interaction_id` | [源码证据] `jme/app/database/migrations.py:427-453` |
| 17 | `device_registry` | v6（预留 003-C） | `(device_id, key_version)` 复合 PK, `public_key`, `fingerprint`, `platform`, `build_type`, `status`(默认ACTIVE), `paired_at/by`, `revoked_at` | [源码证据] `jme/app/database/migrations.py:455-467` |
| 18 | `pairing_codes` | v6（预留 003-C） | `code_hash` PK, `device_id`, `expires_at`, `consumed_at`, `created_at` | [源码证据] `jme/app/database/migrations.py:468-474` |
| 19 | `memory_rejections` | v6 | `dedup_key` PK, `candidate_id`, `reason_code`, `rejected_at` | [源码证据] `jme/app/database/migrations.py:475-480` |
| 20 | `secret_key_versions` | v6（预留 003-C） | `key_version` PK, `created_at`, `status`(默认ACTIVE), `rotated_at`, `retired_at` | [源码证据] `jme/app/database/migrations.py:481-487` |

### 1.3 对 `memory_records` 的 ALTER 增列（跨版本）

- v2：`search_text` [源码证据] `jme/app/database/migrations.py:141`
- v4：`vector_status` NOT NULL DEFAULT 'PENDING'、`vector_updated_at` [源码证据] `jme/app/database/migrations.py:212-213`
- v5：`forgotten_at`、`forget_reason`、`merged_into` [源码证据] `jme/app/database/migrations.py:327-330`
- v6：`source_candidate_id` + 偏唯一索引 `uq_memory_records_candidate` [源码证据] `jme/app/database/migrations.py:340-343`

### 1.4 对 `memory_candidates` 的 ALTER 增列（v6）

`scan_status`(默认LEGACY_UNSCANNED)、`decision_version`(默认1)、`content_fingerprint`、`ruleset_version`、`required_grants_json`、`message_id`、`turn_id`、`app_decision_reported`、`server_security_result`、`final_result` [源码证据] `jme/app/database/migrations.py:348-358`

### 1.5 FTS5 虚表定义（2 张 + 8 个触发器）

- `memory_records_fts`（v1）：`fts5(content, summary, content='memory_records', content_rowid='rowid')`；配 `memory_records_ai` / `_ad` / `_au` 三个触发器（AFTER INSERT/DELETE/UPDATE 同步 FTS）[源码证据] `jme/app/database/migrations.py:104-133`
- `memory_records_fts_zh`（v2）：`fts5(search_text, content='memory_records', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2')`；配 `memory_records_zh_ai` / `_ad` / `_au` 三个触发器 [源码证据] `jme/app/database/migrations.py:146-175`
- FTS5 为可选项：`fts5_statements` 与普通 `statements` 分离，取决于 `ENABLE_FTS5` 编译选项 [源码证据] `jme/app/database/migrations.py:38-44`、`jme/app/database/migrations.py:519-526`
- `search_text` 由 Python 分词写入（SQLite 无 CJK tokenizer），`rebuild_search_index()` 重算并重灌 FTS 索引 [源码证据] `jme/app/database/search_index.py:1-6`、`jme/app/database/search_index.py:34-51`、`jme/app/core/search.py:28`

### 1.6 ORM 映射

`models.py` 映射了 13 个类：`SystemSetting`、`MemorySource`、`MemoryRecord`、`VectorIndexMeta`、`MemoryCandidate`、`MemoryAuditLog`、`MemorySummary`、`MemoryCorrection`、`MemoryMerge`、`MemoryArchiveRecord`、`MemoryLifecycleReview`（另含 `Base`）[源码证据] `jme/app/database/models.py:16-244`。v6 的 `block_events` 等 8 张事件/授权表无 ORM 类，走 `security_event_repository.py` 的 raw SQL [源码证据] `jme/app/repositories/security_event_repository.py:33-320`

---

## 2. 三大检索组件真实角色与混合检索算法

### 2.1 SQLite —— 唯一权威事实源

- README 明写 "SQLite is the single source of truth. A vector index may be added later as a rebuildable cache, never as the authoritative store." [项目文档] `jme/README.md:7-8`
- 混合检索时，FTS5 与向量命中都回查 SQLite 取权威字段；SQLite 中已不存在的向量命中直接跳过 [源码证据] `jme/app/services/hybrid_search_service.py:135-185`
- `MemoryService.create()` 写入前过安全门、写审计、再（尽力）建向量索引 [源码证据] `jme/app/services/memory_service.py:138-193`

### 2.2 FTS5 —— 关键词检索（SQLite 内建，2 张虚表）

- 两张虚表定义见 §1.5；中文检索用 `memory_records_fts_zh` + `segment_for_index()` 生成的 `search_text` [源码证据] `jme/app/services/hybrid_search_service.py:71-86`、`jme/app/database/search_index.py:14-31`
- `zh_index_available()` 检查表是否存在，缺失时 FTS 分支被跳过并降级 [源码证据] `jme/app/database/search_index.py:23-31`、`jme/app/services/hybrid_search_service.py:87-88`

### 2.3 Qdrant —— **嵌入式本地文件模式，不是独立服务**

- 文档串直述 "Uses qdrant-client in embedded file storage mode (data/qdrant) or in-memory mode (:memory:)" [源码证据] `jme/app/services/vector_store.py:1-5`
- 构造只有两种：`QdrantClient(":memory:")` 或 `QdrantClient(path=str(p))`；`p.mkdir(parents=True, exist_ok=True)` 在本地建目录 [源码证据] `jme/app/services/vector_store.py:76-98`
- 默认参数：`path="data/qdrant"`、`collection_name="memories"`、`dimension=512`、`distance=Distance.COSINE` [源码证据] `jme/app/services/vector_store.py:59-66`
- 容器按 `settings.qdrant_path`（默认 `data/qdrant`）本地实例化，无 URL / host / port / gRPC 配置 [源码证据] `jme/app/container.py:29-39`、`jme/app/config.py:115-119`、`jme/app/config.py:97-101`
- 检索用 `query_points()`，过滤 `memory_type` / `status=ACTIVE` [源码证据] `jme/app/services/vector_store.py:196-236`
- 结论：**全仓未发现任何连接独立 Qdrant 服务的配置**（无 host/port/api-key 字段）[源码证据] `jme/app/config.py:63-208`

### 2.4 混合检索算法 —— 确认是加权 RRF（Reciprocal Rank Fusion）

- 文档串明写 "applies Reciprocal Rank Fusion (RRF) for deduplication and ranking" [源码证据] `jme/app/services/hybrid_search_service.py:1-5`
- 分别取 FTS5 候选与向量候选，各按名次记 `rank` [源码证据] `jme/app/services/hybrid_search_service.py:68-113`
- 融合公式：`rrf = w_fts/(k+fts_rank) + w_vec/(k+vec_rank)`，再归一化 `score = min(round(rrf/max_rrf,4),1.0)` [源码证据] `jme/app/services/hybrid_search_service.py:158-164`
- 参数来自配置：`hybrid_rrf_k=60`、`hybrid_fts_weight=1.0`、`hybrid_vector_weight=1.0`、`hybrid_max_candidates=50` [源码证据] `jme/app/services/hybrid_search_service.py:63-66`、`jme/app/config.py:102-105`
- 排序 `rrf_score DESC, importance DESC, created_at DESC`，再分页 [源码证据] `jme/app/services/hybrid_search_service.py:204-212`
- 降级：embedding 不可用或向量库未就绪时 `degraded=True`，只用 FTS5（max_rrf 退化为 `w_fts/(k+1)`）[源码证据] `jme/app/services/hybrid_search_service.py:90-95`、`jme/app/services/hybrid_search_service.py:129-133`
- Embedding 提供者三选一：`FastembedEmbeddingProvider`（默认模型 `BAAI/bge-small-zh-v1.5`）、`DeterministicEmbeddingProvider`、`DisabledEmbeddingProvider` [源码证据] `jme/app/services/embedding.py:81-278`、`jme/app/config.py:99-101`

### 2.5 向量状态一致性检查（4 个入口）

- `check_consistency()`：比对 `sqlite_ids`（ACTIVE 记忆）与 `qdrant_ids`，输出 `missing_in_qdrant` / `orphans_in_qdrant` / `is_consistent` [源码证据] `jme/app/services/hybrid_search_service.py:313-333`
- `reconcile_vector_state()`：非 ACTIVE 记录若仍有向量点则删除并把 `vector_status` 置 `REMOVED`，修复归档后仍自称 INDEXED 的历史问题 [源码证据] `jme/app/services/hybrid_search_service.py:357-400`
- `get_index_status()`：合并 Qdrant `get_status()` 与 SQLite `count_by_vector_status()`、`last_rebuild_at` 元数据 [源码证据] `jme/app/services/hybrid_search_service.py:335-355`
- `rebuild_index()`：重建集合、按 32 条分块 embed 并 `upsert_batch`，逐条把 `vector_status` 更新为 `INDEXED`/`FAILED`，写 `vector_index_meta`（`active_embedding_model`、`active_embedding_dimension`、`last_rebuild_at`、`rebuild_status`）[源码证据] `jme/app/services/hybrid_search_service.py:247-311`
- 行级状态字段 `vector_status` 默认 `PENDING` [源码证据] `jme/app/database/models.py:91-93`、`jme/app/database/migrations.py:212`
- 对应 API：`/index/status`、`/index/rebuild`、`/index/consistency`、`/index/reconcile` [项目文档] `deliverables/reports/_research/Master-Architecture-Decisions.md:51`

---

## 3. 关键模块定位（文件:行号）

| 功能 | 文件:行号 | 说明 |
|---|---|---|
| 记忆提取（编排，绝不建正式记忆） | `jme/app/services/extraction/engine.py:76-98`（类）、`:98-335`（`extract`）、`:456-622`（`_persist_candidates`） | 只写 PENDING/PENDING_AUTHORIZATION 候选与事件 [源码证据] |
| 本地提取 / 分句 + 安全标记 | `jme/app/services/extraction/local.py`、`jme/app/services/extraction/prompt.py` | 由 `engine.py:51-56` 导入 `extract_units_with_security` / `extract_locally` [源码证据] |
| 审核批准（原子事务） | `jme/app/services/approval_service.py:72-116`（`review`）、`:165-219`（`_load_and_verify`）、`:247-389`（`_commit_atomic`）、`:391-404`（`_confirm`） | 唯一能由候选创建 `memory_records` 的路径 [源码证据] |
| UNKNOWN 事务恢复 | `jme/app/services/approval_service.py:118-154` | `recover_unknown()` 按真实库状态收敛，不新建记忆 [源码证据] |
| 去重 / 指纹 | `jme/app/core/dedup.py:16-20`（阈值）、`:73-94`（`is_duplicate`）、`:97-117`（`is_conflict`）、`:120-131`（`find_matches`）；`jme/app/core/fingerprint.py:53-76`（`content_fingerprint` HMAC-SHA256） | 去重是 Jaccard + 归一化包含/包含阈值；指纹是从 `api_token` 派生的带密钥 HMAC，非裸 SHA256 [源码证据] |
| 冲突检测 | `jme/app/core/dedup.py:97-117`；`jme/app/services/reflection/local.py:84-101`（`detect_conflicts`）；`jme/app/services/reflection/engine.py:155-192` | 本地两两 `is_conflict`，LLM 失败回退本地 [源码证据] |
| 生命周期 | `jme/app/services/lifecycle_service.py:70`（类）、`:171-339`（总结/审核）、`:342-546`（冲突纠正）、`:548-713`（合并）、`:772-881`（到期）、`:899-1090`（归档/恢复/遗忘） | 所有"建议"落 PENDING 表，批准后才动正式记忆 [源码证据] |
| 反思总结 | `jme/app/services/reflection/engine.py:52-152`（`summarize`）、`:195-238`（`suggest_merge`）；`jme/app/services/reflection/local.py:29-81`（`build_summary`）、`:104-128`（`detect_duplicate_groups`）、`:131-154`（`build_merge_draft`） | LLM + 确定性本地兜底，默认无 provider 即纯本地 [源码证据] |
| 审计日志 | 表 `jme/app/database/migrations.py:88-95`；ORM `jme/app/database/models.py:147-155`；写入 `jme/app/repositories/memory_repository.py:148-167`（`add_audit`）、`:169-178`（`audit_trail`）；服务 `jme/app/services/memory_service.py:370`（`audit_logs`）；测试 `jme/tests/test_audit_logs.py` | `CREATE`/`IMPORT`/`SUMMARY_CONFIRM`/`CORRECTION_RESOLVE`/`MERGE_SOURCE` 等 action [源码证据] `jme/app/services/lifecycle_service.py:312-318`、`jme/app/services/memory_service.py:183-189` |
| 导入导出 | 服务 `jme/app/services/migration_service.py:43-44`（`EXPORT_FORMAT="jme-export"`, `SUPPORTED_SCHEMA_VERSION=5`）、`:104-229`（`export_document`）、`:258-309`（`preview_import`）、`:311-676`（`import_document`）；脚本 `jme/scripts/export_memories.py:27`、`jme/scripts/import_initial_memories.py:29`、`jme/scripts/backup_db.py:23`、`jme/scripts/restore_db.py:27` | 单事务导入、逐行安全扫描、去重、导入后重建向量 [源码证据] |
| 安全门 | `jme/app/core/security_gate.py:30`（`RULESET_VERSION="jme-secgate-1"`）、`:80-98`（`validate_client_value`）、`:114-139`（`scan_credentials`）、`:152-195`（`iter_metadata_strings`）、`:198-224`（`assert_writable`）、`:261-287`（`classify_candidate` / `required_grants_for`） | 凭据永久 BLOCK，PII 走双授权；命中的值不入库不回显 [源码证据] |
| 敏感规则集 | `jme/app/core/sensitive.py:15-61`（`_RULES`）、`:73-83`（`CREDENTIAL_CATEGORIES`/`PII_CATEGORIES`）、`:112-133`（`scan`）、`:140-177`（`redact`） | 私钥/JWT/OpenAI key/GitHub/AWS/Slack/DB URI/验证码/密码/身份证/银行卡/手机号/邮箱 [源码证据] |
| ORM 写入最后防线 | `jme/app/database/models.py:20-49`（`_scan_persisted_text` / `_register_write_gate`）、`:249-250`（对 `MemoryRecord`、`MemoryCandidate` 注册 before_insert/before_update） | 任何新调用者绕不过 flush 前 `assert_writable` [源码证据] |
| LLM 预算 | `jme/app/services/llm/budget.py:18-20`（`PERIOD_DAYS=30`, `SPENT_KEY`, `PERIOD_KEY`）、`:23-111`（`BudgetGuard`） | 滚动 30 天窗口，花费存 `system_settings`，超限抛 `BudgetExceededError`；被 `ExtractionEngine` 与 `ReflectionEngine` 复用 [源码证据] `jme/app/services/extraction/engine.py:89-94`、`jme/app/services/reflection/engine.py:83-100` |
| 安全事件持久化 | `jme/app/repositories/security_event_repository.py:38-88`（`record_block_event`）、`:90-148`（`record_extraction_event`）、`:168-230`（`prepare_approval_event`）、`:231-268`（`set_approval_result`）、`:269-320`（查询/统计） | [源码证据] |
| API 路由（提取/审核） | `jme/app/api/routes/extraction.py:39`（`/extract`）、`:46`（`/candidates`）、`:77`（`/candidates/{id}/approve`）、`:97`（`/reject`）、`:128`（`/block-events`）、`:167`（`/extraction-events`）、`:201`（`/extraction/stats`）、`:209`（`/approval/recover`） | 全部挂在 `/api/v1/memories` 前缀 + token 依赖 [源码证据] `jme/app/main.py:101-110` |
| 配置（参数全外置） | `jme/app/config.py:63-208`（`Settings` + `load_settings`，全部读 `JME_*` 环境变量） | `auto_save_enabled` 默认 False，旧的置信度自动批准路径已移除 [源码证据] `jme/app/config.py:89-92` |

---

## 4. 「建议与执行分离」机制

### 4.1 四张建议表的 PENDING → 批准 → 写入

- `memory_candidates`（v3）：状态枚举 `PENDING` / `PENDING_AUTHORIZATION` / `APPROVED` / `REJECTED` [源码证据] `jme/app/schemas/extraction.py:23-28`；提取时只写前两种 [源码证据] `jme/app/services/extraction/engine.py:552-557`、`jme/app/services/extraction/engine.py:578-608`
- `memory_candidates` 批准由 `ApprovalService.review()` 在**单事务**内完成：条件 UPDATE 候选状态（绑定 status+decision_version+content_fingerprint）→ 新建 `MemoryRecord` → 写 `CREATE` 审计 → 回填 `approval_events.memory_id` [源码证据] `jme/app/services/approval_service.py:247-372`
- **提取阶段绝不创建正式记忆**：文档串明写 "Extraction NEVER creates a formal memory"；`_count_by_status()` 中 `APPROVED` 恒为 0 [源码证据] `jme/app/services/extraction/engine.py:1-9`、`jme/app/services/extraction/engine.py:624-632`
- `memory_summaries`：PENDING → `CONFIRMED` 时**新建一条 REFLECTION 记忆**，注释 "The original memories are never overwritten or removed." [源码证据] `jme/app/services/lifecycle_service.py:269-339`（尤其 `:320-338`）
- `memory_corrections`：PENDING → `RESOLVED`，落败记忆保持原样；仅当显式提供 `corrected_content` 时才 `update` 所选记忆，并把 before/after 写入 `before_state_json`/`after_state_json` [源码证据] `jme/app/services/lifecycle_service.py:435-512`（尤其 `:485-496`）
- `memory_merges`：PENDING → `CONFIRMED`，先创建新合并记忆，再把原始记录状态置 `MERGED` 并写 `merged_into`，原始 content 保留在 SQLite、仅从向量索引移除 [源码证据] `jme/app/services/lifecycle_service.py:589-713`（尤其 `:645-658`、`:707-709`）
- 各表 `status` 默认值均为 `PENDING` [源码证据] `jme/app/database/migrations.py:191`、`:238`、`:261`、`:281`

### 4.2 保证原始记忆不被覆盖的字段与约束

- `memory_records.source_candidate_id` + 偏唯一索引 `uq_memory_records_candidate`：一个已批准候选最多对应一条正式记忆，历史行保持 NULL 且授权信息永不回填 [源码证据] `jme/app/database/migrations.py:340-343`、`:337-339`
- `uq_approval_success`（`candidate_id` 偏唯一，限 `SUCCEEDED`/`INDETERMINATE` 且未 ROLLED_BACK）：并发/重放批准无法产生第二条记忆 [源码证据] `jme/app/database/migrations.py:419-424`
- `content_fingerprint` + `decision_version`：批准前后各校验一次 HMAC，内容/元数据变更后批准依据失效（TOCTOU 防护）[源码证据] `jme/app/services/approval_service.py:196-205`、`jme/app/services/approval_service.py:279-287`
- `decided_by` 由服务端写死为 `server:user-approval`，客户端 `actor` 仅作未验证 claim 存入 `client_actor_claim` [源码证据] `jme/app/services/approval_service.py:48`、`:103-107`、`:312`
- `authorization_verification_result` 恒为 `NOT_VERIFIED`（`AUTH_PASSED` 保留给 003-C，003-B1 代码永不发出）[源码证据] `jme/app/core/security_gate.py:35-40`、`jme/app/services/approval_service.py:391-404`
- `merged_into` / `before_state_json` / `after_state_json` / `memory_audit_logs`：合并、纠正、归档都留痕 [源码证据] `jme/app/database/migrations.py:269-270`、`:330`、`jme/app/services/lifecycle_service.py:659-672`
- `memory_archive_records.previous_status` 支持恢复 [源码证据] `jme/app/database/migrations.py:302`
- `models.py` 的 ORM `before_insert`/`before_update` 门对 `MemoryRecord`、`MemoryCandidate` 生效：任何写入路径（含未知新调用者）在 flush 前都被 `assert_writable` 扫描 [源码证据] `jme/app/database/models.py:20-49`、`:246-250`

---

## 5. P0 数据安全治理状态

核查方法：先读 `deliverables/reports/` 下 P0-01/02/02A/03/03A/03A-Batch-A-B/03B 的结论段，再逐条回到当前代码确认「报告声称」是否「代码里确实存在」。

### 5.1 报告声称完成、且当前代码确实存在

| 项 | 报告声称 | 当前代码证据 |
|---|---|---|
| 迁移全量阻断 | [项目文档] `JarvisAI-Memory-2-P0-03-Implementation-Report.md:405-410` 停止声明 | [源码证据] `jme/app/database/migrations.py:728-753`、`jme/app/init_db.py:7-20`、`jme/app/main.py:30-53` |
| v6 部分残留检测 | [项目文档] P0-03 §5 | [源码证据] `jme/app/database/migrations.py:591-592`、`:573-584`、`:701-716` |
| `conftest.py` 会话守卫 + AST 两档扫描 | [项目文档] `...P0-03B-BatchB-Delivery-Report.md:79-121` | [源码证据] `jme/tests/conftest.py:590-628`、`:871-1030`；[实测结果] 本次 `.venv` collect-only 输出含 `[P0-03A AST] 扫描 110 个 .py；档1 命中 29（豁免后违规 0）；档2 已知风险 33` |
| 生产库三件套首尾快照守卫 | [项目文档] `...P0-03B-BatchB-Delivery-Report.md:173-183` | [源码证据] `jme/tests/conftest.py:843`、`:990-991`、`:1016-1029` |
| 临时库夹具工厂 | [项目文档] P0-03 §4.8 | [源码证据] `jme/tests/_fixtures/schema_factory.py`（Glob 实测存在） |
| 安全专项用例 | [项目文档] P0-03B §6.2「27 passed」 | [实测结果] `jme/tests/test_startup_safety.py`（Glob 存在）收集到 27 例；`test_security_gate.py` 36 例、`test_security_fix_b1.py` 39 例、`test_p0_defense_selfcheck.py` 10 例（仅收集，未执行） |
| A/B/C 判据「部分达成」 | [项目文档] `...P0-03-Implementation-Report.md:291-310` | 与代码一致：写入口在发 SQL 前 raise，无语句级计数钩子 [源码证据] `jme/app/database/migrations.py:728-740` |

### 5.2 仍未验收 / 未完成的项（明确清单）

**A. 报告自身声明「未宣布验收通过 / 到此停止」**

- P0-03 明确「实施方**不宣布最终验收通过**」「等待用户与 ChatGPT 审查批准」，列 9 项未完成事项（显式迁移 CLI/审批凭据/审计日志、备份整改、事务性 DDL、App 侧 `migrate.ts`、dry-run/export/init_db 自动化回归、SQL 事件钩子与副本 `integrity_check`、318 passed 独立方复现、v5 副本独立验证、用户审批）[项目文档] `...P0-03-Implementation-Report.md:359-371`、`:405-410`
- P0-03A 是**只读评审**，未实施任何修复，列 8 项待用户决策与 9 项风险（RK-01~RK-09）[项目文档] `...P0-03A-Safety-Gap-Review.md:345-354`、`:358-377`、`:381-387`
- P0-01 / P0-02 / P0-02A 均为只读审查/方案收口，未实施修复，各列 10 / 12 / 12 项「未确认/未验证」事项，其中「用户与 ChatGPT 审批结论」均为**待批准** [项目文档] `...P0-01...md:399-412`、`:427-435`；`...P0-02...md:503-518`、`:549-557`；`...P0-02A...md:469-484`、`:537`
- P0-03A 批次 A+B 最终结论「**批次 A+B 实施完成，等待用户与 ChatGPT 独立验收**」[项目文档] `...P0-03A-Batch-A-B-Implementation-Report.md:268-277`

**B. 代码中确实仍存在、报告已发现但未授权修复的缺陷**

- `apply_pending()` 抛阻断前仍执行只读 Schema 检视（`inspection = self.inspect_schema()`），导致验收项「迁移拒绝路径不触发 Schema 检查」未达成 [源码证据] `jme/app/database/migrations.py:728-740`；[项目文档] `...P0-03A-Batch-A-B-Implementation-Report.md:241`（N-01）
- `run_import(dry_run=True)` 仍在 `dry_run` 判断前无条件创建 `memory_sources` 且 `imported += 1` 先于 `if dry_run` [源码证据] `jme/app/services/initial_import.py:40-42`、`:63-68`；[项目文档] `...P0-03A-Batch-A-B-Implementation-Report.md:242`（N-02）
- `jme/scratch_check.py` / `scratch_probe.py` 仍可写直连生产库/读 token，AST 自检输出把它们列为「档2 已知风险」[实测结果] `.venv` collect-only 输出；[项目文档] `...P0-03B-BatchB-Delivery-Report.md:199-205`（RK-01）
- `/health` 未认证、连库两次、触发 WAL pragma，代码级启动 fail-closed（批次 C）未实施 [项目文档] `...P0-03B-BatchB-Delivery-Report.md:205`、`:216-220`；[源码证据] `jme/app/main.py:77`（health_router 无 token 依赖）
- `start.ps1` / `start_lan_test.ps1` 的 `-m app` 启动入口仍在，防误启动仅靠运行纪律 [项目文档] `...P0-03-Implementation-Report.md:379`（RK-01）、`...P0-03B-BatchB-Delivery-Report.md:218-220`

**C. 003-C（签名授权）未落地 —— 功能缺口，非缺陷**

- v6 已建 `grants` / `device_registry` / `pairing_codes` / `secret_key_versions` / `memory_rejections` 5 张预留表，注释 "reserved for 003-C (Grant / device / key lifecycle)" [源码证据] `jme/app/database/migrations.py:427-487`
- `ApprovalService._load_and_verify()` 明确：含 `SENSITIVE_PII` 的候选一律抛 `PiiAuthorizationRequiredError`，因为「003-C will validate signed, server-issued grants. Until then no server-verified grant exists」[源码证据] `jme/app/services/approval_service.py:190-194`
- `AUTH_PASSED` 常量保留但 003-B1 代码永不发出，所有批准的 `authorization_verification_result` 恒为 `NOT_VERIFIED` [源码证据] `jme/app/core/security_gate.py:35-40`、`jme/app/services/approval_service.py:391-404`
- 结论：**PII 双授权/设备签名/密钥轮换/配对码全链路未实现**，含 PII 的候选当前无法被批准 [源码证据]

**D. 生产库侧硬前置未完成（本次未连接核实）**

- v5 生产库未做副本独立验证、无一致性备份、`jme.db-wal`（报告基线 914672 B）未 checkpoint 验证 [项目文档] `...P0-02A-Final-Safety-Remediation-Plan.md:488-501`、`...P0-03-Implementation-Report.md:364-370`
- 备份程序 `backup.py` 整改未执行 [项目文档] `...P0-02-Safety-Remediation-Review.md:528-535`；[源码证据] `jme/app/database/backup.py:72-128`（当前实现仍存在）
- 事务性 DDL 配方、依赖版本锁定、`connection.py` 全局 pragma 改造未做 [项目文档] `...P0-02-Safety-Remediation-Review.md:530-534`
- `test_p0_defense_selfcheck.py` 属越界新增/外部并行工作线，去留待裁定 [项目文档] `...P0-03B-BatchB-Delivery-Report.md:187-195`

**E. 仍未验证（本次也未执行）**

- 生产库 `schema_migrations` 实际内容、v6 表是否已部分存在、WAL 中未 checkpoint 内容、是否存在自动重启 JME 的计划任务/守护进程 [未验证]（需连接生产库或枚举服务，本次只读核查不做）
- 全量用例**执行**结果（报告称 332/342 passed）本次未复现，仅收集 [未验证]
- `models.py` 已映射 v6 列而生产库基线为 v5，误启动后首个 ORM 请求的具体失败形态 [未验证]（报告标 U-08）

---

## 6. pytest 用例收集（只收集、不执行）

### 6.1 按任务指定命令（全局 `python`）

命令：`cd /d/JarvisAI/jme && python -m pytest --collect-only -q` [实测结果]

```
===== EXIT_CODE=4 =====
===== LINE_COUNT=4 =====
ImportError while loading conftest 'D:\JarvisAI\jme\tests\conftest.py'.
tests\conftest.py:55: in <module>
    from fastapi.testclient import TestClient
E   ModuleNotFoundError: No module named 'fastapi'
```

- 真实输出 **4 行**，pytest 退出码 **4**，收集失败于 `jme/tests/conftest.py:55` 导入 `fastapi.testclient`，全局 Python 3.13.14 未装 fastapi（`python -m pip show fastapi` → `WARNING: Package(s) not found: fastapi`）[实测结果]
- **未收集到任何用例，未执行任何用例**；不得据此编造通过数 [实测结果]

### 6.2 补充：使用仓库自带虚拟环境 `.venv/Scripts/python.exe`

命令：`.venv/Scripts/python.exe -m pytest --collect-only -q` [实测结果]

- 退出码 **0**，真实输出 **51 行** [实测结果]
- 收集到 **29 个测试文件**，按输出中各文件计数求和 = **342 个用例**（仅收集，未执行）[实测结果]
- 各文件计数（逐行照抄输出）：`test_archive.py:7`、`test_audit_logs.py:7`、`test_auth.py:6`、`test_backup_restore.py:8`、`test_db.py:9`、`test_embedding.py:6`、`test_export.py:5`、`test_extraction.py:31`、`test_extraction_api.py:15`、`test_health.py:3`、`test_hybrid_api.py:7`、`test_hybrid_search.py:6`、`test_index_lifecycle.py:6`、`test_initial_import.py:7`、`test_lan_test_page.py:8`、`test_lifecycle.py:27`、`test_memories_crud.py:15`、`test_memories_query.py:7`、`test_migration.py:7`、`test_p0_defense_selfcheck.py:10`、`test_search.py:13`、`test_security_fix_b1.py:39`、`test_security_gate.py:36`、`test_sources.py:11`、`test_startup_safety.py:27`、`test_system_info.py:3`、`test_validation.py:11`、`test_vector_store.py:5` [实测结果]
- 收集期 `conftest.py` 会话守卫输出：`[P0-03A AST] 扫描 110 个 .py；档1 命中 29（豁免后违规 0）；档2 已知风险 33`，并打印 12 个文件的档2 清单与「未绑定 symbols 的豁免条目 8 条」[实测结果] `jme/tests/conftest.py:590-628`
- warnings summary：1 条 `StarletteDeprecationWarning`（`fastapi/testclient.py:1` 使用 `httpx`）[实测结果]
- 与项目文档一致：`...P0-03B-BatchB-Delivery-Report.md:150-160` 记录「最终工作树（含外部并发第 4 文件）342 collected」「干净态 332」[项目文档]

### 6.3 `jme/tests/` 目录清单

30 个文件（29 个 `test_*.py` + `conftest.py` + `_fixtures/schema_factory.py`）[实测结果] Glob `jme/tests/**/*`：
`test_auth.py`、`test_memories_crud.py`、`test_memories_query.py`、`test_validation.py`、`test_health.py`、`test_db.py`、`test_search.py`、`test_sources.py`、`test_audit_logs.py`、`test_archive.py`、`test_export.py`、`test_backup_restore.py`、`test_initial_import.py`、`test_lan_test_page.py`、`test_vector_store.py`、`test_embedding.py`、`test_hybrid_search.py`、`test_index_lifecycle.py`、`test_hybrid_api.py`、`test_system_info.py`、`test_migration.py`、`test_lifecycle.py`、`test_extraction.py`、`test_extraction_api.py`、`test_security_gate.py`、`test_security_fix_b1.py`、`test_startup_safety.py`、`test_p0_defense_selfcheck.py`、`conftest.py`、`_fixtures/schema_factory.py` [实测结果]

---

## 7. Git 工作区状态

命令：`cd /d/JarvisAI && git status --short`、`git log -5 --oneline` [实测结果]

- `git status --short` 共 **183 行**，分类精确计数 [实测结果]：

| 状态 | 数量 | 含义 |
|---|---|---|
| ` M` | 44 | 已跟踪文件的工作区修改（未暂存） |
| `??` | 137 | 未跟踪新文件/目录 |
| `D ` | 2 | 已暂存的删除（`JarvisAI.zip`、`jme/data/jme-server.err`） |

- 上表为核查中期的精确统计（`git status --short | cut -c1-2 | sort | uniq -c`，总 183 行）。核查结束时复测为 **44 ` M` / 139 `??` / 2 `D `（总 185 行）**：`??` 增加 2，来源是团队并行研究产物 `deliverables/reports/JarvisAI-2.0-Three-Modules-Architecture.md` 与 `deliverables/reports/JarvisAI-2.0-Implementation-Roadmap.md`（`find -mmin -20` 实测为近 20 分钟内新建）[实测结果]。`deliverables/reports/_research/` 是未跟踪目录，git 折叠为 1 行 `?? deliverables/reports/_research/`，内含并行产物 `Master-Architecture-Decisions.md`（16:55）与本人交付的 `JME-Current-State.md`（16:59）[实测结果]。**核查期间工作区存在其他 teammate 并行写入**，本核查未修改这些文件 [实测结果]

- **工作区存在大量未提交改动**：44 个 `M` + 137 个 `??` + 2 个 `D`，其中包含大量核心 JME 源码（`jme/app/database/migrations.py`、`models.py`、`main.py`、`config.py`、`services/extraction/*`、`services/memory_service.py`、`services/migration_service.py`）、新增安全模块（`jme/app/core/fingerprint.py`、`security_gate.py`、`repositories/security_event_repository.py`、`services/approval_service.py`）、全部 P0/JME 报告、以及 App 侧 `src/features/jme/`、`src/services/jme/`、`src/stores/jmeStore.ts` 等 [实测结果]
- 与项目文档一致：P0-03 §14 记录会话前「37 个 M、2 个 D（暂存）、大量 ??」，P0-03A §15 记录「44 个其他阶段 M 与大量 ??」[项目文档] `...P0-03-Implementation-Report.md:335-353`、`...P0-03A-Safety-Gap-Review.md:370`
- 仓库提交总数 **4**（`git rev-list --count HEAD`），`git log -5 --oneline` 真实输出 [实测结果]：

```
bd3361b feat(JME-5): memory reflection and lifecycle management
e549b3a chore(JME-4): checkpoint JME-4 baseline before JME-5 development
bb6c72a feat(T1.4): complete SQLite local persistence
2c221af T1.4: baseline before SQLite persistence
```

- 结论：最后一次提交停在 JME-5；JME-6 集成、003-B/003-B1 安全改造、P0 全系列成果**全部尚未提交** [实测结果] + [项目文档] `...P1-JME-6-Memory-Integration-Report.md:1`
- 本次核查未执行任何 Git 写操作，工作区状态与核查前一致 [实测结果]

---

## 8. 阶段文档与 JME-1~JME-6 对应

### 8.1 `jme/README.md` —— 内容滞后于当前代码

- 文档串写 "It runs entirely on `127.0.0.1`; no cloud, no embedding model, no vector database in this stage." 且 "A vector index may be added later" [项目文档] `jme/README.md:3-8`
- 但当前代码已有 Qdrant 嵌入式向量库、FTS5 双虚表、混合检索 RRF、LLM 提取、生命周期/反思、安全门 [源码证据] §2、§3
- 目录树只列到 `memories.py` / `system.py`，未覆盖 `api/routes/{extraction,hybrid,lifecycle,embedding,lan_test}.py`、`core/{dedup,fingerprint,security_gate,sensitive,search}.py`、`services/{extraction,reflection,llm}/*` 等 [项目文档] `jme/README.md:22-66` vs [实测结果] Glob `jme/app/**/*.py`
- `/health` 示例 `schema_version: 1` 与当前 code_version=6 不符 [项目文档] `jme/README.md:139-150`；[源码证据] `jme/app/database/migrations.py:656`
- 结论：`jme/README.md` 是 JME-1 阶段文档，**不能作为当前实现的事实依据** [项目文档]

### 8.2 `deliverables/DELIVERY.md` —— 不含 JME-1~JME-6 阶段描述

- 全文 132 行，标题「JarvisAI V1.0 技术规格交付说明」，生成日期 2026-11-09，状态「架构与技术文档阶段完成。**未创建业务代码**」 [项目文档] `deliverables/DELIVERY.md:1-4`
- 内容只涉及 `JarvisAI-V1.0-Spec.zip` / `docs/spec/01~12` 规格文档、33 项数据库自检、TypeScript 编译、44 项任务清单（`10-分阶段开发任务清单.md`）、P1 实施指令 [项目文档] `deliverables/DELIVERY.md:9-68`
- **全文无 JME-1~JME-6 字样**，也无任何按 JME 阶段划分的验收记录；第 5 节「未验证事项」是 iOS 真机/Expo SDK 相关 [项目文档] `deliverables/DELIVERY.md:93-108`
- 结论：JME-1~JME-6 阶段描述**不在** `DELIVERY.md` 中；阶段事实来源是 `deliverables/reports/JarvisAI-P1-JME-*.md` 报告文件名与 `git log` [项目文档] + [实测结果]

### 8.3 阶段 → 代码 / 报告对应

| 阶段 | 交付报告（文件名） | 对应代码（当前磁盘） | 证据 |
|---|---|---|---|
| JME-1 本地记忆引擎基础服务 | `JarvisAI-P1-JME-1-Memory-Engine-Report.md` | `jme/app/database/migrations.py` v1（`:48-134`）、`models.py` v1 类、`services/memory_service.py`、`repositories/memory_repository.py`、`api/routes/memories.py`、`core/security.py` | [项目文档] 报告标题 `:1`；[源码证据] |
| JME-2 记忆管理与全文检索 | `JarvisAI-P1-JME-2-Memory-Search-Report.md` | `migrations.py` v2（`:135-176`）、`database/search_index.py`、`core/search.py`、`repositories/memory_repository.py:79`（`search`） | [项目文档] 报告标题 `:1`；[源码证据] |
| JME-3 自动提取与初始导入 | `JarvisAI-P1-JME-3-Auto-Extraction-Report.md`、`...JME-3-Token-Header-Fix-Report.md` | `migrations.py` v3（`:177-207`）、`services/extraction/{engine,local,prompt}.py`、`schemas/extraction.py`、`repositories/candidate_repository.py`、`services/initial_import.py`、`scripts/import_initial_memories.py` | [项目文档] 报告标题 `:1`；[源码证据] |
| JME-4 混合检索 | `JarvisAI-P1-JME-4-Hybrid-Retrieval-Report.md`、`...JME-4-Vector-Verification-Report.md` | `migrations.py` v4（`:208-223`）、`services/vector_store.py`、`services/embedding.py`、`services/hybrid_search_service.py`、`api/routes/hybrid.py`、`config.py:96-105` | [项目文档] 报告标题 `:1`；[源码证据]；[实测结果] `git log` 有 `e549b3a chore(JME-4)` |
| JME-5 反思与生命周期 | `JarvisAI-P1-JME-5-Memory-Lifecycle-Report.md` | `migrations.py` v5（`:224-332`）、`services/lifecycle_service.py`、`services/reflection/{engine,local,prompt}.py`、`repositories/lifecycle_repository.py`、`services/migration_service.py`、`api/routes/lifecycle.py` | [项目文档] 报告标题 `:1`；[实测结果] `git log` HEAD = `bd3361b feat(JME-5)` |
| JME-6 集成 / 真机验收 / 安全整改 | `...JME-6-Memory-Integration-Report.md`、`...JME-6-Independent-Review-Report.md`、`...JME-6-Security-Remediation-Report.md`、`...JME-6-LAN-RemoteAddress-Fix-Report.md`、`...JME-6-RealDevice-Acceptance-GitCheckpoint-Report.md` | App 侧 `src/features/jme/`、`src/services/jme/`、`src/stores/jmeStore.ts`、`src/stores/jmeManagementStore.ts`、`src/types/jme.ts`；LAN 脚本 `jme/scripts/start_lan_test.ps1` / `stop_lan_test.ps1` / `test_lan_*.ps1`；`api/routes/lan_test.py` | [项目文档] 报告标题 `:1`；[实测结果] `git status --short` 中这些路径均为 `??`（未提交） |

- 阶段报告共 14 份 JME-1~6（Glob `deliverables/reports/JarvisAI-P1-JME-*.md`）[实测结果]
- 003-B / 003-B1 / P0 系列是 Memory 2.0 阶段的另一条工作线，报告文件名以 `JarvisAI-Memory-2-*` 与 `JarvisAI-P1-Task003*` 开头 [项目文档] + [实测结果] Glob `deliverables/reports/*.md`

---

## 9. 可复用的 JMR / JPA 底座（供架构决策）

`deliverables/reports/_research/Master-Architecture-Decisions.md` §1.4 已列出「JME 可直接复用的能力」，本节以本次源码复核结果确认其仍然成立，并补上具体文件路径 [项目文档] + [源码证据]：

| 可复用底座 | 具体文件 | 复用点 |
|---|---|---|
| 统一写入网关 / 建议与执行分离 | `jme/app/services/approval_service.py:94-116`、`:247-389` | 候选→批准→正式记忆的原子事务；JMR/JPA 的 `APPLIED` 只能由此网关落 |
| UNKNOWN 崩溃恢复 | `jme/app/services/approval_service.py:118-154` | 后台任务失败恢复范式 |
| 内容指纹 / 授权声明 | `jme/app/core/fingerprint.py:40-76`、`jme/app/database/models.py:137-144` | HMAC 幂等键 + `required_grants_json` |
| ORM 写入安全门 | `jme/app/database/models.py:20-49`、`:249-250` | 任何新调用者绕不过 flush 前 `assert_writable` |
| 反思引擎（总结/冲突/合并） | `jme/app/services/reflection/engine.py:103-238`、`jme/app/services/reflection/local.py:29-154` | JMR 十二步流程不必重写，LLM 失败回退确定性本地 |
| 建议表（不新建第二套） | `jme/app/database/migrations.py:230-292`（`memory_summaries` / `memory_corrections` / `memory_merges`）、`jme/app/database/models.py:158-215` | JMR proposal 直接落这三张 PENDING 表 |
| 审计日志 | `jme/app/database/migrations.py:88-95`、`jme/app/repositories/memory_repository.py:148-178` | AuditBus 基座 |
| 导入导出 / dry-run | `jme/app/services/migration_service.py:104-676`、`jme/scripts/export_memories.py:27`、`jme/scripts/import_initial_memories.py:29` | 重建/迁移范式（注意 §5.2-B 的 dry-run 缺陷仍在） |
| 混合检索与索引修复 | `jme/app/services/hybrid_search_service.py:247-400`、`jme/app/api/routes/hybrid.py` | JKG 图谱分支融合点、一致性/重建范式 |
| 预算 | `jme/app/services/llm/budget.py:23-111`、`jme/app/config.py:85-87` | CostGovernor 基座 |
| 默认关闭自动写入 | `jme/app/config.py:89-92` | 后台反思/主动执行默认 OFF 的既有约定 |
| 安全门 / 脱敏 | `jme/app/core/security_gate.py:198-287`、`jme/app/core/sensitive.py:112-177` | 凭据 BLOCK、PII 分流、日志/回显脱敏 |
| 统一接口规范 | `jme/app/schemas/common.py:11-36`、`jme/app/main.py:89-128` | `DataEnvelope` / `ListEnvelope` + token 依赖 + 路由前缀 |

---

## 10. 本次核查的边界与未验证项

- 未连接 `jme/data/jme.db*`，因此生产库实际 schema 版本、v6 对象是否残留、WAL 未 checkpoint 内容、8 张 003-C 预留表是否有数据，全部 [未验证]（报告基线称 v5，见 `...P0-02A-Final-Safety-Remediation-Plan.md:24-37`）
- 未执行任何 pytest 用例，只做 `--collect-only`；所有报告中的 "318/332/342 passed" 均为 [项目文档]，本次未复现 [未验证]
- 未启动 JME 服务、未调用任何 API、未执行备份/恢复/导入导出脚本、未枚举本机计划任务与服务 [未验证]
- 未读取 `.jme_token` 内容，未输出任何凭据 [实测结果]
- 唯一写入为本文档 `deliverables/reports/_research/JME-Current-State.md` [实测结果]
- 本次核查期间工作区存在并行写入：`??` 由核查中期的 137 增至核查结束时的 139（新增 2 份团队 JarvisAI 2.0 研究文档），` M` 恒为 44、`D ` 恒为 2；本核查自身的唯一写入为本文档，未改动任何生产代码、数据库、环境变量或 Git 状态 [实测结果]
