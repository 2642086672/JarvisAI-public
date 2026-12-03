# JarvisAI Memory 2.0 · 全面架构审查、跨设备本地化与自主反省系统设计报告

- 任务编号：Memory 2.0 Architecture Audit
- 任务性质：**只读工程审计 / 技术可行性分析 / 总体架构设计 / 分阶段实施规划**
- 报告状态：**审查与设计方案已完成；业务代码修改为零；未实施任何代码、迁移、配置或 Git 写操作；推荐方案未获批准**
- 日期：2026-11-11
- 项目：`D:\JarvisAI`；JME 服务：`D:\JarvisAI\jme`
- 审查方式：5 个独立只读审查 Agent 并行盘点 + 主 Agent 交叉复核与整合，**原实施 Agent 未参与自我验收**
- 最终决策权：用户与 ChatGPT 共同治理；本报告只拥有分析与建议权
- **实际报告保存路径**：`D:\JarvisAI\deliverables\reports\JarvisAI-Memory-2-Architecture-Audit.md`

---

## 0. 事实标注体系（全报告通用）

| 标签 | 含义 |
| --- | --- |
| 【源码确认】 | 本轮实际读取源码/配置/测试文件核实，附 `文件路径:行号` |
| 【查证事实】 | 独立 Agent 联网查证官方/厂商资料，附来源名称与 URL；含【存疑/未查证】子标注 |
| 【历史报告记录】 | 引自 `deliverables/reports/` 既有报告的测试/真机结论，**本轮未复跑、未重验** |
| 【测试代码确认】 | 读取测试源码确认的用例定义与覆盖主题，不等于测试已执行 |
| 【架构推演】 | 本轮设计建议，未经实现、未经技术验证、未获批准 |
| 【待决项】 | 需用户与 ChatGPT 共同确认后才可执行的选择 |

**本轮未执行**：`npm test`、`pytest`、`tsc`、构建、生产数据库连接/迁移、服务启停、Git 写操作、任何凭证读取。所有测试数字均为【历史报告记录】。

---

## 1. 任务目标

在最大程度保留 JME-1 至 JME-6 与 003-B/003-B1 成果的前提下，评估如何升级为「本地优先、跨设备统一、能够自主反省、持续积累知识并不断优化记忆质量」的 Memory 2.0；输出完整总体架构、技术路线比较、同步协议、iCloud/Windows 可行性、自我反省与知识图谱设计、生命周期治理、分阶段路线，并明确回答 20 个最终问题、给出明确推荐方案（不视为批准）。

战略原则：本地优先（断网可用、每台设备完整运行）、统一记忆体系（统一模型/规则/协议，同步变更而非共享 DB 文件）、iCloud 优先但协议与云盘解耦、用户拥有记忆（查看/新增/修改/删除/导出/恢复/同步/暂停/设备管理/整理审批）、自我反省与知识演化。

## 2. 检查范围

- 主 App：`app/`、`src/`、`package.json`、`app.json`、`tsconfig.json`、`jest.config.js`、`scripts/`、`docs/spec/`
- JME 服务端：`jme/app/`、`jme/tests/`、`jme/requirements.txt`、`jme/README.md`
- 测试资产：`tests/`（Jest）、`jme/tests/`（pytest）
- 历史报告：`deliverables/reports/` 下 JME-1..6、003 / 003A1–A4 / 003B / 003B1、T1.4–T1.8 报告
- 平台事实：Expo / Apple / Microsoft / SQLite / Qdrant / Python 官方资料（联网查证）
- 未检查：真实凭证内容（`.jme_token`、`.env`）、生产数据库内容、真机运行环境

## 3. 实际执行内容

1. 派 5 个独立只读审查 Agent 并行工作：`audit-code`（主 App + JME 代码事实）、`audit-verify`（测试与验证状态）、`audit-env`（跨平台客观事实查证）、`design-sync`（同步架构与 iCloud/Windows 设计）、`design-core`（核心架构、反省、图谱、治理、路线、20 问）。
2. 主 Agent 亲自复核关键源码事实与子代理引用路径真实性（见 §4、§5）。
3. 交叉比对发现 1 处跨章节口径冲突，复核后确认是**术语错位而非技术冲突**：`design-core` 的「第一阶段」指 Phase 0–2 本地内核阶段（此时无同步，Windows 不依赖 iCloud 是平凡真），`design-sync` 的「第一阶段」指 Phase 7 同步集成阶段。按【待决项 D-1】并列两种措辞处理，不替用户拍板。
4. 整合为单一报告并落盘；随后只读复核 Git 状态与生产库版本。
5. 全程未修改业务代码、数据库、配置、历史记忆、Persona、Token、Provider、预算；未启停服务；未执行任何 Git 写操作。

## 4. 检查过的关键文件（本轮实读或子代理核实）

| 类别 | 文件 |
| --- | --- |
| 主 App 配置 | `package.json`、`app.json`、`tsconfig.json`、`jest.config.js` |
| App 路由/页面 | `app/(tabs)/settings.tsx`、`app/jme.tsx`、`app/(tabs)/memory.tsx`、`app/backup.tsx`、`app/recovery.tsx`、`app/_layout.tsx` |
| JME 客户端 | `src/services/jme/jmeClient.ts`、`jmeProvider.ts`、`memoryRetrievalService.ts`、`memoryContextBuilder.ts`、`memoryExtractionService.ts` |
| 聊天链路 | `src/services/ai/chatEngine.ts`、`chatEngineProvider.ts`、`contextBuilder.ts`、`personaPromptBuilder.ts`、`modelSelection.ts`；`src/stores/chatStore.ts` |
| App 存储 | `src/services/database/migrate.ts`、`migrations/v001Init.ts`…`v006Persona.ts`、`src/services/repositories/*`、`src/services/security/apiKeyStore.ts` |
| JME 服务 | `jme/app/main.py`、`config.py`、`container.py`、`api/routes/*`、`api/deps.py`、`api/errors.py`、`schemas/*` |
| JME 数据层 | `jme/app/database/{migrations,models,connection,search_index}.py` |
| JME 核心 | `jme/app/core/{dedup,sensitive,security_gate,fingerprint,search,errors,logging,security}.py` |
| JME 服务层 | `jme/app/services/{memory_service,lifecycle_service,hybrid_search_service,embedding,vector_store,migration_service,initial_import,approval_service}.py`、`services/extraction/{engine,local,prompt}.py`、`services/reflection/{engine,local,prompt}.py`、`services/llm/*` |
| JME Repository | `jme/app/repositories/{memory_repository,candidate_repository,lifecycle_repository,security_event_repository}.py` |
| 测试 | `tests/**`（64 个 `.test.*`）、`jme/tests/**`（26 个 `test_*.py` + `conftest.py`），含 `tests/integration/jmeHttp.test.js`、`jme/tests/test_security_gate.py`、`jme/tests/test_security_fix_b1.py` |
| 规格与报告 | `docs/spec/05-长期记忆引擎设计.md`、`08-安全设计.md`、`10-分阶段开发任务清单.md`、`12-技术风险与待确认事项.md`、`deliverables/reports/*.md` |

**路径真实性复核（主 Agent 实跑）**：`jme/app/services/embedding.py`、`vector_store.py` 是**文件**而非目录；`src/types/memory.ts`、`src/stores/memoryStore.ts`、`docs/spec/05/08/10/12`、`reflection/{engine,local,prompt}.py`、`hybrid_search_service.py`、`lifecycle_service.py`、`core/dedup.py`、`core/fingerprint.py`、`app/backup.tsx`、`app/recovery.tsx` 全部存在。`core/dedup.py:97` 为 `is_conflict`，`:115-117` 为判定返回，子代理引用的 `:97-117` 准确。

## 5. 当前工程实际架构（【源码确认】）

### 5.1 主 App

- `package.json:15-34`：Expo `~58.0.23`、React Native `0.88.1`、React `19.3.0`、TypeScript `~6.0.3`、`expo-router ~58.0.30`、`expo-sqlite ~58.0.15`、`expo-secure-store ~58.0.2`、`expo-crypto ~58.0.7`、`expo-file-system ~58.0.13`、`@noble/hashes 2.4.0`、`zustand 5.1.0`。**无** `react-native-windows`、无 iCloud/CloudKit SDK、无后台任务库、无图数据库、无本地向量库。
- `app.json:10-25`：仅 `ios` 配置（占位 `bundleIdentifier: com.example.jarvisai`、`usesNonExemptEncryption: false`）；plugins 只有 `expo-router` 与 `expo-sqlite`（`enableFTS: true`）；**无** Windows/macOS 配置、**无** `NSFaceIDUsageDescription`、**无** iCloud entitlements。
- App SQLite：`src/services/database/migrate.ts:31-34,124` 用 `PRAGMA user_version`，迁移 `v001Init`…`v006Persona`（当前 6）；`:73-78` 版本过新时拒绝打开。`v001Init.ts:250-291` 已建 `memories` 表（`rid INTEGER PRIMARY KEY`、`id TEXT UNIQUE`、`memory_type`、`normalized_key`、`slot_key`、`importance`、`origin`、`source_conversation_id`、`source_message_id`、`access_count`、`expires_at`、时间戳、`UNIQUE(memory_type, normalized_key)`、`ux_memories_slot`、FTS5 trigram 触发器）。**无** `deleted_at`/墓碑、`version`、`device_id`、逻辑时钟、全局来源。
- `v006Persona.ts:6-30` 建 `personas` 表。`app/backup.tsx`、`app/recovery.tsx` 为占位页（P1 不创建备份文件、不读写 SecureStore、不接入加密流程）。
- `app/(tabs)/settings.tsx:32-33` 隐私说明已如实披露「模型请求会把必要上下文发送给所选服务商」、API Key 只进 Keychain；`:92-96` 有「隐私与数据」「JME 设置」入口，但**未覆盖** JME 长期记忆存储方式、记忆自动写入条件、敏感信息审批规则、删除/导出/修改权利、Token 保护方式等 7 项（003 任务既有结论）。

### 5.2 主 App ↔ JME 耦合

- `src/services/jme/jmeClient.ts:183-478`：`health` / `searchMemories` / `extractMemories` / `listCandidates` / `reviewCandidate` / `createMemory` / `listMemories` / `archive` / `restore` / `delete` / `export` / `import` **全部**经 `globalThis.fetch`，`:478` 用 `Object.defineProperty` 注入 `X-API-Token`。这是唯一强 HTTP 耦合层。
- `jmeProvider.ts:37-54` 模块级单例 `runtime` + `generation` 代次；`:94-125` 并发只构建一次、失败可重试；`:128-136` refresh 防止旧配置覆盖；`:148-153` `getMemoryProvider()` 在 runtime 为空时返回 `null` 而**不阻断**聊天；`:166-184` 健康检查经 Promise 拿结果（JME-6 P0 修复点）。
- `memoryRetrievalService.ts:50-99`：总开关/检索开关/Token 任一缺失即返回 `null`；`:93-98` 任何异常降级 `null` 且记录脱敏错误码；短超时默认 3000ms（`:40`）。
- `memoryExtractionService.ts:32-41` 用**内存** `Set`/`Map` 做 `dedupeKey` 去重（重启丢失），`:110-114` 提取失败不影响已完成的聊天。
- `chatEngine.ts:254-269` 记忆检索是可选注入，失败降级 `null`；`:271-281` `buildPersonaSystemPrompt` + `buildChatContext`；`:286-312` 全局预算预留/结算；`:316-348` SSE 流式请求。
- `memoryContextBuilder.ts:21-26`（`BASE_POLICY` 6 条 / 2400 字符）、`:28-59` Persona 策略、`:92-95` `rankScore = score*typeBoost*(0.8+0.2*importance/10)`、`:97-160` `buildMemoryContext` —— **纯函数，无 IO，可直接移植为本地核心**。

### 5.3 JME 服务端

- `jme/requirements.txt`：仅 8 个依赖 `fastapi>=0.115` / `uvicorn[standard]>=0.30` / `pydantic>=2.9` / `SQLAlchemy>=2.0` / `pytest>=8.0` / `httpx>=0.27` / `qdrant-client>=1.20` / `fastembed>=0.9.0`。
- `jme/app/config.py:69-70` 默认 `host=127.0.0.1`、`port=8777`；`:108-123` `database_path`/`token_path`/`qdrant_path`/`models` 均为本地路径；`:133-145` `_load_token`（缺失即生成并写入 `.jme_token`）；`:156-198` LAN 模式仅 `JME_LAN_TEST` 显式开启。**现状是单机回环、无云**。
- `jme/app/main.py:41` 启动即 `initialize_database(manager)`（自动执行迁移）、`:50` `rebuild_search_index()`；`:89-139` 所有业务路由挂 `Depends(token_dependency)`，前缀 `/api/v1/memories` 等；`:76-84` CORS 默认关闭。
- `jme/app/database/connection.py:19-27` 每连接 `PRAGMA foreign_keys=ON` / `journal_mode=WAL` / `busy_timeout=5000`；`:51-58` `session()` 成功 commit、异常 rollback。
- `jme/app/database/migrations.py`：`v1` 基础表 + `memory_records_fts` 触发器；`v2` `search_text` + 中文 FTS5 虚表；`v3` `memory_candidates`；`v4` `vector_status` + `vector_index_meta`；`v5` 生命周期 6 张表（summaries / corrections / merges / archive_records / lifecycle_reviews + memory_records 列）；`v6` 003-B1 安全改造（`source_candidate_id` + 部分唯一索引、候选安全状态列、block_events / extraction_events / approval_events / grants / device_registry / pairing_codes / memory_rejections / secret_key_versions）。**生产库仍 v5**（【历史报告记录】003-B1 报告:75、:286）。
- `jme/app/database/models.py:37-66` `MemoryRecord`、`:77-110` `MemoryCandidate`；003-B1 起注册 ORM `before_insert` / `before_update` 写入闸门（UPDATE 只扫变更列）。
- **四层彼此语义无关的版本号**（【源码确认】，`audit-code` / `audit-verify` 交叉核实）：

| 层 | 载体 | 值 | 位置 |
| --- | --- | --- | --- |
| ① App 本地 SQLite | `PRAGMA user_version` | `CURRENT_SCHEMA_VERSION = 6` | `src/services/database/migrate.ts:9,31-34,124`；`v001Init.ts`…`v006Persona.ts` |
| ② JME 服务端 DB（**代码态**） | `schema_migrations` 表 + `system_settings.jme.schema_version` | `MIGRATIONS` 元组最大 **v6** | `jme/app/database/migrations.py:44-487,590-596` |
| ③ JME 服务端 DB（**生产实际**） | 同上 | **仍 v5** | 【历史报告记录】003-B 报告:136-138、003-B1 报告:75 |
| ④ 导出/导入文档格式 | JSON `format` + `schema_version` | 固定 **5** | `migration_service.py:43-44,183-184` |

【源码确认】`migration_service.py:232-252` 的 `_validate()` 只校验 `memories` 是 list、`schema_version` 正整数（`:240-242`）、以及每条 `id`/`memory_type`/`content`/`status`；**不比对 `SUPPORTED_SCHEMA_VERSION`（:44 只在导出侧引用，实为导出标签）、不设上界、不校验 `format`**。② 与 ③ 分叉导致现状 fail-closed；② 与 ④ 注定分叉（生产库即便升到 v6，导出文档仍固定写 5，v6 安全事件表与字段无处表达）。
【架构推演】同步载荷必须自带**独立于以上四层**的 `sync_protocol_version` 与 `min_compatible_app` 门槛，导入侧做显式版本白名单与格式硬校验；单机单用户也至少要在导入处加版本协商。

### 5.4 既有 V1 设计立场（Memory 2.0 必须显式翻转的三条）

| 既有立场 | 证据 | Memory 2.0 需要的变更 |
| --- | --- | --- |
| 「不使用 iCloud 同步」 | `docs/spec/08-安全设计.md:39` | 引入同步，必须用户确认 |
| 「设备标识：低，不采集」 | `docs/spec/08-安全设计.md:78` | 引入 `device_id`，隐私说明须披露 |
| 「删除记忆＝二次确认后硬删除」 | `docs/spec/05-长期记忆引擎设计.md:335` | 改为删除墓碑，否则「删除后复活」无解 |

