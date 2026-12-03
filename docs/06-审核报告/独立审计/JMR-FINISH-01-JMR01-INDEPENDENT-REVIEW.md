# JMR-FINISH-01 · JMR-01 独立验收复核报告

> **任务性质**：JMR-01 核心库独立验收（重启）——**只读复核，不实施代码修改**
> **执行角色**：JMR-01 Reviewer（与主开发 Agent 分离的独立只读验收 Agent）
> **项目目录**：`D:\JarvisAI`
> **审计日期**：2026-11-17
> **Git 基线**：`main` @ `71311ede10b160865ffcd42d3e5117a524fde452`
> **权威标准**：历史 v1.2 契约冻结版 `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md` §12 十四条；逐字收录见 `deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md` §0.5a（`:102-143`，收录块 SHA-256 `f8c8a555…f4da8`）
> **唯一交付物**：本报告
> **最终裁定**：**归项目负责人（及 ChatGPT 审查）所有；本报告不自行宣布 JMR-01 PASS，也不构成生产授权。**

---

> **报告版本说明（2026-11-17 · 代码冻结后的最终复核）**
>
> 本报告 **§0–§10 是 HEAD `71311ed` 的历史基线记录**（保留原文，用于追溯当时 3 个失败与 10/1/3 矩阵）。当时发现的工作区并发改动后来被主 Agent 完成并冻结；**代码冻结后的最终工作区复核见 §11**。
>
> **最终结论以 §11 为准**：全量 **1023 收集 / 1023 通过 / 0 失败 / 0 跳过 / EXIT=0**；十四条最终为 **14 PASS / 0 CONDITIONAL**；总体建议 **建议负责人裁定为通过**（JMR-01 十四条全部满足；JMR-03 历史口径冲突、JMR-05/06/07 条件与既有风险另列保留），最终裁定权归项目负责人。§0.1 的“不通过”仅是历史基线结论，不是最终裁定。

---

## 0. 结论摘要（历史基线：HEAD 71311ed，保留原文）

### 0.1 一句话结论

**JMR 核心 Python 库在隔离 SQLite 上具备真实、可运行的检测 / 派生写入 / 幂等 / 暂停恢复 / 成本拦截 / 审计能力；但 JMR-01 当前不能通过独立验收：十四条原始标准中 10 条有直接通过证据，3 条只剩局部未证实（4 / 8 / 9），1 条硬门禁明确失败（13：全量 998 收集、995 通过、3 失败、0 跳过、EXIT=1）。总体建议：不通过（不予验收）。**

> 这不是“全部失败”。核心库大部分标准可复现通过；阻断点是 **3 个真实失败的 JMR 用例** 与 **3 条未完全闭合的原始判据**，而不是核心能力为零。

### 0.2 十四条状态统计（行级）

| 状态 | 数量 | 条目 |
|---|---:|---|
| **PASS** | **10** | 1、2、3、5、6、7、10、11、12、14 |
| **FAIL** | **1** | 13 |
| **CONDITIONAL** | **3** | 4、8、9 |
| **BLOCKED** | **0** | — |
| **NOT VERIFIED** | **0** | — |

> **重要补充**：行级 `CONDITIONAL` 的 3 条中，另有 **2 个子判据** 为 `NOT VERIFIED`，未被伪装成 PASS：
> 1. 标准 4 的“篡改源 id → **DENIED 审计行确实存在**”：只有 `JMRProvenanceError` 的纯函数断言，没有端到端 DENIED 审计行测试；
> 2. 标准 9 的“**重复 `pause` → `noop=True`**”：重复 `cancel` 有测试，重复 `pause` 无测试。
>
> 历史 JMR-01 的 `SKIPPED / NOT VERIFIED` 状态**保持历史事实**；本报告是当前 HEAD 上的一次新复核，**没有把历史 SKIPPED 改写成 PASS**。

### 0.3 全量测试实际数字（本次实跑，非引用历史）

| 指标 | 实际值 |
|---|---:|
| 收集（collected） | **998** |
| 通过（passed） | **995** |
| 失败（failed） | **3** |
| 跳过（skipped） | **0** |
| 错误（errors） | **0** |
| 进程退出码（EXIT） | **1** |
| 安全门禁 | **27/27 + 40/40**，`filters=none` |
| 插件执行对账 | `collected=998 executed=998 passed=995 failed=3 skipped=0` |
| JMR 专项用例 | **383**（380 通过 / 3 失败 / 0 跳过） |

**3 个失败 nodeid**：

```text
tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied
tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra
tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds
```

### 0.4 A 类重大问题

**未发现新的、可利用的 P0。** 本次未触发“立即停止扩展审查”。

但以下**既有、已登记**风险仍阻断“安全验收通过”，不属于本次新发现：

- `JMR-07 sensitive.py` 未接入 `service.py`：写入前只调用 `assert_writable`（凭证扫描），没有 PII 分级、没有 `metadata_json.sensitivity`、没有 HOLD / 双授权路径；
- `JMR-04` 的 TTL / `generation` / `review` / `claim_type` / 过期扫描未实现；
- 通用 lifecycle 端点理论上可处理 JMR 的 `PENDING` 派生行（当前 JMR 无 HTTP 触发入口，故不是现网可利用路径）；
- 审计可伪造、成本账本 read-modify-write 非原子、进程内隔离不足（P1 已接受 CONDITIONAL 限制）。

详见 §7。

### 0.5 基线冻结与并发修改披露（重要）

本次复核必须锁定一个确定的代码基线，否则“全量测试数字”和“源码行号”会互相漂移。事实如下：

1. **复核起点（2026-11-17 约 14:49）**：`git status --short` 只显示既有文档类改动；`jme/app/jmr/*` 与 `jme/app/schemas/jmr.py` 均与 `HEAD 71311ed` 一致，无业务代码改动。
2. **全量测试**于约 14:53 启动、14:56:50 完成；pytest 在收集阶段已导入 HEAD 版本的 JMR 模块。结果与 `JMR-FINISH-00-AUDIT.md` 的历史基线逐项一致（998 / 995 / 3，同一 3 个 nodeid），可据此认定为 **HEAD 快照上的运行**。
3. **约 14:55:55 起，另一并发会话开始修改 JMR 源码**：`jme/app/jmr/*`、`jme/app/schemas/jmr.py`、`jme/app/container.py`、`jme/app/main.py`、`jme/app/api/routes/*` 等出现未提交改动，并新增 `jme/app/jmr/bridge.py`、`jme/app/api/routes/jmr.py`（mtime 自 14:55 起，截至本报告生成时仍在变化）。**这些改动不是本次独立验收 Agent 所为，也不在本报告的验收范围内。**
4. 因此，**本报告的全部结论、源码行号、静态 grep 与“无 bridge / 无 HTTP 装配”判断，均只针对 `HEAD 71311ed` 的 JMR 源码快照**；报告中的静态检查已用 `git show HEAD:...` / `git ls-tree HEAD` 重新核对，而不是当前已被并发修改的工作区。
5. 若负责人要求对**最新工作区**（含上述并发改动）复核，必须重新执行全量测试并重新出具报告；**不得把本报告当作对新代码的背书，也不得把并发改动算作本报告的通过证据。**

> 当前工作区若已出现 `bridge.py`、`container.py` 装配等文件，属并发会话产物；本报告 §5.3 的“HEAD 基线无装配”结论仍然成立，但**不代表**最新工作区无装配。
>
> **最终复核更新（2026-11-17）**：上述并发改动后来被主 Agent 完成并冻结，已纳入 §11 最终复核；§0.5 仅保留当时的基线事实，最终状态以 §11 为准。

---

## 1. 验收依据、范围与方法

### 1.1 十四条标准来源

本次严格使用以下**同一份**权威原文，不自行改写、不合并、不重排：

| 项 | 值 |
|---|---|
| 原始文件 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md`（v1.2 契约冻结版） |
| 章节 | §12“验收标准 → 测试用例映射” |
| 逐字收录位置 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md` §0.5a，`:102-143` |
| 收录块 SHA-256 | `f8c8a555107d910d8fbf5931d139128679dee431ae566ad6b523b0ce8acf4da8` |
| 负责人裁定 | 历史 v1.2 §12 十四条继续作为 JMR-01 权威标准；不得修改文字、判据、顺序、测试要求与验收含义 |

### 1.2 已读取的材料

- `deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md` §0.5a（十四条原文及来源追溯）；
- `deliverables/reports/JMR-FINISH-00-AUDIT.md`（当前状态、3 个失败根因、AP 清单）；
- `docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md` 的 JMR-01 任务定义（`:139-157`）；
- `jme/app/jmr/*.py` 全部源码（12 个 `.py`）；
- `jme/tests/test_jmr_*.py`（7 个测试文件）与 `jme/tests/conftest.py`；
- `jme/app/main.py`、`jme/app/container.py`、`jme/app/api/routes/__init__.py`、`jme/app/schemas/jmr.py`；
- `jme/app/database/migrations.py`、`jme/app/governance/projection.py`、`jme/app/governance/task_registry.py`。

> 本报告引用的源码行号均为 `HEAD 71311ed` 的版本；不要以当前并发修改后的工作区行号对照（见 §0.5）。

