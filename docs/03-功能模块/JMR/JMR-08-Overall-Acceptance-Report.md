# JMR-08 整体验收报告

**任务编号：** JMR-08-OVERALL-ACCEPTANCE-01
**验收日期：** 2026-11-19
**执行 Agent：** Claude Haiku 5.5（`claude-haiku-5-5`）
**基准提交：** `7a5463a`
**状态：** 集成验收完成，等待 JMR-00～08 统一独立审计

---

## 1. 总体结论

JMR-00～JMR-08 的服务端链路已在**已提交的代码**上打通并通过全量测试。`7a5463a` 的干净 checkout 为 **1234 passed / 0 failed / 0 skipped**，P0 门禁 **67/67 实际执行**。

本报告只声明"集成与验收测试通过"，不声明"独立审计通过"。

---

## 2. 架构验收

实际链路（全部为真实实现，无 stub）：

```
HTTP /api/v1/jmr/*  (X-API-Token)
  → Container.jmr_service        = CostGovernedJMRService(JMRService)
  → Container.jmr_query_service  = JMRQueryService（只读投影）
  → Container.jmr_review_bridge  = JMRReviewBridge（唯一 JMR 审核入口）
  → JMRService.run
       TaskRegistry → ReadOnlyProjection(mode=ro) → detectors
       → provenance/TTL → 隐私分级 → assert_writable → DerivedStore
       → AuditBus
  → CostGovernance.reserve/settle
  → SchedulerEngine.tick（同一 service 实例）
```

| 检查项 | 结果 |
|---|---|
| 未装配模块 | 无：service、query、bridge、cost、scheduler 均经 container 暴露并有测试 |
| 重复治理逻辑 | 无新增规则集；隐私/凭证复用 `core.sensitive` 与 `security_gate` |
| 安全绕过 | 未发现：所有写入经隐私分级 + `assert_writable` |
| 成本绕过 | 成本准入在执行前；拒绝码非重试 |
| 审批绕过 | 通用 lifecycle 端点拒绝 JMR 行 |
| 重试绕过 | 每次运行重新分级与准入 |
| 状态不一致 | 服务异常 → FAILED；成功 → SUCCEEDED；用户取消 → CANCELLED |
| 审计缺失 | reserve/settle/release/degrade/deny/proposal 均有记录 |
| 数据丢失 | 派生提案逻辑 VOID（`expires_at`），无物理删除 |

---

## 3. API 验收

| 端点 | 方法 | 令牌 | 覆盖测试 |
|---|---|---|---|
| `/api/v1/jmr/runs` | POST | 401 无令牌 | API + 验收 |
| `/api/v1/jmr/runs/{task_id}` | GET | 401 | 验收矩阵 + 404 |
| `/runs/{task_id}/pause` `/resume` `/cancel` | POST | 401 | 验收矩阵 + 生命周期 |
| `/api/v1/jmr/proposals` | GET | 401 | 验收 + 查询 |
| `/api/v1/jmr/proposals/{id}` | GET | 401 | 验收 + 详情 |
| `/api/v1/jmr/conflicts` | GET | 401 | 验收矩阵 |
| `/api/v1/jmr/status` | GET | 401 | API |
| `/api/v1/jmr/cost` | GET | 401 | 验收 + 账本字段 |
| `/api/v1/jmr/auto-execute` | GET/POST | 401 | 验收矩阵 + 自动执行用例 |
| `/api/v1/jmr/scheduler` | GET | 401 | 调度器状态（只读） |
| `/api/v1/jmr/scheduler/tick` | POST | 401 | 单次调度，含 stale RUNNING 恢复 |

- 错误映射：`JMRError` → 409，`JMRNotFoundError` → 404，隐私拦截 → **403**；响应不反射 SQL、正文或 traceback。
- 幂等：`resume=True` 重复运行不重复写派生行，`skipped_idempotent > 0`。
- 任务/运行状态：`/runs/{id}` 与任务注册表一致。

---

## 4. Container 验收

`tests/test_jmr08_acceptance.py::test_container_exposes_wired_jmr_services` 断言：

