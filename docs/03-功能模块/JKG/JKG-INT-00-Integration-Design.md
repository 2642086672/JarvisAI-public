# JKG-INT-00 · JKG 集成设计与分阶段计划

> 状态：**设计稿，待负责人决策；未写代码、未建表、未接线、未部署。**
> 基线：2026-11-20，`main` @ `d012230621c8ff10d571972eb99e03ad937d28f3`（`origin/main` 同）。
> 范围：JKG 集成设计、消费场景、生命周期对账、API、Schema 审批包、抽取方案、隐私与安全、前置修复、分阶段计划、开放决策、风险与不做清单。
> 冻结：MIGRATIONS v6；JME 唯一权威记忆库；JMR 不直接写权威记忆；不改核心写入门；actor 字符串不作为身份依据（`NOT_VERIFIED`）；JPA 本任务不做。
> 事实口径：所有“现状”以当前代码为准，附 `文件:行号`；只来自文档的断言标“仅文档/未核实”。文档与代码冲突时以代码为准。
> 证据标签：`[代码]` = 主 Agent/S8 直接读源码核对；`[S#交叉]` = 采用该子 Agent findings、未在本轮逐行重读；`[待核]` = 需实施前复核。未标标签的引用默认为 `[代码]` 或已在同段给出处。

## 0. 文档边界
- 只设计，不写代码、不建表、不接线、不部署；JPA 不做。
- 冻结：MIGRATIONS v6；JME 唯一权威；JMR 不直接写权威记忆；不改核心写入门；actor `NOT_VERIFIED`。
- 基线 `main @ d012230`；现状断言以代码为准，文档只作对照。

## 1. 现状核实
### 1.1 已实现、未接线
- `app/jkg` 9 个模块：`__init__`/`errors`/`models`/`normalization`/`query`/`repository`/`schema`/`serialization`/`service`。
- `main.py:14-32` 的 router 导入、`:93-201` 的注册、`container.py:12-292`、`api/routes/__init__.py:1-37`、`database/migrations.py:336-339`、`services/lifecycle_service.py` 均无 JKG 引用；`build_jkg_services`（`jkg/__init__.py:47-53`）仅测试调用（`test_jkg_core.py:188`）。
- 生产表未创建；唯一 DDL 执行者是 `tests/_fixtures/jkg_schema_factory.py:19-24`；无 `Base.metadata.create_all`。
### 1.2 公开接口
写服务 5 个：`upsert_node`（`service.py:151-211`）、`create_edge`（`:226-286`）、`add_edge_sources`（`:378-431`）、`sync_memory`（`:434-502`）、`reconcile`（`:504-528`）。
读服务 7 个：`get_node`（`query.py:87-98`）、`list_nodes`（`:100-147`）、`get_edge`（`:150-166`）、`list_edges`（`:168-258`）、`neighbors`（`:260-326`）、`trace_edge`（`:328-330`）、`integrity_report`（`:333-391`）。
所有公开方法先 `_require_schema`（`service.py:69-76`、`query.py:37-46`）；缺表抛 `JkgSchemaNotReadyError` 503 `jkg_schema_not_ready`（`errors.py:21-30`）。`JkgSchemaError` 不是 `JmeError`，只用于 DDL 白名单。
### 1.3 Schema/DDL
- 12 条 DDL（3 表 + 9 显式索引，`schema.py:33-94`）；`validate_statements` 只是前缀白名单（`:116-129`），不限制表名/列/单语句。
- `JKG_SCHEMA_VERSION_KEY`/`JKG_ENABLED_KEY` 只有常量（`:29-30`），无读写者；`JKG_ROLLBACK_PLAN` 只是文本（`:103-109`）。
- ORM 映射与 DDL 不等价：唯一索引/CHECK 只在 DDL；`models.py:29-92` 无 `__table_args__`/`UniqueConstraint`/`CheckConstraint`/`Index`；当前无 `create_all`。
- `present_jkg_tables`/`missing_jkg_tables` 只查表名，不查列/索引/版本键（`schema.py:132-154`）。
### 1.4 同步与读时有效性
- `sync_memory` 按状态失效/恢复 `jkg_edge_sources`、重算 `jkg_edges.status`；不碰 `jkg_nodes`，不检测内容修改（`service.py:434-502`）。
- `reconcile(limit)` 取 `ORDER BY memory_id ASC LIMIT limit`（`repository.py:233-240`），无游标/offset；超过 limit 的来源永远轮不到；逐 memory 提交，单条失败中止整趟（`service.py:504-528`）。
- 读时公式：source `invalidated_at IS NULL` 且 memory status ACTIVE/ARCHIVED；edge ACTIVE 且至少一有效来源（`serialization.py:45-99`、`normalization.py:44`）。读时足以隐藏已遗忘/已合并来源；不足以保证“曾被物化失效”的边自动恢复可见（公开生命周期下归档/恢复不产生失效，DELETED/MERGED 又不可恢复）、物化状态干净、合并产品出现。
- `list_nodes` 标注 `source_memory_status`/`source_memory_valid`，不隐藏（`query.py:100-147`、`serialization.py:18,39-41`）；`list_edges`/`neighbors` 默认 `valid_only=true`，`get_edge` 默认 false（`query.py:151,174,266`）。
- `_memory_statuses` 逐 id 去重循环（`query.py:65-70`），每个 id 经 `read_memory` 新开只读连接（`projection.py:329-330`、`:178-184`）；无批量 IN。
### 1.5 生命周期/审计事实
- 生产遗忘主路径走 `ForgetApprovalService.approve`（`forget_service.py:438-666`），审计 `FORGET_APPROVED`/`FORGET_EXECUTED`（`:595,636`）；另有 `MemoryService.delete` 写 `SOFT_DELETE`（`memory_service.py:468-500`，是否被路由/内部调用需确认）；`LifecycleService.forget` 未发现 HTTP 路由（`routes/lifecycle.py:503` 只调 `forget_preview`），只在测试/内部。
- 状态变更路径不止一处：archive/restore（`lifecycle_service.py:1457-1555`，ARCHIVE/RESTORE 审计）、merge（`:745-963` + `:1277-1374`，MERGE_SOURCE/MERGE_CONFIRM/AUTO_MERGE_*）、modification approve（`modification_service.py:612-831`，MODIFICATION_APPROVED + UPDATE；ARCHIVE/RESTORE kind 只写 UPDATE）、PATCH（`memory_service.py:33-39,374-393`，可 ACTIVE↔ARCHIVED；UPDATE 审计在 `:447-460`）、correction resolve（`lifecycle_service.py:513-626`，UPDATE）、auto-governance（`lifecycle_service.py:1376-1437`，AUTO_EXPIRE）。审计 action 不能作为统一事件名。
- 无事件总线/outbox/webhook；`AuditBus` 不被生命周期调用（`governance/audit_bus.py:42-93`；调用点只在 governance/JMR）；无后台线程/守护进程；JMR tick 只调度 `JMR_REFLECTION`（`jmr/service.py:95`、`scheduler_engine.py:1086-1090`），无通用 job 类型。
- `ReadOnlyProjection` 无批量 IN、无 `merged_into`/`forgotten_at`/`forget_reason`；每次调用新开 `mode=ro` 连接（`projection.py:45-49,64-67,312-330`）；看不到未提交值，但无跨调用快照。
- 节点 `status` 永不更新；节点只保留首次来源；`sync_memory` 不处理 node source（`service.py:449-502`）。
### 1.6 隐私/成本/审计现状
- `jme/app/jkg/` 对 `security_gate`/`sensitive`/`redact`/`AuditBus`/`logger` 引用为 0；`jkg_*` 不在 P1 写保护表（`p1_gate.py:133`）。
- `evaluate` 覆盖凭证/PII/注入，但不含 `personal_sensitivity` 六类；`assert_writable` 只拦精确凭证，不拦 PII/宽容密码；`classify_candidate.blocked` 只表示凭证。
- 服务端在线 LLM：候选提取、反思、概览增强、JMR 审核 MERGE；候选提取/反思用 `BudgetGuard`，概览增强**无成本治理**，反思发送原始正文，JMR 审核 MERGE 会触发反思外发；手机端 Chat/概览有独立 20 CNY `budgetGuard`。
### 1.7 测试/文档现状
- `test_jkg_core.py` 32 函数/35 例；B-3 新增 5；旧设计与报告写 30，已过期。
- 全量基线 1573 = 1546 + 19 + 5 + 3；新增 JKG 测试后为 1573+N；门禁 27/40 精确计数。`[S6交叉]`（报告口径，本轮未实跑）
- 默认 FastEmbed 缓存下实测常为 `1573 collected / 1572 passed / 1 skipped`（插件 exit 2）；设置 `FASTEMBED_CACHE_PATH=D:/JarvisAI/jme/data/models` 后为 `1573 passed / 0 skipped`。阶段验收必须写清用哪种配置。
- `JKG-AND-JPA.md` 基线 71311ed、称“JKG 零代码”，已过期；`JKG-CORE-01` 的“30 测试”“reconcile 所有来源”“jkg.enabled 逻辑停用”等表述与当前代码不一致，本文以代码为准。

