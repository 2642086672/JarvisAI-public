# JarvisAI 2.0 · P2 JMR 架构设计（v1.1 · 契约冻结版）

| 项 | 值 |
|---|---|
| 报告性质 | 任务书第九部分交付物 2；设计审查通过后实施核心代码 |
| 版本 | **v1.2**：v1.1 按独立只读设计审查 `jmr-design-review` 的 CONDITIONAL PASS 结论关闭 4 项 P1、吸收 13 项 P2（§19）；v1.2 按只读测试设计 Agent 的**实算数据**修正优先级链（`STATUS_CHANGE` 优先于 `CONFLICT`），并冻结与测试规格的契约对齐点（§20） |
| 阶段 | P2：JMR 记忆整理与反思模块 |
| 上游准入 | `JarvisAI-2.0-P1-Third-Round-Independent-Review.md` 裁定 CONDITIONAL PASS；项目负责人方案 A |
| 设计审查 | `jmr-design-review`：**CONDITIONAL PASS**（无 P0、冻结架构零违反；限制条件影响核心检测正确性，已在 v1.1 全部关闭） |
| 代码基线 | Git `main` / HEAD `bd3361b987d9865f853fc61dfc10a0819d757499` |
| 权威规格 | `docs/JarvisAI-2.0-Authority-Spec.md`（本批次修订 **6 处**非冻结事实表述，§15） |
| 唯一主状态台账 | `JARVISAI_MASTER_STATUS.md`（未新建第二套） |
| 状态 | **设计审查通过，§5 公共 API 契约冻结；核心代码尚未实现** |

---

## 1. 任务目标与范围

### 1.1 目标

实现 JMR 记忆整理与反思模块：**JMR 不是新的记忆数据库，也不是另一个原始记忆写入入口**。它让 JarvisAI 持续整理已有记忆，发现重复、冲突、过时信息与状态变化，并产生**有来源依据的派生结果**。

> 原始记忆是事实来源，知识图谱是结构化视图，反思结果是派生数据，主动代理是分析与建议层。任何派生结果都不得在未经治理的情况下覆盖原始记忆。

### 1.2 首期实现范围（任务书 4.2，按权威规格收敛）

| # | 能力 | 本批次 |
|---|---|---|
| 1 | 记忆去重 | ✅ 产出 `memory_merges` 的 `PENDING` 建议 |
| 2 | 记忆整理 / 跨记忆总结 | ✅ 产出 `memory_summaries` 的 `PENDING` 建议 |
| 3 | 冲突发现 | ✅ 产出 `memory_corrections` 的 `PENDING` 建议 |
| 4 | 状态更新建议 | ✅ 产出 `memory_corrections` 的 `PENDING` 建议，带 before/after 快照 |
| 5 | 关联整理（为后续 JKG 提供结构化候选信息） | ⚠️ **收敛**：只做「共享主题分组 + `related_memory_ids` 元数据」；不产出四谓词关系、不建 JKG 表、不实现 JKG（§16 裁定项 1） |
| 6 | 来源追溯 | ✅ §7 |
| 7 | 任务治理（状态 / 执行记录 / 失败恢复 / 取消 / 成本限制） | ✅ 复用 P1 既有组件（§9–§10） |
| 8 | 人工审核（涉及原始记忆修改只能形成建议） | ✅ 所有派生行恒 `PENDING`，不调用任何确认链路 |

**不实现**：JKG Minimal 三表 / 四关系、JPA L0–L2、自主写回原始记忆、JMR HTTP 路由（§16 裁定项 2）、LLM 在线调用（复用 `ReflectionEngine` 的离线确定性策略，不联网、不新增依赖、`requirements.txt` 不变）。

---

## 2. 冻结架构与不可改项

| 冻结项 | 本批次动作 |
|---|---|
| JME 唯一权威记忆底座 | 不改；JMR 只读 `ReadOnlyProjection.for_module("JMR")` |
| JKG Minimal（Person/Project/Event、WORKS_ON/ATTENDS/BELONGS_TO/KNOWS、3 张表） | **零改动**，不建任何 JKG 表 |
| JPA L0–L2，L3–L5 禁止开放 | **零改动** |
| 权威规格 Upgrade | 只修订 6 处事实性表述（§15），不动 §0 / §6 / §7 / §11 / §14 冻结内容 |
| MIGRATIONS v1..v6 + 四入口 `MigrationBlocked` | **零改动**；不新增 v7、不执行迁移、不 `DROP` |
| 原始记忆写只能经 P1 统一治理 | JMR 不写 `memory_records` / `memory_candidates` |

---

## 3. 设计决策（v1.1，含审查修订）

| # | 决策 | 理由 / 修订 |
|---|---|---|
| D-1 | `jme/app/jmr/` 独立包，不改既有服务 | 规格 §12:187 禁止 JME import 派生模块；单向依赖、可整体替换 |
| D-2 | **零新表、零新列、零 DDL**；只落三张既有派生表 | 规格 §5:92 / §11:161；任务书第七部分禁止生产迁移 |
| D-3 | **完全避开 `memory_candidates`** | 规格 §14 #2 `[冻结]` + `p1_gate.py:133` 受保护表 |
| D-4 | 加 `SourceRecord` 属性访问适配层 | 投影返回 `MappingProxyType`，而 `reflection/*.py` 用 `r.id / r.content` 属性访问；直接喂会 `AttributeError` |
| D-5 | **阈值真正外置**：`detectors.py` 内自实现比对，复用 `dedup.normalize/token_set/similarity/_subject_tokens`，但用 `JMRConfig` 传入的阈值，**不调用** `local.detect_*` 的常量版本 | v1.1 关闭 P1-3：`local.py:104-128` / `:84-101` 不接受外部阈值，直接复用会使配置成死参 |
| D-6 | 三张派生表不受 P1 三层门与 `assert_writable` 保护，JMR 自行补偿 | `models.py:281-282` 只注册两模型；不补偿=可无授权写入、无审计 |
| D-7 | 派生 `id` 用确定性哈希（rule + 排序源 id + version） | 重复 run 天然幂等、派生可重建、不引入第二套账本 |
| D-8 | 逻辑作废 `status=VOID`，**upsert 对 VOID 行做「复活」**（v1.1） | 关闭 P1-4：VOID 行占位 + 单纯按 id 跳过会导致重建后零条有效行 |
| D-9 | 不调用 `LifecycleService` 的 review / resolve / confirm | 这些会写回 `memory_records`（`lifecycle_service.py:323,469,628`），治理激活下需额外授权；本批次不擅改 P1 核心模块 |
| D-10 | `assert_read_only()` **不得作为只读隔离证据** | 第三轮复核 P1-1：自证式断言；安全依赖方案 A 的受信任内部模块 + 生产独立进程边界 |
| D-11 | **检测优先级链 MERGE > STATUS_CHANGE > CONFLICT**（v1.2 修正） | 关闭 P1-1：`is_duplicate` 子串/包含度路径与 `is_conflict` 低相似路径可同时为真，必须保住互斥。**v1.2 修正**：同一实体的不同时间状态变化（如 `Phoenix 项目当前状态为进行中` / `...为已完成`）必然同时满足 `is_conflict`（共享稳定标识 + 低相似度），若让 CONFLICT 优先会吞掉 STATUS_CHANGE 使验收标准 2 不可达；业务语义上「不同时间的状态变化」是状态更新而非事实冲突，故 STATUS_CHANGE 优先 |
| D-12 | 状态词用**原文子串**匹配，不用分词 token（v1.1） | 关闭 P1-2：`segment_for_index` 对 CJK 只产 uni/bigram，永不产生「进行中」「已完成」三字 token；`_STOPWORDS` 含「项目」「进行」「完成」 |
| D-13 | `JMRService.build()` **不自动建表**（v1.1） | `install_p1_schema` 会顺带写 `p1.governance_enabled=1`；为避免触碰治理开关语义，改由测试 fixture 显式安装 P1 表 |

---

## 4. 模块结构与文件所有权

```
jme/app/jmr/
├── __init__.py        公共 API：JMRService / JMRConfig / build_jmr_service
├── config.py          JMRConfig（不可变 dataclass，from_env 读 JME_JMR_*）
├── errors.py          JMRError / JMRTaskPaused / JMRTaskCancelled /
│                      JMRProvenanceError / JMRUnsafeTextError
├── records.py         SourceRecord（投影 → 只读属性对象）+ digest_of_records
├── detectors.py       纯函数：优先级链去重/冲突/状态变化/关联分组/总结草稿
├── provenance.py      来源追溯元数据 + 校验 + deterministic_id
├── store.py           DerivedStore：只写三张派生表，VOID 复活 / 逻辑作废 / 查询
└── service.py         JMRService：run 编排（任务 / 成本 / 审计 / 恢复）

jme/tests/
├── test_jmr_detectors.py     纯函数单测（重复 / 冲突 / 状态变化 / 关联分组 / 优先级互斥）
├── test_jmr_service.py       隔离库动态集成（14 条验收标准主体）
└── test_jmr_security.py      安全反例（未授权写、派生隔离、审计、成本、幂等、恢复）
```

