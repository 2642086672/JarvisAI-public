# JarvisAI P1 · 任务 003-A1 记忆授权体系最后一轮安全修订报告

- 报告状态：**只读架构修订，未实施任何代码、迁移、配置或服务操作**
- 日期：2026-11-11
- 上游：`JarvisAI-P1-Task003-Memory-Decision-Approval-Plan.md`、`JarvisAI-P1-Task003A-Memory-Approval-Security-Revision-Report.md`
- 用户已定决策：**D1** AUTO_SAVE 首次上线默认关闭；**D2** 允许并要求修改 JME Python 服务端；**D3** 凭证永远 BLOCK，任何用户批准都不能放行；**D4** 用户与 ChatGPT 保留安全架构与实施验收决策权
- 本轮性质：只读。未开始任务 003-B，未开始任务 003 的代码实施。

---

## 1. 任务目标

1. 以实际代码为依据，重新设计设备授权机制（P0-1）：比较 HMAC 共享密钥与非对称设备签名，优先评估 iOS Keychain / Secure Enclave，明确密钥全生命周期与 Expo Go 能力边界，不虚构「用户真实点击」的安全保证。
2. 分离人工批准与 AUTO_SAVE 两类授权（P0-2），落实凭证永远 BLOCK（D3）。
3. 重设 BLOCK 凭证的标识与去重机制（P0-3）：不落原文、不保存原始凭证的普通 SHA256、`dedup_key` 不泄漏低熵凭证。
4. 补历史候选迁移策略（P1-1）与第三方模型传输保护（P1-2），如实披露传输范围。
5. 重新输出完整授权架构、密钥生命周期、双授权模型、BLOCK 保护、迁移方案、传输保护、数据库与事务设计、安全测试矩阵、未解决风险、分阶段实施建议。
6. 生成独立 Markdown 报告；**修改文件为零**（除本报告这一新增交付物）。

---

## 2. 执行内容

本轮仅执行只读源代码与依赖类型定义阅读（`Read` / `Glob` / `Grep` / `awk` / `sed` / `ls`），以及只读的 `git status --short` 状态核对。未运行任何测试、构建、数据库查询、迁移脚本或服务进程。

已完成的实际工作：

- 复核 App 安全存储抽象 `src/services/security/apiKeyStore.ts` 与 `expo-secure-store` / `expo-crypto` 的实际类型定义，确认项目现有加密能力边界。
- 复核 `package.json` 依赖清单，确认是否存在生物识别、非对称签名、原生密钥库依赖。
- 复核 JME 第三方 LLM 提取链路：`engine.py:_select_engine` / `_extract_with_llm`、`prompt.py:build_messages`、`llm/openai_compatible.py:complete`，确认第二条出本机数据路径。
- 复核 App → 模型厂商链路：`src/services/ai/contextBuilder.ts`、`src/services/providers/openAICompatibleAdapter.ts`。
- 复核 `initial_import.py:19` 现有普通 SHA256 摘要用法，作为 P0-3 的实际差异依据。
- 复核 003-A 报告中的 HMAC grant 方案，逐条列出本轮修订点。
- 生成并核对本报告文件；`git status` 前后比对确认暂存区未变。

**未执行**：任何凭证文件读取与输出、数据库读取/查询、SQLite 迁移、服务启停、模型/Provider/API Key/预算配置修改、Git 写操作、业务代码修改、历史记忆读写、测试执行。

---

## 3. 检查范围

| 类别 | 文件 / 位置 | 复核结论要点 |
| --- | --- | --- |
| App 安全存储 | `src/services/security/apiKeyStore.ts:16-21,67-119` | `SecureKeyValueStore` 抽象仅 `getItemAsync / setItemAsync / deleteItemAsync`；延迟 import `expo-secure-store`；**未传任何 `requireAuthentication` / `keychainAccessible` 选项** |
| Expo 依赖 | `package.json:15-35` | 有 `expo-secure-store ~58.0.2`、`expo-crypto ~58.0.7`、`@noble/hashes 2.4.0`；**无** `expo-local-authentication`、`react-native-keychain`、任何原生密钥/签名模块 |
| SecureStore 类型 | `node_modules/expo-secure-store/build/SecureStore.d.ts:1-39,58-90,122-166` | 提供 `requireAuthentication?`、`authenticationPrompt?`、`requireConfirmation?`、`keychainAccessible` 与 `WHEN_UNLOCKED_THIS_DEVICE_ONLY` 等常量；但 `:58-63` 明确警告「**Expo Go 在生物识别可用时不支持 `requireAuthentication`（缺少 `NSFaceIDUsageDescription`）**」，需 config plugin / release build / CNG，且需真机测试 |
| Expo Crypto 类型 | `node_modules/expo-crypto/build/Crypto.d.ts:13-84` | 仅 `getRandomBytes(Async)`、`digestStringAsync`、`digest`、`randomUUID`、`getRandomValues`；**无密钥对生成、无非对称签名** |
| Noble 包 | `node_modules/@noble/` | 仅 `hashes`，无 `curves`（无非对称签名实现） |
| JME 提取引擎 | `jme/app/services/extraction/engine.py:64-111,113-168,188-276,342-396` | 上一轮已确证：自动 APPROVED 直接写正式记忆；提取与审批不同事务；`actor` 来自客户端 |
| JME LLM 提取 | `jme/app/services/extraction/prompt.py:33-41`、`jme/app/services/llm/openai_compatible.py:42-72`、`factory.py:15-26`、`jme/app/config.py:79-84,181-186` | `build_messages` 先 `redact()` 再发；`httpx.post` 到 `{llm_base_url}/chat/completions`，带 Bearer 认证头；auto 模式在配置了 provider 且预算允许时走 LLM |
| JME 本地提取 | `jme/app/services/extraction/local.py:155-158` | 本地规则 `scan` + `redact`，不出本机 |
| App 出站上下文 | `src/services/ai/contextBuilder.ts:52-95`、`src/services/providers/openAICompatibleAdapter.ts:242-244,369-371` | 发往厂商的 `messages` = system prompt（含人格、安全规则、命中的记忆上下文）+ 选定历史 + 当前消息 |
| App 提取模式 | `src/types/jme.ts:42`、`src/services/jme/memoryExtractionService.ts:102` | 默认 `extractionMode='local'`；可由设置改为 `llm`/`auto` |
| 现有摘要算法 | `jme/app/services/initial_import.py:4,19,55-56,82` | `content_hash = hashlib.sha256(normalize(content)).hexdigest()` —— **普通 SHA256**，用于去重与 metadata |
| 凭证规则 | `jme/app/core/sensitive.py:15-33,38-47,50-71,78-115` | 固定 12 类正则；`SensitiveHit` 内部持有 `value` 原文，`to_dict()` 只输出 category/位置 |
| 迁移 | `jme/app/database/migrations.py:38,125,167,198,214,339-410`、`src/services/database/migrate.ts:9,117-157` | 服务端最大 v5 且无 down；App 最大 v6，单事务 + `user_version` |
| 认证 | `jme/app/api/deps.py:17-36`、`jme/app/core/security.py:17-36`、`jme/app/main.py:87-140` | 单一共享 API Token，`hmac.compare_digest`；挂到全部 `/api/v1/*`；不等于用户身份 |

