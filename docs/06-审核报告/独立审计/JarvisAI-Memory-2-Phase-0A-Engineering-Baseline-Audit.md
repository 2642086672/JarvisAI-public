# JarvisAI Memory 2.0 · Phase 0-A 工程基线审计报告

- 报告状态：**只读审计完成；未修改任何业务代码、配置、凭证或数据库数据；未执行迁移；未执行 Git 写操作**
- 审计时间：2026-11-11 23:38 – 2026-11-12 00:01（GMT+8）
- 工程目录：`D:\JarvisAI`，JME 服务目录 `D:\JarvisAI\jme`
- 任务性质：只读工程审计、现状核实、风险识别、架构决策准备
- 决策权：用户本人与 ChatGPT 保留总体架构、安全设计、数据库迁移、阶段验收的最终决策权。**本报告只提出建议，不构成批准**
- 报告不包含任何 Token、API Key、密码、私钥、记忆正文或个人敏感信息

## 证据分级标记

| 标记 | 含义 |
| --- | --- |
| 【代码证据】 | 本次实际读取的源码 / 配置，附 `路径:行号` |
| 【测试验证证据】 | 本次实际运行的测试或命令输出 |
| 【数据库实测证据】 | 本次以 `mode=ro` + `query_only=ON` 打开 SQLite 得到的真实结构与计数 |
| 【日志证据】 | 本次实际读取的既有运行日志 |
| 【官方资料】 | 本次联网查证的官方文档，附原始链接 |
| 【历史报告说法】 | 引自 `deliverables/reports/` 既有报告，**本次未复跑、未重验** |
| 【分析推断】 | Agent 基于以上证据的推理，不是事实断言 |
| 【未能验证】 | 本次无法确认，明确列出原因 |

---

## 1. 审计摘要

### 1.1 完成情况

A–H 八组审计全部按只读方式执行；重要结论均有代码、数据库实测或日志证据。Markdown 报告已实际写入指定目录。

### 1.2 三项最重大问题

1. **代码预期 Schema v6，生产数据库实测仍是 v5，且启动服务会自动迁移。** 【代码证据 + 数据库实测证据】
   `jme/app/main.py:41` 在 `create_app()` 中无条件调用 `initialize_database(manager)`，后者进入 `MigrationRunner.apply_pending()`（`jme/app/database/migrations.py:598-654`），检测到 v6 未应用即执行 v6 的全部 DDL。**没有用户确认、没有开关、没有环境变量门槛**。当前代码已含 v6（文件落盘时间 21:38–22:07），而最后一次服务启动是 19:10（日志显示 `0 migration(s) applied`），此后服务未再启动 —— 这解释了生产库为何仍是 v5。**下一次启动 JME 服务会静默把生产库升级到 v6，等于绕过用户明令保留的迁移审批权。**

2. **003-B1 安全修复代码真实落地，但在生产环境完全未生效。** 【代码证据 + 数据库实测证据】
   生产库 `jme/data/jme.db` 的 `memory_candidates` 表缺 9 个 v6 列（`scan_status`、`content_fingerprint`、`decision_version` 等），`memory_records` 缺 `source_candidate_id`，`block_events` / `extraction_events` / `approval_events` / `grants` 等 8 张 v6 表全部不存在。实测查询返回 `no such column: scan_status`、`no such table: approval_events`。即：所有 003-B1 的凭证拦截、审批指纹复核、授权审计能力都只存在于代码与临时库测试里，生产链路一行都没跑起来。

3. **App 端「本地记忆」目前是空壳，Windows 无可用数据库适配层。** 【代码证据】
   `src/services/database/migrations/v001Init.ts:250-313` 建了 `memories` + `memory_candidates` 本地表，但 `src/services/repositories/` 下没有任何记忆 Repository；`src/stores/memoryStore.ts:8` 注释自述「仅内存状态，重启后恢复演示种子数据。P5 接入 SQLite 后替换」，实际是纯内存 zustand + 演示数据。App 的全部记忆能力（检索、提取、审批、归档）经 `src/services/jme/jmeClient.ts` 走 HTTP 打到 Python JME。`expo-sqlite` 官方平台列表不含 Windows，`app.json` 只有 `ios` 配置，仓库中无 `react-native-windows` —— Windows 端「完整运行」目前不成立。

### 1.3 其他重要发现

- `tests/integration/jmeHttp.test.js:61` 以 `TOKEN.length > 0 ? it : it.skip` 条件跳过整组真实 HTTP 集成测试，且 `:67` 断言写死 `expect(health.schema_version).toBe(5)`，与当前代码预期 v6 直接冲突。这是「测试与代码不一致」的实锤。【代码证据】
- 全量 pytest 使用 `tmp_path` 独立临时库（`jme/tests/conftest.py:26-60`），不触碰生产库，是真实 SQLite + FastAPI TestClient 栈而非纯 Mock；但 3 处 `pytest.skip` 依赖本地环境能力，App 集成测试整组条件跳过。【代码证据】
- 存在**三套互不一致的记忆分类枚举**：App v001 表用 `profile/preference/project/fact/todo/temp`，App `memoryStore` 用 `profile/work/preference/project/other`，JME 用 `PROFILE/SEMANTIC/EPISODIC/PROJECT/WORKING/REFLECTION`。【代码证据】
- 根目录 `data/.jme_token` 与 `jme/data/.jme_token` 两份不同时间生成的 token 文件并存，证明历史上存在从不同工作目录启动 JME 的情况；`config.py:126-130` 的相对路径按 `Path.cwd()` 解析，存在数据库路径判断错误的真实可能。【代码证据 + 文件系统实测】
- iCloud / CloudKit / 同步协议 / 设备 ID / 操作 ID / 墓碑 / 操作日志 / 快照 / watermark / 冲突版本保留：全部未实现。仅 v6 DDL 为 003-C 授权预留了 `device_registry`、`device_id` 等字段，且生产库里不存在。【代码证据 + 数据库实测证据】
- `jme/data/jme.db-wal` 914,672 字节远大于主库 245,760 字节，WAL 未 checkpoint。SQLite 官方明确规定 WAL 不支持网络文件系统、`-wal` 必须与主库一起保存，因此**直接把数据库文件放进 iCloud Drive 同步会丢事务或损坏**。【文件系统实测 + 官方资料】

---

## 2. 工程整体结构

### 2.1 实际目录结构（本次只读枚举）

| 路径 | 内容 |
| --- | --- |
| `app/` | Expo Router 页面 20 个文件：`(tabs)/{index,settings,memory,budget}.tsx`、`chat/[id].tsx`、`jme.tsx`、`backup.tsx`、`recovery.tsx`、`personas/*`、`providers/*`、`models/index.tsx` 等 |
| `src/` | `services/{ai,budget,database,jme,personas,providers,repositories,security}`、`stores/`、`types/`、`features/`、`components/`、`constants/`、`hooks/`、`utils/` |
| `jme/app/` | 62 个 Python 文件：`api/routes/`（11 个路由模块）、`core/`、`database/`、`schemas/`、`services/`（含 `extraction/`、`reflection/`、`llm/`）、`repositories/`、`main.py`、`config.py`、`container.py` |
| `jme/tests/` | 26 个 pytest 文件 + `__pycache__`（含 `cpython-313` 与 `cpython-313-pytest-9.2.0` 两套缓存，说明历史上跑过 pytest） |
| `jme/scripts/` | `start_lan_test.ps1`、`stop*.ps1`、`backup_db.py`、`restore_db.py`、`test_lan_*.ps1` |
| `jme/data/` | `jme.db`（+ `-wal` / `-shm`）、`.jme_token`、`qdrant/`、`models/`、运行日志、`backups/` |
| `tests/` | Jest 测试：`db/` 11、`unit/` 59、`integration/` 1、`helpers/` 1 |
| `docs/` + `docs/spec/` | 8 个开发文档 + 12 个规格文档 + `contracts/` + `schema/` |
| `deliverables/reports/` | 37 份 Markdown 报告；另有 2 个 spec zip |
| `jme-backups/` | 6 个历史快照目录 + 4 个验证脚本 |
| `.zcode/agents/` | `jarvisai-architecture-reviewer.md`；`.workbuddy/memory/` 有会话日志 |

### 2.2 技术栈实际版本（声明与 node_modules 实装一致）

【Bash 实测：`node -p require('./node_modules/<pkg>/package.json').version`】

| 组件 | 版本 |
| --- | --- |
| Expo / Expo Router / expo-sqlite | 58.0.23 / 58.0.30 / 58.0.15 |
| React Native / React | 0.88.1 / 19.3.0 |
| TypeScript | 6.0.3 |
| Jest / jest-expo | 30.5.2 / 58.0.14 |
| FastAPI / uvicorn / SQLAlchemy / pydantic | 0.162.2 / 0.54.0 / 2.1.8 / `>=2.9`（`jme/requirements.txt`） |
| qdrant-client / fastembed / onnxruntime | 1.20.0 / 0.9.1 / 1.31.1（`jme/.venv/Lib/site-packages` 实测） |
| Python | 3.13（`__pycache__` 标记 `cpython-313`） |

`app.json` 只有 `ios.supportsTablet / bundleIdentifier: com.example.jarvisai / usesNonExemptEncryption`；plugins 仅 `expo-router` 与 `expo-sqlite`（`enableFTS: true`）。**无 android、windows、macOS 配置，无 iCloud entitlements，无 `NSUbiquitousContainers`**。【代码证据 `app.json:1-30`】

### 2.3 实际入口与运行方式

- App：`package.json:main = "expo-router/entry"`，脚本 `expo start` / `--ios` / `--android`。本次审计时 `expo start --lan` 正在运行（node PID 912 / 24580，Metro 监听 `0.0.0.0:8081`）。【进程实测】
- JME：`jme/app/__main__.py` → `main.py:144-152` `uvicorn.run(create_app(settings), host=settings.host, port=settings.port)`；默认 `127.0.0.1:8777`，LAN 测试模式绑定 `0.0.0.0:8777`（`jme/data/jme-lan-test.err.log:4`）。启动脚本 `jme/scripts/start_lan_test.ps1:680,744` 会 `Set-Location $ProjectRoot` 并设 `JME_PORT`。
- **本次审计时 8777 端口无监听**，即 JME 服务当前未运行；`0.0.0.0:8787` 是 WorkBuddy 的 `gateway.py`（pythonw.exe PID 7224），**不是 JME**。【`netstat -ano` + `Get-CimInstance Win32_Process` 实测】

### 2.4 iOS App 与 Python JME 的实际调用关系

【代码证据】`src/types/jme.ts:34-44`：`DEFAULT_JME_SETTINGS.enabled=false`、`baseUrl='http://127.0.0.1:8777'`、`timeoutMs=8000`。设置落 App 本地 SQLite 的 `jme.settings` 键（`src/services/repositories/sqliteProviderRepository.ts:134,733-746`），Token 走 `expo-secure-store`（`src/services/security/apiKeyStore.ts`）。`src/services/jme/jmeProvider.ts:67-94` 构造 runtime，`jmeClient.ts:183-460` 提供 health / hybrid-search / extract / candidates / review / CRUD / archive / restore / delete / export / import 全部 HTTP 方法，业务路由挂共享 `X-API-Token`（`jme/app/main.py:101-139`、`api/deps.py:21-38`）。

- **App 内已实现**：聊天、Provider / 模型 / Persona / 预算的本地 SQLite 持久化；JME 设置页、健康检查、候选审批页与记忆管理页（`app/jme.tsx`）；上下文拼装策略（`memoryContextBuilder.ts:61-97` 的 persona 检索策略与排序）；检索/提取的**编排与降级**（`memoryRetrievalService.ts`、`memoryExtractionService.ts`）；`expo-sqlite` 本地库与 v001–v006 迁移。
- **仍依赖 Python JME**：记忆的实际写入、FTS5 检索、Qdrant 向量检索、RRF 混合排序、自动提取与候选生成、审批落库、总结/纠错/合并/有效期/归档/遗忘、导入导出、备份恢复、审计事件。App 侧只是 HTTP 客户端。
- **重复实现 / 表结构分叉**：App 本地 `memories` 表（`v001Init.ts:250-291`，trigram FTS、`normalized_key` / `slot_key` / `origin`）与 JME `memory_records`（`migrations.py:67-82`，unicode61 + 应用层 `search_text` 分词）是两套独立 schema；App `memory_candidates`（`v001Init.ts:296-313`）与 JME `memory_candidates`（`migrations.py:179-199`）也是两套。加上 `memoryStore` 纯内存演示数据，共三套记忆模型并存，枚举互不一致。
- **明显耦合**：`jmeProvider.ts` 全局单例 runtime 与 generation 计数；`jmeStore` / `jmeManagementStore` 直接依赖 runtime；`sqliteProviderRepository` 同时承载 Provider 与 JME 设置读写；Python 侧 `Container` 手工装配所有服务。
- **适合保留**：类型与状态枚举（`src/types/jme.ts`、`jme/app/schemas/memory.py`）、上下文拼装策略、平台无关的 `SqlDb` 接口（`src/services/database/sqlDb.ts`）、安全闸门规则语义、生命周期状态机规格、FTS5 / 混合检索算法规格、备份恢复实现。
- **未来可能需要重构**：三套记忆模型统一、App 侧纯内存 `memoryStore`、JME 设置与 Provider 仓储混合、Python 侧手工 DI、双端 FTS 分词差异、两套 Schema 版本机制（`PRAGMA user_version` vs `schema_migrations` 表）。

