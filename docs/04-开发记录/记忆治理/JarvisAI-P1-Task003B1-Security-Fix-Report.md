# JarvisAI P1 · 任务 003-B1 JME 服务端安全缺陷修复报告

- 报告状态：**代码修复完成；自动化测试与临时库探针真实执行；安全验收未通过（需独立复审）；生产数据库迁移未执行**
- 日期：2026-11-11
- 项目：`D:\JarvisAI`；JME 服务端：`D:\JarvisAI\jme`
- 前置阶段：003-B（实施完成、定向审查发现 2 项 P0 / 4 项 P1 / 2 项 P2）
- 实施依据：003-B 独立定向审查结论 + `JarvisAI-P1-Task003A4-Final-Architecture-Closure.md`
- 既定决策：D1 AUTO_SAVE 首次上线默认关闭；D2 允许修改 JME Python 服务端；D3 凭证永久 BLOCK；D4 用户与 ChatGPT 保留架构、实施与阶段验收决策权
- 报告实际保存路径：`D:\JarvisAI\deliverables\reports\JarvisAI-P1-Task003B1-Security-Fix-Report.md`

---

## 1. 任务目标

针对 003-B 独立定向审查发现的问题修复 JME 服务端安全缺陷：凭证写入绕过、客户端标识字段绕过、授权审计不真实、审批 TOCTOU、统计口径失真、v6 迁移部分失败恢复，以及 P2 级残余问题。原则是：凭证永久 BLOCK、所有正式记忆写入路径强制扫描、客户端输入一律不可信、未验证授权不得记为 PASSED、审批检查与写入绑定、迁移可失败恢复、不自动审批、不修改历史正式记忆、不提前实现 003-C、不执行生产迁移。

---

## 2. 实际执行内容

1. 静态侦察：`DatabaseManager.settings` 可直接取得现有服务端秘密；`main.py:101-139` 全部业务路由已挂共享 Token 依赖；全仓库检索 `MemoryRecord(` / `session.add(` / `metadata_json=` / `assert_writable` / `authorization_verification_result` / `actor_label` / v6 DDL。
2. 实现递归 metadata 扫描 + 结构化失败 fail-closed + 精确实时密钥匹配，并在 ORM `before_insert` / `before_update` 建立最底层写入闸门。
3. Schema 层拦截客户端可控标识字段，事件 Repository 层二次防御。
4. 授权审计改为 NOT_VERIFIED、禁止任何路径写入 PASSED、拆分客户端 claim 与服务端身份。
5. 新增 HMAC-SHA256 内容指纹模块；审批事务内重读候选、重算指纹、重扫凭证、条件 UPDATE 绑定 version + fingerprint。
6. 重定义统计口径，补齐 LOW_VALUE / EMPTY / DUPLICATE 事件与互斥公式，统一 `/extraction/stats` 词汇。
7. v6 迁移加 `IF NOT EXISTS`、部分对象自动收敛、文件头事务说明修正。
8. P2：`api_token` 类别与精确匹配规则对齐、导入整行扫描、事件字段扫描、recover 显式鉴权、启动自动恢复评估。
9. 新增 39 项专项测试，改写 003-B 的 2 个测试夹具以适配新安全语义；跑全量 pytest、compileall、HTTP 行为测试、临时 SQLite 探针。
10. 生成报告。

**未执行**：生产数据库迁移、生产库写入、服务启停、Git 写操作、主 App 修改、003-C/003-D/003-E 实现、真机验证。

---

## 3. 修改文件清单

### 3.1 本轮修改（13 个业务代码/配置文件，全部在 `jme/` 下）

