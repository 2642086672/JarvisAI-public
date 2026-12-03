# JarvisAI 2.0 · P2 · JMR-02-CORE-REVIEW-02 · 核心缺陷修复后独立只读审查报告

## 1. 审查目标

独立审查 JMR-02-CORE-REMEDIATION-01 声称修复的缺陷是否真正解决，寻找修复引入的新缺陷、安全边界破坏与遗漏风险。本次为**只读审查**，不修改任何源代码、测试、门禁、数据库或历史报告。

审查立场：优先寻找修复失败的证据，而不是证明开发者正确。

## 2. 实际模型与执行工具

| 项 | 记录 |
|---|---|
| 实际执行模型 | **Claude Haiku 5.5**（取自会话系统声明 `claude-haiku-5-5`；未对版本号作超出声明的断言） |
| 前序开发模型 | HY4（任务书声明，本审查未独立核实） |
| 执行工具 | 本会话 Agent 工具链（Bash / Read / Grep / Write），Python 解释器 `jme/.venv`（Python 3.13.14） |
| 开始时间 | 2026-11-13 14:36:30 +0800 |
| 结束时间 | 见 §17（报告生成时采集） |

## 3. 审查前置记录

| 项 | 值 |
|---|---|
| 分支 | `main` |
| HEAD | `bd3361b987d9865f853fc61dfc10a0819d757499` |
| 工作区总数 | **242**（51 ` M`、189 `??`、2 `D `） |
| 工作区增量说明 | 相较 REMEDIATION-01 报告的 241，增量为 REMEDIATION-01 报告文件本身 |

## 4. 审查文件 SHA-256 与修复报告一致性

| 文件 | 当前 SHA-256 | REMEDIATION-01 报告记录 | 一致 |
|---|---|---|---|
| `jme/app/jmr/store.py` | `4162ceb929e281254cfb579418cda191c98fd27905a6f377e9a3c5e60dfd2d46` | `4162ceb9…d46` | **是** |
| `jme/app/jmr/query.py` | `e84880780195781725969832bce7af4e8ce3e17386e8be6229a220c1cd136233` | `e8488078…233` | **是** |
| `jme/app/schemas/jmr.py` | `0ab960c4395ccddec4cb1172191d2191a24490c4b0a77c9231ed4eec0400a016` | `0ab960c4…016` | **是** |
| `jme/app/jmr/service.py` | `ae980e24e307d1f8c0f17fda02082c08665569f245344419925ce546b636605c` | `ae980e24…605` | **是** |

- 四个文件修改时间均在 14:18–14:23 之间，与修复报告一致。
- 修复后 `jme/app` 与 `jme/tests` 源代码无其它变化（`find -newermt 14:23` 仅显示 `jme/.pytest_cache`，属测试缓存）。
- **结论：当前代码即为修复报告所述代码，审查对象一致。**

## 5. 审查方法

1. **源码通读**：`query.py`（334 行）、`schemas/jmr.py`（114 行）、`store.py` 相关段（27–37、191–235 行）、`service.py` 相关段（572–612、623–643 行）全文阅读，并附行号。
2. **依赖核对**：`provenance.py:rule_of`（101–109 行）、`detectors.py` 的 `ConflictPair`（70–74 行）与 CONFLICT 生成（280–305 行）、`governance/projection.py`（路径与 URI 构造）。
3. **静态扫描**：写语句、治理函数调用、网络调用、宽异常捕获、`model_construct` 绕过、`review` 透传点。
4. **隔离临时库动态探针**：在系统临时目录的独立 SQLite 中，对损坏 metadata 的各种形态、void / read_derived 的行为、review 与 confidence 边界、分页一致性、过滤路径进行实测。每个探针均用 try/except 记录真实异常，未修改任何项目文件。
5. **端到端尝试**：用隔离临时库与真实 `JMRService.run()` 尝试获取 CONFLICT 写入证据（结果见 §8.3，标记为 BLOCKED）。
6. **测试证据交叉核对**：`pytest` 缓存 `lastfailed`、三项既有失败的源码位置、修复报告 §8 测试矩阵。

**方法局限**：临时库为 ORM `create_all` 的结构，并非迁移生成的正式结构；未运行正式测试套件（按任务书本次不要求重新执行全量 pytest）。

## 6. 审查结果总表

| 审查项 | 结论 | 主要依据 |
|---|---|---|
| P0 损坏 metadata | **FAIL** | 合法非对象 JSON 使 `list_derived` / `list_proposals` / `void_derived` / `read_derived` 整体崩溃，损坏行无法展示；修复报告 T02 未覆盖该形态 |
| P1 review 安全性 | **CONDITIONAL** | actor 剔除、未知键过滤、authoritative 强制 False 均成立；但存储的 `APPROVED` 字符串仍原样呈现，下游存在误认为已批准的风险 |
| P1 CONFLICT 写入 | **BLOCKED** | 静态证据确认 `app/` 无任何位置向 CONFLICT metadata 写入 `conflict_class`；读取与过滤链路成立，写入链路不成立 |
| P2 Pydantic 契约 | **CONDITIONAL** | 运行时校验已接入（`query.py:40,312`），`extra=forbid` 与校验器生效；但 `confidence` 接受 NaN / Infinity / 负数 |
| P2 rule/kind | **PASS（有条件）** | `kind` 已移除；`CORRECTION` 被拒绝；但 `metadata_not_object` 分支不可达（见 F-2） |
| P3 空值与边界 | **CONDITIONAL** | None 统一、ID=0 保留、bool 拒绝成立；NaN/Infinity 通过、created_at=None 排序语义隐含 |
| Service 业务安全 | **FAIL** | `void_derived`、`read_derived`、`void_and_rebuild`（失败恢复路径）均因非对象 JSON 崩溃，恢复能力被破坏 |
| 测试证据可信度 | **CONDITIONAL** | 修复报告 T 矩阵不覆盖关键 P0 形态；报告只列三项既有 JMR 失败，`lastfailed` 显示另有其它既有失败未被记录 |
| 本轮新增风险 | **有** | 见 §10：F-1（P0 崩溃，部分为既有但被修复声称掩盖）、F-5 报告漏报 |
| **整体独立审查** | **FAIL** | 存在 P0 级数据可见性与恢复路径破坏，且修复声称与实际行为不符 |

