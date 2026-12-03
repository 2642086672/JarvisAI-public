# JarvisAI 项目总览

> 基线：2026-11-20，HEAD `7f813cd`。本文只描述当前仓库事实，不把路线图当现状。
> 相关文档：[`DEVELOPMENT-HANDOFF.md`](../../DEVELOPMENT-HANDOFF.md)、[`PRODUCT-FEATURE-INVENTORY.md`](./PRODUCT-FEATURE-INVENTORY.md)、[`SYSTEM-ARCHITECTURE.md`](../01-架构设计/SYSTEM-ARCHITECTURE.md)

---

## 1. 一句话定义

JarvisAI 是一个**个人自用、本地优先的 iPhone AI 助手**：聊天记录、Provider 配置和本地账本存在手机 SQLite；长期记忆存在同一台电脑上的 JME 本地服务（FastAPI + SQLite + Qdrant）；API Key 与 JME Token 只存 iOS Keychain。它不是多用户产品，不上架 App Store，不做云同步，也没有自建公网服务端。

参考对象是钢铁侠的 J.A.R.V.I.S.：安静、记得住事、知道自己花了多少钱。

---

## 2. 当前真实形态（不是 V1.0 规格里的形态）

V1.0 规格（`docs/spec/`）写于 2026-11-09，当时的设计是「纯 App 本地 SQLite，无服务端，不做向量检索」。实际开发已经演进为：

| 维度 | V1.0 规格（历史） | 当前实现（2026-11-17） |
|---|---|---|
| 前端 | React Native + Expo + TypeScript | 同左，Expo SDK 58，Expo Router，Zustand |
| 本地数据 | 单一 expo-sqlite | App 本地 SQLite（会话、消息、Provider、模型、价格、账本、Persona、设置） |
| 长期记忆 | App 内 `memories` 表 + FTS5 | **JME 独立本地服务**（`jme/data/jme.db`）为唯一权威记忆库；App 只经 HTTP 访问 |
| 检索 | FTS5 | JME：FTS5 中文索引 + 本地 Qdrant 向量 + RRF 混合检索，失败降级 FTS5 |
| 服务端 | 明确不做 | 本机 FastAPI 服务，默认 `127.0.0.1:8777`，共享 API Token |
| 向量 | 明确不做 | 已实现（FastEmbed / bge-small-zh-v1.5 / 本地 Qdrant 文件） |
| 智能体/工具 | 明确不做 | 仍不做工具调用与自主执行；JPA 只有规格，L0–L2 也未落地 |
| 语音 | 明确不做 | 仍不做；JMR 任务拆解明确把语音划到 JarvisAI 3.0 |
| 成本 | App 双账本 | App 侧真实请求有 20 元全局测试预算与流水；成本页未接真实读取；JME 侧另有 LLM 预算；JMR-06 是离线成本策略模块，未接入 |

> `[事实]` 以上差异来自当前代码与 `docs/JarvisAI-2.0-Authority-Spec.md` 的冲突裁决表。旧规格仍然保留，但**不能作为当前实现说明**。

---

## 3. 当前阶段

用一句话：**JarvisAI 2.0 的内部开发版可用，但未达到正式验收 / 生产可用。**

已经具备：

- iPhone 上可运行的 Expo Go 应用（四 Tab：对话、记忆、成本、设置）。
- 真实模型流式聊天：Provider 配置、Keychain 密钥、模型选择、上下文、停止/重生成/复制/删除、本地持久化。
- JME 权威记忆服务：提取候选、人工审批、去重/冲突、FTS+向量混合检索、生命周期、遗忘审批、已审批记忆保护。
- 本地成本账本与 20 元测试预算门禁；真实请求失败/取消也会结算，不伪装 0 成本。
- JMR 核心 Python 库：只读投影、去重/冲突/状态/摘要建议、幂等、暂停/恢复/取消、成本/审计补偿；**没有 HTTP 路由，没有 iOS 页面，未通过独立验收**。
- P1 统一治理代码：签名主体、SignedGrant、三层写入闸门、AuditBus、CostGovernor、TaskRegistry、只读投影；**默认关闭**。

尚未具备：

