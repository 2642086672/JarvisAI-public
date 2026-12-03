# JKG-CORE-01 交付报告

> 任务：JarvisAI Knowledge Graph Core（实体/关系/来源/去重/查询/生命周期兼容/测试/迁移方案）
> 日期：2026-11-19
> 分支：`main`
> 远程：`origin https://github.com/2642086672/JarvisAI.git`
> 状态：**核心代码与测试完成；数据库迁移未执行；JKG 未接入启动/API/UI。**

---

## 1. 结论先行

- 已实现 JKG 三表的数据模型、DDL 方案、写入服务、只读查询服务、实体标准化/去重、关系去重、多来源追溯、生命周期读时失效与同步对账。
- 未创建任何生产 `jkg_*` 表；未执行任何迁移；未修改 `memory_records` / `memory_candidates`；未接入启动路径、HTTP 路由、iOS UI、AI 自动抽取。
- 后端完整回归：**1352 passed / 0 failed / 0 skipped**（基线 1322，本任务新增 30 个测试）。
- 新增代码不使用新依赖，不修改核心 `MIGRATIONS`（仍为 v1–v6）。

---

## 2. 技术调查结论

| 项 | 结论 |
|---|---|
| Schema | SQLite，`schema_migrations` 固定 v6；迁移写入口全部 `MigrationBlocked` |
| 权威记忆 | `memory_records`；状态 `ACTIVE/ARCHIVED/DELETED/MERGED` |
| 生命周期 | `LifecycleService` 负责 archive/restore/expire/merge/forget；遗忘置 `DELETED` |
| 读边界 | 派生模块通过 `ReadOnlyProjection.for_module("JKG")` 只读访问 JME |
| 依赖方向 | JME 不 import JKG；JKG 只写自己的表 |
| 既有规范 | 权威规格 §6 已冻结三表、四关系、深度 1；§11 禁止新增 v7、禁止 DROP 回滚 |

设计细节见：`docs/03-功能模块/JKG/JKG-CORE-01-Core-Design-and-Migration-Plan.md`。

---

## 3. 数据模型摘要

- `jkg_nodes`：`node_id` PK、`entity_type`、`name`、`canonical_name`、`normalized_key`、`source_memory_id`、`status`、`generation`、`metadata_json`、`created_at`、`updated_at`；唯一 `(entity_type, normalized_key)`。
- `jkg_edges`：`edge_id` PK、`predicate`、`subject_id`、`object_id`、`status`、`generation`、`confidence`、`metadata_json`、`recorded_at`、`updated_at`；唯一 `(subject_id, predicate, object_id)`；`subject_id <> object_id`。
- `jkg_edge_sources`：`source_id` PK、`edge_id`、`memory_id`、`created_at`、`invalidated_at`、`invalidation_reason`；唯一 `(edge_id, memory_id)`。
- 关系：`WORKS_ON` Person→Project、`ATTENDS` Person→Event、`BELONGS_TO` Event→Project、`KNOWS` Person→Person。
- 实体类型：`PERSON / PROJECT / EVENT`（对应规格 Person/Project/Event）。

任务书字段与实现字段的映射见设计文档 §3.1。

---

## 4. 修改文件

### 新增生产代码

- `jme/app/jkg/__init__.py`
- `jme/app/jkg/errors.py`
- `jme/app/jkg/models.py`
- `jme/app/jkg/normalization.py`
- `jme/app/jkg/query.py`
- `jme/app/jkg/repository.py`
- `jme/app/jkg/schema.py`
- `jme/app/jkg/serialization.py`
- `jme/app/jkg/service.py`

### 新增测试

- `jme/tests/_fixtures/jkg_schema_factory.py`
- `jme/tests/test_jkg_core.py`

### 新增文档

- `docs/03-功能模块/JKG/JKG-CORE-01-Core-Design-and-Migration-Plan.md`
- `docs/04-开发记录/JKG/JKG-CORE-01-Report.md`（本文件）

### 修改的既有文件

- 无。

> 本任务未修改 `app/database/migrations.py`、`app/database/models.py`、`app/services/lifecycle_service.py`、`app/container.py`、任何 API 路由或前端代码。

---

## 5. 测试结果

### 5.1 本任务专项

```text
tests/test_jkg_core.py
30 passed
```

覆盖：

