# JarvisAI P1 · 任务 003-A4 精确逻辑收口报告

- 报告状态：**只读架构修订，未实施任何代码、数据库、配置或服务操作**
- 日期：2026-11-11
- 上游：`JarvisAI-P1-Task003A3-Final-Architecture-Closure.md`（及其 A1/A2/003-A 系列）
- 既定原则（不可改变）：**D1** AUTO_SAVE 首次上线默认关闭；**D2** 允许并要求修改 JME Python 服务端；**D3** 密码、API Key、Token、验证码、私钥及其他凭证永久 BLOCK，任何授权不能放行；**D4** 用户与 ChatGPT 保留架构、安全、数据、预算、不可逆操作与阶段验收决策权；JME-1 至 JME-6 既有功能不推翻；不自动修改或删除历史正式记忆
- 本轮性质：只处理 ChatGPT 对 003-A3 的审查发现，不重新设计系统、不扩大范围、不开始 003-B

> **标注约定**：「【设计推演】」= 基于现有代码的静态分析，未经实现与验证；「【未执行】」= 本轮未做；「【待验证】」= 后续阶段必须实测。本报告不把设计推演写成已实现能力，不声称任何安全测试通过。

---

## 1. 任务目标

基于 003-A3 做最后一轮精确逻辑收口，修订 7 项问题：

| 编号 | 问题 | 章节 |
| --- | --- | --- |
| P0-1 | 补齐 PII 双重授权的完整生命周期 | §6.1 |
| P0-2 | 补齐事务提交异常与正式记忆唯一性 | §6.2 |
| P1-1 | Grant 服务端权威验证 | §6.3 |
| P1-2 | 修正 IGNORE / BLOCK 事件表职责 | §6.4 |
| P1-3 | 修正统计与 PII 状态逻辑 | §6.5 |
| P1-4 | 修正 App 决策的信任边界 | §6.6 |
| P1-5 | 补齐数据库迁移完整设计 | §7 |

并输出 003-A3/A4 差异表、完整授权生命周期、事务状态与故障恢复模型、Grant 权威验证模型、IGNORE/BLOCK 事件模型、统计口径、完整数据库结构与迁移顺序、接口 schema、安全测试矩阵、未解决风险与 003-B 准入结论。

---

## 2. 实际检查的文件和范围

| 层 | 文件 / 位置 | 复核结论 |
| --- | --- | --- |
| 服务端数据模型 | `jme/app/database/models.py:37-54`、`:74-105` | `MemoryRecord` **无 `candidate_id` 列**，只有 `metadata_json`；`MemoryAuditLog` 只有 `actor` 字符串 |
| 服务端表结构 | `jme/app/database/migrations.py:59-90`、`:171-195` | `memory_records` 无候选关联列/唯一约束；`memory_candidates` 由 v3 建立；`memory_audit_logs` 无授权字段 |
| 候选→记忆关联 | `jme/app/services/extraction/engine.py:365-380` | approve 分支只把 `candidate_id` 写进 `metadata={"candidate_id": candidate.id}`，**非结构化、无唯一约束、无外键** |
| 事务语义 | `jme/app/database/connection.py:51-58` | `session()` yield 后 `commit()`，异常时 `rollback()` 并 re-raise。**commit 抛异常被 catch 后调用 rollback，但不能据此断言事务一定已回滚** |
| 事务嵌套 | `jme/app/services/memory_service.py:124-166`、`:149` | `create()` 内部另开 session 独立提交；`engine.py:257-259` 注释承认自动写入刻意拆事务 |
| 审批入参 | `jme/app/api/routes/extraction.py:61-90`、`jme/app/schemas/extraction.py:63-68` | approve/reject 用 `payload: dict`，`actor=body.get("actor")`；`CandidateReviewRequest`（仅 decision/reason/actor）已定义但**未启用** |
| 统计 | `engine.py:278-283`、`jmeClient.ts:544-566`、`src/types/jme.ts:91-102` | 三键 `PENDING/APPROVED/REJECTED`；无 PII 待授权、BLOCK、IGNORE 计数 |
| 设置页 UI | `src/features/jme/JmeSettingsSection.tsx:47-153` | 只有 3 个 Switch（启用 JME / 聊天前检索 / 聊天后自动提取）+ Token 保存清除 + 候选审批/记忆管理入口；**无 AUTO_SAVE 开关、无 PII 授权 UI** |
| 气泡 UI | `src/components/chat/MessageBubble.tsx:24-154` | metaRow 可挂审批按钮；当前无 PII 二次确认组件 |
| 迁移执行器 | `jme/app/database/migrations.py:339-410` | `apply_pending()` 只有向上应用，**无 down / 无独立事务包装 / 无失败回滚函数** |
| 出站 Header | `src/services/providers/openAICompatibleAdapter.ts:88-105,219-220,347-348` | `extraHeaders` 展开；`Authorization` 用 `Object.defineProperty` 后置；A3 §6.5 已覆盖 |
| 既有报告 | 003-A3 `:102-118,124-136,144-157,160-196,222-242,248,287-350,361-405` | A3 的组合授权雏形、三结果字段、事件表混用 BLOC K 枚举、ALTER TABLE 片段式迁移 |

**未触碰**：未读取或输出 Token / API Key / 私钥 / 凭证文件内容；未连接或查询任何数据库；未执行迁移、测试、构建、真机、服务启停；未执行 Git 写操作；未修改历史记忆、模型/Provider/预算配置；未删除、移动或覆盖任何现有报告。

---

## 3. 执行内容

仅执行只读源码与既有报告阅读（`Read` / `Glob` / `Grep` / `awk` / `sed` / `ls`）及只读 `git status --short` 核对。逐条比对 A3 表述与实际代码，形成 §5 差异表与 §6–§7 修订结果。**未生成或读取任何密钥，未执行任何写操作。**

---

## 4. 修改文件清单

| 类别 | 数量 |
| --- | --- |
| 业务代码（TS/TSX）修改 | **0** |
| JME Python 文件修改 | **0** |
| 数据库 / 迁移 / 历史记忆修改 | **0** |
| 配置文件 / 模型 / Provider / API Key / 预算修改 | **0** |
| 凭证与 Token 文件读取、输出、修改 | **0** |
| Git 写操作（add / commit / stash / rebase / reset / checkout / clean） | **0** |
| 测试 / 构建 / 真机 / 服务启停执行 | **0** |
| 现有报告删除 / 移动 / 覆盖 | **0** |
| **新增交付物** | **1**（本报告） |

