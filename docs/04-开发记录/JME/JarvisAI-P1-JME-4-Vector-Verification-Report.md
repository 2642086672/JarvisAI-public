# JarvisAI P1 · JME-4 向量索引与混合检索 — 运行验证报告

| 项目 | 内容 |
| --- | --- |
| 阶段 | JME-4（Embedding / Qdrant / 混合检索） |
| 验证时间 | 2026-11-11 |
| 服务版本 | `1.0.0` |
| Schema 版本 | `4`（`hybrid_vector_index`） |
| 自动化测试 | 196 passed |
| 服务绑定 | `127.0.0.1:8777`（localhost-only） |
| Git 提交 | 未提交 |

---

## 1. localhost-only 检查

**结果：PASS**

| 检查项 | 实际值 |
| --- | --- |
| 进程环境变量 | 无 `JME_*` 变量（`JME_ALLOW_REMOTE` / `JME_LAN_TEST` 均未设置） |
| 配置默认 host | `127.0.0.1` |
| 实际监听 | `TCP 127.0.0.1:8777 LISTENING` |
| 外部接口监听 | 无 `0.0.0.0:8777` |

服务已恢复为仅本机可访问。未设置 `JME_LAN_TEST=1`，因此 `/api-test` 页面也未注册。

---

## 2. Embedding 状态检查

**结果：PASS — 实际加载的是 BGE 模型，不是 deterministic 测试 Provider**

```
GET /api/v1/embedding/status
{
  "provider": "fastembed",
  "model_name": "BAAI/bge-small-zh-v1.5",
  "version": "1.0",
  "dimension": 512,
  "is_available": true,
  "device": "cpu",
  "error": null
}
```

- `fastembed 0.9.1` 已安装，模型缓存位于 `data/models/models--Qdrant--bge-small-zh-v1.5`。
- 若初始化失败，`create_embedding_provider` 会回退到 `DeterministicEmbeddingProvider`，
  此时 `provider` 会显示 `deterministic`、`model_name` 会带 `fallback-` 前缀。
  当前两者都没有出现，确认是真实 BGE。

### 2.1 独立语义相似度验证

用同一 provider 直接计算余弦相似度（不经过搜索接口）：

| 文本 A | 文本 B | 余弦相似度 |
| --- | --- | --- |
| `去海边度假放松` | `用户喜欢海边，尤其对舟山有较深的情感联系` | **0.5024** |
| `宠物猫` | `用户养了两只猫` | **0.6405** |
| `今天天气怎么样` | `用户养了两只猫`（无关对照） | 0.2742 |

语义相关的句子相似度明显高于无关句子，符合真实语义模型特征；
deterministic ngram 哈希对无共同 token 的文本会接近 0，不可能出现 0.50/0.64。

---

## 3. 全量向量索引

**结果：PASS（32 条 ACTIVE 全部完成索引）**

索引前：

```
total_points: 0
sqlite_status_counts: {"PENDING": 32, "INDEXED": 0, "FAILED": 0}
```

执行 `POST /api/v1/memories/index/rebuild`：

```json
{
  "total_records": 32,
  "indexed": 32,
  "failed": 0,
  "duration_ms": 2992.25,
  "embedding_model": "BAAI/bge-small-zh-v1.5",
  "status": "completed"
}
```

索引后：

```
total_points: 32
sqlite_status_counts: {"PENDING": 0, "INDEXED": 32, "FAILED": 0}
last_rebuilt_at: 2026-11-11T03:10:36Z
vector_index_meta:
  active_embedding_model      = BAAI/bge-small-zh-v1.5
  active_embedding_dimension  = 512
  last_rebuild_at             = 2026-11-11T03:10:36Z
  rebuild_status              = completed
```

### 3.1 关于「33 条」的说明（重要）

SQLite 中 `memory_records` 共 **34** 行（本轮新增 1 条用于 CRUD 验证后已软删除）：

| 状态 | 数量 | 是否进入向量索引 |
| --- | --- | --- |
| ACTIVE | 32 | 是（全部 INDEXED） |
| DELETED | 2 | 否 |

被排除的两条：

1. `16e7b519ae1b499b89479b395fed4389` — JME-1 验收时的软删除记录
2. `eb52d695583f4266884c260edb9293d5` — 本轮 CRUD 验证新建后软删除的记录