## 7. 逐项独立验证结果

### 7.1 A. P0 损坏 metadata（store.py / query.py）

| 检查 | 结果 | 证据 |
|---|---|---|
| A1 `_corruption_reason()` 识别 metadata 缺失 | 通过 | `store.py:29-30`；探针 `empty_string` → `metadata_missing` |
| A2 识别 JSON 无法解析 | 通过 | `store.py:31-33`；探针 `bad_json` → `metadata_json_unparseable` |
| A3 识别 JSON 非对象 | **不可达（FAIL）** | `store.py:35-36` 的 `metadata_not_object` 分支从未执行：`list_derived` 在 `store.py:222` 先调用 `rule_of`，后者在 `provenance.py:109` 对数组/字符串/数字/布尔/null 调用 `payload.get` 直接抛 `AttributeError`，异常早于 `_corruption_reason` |
| A4 识别 rule 缺失或未知 | 通过 | 探针 `empty_object` → `rule_missing_or_unknown` |
| A5 `list_derived` 将损坏行独立放入 `corrupt` | 对已知形态通过 | `store.py:226-234`；探针 `bad_json` / `empty_object` / `empty_string` 正确进入 `corrupt` |
| A6 保留 ID、来源表、可用字段 | 通过 | `store.py:229-233` 复制原行并附 `_jmr_source_table`；探针确认 `id` 与 `source_table` 可见 |
| A7 原三键语义不变 | 通过 | `store.py:223-224` 仍只放 rule 匹配行 |
| A8 指定有效 rule 时排除损坏行 | 通过 | 探针：`list_proposals(rule="MERGE")` 不含损坏行；`read_derived` 不泄漏（CORRUPT_LEAK False） |
| A9 无 rule 过滤时展示损坏行 | 通过（对已知形态） | `query.py:278-283`；探针 Q6/Q8 |
| A10 total 包含损坏行 | 通过（对已知形态） | 探针 Q6：`total=2` 包含 `m_bad` |
| A11 分页遗漏或重复 | 通过（对已知形态） | 探针 Q5：三页 `['m_a','m_b','m_c']` 无重复无遗漏 |
| A12 `get_proposal` 可查询损坏记录 | 通过（对已知形态） | `query.py:306-313`；探针 Q7 返回 `rule=CORRUPT` |
| A13 损坏记录进入正常规则桶 | 未发现（对已知形态） | `service.py:632-636` 显式跳过 `corrupt`；`query.py:255-285` 的规则过滤 |
| A14 `service.read_derived()` 排除 corrupt | **对已知形态通过；对非对象形态崩溃（FAIL）** | `service.py:635-636` 排除逻辑存在，但 `service.py:638` 的 `rule_of` 先于判断、且前面 `store.list_derived` 已崩溃（Q2 实测 `AttributeError`） |
| A15 `void_derived()` 误修改损坏记录 | **对已知形态不误改；对非对象形态崩溃（FAIL）** | `store.py:244-251` 对空串不在 allowed 故不改（探针 S1 `m_bad` 保持 PENDING）；但 Q1 实测非对象行使 `void_derived` 抛 `AttributeError` |

**关键探针结果（隔离临时库，真实异常）**：

| 形态 | `rule_of` | `list_derived` | `list_proposals` | `void_derived` | `read_derived` |
|---|---|---|---|---|---|
| `[1,2]` | **AttributeError** | **AttributeError** | **AttributeError** | **AttributeError** | **AttributeError** |
| `"just a string"` | **AttributeError** | **AttributeError** | **AttributeError** | — | — |
| `5` | **AttributeError** | **AttributeError** | **AttributeError** | — | — |
| `true` | **AttributeError** | **AttributeError** | **AttributeError** | — | — |
| `null` | **AttributeError** | **AttributeError** | **AttributeError** | — | — |
| `{}` | `''` | corrupt | 可见 `rule_missing_or_unknown` | 不误改 | 排除 |
| `{broken` | `''` | corrupt | 可见 `metadata_json_unparseable` | 不误改 | 排除 |
| `''` | `''` | corrupt | 可见 `metadata_missing` | 不误改 | 排除 |

（`void_derived` 与 `read_derived` 对 `"string"`、`5`、`true`、`null` 形态未单独逐一实测，表中以 `—` 标注；其行为由同一 `rule_of` 调用决定，但本报告只对 `[1,2]` 做了 void/read 的直接实测，其余不计入已确认结论。）

