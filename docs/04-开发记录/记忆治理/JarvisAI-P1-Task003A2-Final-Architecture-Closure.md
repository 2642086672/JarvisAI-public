# JarvisAI P1 · 任务 003-A2 记忆授权体系最终架构收口报告

- 报告状态：**只读架构修订，未实施任何代码、数据库、配置或服务操作**
- 日期：2026-11-11
- 上游：`JarvisAI-P1-Task003-Memory-Decision-Approval-Plan.md`、`JarvisAI-P1-Task003A-Memory-Approval-Security-Revision-Report.md`、`JarvisAI-P1-Task003A1-Final-Security-Review.md`
- 既定决策（不得推翻）：**D1** AUTO_SAVE 首次上线默认关闭；**D2** 允许并要求修改 JME Python 服务端；**D3** 凭证永远 BLOCK，任何批准均不能放行；**D4** 用户与 ChatGPT 保留安全架构、实施和阶段验收决策权
- 本轮性质：只读。未开始 003-B，未实施任务 003 的任何代码或数据库变更。

> **全篇标注约定**：凡标注「【设计推演】」的内容均为基于现有代码的静态架构分析，**未经测试、构建、迁移、真机验证或安全实测**；本报告不声称任何安全能力已实现、不声称任何安全测试通过。

---

## 1. 本轮任务目标

基于 003-A1 报告，针对 ChatGPT 审查指出的六项问题做精确只读修订，不重新设计整个记忆授权系统：

| 编号 | 问题 | 本轮产出章节 |
| --- | --- | --- |
| P0-1 | 设备授权与降级档安全边界 | §4 |
| P0-2 | 审计主体与授权语义 | §5 |
| P0-3 | BLOCK 事件与聊天气泡关联 | §6 |
| P1-1 | 历史正式记忆安全审计 | §7 |
| P1-2 | HMAC 密钥生命周期 | §8 |
| P1-3 | 统一出站保护与候选状态机 | §9、§10 |

并输出：与 003-A1 的差异、修订后的完整数据库与接口设计、安全测试矩阵、未解决风险、分阶段实施顺序、是否具备进入 003-B 的条件。

---

## 2. 实际检查的文件与范围 / 执行内容

### 2.1 本轮只读复核清单

| 层 | 文件 | 复核点 |
| --- | --- | --- |
| Expo 配置 | `app.json:1-30` | `plugins` 仅 `expo-router`、`expo-sqlite`；**无 `expo-secure-store` config plugin**；`ios.config` 仅 `usesNonExemptEncryption`，**无 `NSFaceIDUsageDescription`** |
| 依赖定义 | `package.json:15-35` | 有 `expo-secure-store ~58.0.2`、`expo-crypto ~58.0.7`、`@noble/hashes 2.4.0`；无生物识别/非对称签名/原生密钥库依赖 |
| 类型定义 | `node_modules/expo-secure-store/build/SecureStore.d.ts:58-90,122-166` | `requireAuthentication` 在 Expo Go 生物可用时不支持（缺 `NSFaceIDUsageDescription`）；键值存储，非 Secure Enclave |
| 类型定义 | `node_modules/expo-crypto/build/Crypto.d.ts:13-84` | 仅随机数 / 摘要 / UUID，无密钥对生成与签名 |
| App 安全存储 | `src/services/security/apiKeyStore.ts:16-21,67-119` | 抽象只有 3 个方法，未传任何生物/Keychain 选项 |
| 出站路径 | `src/services/ai/chatEngine.ts:255-265,316` | 主聊天走 `adapter.streamChatCompletion`；记忆上下文注入 system prompt |
| 出站路径 | `src/services/providers/openAICompatibleAdapter.ts:17-21,186,202,333,470` | `AdapterMessage` 仅 `role + content: string`；存在 `chatCompletion`（非流式）与 `streamChatCompletion`（流式）两个出口 |
| 出站路径 | `src/services/providers/providerConnectionTester.ts:195` | 连接测试调用 `adapter.chatCompletion`，**携带消息体**，是第二个推理类出站口 |
| 出站路径 | `src/services/providers/streamFetch.ts:16-34` | `expo/fetch` 优先、全局 fetch 回退；是统一网络出口的候选位置 |
| 备用模型 | `src/services/ai/modelSelection.ts:24-70` | `tryUseModel` 在 preferred 不可用时选其他 enabled model；不新增出站通道 |
| 重试 | `src/stores/chatStore.ts:797,915` | `regenerateMessage` / 重试重走 chatEngine → adapter |
| 上下文组装 | `src/services/ai/contextBuilder.ts:52-95` | `messages` = system prompt + 选定历史 + 当前消息 |
| 消息模型 | `src/types/chat.ts:10-21` | `ChatMessage` 仅 `content: string`，**无多模态附件字段** |
| BLOCK 标识 | `src/stores/chatStore.ts:318-330,477-481`、`src/services/jme/memoryExtractionService.ts:92-103` | `assistantMessage.id = createId('msg')`，`dedupeKey = assistantMessage.id`；`run()` 只传 `conversation + conversationId + mode`，**未传 message_id / turn_id** |
| 服务端 schema | `jme/app/schemas/extraction.py:24-56` | `ExtractRequest` 无 `message_id/turn_id`；`ExtractResponse` 无 `block_events` |
| 服务端表 | `jme/app/database/migrations.py:42-90,171-195,219-320` | `system_settings`、`memory_records`、`memory_audit_logs`、`memory_candidates`、v5 六张生命周期表及其文本列 |
| 服务端 ORM | `jme/app/database/models.py:74-105` | `MemoryCandidate` 无 hash/version/scan 列；`MemoryAuditLog` 只有 `actor` 字符串 |
| 审计写入 | `jme/app/services/memory_service.py:124-166`、`jme/app/services/extraction/engine.py:274,384` | `actor` 曾写入 `"extraction"` 与客户端传入值，不是真实用户身份 |
| 密钥生成反例 | `jme/app/config.py:129-145` | `_load_token` 在缺失时**生成并继续运行**；HMAC 密钥严禁沿用此模式 |
| 普通 SHA256 | `jme/app/services/initial_import.py:4,19,55-56,82,90` | `content_hash()` 普通 SHA256 用于 `known_hashes` 去重与 `metadata_json.content_hash` |
| 导入去重 | `jme/app/services/migration_service.py:14,253,308,356,391` | 用 `is_duplicate` 内容相似判定，不依赖 SHA256 |
| 第三方 LLM | `jme/app/services/extraction/engine.py:113-168`、`prompt.py:33-41`、`llm/openai_compatible.py:42-72` | JME `llm`/`auto` 模式是第二条出本机路径 |
| 既有报告 | 003-A1 报告 `:88,227,236,244,390-398,436,481` | 状态机把 `LEGACY_UNSCANNED` 混入 `status` 枚举（见 §3） |

### 2.2 实际执行内容

仅执行只读源码/类型定义阅读与 `git status --short` 状态核对。**未执行**：数据库查询、迁移、写入、服务启停、测试、构建、真机验证、Token/API Key/私钥/凭证文件读取与输出、Git 写操作、历史记忆修改、业务代码修改。

