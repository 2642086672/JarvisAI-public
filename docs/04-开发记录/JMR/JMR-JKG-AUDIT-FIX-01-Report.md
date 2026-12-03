# JMR-JKG-AUDIT-FIX-01 修复报告

日期：2026-11-20
任务：修复独立审计 `deliverables/reports/JMR-06-08-JKG-CORE-01-INDEPENDENT-AUDIT.md`（结论“有条件通过”，无 A 类）提出的 B-1、B-3、B-2 与 C-1、C-2、C-3。
基线：`main` 与 `origin/main` 同步，HEAD `7f813cd`（本任务开始前）。
本报告**不**宣布审计通过。审计结论只能由独立复审者给出（见 §10 与复审任务书）。

---

## 1. 结果总览

| 编号 | 问题 | 本次处理 | 状态 |
|---|---|---|---|
| B-1 | JMR `_classify` 丢弃宽容凭证类别，`密码 hunter2` 判 ALLOW | 并入 `classify_candidate` 返回的凭证类别；新增 19 个测试用例 | **已修复**；有已知误报取舍，见 §3.3 |
| B-3 | `JkgQueryService.list_nodes` 不隐藏也不标注来源已遗忘的节点 | 每个条目标注 `source_memory_status` / `source_memory_valid`，与 `get_node` 一致；不隐藏；新增 5 个测试 | **已修复** |
| B-2 | 4 个脱敏/隔离辅助函数无运行时调用方；JMR-07 开发报告 §7-5 / §10 过期 | 逐项核对后**不接线**（没有真实的 LLM 或带正文日志链路）；更正开发报告 | **文档已更正，代码未接线（有意）** |
| C-1 | 两套成本环境变量 | 用只读探测与源码核对，写出容器路径上各字段的真实来源表 | **仅文档**，未改代码 |
| C-2 | `enforcement=on` 且全部预算为 0 的行为未记录 | 记录行为，新增 3 个特征测试 | **仅文档与测试**，未改代码 |
| C-3 | JMR-08 报告 1546 与审计 1545 + 1 skipped 的差异 | 在 JMR-08 报告追加说明 | **仅文档** |

没有改动：Schema（v6 冻结）、迁移、生产数据库、`app/core/security_gate.py`、任何成本治理代码、任何默认值、任何既有测试的断言。

---

## 2. 任务书中一处需要纠正的示例代码

任务书给出的 B-1 示例是 `cred_extra, _, pii = classify_candidate(text)`。`classify_candidate` 的返回值是 `(blocked: bool, credential_categories, pii_categories)`（`security_gate.py:270-287`），第一个元素是布尔值。照抄示例会让 `cred_extra` 等于 `True`，随后 `set(True)` 抛 `TypeError`；`evaluate` 的异常处理会把它变成 `DETECTION_FAILED` / `DENY`，结果是**所有**文本都被拒绝。

实际采用的写法是 `_, tolerant_credentials, pii = classify_candidate(text)`，再与 `scan_credentials` 的类别取并集。

---

## 3. B-1：凭证分类漏判

### 3.1 根因

`app/jmr/sensitive.py` 的 `_classify` 原先写成 `_, _, pii = classify_candidate(text)`，把凭证类别丢掉，只用 `scan_credentials` 的严格规则。严格规则需要分隔符（“是”、冒号），没有分隔符的 `密码 hunter2`、`口令 abc12345` 只有 `classify_candidate` 里的宽容规则（`password_cn_tolerant`、`verification_code_tolerant`）能识别，所以 JMR 判 ALLOW。

### 3.2 变更

`jme/app/jmr/sensitive.py`（LF 文件，保持 LF）：`_classify` 取 `scan_credentials` 与 `classify_candidate` 凭证类别的并集。函数签名、返回结构、其余逻辑不变。

测试写入 `jme/tests/test_jmr_privacy.py`（LF 文件，保持 LF），共 19 个用例：