### 1.3 唯一全量测试方式（未绕门禁）

```powershell
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -m pytest -q --junitxml=..\_jmr01_review.xml
```

- **未使用** `-k` / `-m` / `--ignore` / `--noconftest` / `-o addopts=`；
- **未删除、未跳过、未 xfail、未降低** 任何测试或断言；
- 未修改 `conftest.py`、`pytest.ini`、门禁插件或任何业务代码。

### 1.4 只读声明

本次：

- 未修改业务代码、测试、配置、数据库结构或迁移；
- 未执行数据库迁移 / schema 安装 / 生产库连接；
- 未执行 `git reset` / `clean` / `checkout` / `stash` / commit / push；
- 未清理、覆盖工作区已有的未提交文档改动；
- 仅新增本报告；按任务指定命令生成 JUnit 证据文件 `_jmr01_review.xml`。

---

## 2. 全量回归实跑证据

### 2.1 命令

```powershell
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -m pytest -q --junitxml=..\_jmr01_review.xml
```

### 2.2 门禁原始输出

```text
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=998 filters=none ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0
[P0-03A GATE(plugin)] RESULT collected=998 executed=998 passed=995 failed=3 skipped=0
```

### 2.3 JUnit 证据解析

```powershell
cd D:\JarvisAI
.\jme\.venv\Scripts\python.exe -c "import xml.etree.ElementTree as ET; r=ET.parse('_jmr01_review.xml').getroot(); c=r.findall('.//testcase'); print(len(c), len([x for x in c if x.find('failure') is not None]), len([x for x in c if x.find('skipped') is not None]), len([x for x in c if x.find('error') is not None]))"
```

```text
998 3 0 0
```

JMR 专项统计（同一 JUnit 文件）：

| 测试文件 | 通过 | 失败 | 跳过 |
|---|---:|---:|---:|
| `test_jmr_cost_policy.py` | 112 | 0 | 0 |
| `test_jmr_detectors.py` | 26 | **2** | 0 |
| `test_jmr_privacy.py` | 68 | 0 | 0 |
| `test_jmr_provenance_f1.py` | 57 | 0 | 0 |
| `test_jmr_scheduler.py` | 89 | 0 | 0 |
| `test_jmr_security.py` | 14 | **1** | 0 |
| `test_jmr_service.py` | 14 | 0 | 0 |
| **合计** | **380** | **3** | **0** |

### 2.4 门禁常量与无 skip/xfail 核对

| 项 | 证据 | 结果 |
|---|---|---|
| 安全用例下限 27 | `jme/tests/conftest.py:80` `_P0_SAFETY_CASE_COUNT = 27` | 未变 |
| 整改用例下限 40 | `jme/tests/conftest.py:116` `_P0_REMEDIATION_CASE_COUNT = 40` | 未变 |
| 收集门禁 | `conftest.py:1099-1167`，`filters=none`，`ok=True` | 在位 |
| JMR 用例 skip / xfail | `Select-String -Path tests\test_jmr_*.py -Pattern 'pytest\.mark\.(skip\|xfail)\|pytest\.skip\('` | 0 命中 |
| JUnit skipped | `_jmr01_review.xml` | 0 |

### 2.5 结论

**全量回归不绿。** 995/3/0、EXIT=1；虽然 `passed` 远高于历史下限 456、`skipped=0`、门禁 27/40 在位，但原始标准 13 的 **`0 failed` 与 `EXIT=0` 明确未满足**。

---

## 3. 十四条验收矩阵（14 行，编号与原文一致）

> 状态只针对“该条原始标准的可证伪判据”本身；额外测试失败对标准 13 的影响单列。  
> “PASS”均附直接 nodeid 或源码行号；没有用“相似测试”替代原文判据。

