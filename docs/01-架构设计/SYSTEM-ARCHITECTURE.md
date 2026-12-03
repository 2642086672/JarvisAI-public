# 系统架构

> 基线：2026-11-17，HEAD `71311ed`。本文描述**当前代码实际架构**；V1.0/V2.0 规格中的历史设计在末尾单独标注。
> 相关：[`PROJECT-OVERVIEW.md`](../00-项目总览/PROJECT-OVERVIEW.md)、[`DATABASE-DESIGN.md`](../02-技术规范/DATABASE-DESIGN.md)、[`API-REFERENCE.md`](../02-技术规范/API-REFERENCE.md)、[`SECURITY-AND-PERMISSIONS.md`](../02-技术规范/SECURITY-AND-PERMISSIONS.md)

---

## 1. 运行时拓扑

JarvisAI 不是单个进程，而是“手机 App + 电脑本机 JME 服务 + 外部模型 API”三部分：

```mermaid
flowchart LR
  subgraph Phone["iPhone（Expo Go / React Native）"]
    UI["Expo Router 页面\n四 Tab + Stack"]
    Store["Zustand Stores\nchat / provider / persona / jme / settings"]
    LocalDB[("App SQLite\nexpo-sqlite v6")]
    Keychain[("iOS Keychain\nSecureStore")]
    Engine["RealChatEngine\n上下文 + 预算 + SSE"]
  end

  subgraph PC["Windows 本机（默认 127.0.0.1:8777）"]
    API["JME FastAPI\n/api/v1/*"]
    JME[("JME SQLite\njme/data/jme.db")]
    Qdrant[("本地 Qdrant\n可重建向量索引")]
    FastEmbed["FastEmbed\nbge-small-zh-v1.5"]
    JMR["JMR 核心库\n无 HTTP"]
  end

  Provider["外部模型服务商\nOpenAI-compatible /chat/completions"]

  UI --> Store
  Store --> LocalDB
  Store --> Keychain
  Store --> Engine
  Engine -->|"HTTPS + Bearer Key"| Provider
  Engine -->|"HTTP + X-API-Token\n(可选，检索/提取)"| API
  UI -->|"HTTP + X-API-Token\n(JME 管理)"| API
  API --> JME
  API --> Qdrant
  API --> FastEmbed
  JMR -.->|"只读投影 / 未装配"| JME
  Keychain -.->|"JME Token"| API
```

关键事实：

- App 的聊天请求**直接从手机发往模型服务商**，不经过 JME，也不经过自有网关。
- JME 是独立本机服务，默认只绑定 `127.0.0.1`；真机测试需显式 `JME_LAN_TEST=1` + 防火墙规则。
- JME 的 Qdrant 是本地嵌入式文件存储，不是独立服务；向量索引可重建，SQLite 才是权威。
- JMR 目前只是 `jme/app/jmr/` 的 Python 库，**没有进入 HTTP 路由 / Container / 启动路径**。

---

## 2. 逻辑分层

```mermaid
flowchart TB
  subgraph Frontend["前端 src/ + app/"]
    P["页面层 app/**\n只渲染与事件分发"]
    F["功能层 src/features/**"]
    S["状态层 src/stores/**\nZustand"]
    SV["服务层 src/services/**\nai / providers / jme / budget / database / security / repositories"]
    T["类型层 src/types/**"]
  end

  subgraph Backend["后端 jme/app/"]
    R["HTTP 路由 app/api/routes/**"]
    SC["Schemas app/schemas/**"]
    SVC["业务服务 app/services/**"]
    REPO["仓储 app/repositories/**"]
    CORE["跨层核心 app/core/**"]
    DB["数据库 app/database/**\nORM + 迁移定义"]
    GOV["P1 治理 app/governance/**\n默认关闭"]
    JMR["JMR app/jmr/**\n未装配"]
  end

  P --> F --> S --> SV
  SV --> T
  R --> SC
  R --> SVC
  SVC --> REPO --> DB
  SVC --> CORE
  SVC --> GOV
  JMR --> GOV
  JMR --> REPO
  SV -. HTTP .-> R
```

### 2.1 前端技术栈

| 层 | 选型 | 证据 |
|---|---|---|
| 框架 | React Native 0.88.1 + Expo SDK 58 | `package.json`、`app.json` |
| 语言 | TypeScript ~6.0.3，`strict` + `noUncheckedIndexedAccess` | `tsconfig.json` |
| 路由 | Expo Router ~58.0.30，typedRoutes | `package.json`、`app/_layout.tsx` |
| 状态 | Zustand 5.1.0 | `src/stores/*` |
| 本地库 | expo-sqlite ~58.0.15，WAL | `src/services/database/*` |
| 密钥 | expo-secure-store ~58.0.2 | `src/services/security/apiKeyStore.ts` |
| UI 图标 | expo-symbols（SF Symbols） | `app/(tabs)/_layout.tsx` |
| 请求 | `fetch` + `ReadableStream`，无 axios | `openAICompatibleAdapter.ts` |
| 测试 | Jest 30.5.2 + jest-expo + RNTL 14.1.0 | `jest.config.js` |
| 构建 | Expo Go 托管；无 `eas.json` / `ios/` 工程 | 仓库事实 |