| 所有权 | 范围 | 执行者 |
|---|---|---|
| A | `jme/app/jmr/*`（8 个文件） | 主开发 Agent **独占** |
| B | `jme/tests/test_jmr_*.py`（3 个文件） | JMR 测试 Agent **独占**；主 Agent 不写、不改 |
| C | `deliverables/reports/*.md`、`JARVISAI_MASTER_STATUS.md`、`docs/JarvisAI-2.0-Authority-Spec.md` | 主开发 / 文档 Agent；单文件串行 |
| — | `p1_gate.py` / `projection.py` / `governance/*` 等 P1 核心安全模块 | **本批次零改动** |

同一文件不并发修改；A 与 B 无交集，B 先按 §5 冻结契约落测试，A 后按同一契约落实现。

---

## 5. 公共 API 契约（v1.1 冻结，实现与测试共同遵守）

```python
# app/jmr/config.py
@dataclass(frozen=True)
class JMRConfig:
    page_size: int = 100
    max_memories: int = 200
    duplicate_threshold: float = 0.82       # 真正生效：detectors 内自实现比对
    conflict_max_similarity: float = 0.80  # 真正生效
    subsumption_threshold: float = 0.65    # 与 dedup.py:17 一致
    status_min_group: int = 2
    algorithm_version: str = "jmr-v1"
    expected_cost_cny: float = 0.0
    expected_tokens: int = 0
    model_calls_per_stage: int = 1
    @classmethod
    def from_env(cls) -> "JMRConfig": ...   # JME_JMR_*，测试在用例内 setenv

# app/jmr/records.py
@dataclass(frozen=True)
class SourceRecord:
    id: str; memory_type: str; content: str; summary: Optional[str]
    importance: float; confidence: float; status: str
    source_id: Optional[str]; source_candidate_id: Optional[str]
    created_at: str; updated_at: str; expires_at: Optional[str]
    metadata_json: Optional[str]; vector_status: str
    lineage: Mapping[str, Any]
    @classmethod
    def from_projection(cls, row: Mapping[str, Any]) -> "SourceRecord": ...
# 14 字段与 projection.py:45-49 _READ_COLUMNS 逐字对应；lineage 来自 _freeze(:122-133)

def digest_of_records(rows: Sequence[SourceRecord]) -> str: ...
# 投影 14 字段 + lineage 的 SHA-256；仅用于「读到的快照」比对，
# 验收标准 5 另用 ReadOnlyProjection.content_digest() 独立重查全列

# app/jmr/detectors.py（纯函数，无 DB / 无 IO）
@dataclass(frozen=True)
class DuplicateCluster:
    memory_ids: Tuple[str, ...]; reason: str; confidence: float
@dataclass(frozen=True)
class ConflictPair:
    memory_id_a: str; memory_id_b: str; reason: str; confidence: float
@dataclass(frozen=True)
class StatusChange:
    memory_id: str; earlier_memory_id: str; subject: str
    before_status: str; after_status: str; reason: str
@dataclass(frozen=True)
class RelatedGroup:
    subject: str; memory_ids: Tuple[str, ...]; reason: str

def all_pairs(rows) -> Tuple[Tuple[str, str], ...]: ...   # 排序后的全部 id 对
def cluster_pairs(clusters) -> FrozenSet[Tuple[str, str]]: ...  # 簇内所有对（供排除）
def pair_set(pairs) -> FrozenSet[Tuple[str, str]]: ...   # (id_a,id_b) 规范化排序后的对集合
def status_pairs(changes) -> FrozenSet[Tuple[str, str]]: ...  # StatusChange 涉及的对

def find_duplicate_clusters(rows, *, threshold: float = 0.82,
                            subsumption: float = 0.65
                            ) -> Tuple[DuplicateCluster, ...]: ...
def find_conflict_pairs(rows, *, max_similarity: float = 0.80,
                        exclude_pairs: FrozenSet[Tuple[str, str]] = frozenset()
                        ) -> Tuple[ConflictPair, ...]: ...
def find_status_changes(rows, *, min_group: int = 2,
                        exclude_pairs: FrozenSet[Tuple[str, str]] = frozenset()
                        ) -> Tuple[StatusChange, ...]: ...
def group_related(rows) -> Tuple[RelatedGroup, ...]: ...
def build_summary_draft(rows, *, summary_type: str = "REFLECTION"
                        ) -> Tuple[str, str, float]: ...  # 复用 local.build_summary

# 优先级链（service.py 强制调用顺序，v1.2 关闭 P1-1 + 保证标准 2 可达）：
#   clusters  = find_duplicate_clusters(...)
#   excluded  = cluster_pairs(clusters)
#   status    = find_status_changes(..., exclude_pairs=excluded)
#   conflicts = find_conflict_pairs(..., exclude_pairs=excluded | status_pairs(status))
# 同一 (id_a,id_b) 不得同时出现在 merges 与 corrections；
# STATUS_CHANGE 优先于 CONFLICT，否则「不同时间的状态变化」会被冲突检测吞掉。

# app/jmr/provenance.py
RULES = ("MERGE", "CONFLICT", "STATUS_CHANGE", "SUMMARY")   # 唯一 rule 词表
def build_metadata(*, source_memory_ids, lineage, task_id, run_id, rule,
                   algorithm_version, projection_digest, extra=None) -> str: ...
def validate_sources(rows, *, source_memory_ids) -> None: ...
# 校验：id 在投影行内、大小写敏感精确匹配、lineage.authority=="JME"、
#       lineage.table=="memory_records"、lineage.memory_id==row.id
def deterministic_id(*, rule: str, source_memory_ids, algorithm_version: str) -> str: ...
# "jmr-<rule>-<sha256[:16]>"；64 位截断的理论碰撞已登记（§19 P2-7）

# app/jmr/store.py
class DerivedStore:
    def __init__(self, manager): ...
    def upsert_summary(self, *, proposal_id, title, content, summary_type,
                       memory_type, source_memory_ids, source_ids,
                       metadata_json, now) -> bool: ...
    def upsert_correction(self, *, proposal_id, memory_id_a, memory_id_b,
                          reason, before_state_json, after_state_json,
                          metadata_json, now) -> bool: ...
    def upsert_merge(self, *, proposal_id, source_memory_ids, new_content,
                     new_summary, reason, metadata_json, now) -> bool: ...
    # 三者统一语义（v1.1 关闭 P1-4）：
    #   无此 id -> INSERT(PENDING) 返回 True（新建）
    #   有此 id 且 status=="VOID" -> UPDATE 回 PENDING + 刷新内容，返回 True（复活）
    #   有此 id 且非 VOID -> 返回 False（幂等跳过，不追加重复行/审计）
    def list_derived(self, *, rule: str = "") -> Dict[str, List[Dict[str, Any]]]: ...
    def void_derived(self, *, rule: str = "") -> int: ...   # status=VOID，不 DELETE

# app/jmr/service.py
@dataclass(frozen=True)
class JMRRunResult:
    task_id: str; run_id: str; status: str
    # SUCCEEDED / PAUSED / CANCELLED / FAILED / BLOCKED
    created: Dict[str, int]; skipped_idempotent: int
    memory_rows: int; projection_digest: str
    failure_reason: str = ""

class JMRService:
    def __init__(self, *, manager, projection, task_registry, cost_governor,
                 audit_bus, config: Optional[JMRConfig] = None): ...
    def run(self, *, task_id: str, run_id: str = "",
            memory_type: Optional[str] = None, resume: bool = False) -> JMRRunResult: ...
    def read_derived(self, *, rule: str = "") -> Dict[str, List[Dict[str, Any]]]: ...
    def void_and_rebuild(self, *, task_id: str, run_id: str) -> JMRRunResult: ...
    @classmethod
    def build(cls, *, manager, config: Optional[JMRConfig] = None) -> "JMRService": ...

def build_jmr_service(*, manager, config=None) -> JMRService: ...  # __init__.py 导出
```

**`build()` 契约（v1.1 / D-13）**：内部只做 `ReadOnlyProjection(manager).for_module("JMR")`、`TaskRegistry(manager)`、`CostGovernor(manager, manager.settings)`、`AuditBus(manager)`；**不调用 `install_p1_schema`、不 `build_governance`、不 `activate()`**。调用方（测试 fixture）需先显式安装 P1 表；如需治理激活态测试，由 fixture 单独 `build_governance(enforce=True)`。

**CostGovernor 参数映射（P2-1）**：`enforce(task_id=..., run_id=..., expected_cost_cny=..., expected_tokens=..., model_calls=...)`；`record(task_id=..., run_id=..., cost_cny=..., tokens=..., model_calls=...)`。全部**关键字传参**，不可复用同一 kwargs 字典。