- 正式的人员级身份认证（只有共享 API Token，审批审计恒为 `NOT_VERIFIED`）。
- JKG 知识图谱（零代码，只有 Minimal 规格）。
- JPA 主动服务（零代码，只有 L0–L2 规格；L3–L5 永久禁止）。
- 语音输入输出、工具调用、自主执行。
- 自动模型路由（当前只有手动/默认模型选择）。
- iOS 端成本中心真实数据、备份/恢复、数据库恢复入口。
- JMR HTTP API / iOS JMR 页面 / JMR 独立验收。
- 从零开始安装 JME 的受支持引导路径（见 §7 与 `KNOWN-ISSUES.md` A-01）。

---

## 4. 用户视角：现在打开 App 能做什么

| 能做 | 不能做 / 限制 |
|---|---|
| 配置多个 OpenAI-compatible Provider（DeepSeek / OpenAI / 智谱 / 自定义） | 只支持 Chat Completions 协议；不支持 Responses API |
| 保存 API Key 到 iOS Keychain | 不能导出 Key；换机需重新录入 |
| 选择模型、发消息、看流式回复 | 没有自动按任务选模型；没有工具调用 |
| 多会话、重命名（首条消息自动生成标题）、删除会话 | 没有云同步；删会话不可恢复 |
| 停止生成、重新生成、复制、删除单条消息 | 没有分支对话树 |
| 切换内置/自定义 Persona | Persona 只影响提示词，不改变权限 |
| 配置 JME 地址与 Token，开启记忆检索/自动提取 | JME 默认关闭；真机需填局域网 IP，不能用 `127.0.0.1` |
| 浏览 JME 真实记忆（只读） | 记忆 Tab 不能新建/编辑/删除；只加载前 100 条 |
| 在 JME 管理页审批候选、归档/恢复/遗忘记忆 | **已审批记忆**的归档/恢复在 App 内会 403（前端未接 modification request 流程） |
| 看真实模型回复与聊天记录持久化 | 成本 Tab 明确显示「未接入」，不显示任何金额 |
| 切换主题（跟随系统/浅色/深色），重启保留 | 设置页仍有「只保存在内存中」的过时文案 |
| — | 没有账号、登录、云同步、语音、JKG、JPA、工具执行、备份/恢复 UI |

> 实机证据来自 `deliverables/reports/JarvisAI-2.0-iOS-TEST-02-Report.md`（HEAD `2d05c68`）：聊天真实 API、JME 读取、JME 审批写入、应用重进均取得 PASS；设置持久化当时 FAIL（主题未持久化），后续 iOS-REMEDIATION-01 已实现主题持久化，但**当前 HEAD 未重新做真机回归**。

---

## 5. 三个核心概念

### 5.1 JME：唯一权威长期记忆

- 位置：`jme/`（Python FastAPI + SQLite + Qdrant）。
- 权威表：`memory_records`；候选、审批事件、审计、生命周期派生表都在同一个 SQLite。
- App 本地 SQLite 的 `memories` 表是早期本地模型，**当前记忆 Tab 已改为只读 JME，不再使用本地演示数据**；但 `memoryStore.ts` / `createDemoMemories()` 死代码仍在磁盘上。
- 规则：抽取永不直接写正式记忆；候选必须经审批；已审批记忆的受保护字段只能走「申请单 → 一次性令牌 → 批准并执行」。

### 5.2 JMR：反思与治理（未完成）

- 位置：`jme/app/jmr/`。
- 能力：只读 JME 投影，产出 `PENDING` 的 merge / correction / summary 建议；不写 `memory_records` / `memory_candidates`。
- 现状：Python 库可用（有测试），但没有 `/api/v1/jmr/*` 路由，没有 Container 装配，没有 iOS 入口；JMR-01 独立验收 `BLOCKED`，JMR-04 `BLOCKED`，JMR-05/06 `CONDITIONAL`。
- **不要把 JMR 代码存在当成用户可使用功能。**

### 5.3 JKG / JPA：只有规格

- JKG：Person / Project / Event 三实体，`WORKS_ON` / `ATTENDS` / `BELONGS_TO` / `KNOWS` 四关系，`jkg_nodes` / `jkg_edges` / `jkg_edge_sources` 三表。零代码、零表、零路由。
- JPA：只开放 L0（被动响应）/ L1（主动分析）/ L2（建议卡片，进入现有审批），L3–L5 禁止。零代码、零路由、零页面。
- 任何「JKG 已实现」「JPA 已上线」的说法都与仓库事实不符。

