---
title: JKG 规则抽取质量评估（P1-1 / P1-2 / P1-3）
status: 生效
schema: v6（未改动）
rule_version: jkg-rules/2
owner: JKG
related:
  - JKG-INT-04-Lifecycle.md
  - JKG-CORE-01-Core-Design-and-Migration-Plan.md
  - ../../01-架构设计/JarvisAI-2.0-Authority-Spec.md §6
---

# JKG 规则抽取质量评估

本文回答一个问题：**「当前这套关键词抽取规则，抽出来的东西对不对？」**

答案用数字回答，不用感觉回答。所有数字都是在本仓库实测得到的，不是设计目标。

---

## 1. 为什么要有这个文档

在引入本文之前，`jkg/extraction.py` 的质量状态是「8 条规则，看起来都对」。这种状态无法评审：

- 没有人知道规则**漏**了多少句子，因为漏抽不报错；
- 没有人知道规则**错**了多少句子，因为错抽也会写进图；
- 因此也没有人能在加规则时回答「这条规则会让 precision 变好还是变坏」。

本文建立三件事：

1. **一个有独立正确答案的评估集**（P1-1）。答案由人写，不是把抽取器的输出抄回去。
2. **一组精度优先的指标**（P1-2）。多抽扣 precision，漏抽扣 recall，
   「本该不抽却抽了」单独计数。
3. **一个规则准入门槛**（P1-3）。没有指标支撑就不加规则。

---

## 2. 评估方法

### 2.1 标注是独立标准

评估集在 `jme/tests/_fixtures/jkg_extraction_eval.py`，共 **121 条**合成句子，每条带人工标注：

| 字段 | 含义 |
|---|---|
| `expected_nodes` | 正确答案应有的 `(名称, 实体类型)` 全集 |
| `expected_edges` | 正确答案应有的 `(主语, 谓词, 宾语)` 全集 |
| `expected_eligible` | 隐私闸门是否应拒绝整条正文 |
| `expected_skip_reason` | 应报出的稳定 reason code（只标类别码，不标命中值） |
| `must_not_extract` | 精度关键标记：抽出任何东西都是假阳性 |

关键约束：**标注不是 `extract_candidates()` 的回显。** 标注先写，然后才跑抽取器；
两者不一致时，先判断是谁错了。本次开发中出现了 4 处不一致，处理结果是
**3 处判为抽取器缺陷**（`测验`、`self_reference`、`该…属于…`）、**1 处判为标注错误**
（`张三认识张三` 应当保留节点、只丢边）——见 §7。

### 2.2 绝不用生产数据

全部句子为合成句。句式分布参考了真实库的实测分布（§5），但没有一条正文来自真实记忆。
测试 `test_no_production_text_in_corpus` 断言集内不含数据库路径与真实 id 形态。

### 2.3 数据集构成

| 类别 | 条数 | 标注立场 |
|---|---|---|
| `explicit_relation` | 13 | 规则应命中（中英各 4 形态 + 多子句） |
| `narrative_event` | 12 | **不抽取**：叙事句无法诚实转成三元组 |
| `ownership` | 10 | **不抽取**：无 OWNS 谓词，不发明类型 |
| `preference` | 10 | **不抽取**：无 PREFERS 谓词 |
| `project_membership` | 10 | 混合：事件→项目命中；「项目属于类别」不抽 |
| `acquaintance` | 10 | 命中；自指只留节点 |
| `negation_question` | 16 | **必须不抽取** |
| `pronoun_subject` | 10 | **必须不抽取** |
| `sensitive` | 10 | **必须不抽取**（整条正文拒绝） |
| `noise` | 10 | 不抽取，但不算假阳性 |
| `capture_noise` | 10 | **必须不抽取**：捕获是列表 / 字段 / 状语片段 |
| **合计** | **121** | |

`must_not_extract` 覆盖其中 5 个类别（否定疑问 16、代词 10、敏感 10、
`capture_noise` 里的片段类、以及「项目属于类别」这类类型错配），共 **39 条**。

