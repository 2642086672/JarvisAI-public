# JarvisAI 2.0 · P2 · JMR-02-CORE-REVIEW-01 · JMR-02 核心模块独立代码审查报告

## 1. 任务目标及授权依据

**目标**：对 JMR-02-CORE-DEV-01 新增的两个 Python 模块进行独立代码审查，验证其是否真正符合既有架构、数据契约与安全要求。不采信上一轮报告的自我评价。

**授权依据**：负责人任务书 `JMR-02-CORE-REVIEW-01`，任务性质为独立代码审查、只读。

**审查对象**：

1. `jme/app/jmr/query.py`
2. `jme/app/schemas/jmr.py`

**本轮不承担**：开发、修复、功能扩展，不修改任何项目文件。

## 2. 审查对象及 SHA-256

| 文件 | 大小 | mtime | SHA-256 |
|---|---|---|---|
| `jme/app/jmr/query.py` | 8265 B | 2026-11-13 13:57:03 | `d9bd0e3cbc1441b0655fa9e0bef261b9ae78fa76579c2f05f8153e36871843cc` |
| `jme/app/schemas/jmr.py` | 1581 B | 2026-11-13 13:57:30 | `d660fa896241b93914b8c069884e72b3b54bb6ae28da0eddf1a7df47b131c85a` |

审查开始与结束两次哈希一致，审查期间未被修改。

**对照的依赖文件（只读）**：`jme/app/jmr/store.py`、`jme/app/jmr/service.py`、`jme/app/jmr/provenance.py`、`jme/app/jmr/records.py`、`jme/app/p1_gate.py`、`jme/app/governance/schema.py`、`jme/app/database/migrations.py`、`deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md`。

## 3. 审查方法

1. **源码通读**：`query.py` 全文 225 行、`schemas/jmr.py` 全文 55 行，逐行阅读并附行号。
2. **依赖核对**：对照 `store.py` 的 `list_derived` / `void_derived` SQL、`service.py` 的元数据写入路径、`provenance.py` 的键集合、`migrations.py` 的派生表列定义，确认字段来源。
3. **静态扫描**：SQL 拼接、写语句、禁止函数调用、网络与模型调用、日志与审计调用、Container/路由引用。
4. **行为验证（隔离临时库）**：在系统临时目录中创建独立 SQLite 库，写入覆盖正常、缺失元数据、损坏元数据、VOID、非法参数等场景的派生行，运行查询服务并对比结果。运行前后 `memory_records` 内容摘要一致。
5. **完整性复核**：审查前后两次计算两个审查对象哈希，确认未变化。

**方法局限**（详见 §8）：临时库为手工建表的最小结构，不是 `initialize_database` 或迁移生成的正式结构；未运行正式测试；未做并发与大数据量压测。

## 4. 四个维度的审查结果

### 4.1 查询逻辑

