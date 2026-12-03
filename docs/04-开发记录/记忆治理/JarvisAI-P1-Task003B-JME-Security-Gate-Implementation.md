# JarvisAI P1 · 任务 003-B JME 服务端智能记忆安全闸门实施报告

- 报告状态：**实际代码开发已完成；测试真实执行；生产数据库迁移未执行（等待审核）**
- 日期：2026-11-11
- 实施依据：`deliverables/reports/JarvisAI-P1-Task003A4-Final-Architecture-Closure.md`
- 项目：`D:\JarvisAI`；JME 服务端：`D:\JarvisAI\jme`
- 既定决策：D1 AUTO_SAVE 首次上线默认关闭；D2 允许并要求修改 JME Python 服务端；D3 凭证永久 BLOCK；D4 用户与 ChatGPT 保留架构、安全、数据与阶段验收决策权

---

## 1. 任务目标

在 JME 服务端实现智能记忆安全闸门：凭证永久 BLOCK、取消不安全的自动 APPROVED 写入、候选审批安全控制、正式记忆创建与审批原子化、防重复创建、UNKNOWN 事务恢复、数据库约束与历史兼容、审批事件审计、统一统计口径。范围限定 JME Python 服务端、服务端迁移、服务端测试与本报告；**不修改主 App**。

---

## 2. 实际实施内容

| # | 项目 | 落地位置 | 结果 |
| --- | --- | --- | --- |
| 1 | 凭证规则扩展（API Key / Token / 密码 / 验证码 / 私钥 / SSH 密钥 / DB 连接凭证 / PGP / 通用 token / 中文口令） | `jme/app/core/sensitive.py` | 已实现；区分 `CREDENTIAL_CATEGORIES` 与 `PII_CATEGORIES` |
| 2 | 统一写入闸门 | `jme/app/core/security_gate.py`（新增） | 已实现；`assert_writable()` 覆盖 create / update / direct import |
| 3 | 提取前置 BLOCK（原始文本全量扫描） | `engine.extract()` | 已实现；只写 `block_events`，不落原文/摘要/内容 hash |
| 4 | 取消自动 APPROVED 与自动写记忆 | `engine._persist_candidates()` | 已删除；提取永不创建 `memory_records` |
| 5 | 提取事件分离 | `extraction_events`（DUPLICATE / CONFLICT 等非候选事件）、`block_events`（仅 BLOCK） | 已实现；BLOCK 不进候选表、不进 extraction_events |
| 6 | 原子审批 | `jme/app/services/approval_service.py`（新增） | 已实现；候选状态更新 + 记忆创建 + 审计 + 事件关联同一 session/commit |
| 7 | UNKNOWN 恢复 | `ApprovalService.recover_unknown()` + `POST /approval/recover` | 已实现；独立回读真实库状态收敛 |
| 8 | 唯一约束与幂等 | v6 迁移部分唯一索引 + 条件 UPDATE | 已实现；数据库约束兜底 |
| 9 | v6 迁移 | `jme/app/database/migrations.py` | 已实现代码；**仅在测试临时库执行**，生产库仍 v5 |
| 10 | 统计口径 | `OutcomeCounts` + `/extract` 响应 + `/extraction/stats` | 已实现；互斥公式 |
| 11 | 接口 schema 收紧 | `schemas/extraction.py`、`api/routes/extraction.py` | 已实现；`extra: forbid`，不采信 actor/grants |
| 12 | 测试 | `jme/tests/test_security_gate.py` + 修订旧测试 | 36 项新增，全量 266 passed |

**未实施**（阶段边界，非遗漏）：主 App 与 App SQLite v7、设备密钥/Grant 签发验签（003-C）、主聊天与 JME LLM 提取的出站保护（003-E）、生产库 v6 迁移、真机验收。

---

## 3. 架构实现说明

### 3.1 数据流

