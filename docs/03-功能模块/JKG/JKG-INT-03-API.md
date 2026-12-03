# JKG-INT-03 · 知识图谱只读 API

> 阶段：JKG-INT-03
> 状态：实现完成，**主 Agent 待验收**
> 模块：`jme/app/jkg/governance.py`、`jme/app/schemas/jkg.py`、`jme/app/api/routes/jkg.py`
>
> **注记（JKG-INT-04 之后）：** 本文件描述的是 **INT-03 的交付范围**。INT-04 在同一个
> router 上新增了 2 个 `POST` 管理动作（`/sync/tick`、`/sync/reconcile`）与 2 个 `GET`
> 端点（`/sync/status`、`/extraction/preview/{memory_id}`），路由表现在共 11 条。
> 因此下文 §0 的「全部 7 个端点都是 `GET`」只对 INT-03 交付时的 7 条成立，
> **不是当前路由表的完整清单**；完整的 11 条清单见本文件 §0 末尾的块引用，
> 新增端点的行为语义见 `docs/03-功能模块/JKG/JKG-INT-04-Lifecycle.md`。

## 0. 一句话契约

**只读。** 全部 7 个端点都是 `GET`，不注册任何写方法。HTTP 层没有创建节点、修改关系、
补建表的入口——即使调用方构造了 POST，路由表里也不存在。

> **适用范围（INT-04 注记）：** 上面这段描述的是 INT-03 交付时的 7 条路由。INT-04 之后
> 路由表新增了 4 条，本节其余契约（不返回记忆正文、出口脱敏）对新增端点同样成立，
> 但「全部 `GET`」与「路由表里也不存在 POST」两句只对那 7 条成立。当前完整路由表：
>
> | 方法 | 路径 | 阶段 |
> |---|---|---|
> | `GET` | `/status`、`/overview`、`/nodes`、`/nodes/{node_id}`、`/nodes/{node_id}/neighbors`、`/edges`、`/edges/{edge_id}` | INT-03 |
> | `GET` | `/sync/status` | INT-04 |
> | `POST` | `/sync/tick`、`/sync/reconcile` | INT-04 |
> | `GET` | `/extraction/preview/{memory_id}` | INT-04 |
>
> **为什么这 2 个 `POST` 不算「写记忆的 API」：**它们不接受任何图内容作为输入
> （参数只有 `limit` / `dry_run` / `after_memory_id` 这类控制项），不创建记忆、节点、
> 边或来源，也不建表。它们只做一件事：让**派生图**重新对齐权威表——遗忘/删除/合并后
> 让对应来源失效，状态回到 `ACTIVE` 时清掉自动失效标记。权威数据仍只能由 JME 自己的
> 写入路径产生。`PUT` / `PATCH` / `DELETE` 依然一条都没有。

**不返回记忆正文。** 来源信息只下发 `memory_id` / `memory_status` / `is_valid` /
`invalidated_at` / `invalidation_reason` 五个字段。服务端**从不**查询
`memory_records.content`。

**出口脱敏。** 每个响应载荷在序列化前都经过 `app/jkg/governance.py` 的
`sanitize_node_payload` / `sanitize_edge_payload`。

---

## 1. 鉴权

所有端点统一在 `main.py` 注册时挂载 `dependencies=[Depends(token_dependency)]`，
与项目内其它 router 一致。

```
X-API-Token: <JME API Token>
```

- 缺失或错误 token → `401`，统一错误信封。
- 令牌只走请求头，服务端不会把它写进响应体、日志或错误详情。

---

## 2. 通用约定

### 2.1 成功信封

列表类端点：

```json
{
  "data": [ ... ],
  "meta": {
    "page": 1,
    "page_size": 20,
    "total": 12,
    "total_pages": 1,
    "truncated": false,
    "scanned": null,
    "candidate_total": null
  }
}
```

对象类端点：`{ "data": { ... } }`