---

## 3. 实测指标

### 3.1 总体（`jkg-rules/2`，121 条）

| 指标 | 实测 |
|---|---|
| `entity_precision` | **100.0%**（56 / 56） |
| `entity_recall` | **100.0%**（56 / 56） |
| `entity_f1` | **100.0%** |
| `relation_precision` | **100.0%**（29 / 29） |
| `relation_recall` | **100.0%**（29 / 29） |
| `relation_f1` | **100.0%** |
| `coverage` | **100.0%**（27 / 27 有条目的 case） |
| `false_positive_cases` | **0** |
| `duplicate_entity_rate` | **0.0** |
| `invalid_relation_rate` | **0.0** |
| `governance_rejection_rate` | **100.0%**（10 / 10 应拒绝） |
| `governance_leaks` | **0** |
| `rule_version` | `jkg-rules/2` |

数字是 100% 的两个原因，都不是「抽取器很强」：

1. **分母小。** 只 56 个节点、29 条边。100% 的置信区间很宽。
2. **标注与规则同源。** 能命中的 7 种形态本来就是为规则设计的；
   真实数据里 99.4% 的句子根本走不到这些规则（§5）。

所以本表只能说明一件事：**在这 121 条已定义形态上，v2 没有抽错。**
它不说明抽取器在真实语料上够用。

### 3.2 分类别

| 类别 | 条数 | eP | eR | rP | rR | 假阳性 |
|---|---|---|---|---|---|---|
| `explicit_relation` | 13 | 100% | 100% | 100% | 100% | 0 |
| `acquaintance` | 10 | 100% | 100% | 100% | 100% | 0 |
| `project_membership` | 10 | 100% | 100% | 100% | 100% | 0 |
| `capture_noise` | 10 | 100% | 100% | 100% | 100% | 0 |
| `narrative_event` | 12 | — | — | — | — | 0 |
| `ownership` | 10 | — | — | — | — | 0 |
| `preference` | 10 | — | — | — | — | 0 |
| `negation_question` | 16 | — | — | — | — | 0 |
| `pronoun_subject` | 10 | — | — | — | — | 0 |
| `sensitive` | 10 | — | — | — | — | 0 |
| `noise` | 10 | — | — | — | — | 0 |

`—` 表示该类别没有任何标注要求抽取，precision/recall 无定义。
**无定义不等于 0，也不等于 100%**——`quality.py` 返回 `None` 而不是 `0.0`，
正是为了让「我们什么都没抽」不被读成「我们抽的全错」。

### 3.3 每条规则

| 规则 | 节点 命中/产出 | 实体 precision | 边 命中/产出 | 关系 precision |
|---|---|---|---|---|
| `zh.works_on` | 12 / 12 | 100% | 6 / 6 | 100% |
| `zh.attends` | 4 / 4 | 100% | 2 / 2 | 100% |
| `zh.belongs_to` | 8 / 8 | 100% | 4 / 4 | 100% |
| `zh.knows` | 17 / 17 | 100% | 9 / 9 | 100% |
| `en.works_on` | 2 / 2 | 100% | 1 / 1 | 100% |
| `en.attends` | 2 / 2 | 100% | 1 / 1 | 100% |
| `en.belongs_to` | 4 / 4 | 100% | 2 / 2 | 100% |
| `en.knows` | 7 / 7 | 100% | 4 / 4 | 100% |

按规则的 recall 不可独立给出：一个漏抽的句子没有 `evidence.rule`，
无法归属到某条规则。这是 `evaluate_by_rule()` 只报 precision 的原因，
也是 §8 准入条件里要求「每条新规则≥3正≥2反」的原因——用正反例代替归因。

### 3.4 rejection reason 分布

