# JarvisAI 2.0 · 全项目盘点与交接汇总

> **唯一汇总报告**：本文汇总 2026-11-17 全项目只读盘点的结论，供 ChatGPT、WorkBuddy 及其他开发 Agent 接手使用。
>
> | 项 | 值 |
> |---|---|
> | 项目目录 | `D:\JarvisAI` |
> | 分支 / HEAD | `main` / `71311ed` |
> | 盘点日期 | 2026-11-17 |
> | 执行模型 | 会话环境声明：DeepSeek V4.1 Flash（provider `opencode-go`，model ID `deepseek-v4.1-flash`，会话标记 `1017`）；服务端具体构建无法独立核实 |
> | 任务性质 | 只读盘点 + 文档建设；未改业务代码、数据库、测试、运行环境；未 commit / push / deploy |
> | 详细文档 | `docs/` 下 20 份当前事实文档（见附录 A） |
>
> **阅读顺序**：本文 → `docs/DEVELOPMENT-HANDOFF.md` → `docs/PRODUCT-FEATURE-INVENTORY.md` → 按模块读专项文档。

---

## 1. 执行摘要

### 1.1 一句话结论

**JarvisAI 当前是一个“聊天 + JME 记忆闭环可用、但安全与治理未收口、JMR 未验收、JKG/JPA 未开发、且新环境无法从零启动”的 2.0 内部开发版。**

### 1.2 当前可用闭环

`Provider 配置 → 真实模型流式聊天 → 本地 SQLite 持久化 → 20 元预算门禁 → JME 记忆检索/候选审批/遗忘`

### 1.3 最重要的五个事实

1. **JME 是唯一权威记忆底座**，App 本地 SQLite 不是第二套权威记忆库。
2. **JMR 只有 Python 库**：没有 `/api/v1/jmr/*`、没有 iOS 页面、未通过独立验收；3 个后端测试仍失败。
3. **JKG / JPA / 语音 / 工具调用 / 自动模型路由均为零实现或仅规格**。
4. **新环境无法从零启动 JME**：`jme.db` 不在 Git，四个迁移入口全部 `MigrationBlocked`，`upgrade_to_v6.py` 只支持 v5→v6。
5. **签名密钥已泄露到 Git 历史且未轮换**：`2d05c68:jme/.p1_grant_key` 可取回，已推送 `origin/main`。

### 1.4 当前测试基线

| 项 | 结果 |
|---|---|
| 后端 | **998 收集 / 995 通过 / 3 失败 / 0 skipped** |
| 3 个失败 | 均为 JMR 历史失败（阈值、metadata extra、暂停续跑幂等） |
| 前端 `tsc` | 退出码 0 |
| 前端 Jest | **465 通过 / 2 失败 / 4 skipped / 471 total** |
| 前端 2 个失败 | `providerEditScreen.test.tsx` 负载下时序波动；单文件重跑 7/7 通过 |
| 门禁 | 27/27 安全用例 + 40/40 整改用例，filters=none |

> 不能把“995 通过”写成“全绿”；3 个失败是真实功能问题，只是 JMR 未接入用户链路。

---

## 2. 项目定位与边界

### 2.1 是什么

个人自用、本地优先的 iPhone AI 助手：

- React Native + Expo + TypeScript 前端；
- 本机 JME 服务（FastAPI + SQLite + Qdrant）负责长期记忆；
- 聊天请求由手机直连外部 OpenAI-compatible 模型服务商；
- API Key 与 JME Token 只存 iOS Keychain；
- 无账号、无云同步、不上架 App Store。

### 2.2 不是什么

- 不是多用户 SaaS / 公网服务；
- 不是通用 Agent 平台：没有工具执行、浏览器操作、文件操作、自动发消息；
- 不是“所有数据只在本机”：模型请求会把必要上下文发给所选服务商；
- 不是“已完成 2.0”：JMR 未验收，JKG/JPA 未开发，成本/备份/身份未闭环；
- 不是“测试全绿”：后端 3 个失败、前端 2 个时序失败仍存在。

### 2.3 与 V1.0 规格的差异

| 主题 | V1.0 规格（历史） | 当前实现 |
|---|---|---|
| 服务端 | 明确不做 | 本机 JME FastAPI 已存在 |
| 长期记忆 | App 本地 `memories` 表 | JME SQLite 唯一权威 |
| 向量 | 明确不做 | Qdrant + FastEmbed 已实现 |
| 智能体/工具 | 明确不做 | 仍不做工具/自主执行 |
| 语音 | 明确不做 | 仍不做，属 3.0 |
| 成本 | App 双账本 | 20 元测试预算 + JME LLM 预算 + JMR-06 离线策略（三套口径未统一） |