### 2.2 错误信封

```json
{
  "error": {
    "code": "jkg_schema_not_ready",
    "message": "JKG schema is not installed",
    "details": { "missing": ["jkg_nodes", "jkg_edges"] }
  }
}
```

### 2.3 分页语义

- `page` ≥ 1，`page_size` ∈ [1, 100]（= `query.MAX_PAGE_SIZE`）。
- 映射：`limit = page_size`，`offset = (page - 1) * page_size`。
- `page` 超出总页数 → `data: []`，`meta.total` 仍为真实总数（不是 0）。

### 2.4 截断语义（重要）

`meta.total` 的类型是 **`int | null`**，不是 `int`。

| 场景 | `total` | `truncated` | 含义 |
| --- | --- | --- | --- |
| 正常 | `12` | `false` | 真实总数 |
| 有效边扫描达上限 | `null` | `true` | 真实总数**未知**，只知扫了多少 |

规范要求：**不得**在 `total` 为 `null` 时用 `len(data)` 冒充。客户端必须把 `null`
渲染成「未知」（本项目显示 `—（扫描被截断）`），而不是数字。

### 2.5 脱敏语义

每个节点 / 关系载荷都带 `sensitivity` ∈ `PUBLIC` / `SENSITIVE` / `CREDENTIAL`。

| 判定 | 触发 | `name` / `display_name` / `canonical_name` | `metadata` | 标志位 |
| --- | --- | --- | --- | --- |
| `PUBLIC` | `evaluate()` → `DECISION_ALLOW` | 原样 | 原样 | — |
| `SENSITIVE` | `DECISION_HOLD` | 原样保留 | `null` | `metadata_redacted: true` |
| `CREDENTIAL` | `DECISION_DENY` | 替换为 `[REDACTED]` | `null` | `name_redacted: true`, `metadata_redacted: true` |

判定复用 `app/jmr/sensitive.py` 的 `evaluate()`，针对「实体标签 + metadata JSON 文本」
求值。没有新增、放宽或豁免任何隐私规则。命中的原始文本**绝不**出现在响应里。

---

## 3. 端点

### 3.1 `GET /api/v1/jkg/status`

**永远 200，永不抛错。** iOS 判断「功能关闭 / 表结构未就绪 / 可用」的唯一来源。

参数：无。

200 示例：

```json
{
  "enabled": true,
  "enabled_source": "settings",
  "state": "ready",
  "usable": true,
  "schema_ready": true,
  "missing_tables": [],
  "present_tables": ["jkg_nodes", "jkg_edges", "jkg_edge_sources"],
  "schema_version_expected": 1,
  "page_size": 20,
  "max_page_size": 100,
  "max_scan": 1000
}
```

`state` 取值：

| `state` | `usable` | 含义 | 补救方式 |
| --- | --- | --- | --- |
| `disabled` | `false` | 服务端开关关闭 | 运维开启配置项 |
| `schema_not_ready` | `false` | 开关开启但缺表 | 跑独立安装器建表 |
| `ready` | `true` | 正常 | — |

功能关闭时示例（`missing_tables` 为空，因为没去查表）：

```json
{ "enabled": false, "state": "disabled", "usable": false, "schema_ready": false,
  "missing_tables": [], "present_tables": [], "schema_version_expected": 1,
  "page_size": 20, "max_page_size": 100, "max_scan": 1000 }
```

错误码：401（鉴权）。

---

### 3.2 `GET /api/v1/jkg/overview`

概览计数 + 有界有效性扫描。

参数：无。

200 示例（未截断）：

```json
{
  "counts": { "nodes": 4, "edges": 2, "sources": 3, "invalidated_sources": 1 },
  "scanned_edges": 2,
  "valid_edges": 1,
  "invalid_edges": 1,
  "truncated": false,
  "orphan_edges": []
}
```

200 示例（扫描被截断）：