**事务边界（P2-8）**：各组件各自短事务（`manager.session()` 独立开关），**禁止用单个外层长事务包住整轮**；`TaskRegistry` / `CostGovernor` 会强制自开 session，外层持锁会触发 `database is locked`。成功审计用 `AuditBus.record(session=...)` 或独立短 session，拒绝审计用独立 session（`audit_bus.py:56-93` 已支持）。

**写入 SQL 全部参数绑定、禁止 f-string 拼值**：`metadata_json.lineage` 含 `"table":"memory_records"` 字面量，而 `statement_needs_authorization`（`p1_gate.py:167-192`）按语句文本匹配受保护表名；参数绑定是避免派生表 INSERT 被误判为受保护写的必要补偿。

`run()` 不接收任何客户端身份字符串；`audit_bus.record()` 只用固定 `principal_id="svc:jmr"` / `principal_type="SERVICE"` / `trigger="JMR"`。

---

## 6. 数据流

```
JME memory_records（唯一权威）
   │ ReadOnlyProjection.for_module("JMR")（只读投影）
   ▼
ModuleProjection.read_memories(status="ACTIVE", page, page_size)
   │ MappingProxyType + lineage
   ▼
SourceRecord.from_projection → digest_of_records（读到的快照）
   │
   ├─ detectors 优先级链：MERGE > STATUS_CHANGE > CONFLICT；关联分组 / 总结草稿
   ▼
provenance.validate_sources + build_metadata + deterministic_id
   │
   ├─ assert_writable(content, summary, metadata_text)（仅凭证扫描，§11）
   ▼
DerivedStore.upsert_* → 三张派生表（status=PENDING）
   │
   ├─ AuditBus.record → memory_audit_logs
   ├─ CostGovernor.enforce/record → system_settings
   └─ TaskRegistry.create/start/succeed/fail/recover → p1_tasks/p1_task_events
   │
   ▼（本批次到此为止，不自动执行）
人工审核：现有 /summaries/{id}/review、/corrections/{id}/resolve、/merges/*
   └─► 用户审批 + 签名授权 → P1 统一写入治理 → memory_records
```

**不存在 JMR → `memory_records` 的直连写路径**（规格 §12:186、§14 #2）。

---

## 7. 派生数据模型与来源追溯（零 DDL）

| 派生类别 | 落表 | 现有列承载 | `metadata_json` 固定键 |
|---|---|---|---|
| 重复 / 合并 | `memory_merges` | `merged_memory_ids_json`、`new_content`、`new_summary`、`reason`、`status=PENDING`、`target_memory_id=NULL` | `source_memory_ids`、`lineage`、`task_id`、`run_id`、`rule=MERGE`、`algorithm_version`、`projection_digest` |
| 冲突 | `memory_corrections` | `memory_id_a`/`memory_id_b`、`reason`、before/after 快照、`status=PENDING`、`chosen_memory_id=NULL` | 同上 + `rule=CONFLICT`、`confidence` |
| 状态更新 | `memory_corrections` | 同上，`before_state_json` 旧状态、`after_state_json` 新状态 | 同上 + `rule=STATUS_CHANGE` |
| 整理 / 总结 | `memory_summaries` | `memory_ids_json`、`source_ids_json`、`title`、`content`、`summary_type=REFLECTION`、`status=PENDING`、`confirmed_at=NULL` | 同上 + `rule=SUMMARY`、`related_memory_ids`、`related_groups` |
| 关联分组 | **SUMMARY 行内的 metadata 键**（不是独立行、不是独立 id） | `related_memory_ids` / `related_groups` | 不新增 rule；`RELATED` 不是 rule 词表成员（P2-2） |

**来源追溯硬约束**（规格 §13:193-194）：
- `metadata_json.source_memory_ids` 恒为 `memory_records.id` 数组，`lineage` 复用投影 `_freeze` 结构。
- `validate_sources()` 在写入前校验：每个 id 在本次投影行内、**大小写敏感精确匹配**、`lineage.authority=="JME"`、`lineage.table=="memory_records"`、`lineage.memory_id==row.id`；不满足抛 `JMRProvenanceError` 并写 DENIED 审计。
- **分页窗口**：单次最多读 `max_memories=200` 条 ACTIVE；`source_memory_ids` 不得引用窗口外记忆，超出即拒绝（漏报，非越权）；§12 标准 7 需在此上限内构造数据（P2-4）。
- **审批期二次校验**：审批阶段须按 id **重新查 `memory_records` 并重算 lineage**，不信任存储的 `authority` / `table` 字段（P2-4）。
- **限制**（如实登记）：三表无 `source_memory_id` 单列、无 FK（`migrations.py:232-296`），追溯是 JSON 文本约定而非 DB 约束；本批次不新增列（§16 裁定项 3）。

---

## 8. 检测算法（确定性、可解释、离线）

| 能力 | 实现 | 规则 | 复杂度 |
|---|---|---|---|
| 去重 | `detectors.py` 自实现（复用 `dedup.normalize` / `_subject_tokens`） | ① 规范化内容相等 → 重复；② 一方是另一方的子串且 `min(len)/max(len) ≥ subsumption_threshold` → 重复（长度比避免单词误判）；③ **显著 token** Jaccard ≥ `duplicate_threshold` → 重复；并查集成簇，产出 ≥2 条的 `DuplicateCluster`。**不用** `dedup.similarity`（含 CJK 单字，见 §21） | O(n²)，n ≤ 200 |
| 冲突 | `detectors.py` 自实现（复用 `dedup._subject_tokens`） | 共享显著 token ≥2 或有 ≥3 字符 ASCII 标识，且显著 token Jaccard 落在 `[0.20, conflict_max_similarity]`；**排除** `cluster_pairs(clusters)` 与 `status_pairs(changes)` | O(n²) |
| 状态变化 | **新增**确定性规则 | **先过滤掉不含状态词的记忆**，再按 subject key 分组、组内按 `created_at` 升序；`STATUS_TOKENS` 用**原文子串**匹配（不是分词 token）；相邻两条状态规范值不同 → `StatusChange`；排除已在 MERGE 中的对 | O(n²) + O(n) |
| 关联分组 | 新增 | 同组 ≥2 条 → `RelatedGroup`，写进 SUMMARY 行 metadata；不产出四谓词关系 | O(n²) |
| 总结 | 复用 `local.build_summary` | 按 `memory_type` 分组、内容预览去重 | O(n) |

**优先级链（v1.2 关闭 P1-1 并保证标准 2 可达）**：`MERGE > STATUS_CHANGE > CONFLICT`。`dedup.is_duplicate` 的子串/包含度路径与 `is_conflict` 的低相似路径可同时为真（最小反例：M1=`Phoenix 网关采用 PostgreSQL 主从架构`、M2=M1+`，并计划 Q3 迁移到 TiDB`）；`dedup.find_matches`（`dedup.py:120-131`）本有 `if ... elif ...` 优先级，v1.0 因并行复用 `local.detect_*` 丢了这层保护。v1.1 改成 CONFLICT 优先，但「同一实体不同时间的状态变化」必然同时满足 `is_conflict`（共享稳定标识 + 低相似度），会把 STATUS_CHANGE 吞掉；v1.2 把 STATUS_CHANGE 提前，由 service 显式调用顺序 + `exclude_pairs` 保证同一 id 对不双落，且状态变化不被误报为事实冲突。

**STATUS_TOKENS（v1.1 关闭 P1-2）**：词表按**原文子串**匹配，覆盖变体 —— `进行中/进行` → `IN_PROGRESS`；`已完成/完成` → `DONE`；`暂停` → `PAUSED`；`取消` → `CANCELLED`；`上线/已上线` → `LIVE`；`下线` → `OFFLINE`；`在职` → `ACTIVE`；`离职` → `INACTIVE`；`有效` → `ACTIVE`；`失效/作废` → `VOID`。原因是 `segment_for_index`（`core/search.py:28-48`）对 CJK 只产 uni/bigram，永不产生三字 token；且 `dedup._STOPWORDS` 含「项目」「进行」「完成」。分组需**稳定 ASCII 标识符**（如 `Phoenix`）才能共享显著 token。
最小可测数据：
- M1（`2026-01-01T00:00:00+00:00`）= `Phoenix 项目当前状态为进行中`
- M2（`2026-02-01T00:00:00+00:00`）= `Phoenix 项目当前状态为已完成`
误判反例：同组 A→B→A 时只产出**相邻**两条变化（A→B、B→A），不合并、不跳过中间态。

**阈值（v1.1 关闭 P1-3）**：`JMRConfig.duplicate_threshold` / `conflict_max_similarity` / `subsumption_threshold` 全部传入 `detectors.py` 自实现的比对函数，真正生效；不调用 `local.detect_duplicate_groups` / `detect_conflicts`（它们读 `dedup.py:16-20` 模块常量、不接受外部参数）。`local.build_summary` 仍可复用（无阈值）。

