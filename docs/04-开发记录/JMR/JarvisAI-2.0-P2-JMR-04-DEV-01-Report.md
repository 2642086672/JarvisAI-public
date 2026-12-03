# JarvisAI 2.0 · P2 · JMR-04-DEV-01 开发报告

> **唯一交付物声明**：本文件是 JMR-04-DEV-01 的唯一正式交付物。按项目长期约定，本任务不并排交付多份分散报告。
>
> **唯一口径**：本轮结论为 `BLOCKED`。阶段 A（只读基线核验）与阶段 B（权威规格 / AP-17 核验）已完成；阶段 C（设计最小修改方案）判定存在不可自行裁定的授权与规格冲突；阶段 D–I 未实施。全文以实际只读证据为准，不采用历史报告的自我评价。
>
> **源证据索引**：`docs/JarvisAI-2.0-Authority-Spec.md`、`docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md`、`docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md`、`deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md`、`deliverables/reports/JarvisAI-2.0-P2-JMR-00-Baseline-Report.md`、`deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md`（v1.2 契约冻结版）、`deliverables/reports/JarvisAI-2.0-P2-JMR-02-CORE-{DEV-01,REVIEW-01,REMEDIATION-01,REVIEW-02}-Report.md`、`deliverables/reports/JarvisAI-2.0-P2-JMR-02-CONFLICT-WRITE-02-Report.md`。

---

## 1. 任务目标

按 JMR-04-DEV-01 任务书，在既有 JMR-02 实现基础上增量完善五部分能力：

1. 来源追溯（Provenance）；
2. 提案 TTL 生命周期管理；
3. 代数与确定性标识；
4. 并发写入控制；
5. `JMRConfig` 配置能力完善（按 AP-17 已批准范围）。

任务书明确：不重建、不覆盖、不擅自扩大授权；开发完成不等于独立测试通过，独立测试完成不等于生产部署批准；不得自行宣布 JMR-04 整体验收通过。

任务书 §2、§4.5、§8 同时规定了强制停止条件，本轮命中，详见 §5 与 §20。

---

## 2. 执行模型、工具与时间

| 项 | 记录 |
|---|---|
| 任务书指定执行模型 | HY4 |
| 实际执行模型 | 会话声明为 `claude-haiku-5-5`（与前序 REMEDIATION-01 / REVIEW-02 报告口径一致）。精确版本号无法由运行环境自证，**不虚构版本号** |
| 执行工具 | Agent 模式下的只读文件检查与命令行工具（Bash / Read / Grep / Write）；版本不可由环境自证 |
| 执行环境 | Windows，`D:\JarvisAI`；Python 虚拟环境 `D:\JarvisAI\jme\.venv` 存在但**本轮未调用** |
| 开始时间 | 2026-11-13 15:30（会话上下文时间） |
| 结束时间 | `2026-11-13 15:35:59 +0800`（`date '+END=%Y-%m-%d %H:%M:%S %z'` 实测） |
| 执行范围 | 阶段 A、阶段 B 只读核验；阶段 C 判定；阶段 D–I 未实施 |

---

## 3. 开发前 Git HEAD

```
$ git -C /d/JarvisAI rev-parse HEAD
bd3361b987d9865f853fc61dfc10a0819d757499

$ git -C /d/JarvisAI branch --show-current
main
```

与前序 JMR-00、JMR-01、JMR-02 各轮完全一致，HEAD 未发生任何变化。本轮**未执行** `git add` / `commit` / `reset` / `checkout` / `clean` / `stash` / `push` 中的任何一项。

---

## 4. 开发前工作区状态

```
$ git -C /d/JarvisAI status --short | wc -l
245

$ git -C /d/JarvisAI status --short | cut -c1-2 | sort | uniq -c
     51  M
    192 ??
      2 D
```

- 分类算术：`51 + 192 + 2 = 245` ✅。
- 相对 JMR-01 阶段的 234/235/236/237 口径，245 项为后续多轮新增报告文件与未跟踪 JMR 模块累积，本轮未清理、未覆盖、未暂存任何既有内容。
- 五个授权文件在 `git status --short` 中均为既有未跟踪 / 未暂存状态，本轮**未改变其内容**（见 §8 前后哈希一致）。

---

## 5. 权威规格及 AP-17 核验结果

### 5.1 结论摘要

**命中任务书 §2「如果权威规格、AP-17 批准记录或代码实际状态之间存在冲突，先记录并停止对应功能开发，不得自行推断或补充架构决定」与 §4.5「如果无法找到 AP-17 的完整批准内容……应停止该部分开发并在报告中列明」。**

任务书把 `config.py` 列入授权文件，并在 §4.5 表述为「按照 AP-17 **已批准**的范围完善 JMRConfig」。但仓库内 AP-17 **从未获得批准**，且本任务书既未给出批准文号，也未给出字段清单、类型、默认值。这是任务书前提与仓库权威状态之间的直接冲突。