另：`08-安全设计.md:37` Keychain `WHEN_UNLOCKED_THIS_DEVICE_ONLY`（不随备份迁移）→ 新设备必须另有恢复路径；`:284` 出口合规申报待 P7 验证，启用自有 AEAD 后须重评。

## 6. JME-1 至 JME-6 盘点

| 阶段 | 实际实现（【源码确认】/【测试代码确认】） | 真实测试 | 真机验证 | 依赖 Python | 结论 |
| --- | --- | --- | --- | --- | --- |
| JME-1 基础存储管理 | `memory_service.py` CRUD、`memories` 路由、`memory_records` 表 | `jme/tests/test_memories_crud.py`(15)、`test_memories_query.py`(7)、`test_sources.py`(11)、`test_audit_logs.py`(7)【测试代码确认】 | 无 | 是 | **KEEP**（数据模型与状态机作规格，算法可译 TS） |
| JME-2 搜索/审计/归档/恢复/导入导出/备份 | `core/search.py` FTS5、`search_index.py`、`migration_service.py` 导入导出、`backup_restore` | `test_search.py`(13)、`test_export.py`(5)、`test_backup_restore.py`(8)、`test_migration.py`(7)、`test_archive.py`(7) | 无 | 是 | **KEEP + REFACTOR**（导入导出作全量恢复底座，但不是增量同步协议） |
| JME-3 自动提取/候选审批/敏感过滤/重复冲突 | `extraction/{engine,local,prompt}.py`、`core/sensitive.py`、`core/dedup.py`（阈值 `:18-20`，`is_conflict :97`）、`prompt.py` 的 LLM 分支 | `test_extraction.py`(31)、`test_extraction_api.py`(15)、`test_security_gate.py`(30) | 无 | 是（LLM 分支） | **KEEP**（纯算法可移植；审批语义需按本地单用户简化） |
| JME-4 Embedding/Qdrant/混合检索 | `services/embedding.py`、`vector_store.py`、`hybrid_search_service.py`（RRF）、`config.py` 的 `qdrant_path`/`models` | `test_vector_store.py`(5)、`test_embedding.py`(6)、`test_hybrid_search.py`(6)、`test_hybrid_api.py`(7)、`test_index_lifecycle.py`(6) | 无 | 是 | **SIMPLIFY**（降级为桌面/服务端可选加速，本地以 FTS5 为权威） |
| JME-5 总结/纠错/合并/有效期/归档/遗忘 | `services/reflection/{engine,local,prompt}.py`、`lifecycle_service.py`、v5 六张表 | `test_lifecycle.py`(27)、`test_initial_import.py`(7) | 无 | 是 | **KEEP + 扩展**（是反省/巩固的现成规格骨架，不是完整自我反省） |
| JME-6 主 App 接入与运行时 | `jmeClient.ts`、`jmeProvider.ts`、`memoryRetrievalService.ts`、`memoryExtractionService.ts`、`memoryContextBuilder.ts`、`jmeStore.ts`、`jmeManagementStore.ts`、`app/jme.tsx`、P0/P1 修复 | `tests/unit/jme*.test.*`（8 文件）、`jmeRuntime.test.ts`、`jmeScreen.test.tsx`、`jmeFlow.test.ts`；主 App Jest 418 passed/4 skipped【历史报告记录】 | **未执行**【历史报告记录】 | 是（HTTP） | **REFACTOR**（`ChatMemoryProvider` 接口保留，实现换成 Local Memory Core） |

**真实测试 / 只有单测 / 真实服务验证的边界**（【历史报告记录，本轮未复跑】）：
- 真实第三方模型 API 调用 **0 次**（T1.5:8、T1.6:8、T1.8-B:5、JME-6 安全整改:538）。
- 真实 HTTP 集成仅对隔离服务副本 `127.0.0.1:8778` 4/4 PASS（JME-6 集成报告:167-174）；`tests/integration/jmeHttp.test.js:61` 依赖 `JME_TEST_TOKEN`，未设置时 4 个用例 `it.skip`。
- 唯一真机通过：T1.4，iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.5，16/16（T1.4 报告:321-346）。JME-6、T1.5–T1.8 真机验收全部未执行；LAN 本机实测 PASS，但真实 Windows 防火墙验收与 iPhone 真机联调未执行。
- Jest 全量 418 passed / 4 skipped；JME pytest 305 passed / 0 failed / 0 skipped（003-B1 报告:259-268）。**这些是历史记录，本轮未复跑；且测试通过≠安全验收通过**。

## 7. 003-B 与 003-B1 盘点

### 7.1 实际落地（【源码确认】）

- 003-B：取消高置信度自动 APPROVED；`/extract` 只产候选；`ApprovalService` 单事务原子审批；`uq_memory_records_candidate` 部分唯一索引；`block_events` / `extraction_events` / `approval_events`；`OutcomeCounts` 统计；v6 迁移。
- 003-B1：`core/security_gate.py` 递归 metadata 扫描（深度 8 / 节点 1000 / 未知类型 fail-closed）、精确实时密钥匹配、`core/fingerprint.py` HMAC-SHA256 内容指纹、`models.py` ORM 写入闸门、`approval_service.py` 事务内重读+重算指纹+G3 重扫+条件 UPDATE 绑定 fingerprint、授权审计 `NOT_VERIFIED` 且硬禁止写 `PASSED`、逐单元统计互斥公式、v6 部分 DDL 残留自动收敛、`migration_service.py` 导入整行扫描、`POST /approval/recover` 显式鉴权。
- 测试：`jme/tests/test_security_gate.py`（30 个 `def test_`，1 个 7 组 parametrize → 36 用例）、`jme/tests/test_security_fix_b1.py`（30 个 `def test_`，3 个 parametrize 共 12 组 → 39 用例）【测试代码确认】；三处夹具改写未删除、未跳过、未放宽断言。
- 003-B1 报告结论【历史报告记录】：**安全验收未通过（需独立复审）**；生产库仍 v5、v6 迁移未执行、003-C/003-D/003-E 未实现、真机未验证。

### 7.2 本地优先架构下的去留（【架构推演】）

| 仍必要（与多用户无关） | 服务端多用户授权产物，可简化 | 转移到本地 App | 必须保留（不可删） |
| --- | --- | --- | --- |
| 凭证永久 BLOCK + 递归 metadata 扫描 + 结构化 fail-closed；日志/错误/事件不落凭证原文；导入整行扫描；统计互斥口径；迁移失败可回滚重试且不动历史行；幂等/唯一索引 | `AUTH_NOT_VERIFIED` / 硬禁止 `PASSED` / `client_actor_claim` vs `SERVER_IDENTITY_LABEL` / `authentication_level=API_TOKEN_SHARED` / `device_id`·`interaction_id` 预留列；`grants`/`device_registry`/`pairing_codes`/`secret_key_versions` 授权表；PII 双授权 `USER_APPROVAL+SENSITIVE_PII`；共享 `X-API-Token` 鉴权；`/approval/recover` Token 401 | 「人点击批准」动作与审批 UI、PII 二次确认、AUTO_SAVE 开关、导入/导出用户确认；HMAC 密钥托管改由 iOS Secure Enclave/Keychain 或 Windows DPAPI 本地持有，而非从 `api_token` 派生；`recover_unknown()` 改由 App 启动本地执行；`message_id`/`turn_id` 本地生成并本地校验 | 凭证 BLOCK 前置扫描 + 落库前服务/ORM 双闸门；不持久化原文/摘要/普通 SHA256 的最小 block_events；正式记忆与候选分离、取消自动 APPROVED、用户审批才落库；事务原子化 + UNKNOWN 崩溃恢复；SQLite 唯一约束防重复；内容指纹防 TOCTOU；metadata 递扫 fail-closed |

**关键约束**：单机单用户下不存在「服务端向第二方证明真人授权」的信任边界，故 `NOT_VERIFIED→PASSED` 证明链是共享 Token 多客户端模型的补偿产物，可简化；但「不把 API Key 写进长期记忆」（会随上下文发给第三方模型）与「崩溃/断电后本地数据一致」与部署形态无关，必须保留。Windows 若改纯 TS/Node，003-B1 的 ORM 闸门须有 TS 等价实现，否则同步 op 落库会绕过安全边界；`fingerprint.py` 的密钥从 `Settings.api_token` 派生，Windows 侧无该 token，审批完整性机制需另行定义（留给 003-C 密钥生命周期决策）。

### 7.3 独立审查补充发现（【源码确认】/【架构推演】）

**A. 备份/恢复是「从零接线」**【源码确认】：`jmeClient.ts` 的 `createMemory` / `exportMemories` / `importMemories` 在 App 源码**无任何调用点（死代码）**；`app/backup.tsx:8-22`、`app/recovery.tsx:9-25` 为纯占位页。JME 服务端 `jme/app/database/backup.py:72-106,128-175` 已有 SQLite 在线备份/恢复（恢复时显式删除 `-wal`/`-shm`，直接佐证「WAL 活库不能直接复制」）。App 侧须新建调用链。

**B. JSON 导出 ≠ 全量备份，不可作新设备恢复底座**【源码确认】：`memory_service.py:401-453` 的 `export_memories()` 只返回 `memories`/`sources`，每条写死 12 字段；`migration_service.py:104-229` 的 `export_document()` 顶层仅 7 类（`memories / sources / summaries / corrections / merges / archive_records / lifecycle_reviews`），**不含 `memory_candidates`，不含 `block_events` / `extraction_events` / `approval_events`**；导入侧对称遍历同一 7 类，新建 `MemoryRecord` 不设 `source_candidate_id`（固定 NULL）、`vector_status` 固定 `PENDING`。【架构推演】用它作全量恢复会丢失候选队列与 003-B1 安全状态（`scan_status` / `content_fingerprint` / `decision_version` / `ruleset_version` / `required_grants_json`），BLOCK 审计与 UNKNOWN 审批账本消失（`ApprovalService.recover_unknown()` 无从收敛），正式记忆与审批链断链。**全量恢复必须走同步协议自带的 snapshot（`memories[] + tombstones[] + devices[] + applied_watermark`）+ op 重放，并对 003-B1 字段做完整性校验**；若复用 JME 导出文档，须补齐候选/授权链导出、新增显式版本协商与 `format` 校验、拒绝不兼容文档。公平说明：`migration_service.py:80` 的 `scan_import_row()` 对导入行做**整行**递归凭证扫描、命中跳过并计入 `skipped_credentials`，导入路径**并非绕过 003-B1 敏感闸门**；问题只在导出范围与版本门禁。【源码确认·定稿表述】`migrations.py:330-486` 的 v6 共新建 **8 张表**（安全事件 3 张：`block_events:359` / `extraction_events:375` / `approval_events:395`；003-C 预留 5 张：`grants:426` / `device_registry:452` / `pairing_codes:465` / `memory_rejections:472` / `secret_key_versions:478`），**导出通道一张都不覆盖**，连 `memory_records.source_candidate_id`（`:337`）也不导出 —— 即「JME JSON 导出停留在 v5 业务表视图」。当前唯一的全量保护是 `backup.py:81,165` 的 SQLite 在线整库备份；跨设备同步须另设计 snapshot + op 重放，不能复用该导出文档。

**C. 同名表结构冲突，不能合并单库**【源码确认】：App `memory_candidates`（`v001Init.ts:296-313`，小写枚举 / pending / conflict）与 JME `memory_candidates`（`migrations.py:178-199`，大写枚举 / `scan_status` / `decision_version` / `metadata_json`）**完全不同**；App `memories` 与 JME `memory_records` 亦不同。若合并单库必须显式命名空间隔离，不能靠 `user_version` 对齐。

**D. 向量/FTS 索引可重建已由推断升级为源码确认**【源码确认】：`main.py:50` 启动即 `rebuild_search_index()`（FTS5）；`hybrid_search_service.py:247-311` `rebuild_index` 可从 SQLite 全量重建 Qdrant 向量索引。→ 索引一律不同步，各端重放 snapshot + op 后本地重建。另注【源码确认】两路 FTS5 分词不同：App `expo-sqlite` 用 trigram（`v001Init.ts:276-290`），JME 用 unicode61 + 应用层 `search_text` 分词（`migrations.py:138-165`），**不能混用同一索引定义**。

**E. 审查对象是工作区现状，不是已提交基线**【源码确认，git 只读】：分支 `main`，全仓库仅 4 条提交，HEAD `bd3361b feat(JME-5)`；审查当时工作区 ` M 38` / `?? 150` / `D  2`（本报告落盘后 `?? 151`）。主 App 侧全部 JME 接线（`src/services/jme/*`、`jmeStore` / `jmeManagementStore` / `chatStore`、`app/jme.tsx`、`JmeSettingsSection.tsx`）、Persona/Provider 模块、`migrations/v003~v006`、`apiKeyStore.ts`，以及 003-B1 的四个新模块（`core/fingerprint.py`、`core/security_gate.py`、`repositories/security_event_repository.py`、`services/approval_service.py`）**均为未提交/未跟踪状态，git 基线里不存在**。【架构推演】做架构决策前须先固化 git 基线，否则「保留现有成果」没有可追溯起点。

**F. 「003-C 未实现」的精确口径**【源码确认】：v6 迁移（`migrations.py:415-473`）**已预埋** `grants` / `device_registry` / `pairing_codes` / `memory_rejections` / `secret_key_versions` 五张设备/密钥表，以及 `approval_events` 的 `client_actor_claim` / `authentication_level` / `device_id` / `interaction_id` 列；`grants` 已有 `nonce TEXT NOT NULL UNIQUE`、`signature`、`status`、`consumed_at`、`revoked_at`、`policy_id` 等字段。因此准确说法是「**表结构与字段已预留，但签发、验签、nonce 消费、设备配对、撤销逻辑全部未实现**」，不能笼统写成「003-C 未实现」。本轮不触发该实现。

**G. R-S1 Phase 0 最小同步数据契约**【源码确认 + 架构推演】：V1 删除为「二次确认后硬删除、无墓碑」（`05 spec:335`）；`memories`（`v001Init.ts:250-291`）无 `version` / `device_id` / 逻辑时钟 / 全局来源。**Phase 0 本地 schema 即须预留** `deleted_at`（tombstone，删除不物理删）、`mem_version`、`origin_device_id`、本地 outbox 变更日志表。若等 Phase 7 才补，Phase 0..6 的历史变更**无法回溯补录**（已删记录无从得知、无版本链可重建），须做数据迁移且不可逆。与「完整协议字段可推迟到 Phase 7 定稿」不矛盾：预留的是 4 个最小列/表，不是 `op_id`/HLC 完整字段集。配套：墓碑必须进 snapshot 的 `tombstones[]` 与 `applied_watermark`；`RESTORE` 必须生成显式新 op（新 `mem_version`/`hlc`），不得复制旧行。

**H. R-S2 Windows 纯 TS/Node 时 003-B1 安全边界的等价实现**【源码确认 + 架构推演】：写入闸门现实现于 Python ORM 事件（`models.py` `_register_write_gate()` → `before_insert`/`before_update` → `assert_writable()` 递归敏感扫描）。若 Windows 改纯 TS/Node：① 同步 op 落地本地 DB **必须有 TS 侧重新实现的等价写入闸门**（递归敏感扫描 + 永久 BLOCK），不是调用 Python ORM 事件，否则「来自同步」成为绕过 003-B1 的旁路；② Windows 侧无 `Settings.api_token`（`fingerprint.py` 的 HMAC 密钥由此派生），故 **Windows 同步集成阶段不处理候选审批、只消费已确认的正式记忆**，审批完整性所需独立密钥生命周期列为 003-C 之后能力；③ **TS 与 Python 两侧规则集须一致**（凭证永久 BLOCK、递归 metadata 扫描语义、`ruleset_version`），否则同一条记忆一端被 BLOCK、另一端被放行；④ 同步/设备密钥必须与 `api_token` 解耦，`fingerprint.py` 的 HMAC 是审批完整性指纹，**不是**设备签名或同步认证机制。

