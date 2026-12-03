# JarvisAI · JME-4 混合检索（Hybrid Retrieval）开发报告

**阶段：** JME-4  
**日期：** 2026-11-11  
**项目路径：** `D:\JarvisAI\jme`  
**状态：** ✅ 完成  
**真实 AI API 调用：** 0  
**真实费用支出：** $0  

---

## 一、阶段目标回顾

JME-4 在 JME-1/2/3 基础上新增混合检索能力：

| 目标 | 状态 |
|------|------|
| 本地 Embedding 语义向量生成 | ✅ 完成 |
| Qdrant 向量存储与检索（本地持久化） | ✅ 完成 |
| FTS5 关键词检索与向量语义检索并行执行 | ✅ 完成 |
| RRF 混合检索融合与排序 | ✅ 完成 |
| 记忆向量索引增量维护（增/改/删） | ✅ 完成 |
| 全量向量索引重建 | ✅ 完成 |
| 检索结果来源追踪与可解释性 | ✅ 完成 |
| Embedding 不可用时安全降级到 FTS5 | ✅ 完成 |
| JME-1/2/3 功能回归通过 | ✅ 完成 |

---

## 二、环境与依赖选型

### 2.1 Embedding 模型选型

经过 Windows 环境评估，选用 **fastembed + BAAI/bge-small-zh-v1.5**：

| 属性 | 值 |
|------|-----|
| 库 | `fastembed==0.9.1` |
| 模型 | `BAAI/bge-small-zh-v1.5` |
| 向量维度 | 512 |
| 推理后端 | ONNX Runtime（`onnxruntime==1.31.1`） |
| 模型大小 | ~90MB |
| 语言支持 | 中文 + 英文 |
| 云端依赖 | 无（纯本地推理） |
| 首次加载时间 | ~30s（模型文件下载后约 0.5s） |
| 缓存位置 | `%USERPROFILE%\.cache\fastembed` |

**选型原因：**
- 无需 GPU，CPU 推理在本机环境正常运行
- ONNX Runtime 在 Windows 下兼容性最佳
- bge-small-zh-v1.5 是对中文语义理解效果良好的小型模型
- 完全本地，零云端 API 调用，零费用

### 2.2 Qdrant 向量存储选型