## 2. 消费场景（候选，推荐顺序不拍板）
> 基于 S7 findings；5 个场景的 MVP **都不必须 LLM**。标注：读 API+已有图数据 / 必须先抽取回填 / 是否必须 LLM。

### 2.1 完整性/运维面板（A1，最先）
- 价值：看 schema 是否存在、节点/边/来源计数、孤立边、无效边、缺失/不合格来源、扫描截断；空图也有“未安装/空”的价值。
- 依赖：schema（阶段 1）、只读 API（阶段 2）；不需要抽取。
- 成本：`integrity_report` 扫描 `limit` 条边 + 逐来源状态读取；无 LLM。
- 风险：`truncated=len(edges)>=limit` 在恰好 limit 时误报；不检查节点来源；只读不触发 sync，不能当“已同步”证据；`jkg_*` 不在 P1 保护内。
- MVP：`GET /api/v1/jkg/status` 与 `GET /api/v1/jkg/integrity` 在缺表时都返回 **200** + `schema_ready=false` + `missing_tables`（路由先用 `present_jkg_tables`/`missing_jkg_tables` 探针，不能直接调 `integrity_report`，后者会先 503）；其余数据接口缺表 503。只显示 id/状态/计数，不显示正文。
- 代码入口：`query.py:333-391`、`schema.py:132-154`；新 `api/routes/jkg.py`；`app/(tabs)/memory.tsx:236-248` 或新 settings 页；`jmeClient.ts` 新方法。
- 数据流：客户端 → JKG API → `jkg_*` + `ReadOnlyProjection`；只读，不写权威。
- 标注：只需读 API（空图也可）；不需抽取；不需 LLM。

### 2.2 实体/关系浏览器（A2）
- 价值：按 PERSON/PROJECT/EVENT 列表，点进实体看 1 跳邻居/边/来源；调试抽取质量。
- 依赖：schema + 抽取/回填（才有内容）+ API；UI。
- 成本：`list_nodes(50)` 最坏 50 次来源读取；`neighbors(50)` 再逐邻居；N+1；无 LLM。
- 风险：节点永不隐藏（首来源失效仍列出）；节点只保留首来源、不更新名称/来源；别名不合并；四关系表达力有限；`MAX_SCAN` 截断。
- MVP：`GET /jkg/nodes`、`/nodes/{id}`、`/nodes/{id}/neighbors`、`/edges/{id}`；列表带来源有效徽标；详情按 predicate 分组；只读。
- 代码入口：`query.py:87-326`、`serialization.py:21-99`；`app/(tabs)/memory.tsx:315-377` 第三 tab 或 `app/entity/[id].tsx`；`jmeClient.ts` 新方法。
- 数据流：客户端 → JKG API → `jkg_*` + projection；只读。
- 标注：只需读 API+已有图数据；有内容必须先抽取/回填；MVP 不需 LLM。

### 2.3 人物/项目实体页（A3）
- 价值：单人/单项目一页：基本信息、参与项目/事件、相关人物、每条关系来源；可从记忆跳实体、再跳回记忆。
- 依赖：抽取质量 + API + UI；摘要可选 LLM。
- 成本：抽取/回填 + 查询；LLM 可选。
- 风险：单来源语义（首来源遗忘则标签失效）；别名/同名；正文暴露；陈旧。
- MVP：实体详情 + 来源记忆时间线 + 关系分组；不做 AI 摘要、不做推断。
- 代码入口：`query.py`、`app/(tabs)/memory.tsx`、`MemoryOverviewPanel.tsx`。
- 标注：必须先抽取/回填；MVP 不需 LLM；需 UI。

### 2.4 重复/冲突解释（A4，JMR 辅助）
- 价值：JMR 已有重复/冲突提案；图谱解释“为什么相关”（共享人/项目/事件），帮助合并/拒绝决策。
- 依赖：JMR 工作区 + JKG 共享实体 + 抽取；UI。
- 成本：读图；无 LLM。
- 风险：图不完整/误关系会误导合并；与 JMR 结论不一致；隐私。
- MVP：JMR 提案详情旁显示共享实体/关系；只读；不自动合并/不改提案。**现有查询服务没有按 memory_id 查实体/边的接口**；需新增 `GET /api/v1/jkg/evidence?memory_ids=` 或给 `list_edges` 加 `memory_id` 过滤，否则 A4 不能作为 MVP。
- 代码入口：`src/features/jmr/JmrWorkspace.tsx:95`；`jmr/query.py`；新增 `JkgQueryService.evidence_for_memories`（待实现）。
- 标注：必须先抽取/回填；MVP 不需 LLM；需 UI。

### 2.5 检索/聊天增强（A5，最后）
- 价值：问“和 X 项目/某人相关的事”时，用实体/1 跳邻居补召回；可作聊天引用来源。
- 依赖：schema+抽取+API+客户端 `MemoryRetrievalService`；可选 `/memories/context` 不改。
- 成本：每次 1–N 次 JKG 读；客户端合并无额外 LLM；聊天 token 成本增加；需监控。
- 风险：陈旧/误关系污染上下文；隐私；延迟；注入；跨模块耦合；JME 核心不得 import JKG（组合根 adapter 见 D21）。
- MVP：客户端在 `/memories/context` 之外，用查询实体名调 `/jkg/nodes?q=`，取 1 跳来源 id，再走现有记忆读取/裁剪；默认关闭；失败静默回退；不自动改 prompt 结构。
- 代码入口：`src/services/jme/memoryRetrievalService.ts:235-256,273-324`；`memoryContextBuilder.ts:97-159`；`jme/app/api/routes/context.py:35-48`；`hybrid_search_service.py:50`；`chatEngine.ts:280-306`。
- 标注：必须先抽取/回填；MVP 不需 LLM；不必须 UI（聊天内）。

### 2.6 推荐顺序（S7，建议非决定）
> 场景与前端挂载点行号主要来自 S7 `[S7交叉]`；主 Agent 已抽查 5 条 S5 复核，未逐行重读全部前端。
1) A1 运维面板（零抽取、零 LLM、先验证 schema/API）；2) A2 实体/关系浏览器（空态优先，先解决 N+1）；3) 规则抽取先干跑（C3 内存预览，人工确认高置信度再写）；4) A3 实体页（数据可用后）；5) A5 聊天增强（默认关闭，监控延迟/预算）；6) LLM 抽取/解释最后（隐私/预算/审计/候选都就绪后）。
- 理由：窄 schema 下规则最贴合；LLM 输出大部分会被 4 关系丢弃；聊天是最敏感路径，错误关系伤害最大。
- 不拍板：场景取舍、是否上线、是否用 LLM 由负责人决定。