`git status --short --untracked-files=all`：` M 25`、`D  2`（`JarvisAI.zip`、`jme/data/jme-server.err` 两个已暂存删除）不变，暂存区仍只有这两个删除项；未跟踪文件由 140 增至 141。本报告不计入 161 条 A′ 候选清单。

---

## 5. 003-A3 与 003-A4 逐项差异表

| # | 003-A3 表述 | 问题 / 实际代码依据 | 003-A4 修订 |
| --- | --- | --- | --- |
| D-1 | §6.1 只给 `required_grants=[USER_APPROVAL, SENSITIVE_PII]`，未定义签发、UI、部分批准、撤销、清理 | `JmeSettingsSection.tsx:47-153` 无任何 PII 授权 UI | §6.1 完整生命周期 + 独立二次确认 UI + 部分批准/明确拒绝分支 |
| D-2 | §6.4 写「提交失败/异常回写 `ROLLED_BACK + FAILED`」 | `connection.py:51-58`：commit 异常后虽调用 rollback，但**不能断言事务已回滚** | §6.2 三状态 + `UNKNOWN` 回读收敛，禁止凭异常断言回滚 |
| D-3 | §6.4 只提 nonce 防重，未保证「每候选最多一条正式记忆」 | `memory_records` 无 `candidate_id` 列与唯一约束；`engine.py:376` 只写 `metadata_json` | §6.2 新增 `source_candidate_id` + 部分唯一索引 + 稳定幂等键 + 三 ID 关联 |
| D-4 | §6.1 请求 `grants: GrantRef[]` 含 `expires_at` 等客户端字段 | 客户端可篡改字段延长/扩大授权 | §6.3 请求只带 `grant_id + signature`，其余一律取服务端记录；12 项独立校验 |
| D-5 | §6.7 `extraction_events.event_type` 枚举含 `'BLOCK'`；§7.3 同 | 与「BLOCK 不进 extraction_events」职责混淆 | §6.4 明确两表分工，`event_type` 移除 BLOCK；同步 schema/接口/测试 |
| D-6 | §6.3 `REJECTED` 承载「重复/冲突/敏感」 | PII 等待双授权不是拒绝；重复/冲突/拒绝/BLOCK 应分别统计 | §6.5 新增 `PENDING_AUTHORIZATION` 状态与互斥计数矩阵 |
| D-7 | §6.2 用 `app_decision` 命名客户端上报值 | 服务端收到的是不可信上报值 | §6.6 改名 `app_decision_reported`，服务端权威结果另立 |
| D-8 | §7.3 只有 `ALTER TABLE` 片段，且自注「实施时需重建列」 | `MigrationRunner`（`migrations.py:361-388`）无 down、无独立事务、无失败处理 | §7 给完整 CREATE TABLE、迁移顺序、前置条件、旧值转换、备份恢复与隔离演练、v6/v7 兼容策略 |
| D-9 | §7.4 `ExtractRequest.app_decision_hint` | 名称未体现来源 | §8 改 `app_decision_reported` |

**本轮新识别的代码级证据（不扩大范围，仅记录）**：`memory_records`（`migrations.py:59-76`）与 `MemoryRecord`（`models.py:37-54`）都**没有**候选关联列；`candidate_id` 只存在于 `metadata_json`（`engine.py:376`）。因此 A3 的幂等设计缺少数据库级唯一保障，属 P0-2 范围内必须补齐的约束，不算超出任务范围的新问题。

---

## 6. 修订后的完整架构（【设计推演】）

### 6.1 P0-1：PII 双重授权完整生命周期

**授权对象与签发**

| 授权 | `grant_type` | 签发触发 | 独立交互 | 载荷 |
| --- | --- | --- | --- | --- |
| 普通人工批准 | `USER_APPROVAL` | 用户点击【批准】 | 是 | 9 要素绑定（§6.3） |
| 敏感个人信息授权 | `SENSITIVE_PII` | 用户在**独立二次确认界面**点击【同时授权保存敏感信息】 | 是（不能由一次点击静默生成两个 grant） | 9 要素 + `pii_categories[]` + `disclosure_version` + `disclosure_shown_at` |
| 自动保存策略 | `AUTO_SAVE_POLICY` | 用户在设置页主动开启（D1 默认关闭） | 是 | `policy_version / scope / enabled_at / expires_at` |

- 服务端先返回 `required_grants`（普通 `[USER_APPROVAL]`；PII `[USER_APPROVAL, SENSITIVE_PII]`），App 再分别申请签发；每个 grant 有独立 `grant_id / nonce / signature / issued_at / expires_at`。
- **`AUTO_SAVE_POLICY` 不得替代任何 PII 授权**：PII 的 `required_grants` 恒含两项，策略 grant 不在集合内，且策略 `scope` 排除 `risk_level >= medium` 与 `sensitive_categories` 非空内容。

**UI 明确区分（基于 `JmeSettingsSection.tsx` 现有 3 个 Switch + `MessageBubble.tsx` metaRow）**

1. 普通候选：气泡下方【批准】【拒绝】。
2. PII 候选：气泡下方先显示「这条记忆包含敏感个人信息」+ 类别 + 脱敏摘要 + 保存后影响（可在长期记忆页查看/遗忘/导出），并提供三个互斥动作：
   - 【仅批准普通内容】→ 见下方「部分批准」；
   - 【同时授权保存敏感信息】→ 打开独立二次确认（不默认勾选、不预授权），确认后签发 `SENSITIVE_PII`；
   - 【拒绝】→ 整条候选拒绝。
3. 用户必须明确知道正在授权保存的信息类型（`pii_categories` + `memory_type` + 脱敏摘要）；不显示凭证原文（凭证已 BLOCK，不进审批流程，D3）。
4. 设置页新增 AUTO_SAVE 开关（默认关闭，开启需二次确认 + 设备签名），与 PII 授权开关分开呈现。

**只批准普通、拒绝 PII 的处理**

| 用户动作 | 候选状态 | 结果 |
| --- | --- | --- |
| 点击【仅批准普通内容】但未完成 PII 确认 | `PENDING_AUTHORIZATION`（新状态，**不是 REJECTED**） | 不写正式记忆；`USER_APPROVAL` grant 标记 `AWAITING_COUNTERPART`（不消费 nonce）；UI 显示「还需授权敏感信息」，可稍后补充 |
| 明确点击【拒绝 PII】或【拒绝】 | `REJECTED_PII_DECLINED` | 不写记忆；写审计 + `memory_rejections`（按 `dedup_key`，防重复骚扰）；所有相关未消费 grant 置 `INVALIDATED` |
| 稍后完成 PII 二次确认 | `PENDING_AUTHORIZATION` → `APPROVED` | 两个 grant 在同一事务内原子消费，见 §6.2 |
| 静默降级为「只保存普通内容」 | **禁止** | 内容本身含 PII，不得拆分改写后自动保存 |

