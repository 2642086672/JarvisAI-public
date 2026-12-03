# JarvisAI 2.0 · 研究执行摘要（给决策者看的一页版）

> 本文用直白语言回答任务书 §十一 的 10 个问题。所有结论仍按 `[源码证据]` / `[实测结果]` / `[项目文档]` / `[架构建议]` / `[未验证]` / `[风险]` 标注，**设计建议不是已实现的功能**。
> 详细依据：`JarvisAI-2.0-OpenSource-Research.md`、`JarvisAI-2.0-Three-Modules-Architecture.md`、`JarvisAI-2.0-Technology-Selection.md`、`JarvisAI-2.0-Implementation-Roadmap.md`，证据台账在 `_research/`。

---

## 1. JarvisAI 现在缺少什么能力？

分两层说，第二层比第一层更紧急。

**能力层**：现在是一个「记住 + 检索」的系统。记忆能提取、审核、去重、查冲突、走生命周期，但还不能回答「这个人跟那个项目什么关系」「这件事什么时候开始、什么时候不成立了」，也不会在没有对话时主动整理记忆，更不会主动提醒你。`[源码证据]` `jme/app/services/reflection/engine.py:103-238` 已有总结/冲突/合并三件套，`jme/app/services/hybrid_search_service.py:158-164` 已有加权 RRF 混合检索，但都只在被调用时工作，没有后台调度与结构化图谱。

**地基层（更重要）**：`[架构建议]` 独立架构审查裁决 **No-Go** —— 不是三大模块设计得不好，而是当前代码有四条前提没成立：

| # | 问题 | 证据 |
|---|---|---|
| B1 | 数据库迁移被全量阻断，服务处于 fail-closed，任何新阶段都跑不起来 | `jme/app/database/migrations.py:1-13`、`:728-753`；`jme/app/init_db.py:7-20` `sys.exit(2)`；`jme/app/main.py:30-53` |
| B2 | `memory_records` 有 3 个写入口，2 个绕过审批授权（直接创建、批量导入），不存在「唯一写入网关」 | `jme/app/api/routes/memories.py:111-116` → `memory_service.py:138-193`；`lifecycle.py:392-402` → `migration_service.py:424-446`；只有 `approval_service.py:247-389` 走授权 |
| B3 | 授权没有可信身份：`actor_label` 是未验证的客户端声明，授权状态恒为 `NOT_VERIFIED`，签名授权（003-C）未落地 | `approval_service.py:103-106`、`:391-404`；`migrations.py:427-487` 预留 grants/device_registry/secret_key_versions；认证仅共享 `api_token` |
| B4 | `assert_writable` 是凭证/PII 内容扫描，不是访问控制；不查身份、不覆盖 raw SQL 与新增表 | `jme/app/core/security_gate.py:198-224`；`models.py:246-248` |

另外两个事实：`[实测结果]` 工作区有 185 行未提交改动（44 修改 + 139 未跟踪 + 2 删除），HEAD 停在 JME-5，JME-6 与 P0 全系列成果都没提交；`[项目文档]` `README.md:30-32`「代码尚未开始」与 `docs/spec/01-项目总体架构设计.md:13`「不做向量检索与智能体」都已过时，但 `README.md:10` 又指定该 spec 为权威——规格与实现方向对不上。**这些比"缺图谱"更该先解决。**

---

## 2. 三大模块分别能解决什么问题？

`[架构建议]` 按独立审查收敛后的范围：

- **JKG 知识图谱**：把「记忆文本」升级为「人物 / 项目 / 事件 + 关系 + 来源」，每条事实能追到原始记忆。收敛后有两种做法：**方案 1（默认）不建图**，用现有 FTS5 + 标签表就够了；方案 2 只建 3 张表、3 类实体、4 种关系。完整版（10 类实体 / 双时间 / 版本链 / 7 张表）被审查判定为过度设计，建议砍掉。
- **JMR 自主反思**：在没有对话时，增量整理新增记忆，找重复、标冲突、提炼经验、生成修改建议，但**绝不直接改原始记忆**——建议必须经过现有审批流。
- **JPA 主动智能**：发现问题、生成提醒与建议。收敛后只做 **L0–L2**（被动响应 / 只读分析 / 建议卡片），L4「授权后执行」与 L5「受限自动执行」在 003-C 签名授权落地前不排期。

一句话：**先补地基，再谈智能**；三大模块都建立在「统一写入网关 + 可验证授权 + 可执行迁移」之上。

---

## 3. 哪些开源项目最值得借鉴？

`[源码证据]` 按模块排（取证时间 2026-11-12，认证 GitHub API）：

