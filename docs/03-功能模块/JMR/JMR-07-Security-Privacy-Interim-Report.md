# JMR-07 阶段性报告：会话交付、基线修正与阻塞说明

**报告日期：** 2026-11-19
**任务来源：** JMR-07 Security & Privacy Engine → JMR-08 → JMR-00～08 统一独立审计（夜间自主开发任务书）
**报告性质：** 阶段性报告。**JMR-07 未完成，JMR-08 与独立审计未启动。**
**实际执行模型：** Claude Haiku 5.5（`claude-haiku-5-5`）。任务书指定的 DeepSeek V4.1 Flash Default 未被执行。
**代码提交：** `478cf06`（已推送）。本报告与 JMR-06 报告更正所在提交仅在本地，尚未推送。

---

## 1. 结论

1. 已推送 `478cf06`：JMR-06 测试不再依赖未提交代码；JMR-07 第一批（标识符凭证守卫）落地；JMR-05、JMR-06 报告中的错误结论已更正。
2. **已推送到 origin 的代码不能独立通过测试。** 干净 checkout 上 379 个用例中 11 个失败，原因是两处已推送代码缺陷和一个被 `.gitignore` 排除的门禁依赖。
3. JMR-07 的隐私分级接入、API 与容器装配，仍只存在于其他负责人的未提交工作中。本任务无权提交这些共享文件。因此 **JMR-07 不能宣布完成**，JMR-08 与独立审计也无法在已提交代码上进行。
4. 需要你决定 A、B、C 三项（第 9 节）。在 B 确定之前，JMR-07 的剩余工作无法推进。

---

## 2. 开工前状态

| 项目 | 状态 |
|---|---|
| 分支 | `main` |
| 开工 HEAD | `5f365fe` |
| origin | `https://github.com/2642086672/JarvisAI.git`，开工时 `HEAD...origin/main` 为 `0 0` |
| 暂存区 | 132 个文件，全部属于其他 Agent，本次未动 |
| 未跟踪文件 | 118 个，本次未动 |
| 其他 Agent 的已修改文件 | `DEVELOPMENT-HANDOFF.md`、`JARVISAI_MASTER_STATUS.md`、`SMALL-ISSUES-BACKLOG.md`、`app.json`、`jme/app/container.py`、`jme/app/jmr/service.py`、`jme/app/governance/projection.py` 等 |

JMR 模块现状：

- `jme/app/jmr/` 中**没有** `security_engine.py` 或 `privacy_engine.py`。隐私分级实现位于 `jme/app/jmr/sensitive.py`（已跟踪，372 行），复用 `jme/app/core/security_gate.py` 与 `jme/app/core/sensitive.py` 的规则。
- 已提交的 `jme/app/jmr/service.py` **不引用** `sensitive` 或 `privacy` 任何符号（HEAD 中计数为 0）。工作区版本有 13 处引用。
- JMR HTTP 路由 `jme/app/api/routes/jmr.py` 未跟踪，`container.py`、`main.py`、`schemas/jmr.py`、`jmr/__init__.py` 等有未提交修改。

---

## 3. 关键发现：此前的基线验证方法无效

项目 P0 门禁插件 `p0_gate_dist/jme_p0_gate/plugin.py` 在导入时把**主工作区** `jme/` 目录插入 `sys.path[0]`，早于 `conftest.py` 执行。

后果：在干净 worktree 中直接运行 pytest，导入的仍是主工作区的 `app` 包，**并没有检验被检出的提交**。因此：

- JMR-05 报告 §7.3 声称的"已提交基线 104/104 通过"**无效**。
- JMR-06 报告 §12.4 "提交物本身只新增/修改上述 3 个代码文件"的表述**不完整**。

正确的验证方法（已写入项目记忆）：在 `git worktree add --detach` 出的目录中，用引导脚本先把 worktree 的 `jme/` 插入 `sys.path[0]`，再 `import app` 并打印 `app.__file__` 确认来源，最后调用 `pytest.main`。

---

## 4. 基线实测

所有数字均在修正导入顺序后得到。