```json
{
  "counts": { "nodes": 4, "edges": 2000, "sources": 2100, "invalidated_sources": 5 },
  "scanned_edges": 500,
  "valid_edges": 480,
  "invalid_edges": 20,
  "truncated": true,
  "orphan_edges": []
}
```

字段语义：

- `counts.*` 来自精确 `COUNT(*)`，**始终是全表真实值**。
- `valid_edges` / `invalid_edges` 需要逐条读来源，只能描述**已扫描的**边。
  `truncated: true` 表示窗口没覆盖全表，此时这两个数字不是全表结论。
- `orphan_edges`：端点缺失的关系（最多若干条，用于诊断）。

错误码：401、503 `jkg_disabled`、503 `jkg_schema_not_ready`。

---

### 3.3 `GET /api/v1/jkg/nodes`

节点列表。

| 参数 | 类型 | 默认 | 约束 |
| --- | --- | --- | --- |
| `page` | int | 1 | ≥ 1 |
| `page_size` | int | 20 | 1..100 |
| `entity_type` | enum | — | `PERSON` / `PROJECT` / `EVENT` |
| `q` | string | — | 长度 ≤ 200，标签子串匹配 |

200 示例：

```json
{
  "data": [
    {
      "node_id": "n_01",
      "entity_type": "PERSON",
      "name": "Alice",
      "display_name": "Alice",
      "canonical_name": "Alice",
      "normalized_key": "alice",
      "source_memory_id": "m_01",
      "status": "ACTIVE",
      "generation": 1,
      "metadata": { "role": "engineer" },
      "created_at": "2026-11-17T02:00:00Z",
      "updated_at": "2026-11-17T02:00:00Z",
      "source_memory_status": "ACTIVE",
      "source_memory_valid": true,
      "sensitivity": "PUBLIC",
      "name_redacted": false,
      "metadata_redacted": false
    }
  ],
  "meta": {
    "page": 1, "page_size": 20, "total": 1, "total_pages": 1,
    "truncated": false, "scanned": null, "candidate_total": null
  }
}
```

关键字段：

- `source_memory_valid`：来源记忆当前是否仍有效。`false` 表示记忆已被删除/归档，
  该节点是**历史残留**，UI 必须标出。
- `sensitivity`：见 2.5。
- `name_redacted` / `metadata_redacted`：脱敏是否发生。

`q` 的匹配在已冻结的 `JkgRepository` 内完成（`contains(..., autoescape=True)`），
路由层不拼任何 SQL。

错误码：401、422（参数非法）、503 两个。

---

### 3.4 `GET /api/v1/jkg/nodes/{node_id}`

单节点详情 + 出/入关系 + 该节点的来源记忆摘要。

参数：路径 `node_id`。

200 示例：

```json
{
  "data": {
    "node": { "...": "同 3.3 的节点项" },
    "outgoing_edges": [
      {
        "edge_id": "e_01", "predicate": "WORKS_ON", "relation_type": "WORKS_ON",
        "subject_id": "n_01", "object_id": "n_02", "status": "ACTIVE",
        "generation": 1, "confidence": 0.9, "metadata": null,
        "recorded_at": "2026-11-17T02:00:00Z", "updated_at": "2026-11-17T02:00:00Z",
        "source_count": 1, "valid_source_count": 1, "is_valid": true,
        "sensitivity": "PUBLIC", "metadata_redacted": false,
        "sources": [
          {
            "source_id": "s_01", "edge_id": "e_01", "memory_id": "m_01",
            "memory_status": "ACTIVE", "created_at": "2026-11-17T02:00:00Z",
            "invalidated_at": null, "invalidation_reason": null, "is_valid": true
          }
        ]
      }
    ],
    "incoming_edges": [],
    "sources": [
      { "memory_id": "m_01", "memory_status": "ACTIVE", "is_valid": true }
    ],
    "edge_total": 1,
    "edges_truncated": false
  }
}
```

