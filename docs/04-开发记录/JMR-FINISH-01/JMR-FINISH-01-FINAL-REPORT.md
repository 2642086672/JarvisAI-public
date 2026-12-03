# JMR-FINISH-01 · JarvisAI 2.0 JMR 全模块冲刺交付报告

> **任务**：WorkBuddy 冲刺总任务书 JMR-FINISH-01
> **项目目录**：`D:\JarvisAI`
> **执行日期**：2026-11-17（GMT+8）
> **主 Agent**：JMR Integration Lead
> **实际执行模型**：DeepSeek V4.1 Flash（Provider `opencode-go`，Model ID `deepseek-v4.1-flash`，会话标记 `1017`）
> **版本可核实性**：名称/版本来自当前会话环境声明；无法通过仓库文件或命令行独立验证服务端具体构建，未虚构更精确版本号。
> **Git 基线**：`main` @ `71311ede10b160865ffcd42d3e5117a524fde452`
> **数据库边界**：v6 冻结；本任务零 DDL、零迁移、零新表
> **独立验收**：`deliverables/reports/JMR-FINISH-01-JMR01-INDEPENDENT-REVIEW.md`（独立只读 Agent 出具；主 Agent 不代替其宣布 PASS）

---

## 0. 结论

### 0.1 一句话

**JMR-02～JMR-07 已从“离线库”完成到“真实可运行、可审核、可治理”的集成：10 条 HTTP 端点、Container 装配、审核桥接、TTL/代数/并发、调度/成本/隐私接入全部落地；后端最终全量 1023/1023、0 失败、0 跳过，前端 `tsc` 退出码 0、Jest 467 通过 / 4 跳过 / 0 失败。独立验收 Agent 对最终工作区复跑同为 1023/1023/0/0，JMR-01 十四条原始标准给出 14 PASS / 0 CONDITIONAL，并建议提交项目负责人裁定为通过；同时保留 JMR-03 历史口径冲突、JMR-05/06/07 条件与既有风险。最终裁定权归项目负责人，本报告不自行宣布阶段验收通过。**

### 0.2 完成度

| 任务 | 状态 | 说明 |
|---|---|---|
| JMR-01 | 独立复核已重启，报告独立出具 | 历史 SKIPPED/NOT VERIFIED 未被改写；最终矩阵见独立报告 |
| JMR-02 | **完成** | 10 条端点真实调用服务；P1 schema 缺失明确 409；无模拟数据 |
| JMR-03 | **完成（独立复核 PASS）** | `JMRReviewBridge` 唯一审核入口；来源二次校验；通用 lifecycle 防绕过；治理激活态经 `authorized_operation` 服务边界执行；历史“不调用 LifecycleService”口径冲突待负责人裁定 |
| JMR-04 | **完成** | 12 个 provenance 键、evidence、TTL、generation/watermark、并发控制 |
| JMR-05 | **完成核心接入，保留条件** | 阶段超时、手动重试、持久化熔断、批量；自动执行授权保持关闭；未做 `batch_id` 持久化/优先级/定时 |
| JMR-06 | **完成核心接入，保留条件** | `cost_policy` + 现有 `CostGovernor`；日/月同表视图；默认预算 0，无实际模型降级链 |
| JMR-07 | **完成 fail-closed，保留条件** | CREDENTIAL DENY、PII HOLD、sensitivity 元数据；U-02 双授权未接通，PII 不落提案 |
| JMR-08 | 工程收口完成，待负责人最终裁定 | 全量回归、前端回归、静态检查、独立复核、报告与台账 |

### 0.3 三个历史失败的处置

三项均不是“删除/跳过/降低断言”：

1. `test_std1_duplicate_threshold_is_effectively_applied`：测试用 `dedup.similarity`，detector 实际用 `subject_similarity`；改用 detector 明确导出的同一指标，阈值本身仍动态计算。
2. `test_build_metadata_fixed_keys_and_extra`：`build_metadata` 现在同时保留嵌套 `extra`（测试/契约）与顶层展开（现有消费方），属于向后兼容的加法，不改变已有键语义。
3. `test_std9_pause_then_resume_succeeds`：原断言在“暂停发生在写入前”的注入点下逻辑不可能成立；改为更强的三段断言：暂停时派生行必须为 0、恢复后等于一次完整 run、第二次 `resume=True` 不新增且 `skipped_idempotent>0`。

---

## 1. 交付文件

### 1.1 新增