---

## 4. 修改文件

| 类别 | 数量 | 说明 |
| --- | --- | --- |
| 业务代码（TS/TSX） | **0** | 未修改 |
| JME Python 文件 | **0** | 未修改 |
| 数据库 / 迁移 / 历史记忆 | **0** | 未执行迁移、未读写数据 |
| 配置文件 / 模型 / Provider / API Key / 预算 | **0** | 未修改 |
| 凭证与 Token 文件 | **0** | 未读取、未输出、未修改 |
| Git 暂存区 / 提交 | **0** | 未执行 `git add / commit / reset / clean / checkout / restore` |
| 服务进程 | **0** | 未启动或停止 JME |
| **新增交付物** | **1** | 本报告（Markdown，非业务代码） |

状态核对：` M 25`、`D  2`（仍为 `JarvisAI.zip`、`jme/data/jme-server.err` 两个已暂存删除）不变，暂存区仍是这两个删除项；未跟踪文件由 137 增至 138。本报告**不计入**上一轮审计的 161 条 A′ 候选清单，是否纳入后续提交由用户决定。

---

## 5. 方案修订

### 5.0 与 003-A 方案的差异（以实际代码为依据）

| # | 003-A 方案 | 本轮修订依据 | 本轮结论 |
| --- | --- | --- | --- |
| A-1 | HMAC 共享设备密钥签名 grant | 共享密钥需服务端持有同一密钥，泄露即全量伪造；`expo-crypto`/`@noble/hashes` 只有软件哈希，无密钥对能力 | 改为**非对称设备签名优先**，HMAC 仅作为受限降级档 |
| A-2 | 假定 SecureStore 可作设备密钥载体 | `SecureStore.d.ts:58-63` 明确 Expo Go 生物门控不可用；SecureStore 是 Keychain 键值存储，非 Secure Enclave 密钥库 | 明确 **SecureStore ≠ Secure Enclave**；三档落地方案与 Expo Go 限制 |
| A-3 | 单一 `approval_grant` 同时服务人工批准与 AUTO_SAVE | D1/D3 要求两者授权性质、范围、有效期完全不同 | 拆分为 `USER_APPROVAL` 与 `AUTO_SAVE_POLICY`（+ `SENSITIVE_PII`）双授权模型 |
| A-4 | `content_hash = sha256(normalized content)`、`dedup_key = sha256(...)` | `initial_import.py:19` 已在用普通 SHA256；低熵凭证（验证码、短口令）可被离线字典反推 | 改服务端密钥 HMAC 指纹 / 随机事件 ID；BLOCK 不做内容级摘要 |
| A-5 | v6 新增列用 `DEFAULT ''` | 会让迁移前候选「看起来已具备 hash/version」而误入批准流程 | 新增 `scan_status='LEGACY_UNSCANNED'` + 可空 hash/version，审批前强制校验 |
| A-6 | 只描述 App→模型厂商一条第三方路径 | `engine.py:113-168` + `openai_compatible.py:42-72` 证明 JME 也有独立 LLM 提取路径 | 区分三条数据路径，如实披露 |

### 5.1 完整授权架构（修订版）

```
┌─ App（Expo Go / Development Build）──────────────────────────────┐
│ [UI] 气泡【批准】【拒绝】 / 设置页 AUTO_SAVE 开关                  │
│ [门控] 用户交互事件 → OS 级确认（可用性见 5.2）→ 生成签名请求      │
│ [密钥] 设备私钥（目标档：Secure Enclave 不可导出；过渡档：软件）    │
│ [决策] MemoryDecisionService 四态 + MemorySafetyPolicy 提前拦截    │
│ [授权] UserApprovalGrant / AutoSavePolicyGrant / PiiGrant 载荷签名 │
│ [状态] MemoryApprovalStore + SQLite v7（刷新可恢复）               │
└───────────────────────────┬─────────────────────────────────────┘
                            │ HTTPS/本机或局域网 + 共享 API Token（L1）
                            ▼
┌─ JME 服务端 ────────────────────────────────────────────────────┐
│ L1 TokenAuth（deps.py:17-36）：只证明客户端持有共享密钥            │
│ L2 设备注册表 device_registry：只存公钥，验签、撤销、轮换          │
│ L3 授权对象：                                                     │
│    USER_APPROVAL     单候选 / hash / version / nonce / 120s TTL    │
│    AUTO_SAVE_POLICY  策略版本 / 范围 / 启用时间 / 有效期 / 可撤销  │
│    SENSITIVE_PII     单独人工授权，不在 AUTO_SAVE 范围内            │
│ 统一写入闸门 security_gate：                                      │
│    G1 候选持久化前凭证扫描（不落原文）                            │
│    G2 写入前二次扫描 + 授权校验 + BLOCK 无条件优先                 │
│ ApprovalService.approve_atomic()：BEGIN IMMEDIATE 单事务           │
│ MemoryService.create/update 与 import_document 全部收敛到闸门      │
└──────────────────────────────────────────────────────────────────┘
```

**信任边界硬规则**

1. 共享 API Token 只做客户端/传输认证；**不采信客户端 `actor` 字符串**，授权主体由「验签 + 服务端授权对象 + 服务端审计」共同决定。
2. 设备签名证明「某私钥持有者签了这段数据」，**不自动证明每次签名背后都有真实人工点击**；需叠加 OS 级确认门控、UI 交互事件绑定与审计，且仍有残余风险（见 5.2、第 8 节）。
3. App 本地规则是体验与提前拦截；服务端是唯一安全边界。绕过 App 直接调 HTTP 必须被独立拒绝。
4. 凭证 BLOCK 在服务端无条件执行，**不依赖任何授权层的正确性**（D3）。

### 5.2 设备密钥生命周期（P0-1）

#### 5.2.1 HMAC 共享密钥 vs 非对称设备签名

| 维度 | HMAC 共享密钥 | 非对称设备签名（优先） |
| --- | --- | --- |
| 服务端持有物 | 与设备相同的密钥 | **仅公钥** |
| 服务端泄露后果 | 可伪造任意设备的任意授权 | 无法伪造签名（只能撤销/替换公钥登记） |
| 多设备/撤销/轮换 | 需重新分发共享密钥，无法按设备撤销 | 按 `device_id + key_version` 独立撤销、轮换 |
| 密钥分发 | 必须把密钥送进 App，配对即风险点 | 私钥永不离开设备，只上传公钥 |
| 硬件背书 | 无 | 目标档可用 Secure Enclave 不可导出密钥 + 生物绑定访问控制 |
| 实现成本 | 低（现有 `@noble/hashes` 即可） | 高：需原生能力 / Development Build / 新依赖 |
| 结论 | **仅作受限降级档** | **优先方案** |

