# JKG-INT-04 · JME 生命周期同步

> 阶段：JKG-INT-04
> 状态：已实现，主 Agent 待验收
> 上游设计：`docs/03-功能模块/JKG/JKG-INT-00-Integration-Design.md` §9 阶段 3、§10 D7/D8/D9/D17
> 本阶段不改数据库版本（仍 v6）、不新增表、不改 JME 核心。

---

## 1. 事实源

JME 侧的每条生命周期变化都已经落在 `memory_audit_logs`（`jme/app/database/models.py::MemoryAuditLog`）。
JKG 不再监听任何 JME 服务，也不 import 任何 JME 服务：它只周期性地把这张表的一个**只读投影**
读出来，据此对齐自己的派生图。

本阶段只读四个字段：

| 字段 | 用途 |
|---|---|
| `id` | 游标的第二段（同一时间戳内的稳定次序） |
| `memory_id` | 决定要同步哪条记忆 |
| `action` | 决定这条记忆属于哪一类生命周期 |
| `created_at` | 游标的第一段（字符串 ISO8601，与库内序一致） |

**不读**：`detail_json`（可能含正文）、`actor`（人类标签，对派生无意义）。

这条读取路径必须走 `ReadOnlyProjection`：它是唯一持有 `mode=ro` 连接的地方，
`ModuleProjection` 只拿到一个不透明 token，既不拿到路径也不拿到可调用对象。
用 `manager.session()` 去读审计表会绕过只读令牌边界，本阶段不做这件事。

---

## 2. 六类生命周期的处理矩阵

| JME action | 记忆的 `status` | JKG 动作 | 结果 |
|---|---|---|---|
| `CREATE` | `ACTIVE` | `sync_memory` | 无派生行可动；**不自动写图** |
| `UPDATE` / `CORRECTION_*` | `ACTIVE` | `mark_stale` + `sync_memory` | 全部来源 `CONTENT_UPDATED_STALE`，边 `INVALID` |
| `ARCHIVE` | `ARCHIVED` | `sync_memory` | **来源仍有效**，边仍 `ACTIVE`；下游标注状态 |
| `RESTORE` | `ACTIVE` | `sync_memory` | 无多余变更（本来就没失效） |
| `SOFT_DELETE` | `DELETED` | `sync_memory` | 来源 `MEMORY_DELETED`，边 `INVALID` |
| `AUTO_EXPIRE` | `DELETED` | `sync_memory` | 同上 |
| `FORGET_*`（真实批准链） | `DELETED` | `sync_memory` | 同上；名为失效、实为遗忘，与 JMR 同事务 void 派生行的语义一致 |
| `MERGE_CONFIRM` / 合并 | 被并者 `MERGED`，产品者 `ACTIVE` | `sync_memory` | 被并来源 `MEMORY_MERGED` 失效，产品来源保持有效 |
| 未知 action | 任意 | 只 `sync_memory` | 安全幂等下限；名字进 `unknown_actions` 供观察 |

三类判断都来自 `jme/app/jkg/normalization.py` 的冻结集合，本阶段没有重新定义：

```python
VALID_SOURCE_STATUSES   = frozenset({"ACTIVE", "ARCHIVED"})
INVALID_SOURCE_STATUSES = frozenset({"DELETED", "MERGED"})
```

---

## 3. 归档 ≠ 删除

这是本阶段最容易做错的地方，所以单独写明。

`ARCHIVED` 在 `VALID_SOURCE_STATUSES` 里。归档的含义是「这条记忆不再出现在日常列表，
但它说的仍然是事实」。因此：

* 归档**不**让来源失效：`jkg_edge_sources.invalidated_at` 保持 `None`；
* 归档**不**让边失效：`jkg_edges.status` 保持 `ACTIVE`；
* 下游只**标注**：节点/边 API 返回 `source_memory_status = "ARCHIVED"` 与
  `source_memory_valid = true`，让读者知道来源已归档，但知识仍然成立。

删除（`DELETED`）与合并（`MERGED`）才是失效：它们在 `INVALID_SOURCE_STATUSES` 里，
`sync_memory` 给来源打上 `MEMORY_<STATUS>` 原因并重算边状态。

对应设计条目：D9（归档不是删除）、D17（有效来源集合）。测试锁在
`test_archive_keeps_the_source_valid` / `test_archived_source_is_reported_as_archived_but_valid`。

---

## 4. 修改的 stale 语义

### 4.1 问题