**PII Grant 绑定**：`candidate_id / decision_version / content_fingerprint / ruleset_version / device_id / key_version / grant_id / nonce / expires_at`（9 要素）+ `pii_categories[] / disclosure_version / disclosure_shown_at`。绑定任一不符即 `FAILED_*`。

**撤销 / 过期 / 失效 / 重授权 / 清理**

| 事件 | 处理 |
| --- | --- |
| 撤销 | `POST /grants/{grant_id}/revoke`（用户或服务端）：立即 `REVOKED` + `revoked_at` + 审计；该 grant 永不复用 |
| 过期 | 服务端定时任务把 `expires_at` 已过且未消费者置 `EXPIRED`；审批时二次校验服务端 `expires_at` |
| 失效 | 候选内容改变 / `decision_version` 递增 / `ruleset_version` 升级 / 设备撤销 → `INVALIDATED` + 审计 `GRANT_INVALIDATED` |
| 重新授权 | 重新走 UI 二次确认，生成新 `grant_id/nonce/signature`，`decision_version` 递增；旧 grant 全部失效 |
| 未消费清理 | 定时任务归档 `EXPIRED/REVOKED/INVALIDATED` 且未消费的 grant，删除明细但保留审计摘要；App 本地只缓存 grant 引用（不缓存签名原文），随 hydrate 收敛 |

**凭证**：G1 在持久化前拦截，BLOCK 不进候选表、不进授权流程、不签发任何 grant；任何用户批准或策略都不能放行（D3）。

### 6.2 P0-2：事务提交异常与正式记忆唯一性

**单事务原子化（保留 A3 原则）**：`BEGIN IMMEDIATE` 内必须包含 ① 正式记忆创建（复用同一 session，取消 `memory_service.py:149` 的内层 session）② 候选状态条件更新 ③ 全部 grant nonce 原子消费 ④ `approval_events` 草稿写入。索引写入在事务外异步补偿。

**三状态与「不得凭异常断言回滚」**

`connection.py:51-58` 的 `session()` 在 `commit()` 抛异常时会进入 `except` 调用 `rollback()` 并 re-raise。但**驱动可能在已写入后才返回错误**，因此 commit 异常后：

| 状态 | 判定条件 |
| --- | --- |
| `COMMITTED` | commit 正常返回，或恢复任务回读确认三张表写入一致 |
| `ROLLED_BACK` | 事务内主动 abort 且恢复任务回读确认**无任何写入**，或明确的 rollback 确认 |
| `UNKNOWN` | **commit 异常、数据库异常、进程崩溃、响应丢失**：一律先置 `UNKNOWN`，不得直接写 `ROLLED_BACK` |

`operation_result`：`authorization_verification_result=PASSED AND transaction_result=COMMITTED` → `SUCCEEDED`；`UNKNOWN` → `INDETERMINATE`；其余 `FAILED`。客户端对 `INDETERMINATE` 必须回读收敛，不得假定成功或重复发写入。

**恢复流程**

| 场景 | 流程 |
| --- | --- |
| 进程崩溃（提交后/回写前） | 启动恢复任务扫描 `approval_events WHERE transaction_result='UNKNOWN'` → 用稳定幂等键回查 `memory_records / memory_candidates / grant_consumptions` → 收敛为 `COMMITTED` 或 `ROLLED_BACK`，再写 `operation_result` |
| 数据库异常 / commit 异常 | 事务标 `UNKNOWN` + 告警；恢复任务回读判定；不自动重放 |
| 响应丢失 | 客户端 `GET /candidates/{id}` + `GET /grants/{grant_id}`；已 APPROVED 则收敛，不重复写入 |
| 客户端重试（同 grant） | nonce 已消费 → 409，不创建记忆 |
| 重复请求（不同 grant） | 候选状态条件更新 rowcount=0 或幂等键唯一冲突 → 409，整体回滚 |

**唯一性约束（数据库级）**

- `memory_records` 新增 `source_candidate_id TEXT NULL` + **部分唯一索引**：
  ```sql
  CREATE UNIQUE INDEX uq_memory_records_candidate
    ON memory_records(source_candidate_id)
    WHERE source_candidate_id IS NOT NULL;
  ```
  保证一个 `candidate_id` 最多产生一条正式记忆。
- 稳定幂等标识 `idempotency_key = candidate_id || decision_version || content_fingerprint || ruleset_version`；`approval_events` 上建唯一索引（仅对 `operation_result IN ('SUCCEEDED','INDETERMINATE')` 生效），不同 grant/不同请求/重试命中同一 key 直接返回既有结果。
- 候选条件更新：`UPDATE memory_candidates SET status='APPROVED', decided_at=?, decided_by=? WHERE id=? AND status='PENDING' AND decision_version=? AND content_fingerprint=?`，`rowcount=1` 才继续。
- 现状差异：`engine.py:376` 只把 `candidate_id` 写进 `metadata_json`，`memory_records` 与 `MemoryRecord` 无该列 → 迁移必须新增列；**历史正式记忆的 `metadata_json` 不自动回填**（不自动改历史记忆），标记 `LEGACY_LINK`，处置需用户单独授权。

**三 ID 关联**

```
memory_candidates.id (candidate_id)  1 ── 0..1  memory_records.id (memory_id)
        │                                          ▲
        │                                          │ source_candidate_id (UNIQUE, 可空)
        └── 1 ── 0..1 approval_events.event_id ─────┘ approval_events.memory_id
             （成功事件唯一：uq_approval_success_candidate）
```
`approval_events` 同时记录 `idempotency_key`、`candidate_id`、`memory_id`、`grant_ids_json`；任一失败事件不占用唯一成功索引。

### 6.3 P1-1：Grant 服务端权威验证模型

**客户端 `GrantRef` 不构成授权事实**。请求体只允许：

```json
{ "grants": [ { "grant_id": "...", "signature": "..." } ] }
```

其余字段（`grant_type / nonce / expires_at / candidate_id / decision_version / content_fingerprint / ruleset_version / device_id / key_version / status / revoked / consumed`）**一律由服务端按 `grant_id` 从 `grants` 表读取**，客户端传入即 `422`（`extra: forbid`）。客户端不得通过修改 `expires_at`、`grant_type` 或任何字段延长、替换或扩大授权。

**服务端 12 项独立验证（事务内、写记忆之前）**