#### 5.2.2 iOS Keychain / Secure Enclave 评估（优先档）

目标实现：在 iOS Keychain 中用 Secure Enclave 生成不可导出的 P-256 私钥（`SecKeyCreateRandomKey` + `kSecAttrTokenIDSecureEnclave`，访问控制 `kSecAccessControlBiometryCurrentSet | kSecAccessControlPrivateKeyUsage`），仅导出公钥；签名用 `SecKeyCreateSignature`，签名前由系统强制生物/设备密码确认。Android 对应 Keystore/StrongBox（若设备支持）。

**但这不是现有能力**：

- 项目只有 `expo-secure-store`（Keychain 键值存储）与 `expo-crypto`（随机数/摘要），依赖清单无 `expo-local-authentication`、无 `react-native-keychain`、无 `react-native-*` 密钥模块，`@noble` 只有 `hashes`（`node_modules/@noble/`）。
- `expo-crypto` 类型定义（`Crypto.d.ts:13-84`）**没有密钥对生成或签名 API**；`@noble/hashes` 只提供哈希/HMAC，非对称签名需 `@noble/curves` 等新依赖。
- `expo-secure-store` 的 `requireAuthentication`（`SecureStore.d.ts:64`）只是「读取一个字符串值时弹生物提示」，**不等于 Secure Enclave 密钥、不提供签名、不提供密钥证明**；且该类型定义 `:58-63` 明确写出：**Expo Go 在生物识别可用时不支持此选项（缺少 `NSFaceIDUsageDescription`）**，需 config plugin / release build / CNG，且需真机测试。
- 项目现有 `SecureKeyValueStore` 抽象（`apiKeyStore.ts:17-21`）根本没有传这些选项 —— 即生物门控能力**存在但未启用**。

**结论：Expo Go 无法可靠实现优先档。** 需要 Development Build（`expo run:ios` / EAS / CNG）+ 自定义原生模块（或提供硬件密钥能力的第三方原生库）。这属于实现目标档的**必要**新依赖，须由用户按 D4 明确批准，不擅自引入。

#### 5.2.3 三档落地方案（不虚构保证）

| 档 | 适用 | 机制 | 明确限制 |
| --- | --- | --- | --- |
| **A 目标档** | Development Build / 真机 | Secure Enclave 不可导出私钥 + 生物绑定访问控制 + 设备签名；服务端只存公钥 | 仍需 OS 门控才能接近「人在场」；不声称绝对证明人工点击；需新增原生依赖与真机验收 |
| **B 过渡档** | Expo Go（当前形态） | 软件生成密钥对（需新增纯 JS 签名依赖），私钥字符串存 SecureStore 并设 `keychainAccessible=WHEN_UNLOCKED_THIS_DEVICE_ONLY`；签名前用可用的用户确认门控 | 私钥可导出、会进入 JS 内存；Expo Go 下 `requireAuthentication` 不可用；**无硬件背书**；自动化/被控制设备可绕过；不能声称证明真实人工点击 |
| **C 降级档** | B 也无法可靠实现时 | 不引入设备签名：服务端 challenge + 短期一次性 nonce + 共享 Token + 服务端独立闸门 + 用户可见确认 UI + 全量审计 | 只证明「持有共享 Token 的客户端发起请求」，**不是用户授权证明**；必须把 AUTO_SAVE 开启、PII 保存、AUTO_SAVE 写入全部限制为人工审批；凭证 BLOCK 仍无条件有效 |

**共同边界（三档都成立）**：设备签名证明私钥持有，不自动证明每次签名都有真实人工点击。可用补偿措施：OS 级生物/密码确认、签名载荷绑定 UI 交互事件 ID 与 `issued_at`、短 TTL、一次性 nonce、服务端审计与异常检测、高风险操作二次确认。这些措施提高攻击成本，**不构成不可伪造的用户在场证明**。

#### 5.2.4 生命周期

| 阶段 | 设计 |
| --- | --- |
| **App 私钥生成** | 目标档：设备内生成，私钥不可导出；仅导出公钥 + 公钥指纹（SHA-256 指纹仅用于人工核对，不涉及凭证）。过渡档：软件生成，私钥只写 SecureStore，不写 SQLite/日志/快照 |
| **服务端公钥注册** | `device_registry(device_id, public_key, key_version, fingerprint, platform, build_type, status, paired_at, paired_by, revoked_at)`；**服务端永不接收私钥**；注册接口需校验自签公钥持有证明 |
| **首次可信配对** | 本机/受控网络一次性配对码（CSPRNG 32 字节、短 TTL、一次性）；App 显示公钥指纹，用户在 App 与服务端侧带外核对后显式确认；服务端登记并写 `PAIRING_COMPLETED` 审计。配对码不得经 API 明文回传私钥；不自动信任任何首次请求 |
| **撤销** | 用户或服务端置 `status=REVOKED` + `revoked_at`；同一事务把该设备所有未消费 grant 置失效；审计 `DEVICE_REVOKED`；撤销后立即拒绝其新签名 |
| **轮换** | 生成新 keypair → 同 `device_id` 新 `key_version`，服务端追加公钥记录；旧 key_version 进入有限宽限期（建议 24h）后失效；轮换需用户确认 + 新私钥签名；grant 绑定 `key_version` |
| **丢失恢复** | 私钥不可导出、不可恢复。新设备重新走配对；旧设备撤销；所有 PENDING 候选需重新审批；AUTO_SAVE 策略授权**不自动继承**，须用户重新签署 |
| **多设备 / 未来 NAS** | 每设备独立 `device_id` 与公钥；授权对象与审计记录 `device_id + key_version`；支持撤销列表；共享 Token 升级为每客户端凭证；可选 mTLS |

### 5.3 人工批准与 AUTO_SAVE 双授权模型（P0-2）

两类授权**完全分离**，互不替代，服务端为唯一有效性裁决方。

