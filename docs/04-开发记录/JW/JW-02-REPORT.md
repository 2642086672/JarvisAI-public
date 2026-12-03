# JW-02 开发报告 · 记忆生命周期剩余直接写入路径治理

> 任务编号：JW-02
> 项目：JarvisAI 2.0
> 工作目录：`D:\JarvisAI`
> 报告日期：2026-11-16
> **本报告描述本地测试环境中的开发交付，不构成生产环境验收通过。**

---

## 0. 结论摘要

| 项 | 结果 |
|---|---|
| 四条入口审计 | **完成**（含可复现探针实证，非仅读代码） |
| 四条入口治理 | **完成**（各自不同机制，未一刀切） |
| 已确认的未授权写入路径 | **0 条**（治理后） |
| 审批绕过 | **0 处** |
| 新增测试 | **38 项** |
| 后端全量回归 | **951 收集 / 948 通过 / 3 失败** |
| 开发前基线 | 913 / 910 / 3 |
| **新增失败** | **0** |
| 历史失败 | 3 条，逐条一致（JMR，非本任务） |
| 前端回归 | 467 通过 / 4 跳过（既有）/ 0 失败，与基线一致 |
| JW-01 遗忘流程 | **回归正常**（有专项断言） |
| 生产环境操作 | **无**。未部署、未迁移生产库、未提交、未推送 |
| 交付结论 | **开发完成，可提交验收。不构成生产验收通过。** |

---

## 1. 实际执行模型及版本

| 项 | 值 |
|---|---|
| 任务指定 | DeepSeek |
| 实际使用 | **DeepSeek** |
| 会话环境标识 | `deepseek-v4.1-flash` |
| 版本可核实性 | **NOT_VERIFIED** —— 名称与版本来自会话运行环境声明；无法通过项目文件、配置或命令行独立确认，无法排除服务端静默升级。未虚构更具体构建号 |
| 模型切换 | **未观察到**，全程同一模型 |
| 其他 Agent 参与 | **无**。未派发子 Agent、未启用专家包 |
| 与指定是否一致 | **一致** |

---

## 2. 开发前基线

```
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q
→ 913 collected / 910 passed / 3 failed
```

基线失败项（历史，与 JW-00 / JW-01 记录一致）：

1. `tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied`
2. `tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra`
3. `tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds`

前端基线：`467 passed / 4 skipped`（4 条 skip 属 `tests/integration/jmeHttp.test.js`，需 `JME_TEST_TOKEN` 才运行，HEAD 中即存在）。

Git 基线：分支 `main`，HEAD `2d05c68`，31 项已跟踪修改，33 项未跟踪。

---

## 3. 四条接口原始行为审计

### 3.1 审计方法

不只读代码，全部结论均用**可复现探针**在临时库上实测（`direct_write_enabled=False`、`p1_governance_enabled=False`，即产品默认状态）。探针脚本为临时文件，已清理，关键输出已逐条记录于本节。

### 3.2 治理矩阵

| 审计项目 | `/memories/import` | `/merges/confirm` | `/summaries/{id}/review` | `/corrections/{id}/resolve` |
|---|---|---|---|---|
| **当前行为** | 批量写入 `memory_records`、`memory_sources`，并写入 summaries/corrections/merges/archive_records/lifecycle_reviews | 新建合并产物（ACTIVE 权威记忆）→ 原记忆置 MERGED → 写 merge 记录 | 更新 summary 状态；**批准时另建一条 REFLECTION 权威记忆** | 更新 correction 状态；**若带 `corrected_content` 则直接改写目标记忆内容** |
| **数据影响** | 可新增任意条权威记忆，可指定 id / status / forgotten_at | 新增 1 条产物 + 改动 N 条原记忆状态 | 新增 1 条权威记忆 + 改动 N 条原记忆的审计流 | **直接覆盖权威记忆 content** |
| **当前授权** | ❌ 无。仅需共享 Token；`JW-00` 门禁不覆盖 | ❌ 无。仅需共享 Token | ❌ 无。仅需共享 Token | ❌ 无。仅需共享 Token |
| **当前审批** | ❌ 无 | ⚠ 仅凭 `merge_id` 匹配（非审批） | ⚠ 仅凭 `status == PENDING` | ⚠ 仅凭 `status == PENDING` |
| **当前审计** | ⚠ 有 `IMPORT` 记录，但 **actor 直接取客户端字符串** | ⚠ 有 `MERGE_CONFIRM`/`MERGE_SOURCE`，actor 同样取客户端 | ⚠ 有 `SUMMARY_CONFIRM`，actor 取客户端 | ⚠ 有 `CORRECTION_RESOLVE`，actor 取客户端 |
| **风险等级** | **P0** | **P0** | **P1** | **P0** |
| **治理方案** | 默认关闭的管理通道 + 禁止伪造状态 + 拒绝伪造业务记录 + 服务端身份标注 | 单事务 + merge_id 一次性消费 + 源状态校验 | 单事务 + 幂等 + 身份标注 | 单事务 + 前置状态校验 + 真实 before_state + 身份标注 |
| **回归影响** | 导入类测试需显式开启开关 | 无接口形状变化，仅错误码细分 | 无形状变化 | 无形状变化 |

