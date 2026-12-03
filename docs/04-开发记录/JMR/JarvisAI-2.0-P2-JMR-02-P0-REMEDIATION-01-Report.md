# JarvisAI 2.0 · JMR-02 P0 REMEDIATION-01 报告（F-1 Provenance 稳定性修复）

- 执行模型：HY4
- 授权级别：负责人最高开发授权（受任务书 §四 限制约束）
- 结论状态：**F-1 代码修复已完成并通过隔离测试；P0 是否关闭需独立审查确认（本 Agent 不自行宣布关闭）**

---

## 1. 执行模型

HY4（本报告由执行 Agent 形成）。

## 2. 缺陷根因（F-1）

- 位置：`jme/app/jmr/provenance.py` 原 `rule_of()`（修复前第 101–109 行）。
- 机制：`metadata_json` 只要是**合法 JSON**，即使不是对象（数组、字符串、数字、布尔、null），`json.loads` 也不抛异常。原代码直接执行 `payload.get("rule")`，对非 dict 抛 `AttributeError`。
- 调用链：`rule_of` 被以下路径直接调用，全部随之崩溃：
  - `store.py:222` `list_derived`（查询、分桶）
  - `store.py:248` `void_derived`（撤销）
  - `service.py:657` `read_derived`（规则读取）
  - `service.py:670` `void_and_rebuild`（失败重建第一步，调用 `void_derived`）
- 影响：单条非对象 JSON 行使整个 JMR 查询与恢复路径不可用，违背"损坏行保持可见"的修复口径（对应 `CORE-REVIEW-02` F-1 / F-5）。
- 修复前复现：`jme/tests/test_jmr_provenance_f1.py` 中 37 个 F-1 用例全部以 `AttributeError: '<type>' object has no attribute 'get'` 失败（见 §6.1）。

## 3. 修复方案

### 3.1 生产代码（`provenance.py`）

`rule_of` 修复为：

1. 解析失败（`ValueError` / `TypeError`）→ `""`（不变）。
2. 解析结果**不是 `dict`** → `""`，与非法 JSON 同等处理，行进入 `corrupt` 分区（`_corruption_reason` 归类为 `metadata_not_object`，该分支此前不可达，现已可达）。
3. `rule` 字段**不是字符串** → `""`。原实现 `str(payload.get("rule") or "")` 会把 `["MERGE"]`、`5` 等字符串化为非空值，该值不在 `RULES` 中，导致 `list_derived` 在无过滤时**静默丢弃**该行（既非有效规则也非 corrupt）。改为 `""` 后该行保留在 `corrupt` 中可见。
4. 合法对象且 `rule` 为字符串 → 返回原值，**语义不变**（正常对象行为一致性）。

### 3.2 测试代码（`tests/test_jmr_provenance_f1.py`）

- **测试辅助函数缺陷（独立于生产代码）**：`_insert_derived_raw` 对所有派生表都写入 `updated_at`，但 `memory_corrections` 表没有该列（`migrations.py:244-261`）。这导致 `memory_corrections` 相关用例在数据库层报 `no column named updated_at`，与 F-1 无关却掩盖了验证结果。修复：只写入目标表实际存在的时间戳列（通过已有的 `_derived_columns` 探测）。
- 新增参数化用例 `test_non_string_rule_is_unknown_and_kept_corrupt`，覆盖 `rule` 为 list / int / bool / dict 的情形，断言 `rule_of` 返回 `""` 且行进入 corrupt。

## 4. 修改文件清单

| 文件 | 变更性质 | 原因 | 影响 |
|---|---|---|---|
| `jme/app/jmr/provenance.py` | 修复 `rule_of`（+12/−2 行） | F-1 根因 | 仅 `rule_of` 行为变化；仅影响原本会崩溃或静默丢弃的非正常行 |
| `jme/tests/test_jmr_provenance_f1.py` | 修复测试辅助函数 + 新增 1 组参数化用例 | 测试自身缺陷 + 补 `rule` 类型边界 | 仅测试 |

未修改其他文件。未修改数据库 Schema、门禁、权威规格、历史报告、HTTP / Container 路径。

## 5. 修改前后 SHA256

| 文件 | 修改前 | 修改后 |
|---|---|---|
| `jme/app/jmr/provenance.py` | `5597aa18c6c918841ccd98ffb1abfdbecb50023ca93a4db49261edd4bbbf3e12` | `01c620f0680ea57aabe5046fc41e4efa115a179ace765f0e7c71bcc755d74acf` |
| `jme/tests/test_jmr_provenance_f1.py` | **未记录**（编辑前未做快照，且该文件为未跟踪文件，git 无法提供基线） | 见下方工作区检查 |