`sync_memory` 处理的是「记忆的状态」。`UPDATE` 不改变状态（`ACTIVE → ACTIVE`），
所以只调 `sync_memory` 时旧来源会**继续保持有效** —— 一条被改写的旧事实仍然以有效边的
形态留在图里。这是不能接受的。

### 4.2 实现

`UPDATE`（以及任何 `CORRECTION` 前缀）额外触发 `_mark_stale(memory_id)`：

* 把该 memory 的全部 `jkg_edge_sources` 的 `invalidated_at` 设为 now；
* `invalidation_reason = "CONTENT_UPDATED_STALE"`；
* 重算受影响边的状态（有效来源归零 → `INVALID`）。

### 4.3 为什么原因码不是 `MEMORY_` 前缀

`sync_memory` 的复活条件是：

```python
if status in VALID_SOURCE_STATUSES:
    if source.invalidated_at is not None and _is_auto_reason(source.invalidation_reason):
        source.invalidated_at = None      # 复活
```

而 `_is_auto_reason` 的实现是 `str(reason).startswith("MEMORY_")`。

所以任何一个以 `MEMORY_` 开头的原因都会被下一次 `sync_memory` 当成「因为状态变坏而自动
失效」，只要状态回到 `ACTIVE` 就会被清掉。**如果 stale 用 `MEMORY_CONTENT_UPDATED`，
那么「改一条记忆 → 下一次任何同步」就会让旧事实复活**，整个机制形同虚设。

这就是 `CONTENT_UPDATED_STALE` 不用前缀的全部理由，也是它唯一必须成立的性质。
`test_stale_reason_does_not_start_with_the_auto_prefix` 与
`test_a_second_sync_memory_does_not_revive_a_stale_source` 一起锁住它。

### 4.4 幂等

已经标过 stale 的来源不重复计数：`invalidated_at` 非空即跳过。第二次 tick 的
`marked_stale` 为 0（`test_a_second_tick_does_not_double_count_stale`）。

### 4.5 与状态失效的区别

| 原因 | 谁写 | 会被 `sync_memory` 复活吗 |
|---|---|---|
| `MEMORY_DELETED` / `MEMORY_MERGED` / `MEMORY_MISSING` | `sync_memory` | 会（状态回到 `ACTIVE` 时） |
| `CONTENT_UPDATED_STALE` | `_mark_stale` | **不会** |

两者语义不同：前者说「来源现在不可用」，后者说「来源说的已经不是现在的事实」。
即使状态回到 `ACTIVE`，被改写的旧正文也不该重新变成有效知识 —— 它需要重新抽取才能回来。

---

## 5. 游标、重叠窗口、幂等、失败隔离、dry_run

### 5.1 游标

只写三条 `system_settings` 键（JMR-05 的 `jmr.scheduler.*` 先例）：

| 键 | 值 |
|---|---|
| `jkg.sync.cursor` | `{"version": 1, "created_at": "...", "id": "..."}` |
| `jkg.sync.last_tick` | 上一次 tick 的摘要（`run_id` + 计数，无正文） |
| `jkg.sync.version` | 规则/游标格式版本 |

不新增表，不改 `MIGRATIONS` 版本号。损坏的游标（非法 JSON、字段类型不对）视为空游标
从头开始，并在返回里带 `cursor_recovered=True` —— 静默崩会让同步永久卡死。

### 5.2 重叠窗口

`created_at` 是字符串时间戳，游标只能表达「我读到这里」。并发写入可能在
「读完之后、写游标之前」插进来一条时间戳更早的行，纯 keyset 会漏掉它。

所以实际起点是 `cursor.created_at - overlap_seconds`（默认 60 秒，用
`datetime.fromisoformat` 计算后再序列化；解析失败则不做重叠）。这是**故意冗余读**：
下游 `sync_memory` 幂等、`_mark_stale` 幂等，重放一行的代价是一次空转，漏掉一行的代价是
一条已遗忘的事实继续有效。取舍明确。

`overlap_seconds` 写进返回值，让这段语义在调用方可见。

### 5.3 幂等

* `sync_memory` 只在状态真的需要改变时才动行，重复调用计数为 0；
* `_mark_stale` 跳过已失效来源；
* 游标只在成功后推进位置，重放同一批不会产生新写入。

### 5.4 失败隔离

逐个 memory 处理，每条包在 `try/except Exception` 里。失败记录
`{memory_id, error_type, error_code}` 后继续下一条：

* **不**把异常原文写进返回值或日志 —— `safe_error_message` 会脱敏密钥，但记忆正文
  不是密钥，它会原样通过并落到 HTTP 响应里；
* 失败时游标**仍然推进**（单条坏记忆不能永久阻塞后续），但 `ok=False`。