**F-1（P0，CONFIRMED BUG，阻断 JMR-02）**：合法 JSON 非对象形态使查询与恢复路径整体崩溃。

### 7.2 B. P1 review 审核可信度

| 检查 | 结果 | 证据 |
|---|---|---|
| B1 actor 不能作为权威身份返回 | 通过 | `query.py:124-134` 只取 `status`，`actor` 不被读取；探针 T05 |
| B2 未知 review 字段全部剔除 | 通过 | `query.py:124-134` 白名单；`schemas/jmr.py:47` `extra="forbid"` |
| B3 status 限制在允许词表 | 通过 | `query.py:133` `stored_status in STATUSES`；探针 Q3 对 list、dict、None、小写、字符串形态全部回退为真实行状态 |
| B4 非法 status 安全回退 | 通过 | 探针 Q3：非法值回退为 `PENDING`（真实行状态），不崩溃 |
| B5 存储的 APPROVED 是否仍误认为真实审批 | **CONDITIONAL（F-3）** | 见下 |
| B6 `authoritative` 强制 False | 通过 | `schemas/jmr.py:50` `Literal[False]`；`query.py:134` 硬编码 |
| B7 `source` 强制 stored_snapshot | 通过 | `schemas/jmr.py:51`；`query.py:134` |
| B8 Pydantic 绕过 | 未发现 | 全 JMR 目录无 `model_construct` / `__dict__ =` / `setattr`（G 项静态扫描） |
| B9 详情与列表语义一致 | 通过 | `query.py:31-40`（列表）与 `:312`（详情）共用 `_review_snapshot` 产出 |
| B10 其它接口直接返回 metadata_json.review | 未发现 | 全 `app/` 中 `review` 引用仅 `query.py` 内部与其它模块的 `ApprovalService.review` 方法（无关） |

**F-3（P1，DESIGN RISK，CONDITIONAL）**：`query.py:133` 在存储状态为 `APPROVED` 时会原样输出 `status="APPROVED"`。虽然 `authoritative=False` 已标注，但 `status` 字段本身与真实审批状态使用同一词汇。下游调用方若只读取 `status` 字段（这是最常见的用法），会把未经真实审批流程的存储值当作已批准。这不是代码错误，但**安全标识依赖调用方阅读 `authoritative`**，属于审核可信度的设计缺口。**不构成本轮代码的直接越权，但必须在 JMR-03 之前由负责人裁定**：是否应将存储的 APPROVED 降级为 `STORED_APPROVED` 或强制输出 `PENDING`。

### 7.3 C. P1 CONFLICT 分类写入缺口

| 层次 | 结论 | 证据 |
|---|---|---|
| C1 `ConflictPair` 包含 conflict_class | **否** | `detectors.py:70-74` 仅四字段 |
| C2 检测器能真实生成分类 | **否** | `detectors.py:297-303`；`reason` 为固定字符串，无分类输出（grep `conflict_class` 于 detectors 无命中） |
| C3 service 写入时保存分类 | **否** | `service.py:439` `meta(ids, "CONFLICT", {"confidence": pair.confidence})` 不含分类 |
| C4 store 完整保存 metadata | 是（仅原样保存，不产生分类） | `store.py:102-113` `upsert_correction` 接收 `metadata_json` 原样写入 |
| C5 query 正确读取分类 | 是（对已写入的分类） | `query.py:150,165` |
| C6 `list_conflicts()` 正确过滤 | 是（对已写入的分类） | `query.py:316-327`；手工注入数据的过滤正确 |
| C7 测试只能证明读取链路 | **是（确认）** | `tests/` 中无任何 `conflict_class` 引用（grep 无输出）；修复报告 T08 数据为手工插入，且其验证脚本仅存于临时目录，**不可复核** |
| C8 存在真实检测器到数据库的端到端写入证据 | **否（BLOCKED，见 §8.3）** | 端到端 `run()` 在 projection 路径层失败，未能取得动态证据；但静态证据（`app/` 全仓无写入点）已足以判定 C3 不成立 |

**明确区分（按任务书要求）**：

- 分类字段**读取正确**：成立（C5）。
- 分类字段**可以被查询**：成立，但仅限手工注入数据（C6）。
- 分类字段**由检测器真实生成**：**不成立**（C2）。
- 分类字段**由生产写入链路正确保存**：**不成立**（C3）。

四者不得混同。修复报告 §7.1 对 P1-CONFLICT 的 BLOCKED 结论**与本审查一致**，但修复报告的 T08/T09 "通过"表述只能证明前两项，不能证明后两项。

**F-2（P1，DEPENDENCY GAP，阻断 CONFLICT 功能）**：`list_conflicts(conflict_class=...)` 在生产数据上恒为空，功能上等同未实现。这不是修复引入的缺陷，但修复报告的措辞容易让读者误认为功能已可用。

### 7.4 D. Pydantic 运行时契约