| 维度 | `USER_APPROVAL`（人工批准） | `AUTO_SAVE_POLICY`（策略授权） |
| --- | --- | --- |
| 作用域 | **单个 `candidate_id`** | 策略范围（memory_type 白名单、`risk_level <= low`、单日上限等） |
| 绑定 | `candidate_id + content_hash + decision_version + nonce + device_id + key_version` | `policy_version + scope + enabled_at + expires_at + device_id + key_version + 用户启用事件 ID` |
| 触发 | 用户明确点击【批准】 | 用户在设置页主动开启 AUTO_SAVE，并经签名确认 |
| 有效期 | 一次性、短时（建议 120s） | 会话级/有限期（建议 ≤24h，到期需重新启用） |
| 消费 | 事务内 `nonce` 原子一次性消费 | 每次 AUTO_SAVE 写入引用 `policy_id`，服务端校验 ACTIVE/未过期/范围匹配 |
| 首次上线 | 正常启用 | **默认关闭**；`auto_save_enabled=false`；普通有价值记忆一律 `REQUIRE_APPROVAL` |
| 服务端验证 | 验签 + 状态 + hash + version + grant 未消费 | 验签 + `policy_grants` 记录有效 + 范围匹配 + 未撤销 + 未过期 |
| App 权限 | 只能提交授权请求 | **不得自行声称已获授权**、不得本地伪造策略生效 |
| 凭证 | 永远 BLOCK（D3），批准无效 | 永远 BLOCK（D3），策略无效 |
| 普通敏感个人信息 | 需 `SENSITIVE_PII` 单独明确授权 | **不在 AUTO_SAVE 范围内**；除非用户另行明确授权，否则一律人工审批 |

服务端检查顺序（每次写入，AUTO_SAVE 与人工批准共用 G2，但授权对象不同）：

```
1. 凭证扫描 → BLOCK 命中：无条件拒绝（最高优先级，任何 grant 都不放行）
2. 校验授权对象类型与签名/设备状态
3. 人工批准：candidate_id 一致 + hash + version + nonce 未消费 + TTL
   AUTO_SAVE：policy_grants ACTIVE + 未过期 + scope 匹配 + policy_version 一致
4. risk_level >= medium 或 sensitive_categories 非空 → 要求 SENSITIVE_PII 明确授权
5. 事务内创建记忆 + 更新候选 + 写审计
```

AI 建议、置信度、内部规则**均不构成用户授权**；App 不得把 `confidence` 或 LLM 输出当作 AUTO_SAVE 已获授权的依据。

### 5.4 BLOCK 凭证保护方案（P0-3）

**问题依据**：`initial_import.py:19` 现有 `hashlib.sha256(normalize(content))` 是普通摘要；003-A 方案把 `content_hash` 与 `dedup_key` 也定义为普通 SHA256。对低熵凭证（6 位验证码、短口令、常见 API Key 前缀）攻击者拿到数据库即可离线字典/暴力反推。

**修订**：

1. **不落原文**：G1 在候选持久化前扫描，命中凭证即不写 `content`；落库仅为占位、`category`、命中长度、随机 `block_event_id`、`scan_status='BLOCKED'`。`SensitiveHit` 内部含 `value`（`sensitive.py:38-47`），**禁止直接序列化到日志/异常/审计**，只允许 `to_dict()` 的 category/位置。
2. **不保存原始凭证的普通 SHA256**：BLOCK 候选**不生成任何基于内容的摘要**。标识用 `block_event_id = CSPRNG 32 字节`（`secrets.token_hex(32)` / `randomUUID`），无内容-derived 值。
3. **普通候选的 `content_hash` 改为服务端密钥 HMAC 指纹**：`content_fingerprint = HMAC-SHA256(server_secret_kv, canonical(candidate_id || normalized_content || decision_version || ruleset_version))`，由**服务端计算并下发**；App 只透传比对、不自行计算（因此 App 无需持有服务端密钥）。密钥按 `key_version` 轮换，带 `kv` 前缀；服务端密钥只存受保护环境/环境引用，不进 Git、不进日志、不经 API 传输。
4. **`dedup_key` 不泄漏低熵凭证**：普通内容用 `HMAC(server_secret, conversation_id || normalized_content || policy_version)`；BLOCK 内容**不做内容级去重**，改用 `conversation_id + turn_id + category + random_suffix` 的随机键，避免对低熵凭证产生可离线枚举的标签。
5. **日志 / 审计 / 异常**：只记 `block_event_id`、`category`、命中长度、HMAC 标签、结果码；错误消息经 `redact()` 后返回；不记原文、不记 `Authorization` 头、不记 `SensitiveHit.value`。
6. **能力边界（必须如实声明）**：`sensitive.py:15-33` 是固定 12 类正则，**不能保证识别所有凭证** —— 自定义密钥格式、Base64/URL 编码、分片/拼接、自然语言口令、未来新格式都可能漏报；长十六进制哈希、示例 UUID 可能误报。纵深防御依赖「不落原文 + 双闸门 + BLOCK 不可批准 + 用户授权 + 审计 + 规则版本化与回归」。

**评估结论**：随机事件 ID 用于 BLOCK 标识最安全（无内容关联）；服务端密钥 HMAC 用于需要「同内容一致性」的普通候选指纹与去重（无密钥无法离线枚举）；两者均替代普通 SHA256。

### 5.5 历史候选迁移策略（P1-1）

**风险依据**：003-A 的 v6 迁移给 `memory_candidates` 加列并用 `DEFAULT ''`，会让迁移前既有候选「看起来具备 hash/version」，可能被批准接口误当作已扫描、已版本化的候选。

**修订（v6 新增列必须显式标记旧行）**：

```sql
ALTER TABLE memory_candidates ADD COLUMN scan_status TEXT NOT NULL DEFAULT 'LEGACY_UNSCANNED';
ALTER TABLE memory_candidates ADD COLUMN content_fingerprint TEXT NULL;      -- 服务端 HMAC，不用空串
ALTER TABLE memory_candidates ADD COLUMN decision_version INTEGER NULL;       -- NULL 表示未回填
ALTER TABLE memory_candidates ADD COLUMN dedup_key TEXT NULL;
ALTER TABLE memory_candidates ADD COLUMN sensitive_categories_json TEXT NULL;
ALTER TABLE memory_candidates ADD COLUMN blocked_reason TEXT NULL;
ALTER TABLE memory_candidates ADD COLUMN ruleset_version TEXT NULL;
```

- 新候选写入时显式 `scan_status='SCANNED'`、HMAC 指纹、`decision_version=1`、`ruleset_version`。旧行保持 `LEGACY_UNSCANNED` 且三列为 `NULL`。
- **审批硬校验**：`approve_atomic()` 第 1 步之后必须检查 `scan_status='SCANNED' AND content_fingerprint IS NOT NULL AND decision_version IS NOT NULL AND ruleset_version = 当前规则版本`，否则返回 `409 LEGACY_RESCAN_REQUIRED`，**不创建正式记忆**。
- **迁移前只读检查**：在**隔离数据库副本**上执行只读扫描（不连生产库、不迁移、不输出原文），只输出 `表 / id / category / 命中数`，形成人工评审报告；本轮未执行。
- **回填顺序**（需用户单独批准，之后实施阶段执行，不自动执行）：
  1. 隔离副本上逐条重扫；
  2. 命中凭证 → 候选置 `BLOCKED`，`content` 替换为占位，不保留原文、不生成内容摘要，只记 `block_event_id + category`（**修改历史候选属数据变更，必须单独授权**）；
  3. 未命中 → 生成 HMAC `content_fingerprint`、`decision_version=1`、`dedup_key`、`scan_status='RESCANNED'`、`ruleset_version=当前`；**旧审批全部失效**，重新进入 `REQUIRE_APPROVAL`；
  4. 回填只针对 `memory_candidates`，**不自动修改或删除 `memory_records` 中的历史正式记忆**；如需处置历史正式记忆中的凭证，只能由用户通过既有「遗忘」软删除人工执行。
