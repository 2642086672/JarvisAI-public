# JMR 反思与治理模块

> 基线：2026-11-17，HEAD `71311ed`。
> JMR = Jarvis Memory Reflection，是 JME 的**派生模块**：只读权威记忆，产出带来源的 `PENDING` 建议，不写 `memory_records` / `memory_candidates`。
> **重要：JMR 已有 HTTP 路由与 iOS 用户端（记忆 Tab → 整理，JARVIS-NEXT-01-A）。** 自动执行仍关闭；JMR 只生成建议，不直接改写权威记忆。本轮未做真机复测。
>
> 相关：[`MEMORY-SYSTEM.md`](../Memory/MEMORY-SYSTEM.md)、[`DEVELOPMENT-ROADMAP.md`](../../08-路线图/DEVELOPMENT-ROADMAP.md)、`docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md`、`docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md`

---

## 1. 设计目标

1. 对已有 JME 记忆做确定性、可解释的整理：去重、冲突、状态更新、跨记忆总结。
2. 所有输出落现有派生表：`memory_merges` / `memory_corrections` / `memory_summaries`，状态 `PENDING`。
3. 任何建议变成正式记忆必须人工审核 + 现有审批/治理；JMR 不自行批准。
4. 复用 P1 组件：`ReadOnlyProjection`、`TaskRegistry`、`CostGovernor`、`AuditBus`。
5. 默认离线、无 LLM；不联网、不建第二套账本/审计/调度守护进程。
6. 可暂停/恢复/取消、幂等、可追溯来源。

---

## 2. 当前实际实现

| 能力 | 状态 | 证据 |
|---|---|---|
| 核心 Python 库 | ✅ 已落盘 | `jme/app/jmr/` 当前 14 个 Python 文件（含 `bridge.py`） |
| 只读投影 | ✅ | `ReadOnlyProjection.for_module("JMR")` |
| 去重 / 冲突 / 状态 / 分组 | ✅ | `detectors.py` |
| 四类建议落三张派生表 | ✅ | `service.py` / `store.py` |
| 来源追溯 / TTL / 代数 | ✅ | `provenance.py` / `store.py` |
| 幂等 / 暂停 / 恢复 / 取消 | ✅ | `service.py` + `TaskRegistry`；全量通过 |
| 成本/审计补偿 | ✅ | `AuditBus` / `CostGovernor` / `cost_policy.py` |
| 调度策略 | ✅ 已接入 service | `scheduler.py`；定时/条件仍按授权关闭 |
| 安全隐私 | ✅ 已接入 service | `sensitive.py`；CREDENTIAL DENY / PII HOLD |
| HTTP API | ✅ 10 条 | `app/api/routes/jmr.py` |
| Container / main 装配 | ✅ | `container.py` / `main.py` |
| 审核桥接 | ✅ | `app/jmr/bridge.py` |
| iOS 用户端 | ✅ | `src/features/jmr/JmrWorkspace.tsx`（记忆 → 整理；未做本轮真机复测） |
| 独立验收 | ✅ 14 PASS / 0 CONDITIONAL | 独立报告 §11；总体建议仍为 CONDITIONAL（JMR-05/06/07 条件与既有风险） |
| 3 个历史失败测试 | ✅ 已按契约修正 | 见 §7；未删除/降断言 |

---

## 3. 核心代码位置

| 文件 | 作用 |
|---|---|
| `jme/app/jmr/__init__.py` | 公共导出、`build_jmr_service()` |
| `config.py` | `JMRConfig`（页面大小、最大记忆数、阈值、算法版本、成本参数） |
| `records.py` | `SourceRecord` 适配、摘要 |
| `detectors.py` | 去重/冲突/状态/相关分组/摘要草稿 |
| `provenance.py` | `RULES=("MERGE","CONFLICT","STATUS_CHANGE","SUMMARY")`、metadata、确定性 ID、来源校验 |
| `store.py` | `DerivedStore`：只映射三张派生表 |
| `service.py` | `JMRService.run()` 编排、任务/成本/审计补偿 |
| `query.py` | `JMRQueryService` 只读查询门面 |
| `bridge.py` | `JMRReviewBridge`：唯一审核入口、来源二次校验、治理边界 |
| `scheduler.py` | 超时/重试/熔断/批量/优先级/触发判断（接入 service） |
| `cost_policy.py` | 单次/累计成本、日/月/任务预算、降级建议、异常（接入 service） |
| `sensitive.py` | 分级/脱敏/注入隔离（写入前接入 service） |
| `schemas/jmr.py` | JMR 请求/响应契约（已路由） |
| `jme/tests/test_jmr_*.py` | 10 个测试文件（408 用例） |