| 编号 | 检查项 | 结果 | 证据 |
|---|---|---|---|
| Q-1 | `status()` 反映治理激活 | **PASS（有条件）** | `query.py:156` 调用 `p1_gate.is_active()`，其实现为 `_ACTIVE is not None and enforce`（`p1_gate.py:113-115`）。进程级全局变量，状态是事实。行为验证 T1：`governance_active=False`，与未激活一致。条件见 F-6：该全局值不随请求隔离，只能反映当前进程，不能代表其他进程。 |
| Q-2 | P1 表缺失误报或降级 | **PASS** | `_require_p1_schema`（`query.py:128-136`）缺表时抛 `JMRUnavailableError`，不返回空成功。`status()` 缺表时 `notes=["p1_schema_missing"]`（`:153-154`）。上一轮冒烟已验证。 |
| Q-3 | 分页遗漏、重复、排序不稳定 | **CONDITIONAL** | 切片 `items[start:start+page_size]`（`:193`、`:221`）逻辑正确，行为验证 T3 无重复。排序键 `(created_at, proposal_id)`（`:181`）是稳定全序，但全量排序后切片，见 P-1。 |
| Q-4 | page / page_size 边界 | **PASS** | `page < 1` 或 `page_size` 不在 `[1,100]` 抛 `ValueError`（`:187-188`、`:211-212`）。行为验证 T10 三个边界均被拒绝。注意 `page` 无上限，超大页返回空列表，不构成错误。 |
| Q-5 | rule / status 筛选 | **PASS** | 非法值拒绝（`:165-168`）。`rule` 通过 `list_derived(rule=)` 按 `metadata_json.rule` 过滤（`store.py:201-216`）。行为验证 T4、T5、T11 正确。 |
| Q-6 | `get_proposal()` 不存在的 ID | **PASS** | 遍历后未命中抛 `JMRNotFoundError`（`:204`），行为验证 T9。不返回假数据。 |
| Q-7 | `list_conflicts()` conflict_class | **CONDITIONAL** | 过滤逻辑正确（`:214-218`）：只取 `rule=CONFLICT` 且 `PENDING`，按 `conflict_class` 二次过滤。行为验证 T8 通过。但核心写入路径不写 `conflict_class`（G-1），生产数据中该过滤永远为空。见 §6。 |
| Q-8 | SQL 注入或不安全动态查询 | **PASS** | 唯一的 f-string SQL 是 `store.py:194` 的 `SELECT * FROM {table}`，`table` 来自硬编码元组（`store.py:186-190`）。用户输入（rule、status、proposal_id、conflict_class、page）均未拼入 SQL：rule/status 先经白名单（`:165-168`），proposal_id 在 Python 内存中比较（`:202`），不进入 SQL。 |
| Q-9 | 跨请求状态污染 | **PASS** | `JMRQueryService` 只持有 `manager`、`config`、`store`（`:122-125`），无可变缓存。`_collect` 每次重新读取（`:169`）。唯一进程级状态是 `p1_gate._ACTIVE`，属治理全局，不由本模块写入。 |
| Q-10 | 不必要的全量读取与性能 | **CONDITIONAL** | 每次调用（`list_proposals`、`get_proposal`、`list_conflicts`）都 `SELECT *` 读取三张派生表全部行（`store.py:194`），无 `LIMIT`。`get_proposal` 为 O(N) 线性查找。见 P-1。 |

### 4.2 数据契约

| 编号 | 检查项 | 结果 | 证据 |
|---|---|---|---|
| D-1 | Pydantic 与权威规格一致 | **CONDITIONAL** | 字段名与设计文档 §7.2 端点契约的 `proposals` 字段大体一致（`schemas/jmr.py:17-34`）。但 `kind` 取值 `SUMMARY / CORRECTION / MERGE`（`query.py:173`）在规格中**不存在**，规格只使用 `rule`（`MERGE / CONFLICT / STATUS_CHANGE / SUMMARY`）。`schemas/jmr.py:12` 定义的 `RULE_VALUES` 未在任何模型字段上约束（`rule: str`，`schemas/jmr.py:20`）。见 D-1 详述。 |
| D-2 | 字段类型、可选性、默认值 | **CONDITIONAL** | `confidence: Optional[float]`（`schemas/jmr.py:28`），缺失时为 None，合理。`claim_type: str = ""`、`sensitivity: str = ""`（`:29-30`）在 `query.py:108-109` 也以 `""` 填充，二者语义上都是"未知"，但 `""` 与"无此字段"无法区分。见 D-2。 |
| D-3 | 空字符串、None、空数组语义混淆 | **CONDITIONAL** | 同一语义（"未记录"）在不同字段使用不同空值：`claim_type=""`、`expires_at=None`、`conflict_class=""`、`source_memory_ids=[]`、`lineage=[]`。调用方无法统一判断。见 D-3。 |
| D-4 | 错误的数据类型转换 | **CONDITIONAL** | `str(row.get("id") or "")`（`query.py:97`）：`id=0` 会被转成 `""`；`confidence` 直接透传（`:107`），数据库若存字符串则不会被转换为 float，Pydantic 层会报错而不是静默。`created_at` 回退到 `detected_at`（`:113`）时语义不同（检测时间 vs 创建时间）。 |
| D-5 | metadata_json 解析失败是否掩盖 | **FAIL（CONFIRMED BUG）** | `_as_dict`（`query.py:73-82`）解析失败返回 `{}`，无日志、无计数。更严重的是 `store.list_derived` 先调用 `rule_of()`（`provenance.py:101-109`），损坏的 JSON 返回 `""`，而 `allowed` 不含空串，**整行被静默过滤**（`store.py:201-202` 逻辑）。行为验证 T6：`c_bad` 行在列表中完全消失，`total` 不计入，审核者无从得知存在损坏记录。 |
| D-6 | review 字段是否伪装成真实审核结果 | **SECURITY RISK** | `query.py:115`：`"review": meta.get("review") or {"status": status}`。`review` 直接透传存储的 `metadata_json.review`，不校验其主体是否为服务端派生。行为验证 T12：存储值 `{"status":"APPROVED","actor":"client-supplied"}` 被原样返回。设计文档 `:665` 要求审核主体服务端派生；只读层没有标注该值的可信来源。另外无 review 时回退为 `{"status": <row.status>}`，当 `row.status=PENDING` 时返回 `{"status":"PENDING"}`，这是真实状态，可接受。 |
| D-7 | claim_type、sensitivity、expires_at 默认值 | **DESIGN GAP** | 三者在核心写入路径均不写入（`service.py` 的 `meta` 调用仅含 `confidence` / `subject` / `before_status` 等，无 `claim_type` / `sensitivity` / `expires_at`，见 §5）。查询层以 `""` / `None` 呈现，**未编造默认值**，这一点正确。但设计 §7.3 要求 `expires_at = created_at + 30 天`，该默认值由 JMR-04 负责，当前缺失属依赖缺口，不是本模块错误。 |
| D-8 | 与既有 JME/JMR 数据结构兼容 | **PASS** | 只读三张派生表，字段名与 `database/migrations.py:233-297` 一致。`memory_summaries` 用 `memory_ids_json`（`query.py:93`）、`memory_merges` 用 `merged_memory_ids_json`（`:93`），回退顺序正确。`memory_corrections` 无 ID 列，依赖 `metadata_json.source_memory_ids`，已在 F-4 讨论。 |