---

## 3. 修改文件清单 / 与 003-A1 的差异

### 3.1 修改文件清单

| 类别 | 数量 |
| --- | --- |
| 业务代码（TS/TSX）修改 | **0** |
| JME Python 文件修改 | **0** |
| 数据库 / 迁移 / 历史记忆修改 | **0** |
| 配置文件 / 模型 / Provider / API Key / 预算修改 | **0** |
| 凭证与 Token 文件读取、输出、修改 | **0** |
| Git 暂存区 / 提交写操作 | **0** |
| 测试 / 构建 / 真机验证执行 | **0** |
| **新增交付物** | **1**（本报告） |

`git status --short --untracked-files=all`：` M 25`、`D  2`（`JarvisAI.zip`、`jme/data/jme-server.err` 两个已暂存删除）不变，暂存区仍只有这两个删除项；未跟踪文件由 138 增至 139。本报告不计入上一轮审计的 161 条 A′ 候选清单。

### 3.2 与 003-A1 的差异（以实际代码为准）

| # | 003-A1 表述 | 实际代码 / 逻辑 | 本轮修订 |
| --- | --- | --- | --- |
| D-1 | §5.8「状态机：`PENDING → ... | LEGACY_UNSCANNED`」、§5.9「`CandidateStatus` 扩展 `BLOCKED/EXPIRED/LEGACY_UNSCANNED`」 | `LEGACY_UNSCANNED` 是**扫描状态**，不是审批状态；报告自身前后不一致（§5.5 把它定义成 `scan_status` 默认值） | 四维度分离（§10）；`LEGACY_UNSCANNED` 只属于 `scan_status`，`CandidateStatus` 不扩展该值 |
| D-2 | §5.4「BLOCK 候选置 `BLOCKED`，`content` 替换为占位」 | `memory_candidates` 表由 v3 建立（`migrations.py:171-195`），写入即进候选库；占位仍留一行含凭证关联的记录 | 改为 **BLOCK 不进候选表**，只写独立 `block_events` 随机事件（§6） |
| D-3 | §5.4/§6 假设 `conversation_id + turn_id` 关联 | `schemas/extraction.py:24-30` 的 `ExtractRequest` 无 `message_id/turn_id`；`memoryExtractionService.ts:92-103` 未传；`ExtractResponse` 无 `block_events` | 补齐映射协议与 schema 扩展（§6、§11） |
| D-4 | §5.2 三档已定，但未给最终路线 | `app.json` 无 `NSFaceIDUsageDescription`、无 config plugin；`SecureStore.d.ts:58-63` 明确 Expo Go 限制 | §4 给最终路线建议与不降级承诺 |
| D-5 | §5.7 `approval_events` 只有 `actor/result/error_code` | `memory_audit_logs`（v1:77-84）`actor` 是任意字符串，曾写入 `"extraction"` 与客户端值 | §5 拆分 6 个主体字段，明确 `server_verified ≠ human_identity_verified` |
| D-6 | §5.4 提出 HMAC 指纹但未给密钥生命周期 | `config.py:129-145` 存在「缺失即生成并继续运行」模式；`system_settings`（v1:42-48）是 SQLite 表 | §8 补齐 10 项生命周期，明确 fail-closed 与禁止存放位置 |
| D-7 | §5.6 `outbound_guard` 只覆盖 App→厂商一条路径 | `providerConnectionTester.ts:195` 走 `adapter.chatCompletion`（第二个推理出口）；`streamFetch.ts` 有 fetch 回退；`modelSelection.ts` 有备用模型选择 | §9 列出全部出口并把 guard 下沉到统一网络层 |
| D-8 | §5.6 提到「多模态附件」但未核实 | `AdapterMessage`（adapter:17-21）与 `ChatMessage`（types/chat.ts:10-21）只有 `content: string`，**当前不存在多模态字段** | §9 如实说明「实际不存在」，仅作未来扩展点，不虚构能力 |
| D-9 | §5.5 只设计历史候选 | v5 有 6 张含正文/摘要/JSON 的生命周期表（`migrations.py:219-320`） | §7 补历史正式记忆与全部相关表的独立只读审计方案 |
| D-10 | §5.7 HMAC 替换 SHA256 未说明兼容 | `initial_import.py:19,55-56,82` 用普通 SHA256 去重并写入 metadata；`migration_service.py:356` 另有 `is_duplicate` 兜底 | §8 给出历史 metadata 与重复导入处理 |

---

## 4. A/B/C 设备授权最终评估（P0-1）

### 4.1 三类密钥载体严格区分

| 载体 | 本质 | 私钥可导出 | 系统级认证绑定 | 硬件背书 |
| --- | --- | --- | --- | --- |
| **iOS Secure Enclave**（目标档 A） | 安全隔区内生成的 P-256 密钥，签名在隔区内完成 | 否 | 可由同一 `SecKey` 的访问控制（`kSecAccessControlBiometryCurrentSet \| .privateKeyUsage`）在**签名调用时**触发系统认证，认证与签名直接绑定 | 有 |
| **iOS Keychain / SecureStore**（过渡档 B） | Keychain 中加密存储的**字符串值** | **是**（读出即进 JS 内存） | `requireAuthentication` 只是「读取值时弹生物提示」，与签名操作不绑定；且 `SecureStore.d.ts:58-63` 明确 Expo Go 生物可用时不支持 | **无** |
| **普通软件私钥**（含 B 档实现） | JS/TS 生成的密钥对，私钥存字符串 | 是 | 无 | 无 |
| **共享 API Token / challenge / nonce**（降级档 C） | 客户端持有凭证 + 服务端一次性挑战 | 不适用 | 不适用 | 不适用 |

**明确结论**：

- 非对称设备签名**证明私钥持有**，不自动证明真人点击；即使 A 档把系统认证与签名绑定，也只是显著提高「人在场」保证，不能声称绝对证明（本机被控制、自动化脚本、辅助功能滥用、生物录入变更等仍可能绕过）。
- B 档软件私钥**不具备** Secure Enclave 硬件不可导出能力；`requireAuthentication` 不是硬件背书。
- C 档 challenge + nonce + 共享 Token **不构成服务端可验证的真人批准证明**，只是受限客户端认证机制。若短期使用 C 档，不得对外声称「服务端验证了真实人工批准」。
- Expo Go 限制必须保留：`app.json` 无 `NSFaceIDUsageDescription`、无 `expo-secure-store` config plugin；`SecureStore.d.ts:58-63` 明示该选项在 Expo Go 下不可用；`expo-crypto` 与 `@noble/hashes` 无密钥对/签名能力。目标档必须 Development Build + 原生模块（iOS `SecKey*`，Android Keystore/StrongBox 封装）。

### 4.2 iOS 与 Android 差异（【设计推演】）