1. `grant_id` 存在且属于本候选；
2. `grant_type` ∈ `required_grants` 且与服务端记录一致；
3. `nonce` 未消费（唯一约束 + `ON CONFLICT DO NOTHING` rowcount=1）；
4. `signature` 用 `device_registry(device_id, key_version)` 的公钥验签（hmac/非对称按档位）；
5. **服务端保存的** `expires_at` 未过期（忽略客户端一切时间字段）；
6. `candidate_id` 与路径参数一致；
7. `decision_version` 与候选当前版本一致；
8. `content_fingerprint` 与候选当前服务端 HMAC 指纹一致；
9. `ruleset_version` 与当前规则版本一致；
10. `device_id` 状态 ACTIVE；
11. `key_version` 未撤销/未过宽限期；
12. grant 状态 = `ISSUED`、未撤销、未消费、未失效。

全部通过 → `authorization_verification_result=PASSED`；任一失败 → 对应 `FAILED_*`，事务回滚，不写记忆。

**接口语义**

| 接口 | 语义 |
| --- | --- |
| `POST /grants` | 签发：需设备签名 + 用户交互事件 ID；服务端生成 `grant_id/nonce/issued_at/expires_at` 并持久化；响应不含签名原文 |
| `GET /grants/{id}` | 查询：只返回状态/类型/过期/绑定摘要，不返回签名值、凭证或原文 |
| 消费 | **仅审批事务内部**，不对外暴露独立消费接口 |
| `POST /grants/{id}/revoke` | 撤销：立即 REVOKED + 审计 |
| 失效 | 内容/版本/规则/设备变化时服务端自动 `INVALIDATED`，无需客户端调用 |
| 重放拒绝 | nonce 已消费 → `409 GRANT_ALREADY_CONSUMED` |
| `POST /devices/{id}/revoke` | 设备撤销：该设备所有未消费 grant 立即失效 |

**硬规则**：客户端 `actor`、`app_decision_reported` 一律不作授权证据；`decided_by` 由服务端从验签结果写入。

### 6.4 P1-2：IGNORE / BLOCK 事件表职责

| 表 | 只承载 | 不承载 |
| --- | --- | --- |
| `extraction_events` | `IGNORE / DUPLICATE / CONFLICT / LOW_VALUE / EXPIRED / EMPTY` 等**非候选事件** | **BLOCK**、正式记忆、候选 |
| `block_events` | **仅 BLOCK** | IGNORE、DUPLICATE、CONFLICT、候选 |
| `memory_candidates` | 待审批候选 | **BLOCK**（G1 在持久化前拦截） |

- **BLOCK 不写入 `memory_candidates`，不写入 `extraction_events`**；只写 `block_events`（随机 `block_event_id`，无原文、无内容派生指纹）。
- 修正 A3 §6.7/§7.3：`extraction_events.event_type` 枚举**移除 `'BLOCK'`**；`ExtractResponse.extraction_events[]` 不含 BLOCK；BLOCK 走 `block_events[]`。
- UI 可以聚合展示为统一「提取事件」列表（读取两个接口后合并），但底层表职责、权限与清理策略分离。
- 幂等：`block_events` 用 `UNIQUE(conversation_id, message_id, turn_id, category)`；`extraction_events` 用 `UNIQUE(conversation_id, message_id, turn_id, event_type, ignore_reason_enum)`；均不使用内容派生指纹。
- 保留/清理：两表独立保留期（BLOCK 建议 90 天、extraction 建议 30 天，需 D4 确认）；会话删除时分别按 `conversation_id` 清理；App 本地均为只读镜像，服务端权威。

### 6.5 P1-3：统计与 PII 状态逻辑

**新增状态 `PENDING_AUTHORIZATION`**（PII 等待双重授权），**不计入 `REJECTED`**。`status` 维度最终为 `PENDING / PENDING_AUTHORIZATION / APPROVED / REJECTED / EXPIRED`；明确拒绝用 `REJECTED_USER` / `REJECTED_PII_DECLINED` 作为 `reject_reason` 枚举，不混用。

**`outcome_counts`（单次 `/extract` 即时统计，互斥）**

| 键 | 归属 | 是否产生候选 | 说明 |
| --- | --- | --- | --- |
| `extracted` | 本次产生的候选总数 | 是 | = `pending_manual + pending_pii_dual + conflict_pending + duplicate_rejected` |
| `pending_manual` | 普通记忆待 USER_APPROVAL | 是 | D1 下普通有价值记忆全部在此 |
| `pending_pii_dual` | PII 待双重授权 | 是 | **不是 REJECTED** |
| `conflict_pending` | 与既有记忆冲突、待人工裁决 | 是 | 不是拒绝 |
| `duplicate_rejected` | 重复被策略拒绝 | 否（不建候选） | 独立计数 |
| `ignored` | IGNORE / LOW_VALUE / EXPIRED | 否 | 写 `extraction_events` |
| `blocked` | 凭证 BLOCK | 否 | 只写 `block_events` |
| `auto_saved` | 本次请求内自动保存成功 | — | **恒 0**（自动保存是后续独立授权请求） |
| `manually_approved` | 本次请求内人工批准成功 | — | **恒 0** |
| `user_rejected` | 本次请求内用户明确拒绝 | — | **恒 0**（拒绝发生在后续审批） |

**互斥与归属规则**：每个提取单元（一条 raw candidate 或一个被拦截事件）在单次 `/extract` 中**恰好归入一个 outcome 桶**；`extracted` 是候选子集之和（与 `ignored/blocked/duplicate_rejected` 互斥）；BLOCK/IGNORE/DUPLICATE 不产生候选，因此**不计入 `counts`**。校验公式：`extracted + ignored + blocked + duplicate_rejected = 本次处理单元总数`；`extracted = pending_manual + pending_pii_dual + conflict_pending`。

**`counts`（保留兼容）**：`{PENDING, APPROVED, REJECTED}` 表示本次 `/extract` 结束时候选的即时状态；**`APPROVED` 恒 0**；`REJECTED` 仅指策略拒绝的候选（与 `duplicate_rejected` 对齐，不重复计数）。PII 待授权计入 `PENDING`（或明确计入 `outcome_counts.pending_pii_dual`），绝不计入 `REJECTED`。

**分离**：`/extract` 即时统计 vs `GET /extraction-stats` 生命周期累计统计（`auto_saved_total / manually_approved_total / user_rejected_total / pii_declined_total / expired_total`）；两者不互相累加、不互相替代。D1 默认关闭时：`auto_saved=0`、`manually_approved=0`、`counts.APPROVED=0`。

### 6.6 P1-4：App 决策的信任边界