语义要点：

- 关系用 `valid_only=False` 读取，**故意包含失效关系**，每条带 `is_valid`。
  详情页的职责是让人看到「这条事实已经失效」，而不是隐藏它。
- `edges_truncated: true` 时 `edge_total` 可能为 `null`（未知），
  UI 应显示未知而不是「0 条」。
- 节点不存在 → `404`。

错误码：401、404、503 两个。

---

### 3.5 `GET /api/v1/jkg/nodes/{node_id}/neighbors`

一跳邻居。

| 参数 | 类型 | 默认 | 约束 |
| --- | --- | --- | --- |
| `direction` | enum | `both` | `outgoing` / `incoming` / `both` |
| `predicate` | enum | — | `WORKS_ON` / `ATTENDS` / `BELONGS_TO` / `KNOWS` |
| `valid_only` | bool | `true` | — |
| `page` | int | 1 | ≥ 1 |
| `page_size` | int | 20 | 1..100 |

200 示例：

```json
{
  "data": [
    {
      "node": { "...": "节点项" },
      "edge": { "...": "关系项" },
      "direction": "outgoing"
    }
  ],
  "meta": {
    "page": 1, "page_size": 20, "total": 1, "total_pages": 1,
    "truncated": false, "scanned": null, "candidate_total": null
  }
}
```

- `direction` 是**逐条**给出的：每个邻居明确是出边还是入边，不会是 `both`。
- `scanned` / `candidate_total` 原样透传服务的扫描范围（`valid_only=true` 时可能
  发生截断，此时 `totoal` 为 `null`）。

错误码：401、404、422、503 两个。

---

### 3.6 `GET /api/v1/jkg/edges`

关系列表。

| 参数 | 类型 | 默认 | 约束 |
| --- | --- | --- | --- |
| `node_id` | string | — | 只看该节点相关的关系 |
| `predicate` | enum | — | 同 3.5 |
| `direction` | enum | `both` | 同 3.5（仅配合 `node_id` 生效） |
| `valid_only` | bool | **`true`** | — |
| `page` | int | 1 | ≥ 1 |
| `page_size` | int | 20 | 1..100 |

响应结构与 3.3 同形，`data` 中是关系项（含 `sources`）。

语义要点：

- `valid_only=true`（默认）只保留**至少有一个有效来源**的关系。
  这样「记忆已删除」的事实不会继续以有效关系的样子出现。
- `valid_only=false` 会把全部关系列出来，每条带 `is_valid`，便于诊断。
- 注意：**一个来源失效不该让整条关系消失**。只要还有效来源，`is_valid` 仍为
  `true`，`valid_source_count` 会降下来。只有全部来源失效才 `is_valid: false`。
- `valid_only=true` 且扫描达上限 → `meta.total: null` + `meta.truncated: true`。

错误码：401、422、503 两个。

---

### 3.7 `GET /api/v1/jkg/edges/{edge_id}`

关系详情 + **全部**来源（含失效来源与失效原因）。

参数：路径 `edge_id`。

200 示例：

```json
{
  "data": {
    "edge_id": "e_01", "predicate": "WORKS_ON", "relation_type": "WORKS_ON",
    "subject_id": "n_01", "object_id": "n_02", "status": "ACTIVE",
    "generation": 1, "confidence": 0.9, "metadata": null,
    "recorded_at": "2026-11-17T02:00:00Z", "updated_at": "2026-11-17T02:00:00Z",
    "source_count": 2, "valid_source_count": 1, "is_valid": true,
    "sensitivity": "PUBLIC", "metadata_redacted": false,
    "sources": [
      {
        "source_id": "s_01", "edge_id": "e_01", "memory_id": "m_01",
        "memory_status": "ACTIVE", "created_at": "2026-11-17T02:00:00Z",
        "invalidated_at": null, "invalidation_reason": null, "is_valid": true
      },
      {
        "source_id": "s_02", "edge_id": "e_01", "memory_id": "m_02",
        "memory_status": "DELETED", "created_at": "2026-11-17T02:00:00Z",
        "invalidated_at": "2026-11-18T02:00:00Z",
        "invalidation_reason": "MEMORY_DELETED", "is_valid": false
      }
    ]
  }
}
```