```
POST /extract
  → 原始全文 scan_credentials()  ──命中──▶ block_events（仅 category/hit_length/随机 ID）
  → 逐段 pre-redaction 敏感 flags（凭证 + PII）
  → 剔除凭证单元；PII flags 随候选下传
  → _persist_candidates（单 session）
       凭证二次 G1 → block_events，不建候选
       重复       → extraction_events(DUPLICATE)，不建候选
       PII        → 候选 PENDING_AUTHORIZATION + required_grants_json
       冲突       → 候选 PENDING + conflicts_with
       普通       → 候选 PENDING
  → ExtractResponse: counts(3 键, APPROVED=0) + outcome_counts + block_events + extraction_events
  ★ 全程不写 memory_records

POST /candidates/{id}/approve
  → _load_and_verify：PENDING 检查 / LEGACY_UNSCANNED 阻断 / G2 凭证重扫 / PII 双授权检查
  → _prepare_intent：独立 session 提交 approval_events 草稿（UNKNOWN/INDETERMINATE）
  → _commit_atomic：单 session 内
       条件 UPDATE memory_candidates（status+version 双条件，rowcount=1）
       → MemoryRepository.create(MemoryRecord, source_candidate_id=cid)
       → memory_audit_logs(CREATE)
       → approval_events.memory_id 关联
  → _confirm：独立 session 回写 COMMITTED/SUCCEEDED
  → 异常：不改写 transaction_result，保留 UNKNOWN 交给 recover_unknown() 回读收敛
```

### 3.2 关键实现决策

- **不使用 `MemoryService.create()` 走审批路径**：该方法内部另开 session（`memory_service.py:149`），会造成两个独立提交。审批路径直接用 `MemoryRepository(session)` 复用同一 session。
- **不使用全局 `BEGIN IMMEDIATE`**：改用「候选状态条件 UPDATE + `uq_memory_records_candidate` 部分唯一索引 + `uq_approval_success` 唯一索引」三层数据库约束串行化并发写，避免全局锁影响只读事务。
- **commit 异常不断言回滚**：`connection.py:51-58` 的 `session()` 在 commit 抛错时会调用 rollback，但驱动可能已写入。恢复意图在**主事务之前的独立 session** 提交，因此崩溃后仍存在；收敛由 `recover_unknown()` 查询 `memory_records.source_candidate_id` 与候选状态判定。
- **凭证扫描用完整原文**：`segment_conversation()` 会按换行切分并 strip 首尾 `-`，多行 PEM 与含点 DB URI 在逐段扫描时会丢失形态，故 BLOCK 判定在完整原文上执行；逐段 flags 仅用于把 PII 类别传给候选。
- **UNIQUE 列全部 NOT NULL DEFAULT ''**：修正 A4 的 SQLite「NULL 互不相等」导致幂等失效问题。
- **`grants.candidate_id` 可空 + `ON DELETE SET NULL`；`approval_events.candidate_id` NOT NULL 且无该 FK**：修正 A4 的结构冲突。

---

## 4. 修改文件清单

### 4.1 本轮修改（12 个，全部在 `jme/` 下）