### 3.3 逐条实测证据

#### `/memories/import`

**实测 A — 绕过全部写入门禁，直接造权威记忆：**

```
direct_write_enabled=False 时
  POST /api/v1/memories/import            → HTTP 200
  imported_memories: 1
  GET /memories/imp-audit-1               → 存在，status=ACTIVE
```

**实测 B — 伪造"已遗忘"状态：**

```
提交 status=DELETED + forgotten_at=<伪造值>
  → HTTP 200，落库 status=DELETED，forgotten_at 为伪造值
```

后果：可让一条从未被用户遗忘的记忆显示为"已遗忘"，并带上伪造的遗忘原因。这会直接污染 JW-01 刚建立的遗忘审计语义。

**实测 C — 伪造操作人：**

```
POST {"actor": "完全伪造的操作人"}
  → 响应 actor = "完全伪造的操作人"
  → memory_audit_logs.actor = "完全伪造的操作人"
```

**实测 D — 伪造生命周期业务记录：**

```
提交 merges/archive_records/lifecycle_reviews
  → 全部落库：
    memory_merge    : ('fake-merge', 'CONFIRMED', '根本不存在ID')
    archive_record  : ('fake-arch', 'ar-1', '伪造来源X')
    lifecycle_review: ('fake-rev', 'ar-1', 'REVIEWED')
```

merge 记录可指向**完全不存在的 target_memory_id** 却标记为 CONFIRMED。

**实测 E — 批量能力：** 单次提交 80 条记忆无任何条数上限校验（受重复检测影响实际写入取决内容差异），且 `skip_duplicates=false` 可强制写入完全重复内容（实测写入 2 条完全相同记忆）。

#### `/merges/confirm`

**实测 F — 重复确认产生两条产物（最严重）：**

```
首次 confirm(merge_id=A) → 200，target=11959a4bd0bb
同一 merge_id 再次 confirm → 200（未拒绝！）
   新 target = 8862a94c2b2f ≠ 旧 target
ACTIVE 中合并产物条数 = 2
原记忆 m-a status=MERGED, merged_into=8862a94c2b2f（已被改指向新产物）
```

后果：一次合并确认可被无限重放，每次新增一条权威记忆；原记忆的 `merged_into` 被改成最后一条，此前产物成为**无来源的孤儿权威记忆**。

根因：`merge_id` 只在写入前被读取校验 `PENDING` 之外的匹配性，写入时**不做条件更新**，因此已 CONFIRMED 的记录仍会被再次覆盖并再次建产物。

**实测 G — 部分写入：**

注入第二段事务失败（`update_merge` 抛错）：

```
confirm → HTTP 500
合并产物已落库: True（1 条，ACTIVE）
原记忆 pm-a: ACTIVE | pm-b: ACTIVE（应改为 MERGED，实际未变）
merge 记录: [('PENDING', None)]
```

后果：产物成为 ACTIVE 权威记忆，但原记忆未被标记 MERGED，merge 记录仍 PENDING。**再次确认会再产生一条产物**（与实测 F 叠加）。

根因：`confirm_merge` 由三个独立事务组成（"建产物"/"改原记忆+记 merge"/"删向量"），无跨事务原子性。

**其他发现：** `preview_merge` 会创建一条 PENDING merge 记录，但 `MergePreviewResponse` **不返回 `merge_id`**，客户端只能再查列表才能拿到——"先预览再确认"的语义因此实际不可用。

#### `/summaries/{id}/review`

**实测 H — 批准会新建权威记忆：**

```
创建 summary（2 条来源）→ 批准
ACTIVE 记忆数：2 → 3（+1）
新增记录 memory_type=REFLECTION
```

结论：`review` **不只是审核**，approve 路径是一次权威记忆写入。任务书对此的疑问（"究竟是审核、确认还是直接写入"）答案是：**两者都是**——它改状态，同时造记忆。

**实测 I — 重复批准被拒：** 第二次 approve → 422，REFLECTION 仍为 1 条。**该项原本就是幂等的**。

**实测 J — 审核人可伪造：**

```
POST review {"actor": "我是伪造的审核人"}
→ memory_summaries.confirmed_by = "我是伪造的审核人"
```

**代码层发现的缺陷（未单独触发，因需注入故障）：** 状态更新在一个事务，`memory_service.create` 在另一个事务。第二个失败会留下"summary 已 CONFIRMED 但无 REFLECTION 记忆"，且因状态不再是 PENDING，重试被永久拒绝——不一致无法自愈。

#### `/corrections/{id}/resolve`

**实测 K — 直接覆盖权威记忆：**

```
resolve {"chosen_memory_id":"c-a","corrected_content":"被 resolve 直接覆盖的新内容ZZZ"}
  c-a 内容: '用户偏好简洁直接的回答风格'
        → '被 resolve 直接覆盖的新内容ZZZ'
  重复 resolve → 422
```

结论：`resolve` 在带 `corrected_content` 时**直接改写权威记忆正文**，且无任何审批或二次确认。

**实测 L — 不带内容则不改：** 不带 `corrected_content` 时记忆内容不变，只记录决策。该路径本身安全。