## 3. 生命周期对账方案
### 3.1 事件覆盖矩阵
| 事件 | 生产入口/审计 | 状态结果 | JKG 读时 | 写时对账 |
|---|---|---|---|---|
| 遗忘（批准链） | `ForgetApprovalService.approve`（FORGET_APPROVED/EXECUTED，`forget_service.py:438-666`） | DELETED 终态 | 隐藏 | `sync_memory` 失效来源/边 |
| 遗忘（SOFT_DELETE，若可达） | `MemoryService.delete`（`memory_service.py:468-500`，SOFT_DELETE） | DELETED | 隐藏 | 同遗忘；需确认该入口是否被路由/内部调用 |
| 归档（服务） | `LifecycleService.archive`（ARCHIVE，`:1457-1518`） | ARCHIVED | 仍有效 | 无需动作；若产品决定隐藏，查询过滤 |
| 归档（PATCH 状态迁移） | PATCH `ACTIVE→ARCHIVED`（`memory_service.py:33-39,374-393`，UPDATE 审计） | ARCHIVED | 仍有效 | 同归档；不是“内容修改” |
| 归档（modification kind） | `modification approve` 的 ARCHIVE kind（`modification_service.py:750-766`） | ARCHIVED | 仍有效 | 同归档 |
| 恢复 | `LifecycleService.restore`（RESTORE，`:1520-1555`）/ PATCH `ARCHIVED→ACTIVE` | ACTIVE | 仍有效 | 无需动作（DELETED/MERGED 不可恢复） |
| 过期归档 | `auto_archive_expired`（AUTO_EXPIRE，`:1376-1437`）/ expiry review | ARCHIVED | 仍有效 | 同归档 |
| 合并 | `confirm_merge`（MERGE_SOURCE/MERGE_CONFIRM，`:745-963`） | 原行 MERGED，产品 ACTIVE | 原行隐藏；产品不会自动出现 | 原行 sync；产品重抽取（见 3.5） |
| 内容修改 | modification UPDATE（`modification_service.py:750-831`）/ PATCH content / correction resolve（`lifecycle_service.py:513-626`） | 状态不变，content/summary 变 | **看不出** | 必须重抽取/失效旧事实 |
| 拒绝修改/合并 | `reject` / `reject_merge` | 不变 | 无影响 | 无 |
### 3.2 四种触发方式比较
| 方式 | 现状 | 优点 | 限制 |
|---|---|---|---|
| 读时 | 已实现 | 实时、无事件丢失 | 只隐藏；不清 `invalidated_at`/`edge.status`；N+1；无 `merged_into` |
| 事件驱动 | 无总线；audit log 存在但投影不暴露 | 及时、可审计 | 需要新增只读 audit feed 或状态扫描；action 名不统一；审计 detail 可能含正文 |
| 调度拉取 | JMR tick 只支持 JMR_REFLECTION | 单趟、可重入 | 无通用 job；JKG 缺表会使 tick 失败；JMR↔JKG 耦合；无游标；同步 HTTP 默认 300s `[S2交叉]` |
| 手动 | `reconcile` 存在但无入口 | 简单、可控 | 依赖人工；无游标/部分提交；不适合持续正确性 |
### 3.3 推荐（不替负责人拍板）
- 以读时为正确性下限；写时 sync 只做物化/审计，不作为唯一防线。
- 阶段 3 新增 JKG 自有消费者：优先“状态快照 + 审计游标”：
  - 扫描 `jkg_edge_sources` 的 distinct memory_id（游标/分页），读 JME status；
  - 若新增只读 audit feed，按 `created_at+id` 游标处理 FORGET/UPDATE/MERGE_CONFIRM 等；未知 action 也调用 `sync_memory`（安全幂等）；
  - UPDATE/MERGE_CONFIRM 触发重抽取；MERGE_SOURCE 只失效原行。
- 不把 JMR tick 当通用调度器；如需宿主定时器，单独 JKG 维护入口/CLI。
- `reconcile` 必须加 after_id 游标或分页；单条失败不中止整趟（记录错误、继续）。
- 归档/恢复不需要 sync（ARCHIVED 仍有效）；不要沿用“归档后必须 sync”的错误前提。
- 节点不隐藏；消费方用 `source_memory_valid`；是否物化节点失效是产品决策。
### 3.4 纠偏：归档/恢复不需要写时 sync
- `archive` 只改 `memory_records.status` 为 `ARCHIVED`（`lifecycle_service.py:1457-1518`），另写 `memory_archive_records`、`ARCHIVE` 审计并移除向量；**不碰 `jkg_*`**（不写 `invalidated_at`，不改 `jkg_edges.status`）。`ARCHIVED ∈ VALID_SOURCE_STATUSES`（`normalization.py:44`），所以读时仍有效。
- `restore` 只做 `ARCHIVED→ACTIVE`（`:1520-1555`）；`DELETED`/`MERGED` 是终态，无恢复入口。因此“归档→恢复需要 sync 才能恢复可见性”不成立；`sync_memory` 的自动恢复分支在公开生命周期下基本不可达（仅外部改库/导入同 id 可触发）。`create_edge`/`add_edge_sources` 的 `_is_auto_reason` 恢复分支（`service.py:353-359,414-419`）同样基本不可达；不要以为“重新 upsert 就能恢复 DELETED 来源”。
- 设计不得把“归档后必须 sync”作为前提；若产品要隐藏 ARCHIVED，应在查询层过滤，而不是把它当失效来源。

### 3.5 修改/合并的额外要求
- 修改：状态不变，`sync_memory` 无效；必须有 `UPDATE` 触发的重抽取。旧事实的清除需要“按来源失效旧事实”或 generation/rebuild；当前没有 API，需设计。
- 合并：投影无 `merged_into`；不能自动把旧边重指到产品。产品在 `memory_records.metadata_json.merged_from` 记录来源 id（`lifecycle_service.py:892-898`、`:1304-1311`），且投影列含 `metadata_json`（`projection.py:45-49`）；JKG 只读该 metadata 找到产品，再重抽取。审计只做触发/游标，不解析审计 detail（detail 可能含正文）。
- 人工失效当前无写入口；不要依赖“人工失效永久保留”。
- 幂等：`sync_memory` 幂等；重抽取按 (type,key)/(triple)/(edge,memory) upsert 幂等；但旧事实不会自动消失，需要显式失效/重建。事件重复安全。