| 文件 | 修改内容 |
| --- | --- |
| `jme/app/core/sensitive.py` | 新增 7 类凭证规则、凭证/PII 分类常量与 `credential_categories()` / `pii_categories()`；调整规则顺序避免邮箱规则抢先占用 DB URI span |
| `jme/app/database/migrations.py` | 新增 `Migration(version=6)` 完整 DDL、`MIGRATION_V6_ROLLBACK_SQL`、`_column_already_present()` 幂等检测、`MigrationRunner.rollback_v6()` |
| `jme/app/database/models.py` | `MemoryRecord.source_candidate_id`；`MemoryCandidate` 的 10 个安全状态列 |
| `jme/app/schemas/extraction.py` | `CandidateStatus.PENDING_AUTHORIZATION`；`ExtractRequest` 增 message_id/turn_id/app_decision_reported；`CandidateResponse` 安全字段；`OutcomeCounts` / `BlockEventResponse` / `ExtractionEventResponse`；`CandidateReviewRequest` 改严格可选字段 |
| `jme/app/api/routes/extraction.py` | approve/reject 改用强 schema 且不采信 actor/grants；新增 `/block-events`、`/extraction-events`、`/extraction/stats`、`/approval/recover`；`/extraction/status` 暴露 `auto_save_enabled` |
| `jme/app/config.py` | 新增 `auto_save_enabled: bool = False`（D1）与 `JME_AUTO_SAVE_ENABLED` 读取 |
| `jme/app/services/extraction/engine.py` | 删除自动 APPROVED 与自动写记忆；前置 BLOCK；事件分离；新统计口径；`review()` 委托原子审批服务 |
| `jme/app/services/extraction/local.py` | 新增 `extract_locally_with_security()` 返回 pre-redaction flags；敏感语句不再被分类器静默丢弃；`extract_locally()` 保持兼容 |
| `jme/app/services/memory_service.py` | `create()` / `update()` 强制 `assert_writable()`（覆盖直接 API、初始导入、summary 确认、merge） |
| `jme/app/services/migration_service.py` | 直接 `MemoryRecord` 插入路径增加凭证扫描；命中条目跳过、写 block_events、计入 `skipped_credentials` |
| `jme/tests/test_extraction.py` | 7 个依赖旧自动 APPROVED 语义的断言改写为新安全语义（见 §7.2） |
| `jme/tests/test_extraction_api.py` | `test_search_succeeds_with_valid_token` 改为「显式批准后才可搜索」 |

### 4.2 本轮新增（5 个）

| 文件 | 内容 |
| --- | --- |
| `jme/app/core/security_gate.py` | 统一凭证闸门、候选分类、授权集合计算、脱敏元数据 |
| `jme/app/repositories/security_event_repository.py` | block/extraction/approval 事件 SQL、幂等写入、UNKNOWN 查询、状态检查、累计统计 |
| `jme/app/services/approval_service.py` | 原子审批 + UNKNOWN 恢复 + 生命周期统计 |
| `jme/tests/test_security_gate.py` | 36 项新增安全测试 |
| `deliverables/reports/JarvisAI-P1-Task003B-JME-Security-Gate-Implementation.md` | 本报告 |

### 4.3 边界声明

- **主 App 零修改**：`app/`、`src/`、根 `tests/` 下任何文件本轮均未编辑。`git status` 中这些路径的 ` M` 是任务开始前已存在的未提交历史工作区状态。
- 未执行 `git add` / `commit` / `reset` / `clean` / `checkout` / `stash` / `rebase` / `cherry-pick`；暂存区仍只有两个历史删除项（`JarvisAI.zip`、`jme/data/jme-server.err`）。
- 未修改模型、Provider、API Key、Token、预算配置；未读取或输出任何真实凭证；未删除历史数据库；未启停服务。
- 另按工作区规范向 `.workbuddy/memory/2026-11-11.md`（已存在的未跟踪日志文件）追加了一条工作记录；非业务代码、非 Git 索引变更。
- 报告生成后的 `git status --short`：` M 37`（其中 25 个为任务开始前已有的历史未提交文件，12 个为本轮 JME 修改）、`?? 146`（含本轮新增 4 个 JME 文件与本报告）、`D  2`（历史暂存删除项）。暂存区未变。
- 生产库只读版本复核：`schema_migrations = [1..5]`，**仍为 v5，未执行 v6 迁移**。

---

## 5. 数据库迁移说明

### 5.1 v6 迁移内容（代码已实现，隔离测试已验证）

- `memory_records` 增 `source_candidate_id TEXT NULL` + 部分唯一索引 `uq_memory_records_candidate`（NULL 不参与唯一 → 历史正式记忆不回填、不受影响）。
- `memory_candidates` 增 `scan_status`（旧行默认 `LEGACY_UNSCANNED`）、`decision_version`、`content_fingerprint`、`ruleset_version`、`required_grants_json`、`message_id`、`turn_id`、`app_decision_reported`、`server_security_result`、`final_result` + 索引。
- 新建 `block_events`（仅 BLOCK）、`extraction_events`（仅非候选事件）、`approval_events`（审批账本）、`grants`、`device_registry`、`pairing_codes`、`memory_rejections`、`secret_key_versions`（后 5 张为 003-C 预留）。
- 唯一索引：`uq_block_events_turn`、`uq_extraction_events_turn`、`uq_approval_success`（部分索引）、`grants.nonce`。
- 所有 UNIQUE 参与列 `NOT NULL DEFAULT ''`；`grants.candidate_id` 可空配 `ON DELETE SET NULL`；`approval_events.candidate_id` NOT NULL 且无 SET NULL 外键。