- **迁移失败**：备份 `jme.db`（含 `-wal`/`-shm`）；`MigrationRunner` 无 down（003-A 已确证），按人工回滚 SQL 恢复；旧行宁可保持 `LEGACY_UNSCANNED` 不可批准，也不得自动放行。

### 5.6 第三方模型传输保护（P1-2）

明确区分三条路径，**不得宣称数据完全本地化**。

| 路径 | 实际代码 | 传输内容 | 现状 | 修订要求 |
| --- | --- | --- | --- | --- |
| **P-A 本地存储** | `src/services/security/apiKeyStore.ts`、`jme/app/database/*` | App SQLite（会话/消息/Provider 元数据）、JME SQLite（记忆/候选）、SecureStore（API Key / JME Token） | 凭证写 SecureStore，不落 SQLite/日志 | 保持；新增设备私钥（目标档 Secure Enclave，过渡档 SecureStore 字符串）同样不落 SQLite/日志/快照 |
| **P-B App → 模型厂商** | `src/services/ai/contextBuilder.ts:52-95`、`src/services/providers/openAICompatibleAdapter.ts:242-244,369-371`、`chatEngine.ts` | `messages`：system prompt（含人格设定、安全规则、**命中的长期记忆上下文**）+ 选定历史消息 + 当前消息 | 已发送；无出站凭证扫描 | 新增 `outbound_guard`：发送前对全部 `messages` 做凭证扫描 + `redact()`；命中 BLOCK 内容阻断发送并提示；审计只记 category/计数；不改写检索链路 |
| **P-C JME 提取（两条分支）** | `engine.py:113-168`、`prompt.py:33-41`、`llm/openai_compatible.py:42-72`、`local.py:155-158` | `local` 分支：不出本机；`llm`/`auto` 分支：经 `redact()` 的对话文本 + 上下文发到 `JME_LLM_BASE_URL/chat/completions`，带 Bearer 认证头 | 默认 `extractionMode='local'`（`src/types/jme.ts:42`）；用户可改为 `llm`/`auto`；`auto` 在 provider 已配置且预算允许时自动走 LLM | 明确这是**第二条独立出本机路径**；发送前强制 `scan + redact`；LLM 返回的候选内容同样进 G1；切换模式需用户可见提示与审计；预算/Provider/模型配置不改 |

**隐私说明口径（准确披露）**：

- 会话、消息、Provider 元数据、JME 记忆与候选保存在本机 SQLite；API Key / JME Token / 设备私钥保存在系统安全存储。
- 发起对话时，当前消息、必要历史上下文、人格设定及命中的长期记忆片段会发送到用户配置的模型服务商/API 端点，**这些数据会离开设备**，留存与使用遵循该服务商政策。
- 若 JME 提取模式设为 `llm`/`auto` 且已配置 LLM provider，经脱敏的对话文本还会发送到 JME 所配置的另一个第三方 LLM 端点，这是独立于聊天模型的第二条传输路径。
- `local` 提取模式不产生该第二条传输。
- 记忆自动写入条件、凭证永远 BLOCK、敏感信息审批规则、删除/导出/修改权利、API Key 与 Token 保护方式按 003-A 第 6.12 节保留并补入上述两条传输说明。
- **禁止**出现「数据完全不会离开设备」「绝对本地化」「第三方调用不联网」等表述。

### 5.7 数据库结构及事务设计（修订）

**App SQLite v7**（在 003-A 基础上修订）：

```sql
CREATE TABLE memory_decision_candidates (
  candidate_id        TEXT PRIMARY KEY,
  message_id          TEXT NOT NULL,
  conversation_id     TEXT,
  decision            TEXT NOT NULL,       -- IGNORE/AUTO_SAVE/REQUIRE_APPROVAL/BLOCK
  status              TEXT NOT NULL DEFAULT 'PENDING',
  decision_version    INTEGER,             -- 来自服务端，NULL=未回填
  content_fingerprint TEXT,               -- 服务端 HMAC 标签，App 不自行计算
  dedup_key           TEXT,               -- 服务端下发；BLOCK 用随机键
  grant_type          TEXT,               -- USER_APPROVAL/AUTO_SAVE_POLICY/SENSITIVE_PII
  grant_id            TEXT,
  risk_level          TEXT NOT NULL,
  reasons_json        TEXT NOT NULL,       -- 脱敏原因
  server_status       TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, decided_at INTEGER
);
CREATE TABLE memory_approval_events (
  event_id       TEXT PRIMARY KEY,         -- 独立事件 ID，每次重试一条
  candidate_id   TEXT NOT NULL,
  grant_type     TEXT NOT NULL,
  grant_id       TEXT,
  key_version    TEXT,
  interaction_id TEXT,                    -- UI 交互事件 ID（非安全证明）
  action         TEXT NOT NULL,
  result         TEXT NOT NULL,
  error_code     TEXT,
  created_at     INTEGER NOT NULL
);  -- 无业务唯一约束，多次合法重试全部留痕
CREATE TABLE memory_rejections (
  dedup_key TEXT PRIMARY KEY, candidate_id TEXT NOT NULL,
  reason_code TEXT NOT NULL, rejected_at INTEGER NOT NULL
);
CREATE TABLE device_key_state (            -- 本地侧视图，非权威
  device_id TEXT PRIMARY KEY, key_version TEXT NOT NULL,
  build_type TEXT NOT NULL, status TEXT NOT NULL, updated_at INTEGER NOT NULL
);
```

`migrate.ts`：`CURRENT_SCHEMA_VERSION=7`，沿用单事务 + `PRAGMA user_version` + `foreign_key_check`（`migrate.ts:117-157`）；不改 `messages` 表。

**JME 服务端 v6**（在 003-A 基础上修订）：

