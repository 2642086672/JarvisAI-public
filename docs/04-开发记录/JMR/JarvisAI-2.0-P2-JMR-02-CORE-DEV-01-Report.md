# JarvisAI 2.0 · P2 · JMR-02-CORE-DEV-01 · JMR-02 核心 Python 模块实现报告

## 1. 任务目标

在既有权威架构与冻结规格范围内，实现 JMR-02 的**核心 Python 模块**（只读查询门面 + 响应契约），为后续 HTTP API 与 Container 装配提供稳定基础。

**本轮不包含**：HTTP 路由、`routes/__init__.py` / `main.py` / `container.py` 装配、AP-01 / AP-14 相关任何启用动作、测试文件（T 所有权）。

**结论性声明**：本轮**不宣称 JMR-02 整体完成**，不宣称十个 HTTP 端点已交付，不宣称 JMR-01 验收通过。

## 2. 负责人授权依据

- 负责人明确决定：**跳过 JMR-01 阶段 A/B，直接启动 JMR-02 开发**。
- 该决定覆盖"JMR-02 必须等待 JMR-01 验收通过"的项目顺序约束。
- 按负责人要求：**JMR-01 状态记录为 `SKIPPED / NOT VERIFIED`，不得记录为 PASS**。本报告遵守此口径。
- 负责人未批准 AP-01、AP-14 或其他未批准事项；本轮未启用任何这些事项。
- 不解除 JMR 全局安全约束（§5 全局安全禁令全部保留）。

**JMR-01 当前状态**：`SKIPPED / NOT VERIFIED`（沿用 JMR-01 报告 BLOCKED/CONDITIONAL 历史结论，本轮不予改写，也不宣称通过）。

## 3. 实际执行内容

1. 阅读权威设计与任务拆解（`deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md` Part II `JMR-02` 条目 `:966-1000`；契约段 `:687-696`）。
2. 核对既有 JMR 核心库（`jme/app/jmr/` 8 文件）的公开接口与派生表读写路径，确认：
   - `DerivedStore` 只映射三张派生表（`store.py:1-12`）；
   - `metadata_json` 的 `rule / source_memory_ids / lineage / task_id / run_id` 键契约已存在（`provenance.py:20-60`）；
   - 治理激活探测函数 `app/p1_gate.py:113 is_active()` 已存在。
3. 新增两个模块（见 §4）。
4. 对新增模块做语法检查与导入检查；在**临时目录独立 SQLite 库**中做查询路径冒烟（见 §6）。

## 4. 新增及修改文件

| 文件 | 类别 | 行为 |
|---|---|---|
| `jme/app/jmr/query.py` | **新增** | 只读查询门面 `JMRQueryService`：状态、提案分页、单条详情、冲突列表；P1 表缺失时抛 `JMRUnavailableError(code="p1_schema_missing")` |
| `jme/app/schemas/jmr.py` | **新增** | 响应契约 Pydantic 模型：`ProposalItem` / `ProposalDetail` / `ProposalPage` / `JMRStatusResponse`；值域常量 `RULE_VALUES` / `STATUS_VALUES` / `CLAIM_TYPE_VALUES` |

**未修改任何既有文件**。以下文件本轮未触碰（mtime 早于本轮，见 §13）：

- `jme/app/api/routes/__init__.py`、`jme/app/main.py`、`jme/app/container.py`（AP-01 禁区）
- `jme/app/governance/*`、`jme/app/p1_gate.py`（P1 核心禁区）
- `jme/tests/*`、`jme/pytest.ini`、`jme/p0_gate_*`、`jme/scripts/run_tests.py`（门禁与 T 所有权）
- `jme/app/jmr/service.py`、`store.py`、`config.py`、`__init__.py`、`detectors.py`、`provenance.py`、`records.py`、`errors.py`（核心库既有文件，本轮不改）
- `docs/JarvisAI-2.0-Authority-Spec.md`、历史 v1.2 冻结版

## 5. 核心接口和实现说明

### 5.1 `JMRQueryService`（`jme/app/jmr/query.py`）

