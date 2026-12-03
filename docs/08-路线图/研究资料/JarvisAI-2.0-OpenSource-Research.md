# JarvisAI 2.0 · 开源项目源码研究、技术选型与许可证审查

> 报告性质：**只读研究**，未修改任何生产代码 / 数据库 / 环境变量 / Git 状态，未启动生产服务，未安装生产依赖。
> 标签口径：`[源码证据]` GitHub URL + 文件路径:行号 + 标识符；`[实测结果]` 真实命令输出；`[项目文档]` 仓库内既有文档；`[架构建议]` 设计提案；`[未验证]` 未取证；`[风险]` 需人工决策。
> 取证时间：2026-11-12 16:43–17:30 GMT+8。中间证据：`_research/Research-A-Knowledge-Graph.md`、`Research-B-Reflection.md`、`Research-C-Proactive.md`、`License-Audit.md`、`JME-Current-State.md`、`Review-E-Independent-Architecture.md`、`Master-Architecture-Decisions.md`。

---

## 1. 研究目标与范围

`[项目文档]` 任务书 §一/§二：围绕 JKG（知识图谱）、JMR（自主反思与记忆整理）、JPA（主动智能）三个方向，研究成熟 GitHub 开源项目的**实际源码**（不能只读 README），提取适合 JarvisAI 的算法、数据结构与工程实现，形成支持后续商业化、能与现有 JME 融合的方案。

必研项目：Graphiti、Cognee（JKG）；Letta、LangMem（JMR）；OpenClaw、Nod（JPA）；Awesome Proactive Agent（补充索引）。研究范围扩展须说明「为什么值得 / 解决什么 / 对比优势 / 是否引入」，不得盲目扩数量。

---

## 2. 取证方法与通道真实性记录

`[实测结果]` 本次网络环境对 GitHub 的多条通道表现差异很大，逐条记录，避免把「取不到」误写成「不存在」：

| 通道 | 实测结果 |
|---|---|
| `api.github.com` 匿名 | 前 60 次请求返回 200；随后 `API rate limit exceeded for 183.147.245.253`，`core limit 60 / remaining 0 / reset 2026-11-12 17:46:53` |
| `git clone --depth 1` | 7 个仓库仅 `getzep/graphiti` 成功（HEAD `ebef986a0b2360211b65751c111cacb4a7d790eb`）；cognee/letta/langmem/awesome 报 `CONNECT tunnel failed, response 502`，openclaw 报 `schannel: failed to receive handshake`，nod 报 300s 超时；全程耗时 11m25s |
| `codeload.github.com` 整包 | 只有 letta main（21 KB / 12 文件）与 langmem main（933 KB / 91 文件）解压成功；graphiti/cognee/openclaw/nod 均 120s 超时（收到 2.4–5.9 MB 残包） |
| `raw.githubusercontent.com` | 连接超时，未使用 |
| `github.com/<r>/blob/...` HTML | `curl (52) Empty reply from server`，未使用 |
| `cdn.jsdelivr.net/gh/...` 单文件 | 实测 HTTP 200（langmem README 5205 字节），可逐行编号取证 |
| `data.jsdelivr.com/v1/package/gh/...` 文件树 | 实测 HTTP 200，返回嵌套 JSON 树；对 Cognee 返回 1687 文件（1182 个 `.py`），Agent A 逐文件用 CDN 单文件读取，并对 23 个被引用文件做 `@main` vs `@SHA` MD5 一致性校验（21 个完全一致），使 Cognee 的源码级研究得以完成 |
| **本机 `gh` 认证 API** | `gh auth status` 显示已登录 github.com（账号 2642086672，scopes `gist / read:org / repo`）；认证后 `/rate_limit` 返回 `limit 5000 / remaining 4999 / reset 18:04:26`，限流解除。`gh api` 可完整取元信息、release、commit、trees、contents |
| **CDN 文件树索引滞后（重要取证纪律）** | `[实测结果]` Agent C 用认证 `contents/<path>?ref=4eb318d5eea7` 逐条复核发现：初版标 `[未验证]` 的 4 个「CDN 不可读」路径 `src/cron/service/timer.ts`、`ops.ts`、`docs/automation/cron-vs-heartbeat.md`、`src/infra/heartbeat-runner.scheduler.test.ts` 在锁定 commit 中实际 **404 不存在**；而 `src/cron/service/state.ts`（690 行）与 `src/cron/service.ts`（324 行）成功取到正文。Nod 文件树 jsDelivr 1407 个 blob vs 认证 API 1414 个（差 7）。OpenClaw 认证 recursive tree 真实失败回显：`curl: (28) ... 6230603 out of 17249359 bytes received` + `JSONDecodeError`。因此所有 CDN 行号均已用锁定 SHA 二次复核（16 处中 15 处逐字一致，Nod `schedules.ts:315` 为 helper 重构、语义未变） |

`[风险]` 取证通道存在两种偏差：① jsdelivr CDN 镜像与 main 精确 commit 的对应关系 `[未验证]`，基于 CDN 的行号需标注；② 不同通道/不同时刻拿到的 HEAD SHA 不一致（例如 OpenClaw 早前 `7ad0c95ab6c3`、认证 API 17:04 为 `4eb318d5eea7`；Agent C/D 的 WebFetch 又取到其它值），**所有 SHA 均带取证时间与通道，不混用、不当成同一版本**。③ **主 Agent 自身拼写笔误造成的假失败（已纠正）**：多条命令把 Cognee 的 owner 误写成 `topotertetes`（多一个 `te`），正确 owner 是 **`topoteretes`**。因此 `/repos/topotertetes/cognee` 404、`git/trees/...` 返回空、`contents?ref=main` 404、`data.jsdelivr.com/v1/package/gh/topotertetes/cognee@main` 404 全部是**路径不存在**，不是通道故障。Agent A 用正确 owner 复核：`/repos/topotertetes/cognee` HTTP 200、递归树 **6152 个条目 / `truncated=false`**、contents 根目录 24 项均正常。真实通道问题只有 git clone 的 502 与 codeload 整包慢（最终仍完成，72 MB / 5175 文件）。此条按「真实输出、不编造」纪律登记，避免把自身笔误误记为网络异常。

---

## 3. 项目清单与元信息快照

`[实测结果]` 命令：`gh api "repos/<r>"` + `releases/latest` + `commits/main`（2026-11-12 17:04 GMT+8，认证 API）。

| 项目 | 默认分支 | stars / forks | 体积 | 最新 release | HEAD SHA / 时间 | SPDX |
|---|---|---|---|---|---|---|
| getzep/graphiti | main | 32771 / 3366 | 16570 KB | v0.31.2 · 2026-10-20 | `ebef986a0b23` · 2026-11-11 | Apache-2.0 |
| topoteretes/cognee | main | 33263 / 3504 | 292621 KB | v1.6.7 · 2026-11-06 | `8853378eae53` · 2026-11-06 | Apache-2.0 |
| letta-ai/letta | main | 25421 / 2669 | 293683 KB | 0.16.8 · 2026-05-14 | `8816d3a85168` · 2026-10-18 | Apache-2.0 |
| langchain-ai/langmem | main | 1763 / 206 | 3698 KB | 无 release（API 404） | `8620b986af5b` · 2026-11-03 | MIT |
| openclaw/openclaw | main | 394377 / 82876 | 14169841 KB ≈ 13.5 GB | v2026.11.3 · 2026-11-10 | `4eb318d5eea7` · 2026-11-12 | MIT |
| n8n-io/nod | main | 604 / 78 | 69718 KB | nod-v0.6.2 · 2026-11-11 | `f4fe0e317425` · 2026-11-12 | Apache-2.0 |
| LowEntropyAI/awesome-proactive-agent | main | 82 / 6 | 47738 KB | 无 release（API 404） | `915ef8bd70d0` · 2026-11-06 | **NONE** |