| 项 | iOS Secure Enclave | Android Keystore / StrongBox |
| --- | --- | --- |
| 硬件隔离 | 独立安全隔区，A 系列芯片普遍具备 | **StrongBox** 是独立安全芯片，仅部分设备支持；普通 Keystore 多由 TEE 支持 |
| 能力探测 | 通过 `kSecAttrTokenIDSecureEnclave` 创建成功与否判定 | 需用 `KeyInfo.isInsideSecureHardware` / `FEATURE_STRONGBOX_KEYSTORE` 实测，**不能把普通 Keystore 当 StrongBox** |
| 认证绑定 | `SecAccessControl` 生物/设备密码 + `kSecAccessControlPrivateKeyUsage`，签名时系统弹认证 | `setUserAuthenticationRequired` + 有效性时长；生物确认与密钥授权的模型不同，部分设备需 `BiometricPrompt` 配合 `CryptoObject` |
| 密钥证明 | 无通用远程证明（App Attest 属另一套） | 有 Key Attestation 但需服务端校验证书链，NAS 场景可考虑 |
| 结论 | A 档优先在 iOS 落地，绑定系统认证与签名 | A 档 Android 需按设备能力分档记录 `authentication_method`，不虚构 StrongBox 能力 |

### 4.3 三档最终评估与路线建议

| 档 | 定位 | 服务端可验证内容 | 允许表述 |
| --- | --- | --- | --- |
| **A 目标档** | Development Build + 原生模块；长期安全目标 | 设备公钥签名有效、`key_version` 有效、grant 未消费、系统认证与签名绑定（记录为 `os_biometry_bound`） | 「已验证设备签名与一次性授权」，**不写**「已验证真人身份」 |
| **B 过渡档** | 仅本地开发/测试；不作为生产安全边界 | 软件签名有效（可导出、无硬件背书） | 「软件签名有效，无硬件背书、不证明真人点击」 |
| **C 降级档** | 短期受限上线方案 | challenge/nonce/共享 Token 一致性 | 「受限客户端认证」，**不得声称服务端验证了真实人工批准** |

**最终路线建议（【设计推演】，需 D4 批准）**：

1. **长期目标锁定 A 档，不因兼容 Expo Go 而降低目标**。Expo Go 只用于当前功能验证，不作为安全验收环境。
2. 短期若必须先在 Expo Go 上线：采用 **C 档 + 全量人工审批 + 凭证 BLOCK 无条件有效 + 所有写入口服务端闸门**，并在产品与报告中明示「当前为受限客户端认证，未验证真人批准」。不得使用 B 档冒充 A 档。
3. B 档仅作开发档；如使用，必须在审计中把 `authentication_method` 记为 `os_prompt_only` 或 `none`，不得记为 `os_biometry_bound`。
4. 进入 A 档的前置条件：用户批准 Development Build 与必要原生依赖；真机实测 Secure Enclave / Keystore 能力；`app.json` 补齐 `NSFaceIDUsageDescription` 与 config plugin；配对、撤销、轮换流程经审核。
5. 所有档位共同保留：设备签名不采信客户端 `actor`；`server_verified` 只表示服务端校验通过；凭证 BLOCK 不依赖授权层正确性（D3）。

---

## 5. 授权主体与审计模型（P0-2）

### 5.1 现状问题（代码依据）

`memory_audit_logs`（`migrations.py:77-84`；`models.py:98-105`）只有 `id / memory_id / action / actor / detail_json / created_at`。`memory_service.create()`（`:156-162`）把 `actor` 直接写入；`engine.py:274` 写 `"extraction"`，`engine.py:384` 写客户端 `body.get("actor")`。**`actor` 是任意字符串，不能当成真实用户身份。**

### 5.2 修订后的审计字段（【设计推演】）

服务端 `approval_events` 至少包含：

| 字段 | 含义 | 权威来源 |
| --- | --- | --- |
| `event_id` | 独立事件 ID（CSPRNG），每次尝试一条 | 服务端 |
| `candidate_id` | 候选 ID | 服务端 |
| `device_id` | 设备标识，**不等于真实用户身份** | 服务端从验签结果写入 |
| `key_version` | 设备公钥版本 | 服务端 |
| `authorization_type` | `NONE / USER_APPROVAL / AUTO_SAVE_POLICY / SENSITIVE_PII` | 服务端由 grant 校验结果写入 |
| `authentication_method` | `none / os_biometry_bound / os_prompt_only / shared_token_challenge / policy_signature` | 服务端按档位与实测能力写入 |
| `interaction_id` | App 上报的 UI 交互事件 ID，**仅关联，不是安全证明** | App 上报、服务端登记 |
| `server_verified` | 服务端是否成功验证签名/nonce/授权对象/状态/hash | 服务端 |
| `actor_label` | 展示用标签，形如 `device:<id>`，**不写真实用户姓名/身份** | 服务端 |
| `grant_id` / `result` / `error_code` / `ruleset_version` / `hmac_key_version` / `created_at` | 关联与结果 | 服务端 |

**硬规则**：

- `server_verified` **不得**描述或改名为 `human_identity_verified`；它只表示服务端密码学与状态校验通过。
- `device_id` 不写成真实用户身份；`interaction_id` 不作为授权证明。
- 普通批准**不能隐式授权**敏感个人信息；敏感 PII 必须独立 `SENSITIVE_PII` 授权。
- `AUTO_SAVE` **不得继承**敏感个人信息授权；策略范围排除 `risk_level >= medium` 与 `sensitive_categories` 非空内容。
- 凭证永远 BLOCK（D3），**任何 grant 均不能放行**。

### 5.3 服务端授权检查顺序（【设计推演】）

```
1. 凭证扫描 → BLOCK 命中：无条件拒绝（最高优先级，任何 grant 无效）
2. 验签 + device 状态 + key_version + grant 未消费/未过期
3. authorization_type 与请求的写入类型匹配：
     人工批准 → USER_APPROVAL（单 candidate_id / hash / version / nonce）
     AUTO_SAVE → AUTO_SAVE_POLICY（policy_id / policy_version / scope / enabled_at / 有效期）
     PII 内容 → 必须 SENSITIVE_PII（不得由前两者替代）
4. risk_level / sensitive_categories 判定：PII 无独立授权 → 拒绝
5. 事务内创建记忆 + 更新候选 + 写 approval_events（server_verified=true 仅在此后写入）
```

`server_verified=true` 仅在上述全部通过且事务提交后置位；任一失败写 `result=DENIED/ERROR` + `error_code`，不写 `server_verified=true`。

---

## 6. BLOCK 事件及聊天气泡映射（P0-3）

### 6.1 与现有代码的差异（必须先补齐）

| 需求 | 现状 | 差异 |
| --- | --- | --- |
| `message_id` | `chatStore.ts:323` 生成 `createId('msg')`；`:481` `dedupeKey = assistantMessage.id` | App 已有稳定 ID，但 `memoryExtractionService.ts:92-103` **未传给 JME** |
| `turn_id` | 不存在 | 需新增（App 生成） |
| 服务端关联 | `schemas/extraction.py:24-30` `ExtractRequest` 无 `message_id/turn_id` | schema 需扩展 |
| BLOCK 回传 | `ExtractResponse`（`:51-56`）无 `block_events` | 响应需扩展 |
| 刷新恢复 | 无 `GET /block-events` 接口 | 需新增 |

