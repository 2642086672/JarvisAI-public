# JMR-FINISH-00 · JMR 全量现状复核与完工任务拆解

> **任务编号**：JMR-FINISH-00  
> **任务性质**：只读审计、状态复核、后续任务拆解；**不实施代码修改**  
> **项目目录**：`D:\JarvisAI`  
> **审计日期**：2026-11-17  
> **Git 基线**：`main` @ `71311ede10b160865ffcd42d3e5117a524fde452`  
> **唯一交付物**：本文件  
> **本报告不构成任何开发、验收或生产授权。**

---

## 0. 结论摘要

### 0.1 一句话结论

**JMR 的核心 Python 库真实存在且多数单元测试通过，但 JMR 作为“可运行模块”尚未完工：没有 HTTP API、没有 Container 装配、没有审核桥接、没有 TTL/代数/并发完整实现、没有服务层接入调度/成本/隐私模块，且 3 个既有测试失败仍未解决；JMR-01 没有 PASS，JMR-08 不可能通过。**

### 0.2 必须立刻知道的三件事

1. **3 个失败不是“环境抖动”**：本次全量实跑同样失败；根因分别是“测试用错相似度指标”“测试期望 `extra` 嵌套而代码展开到顶层”“测试在写入前暂停却期望恢复后不新增派生行”。后两者很可能是测试契约问题，不能直接判定生产代码错误（详见 §5）。
2. **JMR-02 的 HTTP/Container 完全缺失**：`main.py`、`routes/__init__.py`、`container.py` 无任何 JMR 装配；`schemas/jmr.py` 自注 `not yet routed`。
3. **JMR-03/04/05/06/07 的“完成”都不是可运行完成**：JMR-03 无 `bridge.py`；JMR-04 在阶段 D–I 停止；JMR-05/06/07 是离线纯模块，未被 `service.py` 导入。

### 0.3 当前测试基线（本次实跑）

```text
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=998 filters=none ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0
[P0-03A GATE(plugin)] RESULT collected=998 executed=998 passed=995 failed=3 skipped=0
```

| 指标 | 值 |
|---|---:|
| 收集 | 998 |
| 通过 | 995 |
| 失败 | 3 |
| 跳过 | 0 |
| 门禁 | 27/27 + 40/40，filters=none |

**3 个失败**：

- `tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied`
- `tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra`
- `tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds`

---

## 1. 审计环境与 Git 基线

### 1.1 环境

| 项 | 值 |
|---|---|
| 操作系统 | Windows（本机） |
| 项目根目录 | `D:\JarvisAI` |
| Python | `jme/.venv/Scripts/python.exe`，CPython 3.13.14 |
| pytest | 9.x；`jme-p0-gate` pytest11 分发包已安装 |
| Git | 2.55.0.windows.5 |
| 数据库 | 本次仅只读检查；未执行迁移、未启用治理、未启动服务 |

### 1.2 Git

```text
分支: main
HEAD: 71311ede10b160865ffcd42d3e5117a524fde452
提交: feat(JW-03-R1): protect approved memories and drop the PATCH bridge
```

审计开始时工作区已有前一次文档任务的未提交内容（根 `DEVELOPMENT-HANDOFF.md` 修改、`README.md` / `docs/CHANGELOG.md` 修改、`docs/` 新文档、汇总报告与测试证据）。**本次未清理、未重置、未覆盖任何既有未提交内容。**

### 1.3 只读声明

本次：

- 未修改业务代码；
- 未修改测试；
- 未修改数据库；
- 未执行迁移 / schema 安装；
- 未修改配置；
- 未删除文件；
- 未执行 `git reset` / `clean` / `checkout` / `stash`；
- 未 commit / push / deploy；
- 未启动 JKG / JPA / 语音 / 工具或其他新模块；
- 未通过删除、跳过、弱化测试制造绿色结果。

---

## 2. 资料读取与证据口径

### 2.1 已读取的必读资料

| 资料 | 用途 |
|---|---|
| `DEVELOPMENT-HANDOFF.md`（根，历史版） | 旧交接、JW-03 基线、禁止事项 |
| `docs/DEVELOPMENT-HANDOFF.md`（当前审计版） | 当前交接、A-01~A-06、JMR 状态 |
| `docs/DEVELOPMENT-ROADMAP.md` | JMR-00~08 历史状态与批准边界 |
| `docs/JMR.md` | JMR 当前事实与 3 个失败摘要 |
| `docs/DEVELOPMENT-STANDARDS.md` | 正式决策、测试/Git/授权规范 |
| `docs/KNOWN-ISSUES.md` | A/B 问题与风险 |
| `SMALL-ISSUES-BACKLOG.md` | B 类历史台账（18 项） |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-00/01/02/04/05/06/07-*.md` | 历史结论与缺口 |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-02-CORE-*.md` | Query/Schema/HTTP 缺口与审查 |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-02-CONFLICT-WRITE-*.md` | WORDING_DIFF 分类写入 |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-02-P0-REMEDIATION-01-Report.md` | F-1 修复与 3 个失败根因记录 |
| `docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md` | AP-01~AP-17、JMR 设计契约 |
| `docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md` | JMR-00~08 的 15 字段任务定义与验收标准 |
| `jme/app/jmr/*`、`jme/tests/test_jmr_*.py`、`jme/app/main.py`、`container.py`、`api/routes/`、`config.py`、`database/migrations.py` | 当前源码事实 |

### 2.2 证据标签

| 标签 | 含义 |
|---|---|
| `[历史]` | 历史报告结论，可能对应旧 HEAD |
| `[代码]` | 本次直接读取当前源码/配置 |
| `[实测]` | 本次可复现命令输出 |
| `[推断]` | 从代码结构推导，未做动态验证 |
| `[待裁定]` | 需要负责人明确决定 |

---

## 3. JMR-00～JMR-08 完整状态矩阵

> “当前测试”指本次全量 998 用例中的结果；JMR 专项文件没有单独绕过门禁运行。

