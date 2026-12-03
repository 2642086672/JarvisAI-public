# JMR-JKG-AUDIT-FIX-01 整改验证报告（实施方自检）

- 报告性质：**实施方自检**，不是独立复审
- 日期：2026-11-20
- 被验证对象：`d012230`（`fix: JMR-JKG-AUDIT-FIX-01 address audit B-1 and B-3, document B-2 and C-1..C-3`）
- 审计基线：`7f813cd`（先前独立审计报告 `deliverables/reports/JMR-06-08-JKG-CORE-01-INDEPENDENT-AUDIT.md` 的基线）
- 验证时 `git rev-parse HEAD` 与 `git rev-parse origin/main`：均为 `d012230621c8ff10d571972eb99e03ad937d28f3`，`git status -sb` 无领先/落后
- 验证方式：代码阅读 + 三个只读探针（项目树外 `D:/audit_probe_tmp/`）+ 完整后端套件重跑 + 提交卫生核对

## 0. 独立性声明（先读）

本报告由**实施本次修复的 Agent** 编写。按复审任务书 `docs/04-开发记录/JMR/JMR-JKG-AUDIT-FIX-01-Re-Review-Brief.md` 第 1 节的限定，复审必须交给**没有参与修复**的 Agent；因此：

1. 本报告**不是** `deliverables/reports/JMR-JKG-AUDIT-FIX-01-RE-REVIEW.md`，不占用该路径。
2. 本报告**不**宣布审计通过，**不**关闭 B-1、B-2、B-3、C-1、C-2、C-3 中的任何一项；文中的"关闭/有条件关闭"一律是**自检结论**，最终判定权在独立复审者。
3. 本报告的作用是把"实施方自己能拿出的证据"固定下来，供独立复审者直接复核或推翻。

### 0.1 复审后更正（重要）

独立复审 `deliverables/reports/JMR-JKG-AUDIT-FIX-01-RE-REVIEW.md` 已完成，结论 **有条件通过**：B-1、B-2、B-3、C-2、C-3 关闭，**C-1 未关闭**（新发现 N-1，B 级）。本报告据此更正两处：

- §5 的 C-1 结论：从"有条件关闭"改为 **未关闭**。我最初的 C-1 探针用 `GovernanceConfig.from_env()` 模拟容器，而真实容器用的是 `GovernanceConfig()` 默认值，导致 §19.1 表 4 行被判为"一致"。真实行为已用 `probe_fix01_c1_container.py` 重新确认。
- §1 摘要表与 §9 的 V-1 同步更新。

其余各项（B-1、B-2、B-3、C-2、C-3）与独立复审结论一致。最终判定以独立复审报告为准。

---

## 1. 自检结论摘要

| 编号 | 审计原问题 | 自检结论 | 依据 |
|---|---|---|---|
| B-1 | JMR `_classify` 丢弃宽容凭证类别，`密码 hunter2` 判 ALLOW | **有条件关闭** | 目标形态全部 DENY；英文 `password is …` 等形态仍 ALLOW（审计 §6.4 已披露）；误报类别比报告举例更宽，但仍属报告描述的同一形态 |
| B-2 | 4 个脱敏/隔离辅助函数无调用方；JMR-07 开发报告过期 | **关闭（文档项）** | 4 个函数仍无生产调用方；报告 §7-5/§10 已标注过期并指向 §12；§12 的事实声明逐条属实 |
| B-3 | `list_nodes` 不隐藏也不标注已遗忘来源节点 | **关闭** | 每个条目都带 `source_memory_status` / `source_memory_valid`，与 `get_node` 逐条一致；不隐藏、分页/过滤/排序不变；5 个用例覆盖遗忘、分页、共享来源、未知来源、哨兵 |
| C-1 | 两套成本环境变量，文档未说明 | **未关闭（复审后更正）** | §19.1 表 4 行与真实容器路径不符：`task_budget_cny`、`task_token_limit`、`task_call_limit`、`rate_limit_per_minute` 实际固定为 0，`JME_P1_*` 不生效（N-1）。见 §5 与独立复审 §2.4 |
| C-2 | `enforcement=on` 且预算全 0 的行为未记录 | **关闭** | 文档 §19.2 与 `should_govern` / `_budget_view` / `_evaluate_checks` 一致；3 个特征测试锁定真实行为；代码未改 |
| C-3 | 1546 与 1545 + 1 skipped 的差异 | **关闭** | 本次 `-rs` 完整套件：1573 passed / 0 failed / 1 skipped，被跳过用例与原因已由 `-rs` 直接确认 |