## 4. API 设计
### 4.1 路由（只读为主）
| 方法 | 路径 | 作用 | 备注 |
|---|---|---|---|
| GET | `/api/v1/jkg/status` | schema ready/version、计数 | 可选；token |
| GET | `/api/v1/jkg/nodes` | 实体列表 | `entity_type`、`q`、`page/page_size` |
| GET | `/api/v1/jkg/nodes/{node_id}` | 实体详情 | 含来源状态标注 |
| GET | `/api/v1/jkg/nodes/{node_id}/neighbors` | 1 跳邻居 | `direction`、`predicate`、`valid_only` |
| GET | `/api/v1/jkg/edges` | 边列表 | `node_id`、`predicate`、`direction`、`valid_only` |
| GET | `/api/v1/jkg/edges/{edge_id}` | 边详情/来源链 | `include_invalid` |
| GET | `/api/v1/jkg/evidence?memory_ids=` | 给定记忆 id 返回相关实体/边/来源状态 | A4 需要；现有查询服务无此过滤，需新增只读 helper |
| GET | `/api/v1/jkg/integrity` | 完整性诊断 | admin/诊断；`limit`；缺表 200 + schema_ready=false |
| POST | `/api/v1/jkg/reconcile` | 手动对账 | admin；`dry_run`；**阶段 3 单独装配维护入口**，不复用阶段 2 的 query-only Container 属性 |
不向客户端开放节点/边写；抽取 worker 内部写；写服务不装配到 Container。
### 4.2 鉴权与身份
- 所有路由（除可选 `/health` 风格）用 router 级 `X-API-Token`；沿用 `TokenAuth`。
- 读接口不接收 `actor`；维护接口不把 `actor` 当身份；响应/审计标 `NOT_VERIFIED`。
- 共享 token 不能证明人；无角色/租户/按设备吊销；读接口无审计/限流；默认只绑回环。
### 4.3 分页/envelope
- HTTP `page/page_size`（默认 20，上限 100）映射 JKG `limit/offset`（默认 50，上限 100）；offset 只由 page 推导，避免两套分页混用。
- 列表 `data` + `meta`；单对象 `data`；错误 `{"error":{code,message,details}}`。
- `list_edges(valid_only=true)` 可能 `total=None`；`PageMeta.total:int` 不能表达（`schemas/common.py:11-15` `[S4交叉]`）。选项：
  1) 自定义 `JkgListEnvelope`，`total: Optional[int]` + `candidate_total` + `scanned` + `truncated`；推荐。
  2) 用 `candidate_total` 当 `total`，另带 `truncated`；会误导。
  3) 强制全表扫描；不可接受（`MAX_SCAN=1000`）。
- 分页上限 100 与 JKG `MAX_PAGE_SIZE` 一致；`offset` 非负但无上限，服务层仍受 `MAX_SCAN` 限制。
### 4.4 标注 vs 过滤
- nodes：默认返回，带 `source_memory_status`/`source_memory_valid`；不隐藏（B-3 契约）。是否在产品层隐藏是决策。
- edges/neighbors：默认 `valid_only=true`；`include_invalid=true` 返回全部并带 `is_valid`；仅诊断。
- `get_edge` 默认 `valid_only=false` 与列表默认不一致；建议统一为 `include_invalid=false`（即默认 valid_only=true）或明确文档化；open decision。
- `total` 语义：nodes 的 total 是全部匹配（含失效来源）；edges valid_only 的 total 只统计已扫描到的有效边（可能 null/truncated）；文档必须写清。
### 4.5 错误码
- `/status` 与 `/integrity` 是探针型接口：表未安装时返回 **200** + `schema_ready=false` + `missing_tables`，不抛 503；路由必须先探针，不能直接调 `integrity_report`（它先 `_require_schema` 会 503）。
- 其余数据接口（nodes/edges/neighbors）缺表抛 503 `jkg_schema_not_ready`（沿用 JKG；与 JMR `p1_schema_missing` 409 不同；需负责人确认）。
- 404 `not_found`：节点/边不存在；`valid_only=true` 且无有效来源；语义是“没有有效事实”，不是 409。
- 422 `validation_error`：分页/枚举/参数；沿用 `JmeError`。
- 409：仅当维护对账并发冲突需要；默认不引入。
- 不用 `HTTPException`（governance 的 `{"detail":...}` 是反例）；不用 500 兜底业务错误。
### 4.6 Container/启动（仅在 D21 方案 A 批准后）
- 新增 `_jkg_query`（`init=False`）+ lazy property，返回 `JkgQueryService(self.manager)`；构造不连库、不建表。
- 不装配 `JkgService` 写服务；不装配抽取 worker。
- `create_app` 不访问该属性；保持零连接 G-2；不新增启动安装/后台线程。
- 最小接线：`api/routes/jkg.py`（新）、`routes/__init__.py`、`main.py`、`container.py`；无 migration。核心 JME 服务/仓储/模型不得 import JKG；若 D21 选方案 B，本节改为独立服务。
### 4.7 安全边界
- 读接口会暴露实体名/关系/来源 memory id；不含正文。若实体名本身敏感（人名/项目），仍可能泄露；PII 策略必须先于入图。
- 共享 token 泄露 = 全图可读；无读审计；不能宣称人员身份。
- CORS 默认关闭；远程绑定需显式 `JME_ALLOW_REMOTE`/LAN；不要把 JKG 路由加到无鉴权 `/health`。
### 4.8 依赖边界裁定（需负责人确认）
- Authority Spec §12 的“JME 不得 import JKG”若按字面理解，`main.py`/`container.py` 导入 JKG 路由/查询服务即违规；但现有 `container.py` 已导入 JMR 服务（`jmr_query_service`/`jmr_service`/`jmr_scheduler`），说明“不得 import”在本仓库的实际口径是**核心 JME 领域/服务/仓储不得依赖派生模块**，组合根（`main.py`/`container.py`）与专用 adapter 可以装配。
- 方案 A（推荐，需批准）：JKG 路由/Container 作为**adapter**放在 JME 组合根；核心 `app/services`、`app/repositories`、`app/models`、`app/api/routes/memories.py` 等不得 import JKG；新增依赖只允许 `main.py`/`container.py`/`api/routes/jkg.py`。这与 JMR 现有装配方式一致。
- 方案 B（严格字面冻结）：JKG API 移出 JME 进程，独立只读服务/进程，通过 HTTP 或 IPC 访问；JME 完全不 import JKG。代价：部署/鉴权/只读连接/监控都要新增，且需要负责人批准新进程。
- 在负责人选定前，阶段 2 不得写代码；若选 A，必须在设计/审计记录中明确“组合根 adapter 豁免”；若选 B，删除 §4.6 的 Container/路由接线，改为独立服务设计。