修改前 `provenance.py` 的副本保存于 `/tmp/provenance.before.py`（修改前 SHA256 已与上表核对一致）。测试文件的修改前版本无法精确还原，本报告如实记录此缺口；其变更范围已在 §3.2 完整描述。

## 6. 测试命令及结果

### 6.1 修复前基线（全量，未修改代码）

```
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -m pytest -p no:cacheprovider --tb=short -rf
→ RESULT collected=566 executed=566 passed=526 failed=40
```

40 个失败构成：

- 37 个 F-1 用例（`test_jmr_provenance_f1.py`）：`AttributeError`（F-1 原始缺陷复现）及 `memory_corrections` 的 `updated_at` 测试缺陷。
- 3 个非 F-1 既有失败（§7 列出，本次未处理）。

单独运行 `tests/test_jmr_provenance_f1.py` 会被 P0 门禁插件拒绝（"安全专项用例不足：收集 0，下限 27"），这是门禁的正确行为，未绕过；因此统一以全量套件执行。

### 6.2 修复后（全量）

```
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -m pytest -p no:cacheprovider --tb=short -rf
→ RESULT collected=570 executed=570 passed=567 failed=3
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=570 ok=True
```

失败项仅剩 3 个，与基线中的非 F-1 失败完全一致：

- `tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra`
- `tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied`
- `tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds`

用例数由 566 增至 570，增量为新增的 4 个参数化 `rule` 类型用例。

### 6.3 测试隔离

`tests/conftest.py` 的 `manager` / `settings` fixture 全部基于 `tmp_path` 构建数据库，不访问真实生产库。本次未访问 `data/` 下任何数据库文件。

## 7. 回归结果

- **F-1 全部 37 个用例**：修复后全部通过（非对象 8 形态 × 4 操作 + 非法 JSON + 批量混合 + 单条损坏不影响有效行 + 正常对象一致性 + 损坏行不删除）。
- **正常对象行为一致性**：`test_normal_object_rows_keep_rule_bucketing`、`test_normal_object_row_is_voided_by_rule_filter` 通过。
- **直接调用链**：`list_derived` / `read_derived` / `void_derived` / `void_and_rebuild` 均有回归用例覆盖并通过。
- **非 F-1 既有失败（未修改，原样保留）**：
  1. `test_build_metadata_fixed_keys_and_extra`：`build_metadata` 把 `extra` 展开为顶层键，而测试期望嵌套在 `extra` 下。这是写入格式语义问题，改动会改变 JMR 权威数据格式，**不在本任务授权内**（对应 JMR-04 U-7 / D-07）。
  2. `test_std1_duplicate_threshold_is_effectively_applied`：检测器阈值逻辑，与 `provenance.py` 无关。
  3. `test_std9_pause_then_resume_succeeds`：断点续跑派生计数不一致（`memory_merges` 1 vs 0），属任务调度/恢复语义，与 F-1 无直接关系。

## 8. 未解决问题

1. **未登记的相邻缺陷（本次未修）**：`store.py:list_derived` 在无 `rule` 过滤时，若行的 `rule` 为字符串但不在 `RULES` 中（如 `"BOGUS"`），该行既不进入任何规则桶也不进入 `corrupt`，被**静默丢弃**，与其 docstring "NEVER dropped" 的承诺不符。这不是 F-1（F-1 是崩溃），且 `store.py` 不在授权文件范围内，故未改动。建议独立登记并由负责人决定是否纳入。
2. 3 个非 F-1 既有失败（§7），需独立授权处理。
3. 测试文件修改前的 SHA256 未留存（见 §5）。
4. 单文件运行 F-1 测试会被 P0 门禁拒绝，F-1 用例只能在全量套件中执行，这是门禁的既定设计。

## 9. 风险和安全边界

- 修复仅把"非对象 JSON"收敛到既有的 corrupt 分区，未新增任何分类、规则或状态；未扩大有效规则集合。
- 对 `rule` 非字符串的处理会使原本被静默丢弃的行改为可见（进入 corrupt）。这是更保守的方向，但仍会改变这类行在查询结果中的出现位置，需审查确认。
- 损坏行仍由 `void_derived` 跳过，不被删除或作废（`test_corrupt_rows_are_never_deleted` 覆盖）。
- 未触碰 JME 原始记忆（`memory_records`）、数据库 Schema、P0 门禁、`p1_tasks`、JMR 生产接入。