| 文件 | 修改内容 |
| --- | --- |
| `jme/app/core/sensitive.py` | `CREDENTIAL_CATEGORIES` 增 `unsafe_metadata`；明确 `api_token` 由精确匹配而非正则产生 |
| `jme/app/core/security_gate.py` | 新增 `iter_metadata_strings()`（递归、深度/节点/循环/未知类型 fail-closed）、`assert_writable()` 支持 `metadata` / `metadata_text` / `exact_tokens` / `field`、`assert_safe_text()`、`assert_safe_identifier()`、`validate_client_value()`、`AUTH_*` 常量、`UnsafeMetadataError` |
| `jme/app/database/models.py` | 新增 `_scan_persisted_text()` + `_register_write_gate()`，为 `MemoryRecord` / `MemoryCandidate` 注册 ORM `before_insert` / `before_update` 闸门（UPDATE 只扫实际变更列） |
| `jme/app/database/migrations.py` | 文件头事务说明修正；8 个 v6 `CREATE TABLE` 加 `IF NOT EXISTS`；`approval_events` 增 4 列；`_V6_OBJECT_NAMES` / `_v6_partial_objects()`；`apply_pending()` 部分状态自动收敛；默认值改 `NOT_VERIFIED` |
| `jme/app/repositories/security_event_repository.py` | 事件写入前 `assert_safe_identifier()`；`prepare_approval_event()` 改 NOT_VERIFIED + claim/身份分列；`set_approval_result()` 硬禁止 PASSED；`outcome_totals()` 改为与 OutcomeCounts 一致口径 |
| `jme/app/services/approval_service.py` | `_exact_tokens()` / `_fingerprint()`；`_load_and_verify()` 加 G2 完整扫描 + 指纹校验；`_commit_atomic()` 事务内重读候选、重算指纹、G3 重扫、用当前行写入、条件 UPDATE 绑定 fingerprint；`_confirm()` 改 `AUTH_NOT_VERIFIED` |
| `jme/app/services/extraction/engine.py` | 逐单元统计；全文凭证扫描含精确密钥；LOW_VALUE/EMPTY 事件；候选写入 HMAC 指纹；`_persist_candidates()` 返回逐单元结果；`_record_extraction_event()`；`review()` 明确 actor 为未验证 claim |
| `jme/app/services/extraction/local.py` | 新增 `ExtractionUnit`（含原文偏移）与 `extract_units_with_security()`；`extract_locally_with_security()` 改为兼容包装 |
| `jme/app/services/memory_service.py` | `_exact_tokens()`；`create()` / `update()` 扫描结构化 metadata + 序列化串 + 精确密钥 |
| `jme/app/services/migration_service.py` | `scan_import_row()` 整行扫描；memories 与 5 个生命周期导入循环全部加凭证拒绝；`skipped_credentials` 计数 |
| `jme/app/schemas/extraction.py` | `ExtractRequest` / `CandidateReviewRequest` 客户端字段 `validate_client_value()`；`OutcomeCounts` 增 `low_value` / `empty` 并重写互斥公式注释 |
| `jme/app/schemas/memory.py` | `MemoryCreate` / `MemoryUpdate` 的 `metadata` / `source_id` / `expires_at` 加 schema 层递归扫描 |
| `jme/app/api/routes/extraction.py` | `require_recovery_authorization()` 显式鉴权；approve 路由注释明确 actor 仅为 claim |

### 3.2 本轮新增（3 个）

| 文件 | 内容 |
| --- | --- |
| `jme/app/core/fingerprint.py` | HMAC 指纹模块 |
| `jme/tests/test_security_fix_b1.py` | 39 项专项测试 |
| `deliverables/reports/JarvisAI-P1-Task003B1-Security-Fix-Report.md` | 本报告 |

### 3.3 测试文件改写（第 14 个修改文件）

- `jme/tests/test_security_gate.py`：`test_block_cannot_be_bypassed_by_any_authorization` 的脏候选改用原生 SQL 插入（模拟 ORM 闸门之外的历史脏数据，验证审批 G2 仍拦）；`test_process_crash_recovery_from_persisted_intent` 改用 `_load_and_verify()` 生成含真实 HMAC 指纹的 snapshot。**未删除测试、未跳过、未放宽断言**，36 项仍全通过。

**合计：14 个已存在文件被修改（13 个业务代码/配置 + 1 个测试），3 个新文件，共 17 个文件。**

### 3.4 边界声明