> 旧规格保留为历史；当前事实以 `docs/` 与代码为准。

---

## 3. 全项目功能状态

### 3.1 分类统计

| 状态 | 数量 | 说明 |
|---|---:|---|
| F1 已完整实现、可实际使用 | 3 | 四 Tab 导航、Stack 路由、404 兜底 |
| F2 前后端已实现、未完整验收 | 31 | 聊天、Provider、JME 读取/审批/遗忘、主题等 |
| F3 仅后端/基础能力 | 20 | JME 生命周期、修改申请、审计、JMR 核心库、P1 治理 |
| F4 仅前端界面 | 0 | 无纯前端独立可用功能 |
| F5 部分实现 | 4 | 已审批记忆归档、按会话关记忆、汇率、003-C 接入 |
| F6 仅设计 | 3 | 自动模型路由、JKG、JPA |
| F7 尚未实现 | 12 | 成本展示、备份/恢复、新环境初始化、JMR API/UI、语音、工具、CI 等 |
| **合计** | **73** | 逐项明细见 `docs/PRODUCT-FEATURE-INVENTORY.md` |

> F1 只有 3 项，是因为采用严格口径：必须是“当前 iOS App 中实际可用且不依赖未验收能力”。大量功能代码存在但未在当前 HEAD 真机验收，归入 F2。

### 3.2 按模块的关键功能状态

| 模块 | 功能 | 状态 | 备注 |
|---|---|---|---|
| iOS 外壳 | 四 Tab / Stack / 404 | F1 | 实机导航曾 PASS |
| iOS 外壳 | 主题切换 + 持久化 | F2 | 自动化通过；未真机重测 |
| 对话 | 真实模型流式聊天 | F2 | iOS-TEST-02 T01 PASS（旧 HEAD） |
| 对话 | 多会话 / 消息持久化 | F2 | SQLite；删除不可恢复 |
| 对话 | 停止 / 重生成 / 复制 / 删除 | F2 | 已实现 |
| 对话 | 模型选择 / 默认模型 | F2 | 无自动路由 |
| 对话 | Persona | F2 | 5 内置 + 自定义；只影响提示词 |
| 对话 | JME 记忆注入 | F2 | 默认 JME 关；失败降级 |
| 对话 | 聊天后自动提取 | F2 | 默认关；只产生候选 |
| 对话 | 按会话关闭记忆 | F5 | `memory_mode` 列存在，未使用 |
| 对话 | 自动模型路由 | F6 | 仅 V1.0 设计 |
| Provider | CRUD / 预设 / Keychain | F2 | 只支持 OpenAI-compatible |
| Provider | 模型探测 / models.dev 同步 | F2 | 第三方数据；缺失不按 0 |
| Provider | 连接测试 / 预算 | F2 | 真实 API；消耗预算 |
| 成本 | 20 元预算 / 预留 / 结算 | F2 | 真实请求可用 |
| 成本 | 成本中心 / 流水 UI | F7 | 页面明确“未接入” |
| JME | 健康检查 / 设置 | F2 | 真机需局域网 IP |
| JME | 记忆 Tab 只读 | F2 | 只取前 100 条 |
| JME | 候选审批 | F2 | iOS-TEST-02 T03 PASS |
| JME | 记忆归档 / 恢复 | F5 | 已审批记忆 403 |
| JME | 遗忘两步 | F2 | 申请 ≠ 删除 |
| JME | 抽取 / 去重 / 冲突 | F3 | 后端 + 聊天自动提取 |
| JME | FTS5 / 混合检索 | F3 | Qdrant 降级 FTS |
| JME | 总结 / 纠正 / 合并 / 过期 | F3 | App 无入口 |
| JME | 修改申请 / 已审批保护 | F3 | App 未接 |
| JME | 审计 / 导入导出 / 索引维护 | F3 | 后端 |
| JME | P1 统一治理 | F3 | 默认关闭 |
| JMR | 核心库 / 检测 / 调度 / 成本 / 隐私 | F3 | 无 HTTP/UI；3 失败 |
| JMR | HTTP / iOS / 验收 | F7 | 未完成 |
| JKG | 三表四关系 | F6 | 零代码 |
| JPA | L0–L2 | F6 | 零代码；L3–L5 禁止 |
| 语音 | STT/TTS | F7 | 明确 3.0 |
| 工具 | tools / 执行 | F7 | 未实现 |
| App | 备份 / 恢复 / 恢复入口 | F7 | 占位页，无入口 |
| 运维 | 新环境初始化 / CI / 部署 | F7 | A-01；无 CI |