| reason code | 次数 | 含义 |
|---|---|---|
| `NEGATED_CLAUSE` | 9 | 否定句，不构成事实 |
| `PERSONAL_SENSITIVE_CATEGORY` | 8 | 个人敏感类别，整条拒绝 |
| `PRONOUN_NAME` | 8 | 主语/宾语是代词 |
| `INTERROGATIVE_CLAUSE` | 6 | 疑问句，不陈述事实 |
| `FRAGMENT_CAPTURE` | 4 | 捕获跨列表 / 字段标签 |
| `ADVERBIAL_CAPTURE` | 3 | 捕获是状语短语 |
| `NON_NAMING_CAPTURE` | 3 | 捕获是指示代词 + 量词 |
| `CLASSIFICATION_PHRASE` | 1 | 捕获是类别名而非实体名 |
| `SELF_REFERENCE` | 1 | 自指关系 |
| `AMBIGUOUS_CLAUSE` | 1 | 同句多次命中同一关键词 |
| `CREDENTIAL_PRESENT` | 1 | 凭证 |
| `SENSITIVE_DUAL_AUTH_REQUIRED` | 1 | 双因子敏感 |

---

## 4. 规则扩展：扩了什么，没扩什么

### 4.1 结论

**没有新增任何抽取规则。** `_RULES` 仍然是 8 条，实体类型仍 3 类，关系仍 4 种。

### 4.2 为什么不扩

任务给的三个建议形态（OWNS / PREFERS / `是…项目`）我都实测评估过，结论是**不加**：

| 建议 | 实测阻塞点 |
|---|---|
| 所有权 `用户有一只狗「胖子」` → OWNS | `RELATION_TYPES` 只有 4 个谓词，无 OWNS；`ENTITY_TYPES` 无 PET。要加就得同时改 freeze 的规格（`Authority-Spec §6`「不得擅自修改」）与数据库 CHECK 约束。**这是规格变更，不是规则扩展**，超出 P1 范围。 |
| 偏好 `用户偏好中文交流` → PREFERS | 同上：无 PREFERS 谓词。且「偏好中文交流」的宾语是**属性值**而非实体，`attributes_supported=False`（见 `initializer.preview()`）。把属性硬塞成 PROJECT 节点会污染图。 |
| `是…项目` 归属 | 在本地 172 条真实记忆里实测命中 **0** 条。加它没有精度证据支撑，只是增加一条没人触发的规则。 |

换句话说：**这 3 条建议都需要扩大规格，而不是收紧规则。** 在规格不变的前提下
扩它们只能是「抽出来但写不进图」或「写进图但类型是错的」，两者都比不抽更糟。

### 4.3 实际做的是精度收紧（`jkg-rules/1` → `jkg-rules/2`）

没有加规则，但加了 **7 道守卫**。每道守卫都只做**拒绝**，不可能新增候选，
因此数学上只能提高 precision，不会降低。

| 守卫 | 拒绝什么 | 新增 reason code |
|---|---|---|
| 否定 | `张三不负责 X`、`Alice never attends X` | `NEGATED_CLAUSE` |
| 疑问 | `张三负责什么？`、`Who works on X` | `INTERROGATIVE_CLAUSE` |
| 代词 | `她负责这个项目`、`张三和她一起…` | `PRONOUN_NAME` |
| 非命名捕获 | `这个仓库属于…`、`负责的项目` | `NON_NAMING_CAPTURE` |
| 类别短语 | `JarvisAI 属于个人项目` | `CLASSIFICATION_PHRASE` |
| 片段捕获 | `…、…、…`、`经历：…` | `FRAGMENT_CAPTURE` |
| 状语主语 | `用户在物流快运行业负责…` | `ADVERBIAL_CAPTURE` |
| 自指 | `张三认识张三`（只丢边，保留节点） | `SELF_REFERENCE` |

### 4.4 前后对比（同一评估集，仅开关守卫）

| 指标 | `jkg-rules/1` 模拟（守卫关闭） | `jkg-rules/2` 实测 |
|---|---|---|
| `entity_precision` | 47.9% | **100.0%** |
| `relation_precision` | 51.8% | **100.0%** |
| `entity_recall` | 100.0% | **100.0%** |
| `relation_recall` | 100.0% | **100.0%** |
| `false_positive_cases` | **26** | **0** |