| # | 原始标准判据（要点） | 状态 | 直接证据 | 判定说明 |
|---:|---|---|---|---|
| **1** | M1 与其高相似副本 → 1 个 `DuplicateCluster`；落 1 条 `memory_merges(PENDING)`；`merged_memory_ids_json` 含两个 id | **PASS** | `test_jmr_detectors.py::test_std1_duplicate_cluster_identifies_near_duplicate_pair`（PASS）；`test_jmr_service.py::test_std1_duplicate_produces_one_pending_merge`（PASS，`:178-200`）；`service.py:364-394` | 原文判据全部满足。同文件的额外阈值用例 `test_std1_duplicate_threshold_is_effectively_applied` **FAIL**，但它不是原文标准 1 的判据，计入标准 13（见 §4.1） |
| **2** | M1 早 / M2 晚 → `StatusChange(before=IN_PROGRESS, after=DONE)`；落 `memory_corrections(PENDING)`；before/after 快照含两条 `created_at`；A→B→A 只产出相邻两对 | **PASS** | `test_jmr_detectors.py::test_std2_status_change_before_after_tokens`（PASS）；`::test_std2_aba_counterexample_only_adjacent_changes`（PASS）；`test_jmr_service.py::test_std2_status_change_produces_pending_correction_with_snapshots`（PASS，`:205-235`）；`detectors.py:309-359` | 快照断言覆盖 `created_at`、`state_token`；A→B→A 精确两条 |
| **3** | 同主题不同表述 → `ConflictPair`；落 `memory_corrections(PENDING)`；DB 级断言同一 `(id_a,id_b)` 不同时出现在 `memory_merges` 与 `memory_corrections` | **PASS** | `test_jmr_detectors.py::test_std3_conflict_pair_detects_same_subject_disagreement`（PASS）；`test_jmr_service.py::test_std3_conflict_produces_correction_and_db_level_exclusion`（PASS，`:241-278`，`assert conflict_pairs.isdisjoint(merge_pairs)`） | 当前只批准 `WORDING_DIFF` 单类；原文未要求其余三类，故不因此扣分；三类未生成属 JMR-02 历史 CONDITIONAL 范围 |
| **4** | 每条派生行 `metadata_json.source_memory_ids` 全在 `memory_records`（独立 SQL 反查）、`lineage.authority=="JME"`；篡改源 id → `JMRProvenanceError` + **DENIED 审计行确实存在** | **CONDITIONAL** | 第一句：`test_jmr_service.py::test_std4_derived_metadata_sources_exist_in_memory_records`（PASS，`:346-380`）；`test_std4_derived_rows_are_always_pending_with_null_resolution`（PASS）。`JMRProvenanceError`：`test_jmr_detectors.py::test_validate_sources_rejects_unknown_source_id`（PASS，`:384-388`）。DENIED 审计：**无端到端测试** | **DENIED 审计行子项 NOT VERIFIED**。`service.py:340-350`、`:376-382`、`:410-416`、`:459-465`、`:498-503` 存在 `provenance_invalid` DENIED 路径，但没有任何测试让 `run()` 真实产生该行；`test_std12_denied_audit_row_exists_for_credential_content` 是凭证扫描 DENIED，不是来源篡改 DENIED。不能以相似测试替代 |
| **5** | `run()` 前后用**独立新连接** `ReadOnlyProjection.content_digest()` 相等、`SELECT content FROM memory_records` 逐字相等、行数相等；派生行只在三张派生表；不用缓存的 `digest_of_records` 自比 | **PASS** | `test_jmr_service.py::test_std5_original_memory_is_unchanged_after_run`（PASS，`:414-431`）；`test_jmr_security.py::test_std5_governed_run_does_not_touch_original_memory`（PASS，`:342-351`）；`store.py:3-5,45-255` 只写三张派生表；`projection.py:243-245` `content_digest` 走 `_digest_all_columns`（全列） | 治理激活 / 未激活两态均验证；摘要每次新建 `ReadOnlyProjection`，不是缓存自比 |
| **6** | 治理激活（`build_governance(enforce=True)`）下，经同一 manager 对 `memory_records` 做 raw SQL / Core `update()` / ORM insert 全部抛 `UnauthorizedWriteError`；JMR 自身不产生这类语句 | **PASS** | `test_jmr_security.py::test_std6_unauthorized_raw_sql_insert_is_refused`（PASS）；`::test_std6_unauthorized_core_update_is_refused`（PASS）；`::test_std6_unauthorized_orm_insert_is_refused`（PASS），`:248-298` | 三条路径均真实断言；静态 grep 确认 `app/jmr/` 无 `INSERT/UPDATE/DELETE memory_records`（见 §6.1） |
| **7** | 完整装配 `TrustedPrincipal` + `SignedGrant(operation=MEMORY_CREATE, object_ref="NEW", CAP_MEMORY_WRITE)`；`GovernedMemoryGateway.create_memory` 写入并断言 `status="ACTIVE"`；随后 JMR `run()` 读到新记忆并产出建议；数据总量 < 200 | **PASS** | `test_jmr_security.py::test_std7_authorized_gateway_write_is_active_and_readable_by_jmr`（PASS，`:304-336`）；`service.py:95-111` | 测试用独立 `jmr_governed` fixture 按 `test_p1_governance.py:77-100` 同一装配步骤构造（未直接 import 该 fixture，属轻量差异）；数据 2 条 < 200 |
| **8** | 同一 `task_id` + 同一数据集连跑 2 次；`resume=False` 只返回既有结果，另加 `resume=True` 真实 upsert 跳过；三张派生表 + `memory_audit_logs` + `p1_task_events` **前后精确行数不变**；`skipped_idempotent>0`；无第二个 CREATE 事件 | **CONDITIONAL** | `test_jmr_security.py::test_std8_resume_false_returns_existing_result_without_side_effects`（PASS，五表 `_five_counts` 全等，`:357-377`）；`::test_std8_resume_true_upsert_skips_and_counts_skipped`（PASS，`skipped_idempotent>0`、派生表与建议审计不增、仅一个 CREATE，`:380-404`） | `resume=True` 用例**没有**断言 `p1_task_events` 总行数不变，且测试注释明确写明会新增 START/SUCCEED（`:394-395`），改用“无第二个 CREATE”替代。这不符合原文“五表前后精确行数不变”的字面判据，故 CONDITIONAL |
| **9** | 阶段间外部 `pause` → `PAUSED`；`resume` + `run(resume=True)` → `SUCCEEDED`；`cancel` → `CANCELLED` 且不新增派生行；重复 `pause` / `cancel` → `noop=True` | **CONDITIONAL** | `test_jmr_security.py::test_std9_cancel_is_terminal_and_writes_no_new_rows`（PASS，`:427-452`，含重复 cancel `noop=True`）；`test_std9_pause_then_resume_succeeds`（**FAIL**，`:410-424`） | pause→PAUSED、resume→SUCCEEDED 的断言在失败前已通过（`:415-423`）；失败点是原文未要求的附加断言“恢复后派生行数不变”（`:424`）。**重复 pause 的 `noop=True` 无测试，子项 NOT VERIFIED**；`task_registry.py:242-244` 有同状态 noop 实现，但未作为 JMR 验收证据 |
| **10** | monkeypatch detector 抛 `RuntimeError` → `FAILED` + `failure_reason` + FAILED 审计行；`recover()` 后 `run(resume=True)`（内部再 `start()`）→ `SUCCEEDED` 且派生行数不重复；`void_and_rebuild` 后 `PENDING` 行数 == 重建前非 VOID 行数 | **PASS** | `test_jmr_security.py::test_std10_detector_failure_then_recover_resume`（PASS，`:458-479`）；`test_jmr_service.py::test_void_and_rebuild_restores_pending_row_count`（PASS，`:489-503`）；`service.py:612-631,664-693` | FAILED + 审计行 + recover/resume 均真实断言；第一次 resume 后的断言是 `sum >=`，但第三次 resume 的精确行数相等证明了幂等 / 不重复写 |
| **11** | `GovernanceConfig(task_call_limit=1)` 且 run 至少 2 个 `enforce` 阶段 → 第 2 次抛 `CostBlockedError` → `status=BLOCKED`、原始记忆全列 digest 不变、FAILED 审计 `failure_reason` 含 `cost_governance_blocked` | **PASS** | `test_jmr_security.py::test_std11_cost_limit_blocks_run`（PASS，`:485-493`）；`::test_std11_blocked_run_writes_failed_audit_and_preserves_digest`（PASS，`:495-514`）；`service.py:159-176,596-611` | 三个判据全部覆盖：BLOCKED、digest/content 不变、FAILED 审计含 `cost_governance_blocked` |
| **12** | `memory_audit_logs` 中 `P1:JMR_*` 行数增量 == 预期；`detail_json` 含 `task_id` / `run_id` / `principal_id="svc:jmr"` / `trigger="JMR"`；`object_ref` 与实际 `proposal_id` 一致；DENIED 行确实存在；如实标注“字段齐备 ≠ 不可伪造” | **PASS** | `test_jmr_security.py::test_std12_audit_actions_and_extra_fields_are_complete`（PASS，`:520-560`）；`::test_std12_denied_audit_row_exists_for_credential_content`（PASS，`:563-593`） | 隔离空库上以绝对条数断言（proposals == `sum(created)`、reflection == 1），等价于增量预期；DENIED 行为凭证扫描路径，真实存在且有 `failure_reason`；本报告 §7 明确保留“可伪造”限制 |
| **13** | `scripts/run_tests.py` → `≥456 passed`、`0 failed`、`0 skipped`、两个门禁在位、27/40 常量不变；JMR 用例不得 skip / xfail | **FAIL** | 本次等价全量命令：995 passed / **3 failed** / 0 skipped / **EXIT=1**；门禁 27/27 + 40/40，`filters=none`；常量 `conftest.py:80,116`；JMR skip/xfail grep 0 命中 | `≥456`、`0 skipped`、门禁、常量、无 skip/xfail 均满足；**`0 failed` 与 `EXIT=0` 不满足**。这是 JMR-01 的硬门禁，不能以“核心库大部分通过”抵消 |
| **14** | 基线在 `install_p1_schema` 之后取；`schema_migrations` 仍 `[1..6]`；`MIGRATIONS` 长度不变；四入口仍抛 `MigrationBlocked`；无 `DROP` / 无生产库连接 | **PASS** | `test_jmr_service.py::test_std14_run_does_not_change_sqlite_master_or_migrations`（PASS，`:509-531`）；`test_jmr_security.py::test_std14_four_migration_entry_points_still_blocked`（PASS，`:600-609`）；`MIGRATIONS` 实测 `len=6, versions=[1..6]`；`jme/app/jmr/` 无 `sqlite3.connect` | `sqlite_master` 前后相等；`schema_migrations` 断言行 `(1,)…(6,)`；四个入口均 `MigrationBlocked`；JMR 无 DDL / DROP；测试只连 `tmp_path` 隔离库 |

---

## 4. 三个失败用例的真实根因（独立复核）

> 结论先说：**这 3 个失败都真实存在，且都计入标准 13 的 `0 failed` 硬门禁；但逐项看，没有一项能被本次证据确定为“生产代码错误”。三项都更像测试契约 / 注入点 / 断言预期问题，最终归属须由 T 所有者与项目负责人裁定；不得删除、不得放宽、不得静默改断言。**

### 4.1 `test_std1_duplicate_threshold_is_effectively_applied`

**位置**：`jme/tests/test_jmr_detectors.py:129-148`

**测试逻辑**：用 `app.core.dedup.similarity(a, b)` 动态取 `sim`，然后：
- strict = `sim + 0.10` = **0.70**
- loose = `sim - 0.10` = **0.50**
- 期望 loose 时同一对被聚成目标簇。

**本次独立实测**（只读计算，不写文件）：

```text
dedup.similarity = 0.6
subject_similarity = 0.42857142857142855
```

**detector 实际使用的指标**：`detectors._is_duplicate()` 在 `detectors.py:208` 调用 `_subject_similarity()`，即 `subject_similarity`（salient tokens；`detectors.py:166-177`）。同一对文本的该指标为 **≈0.4286**，低于 loose 的 **0.50**，因此 loose 不聚合，测试在第 148 行失败。

**定性**：**测试用了与 detector 不同的相似度指标**。`detectors.py:169-171` 的注释本身写明导出 `subject_similarity` 是为了让验收测试用“同一个指标”选阈值，但测试第 18 行导入并使用了 `dedup.similarity`。

**是否生产代码错误**：**不确定 / 更像测试契约错误**。若负责人裁定 detector 应以 `dedup.similarity` 为准，则会改变中文短句重复判定，必须单独评估并补回归；不能只改一处。

### 4.2 `test_build_metadata_fixed_keys_and_extra`

**位置**：`jme/tests/test_jmr_detectors.py:349-374`

**代码事实**：`provenance.py:51-52`：

```python
if extra:
    payload.update(dict(extra))
```

即 `extra` 被**展开为顶层键**。本次独立实测输出：

```text
keys = ['algorithm_version', 'lineage', 'note', 'projection_digest', 'rule', 'run_id', 'source_memory_ids', 'task_id']
has extra key = False
top-level note = x
```

测试第 374 行断言 `data["extra"] == {"note": "x"}`，故 `KeyError: 'extra'`。

**定性**：**`metadata_json` 写入格式语义不一致**：
- 代码当前语义：`extra` 的键提升到顶层；`service.py` 的 `confidence`、`conflict_class`、`related_memory_ids` 等消费方按顶层键读取（`service.py:375,457,488-495`；`query.py:150,165`）；
- 测试期望：嵌套在 `extra` 键下；
- 两种选择都会影响 JMR 权威数据格式与下游消费方，不能顺手改。

**是否生产代码错误**：**不确定；是数据格式契约选择**。JMR-04 的 B-7 已把此项列为阻断；需要负责人 + T 所有者裁定，且需同步所有消费方。

### 4.3 `test_std9_pause_then_resume_succeeds`

**位置**：`jme/tests/test_jmr_security.py:410-424`；注入点 `_inject_control` 在 `:205-226`。

**注入时序**：
1. `service.run` 的 STAGE 1 先 `_cost()`：`enforce()` + `record()`（`service.py:564-568`）；
2. 测试包装 `CostGovernor.record`，在**第一次 record 之后**把任务切为 `PAUSED`；
3. STAGE 2 的 `_stage_open()` 读到 `PAUSED`，直接返回（`service.py:572-575`）；
4. 因此暂停时**没有任何派生行写入**；恢复后 `run(resume=True)` 从 STAGE 1 重新执行，正常写入一次。