`test_the_error_record_never_contains_the_exception_text` 锁住这一点。

### 5.5 dry_run

`dry_run=True` 走完全相同的读路径与决策路径，但不写游标、不写 `jkg_*`、不写
`system_settings`。返回里的 `wrote=False` 如实反映。这条给运维在真实库上「先看一眼」用。

---

## 6. C3 边界

本阶段的抽取器 `jme/app/jkg/extraction.py` 是**纯函数**：

* 不写任何表（不 import `JkgService`，结构上无法写图）；
* 不开任何连接（不 import `sqlite3` / 引擎 / 会话）；
* 不构造 prompt、不 import 任何 provider、不发网络请求、不做 embedding；
* 不引入持久化候选表：候选只在内存中形成并返回，预览即止。

`test_extraction_writes_no_jkg_rows`、`test_extraction_module_imports_no_network_or_model_dependency`、
`test_extraction_module_imports_no_write_service` 三条锁住它。

约定：**新增/修改路径不自动写 `jkg_*`**。图写入只能由显式测试或显式管理员调用
（`POST /sync/tick`、`POST /sync/reconcile`）触发。

---

## 7. 抽取规则与隐私门

### 7.1 规则

8 条窄句式，中英各 4 条，只覆盖已批准的类型集合：

| 句式 | 关系 | 主语类型 | 宾语类型 |
|---|---|---|---|
| `X 负责 Y` | `WORKS_ON` | `PERSON` | `PROJECT` |
| `X 参与 Y` / `X 参加 Y` | `ATTENDS` | `PERSON` | `EVENT` |
| `X 属于 Y` | `BELONGS_TO` | `EVENT` | `PROJECT` |
| `X 认识 Y` | `KNOWS` | `PERSON` | `PERSON` |
| `X works on Y` | `WORKS_ON` | `PERSON` | `PROJECT` |
| `X attends Y` | `ATTENDS` | `PERSON` | `EVENT` |
| `X belongs to Y` | `BELONGS_TO` | `EVENT` | `PROJECT` |
| `X knows Y` | `KNOWS` | `PERSON` | `PERSON` |

不匹配就不产出。一条子句里出现两个规则关键字（`Alice 负责 X 负责 Y`）或两个不同关键字
（`Alice 负责 X 并且认识 Y`）时整条拒绝，记 `AMBIGUOUS_CLAUSE` —— 宁可少抽，不猜方向。

名称长度 1..64，去首尾空白与包裹标点；`normalized_key` 一律由
`normalization.canonicalize_entity_name` / `normalize_entity_name` 生成，不自己写折叠逻辑。
类型一律过 `validate_entity_type` / `validate_relation_type`。自环（规范化后同键）拒绝。

`RULE_VERSION = "jkg-rules/1"`，写进每条结果。每次规则变更必须递增。

### 7.2 隐私门

先用 `evaluate(text)` 对**整条正文**求决策：

| 决策 | eligible | 产出 | rejection |
|---|---|---|---|
| `DENY`（凭证） | `False` | 无 | `CREDENTIAL_PRESENT` |
| `HOLD`（PII） | `False` | 无 | `SENSITIVE_DUAL_AUTH_REQUIRED` |
| `ALLOW` | 视来源状态 | 正常抽取 | — |

`ALLOW` 之后，**每个候选实体名**再单独跑一次 `evaluate(name)`：

* 判 DENY → 丢该候选（`CANDIDATE_DENIED`）；
* 判 HOLD → 丢该候选（`SENSITIVE_DUAL_AUTH_REQUIRED`），PII 不入图；
* 端点被丢的边一起丢（`ENDPOINT_DROPPED`）。

一个坏候选不得带走整条记忆 —— `test_candidate_level_rejection_does_not_drop_the_whole_memory`
覆盖这一点。

来源状态不在 `VALID_SOURCE_STATUSES` 里（`DELETED` / `MERGED`）时也不可抽取，
记 `SOURCE_NOT_EXTRACTABLE`。`ARCHIVED` 仍可抽取。

---

## 8. B-1 / B-2 / B-3 在本阶段的落点

### B-1 · 宽容凭证形态

既有结论：凭证识别不能只认 `api_key: sk-...` 这类标准形状，`密码 hunter2` /
`密码是 hunter2` / `passwd=abc12345` 也必须 DENY。

落点：抽取模块把 `evaluate()` 作为**准入前置**，不是后置过滤器。三条样本都在
`test_wide_credential_shapes_are_denied_and_extract_nothing` 里参数化断言
（`decision == "DENY"` 且零候选），且 `test_credential_body_leaks_no_matched_value`
证明命中值不进返回值。

