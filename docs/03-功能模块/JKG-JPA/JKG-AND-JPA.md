# JKG 与 JPA（仅设计，未实现）

> 基线：2026-11-17，HEAD `71311ed`。
> **结论先行：JKG 与 JPA 目前都是零代码、零表、零路由、零页面。** 本文只整理权威规格中的设计要求，不能当成已实现功能。
>
> 依据：`docs/JarvisAI-2.0-Authority-Spec.md` §0 / §6 / §7 / §12 / §14；`docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md` §3–§4。

---

## 1. JKG（知识图谱）

### 1.1 设计目标

- 为 JME 记忆提供**最小知识图谱**：Person / Project / Event 三类实体，四种关系。
- 事实必须保留原始 JME 记忆来源（`source_memory_id` / `jkg_edge_sources.memory_id`）。
- 不引入 Neo4j / 图数据库 / 闭包表 / 完整时序图数据库 / 多跳推理。
- 只作为派生视图，不能替代 JME 权威记忆。

### 1.2 权威规格（未实现）

#### 三张表

| 表 | 字段 | 约束 |
|---|---|---|
| `jkg_nodes` | `node_id` PK、`entity_type`、`name`、`normalized_key`、`source_memory_id`、`status`、`generation`、`created_at` | `entity_type ∈ {Person, Project, Event}`；`source_memory_id NOT NULL` 指向 `memory_records.id`；`(entity_type, normalized_key)` 唯一 |
| `jkg_edges` | `edge_id` PK、`predicate`、`subject_id`、`object_id`、`recorded_at`、`status`、`generation`、`confidence` | `predicate` 为四关系之一；`subject_id != object_id`；`(subject_id, predicate, object_id)` 唯一 |
| `jkg_edge_sources` | `source_id` PK、`edge_id` FK、`memory_id`、`created_at` | 每条边至少一行；`memory_id NOT NULL` 指向 `memory_records.id` |

#### 四种关系（正式名称）

| 名称 | 方向 | subject | object | 约束 |
|---|---|---|---|---|
| `WORKS_ON` | Person → Project | Person | Project | 类型必须匹配；唯一；至少一条来源 |
| `ATTENDS` | Person → Event | Person | Event | 同上 |
| `BELONGS_TO` | Event → Project | Event | Project | 同上 |
| `KNOWS` | Person → Person | Person | Person | `subject_id != object_id` |

**禁止**：

- Neo4j 或任何图数据库；
- 闭包表、版本链、双时间（`valid_from/valid_to` + `as_of`）、递归 CTE 多跳；
- 遍历深度 > 1；
- 独立事实冲突表（复用 `memory_corrections`）；
- 旧研究文档的 `WORKS_AT / PARTICIPATED_IN / RELATED_TO / DERIVED_FROM` 版本（已作废，不得混用）。

### 1.3 当前实际实现

| 项 | 状态 |
|---|---|
| `jkg_nodes` / `jkg_edges` / `jkg_edge_sources` | **不存在** |
| 抽取/消歧/查询 | **不存在** |
| HTTP `/api/v1/jkg/*` | **不存在** |
| iOS 页面/入口 | **不存在** |
| 测试 | **不存在** |
| JMR `group_related()` | 只是共享主体分组，**不是 JKG**（代码自注） |

### 1.4 接口与数据结构（计划，未实现）

- 规格没有批准 HTTP 路径；任何 `/jkg/*` 都是计划。
- 未来查询应返回 `source_memory_id` / 来源链；深度 > 1 应拒绝（400）。
- 写入只能由派生流程产生，且必须经审批/治理才能变成正式记忆。
- 具体 API 契约、字段、错误码**未定义/未批准**；不要编造。

### 1.5 已完成 / 未完成

- 已完成：权威规格中的实体/关系/表定义与禁止项。
- 未完成：所有代码、表、迁移、路由、UI、测试、验收。

### 1.6 已知风险

