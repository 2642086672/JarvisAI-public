# JKG-CORE-01 · JKG 核心基础设施设计与迁移方案

> 状态：**核心代码已实现，数据库未变更，未接入启动/API/UI。**
> 基线：2026-11-19，Schema v6 冻结；仓库 `main` 分支。
> 关联权威规格：`docs/01-架构设计/JarvisAI-2.0-Authority-Spec.md` §6、§11、§12、§13、§14。
> 关联既有说明：`docs/03-功能模块/JKG-JPA/JKG-AND-JPA.md`。

---

## 1. 本任务边界

### 1.1 已实现

- 三张 JKG 表的数据模型、DDL 方案与只读存在性探针。
- 实体节点基础模型与写入服务。
- 关系边基础模型与写入服务。
- 关系来源追溯（每条边至少一个 JME `memory_records.id` 来源）。
- 实体名称标准化、实体去重、关系去重。
- 多来源关系；同一关系可追加多个来源记忆。
- 基础关系查询服务（节点、边、邻居、来源链、完整性报告）。
- JME 生命周期兼容：遗忘/合并后读时自动失效；JKG 侧同步/对账入口。
- 30 个隔离数据库测试（含 4 个参数化命名标准化用例）。
- 迁移方案、兼容性评估、回滚方案、审批清单。

### 1.2 明确未实现

- 未创建任何生产 `jkg_*` 表；未执行任何 schema 变更。
- 未新增 `/api/v1/jkg/*` 路由（权威规格明确暂不开放）。
- 未接入应用启动路径、Container、iOS UI。
- 未实现 AI 自动实体/关系抽取、Chat 自动调用、MCE 集成。
- 未实现多跳推理、Neo4j、闭包表、双时间模型、关系版本链。
- 未实现周期调度/事件总线驱动的 JKG 生命周期同步；本任务提供同步与对账能力，调度属于后续任务。

> 本任务结束后，JKG 只能称为“核心基础设施与测试就绪”，不得称为完整实现。

---

## 2. JME 架构调查结论

| 调查项 | 结论 |
|---|---|
| 数据库 | SQLite + SQLAlchemy 2.x；`DatabaseManager` 每进程一个 Engine，开启 `foreign_keys=ON`、WAL、busy_timeout。 |
| Schema 版本 | `MIGRATIONS` 固定 v1–v6；`MigrationRunner.apply_pending/initialize/rollback_v6/initialize_database` 全部抛 `MigrationBlocked`。 |
| 权威记忆表 | `memory_records`，主键 `id TEXT`；生命周期状态 `ACTIVE / ARCHIVED / DELETED / MERGED`。 |
| 生命周期服务 | `LifecycleService`：archive/restore/expire/merge/forget；遗忘将 `status` 置为 `DELETED` 并写 `forgotten_at`。 |
| 读取边界 | 派生模块通过 `ReadOnlyProjection.for_module("JKG")` 只读投影访问 JME；投影使用 `mode=ro` 连接，不持有可写 Engine/Session。 |
| 依赖方向 | JME 不得 import JKG；JKG 只读 JME 投影，只写 JKG 自己的表。 |
| 迁移策略 | 核心迁移不新增 v7；P1/forget 等模块使用独立 schema 版本线。 |
| 测试体系 | `manager` fixture 只在 `tmp_path` 建库；P0-03A AST 扫描、收集门禁、执行对账强制生效；禁止真实生产库。 |

---

## 3. 数据模型

### 3.1 字段命名对齐

任务书使用的一套名称与权威规格字段名对应如下；实现采用权威规格字段，避免形成第二套 JKG 模型：

| 任务书名称 | 实现字段 | 说明 |
|---|---|---|
| `id` | `node_id` / `edge_id` / `source_id` | 各表主键 |
| `entity_type` | `entity_type` | `PERSON / PROJECT / EVENT`（对应规格 Person/Project/Event） |
| `display_name` | `name` | 面向用户的实体标签 |
| `canonical_name` | `canonical_name` | NFKC、去控制字符、空白折叠、保留大小写 |
| `normalized_name` | `normalized_key` | `canonical_name.casefold()`，去重键 |
| `relation_type` | `predicate` | `WORKS_ON / ATTENDS / BELONGS_TO / KNOWS` |
| `source_node_id` | `subject_id` | 关系主体 |
| `target_node_id` | `object_id` | 关系客体 |
| `metadata` | `metadata_json` | 小体积 JSON 对象，≤16 KiB |
| `created_at` | `created_at` / `recorded_at` | 节点/来源用 `created_at`，边用 `recorded_at`（单时间模型） |

### 3.2 `jkg_nodes`

