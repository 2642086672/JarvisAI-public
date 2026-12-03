# JarvisAI 2.0 · JMR-02-CONFLICT-WRITE-01 · 冲突分类写入链路阻断报告

**任务标题：** 冲突分类写入链路开发  
**任务编号：** JMR-02-CONFLICT-WRITE-01  
**任务类型：** 核心功能修复  
**项目目录：** D:\JarvisAI  
**建议执行模型：** HY4  
**实际执行模型：** Claude Haiku 5.5  
**附加模型：** 无。

**任务状态：** BLOCKED / NEEDS OWNER DECISION  
**本轮处理：** 按任务书第 3、7 节停止实现；仅完成只读核验、Git/文件哈希记录和本报告生成。未修改代码或测试。

## 1. 任务目标

修复冲突提案写入链路中 `conflict_class` 缺失的问题，使冲突检测结果能够生成、传递、保存并由现有查询逻辑读取。

## 2. 开发前检查

执行检查：

- 当前分支、HEAD、工作区计数与目标文件 SHA-256。
- `detectors.py`、`service.py`、`store.py`、`query.py`、响应 schema 与测试的调用/引用。
- Authority-Spec、P2 架构设计、唯一整合报告、任务拆解及其历史开发/审查报告。
- 枚举、语义映射、写入来源与查询消费链路。

未发现未提交工作的覆盖迹象；后续工作区里新增的本报告被视为本轮交付，不触碰既有未提交内容。

### 2.1 开发前 Git 与文件哈希

| 项目 | 实际记录 |
|---|---|
| 分支 | `main` |
| HEAD | `bd3361b987d9865f853fc61dfc10a0819d757499` |
| 工作区计数 | 243（完成本报告后增量为本交付报告自身；未做任何 Git 写操作） |
| `jme/app/jmr/detectors.py` | 2cc7aac162a56263bc072407ce26b28c65f7e58aaae6ba1dad8a97851f900e00 |
| `jme/app/jmr/service.py` | ae980e24e307d1f8c0f17fda02082c08665569f245344419925ce546b636605c |
| `jme/app/jmr/store.py` | 4162ceb929e281254cfb579418cda191c98fd27905a6f377e9a3c5e60dfd2d46 |
| `jme/app/jmr/query.py` | e84880780195781725969832bce7af4e8ce3e17386e8be6229a220c1cd136233 |
| `jme/app/schemas/jmr.py` | 0ab960c4395ccddec4cb1172191d2191a24490c4b0a77c9231ed4eec0400a016 |
| `docs/JarvisAI-2.0-Authority-Spec.md` | 067ccc3b3e3e6488ff5ef49b99127f87e62a8ebf64fc7394c0f2a87644ee5694 |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md` | 300ce12ba28c2e410f772ac30d76c6760472a97bf0632c45e5b86051a559a01a |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-Consolidated-Report.md` | 164f6de6c1c37e1204e2abe38386d3285e5d76a89ca836788c335025775c2567 |

## 3. 现有链路核验结果

### 3.1 检测器

`ConflictPair` 目前仅有 `memory_id_a`、`memory_id_b`、`reason`、`confidence` 四个字段（`jme/app/jmr/detectors.py:70-74`）。`find_conflict_pairs` 只在既有冲突谓词成立时产生固定 reason：同一主题但表述不一致，需要人工确认哪条正确（`jme/app/jmr/detectors.py:280-305`）。全仓库没有 `conflict_class` 写入点，也没有权威的分类条件、优先级、阈值或分类字段生产规则。

### 3.2 服务与存储

`service.py` 写入 CONFLICT 时，metadata 仅包含 `confidence`，没有 `conflict_class`（`jme/app/jmr/service.py:433-458`）。`DerivedStore.upsert_correction` 只保存已构造的 `metadata_json`（`jme/app/jmr/store.py:102-140`），不会自行生成分类。

### 3.3 查询与契约