| 任务 | 历史报告结论 `[历史]` | 当前源码实际状态 `[代码]` | 当前测试实际状态 `[实测]` | 是否接入运行链路 | 未完成依赖 | 需负责人决策 | 能否直接进入下一步 |
|---|---|---|---|---|---|---|---|
| **JMR-00** 基线固化 | 完成；记录 8 个核心文件 / 3 个测试；AP-01~17 全部待批准 | 当前 `jme/app/jmr/` 为 **12 个 `.py`**；测试为 **7 个 `test_jmr_*.py`**；基线数字已过时 | 未运行测试（历史任务本身未跑） | 否（只读文档任务） | 需要刷新基线数字；不影响代码 | 否（除非要求重做基线） | **不能直接作为当前基线**；需刷新后才能用于 JMR-01 |
| **JMR-01** 独立验收 | **BLOCKED**：阶段 A `CONDITIONAL`；阶段 B 未启动。后续 JMR-01-UNBLOCK-01 记录负责人确认历史 v1.2 §12 为十四条标准来源，并把原文收录到整合报告 §0.5a，但**没有产生新的阶段 B 验收或 PASS** | 无后续独立验收报告；JMR-02 报告记录负责人决定“跳过 JMR-01 阶段 A/B”，JMR-01 状态记为 **`SKIPPED / NOT VERIFIED`**，不是 PASS | 未执行 JMR-01 阶段 B；全量仍有 3 个 JMR 失败 | 否 | 需要处理 3 个失败；需要明确是否重新执行阶段 B；不得把 SKIPPED/UNBLOCK 说明改成 PASS | **是**：是否重启 JMR-01、是否接受 SKIPPED 作为历史状态 | **否** |
| **JMR-02** HTTP API + Container | 只完成 core query/schemas；明确不包含 HTTP/Container；AP-01 未批 | `query.py` / `schemas/jmr.py` 存在；`main.py`、`routes/__init__.py`、`container.py` **无 JMR**；`schemas/jmr.py` 自注 `not yet routed, AP-01` | 无 `test_jmr_api.py`；`test_jmr_service.py` 通过；全量 3 个失败不在 API 层 | 否 | AP-01；`p1_tasks` 安装策略（AP-14）；10 条端点；JMR-03 依赖 | **是**：AP-01、AP-14 | **否** |
| **JMR-02 CORE remediation / CONFLICT-WRITE** | review 信任、损坏 metadata、`rule_of` F-1 已修复；CONFLICT-WRITE-01 BLOCKED；CONFLICT-WRITE-02 仅批准 `WORDING_DIFF`，状态 CONDITIONAL | `query.py` 的 review 快照白名单、`normalise_corrupt`、`rule_of` 非对象处理均存在；`detectors.py` 的 `ConflictPair.conflict_class="WORDING_DIFF"`；`service.py` 严格校验后写 `metadata_json.conflict_class` | `test_jmr_provenance_f1.py` 通过；`test_jmr_service.py` 通过；3 个既有失败仍在 | 否（无 HTTP/服务装配） | 其余 3 个 conflict class 未批准；无 JMR-04 键；无独立复核收口 | **是**：是否接受仅 WORDING_DIFF；是否关闭 F-1 | **核心库可继续维护，但不能作为完整 JMR-02 进入 JMR-03** |
| **JMR-03** 审核桥接 | 未开始；任务拆解要求新增 `JMRReviewBridge`；AP-06 需批准 | **没有 `jme/app/jmr/bridge.py`**；没有 `test_jmr_review_bridge.py`；没有 `/proposals/{id}/review` 路由；JMR 只写 `PENDING` 派生行 | 无专项测试 | 否 | JMR-02 HTTP；JMR-04 `review`/`expires_at` 键；AP-06 | **是**：是否允许新增 bridge，是否允许修改既有 Lifecycle/Approval | **否** |
| **JMR-04** 追溯/过期/并发 | **BLOCKED**；B-1~B-8；阶段 D–I 未实施；AP-17 无批准 | `provenance.py` 只有 7 个固定键 + `extra` 顶层展开；无 `engine/rule_version/model_provider/model_version/prompt_version/claim_type/evidence/expires_at/generation/review/sensitivity` 写入；无 `list_expired`；无 generation；无显式并发控制；`config.py` 仍 10 字段 | 无 `test_jmr_provenance_expiry.py`；`test_jmr_provenance_f1.py` 只覆盖损坏 metadata，不覆盖 JMR-04 | 否 | AP-17、AP-05、AP-06、AP-07（如触碰）、JMR-02/03；3 个失败中的 `extra` 语义需先裁定 | **是**：D-01~D-10（见 §11） | **否** |
| **JMR-05** 调度补齐 | CONDITIONAL；离线 `scheduler.py` 已实现判断；定时/条件未批；未接服务 | `scheduler.py` 存在（纯函数）；`service.py` **未 import scheduler**；无阶段超时检查、无重试计数落库、无熔断持久化、无 `batch_id`、无优先级、无触发；`main.py` lifespan 无 JMR | `test_jmr_scheduler.py` 通过（本次无该文件失败） | 否 | AP-02、AP-17；服务层集成；失败码标准化 | **是**：AP-02/AP-17；超时/重试/熔断阈值与优先级定义 | **否** |
| **JMR-06** 成本治理 | CONDITIONAL；离线 `cost_policy.py` 112 用例；未接 service/CostGovernor/HTTP；AP-08 未批 | `cost_policy.py` 存在（纯计算）；`service.py` **未 import cost_policy**；服务层仍只用现有 `CostGovernor.enforce/record`，无日/月键、无降级执行、无逐次成本审计 | `test_jmr_cost_policy.py` 通过；本次无该文件失败 | 否 | AP-08、AP-17；服务层集成；预算周期/时区/降级链定义 | **是**：AP-08/G-01~G-08 | **否** |
| **JMR-07** 安全隐私 | 模块完成；68 用例；明确未接 service；PERSONAL 不发出 | `sensitive.py` 存在（纯模块）；`service.py` **未 import sensitive**；`service.py` 仍只用 `assert_writable`（凭证扫描），没有 PII 分级、没有 `metadata_json.sensitivity`、没有审核双重授权 | `test_jmr_privacy.py` 通过；本次无该文件失败 | 否 | service 集成；U-02 双授权；HOLD/DENY 提案策略；AP-07 如触碰 P1 | **是**：PII 提案进 PENDING 还是丢弃 | **否** |
| **JMR-08** 最终收口 | 未开始；无 Final Acceptance 报告 | 没有任何 JMR-08 报告或主台账新章节；当前全量未绿；JMR-02/03/04/05/06/07 未完成 | 全量 998/995/3；0 skipped；门禁 27/40 在位；前端 `tsc` 0，但同一 HEAD 的前次 Jest 实测有 2 个时序失败（与 JMR 无直接关系） | 否 | 全部上游任务 + AP 裁定 + 独立安全复核 | **是**：JMR-01 重启、AP 汇总、阶段验收 | **否** |

### 3.1 状态矩阵的直接结论

- **JMR-00 是历史完成，不是当前基线**：文件数/测试数已从 8+3 变为 12+7。
- **JMR-01 没有 PASS**：`BLOCKED` 后负责人选择跳过，记录为 `SKIPPED / NOT VERIFIED`；不得改写成验收通过。
- **JMR-02 只有 Query/Schema**：没有 HTTP/Container，不能供 iOS 调用。
- **JMR-04/05/06/07 是“离线模块 + 单元测试”**，不是“服务已接入”。
- **JMR-03/08 没有实现/收口**。

---

## 4. 历史报告与当前代码差异

| 主题 | 历史报告 | 当前代码事实 | 差异性质 |
|---|---|---|---|
| JMR 文件数 | JMR-00/JMR-01/JMR-02 报告记 8 个核心文件 + 3 个测试 | 当前 12 个 `.py` + 7 个测试文件 | 后续 JMR-02/05/06/07 追加；基线过期 |
| JMR-01 | BLOCKED；阶段 B 未启动；UNBLOCK-01 仅确认十四条来源，不是验收 | 无 PASS；JMR-02 记录 `SKIPPED / NOT VERIFIED` | 状态未改变；不得把来源确认或跳过当通过 |
| JMR-02 | core 报告明确不含 HTTP/Container；AP-01 未批 | 仍无 JMR 路由/Container；`schemas/jmr.py` 自注 not routed | 未完成；与历史一致 |
| CONFLICT `conflict_class` | JMR-02-CORE 报告 G-1：写入缺失；CONFLICT-WRITE-01 BLOCKED | `ConflictPair` 默认 `WORDING_DIFF`；`service.py` 严格写入；其余 3 类未生成 | **部分闭合**：只完成负责人批准的 `WORDING_DIFF` 单类 |
| `rule_of` F-1 | JMR-02-P0-REMEDIATION-01 修复非对象 JSON；未自行宣布 P0 关闭 | `provenance.py:101-119` 已对非 dict 返回 `""`；`test_jmr_provenance_f1.py` 通过 | 代码修复存在；独立关闭结论仍缺失 |
| JMR-04 | BLOCKED；阶段 D–I 未实施 | 无 12 个新键写入、无 TTL/generation/list_expired、无 JMR-04 测试 | 未完成；与历史一致 |
| JMR-05 | CONDITIONAL；纯调度判断 | `scheduler.py` 存在；`service.py` 未 import；无阈值配置/服务集成 | 离线模块完成，集成未做 |
| JMR-06 | CONDITIONAL；纯成本策略 | `cost_policy.py` 存在；`service.py` 未 import；无日/月键/降级执行 | 离线模块完成，集成未做 |
| JMR-07 | 模块完成；未接 service；PERSONAL 不发出 | `sensitive.py` 存在；`service.py` 未 import；仍用 `assert_writable` | 离线模块完成，集成未做 |
| JMR-08 | 未开始 | 无报告；全量 3 失败 | 未完成；与历史一致 |
| 3 个失败 | 从 JMR-02 起一直记为“既有失败” | 本次仍失败；根因见 §5 | 未修复；其中两项更像测试契约问题 |