---

## 3. JME-1 至 JME-6 实际完成度

判定口径：**本次不运行任何测试**（见第 16 节），所以所有「测试」列均为静态阅读测试代码得到的【代码证据】，不是本次验证结果。

| 阶段 | 判定 | 代码证据 | 测试代码（静态） | 未验证 / 缺口 |
| --- | --- | --- | --- | --- |
| **JME-1** FastAPI / SQLite / Token / CRUD | **已实现且代码证据明确** | `main.py:32-141`、`config.py:154-208`、`database/connection.py:21-41`（`foreign_keys=ON` / `journal_mode=WAL` / `busy_timeout=5000`）、`api/deps.py:21-38` `TokenAuth`、`api/routes/memories.py` | `test_auth.py`、`test_memories_crud.py`、`test_db.py`、`test_health.py` | 本次未运行；共享 Token 为唯一身份 |
| **JME-2** 搜索 / Sources / Audit / 归档恢复 / 导入导出 / 备份恢复 | **已实现且代码证据明确（备份恢复仅脚本、无 HTTP 路由）** | `core/search.py`、`database/search_index.py`、`api/routes/sources.py`、`memory_audit_logs` 表、`api/routes/lifecycle.py:321,377,382,392`、`services/migration_service.py:104-229/311-676`、`database/backup.py:38-176`、`scripts/backup_db.py`、`scripts/restore_db.py` | `test_search.py`、`test_sources.py`、`test_audit_logs.py`、`test_backup_restore.py`、`test_export.py`、`test_migration.py`、`test_archive.py` | 备份/恢复**无 API 端点**，只能命令行调用；导出文档不含候选与 v6 事件表（见 4.5） |
| **JME-3** 自动提取 / 候选审批 / 敏感过滤 / 重复冲突识别 | **代码已实现，但生产环境不可用（未验证）** | `services/extraction/engine.py`、`local.py`、`prompt.py`、`core/sensitive.py:73-97`、`core/dedup.py`、`services/approval_service.py`、`api/routes/extraction.py` | `test_extraction.py`、`test_extraction_api.py`、`test_security_gate.py`、`test_security_fix_b1.py` | 生产库 v5 缺 `scan_status` / `content_fingerprint` / `approval_events` 等，实测报 `no such column`；审批链路在生产库上会 SQL 失败。历史候选被 `LEGACY_UNSCANNED` 门禁挡住（`approval_service.py:175-179`） |
| **JME-4** FastEmbed / Qdrant / RRF / 索引一致性 | **已实现且有日志与数据库实测证据** | `services/embedding.py`、`services/vector_store.py:99-299`、`services/hybrid_search_service.py:50-198`（RRF `w/(k+rank)`，`k=60`）、`config.py:97-105` | `test_embedding.py`、`test_hybrid_search.py`、`test_vector_store.py`、`test_index_lifecycle.py` | 实测 `memory_records.vector_status` = INDEXED 32 / PENDING 1 / REMOVED 2，Qdrant `points` = 32 → 1 条 ACTIVE 记录 PENDING 未索引。日志 `jme-server.log` 11:10 记录 Fastembed 初始化、Qdrant collection 建立、`index/rebuild`、`index/consistency` 200 |
| **JME-5** 总结 / 纠错 / 合并 / 有效期 / 归档 / 遗忘 | **已实现（引擎层），但未验证；无自主调度** | `services/lifecycle_service.py:70-589`、`services/reflection/{engine,local,prompt}.py`、`migrations.py:221-329` v5 六表 | `test_lifecycle.py`、`test_initial_import.py` | 全仓库 grep 无 `APScheduler` / `cron` / `schedule` / 后台任务注册 →「定期或条件触发反省」没有任务调度基础，全部是 API 主动调用。生产库 v5 六张表行数全部为 0，说明这些能力从未承载过真实数据 |
| **JME-6** App Client / Provider / Context Builder / Retrieval / Extraction / Store / 设置页 / 管理页 | **代码已实现且证据明确，但全部未提交、未真机验收** | `src/services/jme/*`（5 个）、`src/stores/jmeStore.ts`、`jmeManagementStore.ts`、`src/types/jme.ts`、`app/jme.tsx`、`src/features/jme/JmeSettingsSection.tsx`、`src/services/jme/jmeClient.ts` | `tests/unit/jme*.test.ts(x)`、`tests/db/jmeSettings.test.js`、`tests/integration/jmeHttp.test.js` | 全部为 `??` 未跟踪文件；【历史报告说法】架构审计报告 §7.1 称 JME-6 真机验收未执行（唯一真机通过的是 T1.4 SQLite 持久化：iPhone 14 Pro / Expo Go 58.0.5，16/16）；集成测试整组条件跳过且断言写死 v5 |

### 3.1 测试真实性专项结论

- **不是纯 Mock**：`jme/tests/conftest.py:26-60` 用 `tmp_path` 独立临时 SQLite + `create_app(settings, manager)` + FastAPI TestClient，是真实数据库与应用栈；`tests/db/nodeSqlDb.js:1-4` 用 `node:sqlite` 的 `DatabaseSync` 做真实 SQLite 适配器。
- **条件跳过**：`jme/tests/test_db.py:85,100`（FTS5 不支持时跳过）、`jme/tests/test_embedding.py:60`（Fastembed 模型未缓存时跳过）、`tests/integration/jmeHttp.test.js:61`（`TOKEN` 为空则**整组** `it.skip`）。
- **测试与代码不一致**：`tests/integration/jmeHttp.test.js:67` 断言 `schema_version === 5`；当前代码 `MIGRATIONS` 最大版本为 6。若服务升级到 v6，该测试必然失败；若不升级，测试通过但验证的是旧状态。
- **Mock 占比**：`tests/` 下 19 个文件含 `jest.mock`；`jme/tests/` 下 `mock.patch` 计数为 0（Python 侧主要用真实 TestClient）。
- **报告与代码一致性**：【历史报告说法】`JarvisAI-P1-Task003B1-Security-Fix-Report.md:255-276` 自称「39 项专项测试、305 项全量 pytest、0 跳过、0 失败」，但同一报告 §4 列出的跳过项与 `jme/tests/` 静态检出的 3 处 `pytest.skip` 口径不同；本次**未复跑**，不确认该数字。
- **依赖真实服务被跳过**：`tests/integration/jmeHttp.test.js` 是唯一真实 HTTP 集成测试，条件跳过，且本次审计时 8777 无监听。

---

## 4. 数据库与记忆数据现状

### 4.1 两端数据库

| 端 | 引擎 | 文件 / 名称 | 版本机制 | 本次实测 |
| --- | --- | --- | --- | --- |
| App | `expo-sqlite`（`SQLite.openDatabaseAsync`） | `jarvisai.db`（`src/services/database/expoSqlDb.ts:43-47`） | `PRAGMA user_version`，`CURRENT_SCHEMA_VERSION = 6`（`migrate.ts:9`），v001–v006 | 设备沙盒内，Windows 主机上无实体文件 → **未能验证**实际文件状态 |
| JME 服务 | SQLite + SQLAlchemy | `D:\JarvisAI\jme\data\jme.db`（`config.py:107-109,156,174,183`） | `schema_migrations` 表 + `system_settings.jme.schema_version` | **v5**，详见 4.2 |
| 向量索引 | Qdrant local | `jme/data/qdrant/collection/memories/storage.sqlite` | 无版本表 | `points` = 32，`journal_mode=delete` |
| 缓存 | `jme/data/models/`（FastEmbed 模型）、`.pytest_cache`、`__pycache__`、`.expo/` | — | — | 均在 `.gitignore` / `jme/.gitignore` 中被忽略 |

### 4.2 生产数据库实测（只读，`mode=ro` + `query_only=ON`）

【数据库实测证据，2026-11-11 23:39】

- 文件：`jme/data/jme.db` 245,760 字节；`jme.db-wal` 914,672 字节（**WAL 未 checkpoint**）；`jme.db-shm` 32,768 字节
- `PRAGMA journal_mode` = `wal`；`PRAGMA user_version` = `0`（未使用）
- `schema_migrations` = `(1,initial_schema) … (5,memory_lifecycle)`
- `system_settings` = `jme.fts5_enabled='1'`、`jme.schema_version='5'`
- 22 张表；行数（仅数字，不含内容）：

| 表 | 行数 | 表 | 行数 |
| --- | ---: | --- | ---: |
| `memory_records` | 35 | `memory_candidates` | 12 |
| `memory_audit_logs` | 41 | `memory_sources` | 2 |
| `vector_index_meta` | 4 | `memory_records_fts` / `_zh` | 35 / 35 |
| `memory_summaries` | 0 | `memory_corrections` | 0 |
| `memory_merges` | 0 | `memory_archive_records` | 0 |
| `memory_lifecycle_reviews` | 0 | 其余 FTS 影子表 | 见附录 |

- 非敏感分布：`memory_records.status` = ACTIVE 33 / DELETED 2；`vector_status` = INDEXED 32 / PENDING 1 / REMOVED 2；`memory_candidates.status` = APPROVED 2 / REJECTED 10；`memory_audit_logs.action` = CREATE 35 / UPDATE 4 / SOFT_DELETE 2
- v6 列缺失实测：`memory_candidates` 缺 `scan_status`、`decision_version`、`content_fingerprint`、`ruleset_version`、`required_grants_json`、`message_id`、`turn_id`、`server_security_result`、`final_result`（9 列）；`memory_records` 缺 `source_candidate_id`
- v6 对象缺失实测：`block_events`、`extraction_events`、`approval_events`、`grants`、`device_registry`、`pairing_codes`、`memory_rejections`、`secret_key_versions` 及 3 个 v6 唯一索引 **全部不存在**
- 备份库实测：`jme/backups/jme-20261111-093321.db` = v3（33 条记忆）、`jme-20261111-101241.db` = v4、`jme-live-backup.db` = v2；`jme-backups/JME-5-pre-dev-.../data/jme.db` = v4。全部 WAL 模式，全部无 v6 对象。**没有任何一份现存备份是 v6**

### 4.3 正式记忆 / 候选记忆 / 审计记录的关系

【代码证据 + 数据库实测证据】v5 库中三者靠 `memory_id` 松散关联：`memory_candidates` 12 行通过 `duplicate_of` / `conflicts_with` 记录单机内关系，审批后由 `ApprovalService._commit_atomic()`（`approval_service.py:261-372`）创建 `MemoryRecord` 并写 `memory_audit_logs`。**v5 缺 `source_candidate_id` 外键链**，因此无法从正式记忆反查其来源候选；v6 的 `uq_memory_records_candidate` 才提供这个保证。`memory_audit_logs` 只记录正式记忆的 CREATE/UPDATE/SOFT_DELETE（41 条），**不记录候选审批事件**；审批审计依赖 v6 的 `approval_events`，生产库中不存在。

### 4.4 向量索引一致性机制

【代码证据】`memory_records.vector_status` + `vector_index_meta` 表标记状态；`hybrid_search_service.py` 的 `rebuild_index()` 可从 SQLite 全量重建 Qdrant；`main.py:49-53` 启动时调用 `rebuild_search_index()` 重建 FTS；`api/routes/hybrid.py` 提供 `index/status`、`index/rebuild`、`index/consistency`。【日志证据】`jme-server.log` 11:10 有 `POST /index/rebuild` 200、`GET /index/consistency` 200。【数据库实测证据】Qdrant `points`=32 与 `INDEXED`=32 一致，但 ACTIVE 33 中有 1 条 `PENDING`，存在 1 条未索引记录。索引是可重建派生数据，不与正式记忆同事务。

### 4.5 备份、导入导出机制