### 5.2 AP-17 零裁定的实际证据

| # | 证据 | 原文要点 |
|---|---|---|
| E-1 | `deliverables/reports/JarvisAI-2.0-P2-JMR-00-Baseline-Report.md:309` | 章节标题原文：`### 9.6 AP-01 ~ AP-17（全部保持「待批准」，零裁定）` |
| E-2 | 同上 `:314` | 保守路径表中 AP-17 与 AP-02/03/04/09 同列，标注「`JMRConfig` 追加字段」，保守路径为「追加字段带默认值…（需确认）」 |
| E-3 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md` §0.8（负责人裁定记录） | 仅三项裁定：门禁缺口暂时接受、生产库哈希不授权、十四条来源追溯收录。**无 AP-17** |
| E-4 | 同上 `:761` / `:770` / `:780` | `:761` AP-17 列在「需要项目负责人批准的事项」表；`:770` 标注「AP-04 / AP-17 除外需批准」；`:780` 原文「§16 十一项待裁定…**不擅自裁定**」 |
| E-5 | `docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md:547` | AP-17 定义为「JMR 首期是否允许 `JMRConfig` 新增字段（`stage_timeout_seconds` / `result_ttl_days` / `max_retries` / 触发阈值）」，处置为「若判定为破坏契约则提请单批」 |
| E-6 | `docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md:192` | JMR-04 上游依赖原文：「AP-17（`JMRConfig` 追加字段是否视为破坏 §5 冻结契约**需确认**）」 |
| E-7 | `docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md:418` | 「AP-17 `JMRConfig` 追加字段是否破坏冻结契约 | JMR-04 / 05 / 06 | 追加字段带默认值、不改已有 10 字段语义；**若判定破坏则单批**」 |
| E-8 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Planning-Report.md:315` | 「等待项目负责人与 ChatGPT 对…待批准事项（AP-01~AP-17）作出审查与裁定」 |

全仓 `grep -rn "AP-17" docs deliverables/reports | wc -l` 实测 **54 处命中**，**无一处为批准记录**；全仓搜索「批准.*AP-17 / AP-17.*已批准 / AP-17.*裁定」命中 4 个文件，均为「待批准 / 需确认 / 不擅自裁定」表述，无有效批准文本。

### 5.3 冻结契约（§5，10 字段）核验

`deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md:106-123`（v1.2 契约冻结版）原文列出 `JMRConfig` 的 10 个字段：`page_size` / `max_memories` / `duplicate_threshold` / `conflict_max_similarity` / `subsumption_threshold` / `status_min_group` / `algorithm_version` / `expected_cost_cny` / `expected_tokens` / `model_calls_per_stage`，并标注「v1.1 冻结，实现与测试共同遵守」。

`jme/app/jmr/config.py:72-81` 实测正好是这 10 个字段、默认值一致；`from_env()`（`config.py:106-124`）读 10 个 `JME_JMR_*` 变量。**§5 冻结契约当前完整、未被破坏。** 追加任何字段都会改变这一状态，正是 AP-17 待裁定的标的。

### 5.4 现有代码真实状态

| 能力 | 实测结论 | 证据 |
|---|---|---|
| TTL / `expires_at` 写入侧 | **未实现** | `grep -rn "expires_at\|generation\|ttl\|list_expired" app/jmr/` 仅命中 `query.py:171,204`（读取 `metadata_json.expires_at`，恒为 `None`）与 `records.py:32,53,83`（`SourceRecord` 读 JME 原始记忆自带的 `expires_at`，**不是派生提案 TTL**）。`store.py` 无 `list_expired`、无条件 VOID |
| `generation` / 代数 | **未实现** | `app/jmr/` 全目录零命中；`Task-Breakdown.md:190` 亦记载「无 TTL、无 generation」 |
| `deterministic_id` | **已实现** | `jme/app/jmr/provenance.py:85-98`，`sha256(rule + sorted(ids) + algorithm_version)` 截断 16 位 |
| upsert 三态 | **已实现** | `jme/app/jmr/store.py:45,102,148`，`VOID` 复活分支见 `:83-84,133,177` |
| `validate_sources` | **已实现** | `provenance.py:56-82`，大小写敏感精确匹配 + `lineage.authority=="JME"` / `table=="memory_records"` 三重校验 |
| 单一写入者（进程内） | **部分已实现** | `app/governance/task_registry.py:90-105` `create()` 幂等（已存在返回 `noop=True`）；`:236-250` `transition()` 对 `current == to_status` 且未指定 `idempotent_target` 时抛 `TaskStateError(f"task already in {to_status}")`；`start()` 在 `:280`。跨进程并发无锁、无版本比较，规格明确「不引入分布式锁 / 消息队列」 |
| `WORDING_DIFF` 写入链 | **已实现并获负责人裁定** | `CONFLICT-WRITE-02-Report.md:27,41-42`；`detectors.py` 的 `ConflictPair` 带 `conflict_class="WORDING_DIFF"`，`service.py` 严格校验后写入 `metadata_json` |
| 已知 P0 未修 | **仍存在** | `provenance.py:109` `payload.get("rule")` 对合法非对象 JSON 抛 `AttributeError`；`CORE-REVIEW-02-Report.md:75,86,91-96` F-1 已确认为 P0，覆盖 `list_derived` / `list_proposals` / `void_derived` / `read_derived` / `void_and_rebuild` |