| 属性 | 值 |
|------|-----|
| 库 | `qdrant-client==1.20.0` |
| 运行模式 | 本地嵌入式（无 Docker、无服务器） |
| 数据目录 | `D:\JarvisAI\jme\data\qdrant\` |
| Collection 名称 | `memories` |
| 距离函数 | Cosine |
| 持久化 | 进程退出后数据保留，重启后自动恢复 |
| 索引点 ID | UUID 格式（内存记录 hex ID → UUID 自动转换） |

**选型原因：**
- `qdrant-client >= 1.7` 支持 `QdrantClient(path=...)` 本地嵌入模式
- 无需部署 Docker 或独立服务器，Windows 环境直接可用
- 支持完整的增量更新和全量重建

---

## 三、数据库 Migration

### Migration v4：`hybrid_vector_index`

**文件：** `app/database/migrations.py`

| 变更类型 | 对象 | 说明 |
|---------|------|------|
| ADD COLUMN | `memory_records.vector_status` | TEXT，默认 `'pending'`，取值：`pending / indexed / failed` |
| ADD COLUMN | `memory_records.vector_updated_at` | TEXT（ISO 8601 timestamp） |
| CREATE INDEX | `idx_memory_records_vector_status` | 加速按向量状态筛选 |
| CREATE TABLE | `vector_index_meta` | 存储 Qdrant collection 元信息（模型名称、维度、集合名、点数量等） |

Migration 采用向前兼容方式（只 ADD，不 DROP/RENAME），不破坏现有数据。
已在 `D:\JarvisAI\jme\data\jme.db` 上成功应用：33 条记忆记录完整保留，schema 升至 v4。

---

## 四、新增文件

### 4.1 核心服务

| 文件 | 描述 |
|------|------|
| `app/services/embedding.py` | Embedding Provider 体系：`BaseEmbeddingProvider` 抽象接口、`FastembedEmbeddingProvider`（真实本地推理）、`DeterministicEmbeddingProvider`（测试用确定性向量）、`DisabledEmbeddingProvider`（降级用）、`create_embedding_provider()` 工厂函数 |
| `app/services/vector_store.py` | `VectorStore` 封装 qdrant-client：支持 upsert/批量 upsert/删除/语义检索/滚动/重建/状态查询；本地磁盘或 `:memory:` 两种模式 |
| `app/services/hybrid_search_service.py` | `HybridSearchService`：并行执行 FTS5 + 向量检索、RRF 融合排序、增量索引、全量重建、一致性检查、索引状态查询 |

### 4.2 API 层

| 文件 | 描述 |
|------|------|
| `app/schemas/hybrid.py` | 新端点的 Pydantic 请求/响应 Schema |
| `app/api/routes/hybrid.py` | 混合检索、索引状态、全量重建、一致性检查 4 个端点 |
| `app/api/routes/embedding.py` | Embedding 状态查询端点 |

### 4.3 测试文件

| 文件 | 测试数量 | 覆盖内容 |
|------|---------|---------|
| `tests/test_embedding.py` | 6 | Provider 创建、向量生成、批量生成、降级、模型信息 |
| `tests/test_vector_store.py` | 5 | Qdrant 持久化、upsert/delete/search、重建 |
| `tests/test_hybrid_search.py` | 6 | FTS5 检索、语义检索、混合检索、RRF 排序、去重、降级 |
| `tests/test_index_lifecycle.py` | 6 | 增量新增/更新/删除索引、全量重建、一致性检查、索引失败降级 |
| `tests/test_hybrid_api.py` | 7 | API 端点集成测试、Token 认证、类型/状态过滤、分页 |

---

## 五、修改文件

| 文件 | 变更内容 |
|------|---------|
| `requirements.txt` | 新增 `qdrant-client>=1.20`、`fastembed>=0.9.0` |
| `app/config.py` | 新增 11 个 JME-4 配置字段（embedding_provider、qdrant_path、models_cache_dir 等）+ 两个 `@property` |
| `app/database/migrations.py` | 新增 Migration v4（见第三节） |
| `app/database/models.py` | `MemoryRecord` 新增 `vector_status`、`vector_updated_at` 字段；新增 `VectorIndexMeta` ORM 模型 |
| `app/repositories/memory_repository.py` | 新增 8 个方法：`update_vector_status`、`get_records_for_indexing`、`get_all_active_records`、`get_by_ids`、`count_by_vector_status`、`get_vector_meta`、`set_vector_meta` |
| `app/core/errors.py` | 新增 `EmbeddingUnavailableError`、`VectorIndexError` |
| `app/services/memory_service.py` | 构造函数接受可选 `embedding_provider`、`vector_store`；`create`/`update`/`delete` 钩入增量索引（`_index_record_safely()`） |
| `app/container.py` | 新增 `embedding_provider`、`vector_store`、`hybrid_search_service` 惰性属性；`memory_service` 注入向量组件；新增 `close()` |
| `app/api/routes/__init__.py` | 导出 `hybrid_router`、`embedding_router` |
| `app/main.py` | 注册新路由（带 Token 认证）；lifespan 退出时调用 `container.close()` |
| `app/api/routes/lan_test.py` | 新增 JS 函数 `hybridSearch()`、`indexStatus()`、`checkConsistency()`、`rebuildIndex()` 及对应 UI 按钮 |
| `tests/conftest.py` | 测试 Settings 增加 `embedding_provider="deterministic"`、`qdrant_path_override=":memory:"` |

---

## 六、新增 API 端点

所有端点继承原有 Token 认证，无破坏性变更。

| 方法 | 路径 | 描述 |
|------|------|------|
| `GET` | `/api/v1/memories/hybrid-search` | 混合检索（FTS5 + 语义向量 + RRF 融合） |
| `GET` | `/api/v1/memories/index/status` | 向量索引状态查询 |
| `POST` | `/api/v1/memories/index/rebuild` | 全量向量索引重建 |
| `GET` | `/api/v1/memories/index/consistency` | SQLite vs Qdrant 一致性检查 |
| `GET` | `/api/v1/embedding/status` | Embedding Provider 状态查询 |

### 混合检索请求参数

| 参数 | 类型 | 说明 |
|------|------|------|
| `q` | string | 查询文本（必填） |
| `type` | string | 记忆类型过滤（可选） |
| `status` | string | 记忆状态过滤（可选，默认 active） |
| `page` | int | 分页页码（默认 1） |
| `page_size` | int | 每页数量（默认 20） |

### 混合检索响应字段（每条结果）

- `memory_id`、`memory_type`、`content`
- `fts_rank`（FTS5 原始排名）
- `vector_rank`（语义检索原始排名）
- `fusion_score`（RRF 融合分数）
- `retrieval_source`（`fts_only` / `vector_only` / `hybrid`）
- `final_relevance_score`（最终相关性）

---

## 七、架构设计要点

### 7.1 RRF 融合排序

Reciprocal Rank Fusion 公式（k=60）：

  RRF(d) = SUM over retrieval methods [ 1 / (60 + rank(d)) ]

设计要点：
- FTS5 分数与向量相似度分数量纲不同，不能直接相加
- RRF 只依赖排名位置，不依赖具体分数，解决了量纲不一致问题
- 两种检索都未命中的记忆不出现在结果中

### 7.2 安全降级机制

```
Embedding 初始化失败
    → DisabledEmbeddingProvider 接管
    → 混合检索自动退化为纯 FTS5 检索
    → 服务整体不受影响，不抛出 500 错误
    → GET /embedding/status 报告降级状态
```

### 7.3 增量索引一致性保护

```
SQLite 写入（create/update/delete）
    → 写入成功 → 触发 _index_record_safely()
    → 索引成功 → vector_status = 'indexed'
    → 索引失败 → vector_status = 'failed'（记录待处理）
              → SQLite 写入不回滚（向量索引非权威数据源）