**本次失败差异**（JUnit / pytest 输出）：

```text
{'memory_corrections': 3, 'memory_merges': 1, 'memory_summaries': 1}
!=
{'memory_corrections': 0, 'memory_merges': 0, 'memory_summaries': 0}
```

测试第 424 行断言“恢复后派生行数仍等于暂停时的 0”，在“暂停发生在写入前”的注入点下**逻辑上不可能成立**。

**定性**：**测试注入点与断言预期不匹配**，不是“断点续跑重复写”的证明。生产代码的暂停语义是“阶段边界停止；未写就不写；恢复后写一次”。`test_std9_cancel_is_terminal_and_writes_no_new_rows` 与 `test_std8_resume_true_upsert_skips_and_counts_skipped` 已分别覆盖终态不写与重复 resume 去重。

**是否生产代码错误**：**大概率不是**。正确验收方式应由 T 所有者裁定：与一次完整 run 的最终计数比较，或断言“第二次 resume 不再增加”，或把 pause 注入点移到写入之后（需证明此时确已写）。不能为迎合测试让服务在暂停时写半成品。

### 4.4 三个失败的共同结论

| 失败 | 直接根因 | 生产代码是否确定错误 | 需要谁裁定 |
|---|---|---|---|
| `test_std1_duplicate_threshold...` | 测试用 `dedup.similarity`（0.6），detector 用 `subject_similarity`（0.4286） | **不确定**；更像测试指标错误 | T 所有者 + 负责人 |
| `test_build_metadata_fixed_keys_and_extra` | 代码把 `extra` 展开到顶层，测试期望嵌套 | **不确定**；是数据格式契约选择 | T 所有者 + 负责人 |
| `test_std9_pause_then_resume_succeeds` | pause 在写入前，测试却要求恢复后仍为 0 行 | **大概率不是**；测试断言错误 | T 所有者 + 负责人 |

> **不能因此宣称“测试问题所以 JMR 通过”**：测试失败仍是失败，标准 13 的 `0 failed` 仍未满足；且上述裁定不能由开发 Agent 自行完成。

---

## 5. 额外核对项（a–d）

### 5.1 a) `jme/app/jmr/` 是否写 `memory_records` / `memory_candidates`、是否 `sqlite3.connect`

**命令（针对 HEAD 71311ed 内容，避开当前工作区的并发改动）**：

```powershell
cd D:\JarvisAI
git show HEAD:jme/app/jmr/service.py | Select-String -Pattern 'memory_records|memory_candidates|sqlite3|INSERT|UPDATE|DELETE|DROP'
git show HEAD:jme/app/jmr/store.py   | Select-String -Pattern 'memory_records|memory_candidates|sqlite3|INSERT|UPDATE|DELETE|DROP'
git ls-tree --name-only HEAD jme/app/jmr/
```

**结果（HEAD 基线）**：

- `memory_records` / `memory_candidates` 仅出现在文档字符串与 lineage 校验字面量中：
  - `provenance.py:4`（docstring）
  - `provenance.py:77`（`lineage.get("table") != "memory_records"`，只做校验）
  - `query.py:4`、`service.py:3`、`store.py:5,8`（docstring）
- **无任何** `INSERT/UPDATE/DELETE` 指向 `memory_records` / `memory_candidates`；
- `store.py:251` 的 `UPDATE {table}` 只遍历 `("memory_summaries", "memory_corrections", "memory_merges")`（`store.py:240`），且是参数绑定；
- **无 `sqlite3` 导入 / `sqlite3.connect`**（0 命中）。

> 当前工作区的 `service.py` / `store.py` 已被并发会话大幅修改（`git diff --stat` 显示 `service.py` +579 行、`store.py` +378 行）；上面的 grep 结果只对 `HEAD 71311ed` 有效。对当前工作区的边界核对必须重新执行，不能引用本节。

**结论（HEAD 基线）：符合边界。** JMR 对权威表零写入，只写三张既有派生表；`memory_candidates` 零写。

### 5.2 b) `MIGRATIONS` 是否仍 `[1..6]`

**命令与结果**：

```powershell
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -c "from app.database.migrations import MIGRATIONS; print(len(MIGRATIONS), [m.version for m in MIGRATIONS])"
```

```text
MIGRATIONS len= 6
versions= [1, 2, 3, 4, 5, 6]
```

**测试证据**：`test_jmr_service.py:527-531` 断言 `schema_migrations` 为 `(1,)…(6,)`、`len(MIGRATIONS) == 6`、`MIGRATIONS[-1].version == 6`，**PASS**。

**结论：符合。** 无第 7 条迁移、无新表 / 新列 / DDL。

### 5.3 c) JMR 是否有 HTTP / Container 装配

**命令（HEAD 基线）**：

```powershell
cd D:\JarvisAI
git show HEAD:jme/app/main.py | Select-String -Pattern 'jmr|JMR'
git show HEAD:jme/app/container.py | Select-String -Pattern 'jmr|JMR'
git show HEAD:jme/app/api/routes/__init__.py | Select-String -Pattern 'jmr|JMR'
git cat-file -e HEAD:jme/app/api/routes/jmr.py;        # 非 0 = 不存在
git cat-file -e HEAD:jme/app/jmr/bridge.py;           # 非 0 = 不存在
git cat-file -e HEAD:jme/tests/test_jmr_api.py;       # 非 0 = 不存在
```

**结果（HEAD 71311ed）**：

```text
main.py / container.py / routes/__init__.py：0 命中
HEAD:jme/app/api/routes/jmr.py   -> ABSENT
HEAD:jme/app/jmr/bridge.py       -> ABSENT
HEAD:jme/tests/test_jmr_api.py   -> ABSENT
```

- `main.py:14-28` 导入的 router 列表中没有 JMR；`:89-168` 的 `include_router` 也没有 JMR；
- `container.py` 无 `jmr_service`；
- `app/api/routes/` 目录无 `jmr.py`；
- `app/schemas/jmr.py:3` 自注 `(not yet routed, AP-01)`；
- 无 `JMRReviewBridge`，无 `POST /api/v1/jmr/*`。

> **并发修改提醒（见 §0.5）**：报告生成期间，另一会话已新增 `jme/app/jmr/bridge.py`、`jme/app/api/routes/jmr.py`，并修改 `container.py` / `main.py` / `routes/__init__.py`。这些是**未提交的并发产物**，不属于 `HEAD 71311ed` 基线，也不在本报告验收范围内。因此“HEAD 基线无 HTTP / Container / bridge”仍成立，但**不能据此说当前工作区也没有**。

**结论（HEAD 基线）：符合“当前预期没有”的审计事实。** JMR 仍只是进程内 Python 库；这也意味着外部 HTTP 攻击面当前为零，但同样意味着 JMR-02 的“可运行模块”尚未成立。

### 5.4 d) 3 个失败的真实根因是否属于生产代码错误

**结论**：

| 失败 | 根因归属 | 是否生产代码错误 |
|---|---|---|
| `test_std1_duplicate_threshold...` | 测试指标与 detector 指标不一致（`dedup.similarity` 0.6 vs `subject_similarity` 0.4286） | **未确定**；更像测试契约 |
| `test_build_metadata_fixed_keys_and_extra` | `extra` 顶层展开 vs 测试期望嵌套 | **未确定**；数据格式契约选择 |
| `test_std9_pause_then_resume_succeeds` | pause 注入在写入前，断言却要求恢复后仍 0 行 | **大概率不是**；测试断言 / 注入点问题 |

**共同点**：三项都不是“生产代码确定错误”的证明；三项也都**不能**通过删除测试、放宽断言、skip/xfail 解决。最终归属由 T 所有者 + 负责人书面裁定，并补回归。

---

## 6. “测试通过”与“安全验收通过”的明确区分

### 6.1 本次测试能证明什么

- 在 `tmp_path` 隔离 SQLite 上，JMR 的检测、派生写入、来源校验、幂等、暂停/取消、失败恢复、成本拦截、审计字段等**真实执行**；
- 治理激活态下，raw SQL / Core update / ORM insert 三条未授权写路径被真实拒绝；
- 授权 `GovernedMemoryGateway.create_memory` 可写入并产生 ACTIVE 记忆，JMR 能读取并产出建议；
- `memory_records` 全列 digest 在 JMR run 前后不变（独立 `mode=ro` 连接）；
- 迁移四入口仍 `MigrationBlocked`，`MIGRATIONS=[1..6]`，无 DDL；
- 全量门禁 27/27 + 40/40 在位，998 全收集，0 skipped。

### 6.2 本次测试不能证明什么（不得写成安全验收通过）