---

## 4. 接口与数据结构

### 4.1 公共 Python 接口

```python
from app.jmr import build_jmr_service

service = build_jmr_service(manager=manager)
result = service.run(task_id="T-1", run_id="R-1")
```

- `build_jmr_service()` **不安装 P1 表、不激活治理、不改生产开关**；需要 `p1_tasks` 的调用方必须显式 `install_p1_schema`。
- `JMRService.run()` 返回 `JMRRunResult`：`task_id` / `run_id` / `status` / `created` 四键计数 / `skipped_idempotent` / `memory_rows` / `projection_digest` / `failure_reason` / `cost_cny` / `cost_status` / `degradation` / `retry_count` / `retry_eligible` / `expired_voided` / `breaker_tripped`。
- `JMRQueryService`：状态、提案分页、单条详情、冲突列表；P1 表缺失时抛 `JMRUnavailableError(code="p1_schema_missing")`。
- `JMRReviewBridge`：唯一 JMR 审核入口；来源二次校验、TTL、非 PENDING 拒绝、治理边界、审计。

### 4.2 HTTP 端点

`POST /api/v1/jmr/runs`、`GET /runs/{task_id}`、`POST /runs/{id}/pause|resume|cancel`、`GET /proposals`、`GET /proposals/{id}`、`GET /conflicts`、`POST /proposals/{id}/review`、`GET /status`；全部要求 `X-API-Token`。

### 4.3 派生表

| 表 | JMR 写入 | 说明 |
|---|---|---|
| `memory_merges` | `PENDING` | `merged_memory_ids_json`、`new_content`、`new_summary`、`reason` |
| `memory_corrections` | `PENDING` | `memory_id_a/b`、`reason`、`confidence` |
| `memory_summaries` | `PENDING` | `summary_type`、`memory_ids_json`、`content`、`confidence` |
| `memory_records` | **不写** | 仅只读投影 |
| `memory_candidates` | **不写** | 设计明确避开 |

### 4.4 metadata 契约

`metadata_json` 固定键：`source_memory_ids`、`lineage`、`task_id`、`run_id`、`rule`、`algorithm_version`、`projection_digest`、`engine`、`rule_version`、`model_provider`、`model_version`、`prompt_version`、`confidence`、`claim_type`、`evidence`、`expires_at`、`generation`、`review`、`sensitivity`、`source_fingerprint`、`source_watermark`；`extra` 同时保留嵌套与顶层展开。

- `lineage` 必须 `authority=JME`、`table=memory_records`、`memory_id` 匹配。
- 来源校验失败 → `JMRProvenanceError`，不写伪造提案。
- 确定性 ID：`sha256(rule + sorted(source ids) + algorithm_version)`。

### 4.5 状态机（复用 P1 TaskRegistry）

`CREATED → RUNNING → PAUSED → RUNNING`；`RUNNING → SUCCEEDED | FAILED | CANCELLED`；`PAUSED → RUNNING | CANCELLED`；`FAILED → CREATED`（recover 只重置状态，不重放副作用）。

---

## 5. 数据流

```mermaid
flowchart TD
  A[("memory_records ACTIVE")] --> B["ReadOnlyProjection.for_module('JMR')"]
  B --> C["detectors\n去重/冲突/状态/分组"]
  C --> D["JMRService.run\n任务/成本/审计补偿"]
  D --> E[("memory_merges PENDING")]
  D --> F[("memory_corrections PENDING")]
  D --> G[("memory_summaries PENDING")]
  E -. 人工审核 + 审批链 .-> A
  F -. 人工审核 + 审批链 .-> A
  G -. 人工审核 + 审批链 .-> A
```

- JMR 读取 `ACTIVE` 记忆，按 `JMRConfig.max_memories` 上限（默认 200）分页。
- 检测优先级链：`MERGE > STATUS_CHANGE > CONFLICT`。
- 同一批重复触发不产生重复 proposal（幂等键 + 确定性 ID）。
- 暂停/取消在安全点生效；恢复不重复写已写提案（`skipped_idempotent>0`）。

