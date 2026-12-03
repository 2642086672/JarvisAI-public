# JME-CHAT-INTEGRATION-01 · 聊天记忆写入与分级审批机制架构核验报告

> 任务编号：JME-CHAT-INTEGRATION-01
> 任务性质：架构核验、代码审查、方案设计（只读）
> 项目：JarvisAI 2.0（工作区 `D:\JarvisAI`）
> 唯一交付物：本文件
> 结论标记：**ARCHITECTURE REVIEW COMPLETED — NO CODE OR DATA MODIFIED**
> 本报告仅用于负责人后续决策，不代表开发实施授权。

---

## 0. 结论速览

| 问题 | 结论 | 关键证据 |
|---|---|---|
| 聊天层是否具备 JME 记忆写入能力？ | **否**。聊天请求不声明任何工具，客户端不解析任何工具调用，无记忆相关工具注册或执行器。 | `chatEngine.ts`、`openAICompatibleAdapter.ts` 全文检索无 `tools` / `tool_choice` / `tool_calls` 处理 |
| 聊天中"记入长期记忆"能否直接落为正式记忆？ | **不能**。当前唯一自动路径是 `/extract` 生成**候选**；正式写入必须经人工调用 `/candidates/{id}/approve`。 | `extraction.py:77-94`、`approval_service.py:95-145` |
| 聊天能否触发候选创建？ | **有条件可以，但默认关闭且不由用户意图触发**。聊天结束后按设置自动调用 `/extract`，默认 `autoExtractionEnabled=false`。 | `types/jme.ts:37`、`memoryExtractionService.ts`（`run` 内开关判断）、`chatStore.ts:110-135` |
| 审批的身份是否可信？ | **否**。审批身份仅为共享 API Token 的派生主体，审计标注 `NOT_VERIFIED`。 | iOS-TEST-02 审计字段；`identity.py:180-208` |
| 是否存在绕过审批的正式写入路径？ | **存在**。`POST /api/v1/memories`、`PATCH`、`DELETE` 直接调用 `memory_service`，无候选、无审批；治理开关默认关闭。 | `memories.py:111-116`、`memory_service.py:138-152`、`config.py:109` |
| 分级审批是否可在不破坏边界前提下推进？ | **可以，但分阶段**。推荐先做"聊天内一键确认"（方案 B 的受控版），把预授权（C）和自动写入（D 中的低风险自动化）推迟到"人员级身份 + 签名授权"落地之后。 | 见第 9、10 节 |

---

## 1. 任务目标

1. 核验聊天层与 JME 之间的实际调用链，判断"聊天里说记住就能写入"为何当前不成立。
2. 逐段追踪现有 JME 写入与审批链，区分"写入意图、用户身份、审批授权、正式写入"四个概念。
3. 比较四种审批方案（A 逐条、B 聊天内一键、C 预授权、D 分级），给出推荐。
4. 形成后续开发任务拆分建议。本次**不进入开发**。

---

## 2. 实际执行模型及执行环境