| 模块 | 首选参考 | 理由 | 次选 |
|---|---|---|---|
| JKG | **Graphiti**（v0.31.2 / Apache-2.0 / HEAD `ebef986a0b23`） | 双时间事实模型、Episode 来源追溯、实体消歧、`invalidated_edges`、RRF 混合检索，全部能在源码里定位 | Cognee（v1.6.7 / Apache-2.0），ECL 流水线与存储后端抽象 |
| JMR | **LangMem**（0.0.30 / MIT / HEAD `8620b986af5b`） | 91 个文件的纯 Python 库，核心正是「提取 / 比较更新 / 综合」的记忆更新判定算法，不自带第二套存储 | Letta（0.16.8 / Apache-2.0），只借 Memory Blocks 与 sleep-time 编排**概念** |
| JPA | **`n8n-io/nod`**（nod-v0.6.2 / Apache-2.0 / HEAD `f4fe0e317425`，**注意与同名 `MQ37/nod` 区分**），**但只借设计、不复制代码**（NOTICE 含 GPL-3.0 组件） | 「冻结动作快照 → 用户确认 → 可信 worker 执行一次 → 结果回注」全链路有源码与多语言评测，与现有 `ApprovalService` 逐条对应 | OpenClaw（v2026.11.3 / MIT / ≈13.5 GB），只借分级投递、静默令牌、队列并发、三层权限拆分 |

两个反直觉的源码结论：`[源码证据]` **OpenClaw 的独立 Heartbeat 轮询已经被废弃**（`docs/gateway/heartbeat.md:12-16` 写明改用普通自动化 job，调度在 `src/cron/`），任务书里要研究的「Heartbeat」在本仓库实际形态是 cron job + 30 分钟空闲检查；**Letta 的 main 分支已经没有源码**（只有 12 个元信息/政策文件，README 说明源码迁到 `letta-ai/letta-code`，V1 Python server 退役），完整实现只存在于 tag 0.16.8 与 archive 分支——sleep-time compute 确实在源码里（四代实现），但属于退役版本。

补充项目：只补 **WakeGate** 一个设计（索引 README.md:156，L0–L4 分级 + 冷却/小时日上限/被忽略退避/静默时段/dry-run/失败留痕），**只借设计不引入代码**；其余 400+ 论文与索引条目不扩展。`[项目文档]` `[风险]` Awesome Proactive Agent 索引仓库本身无 LICENSE、无 release，内容不可复制进商业项目。

---

## 4. 哪些技术可以直接复用？

分「现有 JME 直接复用」和「开源项目怎么复用」两件事，不能混。

**现有 JME 直接复用（`[源码证据]`，不需重写）**：`ReflectionEngine`（`reflection/engine.py:103-238`，含 LLM 失败降级 local、预算门禁）、`ApprovalService`（`approval_service.py:94-130`，原子审批 + UNKNOWN 恢复）、三张建议表 `memory_summaries` / `memory_corrections` / `memory_merges`（`models.py:158-215`）、`memory_audit_logs`、HMAC `content_fingerprint` + `decision_version`、`llm_budget_cny` + `auto_save_enabled=False`（`config.py:85-92`）、加权 RRF 混合检索（`hybrid_search_service.py:158-164`）、`/index/rebuild` 与 `/import/preview` 的 dry-run 范式。**这是本次研究最值钱的结论：JMR 不需要新建一套记忆系统。**

**开源项目怎么复用**：`[架构建议]` 主要复用**算法与数据结构**，不整体移植运行时。可借鉴的清单包括 Graphiti 的双时间字段与 Episode 来源链、LangMem 的「仅变化才写入 / 稳定 ID 幂等 / 删除默认关闭」更新策略与 `submit(after_seconds)` 后台触发、Letta 的 `sleeptime_agent_frequency` 频率门控 + `block_history` 版本快照 + Run/BillingContext 审计字段、Nod 的冻结快照确认流程与主动问题状态机、OpenClaw 的静默令牌与队列并发上限。

`[风险]` 「可以复用源代码」与「可以商业分发修改版本」必须以 `JarvisAI-2.0-OpenSource-Research.md` 的许可证对照表四象限结论为准。已完成的许可证审查给出可安全复用源码的两项：**LangMem（MIT）** 与 **Graphiti（Apache-2.0，需履行 §4 声明与 §3 专利条款）**；Cognee、Letta、OpenClaw、Nod 均为「有条件 / 不推荐整体复制」；Awesome 索引**无 LICENSE，禁止复制**。