## 8. KEEP / SIMPLIFY / REFACTOR / RETIRE 分类

| 模块 | 相关文件 | 依赖 | 分类 | 判断依据 | 改造成本 | 风险 | 建议阶段 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 统一记忆数据模型 / MemoryType / 状态机 | `jme/app/schemas/memory.py`、`src/types/jme.ts`、`v001Init.ts` | 纯类型 | **KEEP** | 6 期成果的公共语言，跨端统一前提 | 低 | 低 | Phase 1 |
| 检索排序与上下文预算 | `memoryContextBuilder.ts`、`hybrid_search_service.py`(RRF) | 纯算法 | **KEEP** | 纯函数、无 IO、可直译 TS；预算策略已验证 | 低 | 低 | Phase 3 |
| 去重/冲突/归一化 | `core/dedup.py`、`core/search.py`、`extraction/local.py` | 纯算法 | **KEEP** | 阈值可解释、已有测试；`is_conflict` 已支持「未来计划 vs 当前状态」 | 低 | 低 | Phase 2 |
| 凭证规则与扫描 | `core/sensitive.py`、`core/security_gate.py` | 纯算法 | **KEEP** | D3 永久 BLOCK，离线也必须拦截 | 中（TS 移植） | 高（漏报） | Phase 2 |
| 生命周期状态机/合并/归档/遗忘 | `lifecycle_service.py`、v5 表 | SQLite | **KEEP + 扩展** | 已是巩固与治理骨架 | 中 | 中 | Phase 5–6 |
| 反省草稿 | `reflection/{engine,local,prompt}.py` | 纯算法 + 可选 LLM | **REFACTOR** | 现有是「总结/纠错草稿」，不是持续自我反省；需触发/状态机/幂等/多设备协调 | 高 | 中 | Phase 4 |
| 候选审批与授权链 | `approval_service.py`、`security_event_repository.py`、v6 授权表 | SQLite + Token | **SIMPLIFY** | 单用户本地场景去掉多租户证明链，保留原子性与审计 | 中 | 中 | Phase 6 |
| JME HTTP 层 | `jme/app/api/*`、`main.py`、`jmeClient.ts` | FastAPI / fetch | **REFACTOR** | 保留 `ChatMemoryProvider` 接口，实现换 Local Core；HTTP 降级为桌面/服务端可选适配器 | 中 | 中 | Phase 1–3 |
| Qdrant Local + FastEmbed | `embedding.py`、`vector_store.py`、`qdrant-client`、`fastembed` | Python 包 / ONNX | **SIMPLIFY** | iOS 进程内不现实；降级桌面/服务端可选加速，本地以 FTS5 为权威 | 中 | 中 | Phase 3 |
| 向量/图索引文件 | `data/qdrant`、`data/models`、`search_text`、`vector_status` | 本地缓存 | **RETIRE（不同步）** | 派生可重建，同步浪费且模型版本易错配 | 低 | 低 | Phase 3 |
| 共享 Token / LAN 服务 | `api/deps.py`、`config.py` LAN 分支、`jme/scripts/start_lan_test.ps1` | HTTP | **RETIRE（未来）** | 本地优先后不再是记忆正常运行必要条件 | 低 | 低 | Phase 7 后 |
| App 本地 `memories` 表 | `v001Init.ts` | SQLite | **REFACTOR** | 已是本地记忆表，但缺墓碑/版本/设备/逻辑时钟，须 v7 平滑升级 | 中 | 高（数据迁移） | Phase 0–2 |
| 备份/恢复占位页 | `app/backup.tsx`、`app/recovery.tsx` | UI | **REFACTOR** | 占位，需接同一加密快照与重放管线 | 中 | 中 | Phase 7 |
| 隐私说明 | `settings.tsx:32-33` | UI 文案 | **REFACTOR** | 需补 JME 长期记忆、自动写入条件、审批规则、删除/导出/修改权、Token 保护、同步与设备标识披露 | 低 | 低 | Phase 1 |

## 9. 本地记忆引擎设计（【架构推演】）

**目标**：每台设备独立运行完整 JarvisAI；Windows 关闭、iPhone 离线、iCloud 不可用、其它设备不在线时，本地记忆仍能读/写/检索/整理。

### 9.1 模块划分

| 模块 | 职责 | 关键接口 | 依赖 | 可复用现有文件 |
| --- | --- | --- | --- | --- |
| Memory Core | 统一门面、事务编排、全局 ID/版本、状态机入口 | `ingest / recall / reflect / consolidate / govern` | 其余模块 | `schemas/memory.py` 类型与状态枚举 |
| Memory Storage | 权威持久化、迁移、墓碑、审计、FTS5；维护 outbox / `op_seq` / 水位 / `snapshot.tombstones[]` | `put / get / tombstone / migrate / ftsRebuild` | Platform Adapter | `v001..v006`、`models.py`、`migrations.py` |
| Memory Retrieval | 关键词/语义/图谱/时间混合检索与 RRF | `search(q, policy) -> ranked[]` | Storage / Embedding(可选) | `hybrid_search_service.py`、`memoryContextBuilder.ts` |
| Memory Extraction | 规则/模型提取候选、归一化、去重/冲突 | `extract(raw) -> candidates` | dedup / Security | `extraction/*`、`core/dedup.py`、`memoryExtractionService.ts` |
| Memory Reflection | 触发、7 类工作、草稿、状态机、幂等 | `run(scopeHash) -> ReflectionRecord` | LLM(可选) / Lifecycle | `reflection/{engine,local,prompt}.py` |
| Knowledge Graph | 实体/关系/时间/来源、治理、图扩展检索 | `upsertEntity / link / queryGraph / rebuild` | Storage | 新建关系表（v7+） |
| Memory Consolidation | 已批准整理落地、5 层分层、质量评分 | `consolidate(approvedDrafts)` | Lifecycle / Storage | `lifecycle_service.py` 合并/归档/摘要 |
| Memory Lifecycle | 候选→正式→更新/归档/删除、三级权限 | `approve / correct / archive / forget` | Security / Storage | `lifecycle_service.py`、`approval_service.py` |
| Sync Engine | 变更日志、冲突分类、墓碑传播、幂等合并 | `push / pull / merge(ChangeLog)` | Platform / Device / 加密 | 见 §11 |
| Platform Adapter | SQLite/文件/后台/钥匙串平台差异 | `openDb / schedule / fs / secureStore` | OS | `app/backup.tsx`、`app/recovery.tsx`；新增 Windows/iOS 实现 |
| Security Boundary | 凭证 BLOCK、PII、脱敏、出站最小化、指纹 | `scan / redact / fingerprint / authorize` | 横切全部 | `core/{security_gate,sensitive,fingerprint}.py`、`src/utils/redact.ts` |

**权威数据源**：SQLite（App 侧 `expo-sqlite`、Windows 侧通用 SQLite 适配）。FTS5 做关键词、关系表做图谱、向量/图/FTS 索引均为**可重建派生索引**；`lifecycle_service.py` 已确立 SQLite 权威、Qdrant 可重建索引的语义。

### 9.2 技术可行性（【查证事实】+【架构推演】）

1. **Python JME 能否直接在 iOS 正式 App 运行**：技术上存在路径但工程风险极高。App Review 2.5.2 禁止下载/安装/执行改变功能的代码；PEP 730/738（Python 3.13）把 iOS/Android 列为 Tier 3，但明确「无多进程、无 subprocess、动态库必须 Framework 化、无静态 libpython.a、无 pip 体验、仅 embedded mode」；iOS W^X 禁 JIT；BeeWare/Pythonista 有在架实例但审核边界存在解释空间，无 Apple 明文保证。→ **不适合作为 iOS 端核心**；适合桌面/服务端高级引擎与算法规格参照。【查证事实：developer.apple.com/app-store/review/guidelines/、peps.python.org/pep-0730/】
2. **Expo Go vs 独立 iOS Build**：Expo Go 是固定二进制，自定义原生模块 / config plugin / entitlements / 自定义 bundle ID 不生效；Development Build 才能用。CNG `expo prebuild` 只支持 Android/iOS/Web，**不包含 Windows/macOS 原生**。【查证事实：docs.expo.dev/workflow/overview/、docs.expo.dev/workflow/prebuild/】
3. **FastAPI 是否保留**：不作为移动端核心；可保留为桌面/服务端可选适配器（`ChatMemoryProvider` 接口不变）。
4. **SQLite 统一基础存储**：是。FTS5 自 SQLite 3.9.0 并入 amalgamation，需 `SQLITE_ENABLE_FTS5` 宏，`expo-sqlite` 的 `enableFTS` 默认 true。**trigram 双路方案已关闭、统一采用 `tokenize='trigram'`**【查证事实·证据链闭合】：① Expo `expo-sqlite` CHANGELOG 58.0.0（2026-09-10）「Updated SQLite to 3.53.3 … on all platforms」，有版本记录起全部 ≥3.45.3；② **SQLite 官方 3.34.0（2020-12-01）发布日志第 7 条逐字**：「**Enhanced FTS5 to support trigram indexes.**」（`sqlite.org/releaselog/3_34_0.html`，链接至 `fts5.html#trigramidx`）—— 注意此前转述的「Add the FTS5 trigram tokenizer」**不是官方逐字**，引注以本句为准；③ SQLite 官方 FTS5 文档确认 trigram 为内置 tokenizer、仅需 `SQLITE_ENABLE_FTS5`、无专属编译开关，且 trigram 表支持 indexed LIKE/GLOB。⇒ 远超 3.34 门槛，统一单路 `tokenize='trigram'`⇒ 中文应用层分词（jieba TS 移植）降为**可选优化、非必须**。【查证事实·勘误】trigram 表**原生支持 indexed LIKE/GLOB**，`docs/spec/05`「少于 3 字符改用 LIKE」的回退写准为「用 `LIKE '%xx%'` 兜底且索引仍可用、非全表扫描」；仅模式完全没有 ≥3 连续非通配符字符时才线性扫描。CHANGELOG 未逐字出现 trigram，故 Phase 3 须加运行时断言。【查证事实：sqlite.org/fts5.html、docs.expo.dev/versions/latest/sdk/sqlite、github.com/expo/expo/.../expo-sqlite/CHANGELOG.md】
5. **Qdrant Local / FastEmbed**：qdrant-client local mode 官方定位 development/prototyping/testing/CI；FastEmbed 是 Python 包基于 ONNX Runtime，模型 33–137MB，未查到其官方支持 iOS 进程内的证据。→ iOS 侧现实替代是 ONNX Runtime Mobile 原生 SDK 生成 embedding + `sqlite-vec` / `USearch` 检索，或桌面生成向量后随同步下发。【查证事实：pypi.org/project/qdrant-client/、onnxruntime.ai、github.com/asg017/sqlite-vec】
6. **是否拆分核心逻辑与平台适配层**：是。`core/dedup.py`、`core/sensitive.py`、`core/search.py`、`extraction/local.py`、`prompt.py`、RRF 计算、`memoryContextBuilder.ts` 均为纯算法；`main.py`/`api/*`/`database/*`/`vector_store.py`/`embedding.py` 强依赖 FastAPI/SQLAlchemy/Qdrant/文件系统。
7. **TypeScript 共享核心**：适合。纯 TS 算法层 + 平台无关 SQLite 接口，差异只在 Platform Adapter；主 App 已是 TS，复用率最高。

【查证事实 + 架构推演】**补充技术事实（影响 Phase 2/3 选型）**：
- `expo-sqlite` config plugin 提供编译期选项 `useSQLCipher`（默认 false，支持 Android/iOS/macOS、需自定义构建、**Expo Go 不可用**）、`withSQLiteVecExtension`（默认 false）、`enableFTS`（默认 true）；`docs/spec/12-技术风险与待确认事项.md` Q7 把 SQLCipher 留到 V2 再评估。→ 本地静态加密与向量扩展都需独立 Build，不能假设 Expo Go 可验证。
- **静默安全风险（本轮最关键安全补强）**【查证事实：Expo 官方 expo-sqlite 文档】：二进制未含 SQLCipher 时 `PRAGMA key` **静默失效、不抛错、数据库以明文保存**；官方建议 `PRAGMA cipher_version` 检查。→ 必须加**启动时 `PRAGMA cipher_version` 断言 + fail-closed**，否则「以为加密了其实没有」是静默最坏情况；另「启用 SQLCipher 不加密已有明文库、需显式迁移」仍成立。
- **平台边界（对 Windows 影响大）**【查证事实：docs.expo.dev/versions/latest/sdk/sqlite、`withSQLite.ts` config plugin 源码】：expo-sqlite 官方平台 = **Android / iOS / macOS / tvOS / Web，不含 Windows / react-native-windows**；`withSQLiteVecExtension` config plugin 仅 Android/iOS 两分支，web 不支持 `loadExtensionAsync()`，且 **expo-sqlite WASM 构建默认无 FTS**（需自定义 WASM）。⇒ Windows 走 react-native-windows 时 plugin 不运行；走 Electron/Tauri + WASM 时 FTS5/trigram 与 sqlite-vec 扩展**默认都不可用**，必须改用**原生 SQLite + `vec0.dll` / USearch Windows 绑定**，而非 expo-sqlite。
- 轻量向量替代：`sqlite-vec`（MIT，纯 C 无依赖，预编译适配 Linux/macOS/Windows/浏览器 WASM）、`USearch`（多语言绑定含 JS）；`sqlite-vss` 已停维护不选。Qdrant Edge（Beta）生产就绪度未查证。
- 中文 FTS5 两路不可混用：App `expo-sqlite` 已用 trigram（`v001Init.ts:276-290`），JME 用 unicode61 + 应用层 `search_text` 分词（`migrations.py:138-165`）；**trigram 可用性已查证**（SDK 58 = SQLite 3.53.3），但两路索引定义仍须隔离。实现约束：`case_sensitive` / `remove_diacritics` / `detail` / 32768 bytes token 截断。
- 两端硬件密钥库不互通（iOS Keychain/Secure Enclave vs Windows DPAPI/CNG），跨设备 E2EE 必须由用户持有的恢复密钥经 envelope 加密在应用层统一封装；Windows 阶段必须显式写明这一点。
- **iOS 后台三类数值必须分列，勿并列**【查证事实 / 社区来源 / 架构推演】：
  - **A 调度间隔与触发时机**【查证事实·Expo 官方】：`expo-background-task` 在 iOS 用 `BGTaskScheduler`；`minimumInterval` 默认 12 小时、最小 15 分钟，系统按电量/网络/使用习惯机会性决定、短间隔常被忽略（多在夜间窗口），强杀 App 即停直到重启、模拟器不可用、单 worker、需原生构建写 Info.plist、web 返回 Restricted。回答「**多久有机会跑一次**」。**平台约束清单只写 A**。
  - **B 单次执行时长预算**【社区来源，待核】：`BGAppRefreshTask` 约 30 秒墙钟、`BGProcessingTask` 可数分钟（需充电+网络），系统可随时中断（Expo 官方 `addExpirationListener` 亦有「tasks can run for minutes, but the system can interrupt the process at any time」）。回答「**每次能跑多久**」，与 A 不同维度；若保留须单独标注，不并入 A。
  - **C metadata 通知节流 ~30s**【架构推演·第三方设计参考】：Sane Notes ADR 的 `NSMetadataQuery` 数值，非 Apple 官方、非 Expo 后台任务，只出现在设计参考段落，不进平台约束清单。
  - 【架构推演·基于官方事实的推断】BackgroundTask 是**周期/机会性任务，不是文件变更事件触发器**；iOS 侧 iCloud 文件发现的官方机制是 `NSMetadataQuery`（App 生命周期内），未见「目录变化唤醒后台任务」的机制。→ 同步靠前台/手动「立即同步」+ 周期机会性扫描；反省与同步按「可延迟、幂等、可冲突合并、离线优先」设计，不能假设准实时。

### 9.3 至少三种技术路线比较（【架构推演】）