### 5.2 迁移顺序与失败处理

1. `MigrationRunner.apply_pending()` 在单 session 内按版本顺序执行；v6 失败时整个 session rollback，`schema_migrations` 保持 v5。
2. `_column_already_present()` 让 `ALTER TABLE ... ADD COLUMN` 幂等；其余 `CREATE ... IF NOT EXISTS`。因此半完成状态可安全重试。
3. `MIGRATION_V6_ROLLBACK_SQL` + `MigrationRunner.rollback_v6()` 提供人工/测试回滚：只删 v6 新建对象与版本标记，**不删、不改任何记忆或候选行**。SQLite 无 `DROP COLUMN` 时新增列残留，但重新 `apply_pending()` 幂等完成。
4. 使用 `ALTER TABLE ADD COLUMN` 而**不做表重建**：避免触碰 FTS5 触发器与历史行，比重建更安全；索引通过 `IF NOT EXISTS` 重建。

### 5.3 生产库状态（重要）

只读复核确认 `D:\JarvisAI\jme\data\jme.db` 仍为 **v5**。**本轮未对生产库执行迁移**——属于不可逆数据操作，按 D4 暂停等待用户与 ChatGPT 审核。因此**当前代码若直接以 v5 生产库启动，会因缺少 v6 表而在写入路径报错（fail-closed，不会静默放行）**；部署前必须先批准并执行 v6 迁移。迁移已在 pytest 临时库（全新库与 v5→v6 升级、失败回滚、重试）真实验证。

---

## 6. 安全机制实现情况

| 要求 | 实现 | 证据 |
| --- | --- | --- |
| 凭证永久 BLOCK，最高优先级 | `security_gate.assert_writable()` + 提取前置全量扫描；BLOCK 不建候选、不进授权流程 | `test_credential_fixture_is_blocked_before_persistence` 等 7 参数化用例 |
| 任何 Grant / 策略 / 管理员不能放行 | 客户端 `actor`/`grants` 不参与授权；PII 与凭证检查在服务端；G2 对最新候选内容重扫 | `test_block_cannot_be_bypassed_by_any_authorization`、`test_old_api_cannot_bypass_gate` |
| 不保存原文/摘要/可还原内容 | `block_events` 只有随机 ID、category、hit_length、ruleset_version；候选 metadata 不再存 `conversation_excerpt` | `test_block_event_contains_no_value_or_digest` |
| 日志无凭证原文 | 错误 detail 只含 category/count；`SensitiveHit.value` 不序列化 | `test_logs_and_errors_never_contain_credentials` |
| 取消自动 APPROVED | 删除 `engine.py` 的 threshold 分支与 `memory_service.create` 循环 | `test_high_confidence_candidate_is_never_auto_saved`、`test_llm_provider_result_is_used` |
| 普通记忆默认待审批 / PII 待双授权 | PENDING / PENDING_AUTHORIZATION + `required_grants_json` | `test_normal_candidate_defaults_to_pending`、`test_pii_candidate_requires_dual_authorization` |
| 历史未扫描候选不可批准 | `scan_status != 'SCANNED'` → `legacy_rescan_required` | `test_legacy_unscanned_candidate_cannot_be_approved` |
| 原子化 | 候选状态 + 记忆 + 审计 + 事件关联同一 session | `test_commit_success_marks_committed`、`test_explicit_rollback_is_converged_to_rolled_back` |
| 唯一约束 / 并发 / 重放 | 部分唯一索引 + 条件 UPDATE + 幂等唯一索引 | `test_concurrent_approval_creates_only_one_memory`、`test_database_unique_constraint_blocks_duplicate_memory`、`test_repeated_approval_is_rejected` |
| UNKNOWN 恢复 | 独立预提交意图 + `recover_unknown()` 回读收敛，不重复创建记忆 | 4 个 UNKNOWN/崩溃恢复用例 |
| 事件幂等 | `INSERT OR IGNORE` + 稳定 turn key | `test_block_event_idempotency_for_same_turn` |
| 统计互斥 | `processed_units = blocked + duplicate_rejected + ignored + extracted`；`extracted` 为实际候选数；`counts.APPROVED=0` | `test_statistics_are_mutually_exclusive`、`test_duplicate_not_counted_as_created_candidate` |
| AUTO_SAVE 默认关闭 | `Settings.auto_save_enabled=False`；阈值不再触发写入 | `test_auto_save_is_disabled_by_default` |
| 旧接口不绕过 | direct create / PATCH / import / approve 全部经闸门 | `test_direct_import_skips_credentials`、`test_old_api_cannot_bypass_gate` |

