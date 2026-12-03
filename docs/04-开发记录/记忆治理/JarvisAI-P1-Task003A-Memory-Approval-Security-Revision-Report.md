# JarvisAI P1 · 任务 003-A 智能记忆授权体系安全方案最终修订报告

- 报告状态：**方案修订 / 只读审查，未实施任何代码、迁移或配置变更**
- 日期：2026-11-11
- 基线：`main` / `bd3361b`；工作区含 JME-6 与 T1.5–T1.8 未提交变更
- 上游方案：`deliverables/reports/JarvisAI-P1-Task003-Memory-Decision-Approval-Plan.md`
- 用户已定决策：**D1** AUTO_SAVE 首次上线默认关闭；**D2** 允许并要求修改 JME Python 服务端
- 本轮性质：只读安全设计。未开始任务 003 的代码开发。

---

## 1. 任务目标

1. 以**实际代码**为准，重新梳理候选提取 → 候选审批 → 正式记忆创建的完整调用链，修复「提取阶段按 confidence 自动 APPROVED 并直接写入正式记忆」「凭证原文可能落入候选库」「服务端不验证真实用户授权」「审批与写入非原子」四个 P0。
2. 在保留 JME-1 至 JME-6 架构、保留现有检索链路的前提下，给出 App 与 JME 服务端的职责边界、全部正式记忆写入入口、服务端强制凭证闸门、授权验证与原子审批事务。
3. 落实 D1/D2，给出四态决策、拒绝去重、审计多次重试、SQLite v7 与服务端迁移、完整测试计划、P0/P1/P2 风险、兼容性、分阶段实施与回滚方案。
4. 生成独立 Markdown 报告；**不修改任何业务代码、Python 文件、数据库、历史记忆、配置及 Git 暂存/提交状态**。

---

## 2. 检查范围

### 2.1 本轮只读复核的现有实现

| 层 | 文件 | 复核重点 |
| --- | --- | --- |
| JME 路由 | `jme/app/api/routes/extraction.py` | `/extract`、`/candidates/{id}/approve`、`/reject` 的实际入参与调用 |
| JME 路由 | `jme/app/api/routes/memories.py` | `POST ""`、`PATCH /{id}` 写入口 |
| JME 路由 | `jme/app/api/routes/lifecycle.py` | summary review、merge confirm、`/import` |
| JME 路由 | `jme/app/api/routes/hybrid.py`、`sources.py`、`system.py` | 是否存在额外写入 |
| JME 引擎 | `jme/app/services/extraction/engine.py` | `extract()`、`_persist_candidates()`、`review()`、`memory_service.create()` 调用顺序 |
| JME 引擎 | `jme/app/services/extraction/local.py`、`prompt.py` | 提取前脱敏覆盖范围 |
| JME 服务 | `jme/app/services/memory_service.py` | `create()` / `update()` 是否统一校验 |
| JME 服务 | `jme/app/services/lifecycle_service.py`、`initial_import.py`、`migration_service.py` | 其他正式记忆创建点、直接 `session.add` |
| JME 安全 | `jme/app/core/sensitive.py`、`jme/app/core/security.py`、`jme/app/api/deps.py`、`jme/app/main.py` | 凭证规则集、Token 认证机制、路由依赖挂载 |
| JME 数据 | `jme/app/database/migrations.py`、`models.py`、`jme/app/schemas/extraction.py`、`jme/app/config.py` | 迁移版本、候选表字段、请求/响应 schema、阈值 |
| JME 测试 | `jme/tests/test_extraction.py` | 依赖自动 APPROVED 的现有断言 |
| App | `src/services/jme/jmeClient.ts`、`memoryExtractionService.ts`、`jmeManagementStore.ts`、`app/jme.tsx`、`src/utils/redact.ts`、`src/services/database/migrate.ts` | 写方法暴露面、审批调用、迁移机制 |
| 文档 | 任务 003 原方案报告、`docs/spec/08-安全设计.md`、JME-6 独立审查与安全整改报告 | 设计基线与既有安全结论 |

### 2.2 明确未触碰

未读取或输出任何 Token 文件内容；未启动/停止 JME 服务；未连接或查询任何数据库；未执行 SQLite 迁移；未修改凭证、模型/Provider/预算配置；未执行 `git add / commit / reset / clean / checkout / restore`；未运行任何测试或构建命令。

---

## 3. 实际执行内容

仅执行只读源代码阅读（`Read` / `Glob` / `Grep` / `awk` / `sed` / `ls`）与代码静态分析，未产生任何业务改动。本轮新增的唯一文件是第 11 节所述报告。

### 3.1 实际调用链（证据）

```
POST /api/v1/memories/extract                         extraction.py:23-27
  → ExtractionEngine.extract(payload)                engine.py:64-111
      → redact(payload.conversation, _redaction_tokens)   engine.py:73
      → scan(payload.conversation) → 仅用于响应 sensitive_categories  engine.py:74-76
      → local / llm 提取 raw_candidates               engine.py:78-93
      → _dedup_corpus()                              engine.py:95, 181-186
      → _persist_candidates(...)                     engine.py:96-103, 188-276
          → sensitive_categories(item.content)      engine.py:204
          → 分支：敏感/重复 → REJECTED；confidence>=0.85 且无冲突 → APPROVED；否则 PENDING   engine.py:208-227
          → repo.create(MemoryCandidate(content=item.content, ...))  ← 候选原文落库  engine.py:229-252
          → approved 列表收集                       engine.py:254-255
      → for approved: self.memory_service.create(MemoryCreate(...), actor="extraction")  engine.py:260-275
          → MemoryService.create() → MemoryRepository.create() + audit + 向量索引  memory_service.py:124-166
```

**结论（P0-1 事实）**：现有代码在一次 `/extract` 请求内，只要 `item.confidence >= settings.llm_auto_save_threshold`（`jme/app/config.py:88` 默认 `0.85`）且无冲突，就会把候选状态置 `APPROVED` 并**立即创建正式长期记忆**，完全不经过 App 决策与用户授权。同时 `_persist_candidates` 把 `item.content` 原文写入 `memory_candidates`，凭证扫描结果只影响 `status` 与 `reject_reason`，不改变持久化内容。

审批链现状：

```
POST /candidates/{id}/approve  extraction.py:61-74  （payload: dict | None，非强 schema）
  → ExtractionEngine.review(candidate_id, decision, reason=body.get("reason"), actor=body.get("actor"))  engine.py:342-396
      → 校验 status == PENDING                     engine.py:359-363
      → memory_service.create(MemoryCreate(...))   engine.py:365-380   ← 无凭证二次扫描、无 hash/version 校验、不验证 actor
      → repo.mark_decided(...)                    engine.py:381-386
```

`engine.py:257-259` 明确注释：自动写入「在自己的事务中执行，避免在候选事务内嵌套第二个写事务导致 SQLite `database is locked`」。因此当前**审批创建记忆与候选状态更新不在同一事务**，这是 P0-4 必须处理的既有约束。

### 3.2 其他正式记忆写入入口（实测）

| # | 入口 | 代码位置 | 是否经过审批 | 是否经过凭证扫描 |
| --- | --- | --- | --- | --- |
| W1 | `POST /api/v1/memories/extract` 自动 APPROVED | `engine.py:218-227` → `:260-275` | 否 | 仅 `sensitive_categories` 判状态，不阻止原文落库 |
| W2 | `POST /candidates/{id}/approve` | `engine.py:365-380` | 仅校验 PENDING | 否 |
| W3 | `POST /api/v1/memories` 直接创建 | `memories.py:111-116` → `memory_service.create` | 否 | 否 |
| W4 | `PATCH /api/v1/memories/{id}` 改 content | `memories.py:156-163` → `memory_service.update:201-215` | 否 | 否 |
| W5 | `POST /api/v1/memories/summaries/{id}/review` approve | `lifecycle.py:88-94` → `lifecycle_service.py:323-324` → `create` | 否（另一套 summary 审批） | 否 |
| W6 | `POST /api/v1/memories/merges/{id}/confirm` | `lifecycle.py:181` → `lifecycle_service.py:628-629` → `create` | 否 | 否 |
| W7 | `POST /api/v1/memories/import` | `lifecycle.py:392-402` → `migration_service.import_document` → `migration_service.py:333,367-380` **直接 `session.add(MemoryRecord)`** | 否 | 否；且绕过 `MemoryService.create` |
| W8 | 初始导入 `initial_import.py:70-71` → `memory_service.create` | 服务启动/初始化路径 | 否 | 否 |
| W9 | App `JmeClient.createMemory` / `importMemories` | `src/services/jme/jmeClient.ts:308,435` | 否（现有 UI 未调用，但 HTTP 客户端可直接调用） | 仅 App 侧（可绕过） |