- **整库备份**：`jme/app/database/backup.py:72-107` 用 SQLite online backup API（避免 WAL 撕裂）、`:38-70` 校验 `integrity_check`、`:128-176` 恢复前先做 safety backup 并清理陈旧 WAL。调用方仅 `scripts/backup_db.py` / `restore_db.py`，**无 HTTP 路由**。
- **JSON 导出/导入**：`services/migration_service.py:104-229`（导出 7 类：`memories / sources / summaries / corrections / merges / archive_records / lifecycle_reviews`）与 `:311-676`（单事务导入、逐行凭证扫描 `scan_import_row()`）。
  - `SUPPORTED_SCHEMA_VERSION = 5`（`:44`）只是**导出文档格式标签**，`_validate()`（`:232-256`）只校验正整数，不比对该常量、不校验 `format`、不设上界 → 文档版本门禁缺失。
  - 导出**不含** `memory_candidates`、不含任何 v6 安全事件表、不含 `source_candidate_id`、不导出 `scan_status` / `content_fingerprint` 等安全字段。用它做全量恢复会丢失候选队列、审批链与 BLOCK 审计。【分析推断，与【历史报告说法】架构审计报告 §7.4-B 一致】
- **现存备份**：`jme/backups/` 3 份 `.db`；`jme-backups/` 6 个快照目录（90 / 91 / 124 / 156 / 164 / 110 个文件，其中 5 个含 `.db`）；【历史报告说法】`JarvisAI-USB-Full-Backup-Report.md` 称 `F:\JarvisAI` 于 22:11:34 完成 76,766 文件全量复制，但明确写「**不是单一时点的一致性备份**」，且报告本身生成于 22:13、架构审计报告生成于 23:21，均在备份截止点之后，**不在 U 盘副本内**。

### 4.6 数据安全合规声明

本次对生产库只执行 `SELECT` / `PRAGMA`（视图查询），并以 `PRAGMA query_only=ON` 加固；未输出任何记忆正文、Token、密钥或个人数据，只输出结构、版本、行数与非敏感聚合计数。

---

## 5. JME v5/v6 核实结果

### 5.1 代码预期 vs 实际

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 代码预期 Schema 版本 | **6** | 【代码证据】`migrations.py:330-486` 的 `Migration(version=6, name="memory_security_gate")`，`MIGRATIONS[-1].version` 用于写 `system_settings.jme.schema_version`（`:648-652`） |
| 实际生产库版本 | **5** | 【数据库实测证据】`schema_migrations` 1–5、`system_settings.jme.schema_version='5'`，22 张表、无 v6 对象、缺 10 个 v6 列 |
| 既有备份最高版本 | **4**（`jme/backups/` 最高 v4，`jme-backups/` 最高 v4） | 【数据库实测证据】 |
| 版本检查发生位置 | `MigrationRunner.current_version()`（`migrations.py:590-596`）被 `SystemService.health()`（`system_service.py:22-30`）、`init_db.py:19` 调用；`apply_pending()` 在 `create_app()` 启动时执行 | 【代码证据】 |
| 是否存在「版本不匹配就拒绝」 | **不存在**。`SUPPORTED_SCHEMA_VERSION=5` 是导出格式标签，不是运行时版本校验；全仓库无 `EXPECTED_SCHEMA` / 版本白名单 / 启动阻断 | 【代码证据】grep `current_version|schema_version|SUPPORTED_SCHEMA|EXPECTED_SCHEMA` 全量结果 |

### 5.2 v5 数据库在当前代码下会发生什么

1. **启动服务 → 静默自动迁移到 v6**。【代码证据】`main.py:41` → `initialize_database()` → `MigrationRunner.initialize()` → `apply_pending()`（`:598-654`）遍历 `MIGRATIONS`，v6 不在 `_applied_versions()` 就执行全部 v6 DDL，最后写 `schema_version=6`。无确认、无开关、无 dry-run。v6 DDL 对历史行友好：`ADD COLUMN` 带默认值、`CREATE TABLE IF NOT EXISTS`、部分唯一索引带 `WHERE ... IS NOT NULL`，历史行不回填、不删除（`:334-355`）。
2. **不启动而直接调用审批/安全 API → SQL 错误**。【数据库实测证据】`no such column: scan_status`、`no such table: approval_events`；`approval_service.py:175,190-205,301-318` 引用的列/表均不存在。即功能不是「降级」，是硬失败。
3. **不会启动失败、不会写入拒绝**：`health()` 只报告 `current_version()`，`create_app()` 不校验版本一致性。【代码证据】
4. **时间线证据**：v6 代码文件 mtime 21:38–22:07（`fingerprint.py` 21:38、`migrations.py` 21:43、`approval_service.py` 22:07），最后一次服务启动日志是 19:10:42（`jme-lan-test.out.log:1` 显示 `0 migration(s) applied`），此后日志止于 19:21。→ 服务在 v6 代码落盘后从未启动，生产库因此保持 v5。【文件系统 mtime + 日志证据 + 分析推断】

### 5.3 数据库路径判断错误的可能性（存在实据）