**D-1 详述（`kind` 与 `rule` 的语义混用）**：规格以 `rule` 作为提案分类（设计 §7.2 `rule` 限四词表），`kind` 是本模块自创字段。`query.py:171-175` 把 `memory_corrections` 统一标为 `CORRECTION`，但该表同时承载 `CONFLICT` 与 `STATUS_CHANGE`（`service.py:422` 与 `:453` 分别调用 `upsert_correction`）。因此 `kind="CORRECTION"` 对调用方无区分价值，且与规格的 `rule` 语义重复。这不影响功能，但会在 HTTP 契约落地后造成混淆。

### 4.3 安全边界

| 编号 | 检查项 | 结果 | 证据 |
|---|---|---|---|
| S-1 | 严格只读 | **PASS** | 审查对象内无 `INSERT / UPDATE / DELETE / commit`（grep 为空）。只调用 `store.list_derived`（SELECT）。`store.void_derived` 含 UPDATE，但本模块**不调用**它（已 grep 确认）。 |
| S-2 | 写入 memory_records | **PASS** | 无任何对 `memory_records` 的语句。行为验证 T14：运行前后摘要一致。 |
| S-3 | 写入 memory_candidates | **PASS** | 无对 `memory_candidates` 的引用。 |
| S-4 | 写入派生表 | **PASS** | 只调用 `list_derived`，不调用 `upsert_*` 或 `void_derived`。 |
| S-5 | 调用禁止的审核或合并函数 | **PASS** | 审查对象内无 `review_summary` / `resolve_correction` / `confirm_merge`（grep 为空）。 |
| S-6 | 绕过权限或治理边界 | **PASS（有条件）** | 只读路径不经过 `authorized_operation`，但也不产生任何写入，因此不构成绕过。条件：`governance_active` 只是状态报告，不做授权判断；后续若增加写入，必须走治理（JMR-03）。 |
| S-7 | 泄露原始记忆正文或敏感内容 | **CONDITIONAL** | 查询层返回 `before_state_json` / `after_state_json`（`query.py:111-112`），这些快照由 `service.py:264-277` 的 `_snapshot` 生成。需核实快照是否含正文。另外 `summary` 与 `content` 字段未在 `normalise_proposal` 中出现，因此未直接泄露。`JMRUnavailableError` 消息不含内容。待核实项见 §8。 |
| S-8 | 网络或在线模型调用 | **PASS** | 两文件无 `httpx / requests / openai / urllib / socket` 引用。`llm_online` 恒 `False`（`query.py:57`、`schemas/jmr.py:54`）。 |