---

## 4. 技术架构

### 4.1 运行时拓扑

```mermaid
flowchart LR
  subgraph Phone["iPhone"]
    UI["Expo Router 四 Tab"]
    Store["Zustand"]
    DB[("App SQLite")]
    Key[("Keychain")]
    Engine["RealChatEngine"]
  end
  subgraph PC["Windows 本机"]
    API["JME FastAPI\n127.0.0.1:8777"]
    JME[("JME SQLite\n权威记忆")]
    Q[("Qdrant\n可重建")]
    FE["FastEmbed"]
    JMR["JMR 核心库\n无 HTTP"]
  end
  P["外部模型服务商"]
  UI --> Store
  Store --> DB
  Store --> Key
  Store --> Engine
  Engine -->|"HTTPS/SSE"| P
  Engine -->|"HTTP + Token\n可选记忆"| API
  UI -->|"HTTP + Token"| API
  API --> JME
  API --> Q
  API --> FE
  JMR -.-> JME
```

### 4.2 技术栈

| 层 | 选型 |
|---|---|
| 前端 | React Native 0.88.1 + Expo SDK 58 + TypeScript 6 strict + Expo Router + Zustand |
| 本地库 | expo-sqlite ~58.0.15（WAL，schema v6） |
| 密钥 | expo-secure-store（iOS Keychain） |
| 后端 | FastAPI + SQLAlchemy 2 + SQLite + Pydantic 2 |
| 向量 | 本地 Qdrant + FastEmbed（bge-small-zh-v1.5，512 维） |
| 测试 | pytest 9 + pytest11 门禁；Jest 30 + jest-expo + RNTL 14 |
| 构建 | Expo Go 托管；无 `eas.json` / `ios/` / CI |

### 4.3 分层与依赖

```text
app/ 页面 → src/features → src/stores → src/services → src/types
JME routes → schemas → services → repositories → database
services → core
JMR → 只读投影 / TaskRegistry / CostGovernor / AuditBus → 三张派生表
派生模块 → 审批/治理 → 权威记忆（不得直写）
```

**禁止：** JME import JMR/JKG/JPA；派生模块 import `MemoryRepository` 写方法；App 建第二套权威记忆库；Qdrant 当权威。

### 4.4 聊天数据流（要点）

1. `preflight`：Provider、Key、价格、汇率、预算五项检查。
2. 构建 system prompt：安全规则 → 工具授权规则 → 基础指令 → Persona → JME 记忆。
3. 裁剪历史（最新优先，预留输出 token）。
4. 预算 `reserve` → Provider SSE → `onDelta` → `settle`。
5. 失败/取消也结算；usage 缺失标 `estimated`。
6. 持久化消息/会话；可选异步 `/extract` 产生候选。

### 4.5 JME 写入与保护（要点）

```text
抽取 → 候选（PENDING）→ 用户审批 → 单事务写 memory_records（source_candidate_id）
已审批记忆 → 受保护字段 → 申请单（冻结 proposed_changes）→ approve → 只写冻结值
普通 PATCH 受保护字段 → 403；旧 PATCH 桥接头 → 403 patch_bridge_removed
遗忘 → 申请（一次性 token）→ approve → 软删除 DELETED
```

---

## 5. 数据库与 API 摘要

### 5.1 三套存储

| 存储 | 内容 | 权威 |
|---|---|---|
| App SQLite | 会话、消息、Provider、模型、价格、账本、Persona、设置 | App 本地状态 |
| JME SQLite | 记忆、候选、审批、审计、生命周期、P1 表 | **长期记忆唯一权威** |
| Qdrant | 记忆向量 | 否，可重建 |

### 5.2 JME 版本与表

- `schema_migrations = [1..6]`；`PRAGMA user_version = 0`（JME 不用它）。
- `MIGRATIONS` 冻结 v6，**不得新增 v7**。
- JW-01 `memory_forget_requests`、JW-03 `memory_modification_requests`、P1 `p1_tasks` 走独立版本线。
- 当前本地库 32 张表；`memory_records` 172 行（ACTIVE 169 / DELETED 3）。
- 当前未安装 `memory_forget_requests` / `memory_modification_requests`（未调用过对应 API）。

