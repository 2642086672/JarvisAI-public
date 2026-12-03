# JKG-INT-02 · Read Service Integration 报告

> 上游基线：`main` @ `99b4143`（= origin/main）。JKG-INT-01/02/03/04 已在上游。
> 本报告严格区分两类内容：**已有实现（上游 99b4143）** 与 **本轮新增**。
> 本轮**未 commit、未 push**。

## 1. 修改文件清单（绝对路径）

本轮修改（已有文件）：

- `D:\JarvisAI\jme\app\jkg\query.py`
- `D:\JarvisAI\jme\app\jkg\repository.py`
- `D:\JarvisAI\jme\app\schemas\jkg.py`
- `D:\JarvisAI\jme\app\api\routes\jkg.py`
- `D:\JarvisAI\jme\tests\test_jkg_api.py`
- `D:\JarvisAI\docs\03-功能模块\JKG\JKG-INT-03-API.md`
- `D:\JarvisAI\docs\03-功能模块\JKG\JKG-INT-00-Integration-Design.md`
- `D:\JarvisAI\docs\03-功能模块\JKG\JKG-CORE-01-Core-Design-and-Migration-Plan.md`

本轮新增（未跟踪）：

- `D:\JarvisAI\jme\tests\test_jkg_read_service.py`
- `D:\JarvisAI\docs\04-开发记录\JKG\JKG-INT-02-Read-Service-Integration-Report.md`（本文件）

## 2. 每文件内容

| 文件 | 上游已有 | 本轮新增 |
|---|---|---|
| `app/jkg/query.py` | `JkgQueryService`：`get_node` / `list_nodes` / `list_edges`（valid-only 扫描有 `MAX_SCAN`）/ `neighbors` / `integrity_report` | 常量 `MAX_TRAVERSAL_HOPS=3`、`MAX_TRAVERSAL_NODES=100`、`MAX_TRAVERSAL_EDGES=1000`、默认值、`MAX_TRAVERSAL_SCAN=5000`、`NODE_STATUS_VALUES`；`list_nodes(status=...)` 校验；`traverse_nodes(...)` 有界 BFS；模块 docstring 改为说明唯一多跳入口 |
| `app/jkg/repository.py` | `list_nodes` 的 entity_type / 关键字条件 | `list_nodes(status=...)` 精确匹配条件（3 行） |
| `app/schemas/jkg.py` | 全部既有模型 | `JkgNodeStatus`；`JkgNodeListQuery.status`；`JkgTraverseQuery`、`JkgTraversalNodeItem`、`JkgTraversalLimits`、`JkgTraversalResponse`（均 `extra="forbid"`）；`__all__` 同步 |
| `app/api/routes/jkg.py` | 11 条路由（INT-03 + INT-04） | `GET /nodes` 增 `status` 参数；新增 `GET /nodes/{node_id}/traverse`，节点/边先经 `sanitize_node_payload` / `sanitize_edge_payload` 再入模型，返回 `DataEnvelope[JkgTraversalResponse]` |
| `tests/test_jkg_api.py` | INT-03 / INT-04 HTTP 套件 | 7 个新 HTTP 用例（状态过滤、遍历信封、404、截断、失效边、凭据脱敏、无正文）；`traverse` 路径加入 disabled / schema_not_ready / 401 参数化矩阵、路由清单、OpenAPI 清单；`status` 与遍历越界共 9 个 422 用例 |
| `tests/test_jkg_read_service.py` | — | 新文件，收集 53 个用例（服务层 + 治理 + 只读 + 禁用/缺表） |
| `docs/03…/JKG-INT-03-API.md` | INT-03 / INT-04 API 文档 | 新增 §6：`status` 参数、traverse 参数/默认值/硬上限/返回结构/截断/失效处理/来源只到 id·状态·有效性 |
| `docs/03…/JKG-INT-00-Integration-Design.md` | 「不做多跳」原文 | 追加「修订（JKG-INT-02）」说明，原文保留 |
| `docs/03…/JKG-CORE-01-Core-Design-and-Migration-Plan.md` | 「不提供 depth 参数」原文 | 追加「修订（JKG-INT-02）」说明，原文保留 |