| 字段 | 权威方 | 说明 |
| --- | --- | --- |
| `app_decision_reported` | **App 产生、客户端上报** | 改名自 A3 的 `app_decision` / `app_decision_hint`，名称明确「上报值、不可信」；仅作审计与展示上下文 |
| `server_security_result` | **JME 服务端** | `ALLOWED / BLOCKED_CREDENTIAL / PII_REQUIRES_GRANTS / LEGACY_UNSCANNED / RULES_MISMATCH / FINGERPRINT_UNVERIFIABLE / PENDING_RESCAN` |
| `final_result` | **JME 服务端** | `IGNORED / PENDING_APPROVAL / PENDING_AUTHORIZATION / AUTO_SAVED / MANUALLY_APPROVED / REJECTED / EXPIRED / BLOCKED / FAILED / INDETERMINATE` |

- 服务端**不得**把 `app_decision_reported` 当作安全判定或用户授权；授权只来自 §6.3 服务端验证通过的 grant。
- `app_decision_reported=REQUIRE_APPROVAL` 不构成授权；`AUTO_SAVE` 上报不构成策略生效（策略以服务端 `auto_save_policy_grants` 为准，D1 默认关闭）。
- 冲突：上报 `AUTO_SAVE` 但 `server_security_result=BLOCKED_CREDENTIAL` → `final_result=BLOCKED`（App 不能覆盖服务端 BLOCK，D3）；上报 `IGNORE` 但检测到凭证 → 以服务端为准并写 `block_events`。
- App 本地三个字段均为服务端只读镜像，冲突时以 `GET /candidates/{id}` / `GET /block-events` 收敛。

---

## 7. 修订后的数据库完整结构与迁移顺序（【设计推演】，【未执行】）

### 7.1 完整表结构（JME 服务端 v6）

```sql
-- 1) 候选扩展列（新列可空，旧行标记 LEGACY_UNSCANNED）
ALTER TABLE memory_candidates ADD COLUMN scan_status TEXT NOT NULL DEFAULT 'LEGACY_UNSCANNED';
ALTER TABLE memory_candidates ADD COLUMN content_fingerprint TEXT NULL;
ALTER TABLE memory_candidates ADD COLUMN decision_version INTEGER NULL;
ALTER TABLE memory_candidates ADD COLUMN dedup_key TEXT NULL;
ALTER TABLE memory_candidates ADD COLUMN ruleset_version TEXT NULL;
ALTER TABLE memory_candidates ADD COLUMN required_grants_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE memory_candidates ADD COLUMN app_decision_reported TEXT NULL;
ALTER TABLE memory_candidates ADD COLUMN server_security_result TEXT NULL;
ALTER TABLE memory_candidates ADD COLUMN final_result TEXT NULL;

-- 2) 正式记忆唯一关联（现有表无该列，见 migrations.py:59-76 / engine.py:376）
ALTER TABLE memory_records ADD COLUMN source_candidate_id TEXT NULL;
CREATE UNIQUE INDEX uq_memory_records_candidate
  ON memory_records(source_candidate_id) WHERE source_candidate_id IS NOT NULL;
-- 历史记录：metadata_json 里的 candidate_id 不自动回填，标记 LEGACY_LINK，需用户授权后单独处理

-- 3) 设备与配对
CREATE TABLE device_registry (
  device_id TEXT NOT NULL, key_version INTEGER NOT NULL,
  public_key TEXT NOT NULL, fingerprint TEXT NOT NULL,
  platform TEXT NOT NULL, build_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE', paired_at TEXT NOT NULL,
  paired_by TEXT, revoked_at TEXT,
  PRIMARY KEY (device_id, key_version)
);
CREATE TABLE pairing_codes (
  code_hash TEXT PRIMARY KEY, device_id TEXT NOT NULL,
  expires_at TEXT NOT NULL, consumed_at TEXT, created_at TEXT NOT NULL
);

-- 4) 三类 Grant（完整字段 + 唯一约束 + 9 要素绑定）
CREATE TABLE grants (
  grant_id TEXT PRIMARY KEY,
  grant_type TEXT NOT NULL,               -- USER_APPROVAL/SENSITIVE_PII/AUTO_SAVE_POLICY
  candidate_id TEXT,                     -- 策略类可空
  decision_version INTEGER,
  content_fingerprint TEXT,
  ruleset_version TEXT NOT NULL,
  device_id TEXT NOT NULL, key_version INTEGER NOT NULL,
  nonce TEXT NOT NULL UNIQUE,
  signature TEXT NOT NULL,
  pii_categories_json TEXT,              -- 仅 SENSITIVE_PII
  disclosure_version TEXT, disclosure_shown_at TEXT,
  policy_id TEXT, scope_json TEXT, policy_version TEXT,   -- 仅 AUTO_SAVE_POLICY
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,              -- 服务端保存，客户端不可改
  status TEXT NOT NULL DEFAULT 'ISSUED', -- ISSUED/AWAITING_COUNTERPART/CONSUMED/EXPIRED/REVOKED/INVALIDATED
  consumed_at TEXT, revoked_at TEXT, invalidated_reason TEXT,
  interaction_id TEXT,
  FOREIGN KEY (candidate_id) REFERENCES memory_candidates(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX uq_grants_nonce ON grants(nonce);
CREATE INDEX idx_grants_candidate ON grants(candidate_id, status);
CREATE INDEX idx_grants_device   ON grants(device_id, key_version, status);
CREATE INDEX idx_grants_expiry   ON grants(status, expires_at);
-- 9 要素绑定由服务端按 grant_id 逐项校验（见 §6.3），不依赖客户端传入

-- 5) 幂等与审批事件（重建，替换 A3 的片段式 ALTER）
CREATE TABLE approval_events (
  event_id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL,
  decision_version INTEGER NOT NULL,
  content_fingerprint TEXT NOT NULL,
  ruleset_version TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,         -- candidate||version||fingerprint||ruleset
  memory_id TEXT NULL,
  grant_ids_json TEXT NOT NULL DEFAULT '[]',
  required_grants_json TEXT NOT NULL DEFAULT '[]',
  satisfied_grants_json TEXT NOT NULL DEFAULT '[]',
  device_id TEXT, key_version INTEGER,
  authentication_method TEXT,
  interaction_id TEXT,
  actor_label TEXT NOT NULL,             -- 展示用，不等于真实用户身份
  app_decision_reported TEXT,
  server_security_result TEXT,
  final_result TEXT,
  authorization_verification_result TEXT NOT NULL,  -- PASSED/FAILED_*
  transaction_result TEXT NOT NULL DEFAULT 'UNKNOWN', -- COMMITTED/ROLLED_BACK/UNKNOWN
  operation_result TEXT NOT NULL DEFAULT 'INDETERMINATE',
  error_code TEXT,
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  FOREIGN KEY (candidate_id) REFERENCES memory_candidates(id),
  FOREIGN KEY (memory_id) REFERENCES memory_records(id)
);
CREATE UNIQUE INDEX uq_approval_success
  ON approval_events(candidate_id) WHERE operation_result IN ('SUCCEEDED','INDETERMINATE');
CREATE INDEX idx_approval_unknown ON approval_events(transaction_result, created_at);
CREATE INDEX idx_approval_idem    ON approval_events(idempotency_key);

-- 6) BLOCK 事件（仅 BLOCK；不含原文、不含内容派生指纹）
CREATE TABLE block_events (
  block_event_id TEXT PRIMARY KEY,       -- CSPRNG 随机
  conversation_id TEXT, message_id TEXT NOT NULL, turn_id TEXT NOT NULL,
  category TEXT NOT NULL, hit_length INTEGER NOT NULL,
  ruleset_version TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX uq_block_events_turn
  ON block_events(conversation_id, message_id, turn_id, category);
CREATE INDEX idx_block_events_message ON block_events(message_id);

-- 7) 非候选事件（IGNORE/DUPLICATE/CONFLICT/LOW_VALUE/EXPIRED/EMPTY；不含 BLOCK）
CREATE TABLE extraction_events (
  event_id TEXT PRIMARY KEY,
  conversation_id TEXT, message_id TEXT NOT NULL, turn_id TEXT NOT NULL,
  event_type TEXT NOT NULL,              -- 不含 BLOCK
  app_decision_reported TEXT,
  server_security_result TEXT, final_result TEXT,
  ignore_reason_enum TEXT,               -- 枚举，不存原文
  ruleset_version TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX uq_extraction_events_turn
  ON extraction_events(conversation_id, message_id, turn_id, event_type, ignore_reason_enum);
CREATE INDEX idx_extraction_events_conversation ON extraction_events(conversation_id, created_at);

-- 8) 拒绝去重 / 密钥版本元数据
CREATE TABLE memory_rejections (
  dedup_key TEXT PRIMARY KEY, candidate_id TEXT NOT NULL,
  reason_code TEXT NOT NULL, rejected_at TEXT NOT NULL
);
CREATE TABLE secret_key_versions (
  key_version TEXT PRIMARY KEY, created_at TEXT NOT NULL,
  status TEXT NOT NULL, rotated_at TEXT, retired_at TEXT
);
```