| 维度 | A 保留 Python JME + 平台适配层 | B 核心迁 TypeScript 共享 iOS/Windows | C 跨平台核心 + 平台原生适配 | **D 混合渐进（推荐）** |
| --- | --- | --- | --- | --- |
| 跨平台能力 | 差（Python 难进 iOS） | 优 | 优 | 优（核心纯 TS） |
| 开发成本 | 低（初期） | 高（算法移植） | 最高（核心+双原生） | 中（分阶段摊销） |
| 现有代码复用率 | 高（服务端直留） | 中（TS 主 App 复用、Python 重写、规格全复用） | 中 | 高（规格 + 主 App TS + 保留 Python 引擎） |
| 性能 | 中 | 良 | 优 | 良 |
| SQLite 兼容性 | 优 | 优 | 优 | 优 |
| 向量检索 | 优（现成） | 中（JS 生态弱） | 良 | 良（FTS5 权威 + 向量可重建/可选；**Windows 侧依赖原生 SQLite + `vec0.dll`，不依赖 expo-sqlite config plugin**） |
| 维护难度 | 中（双栈） | 良（单语言） | 差（三套） | 良（渐进可回退） |
| 后期扩展能力 | 中 | 优 | 优 | 优 |
| iOS 正式发布难度 | 差 | 优 | 良 | 优 |
| Windows 独立运行 | 良（Python 可跑） | 优 | 优 | 优（Node + **原生 SQLite**；expo-sqlite 不适用于 Windows） |
| 迁移风险 | 低 | 中 | 高 | **低（每阶段独立验收）** |

**推荐 D（混合渐进）**：以 TS「本地 Memory Core」为唯一核心（数据在 SQLite、算法纯 TS、I/O 走 Platform Adapter）；Python JME 降级为桌面/服务端可选高级引擎与算法规格参照；平台差异只在适配层；分阶段把 JME-1..6 能力逐步移植，不推翻重写。A 短期最省但锁死移动端；B 是目标形态但一次性全量移植风险大；C 是理想终态、成本过高不宜起步。**推荐不等于已批准**。

## 10. 跨设备统一同步架构（【架构推演】）

> **标注纪律**【架构推演·第三方设计参考】：本章的 HLC 全序、每设备单写者 append-only 段、manifest 后提交、哈希链校验等，参考了第三方公开同步设计（Sane Notes 等）的工程经验，属于**设计借鉴，不是查证事实、不是官方保证、不是已验证能力**。它们在本报告中一律以【架构推演】呈现；只有平台约束与厂商文档才标【查证事实】，社区报告与未见官方明文的细节标【存疑/厂商社区报告】。

### 10.1 核心定位

每台设备本地 SQLite 是唯一工作副本；**同步的是可验证的变更数据（op log），不是共享 SQLite 文件**。严禁多个设备同时读写 iCloud 中同一个 DB 文件。理由：WAL 多文件复制不一致（`docs/spec/08-安全设计.md:114` 明确 -wal/-shm）、两端 DB 版本机制与表结构不同、iCloud Drive 不做记录级合并（同名并发写产生冲突副本）、加密/审计/最小粒度要求记录级变更、003-B1 记录级写入闸门会被整文件复制绕过。

### 10.2 20 项协议要素

| 项 | 机制 |
| --- | --- |
| 全局唯一记忆 ID | `memory_id` UUID v4（`expo-crypto randomUUID`）；禁用本地 `rid`/rowid |
| 全局设备 ID | `device_id` 随机 UUID 本地持久化，注册进 Manifest.devices（**与 V1「不采集设备标识」冲突，须用户确认**） |
| 操作唯一 ID | `op_id` UUID v4，兼作幂等键 |
| 操作版本 | `op_seq`（每设备单调本地序号，水位用）、`sync_protocol_version`（同步协议/载荷版本，**与 `migration_service.py` 导出文档的 `schema_version` 无任何关系**）、`format_version`（`.jenc` 容器格式版本）三者不可混；另加 `min_compatible_app` 门槛 |
| 记忆版本 | `mem_version` 每条记忆整数、每次变更 +1；`base_version` 声明本 op 依据 |
| 变更时间 | 双时钟：`changed_at_ms`（物理 UTC，**仅展示/兜底排序，绝不裁决**）+ `hlc`（因果排序） |
| 因果关系 | **推荐 HLC**（物理时间 + 逻辑计数器），`(hlc, device_id)` 定全序；不用纯 Lamport（无法区分并发与因果）、不用全向量时钟（O(N) 膨胀、设备动态加入难收敛）；`causal_parents[]` 显式因果边 |
| 设备来源 | `origin_device_id` + `device_id`，用于冲突展示与撤销溯源 |
| 操作类型 | `CREATE / UPDATE(patch) / DELETE(tombstone) / MERGE / ARCHIVE / RESTORE / SNAPSHOT / JOIN_DEVICE / REVOKE_DEVICE` |
| 删除墓碑 | DELETE 写 `tombstone:true`（保留 memory_id、mem_version+1、hlc、origin_device_id），**不物理删**；参与同步/快照/水位 |
| 幂等 | 本地 `seen_ops`（主键 op_id）+ outbox 状态机 `pending/in-flight/acked` |
| 重复识别 | 三层：op_id 精确去重；语义去重复用 `UNIQUE(memory_type, normalized_key)` 与 `slot_key`；规范化 `content_hash`（SHA-256 canonical JSON） |
| 并发修改检测 | `base_version != 当前 mem_version` 或 HLC 判定无 happens-before → 冲突，**不静默覆盖** |
| 同步失败恢复 | 本地持久化 outbox + 指数退避 + 重发，op 不因重启/断网丢失 |
| 断点续传 | `applied_watermark: {device_id: last_applied_op_seq}` 写进 Manifest；增量只取 `op_seq > 水位`，不依赖 mtime |
| 快照 | 周期 `snapshot`（generation 单调）含全部活跃记忆 + tombstones + watermark + devices；compaction 与新设备恢复起点 |
| 数据完整性 | 段内 `prev_op_hash` 哈希链 + Manifest 每文件 sha256 + AEAD tag；校验失败丢弃重取、绝不部分应用；设备签名待 003-C 密钥生命周期确定后启用 |
| 设备撤销 | Manifest.devices 标 `revoked` + `key_epoch+1` 轮换内容密钥，撤销后该设备 op 一律拒绝 |
| 新设备加入 | 注册 device_id → 水位 0 → 拉最新 snapshot → 重放其后 op → 本地重建索引 → 对账水位 |
| 新设备恢复历史 | snapshot（解密+校验）→ 增量重放（幂等）→ 重建 FTS/向量 → 与本地 DB 对账；API Key 因 `WHEN_UNLOCKED_THIS_DEVICE_ONLY` 不随备份，须用户重新录入 |

### 10.3 落地形态

```
JarvisSync/
  devices/<device_id>/manifest.json            # 每设备单写者，避免共享可变文件冲突
  devices/<device_id>/ops/<seqStart>-<seqEnd>.jenc   # append-only 加密变更段
  snapshots/<generation>.jenc                 # 加密全量快照
```

单条 op（段内 JSON Lines）示例字段：`v, op_id, device_id, op_seq, op_type, memory_id, mem_version, base_version, hlc, changed_at_ms, origin_device_id, causal_parents[], sync_protocol_version, payload{set,unset}, content_hash, prev_op_hash, tombstone`。**payload 是字段级增量（set/unset），不是整行覆盖** → 不同字段修改天然可合并。
【架构推演】三种「版本」字段语义互不相同且不可混用：`v`（段内 op 记录格式）、`format_version`（`.jenc` 容器封装与 AEAD 线格式）、`sync_protocol_version`（同步协议/载荷语义）。三者**均与** App `PRAGMA user_version`、JME `schema_migrations`、导出文档 `schema_version` 无关。

加密段 `.jenc` 外层：明文 header（`format / format_version / device_id / seq_start / seq_end / created_at_ms / aead / key_id / nonce / aad_hash`）+ `ciphertext` + `plaintext_sha256` + 可选 `signature`。AAD 绑定 header 防篡改与跨设备/跨代重放。Manifest 含 `manifest_seq / head_op_seq / segments[] / applied_watermark / snapshot_pointer / devices[] / key_epoch / sync_protocol_version / min_compatible_app / manifest_sha256`。**不设全局共享可变头**（那是唯一会冲突的文件）。

提交顺序严格「先原子写 segment → 再更新 manifest_seq」；旧代段仅在所有设备水位越过后受控 GC。

### 10.4 冲突处理（禁止简单 LWW 全覆盖）

| 类 | 策略 |
| --- | --- |
| 不同记忆独立新增 | memory_id 不同 → 直接合入 |
| 同一记忆不同字段 | 字段级 set/unset 并集合并；仅同一字段也被改才升级 |
| 同一字段并发修改 | **禁止 LWW**：保留 A/B 双版本 + origin_device_id + hlc + 内容，落 `conflicts` 交用户裁决；标量文本一律不自动选胜者 |
| 删除 vs 修改 | 默认 delete-wins，但保留双方版本供恢复；`RESTORE` 必须生成显式新 op，绝不复制旧行静默复活 |
| 多设备同时删除 | 多个 tombstone 幂等收敛为一个，取最大 mem_version |
| 离线设备上线 | 重放积攒 op，用 base_version/HLC 判定并发；补齐水位；不可假设 push 及时 |
| 旧版本重入 | op_id 去重 + mem_version 单调 + sync_protocol_version/min_compatible_app 门槛；低于当前版本的 UPDATE 转历史存档而非应用 |
| 无法自动解决 | 保留双版本 + 来源 + HLC + 内容快照 + 冲突原因，用户选「保留 A / 保留 B / 合并 / 都保留」 |

### 10.5 同步数据分类

| 数据 | 策略 | 理由 |
| --- | --- | --- |
| 正式记忆 | **同步** | 跨设备一致的首要目标 |
| 记忆候选 | **按需** | 指向本地会话（`source_conversation_id`），跨设备无意义；仅同步「拒绝抑制摘要」与已确认结果 |
| 用户偏好 | **同步（拆分）** | 账号级偏好同步；设备本地偏好（主题/字号）不同步 |
| Persona | **同步（仅用户自建）** | 内置 Persona 随代码发布，不进同步 |
| 知识图谱 | **按需/可选** | 图谱为派生层，同步正式记忆后各端可重建，默认不同步；仅省算力时按需同步正式实体/关系 + 版本/墓碑，AI 低置信推断不同步 |
| 反省结果 | **按需** | 被用户确认的结论升级为正式记忆后同步；原始反省记录可重算 |
| 历史版本 | **不同步全量/按需** | 只保留 tombstone + 最近 N 版本用于冲突回溯，快照只带当前态 + 墓碑 |
| 反省任务 | **不同步** | 设备本地任务队列，多设备重复执行会重复反省；只同步已确认结论 |
| 对话历史 | **不同步（默认）** | 独立功能域：体量大、隐私级别更高、需自己的全局 ID/seq/墓碑/保留策略，**不能与长期记忆混为一谈** |
| 向量索引 | **不同步（本地重建）** | 由「内容 + 嵌入模型」确定性导出；模型/维度各设备可能不同；同步浪费带宽且错配 |
| 本地缓存 | **不同步** | API Key 在 Keychain、用量账本设备本地、模型缓存可重下 |

### 10.6 「避免覆盖 / 删除后复活」明确机制

**避免覆盖六层**：① 全局 memory_id + 每设备单写者 append-only（从根上消除 iCloud 文件名冲突副本）；② 字段级增量而非整行覆盖；③ mem_version 单调 + base_version 门禁，绝不用 mtime/LWW（Windows 传播延迟大、mtime 不可信）；④ HLC + causal_parents 判 happens-before，并发保留双版本交用户；⑤ op_id 幂等 + applied_watermark 断点续传；⑥ 哈希链 + Manifest sha256 + AEAD tag，且 op 落地本地 DB 时**重跑 003-B1 写入闸门**。

**避免复活八条**：① 根因是 V1 硬删除（`05 spec:335`），只同步「当前存在的记忆」必把已删记忆带回；② 删除写 DELETE tombstone op，不物理删；③ 收到 CREATE/UPDATE 先查墓碑，已有更新版本墓碑则拒绝复活；④ 快照必须含 `tombstones[]` 与 `applied_watermark`，新设备先写墓碑再重放；⑤ 多设备同时删除幂等收敛；⑥ 删除 vs 修改默认 delete-wins 但 RESTORE 必须显式新 op；⑦ 「物理删文件」与「逻辑删记忆」严格分离，Windows 端删除会传播到所有设备，绝不能当记忆删除手段；⑧ 设备撤销后未完成上传的 CREATE 按 op_id/水位拦截。

### 10.7 Mermaid：设备同步关系与数据流

```mermaid
graph LR
  subgraph iPhone
    DB1[(本地 SQLite<br/>expo-sqlite / WAL)] --- SE1[Sync Engine]
    K1[(Keychain /<br/>Secure Enclave)] -.密钥.-> SE1
    SE1 --- APP1[App 聊天]
  end
  subgraph Windows_PC
    DB2[(本地 SQLite<br/>通用 SQLite 适配 / WAL)] --- SE2[Sync Engine]
    K2[(DPAPI / CNG)] -.密钥.-> SE2
    SE2 --- APP2[App / 可选 JME]
  end
  subgraph iCloud_Drive
    ADP[iCloud Drive Adapter<br/>iOS: NSFileCoordinator / NSMetadataQuery<br/>Win: 本地目录监听 + 原子写]
    M[devices/*/manifest.json<br/>每设备单写者]
    OPS[devices/*/ops/*.jenc<br/>append-only 加密变更段]
    SNAP[snapshots/*.jenc<br/>加密全量快照]
  end
  SE1 <-->|协调读写| ADP
  SE2 <-->|目录监听 + 原子写| ADP
  ADP --- M
  ADP --- OPS
  ADP --- SNAP
```

```mermaid
flowchart TD
  A[本地记忆变更] --> B[写 outbox + 生成 op<br/>op_id / op_seq / mem_version / base_version / HLC]
  B --> C[字段级 payload 规范化 + content_hash + prev_op_hash]
  C --> D[AEAD 加密 → segment .jenc]
  D --> E[原子写: 临时文件 → NSFileCoordinator forReplacing]
  E --> F[提交本设备 manifest_seq / head_op_seq]
  F --> G[(iCloud Drive 目录)]
  G --> H[其它设备: NSMetadataQuery / FileSystemWatcher / 周期扫描]
  H --> I[下载占位符 → 校验 sha256 + AEAD tag + 哈希链]
  I --> J{op_id 已见?}
  J -->|是| K[跳过·幂等]
  J -->|否| L{base_version / HLC 并发?}
  L -->|因果有序| M[应用 op → 本地 DB → 重跑 003-B1 闸门 → 重建 FTS/向量 → 推进水位]
  L -->|并发| N[保留双方版本 + 来源 → conflicts 待用户裁决]
  M --> O[周期 compaction → 新 snapshot generation]
  O --> P[所有设备过水位后受控 GC 旧段]
  K --> Q[续传: 按 applied_watermark 拉取增量]
  Q --> I
```

## 11. iCloud Drive 技术评估（【查证事实】+【架构推演】）

### 11.1 三种方案比较