## 3. B-1 / B-2 / B-3 核验结果

- **B-1（敏感凭据漏判）**：已核验。`jme/app/jmr/sensitive.py:187-200` 的 `_classify` 合并了 `classify_candidate` 的容错凭据类别（`password_cn_tolerant` 等），修复存在。本轮未改动。
- **B-2**：按主 Agent 结论「如实记录、不强行接线」处理，本轮未改动，也未重新核验其细节。
- **B-3（来源有效性标注）**：按主 Agent 结论已实现且有测试，本轮未改动；其测试随全量套件通过（见第 7 节），但本轮未单独复核实现细节。

## 4. 修复 / 新增内容

**A. 节点状态过滤（新增）**
- `GET /api/v1/jkg/nodes?status=ACTIVE|INVALID`，可选，精确匹配节点自身 `status`。
- 服务层非法值抛 `ValidationError`；路由层非法值由 FastAPI 返回 `422 validation_error`。
- `entity_type` / `q` / 分页 / `total` 语义未变。

**B. 有界多跳遍历（新增，只读）**
- `JkgQueryService.traverse_nodes(node_id, hops=1, direction="both", predicate=None, valid_only=True, max_nodes=50, max_edges=200)`。
- 根不存在 → `NotFoundError`；参数越界 / 非法方向 / 非法关系 / 空 id → `ValidationError`；`bool` 不作为整数接受。
- BFS：根为第 0 跳；每节点只返回一次，取最先到达（最小）跳数；`visited` 防环。
- 每层边按仓库既有 `recorded_at, edge_id` 排序，结果确定（有测试验证两次调用相等）。
- 硬闸：`max_nodes` 含根；达到上限且还有本应加入的项时立即停止并置 `truncated=True`；恰好装满不算截断。
- 扫描有界：每次 `repo.list_edges` 的 `limit` ≤ `_SCAN_PAGE_SIZE`；每节点累计读取 ≤ `MAX_SCAN`；全遍历累计读取 ≤ `MAX_TRAVERSAL_SCAN`；任一预算耗尽且仍有候选 → `truncated=True`。
- 不变式：每条返回的边两端都在 `nodes` 中；无端点的边被跳过，不会出现悬空边。
- 节点不隐藏：来源被遗忘的节点仍返回，`source_memory_status` / `source_memory_valid` 标注。
- 边：`valid_only=True` 时无效边既不扩展也不返回；`valid_only=False` 时返回并标注 `is_valid=false`。边载荷 `include_sources=False`，无 `sources` 明细。
- 读时遗忘：只改权威表状态、不经生命周期同步，结果立即反映（有测试）。
- 路由：`GET /nodes/{node_id}/traverse`，`hops` 1..3、`max_nodes` 1..100、`max_edges` 1..1000，默认值与服务一致；所有节点与边先过 `sanitize_*`；`DataEnvelope[JkgTraversalResponse]`。
- 禁用 / 缺表：经 `container.jkg_query_service` 抛出 `JkgDisabledError` / `JkgSchemaNotReadyError` → 503，与其他数据端点一致；不建表。

## 5. 新增测试

- `tests/test_jkg_read_service.py`：**53** 个收集用例（含参数化展开）。覆盖：节点获取/不存在、类型过滤、状态过滤（精确、组合、非法值）、分页与越界页、空图、limit 边界；遍历的零边孤立根、一跳、逐层多跳、hops 边界（0/4/-1/True）、max_nodes/max_edges 边界与非法值、方向、关系过滤、未知关系、环与二节点回边不重复、`max_nodes`/`max_edges` 截断与恰好装满、扫描预算截断、默认上限、无效边默认隐藏与 `valid_only=false`、读时遗忘、节点遗忘标注、多来源边、序列化字段、确定性、只读（前后 COUNT 不变）、响应不含记忆正文、治理脱敏（凭据标签 `[REDACTED]`、普通标签保持 PUBLIC）、禁用态与缺表态不建表。
- `tests/test_jkg_api.py`：新增 7 个 HTTP 用例（见第 2 节）；参数化矩阵、路由清单、OpenAPI 清单、401 清单均纳入 `traverse`；9 个新的 422 越界用例。
- 夹具沿用 `tests/_fixtures/jkg_schema_factory.create_jkg_schema`，未触达真实库。