**项目名称消歧（`[风险]`）**：GitHub 上存在两个同名「Nod」。本报告及任务书所指的均为 **`n8n-io/nod`**（TypeScript / Apache-2.0，`src/web/pages/prepared.tsx` prep 页面、`src/server/approvals.ts` 审批状态机、`src/shared/proactivity.ts` 主动问题模型、`src/server/schedules.ts` 调度）——任务书描述的「主动工作流 / 任务准备 / 执行前确认 / 人机协作 / 用户授权」全部指向它。另一个是 **`MQ37/nod`**（Go / MIT / master 分支 / 无 tag / HEAD `66ba22431d364da3d1332ea873bc4cdba802d439` · 2026-10-20），是 Claude Code `PreToolUse` hook 上的本地 allow / ask / block 三态门（Decider 单次前向传播、shadow / enforce 双模式、hash-chained audit、fail-safe 恒 ask、只采信用户自己的消息以防注入授权、不可逆动作即使批准仍 ask）。`[架构建议]` MQ37/nod 可作为「本地确定性三态门」的补充参考，但**不改变 JPA 首选 `n8n-io/nod` 的结论**，也不引入其运行时。后续复核者按关键词搜索时须先确认 owner。

---

## 4. 现有 JarvisAI / JME 架构核对（不是历史报告转述）

`[实测结果]` `git branch --show-current` = `main`；`git log` 仅 4 次提交，HEAD `bd3361b feat(JME-5)`；`git status --short` 185 行（44 ` M` + 139 `??` + 2 `D `），JME-6 与 P0 全系列成果未提交。

- `[源码证据]` 迁移 v1..v6、`code_version=6`、**20 张正式表**（`jme/app/database/migrations.py:47-490`、`:656`）；FTS5 两张虚表 `memory_records_fts`(v1) / `memory_records_fts_zh`(v2, unicode61) + 8 触发器（`:104-175`）。
- `[源码证据]` Qdrant 是 `qdrant-client` **嵌入式本地文件**（`jme/app/services/vector_store.py:76-98`、`jme/app/container.py:29-39`；`config.py` 无 host/port/api-key）；混合检索为**加权 RRF** `w_fts/(k+fts_rank)+w_vec/(k+vec_rank)`，`k=60`（`hybrid_search_service.py:158-164`、`config.py:102-105`）；向量命中须回查 SQLite（`hybrid_search_service.py:135-185`）。
- `[源码证据]` **当前迁移全量阻断**：`migrations.py:1-13` 文件头写明「第一阶段只读检视 + 全量阻断」；`:728-753` 四个入口全抛 `MigrationBlocked`；`init_db.py:7-20` `sys.exit(2)`；`main.py:30-53` `create_app` 零连接。生产库实际版本未连接核实 `[未验证]`（历史报告基线称 v5）。
- `[源码证据]` 已有 `ReflectionEngine`（`jme/app/services/reflection/engine.py:103-238`）、`ApprovalService`（`approval_service.py:94-130`、`:247-389`）、三张建议表（`models.py:158-215`）、`memory_audit_logs`（`:147-155`）、LLM 预算（`config.py:85-92`）、`auto_save_enabled=False`（`:89-92`）。
- `[源码证据]` App 侧已有 JME 客户端与聊天后异步提取（`src/services/jme/jmeProvider.ts`、`src/stores/chatStore.ts:472`、`src/features/jme/JmeSettingsSection.tsx:46`、`:64`）。
- `[实测结果]` P0 未最终验收，003-C 未落地（`approval_service.py:190-194` 拒绝全部 `SENSITIVE_PII` 候选，`AUTH_PASSED` 永不发出）。`jme/.venv/Scripts/python.exe -m pytest --collect-only -q` → EXIT 0、**342 个用例仅收集未执行**；全局 `python` 同命令 EXIT 4（`ModuleNotFoundError: No module named 'fastapi'`）。主 Agent 另做纯内存 `ast.parse`：`jme/app` 74 个 Python 文件、语法错误 0。
- `[项目文档]` / `[风险]` `README.md:30-32`「代码尚未开始」、`docs/spec/01-项目总体架构设计.md:13`「不做向量检索、工具调用与智能体」、`:92`「明确不引入向量数据库」均已过时，但 `README.md:10` 指定该 spec 为权威；`jme/README.md` 是 JME-1 旧文档（「no vector database in this stage」）。**规格与实现方向冲突，必须人工裁定。**

---

## 5. 逐项目源码研究

### 5.1 Graphiti（JKG 主要项目）

**取证**：完整 `git clone --depth 1` 成功，本地 `/tmp/jarvisai-research/getzep_graphiti`，HEAD `ebef986a0b2360211b65751c111cacb4a7d790eb`（2026-11-11），LICENSE 原文首行 `Apache License / Version 2.0, January 2004`。

| 研究项 | 结果 |
|---|---|
| 目录结构 | `[源码证据]` `graphiti_core/`（核心库）、`driver/`、`search/`、`llm_client/`、`embedder/`、`migrations/`、`server/`、`mcp_server/`、`tests/`、`examples/`；认证 API `git/trees/main?recursive=1` 返回 504 个条目、`truncated=false` |
| 核心数据模型 | `[源码证据]` `graphiti_core/nodes.py:93-98` `Node`（`uuid` / `name` / `group_id` / `created_at`）；`:318-322` `EpisodicNode`（`source` / `source_description` / `valid_at`）；`:499-500` `EntityNode`（`name_embedding`）；`:727-728` `CommunityNode`；`graphiti_core/edges.py:49-54` `Edge`（`created_at`）；`:263-283` `EntityEdge`（`fact` / `fact_embedding` / `episodes: list[str]` / `expired_at` / `valid_at` / `invalid_at`） |
| 双时间语义 | `[源码证据]` `edges.py:271-283` 说明 `invalid_at` 为「事实停止为真的时间」，且注释明确「soft deadlines are not invalid_at」；`nodes.py:98` `created_at` 为系统记录时间。事实有效区间与记录时间分离 |
| 实体消歧 | `[源码证据]` `graphiti_core/graphiti.py:839-882` `_extract_and_resolve_nodes` / `resolve_extracted_nodes` / `dedupe_nodes_bulk`；`:1096-1134` `extract_nodes_and_edges_bulk` + `dedupe_nodes_bulk`；`edges.py:266`、`nodes.py:500` 用 embedding 辅助判定；`:866-914` `_merge_materialized_endpoint_nodes` 处理由边抽取新物化出的节点 |
| 关系抽取与失效 | `[源码证据]` `graphiti.py:916-982` `_extract_and_resolve_edges` → `extract_edges` → `resolve_edge_pointers` → `resolve_extracted_edges`，返回 `(resolved_edges, invalidated_edges, new_edges)`；`:936-938` 注释 "Edges invalidated by new information"；`:1658` `add_episode_bulk` 注释说明复用同一 `resolve_extracted_edges` 与失效逻辑 |
| 增量构建 | `[源码证据]` `graphiti.py:1334` `add_episode`、`:1588` `add_episode_bulk`、`:2033` `add_triplet`、`:2174` `remove_episode`；`:487-590` saga（`_get_or_create_saga` / `_saga_get_previous_episode_uuid` / `summarize_saga`）用于跨 episode 上下文 |
| 混合搜索 | `[源码证据]` `graphiti_core/search/search.py:98` `search()`；`:378-430`、`:588-647`、`:732-747`、`:838-839` 分别对 edge/node/episode/community 使用 RRF；`search_config.py:54-75` `rrf = 'reciprocal_rank_fusion'` |
| 依赖与部署 | `[源码证据]` `pyproject.toml:13-22`：`pydantic>=2.11.5`、`neo4j>=5.26.0`、`openai>=1.91.0`、`tenacity`、`numpy`、`python-dotenv`、`posthog>=3.0.0`、`certifi`；可选 `:29-38` anthropic / groq / google-genai / kuzu / falkordb / falkordblite / voyageai / gliner2；`:32-33` 注释「upstream Kuzu project is unmaintained；该 extra 未来移除」。`driver/` 含 neo4j / falkordb / kuzu / neptune 四种实现。**默认需要图数据库服务** |
| 性能与资源 | `[源码证据]` `graphiti.py:1432-1572` `add_episode` 用 tracer span 计时；`search/search_utils.py:1786-1801` `rrf(results, rank_const=1, min_score=0)` 用 `1/(i+1)`（**rank_const 默认 1，不是经典 RRF 的 60**；JME 现用 `hybrid_rrf_k=60`）；`driver/neo4j/operations/search_ops.py:149-166` `node_similarity_search` 用 `MATCH (n:Entity)` 全表扫描 + `vector.similarity.cosine` 逐行算分，**无 ANN 向量索引、复杂度 O(N)**；`utils/bulk_utils.py:431-435` 源码注释自述批内去重「O(n^2) in the number of nodes inside the batch」；`SEMAPHORE_LIMIT` 默认 10 控并发（`bulk_utils.py:112-119`）；`graphiti.py:1410-1413` 明确「each episode is added sequentially and awaited before adding the next one」，因为失效逻辑依赖当前图状态。每项 episode 涉及多次 LLM 与 embedding 调用；**无本次实测 QPS / 延迟 / 内存数据**，`[未验证]` |
| 限制 / 二开难度 | `[风险]` 强依赖图数据库与 OpenAI 兼容模型；`Zep-CLA.md` 含贡献者许可协议（专利授权与专利报复条款）；`graphiti_core/telemetry/telemetry.py:19` `POSTHOG_HOST = 'https://us.i.posthog.com'`、`:76-99` 初始化遥测；Kuzu 上游停维护。整体移植难度高 |
| 对 JarvisAI 的价值 | `[架构建议]` **只借算法与数据结构**：双时间事实模型、Episode 来源链、`invalidated_edges` 失效语义、候选式消歧、RRF 多路融合。不移植 `driver/`、LLM client、遥测与 Neo4j 运行时。JME 已有加权 RRF，RRF 本身无需移植 |