- 实体创建、字段、来源记忆状态
- 名称标准化（NFKC、空白折叠、大小写、零宽字符、中文全角空格）
- 实体去重（同类型大小写/空白变体、同名不同类型）
- 实体来源缺失/已遗忘拒绝
- metadata 类型与体积校验
- 关系创建、方向/类型契约、自环拒绝、非法关系拒绝
- 关系去重、多来源挂接、重复来源不重复
- 无来源关系拒绝、缺失/已遗忘来源拒绝、无效端点拒绝
- 查询：节点/边/邻居、方向、predicate 过滤、分页上限、深度 1
- 遗忘：多来源逐条失效、最后来源失效后边无效、读时防线无需同步
- `sync_memory` / `reconcile`、完整性报告、孤立边检测
- Schema 方案仅追加、不修改 `memory_records`、核心迁移仍为 v6、默认不自建表

### 5.2 强制安全门禁

```text
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0
```

### 5.3 后端完整回归

```text
1352 passed, 0 failed, 0 skipped
[P0-03A GATE RESULT] collected=1352 executed=1352 passed=1352 failed=0 skipped=0
```

### 5.4 失败与修复

- 开发过程中专项测试有一次失败：schema 方案测试用 `"DELETE " not in statement` 误命中 `ON DELETE CASCADE`。已改为检查语句开头的禁用前缀；产品代码无失败。
- 最终完整回归无失败、无跳过。

---

## 6. 数据库迁移

- **是否执行迁移：否。**
- 是否修改现有 Schema：否。
- 是否新增 v7 到 `MIGRATIONS`：否。
- 是否初始化/重建数据库：否。
- 是否修改/删除现有记忆：否。
- 生产库文件是否被写入：否。
- 迁移方案：见设计文档 §6，包含执行前检查、执行后验证、兼容性、回滚（逻辑停用 + 文件恢复，禁止 DROP）与独立审批清单。
- 当前所有 JKG 服务在表不存在时返回 `jkg_schema_not_ready`，不会自动建表。

---

## 7. Git

- 基准分支：`main`
- 远程：`origin https://github.com/2642086672/JarvisAI.git`
- JKG 实现提交：`c93253861d8174b268ccd082ef0a16445db8740f`
- 提交信息：`feat(jkg): add core knowledge-graph foundations`
- 提交内容：13 个文件、3167 行新增
- 提交父节点：`11be56e`（远端 README 更新）
- Push 状态：**成功**；`origin/main` 已更新到 `c93253861d8174b268ccd082ef0a16445db8740f`，`git ls-remote` 已验证一致。
- 过程说明：远端在开发期间新增了 README 提交；使用临时 worktree 将本任务提交 cherry-pick 到 `origin/main` 之上后推送，未触碰当前工作区其他任务的修改。
- 未使用 `git add .` / `git add -A`；仅提交本任务文件。
- 工作区其他任务的未提交修改（文档重组、README、前端测试等）保持原样，未暂存、未覆盖。

---

## 8. 尚未完成

- 生产 `jkg_*` 表未创建（等待独立审批）。
- 独立升级脚本未创建（审批后新增）。
- JKG 生命周期同步的自动调度/事件消费者未接入。
- `/api/v1/jkg/*` 路由未开放（权威规格明确暂不开放）。
- iOS JKG 页面/入口未实现。
- AI 自动实体/关系抽取、Chat 自动调用、MCE 集成未实现。
- 多跳推理、Neo4j、闭包表、双时间模型、关系版本链未实现。
- 实体消歧（别名、同名不同人、跨语言）仅为保守标准化，尚未实现语义消歧。

---

## 9. 后续 JKG-EXTRACTION-01 建议

1. 先完成本次 schema 变更的独立审批与安装脚本；不要与抽取逻辑混合。
2. 抽取只产出候选实体/关系，来源必须是已存在的 JME 记忆；未确认结果不得入正式图谱。
3. 增加人工确认/审批入口，复用现有审批体系，不建第二套 approve 链。
4. 定义实体消歧策略与测试；首期不扩大实体/关系类型。
5. 由 JKG 自己的调度/事件消费者调用 `sync_memory` / `reconcile`；JME 仍不得 import JKG。
6. 若开放查询 API，需单独审批契约；保持 depth ≤1、分页 ≤100、来源始终返回 `memory_id`。
7. 接入图规模上限、抽取成本门禁与审计（复用 `AuditBus` / `CostGovernor`）。