- `test_tolerant_credential_without_separator_is_denied`（5 个参数化：`密码 hunter2`、`口令 abc12345`、`passcode …`、全角 `ｐａｓｓｃｏｄｅ …`、`验证码…778899`），同时断言决定值与原因码，并断言响应里不含密钥值。
- `test_separator_credential_keeps_its_original_deny`：原有严格规则的 DENY 不变。
- `test_tolerant_credential_in_original_text_denies_after_redaction`：`original_text` 路径同样生效。
- `test_tolerant_credential_cannot_be_downgraded_by_pii_or_injection`：混有 PII 时仍是凭证级 DENY。
- `test_tolerant_credential_rule_does_not_flag_ordinary_text`（10 个参数化的普通文本）。
- `test_jmr_credential_categories_are_never_weaker_than_the_gate_classifier`：JMR 的凭证类别是 `classify_candidate` 的超集。

### 3.3 误报评估与已知取舍

只读探测 `D:/audit_probe_tmp/probe_fix01_fp2.py`（不碰数据库、不联网）的结果：

| 样本组 | 结果 |
|---|---|
| 11 条应保持 ALLOW 的普通文本（`password manager`、`密码学`、`密码管理器`、`修改密码功能`、`密码强度`、`忘记密码流程`、`password policy`、`验证码有效期 5 分钟`、通用技术笔记等） | **全部 ALLOW，0 误报** |
| 应被拦截的 5 条（`密码 hunter2`、`口令 abc12345`、`密码是 hunter2`、`passcode hunter2`、全角 `passcode`） | 全部 DENY |
| `验证码请注意查收短信里面的内容是 778899` | DENY（`verification_code_tolerant`），修复前是 ALLOW |
| `密码 a`、`密码 abc` | ALLOW（过短，不被宽容规则识别） |
| **`密码 policy 已更新`、`我用密码manager`、`Use a passcode lock on your phone`** | **DENY，属于误报** |
| `验证码有效期 1800 秒` | DENY，但由**既有严格规则**（`verification_code`）产生，修复前就是 DENY，不是本次引入 |

所以宽容规则在“`密码` / `passcode` 后面紧跟一个普通英文单词”这类形态上会误报。在 JMR 层的后果：对应的派生提案被记 DENIED 审计且不写入提案，用户的记忆本身不受影响。凭证泄漏被审计定义为缺陷（项目规则），因此这里选择失败关闭，接受这 3 种形态的误报。这个取舍应由负责人确认；本次没有调低宽容规则的灵敏度。

---

## 4. B-3：`list_nodes` 不标注来源状态

### 4.1 选择：标注，不隐藏

任务书要求给 `list_nodes` 增加来源有效性状态，没有要求过滤。采用“标注不隐藏”，理由：

1. 与 `get_node` 一致。`get_node` 已经返回 `source_memory_status` 与 `source_memory_valid`，列表和单条读取不应互相矛盾（测试里逐条比对）。
2. 隐藏会让 `total`、分页 `offset` 与实际可见条数失去对应关系，并且悄悄改变既有调用方看到的结果；标注是纯增量，既有键、顺序、过滤、分页都不变。
3. 是否隐藏是产品决定，留给负责人；调用方可以用 `source_memory_valid` 自行过滤。

### 4.2 变更（均为 CRLF 文件，保持 CRLF）

- `jme/app/jkg/query.py`：`list_nodes` 先用已有的 `_memory_statuses` 批量查询来源状态，再逐条调用 `node_payload`。
- `jme/app/jkg/serialization.py`：`node_payload` 的 `source_memory_status` 参数改用哨兵值 `_NOT_LOOKED_UP`。原先用 `None` 表示“没查”，会让“查过但记忆行不存在”也被当成没查，从而省略有效性键，一个来源已不存在的节点就会看起来像正常节点。现在：没查则省略两个键；查过但不存在则 `source_memory_status=None`、`source_memory_valid=False`。`get_node` 等既有调用方不受影响。

### 4.3 测试（`jme/tests/test_jkg_core.py`，5 个）