---

## 5. 三个历史失败的根因分析

> 结论先说：**这 3 个失败都不应通过删除/放宽测试解决；但也不能不加分析地写成“生产代码缺陷”。** 本次逐项定位如下。

### 5.1 `test_std1_duplicate_threshold_is_effectively_applied`

**测试位置**：`jme/tests/test_jmr_detectors.py:129-148`

**测试意图**：用 `dedup.similarity(a,b)` 动态取“严格阈值”和“宽松阈值”，证明 `find_duplicate_clusters(threshold=...)` 真的会随阈值变化。

**实际根因**：**测试用的相似度指标与 detector 用的指标不同。**

- 测试第 18 行：`from app.core.dedup import similarity`。
- 测试第 138 行：`sim = similarity(a, b)` → 本次实测 **0.6**。
- 测试生成的阈值：strict = 0.7，loose = 0.5。
- `detectors._is_duplicate()` 第 208 行使用的是 `_subject_similarity()`（salient tokens，不含 CJK 单字），本次实测该对文本的 `subject_similarity` 为 **≈0.428571**。
- `find_duplicate_clusters` 确实把 `threshold` 传给 `_is_duplicate`；用 `subject_similarity` 取阈值时：
  - strict = 0.528571 → 不聚合；
  - loose = 0.328571 → 聚合成目标簇。
- 因此失败原因是：**loose=0.5 高于 detector 实际相似度 0.4286**，而不是 `threshold` 参数完全无效。

**定性**：**测试契约/指标不一致**。`detectors.py` 注释本身写明 `subject_similarity` 是“供验收测试选择阈值”的同一个指标；测试却用了 `dedup.similarity`。

**处置边界**：

- 不能删除该测试；
- 不能改断言让它恒真；
- 需要 T 所有者决定：把测试改用 `subject_similarity`，或由负责人裁定 detector 应改用 `dedup.similarity`；
- 若选后者，会影响中文短句的重复判定，必须补回归，不能只改一处。

### 5.2 `test_build_metadata_fixed_keys_and_extra`

**测试位置**：`jme/tests/test_jmr_detectors.py:349-374`

**历史记录**：`JMR-02-P0-REMEDIATION-01-Report.md:103` 已明确：“`build_metadata` 把 `extra` 展开为顶层键，而测试期望嵌套在 `extra` 下。这是写入格式语义问题，改动会改变 JMR 权威数据格式，不在本任务授权内。”

**当前代码**：`provenance.py:51-52`

```python
if extra:
    payload.update(dict(extra))
```

**测试期望**：`data["extra"] == {"note": "x"}`（第 374 行）。代码实际把 `note` 放到顶层，`data["extra"]` 不存在，故 `KeyError: 'extra'`。

**定性**：**写入格式语义不一致**：

- 若按测试改为嵌套 `extra`，则 `service.py` 当前写入的 `metadata_json.confidence`、`metadata_json.conflict_class`、`metadata_json.related_memory_ids` 等顶层键的消费方会受影响；
- 若保持代码，测试期望就是过时/错误；
- 两种都不是“可以顺手改”的变更，必须负责人 + T 所有者裁定。

**处置边界**：不能改代码让测试变绿而不评估数据格式；也不能改测试而不确认契约。JMR-04 的 B-7 已把此项列为阻断。

### 5.3 `test_std9_pause_then_resume_succeeds`

**测试位置**：`jme/tests/test_jmr_security.py:410-424`

**注入点**：`_inject_control`（`:205-226`）在 **第一次 `CostGovernor.record` 之后** pause。`service.run` 的第 1 阶段是 READ，`_cost()` 在读取/检测/写入之前执行，所以 pause 发生在：

```text
create → start → STAGE 1 READ：_cost()（record 后 pause）→ 读取 rows
→ STAGE 2 DETECT：_stage_open 检测到 PAUSED → 直接返回
```

因此暂停时**没有任何派生行写入**；本次失败输出右侧计数为：

```text
memory_merges: 0
memory_corrections: 0
memory_summaries: 0
```

恢复后 `resume=True` 从头执行，正常写入一次：

```text
memory_merges: 1
memory_corrections: 3
memory_summaries: 1
```

测试第 424 行却断言：

```python
assert _derived_counts(manager) == derived_paused
```

即“恢复后必须仍然为 0”。这在“暂停发生在写入前”的注入点下**逻辑上不可能成立**。

**定性**：**测试注入点与断言预期不匹配**，不是“断点续跑重复写”的证明。生产代码的暂停语义是“在阶段边界停止，未写就不写”；恢复后写入一次是预期行为。`test_std8_resume_true_upsert_skips_and_counts_skipped` 已覆盖“重复 resume 不重复写”。

**正确验收方式应由 T 所有者决定**：

- 与一次完整 run 的最终计数比较；或
- 断言 `resumed` 计数 ≥ `paused`，并在第二次 resume 后保持不变；或
- 把 pause 注入点改到 Stage 3 写入之后（需证明此时确实已写）。

**处置边界**：不能修改测试使其通过而不说明语义；不能为了迎合测试让服务在暂停时写半成品。

### 5.4 三个失败的共同结论

| 失败 | 直接根因 | 生产代码是否确定错误 | 是否需要 T 所有者/负责人 |
|---|---|---|---|
| `test_std1...` | 测试用 `dedup.similarity`，detector 用 `subject_similarity` | **不确定**；更像测试指标错误 | 是 |
| `test_build_metadata...` | 代码 `extra` 展开 vs 测试期望嵌套 | **不确定**；是数据格式契约选择 | 是 |
| `test_std9...` | pause 在写入前，测试却要求恢复后不新增 | **大概率测试断言错误** | 是 |

> 这并不意味着 JMR 可以验收：**测试失败仍是失败**，JMR-08 的“0 failed”仍未满足。只是不能把它们错误地写成三个生产安全漏洞。

---

## 6. JMR 运行链路缺口

### 6.1 JMR-02：HTTP / Container

**当前没有**：

- `jme/app/api/routes/jmr.py`
- `routes/__init__.py` 的 JMR 导出
- `main.py` 的 JMR `include_router`
- `container.py` 的 `jmr_service` 懒加载
- `POST /api/v1/jmr/runs` 等 10 条端点
- `jme/tests/test_jmr_api.py`

**已有**：

- `JMRService`（`build_jmr_service`）
- `JMRQueryService`
- 响应契约 `ProposalItem` / `ProposalDetail` / `ProposalPage` / `JMRStatusResponse`
- `schemas/jmr.py` 明确写 “not yet routed, AP-01”

**计划中的 10 条端点**（来自任务拆解）：