- 【代码证据】`config.py:126-130` `_resolve_data_dir()`：相对路径按 `Path.cwd()` 解析；`load_settings()` 默认 `JME_DATA_DIR="data"`（`:156`），数据库 URL 由 `data_dir / "jme.db"` 拼出（`:174,183`）。
- 【文件系统实测】根目录 `D:\JarvisAI\data\` 只有 `.jme_token`（43 字节，11-11 09:33），**没有 jme.db**；`jme\data\.jme_token` 是另一份（11-10 18:42）。两份 token 文件证明至少两次从不同工作目录启动并各自生成过密钥，若当时发生写入，会产生 `D:\JarvisAI\data\jme.db` 与 `jme\data\jme.db` 两个不同的库。
- 【日志证据】正常运行日志明确 `Database ready at D:\JarvisAI\jme\data\jme.db`（`jme-server.log:1`、`jme-lan-test.out.log:1`），`start_lan_test.ps1:680` 有 `Set-Location $ProjectRoot`，因此脚本启动路径是 `jme/data`。手工从仓库根执行 `python -m app` 则会指向根 `data/`。
- 【结论】**存在真实的路径判断错误可能**，且已留下两份 token 文件的痕迹。本次未在根 `data/` 发现数据库文件，说明该路径即便被使用过也未承载数据（或已被移除），但风险成立。

### 5.4 当前运行服务实际连接哪个数据库

**【未能验证】**：本次审计时 8777 端口无监听，JME 服务未运行（8081 是 Expo Metro，8787 是 WorkBuddy gateway，均非 JME）。按任务约束不得自行启动服务以探测，因此无法确认「当前运行服务」的连接目标。可确认的是**最后一次运行**依据日志连接的是 `D:\JarvisAI\jme\data\jme.db`，且该库就是本次实测的 v5 库。

### 5.5 v6 迁移重试能力

【代码证据】`migrations.py:559-581` `_V6_OBJECT_NAMES` / `_v6_partial_objects()`、`:608-615` 检测到「v6 未标记但有残留对象」时先执行 `MIGRATION_V6_ROLLBACK_SQL`（`:493-513`，只 DROP v6 自建对象与版本标记）再在同事务重建、`:542-554` `_column_already_present()` 让 `ADD COLUMN` 幂等、`:656-672` `rollback_v6()` 人工恢复入口、`:20` 全部 pending migration 共享一个事务。【历史报告说法】003-B1 报告 §11、§12 称 5 个残缺场景在 `tempfile` 临时库探针中通过 —— **本次未复跑**。

---

## 6. P1 Task 003-B1 安全审计结果

### 6.1 十二项逐项核实

| # | 项目 | 判定 | 证据 |
| --- | --- | --- | --- |
| 1 | metadata 递归凭证扫描 | **代码已落地** | `core/security_gate.py:152-195` `iter_metadata_strings()`：迭代栈遍历 dict 键+值、list/tuple/set、bytes；`MAX_METADATA_DEPTH=8`、`MAX_METADATA_NODES=1000`（`:44-45`）、循环引用检测、未知类型 `UnsafeMetadataError` fail-closed；`assert_writable()` `:198-224` 覆盖 content/summary/metadata_json/结构化 metadata + 精确实时密钥 |
| 2 | ORM `before_insert` / `before_update` 拦截 | **代码已落地（仅 2 个模型）** | `database/models.py:20-49` `_scan_persisted_text` + `_register_write_gate`；`:249-250` 只注册 `MemoryRecord` 与 `MemoryCandidate`。`before_update` 只扫变更列（`:31-32`）。其他 10+ 张表无 ORM 闸门，靠导入路径 `scan_import_row()` 与各服务前置检查补偿 |
| 3 | Schema 对客户端标识字段的限制 | **代码已落地** | `schemas/extraction.py:44-54`（ExtractRequest 客户端字段）、`:179-184`（CandidateReviewRequest 的 reason/actor/grants）；`schemas/memory.py:81-87,108-111`（metadata/source_id/expires_at）→ `validate_client_value()`（`security_gate.py:80-98`）；`CandidateReviewRequest` 额外字段被 `extra=forbid` 拒绝（`test_security_fix_b1.py:336` 静态断言）；`api/routes/extraction.py:84-92` 注释明确 `actor` 只作 unverified claim、`grants` 被忽略 |
| 4 | 审批候选重读与指纹复核 | **代码已落地** | `approval_service.py:165-219` `_load_and_verify()` 重读候选、校验 `scan_status == "SCANNED"`、G2 全量重扫、重算 HMAC 比对 `content_fingerprint`；`:261-296` `_commit_atomic()` 事务内二次重读、比对 `decision_version` 与指纹、G3 重扫、条件 `UPDATE` 绑定 status+version+fp（`:301-318`） |
| 5 | HMAC 指纹实现 | **代码已落地** | `core/fingerprint.py:40-76`：密钥由 `Settings.api_token` 经 HMAC-SHA256 域分离派生（`_FINGERPRINT_CONTEXT`），`KEY_SCHEME="api-token-derived-hmac-sha256-v1"`，空密钥 `FingerprintKeyError` fail-closed；载荷含 content/summary/metadata_json/decision_version。**未输出任何密钥值** |
| 6 | `authorization_verification_result` 状态 | **代码已落地** | `security_gate.py:38-40`：`NOT_VERIFIED` / `FAILED` / `PASSED`（PASSED 明注「reserved for 003-C; never emitted by 003-B1」）；`migrations.py:409` 列默认 `NOT_VERIFIED` |
| 7 | `NOT_VERIFIED` 的实际审批行为 | **不阻止审批，只如实标注** | `approval_service.py:391-404` `_confirm()` 在成功提交后写 `COMMITTED/SUCCEEDED` + `AUTH_NOT_VERIFIED`；`test_security_fix_b1.py:303-327,343-363` 静态断言伪造 actor 被隔离、不能写 PASSED。另 `approval_service.py:191-194`：含 `SENSITIVE_PII` 的候选因 003-C 未实现签名 grant，直接抛 `PiiAuthorizationRequiredError` **拒绝审批**。结论：`NOT_VERIFIED` ≠ 拒绝，是「不谎称已验证真人授权」 |
| 8 | 审计事件真实性与完整性 | **代码已落地；生产库无表** | `repositories/security_event_repository.py:38-148` `record_block_event` / `record_extraction_event` 原生 SQL + `assert_safe_identifier()` 前置；`:168-230` `prepare_approval_event()` 用独立 session 先提交 UNKNOWN 意图；`:269-339` `unknown_events()` / `outcome_totals()`；v6 唯一索引 `uq_block_events_turn` / `uq_extraction_events_turn` / `uq_approval_success` 防重放。【数据库实测证据】生产库这些表全部不存在 → 生产环境审批审计为 0 |
| 9 | 统计逻辑 | **代码已落地，本次未运行验证** | `security_event_repository.py:309-339` `outcome_totals()` 按事件类型/候选状态分组，`ApprovalService.stats()`（`:156-162`）汇总 block/extraction 计数；`schemas/extraction.py` `OutcomeCounts` 增 `low_value`/`empty` 并重写互斥公式注释（【历史报告说法】003-B1 报告 §5） |
| 10 | SQLite v6 迁移重试 | **代码已落地，测试未复跑** | 见 5.5 |
| 11 | 原生 SQL / 批量 SQL 绕过路径 | **存在绕过面，有前置补偿，但需复审** | `approval_service.py:301-318` 原生 `UPDATE memory_candidates`（不触发 ORM `before_update`，但只改状态列且前面有 G3 重扫）；`security_event_repository.py` 全部用 `text()` 原生 INSERT（自带 `assert_safe_identifier`）；`database/search_index.py:44` 原生 `UPDATE memory_records SET search_text`（只写派生分词）。`:306` `count_events()` 用 f-string 拼表名（当前调用点均为字面量，无注入但属脆弱写法）。【历史报告说法】003-B1 报告 `:153` 自承「原生 SQL INSERT 不触发 ORM 事件」，靠 G2/G3 与读取侧扫描补偿。**任何新增直接 `INSERT INTO memory_records` 的调用方都会绕过 ORM 闸门** |
| 12 | 真实用户身份与客户端 claim 分离 | **字段层分离已做，身份基础未建立** | `api/deps.py:21-38` 只有共享 `X-API-Token`；`approval_service.py:48` `SERVER_ACTOR="server:user-approval"`；`migrations.py:404-409` `actor_label` / `client_actor_claim` / `authentication_level='API_TOKEN_SHARED'` / `device_id` / `interaction_id`；`test_security_fix_b1.py:322-325` 静态断言 `server-approval` / `attacker-claim` / `API_TOKEN_SHARED` / `NOT_VERIFIED`。【分析推断】底层仍是单一共享 Token，无真人身份、设备绑定或签名授权，服务端**无法证明真人授权**（【历史报告说法】003-B1 报告 R-5 亦承认） |

### 6.2 B1 是否真实落地

**代码层面：是。** 12 项全部有明确代码证据且实现完整，不是空壳或 TODO。测试代码静态存在：`jme/tests/test_security_fix_b1.py` 30 个 `def test_`、`test_security_gate.py` 30 个，断言覆盖 metadata 形状、ORM 直插、HTTP 422、伪造 actor、指纹稳定性、并发幂等、UNKNOWN 恢复等。【历史报告说法】003-B1 报告 §14 称 305 项 pytest 全通过、0 跳过、0 失败 —— **本次未复跑，不确认为本次验证结果**。

**运行层面：否。** 生产库 v5 没有 v6 任何表/列，服务当前未运行。因此所有 B1 安全能力在生产环境**一行都没有生效**；`jme/data/jme.db` 中 35 条正式记忆与 41 条审计日志都是 v5 时代产物。

### 6.3 哪些有测试证明 / 哪些只有代码

- 有测试代码（静态、非本次运行）：递归 metadata、ORM 闸门、schema 拦截、指纹 HMAC、伪造 actor、NOT_VERIFIED 硬禁止 PASSED、并发幂等、迁移重试、导入整行扫描。
- 只有代码、无对应测试或测试为条件跳过：真实服务 HTTP 行为（集成测试整组 `it.skip`）、FTS5 缺失分支、FastEmbed 模型缓存分支、真机审批 UI、多进程密钥一致性。
- 【历史报告说法】003-B1 报告 `:304-305` 自己写明「自动化通过 ≠ 安全验收通过」。

### 6.4 仍然存在的风险

1. **P0**：生产库 v5 与代码 v6 分叉；下一次启动服务会自动迁移，绕过用户审批权。
2. **P0**：固定正则 + 精确密钥匹配的规则集不能保证识别所有凭证（自定义格式、编码/分段拼接、自然语言口令）；`assert_safe_identifier()`（`security_gate.py:232`）为降低误报排除了 `credential_assignment` / `generic_token` 两条规则，派生组合值存在理论漏报面。【历史报告说法】R-1 + 【代码证据】
3. **P1**：HMAC 密钥复用 `api_token`，轮换 Token 会使全部既有候选指纹失效；无独立 `key_version` / 轮换 / 多进程一致性（`fingerprint.py:14-20` 自述需 003-C 决策）。
4. **P1**：原生 SQL 写入路径不受 ORM 闸门保护；ORM 闸门只覆盖 2 个模型。
5. **P1**：共享 Token 下 `authentication_level` 恒为 `API_TOKEN_SHARED`，无法证明真人授权；PII 双授权路径因 003-C 未实现而一律拒绝。
6. **P1**：003-D App 授权 UI、003-E 模型出站保护未实现，主聊天与 JME LLM 提取的出站凭证泄露风险未解决。【历史报告说法】
7. **P2**：启动时 UNKNOWN 自动恢复未实现，只有受 Token 鉴权的手动端点 `POST /approval/recover`（`api/routes/extraction.py:209-212`）。
8. **P2**：真机验收、生产数据在真实迁移上的演练、历史正式记忆安全审计全部未执行。

### 6.5 是否适合进入 003-C / 003-D / 003-E

**不适合。** 前置条件未满足：003-B2 独立复审未完成；生产库 v5→v6 迁移窗口与回滚预案未获用户批准；独立密钥生命周期未决策；真机验收未执行；安全验收报告自述未通过。建议顺序：B2 独立复审 → 隔离副本演练 v5→v6 → 用户批准迁移 → 再评估 003-C。

---

## 7. Windows 完整运行能力

| # | 核查项 | 结论 | 证据 |
| --- | --- | --- | --- |
| 1 | 是否依赖 Expo Go | **是（已验证的运行形态）** | 【历史报告说法】T1.4 报告 `:7,323-350` iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.5，16/16 通过；【进程实测】本次审计时 `expo start --lan` 正在运行（PID 912/24580，8081）。`app.json` 无自定义 entitlements / 原生配置，符合固定 Expo Go 二进制约束 |
| 2 | `expo-sqlite` 能否直接满足 Windows | **明确不兼容** | 【官方资料】https://docs.expo.dev/versions/latest/sdk/sqlite/ 平台行仅 `Android iOS macOS tvOS Web`，无 Windows；`enableFTS` config plugin 仅 Android/iOS；Web 的 WASM 构建默认不含 FTS；「If the app binary does not include SQLCipher, `PRAGMA key` has no effect and does not throw an error」 |
| 3 | 是否存在 Windows 原生 SQLite 适配层 | **不存在（有测试雏形）** | 【代码证据】运行时唯一适配器 `src/services/database/expoSqlDb.ts`；`tests/db/nodeSqlDb.js:1-4` 用 `node:sqlite` 的 `DatabaseSync`，但注释自述「Node-only SQLite adapter used by Jest integration tests」，不是生产适配层 |
| 4 | RN / Expo 模块 Windows 兼容性 | **明确不兼容** | 【代码证据】`package.json` 无 `react-native-windows` / Electron / Tauri；`app.json` 只有 `ios`；【官方资料】Expo prebuild / CNG 只生成 Android、iOS、Web（https://docs.expo.dev/workflow/prebuild/ ）。【本次 WebFetch 预检亦确认平台列表不含 Windows】 |
| 5 | Python JME 能否在 Windows 独立运行 | **已验证可运行** | 【日志证据】`jme/data/jme-server.err:4,8` `Uvicorn running on http://127.0.0.1:8777`；`jme-lan-test.err.log:4` `http://0.0.0.0:8777`；`jme-server.log:1` `Database ready at D:\JarvisAI\jme\data\jme.db`；`:11:10` Fastembed 初始化、Qdrant collection 创建、hybrid-search 200。【代码证据】`config.py:145-150` 有 Windows `os.chmod` 兼容分支 |
| 6 | FastAPI / Qdrant / FastEmbed 的 Windows 实际依赖 | **已安装并跑通** | 【代码证据】`jme/requirements.txt` 8 个宽松下限；【文件系统实测】`.venv/Lib/site-packages` 含 fastapi 0.162.2、uvicorn 0.54.0、SQLAlchemy 2.1.8、qdrant_client 1.20.0、fastembed 0.9.1、onnxruntime 1.31.1 |
| 7 | 向量索引平台限制 | **Windows 可行 / iOS 进程内不现实** | 【数据库实测证据】Qdrant local 落在 `jme/data/qdrant/collection/memories/storage.sqlite`，32 points，Windows 已跑通；【历史报告说法】架构审计报告 §9.2-5 引 qdrant-client 官方定位 development/prototyping、FastEmbed 基于 ONNX Runtime、模型 33–137MB，未查到 iOS 进程内官方支持证据 |
| 8 | 文件存储路径平台绑定 | **服务端无 POSIX 绑定，App 侧全原生模块** | 【代码证据】`config.py` 用 `pathlib.Path` + `Path.cwd()`，无 POSIX 专用调用；但相对路径依赖 cwd（见 5.3）。App 侧 `expo-file-system` / `expo-secure-store` / `expo-sqlite` 均为 iOS/Android 原生模块，无 Windows 实现 |
| 9 | Windows 桌面端需补的基础设施 | **【分析推断】** | ① 宿主形态选型：`react-native-windows` 或 Electron/Tauri；② Windows SQLite 适配层（Node `node:sqlite` / `better-sqlite3` + FTS5 + 原生扩展加载）；③ 平台密钥存储（DPAPI / Credential Manager）替代 SecureStore；④ 后台任务/定时反省调度；⑤ 本地记忆核心或托管 Python JME 的生命周期管理；⑥ 文件监控（iCloud for Windows 目录）；⑦ 打包分发与自动更新；⑧ Windows 端安全闸门 TS 等价实现（见 11 节 R-S2） |

### 7.1 三层边界建议（明确区分「逻辑可共享」与「适配层可共享」）

【分析推断】

| 层 | 内容 | 约束 |
| --- | --- | --- |
| **共享业务核心**（纯 TS，平台无关） | 记忆数据模型与枚举、状态机、反省/巩固规则、冲突检测、上下文拼装、凭证扫描规则集、SQL 语句与迁移定义（平台无关子集）、同步协议 | **不得 import 任何 `expo-*` 原生模块**；只依赖注入的 `SqlDb` / `SecureStore` / `FileSystem` / `Scheduler` 接口。`src/services/database/sqlDb.ts` 已是这个边界的雏形 |
| **iOS 平台适配层** | `expo-sqlite`（`jarvisai.db`、trigram FTS5）、`expo-secure-store`、`expo-file-system`、iOS 后台任务、iCloud entitlements / NSFileProvider | 独立实现，不复用 Windows 驱动 |
| **Windows 平台适配层** | Node 原生 SQLite（`node:sqlite` / `better-sqlite3`）+ FTS5 编译选项、DPAPI 密钥存储、Win32 文件监控、计划任务、iCloud for Windows 下载状态处理 | 独立实现；`tests/db/nodeSqlDb.js` 可作 PoC 起点，但不是成品 |

**关键判断**：TypeScript 业务逻辑可以共享，**数据库适配层不能直接共用** —— `expo-sqlite` 官方不支持 Windows，且两端 FTS5 分词（trigram vs unicode61）、WAL 行为、文件锁语义、密钥存储机制都不同。

---

## 8. iCloud 与跨设备同步准备度

### 8.1 十二项基础能力核查

【代码证据：全仓库 `grep` 覆盖 `src/`、`app/`、`jme/app/`；数据库实测证据：列名扫描】

| # | 能力 | 现状 | 证据 |
| --- | --- | --- | --- |
| 1 | 同步功能 | **无** | `grep -rniE "iCloud|CloudKit|NSFileProvider|sync|tombstone|op_id|knowledgeGraph|reflection…"` 在 `src/` 只命中 `budgetGuard` 的价格 `*_snapshot` 与 `ChatSnapshot`，与同步协议无关 |
| 2 | 设备 ID | **仅 v6 DDL 预留，生产库无** | `migrations.py:407`（`approval_events.device_id`）、`:433`（`grants.device_id`）、`:452-464`（`device_registry`）——用途是 003-C 设备授权，不是记忆同步；生产库全缺。App 侧无 `deviceId` |
| 3 | 操作唯一 ID | **无通用 op_id** | 只有 `approval_events.event_id` / `idempotency_key`（`:396,402`）、`extraction_events.event_id`（`:376`），均为审批/事件幂等，且 v6 未落地 |
| 4 | 版本号 / 因果关系 | **无记录级版本** | App `PRAGMA user_version` 是 Schema 版本；JME `schema_migrations` 是迁移版本；`memory_records` 无 `version` / `revision` / `hlc` / `lamport` / `vector_clock`（实测 19 列）；仅 v6 `memory_candidates.decision_version` 用于审批并发 |
| 5 | 删除墓碑 | **无** | App `memoryStore.ts:65-71` 是数组 `filter` 物理删除；JME 用 `status='DELETED'` 软删（实测 2 行），无 tombstone 表、无 `deleted_at` 传播、无同步可见的删除事件 |
| 6 | 操作日志 | **无通用 oplog / outbox** | `memory_audit_logs` 41 行只记正式记忆 CRUD；v6 `block_events` / `extraction_events` / `approval_events` 是安全事件，不是同步变更日志，且生产库不存在 |
| 7 | 快照 | **无同步 snapshot** | 只有 `backup.py` 整库备份与 JSON 导出（`schema_version=5`，不含候选与安全事件），二者都不是 `memories[] + tombstones[] + devices[] + applied_watermark` 形态 |
| 8 | 同步状态记录 | **无** | 无 watermark / cursor / peer state / `last_sync` 表 |
| 9 | 幂等处理 | **仅审批层，未落地** | v6 唯一索引 `uq_block_events_turn` / `uq_extraction_events_turn` / `uq_approval_success`（`migrations.py:369,388,418`）；记忆写入无幂等键 |
| 10 | 离线操作 | **App 聊天可离线，记忆能力不可** | App 本地 `conversations/messages/providers/models/api_usage_logs/personas` 有 SQLite 持久化；但记忆全部走 HTTP JME，`DEFAULT_JME_SETTINGS.enabled=false`（`src/types/jme.ts:35`），离线时健康检查和记忆检索均失败。**不满足「每台设备完整运行」** |
| 11 | 冲突检测 | **仅单机内，无跨设备** | `memory_candidates.conflicts_with`（v5 实测列名）、`core/dedup.py`、`reflection/local.py:84-129` `detect_conflicts` / `detect_duplicate_groups`；无设备间版本比较 |
| 12 | 冲突版本保留 | **无** | 无 `conflict_copies` / 历史版本链；`memory_corrections.before_state_json` / `after_state_json`（`migrations.py:266-267`）只记单次纠错前后态 |