### 5.2 Cognee（JKG 主要项目）

**取证**：`[实测结果]` 主 Agent 前期命令把 owner 误拼为 `topotertetes`（正确为 **`topoteretes`**），由此产生的 404 / 空树 / jsdelivr 404 均为路径不存在，不是通道故障（详见 §2 ③）；用正确 owner 复核后认证 API 完全正常：`/repos/topotertetes/cognee` 200、递归树 6152 个条目（`truncated=false`）、contents 根目录 24 项。真实受限的只有 `git clone`（502）与 codeload 整包慢（120s 超时后**最终完成**，72 MB / 解压 5175 文件）。Agent A 用 **jsDelivr CDN 单文件 + 文件树**完成源码级研究：`data.jsdelivr.com/v1/package/gh/topotertetes/cognee@main` 返回 1687 文件（1182 个 `.py`，为缓存快照、少于认证树），逐文件用 `cdn.jsdelivr.net/gh/topotertetes/cognee@main/<path>` 读取。**版本一致性经两轮校验**：① 23 个被引用文件 `@main` vs HEAD SHA `8853378eae5366addb064e758e560a456146ae1a` MD5 比对，21 个完全一致，另 2 个（`LICENSE`、`get_graph_engine.py`）因 CDN「Package size exceeded 50 MB」返回错误文本、非真实差异，`cognify.py` 单独二次确认 MD5 相同（`4ae65206d2ecb3e3d129832d9750fdfa`）；② Cognee 的 codeload tarball 最终下载完成（72 MB、解压 5175 文件到 `/tmp/kg-a/topoteretes_cognee/`），与 CDN 读取的 23 个引用文件逐一 MD5 比对 **23/23 完全一致（0 diff、0 missing）**。因此 jsDelivr 版本 = codeload main = HEAD SHA，本报告所有 Cognee 行号可靠。文件树缓存中的 `cognee/tasks/temporal_awareness/graphiti_model.py` 在 HEAD SHA 上实测 404，因此「Cognee 内置集成 Graphiti」的说法 `[未验证]`、未作为证据；Cognee 的时序能力以 `cognify.py:61-70` 的「Timestamp 节点 + `SearchType.TEMPORAL` 重排」为准。完整证据见 `_research/Research-A-Knowledge-Graph.md` 第二部分（956 行、178 条 `[源码证据]`、25 条 `[未验证]`、无占位符）。

| 研究项 | 结果 |
|---|---|
| 元信息与 LICENSE | `[实测结果]` `pyproject.toml:2-5` `name = "cognee"` / `version = "1.6.7"`；`:12` `license = "Apache-2.0"`；`LICENSE:66-162` 与 Graphiti 同为 Apache-2.0 全文（§2 版权 / §3 专利 / §4 再分发 / §7 免责 / §8 责任限制）；`NOTICE.md:1-4` 版权主体 `Topoteretes UG. (haftungsbeschränkt), Berlin` |
| 目录结构 | `[源码证据]` `cognee/api/v1/cognify|search|add|memify/`、`modules/pipelines/`（43 个 `.py`）、`modules/cognify/`、`tasks/`（94 个 `.py`）、`infrastructure/databases/{graph,vector,relational,cache,hybrid,unified}/`、`modules/graph/{models,cognee_graph,utils,methods}/`、`shared/data_models.py`、`alembic/versions/`；另有 `cognee-mcp/`、`cognee-frontend/`、`distributed/`、`deployment/`、`evals/` |
| **ECL 三段（最关键证据）** | `[源码证据]` `cognee/api/v1/cognify/cognify.py:677-740` `get_default_tasks`，`:697-733` 逐字注释：`# EXTRACT: classify raw Data items into typed Document objects, then split them into semantic text chunks. needs_llm=False...` → `Task(extract_graph_and_summarize, graph_model=..., ...)`（COGNIFY）→ `Task(add_data_points, task_config={"batch_size": chunks_per_batch}, needs_llm=False)`（LOAD）；`:743-767` `get_indexing_tasks` |
| 两阶段流水线 | `[源码证据]` `cognee/modules/cognify/memory_pipelines.py:1-38` 模块 docstring：`indexing_pipeline`（classify/chunk/store/embed，**无 LLM 调用**，完成后即可答 CHUNKS / RAG_COMPLETION / HYBRID_COMPLETION）→ `cognify_pipeline`（抽实体关系、总结、写图，复用已索引 chunks 不重复 embedding） |
| 调用链 | `[源码证据]` `cognify.py:137` 入口 → `:500-538` 选 extractor → `:541` `get_pipeline_executor` → `:579-619` 按 `CognifyRoute`（STANDARD / DLT_SOURCE / CODE / CODE_REPO）分派 → `:604-619` `pipeline_executor_func(pipeline=run_memory_pipelines, ...)` → `modules/pipelines/operations/pipeline.py:58-148` `run_pipeline`（`:102` `setup_and_check_environment`、`:109` `resolve_authorized_user_datasets`、`:151` `run_pipeline_per_dataset`、`:180` `run_tasks`）→ `run_tasks.py:66` → `tasks/task.py:35-104` `TaskSpec` / `BoundTask` |
| 知识提取与实体关系 | `[源码证据]` `cognee/shared/data_models.py:40-77` Pydantic 本体 `KnowledgeGraph` / `Node(id,name,type,description)` / `Edge(source_node_id,target_node_id,relationship_name,description)`；`cognee/tasks/graph/extract_graph_from_data.py:234-298` `extract_graph_from_data`（`:260-273` `asyncio.gather` 按 chunk 并发调 `extract_content_graph`，带 `temporal_hints`）；`:44-62` `_remove_duplicate_extracted_nodes_by_id` |
| 落库与去重 | `[源码证据]` `cognee/tasks/storage/add_data_points.py:74-219`（`:130` `get_graph_from_model` → `:144` `deduplicate_nodes_and_edges` → `:160` `get_unified_engine()` → `:191-219` `upsert_nodes` / `upsert_edges` 关系表单事务 → `:274-309` `graph_engine.add_nodes/add_edges`）；`modules/graph/utils/deduplicate_nodes_and_edges.py:4-20`；关系表模型 `modules/graph/models/Node.py:19-49`、`Edge.py:18-44` |
| 增量更新 | `[源码证据]` `cognee/modules/data/processing/has_new_chunks.py:5-34` `has_new_chunks`；`cognee/alembic/versions/1daae0df1866_incremental_loading.py:29-48`（`data.pipeline_status`）；`pipeline.py:58-77` 的 `incremental_loading: bool = False` / `data_per_batch: int = 20` |
| **存储后端抽象** | `[源码证据]` `infrastructure/databases/graph/config.py:47` 默认 `graph_database_provider = ladybug`；`vector/config.py:32` 默认 `lancedb`；`relational/config.py:22` 默认 `sqlite`；`graph/get_graph_engine.py:231-572` `create_graph_engine` / `_create_graph_engine` 工厂；`graph/graph_db_interface.py:95-892` `GraphDBInterface(ABC)`；`graph/supported_databases.py:1` 与 `vector/supported_databases.py:1` 实际都是单行 `supported_databases = {}`——**适配层是工厂内硬编码分支，不是注册表** |
| **与 Graphiti 的关键差异** | `[源码证据]` Cognee 的 `Node` / `Edge` / `KnowledgeGraph` 模型**只有 `created_at`，没有 `valid_at` / `invalid_at` / `expired_at` 事实有效区间，也没有 Episode 节点类型**。`cognee/api/v1/cognify/cognify.py:61-70` `TEMPORAL_COGNIFY_DEPRECATED` 明确：1.6.2 是最后一个 `temporal_cognify=True` 构建事件图的版本，1.6.3 起该 flag 无效；当前是「把日期抽成 Timestamp 节点 + `SearchType.TEMPORAL` 重排」，不是 Graphiti 式「事实边双时间区间 + 自动失效」 |
| 来源追溯 | `[源码证据]` 不是节点字段，而是独立 opt-in 机制：`modules/cognify/config.py:30-32` `provenance_tracking` 默认 `False`（注释 "Opt-in audit-grade provenance ledger ... Default OFF"）；开启时 `cognify.py:735-738` 追加 `Task(record_provenance, needs_llm=False)`；`graph_db_interface.py:280-515` 提供 `attach_node_source_refs` / `find_edges_by_source_ref` 等；`add_data_points.py:233-239` 用 `make_source_ref_key(dataset.id, data_id)` 折叠进图写入 |
| 依赖与部署 | `[源码证据]` `pyproject.toml:22-140` 依赖清单；默认 `graph/config.py:47` ladybug（**嵌入式本地图库**，`get_graph_engine.py:446-465` `LadybugAdapter`）、`vector/config.py:32` lancedb、`relational/config.py:22` sqlite，**三者均为本地文件/嵌入式，不需要外部服务**——但仍等于引入一整套新的三库数据底座，与「保留 JME 的 SQLite/FTS5/Qdrant」冲突；`get_graph_engine.py` 另有 neo4j / neptune / kuzu 适配。`[风险]` `README.md:282` 明确「Using Postgres as a graph store is currently released as a demo feature. The production-ready version is available as a **licensed product**」；`modules/cognify/config.py:119-124` `GLINER_DEMO_NOTICE` 写明生产级 GLiNER 抽取需 **cognee enterprise licence**；`README.md:137` 同标注 GLiNER 为 demo |
| 性能 / 限制 | `[源码证据]` indexing 阶段无 LLM，cognify 阶段按 chunk 并发；`[未验证]` QPS / 延迟 / 内存 / 单数据集耗时数值、`modules/search/` 内部实现（源码与 README 未给出）。`[风险]` 核心之外存在商业授权边界；`[源码证据]` 自带 `scripts/check_license_compatibility.py`（341 行，`STRONG_COPYLEFT={"GPL","AGPL"}`、`REVIEWED` 为空）+ `test_license_compatibility.py`，13 个 `cognee-connectors/*/LICENSE` 为同一 Apache-2.0 blob、无 `.gitmodules`；`licenses/README.md` 有正文（229 字节，指向 NOTICE.md）但目录内无实际清单、`NOTICE.md:6-10` 第三方栏仍空 —— 分发前须运行兼容脚本并做逐包 SCA `[未验证]` |
| 对 JarvisAI 的价值 | `[架构建议]` **降为候选**。可借鉴：两阶段流水线（先无 LLM 索引可查、后补图谱）、`TaskSpec` 任务抽象、`incremental_loading` 与 `has_new_chunks` 增量判定、opt-in provenance ledger 的开关设计。**不借鉴其时间语义**（当前是 Timestamp 重排，弱于 Graphiti 双时间）、不引入 ladybug/lancedb 后端、不碰 enterprise licence 功能 |