**规则能力边界（如实声明）**：固定正则无法保证识别所有秘密（自定义格式、Base64/URL 编码、分片拼接、自然语言口令、未来格式）；长十六进制串/示例 UUID 可能误报。本阶段不声称凭证识别全覆盖。

---

## 7. 新增测试清单

### 7.1 新增 `jme/tests/test_security_gate.py`（36 项，含 7 个参数化）

覆盖任务要求的 24 类场景：

| 要求 | 对应用例 |
| --- | --- |
| 1-4 API Key / Token / 密码 / 私钥 BLOCK | `test_credential_fixture_is_blocked_before_persistence[api_key/token/password/private_key/ssh_key/db_uri/verification_code]` |
| 5 BLOCK 无法被任何授权绕过 | `test_block_cannot_be_bypassed_by_any_authorization` |
| 6 普通候选默认待审批 | `test_normal_candidate_defaults_to_pending` |
| 7-8 PII 双授权 / 普通审批不替代 | `test_pii_candidate_requires_dual_authorization`、`test_normal_approval_cannot_replace_pii_authorization`、`test_reject_pii_declined_is_allowed_and_deduplicated` |
| 9-10 重复 / 并发审批 | `test_repeated_approval_is_rejected`、`test_concurrent_approval_creates_only_one_memory` |
| 11 唯一约束 | `test_database_unique_constraint_blocks_duplicate_memory`、`test_approval_event_is_idempotent` |
| 12 提交成功 | `test_commit_success_marks_committed` |
| 13 明确回滚 | `test_explicit_rollback_is_converged_to_rolled_back` |
| 14-16 UNKNOWN / 恢复 / 进程异常 | `test_commit_unknown_after_lost_confirmation_is_recovered`、`test_unknown_recovery_never_creates_a_memory`、`test_process_crash_recovery_from_persisted_intent` |
| 17 审批事件幂等 | `test_approval_event_is_idempotent`、`test_block_event_idempotency_for_same_turn` |
| 18 删除候选外键行为 | `test_delete_candidate_sets_grant_candidate_id_to_null` |
| 19-20 迁移成功 / 失败恢复 | `test_v6_migration_success`、`test_migration_failure_rolls_back_to_v5_and_can_retry` |
| 21 历史正式记忆兼容 | `test_historical_memory_is_preserved_and_not_backfilled`、`test_legacy_unscanned_candidate_cannot_be_approved` |
| 22 旧接口无法绕过 | `test_old_api_cannot_bypass_gate`、`test_direct_import_skips_credentials` |
| 23 统计准确 | `test_statistics_are_mutually_exclusive`、`test_duplicate_not_counted_as_created_candidate`、`test_extraction_stats_endpoint_separates_lifecycle_counts` |
| 24 日志无凭证 | `test_logs_and_errors_never_contain_credentials` |
| 附加 | `test_block_event_contains_no_value_or_digest`、`test_block_never_written_to_extraction_events_or_candidates`、`test_auto_save_is_disabled_by_default` |

所有虚构凭证均为明显合成的测试夹具，未读取或使用任何真实 Token / API Key / 私钥。