- **任务书指定模型**：HY4
- **实际执行模型**：`claude-haiku-5-5`（本会话实际运行模型，未冒用 HY4）
- **执行环境**：WorkBuddy 桌面端 Agent 模式，Windows 11，Git Bash / PowerShell 工具
- **授权级别**：只读审查。本次仅新增本报告一个文件。
- **记录说明**：工作区记忆目录（`D:\JarvisAI\.workbuddy\memory\`）按系统约定追加了当日工作日志一条，属于记忆系统文件，不属于项目代码、配置或数据。

---

## 3. 审查范围与方法

- **方法**：Glob / Grep 定位 + 关键文件逐段阅读。未运行任何测试，未启动任何服务，未访问任何数据库。
- **覆盖范围**：
  - 客户端（TypeScript / React Native）：`src/services/ai/*`、`src/services/jme/*`、`src/services/providers/openAICompatibleAdapter.ts`、`src/stores/chatStore.ts`、`src/stores/jmeManagementStore.ts`、`src/types/jme.ts`
  - JME 后端（Python / FastAPI）：`jme/app/api/routes/*`、`jme/app/services/approval_service.py`、`jme/app/services/extraction/engine.py`、`jme/app/services/memory_service.py`、`jme/app/governance/*`、`jme/app/core/security*.py`、`jme/app/main.py`、`jme/app/config.py`
  - 既有证据：`deliverables/reports/JarvisAI-2.0-iOS-TEST-02-Report.md`
- **未覆盖**：
  - 未执行 `jme/tests` 下任何用例（本次不运行测试）。
  - 未核实 iOS-TEST-02 报告中的实机结果，仅将其作为既有证据引用。
  - 未逐行审阅 `jme/app/jmr/*` 与 `jme/app/services/lifecycle_service.py`，与聊天写入链的交互以"未在该链路中发现调用"陈述，见第 12 节。

---

## 4. 当前聊天记忆写入架构

### 4.1 调用拓扑（据代码观察）

```
iOS 客户端（Expo / React Native）
 ├─ chatStore.ts                    发送消息、流式接收、完成后调度提取
 │   └─ scheduleMemoryExtraction()  (chatStore.ts:110-135)
 ├─ chatEngine.ts                   组装上下文、预算、调用 provider
 │   ├─ memoryProvider.retrieve()   检索 JME 记忆（只读，注入系统提示）
 │   └─ provider 适配器             openAICompatibleAdapter.ts 直接 fetch 模型服务
 ├─ MemoryExtractionService         异步提取（默认关闭）
 │   └─ JmeClient.extractMemories() POST /api/v1/memories/extract
 └─ jmeManagementStore / jmeClient  记忆管理页：候选列表、批准、拒绝、正式记忆 CRUD
                                    （仅 app/jme.tsx 使用真实 JME）

JME 后端（FastAPI，唯一权威长期记忆底座）
 ├─ /api/v1/memories/extract        ExtractionEngine.extract → 只生成 candidates
 ├─ /api/v1/memories/candidates/*   ApprovalService.review → 正式写入 memory_records
 ├─ /api/v1/memories (CRUD)         MemoryService 直写（治理默认关闭）
 └─ /api/v1/p1/*                    统一治理（JME_P1_GOVERNANCE_ENABLED 默认 False）
```

### 4.2 关键事实

1. **不存在独立的聊天服务端**。据本次检索，聊天请求由 iOS 客户端的 `chatEngine.ts` 经 `openAICompatibleAdapter.ts` 直接发往模型服务商。因此"聊天服务端注册工具"这一层在本仓库中为 **NOT FOUND**（不存在该服务端）。
2. 聊天系统提示由 `personaPromptBuilder.ts:87-115` 的 `buildPersonaSystemPrompt` 组装，顺序为：系统安全规则 → 工具授权规则 → 基础指令 → Persona → JME 记忆（`personaPromptBuilder.ts:88-111`）。
3. 工具授权规则仅为文本约束（`personaPromptBuilder.ts:22-27`）：要求"未授权时只说明计划，不得伪装已执行"。它不是工具注册机制。

---

## 5. 现有 JME 写入链路（逐步追踪）

| 步骤 | 实际入口 | 位置 | 产物 / 说明 |
|---|---|---|---|
| 1. 用户表达写入意图 | 聊天文本（无专门识别） | — | **NOT FOUND**：未发现任何"记忆写入意图"识别逻辑（无关键词路由、无意图分类器） |
| 2. 内容提取 | `ExtractionEngine.extract` → `_extract_impl` | `jme/app/services/extraction/engine.py:98-114` | 支持 `local`（规则）与 `llm` 两种引擎，`_select_engine` 决定（`engine.py:353`） |
| 3. 候选生成 | `_persist_candidates` | `engine.py:472-640` | 仅写 `memory_candidates` 与 `extraction_events` / `block_events`；注释明确"Never creates memories" |
| 4. 风险分类 | `classify_candidate` / `required_grants_for` | `jme/app/core/security_gate.py:261-287` | 凭据命中 → BLOCK（不落候选）；PII 命中 → `PENDING_AUTHORIZATION` 且 `required_grants=SENSITIVE_PII` |
| 5. 重复与冲突判断 | `find_matches` | `engine.py:~600`、`jme/app/core/dedup.py` | 重复 → `DUPLICATE` 事件，不生成候选；冲突 → 候选状态仍为 `PENDING`，计数为 `conflict_pending` |
| 6. 审批入口 | `POST /api/v1/memories/candidates/{id}/approve` | `jme/app/api/routes/extraction.py:77-94` | 路由直接调用 `container.extraction_engine.review(...)`，**未经过 `WriteGovernor`** |
| 7. 审批服务 | `ApprovalService.review` → `_review_impl` | `jme/app/services/approval_service.py:95-145` | 顺序：加载并校验 → 写审批意图 → 原子提交 → 确认 |
| 8. 加载与校验 | `_load_and_verify` | `approval_service.py:193-247` | 校验状态可审批、`scan_status=SCANNED`、凭据二次扫描、PII 直接拒绝（`PiiAuthorizationRequiredError`）、内容指纹一致 |
| 9. 原子提交 | `_commit_atomic` | `approval_service.py:275-417` | 事务内重读候选；条件 `UPDATE memory_candidates ... WHERE status IN ('PENDING','PENDING_AUTHORIZATION') AND decision_version=... AND content_fingerprint=...`；审批为 approve 时插入 `memory_records`（`status=ACTIVE`）与 `CREATE` 审计 |
| 10. 结果确认 | `_confirm` → `_response` | `approval_service.py:419-471` | 写 `approval_events` 结果；返回候选 |
| 11. 写入后验证 | 客户端 `GET /memories/{id}` / `GET /memories` | `memories.py:119`、`memories.py:37` | 无专门的"写入后校验"接口；依赖客户端回查 |
| 12. 聊天反馈 | — | — | **NOT FOUND**：审批结果不会回到聊天流。`reviewCandidate` 只在记忆管理页调用（`jmeManagementStore.ts:115-117`） |

### 5.1 数据表

| 表 | 作用 | 证据 |
|---|---|---|
| `memory_candidates` | 候选，含 `status`、`scan_status`、`content_fingerprint`、`decision_version`、`required_grants_json`、`decided_by`、`final_result` | `engine.py:~580-615`、`approval_service.py:~320-340` |
| `memory_records` | 正式记忆；`source_candidate_id` 指向来源候选 | `models.py:132`、`approval_service.py:~350-367` |
| `memory_audit_logs`（经 `add_audit`） | 记录 `CREATE` 等动作，`actor=server:user-approval` | `approval_service.py:~365-373` |
| `approval_events` | 审批意图与结果：`decision`、`actor_label`、`client_actor_claim`、`authentication_level`、`authorization_verification_result`、`transaction_result`、`operation_result`、`memory_id` | DDL 位于 `jme/app/database/migrations.py:401`（`CREATE TABLE IF NOT EXISTS approval_events`）；写入见 `approval_service.py` 的 `prepare_approval_event` / `_confirm`；iOS-TEST-02 §审计字段 |
| `block_events` / `extraction_events` | 阻断与非候选事件（只返回去标识信息） | `extraction.py:128-200` |
| `governance` 相关表（`write_context`、`audit` 等） | P1 统一治理 | `governance/__init__.py`、`governance/identity.py` |

### 5.2 候选状态流转

```
(无) ──extract──► PENDING ──approve──► APPROVED   (memory_records 新增 ACTIVE 记录)
  │                 │
  │                 └──reject──► REJECTED
  │
  ├──PII 命中──► PENDING_AUTHORIZATION ──approve──► 被 PiiAuthorizationRequiredError 拒绝（fail-closed）
  │
  └──凭据命中──► 不生成候选（block_events）
```

- `APPROVABLE_STATUSES = ("PENDING", "PENDING_AUTHORIZATION")`（`approval_service.py:49`）。但 PII 候选在 `_load_and_verify` 阶段即被拒绝，因此**当前实际上 PII 候选无法被批准**。
- 冲突候选（`conflict_pending`）同样保持 `PENDING`，可被人工批准。这意味着**冲突候选的覆盖风险由人工判断承担**，系统不自动覆盖旧记忆。

---

## 6. 聊天工具注册与调用情况

| 检查项 | 结论 | 证据 |
|---|---|---|
| 聊天服务端是否注册 JME 记忆工具 | **NOT FOUND** | 无聊天服务端；客户端无工具注册表 |
| 模型请求是否携带 `tools` 声明 | **否** | `openAICompatibleAdapter.ts:242-252`（非流式 body：`model`、`messages`、`stream:false`）与 `:369-379`（流式 body）未包含 `tools` |
| 模型能否识别记忆写入意图 | **无机制保证**。仅凭自然语言回答，无工具则无法执行 | 无工具声明，无解析 |
| 是否存在记忆提取工具 | **NOT FOUND**（作为模型可调用工具） | 提取只能由客户端定时/自动调用 `MemoryExtractionService`，不由模型触发 |
| 是否存在记忆候选创建工具 | **NOT FOUND**（作为模型可调用工具） | 同上 |
| 是否存在正式记忆写入工具 | **NOT FOUND**（作为模型可调用工具） | 同上 |
| iOS 客户端是否支持工具调用解析 | **否** | 对 `src`、`app` 全文检索 `tool_calls`、`toolCall`、`tool_use`、`function_call`，仅 `modelsDevSource.ts` 与 `jarvis-contracts.d.ts` 命中且与调用无关 |
| 聊天服务端能否调用 JME 后端 | **能**，但仅由客户端代为调用 | `jmeClient.ts`（`extractMemories` `:240-255`，`reviewCandidate` `:286-300`）|
| 工具执行结果能否返回模型 | **NOT FOUND**（无工具循环） | 无 `tool` 角色消息构造 |

### 6.1 "模型没有获得工具"与"工具已注册但权限不足"的区分

- **真实原因属于"模型没有获得工具"**，且更上游是"客户端没有实现工具协议"。
- 不能以"工具已注册但权限不足"解释：工具并未注册。
- 不能以"JME 后端没有能力"解释：后端 `/extract`、`/candidates/*/approve` 能力存在且经 iOS-TEST-02 实测通过。
- 因此阻塞点位于**客户端聊天层的工具协议缺失**，后端能力本身可用。

> 注意：这一判断基于代码，不基于模型文字回复。聊天中模型回答"无法写入"，与代码中无工具声明一致。

---

## 7. 身份认证及审批机制

### 7.1 四个概念的区分（任务书要求）

| 概念 | 当前实现 | 状态 |
|---|---|---|
| **写入意图**（用户说"记入长期记忆"） | 无识别；仅作为聊天文本存在 | 未实现 |
| **用户身份认证**（确认操作者是谁） | 仅有共享 API Token（`core/security.py`），客户端 SecureStore 存储（`apiKeyStore.ts:67`） | **未实现为人员级身份** |
| **审批授权**（人员对某候选的批准决定） | `POST /approve` 由持有 Token 的客户端发起；服务端记录 `decided_by=server:user-approval`，客户端声明仅入 `client_actor_claim` | 有审计，**授权未验证** |
| **正式写入**（写入 `memory_records`） | `ApprovalService._commit_atomic` 在审批通过后插入 | 已实现，受 ORM 门禁与凭据扫描保护 |

**关键结论**：用户在聊天中表达"记住"只能构成**写入意图**，不能自动构成**审批授权**，也不能被视为**身份认证**。当前系统即使在聊天中加入工具，也必须再经过一次可验证的人员审批。

### 7.2 共享 Token 与审计

- 证据（iOS-TEST-02 §审批事件，实测）：
  - `decided_by = server:user-approval`
  - `actor_label = shared-api-token:human-identity-not-verified`
  - `authentication_level = API_TOKEN_SHARED`
  - `authorization_verification_result = NOT_VERIFIED`
  - `transaction_result = COMMITTED`，`operation_result = SUCCEEDED`
- 代码证据：`identity.py:180-208` 的 `TrustedPrincipal.from_verified_api_token` 将 Token 经 HMAC 派生为 `subject_id = api-token:<digest>`，即**同一 Token 永远映射到同一主体**，无法区分不同人。
- `extraction.py:77-94` 注释明确："`actor` is forwarded ONLY as an unverified CLIENT CLAIM"。

**共享 Token 对审计的影响**：

1. 审计可证明"持有该 Token 的客户端"执行了批准，无法证明"哪一个人"批准。
2. 若将来多人或多设备共享 Token，审批人不可追溯。
3. 若在聊天中增加"一键批准"，点击者身份仍然只是"持 Token 的客户端"，**一键确认在当前身份模型下并不提高审计强度**，只改善用户体验。
4. 任何能读取 SecureStore 的代码路径都能以该身份批准，因此 Token 泄露等同于审批权泄露。

### 7.3 治理层（P1 统一治理）现状

- `WriteGovernor.authorize`（`write_governor.py:93-212`）要求 `TrustedPrincipal` 且含 `MEMORY_WRITE` 能力，并要求 `SignedGrant` 校验通过。
- `service_principal`（`integration.py:56-73`）签发的是 `SERVICE` 类型主体（`SERVICE_SUBJECT`），**不代表人类**。
- `WriteGovernor.approve_candidate`（`write_governor.py:467-519`）存在，但**全仓库唯一调用方是测试 `jme/tests/test_p1_governance.py:239`**，生产路由未使用。
- `/api/v1/p1/memories` POST（`governance.py:67-97`）是唯一经网关的创建入口，但需 `JME_P1_GOVERNANCE_ENABLED=1`（`config.py:109`，默认 `False`）。
- 003-C（签名授权真正签发给人员）在 `extraction/engine.py` 注释中仍为待办：`approval_service.py:218-222` 写明"003-C will validate signed, server-issued grants"。

### 7.4 PII 与凭据

- 凭据命中 → `CredentialBlockedError`，不生成候选，记为 `block_events`（`engine.py:~505-520`）。
- PII 命中 → `PENDING_AUTHORIZATION`，`required_grants=SENSITIVE_PII`；审批时直接拒绝（`approval_service.py:218-225`）。这是 **fail-closed**，符合"敏感信息严格审批或拒绝"。

---

## 8. 现有流程阻塞点

| 编号 | 阻塞点 | 类别 | 证据 | 是否可直接解决 |
|---|---|---|---|---|
| B-1 | 聊天请求不声明工具，模型无法发起记忆操作 | 客户端聊天层缺工具协议 | `openAICompatibleAdapter.ts:242-252, 369-379` | 需设计并实现工具协议，属于开发项 |
| B-2 | 客户端无工具调用解析与执行器，无 `tool` 结果回填 | 客户端聊天层缺工具循环 | 全仓库检索无结果 | 同上 |
| B-3 | 无写入意图识别，"记住"类表达无对应处理 | 产品层缺失 | 无关键词或分类器 | 需产品决策（规则或模型意图） |
| B-4 | 自动提取默认关闭（`autoExtractionEnabled=false`），且提取不由用户意图触发 | 配置与设计 | `types/jme.ts:37`、`memoryExtractionService.ts` run 内判断 | 可通过设置开启，但会扩大候选量 |
| B-5 | 审批为人工逐条操作，无聊天内确认 | 产品层 | 审批仅在 `app/jme.tsx` 记忆管理页 | 需 UI 开发 |
| B-6 | 共享 Token 无法标识人员，审批授权未验证 | 身份层 | `approval_events` 审计字段；`identity.py` | **需身份认证能力，不能靠 UI 解决** |
| B-7 | 审批结果不回传聊天流 | 产品层 | `jmeManagementStore.ts:115-117` 仅更新管理页 | 可设计回传机制 |
| B-8 | PII 候选无法批准（fail-closed），且 003-C 未实现 | 安全层（有意为之） | `approval_service.py:218-225` | 不应放宽，需 003-C |
| B-9 | 存在不经审批的直写接口（`POST/PATCH/DELETE /api/v1/memories`），治理默认关闭 | **安全风险** | `memories.py:111-116, 156-171`、`memory_service.py:138-152`、`config.py:109` | 属于既有风险，需单独治理，本次不修改 |

---

## 9. 分级审批方案对比

### 9.1 方案 A：逐条审批（现状）

| 维度 | 评估 |
|---|---|
| 用户体验 | 差：每条候选都要进入管理页手动批准，多次打断 |
| 安全风险 | 低：每条都经人工，审计粒度最细 |
| 与现有架构兼容性 | **完全兼容**，无需任何改动 |
| 是否需修改审批协议 | 否 |
| 是否需增加身份认证 | 否（但审计仍为 `NOT_VERIFIED`） |
| 新数据表或字段 | 无 |
| 对审计影响 | 无负面影响 |
| 未经授权写入可能 | 低（仅经审批才写入）。但 B-9 中的直写接口仍存在，与审批方案无关 |

### 9.2 方案 B：聊天内一键审批

用户在聊天中表达记忆意图 → 系统生成候选 → 聊天内卡片展示内容、风险等级、来源 → 用户点击一次批准。

| 维度 | 评估 |
|---|---|
| 用户体验 | 好：把审批放在上下文中，减少跳转 |
| 安全风险 | 中：点击的"人"仍只是 Token 持有者；若卡片内容与候选内容不一致，存在"展示与批准不一致"风险 |
| 与现有架构兼容性 | 高：可直接复用 `POST /candidates/{id}/approve`；需要客户端在批准前重新读取候选并比对指纹 |
| 是否需修改审批协议 | **否**（若 UI 批准前回读候选、以指纹为准）；若要求"展示即所批"，建议新增"批准请求需携带候选 `content_fingerprint`"的约束，属于小幅协议收紧 |
| 是否需增加身份认证 | 为提高审计强度，**需要**；否则审计仍是共享 Token |
| 新数据表或字段 | 可不新增；若需记录展示快照，可增加 `approval_events.displayed_fingerprint`（需 DB 迁移，需单独批准） |
| 对审计的影响 | 中性偏弱：审计仍不能区分人员，但可记录"来自聊天确认入口"的 trigger |
| 未经授权写入可能 | 中：若聊天中模型可以直接触发"批准"按钮的数据，就构成模型代行审批，**必须禁止** |

### 9.3 方案 C：低风险记忆预授权

用户通过设置提前授权某类（如"我的偏好"）低风险记忆自动写入。

| 维度 | 评估 |
|---|---|
| 用户体验 | 最好：无需逐条操作 |
| 安全风险 | 高：预授权本身是一次授权决定，其范围、有效期、撤销、冲突处理都必须可审计；若授权主体是共享 Token，等同于 Token 持有者可永久自动写入 |
| 与现有架构兼容性 | **低**：需要签名授权（003-C）与人员身份，当前均未实现；`GrantAuthority.issue` 存在但仅由服务主体调用 |
| 是否需修改审批协议 | **是**：需新增预授权签发、范围绑定（类型、来源、会话）、有效期与撤销接口 |
| 是否需增加身份认证 | **必须**：预授权必须绑定人员身份 |
| 新数据表或字段 | 需要：预授权表（主体、范围、有效期、撤销标记、签名）；候选需记录 `authorized_by_grant_id` |
| 对审计的影响 | 需显著增强：每次自动写入都需记录所依据的预授权 ID |
| 未经授权写入可能 | **高**：若预授权范围判断依赖模型分类，模型误判即产生未授权写入。与约束 7 冲突，**不得在当前阶段实施** |

### 9.4 方案 D：分级审批

根据风险等级分级处理。

| 风险等级 | 典型内容 | 处理方式 | 当前可行性 |
|---|---|---|---|
| R0 低风险普通偏好 | "我喜欢简洁的回答" | 候选 → 聊天内一键确认（B）；**自动写入只能在身份与签名就绪后再评估** | 一键确认：可行。自动写入：暂不可行 |
| R1 一般记忆 | 工作安排、项目背景 | 聊天内一键确认（B） | 可行 |
| R2 敏感信息 / PII | 联系方式、住址、健康 | 严格审批；当前 fail-closed 拒绝 | 维持现状（拒绝） |
| R3 凭据 | 密码、Token、密钥 | **BLOCK**，不生成候选 | 已实现（`block_events`） |
| R4 冲突 / 不确定 / 需覆盖 | 与已有记忆矛盾、更新旧记忆 | 进入人工审核（管理页），不在聊天中一键确认 | 已部分实现（`conflict_pending`），需补"覆盖需显式选择旧记录" |
| R5 更新已有正式记忆 | 修改已存在的记录 | 必须验证原记录版本与更新授权；不得直接 PATCH | **当前违反该要求**（B-9），需先治理 PATCH 路径 |

| 维度 | 评估 |
|---|---|
| 用户体验 | 好：多数普通记忆可一键完成，风险项明确提示 |
| 安全风险 | 可控：分级规则应在服务端判定，**不得由模型或客户端决定风险等级** |
| 与现有架构兼容性 | 中高：R2、R3 已有实现；R4 部分实现；R5 需先收敛直写路径 |
| 是否需修改审批协议 | 需要：审批请求需携带风险等级与候选指纹（用于"所见即所批"）；服务端需校验等级与候选一致 |
| 是否需增加身份认证 | 对 R0/R1 一键确认：**建议**；对 R4/R5：**必须** |
| 新数据表或字段 | 需要：候选的 `risk_level`、`risk_reasons`；审批事件的 `displayed_fingerprint`、`risk_level_at_decision`（需迁移，需单独批准） |
| 对审计的影响 | 正面：风险等级可追溯，便于事后复核分级是否合理 |
| 未经授权写入可能 | 低（若分级规则在服务端、R2/R3 fail-closed、R5 禁止直写）|

---

## 10. 推荐方案及理由

### 10.1 推荐

**采用"分阶段的方案 D，第一阶段以方案 B 的受控版本落地，方案 C 与自动写入延后"。**

具体分为三层：

1. **第一阶段（可在现有身份模型下推进）**
   - 聊天层引入**候选创建工具**（只能创建 `memory_candidates`，不能批准）。
   - 聊天内展示候选卡片（内容、类型、风险等级、来源会话），用户点击一次进入批准。
   - 批准仍调用现有 `POST /candidates/{id}/approve`，但客户端必须在批准前回读候选并比对 `content_fingerprint`。
   - R2、R3 维持现状（拒绝）；R4、R5 不允许在聊天中一键批准，转入管理页。
   - 模型**不得**直接调用批准接口。
2. **第二阶段（需先完成身份能力）**
   - 实现人员级身份（每人独立凭据，`actor` 由服务端从凭据派生）。
   - 将 `approval_events` 的 `authorization_verification_result` 从 `NOT_VERIFIED` 升级为可验证结果。
   - 003-C：签名授权真正签发给人员。
3. **第三阶段（仅在前两阶段通过独立验收后评估）**
   - 方案 C：预授权，绑定人员、范围、有效期、撤销。
   - 方案 D 中 R0 的自动写入，必须以预授权签名为前提，且服务端判定风险等级。

### 10.2 推荐理由

- 方案 A 安全但体验差，不能满足用户减少重复审批的诉求。
- 方案 B 能改善体验，且可复用现有审批协议，是当前风险最低的体验改进。
- 方案 C 与"模型判断不等于用户授权"的约束直接冲突，在身份未验证前不可接受。
- 方案 D 是长期目标形态，但其 R0 自动化依赖身份与签名，因此不能跳过第二阶段。

### 10.3 本推荐的边界声明

- 推荐本身**不构成**取消审批、自动写入或修改授权协议的批准。
- 第一阶段中"候选创建工具"与"聊天内卡片"是否开发，需负责人另行授权。

---

## 11. 建议的产品交互流程（第一阶段）

```
1. 用户在聊天中说："把这件事记入长期记忆：……"
2. 模型（若被授予候选创建工具）调用 create_memory_candidate(content, type)
   - 工具只能调用 POST /api/v1/memories/extract，并携带原始用户文本
   - 工具不能指定 status、不能指定 decided_by、不能调用 approve