- `test_list_nodes_labels_forgotten_source_without_hiding_it`：通过 `lifecycle.forget` 遗忘来源（状态 `DELETED`），不调用 `sync_memory`，只靠读路径标注；`total` 不变；与 `get_node` 逐条一致。
- `test_list_nodes_labels_survive_filters_and_paging`：`entity_type` 过滤与 `limit/offset` 分页下标注仍在。
- `test_list_nodes_labels_every_node_of_a_shared_forgotten_source`：同一来源的多个节点都被标注。
- `test_list_nodes_reports_an_unknown_source_as_invalid`：来源行不存在时 `status=None`、`valid=False`。
- `test_node_payload_omits_validity_only_when_source_was_not_looked_up`：哨兵语义。

---

## 5. B-2：辅助函数未接线

### 5.1 核对结果

在 `jme/app` 全目录搜索 `redact_for_log`、`wrap_untrusted`、`build_prompt_segments`、`audit_detail`：除 `app/jmr/sensitive.py` 自身的定义与内部互相调用外，**没有任何调用方**。`safe_error_message` 之外没有被生产代码使用。

是否存在可接线的“真实链路”：

- `app/jmr/` 内共 4 处 `logger` 调用（`cost_governance.py` 3 处 `logger.exception`，`auto_execute_runner.py` 1 处 `logger.info`）。格式化参数只有 task id、reservation id、proposal id、规则名与错误码，不含记忆正文。3 处 `logger.exception` 还会附带异常回溯与异常消息；这些异常来自成本记账代码，本次没有发现正文进入异常消息，但**没有对异常消息做穷举审计**。
- `app/jmr/` 内没有任何 `httpx` / `requests` / `urllib` / `openai` / `anthropic` / `aiohttp` / `socket` 的导入，目前没有在线模型调用，因此 `wrap_untrusted` / `build_prompt_segments` 没有使用场景。

### 5.2 结论

没有真实的 LLM 调用链或带正文的日志链，强行接线只会制造没有被任何路径验证过的调用点，所以**不接线**。这与任务书“只有存在真实链路时才接线”的限定一致。首个在线模型调用或携带记忆正文的日志出现时，必须经过这些函数；这一条已写入 JMR-07 开发报告。

### 5.3 文档更正

`docs/04-开发记录/JMR/JarvisAI-2.0-P2-JMR-07-DEV-01-Report.md`：§7-5 与 §10 的原文保留，仅在句末标注“已过期”并指向新增的 §12 更正；§12 说明 `app.jmr.sensitive` 现已被 `service.py`、`bridge.py`、`cost_policy.py` 导入，并记录 B-1 与 B-2 的结论。

---

## 6. C-1、C-2、C-3（仅文档与特征测试）

- **C-1**（`JMR-06-Cost-Governance-Development-Report.md` 新增 §19.1）：成本相关环境变量有 `JME_JMR_COST_*` 与旧组 `JME_P1_*`、`JME_LLM_*`、`JME_JMR_*` 两套。容器路径 `from_sources` 下只有 6 个字段（日/月/单任务/单 run 预算、单次调用上限、预期成本）接受 `JME_JMR_COST_*`；`task_token_limit`、`task_call_limit`、`rate_limit_per_minute`、`breaker_threshold`、`expected_tokens`、`global_budget_cny` 与模型单价会**静默忽略** `JME_JMR_COST_*`。依据：只读探测 `probe_fix01_c1.py`（5 种配置组合，`app.__file__` 指向 `D:\JarvisAI\jme`；本报告写作时重跑，结果与文档一致）加 `from_sources` 源码核对（`cost_governance.py:387-541`）。**没有改代码**：合并两组变量会改变现有部署语义，需要负责人决定以哪一组为准，文档里给出了两个可选方向。
- **C-2**（同一文档新增 §19.2，`tests/test_jmr_cost_governance.py` 新增 3 个特征测试，CRLF 文件保持 CRLF）：`enforcement=on` 且全部预算为 0 时，进入治理路径、预占、审计，五个预算维度标 `UNCONFIGURED`，但**不拒绝**；零预算不是支出上限。已配置单价与预期 token 时同样放行；价格未知时仍 HOLD（`price_unconfigured`）。是否改成失败关闭属于行为变更，留给负责人；若改，这 3 个测试需要有意识地同步修改。
- **C-3**（`JMR-08-Overall-Acceptance-Report.md` 新增 §12）：1546 收集；模型可用时 1546 passed / 0 skipped；模型不可用时 1545 passed / 1 skipped，且 P0 门禁 exit 2（`test_fastembed_real_onnx_generation` 被跳过）。环境性差异，不计入 JMR 或 JKG 缺陷。