| 方法 | 行为 | 失败模式 |
|---|---|---|
| `status() -> JMRStatus` | 返回 `governance_active`（取自 `p1_gate.is_active()`）、`p1_schema_installed`、`p1_tables_present`、`algorithm_version`、`llm_online=False`（首期恒假） | 不抛异常；缺表写入 `notes=["p1_schema_missing"]` |
| `list_proposals(rule, status, page, page_size)` | 只读三张派生表，经 `rule_of` 过滤，按 `(created_at, proposal_id)` 排序后分页 | `p1_schema_missing` → `JMRUnavailableError`；非法 rule/status/分页 → `ValueError` |
| `get_proposal(proposal_id)` | 单条详情，含 `before/after_state_json` | `JMRNotFoundError`（不返回假数据） |
| `list_conflicts(conflict_class, page, page_size)` | 只取 `rule=CONFLICT` 且 `status=PENDING` 的行 | 同上；非法 `conflict_class` → `ValueError` |

**实现要点**：

- 只调用 `DerivedStore.list_derived()`（只读 SELECT），不调用 `upsert_*` / `void_derived`。
- 不 import `review_summary` / `resolve_correction` / `confirm_merge`（已用 grep 核验，见 §6）。
- `normalise_proposal` 只做字段投影，缺失字段输出**显式空值**（`""` / `[]` / `None`），不编造数值。
- `review` 字段在首期只回显 `metadata_json.review`，若缺失则以 `{"status": <row.status>}` 呈现，不伪造审核主体。

### 5.2 响应契约（`jme/app/schemas/jmr.py`）

- 纯数据形状，**未注册任何路由**。
- `ProposalPage.page_size` 限定 `1..100`，与查询服务的分页上限一致。

### 5.3 治理缺失行为

- `JMRQueryService` 的**只读路径不依赖治理激活**：治理未激活时，只读查询照常工作，`status().governance_active` 如实为 `False`。
- 写路径本轮不存在（无 review / 无 write），因此不存在"治理缺失时假成功写入"的风险点。
- 治理缺失对**写入**的约束留待 JMR-03（审核桥接）实现，本轮已在报告中登记（§10）。

## 6. 静态检查及验证结果

| 检查 | 命令 / 方法 | 结果 |
|---|---|---|
| 语法（AST） | `python -c "ast.parse(...)"` 对两个新文件 | `AST_OK` |
| 编译 | `.venv/Scripts/python.exe -m py_compile app/jmr/query.py` | `COMPILE_OK` |
| 导入 | `import app.jmr.query` | `IMPORT_OK`，常量值正确 |
| 禁止写表扫描 | `grep INSERT/UPDATE/DELETE memory_records|memory_candidates` 于新增文件 | `NO_PROTECTED_WRITES` |
| 禁止调用扫描 | `grep review_summary|resolve_correction|confirm_merge` | `NO_FORBIDDEN_CALLS` |
| 临时库冒烟 | 临时目录独立 SQLite（见下） | 通过，见下 |

**临时库冒烟（一次性脚本，不写入仓库）**：

- 在 `tempfile.mkdtemp` 目录下新建 SQLite 库，仅创建派生表与 `memory_records` 的最小结构，插入 2 条派生行与 2 条原始行；
- 结果：
  - `STATUS gov=False p1=False llm=False notes=['p1_schema_missing']`
  - `P1_MISSING_CODE p1_schema_missing`
  - `STATUS_NOTE_OK True`
  - `RECORDS_UNCHANGED True count 2`（运行前后 `memory_records` 内容完全一致）

**未通过 `schema_factory` 建库的原因**：`schema_factory._assert_temp_db` 依赖 pytest 会话中的 `conftest` 白名单，脚本层直接调用会以 `ModuleNotFoundError: No module named 'conftest'` 失败。这是**正确的保护行为**，本轮未绕过，改用原生 SQLite 建最小结构。`initialize_database` 亦被 `MigrationBlocked` 阻断（`migrations.py:770-772`）。

**本冒烟不构成**：JMR 功能验收、十四条标准验证、门禁验证、JMR 测试套件通过。

## 7. 测试执行情况

- **未运行** `pytest`、`scripts/run_tests.py`、`--collect-only`、`--trace-config`、任何 JMR 专项测试。
- 未新增或修改任何测试文件（T 所有权）。
- 上述 §6 临时库冒烟为一次性脚本，属静态/路径级检查，不属于测试套件。

## 8. 数据库访问情况

- **未访问生产数据库**：未打开 `jme/data/jme.db`、`-shm`、`-wal`；未对其计算哈希；未执行 SQL。
- 冒烟使用的临时库位于系统临时目录，与生产路径无关，结束后未保留任何内容。
- 未执行迁移、schema 安装、`install_p1_schema`。
- 未创建任何新表、列、索引或 DDL。