`hybrid.py` 的 `rebuild_index` / `reconcile_index` 只重建索引，不新增记忆正文；`sources.py` 只写来源。二者列为「索引/元数据写入」，非正文写入，但仍需在闸门审计中登记。

**汇聚点结论**：W1/W2/W3/W5/W6/W8 最终都调用 `MemoryService.create()`（`memory_service.py:124`），W4 走 `update()`（`:201`），**W7 完全绕过两者**。因此统一闸门必须同时覆盖 `create`、`update` 与 `migration_service.import_document` 三处，不能只改 extraction engine。

### 3.3 认证机制（P0-3 事实）

- `jme/app/api/deps.py:17-36` `TokenAuth` 使用 `hmac.compare_digest` 校验**单一共享 API Token**，来源为 `X-API-Token` 或 `Authorization: Bearer`（`core/security.py:17-36`）。
- `jme/app/main.py:101-140` 把该依赖挂到 `/api/v1/*` 全部业务路由；`/health` 免鉴权，`/api-test` 仅 LAN 测试模式暴露（`main.py:89-95`），其底层 API 仍需 Token。
- **该 Token 只证明「请求方持有共享密钥」，不证明「用户本人点击了批准」**。任何持有 Token 的脚本都可直接调用 W2/W3/W7。`extraction.py:64,72` 的 `body.get("actor")` 是纯客户端字符串，服务端直接写入 `decided_by`（`engine.py:384`），可任意伪造。
- `jme/app/schemas/extraction.py:63-68` 已定义 `CandidateReviewRequest`（`extra: forbid`，仅 `decision/reason/actor`），但 `extraction.py:61-90` **并未使用**，而是用 `payload: dict | None`。这是可直接收紧的现成切入点。

### 3.4 数据层事实

- 服务端迁移当前最大 `version=5`（`jme/app/database/migrations.py:38,125,167,198,214`），`MigrationRunner.apply_pending()`（`:361-388`）只支持**向上应用**，无 down/回滚函数；`memory_candidates` 表由 v3 建立（`:171-190`），字段见 `models.py:74-95`，**没有** `content_hash` / `decision_version` / `dedup_key` 列。
- App SQLite 当前 `CURRENT_SCHEMA_VERSION = 6`（`src/services/database/migrate.ts:9`），迁移靠单事务 + `PRAGMA user_version` + `foreign_key_check`（`migrate.ts:117-157`），可审查性良好。
- `jme/tests/test_extraction.py:185` `test_high_confidence_candidate_is_auto_saved` 与 `:300`、`:377-378` 明确断言自动 APPROVED / 正式记忆生成；修改服务端行为会破坏这些既有测试，必须同步修订。

---

## 4. 修改文件清单（本任务：零）

| 类别 | 数量 | 说明 |
| --- | --- | --- |
| 业务代码（TS/TSX） | 0 | 未修改 |
| Python 文件 | 0 | 未修改 |
| 数据库 / 迁移 / 历史记忆 | 0 | 未执行任何迁移、未改数据 |
| 配置文件 / 模型 / Provider / 预算 | 0 | 未修改 |
| 凭证与 Token 文件 | 0 | 未读取、未输出、未修改 |
| Git 暂存区 / 提交 | 0 | 未执行 `git add / commit / reset / clean / checkout / restore` |
| **新增交付物** | **1** | 本报告（Markdown，非业务代码） |

写报告前后 Git 状态核对：` M 25`、`D  2`（仍为 `JarvisAI.zip`、`jme/data/jme-server.err` 两个已暂存删除）不变；未跟踪文件由 136 增至 137。本报告**不计入**上一轮审计的 161 条 A′ 候选清单，是否纳入后续提交由用户决定。

---

## 5. 原方案与实际代码的差异（以实际代码为准）

| # | 任务 003 原方案表述 | 实际代码 / 本轮决策 | 修订 |
| --- | --- | --- | --- |
| D-1 | 「阶段一不改 Python、不改表结构，`content_hash`/`decision_version` 存 `metadata_json`」 | D2 明确允许并要求改 Python；`metadata_json` 无法被服务端用于强校验，且 P0-4 要求事务内真验证 | 改为服务端 v6 迁移新增列，路由使用强 schema，服务端在事务内校验 |
| D-2 | 「服务端 `engine.py:208-227` 策略保留为第二道兜底」 | 该策略就是 P0-1 的根因：按 confidence 自动 APPROVED 并写正式记忆 | **删除**自动 APPROVED 分支，提取阶段只产候选 |
| D-3 | 「服务端 PENDING 幂等天然防重复写入」 | 只防重复审批，不防凭证、不防伪造 actor、不防 TOCTOU；且写记忆与状态更新不同事务 | 改为单事务原子审批 + 凭证闸门 + grant 一次性消费 |
| D-4 | 「请求体附加 `actor`/`version`/`hash`，服务端 `body.get()` 忽略未知键向后兼容」 | `extraction.py` 用 `dict`，但 `CandidateReviewRequest` 已定义且 `extra: forbid`；忽略未知键等于不校验 | 启用强 schema，未知/缺失字段直接 422 |
| D-5 | 「批准后 App 侧 `assertWritable(strict=true)` 即可」 | 直接调用 HTTP 可绕过 App | 服务端 `MemoryService.create/update` 与 import 路径强制二次扫描 |
| D-6 | 「审计表 `UNIQUE(candidate_id, content_hash, action)`」 | 会吞掉多次合法重试事件 | 改为 `event_id` 主键 + 无业务唯一约束，每次事件独立记录 |
| D-7 | 「AUTO_SAVE 默认开启待确认」 | D1 已确定默认关闭 | 默认 `false`，仅用户主动开启且通过安全验收后可用 |
| D-8 | 「凭证由 App 判断后再决定是否生成候选」 | 现有 `_persist_candidates` 已把原文写入候选表；App 判断发生在服务端落库之后 | 凭证扫描前移到候选持久化之前，命中即不写原文 |
| D-9 | 「服务端 review 增加二次校验列为阶段二」 | D2 与 P0-2/P0-3/P0-4 要求本次方案即完成设计 | 全部前置到本方案，分阶段只是实施顺序 |

---

## 6. 修订后的完整方案

### 6.1 完整数据流（目标态）