- `container.jmr_service` 是 `CostGovernedJMRService`；
- `container.jmr_cost_governance` 是 `CostGovernance`；
- `container.jmr_query_service`、`container.jmr_review_bridge` 存在；
- 包装器委托的是真实服务实例（同一 `task_registry` / `audit_bus`）。

另有：容器包装器下隐私门禁生效（0 派生行）、容器服务可直接驱动调度器并成功。

---

## 5. 数据库验收

| 项 | 结果 |
|---|---|
| Schema 版本 | **v6 不变**（`MIGRATIONS[-1].version == 6`） |
| DDL | **0**（表集合在 JMR 运行前后完全一致） |
| Migration | 未新增、未修改历史迁移 |
| 生产数据库 | 未访问、未写入 |
| 数据删除 | 无物理删除；派生结果逻辑 VOID |
| 自动执行 | 默认关闭，仅写 `system_settings` 中的 `jmr.auto_execute.*` |

---

## 6. 测试结果

### 6.1 工作区（含其他 Agent 未提交工作）

```
.venv/bin/python -m pytest tests -q
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0
RESULT collected=1518 executed=1518 passed=1518 failed=0 skipped=0
```

### 6.2 干净 checkout（`7a5463a`，修正导入顺序）

```
APP_FROM .../accept-DOu5bG/jme/app/__init__.py
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0
RESULT collected=1234 executed=1234 passed=1234 failed=0 skipped=0
```

工作区比干净 checkout 多出的用例属于其他模块未提交的测试文件。

### 6.3 分类覆盖

| 类别 | 命令范围 | 结果 |
|---|---|---|
| JMR 全模块 | `tests/test_jmr_*.py` | 全绿 |
| P0 安全门禁 | `test_p0_remediation_gate/_r2/_r3/_r4`、`test_startup_safety` | 67/67 |
| P1 Governance | `test_p1_governance*.py` | 全绿 |
| API | `test_jmr_api.py`、`test_jmr08_acceptance.py` | 全绿 |
| Container | `test_jmr08_acceptance.py` | 全绿 |
| Scheduler | `test_jmr_scheduler*.py`（含真实服务集成） | 全绿 |
| Cost | `test_jmr_cost_governance.py`、`test_jmr_cost_policy.py` | 全绿 |
| Security / Privacy | `test_jmr_security.py`、`test_jmr_privacy*.py` | 全绿 |
| Database integrity | `test_jmr08_acceptance.py`、迁移断言 | 全绿 |

未删除、未跳过、未修改预期以制造通过；唯一改写的既有断言是把"执行前异常 → CANCELLED"改为"→ FAILED"，因为原断言固化了被明确要求修复的缺陷。

---

## 7. 验收中发现并修复的问题

| 编号 | 级别 | 问题 | 修复 | 提交 |
|---|---|---|---|---|
| A-1 | Critical | 已推送服务无隐私分级，PII 产生派生行 | 接入隐私分级，fail-closed | `8762a0e` |
| A-2 | P1 | POSIX 绝对路径使所有投影读取失败 | `_readonly_uri` 修正 + 9 用例 | `5c56b9f` |
| A-3 | P1 | P0 门禁依赖被忽略的探针文件 | 探针作为 fixtures 纳入，检查不变 | `e3c5348` |
| A-4 | P1 | 执行前异常被标为 CANCELLED，任务永久丢失 | FAILED + 有界重试 | `bbacb4f` |
| A-5 | P1 | `api_key=...` 通过标识符守卫 | strict 扫描 | `bbacb4f` |
| A-6 | P1 | JMR 无 HTTP/容器装配，成本报告无端点 | 装配 + `/jmr/cost` | `6f262f0`、`7a5463a` |
| A-7 | P2 | 备份恢复测试在 macOS 失败 | 离线恢复前 dispose | `be17e49` |

---

## 8. 剩余问题

| 编号 | 级别 | 说明 |
|---|---|---|
| R-1 | P2 | 成本治理默认 OBSERVE（未配置预算时不做拒绝），需部署时显式配置 |
| R-2 | P2 | 工作区仍有其他 Agent 的未提交 JME/前端改动，未纳入本任务 |
| R-3 | P2 | 自动执行未做真实设备端到端验证 |
| R-4 | P2 | 隐私检测为规则层，非完备保证 |
| R-5 | P3 | 无成本/调度 UI |