recall 不变是设计结果：7 道守卫全部只做拒绝，且反例测试（§6）证明
「无双工作室」「未来项目」「哪吒」「本田」「Bruno」这类**名字里带守卫字符**的
合法实体仍被正常抽取。

v1 的 26 个假阳性里最典型的一个缺陷可以直接说清楚：
`张三不负责北极星计划` 会抽出名为 **`张三不`** 的 PERSON。
这是名字污染，一旦入图就永久合并进一个不存在的实体。

### 4.5 真实语料上的实测（172 条 ACTIVE/ARCHIVED）

这是**只读采样**，不是评估集的一部分，用来说明守卫在真实数据上的作用：

| 版本 | 有产出的记忆数 | 产出质量 |
|---|---|---|
| v1（守卫全关） | 7 / 172 | **6 / 7 是垃圾**：`用户职业经历:2021-07 至 …,负责热线电话` 被当成 PERSON、`省区客服质管、仲裁、理赔…` 被当成 PROJECT、`张三不` 式的粒子粘连 |
| v2 | 1 / 172 | 唯一一条 `梅凯龙负责 JarvisAI 项目`，实体的确正确 |

v2 覆盖率从 v1 的 4.1%（7/172，与任务给出的基线一致）降到 **0.6%**。
这不是退步：被去掉的 6 条里没有一条是正确抽取。
**用 precision 换覆盖率是可接受的，反过来不可接受。**

---

## 5. 覆盖率为什么这么低

真实库 172 条 ACTIVE/ARCHIVED 记忆，v2 实测：

| 计数 | 条数 |
|---|---|
| 总记忆 | 172 |
| 隐私闸门拒绝（`PERSONAL_SENSITIVE_CATEGORY`） | 11 |
| 无任何候选（`NO_CANDIDATES`） | 171 |
| **有候选** | **1（0.6%）** |

根因不是规则写错，而是**规则形态与记忆形态不重叠**。实测的句式分布：

| 句式特征 | 占比 |
|---|---|
| 以「用户」开头（叙事第三人称） | 58.7% |
| 含日期 `20XX-` | 7.6% |
| 含「有 / 养」（所有权） | 9.9% |
| 含「喜欢 / 偏好 / 爱好 / 习惯」（偏好） | 9.3% |
| 含「负责」 | 3.5% |
| 含「属于 / 隶属」 | 0.6% |
| 含「认识」 | 0.6% |
| 含「参加 / 参与」 | **0.0%** |

真实记忆几乎全是**叙事句**：

- 「用户曾有一只狗「胖子」」
- 「2025-06-17 用户前往普陀山祈求姻缘」
- 「用户重视事实与推测的区分」
- 「已定决策：JKG 采用 Minimal 最小知识图谱方向」

这些句子里没有 `负责 / 参加 / 属于 / 认识 / works on / attends / belongs to / knows`
中的任何一个，所以 8 条规则全部不触发。`NO_CANDIDATES` 的 171 条里，绝大多数属于这种情况。

**这是规则法的固有上限，不是 bug。** 三条出路，各有代价：

1. **扩谓词表**（加 OWNS / PREFERS / LIVES_IN）——需要改冻结规格 + DDL CHECK，
   且仍要逐句写模式，只能覆盖已枚举的句式。
2. **上模型抽取**（LLM 提三元组）——能力上限高得多，但引入模型调用、
   成本、可复现性与幻觉风险；需要新的治理面。评估集已经做好接口
   （`evaluate(cases, extractor=...)`），可以直接换抽取器对比。
3. **接受低覆盖**——JKG 只覆盖「明确关系句」，其余交给 JME 的 FTS5 + 标签检索。
   这是当前事实上的路线，也是规格里 Minimal 的本来含义。

本文不替架构选路，只把数字钉住：**当前是 0.6%，且每条都正确。**
这个组合（高精度、低召回）是刻意的，见 §6。

---

## 6. 故意不抽取的句式，以及为什么