- 失效来源**不隐藏**：`invalidation_reason` 是排查依据。
- 来源字段中**没有** `content`、`text`、`snippet` 之类的字段，也不可能有。

错误码：401、404、503 两个。

---

## 4. 降级行为矩阵

> **适用范围（INT-04 注记）：** 下表描述 INT-03 的 7 条路由（`/status` 与其余 6 条）。
> INT-04 新增的 4 条不按这个矩阵降级：`GET /sync/status` 与 `POST /sync/tick`、
> `POST /sync/reconcile` 在 `disabled` / `schema_not_ready` 下都返回 **200**（后两者带
> `skipped: true`、`wrote: false`），只有 `GET /extraction/preview/{memory_id}` 仍返回 503。

| `state` | `/status` | 其余 6 个端点 |
| --- | --- | --- |
| `disabled` | 200，`usable: false` | `503` `jkg_disabled` |
| `schema_not_ready` | 200，`usable: false`，带 `missing_tables` | `503` `jkg_schema_not_ready`（`details.missing` 列缺失表） |
| `ready` | 200，`usable: true` | 正常 |

错误由 `container.jkg_query_service` 抛出的 `JmeError` 子类冒泡到统一 handler 生成，
路由层**不** try/except 吞掉——吞掉会让「表没装」看起来像「没有数据」。

---

## 5. 负向保证（可被审计的点）

1. 路由模块只出现 `@router.get`，没有 `@router.post/put/patch/delete`。
   **（INT-04 注记：本句只对 INT-03 的 7 条成立。当前模块另有 `POST /sync/tick` 与
   `POST /sync/reconcile` 两个管理动作；`put` / `patch` / `delete` 仍然一条也没有。）**
2. 路由模块不 import 任何数据库连接、engine、session 工厂。
3. 路由模块不引用 `memory_records`；来源字段由 `jkg_edge_sources` 与一次性
   状态查询得出。
4. `/status` 是唯一不抛错的端点，且它只读 adapter 的健康快照。
   **（INT-04 注记：现在还有 `GET /sync/status`，它同样三态都 200、只读游标与上次
   tick 摘要，不建任何东西。）**
5. 任何请求路径都不会触发表创建：schema 安装只在独立安装器中发生。
6. 所有响应载荷先过 `sanitize_*`，包括 `PUBLIC` 载荷（幂等，但保证不漏路径）。

---

## 6. JKG-INT-02 Read Service 增补

> 本节由 JKG-INT-02 Read Service 任务新增。上文 §0「全部 `GET`」「只读」等契约不变：
> 新增的两项都是只读 `GET`，不写库，不建表。`/nodes` 的分页、排序、`total` 语义不变。

### 6.1 `GET /api/v1/jkg/nodes` 新增 `status` 参数

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `status` | `ACTIVE` \| `INVALID`（可选） | 不过滤 | 对节点自身的 `status` 做精确匹配 |

- 其他值一律 `422` `validation_error`（FastAPI 请求层校验）。
- 与 `entity_type`、`q` 可组合；`meta.total` 仍是精确 `COUNT(*)`。
- 节点仍然**不被隐藏**：`source_memory_status` / `source_memory_valid` 照常标注。

### 6.2 `GET /api/v1/jkg/nodes/{node_id}/traverse`（有界多跳）