```
[App] 用户消息 / 助手回复
  → MemoryExtractionService.schedule()（现有，去重/并发不变）
  → POST /api/v1/memories/extract（JmeClient.extractMemories）
      [JME] ExtractionEngine.extract()
        ├─ 输入侧 redact(conversation, 运行期密钥)        （保留 engine.py:73）
        ├─ 提取 raw_candidates（local / llm）
        ├─ 【新增·闸门 G1】对每个候选在持久化前执行 scan_credentials()
        │     命中凭证 → 不写原文：只落"脱敏占位 + category + hash"的 BLOCK 记录，或直接不落库并回传 BLOCK 摘要
        │     命中其他 PII → 落候选 content（脱敏后），标记 sensitive_categories，status=PENDING
        │     普通内容 → 落候选，status=PENDING
        ├─ 计算 content_hash / decision_version=1 / dedup_key，写入新列
        └─ 返回候选列表（含 hash、version、sensitive_categories、decision=AUTO_SAVE 建议? 否）
      ★ 提取阶段绝不调用 MemoryService.create()
  → [App] MemoryDecisionService.evaluate(candidate, context)
        advisory（LLM 建议/置信度）仅参考；本地规则产出四态
  → IGNORE / BLOCK：只写本地决策与审计，不发任何写入请求
  → REQUIRE_APPROVAL：本地 PENDING → 气泡【批准】【拒绝】
  → AUTO_SAVE（仅当用户已主动开启且通过验收）：
        App 走与人工批准完全相同的授权请求（grant），actor 记为 policy:autosave
  → 用户点击批准 / 或 AUTO_SAVE 触发
      [App] 生成 approval_grant（设备密钥签名，绑定 candidate_id + content_hash + decision_version + nonce + TTL）
      → POST /candidates/{id}/approve（强 schema，携带 grant）
      [JME] 【新增·闸门 G2】ApprovalService.approve_atomic() 单事务 10 步（见 6.6）
      → 成功：正式记忆 + 候选 APPROVED + 审计事件，一起提交或一起回滚
  → [App] 回读 GET /candidates/{id} 收敛本地状态；网络超时按服务端状态收敛
```

### 6.2 App 与 JME 服务端职责边界

| 职责 | App | JME 服务端 | 说明 |
| --- | --- | --- | --- |
| 候选提取 | 发起 `/extract`，不生成候选 | 生成候选、前置凭证扫描、落库 | 服务端是候选唯一来源 |
| 四态决策 | `MemoryDecisionService` 计算 IGNORE/AUTO_SAVE/REQUIRE_APPROVAL/BLOCK 与原因 | 不信任 App 决策结论，只接收授权请求 | AI/置信度不得代替授权 |
| 凭证规则 | `MemorySafetyPolicy` 本地镜像，用于 UI 隐藏按钮与提前 IGNORE | `core/sensitive.py` 为**权威规则**，所有写入入口强制执行 | 双份规则由同一组测试用例对齐 |
| 用户授权证明 | 用户点击后生成 `approval_grant`（SecureStore 设备密钥签名） | 校验签名、nonce、TTL、绑定三要素，原子消费 | 服务端不信任 `actor` 字符串 |
| 版本/哈希 | 展示并绑定 `candidate_id + content_hash + decision_version` | 事务内重算 hash 并比对；不一致即拒绝 | 防内容篡改/TOCTOU |
| 正式记忆写入 | 无直接写入权 | 唯一写入方，统一闸门 `MemoryService.create/update` + import 路径 | W1–W9 全部收敛 |
| 审批状态/审计 | 本地 SQLite v7 持久化，刷新可恢复 | 服务端 `approval_events` 为最终真相 | 冲突时以服务端为准 |
| 检索/注入 | `memoryRetrievalService` / `memoryContextBuilder` / `chatEngine` | `hybrid_search_service` | **本次完全不改** |

**边界硬规则**：App 本地规则是「体验与提前拦截」，服务端规则是「安全边界」。任何 App 被绕过、被篡改、被重放的场景，服务端都必须独立拒绝。

### 6.3 全部正式记忆写入入口清单（目标态收敛后）

| 入口 | 现有路由/函数 | 修订后处置 |
| --- | --- | --- |
| W1 提取自动写入 | `engine.py:218-227,260-275` | **删除**自动 APPROVED 与对应 `memory_service.create` 循环；`_persist_candidates` 只产 PENDING/BLOCK |
| W2 候选批准 | `extraction.py:61` → `engine.review()` | 改走 `ApprovalService.approve_atomic()`，单事务 + 全校验 |
| W3 直接创建 | `memories.py:111` | `MemoryService.create()` 强制要求 `WriteAuthorization`；无授权默认拒绝；或该路由改为仅运维调试并默认关闭 |
| W4 内容更新 | `memories.py:156` → `update()` | 对 `content`/`summary` 变更执行凭证扫描；BLOCK 命中即拒绝并记审计 |
| W5 summary 确认 | `lifecycle.py:88` → `lifecycle_service.py:323` | 走统一闸门，携带 `authorization=SUMMARY_REVIEW`，仍须凭证扫描 |
| W6 merge 确认 | `lifecycle.py:181` → `lifecycle_service.py:628` | 同上，合并后 content 二次扫描 |
| W7 import | `lifecycle.py:392` → `migration_service.py:333,367` | 移除直接 `session.add(MemoryRecord)`，改走带闸门的批量写入；或显式 `import_guard` 开关默认关闭、逐条扫描 + 审计 |
| W8 初始导入 | `initial_import.py:70` | 同样必须携带授权上下文；启动时默认不导入新正文 |
| W9 App 客户端写方法 | `jmeClient.createMemory` / `importMemories` | 保留 API 兼容，但服务端闸门使其在无 grant 时被拒；App UI 不暴露新建入口 |
| I1 索引类 | `hybrid.py` rebuild/reconcile | 不写正文；登记审计即可 |

**统一闸门**：`MemoryService.create()`、`MemoryService.update()`、`MigrationService.import_document()` 三处共同调用 `security_gate.assert_writable(content, authorization, session)`；该函数执行凭证扫描、grant 校验、授权主体绑定、审计写入，任一失败抛错且不落库。

### 6.4 凭证拦截位置与数据流（P0-2）

**拦截点前移**：

1. **输入侧**（保留）：`engine.py:73` `redact(payload.conversation, _redaction_tokens())`，避免运行期 API Token/LLM Key 进入提取文本。
2. **提取器侧**（保留）：`local.py:155-158`、`prompt.py` 的 `scan`/`redact`。
3. **【新增 G1】候选持久化前**：`_persist_candidates()` 在 `repo.create(MemoryCandidate(...))` 之前，对每个 `item.content` 调用 `scan_credentials()`：
   - 凭证命中（密码、API Key、Token、JWT、私钥、Bearer、验证码/动态口令、其他认证秘密）→ **不把原始值写入候选表**。落库内容仅为脱敏占位（如 `[BLOCKED:category]`）+ `content_hash`（对规范化原文的哈希，不可逆）+ `sensitive_categories_json`；`status='BLOCKED'`（新枚举值），`decision='BLOCK'`，**不提供批准入口**，任何批准请求在 G2 直接拒绝。
   - 其他敏感个人信息（证件号、银行卡、手机号、邮箱等）→ 脱敏后落库、`status='PENDING'`、标记 `requires_user_approval=true`；**必须**用户明确批准才可写入正式记忆。
   - 普通内容 → 原样落库（仍计算 hash/version）。
4. **【新增 G2】正式写入前**：`ApprovalService` 与 `MemoryService` 闸门对**最新**候选内容重新扫描，防止 G1 之后被 PATCH/导入篡改。
5. 日志/异常/审计：只记 `category + 命中长度 + hash + 候选 ID`，绝不记原文；错误消息经 `redact()` 后再返回。

**BLOCK 规则范围**（服务端权威，App 镜像）：在现有 `jme/app/core/sensitive.py:15-33` 的 12 类规则基础上，补充验证码/动态口令（中文「验证码/动态口令/OTP」+ 4–8 位数字组合）、`Authorization: Basic`、常见私钥/助记词形态；规则以 `category` 输出，不输出匹配值（`SensitiveHit.to_dict()` 已只返回 category/位置，`sensitive.py:45-47`）。

**规则能力边界（不得夸大）**：固定正则无法覆盖自定义密钥格式、Base64/分片/编码后的秘密、自然语言口令、未来新凭证格式；长十六进制哈希、示例 UUID 会造成误报。因此**不能声称凭证扫描可保证识别所有秘密**。纵深防御依赖：G1 不落原文 + G2 二次扫描 + BLOCK 不可被批准覆盖 + 用户明确授权 + 全程审计 + 规则回归测试与版本化更新。

**历史数据只读检查与处置方案（本任务未执行）**：