### 4.4 架构兼容性

| 编号 | 检查项 | 结果 | 证据 |
|---|---|---|---|
| A-1 | 是否复用 DerivedStore | **PASS** | `query.py:125` 构造 `DerivedStore(manager)`，读取走 `store.list_derived`。 |
| A-2 | 是否破坏既有 JMR 接口 | **PASS** | 未修改 `service.py` / `store.py` / `config.py` / `__init__.py`（mtime 早于本轮，哈希与 JMR-02-DEV-01 报告一致）。 |
| A-3 | 是否引入重复数据访问层 | **CONDITIONAL** | `query.py:128-146` 的 `_p1_tables_present` 直接执行 `sqlite_master` 查询，与 `governance/schema.py:88-115` 的 `inspect()` 功能重叠。`inspect()` 也读取 `memory_records` 行数，查询层不需要这一开销。属轻微重复，但与"复用既有能力"原则有偏差。 |
| A-4 | 与后续 Container 装配兼容 | **PASS** | 构造函数只接收 `manager` 与可选 `config`（`query.py:122`），符合 Container 懒加载模式，无隐式全局依赖。 |
| A-5 | 为未来 HTTP API 提供稳定契约 | **CONDITIONAL** | `schemas/jmr.py` 的模型与 `query.py` 返回的字典字段不完全对齐：`ProposalItem` 没有 `before_state_json` / `after_state_json`（它们在 `ProposalDetail` 中），但 `get_proposal` 返回的是普通 dict，未经 Pydantic 校验。见 A-5 详述。 |
| A-6 | 是否错误地将 AP-01 / AP-14 当作已批准 | **PASS** | 未注册路由（`routes/__init__.py`、`main.py` 无 jmr 引用），`container.py` 无 jmr 引用（grep 为空）。`schemas/jmr.py:3` 明确注明"not yet routed, AP-01"。 |

**A-5 详述**：`schemas` 中的 `ProposalPage` / `ProposalItem` 从未被 `query.py` 实际实例化（`query.py` 返回 `QueryPage` dataclass 与普通 dict）。也就是说，**Pydantic 契约目前没有任何运行时校验**，它是纯文档。这意味着 `schemas/jmr.py` 的正确性无法被当前代码证明，只能通过未来 HTTP 层接入时验证。

## 5. G-1 至 G-5 专项审查结果