| 字段 | 类型 | 约束 |
|---|---|---|
| `node_id` | TEXT | PK |
| `entity_type` | TEXT | NOT NULL，CHECK ∈ `PERSON/PROJECT/EVENT` |
| `name` | TEXT | NOT NULL，用户可见标签 |
| `canonical_name` | TEXT | NOT NULL，标准化显示形式 |
| `normalized_key` | TEXT | NOT NULL，去重键 |
| `source_memory_id` | TEXT | NOT NULL，FK → `memory_records(id)` ON DELETE CASCADE |
| `status` | TEXT | NOT NULL DEFAULT `ACTIVE`（管理状态，不用于关系有效性） |
| `generation` | INTEGER | NOT NULL DEFAULT 1（预留派生代数，首期恒为 1） |
| `metadata_json` | TEXT | 可空 |
| `created_at` | TEXT | NOT NULL |
| `updated_at` | TEXT | NOT NULL |

唯一约束：`(entity_type, normalized_key)`。不同实体类型允许同名。

### 3.3 `jkg_edges`

| 字段 | 类型 | 约束 |
|---|---|---|
| `edge_id` | TEXT | PK |
| `predicate` | TEXT | NOT NULL，CHECK ∈ 四种关系 |
| `subject_id` | TEXT | NOT NULL，FK → `jkg_nodes(node_id)` ON DELETE CASCADE |
| `object_id` | TEXT | NOT NULL，FK → `jkg_nodes(node_id)` ON DELETE CASCADE |
| `status` | TEXT | NOT NULL DEFAULT `ACTIVE`；全部来源失效后由同步置 `INVALID` |
| `generation` | INTEGER | NOT NULL DEFAULT 1 |
| `confidence` | REAL | NOT NULL DEFAULT 0.5，CHECK ∈ [0,1] |
| `metadata_json` | TEXT | 可空 |
| `recorded_at` | TEXT | NOT NULL，单时间字段 |
| `updated_at` | TEXT | NOT NULL |

- 唯一约束：`(subject_id, predicate, object_id)`。
- CHECK：`subject_id <> object_id`。
- 关系方向/类型契约（服务层强制）：
  - `WORKS_ON`: `PERSON → PROJECT`
  - `ATTENDS`: `PERSON → EVENT`
  - `BELONGS_TO`: `EVENT → PROJECT`
  - `KNOWS`: `PERSON → PERSON`

### 3.4 `jkg_edge_sources`

| 字段 | 类型 | 约束 |
|---|---|---|
| `source_id` | TEXT | PK |
| `edge_id` | TEXT | NOT NULL，FK → `jkg_edges(edge_id)` ON DELETE CASCADE |
| `memory_id` | TEXT | NOT NULL，FK → `memory_records(id)` ON DELETE CASCADE |
| `created_at` | TEXT | NOT NULL |
| `invalidated_at` | TEXT | 可空；非空表示该来源已失效 |
| `invalidation_reason` | TEXT | 可空；自动原因以 `MEMORY_` 开头 |

- 唯一约束：`(edge_id, memory_id)`，同一来源不会重复挂接。
- “每条边至少一行来源”由服务层强制；数据库层无法在 SQLite 中声明延迟约束，因此另提供 `integrity_report()` 检测孤立边。SQLite 的 `ON DELETE CASCADE` 保证来源记忆被物理删除时不会留下悬空行。

### 3.5 `invalidated_at` / `invalidation_reason` 是规格扩展

权威规格的 `jkg_edge_sources` 只有四个字段。本任务要满足“全部来源失效后不得继续视为有效事实”，且要保留可审计的失效痕迹，因此提出两个追加字段。它们属于本次待审批 schema 变更的一部分，**未执行**。

---

## 4. 标准化与去重

### 4.1 实体名称

`canonicalize_entity_name`：

1. 必须是字符串；
2. Unicode NFKC（全角转半角、兼容字符归一）；
3. 删除 Unicode 控制/格式字符（零宽空格、BOM 等）；
4. 任意空白折叠为单个空格并去除首尾；
5. 非空且 ≤200 字符。

`normalize_entity_name`：在 canonical 基础上做 Unicode `casefold()`，≤400 字符。

不做的归一化：标点删除、首字母缩写扩展、拼音/翻译、模糊匹配。避免把不同实体错误合并。

### 4.2 实体去重

- 去重键：`(entity_type, normalized_key)`。
- 已存在时返回已有节点，不覆盖首次来源记忆与既有标签。
- 并发插入由唯一索引兜底；`IntegrityError` 后重读已有节点。
- 同一名称不同实体类型分别建节点。

### 4.3 关系去重

- 去重键：`(subject_id, predicate, object_id)`。
- 重复创建返回同一 `edge_id`，只追加缺失来源。
- 同一来源重复提交不产生第二条 `jkg_edge_sources`。
- 来源列表按传入顺序去重，拒绝空来源、缺失记忆、`DELETED` / `MERGED` 记忆。