### 6.2 映射协议（【设计推演】）

**标识定义**

- `message_id` = 触发提取的 assistant 消息 ID（复用 `chatStore.ts:323` 的 `createId('msg')`，与 `dedupeKey` 同源）。
- `turn_id` = `conversation_id + ':' + assistant_message_id`（稳定、可重放、不含凭证内容）；由 App 生成并随 `/extract` 请求传入，服务端登记不自行生成。
- `block_event_id` = CSPRNG 32 字节随机值（`secrets.token_hex(32)`）；**不含内容派生值、不是凭证的普通 SHA256**。

**服务端行为**

1. G1 在候选持久化**之前**扫描；命中凭证 → **不写 `memory_candidates`**（与 003-A1 的「置 BLOCKED 候选」不同，避免任何凭证关联行进入候选库）。
2. 只在独立 `block_events` 表写一行：`block_event_id, conversation_id, message_id, turn_id, category, hit_length, ruleset_version, created_at`。**不存原文、不存摘要、不存内容 hash**。
3. `/extract` 响应新增 `block_events[]`（仅上述脱敏字段）；新增 `GET /api/v1/memories/block-events?conversation_id=...` 供刷新/重启回读。
4. 日志、异常、审计只引用 `block_event_id + category + hit_length`；`SensitiveHit.value`（`sensitive.py:38-47`）禁止序列化，只用 `to_dict()`。

**App 行为**

1. `MemoryApprovalStore.hydrate()` 同时加载本地 v7 `memory_block_events`（按 `message_id` 索引）与 `GET /block-events` 回读；**以服务端为准**，本地仅缓存。
2. 气泡下方展示「已阻止保存：检测到凭证类内容（类别：xxx）」+ 决策原因；**UI 只显示脱敏阻止原因，不返回命中凭证原文**。
3. **不要求用户重新输入凭证**来查看原因；服务端不可达时显示「阻止原因暂不可用」，不重试输入、不重新提取同一turn。
4. 刷新/重启：本地 v7 持久化 + 服务端回读收敛；BLOCK 无批准入口、无状态回退。

**约束**：凭证扫描规则是固定 12 类正则（`sensitive.py:15-33`），**不能保证识别所有凭证**（自定义格式、编码、分片、自然语言口令、未来格式会漏报；长哈希/示例 UUID 会误报）；上述保护依赖「不落原文 + 双闸门 + 不可批准 + 审计」，不是靠规则全覆盖。

---

## 7. 历史正式记忆只读审计方案（P1-1）

### 7.1 审计范围（基于 `jme/app/database/migrations.py` 实际表结构）

| 表 | 定义位置 | 需审计的文本/JSON 列 |
| --- | --- | --- |
| `memory_records` | `:59-76` + v5 `:315-320` | `content`、`summary`、`metadata_json`、`search_text`、`forget_reason`、`merged_into` |
| `memory_candidates` | `:171-195` | `content`、`summary`、`reject_reason`、`metadata_json` |
| `memory_summaries` | `:219-240` | `title`、`content`、`reject_reason`、`metadata_json` |
| `memory_corrections` | `:245-266` | `corrected_content`、`reason`、`before_state_json`、`after_state_json`、`metadata_json` |
| `memory_merges` | `:268-284` | `new_content`、`new_summary`、`reason`、`metadata_json` |
| `memory_archive_records` | `:286-300` | `reason`、`metadata_json` |
| `memory_lifecycle_reviews` | `:302-314` | `note` |
| `memory_audit_logs` | `:77-84` | `detail_json` |
| `memory_sources` | `:49-57` | `source_name`、`uri` |
| `system_settings` | `:42-48` | `value`（用于确认未存密钥） |
| `vector_index_meta` | `:205-212` | 元数据列（索引状态） |
| 历史导入数据 | `initial_import.py:82` / `migration_service.py:367-380` | `memory_records.metadata_json.content_hash`（旧普通 SHA256）、直接 `session.add` 插入的记录 |

### 7.2 执行约束与输出格式（【设计推演】，本任务只设计、不执行）

- **只在隔离数据库副本上执行**：先做文件级副本（含 `-wal`/`-shm`），脚本只打开副本；**不连接、不修改生产数据库**；不执行任何迁移。
- **不输出原文**：脚本调用同一套凭证规则，只输出结构化行：`表名 | 记录 ID | 风险类别 | 命中数量 | 处置建议`。
- 处置建议枚举：`NO_ACTION` / `QUARANTINE_CANDIDATE` / `SOFT_DELETE_MEMORY` / `REDACT_METADATA` / `REHASH_LEGACY_HASH` / `MANUAL_REVIEW`；**建议本身不执行任何写操作**。
- **不自动删除或修改历史正式记忆**；任何处置必须单独获得用户授权（D4），且走既有「遗忘」软删除或人工回填流程。
- 审计记录本身只保留统计与建议，不落命中内容。
- 明确局限：固定正则漏报/误报；`metadata_json` 内嵌套字符串需递归解析；历史导入可能包含非 UTF-8/压缩内容，需标记 `MANUAL_REVIEW` 而非跳过。

### 7.3 与历史候选迁移的衔接

`scan_status='LEGACY_UNSCANNED'` 的旧候选（003-A1 §5.5）**不得批准**；本审计把 `memory_records` 等正式记忆表单独列为独立审计域，回填只针对候选，正式记忆的处置单独授权。两份审计报告分别提交用户评审，不合并自动执行。

---

## 8. HMAC 密钥完整生命周期（P1-2）

> 【设计推演】全部为待实现设计；本轮未生成、未读取、未持久化任何密钥。

### 8.1 十项要求