### 5.5 规格冲突与缺失清单（本轮阻断依据）

| 编号 | 阻断项 | 任务书依据 | 具体证据 |
|---|---|---|---|
| **B-1** | AP-17 无批准记录，且未给出字段清单 / 类型 / 默认值 | §2、§4.5、§8 阶段 F | §5.2 全部 8 条证据 |
| **B-2** | TTL 规格强制绑定 AP-17 管辖的配置字段；若写死 30 天则属自行补充架构决定；TTL 扫描默认开启违反「配置缺失时不得意外开启新功能」 | §2、§4.2、§4.5 | `Architecture-Design.md:386`「`expires_at`（默认 `created_at + 30 天`，由 **`JME_JMR_RESULT_TTL_DAYS` 外置**）」；`Task-Breakdown.md:194`「`JME_JMR_RESULT_TTL_DAYS=30`」 |
| **B-3** | 代数 `generation` 只有「`algorithm_version` 变更即递增」一句，无初始值语义、无比较规则、无并发更新规则、无低代数判定阈值 | §4.3「必须先登记问题，不得自行发明规则」 | `Architecture-Design.md:386`；`Task-Breakdown.md:194`「`generation=1`」；代码零实现 |
| **B-4** | 并发规格由 `p1_tasks` 状态机保证，而本任务书 §6 禁止「安装或启用 p1_tasks」「修改 P1 治理模块」；TTL 与审核并发、状态更新与审计一致性的代码级规则在规格中缺失 | §4.4「具体锁、事务或版本比较策略必须以现有实现及权威规格为依据」 | `Architecture-Design.md:387,410`「`JME_JMR_MAX_CONCURRENT_RUNS=1`…由 `p1_tasks` 状态机保证」；`task_registry.py:236-250` 仅有进程内状态机 |
| **B-5** | JMR-04 拆解要求改 `detectors.py` 输出 `duplicate_class` / `conflict_class` / `claim_type`，但 `conflict_class` 已由 CONFLICT-WRITE-02 实现，`claim_type` 在规格中仍标【新增·待确认】；任务书 §5 禁止改动 WORDING_DIFF 检测条件与三类未批准分类 | §2「代码实际状态与规格冲突，先记录并停止」；§5 | `Task-Breakdown.md:191`；`Architecture-Design.md:232`【新增·待确认】`claim_type`；`CONFLICT-WRITE-02-Report.md:27`；本任务书 §5 |
| **B-6** | Provenance 追加的 12 个键中，`expires_at` / `generation` 被 B-2/B-3 阻断，`claim_type` 被 B-5 阻断，`review` 已被 `CORE-REVIEW-02` F-3 登记为「APPROVED 伪权威」风险，`evidence` 在 `Architecture-Design.md:375` 标【新增】；无法做「剥离后部分实施」而不自行决定保留哪些键 | §2、§9「既有功能没有被覆盖或削弱」 | `Task-Breakdown.md:194`；`Architecture-Design.md:232,375`；`CORE-REVIEW-02-Report.md` F-3 |
| **B-7** | 既有测试 `test_build_metadata_fixed_keys_and_extra` 断言 `build_metadata` 固定键集合，且**该测试当前已是既有失败之一**（CONFLICT-WRITE-02 全量回归 `3 failed, 510 passed` 中的一项）。追加键会改变一个已失败断言的行为；任务书 §6 禁止修改测试文件，§7 要求「原有相关测试没有新增失败」，无法在不改测试的前提下验证 | §6、§7、§9 | `CONFLICT-WRITE-02-Report.md`（3 failed 含 `test_build_metadata_fixed_keys_and_extra`）；`test_jmr_detectors.py` |
| **B-8** | 已登记 P0（`rule_of` 非对象 JSON 崩溃）尚未修复，`CORE-REVIEW-02` 建议「暂停 JMR-02 下游工作，需负责人授权修复 F-1」。来源追溯的可靠性以「派生行可被读取」为前提，该 P0 使损坏行整体不可读 | §8「发现新的 P0 安全问题，立即停止相关修改」；本轮不擅自扩大授权把独立缺陷修复并入 JMR-04 | `provenance.py:109`；`CORE-REVIEW-02-Report.md:75,91-96` |