### 4.4 来源资格

| 记忆状态 | 可作为来源 | 原因 |
|---|---|---|
| `ACTIVE` | 是 | 正式有效记忆 |
| `ARCHIVED` | 是 | 可恢复的生命周期状态，未被遗忘 |
| `DELETED` | 否 | 已遗忘；来源失效 |
| `MERGED` | 否 | 原行已并入其他记忆，不再独立承载事实 |
| 不存在 | 否 | 无法追溯 |

---

## 5. 服务与查询

### 5.1 写入服务 `JkgService`

- `upsert_node(entity_type, name, source_memory_id, metadata)`：创建/返回实体。
- `create_edge(subject_id, predicate, object_id, source_memory_ids, confidence, metadata)`：创建/追加来源。
- `add_edge_sources(edge_id, memory_ids)`：给已有边追加来源。
- `sync_memory(memory_id)`：按当前 JME 状态失效/恢复来源，并重算受影响边的 `status`。
- `reconcile(limit)`：有界地对所有来源记忆执行同步（维护入口，不接启动）。

所有写入口先检查 `jkg_*` 表是否存在；不存在时抛 `jkg_schema_not_ready`，**绝不隐式建表**。

### 5.2 查询服务 `JkgQueryService`

- `get_node` / `list_nodes`（实体类型、名称片段、分页）。
- `get_edge` / `list_edges`（节点、关系、方向、有效性、分页）。
- `neighbors`（仅 1 跳；`outgoing / incoming / both`）。
- `trace_edge`（返回全部来源，包括已失效来源）。
- `integrity_report`（孤立边、无有效来源边、缺失/不合格来源记忆、计数）。

限制：

- 单页最大 100 条。
- `valid_only` 扫描最多 1000 条候选边，超出置 `truncated=True`。
- 不提供 depth 参数，不存在递归多跳。

> **修订（JKG-INT-02 Read Service）：** 上一条「不提供 depth 参数」已被 JKG-INT-02 Read Service 任务更新。经负责人授权，只读服务新增有界 BFS（`hops` ≤3，`max_nodes` ≤100，`max_edges` ≤1000，环保护，超限如实标注 `truncated`）。仍不做递归 CTE、闭包表、Neo4j；Schema v6 不变。原文保留，不作删除。
- 来源有效性 = `invalidated_at IS NULL` 且 JME 当前状态 ∈ `{ACTIVE, ARCHIVED}`；边有效性 = `status='ACTIVE'` 且至少一个有效来源。

### 5.3 生命周期兼容

两条防线：

1. **读时防线（始终生效）**：查询每次都通过只读投影核对来源记忆状态。即使 JKG 同步尚未运行，`DELETED/MERGED/缺失` 来源也不会让边成为有效事实。
2. **写时同步（JKG 侧）**：`sync_memory` / `reconcile` 将自动失效写入 `jkg_edge_sources`，并把无有效来源的边置为 `INVALID`。`invalidation_reason` 以 `MEMORY_` 开头的自动失效可在来源重新有效时清除；人工失效不会被自动恢复。

JME 不 import JKG，因此本任务**没有**在 `LifecycleService` 中加钩子。后续由 JKG 自己的调度/事件消费者调用同步入口；在它落地前，读时防线仍保证不展示失效事实。

---

## 6. 数据库迁移方案（未执行）

### 6.1 迁移边界

- 不修改 `app/database/migrations.py` 的 `MIGRATIONS`；核心版本仍为 v1–v6。
- 不新增 v7，不调用 `MigrationRunner` 的任何写入口。
- 不在应用启动、Container 构造、测试 fixture 之外的任何路径创建表。
- 生产 `jme.db` 及其 `-wal/-shm` 未被本任务打开写入。

### 6.2 推荐落地方式

沿用 P1 / forget schema 的独立版本线：

- DDL 唯一事实来源：`jme/app/jkg/schema.py::JKG_SCHEMA_STATEMENTS`。
- 版本键：`system_settings['jkg.schema_version'] = '1'`。
- 启停键：`system_settings['jkg.enabled'] = '0' | '1'`。
- 未来审批通过后新增独立脚本（例如 `jme/scripts/upgrade_to_jkg.py`），只读取上述 DDL，静态白名单校验仅允许 `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` / `CREATE UNIQUE INDEX IF NOT EXISTS`，单事务执行，失败整体回滚。
- 不接入 `app/database/migrations.py`，避免破坏 P0-03A 的 v6 冻结验收。

### 6.3 执行前检查