| 句式 | 例子 | 为什么不抽 |
|---|---|---|
| 叙事事件 | `2025-06-17 用户前往普陀山祈求姻缘` | 没有谓词能把「前往」映射到 4 种关系之一。硬抽会把 `普陀山` 塞成 PROJECT，而它是地点。**错一个节点比漏一句更贵。** |
| 所有权 | `用户曾有一只狗「胖子」` | 无 OWNS 谓词、无 PET 类型。把狗标成 PROJECT 是最坏结果。 |
| 偏好 | `用户偏好中文交流` | 无 PREFERS 谓词；宾语是属性值，而 `attributes_supported=False`。 |
| 否定 | `张三不负责北极星计划` | 不陈述事实。**v1 曾抽出 `张三不`。** |
| 疑问 | `张三负责什么？` | 问句在求值，不在陈述。抽出来等于把问题当答案。 |
| 代词主语 | `她负责这个项目` | 代词不是实体。只留宾语会产生一个「主语未知的事实」——有结论没有作者。 |
| 代词合取 | `张三和她一起负责 X` | 主语只有一半可归属，整条不可断言。 |
| 指示代词 | `这个仓库属于北极星计划` | 「这个」指代上文，不是稳定标签；入图后无法与未来同名指代区分。 |
| 类别短语 | `JarvisAI 属于个人项目` | 「个人项目」是**类别**不是项目名；且 JarvisAI 是 PROJECT，规则却按 EVENT 抽。 |
| 片段捕获 | `用户负责 A、B、C` | 捕获是职责清单，不是单个项目名。 |
| 状语主语 | `用户在物流快运行业负责…` | 「用户在物流快运行业」是地点/领域状语，不是人名。 |
| 敏感类别 | 含健康 / 住址 / 财务 / 宗教 / 性取向 / 政治 | 整条正文拒绝，不只是不抽实体。**隐私优先于图谱。** |
| 纯噪声 | `今天天气不错` | 无可抽。**但不算假阳性**——噪声里没有候选可以「抽错」。 |

最后一行是重要的语义区分：`noise` 用 `expected_nodes=()` 标注，
`must_not_extract=False`。噪声不进 `false_positive_cases`。
只有「本该不抽却抽了」才算假阳性。

---

## 7. 开发中发现的问题（如实记录，未越界修复）

| # | 问题 | 处理 |
|---|---|---|
| 1 | v1 把 `张三不` 抽成 PERSON | 已修：否定守卫 |
| 2 | v1 把 `用户职业经历:2021-07 至 …,负责热线电话` 抽成 PERSON | 已修：片段守卫 |
| 3 | v1 把 `省区客服质管、仲裁、理赔…` 抽成 PROJECT | 已修：片段守卫 |
| 4 | v1 把 `用户在物流快运行业` 抽成 PERSON | 已修：状语守卫 |
| 5 | v1 把 `这个仓库` / `该模块` 抽成实体 | 已修：非命名守卫 |
| 6 | v1 把 `个人项目` 当项目名，`JarvisAI` 类型错成 EVENT | 已修：类别短语守卫 |
| 7 | `initializer.RULES_VERSION` 是 `extraction.RULE_VERSION` 的**硬编码副本**，必然漂移 | 已修：改为 `RULES_VERSION = RULE_VERSION` |
| 7b | `_human_reason` 的映射表里 `SELF_REFERENCE` **重复定义了两次**，第二个静默覆盖第一个 | 已修；并加 `test_reason_table_has_no_duplicate_keys` 用 AST 读源检测（运行时 dict 已折叠，看不到） |
| 8 | `属于` 规则声明主语是 EVENT，但真实句子主语常是 PROJECT（`JarvisAI 属于…`） | **未修**：需要 MEANING 层判断，规则法做不到。当前由类别短语守卫拦住最常见的形态，但 `在线商店 属于 北极星计划` 仍会抽成 EVENT。**这是遗留缺陷。** |
| 9 | `belongs_to` 的方向语义在真实语料里常被反用（「A 属于 B」与「B 包含 A」） | **未修**：同上，超出规则法能力。 |
| 10 | 真实覆盖率 0.6%，`NO_CANDIDATES` 占 99.4% | **不是缺陷**，是规则法上限。见 §5。 |
| 11 | `zh.knows` 接受「一位做后端的同事」这类**描述性**名称为 PERSON | **未修**：这是标注的主动选择（它确实是个人指称），但它不可唯一标识。若要收紧需引入「专名 vs 描述」判断。 |
| 12 | `Alice does not work on X` 不含关键词 `works on`，v1 也不会误抽 | 记录：这类句子是「碰巧安全」，不是守卫起作用。评估集里补了 `does not works on` 来真正测试守卫。 |
| 13 | 「用户」被当成合法 PERSON（它是角色名词，不是代词） | **标注选择，非缺陷，但需知情**：真实语料 58.7% 的句子以「用户」开头，一旦某条规则命中就会产生一个名为 `用户` 的节点，把所有第一人称记忆汇到同一个实体。单用户场景下可接受，多用户场景下必须改为真实主体。当前 172 条里没有任何一条命中，所以暂无实际影响。已在 `zh.knows.basic` 显式标注并注明理由。 |
| 14 | 守卫重构过程中，长 PERSON 捕获（>24 字）分支引用了已删除的 `_ADVERBIAL_MARKERS`，运行时会抛 `NameError` | **已修**。值得记录的是**为什么没被测试发现**：该分支只在捕获超过 24 字时到达，而语料里最长的 PERSON 捕获是 19 字。补了 `test_long_person_capture_is_refused_by_length_branch` 与 `test_extractor_never_raises_on_any_corpus_body`（全语料跑一遍，证明没有哪个分支是 dead-on-arrival）。 |