| 未证明项 | 事实 | 影响 |
|---|---|---|
| JMR-07 隐私分级未接 service | `service.py` 只 import `assert_writable`，未 import `sensitive`；无 `sensitivity` 元数据、无 PII HOLD / 双授权 | PII 可能进入派生建议；当前无 HTTP，故不是现网可利用路径，但不得称“隐私加固完成” |
| JMR-04 TTL / generation / review 未实现 | `config.py` 仍 10 字段；`provenance.py` 无 `expires_at` / `generation` / `review` 等键 | 过期建议可能长期 PENDING；标准 4 的溯源仍是运行时 JSON 约定，无 DB 约束 |
| 无 HTTP / Container | 无 `routes/jmr.py`、无 `container.jmr_service`、无 `POST /runs` | 不能证明 iOS / 外部调用、鉴权、限流、`p1_schema_missing` 409 等 |
| 通用 lifecycle 端点可处理 JMR PENDING 行 | JMR 行落在共享三表；现有 `/summaries/review`、`/corrections/resolve`、`/merges/confirm` 不知道 JMR rule / lineage | 一旦 JMR-02 开放 run，可能绕过 JMR 来源二次校验；当前无 JMR HTTP 触发，故不是现网可利用 |
| 审计可伪造 | P1 既有风险；JMR 复用 `AuditBus` | “审计字段齐备”不等于“审计不可伪造” |
| 进程内隔离不足 | P1 已接受 CONDITIONAL；`assert_read_only()` 不得当隔离证据 | 派生模块仍可能绕过只读投影；生产需独立只读进程 + OS 只读句柄 |
| 成本账本非原子 / grant TOCTOU | P1 既有风险 | 高并发下成本与授权一致性不能由本次单元测试证明 |
| 3 个失败未修复 | 见 §4 | 标准 13 不通过；JMR-08 的 `0 failed` 不可能通过 |

> **结论句**：**测试通过 ≠ 安全验收通过。** 本报告不对 JMR 作任何“安全验收通过”或“可上线”结论；也不把 `assert_read_only()`、字段齐备或单元测试通过当作隔离 / 防伪证据。

### 6.3 A 类问题判定

**未发现新的可利用 P0。** 上述均为已登记风险的延续，不是本次新发现的越权写、数据泄露或 RCE 路径。因此本次**未触发“立即停止扩展审查”**；但 JMR-01 仍因标准 13 失败而**不能通过**。

> 另需说明：报告生成期间出现的并发未提交 JMR 业务代码（§0.5）不是安全 P0，但会破坏基线可复现性；本报告已冻结在 `HEAD 71311ed`，不对这些改动作任何安全判断。

---

## 7. JMR-01 任务级验收标准逐项对照（任务书 §JMR-01 ①–⑥）

| # | 任务书判据 | 本次结果 | 证据 |
|---:|---|---|---|
| ① | 独立验收报告给出明确裁定，逐条对照 §12 十四条并附真实命令输出 | **已给出**；裁定为“不通过”（不是 PASS） | 本报告 §3 / §8；全量命令与输出 §2 |
| ② | `≥456 passed / 0 failed / 0 skipped / EXIT=0`，两个门禁在位，27/40 常量未变 | **FAIL**：995/3/0，EXIT=1；门禁 27/27 + 40/40；常量未变 | §2；`conftest.py:80,116` |
| ③ | `memory_records` 全列 digest 前后不变、`content` 逐字相等、行数相等（独立新连接） | **PASS** | `test_std5_original_memory_is_unchanged_after_run`；`test_std5_governed_run_does_not_touch_original_memory` |
| ④ | 静态 grep：`jme/app/jmr/` 无 `INSERT/UPDATE/DELETE memory_records`、无 `sqlite3.connect`、无 `memory_candidates` 写 | **PASS** | §5.1；0 命中 |
| ⑤ | 若发现新可利用 P0，立即停止并提交证据 | **未发现新 P0**，未停止 | §6.3 |
| ⑥ | 如实标注“测试通过 ≠ 安全验收通过” | **已标注** | §6.2 |

---

## 8. 总体建议与复验条件

### 8.1 总体建议

**不通过（不予验收）。**

理由按优先级：

1. **硬门禁失败**：标准 13 要求 `0 failed` / `EXIT=0`，实际 **3 failed / EXIT=1**；3 个 JMR 用例真实红色，不能靠“核心库大部分通过”抵消。
2. **3 条 CONDITIONAL**：标准 4 的 DENIED 审计行未验证；标准 8 的 `resume=True` 未满足“五表精确行数不变”的字面判据；标准 9 的重复 pause `noop` 未验证，且承载用例红色。
3. **运行链路未成立（HEAD 基线）**：HEAD 无 HTTP / Container / bridge，不能把“Python 库单元测试通过”写成“JMR 模块可运行验收通过”。（报告生成时另一会话已开始补 bridge / container，但那是未提交并发改动，见 §0.5。）
4. **安全边界未闭合**：JMR-07 / JMR-04 未接 service，审计可伪造、进程隔离不足等既有风险仍在。

### 8.2 复验前必须完成的最小条件

| # | 条件 | 责任方 |
|---:|---|---|
| 1 | 由 T 所有者 + 负责人书面裁定 3 个失败的契约归属；按裁定修正测试或代码，**不得删除 / skip / xfail / 降低断言** | T 所有者 + 负责人 |
| 2 | 全量重跑达到 `0 failed / 0 skipped / EXIT=0`，门禁仍 27/27 + 40/40 | 开发 / T 所有者 |
| 3 | 补一条端到端证据：篡改 `source_memory_ids` → `JMRProvenanceError` 且 `P1:JMR_PROPOSAL:DENIED`（或等价 `P1:JMR_REFLECTION:DENIED`）行确实存在 | T 所有者 |
| 4 | 解决标准 8 的字面判据：要么让 `resume=True` 时五表精确行数不变，要么由负责人**正式书面**重新裁定该条判据；不得由 Agent 自行重解释 | 负责人 + T 所有者 |
| 5 | 补重复 `pause` → `noop=True` 的直接断言（或负责人书面接受该子项不适用） | T 所有者 + 负责人 |
| 6 | 由独立只读 Agent 重新执行本报告的全量命令与十四条矩阵 | 独立验收 Agent |
| 7 | 明确 JMR-07 / JMR-04 / JMR-02 的状态；不得把未接入写成已验收 | 负责人 + 开发 Agent |

### 8.3 最终裁定权

**最终裁定权归项目负责人（及 ChatGPT 审查）。本独立验收 Agent 不自行宣布 JMR-01 PASS，也不把本报告当作阶段验收通过或生产授权。**

---

## 9. 可复现命令与证据索引

### 9.1 全量测试

```powershell
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -m pytest -q --junitxml=..\_jmr01_review.xml
```

预期（本次实际）：

```text
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=998 filters=none ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0
[P0-03A GATE(plugin)] RESULT collected=998 executed=998 passed=995 failed=3 skipped=0
EXIT=1
```

### 9.2 JUnit 解析

```powershell
cd D:\JarvisAI
.\jme\.venv\Scripts\python.exe -c "import xml.etree.ElementTree as ET; r=ET.parse('_jmr01_review.xml').getroot(); c=r.findall('.//testcase'); print('cases',len(c)); print('failures',len([x for x in c if x.find('failure') is not None])); print('skipped',len([x for x in c if x.find('skipped') is not None]))"
```

### 9.3 静态边界（HEAD 基线）

```powershell
cd D:\JarvisAI
git show HEAD:jme/app/jmr/service.py | Select-String -Pattern 'memory_records|memory_candidates|sqlite3|INSERT|UPDATE|DELETE|DROP'
git show HEAD:jme/app/jmr/store.py   | Select-String -Pattern 'memory_records|memory_candidates|sqlite3|INSERT|UPDATE|DELETE|DROP'
git ls-tree --name-only HEAD jme/app/jmr/
git cat-file -e HEAD:jme/app/api/routes/jmr.py;   # 非 0 = 不存在
git cat-file -e HEAD:jme/app/jmr/bridge.py;      # 非 0 = 不存在
git cat-file -e HEAD:jme/tests/test_jmr_api.py;  # 非 0 = 不存在
```

> 当前工作区已被另一会话并发修改（见 §0.5）；直接对工作区跑 `Select-String` / `Test-Path` 会得到不同结果，不能用于复核本报告的 HEAD 结论。

### 9.4 迁移与 Git

```powershell
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -c "from app.database.migrations import MIGRATIONS; print(len(MIGRATIONS), [m.version for m in MIGRATIONS])"

cd D:\JarvisAI
git rev-parse HEAD
git status --short
```

### 9.5 关键文件索引