**判定**：B-1 单独即足以触发任务书 §4.5 的强制停止；B-2/B-3/B-4 使阶段 D、E 无法在不违反 §2 的前提下实施；B-5/B-6/B-7 使剩余的 Provenance 增量也不能孤立落地；B-8 构成前置依赖。因此**本轮不实施任何代码修改**，阶段 D–I 全部停止，按任务书 §8 与 §10 出报告等待裁定。

---

## 6. 修改文件清单

**本轮源代码修改文件数：0。测试文件修改数：0。新增文件：仅本报告。**

| 文件 | 授权状态 | 实际修改 |
|---|---|---|
| `jme/app/jmr/provenance.py` | 允许修改 | **无** |
| `jme/app/jmr/store.py` | 允许修改 | **无** |
| `jme/app/jmr/service.py` | 允许修改 | **无** |
| `jme/app/jmr/detectors.py` | 允许修改 | **无** |
| `jme/app/jmr/config.py` | 允许修改 | **无** |
| `jme/tests/**` | **禁止修改** | **无** |
| `docs/JarvisAI-2.0-Authority-Spec.md` | 禁止修改 | **无**（哈希见 §8） |
| 历史 v1.2 契约冻结版 | 禁止修改 | **无**（哈希见 §8） |
| `main.py` / `container.py` / HTTP 路由 / P1 治理 / P0 门禁 | 禁止修改 | **无** |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-04-DEV-01-Report.md` | 唯一交付物 | **新建** |

---

## 7. 每个文件的修改内容

无。五个授权文件均保持开发前原始字节，未做任何增量修改、重构、格式化或注释调整。

未实施的具体功能（对应任务书 §4）：

- §4.1 Provenance：`build_metadata` 未追加任何键；`validate_sources` 未改动；未引入新的来源关系。
- §4.2 TTL：未新增 `expires_at` / `list_expired` / 条件 VOID / run 开始时的过期扫描。
- §4.3 代数：`deterministic_id` 与 `algorithm_version` 语义未改动；未新增 `generation`。
- §4.4 并发：未改动 `TaskRegistry` 状态机与 `DerivedStore` upsert；未引入锁、事务或版本比较。
- §4.5 JMRConfig：`config.py` 保持冻结的 10 字段，未追加任何字段或环境变量。

---

## 8. 修改前后 SHA-256

五个授权文件**前后完全一致**（`sha256sum` 实测，开发前 15:30 与结束时 15:35:59 两次取值相同）：

| 文件 | 修改前 = 修改后 SHA-256 |
|---|---|
| `jme/app/jmr/provenance.py` | `5597aa18c6c918841ccd98ffb1abfdbecb50023ca93a4db49261edd4bbbf3e12` |
| `jme/app/jmr/store.py` | `4162ceb929e281254cfb579418cda191c98fd27905a6f377e9a3c5e60dfd2d46` |
| `jme/app/jmr/service.py` | `accfce9c440485b630ff849d83b36bbe169bd54b0a5ee94494fe10223a9a7a00` |
| `jme/app/jmr/detectors.py` | `a36bdb7269ed5fcecf68bc40d42e34b8e459bdbdc90ba9553d18d5260cd581cd` |
| `jme/app/jmr/config.py` | `37715786b7d65d144280f8f3d349c8604aaa881c8686774f024e57b95633bb06` |

冻结文件（本轮未触碰）：

| 文件 | SHA-256 |
|---|---|
| `docs/JarvisAI-2.0-Authority-Spec.md` | `067ccc3b3e3e6488ff5ef49b99127f87e62a8ebf64fc7394c0f2a87644ee5694` |
| `docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md` | `13487b2c486b3f9c3e99f748f9e5bd5b1a948705179c10d0efb59602e18c38cb` |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md`（v1.2 冻结版） | `300ce12ba28c2e410f772ac30d76c6760472a97bf0632c45e5b86051a559a01a` |

---

## 9. Provenance 实现结果

**未实施**（阻断 B-1、B-5、B-6、B-7、B-8）。

现有能力保持原状：`provenance.py:21-53` `build_metadata()` 写入 7 个固定键（`source_memory_ids` / `lineage` / `task_id` / `run_id` / `rule` / `algorithm_version` / `projection_digest`）+ `extra`；`:56-82` `validate_sources()` 强制大小敏感精确匹配与 JME lineage 三重校验；`:85-98` `deterministic_id()` 稳定身份。这些均未被削弱。

按任务书 §4.1 要求登记的事实：追溯目前仍是 `metadata_json` 的运行时 JSON 约定，三张派生表无 `source_memory_id` 单列、无 FK（`Architecture-Design.md:379` 已登记）；审批期二次校验在 `:377` 标【新增·需批准】，且已由 JMR-03 / G-4 承接，本轮不提前建立。

---

## 10. TTL 生命周期实现结果

**未实施**（阻断 B-1、B-2、B-8）。