| # | 项 | 设计 |
| --- | --- | --- |
| 1 | 首次生成 | 受控初始化时由人工执行一次性脚本，CSPRNG 32 字节生成 `kv1`；记录生成时间/操作者/审计事件。**严禁服务启动时临时生成替代密钥并继续运行** —— 现有 `config.py:129-145 _load_token` 的「缺失即生成」模式**不得沿用** |
| 2 | 持久化 | 服务端受保护文件（权限 0600）或外部 KMS / 挂载 secret；**严禁放入 SQLite（`system_settings` 表 v1:42-48 明确排除）、Git、日志、普通 API 响应**；数据库只存 `secret_key_versions` 元数据 |
| 3 | 重启稳定 | 启动时从同一来源读取并校验 `key_version` 与 `secret_key_versions` 一致；**缺失/不匹配 → fail-closed 拒绝启动**，不降级、不临时生成、不继续提供写入服务 |
| 4 | 多进程 / NAS | 所有进程读同一密钥来源；文件锁或外部 KMS；禁止每进程独立生成；容器化用挂载 secret；`key_version` 全局一致并定期校验 |
| 5 | key_version 管理 | `kv1/kv2...`；所有 HMAC 指纹带 `kv` 前缀；`secret_key_versions(key_version, created_at, status, rotated_at, retired_at)` 只存元数据 |
| 6 | 轮换 | 生成新 kv → 双读期（新写入用新 kv；验证按指纹前缀选旧/新 kv）→ 回填或标记完成后旧 kv `RETIRED`；轮换人工执行 + 审计，不自动触发 |
| 7 | 历史指纹验证 | 按前缀选择对应密钥；旧 kv 退役前必须完成回填；无法验证的指纹标记 `FINGERPRINT_UNVERIFIABLE`，**该记录不得批准** |
| 8 | 密钥丢失 | 无法恢复 → fail-closed；所有指纹失效 → 相关记录标记 `FINGERPRINT_UNVERIFIABLE`，需重新扫描重新生成（用户授权）；**不得临时生成替代密钥继续运行** |
| 9 | 备份与恢复 | 密钥与数据库分开备份、加密保管、独立恢复流程；恢复时先恢复密钥再恢复库并校验 kv 匹配；备份不进 Git/日志 |
| 10 | 泄漏应急 | 立即轮换新 kv、撤销所有未消费 grant、旧指纹标记不可信、强制重新扫描与重新审批、审计告警；**不自动删除历史记忆** |

### 8.2 与 `initial_import.py` 普通 SHA256 的兼容性（代码依据）

- 现状：`initial_import.py:19` `content_hash = hashlib.sha256(normalize(content)).hexdigest()`；`:55-56` 用 `known_hashes` 去重；`:82` 写入 `memory_records.metadata_json.content_hash`。`migration_service.py:356` 另有 `is_duplicate` 内容相似判定。
- 替换后：
  1. 新导入统一用 `HMAC(kv, normalize(content))` 指纹，**保留 `is_duplicate` 作为第二道兜底**（防止仅靠指纹判重时出现重复导入）。
  2. 历史 `metadata_json.content_hash` 视为 `LEGACY_SHA256`：**仅展示/兼容，不作为权威指纹**，不自动重写；审计时单列并给 `REDACT_METADATA` / `REHASH_LEGACY_HASH` 建议。
  3. 重复导入问题：旧记录带旧 hash、新导入用新 HMAC，若只用指纹判重会误判为新内容 → 必须双判定（指纹 + `is_duplicate`）；回填时给旧记录补 `kv` 前缀指纹（需用户授权，不自动执行）。
  4. 对低熵凭证：普通 SHA256 可被离线字典反推；BLOCK 内容按 §6 **不生成任何内容派生指纹**，旧 metadata 中的 SHA256 由审计报告单独处置。
- 严禁把 HMAC 密钥放进 `system_settings`（该表当前存 `jme.schema_version`、`jme.fts5_enabled`，见 `migrations.py:390-405`）。

---

## 9. 统一出站安全架构（P1-3）

### 9.1 实际出站路径清单（代码依据）

| # | 出口 | 位置 | 携带内容 | 是否需 `outbound_guard` |
| --- | --- | --- | --- | --- |
| O1 | 主聊天流式 | `chatEngine.ts:316` → `openAICompatibleAdapter.ts:333 streamChatCompletion` | system prompt（人格 + 安全规则 + 记忆上下文）、选定历史、当前消息 | **是** |
| O2 | 连接测试非流式 | `providerConnectionTester.ts:195` → `adapter.chatCompletion`（`:202`） | 极短测试消息体 + 认证头 | **是**（携带消息体，是 003-A1 遗漏的第二推理出口） |
| O3 | 模型元数据 | `providerModelFetcher.ts` / `modelMetadataService.ts` → GET `/models` | 无聊天正文，带认证头 | 统一出口登记 + 认证头保护；不做正文扫描 |
| O4 | 备用模型选择 | `modelSelection.ts:24-70 tryUseModel` | 只选 model id，不新增通道 | 最终仍进 O1，被 guard 覆盖 |
| O5 | 重试 / 重新生成 | `chatStore.ts:797,915` | 重走 chatEngine → O1 | 被 guard 覆盖 |
| O6 | 底层 fetch 回退 | `streamFetch.ts:16-34`（`expo/fetch` 或全局 fetch） | 所有请求的最终网络出口 | **guard 必须下沉到统一网络层**，否则 O1/O2 可通过不同 fetch 实现绕过 |
| O7 | JME LLM 提取 | `engine.py:113-168` → `prompt.py:33-41` → `llm/openai_compatible.py:42-72 httpx.post` | 经 `redact()` 的对话文本 + 上下文 | **是**（同一规则集的独立出站检查） |
| O8 | JME 本地提取 | `extraction/local.py:155-158` | 不出本机 | 否 |

> `AdapterMessage`（`openAICompatibleAdapter.ts:17-21`）与 `ChatMessage`（`src/types/chat.ts:10-21`）**只有 `content: string`**：当前项目**不存在多模态附件、图片、音频、文件输入字段**。不得虚构已有能力；若未来引入数组型 content 或附件，guard 必须递归遍历所有文本与解码后的载荷，并明确其局限。

### 9.2 统一检查策略（【设计推演】）

1. **位置**：在 `OpenAICompatibleAdapter` 内部建立唯一 `send()` 出口（或在 `getStreamFetch()` 返回的 `FetchLike` 上统一包装），`chatCompletion` 与 `streamChatCompletion` 都必须经过；`providerConnectionTester` 复用同一 adapter 实例，不得自建请求。禁止任何 Provider / 备用模型 / 重试路径自建 `fetch` 发送推理请求。
2. **检查对象**：`messages[]` 中每个 `content`（system / 历史 / 当前 / 连接测试消息）、`extraHeaders` 中的自定义值、未来附件的解码文本。
3. **命中策略**：凭证命中 → **默认阻断整次请求**（不发送、不局部脱敏后继续），只记录 `category + 命中数量 + 事件 ID`，提示用户移除凭证后重试。理由：局部脱敏会破坏语义并可能造成二次泄漏；流式请求一旦发出无法撤回。
4. **JME LLM 路径**：在 `httpx.post` 前对 `build_messages` 产出的 `messages` 再执行一次同规则集出站检查；`local` 模式不产生外部请求。切换 `llm`/`auto` 模式需用户可见提示与审计。
5. **规则局限（必须如实披露）**：固定正则无法覆盖自定义密钥格式、Base64/URL 编码、分片/拼接、自然语言口令、未来格式；长十六进制哈希与示例 UUID 会误报；**多模态/二进制内容当前不存在且未来也无法保证识别**（需 OCR/解码，仍可能漏报）。不得声称凭证扫描全覆盖或出站绝对安全。
6. 不改模型、Provider、API Key、预算配置；本轮**只做架构分析，不实现 `outbound_guard`**。
7. 隐私说明按 003-A1 §5.6：如实披露 O1（App→厂商）与 O7（JME `llm`/`auto` → 另一第三方 LLM）两条出本机路径，禁止「数据完全本地化」表述。

---

## 10. 最终状态机与字段权威关系（P1-4）