## 5. Schema 审批包
### 5.1 表/DDL（未执行）
- `jkg_nodes`：`node_id` PK、`entity_type` CHECK PERSON/PROJECT/EVENT、`name`、`canonical_name`、`normalized_key`、`source_memory_id` FK CASCADE、`status`、`generation`、`metadata_json`、`created_at`、`updated_at`；唯一 `(entity_type, normalized_key)`。
- `jkg_edges`：`edge_id` PK、`predicate` CHECK 四关系、`subject_id`/`object_id` FK CASCADE、`status`、`generation`、`confidence` CHECK 0..1、`metadata_json`、`recorded_at`、`updated_at`；唯一 `(subject_id, predicate, object_id)`；`subject_id <> object_id`。
- `jkg_edge_sources`：`source_id` PK、`edge_id` FK CASCADE、`memory_id` FK CASCADE、`created_at`、`invalidated_at`、`invalidation_reason`；唯一 `(edge_id, memory_id)`。
- 9 个显式索引 + 3 个 TEXT PK 自动索引；空库约 64–72 KiB；典型 10k 边约 12–13 MiB；metadata 16 KiB 可放大到百 MiB；只增不减；WAL 写放大；无 VACUUM。`[S3交叉]`（静态估算，未测生产库）
### 5.2 与 Authority Spec 的差异（需批准）
| 差异 | 规格 | 实现 | 理由/影响 |
|---|---|---|---|
| 节点显示/标准化 | 规格只有 `name`/`normalized_key` | 加 `canonical_name` | 保留大小写显示；去重仍用 normalized_key |
| 元数据 | 规格无 | `metadata_json` ≤16 KiB | 扩展性；体积风险 |
| 更新时间 | 规格无 | `updated_at` | 物化同步/审计；增加写放大 |
| 来源失效 | 规格无 | `invalidated_at`/`invalidation_reason` | 可审计失效；`MEMORY_` 自动原因 |
| 枚举值 | Person/Project/Event | PERSON/PROJECT/EVENT | 代码/DDL/测试已用大写；需映射 |
| 节点来源 | 规格 `source_memory_id` | 同 | 单来源；节点不随边多来源更新 |
### 5.3 安装方式
- 新增独立 `jme/scripts/upgrade_to_jkg.py`（当前不存在），只读 `JKG_SCHEMA_STATEMENTS`；显式 `BEGIN IMMEDIATE`（参照 `upgrade_to_v6.py:260-289`），DDL 对象名 allowlist 只允许 `jkg_*` 表/索引，另允许**一条参数化 `INSERT ... ON CONFLICT` 写 `system_settings('jkg.schema_version','1')`**；单事务，失败 `rollback`；不接 `MIGRATIONS`、不启动安装、不首次 API 惰性建表。
- 安装器写 `jkg.schema_version='1'`；`jkg.enabled` 要么实现读取方，要么删除/定义为运维停消费者（当前无读取方）。
- 安装器后检：3 表 + 9 索引 + 列/类型、`PRAGMA foreign_key_check`、`PRAGMA integrity_check`、`memory_records`/`memory_candidates` 行数/摘要不变。
- `_require_schema` 只查表名；半成品（表在、索引缺）会放行。安装器后检必须补；是否增强 `_require_schema` 是后续代码变更。
### 5.4 真实库前置
1. 停写（停 JME 服务和所有持有 `jme.db` 的进程）；确认无 WAL 写入者。
2. 备份三件套离线复制 + SHA-256，或 `create_backup` 在线单文件；做一次恢复演练。
3. `mode=ro` 预检（不要用应用 `DatabaseManager`，其连接监听在 `connection.py:19-26` 会执行 `PRAGMA journal_mode=WAL`）：`schema_migrations` 最大 6、无 `jkg_*`、`PRAGMA integrity_check`、记忆行数/摘要。
4. 显式事务安装；失败回滚；半成品检测/修复。
5. 安装后检查（5.3）。
6. 人类执行；共享 token/actor 不是批准身份；`NOT_VERIFIED`。
### 5.5 回滚
- 禁止 DROP；逻辑停用当前**无效**（`jkg.enabled` 无读取方）；物理恢复整库会丢失 (T0,T1] 的 JME 写入（`restore_backup` `app/database/backup.py:128-180`，整库替换）；必须先明确接受或实现真正的逻辑停用。
- `verify_backup` 只要求 `REQUIRED_TABLES` 5 张核心表（`backup.py:13-19,38-53`），不验证 JKG；不要用它证明 JKG schema 完整。`[S3交叉]`
### 5.6 测试库验证
- `tests/_fixtures/jkg_schema_factory.py` 只对 `manager` tmp 库执行 `validate_statements()` 的 DDL；不调用 MigrationRunner；不写版本键。
- 测试需覆盖：DDL 白名单/对象名、重复执行、半建表检测、失败回滚、3 表+9 索引、`memory_records` 不变、`foreign_key_check`。
- 不把新测试加入 `test_startup_safety.py`（精确 27）；不新建 remediation 文件凑 40。
### 5.7 批准清单
- [ ] 三表字段/类型/CHECK/FK/CASCADE。
- [ ] 9 个显式索引 + 3 个 PK 自动索引。
- [ ] 扩展字段（canonical/metadata/updated/invalidated）。
- [ ] `PERSON/PROJECT/EVENT` 大写映射。
- [ ] 独立版本线，不新增 v7。
- [ ] 安装触发/显式事务/对象 allowlist。
- [ ] 版本键/启停键是否落地；安装器 allowlist 允许一条参数化 `system_settings(jkg.schema_version)` 写入。
- [ ] 备份/恢复演练/回滚数据损失窗口。
- [ ] 执行窗口/责任人/验收人。
- [ ] 权限/磁盘/备份目标可写（本次 NOT_VERIFIED）。
- [ ] 测试策略（tmp 库、27/40、skip）。
- [ ] D16：JKG 是否通过 `AuditBus` 写 `memory_audit_logs`（新增 JME 审计表写入路径，需单独批准）。

## 6. 抽取方案
- 来源只允许已存在的 ACTIVE/ARCHIVED `memory_records`；候选未批准不得作来源；`jkg_edge_sources.memory_id` FK。
- 隐私门（S5/S7 关键事实 `[S5/S7交叉]`）：`evaluate` 覆盖凭证/PII/注入，但**不含** `personal_sensitivity` 六类（健康/住址/财务/性取向/宗教/政治）；`assert_writable` 只拦精确凭证，不拦 PII，也不含宽容密码/验证码；`classify_candidate` 的 `blocked` 只表示凭证。因此 JKG 必须组合：`evaluate`（凭证/PII/注入）+ `core.personal_sensitivity.categories`（六类）+ `assert_writable`（嵌套 metadata/在线密钥）。仅用 `evaluate` 会把“薪资/健康/住址”判为 PUBLIC/ALLOW；仅用 `assert_writable` 会漏 PII。
- 可复用函数：`core/sensitive.py:177` `credential_categories`、`:191` `pii_categories`、`core/personal_sensitivity.categories`；`memory_overview.sensitivity_reasons`（`:115-139`）与 `memory_context.exclusion_reasons`（`:324-333`）是现有组合先例。`evaluate` 是 JMR 模块，JKG 调用会形成 JKG→JMR 依赖，需批准；更干净的是把同一判定组合放在 core 复用（不改核心门，只读调用）。
- “已批准记忆”不等于隐私已验证：`memory_records` 无持久化敏感标签；直接创建/纠正/合并只过凭证门（`memory_service.py:241-248`、`lifecycle_service.py:606-626`、`:881-902`）；JMR 审核桥也重新评估（`bridge.py:365-406`）。JKG 必须每次进图前复检。
- 规则/离线/LLM 比较：
  - 规则：确定性、零成本、可解释；召回低；适合首期实体/关系（PERSON/PROJECT/EVENT + 四关系）。
  - 离线模型：需要新依赖/许可/模型缓存；当前没有；不作为首期。
  - LLM：召回高、成本/隐私/幻觉/注入风险；必须预算、`exact_tokens`、`wrap_untrusted`/`build_prompt_segments`、`redact_for_log`、JSON schema、来源证据、人工确认；LLM 前必须解决 N-1/N-4。
- 现有在线 LLM 链（S5/S5b 已核）：
  - `ExtractionEngine` 用 `BudgetGuard`（`extraction/engine.py:82-94,357-390`）；默认 `llm_budget_cny=0` 时不封顶，属“部分受治理”。
  - `ReflectionEngine` 由 Container 注入 `BudgetGuard`（`container.py:138-151`；`reflection/engine.py:83-98`）；同样默认 0 不封顶；实际发送原始正文。
  - `MemoryOverviewEnricher` 直接 `build_provider` + provider（`memory_overview_enricher.py:27,190`），**没有 BudgetGuard**；`memory_overview.py:365` 直接调用 enricher；**唯一完全未治理的服务端模型调用**。
  - JMR 自身无在线模型；JMR 审核批准 MERGE 会经 `LifecycleService.confirm_merge` 触发反思 LLM，只有 `BudgetGuard`，无 `CostGovernance` 预留。
  - JMR 走 `CostGovernance`/旧 `CostGovernor`，但 N-1 使容器路径 task/token/call/rate 为 0，默认 OBSERVE；token 结算为 0。
  - Chat 客户端有 `budgetGuard`（`src/services/budget/`，20 CNY `[S5b/S7交叉]`），服务端不代调模型；手机概览组织一次预留可发两次调用（截断重试），结算覆盖未实测 `[待核]`。
- 抽取候选/审批：三表无候选表；选项：第 4 表 / `status=PENDING` / 只在内存候选；需负责人批准。不得直接写 `memory_records`/`memory_candidates`；建议/候选走现有审批。
- 抽取幂等：upsert 去重；旧事实不会自动消失；修改/合并需按来源失效旧事实或 generation/rebuild。