### 5.3 App SQLite

- `CURRENT_SCHEMA_VERSION = 6`。
- 核心表：`app_settings`、`providers`、`models`、`model_prices`、`conversations`、`messages`、`budget_periods`、`api_usage_logs`、`budget_reservations`、`budget_overrides`、`personas`。
- `memories` / `memory_candidates` / `memories_fts` 是 v1 遗留，当前 UI 不读；`memoryStore.ts` / `costStore.ts` 是死代码。

### 5.4 JME API

- 共 **79 个 route 装饰器**（含条件注册的 `/api-test` 两条）。
- 认证：除 `/health` 外，全部 `/api/v1/*` 需 `X-API-Token` 或 `Bearer`。
- 响应：`{data}` / `{data, meta}` / `{error:{code,message,details}}`。
- 端点组：记忆 CRUD/搜索、抽取/候选/审批、混合检索/索引、总结/纠正/合并、过期/归档/遗忘、导入导出、遗忘申请、修改申请、来源、P1 治理。
- **不存在** `/api/v1/jmr/*`、`/jkg/*`、`/jpa/*`、`/cost/*`。
- 默认关闭：`POST/PATCH /memories`、`/import`；遗忘/修改申请需一次性 token；已审批记忆受保护。

> 完整端点、参数、错误码见 `docs/API-REFERENCE.md`。

---

## 6. AI 模型接入与路由

| 问题 | 答案 |
|---|---|
| 协议 | 只支持 OpenAI-compatible **Chat Completions** |
| Responses API | 不支持 |
| 厂商 | DeepSeek / OpenAI / 智谱预设 + Custom；LongCat、OpenCode Go 走 Custom |
| 自动路由 | **没有**；会话指定 → 默认模型 → 默认 Provider 首个启用模型 |
| 按任务类型选模型 | 没有 |
| 自动降级/升价 | 没有 |
| 工具调用 | 没有 |
| 流式 | SSE；优先 `expo/fetch`，否则全局 fetch |
| 重试 | 不自动重试；手动重试 = 新请求 |
| 超时 | 聊天默认总超时 120s；模型级首包/空闲字段存在，是否真正接入待核实 |
| 价格 | `model_prices` 表；未知不按 0 |
| Key | SecureStore；不进 SQLite/日志 |
| 预算 | 20 CNY；50/80/90/100；100% 硬停 |
| 成本公式 | micro-CNY；缓存价缺失按输入价；USD 需汇率 |

**模型选择优先级：**

1. 会话指定 `model_id`（enabled + Provider enabled）
2. `route.default_model_id`
3. 默认 Provider 首个启用模型
4. 任意启用 Provider 首个启用模型

**没有的东西：** 自动路由、按任务类型、`role_tag` 路由、故障转移、自动重试、工具/图像输入。

---

## 7. JME 记忆系统

### 7.1 已实现

- 六类记忆：PROFILE / SEMANTIC / EPISODIC / PROJECT / WORKING / REFLECTION。
- 状态：ACTIVE / ARCHIVED / DELETED / MERGED；软删除。
- 抽取：本地确定性规则 + 可选 LLM；凭证 BLOCK；PII HOLD；只产生候选。
- 去重/冲突：Jaccard ≥0.82 重复；包含度 ≥0.65；冲突共享显著 token 且相似度 ≤0.80。
- 审批：唯一创建正式记忆；单事务；指纹校验；`source_candidate_id` 证明。
- 检索：FTS5 中文 + FastEmbed/Qdrant + RRF；失败降级 FTS。
- 生命周期：总结、纠正、合并、过期复核、归档/恢复、遗忘。
- 受控修改：申请单 → 一次性 token → approve 冻结值。
- 已审批记忆保护：PATCH 受保护字段 403；旧桥接删除。
- 审计、导入导出、备份/恢复脚本、P1 治理代码（默认关）。

### 7.2 关键规则

| 规则 | 内容 |
|---|---|
| 自动写入 | 禁止；抽取永不直接写正式记忆 |
| 自动保存 | 默认关；旧置信度自动批准已移除 |
| PII | 双授权未接前 fail-closed |
| 遗忘 | 两步；`approve()` 唯一删除路径 |
| 已审批记忆 | `source_candidate_id IS NOT NULL`；受保护字段只能走申请单 |
| 不可变字段 | `id` / `created_at` / `source_candidate_id` |
| 内部合法流程 | `internal_write(reason)` 白名单 |
| 向量 | 可重建；失败不回滚 SQLite |