1. `POST /api/v1/jmr/runs`
2. `GET /api/v1/jmr/runs/{task_id}`
3. `POST /api/v1/jmr/runs/{id}/pause`
4. `POST /api/v1/jmr/runs/{id}/resume`
5. `POST /api/v1/jmr/runs/{id}/cancel`
6. `GET /api/v1/jmr/proposals`
7. `GET /api/v1/jmr/proposals/{id}`
8. `GET /api/v1/jmr/conflicts`
9. `POST /api/v1/jmr/proposals/{id}/review`
10. `GET /api/v1/jmr/status`

> 第 9 条属于 JMR-03；JMR-02 只应提供骨架并明确返回 `requires_governed_write` 等状态。

**运行前提**：`p1_tasks` / `p1_task_events` 必须已安装；JMR `build()` 明确不安装。未安装时端点应明确 409 `p1_schema_missing`，不得返回模拟数据。

**JMR-02 查询层残留问题**（来自 CORE-REVIEW-02，当前代码仍可见）：

- `DerivedStore.list_derived()` 每次 `SELECT *` 读取三张派生表全部行，再做内存分页；数据量大时性能线性下降。
- `query.py` 对 `review` 只返回 `stored_snapshot`，且 `authoritative=False`（这是有意的安全设计，不是缺陷）。
- `claim_type` / `sensitivity` / `expires_at` / `review` 等字段读取路径存在，但当前核心写入路径不产生这些键，响应中多为 `None`。
- 运行时 Pydantic 校验是真实的；损坏行走 `normalise_corrupt`，不伪造为有效 rule。

### 6.2 JMR-03：审核桥接

**当前没有**：

- `jme/app/jmr/bridge.py`
- `JMRReviewBridge`
- `POST /api/v1/jmr/proposals/{id}/review`
- `test_jmr_review_bridge.py`
- `metadata_json.review` 写入
- 审核期来源二次校验

**已有的可能路径（需重点裁定）**：

JMR 把建议写入**现有的** `memory_summaries` / `memory_corrections` / `memory_merges`，状态 `PENDING`。现有的 lifecycle 端点（`/summaries/{id}/review`、`/corrections/{id}/resolve`、`/merges/confirm`）理论上可以处理这些行，但它们：

- 不知道 `rule`；
- 不重算 JMR `lineage`；
- 不校验 `source_memory_ids` 是否仍在投影窗口；
- 不会写 `metadata_json.review`；
- 不会返回 `requires_governed_write`。

**风险**：如果 JMR-02 暴露 run 后，用户可以用通用 lifecycle 端点审核 JMR 建议，绕过 JMR-03 的来源二次校验。**当前 JMR 无 HTTP run 触发，因此不是现网可利用漏洞；但 JMR-02 上线前必须解决。** 这是 JMR-03/AP-06 的核心裁定点。  
> 本段是代码路径推断，**未做动态端到端验证**；JMR-03 实施前应先写一个隔离库反例，证明通用端点是否真的能处理 JMR 行。

### 6.3 JMR-04：追溯 / TTL / 代数 / 并发

当前 `provenance.py` 仅写：

```text
source_memory_ids
lineage
task_id
run_id
rule
algorithm_version
projection_digest
extra（顶层展开）
```

**没有** JMR-04 设计中的键：

```text
engine, rule_version, model_provider, model_version, prompt_version,
confidence, claim_type, evidence, expires_at, generation, review, sensitivity
```

**没有**：

- `list_expired`
- 过期扫描 / 条件 VOID
- `generation` 初始值/递增/比较
- 跨进程并发控制
- 源记忆 DELETED/MERGED 后的建议失效
- `test_jmr_provenance_expiry.py`

**阻断**：JMR-04 报告 B-1~B-8；AP-17 无批准；AP-05（加列/FK）未批；`review` 属于 JMR-03/AP-06；`claim_type` 仍标【新增·待确认】。

### 6.4 JMR-05：调度

`scheduler.py` 是纯函数模块，提供：

- 超时判断
- 重试分类/预算
- 熔断状态转换/准入
- 批量划分
- 确定性排序
- 触发条件判断（`AUTO_TRIGGER_APPROVED=False`，`execution_authorized=False`）

**当前未接入**：

- `service.py` 不 import scheduler；
- 无阶段边界超时；
- 无 `retry_count` 落库；
- 无 `p1.cost.breaker.jmr` 持久化；
- 无 `batch_id`；
- 无调度优先级；
- 无 `main.py` lifespan。

**阻断**：AP-02（定时/条件）、AP-17（阈值配置）；可重试失败清单、优先级等级未定义。

### 6.5 JMR-06：成本治理

`cost_policy.py` 是纯计算模块，提供：

- 单次/累计/重试成本
- 日/月/任务预算判断
- 异常/降级建议
- 结构化决策

**当前未接入**：

- `service.py` 不 import cost_policy；
- 无 `p1.cost.daily.*` / `monthly.*` 读写；
- 无 `P1:JMR_COST:*` 逐次审计；
- 无降级执行；
- 服务层仍只用 `CostGovernor.enforce/record` 的现有 30 天/任务/批次维度；
- 无 `JMRConfig` 新字段（AP-17）。

**阻断**：AP-08（日/月维度与非零上限）、AP-17；预算周期/时区/降级链/重试账本未定义。

### 6.6 JMR-07：安全隐私

`sensitive.py` 提供：

- PUBLIC / SENSITIVE / CREDENTIAL 分级（PERSONAL 不发出）
- 凭证 DENY、PII HOLD / 双授权
- 日志脱敏、异常脱敏
- 提示注入信号
- 不可信内容分段

**当前未接入**：

- `service.py` 不 import sensitive；
- JMR 写入前只调用 `assert_writable`（凭证扫描），不调用 `evaluate`；
- 不写 `metadata_json.sensitivity`；
- 无 PII 建议的审核拒绝路径；
- 无 `requires_dual_authorization` 输出；
- U-02 未接通，PII 仍 fail-closed。

**阻断**：service 集成策略；HOLD/DENY 提案是否进入 PENDING；AP-07 若需要改 P1 核心。

### 6.7 JMR-08：收口

**当前没有**：

- `JarvisAI-2.0-P2-JMR-Final-Acceptance-Package.md`
- 主台账新增章节
- 独立安全复核
- 全绿回归
- 全部 AP 裁定
- JMR-02/03/04/05/06/07 完整接入

**JMR-08 完整验收条件**（任务拆解 §JMR-08）：

1. JMR-02/03/04/05/06/07（以及已批准的 E 类）全部完成并有独立证据。
2. 全量回归满足 `passed ≥ 456`、`failed = 0`、`skipped = 0`、`EXIT = 0`；当前为 **998/995/3**，不满足。
3. conftest 门禁 `27/27 + 40/40`、插件门禁 `collected = executed`、`skipped = 0`、27/40 常量未变。
4. 前端 `npm run typecheck` 与 `npm test -- --runInBand` 结果如实记录；当前 `tsc` 0，Jest 有 2 个时序失败。
5. 静态检查：`jme/app/jmr/` 无 `memory_records` / `memory_candidates` 写语句、无 `sqlite3.connect`、无可疑 import；`MIGRATIONS` 长度不变、四入口仍 `MigrationBlocked`。
6. 治理激活/未激活两态下，`memory_records` 全列 digest、`content` 逐字、行数前后不变（独立连接）。
7. 独立安全复核 Agent 完成真实反例：未授权写、raw SQL、`__globals__` 逃逸、客户端伪造主体、提示词注入、审核重放双写、成本超支。
8. 风险登记既有条目一条未删、未弱化；新增条目单列；所有 AP 有“已批准/未批准按保守路径”的明确记录。
9. 主台账追加新章节，历史节原文保留；不得自行宣布阶段验收。