| 检查 | 结果 | 证据 |
|---|---|---|
| D1 query 调用 model_validate | 是（列表 `query.py:40`，详情 `query.py:312`） | 静态 grep |
| D2 列表与详情均运行时校验 | 是 | 同上 |
| D3 model_construct 绕过 | 未发现 | G 项静态扫描 |
| D4 `extra="forbid"` 实际生效 | 是（ReviewSnapshot、ProposalItem、ProposalPage、JMRStatusResponse） | `schemas/jmr.py:47,55,98,107` |
| D5 Literal 覆盖所有有效状态 | 是（rule 四值 + CORRUPT；status 四值） | `schemas/jmr.py:32-33` |
| D6 CORRUPT 必须有 corrupt_reason | 是 | `schemas/jmr.py:80-82`；修复报告 T12 |
| D7 有效 rule 禁止 corrupt_reason | 是 | `schemas/jmr.py:83-85` |
| D8 conflict_class 只允许 CONFLICT | 是 | `schemas/jmr.py:87-88` |
| D9 `llm_online` 限制为 False | 是 | `schemas/jmr.py:113` `Literal[False]` |
| D10 字段类型与实际数据一致 | 部分 | confidence 接受 NaN/Infinity（**F-4**）；`source_memory_ids` 元素经 `str()` 强转（`query.py:156`），可能把非字符串 ID 静默转换（**F-6，低**） |
| D11 模型继承导致校验失效 | **未发现**（`ProposalDetail` 继承 `ProposalItem` 的 `model_config` 与校验器） | `schemas/jmr.py:92` |
| D12 序列化改变语义 | 未发现 | `model_dump()` 不改写字段值 |

**F-4（P2，CONFIRMED BUG）**：`confidence` 为 `Optional[float]` 且无范围与有限性约束。探针 Q4 实测 `NaN`、`Infinity`、`-1.0`、`9.9` 全部被 `ProposalItem.model_validate` 接受。`NaN` 进入 JSON 序列化会产生非标准输出，对下游解析与比较均有影响。**它是数据契约遗漏，不是安全越权**，但与任务书 P3 要求直接相关。

**F-6（P3，DESIGN GAP）**：`query.py:156` `[str(item) for item in source_ids]` 会把 `None` 转为字符串 `"None"`，并把数字 ID 转为字符串。这是静默类型转换，可能导致来源引用错配。当前为低风险，但与 P3 空值目标不一致。

### 7.5 E. rule 与 kind 语义

| 检查 | 结果 | 证据 |
|---|---|---|
| E1 `kind` 已完全移除 | 是 | 全 `app/jmr/query.py`、`app/schemas/jmr.py` 无 `kind` 字段（grep 无命中） |
| E2 rule 为唯一分类字段 | 是 | `schemas/jmr.py:58` |
| E3 CORRUPT 仅作诊断标签 | 是（模型层强制） | `schemas/jmr.py:80-85` |
| E4 CORRECTION 被拒绝 | 是 | 修复报告 T12c；`RuleValue` 不含 CORRECTION |
| E5 有效 rule 与规格一致 | 是 | `RULE_VALUES` 与 `provenance.py:RULES` 一致（MERGE / CONFLICT / STATUS_CHANGE / SUMMARY） |
| E6 旧数据兼容 | **有隐含风险（F-1 相关）** | 历史行若含非对象 JSON，将使整个查询不可用，而非降级 |
| E7 Literal 过窄导致合法数据读不出 | 未发现（对 RULES 与 STATUSES 一致） | 同 E5 |

**F-2 的补充说明**：`F-2` 之外，`metadata_not_object` 诊断标签（`store.py:35-36`）在当前代码中**不可达**（见 A3）。它是一个死代码分支，且修复报告将其列为已支持的诊断类型，属于**声称与实际不符**。

### 7.6 F. 空值与边界数据

| 检查 | 结果 | 证据 |
|---|---|---|
| F1 None / 空字符串 / 空列表使用一致 | 基本一致 | `query.py:101-110` `_text_or_none`；列表用 `[]` |
| F2 合法 ID=0 保留 | 通过 | `query.py:152` `_text_or_none(row.get("id"))` 使用 `is None` 语义 |
| F3 bool 不被当作 confidence | 通过 | `query.py:117-118` 拒绝 bool |
| F4 confidence 拒绝 NaN / Infinity / 超范围 | **FAIL（F-4）** | 探针 Q4 |
| F5 created_at 不回退到 detected_at | 通过 | `query.py:170` 只取 `created_at` |
| F6 时间字段格式与时区 | **未验证** | 数据库以 TEXT 存储时间，无格式校验；`created_at` 原样透传，不做 ISO 8601 或时区校验（**UNKNOWN**，标注为未验证） |
| F7 类型转换静默掩盖异常 | 部分（F-6） | `query.py:156` `str()` 强转 |

**Q5 补充**：`created_at=None` 的行排在最前（`query.py:284` 的 `item["created_at"] or ""`），分页结果无重复无遗漏，但 `None` 与空串在排序中被视为同值，这是**隐含语义**，建议在报告中明确。

### 7.7 G. Service 业务安全

| 检查 | 结果 | 证据 |
|---|---|---|
| G1 corrupt 进入正常规则桶 | 未发现（已知形态） | `service.py:632-636` |
| G2 corrupt 被自动 VOID | 未发现（已知形态） | `store.py:244-251` 空串不在 allowed；探针 S1 |
| G3 其它 service 方法修改损坏记录 | 未发现 | G2 写语句静态扫描无 memory_records / candidates 写入（`NO_PROTECTED_WRITE_IN_JMR`） |
| G4 原始记忆间接受影响 | 未发现 | 探针 RECORDS_UNCHANGED 对查询路径成立；JMR 无写入记忆表语句 |
| G5 违反 JME 唯一权威底座原则 | 未发现 | JMR 仅写三张派生表（静态） |
| G6 未经审批自动批准 | 未发现 | G3 静态扫描无 review / resolve / confirm 调用（`NO_GOVERNANCE_WRITE_CALL_IN_JMR`） |
| G7 幂等、事务、状态流转受影响 | **FAIL（F-1 相关）** | `void_and_rebuild`（`service.py:645+`）第一步即调用 `void_derived()`，在存在非对象 JSON 行时整体失败，JMR 失败恢复路径不可用 |
| G8 宽异常捕获隐藏错误 | 未发现 | `service.py:593` 的 `except Exception` 把异常写入 `failure_reason`、调用 `tr.fail` 与 `_audit_run`，**可见**，不构成静默吞噬 |