- 主 App（`app/`、`src/`、根 `tests/`）本轮零修改。`git diff --name-only` 中这些路径的 ` M` 是任务开始前既有的历史未提交工作区状态。
- 未修改 `.env` / Token 文件 / `config.py` 的密钥读取逻辑 / 模型 Provider / 预算配置；未输出或记录任何真实凭证。
- 未执行 `git add` / `commit` / `reset` / `checkout` / `clean` / `stash` / `rebase`；暂存区仍只有两个历史删除项 `D JarvisAI.zip`、`D jme/data/jme-server.err`。
- 生产库只读复核：`schema_migrations = [(1,),(2,),(3,),(4,),(5,)]`，**仍为 v5，未执行 v6 迁移**。
- 报告生成前 `git status --short`：` M 38` / `?? 148` / `D  2`；本报告落盘后 `?? 149`。

---

## 4. 每项问题的修复结果

| 编号 | 问题 | 修复结果 |
| --- | --- | --- |
| P0-1 | metadata 凭证绕过 create / update / HTTP | **已修复**。`assert_writable()` 递归遍历 dict 键与值、list/tuple/set、bytes、多层嵌套；未知类型/循环/超深/超大 → `UnsafeMetadataError` fail-closed；同时扫描序列化后的整串，防拼接。服务层 `create/update`、导入路径、审批事务内、ORM 闸门四处覆盖 |
| P0-2 | message_id / turn_id 凭证落库 | **已修复**。`ExtractRequest` 在 pydantic 校验阶段拒绝（`422`），事件 Repository 写入前二次防御。未使用字符白名单代替凭证检测；`assert_safe_identifier()` 用强形状规则避免服务端派生标识误报 |
| P1-1 | `authorization_verification_result="PASSED"` 硬编码 | **已修复**。全部写入点改为 `NOT_VERIFIED`；`set_approval_result()` 显式禁止写入 PASSED；`transaction_result` / `operation_result` / `authorization_verification_result` 三字段语义分离 |
| P1-2 | 客户端 actor 不可信 | **已修复**。`approval_events` 增 `client_actor_claim` / `authentication_level` / `device_id` / `interaction_id`（后两者留 NULL）；`actor_label` 由服务端写固定值 `shared-api-token:human-identity-not-verified`；`decided_by` 服务端固定 `server:user-approval` |
| P1-2(TOCTOU) | G2 扫描与写入跨 Session | **已修复**。事务内重读候选、重算 HMAC 指纹与 snapshot 比对、G3 重扫、用**当前行**内容写记忆、条件 UPDATE 绑定 `status + decision_version + content_fingerprint` |
| P1-3 | `ignored` 恒 0 / 低价值未统计 | **已修复**。保留每个处理单元，写 LOW_VALUE / EMPTY / DUPLICATE 事件；`processed_units` 为真实单元数；互斥公式见 §10 |
| P1-4 | v6 部分 DDL 残留后重试失败 | **已修复**。`IF NOT EXISTS` + `_v6_partial_objects()` 自动收敛（只 DROP/重建 v6 自建对象，不动历史行）+ `_column_already_present()`；文件头事务说明与实际一致 |
| P2-1 | `api_token` 类别与规则不一致 | **已修复**。`scan_credentials(exact_tokens=)` 精确匹配实时密钥并产生 `api_token` 命中；redact 替换不再等于安全 |
| P2-4 | import metadata 未扫描 | **已修复**。`scan_import_row()` 扫描整行 + 嵌套 metadata + 序列化串 + 精确密钥，命中跳过并记 `skipped_credentials` |
| P2-5 | 事件表持久化客户端凭证 | **已修复**。三个事件表的写入方法在 INSERT 前扫描标识字段，命中即拒绝、不建事件行 |
| P2-6 | recover 无显式鉴权 | **已修复**。新增 `require_recovery_authorization()`，实测匿名 401 / 带 Token 200 |
| P2-7 | 启动时 UNKNOWN 自动恢复 | **评估后未实现**（详见 §15）。当前只有受鉴权的手动 `POST /approval/recover`；`recover_unknown()` 幂等、只读回读、不创建记忆 |
| P2-8 | 其它写入入口 | **已检查**。静态检索覆盖 3 个 `MemoryRecord(`、4 个 `memory_repo.create`、17 处 `metadata_json=`；ORM 闸门覆盖所有 ORM 路径，服务层闸门覆盖导入/生命周期路径 |

---

