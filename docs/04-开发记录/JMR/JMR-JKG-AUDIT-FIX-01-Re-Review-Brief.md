# JMR-JKG-AUDIT-FIX-01 只读复审任务书

日期：2026-11-20
交给：独立复审 Agent（**不得**是写本次修复的 Agent）
被复审对象：修复提交，基线 `7f813cd` 之后第一个以 `fix:` 开头、消息含 `JMR-JKG-AUDIT-FIX-01` 的提交。用 `git log --oneline 7f813cd..origin/main` 找到它。
修复报告：`docs/04-开发记录/JMR/JMR-JKG-AUDIT-FIX-01-Report.md`
先前审计：`deliverables/reports/JMR-06-08-JKG-CORE-01-INDEPENDENT-AUDIT.md`（结论“有条件通过”，B-1、B-2、B-3 与 C-1、C-2、C-3）

修复者**不**宣布审计通过。是否关闭 B-1、B-2、B-3、C-1、C-2、C-3，只由本次复审给出。

---

## 1. 复审性质与硬性限制

- **只读。** 不修改任何项目文件，不做任何 git 写操作（add、commit、push、reset、clean、stash、checkout 都不做），不部署，不写生产数据库，不改 Schema v6，不建迁移。
- 探测脚本放在项目目录之外（例如 `D:/audit_probe_tmp`）。探测不得连接生产数据库，不得联网。
- 唯一允许新建的项目内文件是复审报告：`deliverables/reports/JMR-JKG-AUDIT-FIX-01-RE-REVIEW.md`。
- **不要相信修复报告里的数字和结论。** 修复报告、测试计数、探测表格都要自己重跑、自己核对。
- 后端测试只能跑完整套件：`cd D:\JarvisAI\jme` 后 `.\.venv\Scripts\python.exe -m pytest -q`。P0-03A 门禁会拒绝 `-k`、`-m`、`--ignore` 和单文件运行。
- 本机 shell 是 PowerShell，不支持 `&&`。多步检查请分开执行，或写成脚本放进 `D:/audit_probe_tmp` 并用工作目录运行。
- 如果使用临时 worktree，先确认 `app.__file__` 指向被复审的代码目录，再下任何结论。
- 编辑过的文件行尾不要改动。复审只读，因此不涉及；只需核对修复提交没有引入混合行尾（`git ls-files --eol`）。

## 2. 要复审的变更

| 项 | 文件 | 要点 |
|---|---|---|
| B-1 | `jme/app/jmr/sensitive.py`（`_classify`） | 取 `scan_credentials` 与 `classify_candidate` 凭证类别的并集 |
| B-1 测试 | `jme/tests/test_jmr_privacy.py` | `test_tolerant_credential_*`、`test_separator_credential_keeps_its_original_deny`、`test_jmr_credential_categories_are_never_weaker_than_the_gate_classifier`，共 19 个用例 |
| B-3 | `jme/app/jkg/query.py`（`list_nodes`）、`jme/app/jkg/serialization.py`（`node_payload`、`_NOT_LOOKED_UP`） | 列表标注来源状态，不隐藏 |
| B-3 测试 | `jme/tests/test_jkg_core.py` | `test_list_nodes_*` 4 个与 `test_node_payload_omits_validity_only_when_source_was_not_looked_up`，共 5 个 |
| B-2 | `docs/04-开发记录/JMR/JarvisAI-2.0-P2-JMR-07-DEV-01-Report.md` | 仅文档：§7-5、§10 标注过期，新增 §12。**代码没有接线** |
| C-1 | `docs/03-功能模块/JMR/JMR-06-Cost-Governance-Development-Report.md` §19.1 | 仅文档 |
| C-2 | 同上 §19.2；`jme/tests/test_jmr_cost_governance.py` | 文档加 3 个特征测试，**不改代码** |
| C-3 | `docs/03-功能模块/JMR/JMR-08-Overall-Acceptance-Report.md` §12 | 仅文档 |

## 3. 逐项复审清单

### B-1（凭证分类漏判）

1. 读 `jme/app/core/security_gate.py` 的 `classify_candidate`，确认返回值是 `(blocked: bool, credential_categories, pii_categories)`。修复报告 §2 声称任务书里的示例 `cred_extra, _, pii = classify_candidate(text)` 会触发 `TypeError` 并让所有文本被拒。请自己判断这个说法是否属实，以及现在的解包方式是否正确。
2. 复现：`evaluate("密码 hunter2")`、`evaluate("口令 abc12345")`、全角 `ｐａｓｓｃｏｄｅ …`、`验证码…778899` 都应是 `DENY` / 凭证级，并且响应里不含密钥值。
3. 误报：自己构造普通文本样本（不要只用报告里的样本）。报告 §3.3 承认 `密码 policy 已更新`、`我用密码manager`、`Use a passcode lock on your phone` 三种形态会误报。请判断：这个失败关闭的取舍是否可接受；是否还有更常见的普通文本形态被误伤。
4. 检查所有走 `evaluate` 的调用方（`jmr/service.py`、`jmr/bridge.py`、`jmr/cost_policy.py`）在新判定下有没有行为回退，尤其是 `original_text` 路径和 review 入口。
5. 确认 `app/core/security_gate.py` **没有改动**。核心写入门 `assert_writable` 仍不含宽容规则：`密码 hunter2` 仍可通过核心门。报告 §7 的建议是“现在不扩展”，请独立评价这个建议是否站得住。

### B-3（`list_nodes` 来源状态）