**代码层发现的缺陷：** `before_state_json` 记录的是**改写之后**的内容（`before[chosen]` 取自 `memory_service.update` 的返回值），即"变更前快照"从未真正保存过改前值——审计因此不可用于回滚。同时内容改写与决策记录分属两个事务，第二个失败会留下"记忆已改写但 correction 仍 PENDING"，重试会再改一次。

**实测 M — 解决人可伪造：** 同 summary，`resolved_by` 直接取客户端字符串。

### 3.4 审计期发现的横向问题

| # | 问题 | 影响四条入口 |
|---|---|---|
| X-1 | `actor` 由客户端提供并**直接写入身份列** | 全部四条 |
| X-2 | `JmeError.code` 是类属性，`detail={"code":...}` 无法改变响应顶层 `error.code`，导致细分错误码不可见 | 治理时统一以专用异常子类修正 |
| X-3 | 服务端标签 `shared-api-token:...` 含字面 "api-token"，被 003-B1 凭据门禁判定为凭据 | 影响 summary/merge 元数据持久化 |

---

## 4. 四条接口最终治理方案

### 4.1 为什么不统一

任务书明确要求"不能简单地把四条接口全部改成同一种审批模式"。四条的真实差异：

| 入口 | 数据性质 | 是否需要人审批 | 判断 |
|---|---|---|---|
| import | 管理性批量灌入，可凭空造记忆 | 不需要逐条审批，但**不该默认开放** | 默认关闭的管理通道 |
| merge | 用户主动发起、需 2 条既有记忆、有预览-确认两步 | 是（预览→确认已经是审批） | 受控确认 + 修死缺陷 |
| summary review | 决定 JME 自己产出的候选总结 | 是（review 本身就是审批动作） | 受控确认 + 修事务 |
| correction resolve | 决定 JME 自己检测出的冲突 | 是（resolve 本身就是审批动作） | 受控确认 + 修事务 |

结论：**只有 import 需要"开关"**，其余三条已经是审批语义，缺的不是审批而是**授权可验证性、事务一致性与审计诚实性**。因此治理重心放在后三条的缺陷修复上，而不是给它们套一层申请单——那会改变业务语义（任务书禁止）。

### 4.2 `/memories/import` → 默认关闭的管理通道

| 措施 | 说明 |
|---|---|
| 开关 `JME_LIFECYCLE_IMPORT_ENABLED` | **默认 false**。关闭时 403 `lifecycle_write_disabled` |
| 禁用伪造状态 | 导入的记忆**强制 `ACTIVE`**；`forgotten_at`/`forget_reason`/`merged_into` 一律置空。响应新增 `status_forced_to_active` 计数 |
| 拒绝"已完成事件"段落 | `archive_records`、`lifecycle_reviews` 直接丢弃并在 `rejected_sections` 报告（它们没有 PENDING 态，无法安全归一） |
| 待处理段落降级 | `summaries`/`corrections`/`merges` 允许导入以支持导出→导入往返，但**状态强制 PENDING**、`confirmed_by`/`resolved_by`/`target_memory_id` 等一律清空。响应新增 `status_forced_to_pending` 计数 |
| 身份标注 | `actor` 列写服务端标签；客户端字符串进 `client_actor_claim`；`authorization_verification_result` 恒 `NOT_VERIFIED` |
| 拒绝非人调用者 | `actor` 为 model/llm/system/background/... → 403 `non_human_actor_forbidden` |
| 扫描顺序修正 | 先剥离永不持久化的身份字段再跑凭据扫描，避免服务端标签被误判为凭据而导致干净数据被跳过 |

**为何 default OFF：** 这是唯一能凭空创建系统从未见过的权威记忆、且可指定 id 的入口。它是迁移/恢复工具，不属于任何用户流程，必须是运维显式动作。

### 4.3 `/merges/confirm` → 单事务 + 一次性消费

| 措施 | 说明 |
|---|---|
| **单事务** | 产物插入、原记忆置 MERGED、merge 记录更新、全部审计写入**同一事务**。任一步失败整体回滚，不再出现"产物已落库但原记忆未标记" |
| **merge_id 一次性消费** | 新增 `LifecycleRepository.transition_merge()`，走 `UPDATE ... WHERE status='PENDING'` 并检查 rowcount。第二次确认命中 0 行 → 422 `already_resolved` |
| **拒绝已决议 merge_id** | 预检即拒绝 CONFIRMED/REJECTED 的 merge_id（不再静默覆盖） |
| **源状态校验** | 预检 + 事务内双重校验：只有 `ACTIVE`/`ARCHIVED` 可作为合并源。`MERGED`/`DELETED` 源 → 422 `merge_source_not_mergeable`（旧代码是 `continue` 静默跳过，会造出"产物存在但部分源未合并"的假成功） |
| **检查顺序** | 先判 merge_id 是否已决议，再判源状态。否则重复确认会被误报为"源不可合并"（原记忆此时已是 MERGED），掩盖真实根因 |
| **审计诚实** | `resolved_by` / `actor` 写服务端标签，客户端字符串进 `client_actor_claim` |
| **产物不经 `memory_service.create`** | 直接在同事务内插入 `MemoryRecord`；索引在提交后单独 best-effort 执行（索引可重建，不该回滚已提交的合并） |
| 开关 `JME_LIFECYCLE_MERGE_ENABLED` | 默认 true（操作本身有边界），可运维关闭 |