### 8.2 Windows 通过 iCloud for Windows 同步的可行性

【官方资料，本次联网查证，原始链接】

- https://support.apple.com/en-us/guide/icloud-windows/icw0144825a5/icloud —— 「Files under 1 MB are downloaded automatically」「默认 `C:\Users\[user name]\iCloud Drive`；iCloud for Windows 14+ 可改到 NTFS 磁盘」
- https://support.apple.com/en-us/guide/icloud-windows/-icw8531ad6b7/icloud —— 「你必须先下载文件才能将其打开」「始终在此设备上保留」（pin/unpin），并注明 **iCloud for Windows 版本 7 不支持该功能**（全量下载），版本行为不一致
- https://support.apple.com/zh-cn/guide/icloud-windows/icwddbc813bd/icloud —— 图标表示下载状态；把项目拖出 iCloud Drive 会**从所有设备删除**
- https://support.apple.com/zh-tw/103232 —— 最新版 iCloud for Windows 要求 **Windows 11+**（Microsoft Store）
- https://www.sqlite.org/wal.html —— 「All processes using a database must be on the same host computer; **WAL does not work over a network filesystem**」；「The WAL file … **is part of the persistent state of the database and should be kept with the database** if the database is copied or moved. If a database file is separated from its WAL file, then transactions … might be lost, or the database file might become corrupted」；只读打开 WAL 库需要对 `-shm` 的写权限

### 8.3 必须识别的七类风险（全部【未能验证】—— 本次未实测 iCloud for Windows）

| 风险 | 说明 |
| --- | --- |
| 文件占位符 | 未下载的文件只有占位符；程序 `open()` 可能触发按需下载或失败，取决于 Windows 版本与 pin 状态 |
| 下载状态 | <1MB 自动下载、>1MB 需显式下载；数据库 + WAL 体积会跨过阈值，状态判定不可靠 |
| 文件替换行为 | 云端更新可能整文件替换而非增量合并；把正在写的 `.db` 换掉会破坏一致性 |
| 文件锁定 | iCloud 客户端与 SQLite 的文件锁可能冲突；`-shm` 需要写权限，云同步目录的锁语义与本地不同 |
| 同步冲突 | 双端同时写同名文件会产生冲突副本（如 `xxx 2`），SQLite 层没有冲突版本保留机制 |
| 并发写入 | 两端各自持有独立本地库却共享同一路径时，SQLite WAL 的共享内存前提被破坏 |
| 原子性与完整性 | 主库 / `-wal` / `-shm` 三文件必须作为整体复制；任一分离即丢事务或损坏。需临时文件 + 原子 rename + fsync + 哈希校验，当前工程没有 |

**结论**：【分析推断】**不能未经实测就认定 iCloud Drive 可以安全承担同步协议**。当前生产库 `jme.db-wal` 914,672 字节远大于主库 245,760 字节，直接放进 iCloud Drive 风险极高。正确形态应是「每台设备独立本地库 + 只同步不可变的、自描述的 op log 分片 / snapshot 文件 + 本地重放 + 索引重建」，数据库文件本身不进同步目录。以上为方向性建议，**未经实现、未经实测、未获批准**。

---

## 9. Memory 2.0 功能缺口

【代码证据 + 数据库实测证据；不虚构已有能力】

| 能力 | 现有基础 | 缺口判定 |
| --- | --- | --- |
| 原始记忆 | `memory_sources` 表（2 行）、`memory_records.content` / `metadata_json`、`memory_candidates.source_id` | **部分**：有来源表与原文，但来源 2 行对 35 条正式记忆，覆盖不足；无原始消息快照、无来源可信度字段 |
| 结构化记忆 | `memory_type` / `importance` / `confidence` / `expires_at` / `normalized_key`(App) | **部分**：只有扁平属性，无实体/槽位/结构化字段模型 |
| 长期记忆 | `status` 状态机（ACTIVE/DELETED）、`expires_at`、`last_used_at`(App) | **部分**：有有效期与软删，无「长期 vs 临时」的显式分层与晋升规则 |
| 派生知识 | `memory_summaries` 表（0 行）、`memory_ids_json` | **仅设计**：表存在但从未承载数据，无推断结果来源链、无派生成因与置信度继承 |
| 时间演化 | `created_at` / `updated_at` / `forgotten_at` / `memory_corrections.before_state_json` / `after_state_json` / `memory_archive_records` | **部分**：有前后状态快照与归档事件，但都是零散记录，无统一历史状态表、无时间点查询能力；v5 六表实测全 0 |
| 知识图谱 | 无 | **未实现**：全仓库无 entity / relation / edge 表或图结构 |
| 关系追溯 | `memory_sources`、`memory_candidates.conflicts_with`、`duplicate_of` | **仅雏形**：只能追来源与单机重复/冲突，追不到「关系」及其原始依据 |
| 自主反省 | `services/reflection/{engine,local,prompt}.py` 的 summarize / detect_conflicts / detect_duplicate_groups / build_merge_draft | **部分**：算法引擎已实现，**无调度器**（grep 无 cron / APScheduler / schedule / 后台任务），全部靠 API 主动触发，不满足「定期或条件触发」 |
| 记忆巩固 | `lifecycle_service.py` 的 `review_summary` / `resolve_correction` / `confirm_merge` / `preview_merge` | **部分**：有「审批后执行」的服务端骨架与权限分离，但 App 侧无对应审批 UI 流程闭环；生产库无数据 |
| 冲突检测 | `core/dedup.py`、`reflection/local.py:84-129`、`memory_corrections` / `conflicts_with` | **部分（单机）**：无跨设备、无版本化冲突、无冲突副本保留 |
| 记忆质量 | `importance` / `confidence` / `access_count`(App) / `memory_lifecycle_reviews` / `vector_status` | **部分**：无统一可信度、完整度、重要性评价模型，无质量分随时间演化 |
| 联合检索 | FTS5（关键词）+ Qdrant（语义）+ RRF 融合（`hybrid_search_service.py:115-198`） | **部分**：只组合关键词 + 语义；时间、图谱关系、来源可信度未进入排序 |
| 用户纠正 | `memory_corrections` + `before/after_state_json`、`lifecycle_service.resolve_correction` | **部分**：有纠错结构与前后态，但无「一处纠正联动更新相关记忆并保留全部历史」的完整链路 |
| 多设备协调 | 无 | **未实现**：无设备注册、无反省任务去重、无任务租约、无跨设备幂等键 |

---

## 10. Git 工作区完整清单

### 10.1 基线

- HEAD：`bd3361b987d9865f853fc61dfc10a0819d757499`；分支 `main`；**仅 4 次提交**（`bd3361b` JME-5 / `e549b3a` JME-4 checkpoint / `bb6c72a` T1.4 / `2c221af` baseline）【git 只读实测】
- `git ls-files` = 246 个已跟踪文件
- 工作区条目合计 **191**：` M` 38（未暂存修改）、`D ` 2（已暂存删除）、`??` 151（未跟踪）。与【历史报告说法】「38 修改 / 151 未跟踪 / 2 删除」一致，本次重新核实。

### 10.2 分类统计

| 状态 | 分类 | 数量 |
| --- | --- | ---: |
| `??` | TEST 测试 | 51 |
| `??` | TS 业务代码 | 38 |
| `??` | RPT 报告/文档 | 31 |
| `??` | TS 页面路由 | 8 |
| `??` | TS 数据层 | 8 |
| `??` | TS JME 接线 | 8 |
| `??` | PY 业务代码 | 4 |
| `??` | SCRIPT 脚本 | 3 |
| `D ` | ZIP 压缩包 | 1 |
| `D ` | PY 配置/其它（运行日志） | 1 |
| ` M` | PY 业务代码 | 11 |
| ` M` | TS 业务代码 | 8 |
| ` M` | TEST 测试 | 8 |
| ` M` | SCRIPT 脚本 | 4 |
| ` M` | TS 数据层 | 3 |
| ` M` | TS 页面路由 | 2 |
| ` M` | CFG 配置 / PY 配置 | 2 |

### 10.3 逐项分类清单（191 项，全覆盖）

**A. 业务代码 — 已修改（38 项 ` M`，全部未暂存）**

- TS/TSX（13）：`app/(tabs)/settings.tsx`、`app/models/index.tsx`、`src/components/chat/ChatHeader.tsx`、`ChatList.tsx`、`MessageBubble.tsx`、`WelcomeState.tsx`、`src/components/ui/Row.tsx`、`src/features/chat/ChatScreen.tsx`、`src/services/database/migrate.ts`、`src/services/repositories/contracts.ts`、`sqliteChatRepository.ts`、`src/stores/chatStore.ts`、`src/types/chat.ts`
- Python JME（11）：`jme/app/api/routes/extraction.py`、`config.py`、`core/sensitive.py`、`database/migrations.py`、`database/models.py`、`schemas/extraction.py`、`schemas/memory.py`、`services/extraction/engine.py`、`services/extraction/local.py`、`services/memory_service.py`、`services/migration_service.py`
- 脚本（4）：`jme/scripts/start_lan_test.ps1`、`stop.ps1`、`stop_lan_test.ps1`、`scripts/check-secrets.mjs`
- 测试（8）：`jme/tests/test_extraction.py`、`test_extraction_api.py`、`tests/db/chatPersistence.test.js`、`database.test.js`、`tests/unit/chatScreen.test.tsx`、`chatStore.test.ts`、`check-secrets.test.js`、`settingsScreen.test.tsx`
- 配置（2）：`.gitignore`、`jme/.gitignore`

**B. 已暂存删除（2 项 `D `）**

- `JarvisAI.zip`（ZIP，152,974 字节）
- `jme/data/jme-server.err`（运行日志，403 字节）
- 注：二者**磁盘上仍存在**，`git status` 显示为暂存删除、工作区文件未移除。`.gitignore` 已把这两个路径列入忽略（`JarvisAI.zip`、`/jme/data/jme-server.err`）。

**C. 未跟踪 — 报告与文档（31 项）**

`.workbuddy/memory/2026-11-11.md` + `deliverables/reports/` 下 30 份：`JarvisAI-Memory-2-Architecture-Audit.md`、`P1-JME-1-Memory-Engine-Report.md`、`P1-JME-2-Memory-Search-Report.md`、`P1-JME-3-Auto-Extraction-Report.md`、`P1-JME-3-Token-Header-Fix-Report.md`、`P1-JME-4-Hybrid-Retrieval-Report.md`、`P1-JME-4-Vector-Verification-Report.md`、`P1-JME-6-Independent-Review-Report.md`、`P1-JME-6-LAN-RemoteAddress-Fix-Report.md`、`P1-JME-6-Memory-Integration-Report.md`、`P1-JME-6-RealDevice-Acceptance-GitCheckpoint-Report.md`、`P1-JME-6-Security-Remediation-Report.md`、`P1-OpenCode-Go-Session-Header-Fix-Report.md`、`P1-T1.4-Closure-Git-Commit-Report.md`、`P1-T1.5-Provider-Management-Report.md`、`P1-T1.6-Real-Conversation-Report.md`、`P1-T1.6.1-Provider-Crash-Fix-Report.md`、`P1-T1.6.2-Provider-UX-Report.md`、`P1-T1.7-Chat-UX-Report.md`、`P1-T1.8-B-Persona-System-Report.md`、`P1-T1.8-Model-Metadata-Report.md`、`P1-Task003-Memory-Decision-Approval-Plan.md`、`P1-Task003A-Memory-Approval-Security-Revision-Report.md`、`P1-Task003A1..A4-Final-*.md`（4 份）、`P1-Task003B-JME-Security-Gate-Implementation.md`、`P1-Task003B1-Security-Fix-Report.md`、`JarvisAI-USB-Full-Backup-Report.md`