1. 确认服务已停止写入（本地单进程场景停止 JME 服务）。
2. 备份三件套：`jme.db`、`jme.db-wal`、`jme.db-shm`（离线复制，保留哈希）。
3. 只读检查：`schema_migrations` 最大版本 = 6，无 `jkg_*` 残留。
4. 确认 `memory_records` 行数/内容摘要与备份一致。
5. 确认 SQLite `PRAGMA foreign_keys=ON`、`PRAGMA journal_mode=WAL`。

### 6.4 执行后验证

- 三张表存在，索引存在，`PRAGMA foreign_key_check` 无输出。
- `memory_records` 行数与内容摘要不变；`memory_candidates` 不变。
- `jkg_nodes/edges/edge_sources` 初始为空。
- 创建实体/关系/来源的烟雾测试只写 `jkg_*`。
- 运行 JME 原有 API 回归、搜索、Chat、JMR 回归。
- 启动 JKG 查询服务读取空图，不报错。

### 6.5 回滚方案

按权威规格 §11：**禁止 `DROP TABLE` 作为回滚**。

1. 停止 JKG 消费者。
2. 备份当前三件套。
3. 设置 `system_settings['jkg.enabled'] = '0'` 逻辑停用；保留全部表与行。
4. 验证 JME / 搜索 / Chat / JMR 正常。
5. 物理回滚：离线恢复升级前三件套；由运维确认后执行，不通过应用代码删除表。

### 6.6 兼容性评估

| 维度 | 结论 |
|---|---|
| 现有表结构 | 不 ALTER、不 DROP；仅新增三表与索引。 |
| 现有记忆行 | 不 INSERT/UPDATE/DELETE `memory_records` / `memory_candidates`。 |
| 外键 | JKG 表引用 `memory_records(id)` 与 `jkg_nodes(node_id)`；不反向引用。 |
| 写入治理 | JKG 写入不经过 `MemoryRepository` 写方法；治理激活时 P1 连接门禁只保护 `memory_records`/`memory_candidates`，不拦截 JKG 表。 |
| 读路径 | 全部 JME 读取经 `ReadOnlyProjection`（`mode=ro`），不持有可写连接。 |
| 启动 | 无初始化、无自动迁移、无后台任务；未接 API/UI。 |
| 性能 | 三表为空；索引覆盖唯一键与节点/边查询。`generation` 预留，无额外写入。 |
| 回滚 | 逻辑停用 + 文件级恢复；不依赖 DROP。 |

### 6.7 独立审批清单

- [ ] 批准三张表及字段（含 `invalidated_at` / `invalidation_reason` / `metadata_json` / `updated_at` 扩展）。
- [ ] 批准 `PERSON/PROJECT/EVENT` 的上半角存储值对应规格 Person/Project/Event。
- [ ] 批准独立 schema 版本线，不进入 `MIGRATIONS`。
- [ ] 批准未来独立升级脚本与单事务执行方式。
- [ ] 批准回滚采用逻辑停用 + 文件恢复，不使用 DROP。
- [ ] 指定执行窗口、备份责任人与验收人。

**本次未提交也不存在任何迁移执行记录。**

---

## 7. 风险与未决项

| 风险 | 现状 | 后续 |
|---|---|---|
| 生产表尚不存在 | 所有服务返回 `jkg_schema_not_ready` | 审批后执行独立升级脚本 |
| 生命周期同步无自动调度 | 读时防线已保证不显示失效事实；同步需显式调用 | JKG-EXTRACTION-01 或独立 worker 接入 |
| 节点仅保留首次来源 | `source_memory_id` 单值，符合权威规格三表 | 若需多来源实体，需新的审批设计 |
| `status` 只用于管理/物化失效 | 读时仍以来源状态为准 | 后续可增加管理端抑制接口 |
| SQLite 无法声明“边至少一来源” | 服务层强制 + 完整性报告 | 迁移验证时跑 `integrity_report` |
| 无 API/UI | 规格明确暂不开放 | 需单独审批路由契约 |

---

## 8. JKG-EXTRACTION-01 建议

1. 先完成本次 schema 变更的独立审批与安装脚本；不要与抽取逻辑混在同一变更。
2. 抽取只产出候选实体/关系，不直接写 `memory_records`；来源必须是已存在的 JME 记忆。
3. 为抽取增加人工确认/审批入口；未确认结果不得进入正式图谱。
4. 定义实体消歧策略（同名不同人、别名、跨语言）并补充测试；不要扩大首期实体类型。
5. 接入 JKG 侧生命周期消费者（审计日志或调度器），调用 `sync_memory`/`reconcile`；仍不得让 JME import JKG。
6. 查询 API 需另行审批；保持 depth ≤1、分页 ≤100、来源始终返回 `memory_id`。
7. 增加图规模上限、抽取成本门禁与审计，复用现有 `AuditBus` / `CostGovernor`。