### 2.2 后端技术栈

| 层 | 选型 | 证据 |
|---|---|---|
| Web | FastAPI ≥0.115 + Uvicorn ≥0.30 | `jme/requirements.txt` |
| ORM | SQLAlchemy 2.x | `jme/app/database/models.py` |
| 数据库 | SQLite（WAL、外键、FTS5） | `connection.py`、`migrations.py` |
| 向量 | 本地 Qdrant + FastEmbed（ONNX CPU） | `vector_store.py`、`embedding.py` |
| 校验 | Pydantic 2.x | `schemas/*` |
| 测试 | pytest 9.x + pytest11 门禁分发包 | `jme/pytest.ini`、`p0_gate_dist/` |
| 运行 | 工厂模式 `create_app()`，`python -m app.main` | `main.py` |

### 2.3 数据层

| 存储 | 内容 | 是否权威 |
|---|---|---|
| App SQLite | 会话、消息、Provider、模型、价格、账本、Persona、设置 | App 本地状态权威 |
| JME SQLite | 记忆、候选、审批事件、审计、生命周期派生表、P1 表 | **长期记忆唯一权威** |
| Qdrant 本地文件 | 记忆向量 | 否，可重建索引 |
| SecureStore | Provider API Key、JME Token | 密钥唯一位置 |
| 文件系统 | 备份、导出、模型缓存、日志 | 运维产物 |

---

## 3. 一次真实聊天请求的数据流

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户
  participant UI as ChatScreen
  participant CS as chatStore
  participant CE as RealChatEngine
  participant PR as ProviderRepository
  participant KS as SecureStore
  participant BG as BudgetGuard
  participant JME as JME
  participant P as 模型服务商

  U->>UI: 输入消息并发送
  UI->>CS: sendMessage(text)
  CS->>CE: preflight(preferredModelId)
  CE->>PR: 解析 Provider / Model / Price / FX
  CE->>KS: hasApiKey(providerId)
  CE->>BG: status()
  alt 缺 Provider / Key / 价格 / 预算
    CE-->>CS: 失败原因
    CS-->>UI: 中文提示（不创建请求）
  else 通过
    CS->>PR: getChatSystemPrompt / getActivePersona
    CS->>JME: 可选：hybrid-search(最后一条用户消息)
    JME-->>CS: 记忆片段（失败则为空）
    CS->>CE: run(history, model, signal)
    CE->>BG: reserve(估算输入 + 最大输出)
    CE->>P: POST /chat/completions stream=true
    P-->>CE: SSE delta...
    CE-->>CS: onDelta 增量
    CS-->>UI: 实时追加消息
    CE->>BG: settle(usage 或 estimated)
    CE-->>CS: 结果（content / usage / cost）
    CS->>CS: 持久化消息 + 会话
    CS->>JME: 可选：异步 /extract（仅候选）
  end
```

关键约束：

- `preflight` 四项硬门槛：Provider、Key、价格、预算；缺一不发请求。
- 预算先 `reserve`（按最大输出估算），再请求；成功/失败/取消都必须 `settle`。
- usage 缺失时按本地估算，`usage_source='estimated'`，不伪装官方数据。
- 记忆检索失败静默降级，不阻断聊天。
- 记忆提取是异步、非阻塞、去重、并发上限 2；只产生候选。

---

## 4. JME 写入与审批数据流

### 4.1 候选 → 正式记忆

```mermaid
flowchart TD
  A["聊天消息 / 手动导入"] --> B["POST /memories/extract"]
  B --> C["敏感信息扫描\n凭证 BLOCK / PII HOLD"]
  C -->|"凭证命中"| D["仅写 block_events\n不入候选"]
  C -->|"可处理"| E["规则引擎 / LLM 抽取"]
  E --> F["去重 / 冲突检测\ndedup.py"]
  F --> G[("memory_candidates\nPENDING / REJECTED")]
  G --> H["用户审批\nPOST /candidates/{id}/approve"]
  H --> I["ApprovalService\n单事务 + 指纹 + 授权校验"]
  I --> J[("memory_records\nsource_candidate_id 写入")]
  I --> K[("approval_events\n审计")]