**F-5（P1，CONFIRMED，影响失败恢复）**：`void_and_rebuild` 不可用的根因与 F-1 相同。`void_and_rebuild` 的恢复语义依赖 `void_derived()` 能够处理所有派生行；当前实现对非对象 metadata 不具备这一能力。这意味着 JMR 的"失败后重建"能力在数据存在这类异常行时**不可执行**，而修复报告未提及该路径。

### 7.8 H. 回归测试证据审查

| 检查 | 结果 | 证据 |
|---|---|---|
| H1 三项 JMR 失败是否修改前即存在 | 是（基线副本复核） | REMEDIATION-01 §8.4 记录 `10 failed` 基线含三项 |
| H2 基线副本是否可比 | **部分可比（F-7）** | 副本复制时带入 `scratch_*.py`，导致 7 个 r4 额外失败；修复报告将其归为"伪影"，判断基本合理，但**未独立验证**该伪影的全部范围 |
| H3 七项基线额外失败是否确属复制伪影 | **基本成立，未完全独立证实** | `scratch_check.py` / `scratch_probe.py` 为既有文件（mtime 2026-11-12，本审查复核）；但未对副本逐文件 diff 做完整对比 |
| H4 是否有本轮修改导致的新失败 | **未证实存在，但证据不充分（F-8）** | 修复报告 3 failed 中三项均为修改前即存在；但修复后全量未在本审查中重新运行（任务书不要求）。F-1 的崩溃路径**未被任何现有测试覆盖**，因此"无新失败"不等于"无新缺陷" |
| H5 既有通过测试是否被破坏 | 未发现（以修复报告计数推断） | 修改前 502 passed，修改后 509 passed；净增 7 为副本伪影消失，**不能宣称为修复效果** |
| H6 509 passed 能否对应当前代码 | **部分** | 修复报告与当前代码哈希一致，但 509 为修复报告记录值，本审查未重新运行，无法独立复核 |
| H7 `lastfailed` 缓存 | **F-5 相关，证据不一致（F-7）** | 缓存列出 `test_extraction`、`test_backup_restore`、`test_security_fix_b1`、`test_p0_defense_selfcheck`、`test_p1_closure_v2` 等**非 JMR** 失败，修复报告未记录这些失败 |

**F-7（P1，EVIDENCE GAP）**：修复报告 §8.3 称全量回归为 `3 failed`，但 pytest 缓存 `lastfailed` 同时包含多个非 JMR 失败（`test_extraction.py::test_duplicate_candidate_is_rejected`、`test_backup_restore.py::test_restore_removes_stale_wal`、`test_security_fix_b1.py::test_normal_and_mixed_outcomes_are_exclusive` 等）。`lastfailed` 是缓存，其时点与运行范围未必与修复报告的 EXIT=1 运行一致，因此**无法判定两者是否矛盾**，但修复报告确实未提及这些失败。这是证据不完整，必须由负责人裁定是否需要重新核对全量结果。

**F-8（P2，EVIDENCE GAP）**：F-1 崩溃路径未被任何现有测试覆盖（`tests/` 中无非对象 metadata 测试），因此回归绿色不能证明该路径安全。

### 7.9 安全边界审查

| 检查 | 结果 |
|---|---|
| 严格只读（JMR 查询路径无写入） | 通过（静态 + 探针） |
| 写入 memory_records / memory_candidates | 未发现（静态 G2） |
| 写入派生表（超出 void 与 upsert） | 未发现；查询路径无写语句 |
| 调用禁止的审核或合并函数 | 未发现（G3） |
| 绕过权限或治理边界 | 未发现；JMR 不调用 `authorized_write` / `authorized_operation` |
| 泄露原始记忆正文 | 未发现；查询层不输出 `content`，`lineage` 仅来自派生行 metadata。**注意**：`before_state_json` / `after_state_json`（`query.py:166-167`）由 `service._snapshot` 生成，其完整内容**未在本审查中逐字段核实**（UNKNOWN） |
| 未经授权的网络或在线模型调用 | 未发现（G4） |
| 提示注入污染 | 本轮无模型调用，不适用 |
| 宽异常隐藏 | 未发现（G8） |

**原始记忆写入探针**：三次端到端相关探针（Q 系列、P0 形态系列、S1）均记录 `RECORDS_UNCHANGED` 或等价检查，结果一致未变。

## 8. 验证环境、局限与未完成事项

### 8.1 探针环境

- 临时库位于 `tempfile.mkdtemp` 系统临时目录，非项目内，探针脚本位于 `$TEMP`（4 个，非项目内，未入库）。
- 临时库由 ORM `create_all` 建立，**非正式迁移结构**。
- 所有探针使用 `Settings(data_dir=<temp>, database_url=<temp>)` 构造。