`[风险]` **最高商业化风险**：Nod 的 `NOTICE:43-44`、`:93-97`、`:115-121` 明确声明 `phonemizer-worker.ts`（源自 Spellophone）与 `espeak-ng` 采用 **GPL-3.0-or-later**。闭源商业分发若带入这些组件会被要求开放整体源码。因此 JPA 虽然首选参考 Nod，结论是**一行源码都不复制，只按接口形态自行重写**。其他硬约束：Graphiti 依赖 `neo4j>=5.26.0`（`pyproject.toml:13-22`）；`Zep-CLA.md` 是**贡献者** CLA（不改变下游 Apache-2.0 授权、只在回贡献上游时需签署）；但 `telemetry.py:35-36` 的 PostHog 遥测**默认启用**，商业/私有化分发须设 `GRAPHITI_TELEMETRY_ENABLED=false` 或移除并披露数据处理。Cognee `NOTICE.md` 有归属要求、自带 `check_license_compatibility.py` 但 `REVIEWED` 为空、无静态依赖清单；Letta `TERMS.md` 是托管服务条款（不改变 Apache-2.0 代码许可），新方向 `letta-ai/letta-code` 为 Apache-2.0 但依赖未审；OpenClaw `THIRD_PARTY_NOTICES.md` 确实在 main 根目录，vendored 子目录 LICENSE 仍未清权。`[未验证]` 逐包依赖 SCA 未执行。

---

## 5. 哪些技术应该自主实现？

`[架构建议]` 三块开源项目都不提供、且 JarvisAI 必须自己写的：

1. **统一写入网关与写入口收编**：把直写与导入端点纳入审批，给 `memory_records` 加 `origin` / `origin_run_id`。
2. **可验证授权**：启用 `migrations.py:427-487` 预留的签名 grant（003-C），停止把 `actor_label` / `SERVER_ACTOR` / `required_grants_json` 当身份。
3. **任务级审计与成本治理**：补齐任务 ID / 模型 / 输入范围 / 输出 / 建议 / 结果 / 时间 / Token / 失败原因 9 项，加频率、批次、token 上限、模型白名单、预算熔断；开源侧两者都缺这块。
4. **增量调度与防循环**：watermark、`generation` 代数上限、单向 DAG、JME 侧真正的写串行化。
5. **防重复打扰**：冷却、小时/日上限、被忽略退避、静默时段、dry-run 上线期。
6. **SQLite 属性图（若选择建图）**：递归 CTE 限深、来源强制关联、冲突不自动裁决。

`[架构建议]` 明确不自主实现：第二套记忆系统、第二套向量库、独立消息队列、独立守护进程、L4/L5 自动执行（当前阶段）。

---

## 6. 是否需要引入新的数据库？

**不需要，`[架构建议]` 建议明确不引入。**

- `[源码证据]` 现有 Qdrant 是 `qdrant-client` 嵌入式本地文件模式（`jme/app/services/vector_store.py:76-98`、`container.py:29-39`），不是独立服务；FTS5 是 SQLite 内建虚表（`migrations.py:104-175`），共 20 张正式表、迁移 v1..v6。
- `[源码证据]` Graphiti 默认依赖 `neo4j>=5.26.0`（`pyproject.toml:13-22`），驱动目录含 neo4j / falkordb / kuzu / neptune；Cognee、Letta 也各自带存储栈。**引入任一个都等于引入第二套数据底座**，与任务书约束冲突。
- `[架构建议]` 若最终要建图，用同一 SQLite 文件内的关系表 + 递归 CTE（深度上限 2～3），或干脆用 FTS5 + 标签表。是否最终放弃图数据库，是需要用户拍板的事项。

---

## 7. 开发成本和复杂度如何？

`[架构建议]` 只能给相对复杂度，**不给人日与金额**——用户还没给排期、人力与预算量级，写死数字就是编造。

| 阶段 | 相对复杂度 | 说明 |
|---|---|---|
| P0 审批 + 4 项阻断闭合 | 中～高 | B1–B4 本身是生产代码改造，且需用户授权解除 `MigrationBlocked` |
| P1 统一基座 | 中 | 写入口收编、授权、审计、成本；回归测试是主要成本 |
| P2 JMR 最小闭环 | 中 | 主要复用现有 `ReflectionEngine` 与三张建议表，新增一张 run 表 |
| P3 JKG | 低～中，且可选 | 方案 1 零新表；方案 2 三张表 |
| P4 JPA L0–L2 | 中 | 任务表 + 状态机 + 冷却去重 + App 界面 |
| 原 P5 L4/L5 | 不排期 | 移到 003-C 与专项授权之后 |

`[风险]` 模型调用次数、token、存储增长、后台常驻开销目前**无实测**（未运行服务、未跑全量用例：`jme/.venv` 下 342 个用例只收集未执行）。P1 落地后应先在测试库测基线，再定默认频率与预算。

---

## 8. 推荐先做哪个模块？

`[架构建议]` **不是先做三大模块，而是先做 P0 + P1 地基**：