## 5. 修复前后的行为差异（真实输出对比）

**修复前**：003-B 定向审查临时库探针（上一轮真实输出）

```
A_create_metadata_credential_persisted: True
B_update_metadata_credential_persisted: True
C_client_message_id_stored_in_candidate_meta: True
C_content_fingerprint_all_null: True
D_api_token_rule_present_in_module: False
E_segment_count: 3 processed_units_reported: 0 ignored_reported: 0 extraction_events_written: 0
G_approval_event_row: [('totally-forged-actor', 'PASSED', 'COMMITTED', 'SUCCEEDED', '')]
H_partial_migration_retry: FAILED -> table block_events already exists
HTTP_create_with_credential_in_metadata_status: 201
```

**修复后**：本轮临时库探针（真实输出，见 §13）

```
P0-1_create_metadata_status: 422 | credential_in_db: False
P0-1_update_metadata_status: 422 | credential_in_db: False
P0-2_message_id_status: 422 | credential_in_db: False
P0-2_turn_id_status: 422 | credential_in_db: False
P0-2_event_rows_after_reject: 0 0
P1-3_low_value: processed_units=3, low_value=3, ignored=3, extracted=0, blocked=0
P1-3_LOW_VALUE_events: 3
P1-2_fingerprint_is_hmac_hex: True | differs_from_plain_sha256: True
P1-1_approval_event: [('shared-api-token:human-identity-not-verified', 'forged-claim',
                       'API_TOKEN_SHARED', 'NOT_VERIFIED', 'COMMITTED', 'SUCCEEDED')]
P2-6_recover_anonymous: 401 | recover_authorized: 200
P1-3_stats_keys_present: True
P1-4_partial_migration_retry: OK | block_events_columns_ok: True
FINAL_any_credential_persisted: False
```

---

## 6. 凭证扫描覆盖的全部写入入口

| # | 入口 | 位置 | 闸门 |
| --- | --- | --- | --- |
| W1 | `POST /api/v1/memories` 直接建记忆 | `MemoryService.create()` | schema 层 + `assert_writable()` + ORM `before_insert` |
| W2 | `PATCH /api/v1/memories/{id}` 改内容/摘要/metadata | `MemoryService.update()` | schema 层 + `assert_writable()` + ORM `before_update`（只扫变更列） |
| W3 | `POST /api/v1/memories/extract` 建候选 | `ExtractionEngine._persist_candidates()` | 全文前置 BLOCK + per-unit flags + G1 `classify_candidate()` + ORM `before_insert` |
| W4 | `POST /candidates/{id}/approve` 建正式记忆 | `ApprovalService._commit_atomic()` | G2（读事务）+ G3（写事务内重扫）+ 条件 UPDATE + ORM `before_insert` |
| W5 | 初始导入 `initial_import.py` | `MemoryService.create()` | 同 W1 |
| W6 | 生命周期 summary confirm / merge confirm | `LifecycleService` → `MemoryService.create()` | 同 W1 |
| W7 | JSON 导入 `MigrationService.import_document()` memories | `scan_import_row()` + `MemoryRepository.create()` | 整行扫描 + ORM `before_insert` |
| W8 | JSON 导入 5 张生命周期表 | `MigrationService` 各导入循环 | `scan_import_row(row)` 逐行拒绝 |
| W9 | 任何 ORM 直接 `session.add(MemoryRecord/MemoryCandidate)` | `models._scan_persisted_text()` | `before_insert` / `before_update` 最终兜底 |
| E1 | `block_events` / `extraction_events` / `approval_events` | `SecurityEventRepository` | `assert_safe_identifier()` 在 INSERT 前 |
| E2 | 客户端标识字段 | `ExtractRequest` / `CandidateReviewRequest` / `MemoryCreate` / `MemoryUpdate` | `validate_client_value()` 在 pydantic 校验阶段 |

原生 SQL `INSERT`（测试中用于模拟历史脏数据）不触发 ORM 事件，但审批路径的 G2/G3 与读取侧扫描仍会拒绝其被写入正式记忆。

---

## 7. 授权审计字段语义