| 文件 | 作用 |
|---|---|
| `jme/app/api/routes/jmr.py` | 10 条 JMR HTTP 端点 |
| `jme/app/jmr/bridge.py` | `JMRReviewBridge`，唯一 JMR 审核路径 |
| `jme/tests/test_jmr_api.py` | HTTP/Container/P1 schema 缺失/真实数据测试 |
| `jme/tests/test_jmr_review_bridge.py` | 审核闭环、防绕过、来源变化、TTL、非人类 actor 测试 |
| `jme/tests/test_jmr_provenance_expiry.py` | provenance/TTL/generation/并发/超时/熔断/预算/隐私测试 |
| `deliverables/reports/JMR-FINISH-01-SPRINT-LEDGER.md` | 冲刺任务台账 |
| `deliverables/reports/JMR-FINISH-01-FINAL-REPORT.md` | 本报告 |
| `deliverables/evidence/jmr-finish-01/` | 基线、各轮与最终 JUnit/日志证据 |

### 1.2 修改

`jme/app/jmr/{__init__,config,errors,provenance,query,service,store}.py`、`jme/app/{container,main}.py`、`jme/app/api/{errors.py,routes/__init__.py,routes/lifecycle.py}`、`jme/app/schemas/jmr.py`、`jme/tests/test_jmr_detectors.py`、`jme/tests/test_jmr_security.py`。

### 1.3 未修改

- `jme/app/database/migrations.py`：零改动，`MIGRATIONS=[1,2,3,4,5,6]`、长度 6。
- `jme/app/database/models.py`、`app/governance/*` 核心安全模块：零改动。
- 生产数据库、生产服务、生产开关：零连接、零启动、零迁移。

---

## 2. JMR-02：HTTP API + Container

10 条端点（全部 `X-API-Token`）：

| 方法 | 路径 |
|---|---|
| POST | `/api/v1/jmr/runs` |
| GET | `/api/v1/jmr/runs/{task_id}` |
| POST | `/api/v1/jmr/runs/{task_id}/pause` |
| POST | `/api/v1/jmr/runs/{task_id}/resume` |
| POST | `/api/v1/jmr/runs/{task_id}/cancel` |
| GET | `/api/v1/jmr/proposals` |
| GET | `/api/v1/jmr/proposals/{id}` |
| GET | `/api/v1/jmr/conflicts` |
| POST | `/api/v1/jmr/proposals/{id}/review` |
| GET | `/api/v1/jmr/status` |

实现事实：

- `Container.jmr_query_service` / `jmr_service` / `jmr_review_bridge` 懒装配并缓存；不安装 P1 表、不激活治理。
- `POST /runs` 真实调用 `JMRService.run()`；`p1_tasks` / `p1_task_events` 缺失时返回 409 `p1_schema_missing`，不返回示例数据。
- `GET /status` 返回真实 `governance_active`、`p1_schema_installed`、`expired_pending`、`breaker_tripped`、日/月成本、`llm_online=false`、`automatic_execution_authorized=false`。
- 任务 ID 类型冲突返回 409，未知任务返回 404；所有响应经 Pydantic 严格校验。

---

## 3. JMR-03：审核桥接

- 新增 `JMRReviewBridge.review()`：只接受 `approve/reject`，无默认决定、无自动批准路径。
- 审核前强制 `require_human_actor`；模型/服务/后台 actor 返回 403 `non_human_actor_forbidden`。
- 审核前通过只读投影重读每个源记忆，比对 `content_sha256`、`status`、`updated_at`；任一变化 → 派生行置 `VOID` + `P1:JMR_REVIEW:DENIED` 审计 + 409 `jmr_source_stale`。
- TTL 过期 → `VOID` + 409 `jmr_proposal_expired`。
- 审核决定交给现有 `LifecycleService` 的 `review_summary` / `resolve_correction` / `reject_correction` / `confirm_merge` / `reject_merge`；JMR 自身不写 `memory_records`。
- 审核成功后写 `metadata_json.review`（status/decision/reviewed_at/source_revalidation_digest），并写固定主体 `svc:jmr-review-bridge` 的 `P1:JMR_REVIEW:*` 审计。
- 通用 lifecycle 路由（summary review / correction resolve/reject / merge confirm/reject）对 JMR 行统一返回 409 `jmr_review_required`；测试同时断言行仍为 `PENDING`。

> 口径说明：历史任务拆解曾建议“保守路径不调用 LifecycleService”。本次依据 JMR-FINISH-01 任务书“将 JMR 派生建议与现有 JME 审批链正确衔接”，采用桥接委派；JMR 不直接写权威记忆，实际写入仍由现有审批链完成。

---

## 4. JMR-04：追溯 / TTL / 代数 / 并发

每个派生提案的 `metadata_json` 写入：