### 7.3 限制

- 无人员身份；审批审计 `NOT_VERIFIED`。
- App 未接 modification request → 已审批记忆归档/恢复 403。
- 记忆/候选 UI 只取前 100 条。
- PII 候选无放行路径。
- JMR 未接 HTTP/UI。
- 新环境无法建库（A-01）。

---

## 8. JMR / JKG / JPA / 语音 / 成本

### 8.1 JMR

| 项 | 状态 |
|---|---|
| 核心 Python 库 | ✅ 12 个文件 |
| 去重/冲突/状态/摘要 | ✅ |
| 来源/幂等/暂停/恢复 | ✅（有失败测试） |
| 调度/成本/隐私 | ⚠️ 离线模块，未接 service |
| HTTP / Container | ❌ |
| iOS 页面 | ❌ |
| 独立验收 | ❌ JMR-01 BLOCKED |
| 3 个失败 | 阈值未生效、metadata `extra` 丢失、暂停续跑重复写 |

**结论：JMR 是“代码在、功能不可用、未验收”，不是“已完成”。**

### 8.2 JKG

- 仅权威规格：Person/Project/Event 三实体；`WORKS_ON` / `ATTENDS` / `BELONGS_TO` / `KNOWS` 四关系；三张表。
- 零代码、零表、零路由、零页面、零测试。
- 禁止 Neo4j / 闭包表 / 多跳 / 双时间链。
- 必须在 JMR 独立验收通过后才允许开发。

### 8.3 JPA

- 仅规格：L0 被动响应 / L1 主动分析 / L2 建议卡片；L3–L5 永久禁止。
- 零代码、零路由、零页面。
- Persona 的“主动程度”只是提示词参数，**不是 JPA**。

### 8.4 语音

- 零代码、零依赖、零页面、零 API。
- 明确属 JarvisAI 3.0，不进入 2.0。
- 早期草稿提到的 `speech.ts` 不存在。

### 8.5 成本中心

三套口径，未统一：

1. **App 真实请求**：20 元 dev 预算；预留/结算/流水；Provider 页显示真实预算；成本 Tab 不显示。
2. **JME LLM**：`system_settings.llm.spent_cny`，30 天滚动；默认 0（不限）；当前未配 LLM。
3. **JMR-06**：离线成本策略（112 用例）；未接 service/CostGovernor/HTTP；AP-08 未批。

**当前成本 Tab 是“未接入”状态页，不显示任何金额；这不是 bug。**

---

## 9. iOS 四 Tab 与页面

| Tab / 页面 | 功能 | 状态 |
|---|---|---|
| 对话 | 真实聊天、流式、停止/重生成/复制/删除、模型切换 | 可用 |
| 记忆 | 只读 JME 记忆、类型筛选、本地搜索 | 可用；只取 100 条 |
| 成本 | 明确“未接入”，不显示金额 | 占位 |
| 设置 | 主题、Provider、Persona、JME、隐私/关于 | 可用；文案过时 |
| `/jme` | 候选审批、记忆归档/恢复/遗忘 | 可用；已审批记忆归档 403 |
| `/conversations` | 会话列表、新建、删除 | 可用 |
| `/models` / `/model-picker` | 模型概览/选择 | 可用 |
| `/personas` / edit | 人格列表/编辑 | 可用 |
| `/providers/*` | Provider 配置/连接测试/模型价格 | 可用 |
| `/backup` `/ledger` `/recovery` | 占位页，无 UI 入口 | 未实现 |

**真机证据：** iOS-TEST-01/02 在 `2d05c68`；T01 聊天、T02 JME 读取、T03 JME 审批写入、T06 重进 PASS；T04 设置持久化当时 FAIL，后续已整改主题持久化；T05 网络异常未测。**当前 HEAD `71311ed` 未重新真机回归。**

---

## 10. 安全与权限

| 问题 | 当前答案 |
|---|---|
| 账号体系 | 没有 |
| 人员级身份 | 没有；共享 API Token |
| 审批能证明是谁 | 不能；`NOT_VERIFIED` |
| API Key | iOS Keychain |
| JME Token | iOS Keychain / `jme/data/.jme_token` |
| 签名密钥 | env 或 `data/.p1_grant_key`；**历史泄露未轮换** |
| JME 监听 | 默认 `127.0.0.1:8777` |
| TLS | 无；本机 HTTP |
| CORS | 默认关闭 |
| P1 治理 | 默认关闭 |
| PII | fail-closed，无双授权放行 |
| 审计 | 字段齐备 ≠ 不可伪造 |
| 进程内隔离 | 不足；独立只读进程是生产硬前置，未实现 |