| 维度 | A. iCloud Drive 直接放 DB/文件 | B. CloudKit private DB | **C. 自定义协议 + iCloud Drive 文件（推荐）** |
| --- | --- | --- | --- |
| Windows 兼容性 | 差：占位符/冲突副本/延迟；**一手来源**为 Obsidian 官方帮助 `obsidian.md/help/sync-notes`（官方明确「Using iCloud Drive on Windows can result in file duplication or corruption」，并点名 Windows 版 iCloud 客户端 bug 与中文文件名问题），论坛帖 `forum.obsidian.md/t/icloud-drive-on-windows/45645` 为社区长帖补充（非 Apple 官方） | 极差：**无 Windows 原生 SDK**；【查证事实：Apple 官方 `developer.apple.com/library/archive/documentation/DataManagement/Conceptual/CloudKitQuickStart/EditingTheSchema/EditingTheSchema.html`（CloudKit Catalog 原文 "Server to server keys only allow calls to the public database"）、`developer.apple.com/documentation/cloudkit/ckdatabase/scope`、Apple Developer Forums `forums.developer.apple.com/forums/thread/700046`、CloudKit Web Services Reference】CloudKit server-to-server key **只能访问 public database**，无法凭自建后台读写用户 private DB；Apple 无 Windows 原生 SDK，仅 CloudKit JS / Web Services（面向 web 应用） | 好：iCloud for Windows 提供普通本地目录，Sync Engine 只读写自有文件，可「Always keep on this device」固定 |
| iOS 接入 | 简单但 ubiquity container 强制 `NSFileCoordinator`/`NSFilePresenter` | 原生最佳，需 iCloud+CloudKit capability | 中：需 iCloud Documents entitlement、真实 ubiquity container ID、`NSFileCoordinator` + `NSMetadataQuery` |
| 开发成本 | 低，但后期冲突治理成本极高 | Apple 侧中，跨端需另建后端 → 高 | 中高（自研 op log/manifest/加密/冲突），一次性且与后端解耦 |
| 同步控制 | 无：不能强制同步，iOS 由系统按电量/网络/使用习惯调度（Expo `BGTaskScheduler` 默认 12h、最小 15min；「约 30s 刷新」属 CloudKit/社区口径，不作为 Expo 事实） | 无：Apple 控制调度、无进度 API、限流、生产 schema 只能前向兼容 | 完全可控：水位、断点续传、加密、逐 op 可验证、可审计 |
| 冲突 | 文件名冲突副本，不合并、不提示 | 版本级 client/server/ancestor | 记录级冲突 + 用户裁决；单写者 append-only 使段文件本身不冲突 |
| 数据可迁移性 | 差 | 差（绑 Apple 生态） | **好**：自有 JSON+AEAD 格式，与存储后端无关 |
| 未来接其他云盘 | 差 | 不可能 | **低**：换 Adapter 即可（iCloud / 其他云盘 / NAS / WebDAV） |

**第一阶段推荐 C**：唯一同时满足 iPhone + Windows、可验证/可加密/可审计、且存储后端可替换。【架构推演·边界澄清】Apple「结构化数据应走 CloudKit、iCloud Drive 仅文件级同步」的建议**不否定方案 C**：该建议针对「把结构化记录直接映射为 iCloud 文档 / CloudKit record」，本设计不采用；同步的是自有 `.jenc` 不透明加密字节容器（内部为记录级 op log + manifest + snapshot），iCloud Drive 只承担不透明字节的最终一致分发，记录级冲突由 Sync Engine 自行裁决。明确三点：① 不把 CloudKit 作为同步引擎（无 Windows SDK；可作未来 Apple-only fast-path）；② 不把 SQLite 文件直接放进 iCloud Drive；③ 第一阶段范围收敛为单用户、2–3 台设备、只同步正式记忆 + 账号级偏好 + 用户自建 Persona。**推荐不等于已批准**。

### 11.2 iPhone 侧约束（【查证事实】）

- ubiquity container 读写必须用 `NSFileCoordinator`（写用 `.forReplacing`）+ `NSFilePresenter`；`url(forUbiquityContainerIdentifier:)` 须后台线程调用；远端变更用 `NSMetadataQuery` 发现，元数据先到、数据不自动下载，需 `startDownloadingUbiquitousItem(at:)` 并检查 `ubiquitousItemDownloadingStatus`。
- 后台【查证事实·Expo 官方，仅 A 类】：iOS 按电量/网络/温度/使用习惯**机会性**调度；`expo-background-task` iOS 用 `BGTaskScheduler`，`minimumInterval` 默认 12 小时、最小 15 分钟，短间隔常被忽略、强杀即停、模拟器不可用、单 worker、web 返回 Restricted，需 `UIBackgroundModes=processing` 与 `BGTaskSchedulerPermittedIdentifiers`（需独立原生构建，Expo Go 无法验证）。这是**调度间隔**，与「单次执行预算约 30s（社区来源）」「CloudKit metadata 节流 ~30s（第三方设计参考）」是三种不同机制，不得并列写成一条约束（详见 §9.2 三分法）。→ UI 必须显示每文件同步状态 + 手动「立即同步」，绝不阻塞聊天；不能强制同步、不能假设目录变化唤醒后台任务。
- 正式 Build：需 Apple Developer Program、真实 bundle ID（现状 `com.example.jarvisai` 是占位必须替换）、iCloud Documents entitlement、`NSUbiquitousContainers`；启用自有 AEAD 后须重评 `usesNonExemptEncryption` 出口合规申报（`08 spec:284`）。

### 11.3 Windows 侧约束（【查证事实/厂商文档】+【存疑/厂商社区报告】）

- iCloud for Windows（Microsoft Store）在资源管理器暴露 `iCloud Drive` 文件夹；采用按需占位符（Cloud Files API，读取时水合），可「Always keep on this device」固定整个同步目录。【查证事实：Apple 官方支持 `support.apple.com/108328` 与 `support.apple.com/121314`、`help.apple.com/icloud`、`apps.microsoft.com/detail/9PKTQ5699M62`】iCloud for Windows **15**（需 Windows 11）在资源管理器提供本地文件夹；官方逐字口径「Downloaded files in iCloud Drive are protected when you delete them by accident」「To remove a local copy of a file… click Free up space. This only removes the downloaded file」「To remove a file from iCloud Drive… click Delete. This also removes the file from iCloud Drive on all your devices」；状态图标区分「in iCloud only / downloaded / downloading / pending」，**小于 1 MB 的文件会自动下载**。「Free up space」只清本地副本，**Delete 会传播删除**（这是「严禁把物理删文件当作记忆删除」的官方依据）。
- 文件锁/句柄独占与过滤驱动可致同步挂起 → 写入用临时文件 + 原子替换，不长期持有句柄。
- Windows↔iCloud 传播比 Apple 设备间更慢、冲突窗口更大 → 用单调 `op_seq`/水位判新旧，**绝不依赖 mtime**。
- 【存疑/厂商社区报告，非 Apple 官方明文】同名文件并发写 → iCloud 保留两份加数字后缀、不合并、不提示；Windows↔iCloud 同步延迟、文件长期 pending 且无通知。Obsidian 官方论坛有长期未解决报告（`forum.obsidian.md/t/icloud-drive-on-windows/45645`），但未见 Apple 官方逐条确认。设计上仍禁止多写者同名文件（不改结论，仅收紧证据等级）。
- 无 `NSMetadataQuery`，改用 `FileSystemWatcher`/`ReadDirectoryChangesW` + 周期全量扫描兜底 + 指数退避。
- 任务恢复：本地持久化 `applied_watermark`、outbox、进行中 generation；进程重启从 `last_applied_op_seq` 续传。

### 11.4 应用层数据保护（【架构推演】）

**不能把 iCloud 账户安全等同应用层安全**：账户被攻破/共享、同步目录被「文件」App 或 Windows 其它进程读取、Apple 侧或法律流程访问，明文记忆即整体泄露；现有 `X-API-Token` 只保护 JME HTTP，不保护落盘文件。

- 同步文件：`XChaCha20-Poly1305`（24B nonce）或 `AES-256-GCM`（严格不复用 nonce）；AAD 绑定 header；明文先 canonical JSON（sorted keys）；解密先验 tag，失败 fail-closed。
- 项目已有 `@noble/hashes 2.4.0`（**哈希库，不提供 AEAD**）。**勘误后的 `expo-crypto` 口径**【查证事实：Expo Changelog 2026-01-21（SDK 55.0.0）、docs.expo.dev/versions/v58.0.0/sdk/crypto/】：expo-crypto 的 AES-GCM 自 SDK 55.0.0 引入、SDK 58 沿用；`AESSealedData` 是**显式字节格式** `IV(12B) + ciphertext + tag(16B)`，提供 `combined()` / `fromCombined()` / `fromParts()` 与 `iv` / `tag` 访问器，可拆可组；官方页面**未出现 CryptoKit 字样、未称其为「平台封装格式」、也未写「不可互操作」免责声明**，但也**未承诺跨实现互操作**。真实平台差异：Apple 端 tag 固定 16B、AES192 不支持 Web、WebCrypto 需 secure origin。【架构推演】因此不应写「字节级可移植性无保证」，应写「**官方未承诺跨平台互操作，需工程验证**」：固定 `AES-256-GCM` 参数、明确 AAD 与线格式，并在 Windows 侧做 `expo-crypto` 生成密文的字节级往返验证；若验证不通过，改用显式线格式配 `@noble/ciphers` 同族实现。另【查证事实】expo-crypto 自带 `getRandomValues` / `getRandomBytes` / `randomUUID`（Android/iOS/tvOS/Web），**不需额外 polyfill**；只有依赖全局 `crypto.getRandomValues` 的库（如 `@noble/ciphers`）才需 `react-native-get-random-values`。
- 密钥：iOS Keychain（`kSecAttrAccessibleWhenUnlockedThisDeviceOnly` + 可选 Secure Enclave/生物门禁）；Windows DPAPI / CNG（可绑 TPM）；每设备一密钥 + `key_epoch`；**内容加密密钥与设备签名/认证密钥分离**，且**必须与 JME `api_token` 解耦**（`core/fingerprint.py` 现从 `Settings.api_token` 派生，轮换会令既有指纹失效）。
- 恢复密钥：随机 256-bit 或口令经 Argon2id 派生（`docs/spec/12-技术风险与待确认事项.md` R7 提示 Hermes 上 PBKDF2 210k 轮过慢，须降轮数并在头部记录 KDF 参数）；QR/助记词离线保存；用它加密「主密钥包裹文件」进同步目录；恢复密钥绝不上传、绝不进日志。**两端硬件密钥库不互通，跨设备 E2EE 必须由用户持有的恢复密钥经 envelope 加密在应用层统一封装**。
- 备份恢复【源码确认 + 架构推演】：**App 侧是从零接线** —— `app/backup.tsx`、`app/recovery.tsx` 为占位页，`jmeClient.ts` 的 `exportMemories`/`importMemories` 无调用点。必须明确区分两种能力：① **业务数据迁移** = JSON 导出/导入（`migration_service.py:80` `scan_import_row()` 带 003-B1 递归敏感闸门），但顶层仅 7 类 v1/v5 业务表，**v6 新建的 8 张表一张都不覆盖**（安全事件 3 张 + 003-C 预留 5 张），`memory_records.source_candidate_id`（`migrations.py:337`）等 v6 列也不导出，且 `_validate(:240-242)` 无版本/`format` 门禁 → **不是全量备份，不可作新设备恢复底座**；② **全量保护** = `jme/app/database/backup.py:81,165` 的 `source.backup(target)` SQLite 在线整库备份（:13-19 `REQUIRED_TABLES` 仅校验、:109-125 恢复时删 `-wal`/`-shm`），但它是**整机文件备份，不是跨设备同步协议**。新设备恢复必须走同步协议自带的 `snapshot + op 重放`（同一「解密 → 校验 → 重放 → 幂等」管线），并对 003-B1 安全字段做完整性校验；导出/导入可复用为手动迁移入口，但须补齐 v6 表与版本协商。流式 JSON 分表分批对应 R18，`VACUUM INTO` 不可用对应 R6。

### 11.5 【待决项 D-1】同步集成阶段（Phase 7）Windows 是否纳入 iCloud 同步

复核后确认这**不是技术路线冲突，而是「第一阶段」术语错位**：`design-core` 的「第一阶段」= Phase 0–2 本地内核阶段，此时尚无同步，Windows 不依赖 iCloud 是平凡真；`design-sync` 的「第一阶段」= Phase 7 同步集成阶段，选方案 C 的首要论据正是「唯一同时满足 iPhone + Windows」。本报告按下表并列，**不替用户与 ChatGPT 拍板**：

| 阶段 | Windows 是否依赖 iCloud | 说明 |
| --- | --- | --- |
| Phase 0–2 本地内核 | **否**（两侧一致，无争议） | 每台设备独立本地运行，无同步通道；Windows 不跑 Python JME 常驻 |
| Phase 7 同步集成 | **待决 D-1** | 决定 iCloud Drive 是否同时承担 Windows↔iPhone 传输 |

- **(a)【架构推演·推荐但未批准】** Windows 纳入同步集成阶段，措辞收紧为「Windows **不依赖 iCloud 的实时同步能力 / 不把工作数据库放进 iCloud Drive / 不依赖 Python JME 常驻**，但传输载体仍经 iCloud for Windows 的本地同步目录（Sync Engine 只读写自有加密文件 + 单写者 + 水位，须「Always keep on this device」规避占位符）；同步集成阶段 Windows 不处理候选审批，只消费已确认的正式记忆」。保留「不做实时多写数据库」的谨慎，也保住选 C 的论据。
- **(b) 备选**：同步集成阶段仅 iOS↔iOS，Windows 为独立本地实例 + 手动导入/导出加密快照；选 C 的论证改为「为未来 Windows / 其他云盘预留可迁移性（换 Adapter 即可）」。

两个子代理均倾向 (a)；**但推荐不等于已批准，未经用户与 ChatGPT 确认不得视为已批准**。

## 12. Windows 完整运行方案（【架构推演】）

Windows 是正式目标平台，必须独立完成：启动、聊天、模型调用、本地记忆保存/检索/提取/整理/反省/图谱、同步、导入导出、备份恢复、设备管理。

- **现状**：`app.json` 无 Windows 配置；Expo 官方平台仅 Android/iOS/web；Expo Router 只在带 Metro 的 Expo CLI 项目可用，**不能直接驱动 Windows 原生 App**；`react-native-windows`（Microsoft，0.80 起 New Architecture）与 `react-native-macos` 为 fork，UI 层不能复用 DOM/CSS。【查证事实】
- **平台边界**【查证事实】：Expo 官方平台仅 Android / iOS / Web；`expo prebuild`(CNG) 只支持 Android/iOS/Web，不含 Windows/macOS；Expo Router 只在带 Metro 的 Expo CLI 项目可用，**不能驱动 Windows 原生 App**。Windows 原生路线为 Microsoft 维护的 `react-native-windows`（0.80 起 New Architecture，非 Expo 官方目标），或 `react-native-web` → Electron/Tauri（复用 React/TS 前端，DOM/CSS 可用，桌面交互最省）。UI 层二选一待用户定夺，实际代码复用率未做技术验证。
- **数据库适配必须换实现**【查证事实】：expo-sqlite 官方平台**不含 Windows / react-native-windows**，`enableFTS` 与 `withSQLiteVecExtension` 只作用于 Android/iOS，Web WASM 默认无 FTS 与扩展。→ Windows 侧**不能复用 expo-sqlite**，须用原生 SQLite（`better-sqlite3` / `rusqlite` / `Microsoft.Data.Sqlite`）+ 自建 FTS5 trigram + `vec0.dll`（sqlite-vec 官方 Windows 构建）或 USearch Windows 绑定；这是 Phase 1 技术验证的硬性前置，不是可选优化。
- **推荐路径**：把 `Local Memory Core`（纯 TS 算法 + Platform Adapter）跑在不依赖 Expo/iOS 原生模块的 TS/Node 运行时；`expo-sqlite` 换通用 SQLite 适配层（Node `better-sqlite3`/`node:sqlite` 一类，具体选型待技术验证）；`expo-secure-store` 换 DPAPI/CNG；`expo-file-system` 换 Node fs + `FileSystemWatcher`。
- **同步集成阶段的职责边界**：Windows **不处理候选审批、只消费已确认的正式记忆**（无 `Settings.api_token`、`fingerprint.py` 的 HMAC 密钥无从派生，审批完整性所需独立密钥生命周期列为 003-C 之后能力）；同步 op 落地本地 DB 必须有 **TS 侧重新实现的等价 003-B1 写入闸门**（递归敏感扫描 + 永久 BLOCK），并与 Python 侧保持规则集一致，否则同一记忆一端 BLOCK、另一端放行。
- **Windows 无 iOS 后台限制**：可做定时/空闲反省（`FileSystemWatcher` + 周期扫描 + 指数退避），不依赖 Python JME 常驻；Python JME 可并列保留为可选高级引擎（PyInstaller 打包须评估 onnxruntime 体积）。
- **必须等价移植**：003-B1 的 ORM `before_insert/before_update` → `assert_writable` 写入闸门（TS 重写，见上）；`fingerprint.py` 的 HMAC 密钥托管（Windows 无 `api_token`，需重新定义，且同步/设备密钥须与之解耦）。
- **不能**把 iPhone App 运行在模拟环境中视为 Windows 完整运行方案。