| 参数 | 默认 | 范围 | 说明 |
|---|---|---|---|
| `hops` | `1` | `1`–`3` | 最多展开的层数；根为第 0 跳 |
| `direction` | `both` | `outgoing` / `incoming` / `both` | 沿哪个方向扩展 |
| `predicate` | 不过滤 | 封闭词表 | 只沿该关系扩展 |
| `valid_only` | `true` | bool | `true` 时只沿 `is_valid` 的边扩展；`false` 时无效边也返回 |
| `max_nodes` | `50` | `1`–`100` | 返回节点数硬上限（含根） |
| `max_edges` | `200` | `1`–`1000` | 返回关系数硬上限 |

硬上限常量（`app/jkg/query.py`）：`MAX_TRAVERSAL_HOPS=3`、`MAX_TRAVERSAL_NODES=100`、
`MAX_TRAVERSAL_EDGES=1000`；另有一个全局扫描预算 `MAX_TRAVERSAL_SCAN=5000`（一次遍历
最多读取的候选关系行数，跨所有跳合计）。每次 `list_edges` 读取还受 `MAX_SCAN` 与页大小约束。

**返回结构**（`DataEnvelope[JkgTraversalResponse]`，`extra="forbid"`）：

```json
{
  "data": {
    "root_id": "…",
    "hops": 2,
    "direction": "both",
    "nodes": [{"node": {…JkgNodeItem…}, "hop": 0}, {"node": {…}, "hop": 1}],
    "edges": [{…JkgEdgeItem，sources 恒为 []…}],
    "truncated": false,
    "visited_nodes": 3,
    "visited_edges": 2,
    "limits": {"hops": 2, "max_nodes": 50, "max_edges": 200}
  }
}
```

**遍历规则**

- 广度优先；每个节点最多返回一次，取**最先到达**的跳数（最小跳数）。`visited` 集合防环。
- 同一层内按仓库既有 `recorded_at, edge_id` 顺序，结果确定、可复现。
- 每条返回的关系，两端节点都在 `nodes` 中；关系只在它被扩展时才返回（跨到已访问节点的边也会返回）。
- 根不存在 → `404` `not_found`；参数越界或非法枚举 → `422` `validation_error`。

**截断语义（`truncated`）**

- 任一硬闸（`max_nodes`、`max_edges`、扫描预算）在「还有一个本应加入的项」时触发，
  立即停止扩展并置 `truncated=true`。恰好装满上限而无更多项时**不算截断**。
- 截断从不静默，也从不超发：`visited_nodes ≤ max_nodes`，`visited_edges ≤ max_edges`。

**失效节点与边**

- 节点：不隐藏。`source_memory_status` / `source_memory_valid` 标注其来源记忆的当前状态；
  来源被遗忘的节点仍会出现在结果中，且 `source_memory_valid=false`。
- 边：`valid_only=true`（默认）时，没有任何有效来源的边既不沿其扩展，也不返回；
  `valid_only=false` 时返回并标注 `is_valid=false`。多来源的边只要有一个有效来源即有效。
- 读时即时生效：只改权威表状态、尚未经过生命周期同步的遗忘，也会立即体现在结果中。

**来源只到 id / 状态 / 有效性**

- 遍历返回的边**不含** `sources` 明细（`include_sources` 关闭）。需要来源时调用
  `GET /api/v1/jkg/edges/{edge_id}`。边上仍有 `source_count` / `valid_source_count` / `is_valid`。
- 响应不含任何记忆正文（`content`）。

**出口与错误**

- 所有节点与边先过 `sanitize_node_payload` / `sanitize_edge_payload`，再进入 Pydantic 模型；
  凭据形状的标签以 `[REDACTED]` 返回，`sensitivity=CREDENTIAL`。
- 关闭态 / 缺表态：`503` `jkg_disabled` / `jkg_schema_not_ready`，与其它数据端点一致，且不建表。
- 未携带或错误的 token：`401`。

---

## 7. JKG-INT-05 历史建图（Init）