### 10.1 四个维度严格分离（修正 003-A1 §5.8/§5.9 的不一致）

| 维度 | 取值 | 含义 | 权威方 |
| --- | --- | --- | --- |
| `decision` | `IGNORE / AUTO_SAVE / REQUIRE_APPROVAL / BLOCK` | App 本地四态决策结果 | **App**（服务端不采信为授权，仅记为审计上下文） |
| `status` | `PENDING / APPROVED / REJECTED / EXPIRED` | 候选审批生命周期 | **服务端** |
| `scan_status` | `UNSCANNED / SCANNED / LEGACY_UNSCANNED / RESCANNED / FINGERPRINT_UNVERIFIABLE` | 安全扫描状态 | **服务端** |
| `authorization_type` | `NONE / USER_APPROVAL / AUTO_SAVE_POLICY / SENSITIVE_PII` | 实际授权来源 | **服务端**（由 grant 校验结果写入） |

**修正点**：`LEGACY_UNSCANNED` **只属于 `scan_status`**，不得列入 `status` 枚举，也不得加入 `CandidateStatus`（`schemas/extraction.py:19-22` 当前为 `PENDING/APPROVED/REJECTED`）。BLOCK 按 §6 **不进候选表**，因此 `status` 不含 `BLOCKED`；BLOCK 只体现在 `block_events` 与 App 的 `decision` 中。

### 10.2 各场景状态表（【设计推演】）

| 场景 | decision | status | scan_status | authorization_type | 备注 |
| --- | --- | --- | --- | --- | --- |
| 无价值内容 | `IGNORE` | 无候选 | `SCANNED` | `NONE` | 不写记忆、不建候选 |
| 普通有价值（首次上线） | `REQUIRE_APPROVAL` | `PENDING` | `SCANNED` | `NONE` → 批准后 `USER_APPROVAL` | D1 默认不自动保存 |
| 人工批准成功 | `REQUIRE_APPROVAL` | `APPROVED` | `SCANNED` | `USER_APPROVAL` | 单事务写入 + 审计 |
| AUTO_SAVE 成功（用户已开启） | `AUTO_SAVE` | `APPROVED` | `SCANNED` | `AUTO_SAVE_POLICY` | 仍需有效策略授权 + 全部检查 |
| 用户拒绝 | `REQUIRE_APPROVAL` | `REJECTED` | `SCANNED` | `NONE` | 写 `memory_rejections` 去重 |
| grant 过期 / 内容变更 / 版本不符 | 保持 | `EXPIRED` → 新版本 `PENDING` | `SCANNED` | `NONE` | 旧审批失效，重新授权 |
| 凭证命中 | `BLOCK` | **无候选** | `SCANNED` | `NONE`（任何 grant 无效） | 只写 `block_events`，D3 |
| 迁移前历史候选 | 不参与决策 | 保持原值（多为 `PENDING`） | `LEGACY_UNSCANNED` | `NONE` | **不得批准**，需隔离副本审计 + 回填 |
| 回填后历史候选 | `REQUIRE_APPROVAL` | `PENDING`（新版本） | `RESCANNED` | `NONE` | 旧审批全部失效 |
| HMAC 密钥丢失/失效 | — | 冻结 | `FINGERPRINT_UNVERIFIABLE` | `NONE` | fail-closed，不得批准 |

### 10.3 字段权威来源（App SQLite v7 / JME 服务端）

| 字段 | App v7 | JME 服务端 | 裁决规则 |
| --- | --- | --- | --- |
| `content_fingerprint` | 缓存/透传（**App 不自行计算**） | **权威生成**（服务端 HMAC + `kv` 前缀） | 以服务端为准 |
| `decision_version` | 缓存 | **权威** | 以服务端为准 |
| `scan_status` | 缓存 | **权威** | 以服务端为准 |
| `status` | 镜像（刷新可恢复） | **权威** | 冲突时以 `GET /candidates/{id}` 收敛 |
| `authorization_type` | 记录请求类型 | **权威**（由 grant 校验写入） | 以服务端为准 |
| `server_verified` | 只读镜像 | **权威** | 服务端写入，App 不得伪造 |
| `decision` / `reasons` | **权威**（本地决策与展示） | 仅审计上下文 | 服务端不采信为授权 |
| `block_event_id` / `category` | 缓存 | **权威** | 以 `GET /block-events` 为准 |
| `message_id` / `turn_id` | **生成方** | 登记 | App 生成、服务端登记，不含凭证 |
| `interaction_id` | **生成方** | 登记 | 仅关联，非安全证明 |

---

## 11. 修订后的完整数据库与接口设计（【设计推演】）

### 11.1 JME 服务端 v6 关键修订（相对 003-A1）

```sql
-- 候选列：LEGACY_UNSCANNED 只作用于 scan_status
ALTER TABLE memory_candidates ADD COLUMN scan_status TEXT NOT NULL DEFAULT 'LEGACY_UNSCANNED';
ALTER TABLE memory_candidates ADD COLUMN content_fingerprint TEXT NULL;   -- HMAC + kv 前缀
ALTER TABLE memory_candidates ADD COLUMN decision_version INTEGER NULL;
ALTER TABLE memory_candidates ADD COLUMN dedup_key TEXT NULL;              -- HMAC，BLOCK 不用
ALTER TABLE memory_candidates ADD COLUMN ruleset_version TEXT NULL;
ALTER TABLE memory_candidates ADD COLUMN authorization_type TEXT NOT NULL DEFAULT 'NONE';
-- 不再为 BLOCK 增加 BLOCKED 状态列；BLOCK 独立成表

CREATE TABLE block_events (
  block_event_id   TEXT PRIMARY KEY,        -- CSPRNG，无内容派生值
  conversation_id  TEXT,
  message_id       TEXT NOT NULL,           -- App 生成，气泡关联
  turn_id          TEXT NOT NULL,
  category         TEXT NOT NULL,
  hit_length       INTEGER NOT NULL,
  ruleset_version  TEXT NOT NULL,
  created_at       TEXT NOT NULL
);
CREATE INDEX idx_block_events_message ON block_events(message_id);
CREATE INDEX idx_block_events_turn    ON block_events(turn_id);

CREATE TABLE approval_events (
  event_id             TEXT PRIMARY KEY,
  candidate_id         TEXT NOT NULL,
  device_id            TEXT NOT NULL,        -- 不等于真实用户身份
  key_version          INTEGER NOT NULL,
  authorization_type   TEXT NOT NULL,
  authentication_method TEXT NOT NULL,
  interaction_id       TEXT,
  server_verified      INTEGER NOT NULL DEFAULT 0,  -- 非 human_identity_verified
  actor_label          TEXT NOT NULL,
  grant_id             TEXT,
  result               TEXT NOT NULL,
  error_code           TEXT,
  ruleset_version      TEXT,
  hmac_key_version     TEXT,
  created_at           TEXT NOT NULL
);  -- 无业务唯一约束，多次合法重试逐条留痕

CREATE TABLE secret_key_versions (
  key_version TEXT PRIMARY KEY, created_at TEXT NOT NULL,
  status TEXT NOT NULL,          -- ACTIVE/RETIRED
  rotated_at TEXT, retired_at TEXT
);  -- 只存元数据，不存密钥本体

-- 其余保留 003-A1：device_registry / pairing_codes / user_approval_grants /
-- auto_save_policy_grants / sensitive_pii_grants / memory_rejections
```