**当前实测**：998/995/3；门禁 27/40 在位；前端 `tsc` 0，但 Jest 2 个时序失败。JMR-08 的“0 failed / 0 skipped / EXIT=0”不满足。

---

## 7. 边界合规与未授权变更审计

### 7.1 JME 权威记忆边界

| 检查项 | 结果 | 证据 |
|---|---|---|
| JMR 是否直接写 `memory_records` | **否** | `jme/app/jmr/*.py` 无 `MemoryRecord(` / `INSERT/UPDATE/DELETE memory_records`；`store.py` 只映射三张派生表 |
| JMR 是否直接写 `memory_candidates` | **否** | 无 `MemoryCandidate(` / `memory_candidates` 写 |
| 是否只读投影 | **是** | `service.py` 使用 `ReadOnlyProjection.for_module("JMR")` |
| 派生行是否 PENDING | **是** | `DerivedStore.upsert_*` 创建 `status=PENDING`；不调用 review/resolve/confirm |
| 是否绕过审批链 | **未发现直写** | JMR 不调用 `review_summary` / `resolve_correction` / `confirm_merge`；但通用 lifecycle 端点可处理 PENDING 派生行（见 §6.2 风险） |
| 是否有第二套审计/成本/调度 | **未发现** | 复用 `AuditBus` / `CostGovernor` / `TaskRegistry`；无新表/新守护进程 |

### 7.2 未授权 API / 数据库 / 配置 / 定时任务 / 治理开关

| 项 | 审计结果 | 证据 |
|---|---|---|
| 新增 JMR HTTP API | **无** | `main.py` / `routes/__init__.py` 无 JMR；`schemas/jmr.py` 只声明数据形状 |
| 新增 JMR 数据库表/列/迁移 | **无** | `jme/app/jmr/` 无 DDL；`MIGRATIONS` 仍 `[1..6]`；当前 `schema_migrations=[1..6]` |
| 新增 JMR 配置字段 | **无** | `JMRConfig` 仍为冻结的 10 字段；无 `JME_JMR_*` 新变量 |
| 定时任务/后台线程 | **无** | `scheduler.py` 无 `threading/asyncio/sched/apscheduler` 导入；`AUTO_TRIGGER_APPROVED=False`；`main.py` lifespan 无 JMR |
| 启用 P1 治理 | **无** | `JME_P1_GOVERNANCE_ENABLED` 默认 false；JMR `build()` 不 `activate()` |
| 安装 `p1_tasks` | **无（JMR 自身）** | `build()` 不安装；测试 fixture 显式安装；当前本地库已有 P1 表是历史状态 |
| 修改 `main.py` / `container.py` | **无 JMR 装配** | 两文件无 JMR 引用；`container.py` 无 `jmr_service` |

> 说明：commit `2d05c68` 是混合 checkpoint，包含 P1/JW 等非 JMR 改动；**不能把该 commit 的全部改动归因于 JMR**。本次只确认：JMR 目录本身没有新增 DDL、路由、配置、定时任务或治理开关。

### 7.3 结论

**未发现 JMR 未经批准的新增 API、数据库结构、配置、定时任务或治理开关变更。**  
**未发现 JMR 直接写入 `memory_records` / `memory_candidates`。**  
**未发现 JMR 自行批准/确认任何权威记忆。**

---

## 8. AP-01～AP-17 审批决策清单

> 依据：`docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md` §9、`docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md` §5、JMR-00 §9.6。  
> **JMR-00 明确记录：AP-01～AP-17 全部保持“待批准”，零裁定。** 本表不把任何一项视为已批准。

| 编号 | 原始决策内容 | 当前代码是否依赖 | 不批准的影响 | 最小可行替代方案 | 需负责人明确决定 |
|---|---|---|---|---|---|
| **AP-01** | 是否新增 `/api/v1/jmr/*` HTTP 路由（10 条） | 否；当前只有 `query.py`/`schemas.py`，无路由 | iOS/外部无法调用 JMR；JMR 只能是 Python 内部库 | 保持 Python-only `build_jmr_service()`，不暴露 HTTP | 是否批准 10 条端点；是否允许先只做 `/status`、`/proposals` 只读端点 |
| **AP-02** | 是否新增定时/条件触发与优先级调度 | 间接；`scheduler.py` 已提供纯判断，但 `service.py` 未接 | 只能手动 `run`；无自动触发；JMR-05 不能收口 | 只保留手动 `run(resume=True)`；定时/条件保持 `AUTO_TRIGGER_APPROVED=False` | 是否批准定时/条件；优先级等级是否存在 |
| **AP-03** | 是否允许 `group_related()` 扩展为 JKG 四谓词关系候选 | 否；当前只有共享主体分组，自注“不是 JKG” | 无 JKG 关系候选；不影响 JMR 现有四类建议 | 保留 `group_related()` 的共享主体 metadata，不产出四谓词 | 是否把关系候选纳入 JMR；是否等 JKG 独立立项 |
| **AP-04** | 经验提炼是否扩 `RULES` 为五词表 | 否；`RULES` 仍四词表；无 `experience.py` | 无 EXPERIENCE 规则/经验提炼 | 若做，用 `summary_type="EXPERIENCE"` + `metadata_json.experience`，不改 `RULES` | 是否批准经验提炼；是否接受不改 `RULES` 的保守路径 |
| **AP-05** | 派生表是否新增 `source_memory_id` 单列 / FK | 否；仍只靠 `metadata_json.source_memory_ids` + `validate_sources()` | 来源追溯无 DB 级约束；审计强度较弱 | 继续用 metadata JSON + 写入时 `validate_sources()`；不加列 | 是否接受运行时 JSON 约定；是否批准 DB 加列 |
| **AP-06** | 是否修改 `LifecycleService` / `ApprovalService` 以打通审核状态回写 | 否；无 `bridge.py`；无 review 端点 | JMR-03 无法安全收口；通用 lifecycle 端点可能处理 JMR 行但无 JMR 来源校验 | 新增独立 `JMRReviewBridge`，不修改既有服务；或继续保留 PENDING、不开放审核 | 选“新 bridge”还是“改既有服务”；是否允许通用端点继续处理 JMR 行 |
| **AP-07** | 是否修改 `p1_gate.py` / `projection.py` 的 RK-P1-H/I/J/K 小修 | 否；JMR 未改 P1 核心 | 已知 P1 风险继续存在；不影响 JMR 核心逻辑 | 保持 P1 核心零改动；单独批次做安全小修 | 是否批准 P1 核心小修；是否接受当前 CONDITIONAL 边界 |
| **AP-08** | 是否扩 `CostGovernor` 日/月维度、设非零默认上限 | 否；`cost_policy.py` 离线；`service.py` 未接 | 无日/月预算；JMR-06 不能收口；无降级执行 | 编排层用同表 `p1.cost.daily/monthly.*`，配置默认不写入；由调用方传预算 | 是否下沉到 `CostGovernor`；日/月默认值、时区、降级链 |
| **AP-09** | 是否接入在线 LLM 反思 | 否；`service.py` 只用 `reflection.local` | JMR 保持离线；无在线模型反思 | 保持全离线确定性；不联网、不加模型依赖 | 是否允许在线 LLM；成本/隐私/审计口径 |
| **AP-10** | 权威规格 §5 / §14.1 U-03 状态标注、§3:60 唯一门面、§12:181 数据流图、修订处数 4/5/6 口径 | 否；代码无依赖 | 文档继续显示“JMR 未实现”，与实际代码不一致 | 以本报告/`docs/JMR.md` 作为当前事实；不改权威规格 | 是否批准修订权威规格；修订范围 |
| **AP-11** | RK-01 冻结条款与运行时门禁事实冲突是否重裁 | 否；JMR 不依赖 | 验收口径争议；不影响 JMR 运行 | 保持 `[冻结]` 条款；不宣称已修复；由负责人裁定 | 是否重裁 RK-01；如何记录当前门禁事实 |
| **AP-12** | `memory_candidates` 是否作为 JMR 落点 | 否；JMR 完全避开 | 若强制使用会与 JME 权威边界冲突 | 继续只用三张派生表；不写 `memory_candidates` | 确认 JMR 必须避开 `memory_candidates` |
| **AP-13** | v6 迁移三选一 / 生产治理启用策略 | 否；JMR 零 DDL；治理默认关 | 生产部署策略未定；不影响 JMR Python 库 | 零 DDL；保持 v6；生产不启用治理 | 迁移追认/回滚/保留；生产治理是否启用 |
| **AP-14** | `p1_tasks` 安装与治理开关默认部署策略 | 是；JMR `run()` 需要 `p1_tasks`；`build()` 不安装 | 未安装时 JMR run 会失败；HTTP 端点应返回 409 | 测试/部署显式 `install_p1_schema`；生产不自动安装；端点明确 409 | 是否允许显式安装；生产默认策略 |
| **AP-15** | 测试计数口径 403/451/456/67 统一 | 否；JMR 不依赖 | 报告数字不一致；JMR-08 验收口径争议 | 以实跑 `scripts/run_tests.py` / `pytest -q` 输出为唯一口径 | 是否把 998/995/3 作为当前基线；历史数字如何保留 |
| **AP-16** | CI 固化与 `p0_gate_dist` 安装态 | 否；当前无 CI | 质量门禁只靠本地；新环境易漏装插件 | 保持本地统一入口 `scripts/run_tests.py`；记录安装前置 | 是否批准 CI；是否允许改 workflow |
| **AP-17** | 是否允许 `JMRConfig` 新增字段（`stage_timeout_seconds` / `result_ttl_days` / `max_retries` / 触发阈值） | 是；JMR-04/05/06 需要这些值；当前只有冻结的 10 字段 | TTL/超时/重试/熔断/触发无默认值；JMR-04/05/06 无法按设计收口 | 调用方显式传阈值；不新增配置字段；保持 10 字段 | 是否批准追加字段；字段清单/类型/默认值/是否破坏 §5 冻结契约 |