1. 确认 `list_nodes` 的每个条目都带 `source_memory_status` 与 `source_memory_valid`，并且与 `get_node` 一致。
2. 确认节点没有被隐藏，`total`、`limit`、`offset`、排序、`entity_type` 过滤都没变。
3. 确认没有 N+1 查询（应使用 `_memory_statuses` 批量查询）。
4. 找出 `node_payload` 的**全部**调用方（用 `aft_callgraph` 或 grep），确认哨兵值 `_NOT_LOOKED_UP` 没有改变它们的输出。
5. 看测试是否真的只靠读路径（不调用 `sync_memory`）、通过 `lifecycle.forget` 造出被遗忘的来源。
6. “标注不隐藏”是修复者的选择。请判断它是否满足审计 B-3 的原意；如果你认为应该隐藏，请写明理由。

### B-2（未接线的辅助函数）

1. 自己搜索 `jme/app` 中 `redact_for_log`、`wrap_untrusted`、`build_prompt_segments`、`audit_detail` 的调用方，确认除 `sensitive.py` 内部外没有。
2. 自己检查 `jme/app/jmr/` 里的 `logger` 调用和网络、模型 SDK 导入，判断“没有可接线的真实链路”是否成立。报告承认**没有**对异常消息做穷举审计。
3. 判断“不接线”的决定是否合理。
4. 核对 JMR-07 开发报告 §12 的事实：`service.py`、`bridge.py`、`cost_policy.py` 是否确实导入 `app.jmr.sensitive`；`container.py` 是否装配了 JMR 服务；`app/api/routes/jmr_auto_execute.py` 是否存在。

### C-1（两套成本环境变量）

对 JMR-06 报告 §19.1 的表格逐行核对 `CostGovernanceConfig.from_sources`（`jme/app/jmr/cost_governance.py` 约 387-541 行）的真实取值顺序。重点核对：

- 6 个接受 `JME_JMR_COST_*` 覆盖的字段是否正确；
- 标“否”的字段是否真的忽略 `JME_JMR_COST_*`；
- `breaker_threshold` 一行（报告的解释是 `JMRConfig` 总带该属性，优先于 `governor.config`，所以 `JME_P1_BREAKER_THRESHOLD` 也不生效），这一条最容易错，请重点验证。

### C-2（`enforcement=on` 且预算全为 0）

1. 核对 `should_govern()`（约 994-997 行）、`_budget_view`（约 873-884 行）、`_evaluate_checks`（约 1108-1110 行）的行为是否与 §19.2 一致。
2. 3 个特征测试断言的是不是代码的真实行为，而不是为了通过而写。
3. 判断“零预算不拒绝，只标记 UNCONFIGURED”是否应被视为缺陷。修复者没有改行为，只是记录并留给负责人裁定。

### C-3（1546 与 1545 + 1 skipped）

自己重跑完整套件，核对数字与原因：被跳过的是 `test_embedding.py::test_fastembed_real_onnx_generation`，原因是 FastEmbed 的 `model_optimized.onnx` 缓存为 0 字节且 huggingface.co 不可达，门禁因此报 `FAIL execution reconciliation`（exit 2）。确认这是环境性的，与 JMR、JKG 代码无关。

## 4. 范围与卫生核对（必做）

1. `git show --stat` 修复提交：文件清单应与修复报告 §8 一致，没有多余文件。
2. 提交里**不应**出现：`jme/app/core/security_gate.py`、任何 Schema、迁移、数据库文件、任何成本治理代码、`docs/03-功能模块/JMR/JMR.md`（它是另一个 Agent 的未提交修改）、已暂存的 `DEVELOPMENT-HANDOFF` 重命名、`JARVIS-HANDOFF-CLEANUP-01/` 目录。
3. 提交 diff 里没有凭证形态字符串，也没有真实的个人信息。测试里的 `hunter2`、`abc12345`、`SynthTolerant9`、`778899` 是合成样本。
4. 没有既有测试的断言被弱化或删除（对比 `git diff 7f813cd` 中被删除的测试行）。
5. 编辑过的文件没有混合行尾：`git ls-files --eol` 不应出现 `w/mixed`。
6. 提交消息使用 `fix:` 前缀并描述实际工作。
7. 远端已持有该提交：`git rev-parse HEAD` 与 `git rev-parse origin/main` 一致，`git status` 无领先或落后。

## 5. 修复者要你特别判断的点

这些是修复者自己看到的不确定处，请不要因为报告已经写明就放过：

1. B-1 的三种误报形态（§3.3）：接受还是收紧。
2. 核心门不扩展的建议（§7）是否成立；报告里提到的收紧方向（要求口令片段含数字或混合字符类）会漏掉纯字母口令，这个代价是否可接受。
3. B-3 选择“标注不隐藏”。
4. B-2 选择“不接线”，以及对异常消息没有穷举。
5. C-1、C-2 只写了文档，没有改任何行为；是否需要后续任务由负责人决定。
6. 先前的独立审计报告 `deliverables/reports/JMR-06-08-JKG-CORE-01-INDEPENDENT-AUDIT.md` 被一并提交，原因是修复文档引用了它的路径。请判断这样做是否合适。

## 6. 复审报告格式

写入 `deliverables/reports/JMR-JKG-AUDIT-FIX-01-RE-REVIEW.md`，包含：

1. 基线与被复审提交的哈希，复审时 `git status` 的状态。
2. 逐项结论：B-1、B-2、B-3、C-1、C-2、C-3 各给出“关闭 / 有条件关闭 / 未关闭”，并附证据（命令、输出摘要、文件与行号）。
3. §4 卫生核对的逐条结果。
4. 自己重跑的完整套件结果（collected / passed / failed / skipped、GATE 行、exit code）。
5. 新发现，按 A（阻断）、B（应修）、C（建议）分级。
6. 总体结论。

不得因为修复者自称“已修复”而判通过；也不得因为修复者没有改某处而自动判不通过，请以代码与测试的实际行为为准。