| 运行对象 | 收集 | 通过 | 失败 | 失败归因 |
|---|---|---|---|---|
| 干净 HEAD `5f365fe`，无叠加 | 374 | 354 | 20 | 见下 |
| 干净 HEAD `5f365fe` + 修复后的 JMR-06 测试文件 + 工作区 projection 修复 + 探针 | 374 | 374 | 0 | 验证 JMR-06 测试依赖、projection、探针是三处根因 |
| 干净 HEAD `5f365fe` + 本次改动 + projection 修复 + 探针 | 379 | 378 | 1 | 隐私缺口（见下） |
| **干净 checkout `478cf06`，无叠加** | **379** | **368** | **11** | 见下 |

`5f365fe` 上的 20 个失败：

- **12 个** `test_jmr_cost_governance.py` 用例：依赖未提交的 `JMRConfig.daily_budget_cny` 与 `JMRRunResult.cost_cny`。（JMR-06 报告初稿写为 13 个，已更正。）
- **1 个** `test_jmr_scheduler_engine.py::test_real_jmr_service_integration`：projection 读取失败。
- **7 个** `test_p0_remediation_r4.py` 用例：依赖 `jme/scratch_check.py` 与 `jme/scratch_probe.py`。

`478cf06` 上的 11 个失败：

- **3 个 projection 相关**：`test_wrapper_real_service_allows_and_records_cost`、`test_factory_wires_service_and_governance`、`test_real_jmr_service_integration`。它们在加入 projection 修复后全部通过，已由上一行的叠加验证确认。
- **1 个隐私缺口**：`test_cost_gate_does_not_bypass_privacy`。加入 projection 修复后仍失败，失败点是 `_derived_count == 1`。手机号记忆"我的手机号是 13800138000"产生了派生记录。该测试按规则保留为失败，没有弱化。
- **7 个探针相关**：`test_p0_remediation_r4.py`。

---

## 5. 本次修改

### 5.1 JMR-06 测试去除对未提交字段的依赖

文件：`jme/tests/test_jmr_cost_governance.py`

- `FakeRunResult`：测试内定义的结果类，替代 `JMRRunResult(cost_cny=...)`。
- 配置来源测试：`JMRConfig` 替换为 `types.SimpleNamespace`，`manage_period_spend` 的判定逻辑不变。
- 真实服务测试：日预算不再通过 `JMRConfig(daily_budget_cny=...)` 设置，改为通过 `CostGovernanceConfig` 注入。

**断言全部未改动。** 测试搭建方式有变化，需要审计时注意：预算来源从服务配置改为治理配置。

### 5.2 JMR-07 标识符凭证守卫

目标：凭证形态（`sk-`、`ghp_`、`Bearer` 等）的标识符在任何写入之前被拒绝，不进入设置键、审计详情或成本记录。

| 入口 | 检查内容 | 位置 |
|---|---|---|
| `SchedulerEngine.register_task` 经 `_require_task_id` | task_id，`assert_safe_identifier` | `jme/app/jmr/scheduler_engine.py` |
| `register_task` | batch_id、dedup_key，`assert_safe_identifier` | 同上 |
| `register_task` | metadata，`assert_writable`（递归扫描，无法扫描时 fail-closed） | 同上 |
| `CostGovernedJMRService.run` | task_id、run_id，**在 OBSERVE 分支之前**检查 | `jme/app/jmr/cost_governance.py` |
| `CostGovernance.reserve_run` | task_id、run_id | 同上 |

未修改 `core/security_gate.py` 中的规则本身。

新增 5 个测试：

- 成本文件 3 个：OBSERVE 模式下的凭证 task_id、强制模式下的凭证 run_id、`reserve_run` 直接调用。
- 调度器文件 2 个：凭证 task_id；凭证 batch_id、dedup_key、metadata。

每个测试都断言：拒绝后无持久化记录，且密钥字符串不出现在 `system_settings` 与 `memory_audit_logs` 中。

### 5.3 报告更正