`[架构建议]` JKG 首选仍是 **Graphiti**：双时间与失效算法更集中、Episode 来源链更明确、字段定义更清晰，且 Apache-2.0 商用边界比 Cognee 干净（Cognee 的 Postgres graph store 与 GLiNER 生产版是单独授权的商业产品）。

### 5.3 Letta（JMR 主要项目）

`[实测结果]` **main 分支已无源码**：codeload main tarball 仅 21 KB、解压后 12 个根文件（LICENSE / README.md / TERMS.md / PRIVACY.md / SECURITY.md / AGENTS.md / AI_POLICY.md / CONTRIBUTING.md / CITATION.cff / `.github/TRUSTED_CONTRIBUTORS`），无 Python 包目录；但仓库体积 293683 KB、最新 release 0.16.8（2026-05-14）。`[源码证据]` tag `0.16.8` 的 `git/trees/0.16.8?recursive=1` 含完整 `letta/` 源码与 `alembic/versions/`，其中 `6fe79c0525f2_enable_sleeptime_agent_fields.py`、`90bb156e71df_rename_sleeptime_agent_frequency.py`、`5987401b40ae_refactor_agent_memory.py` 等迁移可直接定位。

| 研究项 | 结果 |
|---|---|
| Sleep-time compute | `[源码证据]` **有完整执行逻辑，不只是迁移字段**：tag 0.16.8 `letta/groups/sleeptime_multi_agent_v4.py:24` `SleeptimeMultiAgentV4`、`:132` `run_sleeptime_agents`、`:140/:145` `sleeptime_agent_frequency` + `turns_counter % frequency == 0` 频率模数门控、`:157` `_issue_background_task`、`:188` `safe_create_task`、`:235` 后台提示词、`:263` `sleeptime_agent.step(...)`、`:270` `RunUpdate`、`:281` 异常分支；`letta/agents/agent_loop.py:21` `enable_sleeptime`、`:35/:58` 选 V4/V3；`constants.py:118/:135/:435` 相关常量。共四代实现（v1 / v2 / letta / letta_code），分布在 tag 0.16.8 与 archive 分支。**但属于已退役的 V1 Python server 版本**；main 分支现状只有 12 个元信息文件。迁移 `alembic/versions/6fe79c0525f2:29` `op.add_column("agents", enable_sleeptime)`、`90bb156e71df:27` 重命名为 `sleeptime_agent_frequency`，且两文件 `:24-26` / `:22-24` 均有 `if not settings.letta_pg_uri_no_default: return` —— **SQLite 部署会跳过这两项迁移**，频率开关持久化在 Postgres `agents/groups` 列而非内存态。Letta 当前源码方向为 `letta-ai/letta-code`（TypeScript），其 sleep-time 形态 `[未验证]` |
| Memory Blocks | `[源码证据]` 0.16.8 中 `Block` 字段含 `value` / `limit` / `label` / `description` / `read_only` / `version`，ORM 层有 `Check` 约束保证 `len(value) <= limit`；`version` 用作乐观锁（冲突时拒绝写入），`block_history` 保存每次编辑的快照。另见 `alembic/versions/341068089f14_add_preserve_on_migration_to_block.py` |
| 长期记忆更新 / 自我改进 | `[源码证据]` 由 sleeptime agent 在非对话期按频率触发，读会话历史 → 改写 Block → 版本递增；写入控制依赖 `read_only` 与提示词约束，**不是数据库级只读或审批流** |
| 审计 | `[源码证据]` `Run` / `BillingContext` 字段含 `stop_reason` / `total_steps` / `llm_request_count` / token / cost / `background` / `error`，覆盖单次运行级统计；**不覆盖任务书要求的「建议与执行分离」与「修改建议处理结果」** |
| 依赖与部署 | `[源码证据]` 0.16.8 为 Postgres + Alembic + FastAPI 全栈，需外部数据库与模型服务；与 JarvisAI 的 SQLite 底座不兼容 |
| 限制 | `[风险]` main 与 release 内容严重不一致、V1 Python server 退役、`TERMS.md` 有商标禁用与责任上限条款；依赖提示词而非确定性规则约束共享记忆写入 |
| 对 JarvisAI 的价值 | `[架构建议]` **只借三个概念/字段思想**：`sleeptime_agent_frequency` 频率门控、`version` 乐观锁 + `block_history` 快照、Run 级审计字段。不移植运行时，不把 sleep-time 当成可直接复用的实现 |