```

要点：

- 抽取**永不直接写** `memory_records`。
- 自动保存（`auto_save_enabled`）默认关闭；历史上按置信度自动批准的逻辑已移除。
- PII 候选目前 fail-closed：`SENSITIVE_PII` 双授权未接入，无法通过普通审批放行。
- 审批是唯一把候选变成正式记忆的入口；正式记忆的 `source_candidate_id` 是“已审批”的技术判据。

### 4.2 已审批记忆的受控修改

```mermaid
flowchart LR
  A["已审批记忆\nsource_candidate_id != NULL"] --> B["创建申请单\nPOST /memories/{id}/modification-requests"]
  B --> C["冻结 proposed_changes_json\n返回一次性 token"]
  C --> D["用户批准\nPOST /modification-requests/{id}/approve"]
  D --> E["校验 token / 状态 / 内容未变"]
  E --> F["单事务写入冻结值\nsource_candidate_id 不变"]
  F --> G["审计 before/after"]
  A -. "PATCH 受保护字段" .-> H["403 approved_memory_protected"]
  A -. "PATCH + 旧桥接头" .-> I["403 patch_bridge_removed"]
  A -. "archive / restore / expiry 需对应申请单" .-> J["否则 403"]
```

要点：

- PATCH 桥接已删除；不存在“凭据 + 客户端载荷”的授权组合。
- 未审批记忆（`source_candidate_id IS NULL`）的 PATCH 行为保持不变。
- 内部合法流程（merge / correction / forget / expiry / summary）用 `internal_write(reason)` 上下文，不伪造申请单。

### 4.3 遗忘

```mermaid
flowchart LR
  A["用户点遗忘"] --> B["POST /memories/{id}/forget-requests\n不修改记忆"]
  B --> C["返回一次性 confirmation_token"]
  C --> D["用户确认\nPOST /forget-requests/{id}/approve"]
  D --> E["校验 token / 非人类来源 / 状态"]
  E --> F["软删除 status=DELETED\n写审计 / 尝试移除向量"]
  F --> G["EXECUTED"]
  C --> H["拒绝\nPOST /forget-requests/{id}/reject → REJECTED"]
```

- 唯一能把记忆置为 DELETED 的路径是 `ForgetApprovalService.approve()`。
- 旧 `DELETE /memories/{id}` 与 `/forget` 仍存在，但必须携带已批准申请单 + token，且单条。
- 向量移除在事务提交后 best-effort；失败可靠 `index/reconcile` 修复。

---

## 5. JME 检索架构

```mermaid
flowchart TB
  Q["用户当前消息"] --> FTS["FTS5 中文索引\nmemory_records_fts_zh"]
  Q --> VEC["FastEmbed 向量"]
  VEC --> QD[("Qdrant 本地集合")]
  FTS --> RRF["RRF 融合\nk=60"]
  QD --> RRF
  RRF --> RANK["排序 / 类型加权 / Persona 策略"]
  RANK --> CTX["buildMemoryContext\n条数 + 字符预算"]
  CTX --> PROMPT["Persona system prompt\n[JME 长期记忆上下文]"]
  PROMPT --> MODEL["模型请求"]
  FTS -. "向量不可用" .-> DEG["降级为纯 FTS5"]
  DEG --> RANK
```

- 只检索 ACTIVE 记忆；不加载全库。
- 检索超时默认 3s；失败返回 null，聊天继续。
- Persona 有不同策略：JARVIS 8 条/3000 字符；minimal 3 条/1200 字符；其余 8 条/2800–3000 字符。
- 记忆内容不能覆盖系统安全规则或工具授权规则。

---

## 6. JMR 设计中的数据流（未装配）

```mermaid
flowchart LR
  JME[("memory_records\n权威")] --> P["ReadOnlyProjection.for_module('JMR')\n只读投影"]
  P --> D["detectors.py\n去重 / 冲突 / 状态 / 分组"]
  D --> S["JMRService.run()\n任务 / 成本 / 审计补偿"]
  S --> T1[("memory_merges\nPENDING")]
  S --> T2[("memory_corrections\nPENDING")]
  S --> T3[("memory_summaries\nPENDING")]
  T1 -. "用户审核 + 审批链" .-> JME
  T2 -. "用户审核 + 审批链" .-> JME
  T3 -. "用户审核 + 审批链" .-> JME