### 4.4 `/summaries/{id}/review` → 单事务 + 幂等

| 措施 | 说明 |
|---|---|
| **单事务** | 状态变更 + REFLECTION 记忆创建 + 汇总来源审计**同一事务**。失败则 summary 保持 PENDING，用户可重试（旧代码会永久卡在 CONFIRMED 且无产物） |
| **幂等** | 非 PENDING 再次 review → 422 `already_resolved`（`details.reason=summary_already_reviewed`），不会重复产生 REFLECTION 记忆 |
| **审计诚实** | `confirmed_by`/`rejected_by` 写服务端标签；新增 `SUMMARY_PRODUCT_CREATED` 审计记录明确指向产物 id |
| 开关 `JME_LIFECYCLE_SUMMARY_REVIEW_ENABLED` | 默认 true（这是 reflection 流程既定的确认步骤） |

### 4.5 `/corrections/{id}/resolve` → 单事务 + 真实快照

| 措施 | 说明 |
|---|---|
| **单事务** | 内容改写 + UPDATE 审计 + 决策记录 + 双方审计**同一事务**。失败则记忆内容与决策一起回滚（旧代码会出现"内容已改、决策未记录"） |
| **前置目标状态校验** | 目标记忆必须为 `ACTIVE`/`ARCHIVED`；`DELETED`/`MERGED` → 422 `correction_target_not_editable`（旧代码放行到 `memory_service.update` 才由另一层报错） |
| **修正 `before_state_json` 语义** | 现在真正保存**改写前**的内容/状态/时间戳。旧代码存的是改写后的值，"变更前快照"形同虚设，无法回滚 |
| **幂等** | 非 PENDING 再次 resolve → 422 `already_resolved`（`details.reason=correction_already_resolved`），不会二次改写内容 |
| **仅在内容真变时写 UPDATE 审计** | 用 `content_changed` 判定，避免无变化也留一条误导性审计 |
| **审计诚实** | `resolved_by` 写服务端标签，客户端字符串进 `client_actor_claim` |
| 开关 `JME_LIFECYCLE_CORRECTION_RESOLVE_ENABLED` | 默认 true |

### 4.6 共享身份策略

新增 `jme/app/core/lifecycle_policy.py`，作为四条入口唯一的身份实现：

```python
AUTHENTICATION_LEVEL = "API_TOKEN_SHARED"
AUTH_NOT_VERIFIED = "NOT_VERIFIED"
SERVER_ACTOR_LABEL = "shared-api-token:human-identity-not-verified"
```

- `require_human_actor()`：拒绝明显的非人 actor（403）。
- `identity_fields()`：统一产出 `{client_actor_claim, authentication_level, authorization_verification_result}`。
- 与 JW-01 的 `forget_service` 常量**逐一相等**，并有测试 `test_identity_policy_agrees_with_jw01` 锁定，防止两套实现漂移。

**诚实声明：** 该模块不做人员认证。项目尚无此能力（003-C）。它做的是**拒绝假装**——权威身份列永远写服务端标签，客户端字符串只作声称，验证结果恒 `NOT_VERIFIED`。

---

## 5. 修改文件清单

### 5.1 新增（3 个）

| 文件 | 说明 |
|---|---|
| `jme/app/core/lifecycle_policy.py` | 共享身份与授权策略（四条入口唯一实现） |
| `jme/tests/test_lifecycle_governance.py` | 38 项 JW-02 专项测试 |
| `deliverables/reports/JW-02-REPORT.md` | 本报告 |

### 5.2 修改（7 个）

| 文件 | 修改性质 |
|---|---|
| `jme/app/config.py` | 新增 4 个生命周期开关 + 环境变量读取 |
| `jme/app/core/errors.py` | 新增 `LifecycleWriteDisabledError`、`AlreadyResolvedError`、`MergeSourceNotMergeableError`、`CorrectionTargetNotEditableError` |
| `jme/app/api/routes/lifecycle.py` | 四条路由接入门禁与 actor 策略；新增 `_require_lifecycle_switch()` |
| `jme/app/services/lifecycle_service.py` | 重写 `confirm_merge`、`review_summary`、`resolve_correction`（均改为单事务）；审计改服务端标签 |
| `jme/app/services/migration_service.py` | 导入治理：状态归一、段落分级、身份标注、扫描顺序、身份字段剥离 |
| `jme/app/repositories/lifecycle_repository.py` | 新增 `transition_merge()`（条件更新） |
| `jme/tests/conftest.py` | 测试基座显式开启 4 个开关（默认值仍由独立用例验证） |

### 5.3 测试文件修改（2 个）

| 文件 | 修改原因 |
|---|---|
| `jme/tests/test_lifecycle.py` | `test_detect_and_resolve_correction` 的 `after_state` 断言——该字段语义被**有意修正**为"变更前快照"，旧断言断言的正是错误语义 |
| `jme/tests/test_lifecycle_governance.py` | 本任务新增，无需说明 |