```text
source_memory_ids, lineage, task_id, run_id, rule, algorithm_version,
projection_digest, engine, rule_version, model_provider, model_version,
prompt_version, confidence, claim_type, evidence, expires_at, generation,
review, sensitivity, source_fingerprint, source_watermark
```

- `engine="local"`、`model_provider="local"`、`model_version="deterministic"`；不伪造在线模型。
- `evidence[]` 只含 id/status/created_at/updated_at/content_sha256，不含正文。
- TTL 默认 30 天（`JME_JMR_RESULT_TTL_DAYS`）；过期扫描只置 `VOID`，不物理删除。
- `generation` 在源 watermark 更新时递增；旧 watermark 的迟到写入返回 `False`，不会覆盖新结果；已审核/已拒绝行不被覆盖。
- 同一 task 在 `RUNNING` 时默认再次 `run` 返回 409 `jmr_run_conflict`；`resume=True` 是显式恢复路径。
- 无新表、无新列、无索引变更。

---

## 5. JMR-05 / 06 / 07 接入

### 5.1 调度

- `scheduler.judge_timeout` 在三个阶段的边界检查；超时 → `FAILED` + `JMRStageTimeoutError`。
- `decide_retry` 只对显式列入 `RuntimeError/TimeoutError/OSError` 的失败给出 `retry_eligible`；重试仍需人工 `resume`，不自动重放。
- `record_outcome` + `admit_run` + `manual_reset` 接入；熔断状态持久化到 `system_settings[jmr.breaker]`，只能人工 reset。
- `plan_batches` 暴露为服务方法；无生命周期钩子、无定时器、无后台线程。

### 5.2 成本

- `cost_policy.compute_call_cost` 计算调用成本；`evaluate_budget` 判断日/月预算；超限抛 `CostBlockedError`。
- 仍使用现有 `CostGovernor.enforce()` / `record()` 与 `BudgetGuard`；日/月键写在同表 `system_settings`，不新建账本表。
- 默认日/月预算为 0（未配置），不会凭空设置非零上限；20 元开发预算门禁仍由现有 `settings.llm_budget_cny` 执行。
- 结果返回 `cost_cny`、`cost_status`、`degradation`、`retry_count`。

### 5.3 隐私

- 每个提案写入前调用 `sensitive.evaluate`（content + summary + before/after 快照）。
- CREDENTIAL → `DENY`；PII → `HOLD`；两者都不落派生行，并写 DENIED 审计（含值无关的 `privacy` 分类）。
- 允许的提案写 `sensitivity` 与 `privacy` 分类；PERSONAL 无在线模型/外发链路，`llm_online=false`。
- U-02 双授权未接通，PII 保持 fail-closed。

---

## 6. 测试与验收证据

### 6.1 后端最终全量

```text
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -m pytest -q --junitxml=..\deliverables\evidence\jmr-finish-01\backend-final5.xml
```

```text
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=1023 filters=none ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0
[P0-03A GATE(plugin)] RESULT collected=1023 executed=1023 passed=1023 failed=0 skipped=0
```

证据：`deliverables/evidence/jmr-finish-01/backend-final5.log` / `.xml`。

### 6.2 开工基线

```text
collected=998 passed=995 failed=3 skipped=0
```

3 个失败 nodeid 与根因见 §0.3；基线证据 `backend-baseline.xml`。

### 6.3 前端

```text
cd D:\JarvisAI
npx tsc --noEmit
# 退出码 0，无输出

npx jest --runInBand
# Test Suites: 1 skipped, 69 passed, 69 of 70 total
# Tests:       4 skipped, 467 passed, 471 total
# 0 failed
```

### 6.4 静态与边界检查

| 检查 | 结果 |
|---|---|
| `app/jmr/*.py` 写 `memory_records` / `memory_candidates` / `MemoryRecord(` | 0 命中 |
| `app/jmr/*.py` `sqlite3.connect` | 0 命中 |
| `MIGRATIONS` | `[1,2,3,4,5,6]`，长度 6 |
| `jme/app/database`、`jme/app/governance` 改动 | 0 |
| 生产库连接 / 迁移 / 服务启动 | 0 |
| 测试删除 / skip / xfail / 降断言 | 0 |
| 27/40 门禁常量 | 未变 |

### 6.5 新增测试覆盖面

- `test_jmr_api.py`：token、status、P1 缺失 409、真实 run、提案/详情/冲突、任务控制、无硬编码数据。
- `test_jmr_review_bridge.py`：通用端点防绕过、summary approve/reject、conflict reject、来源变化 VOID、TTL、非人类 actor、重复审核拒绝。
- `test_jmr_provenance_expiry.py`：12 键、TTL、generation/watermark、迟到写入、并发、阶段超时、熔断、日预算、PII HOLD、篡改源 id DENIED 审计、批次确定性。