---

## 8. 后续扩规则的准入条件

任何新规则合并前，必须同时满足：

1. **有正例**：评估集里至少 **3 条**该形态的正例，人工标注期望三元组。
2. **有反例**：至少 **2 条**看起来像但不该命中的句子（否定、代词、错类型、
   片段各取所需）。
3. **precision 不降**：跑 `evaluate(EVAL_CASES)`，`entity_precision` 与
   `relation_precision` 都 **不低于**改动前。
4. **假阳性为零**：`false_positive_cases == 0`，无例外。
5. **recall 有提升**：至少 1 条原本漏抽的 case 变为命中。只提覆盖率不算——
   覆盖率可以通过放宽规则虚抬。
6. **不越界**：不得放宽 `_name_verdict`、长度上限或敏感检测来换召回。
7. **版本对齐**：改规则必须同步改 `RULE_VERSION`，并在本文 §3 更新实测数字。
   「改了版本没改报告」是明令禁止的。

不允许的操作：

- ❌ 抽取代词（我 / 你 / 他 / 她 / 它 / 我们 / 他们）
- ❌ 抽取疑问句、否定句、假设句
- ❌ 用放宽 `_name_verdict` 换取覆盖率
- ❌ 让 precision 下降来换 recall

---

## 9. 代码位置

| 内容 | 位置 |
|---|---|
| 抽取规则与守卫 | `jme/app/jkg/extraction.py` |
| 指标计算 | `jme/app/jkg/quality.py` |
| 评估集 | `jme/tests/_fixtures/jkg_extraction_eval.py` |
| 指标与回归测试 | `jme/tests/test_jkg_quality.py` |

复现本文所有数字：

```
cd jme
./.venv/bin/python -m pytest -p no:cacheprovider tests/test_jkg_quality.py -q
```

用代码直接取报告（不含正文，可安全落盘）：

```python
import sys; sys.path.insert(0, "tests")
from _fixtures.jkg_extraction_eval import EVAL_CASES
from app.jkg.quality import evaluate

report = evaluate(EVAL_CASES)          # 可注入 extractor= 换抽取器
print(report.entity_precision, report.relation_precision)
print(report.false_positive_cases)     # 必须为 0
print(report.reason_histogram())       # 哪种句式被拒了多少次
```
