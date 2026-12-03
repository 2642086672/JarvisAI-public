# JKG-INT-05 · 历史记忆全量建图与增量闭环报告

- 日期：2026-11-21
- 状态：实现完成，自动化与沙箱端到端验收通过；生产库未写入，未创建生产建图任务
- 范围：JKG 派生图的历史记忆抽取、可恢复初始化、生命周期增量抽取、HTTP API、iPhone 建图入口

## 1. 结论

JKG-INT-05 已形成完整闭环：

1. **历史建图**：`JkgInitializer` 在 `snapshot_at` 快照内按 `(created_at, id)` 扫描
   `ACTIVE` / `ARCHIVED` 记忆，逐条交给 `JkgIngestor`，写入只限于
   `jkg_nodes` / `jkg_edges` / `jkg_edge_sources`。
2. **可恢复**：进度保存在 `p1_tasks` 的 `JKG_INIT` 行；支持断点、暂停/继续、取消、
   FAILED 重试、失败项重试；同一进程内只允许一个 RUNNING 任务。
3. **增量闭环**：`JkgLifecycleSync` 处理 `CREATE` / `IMPORT` / `RESTORE` / 内容变更 /
   遗忘 / 合并 / 归档恢复时调用同一抽取器。初始化收尾先 `reconcile`，再把游标回退到
   `snapshot_at`，然后 `tick` 到审计 feed 排空，覆盖初始化期间产生的事件。
4. **前端入口**：知识图谱页新增“从历史记忆建图”区块，按批顺序推进、显示进度、
   暂停/继续/取消/重试，不新增 Tab 或独立页面。
5. **安全边界**：权威记忆只读；JMR 凭据/敏感/注入过滤复用；失败与日志只保留稳定代码，
   不记录正文；不新增表/字段/迁移，不改 schema v6。

## 2. 实现

### 2.1 后端

| 文件 | 作用 |
|---|---|
| `jme/app/jkg/ingestor.py` | 单条记忆抽取、治理判定、节点/边/来源写入、幂等与失败隔离 |
| `jme/app/jkg/matching.py` | 保守 `match_key`：项目名归一化，PERSON/EVENT 只做 NFKC/casefold/空白折叠 |
| `jme/app/jkg/initializer.py` | `JKG_INIT` 任务：扫描、快照、游标、批处理、暂停/取消、失败记录、收尾 |
| `jme/app/jkg/lifecycle.py` | 增量抽取回调；`reset_cursor_for_init`；ingest 计数 |
| `jme/app/jkg/service.py` | `create_edge(reactivate_reasons=...)`，UPDATE 后同一事实再确认 |
| `jme/app/governance/task_registry.py` | `update_metadata`（合并 metadata，可选事件） |
| `jme/app/governance/projection.py` | 只读 `scan_memories` / `count_memories` keyset 扫描 |
| `jme/app/jkg/errors.py` | 初始化错误码（404/409/500） |
| `jme/app/api/routes/jkg.py` | `/init/*` 管理端点；`sync/tick` 返回四个 ingest 计数 |
| `jme/app/schemas/jkg.py` | 初始化请求/响应 schema；`JkgSyncTickResponse` 新增计数 |
| `jme/app/container.py` | 惰性装配 `jkg_ingestor` / `jkg_lifecycle` / `jkg_initializer` |

关键行为：

- **治理**：复用 `jmr.sensitive.evaluate` 与 `core.personal_sensitivity.categories`；
  `CREDENTIAL_PRESENT`、`SENSITIVE_DUAL_AUTH_REQUIRED`、`PERSONAL_SENSITIVE_CATEGORY`、
  `PROMPT_INJECTION_SUSPECTED`、`DETECTION_FAILED`、`PRIVACY_NOT_ALLOWED` 等不写图。
- **遗忘不复活**：只接受 `ACTIVE` / `ARCHIVED`；`DELETED` / `MERGED` / 过期记忆跳过。
- **UPDATE 再确认**：生命周期先 `sync_memory`、再 `_mark_stale`、再 ingest；
  ingestor 只对 `CONTENT_UPDATED_STALE` 做再确认，因此“更新后仍成立”的边恢复 ACTIVE，
  不再成立的关系保持 INVALID，`MERGED_SOURCE` / `DELETED_SOURCE` 不会被误复活。