| 字段 | 权威方 | 003-B1 取值 | 含义 |
| --- | --- | --- | --- |
| `actor_label` | 服务端 | `shared-api-token:human-identity-not-verified` | 认证主体标签，明确不是真人身份 |
| `client_actor_claim` | 客户端（不可信） | 原样保存并扫描 | 客户端自报的声明，仅作线索 |
| `authentication_level` | 服务端 | `API_TOKEN_SHARED` | 身份验证等级：共享 Token 只证明客户端 |
| `device_id` / `interaction_id` | 003-C 预留 | `NULL` | 本阶段不伪造设备或交互身份 |
| `authorization_verification_result` | 服务端 | `NOT_VERIFIED` | 未执行任何真实授权验证；`PASSED` 被硬禁止 |
| `transaction_result` | 服务端 | `COMMITTED` / `ROLLED_BACK` / `UNKNOWN` | 数据库事务结果，与授权无关 |
| `operation_result` | 服务端 | `SUCCEEDED` / `FAILED` / `INDETERMINATE` | 业务操作结果 |
| `decided_by` | 服务端 | `server:user-approval` | 服务端写入，客户端不可指定 |

`COMMITTED + SUCCEEDED` 只表示「记忆写入事务成功」，**不表示真人已授权**。

---

## 8. TOCTOU 修复说明

1. `_load_and_verify()`（独立读事务）：检查 PENDING 状态、`SCANNED`、G2 完整凭证扫描、PII 双授权要求、以及**存储指纹与当前内容重算指纹一致**（不一致 → `stale_content_fingerprint`，不批准）。
2. `_prepare_intent()`（独立事务）：先落 UNKNOWN 恢复意图，`idempotency_key` 绑定 HMAC 指纹。
3. `_commit_atomic()`（单一写事务）：**重新读取候选** → 校验状态/版本 → 用当前行重算指纹并与 snapshot 比对 → G3 对当前行重扫凭证 → 条件 UPDATE 带 `status IN (...) AND decision_version=:v AND content_fingerprint=:fp` → 用**当前行**内容构造 `MemoryRecord` → ORM `before_insert` 再扫一次。
4. 任何校验失败都不创建正式记忆；条件 UPDATE `rowcount != 1` 或唯一索引冲突由 `uq_memory_records_candidate` / `uq_approval_success` 兜底；commit 异常保持 UNKNOWN，交 `recover_unknown()` 回读收敛。
5. 并发实测：`test_concurrent_approval_stays_idempotent_and_not_verified` 两线程并发只有一个成功，正式记忆 1 条。

---

## 9. HMAC 指纹与密钥管理方案

- 新模块 `jme/app/core/fingerprint.py`：`derive_fingerprint_key()` 从**现有** `Settings.api_token` 用固定域分隔标签 `jme/content-fingerprint/v1` 派生子密钥（`hmac.new(secret, context, sha256)`）；`content_fingerprint()` 对 `KEY_SCHEME + decision_version + content + summary + metadata_json` 做 HMAC-SHA256，输出 64 位 hex。
- **不是普通 SHA256**；实测 `fp != sha256(content)`，同内容稳定、内容或 metadata 变化即变化。
- 密钥不硬编码、不写入 SQLite / Git / 日志 / API 响应；只在进程内存。缺失或为空 → `FingerprintKeyError`，**fail-closed**（不降级为普通摘要、不临时随机生成）。
- 候选落库时写入 `content_fingerprint`，`ApprovalService` 在读取与写入两次重算比对；内容或 metadata 被改动 → 旧审批依据失效。
- **未新增任何配置文件、环境变量、密钥文件、轮换逻辑或部署步骤**；未覆盖或改写用户现有 Token 文件。这是对已配置密钥材料的复用，不是新的密钥存储架构。
- **待用户与 ChatGPT 确认（003-C 前置）**：是否改为独立密钥（独立于 API Token）、`key_version` 轮换、历史指纹验证、多进程/NAS 一致性、密钥丢失与泄漏应急。当前方案下轮换 `api_token` 会使既有候选指纹全部失效（见 §15 风险 R-3）。
- 本阶段**未实现** Grant 签名、nonce 消费、设备配对。

---

## 10. 统计公式与示例