| 编号 | 缺口 | 判定 | 证据与分析 |
|---|---|---|---|
| **G-1** | CONFLICT 数据缺少 `conflict_class` | **DEPENDENCY GAP（代码本身一致，但与上游写入缺口相关）** | `service.py:439` 写 CONFLICT 时 `meta(ids, "CONFLICT", {"confidence": pair.confidence})`，不含 `conflict_class`。`query.py:110` 读取 `meta.get("conflict_class")` 得到 `""`。查询层的过滤逻辑本身正确（T8 验证），缺口在核心写入层。**不是本模块代码缺陷**，但导致 `list_conflicts(conflict_class=...)` 在生产中必然为空，功能上等于未实现。建议归属：核心库补写（需单独批准），本模块不得用推断补齐。 |
| **G-2** | `claim_type` / `sensitivity` / `review` / `expires_at` 缺失 | **DEPENDENCY GAP + SECURITY RISK（review）** | `claim_type`、`sensitivity`、`expires_at` 缺失属依赖缺口（归 JMR-04 / JMR-07），本模块以空值呈现，**正确**。但 `review` 的透传（D-6、T12）是本模块的安全问题：存储值中的 `actor` 字段若由客户端影响，只读层会把它当作审核结果返回。建议：`review` 只返回 `status` 与服务端派生的 `actor`，未知键必须剔除。 |
| **G-3** | metadata_json 解析失败静默返回空字典 | **CONFIRMED BUG（比上轮描述更严重）** | 上轮报告称"返回空字典"，实测（T6）更严重：`store.list_derived` 在 `rule_of()` 返回空串时**直接丢弃整行**（`store.py:201-202` 的 `allowed` 不含空串）。`_as_dict`（`query.py:73-82`）的静默返回是次级问题，但在此路径上不会被触发。后果：损坏行对审核者完全不可见，`total` 也不计入，既无错误也无日志。这违反设计 §10"失败可见"的要求，属本模块的 **CONFIRMED BUG**（查询层缺陷，根因部分在 `store.py`）。 |
| **G-4** | `source_memory_ids` 缺少审批阶段二次校验 | **DESIGN GAP（当前只读，影响有限）** | 设计 §10 `:1089` 要求审批期按 `source_memory_ids` 重查 `memory_records` 并重算 lineage。本模块只做展示，未审批，因此不执行二次校验是符合阶段的。但 `query.py:101` 直接返回存储的 `source_memory_ids`，若 HTTP 层把它作为审核依据，就会绕过校验。**当前不构成缺陷，须在 JMR-03 审核桥接中强制实现**。另外 `memory_corrections` 无 ID 列，来源完全依赖 `metadata_json`，若该键被篡改或缺失，只读层无从发现（见 F-4）。 |
| **G-5** | 查询服务尚未装入 Container | **DEPENDENCY GAP（按授权暂缓）** | AP-01 未批准，`container.py` 与 `main.py` 无 jmr 引用（已核实）。这是授权边界的正确结果，不是缺陷。 |

**G-1 至 G-5 的分类结论**：G-3 是本模块的真实缺陷；G-2 中的 review 透传是真实安全风险；G-1、G-2（其余字段）、G-5 属于依赖缺口，不应判定为本轮代码错误；G-4 为设计缺口，需在后续批次强制。

## 6. 问题清单（文件、行号、证据、影响）

| # | 类别 | 严重性 | 文件与行号 | 证据 | 影响 |
|---|---|---|---|---|---|
| P-1 | CONFIRMED BUG（性能） | 中 | `query.py:169`；`store.py:194` | 每次请求全表 `SELECT *`，无 LIMIT，全量排序后切片（`:181`、`:193`） | 派生行增长后延迟线性增长，`get_proposal` 为 O(N)。当前规模下可接受，但 HTTP 上线前必须修正 |
| P-2 | CONFIRMED BUG | 高 | `store.py:201-202`；`query.py:73-82` | 损坏 `metadata_json` 的行被静默丢弃（T6） | 审核不可见、计数不准确，无错误信号。违反"失败可见" |
| P-3 | SECURITY RISK | 中 | `query.py:115` | `review` 原样透传存储值（T12） | 存储中的非服务端派生 `actor` 可被当作审核主体展示 |
| P-4 | DESIGN GAP | 低 | `query.py:171-175`；`schemas/jmr.py:12,20` | `kind=CORRECTION` 与规格 `rule` 语义重复；`RULE_VALUES` 未约束字段 | HTTP 契约落地后语义混淆；枚举形同虚设 |
| P-5 | DESIGN GAP | 低 | `schemas/jmr.py`；`query.py` 返回 dict | Pydantic 模型未被运行时使用（A-5） | 契约未被验证，无法证明与返回结构一致 |
| P-6 | DESIGN GAP | 低 | `query.py:128-146` | 重复实现 `sqlite_master` 查询（A-3） | 轻微重复，与 `governance/schema.py:inspect` 逻辑分叉风险 |
| P-7 | 语义 | 低 | `query.py:101,107-115` | 空值语义不统一（D-3）：`""` / `None` / `[]` 混用 | 调用方需逐字段判断"未记录" |
| P-8 | DEPENDENCY GAP | 高（功能） | `service.py:439`（写入侧） | CONFLICT 不写 `conflict_class`（G-1） | `list_conflicts(conflict_class=)` 在生产中为空 |
| P-9 | DEPENDENCY GAP | 中 | `service.py`（写入侧） | 不写 `claim_type / sensitivity / expires_at`（G-2） | 相关字段恒为空 |
| P-10 | DESIGN GAP | 高（需在 JMR-03 强制） | `query.py:101` | 展示存储的 `source_memory_ids`，无二次校验（G-4） | 若被误用为审核依据则绕过设计要求 |