- 只读检查：在 JME 数据库的**隔离副本**上运行只读脚本，遍历 `memory_candidates.content`、`memory_records.content`，调用 `core.sensitive.scan()` 分类；输出仅为 `表 / id / category / 命中数`，**不输出原文**。统计 `status='BLOCKED'` 之外的命中数量，形成报告。
- 后续处置（需用户单独批准，本任务与后续实施阶段均不自动执行）：候选命中项标记 `BLOCKED` 并把 content 替换为占位；正式记忆命中项走既有「遗忘」软删除流程，保留审计；不做物理删除、不改写无关历史记忆（限制：不自动修改或删除历史记忆）。
- 不得读取、输出或删除用户真实 Token 文件；检查只针对数据库内容分类，且不落原文。

### 6.5 服务端授权验证机制（P0-3）

**现状定性**：共享 API Token 是**客户端/传输层凭证**，不是用户身份认证。`actor='user'` 是客户端可伪造字符串（`extraction.py:72` → `engine.py:384`）。直接持有 Token 的脚本可调用 W2/W3/W7。

**目标三层授权模型**：

| 层 | 机制 | 证明什么 |
| --- | --- | --- |
| L1 | 现有 `TokenAuth`（`deps.py:17-36`，`hmac.compare_digest`） | 请求来自持有共享密钥的客户端；不证明用户 |
| L2 | `approval_grant`：App 在**用户点击批准**时，用 SecureStore 中的设备密钥对规范化载荷做 HMAC-SHA256 签名 | 用户交互 + 设备持有权 |
| L3 | 服务端事务内一次性消费 `nonce` + TTL + 三要素绑定 | 该次授权只对该候选的该版本有效，且只能用一次 |

`approval_grant` 载荷（规范化 JSON 后签名）：

```json
{
  "v": 1,
  "candidate_id": "<uuid>",
  "content_hash": "<sha256 of normalized content>",
  "decision_version": 1,
  "nonce": "<32-byte random, base64url>",
  "issued_at": "<ISO8601>",
  "expires_at": "<ISO8601, TTL=120s>",
  "actor": "user",
  "device_id": "<stable device id>",
  "sig": "HMAC-SHA256(device_secret, canonical_json(payload_without_sig))"
}
```

**服务端验证顺序**（全部在事务内，任一失败即整体回滚）：

1. 用 `device_registry(device_id)` 中的密钥验证 `sig`（`hmac.compare_digest`），校验 `v`、`issued_at/expires_at`。
2. 校验 `candidate_id` 存在且 `status == PENDING`。
3. 重新对**当前**候选内容计算 `content_hash` 并与 grant 比对（防内容篡改）。
4. 校验 `decision_version == candidate.decision_version`（防旧审批复用）。
5. `actor` **不采信客户端字符串**：授权主体由 grant 签名 + 服务端 `grant_consumptions` 记录决定，`decided_by` 由服务端写为 `user:<device_id>` 或 `policy:autosave`。
6. 原子一次性消费：`INSERT INTO grant_consumptions(nonce, candidate_id, consumed_at) ON CONFLICT(nonce) DO NOTHING`，检查 `rowcount == 1`；失败即视为重放/并发，直接拒绝。
7. 凭证扫描（G2）+ 敏感信息授权检查；BLOCK 命中无条件拒绝。
8. 创建正式记忆、更新候选、写审计 —— 同事务提交。

**防伪造/重放/并发**：签名 + 短期 TTL + nonce 唯一约束原子消费 + 候选状态条件更新（`UPDATE ... WHERE status='PENDING' AND content_hash=? AND decision_version=?`，检查 rowcount）+ `BEGIN IMMEDIATE` 串行化 SQLite 写。网络超时后客户端用 `GET /candidates/{id}` 回读服务端状态收敛，不重复发起写入。

**单用户场景实现**：设备密钥在首次绑定时由 App 生成并仅存 SecureStore；服务端在**本机受控初始化**时登记 `device_id → 密钥引用`（不经 API 明文传输、不写日志）。不假设 Token = 用户身份；即使攻击者只有共享 Token，也无法构造有效签名。

**未来 NAS / 多客户端**：共享 Token 升级为每设备独立凭证；`device_registry` 增加 `status/revoked_at/permissions`；grant 绑定 `device_id`，审计记录 `device_id`；增加用户级确认（PIN/生物）与撤销列表；可选 mTLS。三要素绑定与服务端 G2 闸门保持不变，授权机制不因部署形态变化而失效。

**残余风险**：若攻击者同时取得共享 Token 与设备密钥（本机被完全控制），L2/L3 可被绕过；因此凭证 BLOCK 在服务端**无条件**执行，且 W3/W4/W7 等运维入口默认关闭，不依赖授权层作为唯一防线。

### 6.6 原子化审批流程（P0-4）

`ApprovalService.approve_atomic()` 在**单个 `BEGIN IMMEDIATE` 事务**内按序执行（`manager.session()` 需支持显式事务锁，替代 `engine.py:257-259` 的「拆成两个事务」旧做法）：

| 步 | 动作 | 失败处理 |
| --- | --- | --- |
| 1 | `SELECT` 重新读取候选（含 content、hash、version、status、sensitive_categories、dedup_key） | 不存在 → 404，不写 |
| 2 | 校验 `status == 'PENDING'` | 否则 409 冲突，不写 |
| 3 | 重算 `content_hash` 并与 grant 比对 | 不一致 → `EXPIRED`，要求重新审批 |
| 4 | 校验 `decision_version` | 不匹配 → 拒绝 |
| 5 | 校验授权主体：grant 签名 + nonce 原子消费 + TTL + device 状态 | 任一失败 → 401/409，不写 |
| 6 | 凭证扫描（G2） | BLOCK 命中 → 无条件拒绝并记审计；用户批准无效 |
| 7 | 敏感信息授权检查：`requires_user_approval=true` 且 grant.actor 非 user → 拒绝；AI 建议/置信度不构成授权 | 拒绝，不写 |
| 8 | `MemoryRepository.create(MemoryRecord(...))` 在**同一 session** 插入正式记忆（不调用会开新事务的 `MemoryService.create`） | 异常 → 整体回滚 |
| 9 | `CandidateRepository.mark_decided(status='APPROVED', decided_by=<服务端写入>, decided_at=...)` | 异常 → 整体回滚 |
| 10 | 写 `approval_events`（独立 `event_id`，含 actor、版本、结果、错误类别、时间戳）+ 向量索引异步补偿 | 异常 → 整体回滚 |

任一步失败：事务回滚，**不创建正式记忆**；审计事件在事务外另写一条 `ATTEMPT_FAILED`（含 `error_code`，不含原文），保证多次合法重试均有独立事件记录。

**并发/重放/超时矩阵**：

| 场景 | 结果 |
| --- | --- |
| 两个并发批准 | `BEGIN IMMEDIATE` 串行 + nonce 唯一消费 + 候选状态条件更新，仅一个成功，另一个 409 |
| 重放同一 grant | nonce 已消费，`rowcount=0` → 拒绝 |
| 网络超时后客户端重试 | 先 `GET /candidates/{id}`；已 APPROVED 则收敛，未 APPROVED 才生成新 nonce 重新授权 |
| 批准途中候选内容被改 | 步骤 3 hash 不一致 → `EXPIRED`，`decision_version += 1`，旧审批失效 |
| 凭证候选 + 有效用户 grant | 步骤 6 无条件 BLOCK |
| 直接调 W3/W7 绕过 App | 统一闸门要求 `WriteAuthorization`，无 grant → 拒绝 |

### 6.7 四态决策规则（D1 已定）

| 决策 | 首次上线默认行为 | 服务端强制约束 |
| --- | --- | --- |
| `IGNORE` | 无长期价值、临时信息、重复内容 → 不创建正式记忆、不展示按钮 | 不写入；仅本地决策记录 |
| `AUTO_SAVE` | **默认关闭**。仅用户主动开启且通过安全验收后可用；开启后仍走完整授权请求与 G1/G2 全部检查，`actor=policy:autosave` | 服务端 `auto_save_enabled` 默认 `false`；`confidence` 与 LLM 建议**不得**替代用户授权 |
| `REQUIRE_APPROVAL` | 普通有价值记忆、普通敏感个人信息、冲突记忆 → 必须用户明确批准 | 无有效 grant 不得写入；AI/置信度/内部规则均不构成授权 |
| `BLOCK` | 凭证及认证秘密 → 禁止写入、无批准入口、不落原文 | 服务端 G1/G2 无条件拒绝，任何用户批准都不得放行 |