---

## 9. Git 信息

| 项目 | 内容 |
|---|---|
| Branch | `main` |
| 验收基准 | `7a5463a` |
| Remote | `origin` → `https://github.com/2642086672/JarvisAI.git` |
| Push | 成功；`HEAD...origin/main` = `0 0` |

---

## 10. 完成度与后续

| 项 | 状态 |
|---|---|
| 架构链路 | 完成 |
| API 验收 | 完成 |
| Container 验收 | 完成 |
| 数据库验收（v6 / 零 DDL） | 完成 |
| 全量测试 | 完成（干净 checkout 1234/1234） |
| P0 门禁 | 完成（67/67 实际执行） |
| 统一独立审计 | **下一步** |

**建议：** 以 `7a5463a` 为审计基线启动 JMR-00～JMR-08 统一独立审计。本报告不构成审计结论。

---

## 11. 独立审计（第一轮）与整改

第一轮独立审计对 `afd78da` 出具 **FAIL**，发现 3 个 Critical 与 10 个 P1；第二轮审计对整改后的 `40ecf8e` 仍出具 **FAIL**，发现 1 个 Critical（遗忘流程死锁）、4 个 P1、4 个 P2、4 个 P3；第三轮审计对 `2ba5d4e` 出具 **CONDITIONAL**（9 项全部 FIXED，新增 1 个 P1、1 个 P2、3 个 P3）。各轮问题已分别在 `1c4ae81`、`40ecf8e`、`2ba5d4e`、`7e8619d`、`4771a54` 及第五轮整改提交修复，`jme/tests/test_jmr08_audit_fixes.py` 现含 28 个回归用例。

| 编号 | 问题 | 修复 | 验证 |
|---|---|---|---|
| C-1 | 凭证/PII 经 review `actor`/`reason`/`corrected_content` 进入派生表与审计 | 写入前凭证扫描 + 隐私分级；HOLD/DENY 返回 403 | 3 个用例（凭证、手机号、corrected_content） |
| C-2 | 凭证经 `memory_type`、暂停/取消 `reason` 进入 `p1_tasks`/事件/调度元数据 | 服务边界 `assert_safe_text`，先于任何写入 | 2 个用例 |
| C-3 | 异常原文（含密钥）持久化到任务与审计 | `safe_error_message` + 活性令牌脱敏 | 1 个用例 |
| P1-1 | 历史 PII 提案可被批准写入 `memory_records` | 审核时重跑隐私分级，拒绝 HOLD/DENY | 1 个用例（SUMMARY/MERGE/CORRECTION 载荷字段） |
| P1-2 | 派生写入成功后审计失败，留下无审计行 | 审计失败即 VOID 该提案并失败本次运行 | 代码路径 + 全量回归 |
| P1-3 | 结算审计失败被吞掉并释放预占，消耗丢失 | 不再释放；过期预占仍可结算 | 2 个用例 |
| P1-4 | `JME_JMR_COST_*` 环境变量被 `JMRConfig` 默认值覆盖 | 显式环境变量优先 | 1 个用例 |
| P1-5 | `manage_period_spend` 导致日/月花费重复计 | 结算层已**完全移除**日/月写入，服务独占周期记账（`2ba5d4e` 后该配置项不再生效） | 1 个用例（0.06 而非 0.12） |
| P1-6 | `resume=true` 可绕过 RUNNING 并发保护 | 仅控制端 resume 写入一次性标记；并发仍冲突 | 2 个用例 |
| P1-7 | 调度器未暴露、无生产宿主 | `Container.jmr_scheduler` + `GET /jmr/scheduler`、`POST /jmr/scheduler/tick`（令牌保护，含 stale RUNNING 恢复） | 2 个用例 |
| P1-8 | 遗忘后 JMR 派生副本仍可用 | 审批步骤内逻辑 VOID 引用该记忆的派生行 | 真实遗忘流程用例（见 §11.3） |
| P1-9 | 阶段超时只在阶段结束后检查 | 提案生成循环内检查 | 代码路径 |
| P1-10 | 自动执行开关未审计 | enable/disable 写 `AuditLog` | 1 个用例 |