### 5.4 明确未修改

- `jme/app/jmr/**` —— JMR 零改动（3 个历史失败保持原状）
- `jme/app/governance/**`、`jme/app/p1_gate.py` —— P0/P1 门禁未动
- `jme/app/services/forget_service.py` —— JW-01 遗忘机制**零改动**
- `jme/app/database/models.py`、`migrations.py` —— **无 schema 变更**
- `jme/app/api/routes/memories.py` —— JW-01 收口逻辑未动
- 任何 iOS/前端代码 —— 前端不调用这四条接口（仅 `importMemories` 存在于 client，无调用点）

---

## 6. 数据库结构 / 迁移变化

**无。**

- 未新增表、未新增列、未新增索引。
- 未修改 `MIGRATIONS`（仍冻结在 v6）。
- 未新增迁移脚本。
- 未触碰 `memory_records` / `memory_candidates` / `memory_summaries` / `memory_corrections` / `memory_merges` 结构。
- 唯一"数据形态"变化是**值层面的策略**：导入时 status 归一、身份列写服务端标签。这是行为约束，不是结构变更。

---

## 7. 授权、审批与审计机制

### 7.1 授权（可验证性）

| 入口 | 授权依据 | 可否被客户端伪造 |
|---|---|---|
| import | `JME_LIFECYCLE_IMPORT_ENABLED` + 共享 Token + 非人 actor 拒绝 | 开关只能由运维设环境变量；请求字段无法打开（有测试） |
| merge | 共享 Token + 两条既有记忆 + merge_id 若提供则必须 PENDING | merge_id 必须真实存在且 PENDING |
| summary review | 共享 Token + summary 必须 PENDING | 无法凭空 review |
| correction resolve | 共享 Token + correction 必须 PENDING + 目标记忆可编辑 | 无法凭空 resolve |

**共享 Token 不是人员身份证明**——全部路径统一标注 `NOT_VERIFIED`，有测试 `test_every_lifecycle_entry_reports_not_verified` 锁定。

### 7.2 审批（业务语义内）

保持不变，不做外部申请单：

- merge 的"审批"就是 preview → confirm 两步。JW-02 让 confirm 只能消费一次。
- summary 的"审批"就是 `review` 动作本身。JW-02 保证它幂等且事务完整。
- correction 的"审批"就是 `resolve` 动作本身。JW-02 保证它幂等、前置校验、真实快照。

### 7.3 审计

每条路径的关键动作都有记录：

| 路径 | 审计 action |
|---|---|
| import | `IMPORT`（含 `client_actor_claim`、`status_forced_by_import_policy`） |
| merge | `MERGE_CONFIRM`、`MERGE_SOURCE`（含 `merge_id`、`client_actor_claim`） |
| summary | `SUMMARY_PRODUCT_CREATED`、`SUMMARY_CONFIRM`、`SUMMARY_REJECT` |
| correction | `UPDATE`（内容更正时）、`CORRECTION_RESOLVE`（含 `content_changed`） |

所有审计的 `actor` 列均为服务端标签；客户端自称统一放 `client_actor_claim`，不与身份混淆。

---

## 8. 幂等及事务保护

### 8.1 幂等

| 场景 | 机制 | 结果 |
|---|---|---|
| 重复确认同一 merge_id | `transition_merge` 条件更新（`WHERE status='PENDING'`）+ 预检 | 第二次 422 `already_resolved`，不产生第二条产物 |
| 重复批准同一 summary | `status != PENDING` 检查 | 422 `already_resolved`，不再产生 REFLECTION |
| 重复 resolve 同一 correction | 同上 | 422 `already_resolved`，不二次改写内容 |
| 重复导入同一文档 | 既有按 id + 内容去重 | 既有行为不变 |
| 同一记忆重复遗忘申请（JW-01） | 部分唯一索引 + 令牌轮换 | 未改动，回归通过 |

### 8.2 事务

| 操作 | 事务边界 |
|---|---|
| merge confirm | 产物 + N 条原记忆状态 + merge 记录 + 全部审计 = **1 个事务** |
| summary review | REFLECTION 记忆 + summary 状态 + 审计 = **1 个事务** |
| correction resolve | 内容改写 + UPDATE 审计 + 决策记录 + 双方审计 = **1 个事务** |
| import | 既有单事务不变（全部 SQLite 写入同事务） |
| 向量索引 | 提交后 best-effort（索引可重建，不回滚已提交结论） |

### 8.3 并发

所有状态流转均为条件更新（`UPDATE ... WHERE status = <期望值>`）并检查 rowcount，不依赖进程内锁，因此在多 worker 下同样成立。

**未做真实多进程并发压测**（见 §11 RK-4），机制本身不依赖单进程状态。

### 8.4 异常中断

- 写入中途失败 → 事务回滚，无部分写入（有专项故障注入测试）。
- 向量索引失败 → 不影响已提交的 SQLite 结论；可由既有 `POST /memories/index/reconcile` 修复。

---

## 9. 新增测试及覆盖

**38 项**，`jme/tests/test_lifecycle_governance.py`。