优先级：`BLOCK > IGNORE > REQUIRE_APPROVAL > AUTO_SAVE`。首次上线期间普通有价值记忆一律 `REQUIRE_APPROVAL`，不进 `AUTO_SAVE`。

决策原因由 `MemoryDecisionService` 输出结构化 `reasons[]`（长期有效性、显式偏好、持续项目、显式记住、重复度、时效性、置信度、隐私风险、重复/冲突），供气泡展示；服务端不采信该结论，只把它作为审计上下文。

### 6.8 审批状态机与幂等

```
PENDING ──approve_atomic 成功──▶ APPROVED（终态）
   │   ──reject──────────────▶ REJECTED（终态）
   │   ──hash/version 变化───▶ EXPIRED → 生成 decision_version+1 的新 PENDING
   │   ──凭证命中────────────▶ BLOCKED（终态，无批准入口）
   └──超时/失败──────────────▶ 保持 PENDING，另记 ATTEMPT_FAILED 审计
```

- 无自动批准、无状态回退；未操作永远 `PENDING`。
- 幂等键：`candidate_id + content_hash + decision_version + nonce`；服务端 nonce 一次性消费 + 候选条件更新；本地 SQLite 以 `event_id` 记录每次尝试。
- 刷新/重进聊天：`MemoryApprovalStore.hydrate()` 读本地 v7，再以 `GET /candidates/{id}` 的服务端状态为最终裁决收敛。

### 6.9 拒绝去重策略

- `dedup_key = sha256(conversation_id + '|' + normalize(content))`；`normalize()` = Unicode NFC + 折叠连续空白 + 去首尾空白 + 保留标点。
- 候选持久化前（`_persist_candidates`）查 `memory_rejections(dedup_key)`：命中且状态为 `REJECTED`/`BLOCKED` → **不创建新候选、不返回结果**，直接从提取响应中过滤；服务端执行，绕过 App 也有效。
- 用户拒绝时写入 `memory_rejections(dedup_key, candidate_id, rejected_at, reason_code)`；同一消息、同一内容后续提取不再骚扰。
- 「实质变化」判定（允许重新评估的唯一条件）：`normalize` 后 hash 不同，**且**（词元集合 Jaccard 相似度 < 0.9 或长度变化 > 20% 或新增显式「记住」意图）；仅标点/空白/大小写变化不视为实质变化。重新评估时 `decision_version` 递增并生成新 `dedup_key`，旧拒绝记录保留用于审计。
- 拒绝不自动重新提示；不删除历史记忆。

### 6.10 App SQLite v7 最终结构与回滚

```sql
-- v007MemoryApproval.ts（修订版：审计支持多次重试，每事件独立 ID）
CREATE TABLE IF NOT EXISTS memory_decision_candidates (
  candidate_id      TEXT PRIMARY KEY,
  message_id        TEXT NOT NULL,
  conversation_id   TEXT,
  decision          TEXT NOT NULL,      -- IGNORE/AUTO_SAVE/REQUIRE_APPROVAL/BLOCK
  status            TEXT NOT NULL DEFAULT 'PENDING',  -- PENDING/APPROVED/REJECTED/EXPIRED/BLOCKED
  decision_version  INTEGER NOT NULL DEFAULT 1,
  content_hash      TEXT NOT NULL,
  dedup_key         TEXT NOT NULL,
  risk_level        TEXT NOT NULL,
  reasons_json      TEXT NOT NULL,      -- 脱敏原因，不含凭证原文
  factors_json      TEXT NOT NULL,
  server_status     TEXT,
  auto_save_enabled INTEGER NOT NULL DEFAULT 0,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  decided_at        INTEGER
);
CREATE INDEX IF NOT EXISTS idx_mdc_message  ON memory_decision_candidates(message_id);
CREATE INDEX IF NOT EXISTS idx_mdc_status   ON memory_decision_candidates(status);
CREATE INDEX IF NOT EXISTS idx_mdc_dedup    ON memory_decision_candidates(dedup_key);

CREATE TABLE IF NOT EXISTS memory_approval_events (
  event_id          TEXT PRIMARY KEY,    -- 独立事件 ID，每次尝试一条
  candidate_id      TEXT NOT NULL,
  content_hash      TEXT NOT NULL,
  decision_version  INTEGER NOT NULL,
  attempt_no        INTEGER NOT NULL,
  action            TEXT NOT NULL,      -- REQUESTED/GRANT_ISSUED/APPROVED/REJECTED/REVALIDATED/EXPIRED/ATTEMPT_FAILED/CONVERGED
  actor             TEXT NOT NULL,      -- user:<device> / policy:autosave / system
  result            TEXT NOT NULL,      -- OK / DENIED / ERROR
  error_code        TEXT,               -- 错误类别，不含凭证值
  server_status     TEXT,
  created_at        INTEGER NOT NULL
);  -- 刻意不设 UNIQUE(candidate_id, content_hash, action)：多次合法重试必须全部留痕
CREATE INDEX IF NOT EXISTS idx_mae_candidate ON memory_approval_events(candidate_id, created_at);

CREATE TABLE IF NOT EXISTS memory_rejections (
  dedup_key      TEXT PRIMARY KEY,
  candidate_id   TEXT NOT NULL,
  reason_code    TEXT NOT NULL,
  rejected_at    INTEGER NOT NULL
);
```

`migrate.ts`：`CURRENT_SCHEMA_VERSION = 7`，`REQUIRED_TABLES` 增加三表，`currentVersion 0..6` 各分支追加 `V007_MEMORY_APPROVAL_SQL`，沿用现有单事务 + `PRAGMA user_version` + `foreign_key_check` 机制（`migrate.ts:117-157`）。**不改 `messages` 表**，`ChatMessage` 结构不变。

回滚（人工执行，不自动触发，回滚前必须备份数据库文件）：

```sql
PRAGMA foreign_keys = OFF;
BEGIN;
DROP TABLE IF EXISTS memory_rejections;
DROP TABLE IF EXISTS memory_approval_events;
DROP TABLE IF EXISTS memory_decision_candidates;
DROP INDEX IF EXISTS idx_mdc_message;
DROP INDEX IF EXISTS idx_mdc_status;
DROP INDEX IF EXISTS idx_mdc_dedup;
DROP INDEX IF EXISTS idx_mae_candidate;
PRAGMA user_version = 6;
COMMIT;
PRAGMA foreign_key_check;
PRAGMA foreign_keys = ON;
```

配套代码回滚：`CURRENT_SCHEMA_VERSION` 回 6、移除 v007 分支与 `REQUIRED_TABLES` 新增项。**回滚不删除任何历史长期记忆**；已写入 JME 的记忆如需处理，只能由用户通过既有「遗忘」软删除人工执行。

### 6.11 JME 服务端迁移（v6）与回滚

新增 `Migration(version=6, name="memory_approval_security")`，追加到 `MIGRATIONS` 末尾（`jme/app/database/migrations.py`）：