## 13. 自我反省系统设计（【架构推演】）

**不能把现有记忆总结功能改名**：`reflection/{engine,local,prompt}.py` 现有的是「总结/纠错/合并草稿」，Memory 2.0 需要持续分析、整理、改善记忆质量的自主系统。

### 13.1 触发矩阵（不假设 iPhone 永久后台）

| 触发 | 机制 | iOS 约束 |
| --- | --- | --- |
| 定期（日轻检 / 周全面 / 月长期） | 前台按「上次成功时间 + 补偿」执行，错过窗口顺延到下次打开 | 仅用 `BGTaskScheduler` 申请有限后台窗口，绝不常驻 |
| 条件触发 | 新增记忆 ≥ N、dedup 检出重复/冲突、用户纠错、重要度突变、同步合并完成、候选批准、用户主动要求 | 前台即时，无需后台 |
| 空闲触发 | 充电 + 无操作 + 短后台窗口；电量/过热跳过，超时自动 CANCELLED 可重试 | 受系统配额 |
| 离线反省 | 无网络强制走本地策略（`reflection/local.py` 等价），结果暂存待同步、不外发 | 完全可用 |

频率依设备性能、模型成本与记忆数量确定，不盲目增加任务；需要模型时形成待处理任务，等待用户允许联网或模型可用。

### 13.2 七类工作

① 重复检测（等价项合并建议）；② 冲突检测（同主体异结论、时间重叠，保留双方并记关系）；③ 过期检测（expires_at / 临时计划 / 已结束事件 / 已更换设备 / 已完成项目）；④ 关系发现（人物/事件/地点/项目/设备/经历）；⑤ 经验提炼（跨会话模式 → 规则草稿，**必须区分事实与推断**）；⑥ 记忆质量检查（完整性/来源/时间/上下文/不可靠推断/错误关联）；⑦ 记忆优化建议（检索阈值、Persona 策略、预算参数调优草稿）。`core/dedup.py` 已把「未来计划 vs 当前状态」判为冲突而非重复，可直接支撑 ②③。

### 13.3 结构化反省记录（append-only，带 HMAC 指纹）

`reflection_id`、`device_id`、`trigger_reason`、`created_at`、`scope`（记忆 ID 集合 + 版本 + 时间窗）、`findings`、`suggestions`、`ruleset_or_model`、`result`、`needs_approval`、`failure_reason`、`synced`。**不得只保存一段无法追溯的自然语言总结**。

### 13.4 任务状态机与幂等

`PENDING → RUNNING → {COMPLETED | FAILED | WAITING_APPROVAL | CANCELLED}`；`WAITING_APPROVAL → COMPLETED/CANCELLED`；`FAILED` 有限重试；每次转换写审计。幂等键 = `hash(scope + ruleset_version + 输入集合内容指纹)`，命中已完成记录直接复用，不重复调用模型、不重复产生建议。任务中断/关机/同步后重复出现/用户取消/结果未同步均由 `reflection_id` + **本地**幂等键 + `synced` 标志收敛；**不使用跨设备共享的「认领标记」**（append-only 单写者 op log 不提供可变共享状态，且离线设备无法可靠认领）。

### 13.5 多设备协调

相同范围用 `scopeHash`（记忆 ID 集合 + 版本 + 规则集）识别；**避免重复执行靠本地幂等 + 确定性 leader，而不是共享认领状态**：每台设备用 `(scope_hash, ruleset_version, 输入内容指纹)` 查本地已完成记录；多设备同时需要反省时按 `hash(scope_hash + 已知 device_id 排序)` 取模选出确定性 leader，其它设备只做本地索引重建并等待结果同步（leader 离线则本地按补偿策略自行执行，结果按版本收敛）。理由：§10 的协议是每设备单写者 append-only，**不提供跨设备可变共享状态**，离线设备也无法可靠认领。已完成的反省结果作为可同步派生数据共享；两个设备不同结论保留多版本 + 权威/用户确认，不自动互覆盖；**旧设备结果的输入快照版本低于当前则标 `stale`、只留档不应用**，避免旧结果覆盖新信息。不能依赖某台设备永远在线。

### 13.6 Mermaid：反省流程

```mermaid
flowchart TD
  T["触发: 定期/条件/空闲/离线"] --> S["计算 scopeHash + 幂等检查"]
  S -->|命中已完成| U["复用既有结果"]
  S -->|未命中| P["PENDING → RUNNING + 本地幂等键"]
  P --> O{"有网络且配置 provider?"}
  O -->|否| L["离线 local 反省(reflection/local.py 等价)"]
  O -->|是| M["受 budget/redact 约束的模型反省"]
  L --> A{"needs_approval?"}
  M --> A
  A -->|是| W["WAITING_APPROVAL"]
  W -->|批准| C["COMPLETED"]
  W -->|拒绝| X["CANCELLED"]
  A -->|否| C
  P -->|异常/超时| F["FAILED (可有限重试)"]
  C --> V["写反省记录+审计+HMAC → 标记 synced 待同步"]
  V --> G{"多设备: 结果版本 >= 当前?"}
  G -->|是| AP["应用建议(经巩固)"]
  G -->|否| ST2["标 stale 只留档, 不覆盖新信息"]
```

## 14. 知识图谱设计（【架构推演】）

### 14.1 数据结构（SQLite 关系表，v7+，不引入独立图数据库）

`Entity(id, canonical_id, name, type, aliases, status, first_seen, last_seen)`；`Relation(id, from_entity, to_entity, rel_type, weight, confidence, valid_from, valid_to, source_type, source_memory_ids, device_id, version, tombstone)`；双时态（事实发生时间 vs 记录时间）；`Source`（来源记忆/设备/时间/actor）。

实体类型：人物、地点、组织、项目、设备、事件、物品、概念。关系类型：属于、参与、位于、发生于、关联、替代、导致、影响、来源于；用**受控字符串词表 + 版本化注册表**支持扩展，新增不改表结构。`source_type ∈ {USER_STATED, AI_INFERRED, EXTERNAL}`。

### 14.2 治理

实体重复合并 = 别名归一 + `canonical_id` 指向 + 保留合并历史；关系冲突 = 同 (subject, predicate) 不同 object 且时间重叠时标冲突，`USER_STATED` 优先于 `AI_INFERRED`；纠错 append-only；时间变化用 `valid_from/valid_to` 区间化、历史与当前共存；删除走墓碑（不物理删），下游派生关系随之失效；历史版本 = append-only + version；**图谱为派生层，可由正式记忆重新抽取重建**。AI 推断关系默认低置信、不进高可信注入、不自动批准、不默认跨设备同步。

### 14.3 与现有检索体系

实体/关系存 SQLite 关系表（权威）；FTS5 索引实体名/别名做关键词图检索；Qdrant/FastEmbed 仅作实体描述语义辅助（可选、可重建）；RRF 融合「记忆检索结果 + 图扩展结果」统一排序。**是否需要独立图数据库：倾向否** —— 个人记忆规模小、遍历浅、SQLite 关系表足够，避免新依赖、同步简单、可从正式记忆重建。是否跨设备同步：**按需/可选**（默认不同步，派生可重建）。

### 14.4 Mermaid：图谱更新流程

```mermaid
flowchart TD
  A["正式记忆/提取结果"] --> B["实体识别与别名归一"]
  B --> C{"实体重复?"}
  C -->|是| D["合并: canonical_id + 保留历史"]
  C -->|否| E["新建 Entity"]
  D --> F["关系抽取: 标 USER_STATED / AI_INFERRED"]
  E --> F
  F --> G{"冲突/时间重叠?"}
  G -->|同主体异结论| H["标冲突, 用户陈述优先, 双方保留"]
  G -->|时间变化| I["写 valid_from/valid_to 新版本"]
  G -->|正常| J["append-only 写 Relation + version"]
  H --> K["刷新 FTS5/图检索索引"]
  I --> K
  J --> K
  K --> L["删除走墓碑传播, 派生关系失效"]
  L --> M["可由正式记忆整体 rebuild"]
```

## 15. 记忆自主整理与知识巩固（【架构推演】）

**边界**：反省 = 诊断与建议（产出 draft，不直接改正式记忆）；巩固 = 执行**已批准**的整理动作并落地（合并、分层、摘要固化、索引刷新）。

**11 项整理能力**：去重合并、冲突标注与并存、过期识别与归档、摘要/画像生成、实体归一、关系抽取、重要性重评、质量评分、五层分层归档、派生索引重建、来源链路补全。

**五层分层**：L1 原始（对话片段/导入源，只追加）→ L2 结构化（提取后正式 `memories` 条目）→ L3 长期（确认/高可信/巩固稳定项）→ L4 派生知识（摘要、反省结论、图谱、画像、经验规则，全部带 `source_memory_ids` 可重建）→ L5 临时上下文（工作记忆、会话、检索缓存，短 TTL 不持久化）。**派生知识不得取代原始事实**：L4 永远携带来源、删除/重建不影响 L1–L3、检索注入时派生与原文并列且原文优先、禁止用摘要覆盖 `content`、派生结论不得反向写入或删除原始事实。

**重要性判断维度**（可解释加权）：用户明确程度、来源可信度、被检索/引用频次、时近性、与当前目标相关度、显式强调、唯一性、时效性、跨会话稳定性、纠错/否决信号。**不能单纯依据模型主观判断决定删除**。

**质量评分**（可解释、非黑箱）：完整性、一致性、时效性、来源可追溯性、去重度、未决冲突数、可信度、覆盖度、注入命中/有用反馈率、派生-原文一致性；每项分级 + 权重公开 + 可回溯到具体记忆与规则版本。

## 16. 记忆生命周期与权限治理（【架构推演】）

**完整流程**：原始(L1 追加) → 提取(产候选) → 候选(待审) → 正式(批准后 L2/L3，带 source/confidence/指纹) → 关联(KG/来源链路) → 反省(诊断 draft) → 巩固(已批准整理落 L4) → 检索(注入) → 更新/归档(版本 + valid_to，历史与当前共存) → 删除(**墓碑，不物理删**)。

**可信度分级**：用户明确表达 > 系统提取(规则) > AI 推断 > 外部资料 > 未验证。**不能把 AI 推断伪装成用户亲口说过的事实**；低可信默认不进高可信注入。

**来源追溯**：`source_id` / `source_memory_ids` / `device_id` / 时间戳 / actor / 审计日志 / HMAC 内容指纹；派生知识可回溯到参与生成的原始记忆。

**时间状态**：`valid_from/valid_to` + 当前态标记双时态保存；历史项不删除；「未来计划 vs 当前状态」作为冲突候选双方保留（`core/dedup.py:97` 已实现语义）。

**三级权限**：

| 级别 | 可执行 | 约束 |
| --- | --- | --- |
| 一级 自动 | 索引重建、无争议格式整理、明确重复项识别、临时缓存清理、不改变事实的结构化处理 | 无 |
| 二级 规则自动但留历史 | 明确无歧义的重复记忆合并（原项保留 MERGED）、有来源支撑的状态更新、派生摘要生成、低风险分类调整 | 必须可撤销、保留前后差异 |
| 三级 必须用户确认 | 删除正式记忆、修改重大个人事实/原始 content、无法判定的事实冲突、覆盖重要历史状态、将推断提升为正式事实、涉及敏感信息的记忆处理、跨设备冲突裁决 | 用户可查看修改前后差异并撤销 |

**AI 可自动修改哪些**：一级全部 + 二级（留历史）；**必须审批**：三级全部。003-B1 的 `AUTH_NOT_VERIFIED` 与 AUTO_SAVE 默认关闭直接约束三级项。

### Mermaid：生命周期流程

```mermaid
flowchart LR
  R["原始 L1"] --> E["提取 → 候选"]
  E --> G{"审批闸门(三级权限)"}
  G -->|必须确认且未批| W["等待用户确认"]
  G -->|自动/规则自动| F["正式 L2/L3 + source/confidence/指纹"]
  W -->|批准| F
  F --> A["关联(KG/来源链路)"]
  A --> RF["反省(诊断 draft)"]
  RF --> CO["巩固(已批准整理→派生 L4)"]
  CO --> Q["检索/上下文注入"]
  Q --> U["更新 / 归档(版本+valid_to, 历史与当前共存)"]
  U --> D["删除(墓碑, 不物理删)"]
  D --> RB["备份/恢复 + 索引可重建"]
  CO -.派生不得反向覆盖.-> F
```

## 17. 检索与智能上下文（【架构推演】+【源码确认】）

维度：语义、关键词(FTS5)、图谱扩展、时间(时近/区间)、事件(EPISODIC)、重要性、可信度、多轮(会话改写)、冲突提示(并排呈现异结论)、预算管理(maxResults/maxContextChars)。

七个重点问题的回答：

1. **避免无关记忆进入上下文**：`minScore` 阈值 + Persona `typeBoost` + 重要性加权 + 严格 `maxResults/maxContextChars` 截断 + 只注入与当前消息相关项（`memoryContextBuilder.ts:97-160` 已实现）。
2. **识别当前问题涉及的历史事件**：EPISODIC 类型 + 显式时间字段 + 时间区间检索，按 `valid_from` 命中而非按当前态丢弃。
3. **关联不同时间的相关记忆**：图谱关系 + `canonical_id` 串联同一实体/主题，检索时做图扩展聚类。
4. **区分历史事实与当前状态**：双时态 `valid_from/valid_to` + 当前态标记，注入时标注「历史/当前」，冲突项并排而非覆盖。
5. **不增加大量 Token 提高质量**：靠 RRF 排序、冲突提示、图谱扩展、可信度过滤与反省调优阈值提升相关性，在原有 `maxContextChars` 预算内替换低质项，不扩大预算。
6. **反省结果改善未来检索**：反省⑦产出 `minScore/typeBoost/阈值` 调整草稿，经巩固批准后写回策略表，形成「检索反馈 → 反省 → 策略更新」闭环。
7. **iPhone 与 Windows 检索行为基本一致**：正式记忆 + 统一策略配置随同步下发，向量/图索引由正式记忆在各设备本地重建。

**向量索引不能成为唯一数据源**：`lifecycle_service.py` 已把 SQLite 设为权威、Qdrant 为可重建索引；任何设备同步正式记忆后均可重建 FTS5/向量/图索引，索引丢失不影响数据。

## 18. 安全边界调整建议（【架构推演】）

- **本地静态加密的 fail-closed 断言**【查证事实 + 架构推演】：expo-sqlite 官方明确二进制未含 SQLCipher 时 `PRAGMA key` **静默失效、明文落盘不报错**；启用加密后必须加**启动时 `PRAGMA cipher_version` 断言 + fail-closed**（失败即拒绝打开库），并纳入 Phase 2 验收。不能把「设置了 key」当作已加密的证据；「启用 SQLCipher 不加密已有明文库、需显式迁移」仍成立。
- **保留**：凭证永久 BLOCK、递归 metadata 扫描 + fail-closed、ORM/服务层双写入闸门、HMAC 内容指纹、审批原子化 + UNKNOWN 恢复、v6 幂等迁移语义、AUTO_SAVE 默认关闭、`AUTH_NOT_VERIFIED` 直到真实授权实现、PII 不默认进记忆/同步、日志/错误/事件不落凭证原文。
- **简化**：单用户本地场景去掉 LAN 多客户端共享 token / 多租户授权链（若转本地直连）；但写闸门、审批原子性、fail-closed 必须保留。
- **转移到本地 App**：凭证扫描/脱敏在写入前与出站前执行（离线也拦）、审批 UI、AUTO_SAVE 开关、密钥存 `expo-secure-store` / Windows DPAPI 等效、反省/提取出站前脱敏与最小化；同步 op 落地本地 DB 也必须重跑写入闸门。
- **第三方模型出站保护输入面**（均需 redact + 凭证 BLOCK + PII 策略 + 最小化）：① 用户原始输入；② 系统提示词；③ Persona；④ 长期记忆；⑤ 检索结果；⑥ 历史对话；⑦ JME 提取/反省请求。**不能只在候选记忆写入时检测凭证**；这是 003-E 的必要范围（本轮不实施）。
- **永久禁止进入记忆与同步数据**：密码、API Key、Token、JWT、私钥、Bearer 认证凭证、验证码/动态口令、DB 连接凭证、其他真实认证秘密；PII 单独分类、需双授权、绝不静默降级为普通记忆。
- **密钥解耦**：同步/设备密钥必须与 JME `api_token` 解耦（`core/fingerprint.py` 现从 `Settings.api_token` 派生，轮换会令既有指纹失效）；`fingerprint.py` 的 HMAC 是审批完整性用，**不是设备签名**，不能直接当同步认证机制。