**D. 未跟踪 — Python JME 业务代码（4 项，003-B1 核心新增）**

`jme/app/core/fingerprint.py`、`jme/app/core/security_gate.py`、`jme/app/repositories/security_event_repository.py`、`jme/app/services/approval_service.py`

**E. 未跟踪 — 脚本与 Python 测试（5 项）**

`jme/scripts/test_lan_ip_detection.ps1`、`test_lan_script_safety.ps1`、`test_lan_subnet_comparison.ps1`、`jme/tests/test_security_fix_b1.py`、`test_security_gate.py`

**F. 未跟踪 — App 页面路由（8 项）**

`app/jme.tsx`、`app/model-picker.tsx`、`app/personas.tsx`、`app/personas/edit.tsx`、`app/providers/[id].tsx`、`providers/create.tsx`、`providers/index.tsx`、`providers/new.tsx`

**G. 未跟踪 — TS 业务代码（38 项）**

`src/features/chat/ModelPickerScreen.tsx`、`src/features/jme/JmeSettingsSection.tsx`、`src/features/personas/{PersonaEditScreen,PersonaListScreen,components}.tsx`、`src/features/providers/{ProviderCatalogScreen,ProviderEditScreen,ProviderListScreen,VendorPickerModal,components}.tsx`、`src/services/ai/{chatEngine,chatEngineProvider,contextBuilder,modelSelection,personaPromptBuilder}.ts`、`src/services/budget/{budgetGuard,budgetProvider,costMath,sqliteBudgetLedger}.ts`、`src/services/personas/builtinPersonas.ts`、`src/services/providers/{modelMetadataService,modelsDevSource,openAICompatibleAdapter,presets,providerCatalog,providerConnectionTester,providerModelFetcher,providerValidator,sseParser,streamFetch,urlRecognizer}.ts`、`src/services/security/apiKeyStore.ts`、`src/stores/{personaStore,providerStore}.ts`、`src/types/{persona,provider}.ts`、`src/utils/{fuzzySearch,modelMetadataFormat}.ts`

**H. 未跟踪 — TS 数据层（8 项）**

`src/services/database/migrations/{v003ProviderRuntime,v004ProviderServiceType,v005ModelMetadata,v006Persona}.ts`、`src/services/repositories/{personaRepositoryProvider,providerRepositoryProvider,sqlitePersonaRepository,sqliteProviderRepository}.ts`

**I. 未跟踪 — TS JME 接线（8 项）**

`src/services/jme/{jmeClient,jmeProvider,memoryContextBuilder,memoryExtractionService,memoryRetrievalService}.ts`、`src/stores/{jmeManagementStore,jmeStore}.ts`、`src/types/jme.ts`

**J. 未跟踪 — 测试（51 项）**

- `tests/db/`（10）：`budgetGuard.test.js`、`chatRealFlow.test.js`、`jmeSettings.test.js`、`modelMetadataSync.test.js`、`personaRepository.test.js`、`personaStore.test.ts`、`providerCatalogImport.test.js`、`providerModelFetch.test.js`、`providerPersistence.test.js`、`providerRepository.test.js`
- `tests/integration/`（1）：`jmeHttp.test.js`
- `tests/unit/`（40）：`adapterStreaming.test.ts`、`apiKeyStore.test.ts`、`chatEngineMemory.test.ts`、`chatQuickSwitch.test.tsx`、`chatStoreMemoryExtraction.test.ts`、`contextBuilder.test.ts`、`costMath.test.ts`、`fuzzySearch.test.ts`、`helpers/fakeChatEngine.ts`、`jmeClient.test.ts`、`jmeFlow.test.ts`、`jmeRuntime.test.ts`、`jmeScreen.test.tsx`、`jmeSettingsSection.test.tsx`、`memoryContextBuilder.test.ts`、`memoryExtractionService.test.ts`、`memoryRetrievalService.test.ts`、`messageBubbleRetry.test.tsx`、`modelMetadataFormat.test.ts`、`modelPicker.test.tsx`、`modelsDevSource.test.ts`、`openAICompatibleAdapter.test.ts`、`openCodeGoSessionHeader.test.ts`、`personaChatEngine.test.ts`、`personaEditExisting.test.tsx`、`personaEditNew.test.tsx`、`personaListScreen.test.tsx`、`personaPromptBuilder.test.ts`、`providerCatalog.test.ts`、`providerCatalogScreen.test.tsx`、`providerConnectionTester.test.ts`、`providerEditScreen.test.tsx`、`providerModelFetcher.test.ts`、`providerScreens.test.tsx`、`providerValidator.test.ts`、`realChatEngine.test.ts`、`rowOverflow.test.tsx`、`urlRecognizer.test.ts`

### 10.4 可能含敏感信息的文件名（仅列名，未读内容）

`data/.jme_token`、`jme/data/.jme_token`、`jme-backups/JME-1-pre-JME-2-*/project/data/.jme_token`（2 份）、`jme-backups/JME-5-pre-dev-*/data/.jme_token`、`jme/.env.example`、`jme-backups/*/.env.example`（4 份）、`JarvisAI.zip`、`deliverables/JarvisAI-V1.0-Spec.zip`、`JarvisAI-V1.0.1-Spec.zip`、`jme/data/jme-lan-test.*.log`、`jme/data/jme-server.log`、`jme/data/jme-server.err`。这些均被 `.gitignore` / `jme/.gitignore` 忽略（`*.db*`、`*.log`、`data/.jme_token`、`.env.*` 例外保留 `.env.example`）。**压缩包内是否含凭证副本本次未解包验证。**

### 10.5 可能未备份的重要成果

- 151 个未跟踪文件**全部不在 git 基线中**（HEAD 只有 4 次提交，最后一次是 JME-5）。JME-6 全部 App 接线、003-B1 四个核心安全模块、30 份报告都只存在于工作区磁盘。
- 【历史报告说法】U 盘备份截止 22:11:34；`JarvisAI-Memory-2-Architecture-Audit.md`（23:21）、`JarvisAI-USB-Full-Backup-Report.md`（22:13）、`.workbuddy/memory/2026-11-11.md` 均在截止点之后，**不在 U 盘副本内**；报告 §12 亦自述备份期间 003-B 持续写入、未取得单一时点一致性快照。
- `jme-backups/` 的 6 个快照最晚为 11:28，不含 19:00 之后任何 003 系列成果。
- 【分析推断】若磁盘故障，未跟踪的 JME-6 + 003-B1 成果将全部丢失且无法从 git 恢复。**固化 git 基线应作为 Phase 0-B 之前的独立前置动作（需用户批准，本次未执行）。**

### 10.6 不同 Agent / 工具同时修改的痕迹

【文件系统实测 +【历史报告说法】+【分析推断】】

- `.zcode/agents/jarvisai-architecture-reviewer.md`、`.workbuddy/memory/2026-11-11.md` 表明存在多个 Agent 定义与会话状态
- 报告时间戳密集且并行：19:50 / 19:58 / 20:06 / 20:15 / 20:21 / 20:27 连续 6 份 003A/003B 报告；`JarvisAI-USB-Full-Backup-Report.md:170` 明确写「复制期间检测到 003-B 持续写入（jme/app 源码、jme/tests 测试、.pytest_cache、__pycache__、reports）、**无通道请求其暂停写入**、共享 Agent 任务」→ 备份与代码写入并发
- `jme/tests/__pycache__/` 同时存在 `cpython-313` 与 `cpython-313-pytest-9.2.0` 两套缓存 → 不同工具链/执行方式
- 003A1–A4 四份同名风格「Final Architecture Closure」报告、同一天多份独立审查报告 → 多 Agent 分头产出
- 上述为痕迹推断，**未发现冲突性破坏**（无 `.orig`、无 `.rej`、无 lock 文件残留）

---

## 11. 主要技术风险

| ID | 级别 | 风险 | 证据 |
| --- | --- | --- | --- |
| R-1 | **P0** | 代码 v6 / 生产库 v5 分叉，且 `create_app()` 启动即自动迁移，绕过用户对生产迁移的审批权 | 代码证据 `main.py:41` + 数据库实测 |
| R-2 | **P0** | 003-B1 全部安全能力在生产环境未生效（表/列不存在） | 数据库实测 |
| R-3 | **P0** | 151 个未跟踪成果不在 git 基线，U 盘备份非一致性快照且不含最新报告 | 文件系统 + 历史报告 |
| R-4 | P1 | 三套记忆模型 / 三套枚举并存，未来统一数据模型时迁移成本高 | 代码证据 |
| R-5 | P1 | WAL 未 checkpoint（`-wal` 914KB > 主库 245KB），直接复制/同步会丢事务 | 文件系统 + 官方 SQLite WAL 文档 |
| R-6 | P1 | `expo-sqlite` 不支持 Windows；无 Windows 适配层；App 记忆能力全部依赖网络服务 | 官方资料 + 代码证据 |
| R-7 | P1 | `tests/integration/jmeHttp.test.js` 断言写死 v5 且整组条件跳过 → 版本升级后测试口径失效 | 代码证据 |
| R-8 | P1 | 原生 SQL 写入路径绕过 ORM 闸门；ORM 闸门仅覆盖 2 个模型 | 代码证据 |
| R-9 | P1 | HMAC 密钥复用 `api_token`，无轮换/版本/多进程一致性 | 代码证据 `fingerprint.py:14-20` |
| R-10 | P1 | 固定正则规则集无法保证凭证识别完备性；`assert_safe_identifier` 排除 2 条规则 | 代码证据 + 历史报告 R-1 |
| R-11 | P1 | JSON 导出停在 v5 业务表视图，不含候选队列与安全事件链；导入侧无版本/格式硬校验 | 代码证据 `migration_service.py:44,232-256` |
| R-12 | P2 | 相对 `data_dir` 按 `Path.cwd()` 解析，已出现两份 `.jme_token`；存在连错库可能 | 代码证据 + 文件系统 |
| R-13 | P2 | 无定时/条件反省调度器；JME-5 六表生产数据为 0 | 代码证据 + 数据库实测 |
| R-14 | P2 | 共享 Token 单一身份，无法证明真人授权；PII 审批因 003-C 未实现一律拒绝 | 代码证据 |
| R-15 | P2 | 备份/恢复只有命令行脚本，无 API；导出/导入不是同步协议 | 代码证据 |
| R-16 | P2 | 双端 FTS5 分词不同（trigram vs unicode61），索引定义不可混用 | 代码证据 |
| R-17 | P2 | iCloud for Windows 占位符/下载/冲突副本/文件锁全部未实测 | 官方资料 + 未能验证 |

---

## 12. 推荐架构路线

### 12.1 对路线 D 的评估

**结论：推荐路线 D（TypeScript Local Memory Core + SQLite + Platform Adapter）作为方向，但必须附带三项硬前置（见 12.5）；本报告不建议立即实施。**