## 7. 隐私与安全
- 凭证：任何抽取/LLM 前 `scan`/`evaluate` + `assert_writable`；DENY 不写图、不写日志；`evaluate` 生产调用未传 `exact_tokens`/`original_text`（N-4），JKG 若复用必须显式传，否则在线密钥/脱敏前原文漏检。注意 JMR 宽容规则的误报面较宽（复审 N-3：19 条普通技术文本如“密码 hash 使用 bcrypt”也会 DENY）；JKG 若把整段记忆/实体名直接送入，会漏抽合法内容，需评估/记录，不能把“宁可多拦”当成零成本。
- PII/个人敏感：默认不自动抽取；必须补 `personal_sensitivity` 六类；用户显式确认后再入图；图上只返回实体/关系/来源 id，不返回正文。
- 遗忘：读时隐藏；边默认 valid_only；节点标注不隐藏；写时 sync 清物化状态。
- 归档：ARCHIVED 仍有效；是否展示由产品决定；不把它误判为遗忘。
- 合并：原行 MERGED 失效；产品重抽取；不把 `merged_into` 当来源。
- 修改：状态不变，必须重抽取/旧事实失效；否则图谱陈旧。
- 日志：JME 全局异常处理 `logger.exception` 未脱敏；遗忘 `reason` 原样入日志/审计；`MemoryService` UPDATE 审计存正文前缀（≤120）/完整 summary/metadata；`TokenRedactingFilter` 只处理 api_token 且对子 logger 传播无效；`redact_for_log`/`audit_detail`/`wrap_untrusted`/`build_prompt_segments` 无生产调用方（B-2）。JKG 新增日志只记 id/计数/类别/错误码；不复用 `_snapshot` 正文模式；异常只记类型/错误码。
- 审计：`memory_audit_logs` 是唯一审计载体；JKG 当前无审计、`jkg_*` 不在 P1 保护表；新增审计 detail 不含正文；`AuditBus.record` 的 `extra` 原样写入，需白名单；actor 列在生命周期路径可由客户端写、在 merge/modification 路径写服务端常量，统一 `NOT_VERIFIED`。JKG 若用 `AuditBus` 写 `memory_audit_logs`，属于写 JME 审计表（不是权威记忆），需负责人批准；否则只能进程日志，不满足“可审计”。
- 身份：共享 `X-API-Token`；不能证明人；不做租户/角色；读接口无限流/读审计。
- 数据外发：服务端唯一 HTTP 客户端 `OpenAICompatibleProvider.complete`；候选提取 prompt 经 `redact`；反思引擎发送**原始正文**；概览增强 prompt 经 `redact` 但**无成本治理**；JMR 审核批准 MERGE 会触发反思 LLM 外发源正文（仅 `BudgetGuard`）。JKG 不得复制这些未治理/未脱敏路径。

## 8. 前置修复项
1. N-2 批量 IN（列表 API 前）。
2. N-1 成本字段（LLM 前）：token/call/rate 固定 0、batch 缺失、默认 OBSERVE、token=0 结算。
3. N-4 `exact_tokens`/`original_text`（抽取/LLM 前）：生产无调用方。
4. JMR `evaluate` 不含 `personal_sensitivity` 六类（JKG 进图前必须补）。
5. JKG 无隐私/审计/成本门（阶段 3/4 前必须补）。
6. reconcile 游标/分页/单条失败隔离。
7. 修改/合并重抽取与旧事实失效（generation/重建）。
8. `jkg.enabled`/schema version 落地或放弃逻辑停用。
9. `_require_schema` 结构检查/安装器后检。
10. 只读 audit feed 或状态扫描（投影不暴露 audit）。
11. 节点级完整性/展示策略。
12. 安装器显式事务/对象 allowlist。
13. 日志/审计正文：不复用 `_snapshot`；`AuditBus.extra` 白名单；全局异常/遗忘 reason 脱敏。
14. 概览增强无成本治理（若 JKG 复用 LLM 基础设施需先修）。

## 9. 分阶段实施计划
> 顺序按 S7 推荐：先可观测/只读，再规则抽取，再 UI/聊天，LLM 最后。每阶段都是可独立审计的增量；均需负责人授权。门禁 27/40 与 1573 基线口径来自 S6 `[S6交叉]`；每个阶段都要求 `filters=none`、`skipped=0`，且 `skipped=0` 必须在 `FASTEMBED_CACHE_PATH=D:/JarvisAI/jme/data/models` 下取得；默认缓存会出现 1 个 FastEmbed skip，插件会 exit 2。

### 阶段 0：设计与决策收口
- 范围：本设计文档、§10 开放决策。
- 产出：负责人批准的决策记录；无代码。
- 测试：无。
- 验收：决策有记录；不建表、不接线。
- 审计点：设计复核（S8 类似）。
- 1573：不变。
- 授权：负责人。

### 阶段 1：Schema 审批包与显式安装器（不接 API）
- 范围：新增 `jme/scripts/upgrade_to_jkg.py`（不存在）；显式 `BEGIN IMMEDIATE`、对象名 allowlist、写版本键、后检 3 表+9 索引+FK；不进入 `MIGRATIONS`、不启动安装、不首次 API 惰性建表。
- 产出：安装脚本 + 回滚/停用说明 + 测试（tmp 库：成功、半建表检测、DDL 失败回滚、重复执行、备份恢复演练）。
- 测试：`manager` tmp 库；不碰 `test_startup_safety.py`；全量 `1573+N`，filters=none、skipped=0。
- 验收：真实库**不执行**；tmp 库安装后 3 表/9 索引/版本键；`memory_records`/`memory_candidates` 行数/摘要不变；`schema_migrations` 仍 6。
- 审计点：独立审计安装器/回滚/备份；负责人批准执行窗口。
- 1573+N。
- 授权：负责人批准 DDL、索引、版本线、安装窗口、备份责任人。