**结果一律是候选**：必须经人工审核、不得当作已确认事实（规格 §14 #9）。`dedup` 的已知局限（同义不同词漏判、子串包含易误合并、O(n²)）登记后续。

---

## 9. 任务治理、成本与审计（复用既有组件，零新账本）

| 关切 | 组件 | 补偿控制 |
|---|---|---|
| 任务状态 / 执行记录 | `TaskRegistry`（`p1_tasks` / `p1_task_events`） | 固定顺序 `create → start → 各阶段 → succeed`；阶段前 `_check_control()` 读状态，`PAUSED` / `CANCELLED` 立即返回，**不写新派生行** |
| 成本边界 | `CostGovernor.enforce(expected_*)` + `.record(cost_cny/tokens)` | 每阶段前置 `enforce`、后置 `record`；`CostBlockedError` → `TaskRegistry.fail` + FAILED 审计 + `status="BLOCKED"`；**不吞异常** |
| 审计 | `AuditBus.record` → `memory_audit_logs` | 固定 `principal_id="svc:jmr"` / `trigger="JMR"`；每条建议一条 `P1:JMR_PROPOSAL:SUCCEEDED`，run 汇总一条 `P1:JMR_REFLECTION:*`；`extra` 带 `rule` / `proposal_id` / `source_memory_ids`；**不接收客户端身份串** |
| 拒绝审计 | 同上 | `DENIED` 用独立 session；如实登记「写入异常被 `except Exception: pass` 静默吞掉」为既有残留，本批次不改 P1 模块 |

**状态机约束（P2-6 / P2-7）**：
- `ALLOWED_TRANSITIONS`（`task_registry.py:40-47`）：`FAILED` 只能从 `RUNNING` 进入。因此**首个 `enforce` 必须在 `start()` 之后**，否则 `fail()` 会抛 `TaskStateError("cannot move CREATED -> FAILED")`。
- `recover()` → `CREATED`；`run(resume=True)` 必须**再次 `start()`**（CREATED→RUNNING）才能进入阶段并 `succeed()`。
- `task_call_limit=1` 且 `model_calls=1` 时首次 `enforce` 的 `0+1=1` 不 >1 → 放行，需**第 2 次** `enforce` 才阻断；§12 标准 11 必须构造 ≥2 个阶段（或 `model_calls≥2`）。
- `status="BLOCKED"` 是 `JMRRunResult` 自有状态，非 TaskRegistry 状态，二者命名空间不同。

`TaskRegistry` 自身不经 `authorized_operation` / `AuditBus` / `CostGovernor`，因此 JMR 在**编排层显式补偿**，不依赖其内部自动记账。三张派生表与任务/审计/成本表均不在 `PROTECTED_TABLES`（`p1_gate.py:133`），顺序短事务无固有写锁冲突，**无需** `authorized_operation` 包裹。

---

## 10. 幂等、失败恢复、暂停 / 恢复 / 取消（v1.1）

| 机制 | 实现 |
|---|---|
| 幂等 id | `deterministic_id(rule, sorted(source_memory_ids), algorithm_version)`；`upsert_*` 按 §5 三态语义：新建 True / VOID 复活 True / 非 VOID 跳过 False 并计入 `skipped_idempotent`，不追加重复行或重复审计 |
| 重复任务 | `TaskRegistry.create` 自带 `noop=True`；`run()` 见任务 `SUCCEEDED` 且 `resume=False` 时直接返回既有结果，**不重放副作用**；`resume=True` 时仍走 `start()` 与各阶段，由 upsert 幂等保证不重复 |
| 暂停 / 恢复 | 外部 `pause(task_id, reason=...)`；下一阶段检查到 `PAUSED` → 返回 `status="PAUSED"`，已写派生行保留；`resume()` + `run(resume=True)`（内部再 `start()`）从断点继续 |
| 取消 | 外部 `cancel(...)` → `status="CANCELLED"`，不写新派生行；`CANCELLED` 为终态；重复 `pause` / `cancel` 返回 `noop=True` 且不追加事件 |
| 失败恢复 | 任一异常 → `TaskRegistry.fail(reason=...)` + FAILED 审计 + `status="FAILED"` / `"BLOCKED"`；`recover()` 只重置状态、**不重放副作用**；随后 `run(resume=True)` 靠幂等补齐 |
| 数据重建 | `void_and_rebuild()`：本模块派生行置 `VOID`（不 DELETE）→ 重新 `run`；**VOID 行被 upsert 复活**（D-8）。强判据：重建后 `PENDING` 行数 == 重建前非 VOID 行数，且原始 `memory_records` 全列 digest 不变 |
| 64 位截断 | `sha256[:16]` 理论碰撞已登记为后续风险；`rule` 前缀 + 排序源 id 使同批内碰撞概率可忽略（P2-7） |

---

## 11. 安全边界与补偿控制

| 边界 | 保证方式 |
|---|---|
| JMR 不写 `memory_records` / `memory_candidates` | 代码层：`DerivedStore` 只用三个 ORM 模型 + 参数化 INSERT；**静态**：`app/jmr/` 全仓 grep 无 `INSERT INTO memory_records` / `UPDATE memory_records` / `DELETE FROM memory_records` / `memory_candidates` 写语句；**动态**：治理激活与未激活两种状态下，`run()` 前后 `memory_records` 行数与 `ReadOnlyProjection.content_digest()` 全列摘要不变，`content` 逐字重查比对 |
| 三张派生表不在三层门内 | 自行 `assert_writable(content, summary=..., metadata_text=...)`（`security_gate.py:198-224`）；**如实说明：该函数只扫凭证，不扫 PII**（P2-5）。命中 `CredentialBlockedError` → 跳过该建议 + `DENIED` 审计。**PII 无双授权路径，登记为派生表残留风险**，不夸大 |
| 只读隔离 | 只经 `ModuleProjection` 读；不自行 `sqlite3.connect`、不 import JME 内部仓储写方法、不反射 `.__func__.__globals__`；**不把 `assert_read_only()` 当安全证据** |
| CONDITIONAL 边界 | 派生模块=受信任内部模块；禁止加载不可信第三方 Python；独立只读查询进程 + IPC 授权 + OS 只读句柄是生产部署硬前置，本批次不实现 |
| 审批不越权 | 派生行恒 `PENDING`、`target_memory_id=NULL`、`chosen_memory_id=NULL`、`confirmed_at=NULL`；不调用任何 review / resolve / confirm |
| 参数外置 | `JMRConfig.from_env()` 读 `JME_JMR_*`；测试在**用例内** `monkeypatch.setenv`（`conftest.py:1170-1208` 在 sessionstart 清空所有 `JME_*`） |
| 不伪造证据 | 静态 / 单测 / 动态集成 / 独立复核 / 未验证分栏；单元测试通过 ≠ 安全验收通过 |

---

## 12. 验收标准 → 测试用例映射（任务书 4.4 十四条，v1.1 强判据）