规格要求的完整形态为：`metadata_json.expires_at = created_at + 30 天`（`JME_JMR_RESULT_TTL_DAYS` 外置）+ `generation=1`，编排层每轮 `run` 开始扫描派生行，对超期 / 低代数 / 源记忆已 DELETED 或 MERGED 的行置 `status=VOID`，**不物理 DELETE**，重新检测时由 VOID 复活机制刷新（`Architecture-Design.md:386`；`Task-Breakdown.md:194`；`Authority-Spec.md:54`）。

本轮未实现上述任何一步。原因：`JME_JMR_RESULT_TTL_DAYS` 是 `JMRConfig` 追加字段，属于 AP-17 未批准范围；写死 30 天等同于自行补充架构决定；TTL 扫描若无配置开关即默认开启，与任务书 §4.5「配置缺失时不得意外开启新功能」冲突。

---

## 11. 代数及并发控制实现结果

**未实施**（阻断 B-3、B-4、B-8）。

- **代数**：`deterministic_id` 保留；`generation` 的初始值语义、比较规则、并发更新规则、低代数判定阈值在规格中缺失，按任务书 §4.3「必须先登记问题，不得自行发明规则」登记为待裁定，未实现。
- **并发**：现有 `TaskRegistry.create()`（`task_registry.py:90-105`，幂等 `noop=True`）与 `transition()`（`:236-250`，`RUNNING` 期间第二次 `start` 抛 `TaskStateError`）提供进程内单一写入者保护；`DerivedStore` 三态 upsert 未改动。跨进程并发、TTL 与审核并发、状态更新与审计一致性在规格中只有「各自短事务 + 全参数绑定」的原则性表述（`:387`），无代码级规则；且规格把串行化交给 `p1_tasks`，本任务书 §6 禁止安装或启用 `p1_tasks`、禁止修改 P1 治理模块。未新增锁、事务、版本比较或新运行时。

---

## 12. JMRConfig 实现结果

**未实施，按任务书 §4.5 明确停止。**

`jme/app/jmr/config.py:72-81` 保持 v1.2 §5 冻结契约的 10 字段与默认值，`from_env()`（`:106-124`）保持 10 个 `JME_JMR_*` 环境变量。未猜测、未追加、未改名、未改默认值。

停止依据：任务书 §4.5「如果无法找到 AP-17 的完整批准内容，不得猜测字段名称、类型、默认值或行为，应停止该部分开发并在报告中列明」——本文件 §5.2 即为该项列明。

---

## 13. 测试命令、退出码、测试结果

**本轮未执行任何 pytest、`scripts/run_tests.py`、JMR 动态验证、临时 SQLite 建库或数据库访问。** 任务书 §7 要求「开发完成后…提供独立测试 Agent 所需的测试清单」，而开发阶段已阻断，故无对应动态测试。测试清单见 §19。

本轮仅执行以下只读核验命令，全部 `EXIT=0`：

| # | 命令（在 `D:\JarvisAI` 或 `D:\JarvisAI\jme`） | 结果 |
|---|---|---|
| 1 | `git rev-parse HEAD` | `bd3361b987d9865f853fc61dfc10a0819d757499`，EXIT=0 |
| 2 | `git branch --show-current` | `main`，EXIT=0 |
| 3 | `git status --short \| wc -l` + 分类计数 | `245`；`51 M / 192 ?? / 2 D`，EXIT=0 |
| 4 | `sha256sum` 五个授权文件 + 三份冻结文件 | 见 §8，EXIT=0 |
| 5 | `grep -rn "AP-17" docs deliverables/reports \| wc -l` | `54` 处命中，零批准记录，EXIT=0 |
| 6 | `grep -rln "批准.*AP-17\|AP-17.*批准\|…"` | 4 个文件命中，均为「待批准 / 需确认 / 不擅自裁定」表述，EXIT=0 |
| 7 | `sed -n '305,320p' JMR-00-Baseline-Report.md` | 取得 §9.6「零裁定」原文，EXIT=0 |
| 8 | `sed -n '/^### 0.8/,/^## Part I/p' Consolidated-Report.md` | 取得三项负责人裁定原文，无 AP-17，EXIT=0 |
| 9 | `sed -n '183,205p' Task-Breakdown.md` | 取得 JMR-04 完整 15 字段条目，EXIT=0 |
| 10 | `sed -n '194p' Task-Breakdown.md` | 取得 12 个新键与默认值原文，EXIT=0 |
| 11 | `sed -n '381,390p;408,412p' Architecture-Design.md` | 取得 §3.5 TTL / 并发 / 并发上限原文，EXIT=0 |
| 12 | `sed -n '217p;232p;377p' Architecture-Design.md` | 取得三处【新增·待确认】/【新增·需批准】原文，EXIT=0 |
| 13 | `sed -n '106,130p'` 历史 v1.2 冻结版 | 取得 §5 冻结 API 契约 10 字段原文，EXIT=0 |
| 14 | `cat -n app/jmr/config.py` / `cat -n app/jmr/provenance.py` | 全文读取（124 / 109 行），EXIT=0 |
| 15 | `grep -rn "expires_at\|generation\|ttl\|list_expired\|max_concurrent" app/jmr/` | 仅 `query.py` / `records.py` 命中读取侧，写入侧零实现，EXIT=0 |
| 16 | `sed -n '90,120p;236,290p' app/governance/task_registry.py` | 取得 `create` 幂等与 `transition` 状态机证据，EXIT=0 |
| 17 | `grep -n "F-1\|AttributeError\|rule_of" CORE-REVIEW-02-Report.md` | 取得 P0 F-1 登记证据，EXIT=0 |
| 18 | `grep -n "WORDING_DIFF\|负责人裁定" CONFLICT-WRITE-02-Report.md` | 取得负责人单类别裁定证据，EXIT=0 |
| 19 | `date '+END=%Y-%m-%d %H:%M:%S %z'` | `2026-11-13 15:35:59 +0800`，EXIT=0 |