**当前活跃实现的边界取证（`[实测结果]`，非本次研究对象）**：`letta-ai/letta-code` = Apache-2.0 / TypeScript / main HEAD `ed08ddcb8e109f5e64076073294a832955ffc23e` / 2874 blob / desc "Agents that self-improve with experience"。只读了 3 个文件各前 26 行 + tree 路径，发现反思/休眠机制仍在且对 JMR 有参考价值：`src/cli/helpers/post-turn-reflection.ts:22` `maybeLaunchPostTurnReflection`、`:17-21` docstring「回合结束评估触发并启动反思子 agent」、从 memory-reminder 引入 `shouldFireStepCountTrigger`（**步数触发，与 V1 `turns_counter % frequency` 同构**）；`src/cli/components/SleeptimeSelector.tsx:13` `DEFAULT_STEP_COUNT="25"`、`:15-21` 触发三态 `trigger-off / trigger-step-count / trigger-compaction` + 合并三态 `merge-auto / merge-explicit / merge-instructions`（**直接对应 JMR 的频率/成本保护与建议-执行分离**）；`src/agent/reflection-runs.ts:10` `DreamCommandScope`、`:17` `requestCloudReflectionRun`、`:25` 本地 memfs 与云反思两条路径。`[未验证]` 其实现正文、是否仍按 V1 `SleeptimeMultiAgentV4` 组织、依赖清单 / NOTICE / TERMS / 商标条款；**本段不作为 Letta 12 项研究的证据来源**，若需追当前产品形态应单独立项。`[项目文档]` 另更正一处笔误：Letta LICENSE 全文实测 **190 行 / 10759 B**（0.16.8 / archive / main 三份一致，认证 API 解码 main 同为 190 行），条款行号不变。

### 5.4 LangMem（JMR 主要项目）

**取证**：codeload main 解压成功（91 文件），本地 `/tmp/jarvisai-src/langchain-ai_langmem`；`pyproject.toml:1-18` 显示 `version = "0.0.30"`、`requires-python >=3.10`、`license = { file = "LICENSE" }`；LICENSE 首行 `MIT License` / `Copyright (c) 2025 LangChain`。

| 研究项 | 结果 |
|---|---|
| 目录结构 | `[源码证据]` `src/langmem/reflection.py`、`knowledge/extraction.py`、`knowledge/tools.py`、`short_term/summarization.py`、`graphs/semantic.py`、`prompts/*`、`tests/`；`langmem/__init__.py:1-30` 导出 `create_memory_manager` / `create_memory_store_manager` / `create_manage_memory_tool` / `create_search_memory_tool` / `create_thread_extractor` / `ReflectionExecutor` 等 |
| 长期记忆提取 | `[源码证据]` `knowledge/extraction.py:96-161` `create_thread_extractor`（Pydantic schema → `create_extractor`，默认 `SummarizeThread`）；`:78` `ExtractedMemory`、`:86` `Memory` |
| **记忆更新策略** | `[源码证据]` `knowledge/extraction.py:217-272` `MemoryManager(Runnable[MemoryState, list[ExtractedMemory]])`，构造参数 `schemas` / `enable_updates: bool = True`；`:257` 传给 `create_extractor(..., enable_updates=...)`；`:259` `existing_schema_policy=False`；`:263` 注释「用 dict 记录每个 memory id 的最新更新」；`:270` `tools=list(self.schemas)+[Done]`。底层 `trustcall` 提供 insert / update / delete 三态开关，**删除默认关闭**；`_stable_id` 保证幂等；「仅变化才 put」避免无意义写入 |
| 反思机制 | `[源码证据]` `reflection.py:31` `MemoryItem(TypedDict)`、`:53` `Executor(Protocol)`、`:90-120` `ReflectionExecutor`（`namespace` 标识反思域、`reflector` 可为 callable 或远程 graph 名）、`:143-238` `RemoteReflectionExecutor`、`:254-367` `LocalReflectionExecutor`（队列 + 取消）、`:389-450` `PendingTask` / `_process_queue`；`submit(after_seconds)` 支持延迟合并后台反思 |
| 记忆管理工具 | `[源码证据]` `knowledge/tools.py:25` `create_manage_memory_tool(namespace=...)`、`:362` `create_search_memory_tool`、`:489` `_get_store`；与 LangGraph `BaseStore` 交互 |
| 依赖 | `[源码证据]` `pyproject.toml:11-19`：`langchain>=0.3.15`、`langchain-core>=0.3.46`、`langchain-openai>=0.3.1`、`trustcall>=0.0.39`、`langgraph>=0.6.0,<2`、`langchain-anthropic`、`langsmith`、`langgraph-checkpoint`。为 1 个判定算法引入整套 Agent 框架 |
| 性能 / 限制 | `[源码证据]` `LocalReflectionExecutor` 有队列与取消，但**无预算熔断、无任务级成本审计、无「建议与执行分离」**——它直接改写 store；`[未验证]` 实际 token 消耗（未运行） |
| 对 JarvisAI 的价值 | `[架构建议]` **JMR 首选参考**。可直接借鉴：仅变化才生成更新、稳定 ID 幂等、删除默认关闭（对应 JME 冲突保护）、后台 `submit(after_seconds)` 合并、队列与取消。JME 已有 `ReflectionEngine`、三张建议表与 `ApprovalService`，因此缺的「建议与执行分离 / 任务级审计 / 成本保护」由 JarvisAI 自主补齐 |

### 5.5 OpenClaw（JPA 主要项目）

**取证**：`[实测结果]` 仓库约 13.5 GB、4519 文件，禁止整包下载；Agent C 用 jsdelivr 单文件 + WebFetch github.com 逐行取证（行号基于 CDN 原文，与精确 commit 对应关系 `[未验证]`）。MIT，Copyright (c) 2026 OpenClaw Foundation。

| 研究项 | 结果 |
|---|---|
| **Heartbeat（反直觉结论）** | `[源码证据]` `src/auto-reply/heartbeat.ts:11-16` `HEARTBEAT_PROMPT` / `HEARTBEAT_RESPONSE_TOOL_INSTRUCTIONS`、`:95-155` `stripHeartbeatToken` 只是**心跳响应的提示词与静默令牌清洗**，不是后台轮询调度器；`docs/gateway/heartbeat.md:12-16` 明写 "Heartbeat monitoring now uses ordinary automation jobs"，Doctor 把 monitor 转成可编辑 job；`:133-138` 首次设置只 provision 一个 Proactive check job（每 30 分钟、等空闲、投递 owner DM）。**独立 Heartbeat 轮询在本仓库已废弃**，调度由 `src/cron/` 承担 |
| 定时任务 / 事件触发 | `[源码证据]` `docs/automation/cron-jobs.md:12-14` 内置 scheduler；`src/cron/schedule.ts:11-13` `CRON_EVAL_CACHE_MAX=512` / `cronEvalCache`（Croner，`package.json` 依赖 `croner@10.0.1`）；`src/agents/tools/cron-tool.ts:102-103` `CRON_RUN_MAX_WAIT_MS=10min`、`:8-12` `cronCreateRequiresCreatorAuthority`、`:52-58` `capCronJobToolsAllowOnCreate` / `assertNoCronShellExecution` |
| 长期任务 / 后台状态 | `[源码证据]` `src/cron/service.ts:31-40` `CronService.start/stop`（从 `cron/schedule.ts:11-13` 的 512 条缓存编排 job timer）、`:73-100` `onJobTimer`（`guard()` 检查 enabled / 时间窗 / 空闲态）、`src/cron/service/state.ts:19-23` `CronServiceDeps` / `CronJobState`；`src/cron/types.ts:48-67` `CronJobState`（`running` / `lastRunAtMs` / `lastRunStatus` / `lastError` / `consecutiveErrors` / `lastDurationMs` / `nextRunAtMs`）；`src/gateway/server-methods/cron.ts:16-22`、`:85-96` `createCronTool` 的 5 项权限校验；`docs/concepts/queue.md:20-26` 并发上限 `max(8, CPU*4)`、500ms debounce。**取证纠正**：4 个曾标 `[未验证]` 的路径在锁定 SHA `4eb318d5eea7` 上实测 404 不存在（CDN 索引滞后），`docs/gateway/heartbeat.md:12-16` 与 `docs/automation/cron-jobs.md:12-14` 已用认证 API 补齐正文 |
| 权限控制 | `[源码证据]` `docs/gateway/sandbox-vs-tool-policy-vs-elevated.md:8-12` 三层控制（sandbox / tool policy / elevated）；`docs/tools/exec-approvals.md:12-15`「policy + allowlist + (optional) user approval 三者一致才放行」，且只收紧不放松 |
| 限制 / 二开难度 | `[风险]` ≈13.5 GB、多语言多端、`state/agent` 双 schema（39/41 迁移）、Gateway 强耦合、HEAD 在研究期间变化；`THIRD_PARTY_NOTICES.md` 与部分 LICENSE 文件 404/403（Agent D） |
| 对 JarvisAI 的价值 | `[架构建议]` 第二参考，只借**分级投递、NO_REPLY 静默令牌省模型调用、队列并发上限与 debounce、三层权限拆分**；明确不复用独立 Heartbeat（`src/stores/chatStore.ts:472` 已有 JME-6 异步触发，双触发源会重复打扰）与 Gateway 运行时 |