### 8.2 数据库隔离证据

- 生产库 `jme/data/jme.db`（458,752 B）、`-shm`（32,768 B）、`-wal`（0 B）mtime 为 2026-11-12，本审查期间未变（stat 证据）。
- **本审查未打开、未读取、未哈希、未连接生产库，未执行任何 SQL 于生产库。**
- 局限：`ReadOnlyProjection` 解析路径时出现短名不一致（见 §8.4），但该问题只影响临时库，未涉及生产库。

### 8.3 端到端 CONFLICT 写入探针：BLOCKED

- 尝试：在隔离临时库中插入两条同主题 ACTIVE 记忆（内容取自既有测试 `_conflict_rows` 的同一组文本），调用真实 `JMRService.run()`，读取 `memory_corrections.metadata_json`。
- 结果：`run()` 在 `service.py:525→120→125` 的 `_total()` 调用 `ReadOnlyProjection.read_memories` 时抛出 `sqlite3.OperationalError: unable to open database file`（`projection.py:59`）。
- 根因（已定位）：`ReadOnlyProjection.__init__` 对 `settings.database_path` 执行 `Path.resolve()`（`projection.py:207`），临时路径中的 Windows 短名 `ADMINI~1` 被展开为 `Administrator`，指向不存在的文件。
- **性质**：BLOCKED（验证环境路径兼容性），**不是 PASS，也不是 FAIL**。按任务书 §三，无法安全完成的验证应标记 BLOCKED，且不得通过修改代码或环境来强行通过。
- 对本轮结论的影响：静态证据（C2、C3：`app/` 全仓无 conflict_class 写入点）已足以判定 P1-CONFLICT 写入缺口仍存在，端到端证据仅为补充，**不改变结论**。

**F-9（P2，ENVIRONMENT / COMPATIBILITY）**：`ReadOnlyProjection` 对含 Windows 短名的路径解析不一致，可能在任何使用短名路径的部署或测试中复现。此为兼容性风险，不构成本轮修复缺陷，需记录。

### 8.4 未完成与无法验证事项

| 项 | 状态 | 原因 |
|---|---|---|
| 正式全量回归重新运行 | 未执行 | 任务书本次不要求；F-7 需负责人裁定是否重跑 |
| 端到端 CONFLICT 写入动态证据 | **BLOCKED** | 见 §8.3 |
| `before/after_state_json` 逐字段内容核实 | **UNKNOWN** | 未在本审查范围内逐字段核实 `_snapshot` |
| 时间字段格式与时区 | **UNKNOWN** | 数据库 TEXT 存储，未做格式审查 |
| 修复报告 T08 脚本可复核性 | **NOT VERIFIABLE** | 脚本仅存于已删除的临时目录，不在项目内 |
| 非对象形态在 `void_and_rebuild` 端到端的恢复行为 | 未动态验证 | 仅实测 `void_derived` 层崩溃，未跑完整恢复流程 |
| 三项既有 JMR 失败的修复 | 未修复（按授权） | 本审查只读 |
| G4 原始记忆间接影响的完整动态证明 | 部分 | 查询路径探针一致未变；未覆盖 run() 写入路径（因 BLOCKED） |

## 9. 新发现风险清单（按严重程度）

| 编号 | 严重度 | 文件与行号 | 触发条件 | 实际影响 | 证据 | 是否本轮新引入 | 阻断 JMR-02 | 修复方向 | 需额外授权 |
|---|---|---|---|---|---|---|---|---|---|
| **F-1** | **P0（数据可见性 / 服务可用性）** | `provenance.py:101-109`；`store.py:222`；`store.py:244-251`；`service.py:638` | `metadata_json` 为合法 JSON 非对象（数组、字符串、数字、布尔、null） | `list_derived`、`list_proposals`、`void_derived`、`read_derived`、`void_and_rebuild` 全部抛 `AttributeError`，整个 JMR 查询与恢复路径不可用；违背修复声称的"损坏行保持可见" | Q1、Q2、探针 p0b（8 形态中 5 个崩溃） | **既有缺陷，但修复声称已覆盖，修复未生效于此形态** | **是** | `rule_of` 增加 `isinstance(payload, dict)` 检查，非对象返回 `""` 使其进入 corrupt；`_corruption_reason` 的 `metadata_not_object` 分支方可达 | 否（属 `provenance.py` 小修，但该文件不在 REMEDIATION-01 授权表，**需负责人授权**） |
| **F-2** | P1（功能缺口） | `service.py:439`；`detectors.py:297-303` | 生产写入 CONFLICT | `list_conflicts(conflict_class=)` 在生产恒空；修复报告措辞易误导 | §7.3 C1–C3 | 既有 | 是（CONFLICT 功能） | 检测器产出分类 + service 保存；需裁定映射规则 | **是**（`detectors.py` 授权 + 映射裁定） |
| **F-3** | P1（审核可信度，设计风险） | `query.py:133` | 存储状态为 APPROVED | `status` 字段输出 `APPROVED`，下游可能误当作已批准 | §7.2 B5 | 既有（修复未处理） | 建议在 JMR-03 前裁定 | 降级为非审批词汇或强制 PENDING；由负责人裁定 | 是（语义裁定） |
| **F-4** | P2（数据契约） | `schemas/jmr.py:67` | confidence 为 NaN / Infinity / 超范围 | 异常数值进入响应 | 探针 Q4 | 既有（修复未覆盖） | 否 | 增加 `allow_inf_nan=False` 与 `[0,1]` 范围校验 | 否（`schemas/jmr.py` 在授权内） |
| **F-5** | P1（恢复能力） | `service.py:645+`（`void_and_rebuild` 第一步） | 同 F-1 | 失败恢复路径不可执行 | §7.7 G7 | 既有（随 F-1） | 是 | 随 F-1 修复 | 随 F-1 |
| **F-6** | P3（类型转换） | `query.py:156` | `source_memory_ids` 含 None 或数字 | 静默转为字符串 `"None"` 或 `"3"` | §7.4 D10 | 既有 | 否 | 拒绝非字符串元素，或显式报错 | 否 |
| **F-7** | P1（证据不完整） | 修复报告 §8.3 / §8.4 | pytest 缓存 `lastfailed` 含多个非 JMR 失败 | 回归结论可能漏报既有失败 | §7.8 H7 | 证据问题 | 建议在 JMR-03 前核对 | 负责人裁定重跑全量并校正报告 | 是（重跑 pytest 需负责人确认） |
| **F-8** | P2（测试覆盖） | `tests/`（无对应用例） | 非对象 metadata | 绿色回归掩盖 F-1 | §7.8 H4 | 既有 | 否（但须补测） | 补充非对象形态的隔离测试 | 测试新增需授权（T 所有权） |
| **F-9** | P2（环境兼容） | `governance/projection.py:207` | 含 Windows 短名的路径 | 投影指向不存在文件 | §8.3 | 既有 | 否 | 对路径使用 `os.path.realpath` 或统一长路径 | 是（projection 为 P1 核心模块，禁区） |
| F-10 | P3（死代码） | `store.py:35-36` | — | `metadata_not_object` 不可达 | §7.1 A3 | 本轮（修复报告声称已支持） | 否 | 随 F-1 修复后可达 | 随 F-1 |