### 8.1 AP 汇总判断

- **必须批准才能完成 JMR 的最小集合**：AP-01（HTTP）、AP-06（审核桥接）、AP-17（配置）、AP-08（日月成本）、AP-02（定时/条件，若 JMR-05 要收口）。
- **可以暂不批准且不阻塞 Python 库**：AP-03、AP-04、AP-09、AP-10、AP-11、AP-12、AP-13、AP-15、AP-16。
- **与 DB 安全边界相关，建议保持保守**：AP-05（不加列）、AP-07（不改 P1 核心）、AP-12（避开 candidates）。
- **任何 AP 都不能由开发 Agent 自行视为批准**；本报告不构成批准。

---

## 9. 安全与数据完整性风险

| 风险 | 级别 | 当前事实 | 影响 | 建议 |
|---|---|---|---|---|
| 通用 lifecycle 端点处理 JMR PENDING 行 | 中/高 | JMR 行落在共享三表；无 JMR bridge；现有 `/summaries/review`、`/corrections/resolve`、`/merges/confirm` 不知道 JMR rule/lineage | JMR-02 一旦开放 run，可能绕过 JMR 来源二次校验 | JMR-02 上线前必须完成 JMR-03 或阻断通用端点处理 JMR 行 |
| JMR-07 未接 service | 中 | `service.py` 只用 `assert_writable`（凭证扫描），不调用 `sensitive.evaluate` | PII 可能进入派生建议且无 `sensitivity` 标记；U-02 未接通 | 先裁定 HOLD/DENY 策略，再接入 service；PII 保持 fail-closed |
| JMR-06 未接 service | 中 | 无日/月预算、无降级执行、无逐次成本审计 | JMR 后台任务可能超出预期成本 | AP-08/AP-17 后接入；不建第二套账本 |
| JMR-05 未接 service | 中 | 无阶段超时/重试/熔断/批量/优先级 | 任务可能挂起或重复；无自动恢复 | AP-02/AP-17 后接入；重试不重置账本 |
| JMR-04 未实现 | 中 | 无 TTL/generation/review/claim_type | 过期建议可能继续 PENDING；来源追溯弱 | 先裁定 D-01~D-10；按阶段实施 |
| 来源追溯仅 JSON 无 FK | 中 | `metadata_json.source_memory_ids` + `validate_sources` | 运行时篡改/窗口外引用风险 | 保持写入时校验；AP-05 若批准再加列/FK |
| 3 个测试失败 | 中（验收） | 见 §5 | JMR-08 不能 0 failed；不能宣称验收 | 由 T 所有者/负责人裁定测试契约修正 |
| JMR-01 SKIPPED | 高（治理） | 无 PASS；JMR-02 跳过 | 无独立验收基线；不能进 JKG | 负责人决定是否重启 JMR-01 |
| 审计可伪造 / TaskRegistry 补偿非原子 | 中 | P1 已知；JMR 复用 | 审计/成本/任务状态可能不精确 | JMR-08 独立复核必须覆盖 |
| 进程内隔离不足 | 中 | P1 已接受 CONDITIONAL | 派生模块可绕过只读投影 | 生产需独立只读进程 + OS 只读句柄 |
| 3 个测试若被误修 | 高（流程） | 禁止删除/弱化 | 质量基线失真 | 只允许 T 所有者按契约修正，保留失败证据 |

---

## 10. JMR 完工所需的最小任务序列

> 以下序列是**完成 JMR 所需的最小闭环**，不是当前授权。每步都必须单独授权；不得自动进入下一步。

### 步骤 0 · 负责人裁定门禁（必须先做）

| 项 | 内容 |
|---|---|
| 输入 | §8 的 AP-01/02/05/06/08/17；§11 的 D-01~D-10 |
| 输出 | 书面裁定：批准 / 拒绝 / 延后；批准范围与字段/接口清单 |
| 依赖 | 无 |
| 验收 | 每一项有明确状态，不把“未批准”写成“默认开启” |
| 风险 | 不裁定则后续全部阻塞 |

### 步骤 1 · 三个失败测试的契约裁定与修正

| 项 | 内容 |
|---|---|
| 目标 | 让 3 个失败有明确归属：测试契约错误 / 生产代码错误；不删除、不弱化 |
| 依赖 | 步骤 0 对 `extra` 格式、相似度指标、pause 语义的裁定 |
| 建议做法 | ① `test_std1` 改用 `subject_similarity`（若负责人确认 detector 指标为准）；② `build_metadata` 统一 `extra` 语义（顶层或嵌套，二选一并同步所有消费方）；③ pause 测试改为“恢复后等于一次完整 run / 第二次 resume 不再增加” |
| 验收 | 3 个用例有明确断言依据；全量 0 failed；不删测试、不降断言 |
| 风险 | 改错侧会改变 JMR 数据格式/相似度判定；必须单独评审 |

### 步骤 2 · JMR-01 基线重验或正式维持 SKIPPED

| 项 | 内容 |
|---|---|
| 目标 | 明确 JMR-01 是重启独立验收，还是永久记录 SKIPPED/NOT VERIFIED |
| 依赖 | 步骤 1；十四条标准来源裁定 |
| 验收 | 若重启：独立 Agent 按十四条标准出 PASS/CONDITIONAL/FAIL；若维持：书面记录“JMR 未独立验收”，且不得进 JKG |
| 风险 | 不得把 SKIPPED 改写成 PASS；不得由开发 Agent 自验 |