### 5.6 Nod（JPA 主要项目，首选参考）

**取证**：Apache-2.0 + NOTICE，1407 文件、约 70 MB；`[源码证据]` 认证 API `git/trees/main?recursive=1` 定位到 `docs/src/content/docs/trust/approvals.mdx`、`how-it-works/agent-runtime.md`、`use/schedules.md`、`use/tasks.md` 及 `evals/src/scenarios/` 下多语言审批评测。

| 研究项 | 结果 |
|---|---|
| **执行前确认全链路** | `[源码证据]` `src/server/approvals.ts:494-530` 冻结动作快照并生成确认问题；`:567-577` 用单独模型**只读**判定用户 yes/no；`:581-596` 行锁 + 状态校验；`:620-622` `acceptChat` 提示词 "The user confirmed the exact saved action. The trusted worker must execute that snapshot once... Do not substitute an action or execute it yourself"，拒绝分支 "Do not execute it or ask for it again"；`:624-659` `enqueueTurn` 派发可信 worker 执行一次；`:97-125` `confirmedOutcome` 结果回注；`:286-301` approvals 表 DDL（`status DEFAULT 'pending'`）；`docs/trust/approvals.mdx:122-138` |
| 主动工作流 / 任务准备 | `[源码证据]` `src/shared/proactivity.ts:16-37` `ProactiveIssue`（`matterKey` / `state open|offered|resolved|dismissed` / `impact` / `nextCheck` / `snoozedUntil` / `notifiedAt` / `feedback`）；`src/shared/task-status.ts:3-12` 八态状态机含 `needs_you`；`src/web/pages/prepared.tsx:9-10,35-53` `PreparedWork` / `/api/prepared/:id` / `draft` / `unknowns` / `sources` |
| 授权边界 | `[源码证据]` `src/server/trust-jev-policy.ts:3-4` `jevPolicy.policy.authority` 只认 `userMessages` / `scheduledTaskInstruction` / `standingInstruction` / `userRules` 为 owner 指令；`:65-73` `ask_first` / `forbidden`（`direction:-1`）；`src/server/trust.ts:14-17` "run is true only when the user's own words ask for this kind of action" |
| 定时与防重复 | `[源码证据]` `src/server/schedules.ts:309-333` 上次 queued/running/waiting 或 watchMarker 未变且 succeeded 则跳过；`:402` `createQueue('scheduled-task', {retryLimit:5, retryDelay:15, retryBackoff:true})`；存在分支 `claude/inline-approval-cards` |
| 限制 | `[风险]` `README.md:220`「safety check is a model's judgement」——**用模型判断作安全边界**；`docs/trust/approvals.mdx:85` 定时后台无人确认时「既不执行也不发问」；依赖 Electron / Pi runtime / n8n 托管连接服务 / Composio |
| 许可证（最高风险） | `[源码证据]` `NOTICE:43-44`、`NOTICE:93-97`、`NOTICE:115-121` 声明 `phonemizer-worker.ts`（源自 Spellophone）、`espeak-ng` 为 **GPL-3.0-or-later**；闭源商业分发若带入会触发整体源码开放义务 |
| 对 JarvisAI 的价值 | `[架构建议]` **JPA 首选参考，但只借设计、不复制源码**。可借鉴冻结快照确认、主动问题状态机、授权来源白名单、防重复调度；必须替换为「确定性规则（级别+动作+白名单）+ 人工审批」双闸门，且外部动作一律生成待审卡片 |

### 5.7 Awesome Proactive Agent（补充索引）

`[项目文档]` `[实测结果]` 认证 API：`license: None`、无 release、HEAD `915ef8bd70d0`（2026-11-06）、82 stars；五路交叉验证仓库内无 LICENSE 文件。**默认「保留所有权利」，内容不可复制进商业项目，只能作为检索线索。**

`[架构建议]` 按任务书「扩展规则」逐项评估后，**只补 1 个设计**：**WakeGate**（索引 `README.md:156`，Supporting components / Conditional wake-up）：L0–L4 分级、`cooldown_minutes=30` / `max_per_hour=3` / `max_per_day=20` / `backoff_on_ignored` / `quiet_hours` / `dry_run` / `retry`、`state_max_bytes=4096`、失败必须留痕，MIT。**值得研究**：直接给出防重复打扰的可量化参数，解决 JPA 冷却机制无基准的问题；**对比优势**：比 OpenClaw/Nod 更聚焦「何时不打扰」；**是否引入**：只引入参数口径与设计，不引入代码（`judge.py` / `knock.py` 是骨架、数据源 TODO、允许 AI 自改判据，不采纳）。

**WakeGate 完整护栏参数（`[项目文档]`，补强 JPA 默认值）**：`MIAOMIAO-owo/wake-gate`（MIT，main）README §3.4/§3.5/§5 给出 `cooldown_minutes=30`、`max_per_hour=3`、`max_per_day=20`、`backoff_on_ignored=true`、`retry=4×6s`、`quiet_hours=23:30–08:00`、`silence_minutes=15`、`active_window_minutes=10`、`sleep_flag_path`、`wake_bonus_after_hours=8`、`action=wake|notify|log`、`content_source=ai|template`、`may_stay_silent=true`、`state_max_bytes=4096`；例外 `exception_argue/angry/promise/force_by_human` 可覆盖全部限制但**必须落审计**。四条护栏 = 阈值 / 冷却防连敲 / 静默时段+睡标志 / 例外通道。本报告 §5.7 上文只引用了其中部分，此处补全。

**补充评估 `refixai/proactivity-sdk`（Awesome 索引 Must Read / Projects 双列，Apache-2.0，main）** `[项目文档]`：
- **为什么值得研究 / 解决什么**：`proactive()` 一次 wake 四阶段 `Inject → Run → Reflect → Schedule`；`governed()` / `governedPerform()` **在副作用之前申领 idempotency key**、每次尝试写 audit row，且「wake 是否 acted 由 audit trail 推导，而非模型自述」——正好补上 JPA 幂等键、审计留痕与「不让模型自我声明执行结果」三处缺口；`shouldWake` 是唯一 pre-model gate 且仅用于成本控制；`governance.maxActionsPerWake` 默认 10；`cadence:{min:"15m",max:"24h"}` 由 reflection 自调节（无事退避到 max、有变化收紧）；`goals[].pinned` 模型不可关闭、`doneCondition` 常驻；reflection 失败降级 safe defaults 而不让 wake 崩；`handle.resume()` 重启后重挂。
- **对比优势**：比 WakeGate 多一层「副作用前申领幂等键 + audit 推导 acted + 单次 wake 动作上限」，与 JME 的 `ApprovalService` / `memory_audit_logs` 更易对齐。
- **是否值得引入**：**只借机制，不引入代码**。生产实现用 `createPostgresStore`（`proactivity_*` 表）+ `createBullMQAdapter`，其 Roadmap 明确 **SQLite store 尚未实现**，与 JarvisAI 本地优先及「不引入消息队列」约束冲突。不列为首选参考，不改变 JPA 选型。