1. **是否适合当前工程 —— 适合，但要承认起点比想象中低。** App 已是 TS/Expo、有 `SqlDb` 接口雏形、有本地 SQLite 与 v001–v006 迁移、有 6 个阶段的业务规则可参照；但 App 本地 `memories` 表未接 Repository、`memoryStore` 是纯内存、记忆能力全部走 HTTP。因此路线 D 不是「把已有 TS 逻辑搬过来」，而是「**新建本地记忆核心 + 逐步迁移 Python 侧规则**」。【分析推断】
2. **现有 JME 值得保留的**：记忆类型/状态枚举与状态机、凭证永久 BLOCK + 递归 metadata 扫描的**规则语义**、审批原子性与 UNKNOWN 崩溃恢复的设计、生命周期（总结/纠错/合并/归档/遗忘）规格、FTS5 + 向量 + RRF 的算法规格、SQLite 权威 + 索引可重建的语义、`backup.py` 在线备份、JSON 导入导出作全量恢复底座（非同步协议）。
3. **需要迁移的**：安全闸门（递归扫描 + 结构化 fail-closed + 精确实时密钥）必须有 TS 等价实现；候选审批状态机与指纹/幂等；反省与巩固规则；来源链与历史状态；混合检索的关键词部分与索引重建。
4. **可直接复用的**：`src/types/jme.ts`、`jme/app/schemas/memory.py` 的枚举与状态定义、`memoryContextBuilder.ts` 的 persona 策略、`src/services/database/sqlDb.ts` 接口、`tests/db/nodeSqlDb.js` 作 Windows 适配 PoC 起点、`docs/spec/` 规格文档、`backup.py` 的备份策略。
5. **重复建设**：三套记忆模型（App v001 表 / App `memoryStore` / JME `memory_records`）、两套 Schema 版本机制、双端 FTS 分词、App 编排层与 Python 服务的检索职责边界不清。
6. **可能引发大规模返工的点**：若在统一数据模型冻结前就写同步协议，op 载荷会绑死在旧 ID/枚举上；Windows 适配层若复用 `expo-sqlite` 假设会整体推翻；HMAC 密钥若继续绑定 `api_token`，多设备下无解。
7. **数据迁移风险**：v5→v6 尚未演练在真实数据上；导出不含候选与安全事件；35 条正式记忆 + 12 候选 + 41 审计 + 32 向量点需端到端校验；WAL 未 checkpoint，任何整库复制须先 checkpoint 或用 online backup API。
8. **跨平台兼容性风险**：`expo-sqlite` 无 Windows；SecureStore / FileSystem / 后台任务需平台替代；FTS5 扩展加载方式不同；iCloud for Windows 版本行为差异（v7 vs v14+）。
9. **测试成本**：当前是双栈（Jest 30 + pytest 9.2.0、`jme/tests` 290 个 `def test_` 行、App 侧 70+ 测试文件），加上真实 HTTP 集成测试条件跳过、真机验收缺失。路线 D 需要新增「共享核心单测 + 双适配层契约测试 + 双端同步集成测试 + 迁移演练」四层测试，成本不低。【分析推断】
10. **商业化扩展能力**：TS 核心可打包成 SDK / 独立桌面端 / 多租户服务；iCloud 只是第一适配器，协议与云盘解耦后可接 NAS / 自建同步服务；Python JME 保留为可选高级引擎（重试、向量、LLM 提取）。比「Python 服务 + 瘦客户端」的扩展性更好。【分析推断】

### 12.2 不推荐的路线

| 路线 | 不推荐理由 |
| --- | --- |
| **A：继续以 Python JME 为唯一记忆引擎，iOS/Windows 都作瘦客户端** | 违反「每台设备完整运行、断网可用」；iOS 进程内嵌 Python 受 App Review 2.5.2 与 PEP 730 Tier 3 限制（【历史报告说法】架构审计报告 §9.2-1 已查证）；Windows 需另装 Python 环境，不是独立 App |
| **B：iCloud Drive 直接同步 SQLite 数据库文件（共享 DB 文件）** | SQLite 官方明确 WAL 不支持网络文件系统，主库与 `-wal` 分离会丢事务或损坏；占位符/文件锁/冲突副本未实测；两台设备共享同一 WAL 前提不成立 |
| **C：立即删除 Python JME、一次性全量重写** | 丢失 6 个阶段的规则资产与安全规格；151 个未跟踪成果未固化基线，无回滚点；同时动数据模型、迁移、同步、Windows 适配四个变量，无法独立验收 |
| **E：直接进 003-C/D/E** | 003-B2 独立复审、生产迁移审批、独立密钥生命周期、真机验收全部未完成（见 6.5） |

### 12.3 关键原因汇总

路线 D 把「共享业务规则」与「平台差异」切开，正好对应当前工程最大的结构性缺陷（业务逻辑锁在 Windows 侧 Python 服务里、iOS 只是 HTTP 客户端）；同时不要求立刻废弃 Python JME，可用「参考实现 + 可选高级引擎」的方式保留成果。但**它的前提是数据模型先冻结**，而当前 v5/v6 分叉、三套枚举、无墓碑/无版本/无设备标识 —— 这些必须在 Phase 0-B 解决，不能跳。

### 12.4 明确结论

- **推荐路线**：D（附带 12.5 前置条件，且仅作为建议，未获批准）。
- **不推荐**：A / B / C / 立即进入 003-C/D/E。
- **当前不应该做的事情**：见第 13 节。
- **进入下一阶段前必须满足的条件**：见第 14 节。

### 12.5 三项硬前置

1. **数据模型与接口契约先冻结**：统一 ID、类型枚举、时间戳语义、软删墓碑、记录版本、来源链、op 日志格式、最小同步字段（`deleted_at` / `mem_version` / `origin_device_id` / outbox）。【分析推断】若等同步阶段才补，Phase 0–6 的历史变更无法回溯补录。
2. **Windows 适配层先做 PoC**：用 `node:sqlite` 或 `better-sqlite3` 跑通 FTS5 + WAL + 事务 + 并发，验证与 `SqlDb` 接口的契约一致；并验证 `cipher_version` fail-closed（Expo 官方文档指出未含 SQLCipher 时 `PRAGMA key` 静默失效）。
3. **安全闸门 TS 等价实现**：同步 op 落本地库必须重新实现递归凭证扫描 + 永久 BLOCK，否则「来自同步」会成为绕过 003-B1 的旁路；TS 与 Python 两端规则集与 `ruleset_version` 必须一致。【分析推断，与【历史报告说法】架构审计报告 §7.4-H 一致】

---

## 13. 不建议执行的事项

1. **不要启动或重启 JME 服务** —— 会触发 v6 自动迁移（第 5.2 节）。
2. **不要执行生产库 v5→v6 迁移**，不要在真实库上跑 `init_db.py` / `apply_pending()`。
3. **不要执行任何 Git 写操作**：`add` / `commit` / `reset` / `checkout` / `restore` / `clean` / `rebase` / `merge` / `stash`。基线固化须另行授权。
4. **不要清理** `-wal` / `-shm` / `__pycache__` / `.pytest_cache` / `.expo` 或任何缓存与运行日志。
5. **不要修改凭证**：`.jme_token`、`.env`、API Key、模型 Provider、预算配置。
6. **不要修改历史记忆内容**，不要在正式库上跑写入测试。
7. **不要删除 Python JME** 或把它当作已废弃代码。
8. **不要把 `.db` / `-wal` / `-shm` 放进 iCloud Drive 或任何网络同步目录**。
9. **不要提前实施 Phase 0-B 内容**（Schema 设计、迁移脚本、兼容层、备份恢复策略、核心接口契约）。
10. **不要进入 003-C / 003-D / 003-E**，不要提前实现 Grant 签发验签 / App 授权 UI / 模型出站保护。
11. **不要把本报告当作架构批准或阶段验收结论**；不得由同一 Agent 兼任实施与最终独立验收。
12. **不要用 JSON 导出当作全量备份或同步 snapshot**（不含候选与安全事件链）。

---

## 14. Phase 0-B 前置条件

Phase 0-A 只做只读审计、数据模型分析、接口契约建议；Phase 0-B 才讨论数据模型冻结、Schema 设计、迁移脚本、兼容层、备份恢复策略、本地记忆核心接口契约。**须经用户与 ChatGPT 审查本报告后另行授权。**

进入 Phase 0-B 前必须满足：

1. 用户与 ChatGPT 完成对本报告的审查，明确记录接受/修正意见。
2. 完成 **003-B2 独立复审**：重点覆盖 `assert_safe_identifier` 规则排除是否引入绕过面、ORM `before_update` 只扫变更列是否覆盖所有路径、HMAC 密钥复用是否符合部署约束、事件幂等键并发唯一性、原生 SQL 写入面。
3. 就 **v5→v6 迁移窗口与回滚预案**作出用户决策；先在隔离副本上演练真实数据迁移并校验 35 条记忆 / 12 候选 / 41 审计的完整性。
4. **固化 git 基线**（151 个未跟踪 + 38 修改成果的提交/快照方案由用户决定），确保「保留现有成果」有可追溯起点。
5. 取得**一致性备份**：在开发写入停止后重跑全量复制，或明确接受「非一致性快照」并单独备份最新报告与 003-B1 成果。
6. **Windows 适配层 PoC 结论**（`node:sqlite` / `better-sqlite3` + FTS5 + WAL + 并发契约）。
7. **iCloud for Windows 实测方案**：占位符、下载状态、文件替换、锁定、冲突副本、并发写、原子性与完整性校验，形成可执行测试用例；未完成实测不得认定可行。
8. 明确 **Reflection（诊断）与 Consolidation（经授权执行巩固）的职责边界**，以及重大事实修改、正式记忆删除必须保留的用户确认机制。
9. 指定**独立验收 Agent**（不得由实施 Agent 兼任）。
10. 冻结「当前不应该做的事情」清单（第 13 节）为 Phase 0-B 的约束条款。

---

## 15. 尚未验证的项目

1. **当前运行 JME 服务实际连接的数据库文件** —— 服务未运行（8777 无监听），按约束未启动探测。
2. **v5 库在当前代码下的真实运行时行为** —— 未启动服务，只做静态代码推演与只读 SQL 探测；「自动迁移」结论来自代码路径，未实测启动。
3. **全部自动化测试** —— 本次未运行 pytest / jest / `npm test`（原因见 16.1）；历史报告数字未复核。
4. **真机验收** —— iOS / Windows 端均未上机；JME-6 真机验收【历史报告说法】为未执行。
5. **iCloud for Windows 全部行为** —— 未安装/未授权检查、未实测占位符与冲突处理。
6. **Windows 桌面构建** —— 无 RNW / Electron / Tauri 配置，未做 PoC。
7. **Qdrant 索引一致性端点实时输出** —— 服务未运行，未调用 `/index/consistency`；只有 11:10 的历史日志与本次静态计数对比。
8. **JSON 导出/导入往返** —— 未执行（写操作）。
9. **凭证/压缩包内容** —— 只列文件名与大小，未解包、未读取任何凭证值。
10. **003-B1 报告中的 305 项测试 / 39 项专项测试 / 5 项迁移探针** —— 【历史报告说法】，本次未复跑。
11. **App 本地 `jarvisai.db` 实体文件状态** —— 在设备沙盒内，Windows 主机不存在，无法只读检查。
12. **多 Agent 并发写入是否造成内容冲突** —— 只发现痕迹，未做逐文件 diff 归因。
13. **备份可恢复性** —— 未执行恢复（写操作）。

---

## 16. 审计过程中跳过的检查及原因

| 跳过的检查 | 原因 |
| --- | --- |
| `pytest` / `jest` / `npm test` 全量及专项测试 | 任务要求「运行已有测试必须先确认不会修改生产数据库、真实用户数据或其他重要状态」。虽然 `conftest.py` 用 `tmp_path`，但测试会创建 `__pycache__` / `.pytest_cache`、可能触发 `create_app()` 的 `initialize_database()`、FastEmbed 可能下载模型；本次为严格只读审计，且时间约束下不引入任何写入面。**改为静态阅读测试代码 + 只读检查 `__pycache__` 存在性** |
| 启动 / 停止 / 重启 JME 服务，`/health` 探测 | 任务明令禁止启停服务；且 `create_app()` 会触发 v6 自动迁移（第 5.2 节），启动即等于执行生产迁移 |
| 任何 `INSERT` / `UPDATE` / `DELETE` / `PRAGMA` 写入 / `VACUUM` / `ATTACH` / 迁移 / 恢复 | 严格只读约束 |
| 读取 `.jme_token`、`.env`、API Key、记忆正文 | 明令禁止输出凭证与敏感记忆内容 |
| 解包 `*.zip` 检查内容 | 可能包含凭证副本；只读任务下不引入解压写入 |
| Git 写操作（`add`/`commit`/`clean`/`reset`/`checkout`/`restore`/`stash` 等） | 明令禁止 |
| 清理缓存 / 临时文件 / 日志 / WAL / SHM | 明令禁止 |
| iCloud for Windows 实测 | 需安装/授权、需写入云目录，超出只读范围 |
| 独立子 Agent 复审报告的回收 | 会话中断后团队上下文不可用（`SendMessage` 返回 `Not in a team`），改由主 Agent 直接复核全部关键文件并重新采集证据；证据均来自本次真实工具输出 |

### 16.1 关于只读连接的技术副作用（如实披露）

以 `sqlite3.connect("file:<path>?mode=ro", uri=True)` + `PRAGMA query_only=ON` 打开 WAL 模式数据库时，SQLite 引擎会按官方文档要求为 `-shm` 共享内存索引文件建立/刷新映射（https://www.sqlite.org/wal.html 第 1 节第 4 点）。本次审计观察到：

- `jme/data/jme.db-shm`（32,768 字节）与 `jme/backups/jme-20261111-093321.db-shm`、`jme-20261111-101241.db-shm`、`jme-live-backup.db-shm` 的 mtime 为本次审计时段 23:39；`jme/backups/` 下另出现 3 个 **0 字节** `-wal` 文件
- **主库未变**：`jme/data/jme.db` mtime 仍为 11:28:45（245,760 字节）、`jme/data/jme.db-wal` 仍为 19:14:29（914,672 字节）；各备份 `.db` 主文件 mtime 均为其原始创建时间
- 本次**未对任何业务数据页执行写入**，未执行 checkpoint、未改变数据库内容