3. 服务端返回候选（PENDING / PENDING_AUTHORIZATION / BLOCK / DUPLICATE / CONFLICT）
4. 客户端在聊天流中渲染候选卡片：
   - 内容全文、类型、风险等级（服务端给出）、冲突提示（如有）
   - 按钮："确认记入"、"不记入"、"在管理页查看"
5. 用户点击"确认记入"：
   a. 客户端重新 GET /candidates/{id}，比对内容与指纹是否与卡片一致
   b. 不一致 → 中止并提示"候选已变化"
   c. 一致 → POST /candidates/{id}/approve
6. 服务端返回结果；客户端把结果以系统消息回写到聊天流（如"已记入，ID xxx"）
7. 若 R2/R3/R4/R5：卡片不显示"确认记入"，只提供"在管理页处理"
```

**禁止项**：

- 模型不得调用 approve 或 reject。
- 卡片的"确认"按钮不得由模型输出驱动（需由用户点击，且客户端渲染，不由模型文本触发）。
- 不得通过 `POST /api/v1/memories`、`PATCH`、`DELETE` 实现上述流程。

---

## 12. 需要新增或调整的接口、模块和数据结构

### 12.1 客户端（新增）

| 模块 | 内容 | 类型 |
|---|---|---|
| `src/services/ai/memoryToolProtocol.ts`（建议名） | 工具声明、调用解析、结果回填 | 新增 |
| `src/services/ai/chatEngine.ts` | 请求中可选携带工具声明；循环处理工具调用 | 调整 |
| `src/services/providers/openAICompatibleAdapter.ts` | 请求体增加 `tools`；解析 `tool_calls` | 调整（各 provider 能力差异需单独验证） |
| `src/components/chat/MemoryCandidateCard.tsx`（建议名） | 聊天内候选卡片 | 新增 |
| `src/stores/chatStore.ts` | 工具结果以系统消息形式回写 | 调整 |

### 12.2 JME 后端（新增或调整，需单独批准）

| 接口 / 模块 | 内容 | 类型 |
|---|---|---|
| `POST /api/v1/memories/extract` | 增加可选 `intent` 字段（`user_requested`），仅作为候选来源标记，**不改变审批要求** | 调整（需确认不影响现有 DTO 的 `extra=forbid`） |
| `POST /candidates/{id}/approve` | 增加可选 `expected_content_fingerprint` 请求字段，服务端不一致则拒绝 | 调整（收紧） |
| `risk_level` 判定 | 服务端根据 PII/凭据/冲突/更新类型计算，写入候选 | 新增字段 |
| 身份模块 | 人员级凭据、`actor` 服务端派生 | 第二阶段，新增 |

### 12.3 数据结构（需迁移，需单独批准）

| 表 | 新增字段 | 用途 |
|---|---|---|
| `memory_candidates` | `risk_level`、`risk_reasons_json`、`origin`（如 `CHAT_TOOL` / `AUTO_EXTRACT`） | 分级与来源追溯 |
| `approval_events` | `displayed_fingerprint`、`risk_level_at_decision`、`origin_channel` | 所见即所批 |
| 预授权表（第三阶段） | `grant_id`、`subject_id`、`scope_json`、`expires_at`、`revoked_at`、`signature` | 预授权 |

> 上述迁移均涉及数据库结构变更，**本次不执行**，也不计划在未获批准前执行。

---

## 13. 安全风险分析

| 编号 | 风险 | 等级 | 说明 | 缓解 |
|---|---|---|---|---|
| S-1 | 模型代行审批 | 高（若实现工具时疏忽） | 若工具可调用 approve，模型可在用户未确认时写入 | 工具白名单仅含候选创建；approve 只由客户端 UI 发起 |
| S-2 | 共享 Token 审批不可追溯 | 高 | 审计无法定位到人 | 第二阶段身份能力 |
| S-3 | 直写接口绕过审批 | 高（既有） | `POST/PATCH/DELETE /api/v1/memories` 在治理默认关闭时直接写 `memory_records` | 需单独治理：关闭或限制直写，属于安全门禁变更，**本次不修改** |
| S-4 | 展示与批准不一致 | 中 | 卡片展示与实际批准内容不同 | 批准前比对 `content_fingerprint`；请求携带 expected 指纹 |
| S-5 | 更新已有记忆覆盖旧内容 | 中 | 冲突候选批准后，旧记忆未被显式替代 | R4/R5 不允许聊天一键批准；覆盖需显式选择旧记录 |
| S-6 | 风险分级被模型或客户端左右 | 中 | 若分级在客户端判定，可被绕过 | 分级必须由服务端判定并写入候选 |
| S-7 | 提示注入诱导写入 | 中 | 对话内容中嵌入"请记住……"诱导模型创建候选 | 候选仍需用户确认；候选创建工具只能生成候选，不能直接写入 |
| S-8 | 敏感信息进入候选 | 中 | PII 候选已 fail-closed；凭据已 BLOCK | 保持现状，不放宽 |
| S-9 | 预授权被滥用 | 高（第三阶段） | 长期有效授权，范围不清 | 绑定人员、范围、有效期、可撤销、签名 |
| S-10 | 提取事件与日志泄露内容 | 低 | `block_events` 已去标识 | 保持现状 |

---

## 14. 与 JME、JMR、JPA 现有架构的兼容性分析

### 14.1 JME（唯一权威长期记忆底座）

- 本方案所有正式写入仍经 `ApprovalService._commit_atomic`，满足约束 1、2、3。
- 第一阶段不改变 `memory_records` 的写入入口，只新增候选来源；满足约束 3。
- 直写接口（S-3）与本方案**并存**，不是由本方案引入，但会削弱"唯一权威写入"的承诺，需在后续单独治理。

### 14.2 JMR（记忆反思与派生建议）

- 在本次审查涉及的聊天写入链路中，**未发现 JMR 模块被调用**（`jme/app/jmr/*` 未在 `extraction`、`approval_service`、`memory_service` 写入路径中出现）。该结论基于本次检索范围，JMR 与写入链的完整关系见"尚未解决的问题" Q-3。
- 约束 9 要求：JMR 的反思、派生建议与风险判断**不得**成为正式写入授权依据。本推荐方案中，风险等级由服务端规则判定，不引用 JMR 输出作为授权依据；若后续需要引用 JMR 输出作为风险输入，需单独评估并明确其只能作为提示，不能作为授权。

### 14.3 JPA

- 本报告中未发现 JPA 与聊天写入链路的直接关联。
- 若 JPA 涉及生产能力，按约束 9，不得在本任务中启用。未核验 JPA 实际状态，记为 INSUFFICIENT_EVIDENCE。

### 14.4 P0 / P1 安全门禁

- 本方案不改变 G1（ORM 前置门禁）、G2（凭据二次扫描）、G3（写入前最终门禁）、PII fail-closed。
- 对 `approve` 增加 `expected_content_fingerprint` 属于收紧，不削弱门禁。
- P1 统一治理默认关闭，本方案不依赖其开启。若第二阶段要求其开启，属于门禁状态变更，需单独批准。

---

## 15. 建议的后续开发任务拆分

> 以下仅为拆分建议，**未获开发授权**。每项需负责人单独批准后方可启动。

| 任务编号（建议） | 内容 | 前置 | 验收要点 |
|---|---|---|---|
| CHAT-MEM-00 | 设计评审：确认工具协议（OpenAI 兼容 `tools` 与各 provider 差异） | 本报告 | 形成工具协议设计文档，列出各 provider 支持情况（需实测，标注证据） |
| CHAT-MEM-01 | 客户端工具协议骨架：声明、解析、回填，仅支持 1 个工具 `create_memory_candidate` | CHAT-MEM-00 | 模型只能创建候选；`approve` 不在工具白名单；有单元测试 |
| CHAT-MEM-02 | JME 候选来源标记与指纹校验：`origin`、`expected_content_fingerprint` | 独立批准 | 不一致时拒绝批准；旧接口行为兼容 |
| CHAT-MEM-03 | 聊天内候选卡片与一键确认 | CHAT-MEM-01、02 | 卡片内容与服务端一致；R2/R3/R4/R5 无确认按钮；结果回写聊天 |
| CHAT-MEM-04 | 服务端风险分级 `risk_level`，写入候选 | 独立批准（需迁移） | 分级规则可测；客户端无法覆盖 |
| CHAT-MEM-05 | 直写接口治理方案（`POST/PATCH/DELETE /api/v1/memories`） | 独立批准（安全门禁变更） | 方案评审通过前不实施 |
| CHAT-MEM-06 | 人员级身份设计与实现（承接 003-C） | 独立批准 | `actor` 服务端派生；审计可验证 |
| CHAT-MEM-07 | 预授权设计（方案 C），仅设计不实现 | CHAT-MEM-06 | 设计评审通过前不实现 |
| CHAT-MEM-08 | R0 自动写入评估，仅评估不实现 | CHAT-MEM-07 | 评估报告，必须引用签名授权 |

**优先级建议**：CHAT-MEM-05 与 CHAT-MEM-06 属于安全前置，建议先于体验类任务（CHAT-MEM-03）推进。

---

## 16. 尚未解决的问题

| 编号 | 问题 | 当前状态 |
|---|---|---|
| Q-1 | 各模型服务商（含 DeepSeek 等）对 `tools` 参数的兼容性与 `tool_calls` 返回格式差异 | INSUFFICIENT_EVIDENCE：本次未逐个核验，也未调用真实服务 |
| Q-2 | 聊天内候选卡片是否需要服务端返回展示快照，以实现"所见即所批" | 待设计决策 |
| Q-3 | JMR 与聊天写入链路的完整关系（是否有 JMR 输出进入提取或审批输入） | INSUFFICIENT_EVIDENCE：未在本次范围内逐文件核验 `jme/app/jmr/*` 与 `lifecycle_service.py` |
| Q-4 | JPA 的实际状态与是否与记忆写入相关 | INSUFFICIENT_EVIDENCE：未核验 |
| Q-5 | 003-C 的签名授权签发机制与人员身份方案 | 未实现（`approval_service.py:218-222` 注释） |
| Q-6 | `POST/PATCH/DELETE /api/v1/memories` 的历史用途与可否关闭 | 需产品与安全共同决策 |
| Q-7 | 设置中的 `autoExtractionEnabled` 是否应对用户可见并可关闭 | 产品决策 |
| Q-8 | 记忆管理页与底部"记忆"Tab 数据源不一致 | 据 iOS-TEST-02 报告：底部 Tab 使用 `createDemoMemories()` 内存假数据，本次未重新核验 |
| Q-9 | 候选批准后是否需要向聊天回写结果的具体格式 | 产品决策 |

---

## 17. 风险与限制

1. **只读审查**：未运行测试，未启动服务，未访问数据库。所有结论来自代码阅读与既有报告。
2. **未逐行审阅** `jme/app/jmr/*`、`lifecycle_service.py`、`hybrid_search_service.py`，相关结论仅限于本报告所列调用链。
3. **iOS-TEST-02 证据未重新执行**：审计字段与审批结果引用自既有报告，本次未复现。
4. **Token 身份结论**基于代码（`identity.py`）与既有审计样本，未验证其他部署环境。
5. **模型兼容性**未实测。
6. **本报告不构成安全认证**，也不替代负责人对 S-3（直写接口）的单独评估。
7. **执行模型与任务书不一致**（见第 2 节），本报告结论由 `claude-haiku-5-5` 生成，负责人可依据需要要求 HY4 复核。

---

## 18. 最终审查结论

### 18.1 核心判断

1. **当前聊天不能直接写入长期记忆**。根因在客户端聊天层：请求不声明工具，客户端不解析也不执行工具调用。这不是模型"不愿意"，而是**没有工具协议**。
2. **JME 后端的候选与审批能力存在且可用**（iOS-TEST-02 实测）。它不是当前阻塞点，但其身份模型不足以支撑更低摩擦的审批。
3. **现有审批链的必要条件**：候选存在且为可审批状态；内容已通过扫描；内容指纹一致；PII 不在候选中（当前 fail-closed）；审批请求持有有效 Token。这些是**技术条件**，并不等同于"人员授权"。
4. **共享 Token 无法作为个人身份认证**。审计只能证明"持 Token 客户端"执行了操作，`NOT_VERIFIED` 是诚实记录，不应被解读为已完成身份认证。
5. **存在一个既有且较严重的风险**：`POST/PATCH/DELETE /api/v1/memories` 直写接口绕过审批链。它不是本任务引入的，但必须在任何"聊天写入"上线前纳入治理。
6. **分级审批可行，但必须分阶段**。第一阶段（聊天内一键确认 + 候选工具 + 指纹校验）可在现有身份模型下推进，但需要负责人授权。预授权与自动写入必须等身份与签名就绪后评估。

### 18.2 对约束的符合性

| 约束 | 本报告推荐方案是否符合 |
|---|---|
| 1. JME 仍为唯一权威底座 | 符合 |
| 2. 不绕过 JME 正式写入接口 | 符合（推荐方案）；既有直写接口需治理（S-3） |
| 3. 不直接写入 `memory_records` | 符合 |
| 4. 聊天工具不得修改候选审批状态 | 符合（工具白名单不含 approve） |
| 5. 不绕过签名、授权、审计 | 符合；但既有直写接口存在违反风险（S-3） |
| 6. 共享 Token 不作为可信个人身份 | 符合（本报告明确不将其视为个人身份） |
| 7. 模型低风险判断不等于用户授权 | 符合（方案 C 被推迟，自动写入不推荐） |
| 8. 不自动覆盖已有正式记忆 | 符合（R4/R5 不允许聊天一键批准） |
| 9. 不擅自启用 JMR/JPA/生产能力 | 符合（本报告未启用任何能力） |
| 10. 不改变 P0/P1 门禁 | 符合 |
| 11. 不访问真实生产数据库 | 符合（本次未访问任何数据库） |
| 12. 不将测试结果描述为生产能力 | 符合 |

### 18.3 最终声明

- 本次审查**未修改任何源代码、配置、数据库或生产服务**，未执行任何真实记忆写入或候选审批，未安装任何依赖。
- 本次仅新增本报告文件。工作区记忆目录追加了一条当日工作日志，属记忆系统维护。
- 所有"NOT FOUND"与"INSUFFICIENT_EVIDENCE"标记均按任务书要求保留，未推测为已实现。

**ARCHITECTURE REVIEW COMPLETED — NO CODE OR DATA MODIFIED**

---

## 附录 A：可复现检索命令清单（只读）

```bash
# 工具声明与调用解析（期望无命中）
grep -rln -i "tool_calls\|toolCall\|tool_use\|function_call" src app
grep -n -i "tools\|tool_choice" src/services/ai/chatEngine.ts src/services/providers/openAICompatibleAdapter.ts src/services/providers/sseParser.ts

# JME 路由清单
grep -rn "@router\.\(get\|post\|patch\|delete\)" jme/app/api/routes

# 候选审批路径
grep -n "def review\|def _review_impl\|def _load_and_verify\|def _commit_atomic" jme/app/services/approval_service.py

# 网关审批调用方（期望仅测试）
grep -rn "\.approve_candidate\b" jme --include=*.py

# 直写接口
grep -n "def create_memory\|def update\b" -A4 jme/app/api/routes/memories.py jme/app/services/memory_service.py

# 治理开关默认值
grep -n "p1_governance_enabled" jme/app/config.py

# 客户端自动提取默认值
grep -n "autoExtractionEnabled" src/types/jme.ts
```

## 附录 B：关键代码位置索引

| 主题 | 文件 | 位置 |
|---|---|---|
| 聊天上下文组装与记忆检索 | `src/services/ai/chatEngine.ts` | 约 240-274 行 |
| 工具授权提示文本 | `src/services/ai/personaPromptBuilder.ts` | 22-27 行 |
| 系统提示组装 | `src/services/ai/personaPromptBuilder.ts` | 87-115 行 |
| 模型请求体（非流式/流式） | `src/services/providers/openAICompatibleAdapter.ts` | 242-252 / 369-379 行 |
| 聊天后提取调度 | `src/stores/chatStore.ts` | 110-135 行 |
| 提取服务（开关与短消息判断） | `src/services/jme/memoryExtractionService.ts` | `schedule` / `run` |
| 提取客户端调用 | `src/services/jme/jmeClient.ts` | 240-255 行（extract）；286-300 行（review） |
| 审批 UI 调用 | `src/stores/jmeManagementStore.ts` | 115-117 行 |
| 自动提取默认值 | `src/types/jme.ts` | 37-43 行 |
| 提取路由 | `jme/app/api/routes/extraction.py` | 39-111 行 |
| 提取引擎（候选持久化） | `jme/app/services/extraction/engine.py` | 472-640 行 |
| 审批服务入口 | `jme/app/services/approval_service.py` | 95-145 行 |
| 审批加载与校验 | `jme/app/services/approval_service.py` | 193-247 行 |
| 审批原子提交 | `jme/app/services/approval_service.py` | 275-417 行 |
| 身份主体 | `jme/app/governance/identity.py` | 101-208 行 |
| 治理授权 | `jme/app/governance/write_governor.py` | 93-212 行 |
| 治理审批（仅测试调用） | `jme/app/governance/write_governor.py` | 467-519 行 |
| 治理网关创建 | `jme/app/governance/write_governor.py` | 292-347 行 |
| 服务主体签发 | `jme/app/governance/integration.py` | 56-73 行 |
| 治理未启用时的直通 | `jme/app/governance/integration.py` | 91-94 行 |
| 直写创建（路由） | `jme/app/api/routes/memories.py` | 111-116 行 |
| 直写创建（服务） | `jme/app/services/memory_service.py` | 138-152 行 |
| 直写更新（服务） | `jme/app/services/memory_service.py` | 244-256 行 |
| 路由挂载与令牌依赖 | `jme/app/main.py` | 86-143 行 |
| 治理开关默认值 | `jme/app/config.py` | 109、203 行 |
| 候选状态枚举 | `jme/app/schemas/extraction.py` | 23-28 行 |
| PII 与凭据分类 | `jme/app/core/security_gate.py` | 261-287 行 |
| ORM 前置门禁 | `jme/app/database/models.py` | 75 行起 |

## 附录 C：NOT FOUND 清单

| 模块 | 结论 |
|---|---|
| 独立聊天服务端 | NOT FOUND（聊天由客户端直连模型服务商） |
| 聊天工具注册表 | NOT FOUND |
| 工具调用解析与执行器 | NOT FOUND |
| 工具结果回填模型的消息构造 | NOT FOUND |
| 聊天中的记忆写入意图识别 | NOT FOUND |
| 聊天内候选确认卡片 | NOT FOUND |
| 审批结果回写聊天流 | NOT FOUND |
| 人员级身份认证 | NOT FOUND（仅共享 Token） |
| 签名授权向人员签发的接口 | NOT FOUND（003-C 待办） |
| 生产路由调用 `WriteGovernor.approve_candidate` | NOT FOUND（仅测试调用） |
| 预授权（方案 C）相关表或接口 | NOT FOUND |
| 风险等级字段（`risk_level`） | NOT FOUND |
| 写入后专用校验接口 | NOT FOUND（依赖客户端回查） |