## 9. 原始记忆写入情况

- **零原始记忆写入**：新增模块不含任何 `INSERT / UPDATE / DELETE` 到 `memory_records` 或 `memory_candidates`（§6 扫描）。
- 冒烟前后 `memory_records` 内容比对一致（`RECORDS_UNCHANGED True`）。
- 未调用 `review_summary` / `resolve_correction` / `confirm_merge`。
- 未写入派生表（本轮只读）。

## 10. AP-01、AP-14 遗留事项

| 事项 | 本轮状态 | 说明 |
|---|---|---|
| **AP-01**（新增 `/api/v1/jmr/*` 路由） | **未批准，未执行** | 不新增路由；不修改 `routes/__init__.py`、`main.py`；**不宣称十个端点已交付**。响应契约已就绪，等待 AP-01 批准后由 JMR-02 HTTP 任务承接 |
| **AP-14**（`p1_tasks` 安装与治理开关默认策略） | **未批准，未执行** | 不调用 `install_p1_schema`；不修改 `p1.governance_enabled`；不修改 `container.py`；生产不启用 |
| AP-02 / AP-06 / AP-07 / AP-08 等 | 未涉及 | 本轮未触碰 |

## 11. 未完成事项

| # | 事项 | 原因 | 归属 |
|---|---|---|---|
| 1 | HTTP 路由（10 条端点） | AP-01 未批准 | 待 AP-01 |
| 2 | `container.py` 懒加载装配 | AP-01 / 本任务暂缓 | 待 AP-01 |
| 3 | `GET /status` 的 `breaker_tripped`、日/月用量快照 | 依赖调度与成本维度（JMR-05 / JMR-06），未实现 | 后续任务 |
| 4 | 审核桥接 `POST /proposals/{id}/review` | AP-06 未批准；JMR-03 | 后续任务 |
| 5 | `conflict_class` 元数据 | 当前 `service.py` 写 CONFLICT 时**未写入** `conflict_class`（见 §12 缺口 G-1），`list_conflicts` 的分类过滤只能返回空 | 核心库缺口，需单独批次 |
| 6 | `claim_type` / `sensitivity` / `review` / `expires_at` 元数据 | 依赖 JMR-04 / JMR-07，当前核心库未写入，本轮只回显空值 | JMR-04 / JMR-07 |
| 7 | 测试 `test_jmr_api.py` / 查询测试 | T 所有权，本轮不写 | 测试 Agent |
| 8 | 十四条标准动态验收 | JMR-01 未执行（SKIPPED / NOT VERIFIED） | 待负责人裁定 |
| 9 | 治理缺失下的写入明确错误 | 本轮无写路径，尚未出现 | JMR-03 |

## 12. 风险和兼容性分析

### 12.1 新增风险与缺口

| 编号 | 风险 / 缺口 | 事实依据 | 影响 | 控制 | 状态 |
|---|---|---|---|---|---|
| G-1 | `service.py` 写 CONFLICT 时未写入 `conflict_class` | `jme/app/jmr/service.py:436-449` 的 `meta(...)` 仅含 `confidence` | `GET /conflicts?conflict_class=` 分类过滤无数据 | 查询层如实返回空，不伪造分类 | 登记，待核心库批次修订（需单独批准） |
| G-2 | `claim_type` / `sensitivity` / `review` / `expires_at` 未由核心库写入 | `service.py` 与 `provenance.py` 无对应键 | 响应字段为空值 | 显式空值，不编造 | 登记，归 JMR-04 / JMR-07 |
| G-3 | 查询层直接读取派生表的 `metadata_json`，解析失败时降级为空 | `query.py:_as_dict` | 损坏元数据不会导致 500，但会丢失来源字段 | 来源字段为空时调用方可见 | 登记 |
| G-4 | 只读路径不做"来源二次校验" | JMR-04 §10 ① 要求审批期重查源记忆 | 展示的 `source_memory_ids` 是存储值，未重新反查 | 本轮只读展示，不作为审批依据 | 登记，归 JMR-03 |
| G-5 | `JMRQueryService` 未挂入 `Container` | AP-01 暂缓 | 当前只能进程内调用 | 无 HTTP 暴露面 | 登记 |

### 12.2 兼容性