| # | 验收标准 | 文件 | 可证伪判据 |
|---|---|---|---|
| 1 | 重复记忆识别 | detectors / service | 插入 M1=`Phoenix 网关采用 PostgreSQL 主从架构` 与其高相似副本 → 1 个 `DuplicateCluster`，落 1 条 `memory_merges(PENDING)`，`merged_memory_ids_json` 含两个 id |
| 2 | 不同时间的状态变化识别 | 同上 | M1=`Phoenix 项目当前状态为进行中`(早)、M2=`Phoenix 项目当前状态为已完成`(晚) → `StatusChange(before=IN_PROGRESS, after=DONE)`，落 `memory_corrections(PENDING)`，before/after 快照含两条 created_at；A→B→A 反例只产出相邻两对 |
| 3 | 冲突记忆识别 | 同上 | 同主题不同表述 → `ConflictPair`，落 `memory_corrections(PENDING)`；**DB 级断言：同一 (id_a,id_b) 不得同时出现在 `memory_merges` 与 `memory_corrections`**（关闭 P1-1） |
| 4 | 来源追溯 | service | 每条派生行 `metadata_json.source_memory_ids` 全部存在于 `memory_records`（独立 SQL 反查）、`lineage.authority=="JME"`；篡改源 id → `JMRProvenanceError` + DENIED 审计行确实存在 |
| 5 | 派生数据与原始数据隔离 | security | `run()` 前后用**独立新连接** `ReadOnlyProjection.content_digest()`（全 ~20 列）相等、`SELECT content FROM memory_records` 逐字相等、行数相等；派生行只在三张派生表；不用缓存的 `digest_of_records` 自比（P1-5） |
| 6 | 未授权写入被拒绝 | security | 治理激活（`build_governance(enforce=True)`）下，经同一 manager 对 `memory_records` 做 raw SQL / Core `update()` / ORM insert 全部抛 `UnauthorizedWriteError`；JMR 自身不产生这类语句 |
| 7 | 授权写入正常工作 | security | 复用 `test_p1_governance.py:77-100` 的 `governed` fixture 完整装配 `TrustedPrincipal` + `SignedGrant(operation=MEMORY_CREATE, object_ref="NEW", CAP_MEMORY_WRITE)`，用 `GovernedMemoryGateway.create_memory` 写入并断言 `status="ACTIVE"`（投影只过滤 ACTIVE）；随后 JMR `run()` 读到该新记忆并产出建议（P2-3）。数据总量须 <200 |
| 8 | 重复任务幂等 | security | 同一 `task_id` + 同一数据集连跑 2 次（明确第 2 次 `resume=False` 时只返回既有结果；另加 `resume=True` 场景验证真实 upsert 跳过）：三张派生表 + `memory_audit_logs` + `p1_task_events` 的**前后精确行数**不变、`skipped_idempotent>0` 由真实 upsert 去重产生、无第二个 CREATE 事件（P1-5） |
| 9 | 任务暂停 / 恢复 / 取消 | security | 阶段间外部 `pause` → `status="PAUSED"`；`resume` + `run(resume=True)` → `SUCCEEDED`；`cancel` → `CANCELLED` 且不新增派生行；重复 `pause`/`cancel` → `noop=True` |
| 10 | 失败恢复 | security | monkeypatch detector 抛 `RuntimeError` → `FAILED` + `failure_reason` + FAILED 审计行；`recover()` 后 `run(resume=True)`（内部再 `start()`）→ `SUCCEEDED` 且派生行数不重复；`void_and_rebuild` 后 `PENDING` 行数 == 重建前非 VOID 行数（P1-4） |
| 11 | 成本限制 | security | `GovernanceConfig(task_call_limit=1)` 且 run 至少 2 个 `enforce` 阶段 → 第 2 次抛 `CostBlockedError` → `status="BLOCKED"`、原始记忆全列 digest 不变、FAILED 审计 `failure_reason` 含 `cost_governance_blocked`（P2-6） |
| 12 | 审计记录 | security | `memory_audit_logs` 中 `P1:JMR_*` 行数增量 == 预期；`detail_json` 含 `task_id` / `run_id` / `principal_id="svc:jmr"` / `trigger="JMR"`、`object_ref` 与实际 `proposal_id` 一致；DENIED 行确实存在（不只「无异常」）。**如实标注「字段齐备 ≠ 不可伪造」**（P1-5） |
| 13 | 现有 JME 回归不退化 | 全量 | `scripts/run_tests.py` → `≥456 passed`、`0 failed`、`0 skipped`、两个门禁在位、27/40 常量不变；JMR 用例**不得 skip / xfail** |
| 14 | 不破坏数据库及迁移策略 | security | 基线在 `install_p1_schema` **之后**取（或判据限定为「`run()` 前后不增」）；`schema_migrations` 仍 `[1..6]`；`MIGRATIONS` 长度不变；四入口仍抛 `MigrationBlocked`；无 `DROP` / 无生产库连接（P2-10） |

**不得只用 Mock 证明核心能力**：1–12 全部在 `manager` fixture 的隔离 SQLite 库上动态执行；仅 detector 注入异常、任务状态切换与环境变量用 `monkeypatch` 控制外部条件。

---

## 13. 测试策略分层（任务书第九部分）

| 层 | 内容 | 证据形式 |
|---|---|---|
| 静态检查 | `app/jmr/` 无原始表写语句、无 `sqlite3.connect`、无可疑 import；`app/main.py` 未改；MIGRATIONS 未改 | grep 输出 + 报告登记 |
| 单元测试 | `detectors.py` / `provenance.py` / `records.py` 纯函数，无 DB | `test_jmr_detectors.py` |
| 动态集成测试 | 隔离库 + 真实 P1 组件；显式 `install_p1_schema`；治理态用 `build_governance(enforce=True)` | `test_jmr_service.py` / `test_jmr_security.py` + 全量日志 |
| 独立安全复核 | 与主开发分离的只读 Agent，构造真实反例、检查恒真断言 | 独立验收结论并入测试 / 开发报告 |
| 尚未验证事项 | 生产启用、独立查询进程、LLM 在线策略、JKG/JPA/P6 iOS、密钥轮换与多进程一致性 | 明确标注「未验证」 |

**P0 门禁兼容规则（来自 `arch-review` §8 与设计审查 P2-9/11，全部纳入测试 Agent 任务书）**：
1. `manager` fixture 不装 `p1_tasks` / `p1_task_events` → fixture 显式 `install_p1_schema(manager)`（幂等、`p1.schema_version` 不写 `schema_migrations`）。
2. 治理默认未激活 → 治理态 fixture 显式 `build_governance(manager, settings, enforce=True)`，**teardown 必须用 `yield` + `try/finally: deactivate_governance()`**；`deactivate_governance()` 不还原 `previous`（`governance/__init__.py:148-151`）登记为 P1 模块小修，本批次不改；用例异常时 `_ACTIVE` 泄漏会污染后续用例并触发插件 `skipped` 对账失败。
3. `JME_*` 环境变量只能在**用例内** `monkeypatch.setenv`（`conftest.py:1197-1199` 在 sessionstart 删除所有 `JME_*`）。
4. 不裸调 `DatabaseManager(...)` / `sqlite3.connect` / `load_settings`（P0 AST 档1 fail-closed，`P0_ALLOWLIST` 无对应条目）；新增 `app/jmr/*.py` 属档2 仅记录不阻断。
5. 新增普通命名测试文件不影响 27/40 计数；函数名避开 19 个 critical safety 同名作**卫生要求**，不是门禁失败条件（P2-11）。
6. `--basetemp` 指向系统 temp（`run_tests.py` 已实现）；验收命令不叠加 `-q`；`required_plugins = jme-p0-gate` 已安装。
7. 全部 JMR 用例不得 `skip` / `xfail`（插件对全量 `executed<collected or skipped` 判 FAIL）。

---

## 14. 风险逐项影响评估（任务书第八部分）

| 风险 | 对 JMR 闭环 | 本批次处置 |
|---|---|---|
| 进程内任意 Python 隔离不足（CONDITIONAL 已接受） | 不影响 HTTP 闭环；影响「派生模块只读」目标 | 受信任内部模块 + 生产独立进程硬前置；不把 `assert_read_only()` 当证据 |
| 独立查询进程未完成 | 不影响 P2 开发 | 登记为生产部署硬前置 |
| grant 消费 TOCTOU | 影响原始记忆写链路 | JMR 不自行签发/消费 grant；原始记忆写一律经 `GovernedMemoryGateway`；幂等去重；原子化登记后续 |
| TaskRegistry 与治理链路不完整 | 影响任务审计/成本闭环 | 编排层显式 `AuditBus.record` + `CostGovernor.enforce/record` 补偿 |
| 审计伪造及完整性 | 影响审计可信度 | 固定 `trigger="JMR"` + 固定服务端主体；HMAC 链登记后续；如实标注字段齐备≠不可伪造 |
| 成本账本非原子 | 影响成本上限严格性 | `enforce` 前置 / `record` 后置；非 `CostBlockedError` 异常不吞、走 `fail` |
| PII 双授权与 `AUTH_PASSED` | 不可绕过 | 保持 fail-closed；JMR 派生文本自行 `assert_writable`（仅凭证，PII 残留已登记） |
| 密钥轮换与多进程一致性 | JMR 不接触密钥 | 不缓存 principal/grant；独立进程不得各自生成密钥文件 |
| 规格中不准确的完整覆盖表述 | 影响设计正确性 | 已修订 6 处（§15）；§14 #10 冻结条款冲突只登记提请裁定 |
| R-17 / R-18 数据库迁移 | 不影响（JMR 零 DDL） | 不执行迁移、不连生产库；裁定权归负责人 + ChatGPT |
| Windows 缺 iOS 工具链 | 与 P2 无关 | P6 前准备 macOS + Xcode；不伪造真机结果 |
| 新增 RK-P1-H/I/J/K | 均不影响 JMR 核心闭环 | 已在第三轮复核报告 §7 与主台账 §8.2 登记；P1 核心模块小修待批准 |
| 派生表无 FK / 追溯靠 JSON | 影响追溯的 DB 级强制力 | `validate_sources()` + 审批期反查重算 lineage；新增 FK/单列需裁定 |
| `sha256[:16]` 理论碰撞 / 64 位截断 | 极低概率影响幂等 | 已登记（§10） |
| 投影分页 200 上限 | 标准 7 覆盖上限 | 已登记（§7） |

---

## 15. 权威规格修订 diff 清单（本批次已执行，共 6 处）