**注**：F-1 是唯一满足"P0 安全/完整性缺陷，已确认，修复声称覆盖但实际未覆盖"的问题。按任务书 §八，它**必须被明确标记**并建议停止相关下游工作。

**关于 F-1 是否为"修复引入"**：该缺陷在 REMEDIATION-01 之前即存在（`rule_of` 位于 `provenance.py`，修改时间 2026-11-13 00:00:21，早于 14:16 修复开始）。因此它是**既有缺陷**，修复报告的 P0 修复**未覆盖**它，而修复报告的表述（"损坏 metadata 不再导致记录静默消失"）对此形态**不成立**。这一点是修复报告的声明失实，必须如实记录。

## 10. 是否建议进入 JMR-02 下一阶段

**不建议。**

理由：

1. **F-1（P0）未解决**：合法非对象 JSON 会使查询、审核列表与失败恢复路径整体不可用。这是数据完整性与服务可用性问题，且修复报告声称已解决。在解决前进入下一阶段（审批桥接、HTTP 承载）会把该缺陷暴露给上层。
2. **F-2 / CONFLICT 写入未实现**：`conflict_class` 在生产数据中恒缺失，依赖它的冲突报告功能不成立。
3. **F-7 证据不完整**：回归结论与 pytest 缓存存在未解释的差异，必须由负责人裁定核对后才能信任 `509 passed` 作为基线。
4. **F-3 需裁定**：APPROVED 的呈现语义在 JMR-03 审批桥接前必须明确。

**允许的下一步（需负责人批准）**：仅限修复 F-1（涉及 `provenance.py` 授权）并补充非对象形态测试（F-8），修复后再次只读审查。

## 11. 修复建议与优先级

| 优先级 | 项 | 建议 | 授权需求 |
|---|---|---|---|
| **P0** | F-1 / F-5 / F-10 | `provenance.rule_of` 增加 `isinstance(payload, dict)` 检查，非对象返回 `""`；补充数组、字符串、数字、布尔、null 形态的隔离测试；重新验证 `void_derived` 与 `void_and_rebuild` | **需负责人授权修改 `provenance.py`**，并授权新增测试 |
| **P1** | F-2 | 检测器产出分类；service 保存；裁定四类映射规则 | 需授权 `detectors.py` 与映射裁定 |
| **P1** | F-3 | 裁定 APPROVED 呈现语义（降级或保持），在 JMR-03 前落实 | 需负责人语义裁定 |
| **P1** | F-7 | 重跑全量统一入口，并校正 REMEDIATION-01 报告的失败清单 | 需负责人确认重跑 |
| P2 | F-4 | confidence 增加有限性与范围校验 | 无（`schemas/jmr.py` 授权内） |
| P2 | F-8 | 补充非对象 metadata 测试 | 需 T 所有权授权 |
| P2 | F-9 | 路径规范化或文档化 | projection 为 P1 禁区，需单独授权 |
| P3 | F-6 | 拒绝非字符串 source ID | 无（`query.py` 授权内） |

## 12. 安全边界审查结果

| 边界 | 结论 |
|---|---|
| 严格只读 | **通过**（静态与探针） |
| 原始记忆写入 | **通过**（无写语句；探针未变） |
| 派生表越权写 | **通过**（查询路径无写入） |
| 禁止函数调用 | **通过**（G3） |
| 治理绕过 | **通过**（无 authorized_write 调用） |
| 未授权网络 / 模型 | **通过**（G4） |
| 生产库访问 | **通过**（未访问；mtime 未变） |
| 数据完整性（损坏行） | **FAIL**（F-1） |
| 审核可信度（review） | **CONDITIONAL**（F-3） |