### 11.2 App SQLite v7 关键修订

新增 `memory_block_events(block_event_id, message_id, turn_id, conversation_id, category, hit_length, reason_text, server_synced_at, created_at)` —— `reason_text` 只存脱敏展示文案，不存凭证原文；`memory_approval_events` 增加 `authorization_type / authentication_method / interaction_id / server_verified / grant_id / hmac_key_version`；`memory_decision_candidates` 去掉 `content_hash` 命名，统一 `content_fingerprint`（服务端下发）；`device_key_state` 增加 `authentication_method`（按档位记录，不虚构 A 档能力）。

### 11.3 接口修订

| 接口 | 修订 |
| --- | --- |
| `POST /api/v1/memories/extract` | `ExtractRequest` 增 `message_id`、`turn_id`（`extra: forbid`）；响应增 `block_events[]`（仅脱敏字段）；`counts.APPROVED` 恒 0 |
| `GET /api/v1/memories/block-events?conversation_id=` | 新增；供刷新/重启回读，不返回原文 |
| `POST /candidates/{id}/approve` / `reject` | 改用强 schema（现有 `CandidateReviewRequest` `:63-68` 未启用），移除客户端 `actor`，新增 `grant` / `authorization_type` / `content_fingerprint` / `decision_version` |
| `POST /api/v1/memories/auto-save-policy` | 新增（用户主动开启/撤销策略授权，需设备签名） |
| `POST /api/v1/memories/devices/*` | 新增配对 / 撤销 / 轮换（只接收公钥） |
| `GET /candidates/{id}` | 增 `scan_status / content_fingerprint / decision_version / ruleset_version / authorization_type` |
| 既有 W1–W9 写入口 | 全部经统一 `security_gate`（详见 003-A §6.3、003-A1 §5.9） |

**兼容**：`CandidateStatus` 仍为三态，不扩展 `LEGACY_UNSCANNED`/`BLOCKED`；`jmeManagementStore` 的 `STATUS_LABELS` 不需为 BLOCK 增加映射（BLOCK 不进候选列表，只在气泡层展示）。

---

## 12. 安全测试矩阵及待执行项目

> **本轮未执行任何测试。以下全部为待实施用例；无通过率、无命令回显、无验证结论。**

| # | 用例 | 层 | 验收标准 |
| --- | --- | --- | --- |
| T1 | 提取阶段不创建正式记忆 | 服务端 | `/extract` 前后 `memory_records` 行数不变 |
| T2 | 凭证在候选持久化前被拦截 | 服务端 | `memory_candidates` 无该记录；只有 `block_events` 随机 ID |
| T3 | BLOCK 映射：message_id/turn_id 正确关联气泡 | 集成 | 响应 `block_events[].message_id` 与触发消息一致；UI 只显示脱敏原因 |
| T4 | 刷新/重启后 BLOCK 状态恢复 | App | 本地 v7 + `GET /block-events` 收敛；不要求重新输入凭证 |
| T5 | A/B/C 档 `authentication_method` 记录正确 | 真机 | A 档 `os_biometry_bound`、B 档 `os_prompt_only`、C 档 `shared_token_challenge`；不虚构硬件能力 |
| T6 | Expo Go 能力边界实测 | 真机/构建 | 复现 `SecureStore.d.ts:58-63` 限制；A 档必须 Development Build |
| T7 | 设备配对/撤销/轮换/丢失恢复 | 集成 | 配对码一次性；撤销后 grant 全失效；轮换绑定 key_version；丢失后重新配对 |
| T8 | 伪造 `actor` 与 `server_verified` 无效 | 集成 | 客户端字段被忽略；`server_verified` 仅服务端写入 |
| T9 | 普通批准不隐式授权 PII | 集成 | 无 `SENSITIVE_PII` → 拒绝 |
| T10 | AUTO_SAVE 不继承 PII 授权 | 集成 | 有效策略 + PII 内容 → 拒绝 |
| T11 | 凭证 + 有效用户/策略 grant → 仍 BLOCK | 集成 | 正式记忆零新增（D3） |
| T12 | AUTO_SAVE 默认关闭 / 主动开启后全检查 | 集成 | 默认 `false`；开启后仍过 G1/G2 与策略校验 |
| T13 | 直接调 HTTP（W3/W4/W7）绕过 App 被拒 | 集成 | 无 grant 全部拒绝；`migration_service` 直接 insert 路径已收敛 |
| T14 | 并发批准 / 重放 / 超时收敛 | 集成 | 仅 1 成功；nonce 重放拒绝；超时回读收敛 |
| T15 | 候选内容改变 / 版本不符 / LEGACY_UNSCANNED | 集成 | `EXPIRED` / 版本拒绝 / `LEGACY_RESCAN_REQUIRED` |
| T16 | BLOCK 哈希保护 | 单元 | 无普通 SHA256 凭证摘要；无原文；日志/异常/审计无原文 |
| T17 | HMAC 密钥生命周期 | 集成 | 缺失即 fail-closed 拒绝启动；重启 kv 一致；轮换双读；丢失不临时生成；泄漏轮换 |
| T18 | `initial_import` SHA256 兼容 | 集成 | 旧 metadata 视为 LEGACY；双判定防重复导入；回填需授权 |
| T19 | 统一出站：O1/O2/O4/O5 全过 guard | App | 连接测试与备用模型/重试均无法绕过；命中阻断整次请求 |
| T20 | 统一出站：JME LLM 路径 O7 | 集成 | `llm` 请求前检查；`local` 无外部请求 |
| T21 | 出站规则局限（编码/拼接/误报） | 单元 | 记录已知漏报/误报样例；不声称全覆盖 |
| T22 | 历史正式记忆只读审计（隔离副本） | 只读脚本 | 只输出表名/ID/类别/命中数/建议；不连生产库；不自动改数据 |
| T23 | 数据库迁移与回滚 | App v7 / 服务端 v6 | 隔离副本可逆；不删历史正式记忆 |
| T24 | 状态机四维度分离 | 单元 | `LEGACY_UNSCANNED` 只在 `scan_status`；BLOCK 无候选行 |
| T25 | JME-6 检索与三层降级回归 | 全量 | `npm test` / `tsc --noEmit` / JME pytest 全绿；检索链路行为不变 |

**执行结果：全部未执行。** 本轮没有测试报告、没有构建输出、没有迁移记录、没有真机验证。第 4–11 节所有安全结论均为【设计推演】。

---

## 13. 尚未解决的风险

### P0