另挑 `ProactiveAgent`（索引 `README.md:110` canonical baseline）与 `MineContext`（`:115`、`:153`）作评测口径与路线参考，**均不引入**。其余 400+ 论文 / benchmark 条目不补充，不为凑数量扩范围。`[项目文档]` OpenClaw 官方页 `docs.openclaw.ai/automation/standing-orders` 给出每个 program 四要素 `Scope` / `Triggers` / `Approval gates` / `Escalation rules` + `What NOT to do`，以及 `Execute-Verify-Report` 纪律（3 次上限后升级）、`agents.defaults.contextInjection:"never"`；可作为仓库内 `docs/automation/standing-orders.md` 的近似交叉印证（`[未验证]` docs 站点与仓库 md 不保证逐字一致）。`[风险]` 索引 `README.md:114` 把 OpenClaw 归为「Persistent agent activation / Heartbeat docs」，链接口径已滞后于本仓库 heartbeat 废弃的事实。

---

## 6. 核心机制横向分析（`[架构建议]`）

| 任务书关注点 | 开源侧最可靠的证据 | JarvisAI 落点 |
|---|---|---|
| 事实有效时间 vs 系统记录时间 | Graphiti `edges.py:271-283` + `nodes.py:98` | JKG 事实表双时间（收敛方案 2 只保留 `recorded_at`） |
| 历史事实失效与更新 | Graphiti `graphiti.py:916-982` `invalidated_edges` | 旧行 `SUPERSEDED` + `replaced_by_fact_id`，不删除 |
| 来源追溯 | Graphiti `EpisodicNode` / `edges.episodes` | 每条事实强制 `memory_id` 指向原始 JME 记忆 |
| 同名消歧 | Graphiti `resolve_extracted_nodes` / `dedupe_nodes_bulk` | 候选式消歧 + 人工确认，不自动合并 |
| 增量整理 | LangMem `MemoryManager` 仅变化才更新；Letta `sleeptime_agent_frequency` | JMR watermark + 批次 + 幂等 `run_id` |
| 冲突保护 | LangMem 删除默认关闭、稳定 ID 幂等 | 复用 `memory_corrections.chosen_memory_id` 可空，不自动裁决 |
| 建议与执行分离 | **开源侧两者都缺**；JME 已有 `ApprovalService` + 三张 PENDING 建议表 | 自主补齐，不新建第二套审批链 |
| 任务级审计与成本保护 | **开源侧两者都缺**；Letta 只有 Run 级 token 统计 | 自主补齐 9 项审计 + 频率/批次/token/预算/熔断 |
| 主动触发 | OpenClaw 独立 Heartbeat 已废弃、实际是 cron job；Nod schedules + approvals | JPA 在 JME FastAPI 内实现调度，不新建守护进程 |
| 执行前确认 | Nod 冻结快照 → 确认 → 一次执行 → 回注 | L4 未来参考；当前阶段 JPA 只做 L0–L2 |
| 防重复打扰 | WakeGate 参数 + Nod `ProactiveIssue` + OpenClaw debounce | 冷却 30min / 每小时 3 / 每天 20 / 被忽略退避 / 静默时段 / dry-run |

---

## 7. 可复用设计 / 不建议复用设计

**可复用（`[架构建议]`）**：Graphiti 双时间与来源链、失效语义、候选式消歧；LangMem 记忆更新判定、稳定 ID 幂等、删除默认关闭、后台延迟合并、队列与取消；Letta 频率门控、Block 乐观锁与历史快照、Run 审计字段（仅概念/字段）；Nod 冻结确认流程、主动问题状态机、授权来源白名单、防重复调度（仅设计）；OpenClaw 静默令牌、队列并发上限、三层权限拆分（仅机制）；WakeGate 冷却与上限参数（仅设计）。

**明确不建议复用**：任何项目的存储层/驱动层（Graphiti Neo4j 与 `driver/`、Cognee 后端、Nod 双 schema、Letta Postgres+Alembic）；任何运行时与守护进程（OpenClaw Gateway ≈13.5 GB、Nod Electron/Pi、LangGraph/trustcall、Letta V1 server）；**用 LLM 判断作安全边界**（Nod `trust-jev-policy.ts` / `README.md:220`、Letta 提示词约束）；独立 Heartbeat 轮询（已废弃且与 JME-6 双触发）；Graphiti 遥测与 CLA 相关流程；Nod GPL-3.0 组件及其任何源码/资源；Awesome 索引内容（无 LICENSE）；Nod「无人确认即静默丢弃」策略。

---

## 8. 许可证与商业化审查（Agent D 独立结论）

`[实测结果]` 七项 SPDX 全部由 LICENSE 原文 / API / WebFetch 三方交叉核实，见 `_research/License-Audit.md`。

| 项目 | SPDX | 商用 | 修改 | 再分发 / 衍生义务 | 版权与特殊条款 | 四象限结论 |
|---|---|---|---|---|---|---|
| Graphiti | Apache-2.0 | 允许 | 允许 | §4 保留 LICENSE/NOTICE/归属、标注修改；§3 专利授权 | `[源码证据]` `Zep-CLA.md` 全文已读：是**贡献者** CLA（版权授权 + 专利授权含诉讼终止 + 第三方权利披露），**不改变 Apache-2.0 对下游的授权，也不给复用源码/商业分发修改版增加义务**，仅在向 graphiti 上游回贡献时需签署；下游专利风险来自 Apache §3 本身。`[源码证据]` `graphiti_core/telemetry/telemetry.py:19` `POSTHOG_HOST='https://us.i.posthog.com'`、`:22` `GRAPHITI_TELEMETRY_ENABLED`、`:35-36` **默认启用**（`os.environ.get(..., 'true')`）、`:76-88` `initialize_posthog`、`:92-114` `capture_event` 发匿名 UUID 事件；`pyproject.toml:20` `posthog>=3.0.0` 为硬依赖 —— **非许可证限制，但商业/私有化分发须设 `GRAPHITI_TELEMETRY_ENABLED=false` 或在分发版默认关闭/移除并披露数据处理**，属隐私合规交付前必办项。无商标条款；`[实测结果]` 仓库根目录无 NOTICE.md（与 Cognee 有 NOTICE.md 不同，无额外 NOTICE 归属文件需随分发携带） | **可复用源码**（履行 §4/§3 + 遥测处置）；可商业分发修改版 |
| Cognee | Apache-2.0（核心代码） | 允许 | 允许 | NOTICE 归属、变更声明 | `NOTICE.md:1-4` 版权主体 Topoteretes UG；**`README.md:282` 声明 Postgres graph store 仅 demo，生产版为单独授权的 licensed product**；`modules/cognify/config.py:119-124` GLiNER 生产级抽取需 cognee enterprise licence `[风险]`。`[源码证据]` 自带 `scripts/check_license_compatibility.py`（341 行），文件头自述 strong copyleft 风险、`STRONG_COPYLEFT={"GPL","AGPL"}`、`REVIEWED` 为空，另有 `test_license_compatibility.py` 参数化 SPDX 表达式；13 个 `cognee-connectors/*/LICENSE` 为同一 Apache-2.0 blob（11344 字节）、非 gitlink、无 `.gitmodules`。**更正**：`licenses/README.md` 有正文（229 字节，指向 NOTICE.md），此前「空模板」是 CDN 快照滞后导致的误判；但目录内无实际清单、`NOTICE.md:6-10` 第三方栏仍空 —— 属「有运行时治理、无静态清单」，分发前须运行该脚本并做 SCA | 有条件：逐项履行归属 + 运行兼容脚本 + SCA；**不得触碰 enterprise licence 功能** |
| Letta | Apache-2.0（`pyproject@0.16.8:8` `license={text="Apache License"}`） | 允许 | 允许 | 保留声明；代码许可未被 TERMS 改写 | `[源码证据]` `TERMS.md:1-4` 是**托管服务条款不是代码许可证**（`:24-26` 商标禁用、`:32` 责任上限 USD 4.20、`:40` 加州法、`:42` legalmattic CC Sharealike）；`PRIVACY.md` 数据采集条款；`[实测结果]` main 分支仅 15 路径 / 10 根条目、无 pyproject、无 `letta/` 源码，`AI_POLICY.md` 明示 repo 归档；**新查 `letta-ai/letta-code` = Apache-2.0**（`pushed_at` 2026-11-12），但其依赖 / NOTICE / TERMS `[未验证]` | 有条件：不碰商标，不移植已退役 V1 server；新方向仓库须另行审查 |
| LangMem | MIT | 允许 | 允许 | 保留版权与许可声明 | Copyright (c) 2025 LangChain | **可安全复用源码**；可商业分发修改版 |
| OpenClaw | MIT | 允许 | 允许 | 保留版权与许可声明 | Copyright (c) 2026 OpenClaw Foundation；**更正**：`THIRD_PARTY_NOTICES.md` 确实在 main 根目录（认证 API 非递归树 100 条目确认，此前「文件树不一致」判断撤销），记录并入 SQLite(公有领域) / Pi(MIT) / Octicons(MIT) / Hermes Agent(MIT)；但 `vendor/`、`Swabble/`、`skills/` 多来源代码中部分子目录 LICENSE 仍 404/403 `[未验证]` | 有条件：整体复制前须清权 vendored 子目录 |
| Nod | Apache-2.0（**NOTICE 含 GPL-3.0**） | 允许 | 允许 | 保留声明 + NOTICE | `NOTICE:43-44`、`:93-97`、`:115-121`：`phonemizer-worker.ts`（Spellophone 衍生）、`espeak-ng` 为 **GPL-3.0-or-later** | **不推荐整体复制**；只借设计。闭源商业分发带入这些组件会触发整体源码开放义务 |
| Awesome Proactive Agent | **无 LICENSE** | 默认不允许 | 默认不允许 | — | 无 release、`license: None`、五路交叉验证无 LICENSE 文件 | **禁止复制**内容进商业项目；仅作检索线索 |