查询层能够读取并过滤已有元数据中的 `conflict_class`，响应 schema 也仅定义该字段的候选值和“只适用于 CONFLICT”的约束（`jme/app/jmr/query.py:43,145-165,315-327`；`jme/app/schemas/jmr.py:25-35,70,86-88`）。这些只是消费和值域约束，不构成生成、分类条件或映射规则。

## 4. 权威依据核验

| 检查对象 | 实际发现 | 能否作为映射依据 |
|---|---|---|
| Authority-Spec | 只规定 JMR 不建事实冲突表、复用 `memory_corrections`，未定义 `conflict_class` 枚举、映射、生成算法或写入要求。 | **不能** |
| P2 架构设计与唯一整合报告 | `conflict_class ∈ {FACT_CONFLICT, TIME_UPDATE, WORDING_DIFF, INSUFFICIENT_INFO}`，但明确标注【新增·待确认】。数据表仅列出字段落点；客户端章节只重复展示名称。没有四类各自的确定条件、先后顺序、例外、空值策略或检测器字段契约。 | **不能** |
| JMR-04 任务条目 | 将 `duplicate_class / conflict_class / claim_type` 列为既有 `jme/app/jmr/detectors.py` 的待改输出，并安排追溯元数据补齐；没有四类操作定义或出厂映射。 | **不能** |
| JMR-02 开发、修复和 REVIEW-02 报告 | 明确保留该缺口：写入链路 BLOCKED，需负责人裁定分类映射规则及 `detectors.py` 授权。REMEDIATION-01 亦称四类中仅 `WORDING_DIFF` 有文字证据，但没有正式批准的映射。 | **不能** |
| 现有代码与测试 | 代码只有消费和枚举，测试只覆盖检测过程与优先级，并未断言、生成或消费 `conflict_class`。 | **不能** |

结论：项目已有材料只证明需要该字段，不证明“在什么条件下写入哪一类”。不存在可追溯的领域映射，因而不能按任务书第 3 节自行猜测、冻结某种默认分类或硬编码分类。

### 4.1 特别阻断

`ConflictPair` 若只能改 `detectors.py`，而正式传递需要在 service 层把分类放入 `metadata_json`，同时现阶段的查询和响应 schema 已经定义消费契约，授权范围与必需改动范围不一致。即使负责人现在补批“单类”映射，也仍须追加授权修改 `service.py` 或明确批准把分类写入 detector-layer metadata 的替代路径；本任务不能自行扩大修改范围。

## 5. 修改文件及修改内容

- 本轮**未修改任何源代码或测试文件**。
- `detectors.py`、`service.py`、`store.py`、`query.py`、`jme/app/schemas/jmr.py` 的 SHA-256 与开发前相同（见第 9 节）。
- 唯一写入的项目文件是本报告：`deliverables/reports/JarvisAI-2.0-P2-JMR-02-CONFLICT-WRITE-01-Report.md`。

## 6. 写入调用链

实际、可追溯的调用链如下：

`find_conflict_pairs(rows, max_similarity, exclude_pairs)` → `ConflictPair(memory_id_a, memory_id_b, reason, confidence)` → `JMRService.run()` → `meta(ids, "CONFLICT", {"confidence": ...})` → `DerivedStore.upsert_correction(...)` → `memory_corrections.metadata_json`。

当前链路在 detector-to-service 处没有分类对象，在 service-to-store 处没有分类元数据，故无法产生真实的分类写入。查询层和响应 schema 只能读取已经存在的该字段。

## 7. 测试与结果

| 测试 | 实际执行情况 | 结果 |
|---|---|---|
| 开发前只读检查 | Git、源码、规格、测试引用与哈希 | 已完成 |
| 隔离临时数据库测试 | **未执行** | 因没有合法映射，不生成猜测数据 |
| 正式 pytest / 统一测试入口 | 未执行 | 无代码和测试变更，无法据此验证新行为 |
| 读取链路 | 未重复验证 | 已有审查确认读取链路存在，但本轮未获得真实写入数据 |