一个处理单元 = local 模式下一个会话分段，或 llm 模式下一条 LLM 抽取项。每个单元恰好归入一个互斥结果：

```
processed_units = blocked + duplicate_rejected + low_value + empty
                + pending_manual + pending_pii_dual + conflict_pending
extracted       = pending_manual + pending_pii_dual + conflict_pending
ignored         = low_value + empty            （派生视图，不参与求和）
```

- `extracted` 是**实际创建的候选行数**，不是处理单元数；`duplicate_rejected` 只写事件，不计入 `extracted`。
- `counts` 三键保持兼容：`PENDING` = 待审批候选数，`APPROVED` = 0，`REJECTED` = 0。
- `auto_saved` / `manually_approved` / `user_rejected` 在单次 `/extract` 恒为 0（最终业务结果不属于提取阶段），累计值由 `/extraction/stats` 提供。
- 事件记录规则：BLOCK → `block_events`（仅脱敏元数据）；DUPLICATE / LOW_VALUE / EMPTY → `extraction_events`；CONFLICT 是候选状态（`conflicts_with`），由 `/extraction/stats` 的 `conflict_total` 从候选表统计，不写成拒绝事件。
- 示例（真实探针）：3 段全低价值 → `processed_units=3, low_value=3, ignored=3, extracted=0`，写 3 条 `LOW_VALUE` 事件。
- 示例（混合）：4 段 → `blocked=1 + low_value=2 + duplicate_rejected=1 = processed_units=4`。
- 同一请求重复提交：第二次按 DUPLICATE 计，`extracted=0`，事件幂等键含单元序号，事件表只新增 1 行。

---

## 11. v6 迁移失败恢复验证过程

- 结构变更：`approval_events` 增 `client_actor_claim` / `authentication_level` / `device_id` / `interaction_id`；8 个 `CREATE TABLE` 加 `IF NOT EXISTS`；`authorization_verification_result` 默认值改 `NOT_VERIFIED`。
- `apply_pending()` 检测到「version 6 未标记但存在任一 v6 对象」时，先执行 `MIGRATION_V6_ROLLBACK_SQL`（只 DROP v6 自建表/索引 + 删 version 标记），再在同一个事务里重跑 v6；`ALTER TABLE ADD COLUMN` 由 `_column_already_present()` 逐个跳过。历史 `memory_records` / `memory_candidates` 行与 ALTER 列一律不动。
- **临时库场景（全部通过）**：
  1. 部分表残留（version 标记丢失）→ 重迁移成功；
  2. 残缺同名表（`block_events` 只有一列）→ 收敛后重建为完整列，`hit_length` / `category` 存在；
  3. 部分列已添加 → ALTER 幂等跳过；
  4. 索引残留 → `DROP` 后重建，`uq_block_events_turn` / `uq_memory_records_candidate` 存在；
  5. `rollback_v6()` 后重新 `apply_pending()` → 成功，预置的 1 条历史正式记忆与 1 条 `LEGACY_UNSCANNED` 历史候选仍存在，`source_candidate_id` 保持 NULL（未回填）。
- 文件头已改为「所有 pending migration 共享一个事务，失败整批回滚」，与实际实现一致。
- 所有实验只用 pytest `tmp_path` 与 `tempfile` 临时 SQLite；**未删除或重建任何现有数据库**。

---

## 12. HTTP 行为测试结果（FastAPI TestClient）

| 场景 | 结果 |
| --- | --- |
| create 带嵌套 metadata 凭证 | `422`，全库无该值 |
| update 替换 metadata 为凭证 | `422`，全库无该值 |
| import 带嵌套 metadata 凭证 | `200` + `skipped_credentials >= 1`，`imported_memories=0` |
| extract `message_id` 带凭证 | `422`，`block_events` / `extraction_events` 均 0 行，全库无该值 |
| extract `turn_id` 带凭证 | `422`，同上 |
| 伪造 actor + 伪造 grants | `200`（正常审批），审计行 claim 与服务端身份分离、`NOT_VERIFIED` |
| 注入 `authorization_verification_result=PASSED` | `422`（`extra: forbid`），DB 中 PASSED 计数 0 |
| 未授权 `POST /approval/recover` | `401`；带 Token `200` |
| `/extraction/stats` | 返回统一词汇字段，`auto_saved=0` |
| 凭证命中后数据库无敏感残留 | 10 张表/列组合扫描全部为 False |