## 19. 003 系列重新规划（【架构推演】）

现有编号 003 / 003A / 003A1–A4 / 003B / 003B1 已完成；003-C（PII 双授权）、003-D（App 授权 UI）、003-E（模型出站保护）未实现。建议**保留原编号与报告不重命名**，新增按「先内核抽象 → 局部能力 → 集成 → 同步/验收」渐进：

| 新编号 | 主题 | 理由 |
| --- | --- | --- |
| 003-F | Memory 2.0 总体架构与本地 Memory Core / Platform Adapter 接口契约冻结 | 先定边界再移植 |
| 003-G | JME 本地化与跨平台核心评估（技术验证） | 纯逻辑、低风险先做 |
| 003-H | 统一记忆同步协议（op log / 幂等 / 冲突 / 墓碑） | 与存储后端解耦 |
| 003-I | iCloud Drive 适配设计（iPhone + Windows） | 依赖 H 的协议 |
| 003-J | 自我反省与知识演化架构（触发/状态机/多设备协调） | 核心新增能力 |
| 003-K | 记忆数据模型、知识图谱与巩固（v7+ 迁移） | 依赖 F 的表结构 |
| 003-L | 分阶段实施、Windows 完整运行与验收 | 最后集成 |

**明确不开始编码**；以上仅为编号与排序建议，待本报告评审批准后另行立项。003-C/D/E 原义保留，但 003-C 的「服务端 Grant 签名」在新架构下应重新设计为「本地设备身份 + 同步授权」，003-D 应围绕本地记忆/设备/同步授权 UI，003-E 只保留必要的模型出站保护。

## 20. 总体架构（【架构推演】）

```mermaid
flowchart TB
  APP["JarvisAI Application"]
  CORE["Local Memory Core"]
  ST["Memory Storage"]
  RE["Memory Retrieval"]
  EX["Memory Extraction"]
  RF["Memory Reflection"]
  KG["Knowledge Graph"]
  CO["Memory Consolidation"]
  LC["Memory Lifecycle"]
  SY["Sync Engine"]
  IC["iCloud Drive Adapter"]
  PA["Platform Adapter"]
  DM["Device Manager"]
  BR["Backup & Recovery"]
  SEC["Privacy & Security Boundary"]

  APP --> CORE
  CORE --> ST & RE & EX & RF & KG & CO & LC
  CORE --> SY
  SY --> IC & DM
  SY --> BR
  CORE --> PA
  PA --> ST
  PA --> IC
  DM --> SY
  SEC -.横切所有写入与出站.-> CORE & ST & RE & EX & RF & KG & CO & LC & SY & BR
```

【架构推演】**Device Manager 定位补注**：同步协议层的 `devices[]` / `key_epoch` 是**协议层表达**，与 003-C 在 JME 服务端 v6 预埋的 `device_registry` / `secret_key_versions` / `grants` / `pairing_codes` / `memory_rejections` / `approval_events` 表「对齐但不复用、不另造第二份设备注册表」。【源码确认】`migrations.py:424` 明确 "reserved for 003-C (Grant / device / key lifecycle)"，表已预埋、密钥生命周期逻辑未实现，生产库仍 v5。结合 Q7「Windows 第一阶段不跑 Python JME」，**不可假设服务端居中做多设备注册或密钥分发**；设备与密钥状态由 `.jenc` manifest/snapshot 自行表达，设备签名/密钥轮换仍待 003-C。

**模块数据流**：`Application → Core → Storage/Retrieval/Extraction`；`Extraction → Lifecycle(审批) → Storage(正式记忆)`；`Storage → Reflection → Consolidation → Storage(派生层)`；`Storage ↔ Knowledge Graph(派生，可重建)`；`Core → Sync Engine → iCloud Drive Adapter → 其他设备 Sync Engine`；`Platform Adapter` 承载 SQLite/文件/后台/钥匙串差异；`Security Boundary` 横切全部写入与出站。

**数据存储关系**：每台设备一个本地 SQLite（唯一权威）；FTS5 / 向量 / 图索引为派生可重建；同步目录只存加密 `.jenc` 段 + manifest + snapshot；密钥在平台密钥库 + 用户恢复密钥。

**设备同步关系**：见 §10.7 两张 Mermaid；每台设备独立运行，iCloud 只承担同步文件存储，协议独立于云盘。

## 21. 分阶段实施路线（【架构推演】）

不一次性推翻重写；每阶段可独立验收、可回退；JME-1..6 全部复用为规格与回归基线；Python JME 全程并列保留。

| Phase | 开发目标 | 前置条件 | 修改模块 | 人日 | 主要风险 | 测试范围 | 验收标准 | 回退方式 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 冻结 JME-1..6 规格/测试/报告为基线，定义核心接口契约；**本地 schema 预留 deleted_at/tombstone、mem_version、origin_device_id、outbox 变更日志** | 无（只读） | 文档/契约 | 3–5 | 规格遗漏；若等 Phase 7 才加墓碑，V1 硬删除后历史变更无法回溯 | 基线核对 | 接口契约评审通过、无代码改动 | 无需回退 |
| 1 | TS 本地 Memory Core 抽象 + Platform Adapter 骨架，Windows 跑通最小内核 | P0 | Core / Platform / Storage | 8–12 | 抽象过度、平台差异外溢 | 单元 + Windows 冒烟 | Windows 能 CRUD 且 iOS 编译通过；隐私说明补齐 | 特性开关关闭，沿用 JME |
| 2 | Storage/Extraction 本地化 + 安全边界前移 + App 侧 `PRAGMA user_version` v7 平滑升级（不动 v001..v006 数据） | P1 | Storage / Extraction / Security | 10–15 | 迁移破坏旧数据 | 迁移回归、dedup 阈值用例、`PRAGMA cipher_version` 断言 | 旧库升级后数据零丢失、凭证仍 BLOCK、**加密未生效时 fail-closed 拒绝打开库** | 迁移回滚脚本 + 保留旧库 |
| 3 | Retrieval 本地化 + 上下文预算（FTS5 权威 + 可选向量）+ Persona 策略 | P2 | Retrieval / memoryContextBuilder | 8–12 | 移动端检索性能；**不得假设 Windows 侧 expo-sqlite 具备 FTS/向量能力**；trigram 可用性需实测断言 | 检索相关性、降级用例、`PRAGMA compile_options` 与 trigram 建表断言 | 向量不可用时降级 FTS5、预算不回退；`CREATE VIRTUAL TABLE ... tokenize='trigram'` 建表成功 | 切回 JME 检索适配器 |
| 4 | 反省引擎（触发矩阵 + 状态机 + 幂等 + 本地优先离线） | P3 | Reflection / LLM budget | 10–14 | iOS 后台配额、重复调用 | 状态机、幂等、离线用例 | 离线可反省、无重复调用、可 CANCELLED | 关闭反省开关 |
| 5 | 知识图谱 + 巩固/五层分层 + 可解释质量评分 | P4 | KG / Consolidation | 12–18 | 派生层污染原始事实 | 重建/合并/冲突用例 | 图谱可由正式记忆重建、派生不覆盖原文 | 关闭图谱、仅保留 L1–L3 |
| 6 | 生命周期治理 + 三级权限 + 审批本地化 | P5 | Lifecycle / Security | 10–15 | 越权写入 / TOCTOU | 权限矩阵、审批原子性 | 必须确认项无法被自动绕过 | 审批闸门回退服务端 |
| 7 | 同步引擎 + iCloud Drive/Windows 适配 + 备份恢复集成 | P6 + §10 协议 | Sync / Adapter / Backup | 15–22 | 冲突 / 删除复活 / 加密 | 多设备冲突、墓碑、恢复 | 覆盖与删除复活用例全过 | 关闭同步、本地独立运行 |
| 8 | 集成、真机验收、性能/费用调优、发布准备 | P7 | 全部 | 12–20 | 真机与自动化差异 | 全量回归 + 真机 | 真机验收标准达成、模型费用受控 | 逐阶段特性开关回退 |

**Phase 0 特别说明**（design-sync 最强烈建议）：V1 是硬删除（`05 spec:335`），若等 Phase 7 才加墓碑，历史变更无法回溯、需数据迁移且已删记录无从得知；墓碑必须进 snapshot 与水位。

**两套版本号**：App 侧用 `PRAGMA user_version`（v1..v6，VERSION_TOO_NEW 拒绝打开）、JME 侧用 `schema_migrations` 表；同步载荷另带协议/载荷版本与 `min_compatible_app` 门槛，**不混用两套版本号**。

## 22. 20 个最终问题的明确回答（【架构推演】，推荐但未批准）

1. **JME-1..6 有多少成果可保留**：几乎全部（6/6 阶段）以「算法规格 + 数据模型 + 测试 + 报告」形式保留；纯逻辑（dedup 阈值、RRF、MemoryType 分类、Persona 策略、生命周期状态机、反省草稿结构）可直译 TS 复用；Python 运行时/依赖绑定部分降级为桌面/服务端可选引擎，不进 iOS。
2. **Python JME 是否适合作为未来核心**：不适合作为 iOS/移动端核心（打包、后台、生态、审核解释空间）；适合桌面/服务端高级引擎与算法规格参照；未来核心是 TS 本地 Memory Core。
3. **iPhone 与 Windows 能否使用同一套记忆核心**：能，前提是核心为纯 TS 算法层 + 平台无关 SQLite 接口，差异只在 Platform Adapter。
4. **若不能完全共用，合理的跨平台边界**：核心算法 + 数据模型 + 同步协议共用；UI 层（Expo Router / RN-Windows / Electron-Tauri）、SQLite 驱动、后台调度、密钥库、文件系统走各自的 Platform Adapter。
5. **是否需要替换 Qdrant 和 FastEmbed**：第一阶段不替换，但从「核心依赖」降级为桌面/服务端可选加速；本地核心以 SQLite FTS5 为权威检索（`tokenize='trigram'`，SDK 58 = SQLite 3.53.3 已确认支持，中文应用层分词降为可选优化），向量索引可由正式记忆重建；iOS 侧可用 ONNX Runtime Mobile + `sqlite-vec`/`USearch` 替代，**Windows 侧须原生 SQLite + `vec0.dll`/USearch**（expo-sqlite 不适用）。
6. **SQLite 是否继续作为核心数据库**：是，唯一权威数据源（App `expo-sqlite`、Windows 通用 SQLite 适配），FTS5 关键词、关系表图谱、索引/派生表均可重建；v001..v006 数据平滑升级到 v7+。
7. **iCloud Drive 是否适合第一阶段同步**：Phase 0–2 本地内核阶段无同步（Windows 不依赖 iCloud 无争议）；到 **Phase 7 同步集成阶段**，iCloud Drive 适合作为 iOS 的**加密同步文件载体**（免自建服务、用户已有 iCloud），但只存加密文件 + Manifest + 快照、不做实时多写数据库。Windows 是否纳入该阶段见【待决项 D-1】；iCloud 不是跨平台唯一通道（换 Adapter 即可接其他云盘/NAS）。
8. **Windows 如何真正运行完整 JarvisAI**：把 Memory Core 跑在不依赖 Expo/iOS 原生模块的 TS/Node 运行时（UI 用 `react-native-web`→Electron/Tauri 或 `react-native-windows`），`expo-sqlite` 换通用 SQLite 适配层、SecureStore 换 DPAPI/CNG；Windows 无 iOS 后台限制，可做定时/空闲反省；不依赖 iPhone 或远程 Python 服务；同步集成阶段不处理候选审批、只消费已确认正式记忆，且须有 TS 等价 003-B1 写入闸门。不能把 iPhone App 跑在模拟环境里当作 Windows 方案。
9. **多设备如何避免记忆覆盖和删除后复活**：覆盖靠「单写者追加日志 + 字段级增量 + 版本/因果并发检测 + 幂等水位」；复活靠「删除即墓碑、墓碑进快照与水位、复活必须显式 RESTORE、物理文件删除只做受控 GC」。
10. **自我反省如何定期或条件触发**：前台补偿的定期（日/周/月）+ 条件（新增数量/冲突/纠错/批准/同步合并/用户要求）+ 空闲（有限后台窗口）+ 离线本地策略；iOS 用 BGTaskScheduler 短窗口、错过顺延，不假设常驻。
11. **如何发现矛盾、重复、过期和关联**：复用 `core/dedup.py` 的重复/冲突阈值与 `is_conflict`（未来计划 vs 当前状态），过期用 expires_at/双时态复核，关联用实体归一 + 图谱关系抽取；AI 推断必须标 `AI_INFERRED` 与低置信。
12. **知识图谱如何建立、更新和重建**：SQLite 关系表（Entity/Relation/双时态/Source）+ append-only 版本 + 墓碑治理；由正式记忆抽取建立、随反省/巩固增量更新、可由正式记忆整体 rebuild；不引入独立图数据库。
13. **记忆巩固如何保留原始事实和来源**：五层分层（L1..L5），L4 派生知识永远带 `source_memory_ids`、可重建、检索时与原文并列且原文优先，禁止用摘要覆盖 `content`。
14. **AI 可以自动修改哪些记忆**：一级全部（索引重建、格式整理、重复识别、缓存清理、派生草稿、质量评分）；二级留历史可做（等价重复合并保留 MERGED、有来源的状态更新、派生摘要、低风险分类调整）。
15. **哪些修改必须用户审批**：删除正式记忆、修改原始 content/重大个人事实、无法判定的事实冲突、覆盖重要历史状态、把推断提升为正式事实、敏感信息处理、跨设备冲突裁决；用户可查看前后差异并撤销。
16. **多设备如何协调反省任务**：`scope_hash` 识别同范围 + **本地幂等键 + 确定性 leader（不使用共享认领状态）**避免重复 + 允许各端分别重建本地索引 + 结果作为可同步派生数据共享 + 不同结论保留多版本交用户确认 + 旧设备结果标 `stale` 只留档。
17. **反省结果如何同步**：作为派生数据按需同步（正式实体/关系 + 版本/墓碑；低置信推断不同步），反省任务队列本身不同步；结果带 `synced` 标志与 HMAC 指纹，落地时重跑写入闸门。
18. **如何避免模型调用费用失控**：默认离线 local 反省（`reflection/engine.py` 默认无 provider 不外发）、`llm/budget.py` 预算上限、只发送显式选中记忆集、触发矩阵限频、幂等避免重复调用、模型可配置、无网络时完全本地；【历史报告记录】现有全局 20 元测试预算与 0 次真实调用可作为基线。
19. **如何保证离线情况下基本功能正常**：可用 = 本地记忆 CRUD、FTS5 关键词检索、规则提取/去重/冲突、本地反省、上下文注入、备份恢复；不可用 = 需联网的语义向量生成、云端 LLM 反省、跨设备同步。
20. **如何在保留现有工程成果的前提下完成升级**：JME-1..6 规格/测试/报告全部作为设计规格与回归基线，Python JME 并列保留为参考实现；通过 v7+ 新迁移（不改旧数据）+ 适配器渐进替换 + 每阶段独立验收，绝不一次性重写；现在不开始编码、不推翻重写。

## 23. 最终推荐方案（【架构推演·未批准】）