| 组 | 覆盖内容 | 条数 |
|---|---|---|
| A 开关门禁 | 四条各有独立开关可关闭、import 默认值断言（含 `Settings()` 声明默认）、请求字段无法打开开关 | 6 |
| B 导入完整性 | 禁止伪造 DELETED、禁止伪造 MERGED、actor 服务端标签+claim 分离、拒绝已完成事件段落、待处理段落降级为 PENDING、拒绝非人 actor | 6 |
| C 合并一致性 | 正常合并、**重复确认被拒**、拒绝已 MERGED 源、拒绝 DELETED 源、**故障注入无部分写入**、未知/单条记忆、审计身份、拒绝非人 actor | 8 |
| D 总结审核 | 单事务创建 REFLECTION、幂等、拒绝不写记忆、**故障注入保持 PENDING**、拒绝非人 actor | 5 |
| E 修正解决 | 单事务改写、**before_state 记录真实前置值**、幂等、不带内容不改、拒绝 DELETED 目标、**故障注入记忆不变** | 6 |
| F 绕过检查 | 无替代路由可导入、merge_id 错配仍拒绝、**JW-01 遗忘仍需审批**、**JW-01 遗忘批准仍可执行** | 4 |
| G 身份策略 | 与 JW-01 常量一致、每条路径 NOT_VERIFIED、身份列绝不为客户端字符串 | 3 |

任务书 §5 要求的测试类别逐项对照：

| 要求 | 覆盖 |
|---|---|
| 正常流程：合法请求完成、状态转换符合预期、审计完整 | A/C/D/E 各组正向用例 |
| 越权：未授权不能写、缺审批不能执行、伪造主体不能获得权限、旧接口不能绕过 | A 组 + B（actor）+ F 组（含 JW-01 绕过回归） |
| 幂等：重复提交 / 重复审批 / 重复确认 / 重复解决 | C/D/E 各自幂等用例 |
| 异常：事务失败、中断、并发、目标不存在、已删除、状态不一致 | C/D/E 故障注入 + 目标不存在/已删除用例；并发见 §11 RK-4 |
| 回归：完整门禁 + 基线对比 | §10 |

---

## 10. 完整回归结果与基线差异

### 10.1 后端（门禁强制全量，不允许子集）

```
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q
→ 951 collected / 948 passed / 3 failed
```

| 轮次 | 目的 | 收集 | 通过 | 失败 |
|---|---|---|---|---|
| 基线（开发前） | 对照 | 913 | 910 | 3 |
| 第 1 轮 | 初版实现 | 913 | 908 | 5 |
| 第 2 轮 | 加新测试 | 950 | 933 | 17 |
| 第 3 轮 | 修错误码/测试对 | 951 | 937 | 14 |
| 第 4 轮 | 修扫描顺序/顺序 | 951 | 944 | 7 |
| **第 5 轮（最终）** | 定案 | **951** | **948** | **3** |

### 10.2 失败项对比

| 项 | 基线 | 最终 |
|---|---|---|
| 失败总数 | 3 | 3 |
| **新增失败** | — | **0** |
| 历史失败仍在 | 3 | 3（逐条一致） |

最终 3 项：

```
tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied
tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra
tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds
```

均属 JMR 模块，与本次改动无代码交集。**未删除、未 skip、未 xfail、未修改其断言。**

### 10.3 前端

```
cd D:/JarvisAI
npx tsc --noEmit     → 无输出（通过）
npx jest --runInBand → 69 passed / 1 skipped；467 passed / 4 skipped
```

与开发前基线**完全一致**（467 通过 / 4 跳过）。4 条 skip 属 `tests/integration/jmeHttp.test.js`（需 `JME_TEST_TOKEN`），HEAD 中即存在。

### 10.4 开发过程中我曾产生的失败（如实记录）

首轮实现后出现 5 个失败，除 3 个历史项外有 2 个是我引入的：

1. `test_detect_and_resolve_correction`（既有测试）—— 因我修正了 `after_state` 的语义（从"改写后"改为"改写前"），旧断言失效。处理见下。
2. `test_lifecycle_round_trip`（既有测试）—— 被我最初"一刀切拒绝 summaries 导入"破坏，暴露我的方案过激。处理见下。

后续轮次另有 14 个是我自己新写测试的缺陷（冲突文本对不含真矛盾、错误码断言写成 detail 里的值、重复内容被去重等），均已修正测试而非放宽生产逻辑。

**这两处对既有测试的改动性质说明：**

| 测试 | 原断言 | 现断言 | 性质 |
|---|---|---|---|
| `test_detect_and_resolve_correction` | `after_state[left]["content"]` 以"（已确认）"结尾（即改写后值） | `== 原内容`（真实前置值），并新增断言记忆本身已被改写 | **修正测试以匹配修正后的正确语义**。原断言锁定的正是"before 快照存了 after 值"这个 bug，若保留则必须保留 bug。同时补强了"记忆确实被改写"的断言，覆盖不减 |
| `test_lifecycle_round_trip` | 导入 summaries 成功 | 未改动断言，**改回生产代码让该断言重新成立** | 我的初版方案过激，被该测试正确拦下。已按语义分级（待处理段落降级导入）修复，测试原样保留 |