三份文档均保持 §1 起的原文不变，只在文末追加，或在被引用处追加一个指向新增节的交叉引用。

---

## 7. 核心写入门建议（本次**未执行**）

`app/core/security_gate.py` 的 `assert_writable` 只调用 `scan_credentials` 的严格规则，**不含宽容规则**，所以 `密码 hunter2` 仍可通过核心写入门。本次只改了 JMR 层。把宽容规则扩展到核心门属于另一件事，任务书要求先做误报评估并写出建议，这里给出建议：

**建议：现在不要扩展。**

1. **证据不足以支持扩展。** §3.3 的合成样本里，同一规则对 `密码 policy`、`密码manager`、`passcode lock` 这三种形态误报。样本是人为构造的，不能代表真实流量，不能据此估计误报率。
2. **代价不对等。** 在 JMR 层误报只丢一条派生提案；核心门位于每一次正式记忆写入的路径上（`assert_writable` 是“任何正式记忆写入前的强制检查点”），误报会直接拒绝用户自己写的记忆，例如“我用密码manager”。
3. **扩展前需要的东西：**
   - 对真实 `memory_records` 与聊天抽取候选做**只读、只计数**的双规则扫描（只输出命中数量和规则类别，不输出文本），在副本或只读连接上进行；这一步本次没有做。
   - 决定宽容规则的收紧方式。一个可选方向是要求口令片段含数字或混合字符类（`hunter2`、`abc12345` 满足，`policy`、`manager`、`lock` 不满足），代价是纯字母口令会漏掉；是否接受这个漏判由负责人决定，本报告不替负责人决定。
   - 先以只记日志、不拒绝的观察模式上线一段时间，再切换为拒绝。
4. 在扩展之前，JMR 层的失败关闭已经覆盖了提案路径；核心门这一缺口应在审计跟踪里保留为已知项，而不是视为已解决。

---

## 8. 变更文件清单

| 文件 | 类别 | 行尾 |
|---|---|---|
| `jme/app/jmr/sensitive.py` | B-1 修复 | LF（保持） |
| `jme/app/jkg/query.py` | B-3 修复 | CRLF（保持） |
| `jme/app/jkg/serialization.py` | B-3 修复 | CRLF（保持） |
| `jme/tests/test_jmr_privacy.py` | B-1 测试 | LF（保持） |
| `jme/tests/test_jkg_core.py` | B-3 测试 | CRLF（保持） |
| `jme/tests/test_jmr_cost_governance.py` | C-2 测试 | CRLF（保持） |
| `docs/04-开发记录/JMR/JarvisAI-2.0-P2-JMR-07-DEV-01-Report.md` | B-2 更正 | LF（保持） |
| `docs/03-功能模块/JMR/JMR-06-Cost-Governance-Development-Report.md` | C-1、C-2 | CRLF（保持） |
| `docs/03-功能模块/JMR/JMR-08-Overall-Acceptance-Report.md` | C-3 | CRLF（保持） |
| `docs/04-开发记录/JMR/JMR-JKG-AUDIT-FIX-01-Report.md` | 本报告 | LF |
| `docs/04-开发记录/JMR/JMR-JKG-AUDIT-FIX-01-Re-Review-Brief.md` | 复审任务书 | LF |
| `deliverables/reports/JMR-06-08-JKG-CORE-01-INDEPENDENT-AUDIT.md` | 审计报告（先前未跟踪，被上述文档引用） | LF |