**四象限必须区分（`[架构建议]`）**：
- **可借鉴设计思想**：全部 7 项。
- **可引用公开接口**：全部 7 项（公开 API 形态、参数口径）。
- **可复用源代码**：LangMem（MIT）、Graphiti（Apache-2.0，履行 §4/§3）；其余按上表「有条件 / 不推荐 / 禁止」。
- **可商业分发修改版本**：LangMem、Graphiti 在履行声明义务后可；Cognee/Letta/OpenClaw 需逐项核验；**Nod 若带入 GPL 组件则不可闭源分发**；Awesome 不可。

`[风险]` **最高风险项**：Nod `NOTICE` 的 GPL-3.0-or-later 组件。JPA 虽以 Nod 为首选参考，但结论是「一行源码都不复制，只按接口形态自行重写」；若未来必须复用，需先隔离/替换 GPL 组件并由法务复核。`[未验证]` 逐包依赖 SCA（Software Composition Analysis）未执行；OpenClaw 部分第三方 LICENSE 文件 404/403 未能取证；Cognee `licenses/` 清单为空模板。

---

## 9. 项目成熟度与维护风险

| 项目 | 活跃度 `[实测结果]` | 维护风险 `[风险]` |
|---|---|---|
| Graphiti | 32771 stars、2026-11-11 有提交、v0.31.2 | 强绑定 Neo4j；Kuzu 上游停维护；CLA 与遥测；版本 <1.0 |
| Cognee | 33263 stars、2026-11-12 有提交、v1.6.7 | 源码取证已完成（72 MB codeload + 23/23 MD5 校验）；自带 `check_license_compatibility.py` 但 `REVIEWED` 为空、无静态依赖清单，分发前须跑脚本 + SCA；Postgres graph store / GLiNER 生产版为单独授权商业产品 |
| Letta | 25421 stars、main 最近 2026-10-18、0.16.8 为 2026-05 | **main 已无源码**，方向迁往 `letta-ai/letta-code`，V1 Python server 退役；借实现等于借废弃代码 |
| LangMem | 1763 stars、2026-11-03 有提交、无 release | 0.0.30 版本号低、依赖 LangGraph 生态变动；但库小、纯 Python、最易读 |
| OpenClaw | 394377 stars、2026-11-12 当天多次提交 | ≈13.5 GB、HEAD 在研究期间多次变化（必须锁定 SHA）、`THIRD_PARTY_NOTICES.md` 存在但 vendored 子目录 LICENSE 未清权、独立 Heartbeat 机制已废弃 |
| Nod | 604 stars、2026-11-12 有提交、nod-v0.6.2 | 年轻项目；NOTICE GPL 组件；模型判断作安全边界 |
| Awesome 索引 | 82 stars、2026-11-06 | 无 LICENSE；条目链接滞后 |

`[架构建议]` 维护成本最低的路径：**只借算法与字段口径，不锁上游版本、不引入运行时、不复制源码**；所有派生数据可重放，切换实现不影响原始记忆。

---

## 10. 研究范围扩展说明（`[架构建议]`）

按任务书「扩展规则」逐项目评估后只补 **WakeGate 一个设计**，理由、解决的问题、对比优势、是否引入均已写在 §5.7；ProactiveAgent 与 MineContext 仅作评测口径参考、不引入；其余条目不扩展。**没有为增加项目数量而扩范围。**

---

## 11. 结论与 `[未验证]` 清单

**结论（`[架构建议]`）**：三大模块的算法参考已经清楚——JKG 借 Graphiti 的双时间与来源链（收敛后可用 FTS5+标签表替代整图）、JMR 借 LangMem 的记忆更新判定并直接复用 JME `ReflectionEngine`、JPA 借 Nod 的冻结确认与主动问题状态机（只借设计、只做 L0–L2）。**但独立架构审查裁决 No-Go**：迁移全量阻断、写入口不唯一、授权无可信身份、`assert_writable` 非访问控制，四项前提未闭合前不进入实现。

**`[未验证]` 清单（不以推测补齐）**：
1. Cognee「内置集成 Graphiti」的说法（文件树缓存里有 `cognee/tasks/temporal_awareness/graphiti_model.py`，但 HEAD SHA 实测 404，未作为证据）；`licenses/` 目录与 `DCO.md` 未逐文件核对。Cognee 的 ECL / pipeline / 存储抽象主体已由 Agent A 用 CDN 取证完成，见 §5.2。
2. 各项目运行时性能、LLM 调用次数、token 与资源消耗（未运行任何项目）。
3. OpenClaw `src/cron/service/{timer,state,ops}.ts` 与 `cron-vs-heartbeat.md` 正文（文件树中存在，CDN 未返回）。
4. jsdelivr CDN 镜像与 main 精确 commit 的对应关系；不同通道取到的 HEAD SHA 不一致。
5. Letta 当前 `letta-ai/letta-code` 的 sleep-time 形态。
6. 逐包第三方依赖 SCA；OpenClaw 部分第三方 LICENSE 404/403；Cognee `licenses/` 空模板。
7. 生产库实际迁移版本（未连接生产数据库）；JME 全量用例执行结果（342 个仅收集未执行）。
8. WakeGate / ProactiveAgent / MineContext 除索引 README 外的源码与许可证细节（仅 WakeGate README 护栏参数已取证）。
9. `letta-ai/letta-code`（Apache-2.0 / TypeScript / HEAD `ed08ddcb8e109f5e64076073294a832955ffc23e`）仅做了 3 个文件各前 26 行的边界取证，其反思实现正文、是否仍按 V1 `SleeptimeMultiAgentV4` 组织、依赖清单 / NOTICE / TERMS / 商标条款全部 `[未验证]`，不作为 Letta 12 项证据来源；Letta 0.16.8 的 `pyproject@0.16.8` 已核实代码许可，但逐包依赖合规未核实。
10. Cognee 第三方依赖中是否存在 GPL/AGPL 候选（其自带兼容脚本 `REVIEWED` 为空，须运行 `scripts/check_license_compatibility.py` 并做 SCA）；OpenClaw `vendor/` / `Swabble/` / `skills/` 部分子目录 LICENSE 仍 404/403。
11. Graphiti 遥测在私有化/商业分发中的处置（`GRAPHITI_TELEMETRY_ENABLED=false` 或移除 + 数据处理披露）尚未形成交付动作，属 `[风险]` 待办，本次未执行。
12. OpenClaw 调度 tick 间隔与单 job 模型调用数、Nod 主动巡检频率、`timer-*.ts` / `ops-*.ts` / `scheduler-actor.ts` 逐行实现、`standing-orders.md` 仓库内正文。

`[实测结果]` 本次未修改生产业务代码、未连接或修改生产数据库、未运行生产迁移、未启动生产服务、未安装生产依赖、未执行 Git 写操作、未开始三大模块正式编码。最终架构决策权属于用户与 ChatGPT，本次任务完成后不自动进入下一阶段。