### 7.2 `approval_events` 新旧字段迁移与旧值转换规则

A3 之前（A1/A2）的 `approval_events` 只有 `event_id/candidate_id/grant_type/actor/result/error_code/key_version/created_at` 与布尔 `server_verified`。**迁移时不得臆断旧值**：

| 旧字段 | 新字段 | 转换规则 |
| --- | --- | --- |
| `server_verified = 1` | `authorization_verification_result` | 仅当同条旧记录有明确验签通过证据时转 `PASSED`；否则 `UNKNOWN`（不冒充通过） |
| `server_verified = 0` | 同上 | `FAILED_*` 未知原因时写 `FAILED_UNKNOWN`，不编造具体原因 |
| `result='OK'` | `transaction_result` | **不得直接转 COMMITTED**；需在隔离副本回查 `memory_records`/`memory_candidates` 真实状态后判定，无法确认则 `UNKNOWN` |
| `actor` | `actor_label` | 原样保留为**展示标签**，明确不等于真实用户身份；不生成 `device_id` 臆断值 |
| `grant_type` | `required_grants_json / satisfied_grants_json` | 旧单值只作为「主类型」线索写入 `required_grants_json` 并标记 `LEGACY_SINGLE_GRANT`，**不得据此认定组合授权已满足** |
| 无 | `idempotency_key / memory_id / decision_version / content_fingerprint / ruleset_version` | 旧行填 `NULL` 或 `LEGACY_*` 标记，**不参与新唯一成功索引**（部分索引条件排除 NULL/LEGACY） |
| 无 | `operation_result` | 旧行统一 `INDETERMINATE`，由恢复任务回读收敛 |

迁移只做**结构转换与保守标记**，不自动补授、不自动改历史正式记忆（D4、不修改历史记忆）。

### 7.3 完整迁移顺序与前置条件

前置条件（缺一不可）：① 用户按 D4 批准 v6 迁移；② 完整备份数据库文件（含 `-wal`/`-shm`）并校验可恢复；③ 在**隔离副本**上完成一次迁移 + 回滚演练并留存输出；④ HMAC 密钥已按 fail-closed 托管且 `key_version` 一致；⑤ 服务停写窗口（读操作可继续，写入排队）；⑥ 旧 `approval_events` 转换规则评审通过。

顺序（人工执行，**本轮未执行**）：

1. 备份 → 校验备份 → 隔离副本演练（迁移 + 回滚 + 回放验证）。
2. 生产库：建 `device_registry / pairing_codes / grants / block_events / extraction_events / memory_rejections / secret_key_versions`（全部 `CREATE TABLE IF NOT EXISTS`，互不依赖）。
3. 建 `approval_events_new`（完整新结构），按 §7.2 转换旧数据，校验行数与守恒，再原子替换表名。
4. `memory_candidates` 加列（旧行 `LEGACY_UNSCANNED` + NULL 指纹/版本），建索引。
5. `memory_records` 加 `source_candidate_id` + 部分唯一索引（历史行保持 NULL，不回填 `metadata_json`）。
6. 写入 `schema_migrations(version=6)` 与 `system_settings.jme.schema_version`（沿用 `MigrationRunner` 语义，但需先包装显式事务）。
7. 运行一致性检查：外键 `PRAGMA foreign_key_check`、索引存在性、旧行数守恒、`UNKNOWN` 事件清单输出。
8. App SQLite v7 迁移在**服务端 v6 成功并验收后**执行；v7 表为服务端字段的只读镜像 + 本地事件缓存。

**失败处理**：`MigrationRunner.apply_pending()`（`migrations.py:361-388`）目前无显式事务、无 down、无失败回滚函数。若任一步失败 → 停止服务写入、从备份恢复、重新演练，不自动继续、不部分启用新功能；严禁「迁移失败但服务继续以旧结构运行」。回滚按备份恢复 + 人工删除新表/新列（SQLite 低版本需重建表）+ `DELETE FROM schema_migrations WHERE version=6`；**回滚不自动删除任何历史正式记忆**。

### 7.4 外键、索引、删除与保留策略