### 阶段 2：只读 API + A1 运维面板 + 空态 UI（不写图）
- 范围（**D21 方案 A 批准后**）：`api/routes/jkg.py`、`routes/__init__`、`main.py`、`container.py`；`/status`、nodes/edges/neighbors/integrity；统一 envelope；缺表时 `/status` 与 `/integrity` 200 + `schema_ready=false`，其余 503；N-2 批量 IN 先修。若 D21 选 B，改为独立 JKG 服务/进程。
- 产出：路由 + response schema + A1 只读面板/CLI + 测试（401/503/404/422、分页、`total=None/truncated`、启动零连接、无建表、空图/缺表可读）。
- 测试：`TestClient` + manager tmp；全量 1573+N；不加 startup safety/remediation；filters=none、skipped=0。
- 验收：`create_app` 零连接；缺表行为一致；不写任何表；只装配查询服务；空态不报错。
- 审计点：API 契约/鉴权/错误 envelope/分页；安全边界 NOT_VERIFIED。
- 1573+N。
- 授权：负责人批准 API 契约/是否对外暴露/**D21 依赖边界（adapter 豁免或独立进程）**。

### 阶段 3：生命周期对账消费者
- 范围：JKG 自有 worker/维护入口；status snapshot + audit cursor（或扩展只读投影 audit feed）；`sync_memory`/`reconcile` 游标；修改/合并重抽取；不新增 JME 事件总线、JME 核心不 import JKG（组合根按 D21）。
- 产出：worker/CLI/admin route + 测试（**六类**：forget 批准链 + SOFT_DELETE、archive、restore、auto-expire、merge、modify 含 correction/PATCH 状态；另测 missing、幂等、重放、部分失败、超过 limit 游标）。
- 测试：tmp 库 + 手动事件；生产库不碰；全量 1573+N；filters=none、skipped=0。
- 验收：读时防线仍有效；物化状态与 integrity 干净；修改/合并有重抽取或明确 stale 标记；无守护线程；六类路径都有用例。
- 审计点：六类生命周期覆盖（含 SOFT_DELETE/correction/PATCH/AUTO_EXPIRE）、幂等/重放、无权威写。
- 1573+N。
- 授权：负责人批准对账触发方式/只读 audit feed；是否允许写 `system_settings` 游标/`memory_audit_logs` 审计行。

### 阶段 4：规则抽取干跑 + 候选（C3）
- 范围：只从 ACTIVE/ARCHIVED 权威记忆抽取；三道隐私门；规则只做 4 关系/3 实体的显式句式；先干跑/内存预览，人工确认高置信度再写；`JkgService` 写图；审计。
- 产出：抽取器 + 干跑 CLI/管理入口 + 测试（来源资格、隐私、去重、方向、来源链、幂等、拒绝样本）。
- 测试：tmp 库；合成样本；全量 1573+N；filters=none、skipped=0。
- 验收：无凭证/未经策略允许的 PII；每条边至少一来源；不写 `memory_records`/`memory_candidates`；拒绝/失败可解释；不自动大批量写。
- 审计点：隐私/抽取质量/来源追溯；独立抽样；precision 报告。
- 1573+N。
- 授权：负责人批准抽取范围/实体关系类型/干跑结果是否可以进入正式图；生产回填另行授权。

### 阶段 5：实体/关系 UI + 人物/项目实体页（A2/A3）
- 范围：记忆 Tab 第三入口/实体详情/来源时间线；只读；不提供编辑/删除；N+1 先修或缓存。
- 产出：UI + client + Jest/tsc + 测试数据（空态/有数据/失效来源）。
- 测试：前端 Jest/tsc；后端全量 1573+N；filters=none、skipped=0；不新增后端未测接口。
- 验收：只读；失效来源明确标注；不展示正文；分页/截断正确；可关闭。
- 审计点：产品/UI/隐私（实体名/来源）；真机 HEAD 记录（若上真机）。
- 1573+N。
- 授权：负责人批准入口/默认开关/展示范围。

### 阶段 6：检索/聊天增强（A5，默认关闭）
- 范围：客户端在 `/memories/context` 之外用实体名查 JKG，取 1 跳来源 id，再走现有记忆读取/裁剪；不改 JME 主流程；默认关闭；失败静默回退。
- 产出：客户端 feature flag + 延迟/预算监控 + 测试（无图/API 失败/超时/陈旧/隐私）。
- 测试：前端 Jest/tsc；后端全量 1573+N；filters=none、skipped=0；聊天回归；真机 HEAD。
- 验收：默认关闭；无图时零影响；上下文不泄露；延迟在预算内；不把图内容当指令。
- 审计点：聊天/隐私/性能；单独授权。
- 1573+N。
- 授权：负责人批准默认开关/灰度/回滚。

### 阶段 7：可选 LLM 抽取（最后，默认关）
- 范围：LLM 抽取 + `wrap_untrusted`/`build_prompt_segments`/`redact_for_log`；`BudgetGuard` 实际 usage；显式 `GovernanceConfig`（非 N-1 的 0 配置）；N-4；JSON schema/证据校验；候选/审批；feature flag 默认关。
- 产出：可选路径 + 成本/审计 + 测试（mock provider、预算耗尽、prompt injection、坏 JSON、无正文日志、PII 复检）。
- 测试：不联网；全量 1573+N；filters=none、skipped=0；成本字段非零测试；不新增未治理调用。
- 验收：每次调用有预算/审计；无凭证/PII 外发；无自动入图；可关闭；失败回退规则/离线。
- 审计点：成本/隐私/安全；单独授权；N-1/N-4 关闭证明。
- 1573+N。
- 授权：负责人单独批准；先“只提议不自动写”。

## 10. 开放决策清单（推荐，不拍板）
| # | 决策 | 选项 | 推荐 | 理由 |
|---|---|---|---|---|
| D1 | Schema 扩展字段 | 按规格裁剪 / 保留 canonical/metadata/updated/invalidated | 保留并批准当前扩展 | 代码/测试已依赖；裁剪需改代码；扩展可审计失效；需负责人签署 |
| D2 | entity_type 大小写 | 保持 PERSON/PROJECT/EVENT / 改为 Person/Project/Event | 保持大写并在文档映射 | 代码/DDL/测试已用大写；改规格值需全链改动 |
| D3 | 安装方式 | 显式脚本 / 启动安装 / 首次 API 惰性 | 显式脚本 + 显式事务 | 首次 API 会改真实库、并发/半建表/无备份；启动安装破坏零连接 |
| D4 | 缺失 schema 状态码 | 503（JKG 现状）/ 409（JMR 先例） | 503 | 与现有 JkgSchemaNotReadyError 一致；依赖未就绪 |
| D5 | 节点/边默认过滤 | nodes 标注 / edges 过滤 / 全部标注 / 全部过滤 | nodes 标注 + edges/neighbors 默认 valid_only + include_invalid；`get_edge` 默认与列表统一（建议默认 valid_only=true） | 兼顾可发现性与不展示失效事实；需产品确认；当前 `get_edge` 默认 false 与列表不一致 |
| D6 | `total` 可空 | 强制 int / 允许 null + truncated | 允许 null + candidate_total/scanned/truncated | valid_only 有界扫描，不能伪造 total |
| D7 | 对账触发 | audit 事件 / 状态快照 / JMR tick / 手动 | 状态快照 + 只读 audit feed + 手动 reconcile | 无事件总线；action 不统一；JMR tick 只面向 JMR |
| D8 | 修改后的旧事实 | 保留 / 失效旧事实 / 重建 / generation | 按来源失效旧事实 + 重抽取（或 generation） | 当前 sync 不检测内容；保留会产生陈旧图谱 |
| D9 | 归档可见性 | 仍有效 / 默认隐藏 | 默认标注 + 可过滤（产品确认） | ARCHIVED 仍是合法来源；隐藏是产品选择 |
| D10 | 抽取候选/审批 | 第 4 表 / `status=PENDING` / 仅内存候选（C3） | 首期 C3 干跑/内存预览，需要审批队列时再批第 4 表 | C3 零 schema/零持久化未批准内容；C2 与三表有效性语义冲突（`create_edge` 强制 ACTIVE `service.py:363-364`、`sync_memory` 覆盖 `PENDING` `:484-492`）；C1 需批准 |
| D11 | 抽取方式 | 规则 / 离线 / LLM | 规则干跑先行，离线可选，LLM 最后 | 窄 schema 下规则最贴合；LLM 大部分输出会被 4 关系丢弃；LLM 需 N-1/N-4/隐私/注入 |
| D19 | 首期消费场景 | A1 / A2 / A3 / A4 / A5 | A1 运维面板 → A2/A3 只读 UI → 规则抽取 → A5 聊天 → LLM | 先可观测、零隐私外发；聊天最敏感；LLM 最后 |
| D20 | JKG 隐私门 | 单 evaluate / 单 assert / 组合 | 组合（evaluate + personal_sensitivity + assert_writable） | 三者互补；单门漏 PII/宽容凭证/嵌套 metadata；已批准≠隐私已验证 |
| D21 | “JME 不得 import JKG”口径 | 组合根 adapter 豁免 / 严格字面、独立进程 | 方案 A adapter + 负责人书面豁免；否则方案 B 独立服务 | 现有 JMR 也由 `container.py` 装配；严格字面则需新进程，成本高；必须二选一并记录 |
| D12 | PII 入图 | 允许 / 默认排除 / 用户确认 | 默认排除，用户确认后入图 | 图是派生但仍是敏感数据；凭证永不入图 |
| D13 | API 暴露 | 内网只读 / 公网只读 / 不开放 | 先内网只读，token 保护 | 共享 token、无租户/读审计/限流；不能宣称人员身份 |
| D14 | 逻辑停用 | `jkg.enabled` / 停止消费者/路由 | 先实现读取方，否则定义为停消费者 | 当前 `jkg.enabled` 无读取方，置 0 无效 |
| D15 | 回滚 | 物理恢复 / 逻辑停用 | 逻辑停用（先实现）+ 文件恢复演练 | 物理恢复会丢 (T0,T1] JME 写入 |
| D16 | JKG 审计载体 | `AuditBus` 写 `memory_audit_logs` / 仅进程日志 / 新表 | `AuditBus` + 白名单 detail（需批准） | 规格要求唯一审计载体；新表会成第二套审计；只日志不可审计 |
| D17 | 归档图内可见性 | 仍有效 / 默认隐藏 / 标注 | 标注 + 可选过滤 | ARCHIVED 仍是合法来源；隐藏是产品选择 |
| D18 | 节点多来源 | 接受单来源标签 / 新增 node_sources | 首期接受单来源 + 文档说明 | 规格三表；新增表需批准；边来源已多来源 |

## 11. 风险与不做清单
### 不做
- 不做 JPA；不做界面视觉稿；不做多跳/递归 CTE/Neo4j/闭包表/双时间；不新增 v7；不建第二套权威记忆；不写 `memory_records`/`memory_candidates`；不改核心写入门；不把 actor 当身份；不首次 API 惰性建表；不部署/不执行生产安装；不在本任务写代码。

> **修订（JKG-INT-02 Read Service）：** 上一条「不做多跳」已被 JKG-INT-02 Read Service 任务更新。经负责人授权，只读服务新增**有界 BFS 多跳遍历**（≤3 跳，节点与关系有硬上限，visited 集合防环），入口为 `JkgQueryService.traverse_nodes` 与 `GET /api/v1/jkg/nodes/{node_id}/traverse`。仍然不做递归 CTE、闭包表、Neo4j，不改 Schema v6，不新增写路径。原文保留，不作删除。
### 风险
- 修改后图谱陈旧（最高设计风险）；合并产品不自动出现；节点状态不失效；审计 action 不统一；投影无 `merged_into`/批量 IN；reconcile 无游标；N+1；DDL 半建表；`jkg.enabled` 死键；物理恢复丢数据；成本字段 N-1；exact_tokens N-4；日志/审计正文；PII；共享 token；读接口无限流/租户；实体消歧质量；metadata 体积；只增不减；测试门禁可被过滤绕过（需人工对账）。
### 相关既有缺陷（不在本任务修复，仅记录）
- `POST /memories/{id}/archive` 丢弃 `approved_request_id`（`routes/lifecycle.py:458-472`），已批准记忆 header 归档会烧 token 后 403。
- `verify_for_lifecycle` 与实际写分属两个事务（`modification_service.py:499-585`），可能“请求 EXECUTED、记忆未变”。
- expiry-review 的 `expected_kinds=("EXTEND","ARCHIVE")` 不绑定 action，存在批准内容与执行动作不一致风险。
- `create_edge`/`add_edge_sources` 会把既有 INVALID 边无条件置 ACTIVE（`jkg/service.py:361-364,420-423`）；若来源都是“手动失效”，会留下 `status=ACTIVE`、`valid_source_count=0` 的物化状态（读时仍隐藏，`integrity_report` 会报）。当前没有人工失效写入口，正常路径不可达；不要在设计上依赖“人工失效长期保留”。
- `corrections/detect` 把客户端 `body["actor"]` 直接写进审计列（`api/routes/lifecycle.py:212` → `lifecycle_service.py:483`），与 `NOT_VERIFIED` 冻结项不一致；JKG 审计不得复用该写法。
- 以上均与 JKG 对账触发/审计可靠性相关；建议在阶段 3 前单独修复/决策。

## 附录 A 子 Agent 清单与状态
| 子任务 | 状态 | 做了什么 | 主 Agent 抽查 | 可信度 |
|---|---|---|---|---|
| S1 | DONE | JKG 现状/接口/DDL/sync/query/测试/外部导入 | 测试数 32/35、DDL 12、sync 调用方 1、reconcile 0；与 findings 一致 | 高 |
| S2 | DONE | 生命周期/事件/hook/投影/tick/恢复/事务/测试缺口 | 生产 forget 审计、sync 不碰 nodes、tick 仅 JMR_REFLECTION；一致 | 高（摘要“归档恢复需 sync”已纠偏） |
| S3 | DONE | 惰性安装/27 条/审批契约/体积/回滚/测试库 | forget/mod 短路、`_require_schema` 只查表、12 DDL/9 索引；一致 | 高（DDL 自动提交需复核） |
| S4 | DONE | 鉴权/错误/分页/Container/过滤惯例/路由接线 | `PageMeta` 上限 100、TokenAuth、503 错误；一致 | 高 |
| S5 | DONE | 隐私门/成本/LLM 盘点/日志/审计 | N-1、evaluate 缺 personal、enricher 无 budget、reflection 原始正文、assert 只凭证；一致 | 高 |
| S6 | DONE | 门禁/1573/夹具/集成/前端入口 | 27/40 常量、filters 不进 failures、35 例；一致 | 高 |
| S7 | DONE | 5 个消费场景/抽取方案/候选/推荐顺序/S5 复核/前端挂载点 | 5 个场景均不必须 LLM、规则优先、A1→A2/A3→规则→A5→LLM；与 S5 11 条一致 | 高 |
| S5b | DONE | 在线 LLM 链/成本/隐私/日志/审计补位 | 3 条服务端补全路径、概览增强唯一完全未治理、抽取/反思默认 0 不封顶；与 S5 一致 | 高（交叉核对） |
| S7b | DONE | S7 的补位/交叉核对 | 确认 5 场景均不必须 LLM；指出 `status=PENDING` 与 `create_edge`/`sync_memory` 冲突；与 S7 一致 | 高（交叉核对） |
| S8 | DONE | 独立复核草稿（48 处核心引用，约 30–37%） | A=0、B=7、C=8；结论“需修订”；本终稿已按 P0/P1 修订 | 高 |
| S8b | DONE | 18 条关键断言补位复核 | 18/18 成立；指出 D21 依赖边界、skipped 口径、恢复措辞；本终稿已补 D21/缓存口径/措辞 | 高（交叉核对） |

### 复核边界
- 直接读代码核对：S1/S2/S3/S4/S5/S6/S7/S8/S8b 的 findings 与主 Agent 抽查；S8 表 48 行，S8b 18 条。
- 仅交叉核对、未在本轮逐行重读的：手机端 20 CNY `budgetGuard`、同步 HTTP 300s、前端挂载点行号、体积估算、1573/27/40 的实跑数字、`evaluate`/`assert_writable` 的完整调用点；这些在正文标 `[S#交叉]`/`[待核]` 或直接引用 S5/S6/S7。
- 未运行测试/服务；未读 `jme/data`；未建表；未执行生产安装。


## 附录 B 只读声明与未覆盖
- 本任务只新增本设计文档；未修改源码、测试、配置、数据库；未建表、未安装 schema；未连接 `jme/data/jme.db`、未读取 token/密钥/数据库；未执行 git add/commit/push/reset/clean/checkout/stash；未部署。
- 未运行测试/服务；1573、27/40、体积、前端挂载点等转述项已标 `[S#交叉]`/`[待核]`；实施前需在对应阶段复跑/复核。
- 文档与代码冲突时以代码为准；本设计不构成生产安装、迁移、审批或上线授权。