**整体：无 A 级新发现。** 独立复审后更正：**C-1 未关闭**（N-1，B 级，§19.1 表 4 行错误，见 §5）；另有 1 条有界性能注记（V-2）与已披露残留的复述（V-3、V-4）。

---

## 2. B-1 凭证分类漏判

### 2.1 变更

`jme/app/jmr/sensitive.py`（LF）`_classify`：把 `classify_candidate` 返回的第二个元素（宽容凭证类别）与 `scan_credentials` 的类别取并集。当前实现：

```python
cred_hits = scan_credentials(text, exact_tokens=exact_tokens)
credentials = {hit.category for hit in cred_hits}
_, tolerant_credentials, pii = classify_candidate(text)
credentials.update(tolerant_credentials)
return sorted(credentials), sorted(pii)
```

`classify_candidate` 的返回值确为 `(blocked: bool, credential_categories, pii_categories)`，报告 §2 对任务书示例 `cred_extra, _, pii = …` 的 `TypeError` 判断属实；现写法解包正确。

### 2.2 复现（只读探针 `probe_fix01_report.py`，`app.__file__` 指向 `D:\JarvisAI\jme`）

| 输入 | JMR `evaluate` | 核心门 `assert_writable` |
|---|---|---|
| `密码 hunter2` | **DENY** | PASS |
| `口令 abc12345` | **DENY** | PASS |
| `passcode hunter2` | **DENY** | PASS |
| `ｐａｓｓｃｏｄｅ hunter2` | **DENY** | PASS |
| `验证码请注意查收短信里面的内容是 778899` | **DENY** | PASS |
| `密码是 hunter2` | **DENY** | BLOCK |
| `我的密码 hunter2` / `账号密码 hunter2` | **DENY** | PASS |
| `密码：hunter2` / `密码:hunter2` / `pwd: hunter2` | **DENY** | BLOCK |

审计原发现的两条输入（`密码 hunter2`、`口令 abc12345`）已由 ALLOW 变为 DENY，核心门未改动（`git diff 7f813cd HEAD -- jme/app/core` 为空）。

### 2.3 仍然 ALLOW 的凭证形态（审计 §6.4 已披露，非本次回归）

探针 `probe_fix01_report2.py` 实测仍为 ALLOW / 核心门 PASS：

- `password hunter2`、`my password is hunter2`、`the password is hunter2`
- `password：hunter2`、`ｐａｓｓｗｏｒｄ: hunter2`、`ｐａｓｓｗｏｒｄ：hunter2`
- `pin 4821`

这些形态在修复前也是 ALLOW，修复只覆盖中文 `密码/口令` 与 `passcode` 的宽容规则，**没有**扩大英文规则的覆盖面。因此 B-1 应表述为"审计所指的两条中文无分隔符形态已修复"，而不是"凭证漏判已全部修复"。

### 2.4 误报

`probe_fix01_report.py` / `probe_fix01_report2.py` 新增样本（报告 §3.3 只举了 3 条）：

| 输入 | 结果 |
|---|---|
| `密码 policy 已更新` | **DENY（误报）** |
| `我用密码manager` | **DENY（误报）** |
| `Use a passcode lock on your phone` | **DENY（误报）** |
| `密码 hash 使用 bcrypt` | **DENY（误报）** |
| `密码 rotation 每季度一次` | **DENY（误报）** |
| `密码 vault 已同步` | **DENY（误报）** |
| `口令 policy 已更新` | **DENY（误报）** |
| `密码 reset 邮件已发送` | **DENY（误报）** |
| `passcode lock 已开启` | **DENY（误报）** |
| `密码 需要定期更换` | ALLOW |
| `密码 123 位数` | ALLOW |
| `password reset 邮件已发送` | ALLOW |
| `password policy` / `password manager` | ALLOW |
| `密码学` / `密码管理器` / `修改密码功能` / `密码强度` / `忘记密码流程` | ALLOW |