- 外键：`grants.candidate_id`、`approval_events.candidate_id/memory_id`、`memory_records.source_candidate_id` → `ON DELETE SET NULL`（不级联删除记忆）；`block_events/extraction_events` 不设指向候选的外键（它们不是候选）。
- 删除策略：候选删除不删正式记忆；会话删除按 `conversation_id` 清理事件表（需用户授权 + 审计）；grant 归档清理只删明细、保留审计摘要。
- 保留期：BLOCK 建议 90 天、extraction 建议 30 天、审计建议 ≥180 天（**具体数值待 D4 确认**）。
- App SQLite v7 与服务端 v6 兼容：服务端先升级、App 后升级；过渡期 App 用可选字段读取（缺失补默认值），服务端对旧客户端只返回兼容的 `counts` 三键；双向不兼容窗口内**禁止开启 AUTO_SAVE**；回滚顺序与升级相反（先回滚 App v7，再从备份恢复服务端 v6）。

---

## 8. 修订后的接口 schema（【设计推演】）

| 接口 | 请求 / 响应要点 |
| --- | --- |
| `POST /api/v1/memories/extract` | `ExtractRequest`（`extra: forbid`）增 `message_id / turn_id / app_decision_reported`；`ExtractResponse` 增 `counts`（3 键，`APPROVED=0`）、`outcome_counts`（§6.5 全部键）、`block_events[]`、`extraction_events[]`；BLOCK 只出现在 `block_events[]` |
| `GET /api/v1/memories/extraction-stats?conversation_id=` | 生命周期累计统计；与单次 `/extract` 分离 |
| `GET /candidates/{id}` | 增 `scan_status / content_fingerprint / decision_version / ruleset_version / required_grants / status(含 PENDING_AUTHORIZATION) / app_decision_reported(只读上报) / server_security_result / final_result` |
| `POST /grants` | 签发：设备签名 + 交互事件 ID + `grant_type` + 绑定目标；服务端生成 `grant_id/nonce/issued_at/expires_at` |
| `GET /grants/{id}` | 状态查询，不返回签名值/凭证/原文 |
| `POST /grants/{id}/revoke` | 撤销 |
| `POST /devices/{id}/revoke` | 设备撤销，连带失效所有未消费 grant |
| `POST /candidates/{id}/approve` / `reject` | 启用强 schema：body 仅 `grants: [{grant_id, signature}]` + 可选 `reason`（`extra: forbid`）；**不接受** `expires_at / grant_type / actor / app_decision` 作为授权依据；响应增 `authorization_verification_result / transaction_result / operation_result / memory_id / approval_event_id` |
| `GET /block-events?conversation_id=` | 仅 BLOCK 脱敏字段 + 幂等键 |
| `GET /extraction-events?conversation_id=` | 仅非候选事件；不含 BLOCK |
| `POST /auto-save-policy` | 用户主动开启/撤销策略（D1 默认 false，需签名 + 二次确认） |

客户端：`src/types/jme.ts` 的 `JmeExtractCounts` 保留 3 必填键并新增可选 `outcome_counts / block_events / extraction_events`；`jmeClient.normalizeExtractResponse` 对缺失字段补 0（向后兼容）。

---

## 9. 安全测试矩阵及执行状态

> **本轮未执行任何测试、构建、迁移或真机操作。以下全部为【未执行】/【待验证】用例；无通过率、无命令回显、无验证结论。**

| # | 用例 | 验收标准 |
| --- | --- | --- |
| T1 | USER_APPROVAL 与 SENSITIVE_PII 分别签发、独立 grant_id/nonce/signature | 两个 grant 不同；缺少任一个时 PII 候选不写入 |
| T2 | UI 明确区分普通批准与 PII 二次确认 | PII 候选显示类别与保存影响；不默认勾选；不静默生成双 grant |
| T3 | 只批准普通、未完成 PII → `PENDING_AUTHORIZATION` | 不计入 REJECTED；不写记忆；可稍后补充授权 |
| T4 | 明确拒绝 PII → `REJECTED_PII_DECLINED` + 去重 | 不写记忆；重复提取不骚扰；未消费 grant 全部 INVALIDATED |
| T5 | PII Grant 9 要素绑定 + pii_categories/disclosure | 任一不符 → `FAILED_*` |
| T6 | Grant 撤销 / 过期 / 失效 / 重授权 / 未消费清理 | 各状态转换正确；重授权生成新 grant；审计完整 |
| T7 | AUTO_SAVE_POLICY 不替代任何 PII 授权 | 有效策略 + PII 内容 → 拒绝 |
| T8 | 凭证 + 任意组合 grant → BLOCK | 正式记忆零新增（D3） |
| T9 | 客户端篡改 `expires_at` / `grant_type` / `candidate_id` | `422` 或被服务端记录覆盖；不延长/扩大授权 |
| T10 | 12 项服务端独立验证逐项失败 | 对应 `FAILED_*`，事务回滚，不写记忆 |
| T11 | Grant 签发/查询/消费/撤销/重放/设备撤销接口语义 | 重放 409；设备撤销后全部未消费 grant 失效 |
| T12 | 单事务原子性 | 记忆/候选状态/全部 nonce/审批事件同事务；注入失败全部回滚 |
| T13 | commit 异常不得断言回滚 | 捕获异常后为 `UNKNOWN`，恢复任务回读后才定 `COMMITTED`/`ROLLED_BACK` |
| T14 | 三状态与 operation_result 判定 | `UNKNOWN → INDETERMINATE`；客户端不假定成功 |
| T15 | 进程崩溃 / DB 异常 / 响应丢失 / 客户端重试收敛 | 恢复任务扫描 UNKNOWN 并回读；重试不重复写入 |
| T16 | 每候选最多一条正式记忆 | `uq_memory_records_candidate` + 幂等键 + 候选条件更新；不同 grant/重试均 409 |
| T17 | 三 ID 关联 | `candidate_id ↔ approval_event_id ↔ memory_id` 一致；历史 `metadata_json` 标记 LEGACY_LINK 不自动回填 |
| T18 | IGNORE/DUPLICATE/CONFLICT 只进 `extraction_events` | 两表职责分离；BLOCK 不进候选表、不进 extraction_events |
| T19 | BLOCK 只进 `block_events` | `event_type` 无 BLOCK；响应聚合但底层分离 |
| T20 | 统计互斥与归属 | `extracted + ignored + blocked + duplicate_rejected = 总单元`；PII 待授权不计入 REJECTED |
| T21 | `counts.APPROVED` 恒 0；即时 vs 累计分离 | D1 默认 `auto_saved=0`、`manually_approved=0` |
| T22 | `app_decision_reported` 不被当授权 | 仅凭上报值无 grant → 拒绝；服务端权威结果不受上报影响 |
| T23 | 完整迁移顺序、旧值转换、失败恢复 | 隔离副本演练通过；旧值不臆断；失败时从备份恢复且不自动继续 |
| T24 | v6/v7 版本兼容与回滚顺序 | 过渡期不开启 AUTO_SAVE；回滚不删历史记忆 |
| T25 | 出站 Header 白名单（承 A3 §6.5） | 正常认证头不误阻断；自定义头不得绕过 |
| T26 | JME-6 检索与三层降级回归 | `npm test` / `tsc --noEmit` / JME pytest 全绿；检索链路行为不变 |

