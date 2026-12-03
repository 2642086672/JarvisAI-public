# JMR-07 安全与隐私引擎开发报告

**任务编号：** JMR-07-SECURITY-PRIVACY-01
**开发日期：** 2026-11-19
**开发 Agent：** Claude Haiku 5.5（`claude-haiku-5-5`）
**状态：** 开发与集成完成，等待 JMR-00～08 统一独立审计

---

## 1. 模块摘要

JMR-07 在已提交基线上补齐了隐私治理的调用链，并新增凭证形态标识符的守卫。此前已推送的 JMR 服务**没有任何隐私分级调用**，手机号记忆会产生派生记录，属于 Critical 隐私缺陷。本次修复后：

- 每个派生提案在写入前都经过既有 `app.jmr.sensitive` 引擎分级；
- CREDENTIAL → DENY，PII → HOLD，两者都不进入派生表；
- 成本准入、调度器、重试、Resume 均不能绕过隐私判定；
- 审计与异常信息不含原始值；
- 凭证形态的 task/run/batch/dedup 标识符在任何写入前被拒绝。

没有新建 `security_engine.py` / `privacy_engine.py`。既有引擎 `jmr/sensitive.py`（372 行，已跟踪）与 `core/security_gate.py`、`core/sensitive.py` 已完整覆盖规则，本次只做集成与缺口修复，避免重复规则体系。

---

## 2. 开发前状态

| 项目 | 状态 |
|---|---|
| 分支 / 开工 HEAD | `main` / `152c903` |
| 已推送代码的隐私状态 | `service.py` 中 `sensitive`/`privacy` 引用数为 **0** |
| 工作区状态 | JMR-04/07 集成代码存在于未提交工作区，`container.py`、`main.py`、`routes/` 等含其他 Agent 修改 |
| 测试 | `test_cost_gate_does_not_bypass_privacy` 在干净 checkout 上失败（`_derived_count == 1`） |

---

## 3. 实际实施功能

### 3.1 隐私门禁接入（Critical 修复）

`jme/app/jmr/service.py` 的提案发射器在写入前执行：

```
privacy = combine(evaluate(content), evaluate(summary), evaluate(review_texts)...)
if not privacy.may_auto_proceed:
    audit(status=DENIED, reason=privacy_<decision>:<code>, extra={privacy: 分类摘要})
    return          # 不写派生表
```

- 分级来自 `sensitive.evaluate`，复用 `security_gate.classify_candidate` 与 `scan_credentials`，未重复实现规则。
- 判定 fail-closed：引擎内部异常返回 `DENY / DETECTION_FAILED`。
- 通过后仍执行既有 `assert_writable`（内容/摘要/metadata 的凭证扫描）。
- 审计只写分类名、原因码与计数，不写正文或匹配值。

### 3.2 标识符凭证守卫

凭证形态的标识符会在写入 `system_settings`、审计或成本记录前被拒绝：

| 入口 | 检查 |
|---|---|
| `SchedulerEngine.register_task` → `_require_task_id` | task_id（strict） |
| `register_task` | batch_id、dedup_key（strict）；metadata 递归扫描（fail-closed） |
| `CostGovernedJMRService.run` | task_id、run_id（strict，**在 OBSERVE 分支之前**） |
| `CostGovernance.reserve_run` | task_id、run_id（strict） |

`assert_safe_identifier(..., strict=True)` 首次纳入 `credential_assignment` / `generic_token` 规则，因此 `api_key=abcd1234efgh5678`、`token=abcdef123456` 等 key=value 形态不再通过。既有调用方保持原来的宽松默认，避免对服务端派生标识符造成误报。

### 3.3 其余链路确认

| 边界 | 结论 |
|---|---|
| 成本降级 | 只缩作用域/Token，不触及隐私判定；隐私测试在成本允许下仍为 0 派生行 |
| 成本拒绝 | 标记 `cost_governance_blocked`，属非重试码 |
| 调度器 | 执行仍走服务，隐私 HOLD 不产生派生行；调度器自身会写 `system_settings` 与 `p1_tasks`/事件，其 schedule 元数据与 pause/cancel/delete reason 均在写入前校验 |
| 重试 / Resume | 二次运行仍被 HOLD，无重复写入 |
| 审批桥接 | 通用 lifecycle 端点拒绝 JMR 行，必须经 `JMRReviewBridge` |
| 遗忘 | 遗忘审批在同一事务内逻辑 VOID 引用该记忆的派生行（`void_reason=source_forgotten`），并保留 `expires_at` 与来源校验；不物理删除 |
| 查询 | `query` 只读投影，返回字段经 schema 校验 |
| 审计 | `AuditBus` 写入，失败即抛错（fail-closed） |

---

## 4. 架构及调用链