结论：误报的**类别**与报告 §3.3 的描述一致（"`密码` / `passcode` 后面紧跟一个普通英文单词"），但命中的常见笔记形态比报告列出的 3 条更多。影响面仅限 JMR 提案路径：提案记 DENIED 审计且不写入，用户原记忆不受影响。失败关闭的取舍是否接受，仍需负责人裁定。

### 2.5 测试

`jme/tests/test_jmr_privacy.py` 新增 19 个用例（5 参数化 + 6 个独立 + 10 参数化 + 1 超集断言，含既有严格规则回归）。断言覆盖决定值、级别、原因码、`required_grants`、`may_auto_proceed`，并用 `_no_value_leaks` 断言响应渲染里不含密钥值；`test_jmr_credential_categories_are_never_weaker_than_the_gate_classifier`（第 227 行）断言 JMR 类别是核心分类器的超集。

---

## 3. B-3 `list_nodes` 来源状态

### 3.1 变更

- `jme/app/jkg/query.py`：`list_nodes` 先 `statuses = self._memory_statuses(node.source_memory_id for node in rows)`，再逐条 `node_payload(node, source_memory_status=statuses.get(...))`。
- `jme/app/jkg/serialization.py`：`node_payload` 的默认值改为哨兵 `_NOT_LOOKED_UP`。语义：没查 → 省略两个键；查过但记忆行不存在 → `source_memory_status=None`、`source_memory_valid=False`。

### 3.2 调用方核对（`aft_callgraph` + grep）

`node_payload` 的全部调用方：

| 调用方 | 是否传 `source_memory_status` | 输出是否变化 |
|---|---|---|
| `JkgQueryService.get_node`（query.py:95） | 是 | 否 |
| `JkgQueryService.list_nodes`（query.py:136） | 是（本次新增） | 新增两个键 |
| `JkgQueryService.neighbors`（query.py:306） | 是 | 否 |
| `JkgService.upsert_node`（service.py:179, 199, 206） | 是 | 否 |

即：除 `list_nodes` 外，没有任何调用方依赖"省略默认值"的旧行为，哨兵没有改变它们的输出；唯一直接依赖默认值的是新测试本身。

### 3.3 行为核对

- 不隐藏：测试 `test_list_nodes_labels_forgotten_source_without_hiding_it`（第 696 行）断言遗忘后 `page["total"] == 2` 且两个节点都在返回里，仅 `source_memory_valid` 变为 `False`。
- 与 `get_node` 一致：同一用例逐条比对两个字段。
- 分页/过滤/排序不变：`test_list_nodes_labels_survive_filters_and_paging`（第 723 行）覆盖 `entity_type` 过滤与 `limit/offset`。
- 只靠读路径：用例用 `lifecycle.forget(..., confirm=True)` 造成 `DELETED`，**不调用** `sync_memory`。
- 未知来源：`test_list_nodes_reports_an_unknown_source_as_invalid`（第 763 行）。
- 哨兵语义：`test_node_payload_omits_validity_only_when_source_was_not_looked_up`（第 774 行）。

### 3.4 性能注记（V-2，C 级）

`_memory_statuses`（query.py:65-70）只是**按 memory_id 去重**，内部仍对每个不同的 id 调一次 `_memory_status` → `ReadOnlyProjection.read_memory` → `_read_one`，而 `_read_one` 每次都 `_open_readonly` 新开一个 SQLite 连接（projection.py:178-184）。因此 `list_nodes(limit=100)` 最坏会多开 100 个只读连接。

- 不是经典 N+1（已去重，且被 `MAX_PAGE_SIZE=100` 限界），当前无路由、无消费方，**不构成阻断**。
- 若后续接线且列表量变大，应改成一次 `WHERE id IN (...)` 的批量查询。
- 复审任务书第 3 节 B-3 第 3 条写的是"应使用 `_memory_statuses` 批量查询"——该方法名为批量，实为去重循环，建议复审时按实际行为记录。

---

## 4. B-2 未接线辅助函数