```sql
ALTER TABLE memory_candidates ADD COLUMN content_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE memory_candidates ADD COLUMN decision_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE memory_candidates ADD COLUMN dedup_key TEXT NOT NULL DEFAULT '';
ALTER TABLE memory_candidates ADD COLUMN sensitive_categories_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE memory_candidates ADD COLUMN blocked_reason TEXT;
CREATE INDEX IF NOT EXISTS idx_candidates_hash  ON memory_candidates(content_hash);
CREATE INDEX IF NOT EXISTS idx_candidates_dedup ON memory_candidates(dedup_key);

CREATE TABLE candidate_grant_consumptions (
  nonce          TEXT PRIMARY KEY,
  candidate_id   TEXT NOT NULL,
  device_id      TEXT NOT NULL,
  consumed_at    TEXT NOT NULL
);
CREATE TABLE device_registry (
  device_id   TEXT PRIMARY KEY,
  secret_ref  TEXT NOT NULL,      -- 密钥引用，不存明文
  status      TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at  TEXT NOT NULL,
  revoked_at  TEXT
);
CREATE TABLE memory_rejections (
  dedup_key     TEXT PRIMARY KEY,
  candidate_id  TEXT NOT NULL,
  reason_code   TEXT NOT NULL,
  rejected_at   TEXT NOT NULL
);
CREATE TABLE approval_events (
  event_id          TEXT PRIMARY KEY,
  candidate_id      TEXT NOT NULL,
  content_hash      TEXT NOT NULL,
  decision_version  INTEGER NOT NULL,
  action            TEXT NOT NULL,
  actor             TEXT NOT NULL,
  result            TEXT NOT NULL,
  error_code        TEXT,
  created_at        TEXT NOT NULL
);  -- 无业务唯一约束，多次重试逐条留痕
CREATE INDEX IF NOT EXISTS idx_approval_events_candidate ON approval_events(candidate_id, created_at);
```

同时 `models.py` 增补 `MemoryCandidate` 五列与四张新表的 ORM 映射；`schemas/extraction.py` 扩展 `CandidateReviewRequest`（启用 `extra: forbid`）：新增 `content_hash`、`decision_version`、`grant`（含 nonce/sig/issued_at/expires_at/device_id）、`decision`、`reason`，**移除可伪造的 `actor` 入参**（由服务端决定）；`CandidateResponse` 增加 `content_hash`、`decision_version`、`sensitive_categories`、`decision` 字段。

**服务端回滚**：`MigrationRunner` 目前**只有 `apply_pending()`，没有 down 机制**（`migrations.py:361-388`）。因此必须：

1. 迁移前备份 `jme/data/jme.db`（含 `-wal`/`-shm`）；
2. 人工执行回滚 SQL（SQLite 3.35+ 支持 `ALTER TABLE ... DROP COLUMN`；低版本需按 v3 定义重建 `memory_candidates` 并回灌数据，此操作高风险，须单独评审）：

```sql
BEGIN;
DROP TABLE IF EXISTS approval_events;
DROP TABLE IF EXISTS memory_rejections;
DROP TABLE IF EXISTS device_registry;
DROP TABLE IF EXISTS candidate_grant_consumptions;
DROP INDEX IF EXISTS idx_candidates_hash;
DROP INDEX IF EXISTS idx_candidates_dedup;
DROP INDEX IF EXISTS idx_approval_events_candidate;
-- 低版本 SQLite：重建 memory_candidates 为 v3 结构后回灌，不删既有候选数据
DELETE FROM schema_migrations WHERE version = 6;
DELETE FROM system_settings WHERE key = 'jme.schema_version';
COMMIT;
```

3. 回滚代码版本到 v5 并重启服务由人工执行；**本任务与后续实施均不自动执行迁移/回滚**。

**事务边界**：App 侧 v7 单事务；服务端审批 `BEGIN IMMEDIATE` 单事务；服务端迁移按 `MigrationRunner` 现有逐条执行（需评审是否包一个显式事务，当前实现依赖 session 提交语义）；向量索引写入在事务提交后异步补偿，失败记审计不回滚正文。

### 6.12 隐私说明（准确披露第三方传输）

保留任务 003 第 7 节 7 段文案，并强化第 3 点：**发起对话时，当前消息、必要历史上下文、人格设定及命中的长期记忆片段会发送到用户配置的模型服务商/API 端点，这些数据会离开设备，其留存与使用遵循该服务商政策**；明确不宣称「数据完全不会离开设备」。第 4/5 点同步 D1：AUTO_SAVE 首次上线默认关闭、普通有价值记忆需人工批准、凭证一律禁止且无批准入口、批准仅对当前版本有效。第 7 点补充设备授权密钥仅存 SecureStore、审批授权一次性且短期有效。

### 6.13 需要修改与新增的文件清单（拟，非本轮执行）

**JME Python（D2 允许）**

| 文件 | 拟改动 |
| --- | --- |
| `jme/app/services/extraction/engine.py` | 删除 `_persist_candidates` 自动 APPROVED 分支与 `memory_service.create` 循环（`:208-227,254-275`）；新增 G1 前置凭证扫描、hash/version/dedup 写入；`review()` 改为委托 `ApprovalService.approve_atomic()` |
| `jme/app/api/routes/extraction.py` | approve/reject 改用 `CandidateReviewRequest` 强 schema（`extra: forbid`），移除 `dict` 入参与 `actor` 透传；新增审批授权依赖 |
| `jme/app/services/memory_service.py` | `create()`（`:124`）/`update()`（`:201`）接入 `security_gate.assert_writable()`，增加必填 `WriteAuthorization` 上下文 |
| `jme/app/services/migration_service.py` | `import_document()`（`:272`, `:333`, `:367`）移除直接 `session.add(MemoryRecord)`，改走统一闸门；默认关闭导入写正文 |
| `jme/app/services/lifecycle_service.py` | `:323` summary 确认、`:628` merge 创建时携带授权上下文并过闸门 |
| `jme/app/services/initial_import.py` | `:70` 导入携带授权上下文、默认不写新正文 |
| `jme/app/api/routes/memories.py` | `POST ""` / `PATCH /{id}` 说明与默认关闭策略；由服务端闸门兜底 |
| `jme/app/core/sensitive.py` | 扩展验证码/动态口令/认证秘密规则；输出仍只含 category + 位置 |
| `jme/app/core/approval.py`（新增） | grant 签名校验、nonce 一次性消费、TTL、device_registry 校验 |
| `jme/app/services/approval_service.py`（新增） | `approve_atomic()` 10 步单事务 |
| `jme/app/core/security_gate.py`（新增） | 统一写入闸门（凭证扫描 + 授权上下文 + 审计） |
| `jme/app/database/migrations.py` | 追加 v6；评审是否为 `apply_pending` 增加事务与 down 说明 |
| `jme/app/database/models.py` | 新列与四张新表 ORM 映射 |
| `jme/app/schemas/extraction.py` | 扩请求/响应 schema，停用可伪造 actor |
| `jme/app/config.py` | 新增 `auto_save_enabled: bool = False`、`approval_grant_ttl_seconds = 120`（不改模型/预算/Provider 配置） |
| `jme/app/api/deps.py` / `main.py` | 保留现有 TokenAuth；不改共享 Token 语义，新增 grant 依赖挂载 |
| `jme/tests/test_extraction.py` | 改 `:185`、`:300`、`:377-378` 等自动 APPROVED 断言为「提取只产 PENDING」；新增 P0 用例 |

**App TypeScript（保留既有检索链路）**