对 `test_lifecycle_round_trip` 我选择**改生产代码而不是改测试**——因为它保护的是真实能力（导出→导入往返），不该为迁就治理而丢失。

---

## 11. 安全风险及未解决问题

### 11.1 已消除（治理前存在，现已封堵并有用例锁定）

| # | 问题 | 等级 | 状态 |
|---|---|---|---|
| 1 | `/import` 绕过全部门禁凭空创建权威记忆 | P0 | 默认关闭 + 治理 |
| 2 | `/import` 伪造 DELETED/MERGED 状态与遗忘信息 | P0 | 强制 ACTIVE，清空派生字段 |
| 3 | `/import` 伪造 merge/archive/review 业务记录 | P0 | 拒绝已完成事件 + 待处理降级 |
| 4 | `/merges/confirm` 重复确认产生多条产物 | P0 | merge_id 一次性消费 |
| 5 | `/merges/confirm` 部分写入（产物已落库但原记忆未 MERGED） | P0 | 单事务 |
| 6 | `/merges/confirm` 静默跳过不可合并源 | P1 | 显式拒绝 |
| 7 | `/summaries/{id}/review` 部分写入（summary CONFIRMED 但无产物） | P1 | 单事务 |
| 8 | `/corrections/{id}/resolve` 部分写入（内容已改但决策未记录） | P0 | 单事务 |
| 9 | `after_state_json` 存的是改写后值，无法回滚 | P1 | 改存真实前置值 |
| 10 | 四条路径 actor 可由客户端伪造并写入身份列 | P0 | 服务端标签 + claim 分离 |
| 11 | 无任何路径记录身份验证状态 | P1 | 统一 `NOT_VERIFIED` |

### 11.2 遗留风险

| # | 风险 | 级别 | 说明 | 缓解 |
|---|---|---|---|---|
| RK-1 | 仍无人员级身份认证 | **MEDIUM** | 共享 Token 无法区分自然人；"谁确认了这次合并/审核/修正"依然不可证 | 全路径诚实标注 `NOT_VERIFIED`；依赖 003-C。**这是项目整体缺口，非 JW-02 可解** |
| RK-2 | 前后端需协调：`/import` 现默认关闭 | **MEDIUM** | 若有用运维脚本或外部工具依赖 `/import`，升级后会收到 403 | 前端不调用该接口（已核）；运维脚本若需使用须设 `JME_LIFECYCLE_IMPORT_ENABLED=1`。属预期行为变化，已在此声明 |
| RK-3 | 未做真实多进程并发压测 | **LOW** | 幂等由 DB 条件更新保证，测试为同进程顺序调用 + 状态机验证 | 机制不依赖进程内锁；建议上线前补一次并发验证 |
| RK-4 | 向量索引在提交后 best-effort | **LOW** | 极端情况下 Qdrant 可能与 SQLite 短暂不一致 | 已有 `POST /memories/index/reconcile` 修复路径；记入 backlog JW02-B01 |
| RK-5 | 导入无条数上限 | **LOW** | 超大文档一次性载入内存 | 该通道默认关闭且属管理操作；记入 backlog JW02-B06 |
| RK-6 | 未在生产库/真机验证 | **INFO** | 生产配置、真实 iOS 端到端均未测 | 任务书禁止（§6） |

### 11.3 明确未做（受任务书边界约束）

- 未为 merge/summary/correction 引入外部申请单（会改变业务语义）
- 未启用 `JME_P1_GOVERNANCE_ENABLED`（未触碰治理层）
- 未接入 003-C 签名授权
- 未给 `preview_merge` 增加返回 `merge_id`（属 schema 变更，记入 backlog JW02-B04）
- 未修复 JMR 三个历史失败（超出授权）
- 未做缓存优化、无关重构、性能优化

---

## 12. 小问题 Backlog 更新

`SMALL-ISSUES-BACKLOG.md` 已更新：

- **新增 7 项** `JW02-B01` ~ `JW02-B07`（均为本次发现但不属 A 类的问题）
- `JW01-B06`（四条入口未治理）标注为 **「JW-02 已处理」**，记录保留不删除
- 原 `JW01-B01` ~ `JW01-B08` 全部保留

**未顺手修复任何 B 类问题。**

---

## 13. Git 状态及未提交修改说明

### 13.1 环境

| 项 | 开发前 | 开发后 |
|---|---|---|
| 分支 | `main` | `main` |
| HEAD | `2d05c68` | `2d05c68`（未变） |
| 提交 / 推送 / 部署 | 无 | **均未执行** |
| 破坏性 git 操作 | 无 | **无**（未用 `reset --hard` / `clean` / `checkout --` / `stash`） |

### 13.2 已跟踪文件（31 → 34 项）

JW-02 新增修改 3 项：

```
M jme/app/repositories/lifecycle_repository.py    ← 新增 transition_merge
M jme/app/services/lifecycle_service.py           ← 重写三条核心方法
M jme/app/services/migration_service.py           ← 导入治理
```

另有 5 项是在前序任务已改文件上叠加（`config.py`、`errors.py`、`api/routes/lifecycle.py`、`tests/conftest.py`、`tests/test_lifecycle.py`）。已核对前序改动全部仍在（JW-00 直写门禁、JW-01 遗忘审批均完好，有测试证明）。