### B-2 · prompt 隔离与日志脱敏

**prompt 隔离**：本模块不构造任何 prompt，不 import 任何 provider。用源码静态断言
（而非 `sys.modules` 断言）来锁：`sys.modules` 只反映「断言那一刻」的导入状态，会被测试
顺序与惰性 import 影响；源码断言锁住的是「模块文本里根本没有出现这些名字」。

**日志脱敏的真实生产调用点**：`jme/app/jkg/lifecycle.py` 里，每一处 `logger.*` 的
payload 都先过 `redact_for_log`：

```python
logger.info("jkg.sync.tick %s", redact_for_log({...}))
logger.warning("jkg.sync.memory_failed %s", redact_for_log({...}))
```

这是 B-2 在本阶段的真实接线处 —— 不是只写在 import 列表里。
`test_redact_for_log_is_actually_used_by_the_tick` 用计数包装证明它在 tick 路径上
确实被调用；`test_logs_never_contain_the_memory_body` 与
`test_logs_do_not_contain_the_actor_text` 用 `caplog` 断言正文标记与 actor 文本都不出现。

日志只记：`run_id` / 计数 / `memory_id` / `action` / 错误类型与错误码。

### B-3 · 读时有效性一致

既有结论：API 返回的 `source_memory_valid` 必须与权威表一致，不能由读侧临时推算。

落点：tick 之后 `list_nodes` / `get_node` / `list_edges` / `get_edge` 的
`source_memory_valid`、`source_memory_status`、`valid_source_count` 全部来自同样的
投影读取。`test_read_side_validity_matches_the_authority_after_a_tick` 与
`test_node_detail_validity_is_consistent_after_an_archive` 锁住。

---

## 9. 只读审计 feed 的边界

在 `jme/app/governance/projection.py` 上**只新增**：

* `ModuleProjection.read_audit_entries(after_created_at, after_id, limit)`
* `ReadOnlyProjection.read_audit_entries(...)`（走自己的 `_db_path`，给 JMR/JPA 复用）

被新增的模块级私有函数 `_read_audit_entries` / `_query_audit_by_token` 沿用既有的
token → `_path_for` → `_open_readonly` 路径，连接仍是 `mode=ro`。

约束：

* 只 `SELECT id, memory_id, action, created_at`；
* `ORDER BY created_at ASC, id ASC`，keyset 条件与排序键一致，两者不会漂移；
* `limit` 夹在 1..1000；
* 返回 `Tuple[MappingProxyType, ...]`（不可变）；
* 表不存在时返回空 tuple 而不抛错 —— 「这个库没有审计历史」不该变成「同步坏了」；
* `assert_read_only()` 仍必须 `read_only=True` 且 `write_methods == []`，新方法名不以
  write/save/create/update/delete/insert 开头。

既有方法、常量、`_READ_COLUMNS` 一行未改。

---

## 10. 未做的事与后续阶段

**本阶段明确没做**：

1. **没有自动抽取入图**。抽取器只产出预览；把候选变成 `jkg_nodes` / `jkg_edges` 需要
   一个显式的、带审批的写入路径，那是下一阶段的事。本阶段图里出现的数据全部来自测试或
   既有的显式写入服务。
2. **没有守护线程 / asyncio 后台任务 / 定时器 / APScheduler**。只有被动
   `tick()`，由 HTTP 或测试显式调用。启动时不跑任何同步。
3. **没有 LLM、没有网络、没有 embedding**。抽取是纯规则。
4. **没有新增表、没有 DDL、没改 `MIGRATIONS` 版本号（仍 v6）**。
5. **没有改 JME 核心**。生命周期服务、遗忘服务、记忆服务、仓储一行未动。
6. **reconcile 不跑 stale 检查**。reconcile 没有审计窗口，因此没有「正文变了」的证据；
   让它猜 stale 会把「状态正确」和「内容新鲜」混为一谈。
7. **重叠窗口是固定的 60 秒**，没有做成自适应。真实负载下的合适值需要观测数据才能定。

**后续阶段**：

* 抽取候选的显式审批写入路径（含去重与冲突合并）；
* stale 之后的重新抽取：目前 `CONTENT_UPDATED_STALE` 只是让旧事实失效，新事实要靠
  后续的抽取流程补回来；
* 游标与 `last_tick` 的观测面板（本阶段只暴露在 `/sync/status`）；
* 多实例下的 tick 互斥（当前假设单写者；并发 tick 会重复处理，但幂等所以不会错）。