| 文件 | 拟改动 |
| --- | --- |
| `src/services/jme/memoryDecisionTypes.ts`（新增） | 四态、因子、原因、grant 类型 |
| `src/services/jme/memorySafetyPolicy.ts`（新增） | 服务端规则镜像、`assertWritable()`；仅 UI/提前拦截 |
| `src/services/jme/memoryDecisionService.ts`（新增） | 本地四态决策 + 原因；AUTO_SAVE 默认关 |
| `src/services/jme/memoryApprovalService.ts`（新增） | grant 生成、批准后回读、重试收敛、幂等 |
| `src/services/jme/approvalGrant.ts`（新增） | SecureStore 设备密钥 + HMAC 签名（复用 `expo-crypto`，零新增依赖） |
| `src/services/repositories/sqliteMemoryApprovalRepository.ts`（新增） | v7 三表读写 |
| `src/services/database/migrations/v007MemoryApproval.ts`（新增） | 第 6.10 节 DDL |
| `src/stores/memoryApprovalStore.ts`（新增） | hydrate、按 messageId 索引、卸载安全 |
| `src/components/chat/MemoryApprovalActions.tsx`（新增） | 气泡下方【批准】【拒绝】+ 决策原因 |
| `src/features/jme/privacyNoticeText.ts`（新增） | 第 6.12 节文案 |
| `src/services/database/migrate.ts` | 版本 6→7、注册 v007、`REQUIRED_TABLES` |
| `src/services/repositories/contracts.ts` | 新仓储接口与类型守卫 |
| `src/services/jme/memoryExtractionService.ts` | `run()` 接决策服务分流；`schedule()`/去重/并发不变 |
| `src/services/jme/jmeClient.ts` | `reviewCandidate` 改发 grant 载荷；新增 `getCandidate` 回读；`createMemory`/`importMemories` 保持兼容但不新增 UI 入口 |
| `src/components/chat/MessageBubble.tsx` / `ChatList.tsx` / `src/features/chat/ChatScreen.tsx` | 透传审批视图与回调；布局与聊天调用链不变 |
| `app/(tabs)/settings.tsx` | 隐私说明引用新文案；新增 AUTO_SAVE 开关（默认关闭、需二次确认） |
| `tests/unit/*`、`tests/db/*` | 第 8 节测试用例 |

**明确不改**：`memoryRetrievalService.ts`、`memoryContextBuilder.ts`、`chatEngine.ts`、`chatEngineProvider.ts`、`jmeProvider.ts` Runtime 装配、`app/jme.tsx` 现有 UI 结构、模型/Provider/预算配置、任何凭证文件。

### 6.14 JME-6 兼容性分析

| 现有能力 | 影响 | 处置 |
| --- | --- | --- |
| `POST /extract` 响应 `counts` 含 `APPROVED` | 删除自动写入后 `counts.APPROVED` 恒为 0 | 保留字段并置 0，`jmeClient.ts` 的 `normalizeExtractResponse` 不用改；`ExtractResponse` schema 兼容 |
| `CandidateStatus` 三态枚举 | 需新增 `BLOCKED`、`EXPIRED` | 枚举扩展（向后兼容），`CandidateResponse.status` 加值；`jmeManagementStore` 的 `STATUS_LABELS` 需补映射（不改结构） |
| `jme/tests/test_extraction.py` 自动保存断言 | 会失败 | 同步修改 3 处断言（`:185`、`:300`、`:377-378`）为「只产 PENDING」 |
| `engine.review()` 现有 PENDING 幂等 | 被 `approve_atomic()` 取代 | 保留 `status != PENDING → ValidationError` 语义，作为事务第 2 步 |
| `/candidates` 列表、审批 UI（`app/jme.tsx`） | 新增字段不影响现有渲染 | 响应增字段为可选/带默认值，UI 不改 |
| `MemoryService.create()` 现有调用方 | 新增必填授权上下文会破坏 W5/W6/W8 | 逐一补齐授权上下文；未补齐即拒绝，正是安全目标 |
| 混合检索 / 向量索引 | 正文写入变少，索引逻辑不变 | 不改 `hybrid_search_service.py`、`memoryRetrievalService.ts` |
| `MemoryExtractionService` 去重/短消息/并发上限 | 保留 | 只在其 `run()` 内接决策分流 |
| JME-6 三层降级（未启用/缺 Token/不可达） | 不受影响 | 不改 |

### 6.15 分阶段实施计划与验收标准

| 阶段 | 内容 | 验收标准（可审查） |
| --- | --- | --- |
| S0 只读盘点 | 历史凭证只读检查方案评审；数据库备份；确认 D1/D2 与 grant 设备密钥登记方式 | 用户与 ChatGPT 书面批准；备份可校验；未执行任何写入 |
| S1 服务端闸门（P0-1/P0-2） | 删除自动 APPROVED；G1 前置凭证扫描；`memory_candidates` 不落凭证原文；W3/W4/W7 统一闸门 | `/extract` 后 `memory_records` 行数不变；凭证输入不产生含原文的候选；直接调用 W3/W4/W7 被拒 |
| S2 授权与原子审批（P0-3/P0-4） | v6 迁移、grant 校验、`approve_atomic()` 10 步单事务、强 schema | 并发批准仅 1 成功；伪造 actor/重放/版本不符/内容篡改均不创建记忆；凭证候选有有效 grant 仍 BLOCK |
| S3 App 决策与 UI（D1） | v7 迁移、四态决策、气泡按钮、拒绝去重、状态恢复、AUTO_SAVE 默认关闭 | 首次上线普通有价值记忆一律 REQUIRE_APPROVAL；刷新后状态一致；拒绝不再骚扰 |
| S4 隐私与文档 | 隐私说明 7 项、规则说明、回滚演练（隔离副本） | 文案无「完全不离开设备」类表述；回滚在副本上可逆且不删历史记忆 |
| S5 安全验收 | 第 8 节全部用例 + 全量回归 + JME-6 检索降级验证 | 全部用例通过；`npm test` / `tsc --noEmit` / JME pytest 真实执行并留存输出；用户与 ChatGPT 审核通过后才允许开启 AUTO_SAVE |
| S6 可选启用 | 用户主动开启 AUTO_SAVE | 开启后仍执行 G1/G2 与全部授权检查；默认仍为 false |

### 6.16 回滚与故障恢复

- 代码回滚：按 6.13 清单逐文件回退；`main` 分支不自动合并，需人工提交。
- 数据库回滚：App v7 用 6.10 人工 SQL；服务端 v6 用 6.11 人工 SQL + 备份恢复；`MigrationRunner` 无 down，必须靠备份。
- 故障恢复：审批超时 → 客户端回读收敛；grant 过期 → 重新生成 nonce；向量索引失败 → 审计登记 + 异步补偿，不影响正文事务；设备密钥丢失 → 通过 `device_registry` 撤销并重新绑定（不自动放行历史 PENDING）。
- **任何回滚都不得自动删除或修改历史长期记忆**；需要处置时由用户通过既有「遗忘」软删除人工执行。

---

## 7. P0 / P1 / P2 风险清单

### P0（阻断实施，必须全部关闭）

| # | 风险 | 证据 | 关闭条件 |
| --- | --- | --- | --- |
| P0-1 | 提取阶段按 confidence 自动 APPROVED 并直接创建正式记忆 | `engine.py:208-227,254-275`、`config.py:88` | 删除自动写入；`/extract` 后正式记忆零新增；W1–W9 全部收敛到闸门 |
| P0-2 | 凭证原文可能已进入 `memory_candidates`（REJECTED 分支仍写 `item.content`） | `engine.py:229-252`、`sensitive.py:15-33` 仅固定正则 | G1 前置扫描 + 不落原文 + 历史只读检查与人工处置方案获批；明确漏报/误报边界 |
| P0-3 | 共享 API Token ≠ 用户身份；`actor` 可伪造；直接 HTTP 可绕过 App | `deps.py:17-36`、`main.py:101-140`、`extraction.py:64-90`、`engine.py:384` | grant 签名 + nonce 原子消费 + TTL + 服务端决定主体；W3/W7 无 grant 被拒 |
| P0-4 | 审批创建记忆与候选状态更新不同事务；无 hash/version 校验 | `engine.py:257-259,342-396` | `BEGIN IMMEDIATE` 单事务 10 步；并发/重放/篡改均有确定性结果 |

### P1（实施阶段必须处理）

| # | 风险 | 处置 |
| --- | --- | --- |
| P1-1 | W7 `migration_service.py:333,367` 直接 `session.add` 绕过 `MemoryService.create` | 改走统一闸门或默认关闭导入写正文 |
| P1-2 | W4 `PATCH` 可把凭证写入既有记忆正文 | `update()` 对 content/summary 变更执行凭证扫描 |
| P1-3 | W5/W6 生命周期写入未纳入审批 | 携带授权上下文并过闸门 |
| P1-4 | 服务端迁移 `MigrationRunner` 无 down/无显式事务 | 备份 + 人工回滚 SQL；评审事务包装 |
| P1-5 | 现有 pytest 依赖自动 APPROVED | 同步修订 `test_extraction.py:185,300,377-378` |
| P1-6 | App 与服务端双份凭证规则可能漂移 | 同一组虚构夹具用例同时校验两侧；规则版本化 |
| P1-7 | SQLite 写并发与 `database is locked` | `BEGIN IMMEDIATE` + 单事务 + 索引操作异步补偿 |
| P1-8 | AUTO_SAVE 误开启 | 默认 false；开启需二次确认 + S5 安全验收通过 |
| P1-9 | 审计唯一约束吞掉重试事件（原方案缺陷） | 改 `event_id` 主键、无业务唯一约束 |