| 主题 | 文件 |
|---|---|
| JMR 服务 / 编排 | `jme/app/jmr/service.py` |
| 派生表存取 | `jme/app/jmr/store.py` |
| 检测器 | `jme/app/jmr/detectors.py` |
| 追溯 / 幂等 id | `jme/app/jmr/provenance.py` |
| 查询门面 | `jme/app/jmr/query.py` |
| 配置（10 字段） | `jme/app/jmr/config.py` |
| 响应契约（未路由） | `jme/app/schemas/jmr.py` |
| 测试 | `jme/tests/test_jmr_*.py` |
| 门禁 | `jme/tests/conftest.py` |
| 迁移 | `jme/app/database/migrations.py` |
| 只读投影 | `jme/app/governance/projection.py` |
| 任务状态机 | `jme/app/governance/task_registry.py` |
| 十四条原文 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md` §0.5a |
| 当前状态审计 | `deliverables/reports/JMR-FINISH-00-AUDIT.md` |

---

## 10. 只读合规、文件变更与停止声明

### 10.1 本次新增 / 变更

| 文件 | 性质 |
|---|---|
| `deliverables/reports/JMR-FINISH-01-JMR01-INDEPENDENT-REVIEW.md` | **本报告（唯一业务交付物）** |
| `_jmr01_review.xml` | 任务指定 `--junitxml` 生成的测试证据文件（非业务代码 / 配置 / 数据库） |

本次 Agent 未修改：

- `jme/app/**` 任何业务代码；
- `jme/tests/**` 任何测试；
- `jme/pytest.ini`、`jme/tests/conftest.py`、门禁插件；
- 任何数据库结构 / 迁移 / 生产配置 / 凭证；
- 工作区已有的未提交文档改动（`DEVELOPMENT-HANDOFF.md`、`README.md`、`docs/CHANGELOG.md`、`docs/` 新文档等）。

> **并发改动声明（重要）**：报告生成时 `git status --short` 已显示 `jme/app/jmr/*`、`jme/app/schemas/jmr.py`、`jme/app/container.py`、`jme/app/main.py`、`jme/app/api/routes/*` 的未提交改动，并新增 `jme/app/jmr/bridge.py`、`jme/app/api/routes/jmr.py`。这些改动**不是本次 Agent 所为**，来自另一并发会话（mtime 自 14:55 起）；本报告不认领、不验收、不为其背书。详见 §0.5。

### 10.2 Git 基线

```text
HEAD = 71311ede10b160865ffcd42d3e5117a524fde452
branch = main
```

任务开始时的未提交内容仅为文档类改动；本次未执行任何 Git 写操作。报告生成时工作区出现的 JMR 业务源码并发改动不属于本报告基线，见 §10.1。

### 10.3 停止声明

本任务已完成 JMR-01 独立只读复核并交付本报告，现停止：

- 不自动修改任何测试或业务代码；
- 不自动修复 3 个失败；
- 不自动补齐 JMR-04 / JMR-07 / JMR-02；
- 不自动进入 JMR-02/03/04/05/06/07/08 开发；
- 不自动宣布 JMR-01 / JMR-08 通过；
- 等待项目负责人审阅本报告并作最终裁定。

> 上述停止声明是 HEAD `71311ed` 历史基线时的记录；代码冻结后的最终复核见 §11。

---

## 11. 最终复核（当前工作区，代码冻结后）

> **复核对象**：代码冻结后的当前工作区（不是 HEAD `71311ed` 的旧快照）。  
> **冻结事实**：复核开始时 `jme/app/jmr/*`、`jme/app/api/routes/jmr.py`、`jme/app/main.py`、`jme/app/container.py`、`jme/tests/test_jmr_*.py` 的最后修改时间为 15:07–15:27；全量测试于 15:32 之后启动，运行期间及结束后复核范围内文件 mtime 未再变化。  
> **历史基线**：§0–§10 保留 HEAD `71311ed` 的旧结论，不覆盖、不删除。

### 11.1 独立全量复跑（唯一命令）

```powershell
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -m pytest -q --junitxml=..\_jmr01_review_final3.xml
```

**原始输出**：

```text
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=1023 filters=none ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0
[P0-03A GATE(plugin)] RESULT collected=1023 executed=1023 passed=1023 failed=0 skipped=0
EXIT_CODE=0
```

| 指标 | 本次独立复跑 |
|---|---:|
| 收集（collected） | **1023** |
| 通过（passed） | **1023** |
| 失败（failed） | **0** |
| 跳过（skipped） | **0** |
| 错误（errors） | **0** |
| EXIT | **0** |
| 门禁 | **27/27 + 40/40**，`filters=none` |
| 插件对账 | `collected=1023 executed=1023 passed=1023 failed=0 skipped=0` |

**JUnit 复核**：命令生成的 `_jmr01_review_final3.xml` 已归档为 `deliverables/evidence/jmr-finish-01/jmr01-review-final3.xml`，解析为 **1023 testcase / 0 failure / 0 skipped / 0 error**，与 `backend-final5.xml` 的 1023/0 一致。JMR 专项共 **408 个用例全部通过**：

| 文件 | 通过 |
|---|---:|
| `test_jmr_api.py` | 7 |
| `test_jmr_cost_policy.py` | 112 |
| `test_jmr_detectors.py` | 28 |
| `test_jmr_privacy.py` | 68 |
| `test_jmr_provenance_expiry.py` | 10 |
| `test_jmr_provenance_f1.py` | 57 |
| `test_jmr_review_bridge.py` | 8 |
| `test_jmr_scheduler.py` | 89 |
| `test_jmr_security.py` | 15 |
| `test_jmr_service.py` | 14 |
| **合计** | **408** |

本次独立复跑与主 Agent 证据 `deliverables/evidence/jmr-finish-01/backend-final5.log` / `.xml` 的 **1023/1023/0/0** 一致；未使用 `-k` / `-m` / `--ignore` / `--noconftest` / `-o addopts=`。

### 11.2 三个历史失败用例的最终处理

| 历史失败 | 最终改动 | 是否降低强度 | 最终结果 |
|---|---|---|---|
| `test_std1_duplicate_threshold_is_effectively_applied` | 测试从 `dedup.similarity` 改为 `detectors.subject_similarity`（`test_jmr_detectors.py:138`），与 detector `detectors.py:208` 实际使用的指标一致 | **否**。仍动态取相似度并验证 strict 不聚合、loose 聚合；不再用错误的相似度指标 | **PASS** |
| `test_build_metadata_fixed_keys_and_extra` | `provenance.py:120-169` 同时写嵌套 `extra`（测试契约）与顶层展开（既有消费方契约） | **否**。原测试期望的嵌套 `extra` 现在真实存在；固定键仍全部保留 | **PASS** |
| `test_std9_pause_then_resume_succeeds` | 断言改为：暂停时派生行 0；恢复后精确 1 merge / 3 corrections / 1 summary；第二次 resume `skipped_idempotent>0` 且行数不变（`test_jmr_security.py:410-444`） | **否，反而更强**。旧断言在“写入前暂停”下逻辑不可能成立；新断言同时验证暂停不写、恢复写一次、再次恢复不重复写 | **PASS** |

**结论**：3 个历史失败已真实修复，未发现删除、skip、xfail、降低断言或只改测试名的情况。

### 11.3 十四条最终验收矩阵（14 行）

| # | 原始标准判据（要点，来源 §0.5a） | 最终状态 | 直接证据 |
|---:|---|---|---|
| **1** | 重复记忆 → 1 个 `DuplicateCluster`；1 条 `memory_merges(PENDING)`；`merged_memory_ids_json` 含两个 id | **PASS** | `test_jmr_detectors.py::test_std1_duplicate_cluster_identifies_near_duplicate_pair`；`test_jmr_service.py::test_std1_duplicate_produces_one_pending_merge` |
| **2** | 时间状态变化 → `StatusChange(IN_PROGRESS→DONE)`；`memory_corrections(PENDING)`；快照含两条 `created_at`；A→B→A 只出相邻两对 | **PASS** | `test_std2_status_change_before_after_tokens`；`test_std2_aba_counterexample_only_adjacent_changes`；`test_std2_status_change_produces_pending_correction_with_snapshots` |
| **3** | 冲突 → `ConflictPair`；`memory_corrections(PENDING)`；同一对不得同时出现在 merges 与 corrections | **PASS** | `test_std3_conflict_pair_detects_same_subject_disagreement`；`test_std3_conflict_produces_correction_and_db_level_exclusion`（`assert conflict_pairs.isdisjoint(merge_pairs)`） |
| **4** | 派生行 `source_memory_ids` 全在 `memory_records`（独立 SQL）、`lineage.authority=="JME"`；篡改源 id → `JMRProvenanceError` + **DENIED 审计行确实存在** | **PASS** | 独立 SQL/lineage：`test_std4_derived_metadata_sources_exist_in_memory_records`；错误类型：`test_validate_sources_rejects_unknown_source_id`；端到端 DENIED：`test_jmr_provenance_expiry.py::test_tampered_source_id_is_denied_with_audit_row`（见 §11.4） |
| **5** | `run()` 前后独立新连接 `content_digest()` 相等、`content` 逐字相等、行数相等；派生行只在三张派生表；不用缓存摘要自比 | **PASS** | `test_std5_original_memory_is_unchanged_after_run`；`test_std5_governed_run_does_not_touch_original_memory`；`store.py` 只写三张派生表 |
| **6** | 治理激活下同一 manager 的 raw SQL / Core update / ORM insert 全部 `UnauthorizedWriteError`；JMR 自身不产生这类语句 | **PASS** | `test_std6_unauthorized_raw_sql_insert_is_refused`；`test_std6_unauthorized_core_update_is_refused`；`test_std6_unauthorized_orm_insert_is_refused`；`app/jmr` 静态 grep 0 命中 |
| **7** | 完整 `TrustedPrincipal` + `SignedGrant(operation=MEMORY_CREATE, object_ref="NEW", CAP_MEMORY_WRITE)`；`create_memory` 后 `ACTIVE`；JMR 读到并产出建议；数据 <200 | **PASS** | `test_std7_authorized_gateway_write_is_active_and_readable_by_jmr` |
| **8** | 同一 `task_id` + 数据集连跑 2 次；`resume=False` 返回既有结果；`resume=True` 真实 upsert 跳过；三张派生表 + `memory_audit_logs` + `p1_task_events` **前后精确行数不变**；`skipped_idempotent>0`；无第二个 CREATE | **PASS** | `test_std8_resume_false...` 五表全等；`test_std8_resume_true...` 新增 `_five_counts(manager) == five_before` 精确断言、`skipped=2`；独立探针五表 **4→4 / 3→3** 全等（见 §11.5） |
| **9** | 阶段间 pause → `PAUSED`；resume + `run(resume=True)` → `SUCCEEDED`；cancel → `CANCELLED` 且不新增派生行；重复 pause/cancel → `noop=True` | **PASS** | `test_std9_pause_then_resume_succeeds`（暂停 0 行；恢复精确 1/3/1；第二次 resume skipped>0 且不变）；`test_std9_cancel...`；`test_jmr_api.py::test_run_pause_cancel_cycle`（重复 pause `noop=True`，随后 resume/cancel） |
| **10** | detector `RuntimeError` → `FAILED` + `failure_reason` + FAILED 审计；`recover()` 后 resume → `SUCCEEDED` 且派生行不重复；`void_and_rebuild` 后 PENDING == 重建前非 VOID | **PASS** | `test_std10_detector_failure_then_recover_resume`；`test_void_and_rebuild_restores_pending_row_count` |
| **11** | `task_call_limit=1`、至少 2 个 enforce 阶段 → 第 2 次 `CostBlockedError`；`BLOCKED`；全列 digest 不变；FAILED 审计含 `cost_governance_blocked` | **PASS** | `test_std11_cost_limit_blocks_run`；`test_std11_blocked_run_writes_failed_audit_and_preserves_digest` |
| **12** | `memory_audit_logs` 的 `P1:JMR_*` 增量符合预期；`detail_json` 含 task_id/run_id/`principal_id="svc:jmr"`/trigger；`object_ref` 与 proposal_id 一致；DENIED 行存在 | **PASS** | `test_std12_audit_actions_and_extra_fields_are_complete`；`test_std12_denied_audit_row_exists_for_credential_content` |
| **13** | 全量 `≥456 passed / 0 failed / 0 skipped / EXIT=0`；门禁 27/27 + 40/40；27/40 常量不变；JMR 不 skip/xfail | **PASS** | 本次独立复跑 **1023/1023/0/0，EXIT=0**；`filters=none`；`conftest.py:80,116` 未变；JMR skip/xfail 0 命中 |
| **14** | 基线在 `install_p1_schema` 后取；`schema_migrations` 仍 `[1..6]`；`MIGRATIONS` 长度不变；四入口仍 `MigrationBlocked`；无 DROP / 无生产库连接 | **PASS** | `test_std14_run_does_not_change_sqlite_master_or_migrations`；`test_std14_four_migration_entry_points_still_blocked`；实测 `MIGRATIONS len=6, [1..6]`；`app/jmr` 无 `sqlite3.connect` |

**最终行级统计：PASS 14 / CONDITIONAL 0 / FAIL 0 / BLOCKED 0 / NOT VERIFIED 0。**

### 11.4 标准 4：DENIED 审计行确实存在（重点）

最终工作区新增 `jme/tests/test_jmr_provenance_expiry.py::test_tampered_source_id_is_denied_with_audit_row`：

- 用 monkeypatch 让 `_detect` 返回一个包含 `NOT-IN-WINDOW` 的 `DuplicateCluster`；
- `_write` 的 `meta()` 调用 `validate_sources()`，对投影窗口外 id 抛 `JMRProvenanceError`；
- `emit` 捕获后写 `P1:JMR_REFLECTION:DENIED`，`failure_reason` 含 `provenance_invalid`；
- 测试断言 `created["MERGE"] == 0` 且 `memory_audit_logs` 中确有该 DENIED 行。

该用例在本次全量中 **PASS**。结合 `test_validate_sources_rejects_unknown_source_id` 对 `JMRProvenanceError` 的直接断言，以及 `test_std4_derived_metadata_sources_exist_in_memory_records` 的独立 SQL 反查，标准 4 的两半均有真实证据。**标准 4 最终判 PASS。**

### 11.5 标准 8：五表精确行数现已闭合（重点）

最终修复：

- `service.py` 成功分支中，仅当 `created_total > 0` 才写 `P1:JMR_COST`；仅当 `created_total > 0 or skipped == 0` 才写 run-level `P1:JMR_REFLECTION:SUCCEEDED`。因此“纯幂等 resume”（`created_total == 0 and skipped > 0`）不会再追加 run-level 审计；
- `test_jmr_security.py::test_std8_resume_true_upsert_skips_and_counts_skipped` 已新增：
  ```python
  five_before = _five_counts(manager)
  ...
  assert _five_counts(manager) == five_before
  ```
- final3 JUnit 中该用例 **PASS**。

本次独立临时库探针（隔离库，非生产库；不使用生产库）结果：

```text
run1 SUCCEEDED; run2 (resume=True) SUCCEEDED; skipped_idempotent = 2
before/after:
  memory_merges       1 -> 1
  memory_corrections  0 -> 0
  memory_summaries    1 -> 1
  memory_audit_logs   4 -> 4
  p1_task_events      3 -> 3
五表精确相等: True
```

因此：

- **业务幂等成立**：派生行不重复，proposal 审计不重复，重复 upsert 真实产生 `skipped_idempotent=2`；
- **原文标准 8 的五表精确行数判据成立**：纯幂等 resume 不再追加 run-level 审计，`memory_audit_logs` 和 `p1_task_events` 前后均不变；
- 该用例的精确断言已真实可证伪，未降低强度。

**标准 8 最终判 PASS。** 修复前探针结果已作废，不再作为最终结论。

### 11.6 标准 9：重复 pause noop 已闭环（重点）

- `test_std9_pause_then_resume_succeeds`：暂停时派生行精确为 0；恢复后精确 1 merge / 3 corrections / 1 summary；第二次 resume `skipped_idempotent>0` 且行数不变。**PASS**。
- `test_jmr_api.py::test_run_pause_cancel_cycle`：创建并 start 任务 → pause（PAUSED）→ **再次 pause（`noop=True`）** → resume（RUNNING）→ cancel（CANCELLED）。该用例覆盖了此前缺失的“重复 pause noop”。**PASS**。
- `test_std9_cancel_is_terminal_and_writes_no_new_rows`：cancel 后无新增派生行，重复 cancel `noop=True`。**PASS**。

**标准 9 最终判 PASS。**

### 11.7 标准 13：全量门禁真实达标

- 本次独立复跑：**1023 collected / 1023 passed / 0 failed / 0 skipped / 0 errors / EXIT=0**；
- `[P0-03A GATE] collected=27/27 critical=19/19 remediation=40/40 filters=none`；
- 插件：`collected=1023 executed=1023 passed=1023 failed=0 skipped=0`；
- `conftest.py:80` 的 27、`:116` 的 40 未变；
- JMR 用例 408 个全部通过，无 skip/xfail。

**标准 13 最终判 PASS。**

### 11.8 JMR-02～JMR-07 新增能力复核（不只看测试名）

| 任务 | 状态 | 真实运行证据 | 缺口 / 条件 |
|---|---|---|---|
| **JMR-02** HTTP + Container | **PASS** | `main.py:109-120` 注册 `/api/v1/jmr` 且挂 token 依赖；`container.py:140-178` 懒加载 query/service/bridge；`test_jmr_api.py` 7 用例覆盖 token、无 P1 schema 409、真实 run/proposals/conflicts/status；10 条端点均有路由 | 无新增表/迁移；`p1_tasks` 未安装时明确 409 |
| **JMR-03** 审核桥接 | **PASS（治理路径已接通）** | `bridge.py:93-110` 新增 `_governed_call()`；治理激活时经 `governance.integration.authorized_operation` 使用服务端 principal（`svc:jme-governed-write`）+ 一次性 grant 调用 LifecycleService；`test_jmr_review_bridge.py::test_governed_summary_approve_through_bridge_succeeds` 在 final3 JUnit **PASS**，断言治理激活下 approve 返回 200 且 `memory_records` +1；源重读 / 哈希比对 / TTL / 非 PENDING / `JMR_REVIEW` 审计 / 通用 lifecycle 防绕过均已有测试 | **历史任务书口径冲突仍需负责人裁定**：历史 JMR-03 写“memory_records 零变化 / 不调用 review_summary…”，当前设计是由审核请求触发 `_governed_call` → LifecycleService 的受治理写入。运行路径已接通，但文档口径未同步；actor 仍是客户端 claim（词法拒绝明显非人类，`NOT_VERIFIED`），共享 Token / 无真实人员身份属既有风险 |
| **JMR-04** 追溯 / TTL / 代数 / 并发 | **PASS** | `test_jmr_provenance_expiry.py` 10 用例：12 键齐备、`expires_at`、`generation` 1→2、stale watermark 拒绝、TTL VOID、同 task 并发拒绝；`test_tampered_source_id...` 端到端 DENIED | 源记忆 DELETED/MERGED 的 **run-time** 扫描未单独测试；审核期由 bridge `source_missing/source_changed` 兜底。无新表/列 |
| **JMR-05** 调度 | **CONDITIONAL** | `scheduler.py` 纯策略 + `service.py`：阶段超时 `JMRStageTimeoutError`、breaker 持久化 `jmr.breaker`、失败 retry 计数 / `retry_eligible`、`plan_batches`；`test_jmr_provenance_expiry.py` 的超时/熔断用例真实通过 | 仅**批量规划**，未持久化 `batch_id`、无调度优先级、无定时/条件触发、无 `main.py` lifespan 接入；`reset_breaker` 仅 service 方法，无 HTTP 端点；AP-02 未批准部分按默认关闭（这部分可接受，但“完整调度接入”仍是条件） |
| **JMR-06** 成本 | **CONDITIONAL** | `_cost()` 真实调用 `CostGovernor.enforce/record`，日/月预算 `evaluate_budget` 与 `p1.cost.daily/monthly.*`；`max_single_call_cny` 已由 `evaluate_anomaly` 在 `service.py:353-369` 使用；`_audit_cost()` 写 `P1:JMR_COST` 逐 run 审计；`test_daily_budget_blocks_before_any_derived_write` 通过；`test_jmr_cost_policy.py` 112 纯策略用例 | 仍无 `P1:JMR_MODEL_DOWNGRADE` / 实际模型降级链（当前 `degradation` 只是建议字符串）；默认预算仍 0（AP-08 未批准，属默认保守）；月度维度以纯策略测试为主，服务层专项较少 |
| **JMR-07** 安全隐私 | **CONDITIONAL** | `service.py:618-642` 在写入前调用 `sensitive.evaluate` / `combine`；`test_pii_is_held_and_credential_is_denied` 验证 PII HOLD + DENIED 审计；`sensitive.py` 68 用例覆盖凭证/PII/注入/脱敏；`sensitivity` 写入被允许的提案 | SENSITIVE 建议被 HOLD / 不落行，因此没有“SENSITIVE 行 + requires_dual_authorization + 审核拒绝”的完整闭环；U-02 双授权未接通（用户已列为既有风险）；无 HTTP 审核双重授权测试 |

> **能力结论**：JMR-02 / JMR-03 / JMR-04 的真实运行链路成立（JMR-03 治理激活路径已接通，历史任务书口径冲突单列待负责人裁定）；JMR-05 / 06 / 07 是“核心已接入 + 仍有明确条件”，不能仅凭测试名写成完整 PASS。

### 11.9 通用 lifecycle 防绕过与审核桥接审计（重点）

**已加的保护**：

- `jme/app/api/routes/lifecycle.py:72-75` 新增 `_guard_jmr_row()`，调用 `JMRReviewBridge.assert_not_jmr()`；
- 已接入：summary review（`:190`）、correction resolve（`:258`）、correction reject（`:276`）、merge confirm（`merge_id` 存在时，`:310-311`）、merge reject（`:328`）；
- `test_jmr_review_bridge.py::test_generic_summary_review_is_refused_for_jmr_row` 与 `::test_generic_merge_confirm_is_refused_for_jmr_row` 均断言 409 `jmr_review_required`，且 JMR 行保持 PENDING。

**仍存在的边界**：

1. `confirm_merge` 的 `merge_id` 是可选参数（`lifecycle.py:295`）。不传 `merge_id` 时不会触发 JMR guard；调用方仍可用 JMR 提案里的 `source_memory_ids` 走通用 merge，创建一条独立产品。它不会把 JMR 行改为 APPROVED，但**绕过了 JMR 审核期的来源二次校验**。这是通用 merge 的既有能力，不是新的远程未授权写，但应作为 JMR-03 的残余边界记录。
2. `require_human_actor()` 只做“明显非人类标签”的词法拒绝（`core/lifecycle_policy.py:96-107`），不认证真实人员；客户端可提交 `actor="user"`。审计如实写 `client_actor_claim`、`authentication_level=API_TOKEN_SHARED`、`authorization_verification_result=NOT_VERIFIED`，没有伪造已验证身份。该限制符合用户列出的既有风险，但不能表述为“已强制真实人类”。
3. **治理激活路径已接通**：`bridge.py:93-110` 的 `_governed_call()` 在治理激活时调用 `governance.integration.authorized_operation`（服务端 principal `svc:jme-governed-write` + 一次性 grant，见 `governance/integration.py:49,56-74,96-125`），再调用 LifecycleService。final3 的 `test_governed_summary_approve_through_bridge_succeeds` **PASS**：治理激活下 approve 返回 **200**，`memory_records` **+1**；不是 JMR 自行批准，而是显式 review 请求触发的受治理写入。**历史 JMR-03 任务书“memory_records 零变化 / 不调用 review_summary…”的口径冲突仍需负责人书面裁定**，本报告不自行把它当作已批准。

### 11.10 静态边界、迁移与 A 类问题

**静态核对（最终工作区）**：

```powershell
cd D:\JarvisAI\jme
Select-String -Path app\jmr\*.py -Pattern 'sqlite3|INSERT INTO memory_records|UPDATE memory_records|DELETE FROM memory_records|memory_candidates'
.\.venv\Scripts\python.exe -c "from app.database.migrations import MIGRATIONS; print(len(MIGRATIONS), [m.version for m in MIGRATIONS])"
```

结果：

- `app/jmr` 无 `sqlite3`、无直接 `memory_records` / `memory_candidates` 写语句；仅文档字符串与 lineage 字面量；
- `MIGRATIONS` = **6**，版本 **`[1..6]`**；无新表 / 新列 / 新迁移；
- 标准 14 的四入口 `MigrationBlocked` 与 `sqlite_master` 不变测试通过；
- 但 `bridge.py` **间接**调用 LifecycleService 的 `review_summary` / `confirm_merge` / `resolve_correction` 等，见 §11.8；这是历史 JMR-03 口径冲突，不是 `app/jmr` 直接写权威表。

**A 类问题**：

- **未发现新的、可利用的 P0**（无未认证远程写、无 SQL 注入、无越权直接写 `memory_records`；治理激活态 review 现已经 `authorized_operation` 成功写入，不再是 403 失败路径）。
- **需负责人裁定的口径问题（非 A 类 P0）**：
  1. JMR-03 的**历史任务书**写“memory_records 零变化 / 不调用 review_summary…”，当前设计是显式 review 请求 → `_governed_call` → LifecycleService 的受治理写入；final3 已证明治理激活下 200 + `memory_records` +1。该历史口径必须由负责人书面确认或修订，不能由 Agent 自行改写。
  2. 通用 `confirm_merge` 不传 `merge_id` 的残余边界（见 §11.9 第 1 条）仍是既有能力，不构成本次新 P0。
- 已知风险继续保持：共享 API Token、密钥泄露风险、无真实人员身份、进程内隔离不足、审计非密码学不可伪造、PII 双授权未接通。

### 11.11 最终总体建议

**十四条原始标准：14 PASS / 0 CONDITIONAL / 0 FAIL / 0 BLOCKED / 0 NOT VERIFIED。**

**总体建议：建议提交项目负责人裁定为通过（JMR-01 十四条已全部满足）；本独立验收 Agent 不自行宣布 JMR-01 PASS。**

仍须在负责人裁定中同时记录以下非 14 条矩阵事项：

1. **JMR-03 历史口径冲突**：历史任务书写“memory_records 零变化 / 不调用 review_summary…”，当前设计是显式 review 请求 → `_governed_call`（服务端 principal + 一次性 grant）→ LifecycleService 的受治理写入；final3 已证明治理激活下 200 且 `memory_records` +1。该冲突必须由负责人书面确认/修订，不能由 Agent 改写历史文档。
2. **JMR-03 既有风险**：客户端 `actor` 仍只是 claim（词法拒绝明显非人类，审计 `NOT_VERIFIED`）；共享 API Token / 无真实人员身份按既有风险保留。
3. **JMR-05 / 06 / 07 条件**：`batch_id`/优先级/触发、`P1:JMR_MODEL_DOWNGRADE`/实际降级链、SENSITIVE 双授权闭环仍按 §11.8 的 CONDITIONAL 清单保留。
4. **既有风险**：共享 Token、密钥泄露风险、进程内隔离不足、审计非密码学不可伪造、PII 双授权未接通，按原风险登记保留，不得弱化。

**最终裁定权归项目负责人（及 ChatGPT 审查）。本独立验收 Agent 不自行宣布 JMR-01 / JMR-08 PASS，也不把本报告当作生产授权。**

### 11.12 本次文件变更与只读声明

- 本次仅更新本报告；
- 按任务指定命令生成 `_jmr01_review_final3.xml`（JUnit 证据，已归档为 `deliverables/evidence/jmr-finish-01/jmr01-review-final3.xml`；非业务代码 / 配置 / 数据库）；
- 未修改任何业务代码、测试、配置、数据库结构或迁移；
- 工作区中 `jme/**` 的未提交改动来自主 Agent 的开发，不是本次复核 Agent 所为；
- 未执行 Git 写操作。

---

*报告结束。最终裁定权归项目负责人；本报告不构成 PASS 结论、阶段验收或生产授权。*