---

## 13. 临时 SQLite 探针结果

完整输出见 §5「修复后」。要点：所有 P0 绕过返回 422 且数据库无凭证；低价值统计真实（3 段 → 3 条 LOW_VALUE 事件）；审批审计为 `NOT_VERIFIED`；部分迁移残缺表可恢复重建；`FINAL_any_credential_persisted: False`。探针使用 `tempfile.mkdtemp()` 建独立库，未连接生产库。

---

## 14. 测试命令与实际结果

```
# 新增专项测试
cd D:\JarvisAI\jme && .venv\Scripts\python.exe -m pytest tests/test_security_fix_b1.py -o addopts="" -q
→ 39 passed, 1 warning in 5.65s

# 003-B 既有安全测试（改写 2 个夹具后）
cd D:\JarvisAI\jme && .venv\Scripts\python.exe -m pytest tests/test_security_gate.py -o addopts="" -q
→ 36 passed, 1 warning in 6.29s

# 全量 JME pytest
cd D:\JarvisAI\jme && .venv\Scripts\python.exe -m pytest -o addopts="" -q
→ 305 passed, 1 warning in 302.04s (0:05:02)   [0 failed / 0 skipped]

# 静态语法检查
cd D:\JarvisAI\jme && .venv\Scripts\python.exe -m compileall -q app tests
→ compileall OK
```

- 基线（003-B）：266 passed；本轮新增 39 项 → 305 passed。
- 跳过测试：**0**；失败测试：**0**；未删除任何原有测试、未放宽断言、未跳过失败用例。
- 1 条 warning 为 `StarletteDeprecationWarning`（httpx/TestClient 依赖提示），与业务无关。
- 静态检索已在 §2 / §6 执行，覆盖所有要求的入口与字段。

---

## 15. 未完成事项与风险说明

### 未完成事项

1. **生产数据库 v6 迁移未执行**（生产库仍 v5）；按约束刻意不做。部署前需用户批准迁移与回滚预案。
2. **003-C Grant 授权系统未实现**：设备身份、授权签发、签名验证、nonce 防重放、撤销、PII 双授权均为设计预留；当前 PII 候选仍一律不可批准（fail-closed）。
3. **003-D App 授权 UI、003-E 模型出站保护未实现**：主聊天与 JME LLM 提取的出站凭证泄露风险本阶段未解决。
4. **启动时 UNKNOWN 自动恢复未实现**：评估结论 —— 目前只有受 Token 鉴权的手动端点；`recover_unknown()` 幂等、只读回读、不创建记忆，加自动恢复会改变启动行为且需在多进程/NAS 下保证幂等，属于架构决策，留待用户确认，不在本阶段擅自引入。
5. 真机验收、主 App 联调、历史正式记忆安全审计未执行。

### 风险

| ID | 级别 | 风险 |
| --- | --- | --- |
| R-1 | P0 | 规则集是固定正则 + 精确密钥匹配，**不能保证识别所有凭证**：自定义格式、编码、分段拼接、自然语言口令、多模态附件可漏报。`assert_safe_identifier()` 为降低服务端派生标识误报，排除了 `credential_assignment` / `generic_token` 两条「键名=值」规则；原始客户端字段仍由 schema 层全规则扫描，但派生组合值存在理论漏报面。 |
| R-2 | P1 | HMAC 密钥复用 `api_token` 派生；若未来改为独立密钥、启用轮换或多进程/NAS 部署，需先决策（§9）。当前方案下 Token 轮换会使全部既有候选指纹失效。 |
| R-3 | P1 | 审批事务内校验失败会留下 `UNKNOWN` 意图，需人工/端点 `recover_unknown()` 收敛；若运维不触发恢复，该候选保持阻断（安全但需运维动作）。 |
| R-4 | P1 | 原生 SQL 写入不触发 ORM 事件；本阶段依赖服务层/审批 G2-G3 兜底，若后续新增原生 SQL 写入路径必须同步接入闸门。 |
| R-5 | P2 | 共享 API Token 只认证客户端，不证明真人；`NOT_VERIFIED` 是如实标注，但**服务端仍无法证明真人点击批准**，必须等 003-C 设备签名与交互绑定。 |
| R-6 | P2 | 事件表 `hit_length` 保留命中长度（非内容/摘要），属最小可观测元数据；低熵凭证的长度信息仍是可推断的侧信道，按 A4「不保存原文/摘要/普通 SHA256」的边界保留。 |
| R-7 | P2 | `api_token` 精确匹配依赖 `Settings.api_token` 与 `llm_api_key` 在进程内可用；若部署中该值为空，精确匹配不生效（规则匹配仍生效），且指纹派生会 fail-closed。 |