- **幂等**：节点 `(entity_type, normalized_key)`、边 `(subject_id, predicate, object_id)`、
  来源 `(edge_id, memory_id)` 唯一索引 + upsert；第二次全量建图只增加 `nodes_matched`。
- **无遗漏窗口**：任务创建时记录 `snapshot_at`；收尾时无条件把生命周期游标回退到
  `snapshot_at`，再 `tick` 到排空。不是把游标跳到“当前最新”。
- **失败隔离**：单条失败只写 `memory_id/error_type/error_code`，任务仍可 COMPLETED；
  未预期异常使任务 FAILED，`error_code=jkg_init_failed`，日志不带异常文本。
- **`IMPORT`**：导入路径真实写入 `action="IMPORT"`，已纳入增量抽取触发集。

### 2.2 HTTP API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/jkg/init/preview` | 只读预览：可建图记忆数、当前图计数、P1 是否可用 |
| POST | `/api/v1/jkg/init/tasks` | 创建 PENDING；body `{batch_size, mode:"full"}`；201 |
| GET | `/api/v1/jkg/init/tasks` | 分页列表，可按状态过滤 |
| GET | `/api/v1/jkg/init/tasks/{id}` | 单任务；未知 id 404 |
| POST | `/api/v1/jkg/init/tasks/{id}/run?max_batches=1` | 推进 1–20 批 |
| POST | `.../pause` / `.../resume` / `.../cancel` | 状态操作 |
| POST | `.../retry` | FAILED -> PENDING，保留游标 |
| POST | `.../retry-failed` | 为失败项创建新的 retry 任务；201 |
| GET | `.../failures?limit=&offset=` | 失败列表，`failed_total` 为真实总数 |

错误：`401` 缺 token；`404 jkg_init_task_not_found`；`409 jkg_init_invalid_state` /
`jkg_init_conflict` / `p1_schema_missing`；`503 jkg_disabled` / `jkg_schema_not_ready`。

### 2.3 前端

- `src/features/jkg/JkgInitializerSection.tsx`：预览、开始、进度、暂停/继续/取消、重试、
  失败前 5 条；不显示正文。
- `src/features/jkg/JkgWorkspace.tsx`：在概览之后挂载；空图文案提示可在下方建图。
- `src/services/jkg/jkgClient.ts`：9 个初始化方法；POST body 使用 `batch_size`；
  token 只进入请求头；错误沿用 `JkgClientError`。
- `src/stores/jkgStore.ts`：初始化状态与 10 个动作；`runInitTask` 只发一次请求（`max_batches=1`），
  循环由组件负责，防止并发轮询。
- 卸载后停止循环；建图失败只写 `initError`，不清空图数据，也不把整个面板置为 error。

## 3. 验收

### 3.1 自动化

| 检查 | 结果 |
|---|---|
| 后端完整套件（FASTEMBED 缓存已配置） | **2195 collected / 2195 passed / 0 failed / 0 skipped**；P0-03A 门禁无 FAIL |
| 客户端 TypeScript | `npx tsc --noEmit` 通过 |
| 客户端 Jest | **856 passed / 4 skipped / 0 failed**，88 个 suite 通过、1 个 suite 跳过（共 89） |
| iOS bundle | `npx expo export --platform ios` 通过，Hermes bundle **3.6 MB** |

后端关键回归覆盖：0/1/100/1000 条扫描、断点、暂停/继续、取消、失败隔离、失败重试、
双任务冲突、幂等、权威表不变、`IMPORT` 抽取、UPDATE 同事实/改事实、FORGET/ARCHIVE/
RESTORE/MERGE/SOFT_DELETE/AUTO_EXPIRE、游标回退补跑、敏感与凭据过滤、错误脱敏。

### 3.2 沙箱端到端（`http://127.0.0.1:8778`，独立副本）

沙箱数据：171 条可建图记忆，初始图 5 节点 / 4 关系 / 5 来源。

首次全量建图：

- `processed=6`，`skipped=165`，`governance_rejected=11`，`failed=0`
- 新增 **12 节点 / 6 关系 / 6 来源**
- 完成后图：**17 节点 / 10 关系 / 11 来源**
- 每个任务 `batch_size=20`，`run` 逐批推进，约 9 次请求完成

第二次全量建图：

- `processed=6`，`nodes_added=0`，`edges_added=0`，`nodes_matched=12`
- 图计数保持 17 / 10 / 11，证明幂等

控制面：