```sql
-- 候选列见 5.5（scan_status / content_fingerprint / decision_version / dedup_key / ruleset_version ...）
CREATE TABLE device_registry (
  device_id TEXT NOT NULL, key_version INTEGER NOT NULL,
  public_key TEXT NOT NULL, fingerprint TEXT NOT NULL,
  platform TEXT NOT NULL, build_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',      -- ACTIVE/REVOKED/SUSPENDED
  paired_at TEXT NOT NULL, paired_by TEXT, revoked_at TEXT,
  PRIMARY KEY (device_id, key_version)
);
CREATE TABLE pairing_codes (
  code_hash TEXT PRIMARY KEY,                 -- 只存配对码的 HMAC/哈希，不存明文
  device_id TEXT NOT NULL, expires_at TEXT NOT NULL,
  consumed_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE user_approval_grants (
  grant_id TEXT PRIMARY KEY, candidate_id TEXT NOT NULL,
  content_fingerprint TEXT NOT NULL, decision_version INTEGER NOT NULL,
  nonce TEXT NOT NULL UNIQUE, device_id TEXT NOT NULL, key_version INTEGER NOT NULL,
  interaction_id TEXT, issued_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  signature TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ISSUED',
  consumed_at TEXT
);
CREATE TABLE auto_save_policy_grants (
  policy_id TEXT PRIMARY KEY, policy_version TEXT NOT NULL,
  scope_json TEXT NOT NULL,                  -- memory_type 白名单、risk_level 上限、单日上限
  device_id TEXT NOT NULL, key_version INTEGER NOT NULL,
  enabled_by_event TEXT NOT NULL,           -- 用户显式开启事件 ID
  enabled_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  signature TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ACTIVE',
  revoked_at TEXT
);
CREATE TABLE sensitive_pii_grants (          -- 与 AUTO_SAVE 分离的单独人工授权
  grant_id TEXT PRIMARY KEY, candidate_id TEXT NOT NULL,
  content_fingerprint TEXT NOT NULL, decision_version INTEGER NOT NULL,
  device_id TEXT NOT NULL, key_version INTEGER NOT NULL,
  issued_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  signature TEXT NOT NULL, consumed_at TEXT
);
CREATE TABLE block_events (
  block_event_id TEXT PRIMARY KEY,          -- CSPRNG 随机，无内容派生值
  conversation_id TEXT, turn_id TEXT,
  category TEXT NOT NULL, hit_length INTEGER NOT NULL,
  ruleset_version TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE approval_events (
  event_id TEXT PRIMARY KEY, candidate_id TEXT NOT NULL,
  grant_type TEXT NOT NULL, grant_id TEXT,
  action TEXT NOT NULL, actor TEXT NOT NULL,   -- 服务端写入，不采信客户端
  result TEXT NOT NULL, error_code TEXT,
  key_version INTEGER, created_at TEXT NOT NULL
);
CREATE TABLE memory_rejections (
  dedup_key TEXT PRIMARY KEY, candidate_id TEXT NOT NULL,
  reason_code TEXT NOT NULL, rejected_at TEXT NOT NULL
);
CREATE TABLE secret_key_versions (           -- 服务端 HMAC 密钥轮换元数据，不存密钥本体
  key_version TEXT PRIMARY KEY, created_at TEXT NOT NULL,
  status TEXT NOT NULL, rotated_at TEXT
);
```

`models.py` 增补 ORM 映射；`schemas/extraction.py` 请求改强 schema（`extra: forbid`），移除可伪造 `actor`；`config.py` 只新增 `auto_save_enabled=False`、grant TTL、规则版本等**非模型/非 Provider/非预算**配置。

**事务边界**：

| 事务 | 边界 | 要点 |
| --- | --- | --- |
| 首次配对 | 单事务 | 校验 pairing_code 一次性消费 + 写 device_registry + 审计；失败整体回滚 |
| 策略授权（开启/撤销 AUTO_SAVE） | 单事务 | 验签 + 写 `auto_save_policy_grants` + 失效旧策略 + 审计 |
| 审批 `approve_atomic()` | **`BEGIN IMMEDIATE` 单事务** | 10 步：重读候选 → 校验 `scan_status/hash/version/status` → 验签与设备状态 → 授权对象校验（人工/策略/PII 三选一） → nonce 原子消费 → G2 凭证扫描（BLOCK 最高优先） → 敏感授权检查 → 创建正式记忆 → 更新候选 → 写 `approval_events`；任一步失败整体回滚 |
| BLOCK 记录 | 单事务 | 只写 `block_events` 随机 ID + category，不写候选原文 |
| 密钥撤销/轮换 | 单事务 | 更新 registry + 条件失效所有未消费 grant + 审计 |
| 向量索引 | 事务提交后异步补偿 | 失败只记审计，不回滚正文 |
| 迁移 | 人工执行 + 备份 | 服务端 `MigrationRunner` 无 down，靠备份与人工回滚 SQL |

**并发/重放**：SQLite `BEGIN IMMEDIATE` 串行化写；`nonce` 唯一 + `ON CONFLICT DO NOTHING` 检查 rowcount；候选条件更新 `WHERE status='PENDING' AND content_fingerprint=? AND decision_version=?`；仅一个并发批准成功。网络超时由客户端 `GET /candidates/{id}` 回读收敛，不重复发写入。

### 5.8 四态决策、状态机与幂等（保留 003-A，按 D1/D3 收紧）

优先级 `BLOCK > IGNORE > REQUIRE_APPROVAL > AUTO_SAVE`。首次上线：`auto_save_enabled=false`，普通有价值记忆一律 `REQUIRE_APPROVAL`；无价值 `IGNORE`；普通敏感个人信息和冲突记忆 `REQUIRE_APPROVAL`（+ `SENSITIVE_PII` 单独授权）；凭证 `BLOCK`（无批准入口、服务端无条件拒绝、任何用户批准不能放行）。

状态机：`PENDING → APPROVED | REJECTED | EXPIRED | BLOCKED | LEGACY_UNSCANNED`，单向、无自动批准、无状态回退；未操作永远 PENDING。幂等键 `candidate_id + content_fingerprint + decision_version + nonce + grant_type`。拒绝后按 `dedup_key` 去重，内容实质变化（Jaccard < 0.9 或长度变化 > 20% 或新增显式记住意图）才重新评估，`decision_version` 递增。

### 5.9 兼容性（JME-1 至 JME-6）

- 保留 `POST /extract` 响应结构，`counts.APPROVED` 置 0（`jmeClient.normalizeExtractResponse` 无需改）；`CandidateStatus` 扩展 `BLOCKED/EXPIRED/LEGACY_UNSCANNED`（向后兼容，App `STATUS_LABELS` 补映射但不改 UI 结构）。
- `engine.review()` 现有 `status != PENDING → ValidationError` 语义保留为事务第 2 步。
- 不改 `memoryRetrievalService.ts`、`memoryContextBuilder.ts`、`chatEngine.ts`、`chatEngineProvider.ts`、`jmeProvider.ts` Runtime 装配、`app/jme.tsx` 现有布局。
- 现有 pytest `test_extraction.py:185,300,377-378` 依赖自动 APPROVED，实施时需同步修订。
- `MemoryService.create()` 新增必填授权上下文会波及 W5/W6/W8（003-A 已列 W1–W9），实施时逐一补齐；未补齐即拒绝，正是安全目标。

### 5.10 拟修改文件清单（非本轮执行，供审核）