**不能宣称：** 人员级身份完成、所有写入统一治理、P1 生产启用、密钥安全、审计不可伪造、JMR/JKG/JPA 已安全接入、测试通过=安全验收、数据绝不离开设备、新环境可安全部署。

---

## 11. 历史任务与当前进度

| 任务链 | 状态 | 说明 |
|---|---|---|
| P0 文档 | ✅ | V1.0 规格 / 42 项 schema 自检 |
| 前端 T1.1–T1.8 | ✅ | 工程、SQLite、Provider、真实聊天、模型元数据、Persona |
| JME-1–JME-6 | ✅ | 引擎、检索、抽取、混合检索、生命周期、App 集成 |
| 003-B / 003-B1 | ✅ | 内容扫描、凭证/PII、审批事务 |
| P0-03A | ⚠️ 部分完成，最终验收不通过 | RK-01 等 |
| P1-01 / P1 安全收口 | ⚠️ CONDITIONAL PASS | 默认关闭；进程内隔离为已接受限制 |
| JMR-00 | ✅ | 基线 |
| JMR-01 | ⛔ BLOCKED | 阶段 B 未启动 |
| JMR-02 | ⚠️ 部分 | core 有；HTTP 未装配 |
| JMR-03 / 04 / 08 | ⛔ | 未完成 / BLOCKED / 未开始 |
| JMR-05 / 06 | ⚠️ CONDITIONAL | 离线模块 |
| JMR-07 | ✅ 模块，未集成 | 68 测试 |
| iOS-TEST-01/02 | ✅ 完成（旧 HEAD） | 聊天/JME 读写 PASS；设置持久化当时 FAIL |
| iOS-REMEDIATION-01 | ✅ 完成（T04/T06 部分） | 真实数据、主题、日志、网络异常自动化 |
| JW-00 | ✅ | 直写门禁 |
| JW-01 | ✅ | 遗忘两步 + 一次性 token |
| JW-02 | ✅ | 四条生命周期治理 |
| JW-03 | ✅ | 已审批记忆保护 + 6 接口 |
| JW-03-R1 | ✅ 整改 | 删除 PATCH 桥接；密钥保护；停止并报告泄露 |

**当前没有已授权任务。** 新任务需负责人填写边界模板。

---

## 12. 正式决策摘要

### 已确认

1. JME 唯一权威记忆底座；App 本地 SQLite 不是第二套权威库。
2. JKG Minimal：三实体 / 四关系 / 三表；禁止 Neo4j/闭包/多跳/双时间。
3. JPA 只开放 L0–L2；L3–L5 永久禁止。
4. V2.0 权威规格 Upgrade，不废弃重建。
5. `MIGRATIONS` 冻结 v6；新增走独立版本线。
6. SQLite 权威，Qdrant 可重建。
7. 软删除保留行。
8. 直写 POST/PATCH 默认关；遗忘必须两步；`approve()` 唯一删除路径。
9. 已审批记忆受保护字段只能走申请单 + approve 冻结值；PATCH 桥接已删除。
10. 共享 Token 不是人员身份；审计 `NOT_VERIFIED`；PII fail-closed。
11. 20 元预算；50/80/90/100；不自动重试；手动重试=新请求。
12. 单一整合报告；禁止未授权 commit/push/deploy；禁止删除/跳过/弱化测试；B 类不顺手修。
13. 语音、工具调用不在 2.0。

### 未批准 / 仅建议

JMR HTTP（AP-01）、定时调度（AP-02）、JKG 四谓词（AP-03）、经验提炼（AP-04）、派生表加列（AP-05）、审核桥接（AP-06）、改 P1 核心（AP-07）、CostGovernor 日月维度（AP-08）、在线 LLM 反思（AP-09）、RK-01 重裁（AP-11）、CI（AP-16）、JMRConfig 新字段（AP-17）、分级审批方案 D、缓存优化 OPP-01~07、自动路由、语音/工具/JKG/JPA 具体方案。

> 以上均未获负责人批准，不得写成已实现/已决策。

---

## 13. 已知问题与风险

### A 类