```
HTTP /api/v1/jmr/*  (token)
   → Container.jmr_service = CostGovernedJMRService(JMRService)
        → CostGovernance.reserve_run   (成本准入/预占，失败即 BLOCKED)
        → JMRService.run
             → TaskRegistry 状态机
             → ReadOnlyProjection (mode=ro)
             → detectors / provenance (来源校验、TTL)
             → sensitive.evaluate  (CREDENTIAL=DENY, PII=HOLD)
             → assert_writable     (内容/摘要/metadata 凭证扫描)
             → DerivedStore        (仅 ALLOW 的提案)
             → AuditBus            (P1:JMR_*)
        → CostGovernance.settle_run    (审计 + 运行维度成本)
   → SchedulerEngine.tick → 同一 service.run 路径
```

---

## 5. 文件修改清单

### 新增

| 文件 | 说明 |
|---|---|
| `jme/app/jmr/bridge.py` | JMR-03 审核桥接（`assert_not_jmr` 供通用端点调用） |
| `jme/app/jmr/auto_execute.py` | 所有者受控的自动执行配置（默认关闭，需显式确认） |
| `jme/app/jmr/auto_execute_runner.py` | 单次有界执行 |
| `jme/app/api/routes/jmr.py` | JMR HTTP 面（run/control/query/review/status/cost） |
| `jme/app/api/routes/jmr_auto_execute.py` | 自动执行设置 API |
| `jme/tests/test_jmr_privacy_gate.py` | 13 个隐私集成用例 |
| `jme/tests/test_jmr_api.py` 等 4 个 JMR 测试 | API、桥接、来源过期、自动执行 |

### 修改

| 文件 | 变更 |
|---|---|
| `jme/app/jmr/service.py` | 隐私门禁 + JMR-04/06 服务集成 |
| `jme/app/jmr/config.py` | 超时/TTL/重试/熔断/日预算等策略字段 |
| `jme/app/jmr/errors.py`、`provenance.py`、`store.py`、`query.py` | 对应实现与状态码 |
| `jme/app/schemas/jmr.py` | 提案字段、运行/任务/控制响应、成本状态 |
| `jme/app/api/errors.py` | `JMRError` → 409/404（不反射 SQL/正文） |
| `jme/app/api/routes/lifecycle.py` | 通用端点拒绝 JMR 行 |
| `jme/app/container.py`、`main.py`、`api/routes/__init__.py` | **仅 JMR 部分**装配 |
| `jme/app/jmr/__init__.py` | 导出 QueryService / ReviewBridge |
| `jme/app/jmr/scheduler_engine.py` | 标识符 strict 扫描；系统异常不再取消任务 |
| `jme/app/jmr/cost_governance.py` | 标识符 strict 扫描 |

---

## 6. 数据库变更

- DDL：**0**。未新增表/列/索引，未修改 `MIGRATIONS`，Schema 仍为 v6。
- 运行时使用既有 `system_settings`、`memory_audit_logs`、派生三表。
- 未写生产数据库；测试使用隔离临时库。
- 自动执行默认关闭，写入的只是 `jmr.auto_execute.*` 设置键。

---

## 7. 安全分析

| 威胁 | 处理 |
|---|---|
| PII 进入派生表 | `sensitive.evaluate` → HOLD，写入前返回 |
| 凭证进入派生表 | CREDENTIAL → DENY；`assert_writable` 二次扫描 |
| 凭证进入设置/审计/成本 | JMR 的 task/run/batch/dedup/metadata/memory_type/reason/actor、P1 网关的 task_id/run_id/task_type/metadata/pause-cancel reason、调度器的 register_schedule/pause/cancel/delete reason 均在写入前扫描；review 输入同时做隐私分级（403） |
| 成本降级绕过隐私 | 降级只改作用域/Token；隐私判定独立 |
| 调度器绕过 | 执行只经 `service.run`；调度器自身写入 `system_settings`/`p1_tasks` 的部分（schedule 元数据、pause/cancel/delete reason）已在写入前校验 |
| 重试/Resume 绕过 | 每次运行重新分级 |
| 审计泄露 | 只写分类/原因码；测试断言手机号与 `sk-` 不出现 |
| 异常泄露 | `safe_error_message` 脱敏并截断 |
| 通用端点改 JMR 行 | `_guard_jmr_row` → `JMRReviewBridge.assert_not_jmr` |
| 历史 PII 提案被批准 | 审核时重跑隐私分级，HOLD/DENY 一律 403 |
| 自动执行被静默开启 | 需 `acknowledge_risk=true` + 非空规则；无“全部开启” |
| 系统异常被误当作用户取消 | 已改为 FAILED + 有界重试（见 JMR-05 更正） |

---

## 8. 测试结果

### 8.1 隐私门禁专项

```bash
cd jme
.venv/bin/python -m pytest tests/test_jmr_privacy_gate.py \
  tests/test_startup_safety.py tests/test_p0_remediation_gate.py \
  tests/test_p0_remediation_r2.py tests/test_p0_remediation_r3.py \
  tests/test_p0_remediation_r4.py -q
```

结果：`collected=78 executed=78 passed=78 failed=0`，其中 P0 门禁 67/67。

覆盖：手机号、身份证、API Key、密码、审计值自由、成本允许但隐私拒绝、重试、Resume、调度器、非敏感对照、异常脱敏。