没有新增测试失败；也没有因为已有的历史回归或审查发现而伪造通过结论。

## 8. 授权范围与安全

- 是否修改授权外文件：**否**。本轮没有源代码或测试修改。
- 是否覆盖既有未提交工作：**否**。仅新增本报告。
- 是否访问生产数据库：**否**。本轮只读检查本地文件，未连接任何数据库。
- 是否执行迁移、P1 生产治理或 HTTP/Container 集成：**否**。
- 是否修改 JMR-01 状态或十四项验收标准：**否**。
- 是否修改门禁或测试配置：**否**。

## 9. 修改前后哈希

| 文件 | 开发前 | 开发后 | 变化 |
|---|---|---|---|
| `jme/app/jmr/detectors.py` | 2cc7aac162a56263bc072407ce26b28c65f7e58aaae6ba1dad8a97851f900e00 | 2cc7aac162a56263bc072407ce26b28c65f7e58aaae6ba1dad8a97851f900e00 | 无 |
| `jme/app/jmr/service.py` | ae980e24e307d1f8c0f17fda02082c08665569f245344419925ce546b636605c | ae980e24e307d1f8c0f17fda02082c08665569f245344419925ce546b636605c | 无 |
| `jme/app/jmr/store.py` | 4162ceb929e281254cfb579418cda191c98fd27905a6f377e9a3c5e60dfd2d46 | 4162ceb929e281254cfb579418cda191c98fd27905a6f377e9a3c5e60dfd2d46 | 无 |
| `jme/app/jmr/query.py` | e84880780195781725969832bce7af4e8ce3e17386e8be6229a220c1cd136233 | e84880780195781725969832bce7af4e8ce3e17386e8be6229a220c1cd136233 | 无 |
| `jme/app/schemas/jmr.py` | 0ab960c4395ccddec4cb1172191d2191a24490c4b0a77c9231ed4eec0400a016 | 0ab960c4395ccddec4cb1172191d2191a24490c4b0a77c9231ed4eec0400a016 | 无 |

## 10. 未完成事项与风险

- `conflict_class` 仍未由真实检测结果生成，生产 `list_conflicts(conflict_class=...)` 仍可能对真实写入返回空集。
- 历史 CONFLICT 记录若未写入分类，必须继续保持“未知”，不能回填猜测分类。
- 若负责人只批准单条“检测器理由 → 类别”规则，可能与未来 `FACT_CONFLICT`、`TIME_UPDATE`、`INSUFFICIENT_INFO` 的需求冲突，并会误导查询结果。
- 若只在 detector 层修改而无 service 传递授权，分类仍无法进入持久化 metadata。
- 现有查询/响应 schema 虽已冻结候选值，但不能反向成为分类生成依据。

## 11. 待负责人裁定的最小事项

1. 明确四类 `conflict_class` 的判定条件、优先级、缺省策略及检测输入字段。至少应批准一份逐类、逐例、可证伪的映射表。
2. 明确批准的写入位置：将 `ConflictPair` 扩展为携带分类，或在 service 层依据 detector 输出生成分类。
3. 追加修改 `service.py`（把分类写入 `metadata_json`）的授权；如需修改 query/schema，也必须单独列明。
4. 确认历史缺失记录保持为 `null`/未分类，不得回填。
5. 若只批准当前 detector 的 `WORDING_DIFF` 单类语义，应明确同时批准修改 detector 和 service 两处，并确认其他三类暂不产出、查询结果为空是预期行为。

## 12. 最终结论

**BLOCKED / NEEDS OWNER DECISION**

原因：权威材料未提供 `conflict_class` 的生成映射；当前授权又不覆盖必需的 service 写入改动。按任务书第 3、7 节，不能硬编码猜测或扩大范围。等待负责人的书面映射与追加授权。

## 13. 停止声明

任务已按终止条件停止。没有启动下一项任务，没有进入生产环境，没有 HTTP 或 Container 集成。保留全部历史报告、风险登记和现有未提交工作。