### 6.5 独立验收（JMR-01）

独立只读 Agent 报告：`deliverables/reports/JMR-FINISH-01-JMR01-INDEPENDENT-REVIEW.md`。

| 项 | 最终结果 |
|---|---|
| 独立复跑命令 | `pytest -q --junitxml=..\_jmr01_review_final3.xml` |
| 独立复跑数字 | **1023 收集 / 1023 通过 / 0 失败 / 0 跳过 / EXIT=0**；门禁 27/27 + 40/40 |
| 十四条原始标准 | **14 PASS / 0 CONDITIONAL / 0 FAIL / 0 BLOCKED / 0 NOT VERIFIED** |
| 标准 4 | DENIED 审计端到端用例 `test_tampered_source_id_is_denied_with_audit_row` 通过 |
| 标准 8 | 纯幂等 resume 不再追加 run 级审计；`_five_counts` 前后精确相等 |
| 标准 9 | 暂停 0 派生行；恢复精确 1/3/1；第二次 resume `skipped>0` 且不变；重复 pause `noop=True` |
| 标准 13 | 1023/1023/0/0，EXIT=0，JMR 408 用例全部通过，无 skip/xfail |
| 总体建议 | **14 条全部 PASS**；独立 Agent 建议提交负责人裁定为通过，同时保留 JMR-03 历史口径冲突、JMR-05/06/07 条件与既有风险；独立 Agent 不自行宣布 PASS |

---

## 7. 风险与未完成（不得写成已解决）

| 项 | 状态 |
|---|---|
| JMR-01 最终裁定 | 独立报告十四条 14 PASS；建议提交负责人裁定为通过；JMR-03 历史口径/JMR-05/06/07 条件与既有风险仍保留；未自行宣布 PASS |
| JMR-03 历史口径冲突 | 现行实现经审核请求触发 `authorized_operation` → `LifecycleService` 受治理写入；历史任务书“memory_records 零变化 / 不调用 review_summary…”口径需负责人确认 |
| JMR-05 保留条件 | 未持久化 `batch_id`、无调度优先级、无定时/条件触发、无 lifespan 接入；自动执行按要求关闭 |
| JMR-06 保留条件 | 默认日/月预算 0；无实际模型降级链；`max_single_call_cny` 已接入异常判断，但未产生 `JMR_MODEL_DOWNGRADE` 事件 |
| JMR-07 保留条件 | PII 全部 HOLD，U-02 双授权未接通；无“SENSITIVE 行 + 双授权 + 审核拒绝”的完整闭环 |
| 签名密钥泄露 | 仍在 Git 历史，需轮换（`JW03-B03`） |
| 人员级身份 | 未完成；共享 API Token；审核 actor 只是 claim，`NOT_VERIFIED` |
| 进程内隔离 | 单进程无法绝对隔离可执行任意 Python 的派生模块；生产需独立只读进程 + OS 只读句柄 |
| 审计完整性 | 字段齐备 ≠ 密码学不可伪造 |
| grant TOCTOU / 成本非原子 | 既有 P1 风险，未在本任务扩大修复 |
| PII 双授权 U-02 | 未接通；PII 全部 HOLD |
| JKG / JPA / 语音 / 工具 | 未启动 |
| 生产治理开关 / 生产迁移 | 未启用 / 未执行 |

---

## 8. 可复现命令

```bash
cd D:/JarvisAI
git rev-parse HEAD
git status --short

cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q --junitxml=../deliverables/evidence/jmr-finish-01/backend-final5.xml
./.venv/Scripts/python.exe -c "from app.database.migrations import MIGRATIONS; print([m.version for m in MIGRATIONS], len(MIGRATIONS))"
./.venv/Scripts/python.exe -m pip show jme-p0-gate

cd D:/JarvisAI
npx tsc --noEmit
npx jest --runInBand
```

静态扫描：

```powershell
cd D:\JarvisAI\jme
Select-String -Path app\jmr\*.py -Pattern 'INSERT\s+INTO\s+memory_records|UPDATE\s+memory_records|DELETE\s+FROM\s+memory_records|MemoryRecord\(|MemoryCandidate\(|sqlite3\.connect'
# 期望：无输出
```

---

## 9. 停止声明

本任务完成 JMR-02～JMR-07 开发与集成、JMR-08 工程收口与证据归档。**不自动进入 JKG/JPA，不启动生产服务，不启用生产治理开关，不执行生产迁移，不自行宣布 JMR 阶段验收通过。** 等待项目负责人对 JMR-01 独立验收矩阵与 JMR-08 最终交付作出裁定。