| 文件 | 更正内容 |
|---|---|
| `docs/03-功能模块/JMR/JMR-05-Scheduler-Development-Report.md` | 顶部表格与 §7.3 改为说明此前 104/104 结论无效，并记录修正后的验证结果 |
| `docs/03-功能模块/JMR/JMR-06-Cost-Governance-Development-Report.md` | 新增 §12.5 提交基线验证（更正）；本次将 §12.5 中 "13 个" 改为 "12 个"，并说明探针被 `.gitignore` 忽略 |

---

## 6. 验证结果

| 项目 | 命令 / 范围 | 结果 |
|---|---|---|
| JMR 相关 9 个文件（工作区） | `test_jmr_cost_governance`、`test_jmr_cost_policy`、`test_jmr_scheduler_engine`、`test_jmr_scheduler`、`test_startup_safety`、`test_p0_remediation_gate`、`_r2`、`_r3`、`_r4` | **379 passed，0 failed，0 skipped** |
| 完整后端（工作区） | `pytest tests` | **1463 passed，0 failed，0 skipped**（124.81s） |
| P0 安全门禁 | 上述 9 文件中的门禁 | `collected=67 executed=67 passed=67 failed=0` |
| 提交 `478cf06` 干净 checkout | 同 9 文件，无叠加 | 379 收集，368 通过，11 失败 |

完整后端从 JMR-06 报告中的 1458 增加到 1463，增量来自本次 5 个新增测试。

---

## 7. 问题与修复记录

| 编号 | 问题 | 原因 | 处理 | 状态 |
|---|---|---|---|---|
| F-1 | JMR-06 测试在干净 HEAD 上失败 | 测试依赖未提交的 `JMRConfig`/`JMRRunResult` 字段 | 测试改为自包含，断言不变 | 已修复并推送 |
| F-2 | 凭证形态标识符可进入调度器与成本记录 | 入口缺少标识符检查 | 增加 `assert_safe_identifier` / `assert_writable` 检查点 | 已修复并推送 |
| F-3 | 此前"干净 HEAD 104/104"结论 | 导入路径错误，验证的是工作区 | 修正验证方法，更正报告 | 已更正 |
| F-4 | 调度器集成测试在干净 HEAD 上失败 | 已推送的 `projection.py` 对 POSIX 绝对路径生成错误 URI | 未修复：修复在工作区未提交改动中 | 待决定 A |
| F-5 | 成本路径在 origin 上泄露 PII 派生记录 | 已推送的 `service.py` 无隐私分级调用 | 未修复：修复在工作区未提交的共享文件中 | 待决定 B |
| F-6 | 门禁 r4 在干净 checkout 上失败 | 探针文件被 `.gitignore` 忽略 | 未修复：不擅自改门禁 | 待决定 C |

---

## 8. 剩余问题

| 编号 | 严重程度 | 问题 | 说明 |
|---|---|---|---|
| R-1 | **Critical**（按任务书：隐私泄露） | origin 上 PII 手机号记忆仍产生派生记录 | 隐私门禁接入只存在于工作区未提交的 `service.py`。测试 `test_cost_gate_does_not_bypass_privacy` 保持失败 |
| R-2 | P1 | origin 上所有 POSIX 绝对路径的 JMR 投影读取失败 | `projection.py::_readonly_uri` 缺陷。修复为 7 行单函数改动，已核对工作区 diff 只含该函数 |
| R-3 | P1 | 调度器把"执行前崩溃"的任务**永久取消** | 实测：`T-REAL` 因投影读取错误在 `CREATED` 阶段崩溃，事件序列为 `CREATE → CANCEL`，状态 `CANCELLED`。`scheduler_engine.py` 注释称此设计用于防止无限即时重试。但瞬时基础设施错误会导致任务永久取消，与任务书 §5.3 的"不得永久丢失"有冲突，需要审计确认设计意图 |
| R-4 | P1 | 门禁 r4 依赖被 `.gitignore` 排除的文件 | 任何干净 checkout 都会失败。需决定 C |
| R-5 | P2 | 标识符守卫不拦截 `key=value` 形态 | `security_gate.IDENTIFIER_SCAN_EXCLUSIONS` 排除了 `credential_assignment` 与 `generic_token`。实测 `api_key=abcd1234efgh5678` 可通过守卫。这是现有门禁的设计，是否应对标识符收紧需要决定 |
| R-6 | P2 | JMR-07 范围未完成 | API、容器装配、遗忘流程、查询权限、审批桥接、调度器与安全链路的集成审计均未完成 |
| R-7 | P2 | JMR-06 报告遗留 R-1 至 R-12 仍然开放 | 尤其是 HTTP/容器装配（R-1）未提交 |
| R-8 | 说明 | 测试搭建有变化 | 见 5.1。断言未变，但预算来源由服务配置改为治理配置，审计时应注意 |