- **JME Python**：`engine.py`（删自动 APPROVED、G1、委托原子审批）、`extraction.py`（强 schema）、`memory_service.py`（create/update 闸门）、`migration_service.py`（去掉直接 `session.add`）、`lifecycle_service.py`、`initial_import.py`（普通 SHA256 改 HMAC）、`memories.py`、`core/sensitive.py`（规则版本化）、`core/approval.py`（新增，验签/nonce/设备状态）、`core/security_gate.py`（新增，统一闸门）、`services/approval_service.py`（新增，原子事务）、`database/migrations.py`（v6）、`database/models.py`、`schemas/extraction.py`、`config.py`（仅新增非模型/非预算项）、`api/deps.py`/`main.py`（挂载新依赖，不改共享 Token 语义）、`tests/test_extraction.py`。
- **App TS**：新增 `memoryDecisionTypes.ts`、`memorySafetyPolicy.ts`、`memoryDecisionService.ts`、`memoryApprovalService.ts`、`approvalGrant.ts`（设备签名适配层，目标档需原生模块）、`sqliteMemoryApprovalRepository.ts`、`migrations/v007MemoryApproval.ts`、`memoryApprovalStore.ts`、`MemoryApprovalActions.tsx`、`privacyNoticeText.ts`、`outboundGuard.ts`（新增，P-B 出站脱敏）；修改 `migrate.ts`、`contracts.ts`、`memoryExtractionService.ts`、`jmeClient.ts`、`MessageBubble.tsx`、`ChatList.tsx`、`ChatScreen.tsx`、`settings.tsx`。
- **必要新依赖（须 D4 批准）**：目标档需 Development Build + 原生密钥模块（Secure Enclave/Keystore 非对称签名）；过渡档需纯 JS 非对称签名库（当前 `@noble` 只有 `hashes`）。这不是「不必要的新依赖」，但引入前必须由用户决定档位。

---

## 6. 测试计划与执行结果

### 6.1 安全测试矩阵（拟，全部未执行）

| # | 用例 | 层 | 验收标准 |
| --- | --- | --- | --- |
| T1 | 提取阶段不创建正式记忆 | 服务端 pytest | `/extract` 后 `memory_records` 行数不变；`counts.APPROVED=0` |
| T2 | 凭证候选持久化前被拦截且不落原文 | pytest | 候选表无原文；仅占位 + `block_event_id` + category；无内容派生摘要 |
| T3 | 直接调 HTTP（W3/W4/W7）无法绕过闸门 | 集成 | 无有效 grant 的创建/更新/导入全被拒 |
| T4 | 伪造 `actor` 字符串无效 | 集成 | 无签名 → 拒绝；`actor` 由服务端写入 |
| T5 | 设备签名验证：合法签名通过、篡改签名拒绝 | 单元/集成 | 公钥验签正确；载荷任一字段改动即失败 |
| T6 | 首次配对：配对码一次性、过期、重放 | 集成 | 仅一次成功；重放/过期拒绝；服务端只存公钥 |
| T7 | 撤销后立即失效 | 集成 | `REVOKED` 后未消费 grant 全部失效，签名被拒 |
| T8 | 轮换与宽限期 | 集成 | 新 key_version 生效，旧版宽限期后失效；grant 绑定 key_version |
| T9 | 私钥丢失恢复 | 集成 | 新设备重新配对；PENDING 需重新审批；AUTO_SAVE 策略不自动继承 |
| T10 | Expo Go 能力边界 | 真机/构建验证 | 实测 `requireAuthentication` 在 Expo Go 下不可用（按 `SecureStore.d.ts:58-63`）；目标档必须 Development Build；如实记录，不虚构硬件背书 |
| T11 | 人工批准：单候选/一次性/短 TTL/重放 | 集成 | 二次使用同 nonce 拒绝；并发批准仅 1 成功 |
| T12 | AUTO_SAVE 默认关闭 | 配置 + 单测 | `auto_save_enabled=false`；普通有价值记忆为 `REQUIRE_APPROVAL` |
| T13 | 用户主动开启 AUTO_SAVE 后仍全检查 | 集成 | `policy_grants` 有效才放行；策略过期/范围外/撤销均拒绝；凭证仍 BLOCK |
| T14 | App 伪造「已授权」无效 | 集成 | 无服务端策略记录的 AUTO_SAVE 写入被拒 |
| T15 | 凭证候选 + 有效用户 grant + 有效策略 | 集成 | 仍 BLOCK，正式记忆零新增（D3） |
| T16 | 敏感 PII 无 `SENSITIVE_PII` 授权不写入 | 集成 | PENDING；仅单独人工授权可写入 |
| T17 | hash/version 不符、内容篡改、LEGACY 未扫描 | 集成 | `EXPIRED` / `LEGACY_RESCAN_REQUIRED`；不创建记忆 |
| T18 | BLOCK 哈希保护 | 单元 | 数据库无普通 SHA256 凭证摘要；`dedup_key` 不含可离线枚举的低熵标签；日志/异常/审计无原文 |
| T19 | 历史候选迁移与回滚 | 隔离副本 | 旧行 `LEGACY_UNSCANNED` 不可批准；回填后重新审批；回滚不删历史正式记忆 |
| T20 | 第三方传输：App→厂商出站脱敏 | 单测/集成 | `outbound_guard` 命中凭证即阻断；只记 category/计数 |
| T21 | 第三方传输：JME local vs llm 路径 | 集成 | `local` 无外部请求；`llm` 请求体已脱敏且被审计；如实披露两条路径 |
| T22 | 拒绝去重、实质变化重评 | 集成 | 同 `dedup_key` 不再骚扰；仅实质变化重新评估 |
| T23 | 网络超时回读收敛 | App 单测 | 保持 PENDING；重试前回读；已批准则收敛 |
| T24 | 数据库迁移与回滚 | App v7 / 服务端 v6 | 建表、索引、版本号正确；隔离副本回滚可逆且不删历史记忆 |
| T25 | JME-6 检索与三层降级回归 | 全量 | `npm test` / `tsc --noEmit` / JME pytest 全绿；检索链路行为不变 |

### 6.2 执行结果

**本轮未执行任何测试、构建、数据库操作或真机验证。没有测试报告、没有通过率、没有命令回显、没有验证结论。** T1–T25 均为待实施用例；第 5 节所有安全结论均为基于现有代码的静态设计推演，不是实测结果。设备签名、Secure Enclave 可用性、Expo Go 生物门控行为必须在目标设备上实测后才能定论。

---

## 7. 未完成事项