**执行结果：T1–T26 全部【未执行】。** 本报告无测试报告、无构建输出、无迁移记录、无真机验证；§6–§8 全部为【设计推演】。

---

## 10. 未解决风险及待验证项目

### 10.1 未完成 / 待验证

1. D4 未审核本报告；设备授权档位、HMAC 托管、BLOCK/extraction 保留期限、Grant TTL、AUTO_SAVE 二次确认交互均未定稿。
2. `MemoryService.create()` 复用 session 的原子化改造、`connection.py` commit 异常后的 UNKNOWN 收敛任务、`memory_records` 新列与唯一索引均未实施。
3. `grants` 表、Grant 12 项验证、`CandidateReviewRequest` 强 schema、PII 二次确认 UI 均未实施；现有 `JmeSettingsSection.tsx` 只有 3 个 Switch。
4. `extraction_events` / `block_events` 职责分离、`outcome_counts`、`app_decision_reported` 均只在设计层。
5. 隔离副本迁移 + 回滚演练、历史正式记忆只读审计、真机 Secure Enclave/Keystore 能力验证均未执行。
6. 现有 pytest `test_extraction.py:185,300,377-378` 依赖自动 APPROVED，实施时需同步修订。
7. 工作区 161 条 A′ 候选未提交；JME-6 与 P0/P1 真机验收、T1.5–T1.8 真机验收未完成。

### 10.2 P0 / P1 / P2 风险

| 级别 | 风险 | 说明 |
| --- | --- | --- |
| **P0** | `engine.review()` 与 `memory_service.create()` 双事务（`connection.py:51-58`、`memory_service.py:149`） | 崩溃窗口可产生「记忆已落库、候选仍 PENDING」并被重复批准；§6.2 原子化 + 唯一索引解决 |
| **P0** | `memory_records` 无 `candidate_id` 列与唯一约束（`migrations.py:59-76`，只在 `metadata_json`） | 不同 grant/重试可重复创建记忆；§6.2/§7.1 补列与部分唯一索引 |
| **P0** | commit 异常被误判为 ROLLED_BACK | 必须 UNKNOWN + 回读收敛；§6.2 |
| **P0** | PII 单授权被放行 / 客户端篡改 GrantRef 扩大授权 | §6.1/§6.3 组合授权 + 服务端权威验证 |
| **P1** | IGNORE/BLOCK 表职责混淆、PII 待授权被计入 REJECTED、统计口径不互斥 | §6.4/§6.5 |
| **P1** | `app_decision_reported` 被误当授权 | §6.6 |
| **P1** | `MigrationRunner` 无 down/无显式事务/无失败处理；旧 `approval_events` 值不可臆断 | §7.2/§7.3 |
| **P1** | 出站规则漏报/误报、编码拼接绕过、认证头误阻断、多模态当前无字段 | 承 A3 §6.5，不声称全覆盖 |
| **P2** | 本机被完全控制时设备签名与系统认证可被绕过 | 不声称绝对真人证明 |
| **P2** | 本地 SQLite 未加密（只存脱敏原因与服务端标签） | 符合 `docs/spec/08` V1 方案 |
| **P2** | 审计与服务端状态短暂不一致 | 以 `GET /candidates/{id}` / `GET /block-events` 收敛 |

**范围外记录**：本轮未发现超出 003-A3 七项修订范围的新严重安全问题；§5 末的「`memory_records` 无候选关联列」是 P0-2 范围内的更精确代码证据，仅记录，不扩大实施范围。

---

## 11. 003-B 准入条件及明确结论

**结论：不具备进入 003-B 的条件。**

1. **D4 未审核**：本报告刚生成，用户与 ChatGPT 尚未对 7 项修订给出决策；Grant TTL、保留期限、PII 二次确认交互、迁移前置条件均需确认。
2. **设计未冻结**：§6–§8 全部为【设计推演】，尚未冻结为实施规格。
3. **零验证**：本轮及此前各轮均为只读；未执行测试、构建、迁移、真机验证；T1–T26 全部【未执行】；未声称任何安全能力已实现或测试通过。
4. **代码中仍有已知 P0**：自动 APPROVED 直接写记忆、双事务、`memory_records` 无候选唯一约束、凭证原文可能落候选库、`actor` 可伪造（003-A/A3 已识别）。
5. **前置遗留**：161 条 A′ 候选未提交；`test_extraction.py` 自动 APPROVED 断言未修订；JME-6 与 T1.5–T1.8 真机验收未完成。
6. 任务约束明确「不开始 003-B」「不实施任何代码、数据库、配置或服务变更」。

**进入 003-B 的最小条件**：用户与 ChatGPT 书面批准本报告全部修订 → 设备授权档位与 Grant/HMAC/保留期参数定稿 → 隔离副本完成迁移与回滚演练并留存输出 → 真机验证设备密钥能力 → §9 的 T1–T26 在实施阶段真实执行并通过并留存输出 → 工作区基线固化。在此之前停止工作。

**分阶段实施顺序（【待验证】，供 D4 决策）**：S0 架构冻结 → S1 能力验证与隔离副本审计/迁移演练 → S2 服务端原子化与唯一约束 + G1/G2 + 事件表 → S3 Grant 权威验证与 PII 双授权 UI → S4 统计口径与 `app_decision_reported` + 出站保护（承 A3） → S5 App v7 与 UI → S6 T1–T26 全量安全验收 → S7 用户可选开启 AUTO_SAVE（默认仍 false）。

---

## 12. 实际报告保存路径

```
D:\JarvisAI\deliverables\reports\JarvisAI-P1-Task003A4-Final-Architecture-Closure.md
```

本文件已真实生成。**本轮修改业务文件数量为零**：未改 TS/TSX 业务代码、Python 业务代码、数据库、配置、凭证、历史记忆及 Git 状态；未执行测试、构建、迁移、真机验证、服务启停；未读取或输出 Token / API Key / 私钥内容；未删除、移动或覆盖任何现有报告；未开始 003-B。所有未执行项目已标注【未执行】/【待验证】，设计内容标注【设计推演】，**未把架构设计写成已实现能力、未伪造测试结果**。

**完成后停止，等待用户与 ChatGPT 审核。**