---

## 9. 需要你决定的事项

**A. 提交 `projection.py` 的 `_readonly_uri` 修复**
- 7 行单函数改动，工作区 diff 已核对只含该函数。
- 建议提交。修复后 3 个 projection 相关用例会通过。

**B. 共享的未提交 JMR 代码归属与提交方式**
- 涉及：`service.py`、`config.py`、`container.py`、`main.py`、未跟踪的 `api/routes/jmr.py`、`schemas/jmr.py`、`jmr/__init__.py`、`routes/__init__.py` 等。
- 隐私门禁接入（R-1）、API 与容器装配都在其中。
- 需要确定：由谁负责，是整体审阅后一起提交，还是拆成小批次。在此之前，JMR-07 的隐私与装配部分无法在 origin 上完成。

**C. 门禁探针文件**
- 选项一：审阅 `jme/scratch_check.py` 与 `jme/scratch_probe.py` 的内容，决定是否纳入版本控制（需要同时调整 `.gitignore` 第 63 行）。
- 选项二：调整 r4 门禁的依赖。
- 我尚未读取这两个文件的内容。**未经授权，我不会修改 P0 门禁。**

---

## 10. 数据库与安全边界

- DDL：**0**。未修改 `MIGRATIONS`，JME Core Schema 仍为 v6。
- 生产数据库：未写入。全部测试使用隔离的临时数据库。
- 未修改 API Key、生产配置或任何 JME 核心 Schema。
- 审计仅写入 ID、数字、状态与原因码，不写入正文或密钥。

---

## 11. Git 信息

| 项目 | 内容 |
|---|---|
| Branch | `main` |
| 开工 HEAD | `5f365fe` |
| 代码提交（已推送） | `478cf06`：`fix(jmr): self-contained JMR-05/06 tests and identifier credential guard`，6 个文件，+161 / −47 |
| 推送结果 | `5f365fe..478cf06  main -> main`；`HEAD...origin/main` 为 `0 0` |
| 本报告提交 | 仅本地，尚未推送。哈希见 `git log -1 --oneline` |
| Remote | `origin` → `https://github.com/2642086672/JarvisAI.git` |

提交方式：全部使用 `git commit --only -- <路径>`，只包含本任务文件。其他 Agent 的 132 个暂存文件与未跟踪文件均保持原样。未使用 `git add .`、`git add -A`、reset、clean、`checkout .` 或强制推送。

---

## 12. 完成度

| 模块 | 状态 |
|---|---|
| JMR-05 调度引擎 | 已推送。报告已更正。R-3 待审计确认 |
| JMR-06 成本治理 | 已推送。测试自包含。HTTP/容器装配未提交（R-7） |
| JMR-07 安全与隐私 | **部分完成**：标识符守卫已推送。隐私分级接入、API/容器装配、遗忘与查询权限审计均未完成 |
| JMR-08 整体验收 | **未开始** |
| JMR-00～08 独立审计 | **未开始**。应在已提交的树上进行，即 A、B、C 决定之后 |

---

## 13. 下一步

1. 你决定 A、B、C。
2. A 与 C 确定后，我可以提交 projection 修复、处理门禁依赖，并在干净 checkout 上重新测量。
3. B 确定后，我可以在共享代码的所有权范围内完成 JMR-07 的隐私集成审计与 API/容器装配。
4. 上述完成后，再进入 JMR-08，并在已提交的代码上启动独立审计。

在 B 确定之前，我不会自行提交其他负责人的共享文件。