### P2（观察/后续）

| # | 风险 | 说明 |
| --- | --- | --- |
| P2-1 | 正则漏报/误报 | 固定规则无法覆盖自定义/编码/自然语言秘密；长哈希可能误报；不得宣称全覆盖 |
| P2-2 | 设备密钥被本机完全控制时 grant 可伪造 | 依赖凭证 BLOCK 与运维入口默认关闭兜底；未来 NAS 加用户级确认 |
| P2-3 | 本地 SQLite 未加密 | 不存凭证原文与候选正文，仅存脱敏原因与哈希；符合 `docs/spec/08` V1 方案 |
| P2-4 | 审计与服务端状态短暂不一致 | 以 `GET /candidates/{id}` 为最终裁决 |
| P2-5 | 工作区 161 条 A′ 候选未提交、Git 审核未闭环 | 叠加开发会放大提交范围；建议先固化基线 |
| P2-6 | 隐私文案第三方传输口径 | 需逐句审核，禁止绝对化表述 |
| P2-7 | `counts.APPROVED` 语义变化 | 保留字段置 0，客户端兼容 |

---

## 8. 测试计划（**未执行，不得虚构结果**）

| # | 用例 | 层 | 验收标准 |
| --- | --- | --- | --- |
| T1 | 提取阶段不创建正式记忆 | 服务端 pytest | `/extract` 前后 `memory_records` 行数相同；所有候选 `status='PENDING'`/`BLOCKED`，`counts.APPROVED=0` |
| T2 | 凭证在候选持久化前被拦截 | 服务端 pytest | 含虚构凭证的输入，候选表 `content` 不含原文，仅占位 + category + hash |
| T3 | 绕过 App 直接调 HTTP 仍无法写入 | 集成 | 直接 `POST /api/v1/memories`、W7 import、W4 PATCH 凭证内容均被闸门拒绝 |
| T4 | 伪造 `actor='user'` 无法获得授权 | 集成 | 无有效 grant 签名 → 401/422；`decided_by` 由服务端写入，不采信客户端 |
| T5 | 未授权批准请求失败 | 集成 | 无 grant 的 approve → 拒绝，正式记忆零新增 |
| T6 | 候选内容改变后旧哈希失效 | 集成 | 修改 content 后旧 hash 的 approve → `EXPIRED`，`decision_version` 递增 |
| T7 | 版本不匹配无法批准 | 集成 | `decision_version` 落后 → 409，不写入 |
| T8 | 凭证候选即使用户批准仍然 BLOCK | 集成 | 有效 grant + BLOCK 候选 → G2 拒绝；用户批准不放行凭证 |
| T9 | 敏感个人信息无明确授权无法写入 | 集成 | PII 候选无 grant → PENDING；仅用户 grant 可写入 |
| T10 | AUTO_SAVE 默认关闭 | App 单测 + 配置断言 | `auto_save_enabled=false`；普通有价值记忆决策为 `REQUIRE_APPROVAL` |
| T11 | 用户主动开启 AUTO_SAVE 后仍执行全部检查 | 集成 | 开启后仍生成 grant、仍过 G1/G2；凭证仍 BLOCK |
| T12 | 并发批准只允许一个成功 | 服务端 pytest（线程/进程并发） | 两个并发 approve，恰好 1 成功 1 冲突，正式记忆 1 条 |
| T13 | 重放请求不会重复创建记忆 | 集成 | 同 nonce 二次请求 → 拒绝；记忆条数不变 |
| T14 | 网络超时后回读并收敛状态 | App 单测 | 超时保持 PENDING；重试前回读；服务端已 APPROVED 则本地收敛，不重复发写入 |
| T15 | 拒绝后的候选不会反复骚扰 | 服务端 + App | 同 `dedup_key` 二次提取不生成候选；仅实质变化才重新评估 |
| T16 | 数据库迁移与回滚正确 | `tests/db` + pytest | v7/v6 建表、索引、版本号正确；隔离副本回滚后可恢复，且**未删除任何历史记忆** |
| T17 | JME-6 原有检索与降级不受影响 | 全量回归 | `npm test`、`tsc --noEmit`、JME pytest 全绿；`memoryRetrievalService` / `memoryContextBuilder` / `chatEngine` 行为不变；三层降级（未启用/缺 Token/不可达）保持 |
| T18 | 历史凭证只读检查（S0 阶段，隔离副本） | 只读脚本 | 只输出 id + category + 计数，不输出原文；报告提交人工评审 |

补充：审计多次合法重试须逐条留痕（每次 `event_id` 唯一）、`error_code` 记录错误类别、不存凭证原文，作为 T12–T14 的共同断言。

**当前状态**：以上用例**全部未编写、未运行**；本任务未执行任何测试、构建或数据库操作，因此**没有测试报告、没有通过率、没有命令回显**。测试证据须在 S1–S5 实施后真实执行并留存。

---

## 9. 未完成事项

1. D1/D2 已定，但设备密钥登记方式、grant TTL（建议 120s）、`auto_save_enabled` 配置项命名仍需用户确认。
2. 历史候选/正式记忆是否含凭证：**未执行任何只读检查**；需在隔离副本上按 6.4 方案执行并人工评审处置。
3. 服务端 v6 迁移的 `ALTER TABLE ... DROP COLUMN` 兼容性（目标 SQLite 版本）与低版本重建表方案未验证。
4. `MigrationRunner` 是否补显式事务与 down 能力，尚未评审。
5. W3/W4/W7 运维入口「默认关闭」的具体开关形式（配置项 vs 路由禁用）未定。
6. 隐私说明文案未逐句审核；设置页 AUTO_SAVE 开关的二次确认交互未设计。
7. App v7 与服务端 v6 的实施顺序、备份策略、回滚演练（隔离副本）未执行。
8. 与 161 条未提交 A′ 候选的提交边界、是否先固化基线，仍待用户与 ChatGPT 决定。
9. JME-6 与 P0/P1 修复后的真机验收、T1.5–T1.8 真机验收仍未完成。

---

## 10. 后续建议

1. 先由用户与 ChatGPT 逐项审核第 6 节的授权模型（尤其 L2 设备密钥签名与单用户绑定方式）和 P0 关闭条件；审核通过前不进入代码实施。
2. 建议先固化当前 A′ 基线，再开 S1；避免未审核变更与任务 003 叠加。
3. S0 阶段在隔离副本上做历史凭证只读分类统计，形成不含量值的报告；处置动作单独申请批准。
4. 实施时按 S1 → S2 → S3 → S4 → S5 顺序，每阶段留存真实测试输出；S5 未通过不得开启 AUTO_SAVE。
5. 所有提交使用显式文件清单，禁止 `git add .`；不改模型/Provider/预算配置；不改凭证文件。
6. 凭证规则集版本化，App 与服务端共用同一组虚构夹具做一致性回归；定期评审漏报。
7. 未来 NAS 部署前，补 `device_registry` 撤销、每设备独立凭证与用户级确认，再做一次授权模型评审。

---

## 11. 实际报告保存路径

```
D:\JarvisAI\deliverables\reports\JarvisAI-P1-Task003A-Memory-Approval-Security-Revision-Report.md
```

本文件已真实生成。除此之外，本轮未修改任何业务代码、Python 文件、数据库、配置、历史记忆、凭证及 Git 状态；未执行任何测试或迁移；未开始任务 003 的代码开发。**等待用户与 ChatGPT 审核。**