该副作用是 SQLite 只读打开 WAL 库的固有行为，不是业务数据修改；但按「不得伪造完成状态」的要求在此如实记录，供用户判断。

---

## 17. 本次修改文件清单

| 类别 | 数量 | 说明 |
| --- | ---: | --- |
| 业务代码（TS / TSX / Python） | **0** | 全部只读 |
| 数据库 Schema | **0** | 未执行 DDL |
| 数据库数据 / 生产库迁移 | **0** | 未执行任何写入或迁移 |
| 配置文件 | **0** | 未修改 `app.json` / `package.json` / `config.py` / `requirements.txt` |
| 凭证、Token、API Key、密码、私钥 | **0** | 未读取值、未修改 |
| 历史记忆内容 | **0** | 未修改 |
| 缓存 / 临时文件 / 项目文件清理 | **0** | 未清理（16.1 所述 SQLite 只读连接自动维护的 `-shm` 伴生文件除外，已如实披露） |
| Git 索引 / 工作区写操作 | **0** | 未执行任何 git 写命令 |
| 服务启停 | **0** | 未启动、未停止、未重启 |
| **交付物新增（任务明确要求）** | **1** | `D:\JarvisAI\deliverables\reports\JarvisAI-Memory-2-Phase-0A-Engineering-Baseline-Audit.md`（本文件） |

**结论：业务文件修改数为零；本次新增文件仅为用户明确要求的审计报告。**

---

## 18. 实际执行的测试和命令

### 18.1 测试执行

**本次未运行任何测试。** 原因见 16.1。测试覆盖结论全部来自静态阅读测试源码与只读检查已有 `__pycache__` 痕迹，并已标注为【代码证据】或【历史报告说法】。

### 18.2 实际执行的命令（全部只读）

**Git 只读**
```
git -C "D:/JarvisAI" rev-parse HEAD
git -C "D:/JarvisAI" branch --show-current
git -C "D:/JarvisAI" log -5 --oneline --decorate
git -C "D:/JarvisAI" status --porcelain=v1 -uall
git -C "D:/JarvisAI" diff --numstat
git -C "D:/JarvisAI" diff --cached --numstat
git -C "D:/JarvisAI" ls-files | wc -l
git -C "D:/JarvisAI" check-ignore -v <path>
```

**文件系统 / 进程只读**
```
find . -maxdepth 2 -type d ... ; find . -iname "*.db*" -printf "%p\t%s\t%TY-%Tm-%Td %TH:%TM\n"
ls -la <dir> ; stat -c '%y %s %n' <file>
node -p "require('./node_modules/<pkg>/package.json').version"
netstat -ano -p tcp | grep LISTENING
Get-CimInstance Win32_Process | Select-Object ProcessId,Name,CommandLine   # PowerShell
```

**数据库只读实测**（Python，`uri="file:<path>?mode=ro"` + `PRAGMA query_only=ON`）
```
SELECT * FROM pragma_journal_mode ; PRAGMA user_version
SELECT name FROM sqlite_master WHERE type='table' ...
SELECT version,name FROM schema_migrations ORDER BY version
SELECT key,value FROM system_settings ORDER BY key
SELECT COUNT(*) FROM "<每表>"
SELECT status,COUNT(*) FROM memory_records GROUP BY status
SELECT vector_status,COUNT(*) FROM memory_records GROUP BY vector_status
SELECT status,COUNT(*) FROM memory_candidates GROUP BY status
SELECT action,COUNT(*) FROM memory_audit_logs GROUP BY action
PRAGMA table_info(...)   # 仅列名，用于 v6 列缺失与同步字段扫描
```
覆盖 9 个数据库文件：生产库 `jme/data/jme.db`、3 份 `jme/backups/*.db`、4 份 `jme-backups/*/data/jme.db`、`jme/data/qdrant/collection/memories/storage.sqlite`。**未执行任何写语句。**

**源码 / 报告静态阅读**：`Read`（config.py、migrations.py、models.py、main.py、system_service.py、health.py、approval_service.py、security_gate.py、fingerprint.py、migration_service.py、connection.py、v001Init.ts、expoSqlDb.ts、migrate.ts、jmeClient.ts、jmeProvider.ts、memoryStore.ts、app/jme.tsx、jmeHttp.test.js、conftest.py、backup.py、reflection/local.py、.gitignore 等）、`Grep`（全仓库能力关键字）、`Bash grep/sed/awk`（定位行号与统计）。

**联网只读查证**（官方资料）
```
WebFetch https://docs.expo.dev/versions/latest/sdk/sqlite/
WebFetch https://docs.expo.dev/workflow/prebuild/
WebFetch https://www.sqlite.org/wal.html
WebSearch site:support.apple.com iCloud for Windows iCloud Drive Files On-Demand ...
```

---

## 19. 审计证据路径及必要代码位置

| 结论 | 关键证据位置 |
| --- | --- |
| 启动自动迁移 | `jme/app/main.py:41`；`jme/app/database/migrations.py:598-654,676-681` |
| 代码预期 v6 | `jme/app/database/migrations.py:330-486,648-652` |
| 版本检查点 | `jme/app/database/migrations.py:590-596`；`jme/app/services/system_service.py:22-30`；`jme/app/init_db.py:19` |
| 导出格式版本常量 | `jme/app/services/migration_service.py:44,184,232-256` |
| 数据库路径 | `jme/app/config.py:107-119,126-130,154-183` |
| WAL / 连接参数 | `jme/app/database/connection.py:21-41` |
| 递归凭证扫描 | `jme/app/core/security_gate.py:42-46,80-98,114-149,152-224,235-258` |
| ORM 闸门 | `jme/app/database/models.py:20-49,249-250` |
| Schema 客户端字段限制 | `jme/app/schemas/extraction.py:44-54,171-184`；`jme/app/schemas/memory.py:76-111` |
| HMAC 指纹 | `jme/app/core/fingerprint.py:30-76` |
| 审批 TOCTOU / 指纹复核 | `jme/app/services/approval_service.py:95-116,165-219,247-323,391-404` |
| NOT_VERIFIED / PII 拒绝 | `jme/app/services/approval_service.py:191-194,391-404`；`jme/app/core/security_gate.py:38-40` |
| 审计事件 Repository | `jme/app/repositories/security_event_repository.py:38-148,168-230,269-339` |
| v6 迁移重试 | `jme/app/database/migrations.py:493-513,537-581,608-619,656-672` |
| 原生 SQL 写入面 | `jme/app/services/approval_service.py:301-318,366-371`；`jme/app/database/search_index.py:44` |
| 认证与 claim | `jme/app/api/deps.py:21-38`；`jme/app/api/routes/extraction.py:77-112,209-212`；`jme/app/database/migrations.py:395-415` |
| 混合检索 RRF | `jme/app/services/hybrid_search_service.py:50-198` |
| 反省引擎（无调度） | `jme/app/services/reflection/{engine,local,prompt}.py`；`jme/app/services/lifecycle_service.py:70-589` |
| 备份恢复 | `jme/app/database/backup.py:38-176`；`jme/scripts/backup_db.py`、`restore_db.py` |
| App 数据库 | `src/services/database/expoSqlDb.ts:43-47`；`connection.ts:9-30`；`migrate.ts:9,11-18,51-` |
| App 本地记忆表（未接线） | `src/services/database/migrations/v001Init.ts:250-313`；`src/stores/memoryStore.ts:8` |
| App JME 接线 | `src/types/jme.ts:34-44`；`src/services/jme/jmeClient.ts:171-460`；`jmeProvider.ts:67-94`；`app/jme.tsx:72-175` |
| 测试跳过与 v5 断言 | `tests/integration/jmeHttp.test.js:61,67`；`jme/tests/test_db.py:85,100`；`test_embedding.py:60`；`conftest.py:26-60` |
| 运行日志 | `jme/data/jme-server.log:1,11:10`；`jme-lan-test.out.log:1-4`；`jme-lan-test.err.log:4`；`jme-lan-test.proc.log:11-15` |
| 既有报告 | `deliverables/reports/JarvisAI-P1-Task003B1-Security-Fix-Report.md:3,32,75,255-276,286-304,324-344`；`JarvisAI-Memory-2-Architecture-Audit.md:75-79,96-108,122-144,158-170,213-226`；`JarvisAI-USB-Full-Backup-Report.md:31-32,166-181`；`JarvisAI-P1-T1.4-SQLite-Persistence-Report.md:7,323-350` |

### 官方资料原始链接

- https://docs.expo.dev/versions/latest/sdk/sqlite/ （expo-sqlite 平台兼容表、SQLCipher / `PRAGMA key` 静默失效、enableFTS 仅 Android/iOS、Web WASM 默认无 FTS）
- https://docs.expo.dev/workflow/prebuild/ （CNG 生成平台：Android / iOS / Web）
- https://www.sqlite.org/wal.html （WAL 不支持网络文件系统、`-wal` 必须随主库复制、只读打开需 `-shm` 写权限）
- https://support.apple.com/en-us/guide/icloud-windows/icw0144825a5/icloud （<1MB 自动下载、默认路径、NTFS 位置）
- https://support.apple.com/en-us/guide/icloud-windows/-icw8531ad6b7/icloud （必须下载才能打开、pin/unpin、v7 行为差异）
- https://support.apple.com/zh-cn/guide/icloud-windows/icwddbc813bd/icloud （下载状态图标、移出即全设备删除）
- https://support.apple.com/zh-tw/103232 （iCloud for Windows 需 Windows 11+）
- 【历史报告说法，本次未复核链接】架构审计报告 §9.2 引用 https://developer.apple.com/app-store/review/guidelines/ 、https://peps.python.org/pep-0730/ 、https://pypi.org/project/qdrant-client/ 、https://onnxruntime.ai 、https://github.com/asg017/sqlite-vec

---

## 20. 最终结论

1. **Phase 0-A 只读审计已完成**，Markdown 报告已写入 `D:\JarvisAI\deliverables\reports\JarvisAI-Memory-2-Phase-0A-Engineering-Baseline-Audit.md`。业务文件修改数为零。
2. **JME v5/v6 状态已核实**：代码预期 v6，生产库实测 v5，`schema_migrations` 1–5、`system_settings.jme.schema_version='5'`，v6 全部表/列/索引缺失。版本检查只出现在 health 报告路径，**无启动阻断**；启动服务会自动执行 v6 迁移。当前服务未运行，「运行服务连接的数据库」标注为【未能验证】，最后运行日志指向 `jme/data/jme.db`。
3. **003-B1 代码修复真实落地，但生产环境零生效**；安全验收未通过（需 003-B2 独立复审）；**不适合进入 003-C / 003-D / 003-E**。
4. **Windows 完整运行能力不成立**：`expo-sqlite` 明确不支持 Windows，无 `react-native-windows`，无 Windows SQLite 适配层，App 记忆能力全依赖 HTTP JME；Python JME 在 Windows 已验证可跑。建议按「共享业务核心 / iOS 适配层 / Windows 适配层」三层切分，**不能因 TS 逻辑可共享就认为数据库适配层可共用**。
5. **iCloud 同步准备度接近零**：12 项基础能力中除单机内冲突检测与审批层幂等预留（且未落地）外全部缺失；iCloud for Windows 的文件占位符/下载/替换/锁定/冲突/并发/原子性**均未实测**，不得认定可安全承担同步协议；WAL 数据库文件不可直接同步。
6. **Memory 2.0 能力缺口系统化**：原始/结构化/长期/时间演化/反省引擎/巩固/冲突检测/联合检索/用户纠正均为「部分」，知识图谱、关系追溯、多设备协调为「未实现」或「仅雏形」；反省无调度器，v5 六表生产数据为 0。
7. **Git 工作区 191 项已逐项分类**：38 修改 / 2 暂存删除 / 151 未跟踪，HEAD `bd3361b`，仅 4 次提交；151 个成果不在基线，U 盘备份非一致性快照且不含最新报告；发现多 Agent 并发写入痕迹。
8. **推荐路线 D**，附带三项硬前置（数据模型与接口契约先冻结、Windows 适配层 PoC、安全闸门 TS 等价实现）；不推荐路线 A/B/C 及立即进入 003-C/D/E；第 13 节列出 12 项当前不应执行的操作。
9. **本报告只形成建议，不代表架构已获批准。** 等待用户与 ChatGPT 审查；**不自动进入 Phase 0-B**。

---

*报告完 · Phase 0-A · 严格只读 · 结束*