### 7.2 修订既有测试（8 个，未删除、未跳过、未放宽断言）

| 文件 | 测试 | 修订原因 |
| --- | --- | --- |
| `test_extraction.py` | `test_duplicate_candidate_is_rejected` → `test_duplicate_candidate_is_not_persisted` | 重复拒绝改为 extraction_events，不建候选（新统计口径） |
| 同上 | `test_high_confidence_candidate_is_auto_saved` → `test_high_confidence_candidate_is_never_auto_saved` | 取消自动 APPROVED（核心安全变更） |
| 同上 | `test_approve_pending_candidate_creates_memory` | `decided_by` 改断言服务端写入值 `server:user-approval`，并新增 `source_candidate_id` 关联断言 |
| 同上 | `test_review_requires_pending_status` | 先显式批准一次，再验证二次审批被拒且记忆仅 1 条 |
| 同上 | `test_llm_provider_result_is_used` | `counts.APPROVED` 断言由 1 改为 0，新增 `outcome_counts.extracted == 1` 与「无记忆」断言 |
| 同上 | `test_candidates_are_persisted_and_searchable` | 改为「批准前不可搜索、批准后可搜索」 |
| 同上 | `test_candidate_list_filters` | 2 个 PENDING / 0 个 APPROVED |
| `test_extraction_api.py` | `test_search_succeeds_with_valid_token` | 增加显式 approve 步骤后才断言搜索命中 |

---

## 8. 完整测试结果

### 8.1 JME 完整 Python 测试（真实执行）

```
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -m pytest -o addopts="" -q
→ 266 passed, 1 warning in 100.67s (0:01:40)
```

- 基线（实施前，同命令）：`230 passed`
- 新增：`36 passed`（`tests/test_security_gate.py`）
- **失败：0；跳过：0；错误：0**
- 警告：1 条 `StarletteDeprecationWarning`（`fastapi.testclient` 与 httpx 的既有兼容性提示，与本次改动无关）
- 无测试被删除、无断言被放宽、无 `skip` / `xfail` 被引入

### 8.2 静态检查（真实执行）

```
.\.venv\Scripts\python.exe -m compileall -q app tests
→ compileall OK（无语法错误）
```

### 8.3 迁移测试（真实执行，隔离临时库）

- `test_v6_migration_success`：v6 版本、8 张新表、3 个关键唯一索引、`memory_records.source_candidate_id` 列全部存在 → PASS
- `test_migration_failure_rolls_back_to_v5_and_can_retry`：注入失败 SQL → 版本保持 v5、旧表完好、恢复后重新迁移成功 → PASS
- `test_delete_candidate_sets_grant_candidate_id_to_null`：外键 `ON DELETE SET NULL` 生效 → PASS
- `test_historical_memory_is_preserved_and_not_backfilled`：历史记忆未被改写 → PASS

### 8.4 接口 / 回归测试

全量 pytest 已包含 `test_extraction_api.py`、`test_memories_crud.py`、`test_export.py`、`test_backup_restore.py`、`test_lifecycle.py`、`test_initial_import.py`、`test_hybrid_api.py` 等既有接口与回归套件，全部通过。

### 8.5 未执行的验证

- 生产数据库 v6 迁移（不可逆操作，按 D4 暂停）
- 真机 / iOS Expo Go 验证
- 主聊天与 JME LLM 提取的出站凭证保护（003-E）
- 主 App 与 JME 服务端的端到端联调

以上均**未执行**，不得描述为通过。

---

## 9. 未完成事项

1. **生产库仍是 v5**：v6 迁移代码已实现并在隔离库验证，但未在 `jme/data/jme.db` 执行；部署前必须获用户批准。
2. **PII 双授权的完整签发与验签未实现**：本阶段 PII 候选进入 `PENDING_AUTHORIZATION` 并**一律拒绝批准**（因无服务端已验证 Grant），这是 003-C 的安全占位，不是可用功能。
3. **AUTO_SAVE 写入路径未实现**：只有 `auto_save_enabled=False` 开关与状态字段，无实际策略授权与自动写入逻辑（D1 要求）。
4. **Grant / 设备密钥 / HMAC 密钥生命周期**：表已预留，逻辑属 003-C。
5. **事件保留期清理任务**：BLOCK / extraction / approval 事件的保留与清理策略未实现定时任务。
6. **出站保护**：主聊天（`contextBuilder` / Provider Adapter / 连接测试）与 JME LLM 提取路径的出站凭证扫描属 003-E，本阶段未解决所有出站泄露风险。
7. **主 App SQLite v7、审批气泡、双授权 UI** 未实施。
8. **真机验收、全量端到端联调** 未执行。