| ID | 问题 | 状态 |
|---|---|---|
| A-01 | 新环境 JME 无受支持初始化路径 | 未修复 |
| A-02 | 签名密钥泄露到 Git 历史，未轮换 | 未修复 |
| A-03 | 无人员级身份（共享 Token） | 未修复 |
| A-04 | P1 治理默认关闭 + 进程内隔离边界 | CONDITIONAL |
| A-05 | JMR 未验收 + 3 个失败 + 无 HTTP | 未修复 |
| A-06 | P0-03A 最终验收未通过（RK-01 口径冲突） | 历史结论保留 |

### B 类

- 本次新增 15 条审计 B 记录：前端 Jest 时序失败、设置页过时文案、100 条上限、JME 管理页嵌套列表性能、汇率无 UI、占位页无入口、死代码、校验死代码、无 CI、Lint BLOCKED、旧 HEAD 真机证据、成本页未接、备份明文、依赖 patch 落后等。
- 历史 `SMALL-ISSUES-BACKLOG.md` 18 项全部保留；2 项已处理/已解决，其余未修复项未标已解决。

### 功能缺口

- 成本中心真实数据、App 备份/恢复、JMR HTTP/UI、JKG、JPA、语音、工具调用、自动路由、按会话关记忆、人员身份、新环境初始化、CI。

---

## 14. 测试与质量

```bash
# 后端全量（唯一允许方式）
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q

# 前端
cd D:/JarvisAI
npx tsc --noEmit
npx jest --runInBand
```

| 项 | 结果 |
|---|---|
| 后端 | 998/995/3/0 |
| 后端门禁 | 27/27 + 40/40；插件对账 998/998 |
| 前端 tsc | 0 错误 |
| 前端 Jest | 465/2/4（471 total） |
| 前端失败 | providerEditScreen 2 个时序失败；单文件 7/7 |
| Lint | BLOCKED（无 ESLint） |
| CI | 无 |
| 真机 | 当前 HEAD 未重测 |

**不能删除/跳过/弱化测试；3 个后端失败与 2 个前端失败必须保留并单独处理。**

---

## 15. 下一阶段建议（均未授权）

| 优先级 | 建议 |
|---|---|
| P0 | 轮换 `p1_grant_key` + 递增 `key_version` |
| P0 | 新环境 JME 初始化方案（空库单事务 / 明确只支持恢复） |
| P0 | 修 3 个 JMR 失败 + 重跑 JMR-01 |
| P1 | 前端接 modification request（修复已审批记忆归档/恢复） |
| P1 | 记忆/候选分页 |
| P1 | 成本中心真实数据（先批准读取接口/AP-08） |
| P1 | 备份/恢复（加密设计先行） |
| P1 | 人员身份 / 003-C |
| P2 | JMR HTTP + iOS JMR 页面 |
| P2 | JKG Minimal → JPA L0–L2 |
| P3 | 语音 / 工具调用（3.0 或更后） |

**依赖门禁：** JMR 未验收不得进 JKG；JPA L3–L5 永久禁止；P1 治理未评估不得启用；新环境未裁定不得称可部署。

---

## 16. Git 工作区与本次变更

本次开始前已存在：

```text
 M DEVELOPMENT-HANDOFF.md        # 未提交；本次保留、未覆盖
```

本次新增/修改：

```text
 M README.md
 M docs/CHANGELOG.md
?? docs/README.md
?? docs/PROJECT-OVERVIEW.md
?? docs/DEVELOPMENT-HANDOFF.md
?? docs/PRODUCT-FEATURE-INVENTORY.md
?? docs/SYSTEM-ARCHITECTURE.md
?? docs/DATABASE-DESIGN.md
?? docs/API-REFERENCE.md
?? docs/AI-MODEL-ARCHITECTURE.md
?? docs/MEMORY-SYSTEM.md
?? docs/CHAT-AND-SESSION.md
?? docs/JMR.md
?? docs/JKG-AND-JPA.md
?? docs/COST-CENTER.md
?? docs/VOICE.md
?? docs/IOS-UI-AND-INTERACTION.md
?? docs/SECURITY-AND-PERMISSIONS.md
?? docs/DEVELOPMENT-STANDARDS.md
?? docs/TESTING-AND-QUALITY.md
?? docs/DEVELOPMENT-ROADMAP.md
?? docs/KNOWN-ISSUES.md
?? deliverables/evidence/docs-audit-backend.xml
```

- 未执行 commit / push / deploy。
- 未改业务代码、测试、数据库、迁移、运行环境、`package.json`。
- 未执行数据库迁移、未启动 JME 服务、未真机测试。

---

## 17. 尚未核实事项