**未使用** `--noconftest` / `--confcutdir` / `-o addopts=` / `--collect-only` / `--trace-config` 中的任何一项；未修改 P0 门禁、conftest、pytest 插件或任何测试基础设施。

---

## 14. 未执行的测试及原因

| 项 | 状态 | 原因 |
|---|---|---|
| 全量回归 `scripts/run_tests.py` | **NOT RUN** | 本轮零代码改动，无回归对象；且开发阶段已阻断 |
| JMR 三个专项测试文件 | **NOT RUN** | 同上 |
| 临时 SQLite 隔离验证 | **NOT RUN** | 无实现可供验证 |
| Provenance / TTL / 代数 / 并发 16 项专项测试 | **NOT RUN** | 对应功能未实施（B-1~B-8）；清单已交 §19 供独立测试 Agent 在获批后执行 |
| 生产数据库任何操作 | **NOT RUN / 未授权** | 任务书 §6 禁止；负责人 UNBLOCK-01 §0.8 明确「暂不授权对真实生产数据库文件执行 SHA-256」 |

任务书 §7 要求的「如果 P0 Gate 拒绝测试，必须如实记录退出码和原因」本轮不适用：未发起任何测试，故无门禁退出码。

---

## 15. 未完成事项

| # | 事项 | 归属 |
|---|---|---|
| U-1 | AP-17 正式裁定（字段清单、类型、默认值、是否视为破坏 §5 冻结契约） | 负责人 |
| U-2 | TTL 配置载体裁定：外置 `JME_JMR_RESULT_TTL_DAYS` 还是写死 30 天；TTL 扫描默认开启/关闭 | 负责人 |
| U-3 | `generation` 完整语义：初始值、递增条件、比较规则、并发更新、低代数判定阈值 | 负责人 |
| U-4 | 并发控制代码级策略：跨进程并发、TTL 与审核并发、状态更新与审计一致性 | 负责人 |
| U-5 | JMR-04 是否仍需修改 `detectors.py`（`duplicate_class` / `claim_type`）；`claim_type` 的【新增·待确认】是否批准 | 负责人 |
| U-6 | Provenance 12 个新键的最终保留清单（`review` / `evidence` 的伪权威与日志泄露风险处置） | 负责人 |
| U-7 | 既有失败 `test_build_metadata_fixed_keys_and_extra` 的处置：追加键后由 T 所有者更新断言，需单独授权 | 负责人 + T 所有者 |
| U-8 | P0 F-1（`provenance.py:109` 非对象 JSON 崩溃）独立修复授权 | 负责人 |
| U-9 | 修复或说明 `JMR-01 = SKIPPED / NOT VERIFIED` 与 JMR-04 上游依赖「JMR-01」的关系 | 负责人 |
| U-10 | 阶段 C–I 全部实施（在 U-1~U-9 裁定后重启 JMR-04） | 后续开发任务 |

---

## 16. 风险登记

既有风险**一条未删、未弱化、未改状态**（RK-01、RK-P1-G/H/I/J/K、P2-4、JMR-R-01~07、JMR-01-UB-R-01~07、AP-01~17、R-17/R-18、U-01/02/03/05、N-01/N-02、F-1~F-9、G-1~G-5 均保持原登记）。本轮新增登记如下，仅登记不改状态：