---

## 6. 数据边界与隐私表述

准确表述：

> 数据默认本地持久化；发起模型请求时，App 会把必要的对话上下文发送给用户选择的模型服务商。

必须避免的表述：

- 「所有数据都只在本机」
- 「数据绝不离开设备」

事实补充：

- 会话、消息、Provider 配置、模型价格、本地账本、Persona、主题存手机 SQLite。
- API Key 与 JME Token 只进 iOS Keychain（SecureStore）。
- JME 的记忆、候选、审计存 `jme/data/jme.db`；Qdrant 向量是可重建索引。
- 如果用户在 JME 配置了远程 LLM 提取/反思，JME 会把选中的记忆文本发给该模型；默认未配置，走本地确定性引擎。
- 服务商可能按自己的隐私政策记录请求；这部分不受 App 控制。

---

## 7. 工程红线（当前仍有效）

来自 `docs/PROJECT.md`、`docs/spec/`、`DEVELOPMENT-HANDOFF.md` 与 V2.0 权威规格：

1. API Key 只进 SecureStore；不进源码、SQLite、日志、Git。
2. 价格不写死在业务代码；真实请求必须有价格，价格未知不按 0 放行。
3. 预算不足不静默放行；必须可见提示。
4. 路由不自动升级到更贵模型（当前也没有自动路由）。
5. 聊天记录不无差别写入长期记忆；必须候选 + 去重 + 审批。
6. 数据库升级只允许追加式 `ALTER` / `CREATE`，禁止 drop 重建。
7. JME 是唯一权威记忆库；JMR/JKG/JPA 只能读投影、产出建议，不得直写权威记忆。
8. 迁移执行入口冻结在 v6；新增表走独立版本线（如 forget / modification / P1），不得加 v7。
9. 共享 API Token 只证明「持 Token 的客户端」，不证明具体自然人；身份结论必须是 `NOT_VERIFIED`。
10. 不把测试通过等同于功能正确或安全验收通过。

---

## 8. 术语表

| 术语 | 含义 |
|---|---|
| JME | Jarvis Memory Engine，本机记忆服务，唯一权威记忆底座 |
| JMR | Jarvis Memory Reflection，反思/整理/治理模块（派生，未完成） |
| JKG | Jarvis Knowledge Graph，知识图谱（仅规格） |
| JPA | Jarvis Proactive Assistant，主动服务（仅规格，L0–L2） |
| Candidate | 候选记忆，`memory_candidates`，必须审批后才成为正式记忆 |
| Approved memory | `memory_records.source_candidate_id IS NOT NULL`，经候选审批链产生 |
| P1 Governance | 统一写入治理：TrustedPrincipal + SignedGrant + 三层门 + AuditBus + CostGovernor |
| 三层门 | ORM 事件门 / Engine `before_cursor_execute` / DBAPI `set_authorizer` |
| RRF | Reciprocal Rank Fusion，FTS 与向量结果融合 |
| micro-CNY | 1 元 = 1,000,000 的整数金额单位 |
| Provider | 模型服务商配置；协议当前只有 `openai_chat` |
| Persona | 人格提示词配置，决定表达风格，不授予权限 |
| 账本 | App 本地 `dev` / `runtime`；当前真实请求统一走 20 元测试预算（dev 一次性） |
| A 类问题 | 重大：核心功能、数据正确性/完整性、权限安全、数据丢失、关键流程不可用、严重回归 |
| B 类问题 | 轻微：UI 瑕疵、文案、非关键体验；按纪律不顺手修 |

---

## 9. 项目不是什么

- 不是多用户 SaaS，不做注册/登录/云同步。
- 不是公网服务，不提供 Web 端或后台管理系统。
- 不是通用 Agent 平台，没有工具执行、浏览器操作、文件操作、自动发消息。
- 不是「已经完成的 2.0」：JMR 未验收，JKG/JPA 未开发，成本/备份未闭环。
- 不是「测试全绿」：后端 3 个 JMR 历史失败、前端全量负载下 2 个时序失败仍存在。

---

*本文由 2026-11-17 只读盘点生成。事实以当前代码与 `TESTING-AND-QUALITY.md` 的实测输出为准。*