---

## 10. 已知风险

| # | 风险 | 影响 | 建议 |
| --- | --- | --- | --- |
| R1 | **生产库未迁移 v6**，代码以 fail-closed 方式要求 v6 表 | 现有 v5 库上启动服务，写入路径会报 503 而非静默放行 | 用户批准后在备份 + 隔离演练前提下执行 v6 迁移 |
| R2 | PII 候选当前无法被批准（003-C 前） | 含邮箱/手机号等 PII 的长期记忆暂时无法保存 | 属预期阶段边界；003-C 接入服务端 Grant 后放开 |
| R3 | 固定正则漏报/误报 | 自定义/编码/分片凭证可能漏过；长哈希可能误报 | 规则版本化（`RULESET_VERSION`）+ 回归用例 + 后续规则评审 |
| R4 | 出站凭证泄露未在本阶段解决 | 主聊天与 JME LLM 提取仍可能把凭证发往第三方 | 003-E 必须实现统一 `outbound_guard`；不得声称本阶段已解决 |
| R5 | SQLite 无 `DROP COLUMN`，`rollback_v6()` 会残留新增列 | 回滚后列仍存在，但索引/版本已回退 | 已用幂等 `ADD COLUMN` 检测保证可重新迁移；文档说明 |
| R6 | 并发防护未使用全局 `BEGIN IMMEDIATE` | 依赖条件 UPDATE + 唯一索引；极端并发下第二个请求返回 503/409 | 已有并发自动化用例验证仅一条记忆；如需更强可评审全局锁 |
| R7 | `CandidateStatus` 新增 `PENDING_AUTHORIZATION`，主 App `mapJmeCandidate` 会 fallback 为 `PENDING` | 主 App 当前不能正确显示 PII 待授权状态 | 003-C/003-D 同步主 App 类型映射；本轮按约束未改主 App |
| R8 | 未做真机与端到端验证 | 服务端行为仅在 pytest/临时 SQLite 验证 | 阶段验收时补真机与联调 |

---

## 11. 与 A4 设计的差异

| # | A4 设计 | 实际实现 | 原因 |
| --- | --- | --- | --- |
| D-1 | 审批事务用 `BEGIN IMMEDIATE` | 使用「候选条件 UPDATE + `uq_memory_records_candidate` + `uq_approval_success`」三层 DB 约束 | 全局 BEGIN IMMEDIATE 会影响所有只读事务并可能引发 `database is locked` 回归；DB 约束是最终保护，并发测试已验证唯一性 |
| D-2 | 本阶段接入 Grant 消费 | 只建 `grants` 表预留；PII 双授权以「状态 + 无服务端 grant 即拒绝」实现 | 任务明确「Grant 消费（后续 003-C 接入时）」；避免实现不安全的客户端自报授权 |
| D-3 | 迁移可能需要表重建 / 索引重建 | 采用 `ALTER ADD COLUMN` + `IF NOT EXISTS` + 列存在性检测，不重建表 | 不触碰 FTS5 触发器与历史行；比表重建更安全；隔离测试验证失败回滚与重试 |
| D-4 | `extraction_events.event_type` 含 BLOCK | 已修正：只含非候选事件，BLOCK 独立 `block_events` | 落实 A4-P1-2 的职责分离 |
| D-5 | `processed_units` 由对话段数推导 | 定义为「blocked + duplicate_rejected + ignored + extracted」严格互斥恒等式；`ignored` 本阶段恒 0 | 逐段计数会被 `segment_conversation()` 的切分/strip 干扰（多行 PEM、含点 URI）；恒等式可自动化校验 |
| D-6 | `server_verified` 单字段 | 实现 `authorization_verification_result` / `transaction_result` / `operation_result` 三字段 | 落实 A4-P0-4 |
| D-7 | `message_id` / `turn_id` 由 App 必传 | 服务端设为可选，缺省回退 `conversation_id:message_id` | 主 App 本轮不改，需保持旧客户端兼容；003-C 补齐 |
| D-8 | `counts.APPROVED` 恒 0 | 保持；另加 `outcome_counts` 与 `/extraction/stats` 累计视图 | 落实 A4-P1-3 |
| D-9 | A4 假设历史正式记忆 `metadata_json` 含候选关联 | 新增 `source_candidate_id` 列，历史行保持 NULL，不自动回填 | 不修改历史记忆；唯一约束只对新增关联生效 |