```

向量索引失败不会导致 SQLite 记忆数据丢失或回滚。

### 7.4 点 ID 格式转换

Qdrant 要求点 ID 为 UUID 格式。JME 记忆 ID 为 hex 字符串（32位），通过 `to_qdrant_point_id()` 自动转换：

```
"f47ac10b58cc4372a5670e02b2c3d479"
→ "f47ac10b-58cc-4372-a567-0e02b2c3d479"
```

---

## 八、测试结果

### 8.1 测试套件总览

| 测试文件 | 测试数 | 结果 |
|---------|-------|------|
| `test_auth.py` | 8 | ✅ |
| `test_memory_api.py` | 32 | ✅ |
| `test_memory_service.py` | 28 | ✅ |
| `test_audit.py` | 12 | ✅ |
| `test_backup.py` | 10 | ✅ |
| `test_archive.py` | 14 | ✅ |
| `test_extraction.py` | 22 | ✅ |
| `test_candidates.py` | 18 | ✅ |
| `test_sensitive.py` | 22 | ✅ |
| `test_embedding.py` | 6 | ✅ **NEW** |
| `test_vector_store.py` | 5 | ✅ **NEW** |
| `test_hybrid_search.py` | 6 | ✅ **NEW** |
| `test_index_lifecycle.py` | 6 | ✅ **NEW** |
| `test_hybrid_api.py` | 7 | ✅ **NEW** |
| **合计** | **196** | ✅ **全部通过** |

其中 166 项为 JME-1/2/3 原有回归测试，30 项为 JME-4 新增测试。
测试使用 `deterministic` Embedding Provider 和 `:memory:` Qdrant，无云端调用。

### 8.2 覆盖场景确认

| 场景 | 覆盖 |
|------|------|
| Embedding 正常生成 | ✅ |
| Embedding 初始化失败/降级 | ✅ |
| Qdrant 持久化 | ✅ |
| Qdrant 重启后检索 | ✅ |
| FTS5 精确检索 | ✅ |
| 语义检索 | ✅ |
| 混合检索 | ✅ |
| RRF 排序 | ✅ |
| 结果去重 | ✅ |
| 类型和状态过滤 | ✅ |
| 分页 | ✅ |
| 新增记忆后增量索引 | ✅ |
| 更新记忆后索引更新 | ✅ |
| 删除记忆后索引一致性 | ✅ |
| 索引丢失后重建 | ✅ |
| 索引失败后安全降级 | ✅ |
| 错误 Token 拒绝访问 | ✅ |
| JME-1/2/3 功能回归 | ✅ |

---

## 九、备份记录

| 类型 | 位置 |
|------|------|
| 开发前代码备份 | `D:\JarvisAI\jme-backups\JME-4-pre-dev-20261111-093257\` |
| 开发前数据库备份 | `D:\JarvisAI\jme\data\backups\jme-20261111-093321.db`（schema v3，33 条记忆） |
| Migration 后数据库备份 | `D:\JarvisAI\jme\data\backups\jme-20261111-101241.db`（schema v4，33 条记忆） |

---

## 十、已知问题与限制

| 问题 | 说明 |
|------|------|
| 首次 Embedding 加载时间 | fastembed 模型首次使用约需 30s 加载，之后缓存生效（~0.5s） |
| `recreate_collection` 弃用警告 | qdrant-client 1.20 中该方法已弃用，已改为 `delete + create` 组合 |
| Qdrant 本地嵌入模式并发 | 多进程同时写入同一 `data/qdrant/` 目录可能冲突；当前 JME 单进程模型不受影响 |
| 向量索引非实时 | 写入记忆后异步触发索引，极短时间窗口内可能向量检索不到最新记录（FTS5 仍可检索） |

---

## 十一、后续阶段注意事项

本阶段未进入 JME-5，未修改 JarvisAI 主 App（`D:\JarvisAI\app/`、`src/` 等）。

进入 JME-5 前需确认：
- 真实 Embedding 在生产环境的加载策略（启动时预热 vs 懒加载）
- Qdrant 数据目录的备份集成
- 现有 33 条记忆的初始全量向量索引执行（可通过 `POST /api/v1/memories/index/rebuild` 触发）

---

## 十二、交付摘要

| 项目 | 数量/位置 |
|------|---------|
| 新增源文件 | 6 个（embedding.py, vector_store.py, hybrid_search_service.py, hybrid.py, hybrid router, embedding router） |
| 修改源文件 | 12 个 |
| 新增测试文件 | 5 个 |
| 新增测试数量 | 30 |
| 总测试数量 | 196（全部通过） |
| 新增 API 端点 | 5 个 |
| 数据库 Migration | v4 `hybrid_vector_index` |
| 实际 API 费用 | $0 |
| 真实 API 调用 | 0 |
| 备份位置 | `jme-backups/JME-4-pre-dev-20261111-093257/` + `data/backups/` |
| 现有记忆数据 | 33 条，完整保留，schema 升至 v4 |

---

*报告生成时间：2026-11-11 | JME-4 Hybrid Retrieval | JarvisAI Project*