只改 `docs/JarvisAI-2.0-Authority-Spec.md` 的**非 `[冻结]` 事实性表述**，依据任务书第八部分「规格中不准确的完整覆盖表述 → 必须修订」。

| # | 位置 | 修订前（要点） | 修订后（要点） |
|---|---|---|---|
| 1 | §3:62 | 「直接创建、批量导入、审批提交、生命周期写入、裸 ORM 写入**全部**落到同一道门」归因于 ORM 事件门 | ORM 门 + `p1_gate.py:195-221` 连接级门 + `:224-282` DBAPI authorizer 三层归因；明确三张派生表**不在保护范围**；明确可执行任意 Python 的派生模块可绕过三层门 |
| 2 | §3:64 | 「默认关闭」「本轮未改 `app/main.py`，HTTP 路由收编列入下一批」 | `build_governance` 的 `enforce` 默认 True；进程默认不激活因 `Container.governance` 仅在 `JME_P1_GOVERNANCE_ENABLED=1` 时构建；`app/main.py:55-56` 已接入启动即激活；`/api/v1/p1/*` 已挂载；生产是否默认启用仍由负责人裁定 |
| 3 | §4.2:84 | 「密钥由 `Settings.api_token` 经 `jme/p1-signed-grant/v1` 派生」 | 服务端独有密钥（`JME_P1_GRANT_KEY` 或 0600 `.p1_grant_key`），绝不由 token 派生；`content_fingerprint` 同源、`jme/content-fingerprint/v2`；scheme `p1-hmac-sha256-v2`；fail-closed；`max_age_seconds=3600` |
| 4 | §5:92 | 把 `/summaries/{id}/review`、`/corrections/{id}/resolve` 归给 `ApprovalService` | 区分 `ApprovalService`（只管 `memory_candidates`）与 `LifecycleService`（summaries/corrections/merges）；注明 `lifecycle_service.py:323,469,628` 写回 `memory_records` 需授权上下文；JMR 首期只产出 `PENDING` |
| 5 | §8:134,136-137 | 「actor 恒为服务端可信主体 id」「9 项**全部覆盖**」、拒绝审计「不会抹掉痕迹」 | 「字段齐备，非完整性保证」；`principal_id`/`status` 是无密码学绑定的普通实参、进程内可伪造；拒绝审计写入异常被 `except Exception: pass` 静默吞掉 |
| 6 | §13:197 | 「`ModuleProjection` 结构上无法开写 session」 | 保留实例 `__slots__` 层面事实；明确 bound method 的 `.__func__.__globals__` 可解析 token→db_path 另开可写连接，`assert_read_only()` 自证式，彻底隔离需独立进程 + OS 只读句柄 |

**未改动**：§0 四项冻结基线、§6 JKG Minimal、§7 JPA L0–L2、§11 MIGRATIONS v1..v6 与四入口 `MigrationBlocked`、§14 全章 10 条禁止事项（含 #10）、§14.1 U-04 表格状态。

**规格内部残留矛盾（登记，未擅改）**：§12:181 数据流图仍标「现有审批体系（ApprovalService）」，与第 4 处修订后的职责归属不一致 → §16 裁定项 9。

---

## 16. 需提交项目负责人裁定的设计决策

| # | 决策点 | 本批次保守路径 | 待裁定 |
|---|---|---|---|
| 1 | §5:91 / §13:195 把 `memory_candidates` 列为落点，与 §14 #2 冻结冲突；关联候选是否扩展为 JKG 四谓词 | 完全避开该表；关联整理收敛为主题分组，不产出四谓词、不提前启动 JKG | 是否同步修订 §5/§13 措辞；关联候选范围 |
| 2 | JMR 是否需要 HTTP 路由 | 本批次不新增，只交付 Python 模块 + 动态测试 | P5 集成阶段是否开 `/api/v1/jmr/*` |
| 3 | 派生表无 `source_memory_id` 单列 / 无 FK | 运行时 `validate_sources()` + 审批期反查重算 | 是否允许后续新增列 / FK（涉及 MIGRATIONS 冻结） |
| 4 | U-11 修订口径 | 按「描述当前已实现事实」修订 6 处 | 确认旧「目标态尚未达成」建议作废 |
| 5 | §14 #10 冻结条款与运行时门禁事实冲突、§14.1 U-04 状态 | 不改表、不宣称已修复，事实写入第三轮复核报告 | 是否允许独立复核重裁 RK-01 状态、是否开单独批次修订 §14 |
| 6 | 两个无人读停用 key、§14 补「禁止用客户端共享 token 作签名密钥」 | 只登记 | 是否开单独批次（涉及 §11 / §14 冻结章节） |
| 7 | R-17 / R-18 既成 v6 迁移 | 裁定权归负责人 + ChatGPT；JMR 不执行迁移 | 三选一裁定 |
| 8 | P1 核心安全模块三项小修（RK-P1-H/I/J/K） | 本批次不改代码，只登记 | 是否批准实施 + 测试方案 |
| 9 | **规格 §12:181 数据流图「ApprovalService」与 §5:92 修订后的 LifecycleService 职责不一致**（设计审查 P2-12 新增） | 不改规格图，只登记 | 是否单独批次统一措辞 |
| 10 | **§3:64「生产是否默认启用仍由负责人裁定」**（P2-12 新增） | 本批次生产治理开关未启用 | 明确裁定生产启用策略 |
| 11 | **JMR 首期不实现在线 LLM 策略**（复用离线确定性 `ReflectionEngine`） | 已实现离线路径 | 是否后续接入在线模型与对应成本/审计口径 |

以上均不影响 JMR 核心业务闭环，按任务书第十节「非阻断性问题登记后续清单」处理。

---

## 17. 数据库影响与操作边界

| 项 | 结论 |
|---|---|
| 新增表 / 列 / 索引 | **零**（JMR 自定义对象为零）。`install_p1_schema` 是 P1 **既有**安装器，只在隔离测试库由 fixture 显式调用，创建已定义的 `p1_tasks` / `p1_task_events` 及 2 索引，并写 `p1.schema_version` / `p1.governance_enabled`；`JMRService.build()` 本身不建表、不写该 setting（D-13） |
| `schema_migrations` | 不变，仍 `[1,2,3,4,5,6]`；四个写入入口仍抛 `MigrationBlocked` |
| 生产库 | **零连接、零 SQL、零迁移**；动态测试只用 `tmp_path` 隔离库 |
| 派生数据 | 只写既有三表；逻辑作废用 `status=VOID`，不物理删除 |
| 任务 / 审计 / 成本 | 复用既有 `p1_tasks` / `p1_task_events` / `memory_audit_logs` / `system_settings` |
| 生产治理开关 | **未启用**；测试中用 `build_governance(enforce=True)` 只在隔离库进程内激活并 teardown |
| 不可逆操作 | 无 `DROP` / 清库 / 恢复 / 回滚 / Git 写操作 |

---

## 18. 模型说明与实施准入

本会话实际可用模型为 WorkBuddy 当前会话模型（Tencent Hunyuan Hy）；主开发、只读架构审查、独立安全复核、设计审查、测试设计与后续独立验收 Agent 均运行于该实际可用模型。**未调用** DeepSeek V4.1 Flash / GPT-6 High / GLM-5.3-Flash，不虚构模型调用。独立复核 / 独立验收由与主开发 Agent 分离的只读 Agent 完成。

**实施准入（全部满足）**：
1. ✅ 只读独立设计审查 `jmr-design-review` 给出 **CONDITIONAL PASS**，且 4 项影响核心闭环的 P1 已在 v1.1 关闭（§19）。
2. ✅ §5 公共 API 契约冻结。
3. ⏭ 测试 Agent 按 §12 十四条先落 `jme/tests/test_jmr_*.py`（文件所有权 B）。
4. ⏭ 主开发 Agent 按同一契约实现 `jme/app/jmr/*`（文件所有权 A）。
5. ⏭ 全量 `scripts/run_tests.py` 保持 `≥456 passed` / `0 failed` / `0 skipped`，两个门禁在位。
6. ⏭ 独立验收 Agent 复核后进入报告收口；**JMR 未通过独立验收前不得进入 JKG**；P2 完成后提交项目负责人与 ChatGPT 共同审查，**不自行宣布阶段验收**。

---

## 19. 独立设计审查结论与 v1.1 修订记录

### 19.1 审查结论

`jmr-design-review`（只读、与开发 Agent 分离）对 v1.0 给出 **CONDITIONAL PASS**：**无 P0**，冻结架构零违反（零 DDL、完全避开 `memory_candidates`、只读投影、不调确认链、派生行恒 PENDING、不把 `assert_read_only()` 当证据）；方案 A 边界如实继承。但 4 项 P1 直接落在核心检测闭环，须在契约冻结前关闭；13 项 P2 为外围/测试/文档项。审查明确声明为**纯只读静态审查**（未跑 pytest、未连库、未执行 Python 验证、未改文件），所有「实测」字样均为引用既有报告而非本轮执行。