## 6. 测试命令

迭代（四个整改套件是 P0 门禁放行所需，不可裁剪）：

```
.venv\Scripts\python.exe -m pytest tests/test_jkg_read_service.py tests/test_jkg_api.py tests/test_startup_safety.py tests/test_p0_remediation_gate.py tests/test_p0_remediation_r2.py tests/test_p0_remediation_r3.py tests/test_p0_remediation_r4.py -p no:cacheprovider -q
```

全量：

```
.venv\Scripts\python.exe -m pytest -p no:cacheprovider -q
```

## 7. 结果（原始输出摘录）

迭代套件（最终一次）：

```
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=214 executed=214 passed=214 failed=0 skipped=0 collect_only=False
```

门禁行：`[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=214 filters=none collect_only=False ok=True`

全量（最终一次，`-rs`）：

```
[P0-03A GATE(plugin)] RESULT collected=2019 executed=2019 passed=2018 failed=0 skipped=1 collect_only=False
[P0-03A GATE(plugin)] FAIL execution reconciliation
SKIPPED [1] tests\test_embedding.py:60: Fastembed model not locally cached or unavailable
EXIT=2
```

**全量未通过门禁。** 原因是 P0 门禁的「执行对账」禁止任何跳过（`skipped` 必须为 0）。唯一的跳过来自 `tests/test_embedding.py:60`，原因是本机没有缓存 Fastembed 模型。该文件未被本轮修改，此跳过与本次改动无关，但它在本机导致全量 exit 2。**全量不能算「通过」，请按此如实记录。** 所有 2018 个执行用例均通过，0 失败。

## 8. 数据库是否修改

否。本轮没有对真实 `jme.db` 做任何操作，没有安装 Schema，没有执行迁移。所有测试只用会话临时库与测试工厂装表。遍历与列表路径只有读取，`test_traverse_and_list_never_write_to_the_database` 用前后 COUNT 验证。

## 9. Schema 是否修改

否。Schema v6、migrations、`conftest.py`、`P0_ALLOWLIST`、`container.py`、`adapter.py`、`lifecycle.py`、`schema.py`、`models.py`、`governance/projection.py` 均未改动。

## 10. 未解决问题

1. **全量门禁因本机模型缓存缺失而 exit 2**（`test_embedding.py:60` 跳过）。需要在缓存了 Fastembed 模型的环境，或由负责人决定是否允许该跳过，才能让门禁放行。本轮未修改门禁或测试。
2. 遍历的 `MAX_TRAVERSAL_SCAN=5000` 是本轮为「跨跳总扫描预算」引入的新常量，取值未经性能基准，需要后续用真实数据校准。
3. 遍历在被截断时不返回「截断发生在哪一跳」的信息，只返回总体 `truncated`。若 UI 需要，属于后续接口扩展。
4. B-2、B-3 未在本轮重新核验实现细节（仅依据主 Agent 结论与随套件通过的测试）。

## 11. Git 状态

`git status --short`（与本任务相关部分；工作区中另有其他任务的未提交文档修改，本轮未触碰）：

```
 M docs/03-功能模块/JKG/JKG-CORE-01-Core-Design-and-Migration-Plan.md
 M docs/03-功能模块/JKG/JKG-INT-00-Integration-Design.md
 M docs/03-功能模块/JKG/JKG-INT-03-API.md
 M jme/app/api/routes/jkg.py
 M jme/app/jkg/query.py
 M jme/app/jkg/repository.py
 M jme/app/schemas/jkg.py
 M jme/tests/test_jkg_api.py
?? jme/tests/test_jkg_read_service.py
```

本报告文件 `docs/04-开发记录/JKG/JKG-INT-02-Read-Service-Integration-Report.md` 为新增未跟踪文件。

行尾：上述代码与测试文件均已规范为 CRLF（每个 LF 前都有 CR，已按字节核验）。

## 12. 未 commit、未 push

本轮**未执行** `git add`、`commit`、`push`、`reset`、`clean`、`checkout`。所有改动留在工作区，等待主 Agent 验收。