**与上一轮报告的差异说明**：上一轮报告将 G-3 描述为"降级为空"，本轮实测为"整行丢弃"，严重性已升级，上一轮的 G-3 描述不准确，本报告以本轮实测为准。

## 7. G-1 至 G-5 与安全边界的汇总

- **安全边界**：严格只读，未发现写入 `memory_records`、`memory_candidates` 或派生表的路径；未调用禁止函数；无网络或模型调用；无 SQL 注入（表名为常量，用户输入不进入 SQL）。**但存在一项需修复的安全相关问题（P-3，review 透传）**，且 P-10 必须在后续审核批次前强制解决。
- **不得因此认定安全**：本轮只做静态与临时库行为验证，未运行正式测试，未在真实 `initialize_database` 结构上验证，见 §8。

## 8. 未验证事项

| # | 未验证事项 | 原因 |
|---|---|---|
| U-1 | 正式测试套件与门禁结果 | 任务书禁止执行 pytest / run_tests.py |
| U-2 | 在真实迁移结构（`initialize_database` 或 v6 迁移）上的行为 | 该入口被阻断（`migrations.py:770-772`），临时库为手工最小结构 |
| U-3 | `before_state_json` / `after_state_json` 是否包含记忆正文 | 需读取 `service.py:264-277` 的 `_snapshot` 完整实现；本轮只确认其被透传，未逐字段核实 |
| U-4 | 大数据量性能（P-1 的实际延迟） | 未做压测，临时库仅 5 行 |
| U-5 | 并发读写下的一致性 | 未做并发测试 |
| U-6 | `p1_gate._ACTIVE` 在多线程 / 多进程下的可见性 | 进程级全局变量，只能静态判断，未动态验证 |
| U-7 | Pydantic 模型与返回结构的运行时一致性 | 模型未被实例化（P-5） |
| U-8 | 生产数据库中实际存在的 `metadata_json` 形态 | 按授权边界不得访问生产库，无法核实历史数据是否含损坏行 |

**未验证不等于通过**。上述各项不得被解读为已验证。

## 9. 修复建议及优先级

| 优先级 | 编号 | 建议 | 归属 | 是否需批准 |
|---|---|---|---|---|
| **P0-阻断后续** | P-2 / G-3 | `store.list_derived` 不应静默丢弃损坏行：对 `metadata_json` 解析失败的行，应计入 `corrupt_count` 并在状态或响应中可见；或至少让其出现在列表中并标记 `rule=""`、`status` 原样 | 查询层 + store 小修 | 需批准（涉及 `store.py`，属核心库） |
| **P1-上线前必须** | P-3 / G-2 | `review` 只允许返回白名单字段（`status`、服务端派生 `actor`）；去掉未知键；标注 `review` 为"存储快照，非权威审核" | 查询层 | 可在本模块内处理，不改核心库 |
| **P1-上线前必须** | P-10 / G-4 | 在 JMR-03 审核桥接中强制二次校验：审批时重查 `memory_records` 并重算 lineage，不信任查询层展示值 | JMR-03 | 需按设计 AP-06 批准 |
| **P1-上线前必须** | P-8 / G-1 | 核心写入补写 `conflict_class`（CONFLICT 写入时），不得由查询层推断补齐 | 核心库 `service.py` | 需单独批准 |
| **P2-上线前建议** | P-1 | 为派生读取加 `LIMIT/OFFSET` 下推到 SQL，或按 `status` 建索引后分页；`get_proposal` 改为主键查询 | `store.py` | 需批准 |
| **P2** | P-4 / P-5 / P-6 | 将 `kind` 统一为规格 `rule`；让 `schemas/jmr.py` 参与返回校验；复用 `governance/schema.inspect` 的表存在性逻辑 | 查询层 | 可在本模块内处理 |
| **P3** | P-7 | 统一"未记录"语义（推荐全部用 `null`）并在 schema 中声明 | 查询层 + schema | 可在本模块内处理 |
| **依赖** | P-9 | `claim_type / sensitivity / expires_at` 由 JMR-04 / JMR-07 写入 | 后续任务 | 按既有批次 |