### 步骤 3 · JMR-02 HTTP/Container（AP-01/AP-14）

| 项 | 内容 |
|---|---|
| 目标 | 新增 `routes/jmr.py`、`schemas` 装配、`container.jmr_service`、10 条端点 |
| 依赖 | 步骤 0 AP-01/AP-14；步骤 1 测试基线；步骤 2 验收状态 |
| 验收 | 10 条端点真实后端处理；`X-API-Token`；`p1_schema_missing` 409；无硬编码示例；`memory_records` digest 前后不变；全量 0 failed |
| 风险 | `main.py` 路由顺序；`p1_tasks` 未安装；不引入假数据 |

### 步骤 4 · JMR-04 追溯/TTL/代数/并发（AP-17/AP-05/AP-06）

| 项 | 内容 |
|---|---|
| 目标 | 补齐 12 个 metadata 键、TTL/条件 VOID、generation、并发策略 |
| 依赖 | 步骤 0 AP-17/AP-05/AP-06；步骤 2/3；步骤 1 的 `extra` 语义 |
| 验收 | 12 键齐备；超期/源删除 → VOID；VOID 复活；同 task 并发拒绝；digest 不变；无新表/列 |
| 风险 | 改 `provenance.py`/`store.py`/`service.py` 可能影响既有派生行；TTL 扫描默认开启需批准 |

### 步骤 5 · JMR-05 调度集成（AP-02/AP-17）

| 项 | 内容 |
|---|---|
| 目标 | 阶段超时、重试计数、熔断持久化、批量、优先级、触发判断接入 service |
| 依赖 | 步骤 0 AP-02/AP-17；步骤 3/4 |
| 验收 | 超时 FAILED；3 次 FAILED 熔断；人工 reset；重试不重置账本；定时默认零触发 |
| 风险 | 不引入守护进程；不自动执行；失败码标准化 |

### 步骤 6 · JMR-06 成本集成（AP-08/AP-17）

| 项 | 内容 |
|---|---|
| 目标 | 日/月预算、重试累计、异常、降级建议、`P1:JMR_COST:*` 审计接入 service |
| 依赖 | 步骤 0 AP-08/AP-17；步骤 3 |
| 验收 | 日/月超限拦截；重试累计；审计字段；无第二套账本；digest 不变 |
| 风险 | 不写非零默认预算；不擅自改 `CostGovernor`/`budget.py` |

### 步骤 7 · JMR-07 隐私集成（U-02/AP-07）

| 项 | 内容 |
|---|---|
| 目标 | service 写入前调用 `sensitive.evaluate`；CREDENTIAL 丢弃；PII HOLD；`sensitivity` 元数据；日志脱敏 |
| 依赖 | 步骤 0 AP-07（如需改 P1）；U-02 双授权状态；步骤 3/4 |
| 验收 | CREDENTIAL 无提案 + DENIED 审计；PII fail-closed；日志无正文；PERSONAL 不发出 |
| 风险 | 不能绕过 U-02；HOLD/DENY 提案策略需裁定 |

### 步骤 8 · JMR-03 审核桥接（AP-06）

| 项 | 内容 |
|---|---|
| 目标 | 新增 `JMRReviewBridge`；`POST /jmr/proposals/{id}/review`；来源二次校验；review 状态回写；不写 `memory_records` |
| 依赖 | 步骤 3/4；步骤 0 AP-06 |
| 验收 | 正常 approve/reject；篡改来源 → VOID + DENIED；重复 review 幂等；`memory_records` digest 不变；通用 lifecycle 端点不被绕过 |
| 风险 | 不能修改 `LifecycleService`/`ApprovalService` 除非 AP-06 明确批准；需处理通用端点路径 |

### 步骤 9 · JMR-08 收口（独立验收）

| 项 | 内容 |
|---|---|
| 目标 | 全量回归、门禁对账、独立安全复核、风险登记、主台账同步 |
| 依赖 | 步骤 1–8 全部完成；所有 AP 有明确状态 |
| 验收 | 全量 0 failed / 0 skipped / EXIT=0；27/40 门禁在位；独立 Agent 裁定；`memory_records` digest 不变；无测试删除/降断言；主台账新增章节 |
| 风险 | 不得自行宣布阶段验收；不得把测试通过写成安全验收 |

### 10.1 并行与顺序

```text
步骤 0（裁定）
  ↓
步骤 1（测试契约）
  ↓
步骤 2（JMR-01 状态）
  ↓
步骤 3（JMR-02 HTTP）
  ├── 步骤 5（JMR-05 调度）──┐
  ├── 步骤 6（JMR-06 成本）──┤
  └── 步骤 7（JMR-07 隐私）──┤
             ↓                │
        步骤 4（JMR-04）───────┤
             ↓                │
        步骤 8（JMR-03）───────┘
             ↓
        步骤 9（JMR-08）
```

> 实际可并行范围受文件所有权限制：`service.py` / `store.py` / `provenance.py` 是共享热点，不能多人同时改；建议按任务拆解的文件所有权串行合并。

---

## 11. 需要负责人裁定的事项

### 11.1 AP 裁定

见 §8：AP-01、AP-02、AP-05、AP-06、AP-07、AP-08、AP-14、AP-17 是当前最关键的 8 项。其余 9 项也必须有明确状态，不能默认视为批准。

### 11.2 JMR-04 的 D-01～D-10

| 编号 | 裁定事项 | 未裁定默认 |
|---|---|---|
| D-01 | AP-17 是否批准；字段清单/类型/默认值/环境变量名；是否破坏 v1.2 §5 冻结契约 | `config.py` 保持 10 字段 |
| D-02 | TTL 天数载体：环境变量还是写死；TTL 扫描默认开启还是显式开关 | 不实现 TTL |
| D-03 | `generation` 初始值/递增/比较/并发更新/低代数阈值 | 不实现代数 |
| D-04 | 在“禁止安装/启用 `p1_tasks`”前提下如何实现并发串行化 | 仅保留现有进程内 `TaskRegistry` |
| D-05 | JMR-04 是否仍需改 `detectors.py`；`claim_type` 是否批准；`duplicate_class` 语义 | 不改 detectors；WORDING_DIFF 保持 |
| D-06 | Provenance 12 个新键的最终保留清单；`review`/`evidence` 的伪权威/日志泄露处置 | 不追加任何键 |
| D-07 | 既有失败 `test_build_metadata_fixed_keys_and_extra` 是否授权 T 所有者更新断言 | 不改测试 |
| D-08 | `rule_of` F-1 已修复代码，是否另行独立复核并关闭 P0 | 只记代码修复，不宣布关闭 |
| D-09 | JMR-04 上游写“JMR-01”与 JMR-01 已 SKIPPED 的关系 | 保持 SKIPPED，不恢复验收 |
| D-10 | 是否以新任务编号重启 JMR-04，或在本任务下追加授权 | 不自动重启 |

### 11.3 测试契约裁定

- `test_std1`：以 `subject_similarity` 为准，还是以 `dedup.similarity` 为准？
- `build_metadata(extra=...)`：顶层展开（当前）还是嵌套 `extra`（测试期望）？
- pause/resume 测试：pause 注入点应在写入前还是写入后？恢复后应比较“一次完整 run”还是“paused 计数”？
- 上述裁定必须由 T 所有者与负责人共同确认，不能由开发 Agent 自行改测试。

### 11.4 运行链路裁定