1. P0：用户与 ChatGPT 审批本套方案、规格二选一收敛、基线冻结、P0 安全验收放行、**4 项阻断闭合**。
2. P1：统一写入网关 / 可验证授权 / 审计总线 / 成本治理（只加派生表与只读视图，不改既有行为）。
3. 然后 **JMR**（P2）——复用现有反思引擎与建议表，投入最小、价值最直接、且不碰规格里最敏感的「图谱/智能体」红线。
4. 再 **JPA L0–L2**（P4）——只做只读分析与建议卡片，用户价值可见、无外部副作用。
5. **JKG 放最后，或按方案 1 直接不做**——它是审查认定最该砍掉的模块，砍掉后 JMR、JPA、统一网关仍完整成立。

---

## 9. 最大风险是什么？

`[风险]` 按优先级：

1. **前提不成立（审查 No-Go）**：迁移阻断、写入口不唯一、授权无可信身份、`assert_writable` 非访问控制。未闭合就开工，会在错误地基上堆三个模块。
2. **权威规格与实现冲突**：`README.md:10` 指定 `docs/spec` 为权威，而 spec 明令不做向量检索/智能体、不引入向量数据库、单向依赖；JME 整个后端与三大模块都是规格外产物。必须先由用户裁定「升版」或「废止」，不能悄悄默认。
3. **双底座未收敛**：App 的 `expo-sqlite` 与 JME 的独立 SQLite+FTS5+Qdrant 并存，谁是记忆权威数据源未定。
4. **基线不稳定**：185 行未提交改动、仅 4 次提交、JME-6 与 P0 成果全部未提交。
5. **P0 未验收 / 003-C 未落地**：含 `SENSITIVE_PII` 的候选一律被拒（`approval_service.py:190-194`），`AUTH_PASSED` 永不发出；v5 副本独立验证、一致性备份、事务性 DDL 等硬前置未完成。
6. **商业化依赖（最高风险是 Nod 的 GPL-3.0 组件）**：`NOTICE:43-44`、`:93-97`、`:115-121` 声明 Spellophone 衍生文件与 `espeak-ng` 为 GPL-3.0-or-later，闭源分发会触发整体源码开放义务；此外 Graphiti 的 `Zep-CLA.md` 与 PostHog 遥测、Cognee NOTICE 归属、Letta 商标条款、OpenClaw 第三方通知不全、Awesome 索引无 LICENSE。四象限结论以许可证对照表为准。
7. **把模型判断当安全边界**：Nod 用 LLM 判断确认意图，OpenClaw 的审批是宿主护栏；`[架构建议]` JarvisAI 必须改成「确定性规则（级别+动作+白名单）+ 人工审批」双闸门。

---

## 10. 下一阶段应该怎么做？

`[架构建议]` **停在这里，等审批，不自动进入开发。** 具体交给用户与 ChatGPT 的三件事：

1. 审五份报告 + 独立审查报告（`_research/Review-E-Independent-Architecture.md`），对 No-Go 的 4 项阻断给出处置意见。
2. 对第 11 节列出的人工决策项逐条拍板（规格二选一、双底座收敛、基线冻结、图数据库取舍、后台开关与预算、L4/L5 边界、成本账本口径、许可证接受度）。
3. 明确是否授权 P0 的生产代码改造（解封 `MigrationBlocked`、收编写入口、启用 003-C）。**没有这个授权，P1 一行代码都不该写。**

`[实测结果]` 本次任务已结束的部分：七仓库源码级研究、许可证审查、现有 JME 架构核对、三大模块边界与数据流、五份报告、独立架构审查。**未做**：修改生产代码、连接/修改生产数据库、运行迁移、启动服务、安装生产依赖、Git 写操作、任何 JKG/JMR/JPA 正式编码。`[未验证]` 项（各仓库运行时行为、全量测试执行、生产库实际版本、`letta-code` 当前形态、CDN 与精确 commit 的对应关系）已在各报告中逐条标注，没有用推测补齐。

---

## 11. 仍需人工决策的事项（最终决策权属于用户）

1. 记忆权威数据源：JME 独立服务 vs App `expo-sqlite`，以及权威规格二选一（升版 / 废止）。
2. `MigrationBlocked` 是否解除、由谁授权、何时解除。
3. 研究基线冻结方式（185 行未提交改动如何处理）。
4. P0 数据安全治理最终验收结论与放行时间；003-C 签名授权是否补齐。
5. 是否引入图数据库（默认不引入）；JKG 是走方案 1、方案 2，还是保留任务书要求的完整版。
6. JPA 是否接受收敛到 L0–L2；L4/L5 边界与白名单。
7. 后台反思/主动行为默认开关、频率、模型白名单、日/月预算上限。
8. 成本账本统一口径（App 侧 `docs/spec/06-成本控制系统设计.md` vs JME 侧 `llm_budget_cny`）。
9. 商业化路径与各开源项目许可证接受度（四象限结论）；**特别是 Nod 的 GPL-3.0 组件是「借鉴设计」还是「彻底排除」，以及是否补做逐包依赖 SCA**。
10. 是否进入下一阶段开发（本次结束即停）。