**推荐路线 D（混合渐进）**：以 TypeScript「Local Memory Core」为唯一核心，SQLite 为唯一权威数据源，纯算法从 JME-1..6 规格直译复用，平台差异收敛到 Platform Adapter；Python JME 并列保留为桌面/服务端可选高级引擎与算法规格参照；同步采用「自定义协议 + iCloud Drive 加密文件」（方案 C），每设备单写者 append-only op log + HLC + 墓碑 + 字段级冲突 + 用户裁决；自我反省与知识图谱作为正式核心模块，反省只产 draft、巩固执行已批准整理、派生知识永不覆盖原始事实；003-B1 的凭证 BLOCK / 递归扫描 / 写入闸门 / HMAC 指纹 / 原子审批原样保留并前移到 App 与同步落地路径，服务端多用户授权链简化；按 Phase 0→8 渐进实施，每阶段独立验收与回退。

**待用户与 ChatGPT 共同确认的清单**（不得视为已批准）：最终技术栈、本地引擎架构、数据模型与 v7 迁移、同步协议、加密与恢复方式、iCloud 接入方式（含 D-1）、自我反省权限、知识图谱结构、自动整理权限、现有 JME 保留或淘汰、003 系列调整、正式开发启动、阶段验收。

## 24. 未完成事项与技术风险

### 24.1 未完成事项

1. 生产数据库仍 **v5**，003-B1 代码要求 v6；现状若以 v5 库启动会 fail-closed 报错。生产迁移未执行、未批准。
2. **003-C 精确口径**：v6 已预埋 `grants` / `device_registry` / `pairing_codes` / `memory_rejections` / `secret_key_versions` 五张设备/密钥表与 `approval_events` 身份列（`migrations.py:424` 注释 "reserved for 003-C"），但**签发、验签、nonce 消费、设备配对、撤销逻辑全部未实现**，且生产库仍 v5（这些表在生产环境不存在）；003-D App 授权 UI、003-E 模型出站保护未实现；003-B1 安全验收未通过（需独立复审）。
3. JME-6、T1.5–T1.8 真机验收未执行；真实第三方模型 API 调用 0 次；真实 Windows 防火墙 + iPhone 联调未执行。
4. 隐私说明未覆盖 JME 长期记忆、自动写入条件、审批规则、删除/导出/修改权、Token 保护、同步与设备标识披露。
5. 启动自动 UNKNOWN 恢复未实现（评估结论：当前只有受 Token 鉴权的手动端点；`recover_unknown()` 幂等、只读回读、不创建记忆；自动恢复会改变启动行为且需多进程幂等，属架构决策，不擅自引入）。
6. 本轮未执行任何测试/构建/探针；所有测试数字为【历史报告记录】。
7. 待决项 D-1（**Phase 7 同步集成阶段** Windows 是否纳入 iCloud 同步）未定夺；所有架构设计均为推演，未做技术验证；git 基线未固化。

### 24.2 技术风险

| ID | 级别 | 风险 |
| --- | --- | --- |
| R-1 | 高 | iOS 后台执行是机会性而非可调度（BGTaskScheduler 默认间隔 12h、强杀即停、模拟器不可用、需独立原生构建）→ 同步/反省必须按可延迟、幂等、可冲突合并、离线优先设计，任何准实时假设不成立 |
| R-2 | 高 | iCloud Drive 对 Windows 不是对等节点（占位符、无合并的冲突副本、分钟级延迟、删除传播）→ 只能当不可靠文件传输介质，不能当共享数据库 |
| R-3 | 高 | iOS 端无法承载 Python JME + Qdrant Local + FastEmbed 重栈（PEP 730 无 pip/subprocess、Framework 化、W^X 禁 JIT、审核解释空间） |
| R-4 | 高 | V1 硬删除无墓碑（`05 spec:335`），若 Phase 0 不预留墓碑/版本/设备/outbox，Phase 7 再补将无法回溯历史且已删记录无从得知 |
| R-5 | 中 | 两端硬件密钥库不互通（iOS Keychain/Secure Enclave vs Windows DPAPI/CNG），跨设备 E2EE 必须由用户恢复密钥经 envelope 加密统一封装；密钥丢失 = 数据不可恢复 |
| R-6 | 中 | `fingerprint.py` HMAC 密钥从 `Settings.api_token` 派生，轮换会令既有指纹失效；同步/设备密钥必须与之解耦 |
| R-7 | 中 | Windows 若改纯 TS/Node，003-B1 的 ORM 写入闸门须有 TS 等价实现，否则同步 op 落库绕过安全边界 |
| R-8 | 中 | 凭证规则为固定正则 + 精确密钥匹配，自定义格式/编码/拼接/自然语言口令/多模态可漏报；出站保护（003-E）未实现 |
| R-9 | 中 | **四层版本号语义无关**（App `user_version`=6 / JME 代码态 v6 / JME 生产 v5 / 导出文档 5），`SUPPORTED_SCHEMA_VERSION=5` 只是导出标签、`_validate()` 无版本/`format` 门禁；同步载荷必须自带独立 `sync_protocol_version` 与 `min_compatible_app` |
| R-10 | 中 | 真机与自动化差异：Jest 418 / pytest 305 只证明代码行为符合设计，不等于真机/安全验收通过 |
| R-11 | 低 | 中文 FTS5 默认 unicode61 对 CJK 连续汉字当单 token，需 trigram 或应用层分词；**trigram 可用性已查证关闭**（SDK 58 = SQLite 3.53.3 ≥ 3.34），仅需 Phase 3 运行时断言 |
| R-12 | 低 | 引入 `device_id` 与同步会翻转 V1「不采集设备标识」「不使用 iCloud 同步」两条隐私立场，须用户确认并更新隐私说明 |
| R-13 | 高 | **审查对象是工作区现状而非提交基线**：HEAD 停在 `bd3361b feat(JME-5)`，JME 接线 / Persona / Provider / v003–v006 / 003-B1 四个新模块全部未提交未跟踪；做架构决策前须先固化 git 基线 |
| R-14 | 高 | **JSON 导出不是全量备份**：v6 新建 8 张表（安全事件 3 + 003-C 预留 5）与 `source_candidate_id` 等列全部不在导出范围，候选队列、BLOCK 审计、UNKNOWN 审批账本会丢失；全量恢复只能走 snapshot + op 重放，唯一整机保护是 `backup.py` 的 SQLite 在线备份 |
| R-15 | 中 | **规则集一致性**：TS 与 Python 两侧凭证 BLOCK / 递归 metadata 扫描语义、`ruleset_version` 必须一致，否则同一记忆一端被 BLOCK、另一端放行；Windows 纯 TS 时须重写等价写入闸门 |
| R-16 | 中 | **Phase 0 未预留墓碑/版本/outbox**：V1 硬删除无墓碑，若等 Phase 7 才补，Phase 0–6 历史变更无法回溯补录，需不可逆数据迁移 |
| R-17 | 中 | **两端密钥库不互通**（iOS Keychain/Secure Enclave vs Windows DPAPI/CNG），跨设备 E2EE 必须由用户恢复密钥经 envelope 封装；密钥丢失 = 数据不可恢复 |
| R-18 | 低 | **FTS5 两路分词不同**（App trigram / JME unicode61 + search_text），不能混用同一索引定义；trigram 可用性已查证（3.53.3），但两路索引定义仍须隔离 |
| R-20 | 高 | **SQLCipher 静默失效**：二进制未含 SQLCipher 时 `PRAGMA key` 不生效且不抛错，数据库以明文保存；必须 `PRAGMA cipher_version` 断言 + fail-closed |
| R-21 | 高 | **expo-sqlite 不适用 Windows**：官方平台不含 Windows/react-native-windows，`enableFTS`/`withSQLiteVecExtension` 仅 Android/iOS，Web WASM 默认无 FTS 与扩展；Windows 须原生 SQLite + `vec0.dll`/USearch，否则 Phase 1 技术验证不成立 |
| R-19 | 中 | **expo-crypto AES-GCM 的 iOS↔Windows 字节级互操作未做工程验证**：官方给出显式 `AESSealedData`（IV 12B + ciphertext + tag 16B）与拆组 API，但既未承诺也未否认跨实现互操作；须在 Phase 7 做两端往返验证，不通过则改用显式线格式 + `@noble/ciphers` |

### 24.3 未查证 / 存疑（不得写成事实）

- DPLA §3.3.1(B) 逐字原文仅二手引用；Python 内嵌解释器上架的审核边界无 Apple 明文保证。
- `expo-background-fetch` 是否官方弃用；macOS 系统 SQLite 是否默认关 FTS5。（**trigram 可用性存疑项已关闭**：SDK 58 = SQLite 3.53.3 ≥ 3.34，统一采用 `tokenize='trigram'`；CHANGELOG 未逐字出现 trigram，故保留 Phase 3 运行时断言。）
- FastEmbed Python 包在 iOS 进程内的官方支持（未查到）；Qdrant Edge（Beta）生产就绪度。
- iCloud Drive Windows 占位符/冲突副本/延迟细节多来自厂商文档与社区报告，Apple 未逐条官方确认。
- `react-native-web` → Electron/Tauri 与 `react-native-windows` 两条 Windows UI 路线的实际代码复用率未做技术验证。
- **已关闭（证据链闭合）**：`expo-sqlite` 内置 SQLite 版本及 trigram 可用性（CHANGELOG 3.53.3 + SQLite 3.34.0 发布日志逐字「Enhanced FTS5 to support trigram indexes.」+ FTS5 官方文档）。仍待工程验证：运行时 `tokenize='trigram'` 建表断言、Windows 侧原生 SQLite + `vec0.dll` 可用性、`PRAGMA cipher_version` fail-closed 断言、expo-crypto iOS↔Windows 字节级往返。
- `expo-background-fetch` 是否官方弃用；macOS 系统 SQLite 是否默认关 FTS5。（**trigram 可用性存疑项已关闭**：SDK 58 = SQLite 3.53.3 ≥ 3.34，统一采用 `tokenize='trigram'`；CHANGELOG 未逐字出现 trigram，故保留 Phase 3 运行时断言。）
- iCloud Drive Windows 的「同名并发写产生数字后缀冲突副本、不合并、不提示」「同步延迟分钟级」「文件长期 pending 且无通知」多来自厂商文档与社区报告（Obsidian 官方帮助 `obsidian.md/help/sync-notes` 为一手警告、论坛帖为社区长帖），**Apple 未逐条官方确认**（证据等级：厂商/社区报告，非官方明文）；已在 §11.3 单独标注。已查证的官方明文仅限：Delete 传播删除、Free up space 仅清本地、状态图标与 <1MB 自动下载、iCloud for Windows 15 需 Windows 11。
- **iOS 上 expo-background-task 能否被 iCloud Drive 目录变化唤醒**：基于官方事实的推断是「不能」——BackgroundTask 是周期/机会性任务，非文件变更事件触发器；iCloud 文件发现官方机制为 `NSMetadataQuery`（App 生命周期内）。未做专项深挖，若需 Apple 官方原文可指派补查。iOS 后台 A/B/C 三类数值已按 §9.2 分列，平台约束只采用 A（Expo 官方）。
- **expo-crypto AES-GCM 的 iOS↔Windows 字节级互操作性未做工程验证**：官方给出显式 `AESSealedData` 格式与拆组 API，但既未承诺也未否认跨实现互操作；必须做两端往返验证，列为 Phase 7 验收项。
- Apple `NSFileCoordinator` 强制要求的一手来源为 `developer.apple.com/library/archive/documentation/FileManagement/Conceptual/FileSystemProgrammingGuide/iCloud/iCloud.html`（Apple Design Guide，页面存在但非逐字重载）；`NSMetadataQuery` / `startDownloadingUbiquitousItem` 细节来自 `developer.apple.com/documentation/foundation/nsfilemanager/1410377-startdownloadingubiquitousitem` 等官方文档族。

## 25. 修改文件清单

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `D:\JarvisAI\deliverables\reports\JarvisAI-Memory-2-Architecture-Audit.md` | **本轮唯一新增** | 本报告 |

**业务代码修改数量：0**。未修改任何 `.ts/.tsx/.py/.json/.sql/.ps1` 业务文件、未修改数据库、未执行迁移、未改配置/Provider/Token/预算/Persona/历史记忆、未启停服务、未删除任何文件、未执行任何 Git 写操作（含 `git add` / `commit` / `reset` / `checkout` / `clean` / `push` / `rebase`）。

## 26. 测试与验证结果

**本轮未执行任何测试、构建、迁移或探针**（任务性质为只读审查，且明确要求「如需执行测试必须先确认不会连接或修改生产数据库」）。以下全部为【历史报告记录，本轮未复跑】：

| 项目 | 历史记录 |
| --- | --- |
| 主 App Jest 全量 | 418 passed / 4 skipped（4 skipped = `tests/integration/jmeHttp.test.js` 依赖 `JME_TEST_TOKEN`） |
| JME pytest 全量（003-B1 后） | 305 passed / 0 failed / 0 skipped（基线 266 + 新增 39）；compileall OK |
| 003-B1 专项 | `test_security_fix_b1.py` 39 passed；`test_security_gate.py` 36 passed |
| 真实 HTTP 集成 | 隔离服务副本 `127.0.0.1:8778` 4/4 PASS |
| 真实第三方模型 API 调用 | **0 次** |
| 真机 | 唯一通过：T1.4 iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.5，16/16；JME-6 与 T1.5–T1.8 真机验收**未执行** |
| 生产库 | `schema_migrations = [(1,),(2,),(3,),(4,),(5,)]`，仍 v5 |
| Git（只读） | 分支 `main`，HEAD `bd3361b feat(JME-5)`；审查当时 ` M 38` / `?? 150` / `D  2`，**本报告落盘后 `?? 151`**；暂存区仅 `D JarvisAI.zip`、`D jme/data/jme-server.err`；本轮未执行任何 Git 写操作 |
| 安全验收 | 003-B1 报告结论：**未通过（需独立复审）** |

**独立审查 Agent 执行结果**（本轮真实执行）：5 个子代理并行完成代码事实盘点、测试与验证状态盘点、跨平台事实查证、同步架构设计、核心架构设计；主 Agent 完成路径真实性复核与整合。均为只读，未写业务文件。

## 27. 检查范围与实际执行内容对照（交付自检）

| 交付要求 | 本报告章节 |
| --- | --- |
| 1 任务目标 | §1 |
| 2 检查范围 | §2 |
| 3 实际执行内容 | §3、§26 |
| 4 检查过的关键文件 | §4 |
| 5 当前工程实际架构 | §5 |
| 6 JME-1 至 JME-6 盘点 | §6 |
| 7 003-B1 盘点 | §7 |
| 8 KEEP/SIMPLIFY/REFACTOR/RETIRE | §8 |
| 9 本地记忆引擎设计 | §9 |
| 10 跨平台技术路线比较 | §9.3 |
| 11 跨设备同步协议设计 | §10 |
| 12 iCloud Drive 技术评估 | §11 |
| 13 Windows 完整运行方案 | §12 |
| 14 自我反省系统设计 | §13 |
| 15 知识图谱设计 | §14 |
| 16 记忆自主整理与巩固 | §15 |
| 17 记忆生命周期和权限治理 | §16 |
| 18 检索与上下文优化 | §17 |
| 19 安全边界调整建议 | §18 |
| 20 003 系列重新规划 | §19 |
| 21 总体架构图 | §20（另 §10.7 同步、§13.6 反省、§14.4 图谱、§16 生命周期，共 6 张 Mermaid） |
| 22 分阶段开发路线 | §21 |
| 23 每阶段验收标准 | §21 表内「验收标准」列 |
| 24 未完成事项 | §24.1 |
| 25 技术风险 | §24.2、§24.3 |
| 26 最终推荐方案 | §23 |
| 27 修改文件清单 | §25 |
| 28 测试与验证结果 | §26 |
| 29 实际报告保存路径 | 文首 + §28 |

## 28. 实际报告保存路径

`D:\JarvisAI\deliverables\reports\JarvisAI-Memory-2-Architecture-Audit.md`

---

**完成状态**：本次只完成全面架构审查与设计；未实施任何代码修改、未执行生产数据库迁移、未改变当前正常运行的 JarvisAI。所有推荐方案均标注【架构推演·未批准】，等待用户与 ChatGPT 共同审核。