| 编号 | 级别 | 事实 | 影响 | 是否本轮引入 | 是否阻断 JMR-04 | 建议 |
|---|---|---|---|---|---|---|
| JMR-04-R-01 | 高 | AP-17 从未批准，任务书却假定已批准（§5.2 八条证据） | 配置字段无合法依据；任何字段追加都可能破坏 §5 冻结契约 | 否（既有状态被任务书前提掩盖） | **是** | 负责人出具书面裁定；未批准前 `config.py` 零改动 |
| JMR-04-R-02 | 高 | TTL 规格绑定 `JME_JMR_RESULT_TTL_DAYS`，该字段属 AP-17 | TTL 无法按规格落地；写死默认值属越权补充架构 | 否 | **是** | 同 U-2 |
| JMR-04-R-03 | 中 | `generation` 规格只有一句「变更即递增」，无比较与并发规则 | 自行实现会发明规则，违反任务书 §4.3 | 否 | **是** | 同 U-3 |
| JMR-04-R-04 | 中 | 并发串行化规格依赖 `p1_tasks`，任务书 §6 禁止安装/启用 | 现有进程内保护可保留，新增显式并发处理无规格依据 | 否 | **是** | 同 U-4 |
| JMR-04-R-05 | 中 | JMR-04 拆解要求改 `detectors.py`，与已批准的 WORDING_DIFF 单类别裁定、`claim_type`【待确认】冲突 | 擅自改动可能破坏已交付分类链或未批准分类约束 | 否 | **是** | 同 U-5 |
| JMR-04-R-06 | 中 | `test_build_metadata_fixed_keys_and_extra` 已是既有失败；任务书禁止修改测试文件 | 追加键无法验证「没有新增失败」 | 否 | **是** | 同 U-7 |
| JMR-04-R-07 | 高（沿用 F-1） | `provenance.py:109` P0 未修，损坏行整体不可读 | 来源追溯与 TTL 扫描在损坏行存在时失效 | 否（已登记 F-1） | **是（前置）** | 同 U-8；`CORE-REVIEW-02` 已建议暂停下游工作 |
| JMR-04-R-08 | 低 | 本轮零代码改动，任务书 §9 的 11 项完成标准中「实现与规格一致」等项无法达成 | 任务整体未完成，需重启 | 本轮事实 | 否（结果而非原因） | 裁定后重启 JMR-04 |

---

## 17. 是否影响现有生产运行路径

**无影响。** 本轮未修改任何源代码、测试、配置、规格、门禁或数据库结构；五个授权文件前后 SHA-256 完全一致（§8）；未注册 HTTP 路由，未修改 `main.py` / `container.py`，未安装或启用 `p1_tasks`，未改变生产治理开关，未改变现有权限与审批策略。JMR 仍未被接入任何生产运行路径。

---

## 18. 是否访问真实生产数据库

**未访问。** 本轮未连接、未打开、未读取、未复制、未哈希、未修改 `jme/data/jme.db`、`jme/data/jme.db-shm`、`jme/data/jme.db-wal` 中的任何文件；未执行任何 SQL / DDL / 迁移 / schema 安装；未读取任何业务记录。所有证据来自 Git 元数据、Markdown 文档与 Python 源文件的只读检查。

负责人 UNBLOCK-01 §0.8 的「暂不授权对真实生产数据库文件执行 SHA-256」在本轮得到遵守，且本轮连文件级 `stat` 都未对这些文件执行。

---

## 19. 后续独立测试 Agent（T）测试清单

本轮不修改测试文件（任务书 §6），以下清单供 T 所有者在 U-1~U-9 裁定、JMR-04 重启实施后执行。全部必须使用隔离临时 SQLite 数据库，遵守现有 P0 门禁与统一入口 `scripts/run_tests.py`，不得使用 `--noconftest` 或降低断言。

| # | 测试项 | 可证伪判据（要点） |
|---|---|---|
| T-01 | Provenance 来源完整性 | 每条派生行 `metadata_json.source_memory_ids` 全部可反查 `memory_records.id`，`lineage.authority=="JME"` |
| T-02 | 来源 ID 异常处理 | 篡改 / 大小写不符 / 窗口外 id → `JMRProvenanceError` + DENIED 审计行确实存在 |
| T-03 | TTL 正常过期 | 构造超期行 → 扫描后 `status=VOID`，且记录可审计 |
| T-04 | TTL 重复执行幂等性 | 同一批超期行连扫两次，第二次 `changed==0`，无重复审计事件 |
| T-05 | 过期只 VOID 不 DELETE | 扫描前后派生表总行数相等；无 `DELETE FROM` 语句 |
| T-06 | `deterministic_id` 稳定性 | 相同 `(rule, sorted(ids), algorithm_version)` 恒同 id；不同输入不碰撞 |
| T-07 | upsert 三态兼容性 | 新建 / VOID 复活 / 非 VOID 跳过（`skipped_idempotent>0`）三态行为与既有测试一致 |
| T-08 | 代数更新一致性 | `generation` 递增与比较按裁定的规则；低代数行被正确识别 |
| T-09 | 重复写入 | 同一 `task_id` + 同一数据集连跑两次，派生表 / `memory_audit_logs` / `p1_task_events` 精确行数不变 |
| T-10 | 并发状态更新 | 同一 `task_id` 两个 `start`，第二个抛 `TaskStateError`；无重复 CREATE 事件 |
| T-11 | TTL 与审核并发 | 扫描置 VOID 与审核动作并发时不产生互相覆盖的状态，审计记录不丢失 |
| T-12 | 审计记录完整性 | `P1:JMR_*` 行数增量与预期一致，`detail_json` 含 `task_id` / `run_id` / `principal_id="svc:jmr"` / `trigger="JMR"`；如实标注「字段齐备 ≠ 不可伪造」 |
| T-13 | JMRConfig 默认值兼容 | 冻结 10 字段默认值不变；新增字段（如获批）在环境变量缺失时不意外开启新功能 |
| T-14 | WORDING_DIFF 原有功能回归 | 真实 `run()` 写入的 CONFLICT 行 `conflict_class=="WORDING_DIFF"`；`list_conflicts(conflict_class="WORDING_DIFF")` 命中真实写入行 |
| T-15 | 未批准分类不被生成 | `FACT_CONFLICT` / `TIME_UPDATE` / `INSUFFICIENT_INFO` 在检测器输出与数据库中零出现；历史未分类行不被回填 |
| T-16 | 原始记忆数据零修改 | 独立连接取 `run()` 前后 `ReadOnlyProjection.content_digest()` 与 `memory_records` 逐字内容，完全相等 |