### 11.1 第二轮审计与整改

| 编号 | 问题 | 修复 |
|---|---|---|
| N-C1 | 有派生行时遗忘审批在审批事务内另开会话，SQLite 死锁，5 秒后 503，记忆仍 ACTIVE | `void_by_source_memory(..., session=审批会话)`；真实遗忘流程用例覆盖 |
| N-P1-1 | 调度器 `register_task(memory_type=凭证)` 写入 `p1_tasks`/调度元数据 | 注册前 `assert_safe_text` |
| N-P1-2 | `memory_summaries.title` 含 PII 仍可批准并写入 `memory_records.summary` | 审核隐私载荷加入 `title` |
| N-P1-3 | review `actor` 含 PII 被写入审计与派生元数据 | `actor` 参与隐私分级；拒绝时审计写 `REDACTED` |
| N-P1-4 | `JME_JMR_DAILY_BUDGET_CNY` 只被当作"已设置"，值未读取，预算被静默禁用 | 读取实际环境变量值 |
| N-P2-1 | resume 标记读取/写入分离，存在 TOCTOU | 单条条件 UPDATE 原子消费 |
| N-P2-2 | `JME_JMR_COST_MANAGE_PERIOD_SPEND=1` 时仍重复计 | 结算层完全不再写日/月账 |
| N-P2-3 | 自动执行开关先写设置后写审计 | 审计失败即回滚为关闭 |
| P3-1 | 容忍式手机号规则无边界，长数字串误判 | 增加数字边界 |

### 11.2 修正后的验收数据

| 项 | 结果 |
|---|---|
| 干净 checkout（第五轮整改后） | **1546 passed / 0 failed / 0 skipped** |
| P0 门禁 | 安装插件行 `collected=1546 executed=1546 passed=1546 failed=0 skipped=0 collect_only=False ok=True`；安全子集 `collected=67 executed=67 passed=67`（均非 collect-only） |
| 工作区全量 | 1546 passed |
| Schema | v6 不变，零 DDL |
| 审计回归用例 | 28 个 |

### 11.3 仍存在的边界（不影响本轮整改目标）

- 隐私/凭证检测为规则层，不是完备保证（原 JMR-07 R-2）。
- 调度器为拉取式，需要宿主或运维调用 tick；未内置守护线程（有意为之）。
- 成本治理默认 OBSERVE，生产需显式配置预算。
- 第三轮独立审计结论为 **CONDITIONAL**：第二轮 9 项全部 FIXED，但发现 P1 网关 task metadata/pause-cancel reason 与调度器 sibling 方法的新凭证路径（已在本报告对应提交修复），以及文档一致性问题（已更正）。

---

## 12. 后续说明（JMR-JKG-AUDIT-FIX-01，2026-11-20）

§1 至 §11 保持完成时的原文，不改写历史。本节只补充测试计数的环境前提（独立审计 C-3）。

### 12.1 1546 与 1545 + 1 skipped 的差异

§6、§11.2 的“1546 passed / 0 failed / 0 skipped”是在 FastEmbed 模型已可用的环境里得到的。2026-11-20 独立审计在当前开发机上重跑得到：

| 项 | 结果 |
|---|---|
| 收集 | 1546 |
| 通过 / 失败 / 跳过 | 1545 / 0 / 1 |
| 被跳过的用例 | `test_embedding.py::test_fastembed_real_onnx_generation` |
| P0 门禁 | 安全子集 `67/67` 通过；总对账 `FAIL execution reconciliation`，exit 2 |

原因：该机器上 FastEmbed 的 `model_optimized.onnx` 缓存为 0 字节，且 huggingface.co 不可达，用例因此 `skip`；P0 门禁把任何 skip 判为执行对账失败。这是**环境性**差异，与 JMR、JKG 代码无关，§11.2 的 1546 并没有错：0 skipped 本身说明当时该用例是执行了的，即当时模型可用；两次结果的差别来自运行环境，不来自代码。

验收口径应写成：1546 收集；模型可用时 1546 passed / 0 skipped；模型不可用时 1545 passed / 1 skipped，且 GATE exit 2。出现后者不应记为 JMR 或 JKG 缺陷。