---

## 6. 已实现（2026-11-17 · JMR-FINISH-01）

- JMR-02：真实 HTTP 路由 `app/api/routes/jmr.py`（10 条端点）、Container 懒装配、`main.py` 注册；P1 schema 缺失返回 409 `p1_schema_missing`，无模拟数据。
- JMR-03：`JMRReviewBridge` 是 JMR 派生行唯一审核入口；强制人类 actor、审核时重读源记忆并比对内容哈希/状态/更新时间、来源变化置 `VOID`、写 `P1:JMR_REVIEW:*` 审计；通用 lifecycle 路由对 JMR 行返回 409 `jmr_review_required`。
- JMR-04：provenance 12 键、`evidence`（无正文）、TTL（默认 30 天，只置 `VOID`）、`generation` + source watermark（旧写入不能覆盖新结果）、同 task 并发拒绝。
- JMR-05：阶段超时接入 `scheduler.judge_timeout`；失败重试仅手动（`retry_eligible`）；熔断持久化到 `system_settings` 且只能人工 reset；批次规划；无定时/后台自动执行。
- JMR-06：`cost_policy` 预算视图接入 `JMRService`；仍由现有 `CostGovernor.enforce/record` 执行门禁，日/月键只做同表周期视图，无第二套账本。
- JMR-07：写入前 `sensitive.evaluate`；CREDENTIAL → DENY、PII → HOLD，均不落提案并写 DENY 审计；`sensitivity` 写入 metadata；无在线模型外发。
- 3 个历史失败已按测试契约修正：相似度指标改用 detector 的 `subject_similarity`；`extra` 同时保留嵌套与顶层展开；暂停恢复改为“恢复后等于一次完整 run，第二次 resume 不重复写”。

## 7. 验证状态（当前工作区）

| 项 | 实际值 |
|---|---|
| 后端全量 | 1023 收集 / 1023 通过 / 0 失败 / 0 跳过（最终轮） |
| 门禁 | `27/27 + 40/40`，`filters=none`，`skipped=0` |
| 前端 `tsc` | 退出码 0 |
| 前端 Jest | 467 通过 / 4 跳过 / 0 失败（69 suites 通过，1 skipped） |
| 数据库 | `MIGRATIONS=[1,2,3,4,5,6]`；本任务零 DDL、零迁移 |
| JMR-01 | 独立验收报告：`deliverables/reports/JMR-FINISH-01-JMR01-INDEPENDENT-REVIEW.md`；十四条最终 14 PASS / 0 CONDITIONAL；独立 Agent 建议提交负责人裁定为通过，同时保留 JMR-03 历史口径、JMR-05/06/07 条件与既有风险 |

## 8. 剩余风险（未消除，不得写成已解决）

| 风险 | 说明 |
|---|---|
| JMR-01 未由负责人最终裁定 | 独立 Agent 只出矩阵与建议，不自行宣布 PASS；JMR 未通过独立验收前不得进入 JKG |
| 签名密钥泄露 | `jme/.p1_grant_key` 仍在 Git 历史，需轮换（`JW03-B03`） |
| 身份与授权 | 共享 API Token；无人员级身份；审核 actor 仍只是 claim，`NOT_VERIFIED` |
| 进程内隔离 | 可执行任意 Python 的派生模块无法在单进程内绝对隔离；生产需独立只读进程 + OS 只读句柄 |
| 审计完整性 | 审计字段齐备 ≠ 密码学不可伪造 |
| PII 双授权 | U-02 未接通；当前 PII 全部 HOLD，不进入提案 |
| 成本账本原子性 | `enforce` 前置 / `record` 后置，非 CostBlocked 异常不吞 |

## 9. 明确未做

- 未启动 JKG / JPA / 语音 / 工具模块。
- 未启用定时或后台自动 JMR 任务；`automatic_execution_authorized=false`。
- 未启用生产治理开关，未连接生产库，未执行迁移 / DROP / 备份恢复。
- 未做人员级身份认证；不得宣称已完成。
- 未删除、skip、xfail 任何测试；未降低断言强度；27/40 常量未变。

---

*JMR 是派生模块，不是第二套记忆库；任何“JMR 已上线/已完成最终验收”的说法都必须以负责人裁定为准。*