- 未改动任何既有函数签名、键名、默认值，与历史 v1.2 冻结契约（§5）兼容。
- 未新增表 / 列 / 索引，与 D-2（零 DDL）一致。
- 未改变 `DerivedStore` 的写入语义。
- `llm_online` 首期恒 `False`，与设计 §6 一致，未引入任何在线模型调用。

### 12.3 安全边界

- 只读查询，无外部网络调用，无模型调用。
- 错误信息只含固定码与固定描述，不回传原始记忆正文（`JMRUnavailableError` 消息不含内容）。
- 未引入新运行时、消息队列或新依赖。

## 13. Git 工作区变化

**本轮新增（mtime 2026-11-13 13:57 起）**：

- `jme/app/jmr/query.py`（新增，未跟踪）
- `jme/app/schemas/jmr.py`（新增，未跟踪）
- 本报告 `deliverables/reports/JarvisAI-2.0-P2-JMR-02-CORE-DEV-01-Report.md`（新增，未跟踪）

**本轮 13:50 之后的其他文件变化**：无（`find -newermt '2026-11-13 13:50:00'` 仅输出上述两个文件）。

**禁止范围文件 mtime 核验**（均早于本轮）：

| 文件 | mtime |
|---|---|
| `jme/app/jmr/service.py` | 2026-11-13 00:00:36 |
| `jme/app/container.py` | 2026-11-12 21:30:49 |
| `jme/app/main.py` | 2026-11-12 21:51:46 |
| `jme/app/api/routes/__init__.py` | 2026-11-12 21:31:28 |
| `jme/pytest.ini` | 2026-11-12 21:57:10 |
| `jme/tests/conftest.py` | 2026-11-12 18:01:38 |

**工作区计数**：`git status --short` 总数 **239**（上轮为 237，增量为本轮新增的 `query.py`、`schemas/jmr.py`）。

**既有未提交内容**：`git status` 中大量 ` M` / `??` 条目（如 `container.py`、`main.py`、`governance/`、`p1_gate.py`、`tests/*`）为本轮之前即存在的未提交状态，本轮**未清理、未暂存、未提交、未覆盖**。

**未执行任何 Git 写操作**（无 `add / commit / reset / checkout / stash / clean`）。

**冻结文件哈希（未改动）**：

| 文件 | SHA-256 |
|---|---|
| `docs/JarvisAI-2.0-Authority-Spec.md` | `067ccc3b3e3e6488ff5ef49b99127f87e62a8ebf64fc7394c0f2a87644ee5694` |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md` | `300ce12ba28c2e410f772ac30d76c6760472a97bf0632c45e5b86051a559a01a` |
| `jme/app/jmr/service.py` | `845e15e705159bcc2f67b393e2a9ac5e9bea7062196c76a33d8372255003d69a` |
| `jme/app/jmr/store.py` | `e958eb6808477c2463147d50fcd7b8419f78576ae6049ecd94b39eaf769ab35a` |
| `jme/app/jmr/detectors.py` | `2cc7aac162a56263bc072407ce26b28c65f7e58aaae6ba1dad8a97851f900e00` |

## 14. 最终结论

**结论：CONDITIONAL（核心模块首版已落盘，JMR-02 整体未完成）**

- **已完成**：只读查询门面 `JMRQueryService` 与响应契约 `schemas/jmr.py`；静态检查通过；临时库冒烟通过；零原始记忆写入；未触碰禁止范围。
- **未完成**：HTTP 路由（AP-01）、Container 装配（AP-01）、`conflict_class` 等元数据写入（G-1 / G-2，核心库缺口）、测试套件（T 所有权）、治理缺失下的写入错误（JMR-03）。
- **条件**：HTTP 与装配须待 AP-01 书面批准；核心库元数据缺口须单独批次批准。

**不代表**：JMR-02 整体完成；十个 HTTP 端点已交付；JMR-01 验收通过；门禁通过；功能、安全或数据完整性通过。

## 15. 停止声明

- 本轮核心模块已实现并停止。
- **未**继续 HTTP 路由注册、Container 装配、AP-01、AP-14 或其他后续模块。
- **未**运行测试套件，**未**修改测试文件。
- **未**访问生产数据库。
- 等待负责人与架构审查确认下一步任务（建议：批准 AP-01 后做 HTTP 承载；另行批准 G-1 核心库元数据补写）。