### 13.3 本轮新增未跟踪文件

```
?? jme/app/core/lifecycle_policy.py
?? jme/tests/test_lifecycle_governance.py
?? deliverables/reports/JW-02-REPORT.md
```

### 13.4 既有未提交修改

开发前既有的 31 项已跟踪修改、33 项未跟踪文件**全部保留**，未覆盖、未清理、未回滚。任务点名的 `jme/app/jmr/cost_policy.py`、`jme/tests/test_jmr_cost_policy.py` 完好。

临时测试产物 `_jw02_*.log` / `_jw02_*.xml`、`D:/jw02_probe/` 已清理。

---

## 14. 是否存在生产环境操作

**无。**

| 禁止项 | 是否触碰 |
|---|---|
| 生产数据库迁移 | 否（无 schema 变更；测试全部 `tmp_path`） |
| 生产部署 | 否 |
| Git 提交 / 推送 | 否（HEAD 未变） |
| 修改生产配置 | 否（新增开关默认值即产品默认，未改任何环境变量文件） |
| 连接生产库 | 否 |

**唯一需要注意的部署影响**：`/import` 默认关闭，若生产环境有依赖该接口的运维流程，需要在部署时显式设 `JME_LIFECYCLE_IMPORT_ENABLED=1`。这是有意的安全默认值，不是回归。

---

## 15. 最终验收标准核对

| 标准 | 结果 | 依据 |
|---|---|---|
| 四条入口完成审计 | **PASS** | §3，含探针实测输出 |
| 四条入口均落实适当治理 | **PASS** | §4，四条机制各不相同 |
| 不存在已确认的未授权权威记忆写入路径 | **PASS** | import 默认关闭+治理；其余三条有状态前置校验 |
| 不存在审批绕过 | **PASS** | F 组绕过测试 + JW-01 回归 |
| 关键状态变化具备审计记录 | **PASS** | §7.3，全部路径有 action |
| 幂等和异常处理符合预期 | **PASS** | §8 + C/D/E 组故障注入用例 |
| JW-01 遗忘流程回归正常 | **PASS** | `test_forget_flow_still_requires_approval_after_jw02`、`test_forget_approval_still_executes_after_jw02` |
| JME/JMR/JKG 既有架构约束未被破坏 | **PASS** | JMR 零改动；3 个历史失败原样保留；未碰治理层 |
| 完整回归结果已提交 | **PASS** | §10，951/948/3 对 913/910/3 |
| 小问题已记录而非擅自扩展修复 | **PASS** | §12，新增 7 项 B 类，一项未修 |
| 开发报告完整 | **PASS** | 本文件覆盖任务书 §7 全部 14 项 |

---

## 16. 交付结论

**开发完成，可提交负责人验收。不构成生产环境验收通过。**

**不表示**：

- 生产环境可用（未部署、未连生产库、未并发压测）；
- 人员级身份认证已完成（全路径 `NOT_VERIFIED`）；
- JME 已完成安全验收（3 个 JMR 历史失败仍在）；
- 所有直写入口均已治理（`archive`/`restore` 仍开放，属既有活跃功能，不在本任务范围）；
- P0/P1 门禁已全绿。

**已停止**：未启动 JW-03 或其他后续任务；未提交、未推送、未部署。等待负责人审查。

---

## 附录 A：可复现命令

```bash
# 后端全量（门禁强制全量，禁止子集）
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q

# 带 JUnit XML 用于精确定位
./.venv/Scripts/python.exe -m pytest -q --junitxml=../_jw02_final.xml

# 前端
cd D:/JarvisAI
npx tsc --noEmit
npx jest --runInBand
```

## 附录 B：关键开关

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `JME_LIFECYCLE_IMPORT_ENABLED` | **false** | 批量导入（管理通道） |
| `JME_LIFECYCLE_MERGE_ENABLED` | true | 合并确认 |
| `JME_LIFECYCLE_SUMMARY_REVIEW_ENABLED` | true | 总结审核 |
| `JME_LIFECYCLE_CORRECTION_RESOLVE_ENABLED` | true | 冲突解决 |

关闭时统一返回 403 `lifecycle_write_disabled`，响应含 `endpoint` / `setting` / `hint`，不含任何敏感信息。

## 附录 C：错误码一览（JW-02 新增）

| code | HTTP | 含义 |
|---|---|---|
| `lifecycle_write_disabled` | 403 | 该生命周期写入入口被运维关闭 |
| `non_human_actor_forbidden` | 403 | model/服务/后台调用者试图执行人类动作 |
| `already_resolved` | 422 | 目标对象已决议，不可重复操作（`details.reason` 区分 merge/summary/correction） |
| `merge_source_not_mergeable` | 422 | 合并源不可合并（已 MERGED/DELETED） |
| `correction_target_not_editable` | 422 | 修正目标处于不可改写状态 |

> 这些均为**专用异常子类**。原因：`JmeError.code` 是类属性，`detail={"code":...}` 无法改变响应顶层 `error.code`（JW-00 已记录同类教训）。若只用 detail，调用方读 `error.code` 永远只能看到 `validation_error`。