```

- JMR 不写 `memory_records` / `memory_candidates`；派生行恒 `PENDING`。
- JMR 使用现有 `TaskRegistry` / `CostGovernor` / `AuditBus`，但需要调用方显式补偿；它不是完整 Agent Runtime。
- **当前没有 HTTP 路由，也没有 Container 装配**；上图是代码设计路径，不是线上路径。

---

## 7. 模块依赖规则

### 7.1 允许

- `app/**` → `src/features/**` → `src/stores/**` → `src/services/**`。
- `src/services/**` → `src/types/**`。
- JME `routes` → `schemas` → `services` → `repositories` → `database`。
- JME `services` → `core`。
- JMR → `ReadOnlyProjection` / `TaskRegistry` / `CostGovernor` / `AuditBus` + 三张派生表 ORM。
- 派生模块 → 现有审批体系 → P1 治理 → 权威记忆。

### 7.2 禁止

- JME 不得 import JMR / JKG / JPA。
- JMR / JKG / JPA 不得 import `MemoryRepository` 写方法，不得直接写 `memory_records` / `memory_candidates`。
- App 不得建立第二套权威记忆库；本地 SQLite 的 `memories` 表不是 JME 权威库。
- 不得把 Qdrant 当权威；SQLite 失败时不得用向量回滚已提交结论。
- 不得在 `p1_gate.py` 中 import 应用模块（避免循环导入）。

---

## 8. 状态与开关

| 开关 | 默认 | 作用 | 影响 |
|---|---|---|---|
| `JME_DIRECT_WRITE_ENABLED` | off | POST/PATCH `/memories` | 关闭时 403 `direct_write_disabled` |
| `JME_LIFECYCLE_IMPORT_ENABLED` | off | `/memories/import` | 关闭时 403 `lifecycle_write_disabled` |
| `JME_LIFECYCLE_MERGE_ENABLED` | on | `/merges/confirm` | 关闭时 403 |
| `JME_LIFECYCLE_SUMMARY_REVIEW_ENABLED` | on | `/summaries/{id}/review` | 关闭时 403 |
| `JME_LIFECYCLE_CORRECTION_RESOLVE_ENABLED` | on | `/corrections/{id}/resolve` | 关闭时 403 |
| `JME_AUTO_SAVE_ENABLED` | off | 候选自动保存 | 当前没有自动批准路径；保持 off |
| `JME_P1_GOVERNANCE_ENABLED` | off | P1 治理激活 | 启用会改变写入行为；必须先评估 |
| `JME_LAN_TEST` | off | 绑定 0.0.0.0 + `/api-test` | 需管理员防火墙；测试后 stop |
| `JME_ALLOW_REMOTE` | off | 允许非回环绑定 | 单独使用 `JME_LAN_TEST` 时自动放行 |
| App JME `enabled` | off | 全部 JME 功能 | 关闭时聊天不访问 JME |
| App JME `memorySearchEnabled` | on | 聊天前检索 | 受总开关约束 |
| App JME `autoExtractionEnabled` | off | 聊天后提取 | 受总开关约束 |

---

## 9. 运行与部署方式

### 9.1 当前开发运行

```bash
# 前端（Expo Go / LAN）
cd D:/JarvisAI
npm install
npx expo start --lan

# 后端（JME，工厂模式）
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m app.main

# 后端全量测试
./.venv/Scripts/python.exe -m pytest -q
```

- 前端是 **Expo Go 托管**，没有 `ios/` 工程、没有 `eas.json`、没有 ipa/TestFlight 流程。
- JME 默认绑定 `127.0.0.1:8777`；真机需要 `JME_LAN_TEST=1` + `scripts/start_lan_test.ps1` + 防火墙规则，结束后 `stop_lan_test.ps1`。
- JME 启动**不建库、不迁移**；新环境需要既有 `jme/data/jme.db` 或单独批准的初始化方案（A-01）。

### 9.2 生产部署（未实现）

| 项 | 状态 |
|---|---|
| 公网服务 | 不做（设计上仅本机） |
| 反向代理 / TLS | 无 |
| 容器 / systemd / Windows 服务 | 无正式部署单元 |
| 备份/恢复自动化 | 无（只有 JME 脚本） |
| 监控/告警 | 无 |
| CI/CD | 无 |
| iOS 分发 | 未做 EAS/TestFlight/ipa |

> 因此当前只能称“开发环境可运行”，不能称“可部署生产”。

---

## 10. 当前架构与历史规格的差异

| 主题 | 历史规格 | 当前事实 |
|---|---|---|
| 服务端 | V1.0 明确不做 | JME 本机 FastAPI 已存在 |
| 向量 | V1.0 不做 | 已实现 Qdrant + FastEmbed |
| 记忆权威 | V1.0 App SQLite | JME SQLite 唯一权威 |
| 智能体 | V1.0 不做 | 仍不做工具/自主执行；JPA 仅规格 |
| 成本 | 双账本 | App 20 元测试预算 + JME LLM 预算 + JMR-06 离线策略，三套口径未统一 |
| 备份 | 默认加密 | App 未实现；JME 脚本有明文 SQLite 备份/恢复 |
| 身份 | 无账号 | 共享 Token；P1 签名授权代码有但未接审批 |

> 这些差异是 2026-11-12 V2.0 Authority Spec 已承认的升级，不是本次文档自行改架构。凡涉及冻结条款的变更，仍需负责人批准。

---

*架构事实以代码为准；`[推断]` 处已在文中标注。*