`rebuild_index` 使用 `get_all_active_records()`，**只索引 ACTIVE 记录**。
软删除记录不参与检索是设计行为（`DELETE` 是软删除，记录保留但不再对外可见）。
因此「全部完成索引」的准确表述是：**32 条 ACTIVE 记录 100% 完成索引，0 失败**；
2 条 DELETED 记录按设计不索引。

---

## 4. SQLite 与 Qdrant 一致性

**结果：PASS**

```
GET /api/v1/memories/index/consistency
{
  "is_consistent": true,
  "sqlite_active_count": 32,
  "qdrant_points_count": 32,
  "missing_in_qdrant": [],
  "orphans_in_qdrant": [],
  "checked_at": "2026-11-11T03:17:02Z"
}
```

无缺失、无孤儿点。Qdrant 存储位于 `data/qdrant`（文件模式，非服务端）：

```
data/qdrant/.lock
data/qdrant/collection/memories/storage.sqlite
data/qdrant/meta.json
体积 186K
```

---

## 5. 中文语义检索实测

**结果：PASS**

使用真实记忆库（32 条 ACTIVE，含导入的用户长期记忆）执行混合检索。

### 5.1 纯语义查询（无关键词重叠）

| 查询 | 命中结果 | sources | fts_count | vector_count | degraded |
| --- | --- | --- | --- | --- | --- |
| `去海边度假放松` | 用户喜欢独自去舟山这样的海边城市旅行… | `['vector']` | 0 | 32 | false |
| `宠物猫` | 用户养有两只猫。 | `['vector']` | 0 | 32 | false |
| `客户投诉处理` | 用户工作内容涉及货物破损、遗失、时效投诉处理。 | `['vector']` | 0 | 32 | false |

这三条查询与库内文本**没有共同关键词**，FTS5 命中数为 0，结果完全来自向量检索，
且排序符合语义（「去海边度假放松」→ 海边/舟山记忆；「宠物猫」→ 猫记忆）。

### 5.2 混合查询（关键词 + 语义）

查询 `舟山`：

```
total 3, fts_count 3, vector_count 32, degraded_to_fts false
0.9841  ['fts5','vector']  fts=1 vec=3  我养了两只猫，喜欢去舟山海边拍视频
0.9841  ['fts5','vector']  fts=3 vec=1  用户喜欢独自去舟山这样的海边城市旅行…
0.9839  ['fts5','vector']  fts=2 vec=2  用户喜欢海边，尤其对舟山有较深的情感联系。
```

两条检索路径都命中，RRF 融合后得分 0.98 左右，排序稳定。

---

## 6. 服务重启后 Qdrant 数据保留

**结果：PASS**

```
停止前：total_points 32
重启后：total_points 32
        sqlite_status_counts {"PENDING":0,"INDEXED":32,"FAILED":0}
        last_rebuilt_at 2026-11-11T03:10:36Z（保留）
        is_consistent true（32 / 32）
```

重启后再次执行语义查询 `宠物猫`，仍返回：

```
0.5000  ['vector']  用户养有两只猫。
0.4919  ['vector']  我养了两只猫，喜欢去舟山海边拍视频
```

Qdrant 以文件模式持久化在 `data/qdrant`，重启不丢数据，不需要重新索引。

---

## 7. 混合检索 / FTS5 降级 / 记忆 CRUD

### 7.1 混合检索

见 5.1 与 5.2：FTS5 与向量双路并行，RRF 融合，`degraded_to_fts=false` 表示
两路都正常工作。

### 7.2 FTS5 降级（Embedding 不可用）

另起一个实例：`JME_EMBEDDING_PROVIDER=disabled`，端口 8779，独立数据目录副本。

```
GET /api/v1/embedding/status
{"provider":"disabled","model_name":"none","is_available":false,
 "error":"Embedding provider is disabled in settings"}

GET /api/v1/memories/hybrid-search?q=舟山
meta: {total:3, fts_count:3, vector_count:0, degraded_to_fts:true}
  1.0000  ['fts5']  我养了两只猫，喜欢去舟山海边拍视频
  0.9839  ['fts5']  用户喜欢海边，尤其对舟山有较深的情感联系。
  0.9683  ['fts5']  用户喜欢独自去舟山这样的海边城市旅行…

GET /api/v1/memories/hybrid-search?q=去海边度假放松   （无关键词重叠）
meta: {total:0, fts_count:0, vector_count:0, degraded_to_fts:true}
```