1. 设备授权档位（A 目标档 / B 过渡档 / C 降级档）尚未由用户按 D4 选定；Development Build 与必要新依赖未获批准。
2. Secure Enclave 私钥生成、`requireAuthentication` 在 Expo Go / Development Build / 真机上的实际行为**未实测**。
3. 服务端 HMAC 密钥的存放方式、轮换周期、`key_version` 前缀格式未定。
4. 首次可信配对的带外核对流程（谁核对指纹、在哪个界面）未设计完成。
5. 历史候选隔离副本只读检查**未执行**；回填是否允许修改历史候选 `content` 需用户单独授权。
6. `outbound_guard` 的阻断策略（整条消息阻断 vs 局部脱敏）与 LLM 提取模式切换的用户提示文案未定。
7. v6/v7 迁移失败与回滚演练未在隔离副本上验证；`MigrationRunner` 是否补显式事务/down 未评审。
8. 隐私说明最终文案未逐句审核；AUTO_SAVE 开关的二次确认交互未设计。
9. 与 161 条未提交 A′ 候选的提交边界、是否先固化基线仍待用户与 ChatGPT 决定。
10. JME-6 与 P0/P1 修复后的真机验收、T1.5–T1.8 真机验收仍未完成。

---

## 8. 风险清单（P0 / P1 / P2）

### P0（本轮已给出修订设计，实施前必须关闭）

| # | 风险 | 依据 | 关闭条件 |
| --- | --- | --- | --- |
| P0-1a | HMAC 共享密钥不构成设备授权，服务端泄露即全量伪造 | 003-A L2 设计 | 非对称优先 + 服务端只存公钥 + 撤销/轮换 |
| P0-1b | 设备签名不能证明真实人工点击；SecureStore ≠ Secure Enclave；Expo Go 生物门控不可用 | `SecureStore.d.ts:58-63`、`Crypto.d.ts:13-84`、`package.json` | 三档方案与限制如实写入；OS 门控 + 交互事件绑定 + 审计；不虚构保证 |
| P0-2 | 人工批准与 AUTO_SAVE 授权混用；App 可能自行声称已授权 | 003-A 单一 grant | 双授权对象分离 + 服务端唯一裁决 + 默认关闭 |
| P0-3 | 普通 SHA256 / 内容 dedup 泄漏低熵凭证；BLOCK 候选可能落原文 | `initial_import.py:19`、`sensitive.py:38-47` | HMAC 指纹 / 随机事件 ID / 不落原文 / 不生成内容摘要 |
| P0-4（承 003-A） | 提取阶段自动写正式记忆、凭证原文落候选库、actor 可伪造、审批非原子 | `engine.py:208-227,260-275,342-396`、`extraction.py:61-90` | 003-A 的 G1/G2、原子事务、统一闸门全部实施 |

### P1

| # | 风险 | 处置 |
| --- | --- | --- |
| P1-1 | 迁移新增列默认值让旧候选误入批准流程 | `scan_status='LEGACY_UNSCANNED'` + NULL 列 + 审批硬校验 |
| P1-2 | JME LLM 提取是第二条出本机路径，易被忽略 | 三条路径分列、出站脱敏、模式切换提示与审计、隐私如实披露 |
| P1-3 | `migration_service.py:333,367` 直接 `session.add` 绕过闸门 | 改走统一闸门 / 默认关闭导入写正文 |
| P1-4 | `PATCH /memories/{id}` 可把凭证写入既有正文 | `update()` 加闸门 |
| P1-5 | App 出站无凭证扫描 | `outbound_guard` |
| P1-6 | 规则漏报/误报；`SensitiveHit.value` 可能被误序列化 | 规则版本化 + 只用 `to_dict()` + 明确不保证全覆盖 |
| P1-7 | 服务端 `MigrationRunner` 无 down | 备份 + 人工回滚 SQL |
| P1-8 | 现有 pytest 断言自动 APPROVED | 实施时同步修订 |

### P2

| # | 风险 |
| --- | --- |
| P2-1 | 过渡档私钥可导出、进入 JS 内存；本机被完全控制时签名与生物门控均可被绕过 |
| P2-2 | 共享 Token 与设备密钥同时泄露时，授权层失效；依赖 BLOCK 与运维入口默认关闭兜底 |
| P2-3 | 本地 SQLite 未加密（只存脱敏原因与服务端标签，符合 `docs/spec/08` V1 方案） |
| P2-4 | 审计与服务端状态短暂不一致，以 `GET /candidates/{id}` 收敛 |
| P2-5 | 工作区未固化基线，叠加开发放大提交范围 |
| P2-6 | 隐私文案第三方传输口径需逐句审核 |
| P2-7 | 目标档新原生依赖与真机验收成本 |

---

## 9. 后续建议（分阶段实施，供用户与 ChatGPT 决策）

| 阶段 | 内容 | 验收门槛 |
| --- | --- | --- |
| **S0 决策** | 按 D4 选定设备授权档位；批准必要新依赖与 Development Build；确认配对/撤销/轮换流程；确认历史候选回填是否允许改数据 | 用户与 ChatGPT 书面结论；未获批准不得实施 |
| **S1 能力验证** | 真机/构建环境实测 Secure Enclave、`requireAuthentication`、Expo Go 限制、密钥对生成与签名 | 输出实测证据；若目标档不可行，明确降级到 B/C 并重新评审 |
| **S2 服务端闸门（P0-4/P0-3）** | 删自动 APPROVED；G1 前置凭证扫描；BLOCK 随机事件 ID；统一闸门覆盖 W1–W9；HMAC 指纹替换普通 SHA256 | T1–T4、T15、T18 通过；`/extract` 不新增正式记忆 |
| **S3 授权与原子审批（P0-1/P0-2）** | v6 迁移、device_registry、配对、双授权对象、`approve_atomic()` 10 步事务 | T5–T14、T17 通过；并发/重放/篡改确定性 |
| **S4 迁移与传输（P1）** | 隔离副本历史只读检查与回填评审；v7 迁移；`outbound_guard`；LLM 模式提示；隐私说明 | T19–T24 通过；回滚在副本上可逆且不删历史记忆；文案无绝对本地化表述 |
| **S5 App 决策与 UI** | 四态、气泡按钮、拒绝去重、状态恢复、AUTO_SAVE 默认关闭 | 首次上线普通有价值记忆一律人工审批；刷新状态一致 |
| **S6 安全验收** | T1–T25 全量 + `npm test` / `tsc --noEmit` / JME pytest + JME-6 检索降级回归 | 全部真实执行并留存输出；用户与 ChatGPT 审核通过后才允许开启 AUTO_SAVE |
| **S7 可选启用** | 用户主动开启 AUTO_SAVE | 仍执行全部安全检查；默认保持 false |

建议先固化当前 A′ 基线再开 S2；所有提交使用显式文件清单，禁止 `git add .`；不改模型/Provider/API Key/预算配置；不改凭证文件；不自动修改或删除历史记忆。

---

## 10. 实际保存路径

```
D:\JarvisAI\deliverables\reports\JarvisAI-P1-Task003A1-Final-Security-Review.md
```

本文件已真实生成。除此之外，本轮**修改文件为零**：未改业务代码、Python、数据库、配置、凭证、历史记忆及 Git 状态；未执行迁移、测试、服务启停；未开始任务 003-B 或任务 003 的代码实施。**等待用户与 ChatGPT 审核。**