附加要求：若 P0 Gate 拒绝测试，如实记录退出码与原因，不得宣称通过；`test_build_metadata_fixed_keys_and_extra` 当前为既有失败，须单独标注，不得归咎于 JMR-04。

---

## 20. 最终结论

### 20.1 结论

**`BLOCKED`**

依据：任务书 §2「如果权威规格、AP-17 批准记录或代码实际状态之间存在冲突，先记录并停止对应功能开发」；§4.5「如果无法找到 AP-17 的完整批准内容……应停止该部分开发并在报告中列明」；§8 阶段停止条件「发现 AP-17 授权内容不明确」「发现权威规格之间存在冲突」「发现需要访问生产数据库才能继续」。

本轮完成阶段 A（只读基线核验）与阶段 B（权威规格 / AP-17 核验），在阶段 C 判定存在 B-1~B-8 共 8 项阻断，其中 B-1 为决定性阻断点。阶段 D–I 未实施，零代码改动，零测试执行，零数据库访问。

**本结论不代表 JMR-04 功能已完成，不代表任何测试通过，不代表 JMR-01 状态改变（`SKIPPED / NOT VERIFIED` 保持不变），不代表 JarvisAI 2.0 P2 整体验收通过。**

### 20.2 需负责人裁定的最小清单

| # | 裁定事项 | 未裁定时的默认行为 |
|---|---|---|
| D-01 | **AP-17 是否批准**；若批准，给出完整字段清单、类型、默认值、环境变量名，并明确是否视为破坏 v1.2 §5 冻结契约 | `config.py` 保持冻结 10 字段，零改动 |
| D-02 | TTL 天数载体：`JME_JMR_RESULT_TTL_DAYS` 外置（需 D-01）还是写死；TTL 扫描默认开启还是需显式开关 | 不实现 TTL |
| D-03 | `generation` 完整规则（初始值 / 递增 / 比较 / 并发更新 / 低代数阈值） | 不实现代数 |
| D-04 | 并发控制代码级策略，明确在「禁止安装或启用 `p1_tasks`」前提下如何保证串行化 | 仅保留现有 `TaskRegistry` 进程内保护，不新增 |
| D-05 | JMR-04 是否仍需改 `detectors.py`；`claim_type`【新增·待确认】是否批准；`duplicate_class` 语义 | 不修改 `detectors.py`，WORDING_DIFF 链保持原状 |
| D-06 | Provenance 12 个新键最终保留清单；`review` / `evidence` 的伪权威与日志泄露处置 | 不追加任何键 |
| D-07 | 既有失败 `test_build_metadata_fixed_keys_and_extra` 由 T 所有者更新断言的单独授权 | 不修改测试文件 |
| D-08 | P0 F-1（`provenance.py:109`）独立修复授权与排期 | 不并入 JMR-04，保持已登记状态 |
| D-09 | JMR-04 上游依赖写作「JMR-01」与 JMR-01 已 SKIPPED 的关系如何处置 | 保持 `SKIPPED / NOT VERIFIED`，不恢复验收流程 |
| D-10 | 裁定后是否以新任务编号重启 JMR-04，或在本任务下追加授权 | 不自动重启 |

### 20.3 停止声明

本任务已按任务书 §11 立即停止：

- 未启动 JMR-05 / JMR-06 / JMR-07 / JMR-03 或任何其他后续任务；
- 未进行 HTTP / Container 集成，未新增路由；
- 未安装或启用 `p1_tasks`，未改变生产治理开关；
- 未执行 Git 提交、暂存、推送、重置、清理或回滚；
- 未清理或覆盖工作区任何既有未提交内容；
- 未修改测试文件、P0 门禁、公共测试配置、Authority-Spec 或历史 v1.2 冻结契约；
- 未宣布任何阶段验收通过。

等待项目负责人与 ChatGPT 对本报告及 §20.2 裁定清单进行独立审查。