降级行为诚实：关键词能命中时用 FTS5 返回结果；纯语义查询在向量不可用时
返回 0 条，而不是伪造结果。

### 7.3 记忆 CRUD 与增量向量同步

| 操作 | 结果 |
| --- | --- |
| `POST /api/v1/memories` | 201，新记忆 id `eb52d695…`，`total_points` 32 → 33，`INDEXED` 33 |
| 语义查询 `照片存储管理` | 命中新记忆（`['vector']`，score 0.5），说明创建即索引 |
| `PATCH /api/v1/memories/{id}` | 200，`importance` 5.0 → 9.5 |
| `DELETE /api/v1/memories/{id}` | 200，`status=DELETED` |
| 删除后一致性 | `is_consistent: true`，32 / 32（向量点已同步删除） |

---

## 8. 失败记录

| 项 | 状态 |
| --- | --- |
| 向量索引失败数 | **0** |
| 混合检索异常 | 无 |
| Qdrant 初始化失败 | 无（`is_ready: true`，`error: null`） |
| Embedding 初始化失败 | 无（`error: null`） |
| 一致性检查不一致 | 无 |
| pytest 失败 | 无（196 passed） |

过程中出现的两次环境干扰（与 JME 代码无关，已处理）：

1. 首次启动时端口 8777 被上一轮遗留进程占用（`Errno 10048`），清理后正常。
2. 降级测试端口 8778 被更早的遗留实例占用，清理后改用 8779 完成测试。

---

## 9. 自动化测试结果

```
196 passed, 1 warning in 84.57s
```

警告为 starlette/httpx 的 `TestClient` 弃用提示，不影响功能。

本轮新增/相关的测试文件：`test_embedding.py`、`test_vector_store.py`、
`test_hybrid_search.py`、`test_hybrid_api.py`、`test_index_lifecycle.py`，
外加 JME-1/2/3 的全部回归测试。

---

## 10. 已知问题

1. **软删除后 `vector_status` 标签不更新**：`memory_service` 在 ARCHIVED/DELETED
   分支只调用 `vector_store.delete_memory()` 删除向量点，没有把 SQLite 的
   `vector_status` 重置为 `PENDING`。因此已软删除的记录会残留
   `vector_status='INDEXED'`（本轮 CRUD 验证的那条即可见）。
   向量库本身是一致的（一致性检查 32/32 通过），只是 SQLite 侧的标签过时。
2. **重建索引会清空重来**：`rebuild_index` 先 `recreate_collection` 再全量写入，
   期间集合被清空。小数据量（本例 3 秒）无影响，大数据量时存在短暂空窗。
3. **Qdrant 为嵌入式文件模式**，不是独立服务（6333 端口无监听）。单进程访问正常；
   多进程同时打开同一 `data/qdrant` 目录会争用 `.lock`，因此降级测试使用了独立
   数据目录副本。
4. **embedding 不可用时混合检索退化为纯关键词**，纯语义查询返回空结果。这是
   有意设计，但需要让用户知道「降级」发生（`degraded_to_fts` 字段已暴露）。
5. 初始记忆数据集仍有 2 条语义重叠（JME-3 已记录），本轮未做删除处理。

---

## 11. 结论

| 验收项 | 结果 |
| --- | --- |
| 服务恢复 localhost-only | PASS |
| Embedding 实际加载 BGE（非 deterministic） | PASS（provider=fastembed，model=BAAI/bge-small-zh-v1.5） |
| 全量向量索引 | PASS（32 条 ACTIVE，0 失败；2 条 DELETED 按设计不索引） |
| SQLite ↔ Qdrant 一致性 | PASS（32 / 32，无缺失无孤儿） |
| 中文语义检索 | PASS（无关键词重叠查询命中，vector-only） |
| 重启后 Qdrant 保留 | PASS（32 点保留，检索正常） |
| 混合检索 | PASS（FTS5 + 向量 + RRF） |
| FTS5 降级 | PASS（embedding 关闭后关键词检索可用，语义查询诚实返回空） |
| 原有记忆 CRUD | PASS（增删改查 + 增量向量同步） |
| 自动化测试 | PASS（196 passed） |