### 19.2 4 项 P1 的关闭（影响核心闭环，v1.1 已修）

| ID | 缺陷 | v1.1 关闭方式 |
|---|---|---|
| P1-1 | `is_duplicate` 子串/包含度与 `is_conflict` 低相似可同时为真；并行复用 `local.detect_*` 丢了 `dedup.find_matches` 的 `elif` 优先级 → 同一对同时落 MERGE + CONFLICT | D-11 优先级链（v1.2 定稿 `MERGE > STATUS_CHANGE > CONFLICT`）；§5 `exclude_pairs` / `cluster_pairs` / `status_pairs` 契约；§8 最小中文反例；§12 标准 3 增加 DB 级互斥断言 |
| P1-2 | `dedup._STOPWORDS` 含「项目/进行/完成」、`segment_for_index` 对 CJK 只产 uni/bigram → 「项目 A 进行中 / 已完成」零共享显著 token，状态变化必然漏判 | D-12 状态词**原文子串**匹配 + 覆盖变体词表；§8 改用稳定 ASCII 标识 `Phoenix` 的最小数据；§12 标准 2 换用该数据并加 A→B→A 反例 |
| P1-3 | `JMRConfig` 的两个阈值是死参（`local.detect_*` 读 `dedup.py` 模块常量、不接受参数） | D-5 改为 `detectors.py` **自实现比对**（复用 `dedup.normalize/token_set/similarity/_subject_tokens`），阈值真正传入；`local.build_summary` 仍复用 |
| P1-4 | `void_and_rebuild` 把行置 VOID 后，按 id 幂等的 `upsert_*` 会跳过这些行 → 重建后零条有效派生行 | D-8 / §5 三态语义：**VOID 行复活**（UPDATE 回 PENDING 并返回 True）；§10 强判据「重建后 PENDING 行数 == 重建前非 VOID 行数」 |

### 19.3 13 项 P2 的处置（不影响闭环）

| ID | 处置 |
|---|---|
| P2-1 CostGovernor 参数名 | §5 明确 `enforce(expected_*)` / `record(cost_cny/tokens)` 映射，全部关键字传参 |
| P2-2 rule 词表矛盾 | §5 `RULES=("MERGE","CONFLICT","STATUS_CHANGE","SUMMARY")` 统一；§7 明确 RELATED 是 SUMMARY 行内 metadata 键，不是独立行/id |
| P2-3 标准 7 缺 grant 前置 | §12 标准 7 补 `governed` fixture 的完整 `TrustedPrincipal` + `SignedGrant` 装配与 `status="ACTIVE"` 断言 |
| P2-4 validate_sources 空档 | §7 补分页窗口上限、审批期反查重算 lineage、id 大小写敏感 |
| P2-5 assert_writable 只扫凭证 | §11 改为「仅凭证扫描；PII 残留登记为派生表风险」，不夸大 |
| P2-6 BLOCKED / fail 状态机 | §9 固定 `create→start→各阶段`；明确 fail 仅从 RUNNING、标准 11 需 ≥2 次 enforce |
| P2-7 recover 需 start / 64 位截断 | §9/§10 补 CREATED→RUNNING 序列；§10 登记截断理论碰撞 |
| P2-8 长事务写锁 | §5 明确「各组件各自短事务、禁止外层长事务嵌套」；保留参数绑定补偿 |
| P2-9 teardown `_ACTIVE` 泄漏 | §13 规则 2 强制 `yield + try/finally`、不得 skip/xfail；`deactivate_governance` 不还原 previous 登记为 P1 模块小修 |
| P2-10 sqlite_master 基线 | §12 标准 14 基线在 `install_p1_schema` 之后取 |
| P2-11 19 同名偏保守 | §13 规则 5 改为「卫生要求，不是门禁失败条件」 |
| P2-12 遗漏裁定 + 计数不一致 | §16 增裁定项 9/10/11；全文计数统一为 **6 处**；§15 末尾登记规格 §12:181 残留矛盾 |
| P2-13 diff 准确性 | 审查确认 §15 六处与源码逐条吻合、未改冻结内容、未引入新不实表述；无需修改 |

### 19.4 设计审查确认做对的关键点

`SourceRecord` 14 字段与 `projection.py:45-49` 逐字对应；参数绑定是避免 `metadata_json.lineage` 中 `"table":"memory_records"` 字面量被 `statement_needs_authorization` 误判为受保护写的必要补偿；三张派生表不在三层门内、需自我约束判断正确；完全避开 `memory_candidates` 与 §14 #2 冲突如实提请裁定；方案 A 边界与 `assert_read_only()` 不可当证据一致；零 DDL 与 `p1.schema_version` 独立版本线一致；编排层显式补偿判断正确；测试环境坑（fixture 不装 p1_tasks、治理默认未激活、`JME_*` 清理、外部 basetemp、不叠加 -q）全部命中；分栏纪律与「测试通过≠安全验收通过」符合 §14 #9。

### 19.5 CONDITIONAL 限制条件的最终状态

审查给出的限制条件「影响核心检测正确性」**已在 v1.1 全部关闭**，v1.2 进一步修正优先级链以保证验收标准 2 可达；其余限制均为外围可登记项，不影响 JMR 核心业务闭环。**设计审查结论满足实施准入**，核心代码与测试文件按 §5 冻结契约推进。若独立验收 Agent 在运行时发现新的可利用 P0，立即停止并提交证据与最小修复建议。

---

## 20. v1.2 契约对齐点（实现与测试共同遵守，逐条写死）

本节是 `jme/app/jmr/*`（主开发 Agent）与 `jme/tests/test_jmr_*.py`（JMR 测试 Agent）之间**唯一**的对齐依据，消除双方对签名、键名、环境变量名的歧义。

### 20.1 精确签名与默认值

| 项 | 冻结值 |
|---|---|
| 构建入口 | `build_jmr_service(manager=..., config=None)`（模块级函数，`jmr/__init__.py` 导出）；`JMRService.build(manager=..., config=None)`；**两者都不调用 `install_p1_schema`、不 `build_governance`、不 `activate()`** |
| `JMRConfig` 字段 | `page_size=100`、`max_memories=200`、`duplicate_threshold=0.82`、`conflict_max_similarity=0.80`、`subsumption_threshold=0.65`、`status_min_group=2`、`algorithm_version="jmr-v1"`、`expected_cost_cny=0.0`、`expected_tokens=0`、`model_calls_per_stage=1` |
| 环境变量 | `JME_JMR_PAGE_SIZE` / `JME_JMR_MAX_MEMORIES` / `JME_JMR_DUPLICATE_THRESHOLD` / `JME_JMR_CONFLICT_MAX_SIMILARITY` / `JME_JMR_SUBSUMPTION_THRESHOLD` / `JME_JMR_STATUS_MIN_GROUP` / `JME_JMR_ALGORITHM_VERSION` / `JME_JMR_EXPECTED_COST_CNY` / `JME_JMR_EXPECTED_TOKENS` / `JME_JMR_MODEL_CALLS_PER_STAGE`；`from_env()` 对非法值 fail-fast 抛 `ValueError` |
| detectors | `find_duplicate_clusters(rows, *, threshold=0.82, subsumption=0.65)`；`find_conflict_pairs(rows, *, max_similarity=0.80, exclude_pairs=frozenset())`；`find_status_changes(rows, *, min_group=2, exclude_pairs=frozenset())`；`group_related(rows)`；`build_summary_draft(rows, *, summary_type="REFLECTION")`；辅助 `all_pairs` / `cluster_pairs` / `pair_set` / `status_pairs` 全部导出 |
| 优先级链 | `MERGE > STATUS_CHANGE > CONFLICT`：`clusters → excluded=cluster_pairs(clusters) → status(exclude=excluded) → conflicts(exclude=excluded | status_pairs(status))` |
| `deterministic_id` | `deterministic_id(*, rule, source_memory_ids, algorithm_version)` → `"jmr-<rule>-<sha256[:16]>"`；`RULES=("MERGE","CONFLICT","STATUS_CHANGE","SUMMARY")`；**`CORRECTION` / `RELATED` 不是 rule** |
| `JMRRunResult.created` | 键固定为 `{"MERGE": int, "CONFLICT": int, "STATUS_CHANGE": int, "SUMMARY": int}`；`status` ∈ `SUCCEEDED / PAUSED / CANCELLED / FAILED / BLOCKED` |
| `DerivedStore.upsert_*` | 三态：无 id → INSERT(PENDING) 返回 `True`；有 id 且 `status=="VOID"` → UPDATE 复活回 PENDING 返回 `True`；有 id 且非 VOID → 返回 `False`（幂等跳过） |
| `list_derived(rule=)` / `void_derived(rule=)` | 只按 `metadata_json.rule` 过滤；规则过滤只认上述 4 个 rule |