| 核对项 | 结果 |
|---|---|
| `redact_for_log` / `wrap_untrusted` / `build_prompt_segments` / `audit_detail` 的生产调用方 | `grep jme/app` 仅命中 `app/jmr/sensitive.py` 自身定义与内部互调，**无外部调用方** |
| `app/jmr/` 的日志调用 | 4 处：`cost_governance.py:2181,2254,2300` 的 `logger.exception`、`auto_execute_runner.py:99` 的 `logger.info`；格式化参数只有 task/reservation/proposal id、规则名与错误码，不含记忆正文 |
| `app/jmr/` 的网络/模型 SDK 导入 | `grep` 无 `httpx` / `requests` / `urllib` / `openai` / `anthropic` / `aiohttp` / `socket` 导入 |
| JMR-07 开发报告更正 | §7-5（第 131 行）与 §10（第 151 行）原文保留并标注"已过期"，指向新增 §12（第 159 行起） |
| §12 事实声明 | 属实：`service.py:87-89`、`bridge.py:45-46`、`cost_policy.py:65` 导入 `app.jmr.sensitive`；`container.py:211,223` 装配 `CostGovernedJMRService`；`main.py:198` 注册 `jmr_auto_execute_router`；`api/routes/jmr_auto_execute.py` 存在 |

"不接线"的理由（没有真实 LLM 调用链、没有携带正文的日志链）成立。注意报告已自述**未对异常消息做穷举审计**，这一条仍是已知边界。

---

## 5. C-1 两套成本环境变量

### 5.1 复审后更正：§19.1 表有 4 行错误

独立复审（`JMR-JKG-AUDIT-FIX-01-RE-REVIEW.md` §2.4、§5 N-1）指出：我最初的探针 `probe_fix01_c1.py:67` 用 `SimpleNamespace(config=GovernanceConfig.from_env())` 模拟容器，**模拟对象错了**。真实容器路径：

- `Container.jmr_service`（container.py:214-221）传给 `from_sources` 的 `governor` 是 `getattr(service, "cost_governor", None)`；
- 该对象由 `JMRService.build`（jmr/service.py:165）构造为 `CostGovernor(manager, manager.settings)`，**没有传 config**；
- `CostGovernor.__init__`（governance/cost_governor.py:52-55）因此使用 `GovernanceConfig()` 的默认值，而不是 `GovernanceConfig.from_env()`；
- 全仓搜索确认 `GovernanceConfig.from_env()` 在 JMR 容器路径上没有调用方。

用真实形态重跑（`probe_fix01_c1_container.py`，`governor.config = GovernanceConfig()`）：

| 字段 | 只设 `JME_P1_*`（文档声称的来源） | 只设 `JME_JMR_COST_*` | §19.1 表写法 | 判定 |
|---|---|---|---|---|
| `task_budget_cny` | **0.0**（`JME_P1_TASK_BUDGET_CNY=21` 不生效） | 15.0 | `JME_P1_TASK_BUDGET_CNY` 兜底 | **错** |
| `task_token_limit` | **0**（`JME_P1_TASK_TOKEN_LIMIT=22` 不生效） | **0**（COST 也不生效） | `JME_P1_TASK_TOKEN_LIMIT` | **错** |
| `task_call_limit` | **0**（`JME_P1_TASK_CALL_LIMIT=23` 不生效） | **0** | `JME_P1_TASK_CALL_LIMIT` | **错** |
| `rate_limit_per_minute` | **0**（`JME_P1_RATE_LIMIT_PER_MINUTE=24` 不生效） | **0** | `JME_P1_RATE_LIMIT_PER_MINUTE` | **错** |
| `breaker_threshold` | 5（`JME_JMR_BREAKER_THRESHOLD`） | 3 | `JME_JMR_BREAKER_THRESHOLD` | 对 |
| `expected_tokens` | 55（`JME_JMR_EXPECTED_TOKENS`） | 0 | 同左 | 对 |
| `global_budget_cny` | 7.0（`JME_LLM_BUDGET_CNY`） | 0.0 | 同左 | 对 |
| 价格 | 8.0 / 9.0 | 0.0 / 0.0 | 同左 | 对 |
| 6 个预算/单价字段 | 0 | 11/12/15/16/13/14 | 接受 COST 覆盖 | 对 |