| 事项 | 状态 |
|---|---|
| 当前 HEAD 真机回归 | 未做 |
| JME 服务实跑 / OpenAPI | 未做 |
| 真实付费模型调用 | 未做 |
| 生产/其他机器数据库 | 未核实 |
| 当前签名密钥是否等于泄露值 | 未核实 |
| 仓库可见性 | 未核实 |
| `check-secrets` / `expo install --check` 当前结果 | 未重跑 |
| 前端迁移 v1→v6 完整矩阵 | 未核实 |
| JMR 3 个失败根因 | 未深挖/未修复 |
| 首包/空闲超时是否真正接入聊天 | 待核实 |
| 成本页未来接口 / JKG/JPA API | 未定义 |

---

## 18. 新 Agent 接手判断

**问题：只读 `DEVELOPMENT-HANDOFF.md` 和相关专项文档，能否准确理解项目？**

**答案：能准确理解“项目是什么、已经实现了什么、当前处于什么阶段、接下来该做什么”，但不能据此宣称任何验收通过。**

理由：

- `docs/DEVELOPMENT-HANDOFF.md` 已包含：现状、可用/不可用、最高风险、禁止事项、下一步、命令、待核实项。
- `docs/PRODUCT-FEATURE-INVENTORY.md` 已区分“用户可用 / 仅后端 / 部分 / 仅设计 / 未实现”。
- 专项文档已覆盖 JME、JMR、JKG/JPA、聊天、模型、成本、语音、iOS、安全。
- `docs/DEVELOPMENT-STANDARDS.md` 已区分已确认决策与未批准建议。
- `docs/KNOWN-ISSUES.md` 保留了 A/B 问题与历史台账。

仍需注意的边界：

1. 不能从旧真机 PASS 推断当前 HEAD 通过。
2. 不能从“有代码/有测试”推断“用户可用/已验收”。
3. 不能从“规格写了”推断“已实现”。
4. 不能从“JMR 代码存在”推断“JMR 可用”。
5. 不能从“测试 995 通过”推断“全绿/安全验收通过”。

---

## 附录 A · 文档地图

| 文档 | 用途 |
|---|---|
| `docs/DEVELOPMENT-HANDOFF.md` | 接手入口、风险、禁止、下一步 |
| `docs/PROJECT-OVERVIEW.md` | 项目定位、真实范围、阶段 |
| `docs/PRODUCT-FEATURE-INVENTORY.md` | 73 项功能逐项状态 |
| `docs/SYSTEM-ARCHITECTURE.md` | 架构、拓扑、数据流、部署 |
| `docs/DATABASE-DESIGN.md` | 三套存储、表、迁移、快照 |
| `docs/API-REFERENCE.md` | JME API 全表、错误码 |
| `docs/AI-MODEL-ARCHITECTURE.md` | 模型接入、选择、流式、预算 |
| `docs/MEMORY-SYSTEM.md` | JME 记忆系统 |
| `docs/CHAT-AND-SESSION.md` | 聊天/会话 |
| `docs/JMR.md` | JMR |
| `docs/JKG-AND-JPA.md` | JKG/JPA |
| `docs/COST-CENTER.md` | 成本中心 |
| `docs/VOICE.md` | 语音 |
| `docs/IOS-UI-AND-INTERACTION.md` | iOS UI |
| `docs/SECURITY-AND-PERMISSIONS.md` | 安全与权限 |
| `docs/DEVELOPMENT-STANDARDS.md` | 决策与规范 |
| `docs/TESTING-AND-QUALITY.md` | 测试与质量 |
| `docs/DEVELOPMENT-ROADMAP.md` | 任务与路线 |
| `docs/KNOWN-ISSUES.md` | A/B 问题 |
| `docs/CHANGELOG.md` | 变更记录 |
| `docs/README.md` | 文档中心与优先级 |

## 附录 B · 复现命令

```bash
# 后端
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q
./.venv/Scripts/python.exe -m pytest -q --junitxml=../deliverables/evidence/backend.xml

# 前端
cd D:/JarvisAI
npx tsc --noEmit
npx jest --runInBand
npx jest tests/unit/providerEditScreen.test.tsx --runInBand

# Git 只读
git rev-parse --short HEAD
git status --porcelain
git log --oneline -5

# MIGRATIONS
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -c "from app.database.migrations import MIGRATIONS; print([m.version for m in MIGRATIONS])"
```

---

**报告结束。本次只负责文档建设与盘点，未修改业务代码；等待进一步授权。**