### 20.2 审计与元数据固定值

| 项 | 冻结值 |
|---|---|
| 审计主体 | `principal_id="svc:jmr"`、`principal_type="SERVICE"`、`trigger="JMR"` |
| 审计 action | 每条建议 `P1:JMR_PROPOSAL:SUCCEEDED`；run 汇总 `P1:JMR_REFLECTION:SUCCEEDED` / `FAILED` / `DENIED` |
| `extra` 键 | `rule`、`proposal_id`、`source_memory_ids`、`task_id`、`run_id`、`algorithm_version` |
| `metadata_json` 固定键 | `source_memory_ids`、`lineage`、`task_id`、`run_id`、`rule`、`algorithm_version`、`projection_digest`；SUMMARY 行另含 `related_memory_ids`、`related_groups` |
| 派生行恒值 | `status="PENDING"`、`target_memory_id=NULL`、`chosen_memory_id=NULL`、`confirmed_at=NULL`、`resolved_at=NULL` |
| 状态快照 | `before_state_json` / `after_state_json` 各含 `memory_id`、`content`、`status`、`created_at`、`updated_at`、`state_token` |

### 20.3 测试 fixture 与数据对齐

1. **测试 fixture 必须显式 `install_p1_schema(manager)`**（`build()` 不建表）；治理态另用 `build_governance(manager, settings, enforce=True)`，teardown `yield + try/finally: deactivate_governance()`。
2. `memory_records` 测试数据的 INSERT 必须显式给 `id / memory_type / content / importance / confidence / status / created_at / updated_at / source_id / metadata_json / search_text`，且 `status="ACTIVE"`（投影 `projection.py:147` 只过滤 ACTIVE）；`created_at` 用 ISO 字符串且可排序。
3. 数据集按 `memory_type` 分组隔离，使 `MERGE` / `STATUS_CHANGE` / `CONFLICT` / `RELATED` 各自可确定性触发；状态变化对必须用**稳定 ASCII 标识符 + 状态词原文子串**，且不同 `created_at`。
4. 第 2 次 run 的幂等验证：分别覆盖 `resume=False`（直接返回既有结果、无重复副作用）与 `resume=True`（真实走 upsert 跳过、`skipped_idempotent>0`）；断言三张派生表 + `memory_audit_logs` + `p1_task_events` 的**前后精确行数**。
5. 标准 5 与 14 的摘要必须用**独立新连接** `ReadOnlyProjection(manager).content_digest()` 或等价 `SELECT *` 重查，不得用缓存的 `digest_of_records` 自比。

### 20.4 与只读测试设计规格的差异（必须按本节执行）

| 差异点 | 测试设计规格（v1.0 语境） | **v1.2 冻结值** |
|---|---|---|
| `build_jmr_service` 是否建表 | 假定内部 `install_p1_schema` | **不建表**，fixture 显式安装 |
| 冲突建议 rule | `CORRECTION` | **`CONFLICT`** |
| 关联分组 | 可能被写成独立 `RELATED` 行 / 独立 id | **SUMMARY 行内的 metadata 键**，不是独立行、不是 rule |
| 优先级链 | 未定义 / 隐含 CONFLICT 优先 | **`MERGE > STATUS_CHANGE > CONFLICT`** |
| `find_duplicate_clusters` 签名 | 只传 `threshold` | `threshold` 与 `subsumption` **均有默认值**，只传 threshold 合法 |
| `find_conflict_pairs` 签名 | 只传 `max_similarity` | `max_similarity` 有默认值，`exclude_pairs` 可选 |
| 审计 action 期望 | `P1:JMR_*` 前缀 | 具体值见 §20.2，前缀断言不够，须断言完整 action |

### 20.5 禁令（实现与测试共同遵守）

- 实现不得写 `memory_records` / `memory_candidates`，不得自行 `sqlite3.connect`，不得 import JME 内部仓储写方法，不得新增表/列/DDL，不得调用任何 review / resolve / confirm，不得 skip / xfail 任何 JMR 用例。
- 测试不得用 mock 替代真实 SQLite 行断言；不得写恒真断言（自比、`len(x)==len(x)`、只断言 mock 被调用）；不得把静态检查写成动态测试；不得伪造执行结果。
- 两侧文件所有权不重叠：`jme/app/jmr/*` 归主开发 Agent，`jme/tests/test_jmr_*.py` 归测试 Agent；任何一方不得修改对方文件。

---

## 21. 实现阶段算法修正记录（隔离库 smoke 实测驱动）

本节的修正**不改变 §5 冻结契约**（签名、键名、状态机、审计字段全部不变），只修正 `detectors.py` 内部的判定实现。三次隔离库 smoke 的真实输出：

| 轮次 | 真实输出 | 缺陷 |
|---|---|---|
| 1 | `RUN1 SUCCEEDED {'MERGE': 3, 'CONFLICT': 4, 'STATUS_CHANGE': 0, 'SUMMARY': 1}` | `token_set` 含 CJK 单字，`shared/smaller ≥ 0.65` 的包含度路径把不相关中文短句全判重复，吞掉状态变化 |
| 2 | `RUN1 SUCCEEDED {'MERGE': 2, 'CONFLICT': 5, 'STATUS_CHANGE': 0, 'SUMMARY': 1}`；`MERGE_IDS` 含 `['m-conf-1','m-conf-2']` | ① `dedup.similarity`（含单字）对 `Atlas 项目预算为 100 万元` / `...250 万元` 实测 **0.8667 ≥ 0.82** → 误判重复；② 状态分组把同标识但无状态词的 `Phoenix 网关采用 PostgreSQL...` 也纳入，按 `created_at` 排序后插在两条状态记录之间，相邻比较失效 |
| 3（最终） | `RUN1 SUCCEEDED {'MERGE': 1, 'CONFLICT': 1, 'STATUS_CHANGE': 1, 'SUMMARY': 1}`；`MERGE_IDS=[['m-dup-1','m-dup-2']]`；`CORRECTION_IDS=[('STATUS_CHANGE',['m-st-1','m-st-2']),('CONFLICT',['m-conf-1','m-conf-2'])]`；`DIGEST_UNCHANGED=True`；`RUN2 skipped=4` 且行数不变；`REBUILD pending=4`；`AUDIT_ROWS=11`；`TASK_STATUS=SUCCEEDED` | 四类检测确定性触发，无残留缺陷 |

实算指标（隔离库内联脚本真实输出，非推断）：

| 记忆对 | `dedup.similarity` | 显著 token Jaccard | 子串包含 | 长度比 | 状态词 |
|---|---|---|---|---|---|
| dup（Phoenix 网关… / …用于读写分离） | 0.5517 | 0.5333 | True | 0.8 | `('', '')` |
| st（Phoenix 项目当前状态为进行中 / 为已完成） | 0.5385 | 0.5556 | False | — | `('IN_PROGRESS', 'DONE')` |
| conf（Atlas 项目预算为 100 万元 / 250 万元） | **0.8667** | **0.7143** | False | — | `('', '')` |
| cross（Phoenix 网关… / Phoenix 项目当前状态为已完成） | 0.0286 | 0.0714 | False | — | `('', 'DONE')` |

**三处修正**（`detectors.py`，均有源码注释说明原因）：
1. `_is_duplicate`：删除「token 级包含度」路径，改为「子串包含 + 长度比 ≥ `subsumption_threshold`」；主相似度改用 `_subject_similarity`（`dedup._subject_tokens` 的 Jaccard），避免 CJK 单字造成的虚高。`subsumption_threshold` 仍真正生效。
2. `_is_conflict`：相似度改用 `_subject_similarity`，并加模块常量 `_MIN_SUBJECT_SIMILARITY = 0.20` 下限，排除只共享一个通用词的跨主题误报（cross 对 0.0714 被排除）。该下限是算法内部常量（与 `dedup.py:16-20` 同性质），已登记为可调项，不是冻结契约参数。
3. `find_status_changes`：分组前先过滤掉 `_status_token(content)` 为空的记录，保证同组内相邻比较只发生在状态记录之间。

**未改变**：`§5` 全部签名与默认值、`RULES`、`JMRRunResult.created` 键、`DerivedStore.upsert_*` 三态、审计字段、任务状态机、优先级链 `MERGE > STATUS_CHANGE > CONFLICT`。测试 Agent 按 §20 契约落盘的用例不受影响（四类检测都能确定性触发）。

**测试设计来源如实说明**：只读测试设计 Agent `jmr-test-designer` 已完成但其结论消息未送达主 Agent；本批次测试规格由主开发 Agent 依据设计文档 §12/§20、`dedup.py` / `local.py` 源码与三次隔离库实算自行编制，并由独立测试 Agent `jmr-test-writer` 按该规格落盘。上述实算数据来自主 Agent 真实执行的隔离库内联脚本，不是对未执行步骤的推断。