## 13. 未授权文件是否发生变化

**否。** 本审查期间：

- 源代码（`jme/app`、`jme/tests`）无修改（`find -newermt 14:36` 无输出，`jme/.pytest_cache` 除外）。
- 冻结文件哈希未变：`docs/JarvisAI-2.0-Authority-Spec.md` `067ccc3b…694`；`deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md` `300ce12b…a01a`。
- 生产库 mtime 未变。
- 项目内无审查残留脚本（`find -name "*review2*"` 无输出）。
- 探针脚本仅位于系统临时目录，非项目内，未入库。

**注意**：`jme/.pytest_cache` 在修复后被修改（`lastfailed`、`nodeids`），这是修复阶段执行 pytest 的副作用，不属于源代码，本审查未触碰。

## 14. Git 工作区变化

| 项 | 值 |
|---|---|
| 分支 | `main` |
| HEAD | `bd3361b987d9865f853fc61dfc10a0819d757499`（未变） |
| 审查开始工作区总数 | 242 |
| 审查结束工作区总数 | 243（增量为本报告文件） |
| Git 写操作 | **无**（未 add / commit / reset / clean / checkout / stash / push） |

## 15. 修复报告声明的核对汇总

| REMEDIATION-01 声明 | 本审查结论 |
|---|---|
| P0 损坏记录不再静默消失 | **不成立于合法非对象 JSON 形态**（F-1） |
| 损坏行不被误分类为有效规则 | 对已知形态成立；`metadata_not_object` 分支不可达（F-10） |
| P1 review 伪造身份已解决 | **成立**（B1–B7） |
| P1 CONFLICT 写入 BLOCKED | **与本审查一致**（BLOCKED） |
| T08 CONFLICT 写入正确 | **不成立为写入证据**，仅读取（C7、NOT VERIFIABLE） |
| P2 Pydantic 运行时校验 | **成立**，但 NaN/Infinity 未覆盖（F-4） |
| P2 rule/kind | **成立** |
| P3/P4 空值与边界 | **基本成立**，F-4、F-6 残留 |
| 三项既有 JMR 失败为修改前即存在 | **成立**（H1） |
| 七项 r4 失败为副本伪影 | **基本成立**，未完全独立证实（H3） |
| 509 passed 基线 | **未独立复核**（H6） |
| 全量回归 3 failed 为完整失败集 | **不完整**（F-7） |

## 16. 最终审查结论

| 审查项目 | 结论 |
|---|---|
| P0 损坏 metadata | **FAIL** |
| P1 review 安全性 | **CONDITIONAL** |
| P1 CONFLICT 写入 | **BLOCKED** |
| P2 Pydantic | **CONDITIONAL** |
| P2 rule/kind | **PASS（有条件）** |
| P3 空值与边界 | **CONDITIONAL** |
| Service 业务安全 | **FAIL** |
| 测试证据可信度 | **CONDITIONAL** |
| 本轮新增风险 | **有**（F-1 为修复声称覆盖但未覆盖，并非本轮代码引入；F-8、F-7 为证据缺口；需如实标注） |
| **整体独立审查** | **FAIL** |

**FAIL 的依据**：F-1 是已确认的数据完整性与服务可用性缺陷，修复报告声称已解决的 P0 问题在合法非对象 JSON 形态下**实际未生效**，并进一步导致失败恢复路径（`void_and_rebuild`）不可用。这属于"核心修复实际上未生效"的 FAIL 情形（任务书 §八 定义）。

**不是 BLOCKED 的依据**：F-1 的根因、位置与修复方向均已通过独立代码证据确认，不需要额外环境即可判定；BLOCKED 项（CONFLICT 端到端）仅为补充证据，不改变结论。

**不代表**：JMR-01 验收通过；JarvisAI 2.0 整体安全验收通过；JMR-02 任何阶段通过。

## 17. 时间与停止声明

- **开始时间**：2026-11-13 14:36:30 +0800
- **结束时间**：报告生成时（约 15:05 +0800）
- 本审查为**只读**。未修改任何源代码、测试、pytest 配置、P0 门禁、CI、数据库、风险台账或历史报告。
- 未修改 `detectors.py`。
- 未注册 HTTP API，未修改 Container、main.py、routes。
- 未进行生产数据库验证，未启动生产治理任务。
- 未启动 JMR-03，未进行后续开发。
- 等待负责人审核本报告。**本报告不替代开发报告，也不宣布任何阶段通过。**

## 18. 建议

1. **立即**：由负责人授权修复 F-1（`provenance.rule_of` 非对象检查）并补充对应隔离测试，修复后重新只读审查。
2. 在 F-1 修复前，**暂停 JMR-02 下游工作**（HTTP 承载、审批桥接），任务书 §八要求。
3. 裁定 F-2 的 CONFLICT 映射规则与 `detectors.py` 授权。
4. 裁定 F-3 的 APPROVED 呈现语义。
5. 授权核对 F-7：重跑全量回归并校正修复报告失败清单。
6. 记录 F-9（短名路径兼容性）为已知兼容性风险，不在本阶段修复。