- 运行 20 条后 `pause` -> `PAUSED`；PAUSED 时 `run` -> **409**
- `resume` -> `RUNNING`；继续 `run` -> `COMPLETED`
- 运行 20 条后 `cancel` -> `CANCELLED`；再 `run` -> **409**，图计数不变
- 无 token 访问 `init/preview` -> **401**；未知任务 -> **404**
- `POST /sync/tick` 返回 `ingested_processed/ingested_skipped/ingested_failed/
  governance_rejected` 四个计数

> 说明：沙箱新增一条测试记忆后执行 tick，`ingested_skipped=1`——该条内容没有命中当前
> 窄抽取规则，属于预期；正向增量抽取由 `test_jkg_lifecycle_ingest.py` 覆盖。

### 3.3 生产只读复核

- 生产 JME `8777` 正常；JKG `enabled=true`、`state=ready`。
- `memory_records=183`，`jkg_nodes=0`、`jkg_edges=0`、`jkg_edge_sources=0`，
  `JKG_INIT` 任务数 0。
- 本任务没有对生产库执行任何写入，也没有创建生产建图任务。

### 3.4 生产部署与建图（2026-11-21 执行）

- 已将 `9e1520a` 部署到生产 `8777`；部署前备份 `jme-before-int05.db`，
  SHA-256 `644427263F693122A00BF97E01AB1922C2EB276A37D584FEA0F923C9EEBCD180`。
- 生产任务 `jkg-init-554c1a7bb33f4f53a11a613bfd69de0f`：171 条扫描，6 条产出，
  165 条跳过，11 条治理过滤，0 失败，新增 **12 节点 / 6 关系 / 6 来源**。
- 部署后权威记忆仍为 183 条、审计 468 条；JMR `governance_active=false`、PENDING 0。
- 详细记录见 `deliverables/reports/JKG-INT-05-PRODUCTION-ROLLOUT-01-REPORT.md`。

## 4. 数据质量

当前规则集是“窄规则 + 保守匹配”，沙箱 171 条中只有 6 条产出事实：

- 12 个实体、6 条关系；节点名部分偏句子化（来自长记忆中的实体边界）。
- 165 条跳过；11 条被治理过滤（凭据/个人敏感/注入等）。
- `attributes_supported=false`：v1 只做实体与关系，不做属性/历史有效区间。
- 没有外部 LLM / Embedding；全部规则在本地执行。

这意味着生产 183 条记忆首次建图大概率也只会得到十几到几十个节点，而不是“满图”。
若产品期望更丰富的图谱，下一阶段应单独做 **JKG-EXTRACTION-02 规则扩展/质量评估**，
不应在本任务中放宽敏感过滤或引入外部模型。

## 5. P0–P3

### P0（本任务必须满足，已满足）

- 幂等：重复全量/重复 tick 不产生重复节点/边/来源。
- 断点续跑：任务中途停止后从游标继续，不重复扫描。
- 遗忘不复活：`DELETED`/`MERGED`/过期记忆不写图。
- 敏感不入图：JMR + 个人敏感过滤，失败/日志不泄露正文。
- 无遗漏窗口：`snapshot_at` + 游标回退 + tick 排空。
- 与 INT-04 闭环：生命周期增量抽取和初始化收尾使用同一抽取器。
- 不新增 DDL / 不改 schema v6 / 不写权威表。

### P1（需要运营/后续任务关注）

1. **规则覆盖率低**：171 条只有 6 条产出事实；生产用户可能觉得“图还是空的”。
2. **无租约**：单进程 `threading.Lock`；进程崩溃后 RUNNING 任务会阻塞新的初始化，
   直到人工 pause/cancel/retry。多 worker 部署不在保护范围。
3. **失败上限**：失败明细最多 100 条、可重试 memory id 最多 1000 条；超出部分只计入
   `failed_total`，不会自动重试。
4. **属性与历史区间未支持**：`valid_from` / `valid_to`、属性节点为 v1 非目标。
5. **`POST /sync/tick` 行为变化**：开启 JKG 后，tick 会真正写派生图；这是 INT-05 的
   预期行为，但运维需要知道它不再是纯维护调用。

### P2（可接受但应记录）

1. **60 秒重叠窗口**：若同一 60 秒内审计行超过一页（200 条），游标可能回退；收尾最多
   100 轮，最坏结果是任务 FAILED 而不是挂起。建议后续单独修 INT-04 游标推进。