| 风险 | 说明 |
|---|---|
| 过度设计 | 历史审查认为初版 JKG 过重；权威规格已收敛到 Minimal |
| 与 `memory_corrections` 重复 | 规格要求复用，不建第二套冲突表 |
| 来源丢失 | 必须强制 `source_memory_id` / `edge_sources`；否则不可追溯 |
| 多跳推理滥用 | 深度上限 1；禁止递归 CTE |
| 未验收就开发 | JMR 未通过独立验收前禁止 JKG |

### 1.7 后续方向（未授权）

1. 等 JMR 独立验收通过。
2. 确认是否真的需要 JKG，或先用 FTS5 + 标签表（路线图方案 1）。
3. 若做，严格按三表四关系，不扩实体/关系。
4. 先设计来源追溯与查询深度限制，再写代码。

---

## 2. JPA（主动服务）

### 2.1 设计目标

- 只开放 L0 / L1 / L2：
  - **L0 被动响应**：回答用户提问；只读投影；不主动触发、不后台任务、不写原始记忆。
  - **L1 主动分析**：后台任务（P1 TaskRegistry）、只读投影、输出分析草稿；不写原始记忆、不外部调用、不自动执行。
  - **L2 主动建议**：生成建议卡片 → 进入现有审批体系；不自主提交、不绕过审批、不外部操作。
- L3–L5 **永久禁止**：自主执行外部操作、白名单执行、补偿事务。
- 默认只读投影、成本门禁、审计、用户可暂停/取消、派生数据可重放。

### 2.2 权威规格（未实现）

- 级别边界见 Authority Spec §7。
- 共享约束：只读投影、成本门禁、审计、可暂停/取消、可重放。
- L3–L5 不开放；没有“自动发消息/改文件/调用工具”的权限。

### 2.3 当前实际实现

| 项 | 状态 |
|---|---|
| 事件表 / 串行消费 | **不存在** |
| 任务状态机 | 复用 P1 `TaskRegistry` 的代码存在，但 JPA 未接入 |
| 建议卡片 | **不存在** |
| HTTP `/api/v1/jpa/*` | **不存在** |
| iOS 页面 | **不存在** |
| 测试 | **不存在** |
| Persona `proactivityLevel` | **不是 JPA**；只是提示词里的“主动程度” |

> 重要：iOS-TEST-01/02 已明确 `JPA 页面/入口 NOT_IMPLEMENTED`；人格的“主动程度”不等于主动服务。

### 2.4 接口与数据结构（计划，未实现）

- 规格没有批准 JPA HTTP 路径、事件表、建议卡片结构。
- 未来建议必须可追溯“依据哪些记忆/事实”，并能进入现有审批。
- 任何“建议卡片”都不能直接写 `memory_records`。
- 具体 API/字段/错误码**未定义/未批准**。

### 2.5 已完成 / 未完成

- 已完成：L0–L2 边界与禁止项（规格）。
- 未完成：全部代码、表、路由、UI、测试、验收。

### 2.6 已知风险

| 风险 | 说明 |
|---|---|
| 权限越界 | L3–L5 永久禁止；不得用“主动”名义执行外部操作 |
| 重复打扰 | 需要冷却/去重/每日上限；规格提到但未实现 |
| 成本失控 | 后台调用必须过 CostGovernor；当前未接 |
| 无身份 | 主动建议的“谁批准”仍是共享 Token |
| 依赖 JKG/JMR | JPA 依赖 JMR + JKG；未验收不得开工 |

### 2.7 后续方向（未授权）

1. 先完成 JMR 独立验收 + JKG Minimal。
2. 定义 L0–L2 的事件/建议数据结构与冷却/去重参数（需批准）。
3. 只做建议卡片，不做执行。
4. 所有建议进入现有审批；不建第二套 approve 链。

---

## 3. 两者共同的“不要做”

- 不建 `jkg_*` / `jpa_*` 表（未批准）。
- 不新增 `/api/v1/jkg/*` / `/api/v1/jpa/*` 路由。
- 不在 iOS 加 JKG/JPA 页面。
- 不把 `group_related()` 说成 JKG。
- 不把 Persona 主动程度说成 JPA。
- 不把研究报告/路线图当已批准设计。

---

*JKG/JPA 事实：`rg -n "jkg|jpa" jme/app src app` 在业务代码中无实现；只有治理模块的模块名白名单与 JMR 的注释。*