结论：`task_budget_cny` 的兜底行与前三个 limit 行错误；运维规则第 2 条"单任务 token 上限、任务调用数上限、每分钟限流只能用 `JME_P1_*`"也随之错误——这三项在 JMR 容器路径**当前根本配置不了**，固定为 0。

### 5.2 我原先的 V-1（"三个来源全为 None"）

`probe_fix01_report3.py` 显示"部分来源为 None 时多个 COST 变量仍生效"，这一点仍然成立；但它是在错误的 governor 形态下测的，不能用来为 §19.1 表辩护。独立复审也确认：全 None 时 17 个可测 COST 字段全部取环境值，容器形态下只有 12/17 取环境值。该句方向正确，但不是本次 C-1 未关闭的原因。

### 5.3 影响与建议

- 运维只配 `JME_P1_TASK_TOKEN_LIMIT`、`JME_P1_TASK_CALL_LIMIT`、`JME_P1_RATE_LIMIT_PER_MINUTE`、`JME_P1_TASK_BUDGET_CNY` 时，不报错也不生效，任务 token/调用数/速率限制实际处于 0（不限制）。这是原审计 C-1"静默失效"的同一类问题，且新表会误导排障。
- 文档更正（4 行 + 运维规则第 2 条）是必须做的；是否改代码让这些字段真正可配置（例如 `CostGovernor` 构造时使用 `GovernanceConfig.from_settings(settings)`，或让 `from_sources` 对这些字段接受显式 COST 覆盖）是行为变更，需负责人决定。
- 本报告早先版本的 §5.1 表格以错误探针为依据，已作废；C-1 证据以本节为准。

---

## 6. C-2 零预算行为

代码核对：

- `should_govern()`（cost_governance.py:994-997）：`enforcement != "off" and (configured() or enforcement == "on")`，与文档一致。
- `_budget_view`（866-884）：`budget <= 0` 返回 `UNCONFIGURED` / `<name>_budget_unconfigured` / `remaining_cny=None`。
- `_evaluate_checks`（1108-1110）：只把 `DENY` 视图计入拒绝原因，`UNCONFIGURED` 不拒绝。

新增 3 个特征测试（`tests/test_jmr_cost_governance.py:514,528,544`）分别断言：全零预算 → ALLOW + 五个维度 UNCONFIGURED；已配置单价与 expected tokens → ALLOW 且估算成本 > 0；未知价格 → HOLD + `price_unconfigured`。断言与代码真实行为一致，不是"为通过而写"。

行为未改，文档 §19.2 明确写了"零预算不是支出上限，只是标记 UNCONFIGURED"。是否改成失败关闭留给负责人，符合任务书。

---

## 7. C-3 测试计数差异

本次用 `-rs` 重跑完整套件（`jme/.venv/Scripts/python.exe -m pytest -q -rs`，工作目录 `D:/JarvisAI/jme`）：

| 项 | 结果 |
|---|---|
| 收集 | 1573 |
| 执行 | 1573 |
| 通过 | 1572 |
| 失败 | 0 |
| 跳过 | 1 |
| 安全子集 | `collected=67 executed=67 passed=67 failed=0 skipped=0` |
| GATE 行 | `[P0-03A GATE(plugin)] FAIL execution reconciliation` |
| 退出码 | 2 |
| 被跳过用例（`-rs` 直接输出） | `tests/test_embedding.py:60: Fastembed model not locally cached or unavailable` |

与修复报告 §9 完全一致；`-rs` 直接确认了用例名与原因，修复报告当时只能靠排除法归因，本次补齐。属环境性差异，不计入 JMR/JKG。

---

## 8. 提交卫生核对（复审任务书 §4 七条）