## 10. 是否影响现有生产运行路径

**不影响。** JMR 模块（`jme/app/jmr/`）目前仍为未接入生产主程序的状态（`git status` 显示该目录整体未跟踪）。本次未修改 HTTP 路由、`container.py`、`main.py` 或任何生产启动路径。

## 11. 工作区变更检查

- 本次执行中 Agent 直接修改的文件仅两个：`jme/app/jmr/provenance.py`、`jme/tests/test_jmr_provenance_f1.py`。
- 未执行 `git reset`、`git clean`、`git checkout`、`git commit`，未做全量暂存。
- 工作区中的其他既有变更（`git status` 中大量 `M` / `??` 条目）均为本次任务开始前已存在，本次未触碰。
- 未安装或启用 `p1_tasks`。

## 12. 独立审查建议

请独立审查人员重点核对：

1. `rule_of` 修复后，`list_derived` 对 `rule` 非字符串行的 corrupt 归类是否符合负责人预期（§3.1 第 3 条）。
2. §8 第 1 条相邻缺陷是否需要登记为新的 F-编号。
3. 在全量套件（非单文件）下复跑 §6.2，确认 `failed=3` 且仅为 §7 所列既有失败。
4. 核对 §5 中测试文件 SHA256 缺口的影响是否可接受。

**P0 关闭需独立审查确认，本 Agent 不自行关闭 F-1。**

---

## 13. JMR-04 剩余阻断项整理（任务书 §八）

依据 `deliverables/reports/JarvisAI-2.0-P2-JMR-04-DEV-01-Report.md` §5.5 与 §D 的既有登记，JMR-04 当前状态为 `BLOCKED`。阻断项按"已明确规格可直接开发"与"需负责人裁定"分类：

| 编号 | 阻断项 | 类别 | 处理建议 |
|---|---|---|---|
| F-1 | `provenance.py` 非对象 JSON 崩溃 | 已修复（待独立审查） | 本报告 §2–§6 |
| U-1 / D-01 | AP-17 正式裁定（字段清单、类型、默认值、是否破坏 §5 冻结契约） | 需负责人裁定 | 不得自行定义 |
| U-2 / D-02 | TTL 载体（`JME_JMR_RESULT_TTL_DAYS` 外置或写死）及默认开关 | 需负责人裁定（依赖 U-1） | 不得写死默认值 |
| U-3 / D-03 | `generation` 完整语义（初始值、递增、比较、并发、阈值） | 需负责人裁定 | 规格仅一句，不得发明规则 |
| U-4 / D-04 | 并发控制策略（在禁止启用 `p1_tasks` 前提下） | 需负责人裁定 | 当前仅保留 `TaskRegistry` 进程内保护 |
| U-5 / D-05 | 是否修改 `detectors.py`；`claim_type` 【待确认】是否批准 | 需负责人裁定 | 不修改，保持 WORDING_DIFF 链 |
| U-6 / D-06 | Provenance 12 个新键的最终保留清单（`review` / `evidence` 伪权威与泄露风险） | 需负责人裁定 | 不追加任何键 |
| U-7 / D-07 | `test_build_metadata_fixed_keys_and_extra` 断言更新授权 | 需负责人 + T 所有者授权 | 本报告 §7 已登记 |
| U-9 / D-09 | JMR-01 `SKIPPED / NOT VERIFIED` 与 JMR-04 上游依赖的关系 | 需负责人裁定 | 保持现状 |
| U-10 / D-10 | 裁定后是否以新编号重启 JMR-04 | 需负责人裁定 | 不自动重启 |
| 新增 | `store.py` 无过滤时字符串未知规则静默丢弃（§8 第 1 条） | 待登记 | 需负责人决定是否纳入 |
| 新增 | 3 个非 F-1 既有失败（§7） | 待授权 | 需独立授权 |

**已明确规格可直接开发的部分：** 当前所有阻断项均涉及 AP-17 / 规格裁定或授权，**没有可在不做技术猜测的前提下直接实现的 JMR-04 子项**。按任务书 §八要求，未将技术猜测写入权威实现。

## 14. 结论与后续

- F-1 原始缺陷已复现、已修复，修复后原始缺陷不再复现，隔离全量测试中 F-1 相关用例全部通过，P0 门禁 `ok=True`。
- 开发 Agent **不宣布 P0 关闭**，等待独立审查。
- 本轮完成后停止，等待负责人安排下一阶段。