| # | 风险 | 状态 |
| --- | --- | --- |
| P0-1 | 设备授权档位未定；A 档需 Development Build + 原生依赖 + 真机验证，当前 `app.json` 无 `NSFaceIDUsageDescription`/config plugin | **待 D4 决策** |
| P0-2 | C 档只构成受限客户端认证，无法证明真人批准；B 档软件私钥无硬件背书 | 已明确语义边界，实施前仍需用户确认接受 |
| P0-3 | `ExtractRequest/Response` 缺 `message_id/turn_id/block_events`，BLOCK 映射协议尚未实现 | 设计完成，代码未动 |
| P0-4 | 服务端自动 APPROVED 写记忆、凭证原文落候选库、actor 可伪造、审批非原子（003-A P0） | 设计完成，代码未动 |

### P1

| # | 风险 | 说明 |
| --- | --- | --- |
| P1-1 | HMAC 密钥托管位置、轮换周期、多进程/NAS 一致性未实测 | fail-closed 设计已给，需 S1 验证 |
| P1-2 | `initial_import.py` 普通 SHA256 与历史 metadata 兼容 | 已给双判定与 LEGACY 标记方案，未实施 |
| P1-3 | `providerConnectionTester.ts:195` 是 003-A1 遗漏的第二推理出口 | 已纳入 O2，需实现验证 |
| P1-4 | 出站规则漏报/误报、编码/拼接绕过、多模态内容当前不存在且未来无法保证识别 | 必须如实披露，不得声称全覆盖 |
| P1-5 | 历史正式记忆等 11 张表的隔离副本审计未执行 | 只设计方案 |
| P1-6 | 服务端 `MigrationRunner` 无 down；v6/v7 回滚依赖人工备份 | 未演练 |
| P1-7 | 现有 pytest `test_extraction.py:185,300,377-378` 依赖自动 APPROVED | 实施时同步修订 |

### P2

| # | 风险 |
| --- | --- |
| P2-1 | 本机被完全控制时，A 档系统认证绑定亦可被绕过；不声称绝对真人证明 |
| P2-2 | 共享 Token 与设备密钥同时泄露时授权层失效，依赖凭证 BLOCK + 运维入口默认关闭兜底 |
| P2-3 | 本地 SQLite 未加密（只存脱敏原因与服务端标签，符合 `docs/spec/08` V1 方案） |
| P2-4 | 审计与服务端状态短暂不一致，以 `GET /candidates/{id}` 与 `GET /block-events` 收敛 |
| P2-5 | 工作区 161 条 A′ 候选未提交、Git 审核未闭环 |
| P2-6 | JME-6 与 P0/P1 真机验收、T1.5–T1.8 真机验收未完成 |

---

## 14. 推荐的分阶段实施顺序 / 后续建议

| 阶段 | 内容 | 进入下一阶段的门槛 |
| --- | --- | --- |
| **S0 架构决策** | 用户与 ChatGPT 审核本报告；按 D4 选定设备授权档位；批准 Development Build / 必要原生依赖；确认 HMAC 托管方式、BLOCK 映射协议、出站 guard 策略、历史审计授权边界 | 书面审核结论；未获批准不得实施 |
| **S1 能力验证** | 真机实测 Secure Enclave / Keystore/StrongBox、`requireAuthentication`、Expo Go 限制；隔离副本历史只读审计（不写生产）；备份数据库 | 输出实测证据与审计报告；若 A 档不可行，重新评审是否接受 C 档受限语义 |
| **S2 服务端闸门（P0-4/P0-3）** | 删自动 APPROVED；G1 前置扫描；BLOCK 独立事件表；统一闸门覆盖 W1–W9；v6 迁移；HMAC 密钥 fail-closed 托管 | T1/T2/T3/T4/T11/T16/T17 通过 |
| **S3 授权与原子审批（P0-1/P0-2）** | 设备注册表、配对/撤销/轮换、双授权对象、审计主体字段、`approve_atomic()` 单事务 | T5–T10、T14、T15、T24 通过 |
| **S4 出站与传输（P1-2/P1-3）** | 统一网络出口 guard（O1/O2/O4/O5/O7）；`initial_import` 兼容改造；隐私说明如实披露 | T18–T21、T25 通过 |
| **S5 App 决策与 UI** | v7 迁移、四态、气泡审批、BLOCK 气泡提示、拒绝去重、状态恢复 | 刷新/重启状态一致；UI 不展示凭证原文 |
| **S6 安全验收** | T1–T25 全量 + `npm test` / `tsc --noEmit` / JME pytest + JME-6 检索降级回归 | 全部真实执行并留存输出；用户与 ChatGPT 审核通过后才允许开启 AUTO_SAVE |
| **S7 可选启用** | 用户主动开启 AUTO_SAVE | 默认仍 `false`；开启后仍执行全部检查 |

**后续建议**：先固化当前 A′ 基线再开 S2；所有提交使用显式文件清单，禁止 `git add .`；不改模型/Provider/API Key/预算配置；不改凭证文件；不自动修改或删除历史记忆；每阶段留存真实测试输出，不把设计推演当验收证据。

### 14.1 是否具备进入 003-B 的条件

**结论：不具备。** 理由：

1. **D4 未审核**：本架构报告刚生成，用户与 ChatGPT 尚未给出安全架构与阶段验收决策。
2. **设备授权档位未定**：A 档需 Development Build + 原生依赖 + 真机实测；`app.json` 当前无 `NSFaceIDUsageDescription` 与 config plugin；C 档的「受限客户端认证、不证明真人批准」语义需用户明确接受。
3. **关键设计尚未批准**：HMAC 密钥托管与 fail-closed 策略、BLOCK 事件映射协议（`ExtractRequest/Response` 扩展）、统一出站 guard、历史正式记忆隔离副本审计授权边界。
4. **零验证**：本轮及此前各轮均为只读设计；未执行测试、构建、迁移、真机验证；T1–T25 全部待执行；所有安全结论标注为【设计推演】，未声称任何安全能力已实现。
5. **前置遗留**：工作区 161 条 A′ 候选未提交；JME-6 与 P0/P1 修复后的真机验收、T1.5–T1.8 真机验收未完成；`test_extraction.py` 的自动 APPROVED 断言尚未修订。
6. 任务约束明确要求「不开始任务 003-B」「不实施任务 003 的任何代码或数据库变更」。

**进入 003-B 的最小条件**：S0 全部决策项获书面批准 + S1 能力验证与历史审计完成并经评审 + 本报告 §4–§11 的设计冻结 + 明确设备授权档位与验收口径。在此之前停止工作。

---

## 15. 实际保存路径

```
D:\JarvisAI\deliverables\reports\JarvisAI-P1-Task003A2-Final-Architecture-Closure.md
```

本文件已真实生成。**本轮修改业务文件数量为零**：未改业务代码、Python、数据库、配置、凭证、历史记忆及 Git 状态；未执行测试、构建、迁移、真机验证；未读取或输出 Token / API Key / 私钥内容；未开始 003-B。全篇未验证内容均标注为【设计推演】，**不声称安全测试通过、不声称已实现任何安全能力**。

**等待用户与 ChatGPT 审核最终架构报告。**