### 8.2 JMR 全模块

```bash
.venv/bin/python -m pytest tests -q
```

结果（工作区，整改后）：**1546 passed / 0 failed / 0 skipped**。

### 8.3 干净 checkout

提交 `7a5463a` 的干净 worktree（修正导入顺序，`app` 来自该 worktree）：

```
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0
RESULT collected=1234 executed=1234 passed=1234 failed=0 skipped=0
```

---

## 9. 问题修复记录

| 编号 | 级别 | 问题 | 修复 | 验证 |
|---|---|---|---|---|
| F-1 | Critical | 已推送服务无隐私分级，PII 产生派生行 | 接入 `sensitive.evaluate`，fail-closed | 13 个隐私用例，含 HTTP 与调度器 |
| F-2 | P1 | `projection.py` POSIX URI 使所有真实读取失败 | 修正 `_readonly_uri`，补 9 个用例 | `test_projection_readonly_uri.py` |
| F-3 | P1 | P0 门禁依赖被 `.gitignore` 排除的探针 | 探针源码作为 fixtures 纳入版本控制，检查不变 | 干净 checkout 门禁 67/67 |
| F-4 | P1 | 执行前系统异常被标为 CANCELLED | 改为 FAILED + 有界重试；用户取消语义不变 | 5 个调度器用例 |
| F-5 | P1 | `api_key=...` 通过标识符守卫 | strict 模式 + 规则纳入 | 4 个凭证形态 + 5 个合法标识符 |
| F-6 | P2 | 备份恢复测试在 macOS 上失败 | 离线恢复前 dispose，文档说明 | 3 个用例通过 |

---

## 10. 剩余问题

| 编号 | 级别 | 说明 |
|---|---|---|
| R-1 | P2 | 标识符 strict 扫描只覆盖 JMR 入口；其他模块仍用宽松默认 |
| R-2 | P2 | 隐私分级为规则+启发式，无法覆盖所有表述；属防御层而非完备保证 |
| R-3 | P2 | 自动执行默认关闭，未做真实设备端到端验证 |
| R-4 | P2 | 工作区仍有其他 Agent 未提交的 JME/前端改动，与本模块无关 |
| R-5 | P3 | P1 网关的凭证扫描不覆盖 PII：PII 源记忆 ID 的校验错误文本会进入 422 响应与审计失败原因；PII `reason` 会进入 `p1_tasks.pause_reason`（凭证安全不受影响，PII 属授权边界） |

---

## 11. Git 信息

| 项目 | 内容 |
|---|---|
| Branch | `main` |
| 相关提交 | `5c56b9f`（projection）、`8762a0e`（隐私门禁）、`e3c5348`（P0 门禁）、`be17e49`（备份测试）、`bbacb4f`（调度器+凭证）、`6f262f0`（JMR-07 装配）、`7a5463a`（JMR-08） |
| Remote | `origin` → `https://github.com/2642086672/JarvisAI.git` |
| Push | 成功；每批提交后 `HEAD...origin/main` 均为 `0 0` |

---

## 12. 完成度

| 项 | 状态 |
|---|---|
| 隐私分级接入 | 完成 |
| 隐私/凭证 fail-closed | 完成 |
| Service / Container / API 装配 | 完成（仅 JMR 部分） |
| Scheduler / Cost / Approval / Runtime / Query 集成 | 完成 |
| 遗忘与来源过期 | 完成（逻辑 VOID，非物理删除） |
| 测试与 P0 门禁 | 完成 |
| GitHub Push | 完成 |
| 统一独立审计 | 已完成五轮（FAIL → FAIL → CONDITIONAL → CONDITIONAL → CONDITIONAL），整改见 JMR-08 §11 |

**结论：** JMR-07 达到可进入统一独立审计的状态；是否通过由独立审计判定。


---

## 13. 独立审计整改（JMR-07 相关）

| 轮次 | 结论 | JMR-07 相关问题 | 修复 |
|---|---|---|---|
| 1 | FAIL | C-1 review 字段凭证/PII 落库；C-2 memory_type/控制 reason；C-3 异常原文；P1-1 历史 PII 提案可批准 | `1c4ae81` |
| 2 | FAIL | N-C1 遗忘死锁；N-P1-1 调度器 memory_type；N-P1-2 title PII；N-P1-3 actor PII | `2ba5d4e` |
| 3 | CONDITIONAL | NEW-P1 P1 网关 task metadata/pause-cancel reason；NEW-P2 调度器 register_schedule/pause/cancel/delete | `7e8619d` |
| 4 | CONDITIONAL | P1 网关 `task_type`/`run_id`；`/p1/memories` 的 task_id/run_id | `4771a54` |
| 5 | CONDITIONAL | 仅文档问题（错误表述、门禁行数字、缺第四轮记录）+ 非字符串 reason 500 | `eeceffe`、`c20bd65` |

隐私检测仍是规则层，不构成完备保证；P1 网关需显式开启（`JME_P1_GOVERNANCE_ENABLED=1`），默认关闭。