| # | 检查项 | 结果 |
|---|---|---|
| 1 | `git show --stat d012230` 与报告 §8 的 12 个文件一致 | **一致**：12 files changed, 969 insertions(+), 12 deletions(-) |
| 2 | 提交不含 `security_gate.py`、Schema、迁移、数据库、成本治理代码、`docs/03-功能模块/JMR/JMR.md`、`DEVELOPMENT-HANDOFF` 重命名、`JARVIS-HANDOFF-CLEANUP-01/` | **通过**：受保护路径 diff 为空；`JMR.md` 与 HANDOFF 重命名仍在工作区未提交 |
| 3 | diff 无凭证形态字符串、无真实个人信息 | **通过**（带说明）：唯一命中是文档里的合成示例 `https://user:pass@example.com/x`；`hunter2` / `abc12345` / `778899` / `SynthTolerant9` 均为合成样本，与审计报告 §6.4 和任务书 §3 的写法一致 |
| 4 | 既有测试断言未被弱化或删除 | **通过**：测试 diff 中唯一的删除行是 `from app.jmr.cost_policy import …` 追加 `UNCONFIGURED`；其余 236 行均为新增 |
| 5 | 12 个文件无混合行尾 | **通过**：`git ls-files --eol` 的 `w/mixed` 列表不含这 12 个文件；列表中的条目是其他 Agent 或更早的改动 |
| 6 | 提交消息 `fix:` 前缀并描述实际工作 | **通过**：`fix: JMR-JKG-AUDIT-FIX-01 address audit B-1 and B-3, document B-2 and C-1..C-3` |
| 7 | 远端持有该提交 | **通过**：`HEAD` 与 `origin/main` 均为 `d012230…`，`git status -sb` 无领先/落后 |

关于"先前审计报告被一并提交"（任务书 §5 第 6 条）：该报告此前未跟踪，而修复报告、复审任务书、JMR-06/07/08 三份文档都引用其路径；一并提交可保证引用不断链。自检认为合适，最终由复审者判断。

---

## 9. 新发现汇总

| 编号 | 级别 | 内容 | 建议 |
|---|---|---|---|
| V-1 | C（文档） | （复审后降级为附注）"三个来源全为 None"一句方向正确但概括过强；C-1 的主问题是 N-1 的 4 行来源表错误 | 以 N-1 的更正为主 |
| V-2 | C（性能） | `_memory_statuses` 是去重循环而非批量查询；每个不同来源 id 新开一个只读连接，`list_nodes(limit=100)` 最坏 100 次 | 当前无消费方，不阻断；接线前改成 `IN (...)` 批量查询 |
| V-3 | C（残留） | B-1 只修了中文 `密码/口令` 与 `passcode` 形态；英文 `password is …`、全角 `ｐａｓｓｗｏｒｄ：…`、`pin 4821` 仍 ALLOW（审计 §6.4 已披露，非回归） | 保持为已知边界，或在下次规则收紧时一并评估 |
| V-4 | C（误报） | 宽容规则的误报类别比报告举例更宽（`密码 hash`、`密码 rotation`、`密码 vault`、`口令 policy`、`密码 reset`、`passcode lock`），均属报告描述的同一形态 | 取舍需负责人确认；若收紧，按报告 §7 的"要求口令片段含数字/混合字符类"方向评估 |

无 A 级、无 B 级新发现。

---

## 10. 未覆盖项（与修复报告一致）

1. 未对真实 `memory_records` 与聊天抽取候选做双规则只读扫描；B-1 误报评估只基于合成样本。
2. 未对 `app/jmr/` 的异常消息做穷举审计。
3. 未改动、也未验证核心写入门 `assert_writable`；它仍不含宽容规则，`密码 hunter2` 仍可通过核心门。
4. 真实设备端到端、调度器宿主实测、并发压测均未做（与先前审计一致）。
5. 本次未运行前端套件；本任务未改前端文件。

---

## 11. 只读声明

本次验证未修改任何项目文件、配置、数据库或测试；未执行任何 git 写操作（add / commit / push / reset / clean / checkout 均未执行）；未部署。探针脚本位于项目树外 `D:/audit_probe_tmp/`：

- `probe_fix01_report.py`：B-1 目标形态与误报候选矩阵
- `probe_fix01_report2.py`：仍 ALLOW 的凭证形态与混合中英笔记
- `probe_fix01_report3.py`：C-1 "三个来源全为 None" 一句的来源组合矩阵

*本报告为实施方自检产物。B-1、B-2、B-3、C-1、C-2、C-3 的最终关闭与否，以独立复审者的 `deliverables/reports/JMR-JKG-AUDIT-FIX-01-RE-REVIEW.md` 为准。*