2. **取消无二次确认**：误触取消后任务不可恢复，只能重新创建。
3. **App 关闭后任务停在 RUNNING**：重新打开页面显示“继续”，需要用户手动点击；
   没有后台常驻 worker。
4. **真机 UI 未验证**：Jest 使用 mock store；尚未在 iPhone 上验证布局和滚动。
5. **客户端未对运行中的真实后端做联调**：映射依据后端 schema 与 live API 响应核对；
   沙箱 API 已用 PowerShell 验证，但 UI 与真实 store 的组合未在真机跑过。

### P3（清理/文档）

- 沙箱副本已被测试写入（184 条记忆、17 节点、10 关系、11 来源、6 个 init 任务）；
  它是 `jme-backups` 下 gitignored 的副本，不影响生产。
- 沙箱 8778 服务已停止；生产 8777 未重启。
- `docs/03-功能模块/JKG/JKG-INT-03-API.md` 已追加 INT-05 端点说明。
- 已提交并推送：`9e1520a`（代码/测试/API 文档）与 `302902e`（本报告），见 §7。

## 6. 真机手动测试清单

1. iPhone 打开 Expo Go，进入设置 → 隐私与数据 → 知识图谱，或深链
   `exp://192.168.1.4:8081/--/jkg`。
2. 确认页面显示“从历史记忆建图”，预览的“可建图记忆数”为 171（生产为 183）。
3. 点“开始建图”，观察进度从 0% 到 100%；中途点“暂停”，确认进度停住；点“继续”恢复。
4. 完成后再看概览：节点/关系/来源数应增加；节点页可看到实体，关系页可看到来源。
5. 对一个 COMPLETED 且有失败的任务点“重试失败项”，确认创建新 retry 任务并可继续。
6. 在记忆页遗忘一条已有图来源的记忆，回到知识图谱执行一次同步/等待 tick，
   确认对应关系变为无效，且不会重新出现。
7. 新建一条符合规则的记忆（如“某项目由某人负责”），执行 tick，确认增量节点/关系出现。
8. 新建一条敏感/凭据记忆，确认不会进入图，也不会在失败列表泄露正文。
9. 建图中途强制关闭 App，重开页面应显示“继续”；确认不会自动重复发请求。
10. 检查 JME 日志：只应出现 memory id、状态和稳定错误码，不应出现记忆正文或 token。

## 7. 文件与 Git

本任务新增/修改（不含本任务之外的既有未提交改动）：

- 后端：`jme/app/jkg/ingestor.py`、`matching.py`、`initializer.py`、`lifecycle.py`、
  `service.py`、`errors.py`、`api/routes/jkg.py`、`schemas/jkg.py`、`container.py`、
  `governance/task_registry.py`、`governance/projection.py`、`jkg/repository.py`、
  `jkg/extraction.py`
- 后端测试：`test_jkg_ingestor.py`、`test_jkg_matching.py`、`test_jkg_task_registry.py`、
  `test_jkg_initializer.py`、`test_jkg_lifecycle_ingest.py`、`test_jkg_init_lifecycle.py`、
  `test_jkg_init_api.py`、`test_jkg_extraction_governance.py`、`test_jkg_projection_scan.py`
  及对 `test_jkg_api.py` / `test_jkg_sync_api.py` 的更新
- 前端：`src/types/jkg.ts`、`src/services/jkg/jkgClient.ts`、`src/stores/jkgStore.ts`、
  `src/features/jkg/JkgInitializerSection.tsx`、`src/features/jkg/JkgWorkspace.tsx`
- 前端测试：`tests/unit/jkgClient.test.ts`、`jkgStore.test.ts`、`jkgWorkspace.test.tsx`
- 文档：`docs/03-功能模块/JKG/JKG-INT-03-API.md`、本报告

Git：代码、测试与 API 文档已提交为 `9e1520a`
（`feat(jkg): add historical memory ingestion and lifecycle closure`，35 个文件）。
工作区里原本未提交、但被同一 API 路由引用的 JKG read-service 增量
（`query.py`、`repository.py` 的 status 过滤、部分路由/测试）一并纳入该提交，
否则 `/init` 路由在干净检出中无法工作。提交未包含无关的 docs/status 文件，并已 push。
本报告单独提交并推送；本次交付的提交为 `9e1520a`（代码/测试/API 文档）与
`302902e`（本报告）。远端 `origin/main` 已与本地 HEAD 对齐。