> 本节的端点会写入派生图，不属于上文只读数据 API。全部要求 `X-API-Token`；
> 关闭态 / 缺表返回 `503`；不会创建表，也不会写权威记忆。

### 7.1 `GET /api/v1/jkg/init/preview`

只读预览，返回 `eligible_memories`（`ACTIVE`/`ARCHIVED` 且 `created_at <= snapshot_at`）、
当前图计数、规则版本、支持的实体/关系、`attributes_supported=false`、
`p1_available`（`p1_tasks` / `p1_task_events` 是否存在）和说明。

### 7.2 任务端点

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/init/tasks` | 创建 PENDING 任务；body `{batch_size:20, mode:"full"}`；201 |
| GET | `/init/tasks` | `status`、`limit`（1–100）、`offset`；按创建时间新到旧 |
| GET | `/init/tasks/{id}` | 单任务；未知 id -> `404 jkg_init_task_not_found` |
| POST | `/init/tasks/{id}/run?max_batches=1` | 推进 1–20 批；`RUNNING` 表示继续调用 |
| POST | `/init/tasks/{id}/pause` | RUNNING -> PAUSED |
| POST | `/init/tasks/{id}/resume` | PAUSED -> RUNNING |
| POST | `/init/tasks/{id}/cancel` | CREATED/RUNNING/PAUSED -> CANCELLED |
| POST | `/init/tasks/{id}/retry` | FAILED -> PENDING，保留游标和计数 |
| POST | `/init/tasks/{id}/retry-failed` | 为 COMPLETED 且有失败的任务创建 retry 任务；201 |
| GET | `/init/tasks/{id}/failures` | 失败列表；`limit`/`offset`；`failed_total` 为真实总数 |

任务载荷的 `progress` 包含 `total/scanned/processed/skipped/governance_rejected/failed/
nodes_added/edges_added/sources_added/nodes_matched/percent/phase`；`failures` 只含
`memory_id/error_type/error_code`，不含记忆正文。服务端最多保留 100 条失败明细、
1000 个可重试 memory id。

### 7.3 运行语义

- 扫描按 `(created_at, id)` 键集分页，快照上界为创建任务时的 `snapshot_at`；每批结束写回
  cursor 和计数。暂停/取消在记忆边界生效，不会丢失已处理批次的进度。
- 扫描完成后执行收尾：`reconcile` 遍历已有图来源 -> 把生命周期游标**回退到 `snapshot_at`**
  -> 连续 `tick` 到审计 feed 排空。回退不是“跳到最新”，而是确保初始化期间写入的审计事件
  不漏；所有写入幂等，重复回放只会增加 `nodes_matched`。
- 单条记忆失败只记录 `memory_id/error_type/error_code`，任务可继续完成；`retry-failed` 可
  针对这些记忆创建 retry 任务。未预期异常使任务 FAILED，`error_code=jkg_init_failed`。
- 同一进程内只允许一个 `JKG_INIT` 处于 RUNNING；第二个 run 返回
  `409 jkg_init_conflict`。状态不允许的操作返回 `409 jkg_init_invalid_state`；
  P1 表缺失返回 `409 p1_schema_missing`。
- 运行 `POST /sync/tick` 时也会抽取 `CREATE`/`IMPORT`/`RESTORE`/内容变更的活记忆；
  `sync/tick` 响应额外返回 `ingested_processed`、`ingested_skipped`、`ingested_failed`、
  `governance_rejected` 四个整数计数。

### 7.4 数据安全

- 只读权威记忆（经 `ModuleProjection`），只写 `jkg_nodes`/`jkg_edges`/`jkg_edge_sources`。
- 复用 JMR `evaluate` 与个人敏感六类过滤；凭据、需双重授权、个人敏感、提示注入等
  不写图，失败/跳过只记录稳定代码。
- 不新增表/字段/迁移；不修改 `memory_records`、`memory_audit_logs` 或 `p1_tasks` 以外的数据。