编辑 CRLF 文件时，模糊匹配会产生混合行尾；`test_jmr_cost_governance.py`、JMR-06 与 JMR-08 文档曾因此变成 `w/mixed`，已用脚本规范化为 CRLF，并用 `git ls-files --eol` 复核。三份文档与测试的 diff 只包含预期的新增行。

工作区里还有其他 Agent 的未提交修改（大量 `docs/` 文件、一个已暂存的 0 行重命名、`JARVIS-HANDOFF-CLEANUP-01/` 目录）。这些文件**没有被触碰、没有被暂存**。

---

## 9. 验证（写报告时实际运行的结果）

命令：`cd D:\JarvisAI\jme` 后 `.\.venv\Scripts\python.exe -m pytest -q`，在提交前的最终工作区上运行（P0-03A 门禁只接受完整套件）。

| 项 | 结果 |
|---|---|
| 门禁预检 | `forced=True safety=27/27 remediation=40/40 total=1573 filters=none ok=True` |
| 安全子集 | `collected=67 executed=67 passed=67 failed=0 skipped=0` |
| 完整套件 | `collected=1573 executed=1573 passed=1572 failed=0 skipped=1` |
| 门禁结论行 | `[P0-03A GATE(plugin)] FAIL execution reconciliation` |
| 退出码 | 2 |

**failed = 0。** 退出码 2 来自门禁的执行对账：门禁把任何 skip 判为对账失败，不是用例失败。

**新增用例数与基线吻合。** 审计基线收集 1546 个；本次新增 B-1 19 个、B-3 5 个、C-2 3 个，共 27 个；1546 + 27 = 1573，与本次 collected 一致。没有删除或弱化既有用例：9 个已跟踪文件的 diff 里，被改动的既有行只有 `test_jmr_cost_governance.py` 的一条 import（追加了 `UNCONFIGURED`），以及 B-1、B-3 源码里预期被替换的几行。

**1 个 skipped 的归因。** 唯一无条件的环境性 skip 路径是 `tests/test_embedding.py:54-60` 的 `test_fastembed_real_onnx_generation`。本机 `data/models/models--Qdrant--bge-small-zh-v1.5/snapshots/…/model_optimized.onnx` 为 **0 字节**。这与审计基线的 1545 passed + 1 skipped 数字相同。`tests/test_db.py:85,100` 还有两处“SQLite 无 FTS5 时 skip”，本机 FTS 检索可用，不会触发。**我没有用 `-rs` 逐条确认被跳过的用例名**，归因依据是上述排除与 0 字节文件。该失败属环境性，与 JMR、JKG 代码无关（项目记忆 #35）。

**没有做的验证**（保持与 §3.3、§5.1、§7 的说法一致）：

- 没有对真实 `memory_records` 或聊天抽取候选做双规则只读扫描；B-1 的误报评估只基于合成样本。
- 没有对 `app/jmr/` 的异常消息做穷举审计。
- 没有改动也没有验证核心写入门 `assert_writable`；它仍不含宽容规则。

---

## 10. 复审交接与提交说明

- 本报告**不**宣布审计通过，也不关闭 B-1、B-2、B-3、C-1、C-2、C-3。关闭与否只由独立复审者判断。
- 复审任务书：`docs/04-开发记录/JMR/JMR-JKG-AUDIT-FIX-01-Re-Review-Brief.md`。它只读，要求复审者自己重跑完整套件，并特别判断 §3.3 的三种误报形态、核心门“现在不扩展”的建议、B-3“标注不隐藏”、B-2“不接线”，以及先前审计报告被一并提交是否合适。
- 提交按显式路径暂存（不用 `git add .` 或 `-A`），清单见 §8。**不包含**：`docs/03-功能模块/JMR/JMR.md`、已暂存的 `DEVELOPMENT-HANDOFF` 重命名、`JARVIS-HANDOFF-CLEANUP-01/` 目录，以及工作区里其他 Agent 的 `docs/` 修改。
- 本报告随提交一起入库，因此**不在报告里写提交哈希**。找到修复提交：`git log --oneline 7f813cd..origin/main`，取消息以 `fix:` 开头且含 `JMR-JKG-AUDIT-FIX-01` 的那一条。