- JMR-02 是否只做只读端点，还是同时做 `POST /runs`？
- JMR-03 是新增 `JMRReviewBridge`，还是允许修改既有 `LifecycleService`/`ApprovalService`？
- JMR 行被通用 lifecycle 端点处理，是否允许？若不允许，如何在代码层阻断？
- JMR-07 的 HOLD/DENY 提案是否进入 PENDING，还是直接丢弃？
- JMR-05 定时/条件触发是否开放？默认频率/上限？
- JMR-06 日/月预算的时区、默认值、降级链如何定义？

---

## 12. 测试结果、Git 状态与未提交文件

### 12.1 本次测试命令与结果

```bash
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q
```

```text
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=998 filters=none ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0
[P0-03A GATE(plugin)] RESULT collected=998 executed=998 passed=995 failed=3 skipped=0
```

- 3 个失败见 §5。
- 没有使用 `-k` / `-m` / `--ignore` / `--noconftest` / `-o addopts=` 绕开门禁。
- 没有删除、skip、xfail 任何测试。
- 没有降低断言强度。

### 12.2 JMR 测试文件源级数量

| 文件 | `def test_` 数量 |
|---|---:|
| `test_jmr_cost_policy.py` | 79 |
| `test_jmr_detectors.py` | 28 |
| `test_jmr_privacy.py` | 42 |
| `test_jmr_provenance_f1.py` | 18 |
| `test_jmr_scheduler.py` | 64 |
| `test_jmr_security.py` | 15 |
| `test_jmr_service.py` | 14 |
| **合计** | **260** |

> 参数化会把部分函数展开为更多用例；全量收集总数为 998。

### 12.3 Git 状态

审计开始时（本次报告写入前）：

```text
 M DEVELOPMENT-HANDOFF.md        # 前一次任务遗留，未覆盖
 M README.md                     # 前一次文档任务
 M docs/CHANGELOG.md             # 前一次文档任务
?? JarvisAI-2.0-Full-Project-Audit-Consolidated-2026-11-17.md
?? deliverables/evidence/docs-audit-backend.xml
?? docs/（20 份文档）
```

本次任务只新增：

```text
?? deliverables/reports/JMR-FINISH-00-AUDIT.md
```

报告生成后的完整 `git status --short`（26 项 = 3 项已跟踪修改 + 23 项未跟踪；其中本报告 1 项）：

```text
 M DEVELOPMENT-HANDOFF.md
 M README.md
 M docs/CHANGELOG.md
?? JarvisAI-2.0-Full-Project-Audit-Consolidated-2026-11-17.md
?? deliverables/evidence/docs-audit-backend.xml
?? deliverables/reports/JMR-FINISH-00-AUDIT.md
?? docs/AI-MODEL-ARCHITECTURE.md
?? docs/API-REFERENCE.md
?? docs/CHAT-AND-SESSION.md
?? docs/COST-CENTER.md
?? docs/DATABASE-DESIGN.md
?? docs/DEVELOPMENT-HANDOFF.md
?? docs/DEVELOPMENT-ROADMAP.md
?? docs/DEVELOPMENT-STANDARDS.md
?? docs/IOS-UI-AND-INTERACTION.md
?? docs/JKG-AND-JPA.md
?? docs/JMR.md
?? docs/KNOWN-ISSUES.md
?? docs/MEMORY-SYSTEM.md
?? docs/PRODUCT-FEATURE-INVENTORY.md
?? docs/PROJECT-OVERVIEW.md
?? docs/README.md
?? docs/SECURITY-AND-PERMISSIONS.md
?? docs/SYSTEM-ARCHITECTURE.md
?? docs/TESTING-AND-QUALITY.md
?? docs/VOICE.md
```

**未执行任何 Git 写操作**；本任务唯一的业务相关交付物是 `deliverables/reports/JMR-FINISH-00-AUDIT.md` 本身。

### 12.4 未提交文件说明

- 根 `DEVELOPMENT-HANDOFF.md` 的修改来自前一次工作/负责人，本任务未触碰。
- `docs/` 20 份文档与根汇总报告来自前一次文档任务，本任务未删除/修改。
- `deliverables/evidence/docs-audit-backend.xml` 来自前一次测试证据。
- 本任务仅新增本审计报告；没有修改任何业务代码、测试、配置、数据库或迁移。

---

## 13. 实际执行模型名称及版本

- **任务指定偏好**：DeepSeek。
- **本次实际执行模型（会话环境声明）**：**DeepSeek V4.1 Flash**。
- **Provider / Model ID**：`opencode-go` / `deepseek-v4.1-flash`。
- **会话标记**：`1017`。
- **版本可核实性**：名称/版本来自当前会话运行环境声明；**无法通过仓库文件或命令行独立验证服务端具体构建**，未虚构更精确版本号。
- **是否切换模型**：未观察到切换。
- **是否调用付费模型**：未调用；本次只读审计与本地 pytest。
- **是否真机测试**：未做。

---

## 14. 停止声明

本任务已完成只读审计与报告交付，现停止：

- 不自动进入 JMR-02/03/04/05/06/07/08 开发；
- 不自动修改测试或代码；
- 不自动启用任何 AP；
- 不自动启动 JKG/JPA/语音/工具；
- 等待负责人审核本报告并授权下一项 JMR 开发任务。

---

## 附录 A · 可复现命令

```bash
cd D:/JarvisAI
git rev-parse HEAD
git status --short
git log --oneline -5

cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q

# 只读检查：JMR 是否被装配
Select-String -Path app/main.py,app/container.py,app/api/routes/__init__.py -Pattern 'jmr|JMR'
Test-Path app/jmr/bridge.py
Test-Path tests/test_jmr_review_bridge.py

# 只读检查：JMR 是否直接写权威表
Select-String -Path app/jmr/*.py -Pattern 'MemoryRecord\(|MemoryCandidate\(|INSERT|UPDATE|DELETE|memory_records|memory_candidates'

# 只读检查：JMR 是否接入 scheduler/cost_policy/sensitive
Select-String -Path app/jmr/service.py -Pattern 'scheduler|cost_policy|sensitive'
```

## 附录 B · 关键文件索引

| 主题 | 文件 |
|---|---|
| JMR 服务 | `jme/app/jmr/service.py` |
| 派生表存取 | `jme/app/jmr/store.py` |
| 检测器 | `jme/app/jmr/detectors.py` |
| 追溯 | `jme/app/jmr/provenance.py` |
| 查询门面 | `jme/app/jmr/query.py` |
| 响应契约 | `jme/app/schemas/jmr.py` |
| 调度 | `jme/app/jmr/scheduler.py` |
| 成本 | `jme/app/jmr/cost_policy.py` |
| 隐私 | `jme/app/jmr/sensitive.py` |
| 配置 | `jme/app/jmr/config.py` |
| 测试 | `jme/tests/test_jmr_*.py` |
| JMR 任务定义 | `docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md` |
| JMR 设计/AP | `docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md` |

## 附录 C · 本报告结论的使用限制

1. 本报告不是 JMR 验收报告，不能替代 JMR-01/JMR-08 的独立验收。
2. 本报告不批准任何 AP；AP-01～AP-17 仍需负责人书面裁定。
3. 本报告不改变 JMR-01 的 `SKIPPED / NOT VERIFIED` 状态。
4. 本报告不宣称 3 个失败已修复；它们仍是当前全量失败。
5. 本报告对“测试契约问题”的判断是**基于当前代码与测试的静态/动态分析**，最终由 T 所有者/负责人裁定。
6. 本报告未在 iPhone 上验证 JMR（JMR 无 iOS 入口）。

---

*报告结束。等待负责人审核并授权下一项 JMR 开发任务。*