---

## 12. 对后续 003-C 的接口依赖

| 依赖 | 本阶段已提供 | 003-C 需补齐 |
| --- | --- | --- |
| 候选安全状态 | `GET /candidates/{id}` 返回 `scan_status / decision_version / content_fingerprint / ruleset_version / required_grants / app_decision_reported / server_security_result / final_result` | App 侧消费并展示 PII 双授权 UI |
| 授权集合 | `required_grants_json`（普通 `["USER_APPROVAL"]`，PII `["USER_APPROVAL","SENSITIVE_PII"]`） | `POST /grants` 签发、`grants` 表验签、`ApprovalService._load_and_verify()` 中替换当前「无服务端 grant 即拒绝」的占位逻辑 |
| 审批请求 schema | `CandidateReviewRequest`（`extra: forbid`，已有 `grants` 占位字段） | 改为只传 `grant_id + signature`，其余 12 项一律服务端从 `grants` 表读取 |
| 事件关联 | `block_events` / `extraction_events` 含 `message_id` / `turn_id` / `conversation_id` | App 上报真实 message_id/turn_id；气泡映射与刷新恢复 |
| 设备与密钥 | `device_registry` / `pairing_codes` / `secret_key_versions` 表已建 | 设备密钥生命周期、配对/撤销/轮换、HMAC 密钥 fail-closed 托管 |
| 原子审批 | `ApprovalService._commit_atomic()` 已留 Grant nonce 消费位置（步骤 3 之前） | 在同一事务内加入全部 nonce 原子消费 |
| 统计 | `outcome_counts` + `/extraction/stats` | App 展示与累计口径对齐 |

---

## 13. 是否具备进入下一阶段的条件

**结论：代码与自动化测试层面具备，生产部署与阶段验收层面不具备，需用户与 ChatGPT 审核后决定。**

已满足：
- 003-B 范围内 8 项功能全部实现；新增 36 项安全测试 + 8 项语义修订测试；全量 `266 passed / 0 failed / 0 skipped`；`compileall` 通过。
- 未改主 App、未改模型/Provider/预算、未提交 Git、未启动服务、未删除历史数据、未输出真实凭证。

阻断项：
1. **生产库仍 v5**：新代码要求 v6；必须先在备份 + 隔离演练前提下获批准执行迁移，否则服务不可用。
2. **PII 候选当前无法批准**：功能闭环要等 003-C 的 Grant，需确认这一阶段边界可接受。
3. **出站泄露未解决**：003-E 未完成前，不得宣称整体凭证安全闭环。
4. **真机与端到端验收未执行**；D4 保留阶段验收决策权。
5. 工作区存在大量历史未提交变更，最终审计按任务说明在 P1 功能完成后统一进行。

建议审核顺序：先审本报告与代码 diff → 批准生产库 v6 迁移方案（含备份/回滚演练）→ 再决定是否进入 003-C。

---

## 14. 报告实际保存路径

```
D:\JarvisAI\deliverables\reports\JarvisAI-P1-Task003B-JME-Security-Gate-Implementation.md
```

本文件已真实生成。003-B 到此停止，**未开始 003-C**，等待用户与 ChatGPT 审查本阶段代码、报告与测试结果。