**关键建议**：P0 项（P-2）与 P1 项（P-10、P-8）不应在 HTTP 接入前被忽略。本轮不实施任何修复，等待负责人确认。

## 10. 是否发生文件修改

**否。** 本轮未修改任何项目文件。

- 两个审查对象哈希与审查前一致（§2）。
- 本报告为唯一新增文件。
- 审查过程中的临时库位于系统临时目录，与项目目录无关，未写入仓库。
- 未写入 `.workbuddy/memory`。
- 未修改测试、门禁、Authority-Spec、历史 v1.2、风险台账、AP 决策。

## 11. Git 工作区变化

| 项 | 值 |
|---|---|
| 分支 | `main` |
| HEAD | `bd3361b987d9865f853fc61dfc10a0819d757499`（未变） |
| 工作区总数 | **240**（上一轮 239，增量为本报告文件） |
| 本轮 14:02 之后的新增文件 | 仅本报告 |
| `jme/data` 状态 | 仅既有的已暂存删除 `D jme/data/jme-server.err`，与本轮无关 |
| Git 写操作 | **无**（无 add / commit / reset / checkout / stash / clean） |

**冻结文件哈希（未变）**：

| 文件 | SHA-256 |
|---|---|
| `docs/JarvisAI-2.0-Authority-Spec.md` | `067ccc3b3e3e6488ff5ef49b99127f87e62a8ebf64fc7394c0f2a87644ee5694` |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md` | `300ce12ba28c2e410f772ac30d76c6760472a97bf0632c45e5b86051a559a01a` |

## 12. 最终评级与停止声明

### 12.1 评级

| 维度 | 评级 | 依据 |
|---|---|---|
| 查询逻辑 | **CONDITIONAL** | 过滤、分页边界、404、P1 缺失处理均正确（T2–T11）；但存在 P-2（损坏行静默丢弃，CONFIRMED BUG）与 P-1（全量读取性能） |
| 数据契约 | **CONDITIONAL** | Pydantic 模型未被运行时使用（P-5）；`kind` 与 `rule` 语义混用（P-4）；空值语义不统一（P-7）；字段来源与规格基本一致 |
| 安全边界 | **CONDITIONAL** | 严格只读、无注入、无网络调用、无禁止函数，全部 PASS；但 `review` 透传存在安全风险（P-3），且 P-10 须在审核批次前强制解决 |
| 架构兼容性 | **PASS（有条件）** | 复用 `DerivedStore`，未改既有接口，未越权注册路由；`_p1_tables_present` 轻微重复（P-6）；Container 兼容 |
| **整体审查结论** | **CONDITIONAL** | 无严重安全漏洞导致可直接写入或绕过治理；存在一项确认的查询层缺陷（P-2）与一项安全相关透传（P-3）；多数缺口属依赖缺口，不应归为本轮代码错误 |

### 12.2 关于 FAIL 与 CONDITIONAL 的判定说明

- 未判定为 FAIL：未发现可直接写入权威记忆、绕过治理、泄露正文或执行禁止函数的路径。
- 未判定为 PASS：P-2 是确认的功能性与可见性缺陷，且 P-3 是安全相关的透传问题；无法在本轮静态结论中关闭。
- **不因静态扫描无发现而认定安全**，不因临时库可导入而认定功能正确（任务书 §五 4、§五 5）。

### 12.3 严重安全问题判定

**本轮未发现需立即停止审查的严重安全问题。** 按任务书 §六，若发现严重安全问题应停止；P-3 为中等级别的安全相关透传，不构成停止条件，已在报告中明确提出。

### 12.4 停止声明

- 独立审查报告已完成，本轮立即停止。
- 未修改代码，未创建修复提交，未执行下一阶段开发。
- 未运行 pytest、`run_tests.py`、`collect-only`、`trace-config`。
- 未访问、连接、读取或哈希生产数据库。
- 未调用真实在线模型或外部网络。
- 未写入 `.workbuddy/memory`。
- **未宣布 JMR-02 整体通过。**
- 等待项目负责人确认审查结论，并对 §9 的 P0 / P1 建议作出裁定。