**自动化通过 ≠ 安全验收通过**：305 项测试与临时库探针只证明本轮代码行为符合设计，不覆盖真机、生产数据、历史脏数据、并发持久化崩溃、跨进程密钥一致性。

---

## 16. 003-C 的前置条件

1. 用户与 ChatGPT 审核本报告与 003-B1 代码（尤其 §9 的密钥来源决策）。
2. 明确设备授权档位（A 目标档 iOS Secure Enclave / Android StrongBox + Development Build；B 软件私钥过渡档；C 共享 Token challenge 降级档），以及 Expo Go 限制下的短期选择。
3. 决策 HMAC/签名密钥生命周期：独立密钥、`key_version` 轮换、历史指纹验证、多进程/NAS 一致性、丢失与泄漏应急。
4. 冻结 `grants` / `device_registry` / `pairing_codes` / `secret_key_versions` 的最终结构与 `authorization_verification_result=PASSED` 的**真实**产生条件（替换本阶段的硬禁止）。
5. 定义 PII 双授权（`USER_APPROVAL` + `SENSITIVE_PII`）的签发、撤销、过期与组合校验，替换当前「一律不可批准」占位。
6. 完成 003-B2 独立复审；确认生产库 v6 迁移窗口与回滚预案。
7. 明确 `content_fingerprint` / `decision_version` 的递增与失效规则（当前 `decision_version` 恒为 1，内容变更靠指纹失配拒绝，尚无版本递增逻辑）。

---

## 17. 是否建议进入 003-B2 独立复审

**建议进入 003-B2 独立复审，且不建议直接放行 003-C。**

理由：本轮修复已完成并通过 305 项自动化测试与全部 HTTP/临时库探针，但存在需要独立复核的边界 —— R-1 规则漏报面、R-2 密钥来源属用户待决架构选择、R-5 服务端仍无法证明真人授权、004-C 前置条件 7 项未冻结、生产迁移与真机验收未执行。按 D4，架构与阶段验收决策权在用户与 ChatGPT；代码开发完成不等于安全验收通过。

建议 003-B2 复审重点：`assert_safe_identifier()` 的规则排除是否引入新的绕过面、ORM `before_update` 只扫变更列是否覆盖所有更新路径、HMAC 密钥复用是否符合部署约束、事件表幂等键在并发下是否仍唯一、以及生产库 v5→v6 迁移在真实数据上的演练。

---

## 18. 后续建议

1. 先做 003-B2 独立复审，再由用户决定是否批准生产 v6 迁移（须先在隔离副本演练）。
2. 复审通过后按 §16 冻结 7 项前置条件，再进入 003-C；003-C 必须替换本阶段所有 `NOT_VERIFIED` 占位与硬禁止 PASSED 的保护。
3. 003-E 出站保护需覆盖主聊天与 JME LLM 提取两条路径，不能用本阶段的「记忆写入闸门」代替。
4. 在 CI 中加入「新增 `MemoryRecord(` / `metadata_json=` / 事件表 INSERT 必须带闸门」的静态检查，防止后续调用方绕过。
5. 报告与代码均未执行任何 Git 写操作；提交清单与拆分方案仍按既有 A′ 审计结论由用户决定。

---

## 19. 实际报告保存路径

`D:\JarvisAI\deliverables\reports\JarvisAI-P1-Task003B1-Security-Fix-Report.md`

完成后停止：未进入 003-C、未迁移生产数据库、未提交 Git。
