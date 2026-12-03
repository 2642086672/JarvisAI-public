# JarvisAI 项目文件分布汇报

> **唯一交付**：本文件是本轮结构盘点的唯一交付物，文件名沿用首次盘点日期 `2026-11-20`，**内容为 2026-11-21 18:08（GMT+8）的最新版本 v2.0**。不再并排维护第二份同主题报告。v1.0 快照保留在 Git 历史中，可用 `git show 044e4f3:deliverables/reports/JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md` 取回。
> **唯一口径**：全文以 `main` @ `044e4f3`（= `origin/main`，已推送）的 **Git 跟踪文件集合 873 个** 为结构口径；被 `.gitignore` 排除的目录只描述用途、不计入文件级统计。遇到不同文档给出的基线数字互相冲突时，**并列标注来源，不裁定、不掩盖**。
> **源文档索引**：`README.md`（自称基线 `35eade5`）、`DEVELOPMENT-HANDOFF.md`（自称基线 `7f813cd`）、`docs/DOCUMENT_INDEX.md`、`deliverables/reports/` 下 JKG/JMR 各报告、`git ls-files` 全量清单、源码文件头 docstring。
> **文档性质**：只读结构盘点。除更新本文件外，未修改、删除或移动项目中的任何源码、配置或数据；未运行任何测试。
> **盘点对象**：`D:\JarvisAI`

---

## 0. v2.0 相对 v1.0（2026-11-20 快照）的主要变化

v1.0 基于 HEAD `7f813cd`，v2.0 基于 HEAD `044e4f3`。一天之内项目结构发生了实质变化，**v1.0 中若干结论已经失效**，最重要的几条：

| 项 | v1.0（2026-11-20） | v2.0（2026-11-21） | 证据 |
|---|---|---|---|
| JKG 知识图谱 | 「仅核心代码，没有建表、没有 API、没有界面」 | **生产库已安装 3 张表（12 条 DDL）；后端 23 个 `/api/v1/jkg/*` 接口；前端有独立页面与工作区；已对 171 条历史记忆完成一次建图** | `JKG-PROD-ENABLE-01-REPORT.md`、`JKG-INT-05-PRODUCTION-ROLLOUT-01-REPORT.md`、`jme/app/api/routes/jkg.py`、`app/jkg.tsx` |
| 后端路由模块 | 16 个 | **17 个**（新增 `jkg.py`） | `git ls-files jme/app/api/routes/` |
| `jme/app/jkg/` | 8 个模块 | **17 个模块**（新增 adapter、config、governance、ingestor、initializer、lifecycle、matching、extraction、errors） | `git ls-files jme/app/jkg/` |
| 前端路由 `app/` | 23 个 `.tsx` | **24 个**（新增 `app/jkg.tsx`） | `git ls-files app/` |
| 前端 `src/` | 约 128 个 ts/tsx | **133 个**；新增 `features/jkg/`、`services/jkg/`、`stores/jkgStore.ts`、`types/jkg.ts` | `git ls-files src/` |
| 后端测试 | 70 个测试文件 | **87 个 `test_*.py`**；新增 17 个 `test_jkg_*.py` 与 `test_upgrade_to_jkg.py` | `git ls-files jme/tests/` |
| 文档库 `docs/` | 199 份登记文档、63 个目录 | **219 个文件（216 个 `.md`）、56 个含文件目录**；`DOCUMENT_INDEX.md` 仍自报 199，索引已落后 | `git ls-files docs/`、`DOCUMENT_INDEX.md:7` |
| `deliverables/reports/` | 4 份报告 | **10 个文件**（8 份 md + 1 张二维码 png + 1 份基线 txt） | `git ls-files deliverables/reports/` |
| 生产备份 | JME-1 ~ JME-5 源码快照 | 新增 3 个 2026-11-21 的 JKG 备份目录 | `jme-backups/` 目录扫描 |
| 基线文档 | `README.md` / `DEVELOPMENT-HANDOFF.md` 均为 11-20 | 两份文档都**落后于当前 HEAD**，且后端测试数字互相冲突（1639 vs 1546） | 见 §11 |

v1.0 中仍然成立的部分（三层架构、JME 权威记忆、SQLite + FTS5 + Qdrant、两步遗忘、无账号无云同步等）在 v2.0 中保留并复核。

---

## 目录

1. [项目定位](#1-项目定位)
2. [顶层目录地图](#2-顶层目录地图)
3. [前端路由层 app/](#3-前端路由层-app)
4. [前端业务层 src/](#4-前端业务层-src)
5. [后端 jme/](#5-后端-jme)
6. [测试目录](#6-测试目录)
7. [文档库 docs/](#7-文档库-docs)
8. [交付物 deliverables/](#8-交付物-deliverables)
9. [根目录文件](#9-根目录文件)
10. [运行链路与数据边界](#10-运行链路与数据边界)
11. [规模与质量现状](#11-规模与质量现状)
12. [结构观察](#12-结构观察)
13. [建议阅读顺序](#13-建议阅读顺序)
14. [盘点方法与限制](#14-盘点方法与限制)
15. [附录 A：完整文件树](#附录-a完整文件树git-跟踪-873-个文件)
16. [附录 B：不入 Git 的本地与运行时目录](#附录-b不入-git-的本地与运行时目录)
17. [附录 C：可复现命令清单](#附录-c可复现命令清单)

---

## 1. 项目定位

JarvisAI 是一个**个人自用的 iPhone AI 助手**，核心是「有长期记忆的个人 AI 中枢」。项目由三部分组成：

| 层 | 技术栈 | 目录 | 职责 |
|---|---|---|---|
| 手机端 | React Native 0.88 + Expo SDK 58 + TypeScript | `app/`、`src/` | 聊天、模型服务商、成本、记忆与知识图谱界面 |
| 记忆服务 JME | Python 3.13 + FastAPI + SQLAlchemy + SQLite + Qdrant/FastEmbed | `jme/` | 本地长期记忆引擎、检索、审批、生命周期、派生图谱 |
| 文档与交付 | Markdown / JSON / CSV / 日志 | `docs/`、`deliverables/` | 设计、开发记录、审计、测试证据 |

关键架构事实（v2.0 复核后）：

- 模型请求由手机**直连** OpenAI 兼容服务商，不经过 JME。
- JME 是**唯一权威记忆库**；JMR、JKG、JPA 都是派生模块，不得直接写权威记忆。
- SQLite 是权威存储，Qdrant 只是可重建的向量索引；主迁移线冻结在 schema v6。
- JKG 的表不走 v7 主迁移线，而是**独立的显式安装器**（`jme/scripts/upgrade_to_jkg.py`、`jme/app/jkg/schema.py`），2026-11-21 已在生产库执行安装（3 张表：`jkg_nodes`、`jkg_edges`、`jkg_edge_sources`，`jkg.schema_version=1`）。
- App 端聊天与配置存手机 SQLite；API Key 与 JME Token 只进 iOS Keychain。
- 无账号、无云同步、不上架；JME HTTP 只校验共享 `X-API-Token`，**没有人员级身份**。

---

## 2. 顶层目录地图

### 2.1 纳入 Git 的目录（873 个跟踪文件的分布）

| 路径 | 是什么 | v2.0 体量 |
|---|---|---|
| `app/` | Expo Router 的**路由层**，只放页面入口 | **24 个** `.tsx` |
| `src/` | 前端**业务实现**：组件、页面、服务、状态、类型 | **133 个** ts/tsx |
| `jme/` | Python 后端 JME | **278 个**跟踪文件，其中 **257 个** `.py` |
| `tests/` | 前端 Jest 测试与夹具 | **91 个**文件（unit 74 / db 16 / integration 1） |
| `docs/` | 项目文档库 | **219 个**文件（216 个 `.md`），**56 个**含文件目录 |
| `deliverables/` | 交付报告、审计证据、分析脚本 | **109 个**文件 |
| `scripts/` | 仓库级工具脚本 | 1 个：`check-secrets.mjs` |
| `assets/` | App 图标与启动图 | 6 个 png |
| 仓库根目录 | 配置、台账、交接、锁文件 | **12 个**跟踪文件 |

按扩展名看跟踪文件全貌：`.py` 302、`.md` 228、`.ts` 145、`.tsx` 87、`.json` 24、`.xml` 20、`.js` 18、`.txt` 14、`.ps1` 10、`.png` 7、`.sh` 5、`.zip` 2、`.mjs` 2、`.csv` 2、其余（`.sql`、`.ini`、`.toml`、`.gitignore`、`.example`、`.err`）各 1。

### 2.2 不入 Git 的目录（只描述用途，不计入上面的统计）

| 路径 | 现状 | 说明 |
|---|---|---|
| `node_modules/` | 存在 | npm 依赖，`.gitignore` 排除 |
| `.git/` | 存在 | 版本库元数据 |
| `.expo/` | 4 项 | Expo 工具缓存（devices.json、types、cache、README） |
| `dist/` | 3 项 | Expo Web 导出构建产物 |
| `data/` | **空目录** | 从仓库根目录启动 JME 时才会产生运行时文件 |
| `jme/data/` | **21 项** | JME 运行时数据：数据库、Token、签名密钥、模型缓存、Qdrant、日志、备份 |
| `jme-backups/` | **9 个子目录** | JME-1~5 历史快照 + 3 个 2026-11-21 JKG 备份 |
| `.opencode/` | 1 项 | 本地 OpenCode 技能 `token-economy/SKILL.md`（**未提交，v2.0 盘点时仍为未跟踪状态**） |
| `.workbuddy/` | 4 项 | 本地 Agent 工作记忆/会话状态 |
| `.zcode/` | 1 项 | ZCode Agent 定义 |
| 根目录 `_*.log` | **25 个** | 本机调试日志，被 `*.log` 忽略 |

`jme-backups/` 的 9 个子目录：`JME-1-pre-JME-2-20261110-184224`、`JME-1-pre-JME-2-20261110-184231`、`JME-2-pre-JME-3-20261110-190835`、`JME-3-pre-token-fix-20261110-200325`、`JME-4-pre-dev-20261111-093257`、`JME-5-pre-dev-20261111-112845`、`jkg-device-test-20261121`、`jkg-prod-install-20261121`、`jkg-prod-int05-20261121`。

---

## 3. 前端路由层 `app/`

`app/` 采用**薄路由**模式：大多数文件只有几行，把真正的页面从 `src/features/` 引入。当前 24 个 `.tsx`。

### 3.1 根布局与 Tab

| 文件 | 作用 |
|---|---|
| `app/_layout.tsx` | 根布局：SafeArea、主题、Stack 导航；启动时 hydrate 聊天与会话设置 |
| `app/(tabs)/_layout.tsx` | 底部四个 Tab：对话 / 记忆 / 成本 / 设置 |
| `app/(tabs)/index.tsx` | 对话 Tab，渲染 `ChatScreen` |
| `app/(tabs)/memory.tsx` | 记忆 Tab：记忆列表、搜索、类型筛选、记忆概览、整理、JMR 工作区 |
| `app/(tabs)/budget.tsx` | 成本 Tab：预算、账本、流水、预警 |
| `app/(tabs)/settings.tsx` | 设置：主题、Persona、模型/服务商、JME 配置、关于/许可；**第 91 行 `router.push('/jkg')` 是 JKG 工作区入口** |

### 3.2 页面路由

| 文件 | 作用 |
|---|---|
| `app/chat/[id].tsx` | 独立聊天路由，按会话 ID 选择/创建会话 |
| `app/conversations.tsx` | 会话列表弹层（Modal） |
| `app/jme.tsx` | 长期记忆管理页：提取候选审批、记忆列表、归档/恢复、两步遗忘 |
| **`app/jkg.tsx`** | **v2.0 新增**：JKG 知识图谱页面，渲染 `src/features/jkg/JkgWorkspace` |
| `app/models/index.tsx` | 模型与服务商总览 |
| `app/model-picker.tsx` | 模型选择器（转 `ModelPickerScreen`） |
| `app/providers/index.tsx` | 服务商列表 |
| `app/providers/[id].tsx` | 编辑已有服务商 |
| `app/providers/create.tsx` | 新建服务商（直接进编辑表单） |
| `app/providers/new.tsx` | 新建服务商（先走厂商目录选择） |
| `app/personas.tsx` | Persona 列表 |
| `app/personas/edit.tsx` | Persona 新建/编辑 |
| `app/about.tsx` | 关于页 |
| `app/licenses.tsx` | 开源许可页 |
| `app/ledger.tsx` | **占位页**：流水明细，标注 P4 开放 |
| `app/backup.tsx` | **占位页**：备份与恢复，标注 P6 开放 |
| `app/recovery.tsx` | **占位页**：数据库恢复，标注 P2 开放 |
| `app/+not-found.tsx` | 404 页 |

---

## 4. 前端业务层 `src/`

`src/` 共 133 个 ts/tsx，分组为：services 57、components 22、features 19、types 11、stores 11、utils 8、constants 4、hooks 1。

### 4.1 `src/components/` —— 可复用 UI

| 子目录 | 文件 | 作用 |
|---|---|---|
| `chat/` | `ChatComposer` | 输入框、发送/停止、附件入口 |
| | `ChatHeader` | 会话标题、模型切换、记忆入口 |
| | `ChatList` | 消息列表容器 |
| | `MarkdownText` | Markdown 渲染 |
| | `MessageBubble` | 消息气泡、重试/复制 |
| | `MemoryUsageSheet` | 本次回答用了哪些记忆 |
| | `WelcomeState` | 空会话引导页 |
| `memory/` | `MemoryOverviewPanel` | 记忆概览面板 |
| | `MemoryCard` / `MemoryEditorModal` | 记忆卡片与编辑弹窗 |
| | `JmeMemoryEditModal` | JME 记忆编辑弹窗 |
| `ui/` | `Banner`、`Button`、`Card`、`EmptyState`、`GroupedSection`、`LoadingState`、`ProgressBar`、`Row`、`Screen`、`SegmentedControl`、`index.ts` | 统一设计系统组件 |

### 4.2 `src/features/` —— 页面级业务

| 子目录 | 文件 | 作用 |
|---|---|---|
| `chat/` | `ChatScreen.tsx`（765 行） | 完整聊天页：流式输出、会话、记忆注入、预算停用、停止/重试 |
| | `ModelPickerScreen.tsx` | 模型选择、搜索、按服务商分组 |
| `jme/` | `JmeSettingsSection.tsx` | 设置页里的 JME 地址/Token/启用开关 |
| `jmr/` | `JmrWorkspace.tsx`（1974 行） | JMR 提案工作区：列表、详情、冲突、审核 approve/reject |
| | `JmrAutoExecuteSection.tsx` | 自动执行开关与授权设置 |
| | `memoryCareModel.ts` | 记忆整理页的展示模型与状态推导 |
| | `index.ts` | 导出入口 |
| **`jkg/`** | **`JkgWorkspace.tsx`（824 行）** | **v2.0 新增**：图谱概览、节点/边列表、只读查询、同步状态 |
| | **`JkgInitializerSection.tsx`（407 行）** | **v2.0 新增**：初始化预览、任务创建/运行/暂停/恢复/取消/重试/失败清单 |
| `personas/` | `PersonaListScreen.tsx` / `PersonaEditScreen.tsx` / `components.tsx` | Persona 列表、编辑、表单组件 |
| `providers/` | `ProviderListScreen.tsx` | 服务商列表 |
| | `ProviderEditScreen.tsx` | 服务商新增/编辑、连接测试、模型拉取 |
| | `ProviderCatalogScreen.tsx` | 厂商预设目录 |
| | `VendorPickerModal.tsx` / `components.tsx` | 厂商选择与表单组件 |
| `about/` | `AboutScreen.tsx` / `LicensesScreen.tsx` | 关于、第三方许可 |

### 4.3 `src/services/` —— 前端服务层

| 子目录 | 文件 | 作用 |
|---|---|---|
| `ai/` | `chatEngine.ts` | 聊天主引擎：上下文、流式请求、预算、记忆、错误处理 |
| | `chatEngineProvider.ts` | 引擎单例/依赖注入 |
| | `contextBuilder.ts` | 组装对话上下文与 token 估算 |
| | `personaPromptBuilder.ts` | 把 Persona 转成 system prompt |
| | `modelSelection.ts` | 解析「会话模型 / 默认模型」 |
| | `memoryOrganizer.ts` | 手机端本地模型整理记忆概览 |
| | `localOverviewCache.ts` | 概览摘要本地缓存 |
| | `summaryFactCheck.ts` | 摘要事实一致性检查 |
| | `mockAssistant.ts` | 无 Key 时的演示助手 |
| `budget/` | `budgetGuard.ts` | 预算门禁：20 元、50/80/90% 预警、100% 硬停 |
| | `sqliteBudgetLedger.ts` | 本地预算账本 |
| | `costMath.ts` | 成本计算、汇率 |
| | `budgetProvider.ts` | 账本单例 |
| `cost/` | `costCenterRepository.ts` / `costCenterProvider.ts` | 成本中心真实数据仓库 |
| | `costCenterMath.ts` | 成本汇总、区间统计 |
| | `jmrCostStatus.ts` | 读取 JMR 成本状态 |
| `database/` | `expoSqlDb.ts` / `sqlDb.ts` / `connection.ts` | expo-sqlite 适配与连接 |
| | `migrate.ts` | 迁移执行器 |
| | `migrations/v001Init.ts` ~ `v006Persona.ts` | 手机端数据库 v1→v6 |
| `jme/` | `jmeClient.ts`（1180 行） | JME HTTP 客户端：记忆、候选、概览、生命周期、遗忘 |
| | `jmeProvider.ts` | JME 运行时装配（地址、Token、超时） |
| | `memoryRetrievalService.ts` | 聊天前记忆检索 |
| | `memoryContextBuilder.ts` | 把检索结果组装成提示上下文 |
| | `memoryContextPolicy.ts` | 客户端二次过滤：ACTIVE、过期、敏感、相关度 |
| | `memoryExtractionService.ts` | 聊天后触发记忆提取 |
| **`jkg/`** | **`jkgClient.ts`（983 行）** | **v2.0 新增**：JKG 全部 23 个接口的客户端封装 |
| `jmr/` | `jmrClient.ts` | JMR HTTP 客户端 |
| | `jmrAutoExecute.ts` | 自动执行设置读写 |
| `providers/` | `providerCatalog.ts` / `presets.ts` | 厂商/协议/能力目录与预设 |
| | `openAICompatibleAdapter.ts` | OpenAI 兼容流式适配器 |
| | `sseParser.ts` / `streamFetch.ts` | SSE 解析与流式 fetch |
| | `providerConnectionTester.ts` | 连接测试 |
| | `providerModelFetcher.ts` / `modelMetadataService.ts` / `modelsDevSource.ts` | 模型列表与元数据同步 |
| | `providerValidator.ts` / `urlRecognizer.ts` | 配置校验、URL 识别 |
| `personas/` | `builtinPersonas.ts` | 内置 Persona 定义 |
| `repositories/` | `contracts.ts` | 仓库接口契约 |
| | `sqliteChatRepository.ts` | 会话/消息持久化 |
| | `sqliteProviderRepository.ts` | 服务商、模型、JME 设置持久化 |
| | `sqlitePersonaRepository.ts` | Persona 持久化 |
| | `*Provider.ts` | 仓库单例 |
| `security/` | `apiKeyStore.ts` | API Key 只写 iOS Keychain（SecureStore） |
| 根文件 | `appInfo.ts` | App 版本、构建信息 |

### 4.4 `src/stores/` —— Zustand 状态

| 文件 | 作用 |
|---|---|
| `chatStore.ts`（1339 行） | 会话、消息、流式状态、记忆回执 |
| `providerStore.ts` | 服务商、模型、默认模型 |
| `jmeManagementStore.ts` | 记忆管理：候选、记忆、概览、整理、遗忘、JMR 统计 |
| `jmeStore.ts` | JME 设置与健康状态 |
| `jmeMemoryReadStore.ts` | 只读记忆读取状态 |
| `jmrStore.ts` | JMR 提案、审核、自动执行 |
| **`jkgStore.ts`（633 行）** | **v2.0 新增**：图谱概览、节点/边、初始化任务与失败清单 |
| `costStore.ts` | 成本中心快照 |
| `personaStore.ts` | Persona 列表与编辑 |
| `memoryStore.ts` | 聊天中的记忆提示 |
| `settingsStore.ts` | 主题偏好 |

### 4.5 `src/types/`、`src/utils/`、`src/constants/`、`src/hooks/`

- `types/`：`chat.ts`、`cost.ts`、`jme.ts`、`jmeOverview.ts`、`jmr.ts`、`**jkg.ts**`、`memory.ts`、`persona.ts`、`provider.ts`、`settings.ts`、`jarvis-contracts.d.ts`（与 `docs/spec/contracts` 对应的契约类型）。
- `utils/`：`markdown.ts`、`redact.ts`（脱敏）、`format.ts`、`fuzzySearch.ts`、`logger.ts`、`clipboard.ts`、`id.ts`、`modelMetadataFormat.ts`。
- `constants/`：`theme.ts`（颜色/字号/间距）、`demo.ts`、`memory.ts`、`thirdPartyLicenses.ts`。
- `hooks/`：`useColorTheme.ts`。

### 4.6 一次聊天请求的链路

```text
ChatScreen
  → chatStore（会话/消息）
  → chatEngine
      → providerRepository / SQLite（读服务商、模型、设置）
      → apiKeyStore / SecureStore（读 API Key）
      → memoryRetrievalService → JME POST /api/v1/memories/context
      → contextBuilder / personaPromptBuilder
      → budgetGuard → sqliteBudgetLedger
      → openAICompatibleAdapter → 外部模型服务商（流式）
      → 写入 sqliteChatRepository、预算流水
      → memoryExtractionService → JME 提取接口（生成候选）
```

JKG 是**旁路**：`JkgWorkspace` / `jkgClient` 直连 `/api/v1/jkg/*` 只读接口与初始化任务，不进入上面的聊天主链路，也不写权威记忆。

---

## 5. 后端 `jme/`

`jme/` 共 278 个跟踪文件，其中 257 个 `.py`。`jme/app/` 下按子包分布：services 32、api 21、jmr 18、**jkg 17**、core 15、schemas 14、governance 13、repositories 9、database 8、data 1。

### 5.1 顶层文件

| 文件 | 作用 |
|---|---|
| `app/main.py` | FastAPI 应用工厂 `create_app()`；**没有模块级 `app`**，必须 `python -m app`。v2.0：第 211–215 行在工厂内部按需导入并挂载 `jkg_router` 到 `/api/v1/jkg`（带 token 依赖），且刻意不在模块顶层导入 JKG，避免把可选模块的 schema 带进启动路径 |
| `app/__main__.py` | `python -m app` 入口 |
| `app/config.py` | 环境变量配置（Token、路径、开关、超时等） |
| `app/container.py` | 进程级容器：settings、database、logger |
| `app/init_db.py` | 建库入口，**已被安全策略禁用，直接 exit 2** |
| `app/p1_gate.py` | P1 ORM 写入门禁状态（独立顶层模块，避免被绕过） |
| `p0_gate_core.py` / `p0_gate_plugin.py` | pytest 强制全量门禁核心与插件 |
| `p0_gate_dist/` | 可安装的 pytest11 分发包 `jme-p0-gate`，保证门禁即使加 `--noconftest` 也生效 |
| `pytest.ini` / `requirements.txt` / `.env.example` / `.gitignore` | 后端测试与依赖配置 |

### 5.2 `app/api/routes/` —— 17 个路由模块（v1.0 为 16）

| 文件 | 作用 |
|---|---|
| `health.py` | 健康检查（设计上免鉴权） |
| `system.py` | 系统信息 |
| `memories.py` | 记忆 CRUD、列表、搜索 |
| `context.py` | 聊天记忆注入（只读 `POST /memories/context`） |
| `hybrid.py` | 混合检索、向量索引维护 |
| `embedding.py` | 嵌入模型状态 |
| `extraction.py` | 自动提取、候选审核 |
| `lifecycle.py` | 生命周期：合并、摘要、修正、归档、导入 |
| `forget.py` | 两步遗忘：申请 → 批准执行 |
| `modification.py` | 已审批记忆的修改申请 |
| `overview.py` | 记忆概览（只读） |
| `sources.py` | 记忆来源 CRUD |
| `jmr.py` | JMR 提案、审核、调度、成本 |
| `jmr_auto_execute.py` | JMR 自动执行设置 |
| `governance.py` | P1 治理摘要与开关 |
| `lan_test.py` | 局域网真机测试页 |
| **`jkg.py`（694 行）** | **v2.0 新增**：23 个 JKG 接口，见 §5.10 |
| `__init__.py` | 汇总导出所有 router |

### 5.3 `app/core/` —— 领域策略与安全（15 个文件）

`errors.py`（统一领域异常）、`security.py`（共享 API Token 鉴权）、`security_gate.py`（长期记忆写入的服务端安全闸门）、`approved_protection.py`（JW-03）、`lifecycle_policy.py`（JW-02）、`fingerprint.py`（带密钥的内容指纹）、`sensitive.py`、`personal_sensitivity.py`、`auto_governance.py`、`dedup.py`、`search.py`（FTS5 辅助）、`production_guard.py`（P0-03A-R4）、`logging.py`、`timeutils.py`。

### 5.4 `app/database/`（8 个文件）

`models.py`（SQLAlchemy ORM，33 张表）、`connection.py`、`migrations.py`（**主迁移线冻结在 v6**）、`backup.py`、`search_index.py`、`forget_schema.py` / `modification_schema.py`（独立版本线，`IF NOT EXISTS`）。JKG 的表**不在这里**，由 §5.10 的显式安装器管理。

### 5.5 `app/repositories/`（9 个文件）

`memory_repository.py`、`candidate_repository.py`、`lifecycle_repository.py`、`forget_request_repository.py`、`modification_request_repository.py`、`security_event_repository.py`、`source_repository.py`、`system_repository.py`（JKG 开关通过它写入，非直接 SQL）、`__init__.py`。

### 5.6 `app/schemas/` —— Pydantic 契约（14 个文件）

`memory.py`、`lifecycle.py`、`extraction.py`、`forget.py`、`modification.py`、`context.py`、`overview.py`、`hybrid.py`、`jmr.py`、**`jkg.py`（v2.0 新增）**、`source.py`、`system.py`、`common.py`、`__init__.py`。

### 5.7 `app/services/` —— 业务服务（32 个文件，与 v1.0 一致）

顶层 18 个：`memory_service.py`、`approval_service.py`、`lifecycle_service.py`、`forget_service.py`、`modification_service.py`、`auto_memory.py`、`migration_service.py`、`initial_import.py`、`memory_context_service.py`、`memory_overview.py`、`memory_overview_enricher.py`、`memory_overview_cache.py`、`hybrid_search_service.py`、`embedding.py`、`vector_store.py`、`summary_fact_check.py`、`source_service.py`、`system_service.py`。

子包：`extraction/`（engine / local / prompt）、`llm/`（base / openai_compatible / factory / budget）、`reflection/`（engine / local / prompt）。

### 5.8 `app/governance/` —— P1 统一治理（默认关闭，13 个文件）

`identity.py`（服务端身份与签名 grant）、`key_material.py`、`write_governor.py`（原始记忆写入的唯一门）、`audit_bus.py`、`cost_governor.py`、**`task_registry.py`（JKG 初始化任务登记在此）**、**`projection.py`（JKG 只读投影的数据来源）**、`schema.py`、`integration.py`、`config.py` / `context.py` / `errors.py` / `__init__.py`。

### 5.9 `app/jmr/` —— 记忆反思（18 个模块，已装配）

`detectors.py`、`service.py`、`store.py`、`query.py`、`bridge.py`、`provenance.py`、`scheduler.py` / `scheduler_engine.py` / `scheduler_store.py`、`cost_policy.py` / `cost_governance.py`、`sensitive.py`、`auto_execute.py` / `auto_execute_runner.py`、`records.py`、`config.py` / `errors.py` / `__init__.py`。

### 5.10 `app/jkg/` —— 知识图谱（**v2.0 重大变化：17 个模块，已接入运行链路**）

| 文件 | 行数 | 职责（取自模块 docstring） |
|---|---|---|
| `models.py` | 95 | SQLAlchemy 映射：冻结的 Authority Spec §6.1 模型 |
| `schema.py` | 169 | **独立 JKG schema + 审批/迁移契约**；明确不进 `migrations.MIGRATIONS` 的 v7 主线 |
| `repository.py` | 327 | 节点、边、边来源持久化；三张表的全部 SQL 都在这里 |
| `service.py` | 557 | 写服务与 JME 生命周期对账；JME 代码不得反向 import JKG |
| `query.py` | 579 | 只读查询；`traverse_nodes` 是唯一的有界多跳 BFS |
| `normalization.py` | 182 | 实体/关系类型与名称标准化（保守规则） |
| `serialization.py` | 102 | 行 → 纯 dict，读写路径返回同一形状 |
| `errors.py` | 137 | 领域错误，继承 `JmeError` |
| `config.py` | 248 | **两个独立开关**决定是否可用（v2.0 新增） |
| `adapter.py` | 229 | **组合根适配器**：把派生图谱接进 JME 的唯一位置（v2.0 新增） |
| `governance.py` | 223 | **读时脱敏**：派生图谱中的敏感标签在返回前处理（v2.0 新增） |
| `matching.py` | 75 | 保守的确定性实体匹配键（v2.0 新增） |
| `extraction.py` | 738 | 确定性规则抽取候选（INT-04，v2.0 新增） |
| `ingestor.py` | 298 | 单条记忆的幂等入库写核心（INT-05，v2.0 新增） |
| `initializer.py` | 753 | **历史记忆初始化器**：按 `(created_at, id)` 全量扫描一次（INT-05，v2.0 新增） |
| `lifecycle.py` | 1070 | 消费 JME 生命周期事件并对账图谱；无常驻守护进程（INT-04，v2.0 新增） |
| `__init__.py` | 117 | 包导出 |

**生产落地事实**（引自 `JKG-PROD-ENABLE-01-REPORT.md` 与 `JKG-INT-05-PRODUCTION-ROLLOUT-01-REPORT.md`，非本次重新验证）：

- 2026-11-21 用 `jme/scripts/upgrade_to_jkg.py --mode install --allow-real-database` 对 `jme/data/jme.db` 执行安装：`status=INSTALLED`、12 条 DDL、单事务、`jkg_schema_version=1`，备份在 `jme-backups/jkg-prod-install-20261121/`。
- 安装前后权威记忆指纹一致（183 条 `memory_records`、外键违规 0），**权威记忆未变**。
- `jkg.enabled=1`，`/api/v1/jkg/status` 返回 `ready`。
- INT-05 对 171 条可建图记忆执行一次全量建图：`processed=6`、`skipped=165`、`governance_rejected=11`、`failed=0`，新增 **12 节点 / 6 关系 / 6 来源**，`valid_edges=6`、`invalid_edges=0`。
- 前端：`app/jkg.tsx` + `src/features/jkg/` + `src/services/jkg/jkgClient.ts` + `src/stores/jkgStore.ts` + `src/types/jkg.ts`，入口挂在设置页。

**边界仍然成立**：JKG 是派生只读图谱，不写 JME 权威记忆；`GET /status` 是图被禁用或表缺失时唯一会回答的端点；JKG 的写入由初始化任务 / 生命周期对账驱动，不是聊天链路的一部分。

### 5.11 `/api/v1/jkg/*` 接口清单（23 个）

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/status` | 开关与就绪状态（表缺失时也可用） |
| GET | `/overview` | 图谱概览计数 |
| GET | `/nodes`、`/nodes/{node_id}` | 节点列表与详情 |
| GET | `/nodes/{node_id}/neighbors`、`/nodes/{node_id}/traverse` | 一跳邻居、有界多跳遍历 |
| GET | `/edges`、`/edges/{edge_id}` | 边列表与详情 |
| GET | `/sync/status` | 同步状态 |
| POST | `/sync/tick`、`/sync/reconcile` | 同步推进与对账 |
| GET | `/extraction/preview/{memory_id}` | 单条记忆的抽取预览（只读） |
| GET | `/init/preview` | 初始化预览 |
| POST | `/init/tasks` | 创建初始化任务 |
| GET | `/init/tasks`、`/init/tasks/{task_id}` | 任务列表与详情 |
| POST | `/init/tasks/{task_id}/run` / `pause` / `resume` / `cancel` / `retry` / `retry-failed` | 任务控制 |
| GET | `/init/tasks/{task_id}/failures` | 失败清单 |

### 5.12 `jme/data/` —— 运行时数据（禁止入库，21 项）

`.jme_token`、`.p1_grant_key`、`.jme_lan_test_rule.json`、`jme.db` / `jme.db-wal` / `jme.db-shm`、`backups/`、`models/`、`qdrant/`；日志 `jme-server*.log` / `jme-server.err` / `jme-lan-test.*.log` / `jme-prod-int05.*.log` / `jme-prod-int05.pid`。这些都不在 Git 中。

### 5.13 `jme/scripts/`（23 个文件，v1.0 为 22）

启动/停止：`start.ps1`、`stop.ps1`、`start_macos.sh`、`stop_macos.sh`。
备份/恢复：`backup_db.py`、`restore_db.py`、`backup.ps1`、`restore.ps1`、`backup_macos.sh`、`restore_macos.sh`。
导出/导入：`export_memories.py`、`export.ps1`、`export_macos.sh`、`import_initial_memories.py`。
迁移：`upgrade_to_v6.py`、**`upgrade_to_jkg.py`（v2.0 新增，JKG 显式安装器）**。
测试：`run_tests.py`。
LAN 专项：`start_lan_test.ps1`、`stop_lan_test.ps1`、`test_lan_ip_detection.ps1`、`test_lan_script_safety.ps1`、`test_lan_subnet_comparison.ps1`。

### 5.14 `jme/tests/`（92 个文件，其中 87 个 `test_*.py`）

- **JKG 相关 18 个**：`test_jkg_api.py`、`test_jkg_audit_feed.py`、`test_jkg_core.py`、`test_jkg_extraction.py`、`test_jkg_extraction_governance.py`、`test_jkg_ingestor.py`、`test_jkg_init_api.py`、`test_jkg_init_lifecycle.py`、`test_jkg_initializer.py`、`test_jkg_integration.py`、`test_jkg_lifecycle.py`、`test_jkg_lifecycle_ingest.py`、`test_jkg_matching.py`、`test_jkg_projection_scan.py`、`test_jkg_read_service.py`、`test_jkg_sync_api.py`、`test_jkg_task_registry.py`、`test_upgrade_to_jkg.py`。
- 记忆 / 检索：`test_memories_crud.py`、`test_memories_query.py`、`test_search.py`、`test_hybrid_search.py`、`test_hybrid_api.py`、`test_embedding.py`、`test_vector_store.py`、`test_index_lifecycle.py` 等。
- 生命周期：`test_lifecycle.py`、`test_lifecycle_governance.py`、`test_archive.py`、`test_forget_approval.py`、`test_approved_memory_protection.py` 等。
- 安全：`test_auth.py`、`test_security_gate.py`、`test_direct_write_gate.py`、`test_p1_security_closure.py`、`test_p0_defense_selfcheck.py`、`test_p0_remediation_gate.py`、`test_startup_safety.py` 等。
- JMR：约 17 个 `test_jmr_*.py`；治理：`test_p1_governance*.py`、`test_auto_governance.py`；概览/上下文：`test_memory_overview*.py`、`test_memory_context*.py`；提取：`test_extraction*.py`、`test_initial_import.py`；运维：`test_backup_restore.py`、`test_export.py`、`test_health.py`、`test_system_info.py`、`test_lan_test_page.py`。
- 辅助：`conftest.py`、`_fixtures/schema_factory.py`（生产不允许从零建库）、`_fixtures/jkg_schema_factory.py`（v2.0 JKG 测试建库）、`fixtures/debug_probes/`。

---

## 6. 测试目录

### 6.1 前端 `tests/`（91 个文件）

| 目录 | 文件数 | 内容 |
|---|---|---|
| `tests/unit/` | 74 | 组件、页面、Store、服务、工具测试；含 `helpers/fakeChatEngine.ts`；v2.0 新增 `jkgClient.test.ts`、`jkgStore.test.ts`、`jkgWorkspace.test.tsx` |
| `tests/db/` | 16 | SQLite 持久化、仓库、迁移、Provider/Persona/预算；含 `nodeSqlDb.js` 夹具 |
| `tests/integration/` | 1 | `jmeHttp.test.js`（真实 HTTP 语义） |

命名规律：`*.test.ts(x)` 给逻辑/组件，`*.test.js` 给数据库与旧版集成。`jest.config.js` 使用 `jest-expo`，排除 `docs/`、`deliverables/`、`scripts/`、`jme-backups/`、`.expo/`、`dist/` 等目录。

### 6.2 后端 `jme/tests/`

- `conftest.py`：共享 fixture、安全助手、审批助手。
- `_fixtures/schema_factory.py`：测试专用建库（生产不允许从零建库）。
- `_fixtures/jkg_schema_factory.py`：JKG 测试建库。
- `pytest.ini` 要求 `jme-p0-gate` 插件，强制全量运行；子集运行会 exit 2。
- 静态扫描到 **1774 个 `def test_` 定义**（含参数化前的定义），这是源码计数，**不是 pytest 收集数或运行结果**。

---

## 7. 文档库 `docs/`（219 个文件 / 216 个 `.md` / 56 个含文件目录）

| 目录 | v2.0 文件数 | 作用 |
|---|---|---|
| `00-项目总览/` | 2 | 产品功能清单、项目总览 |
| `01-架构设计/` | 3 | 2.0 权威架构、三模块架构、系统架构 |
| `02-技术规范/` | 5 | API、数据库、JME LLM 配置、安全权限、测试质量 |
| `03-功能模块/` | 23 | Chat、Cost、JKG（8）、JKG-JPA、JMR（8）、Memory、Provider、Voice、iOS 界面 |
| `04-开发记录/` | **102** | 按任务分目录；其中 P1-前端 17、JMR 17、JME 11、**JKG 7**、记忆治理 6、安全整改 6、JMR-HISTORICAL-CLEANUP 5、JME-MEMORY-OVERVIEW-01 5、JW 4、JARVIS-NEXT-01 4、JARVIS-HANDOFF-CLEANUP-01 1、JARVIS-GIT-SYNC-01 1 等 |
| `05-任务书/已完成/` | 3 | JMR 任务拆解、P0-02A 整改方案、003 记忆授权方案 |
| `06-审核报告/` | 35 | 独立审计 16、安全审计 8、回归审核 6、开发审核 5 |
| `07-决策记录/` | 2 | 开发规范、JW-01 交互修订 |
| `08-路线图/` | 10 | 路线图、实施路线、开源研究、技术选型、架构决策台账 |
| `09-历史归档/` | 29 | 旧版本设计 26、历史文档索引 2、历史任务 1 |
| `10-Agent交接/` | 1 | 历史交接文档（原 `当前交接/` 已归档移出） |
| `spec/` | 3 | `contracts/jarvis-contracts.d.ts`、`schema/v1_init.sql`、`schema/verify_v1_schema.mjs` |
| `DOCUMENT_INDEX.md` | 1 | 文档路径与分类索引 |

**v2.0 必须注意的索引滞后**：`DOCUMENT_INDEX.md:7` 仍写「登记文档总数：**199**」，而 Git 跟踪的 `docs/` 已有 216 个 `.md`。索引是 11-20 由 `JARVIS-DOCS-CLASSIFICATION-01` 生成后未随 11-21 的 JKG 文档与归档重整同步。它仍是**分类入口**，但不是**完整清单**；找文件请同时用附录 A 的完整树。

`09-历史归档/` 与 `10-Agent交接/` 中的结论**不是当前事实**；当前交接只认根目录 `DEVELOPMENT-HANDOFF.md`（而该文件自身也已落后于 HEAD，见 §12）。

---

## 8. 交付物 `deliverables/`（109 个文件）

| 子目录 | 文件数 | 内容 |
|---|---|---|
| `reports/` | **10** | 8 份 md 报告 + `iOS-TEST-01-ExpoQR.png` + `jw03-baseline.txt`。8 份报告为：本报告、`JKG-INT-05-PRODUCTION-ROLLOUT-01-REPORT.md`、`JKG-INT-05-REPORT.md`、`JKG-IOS-DEVICE-PREP-01-REPORT.md`、`JKG-PROD-ENABLE-01-REPORT.md`、`JMR-06-08-JKG-CORE-01-INDEPENDENT-AUDIT.md`、`JMR-JKG-AUDIT-FIX-01-RE-REVIEW.md`、`JMR-JKG-AUDIT-FIX-01-VERIFICATION-REPORT.md` |
| `evidence/` | 42 | 按任务保存的 Jest/pytest 日志、JUnit XML、后端基线；6 个子目录：`jarvis-core-finish-01/`、`jarvis-next-01/`、`jme-auto-governance-01/`、`jmr-device-test-01/`、`jmr-finish-01/`、`jw01/` |
| `analysis/` | 55 | 分析 JSON（cleanup01、jmr62、overview01）+ `tools/` 下一次性 Python 探针脚本 |
| 根下 zip | 2 | `JarvisAI-V1.0-Spec.zip`、`JarvisAI-V1.0.1-Spec.zip`（历史规格包） |

这些是**证据与历史**，不是运行代码；`deliverables/analysis/tools/` 里的脚本不要当成产品逻辑，也不要与 `jme/scripts/` 的运行脚本混用。

---

## 9. 根目录文件

### 9.1 纳入 Git 的 12 个文件

| 文件 | 作用 |
|---|---|
| `README.md` | 产品简介、模块状态、快速开始、测试命令；自称更新日期 2026-11-21、基线 `35eade5` |
| `DEVELOPMENT-HANDOFF.md` | **唯一有效交接文档**：Git 状态、测试基线、A-01~A-05 风险、禁止事项、命令；自称最近更新 2026-11-20、基线 `7f813cd` |
| `JARVISAI_MASTER_STATUS.md` | 旧版主状态台账，顶部已声明以 HANDOFF 为准 |
| `SMALL-ISSUES-BACKLOG.md` | B 类问题台账（只追加） |
| `JMR-HISTORICAL-62-DETAILS.csv` | JMR 历史 62 条提案明细 |
| `JMR-HISTORICAL-CLEANUP-01-DETAILS.csv` | JMR 历史清理明细 |
| `package.json` / `package-lock.json` | npm 脚本与依赖 |
| `app.json` | Expo 配置（scheme、iOS bundle、expo-router、SQLite FTS） |
| `tsconfig.json` | TypeScript 配置，`@/* → src/*` |
| `jest.config.js` | Jest 配置 |
| `.gitignore` | 忽略依赖、构建、数据库、日志、密钥、运行时目录、Agent 状态 |

### 9.2 不纳入 Git 的本机产物

- **25 个 `_*.log` / `_*.logX`** 调试日志（`_device_backend*`、`_f1_prefix_full.log`、`_gov_device_backend9.log`、`_jmr06_*`、`_jw01_*`、`_jkg_device_backend*` 等），被 `*.log` 忽略。
- `expo-env.d.ts`（Expo 生成类型）、`dist/`、`data/`、`JarvisAI.zip` 等被忽略的本地文件/目录（见附录 B）。
- v1.0 提到的 `JarvisAI.zip` 仍在磁盘（约 149 KB），但**不在 Git 跟踪清单中**。

---

## 10. 运行链路与数据边界

```text
iPhone (Expo Go)
 ├─ 会话/消息/服务商/Persona → 手机 SQLite（expo-sqlite）
 ├─ API Key / JME Token     → iOS Keychain（SecureStore）
 ├─ 聊天请求 → 外部模型服务商（直连，不经过 JME）
 └─ 记忆请求 → JME HTTP（127.0.0.1 或局域网 :8777）
                ├─ SQLite：唯一权威记忆库（schema v6 冻结）
                ├─ FTS5：全文检索
                ├─ Qdrant + FastEmbed：向量索引（可重建）
                ├─ JMR：派生提案，不直接写权威记忆
                └─ JKG：派生图谱（独立 schema v1，2026-11-21 已在生产库安装）
                      ├─ 写：初始化任务 / 生命周期对账（经 adapter）
                      ├─ 读：/api/v1/jkg/* 23 个接口（读时脱敏）
                      └─ 数据源：governance/projection 只读投影
```

关键边界：

- JME 鉴权是共享 `X-API-Token`，`actor` 只是未验证声明，**没有人员级身份**。
- 遗忘必须走「申请 → 批准」两步，不能直接 DELETE。
- 数据库主 schema v6 冻结；JKG 走独立安装器与独立版本线，不进 v7 主线。
- `jme/data/` 含 Token、签名密钥、数据库，永远不能提交。
- 新环境没有受支持的从零建库路径（A-01），不能自行解除迁移阻断。
- JKG 的安装与历史建图都是**已执行的生产操作**，备份与回滚路径见 `JKG-PROD-ENABLE-01-REPORT.md` / `JKG-INT-05-PRODUCTION-ROLLOUT-01-REPORT.md`；v2.0 未重新验证数据库现状。

---

## 11. 规模与质量现状

### 11.1 本盘点实扫（可信、可复现）

| 指标 | 数值 | 来源 |
|---|---|---|
| Git 跟踪文件总数 | **873** | `git ls-files` |
| 含文件的直接父目录 / 树中目录节点 | **130 / 142** | 同上推导；130 是去掉文件名后的唯一父路径数，142 是附录 A 树的全部目录节点数 |
| `app/` `.tsx` | 24 | `git ls-files app/` |
| `src/` ts/tsx | 133 | `git ls-files src/` |
| `jme/` `.py` | 257（全仓 `.py` 302） | `git ls-files` |
| `jme/tests/test_*.py` | 87 | `git ls-files jme/tests/` |
| 静态 `def test_` 定义 | 1774（非收集数） | `grep -rh '^\s*def test_' jme/tests --include='*.py'` |
| 前端 `tests/` 文件 | 91（unit 74 / db 16 / integration 1） | `git ls-files tests/` |
| `docs/` 文件 / `.md` / 含文件目录 | 219 / 216 / 56 | `git ls-files docs/` |
| `deliverables/` 文件 | 109 | `git ls-files deliverables/` |
| 根目录跟踪文件 / 调试日志 | 12 / 25 | `git ls-files` + 目录扫描 |
| `/api/v1/jkg/*` 接口 | 23 | `jme/app/api/routes/jkg.py` 装饰器抽取 |

### 11.2 文档基线数字（**互相冲突，本次未重跑测试，不裁定**）

| 指标 | `README.md`（自称 2026-11-21，基线 `35eade5`） | `DEVELOPMENT-HANDOFF.md`（自称 2026-11-20，基线 `7f813cd`） | v1.0 报告引用 |
|---|---|---|---|
| 后端 pytest | **1639 通过 / 0 失败 / 0 跳过**（含强制门禁 67/67） | **1546 收集 / 1546 通过 / 0 失败 / 0 跳过** | 1546 |
| 前端 Jest | 724 通过 / 4 跳过 / 0 失败（86 套件中 85 通过、1 跳过） | 724 通过 / 4 跳过 / 0 失败（86 个测试文件） | 724 / 86 |
| TypeScript | `tsc --noEmit` 0 错误 | 退出码 0 | 0 错误 |
| JME schema | 冻结 v6，本阶段零 DDL | v6 冻结 | 33 张表 v6 |
| JKG 状态 | 「部分：离线核心 + 安装器已测试，尚未对真实库执行安装，未接 API 与界面」 | 「仅代码（无表、无 API、无界面）」 | 「仅核心代码」 |

**这三列都不能直接当作当前 `044e4f3` 的事实**：README 与 HANDOFF 的基线提交都早于当前 HEAD；JKG 一栏在 11-21 的生产安装与 INT-05 之后已被实证推翻（见 §5.10）。**本盘点没有运行任何测试**，因此不给出「当前通过数」这一结论。

---

## 12. 结构观察

1. **基线文档集体落后于代码**：`README.md` 停在 `35eade5`、`DEVELOPMENT-HANDOFF.md` 停在 `7f813cd`，而 HEAD 已是 `044e4f3`；`DOCUMENT_INDEX.md` 自报 199 份而实际 216 个 `.md`。三份「导航文档」都需要一次同步，否则接手人会按过期结论判断 JKG 状态。
2. **JKG 是这一天最大的结构变化**：从 8 个模块扩到 17 个，新增 API 路由、Pydantic schema、安装器脚本、前端页面/客户端/Store/类型、18 个后端测试与 3 个前端测试、10+ 份设计/执行报告。v1.0 「无表无 API 无界面」的结论必须整体作废。
3. **JKG 用了「旁路挂载」**：`main.py` 在应用工厂内部按需导入 `jkg_router`，模块顶层不 import JKG；这样可选模块不会把它的 schema 带进启动路径。这个设计值得保留。
4. **生产操作有完整留痕**：3 个 2026-11-21 备份目录、安装报告、INT-05 部署报告、iOS 真机准备报告都在仓库内，回滚路径可查。
5. **根目录仍有 25 个 `_*.log` 调试日志**：都被 `.gitignore` 忽略，但会让根目录显得杂乱；属于本机调试产物，不是源码。
6. **记忆管理有两个入口**：`app/jme.tsx`（候选审批、记忆列表、归档/遗忘）与 `app/(tabs)/memory.tsx`（概览、整理、JMR）。二者共用 `jmeManagementStore`，不是重复实现，但职责有重叠。现在多了第三个入口 `app/jkg.tsx`，三者性质不同（JKG 是派生图谱，不是记忆编辑）。
7. **三个明确的占位页面**：`ledger.tsx`（P4）、`backup.tsx`（P6）、`recovery.tsx`（P2），页面内已标注阶段，不是坏代码。
8. **文档量仍远大于代码量**：216 个 `docs/*.md` 对 302 个 `.py` + 232 个 ts/tsx。找资料先看 `docs/DOCUMENT_INDEX.md`（分类），再用附录 A（完整路径），不要从 `09-历史归档/` 开始读。
9. **`deliverables/analysis/tools/` 的探针脚本是一次性审计/清理工具**，与 `jme/scripts/` 的运行脚本性质不同，不应混用。
10. **前后端测试目录分开**：前端在根 `tests/`，后端在 `jme/tests/`；两套命令、两套门禁，不要交叉运行。
11. **`jme/app/data/initial_memories.json`** 是初始记忆种子数据，配合 `scripts/import_initial_memories.py` 使用，不是运行时数据库。

---

## 13. 建议阅读顺序

1. `README.md` → `DEVELOPMENT-HANDOFF.md`（先知道现状、风险和禁止事项；**注意二者的 JKG 描述已过时**）
2. 本文件 §0 + 附录 A（拿到当前真实结构）→ `docs/DOCUMENT_INDEX.md`（分类）→ `docs/01-架构设计/`
3. 后端入口：`jme/app/main.py`（重点看 205–218 行的 JKG 按需挂载）→ `app/config.py` → `app/container.py` → `app/api/routes/memories.py` → `app/services/memory_service.py` → `app/repositories/memory_repository.py`
4. 前端入口：`app/_layout.tsx` → `app/(tabs)/index.tsx` → `src/features/chat/ChatScreen.tsx` → `src/services/ai/chatEngine.ts` → `src/services/jme/*`
5. 记忆链路：`src/stores/jmeManagementStore.ts` → `src/services/jme/jmeClient.ts` → `jme/app/api/routes/{memories,context,lifecycle}.py`
6. **JKG 链路（v2.0 新增）**：`docs/03-功能模块/JKG/JKG-INT-00-Integration-Design.md` → `jme/app/jkg/schema.py` → `jme/scripts/upgrade_to_jkg.py` → `jme/app/jkg/adapter.py` → `jme/app/api/routes/jkg.py` → `src/services/jkg/jkgClient.ts` → `src/features/jkg/JkgWorkspace.tsx`；生产执行事实看 `deliverables/reports/JKG-PROD-ENABLE-01-REPORT.md` 与 `JKG-INT-05-PRODUCTION-ROLLOUT-01-REPORT.md`
7. 测试：先跑 `jme/scripts/run_tests.py` 与 `npx jest --runInBand`，再看对应测试文件；**本盘点未代跑**。

---

## 14. 盘点方法与限制

**使用的方法**：

- `git -c core.quotepath=false ls-files` 全量清单（873 个跟踪文件）作为唯一结构口径，并据此统计目录、扩展名与各子包文件数。
- 只读目录扫描（`Get-ChildItem` / `find`）核对被 `.gitignore` 排除的本地与运行时目录，只描述用途、不计入统计。
- 源码结构抽取：Python 正则读取 `jme/app/api/routes/jkg.py` 的路由装饰器（23 个）、`jme/app/jkg/*.py` 的模块 docstring 与行数。
- 关键入口核实：`grep` 检查 `jme/app/main.py` 的 JKG 注册、`app/(tabs)/settings.tsx` 的 `/jkg` 跳转、`app/jkg.tsx` 的页面挂载。
- 交叉核对：`README.md`、`DEVELOPMENT-HANDOFF.md`、`docs/DOCUMENT_INDEX.md` 及 6 份 JKG/JMR 报告。

**限制**：

- **未运行任何测试**，§11.2 的测试数字全部引自文档并标注来源，冲突未裁定。
- 未逐行阅读 216 个文档、257 个后端源文件与 232 个前端源文件；文件职责根据 docstring、文件头注释、调用关系与文档索引归纳。
- 生产数据库（`jme/data/jme.db`）**未打开、未查询**；JKG 的生产安装与建图结果引自两份执行报告，不代表本次复核。
- `.git/`、`node_modules/`、`.expo/`、`dist/`、`jme-backups/`、`jme/data/`、`.workbuddy/`、`.opencode/`、`.zcode/` 等生成或本地目录未纳入文件级统计，仅在 §2.2 与附录 B 描述。
- `.opencode/skills/token-economy/SKILL.md` 在本次盘点时仍是**未跟踪文件**，未提交到 Git；附录 A 中不会出现它。
- 本报告只描述结构与可核对的事实，不对功能正确性、安全性或性能下结论，也不替代任何验收报告。

---

## 附录 A：完整文件树（Git 跟踪，873 个文件）

以下树由 `git ls-files` 全量清单自动生成，路径相对 `D:\JarvisAI`，目录在前、文件在后，同级按名称排序。被 `.gitignore` 排除的内容见附录 B。树共 1015 行：873 个文件节点 + 142 个目录节点。

```text
D:/JarvisAI/
├─ app/
│  ├─ (tabs)/
│  │  ├─ _layout.tsx
│  │  ├─ budget.tsx
│  │  ├─ index.tsx
│  │  ├─ memory.tsx
│  │  └─ settings.tsx
│  ├─ chat/
│  │  └─ [id].tsx
│  ├─ models/
│  │  └─ index.tsx
│  ├─ personas/
│  │  └─ edit.tsx
│  ├─ providers/
│  │  ├─ [id].tsx
│  │  ├─ create.tsx
│  │  ├─ index.tsx
│  │  └─ new.tsx
│  ├─ +not-found.tsx
│  ├─ _layout.tsx
│  ├─ about.tsx
│  ├─ backup.tsx
│  ├─ conversations.tsx
│  ├─ jkg.tsx
│  ├─ jme.tsx
│  ├─ ledger.tsx
│  ├─ licenses.tsx
│  ├─ model-picker.tsx
│  ├─ personas.tsx
│  └─ recovery.tsx
├─ assets/
│  ├─ android-icon-background.png
│  ├─ android-icon-foreground.png
│  ├─ android-icon-monochrome.png
│  ├─ favicon.png
│  ├─ icon.png
│  └─ splash-icon.png
├─ deliverables/
│  ├─ analysis/
│  │  ├─ tools/
│  │  │  ├─ _cleanup01_attribution.py
│  │  │  ├─ _cleanup01_audit.py
│  │  │  ├─ _cleanup01_crosscheck.py
│  │  │  ├─ _cleanup01_csv.py
│  │  │  ├─ _cleanup01_distribution.py
│  │  │  ├─ _cleanup01_final.py
│  │  │  ├─ _cleanup01_forensics.py
│  │  │  ├─ _cleanup01_plan.py
│  │  │  ├─ _cleanup01_postcheck.py
│  │  │  ├─ _cleanup01_precheck.py
│  │  │  ├─ _cleanup01_protected.py
│  │  │  ├─ _cleanup01_reconcile.py
│  │  │  ├─ _cleanup01_run.py
│  │  │  ├─ _cleanup01_split.py
│  │  │  ├─ _jmc01_probe_b1.py
│  │  │  ├─ _jmc01_probe_context.py
│  │  │  ├─ _jmr_auto_inventory.py
│  │  │  ├─ _llm_empty_check.py
│  │  │  ├─ _next01_build_reports.py
│  │  │  ├─ _next01_counts.py
│  │  │  ├─ _next01_dump_pairs.py
│  │  │  ├─ _next01_extract_62.py
│  │  │  ├─ _next01_git_report.py
│  │  │  ├─ _next01_inventory.py
│  │  │  ├─ _next01_licenses.py
│  │  │  ├─ _next01_normalize.py
│  │  │  ├─ _next01_peek.py
│  │  │  ├─ _next01_schema.py
│  │  │  ├─ _next01_validate_csv.py
│  │  │  ├─ _overview_api_check.py
│  │  │  ├─ _overview_cache_e2e.py
│  │  │  ├─ _overview_conflicts.py
│  │  │  ├─ _overview_dist.py
│  │  │  ├─ _overview_e2e_check.py
│  │  │  ├─ _overview_enrich_check.py
│  │  │  ├─ _overview_enricher_check.py
│  │  │  ├─ _overview_exclusions.py
│  │  │  ├─ _overview_no_cost_check.py
│  │  │  ├─ _overview_readonly.py
│  │  │  ├─ _overview_schema.py
│  │  │  ├─ _overview_smoke.py
│  │  │  ├─ _r2_leak_check.py
│  │  │  └─ _r3_switch_check.py
│  │  ├─ cleanup01-audit.json
│  │  ├─ cleanup01-final.json
│  │  ├─ cleanup01-memory-before.json
│  │  ├─ cleanup01-plan.json
│  │  ├─ cleanup01-postcheck.json
│  │  ├─ cleanup01-precheck.json
│  │  ├─ cleanup01-results.json
│  │  ├─ jmr62-pairs.txt
│  │  ├─ jmr62-raw.json
│  │  ├─ jmr62-stats.json
│  │  ├─ overview01-readonly.json
│  │  └─ overview01-schema.json
│  ├─ evidence/
│  │  ├─ jarvis-core-finish-01/
│  │  │  ├─ backend-pytest-final.xml
│  │  │  ├─ device-api-log-excerpt.txt
│  │  │  ├─ jmr-proposal-distinctness.py
│  │  │  ├─ jmr-proposal-distinctness.txt
│  │  │  └─ typescript-final.txt
│  │  ├─ jarvis-next-01/
│  │  │  ├─ expo-daemon.err
│  │  │  ├─ git-diff-stat-cleanup01.txt
│  │  │  ├─ git-diff-stat-final.txt
│  │  │  ├─ git-status-cleanup01.txt
│  │  │  ├─ git-status-final.txt
│  │  │  └─ git-status-overview01.txt
│  │  ├─ jme-auto-governance-01/
│  │  │  ├─ backend-pytest-final.xml
│  │  │  ├─ jmr-pending-analysis.txt
│  │  │  ├─ jmr_governance_analysis.py
│  │  │  ├─ real-db-evidence.txt
│  │  │  └─ typescript-final.txt
│  │  ├─ jmr-device-test-01/
│  │  │  ├─ jmr-conflicts.json
│  │  │  ├─ jmr-proposals.json
│  │  │  ├─ jmr-review-nonhuman.json
│  │  │  ├─ jmr-review-reject-detail.json
│  │  │  ├─ jmr-review-reject.json
│  │  │  ├─ jmr-run-2.json
│  │  │  ├─ jmr-status-final.json
│  │  │  └─ jmr-status.json
│  │  ├─ jmr-finish-01/
│  │  │  ├─ backend-baseline.xml
│  │  │  ├─ backend-final2.xml
│  │  │  ├─ backend-final3.xml
│  │  │  ├─ backend-final4.xml
│  │  │  ├─ backend-final5.xml
│  │  │  ├─ backend-run1.xml
│  │  │  ├─ backend-run2.xml
│  │  │  ├─ backend-run3.xml
│  │  │  ├─ jmr01-review-baseline.xml
│  │  │  ├─ jmr01-review-final.xml
│  │  │  ├─ jmr01-review-final2.xml
│  │  │  └─ jmr01-review-final3.xml
│  │  ├─ jw01/
│  │  │  ├─ _jw01_after1.xml
│  │  │  ├─ _jw01_after2.xml
│  │  │  ├─ _jw01_baseline.xml
│  │  │  ├─ _jw01_final.xml
│  │  │  └─ _jw01_final2.xml
│  │  └─ docs-audit-backend.xml
│  ├─ reports/
│  │  ├─ JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md
│  │  ├─ JKG-INT-05-PRODUCTION-ROLLOUT-01-REPORT.md
│  │  ├─ JKG-INT-05-REPORT.md
│  │  ├─ JKG-IOS-DEVICE-PREP-01-REPORT.md
│  │  ├─ JKG-PROD-ENABLE-01-REPORT.md
│  │  ├─ JMR-06-08-JKG-CORE-01-INDEPENDENT-AUDIT.md
│  │  ├─ JMR-JKG-AUDIT-FIX-01-RE-REVIEW.md
│  │  ├─ JMR-JKG-AUDIT-FIX-01-VERIFICATION-REPORT.md
│  │  ├─ iOS-TEST-01-ExpoQR.png
│  │  └─ jw03-baseline.txt
│  ├─ JarvisAI-V1.0-Spec.zip
│  └─ JarvisAI-V1.0.1-Spec.zip
├─ docs/
│  ├─ 00-项目总览/
│  │  ├─ PRODUCT-FEATURE-INVENTORY.md
│  │  └─ PROJECT-OVERVIEW.md
│  ├─ 01-架构设计/
│  │  ├─ JarvisAI-2.0-Authority-Spec.md
│  │  ├─ JarvisAI-2.0-Three-Modules-Architecture.md
│  │  └─ SYSTEM-ARCHITECTURE.md
│  ├─ 02-技术规范/
│  │  ├─ API-REFERENCE.md
│  │  ├─ DATABASE-DESIGN.md
│  │  ├─ JME-LLM-CONFIG.md
│  │  ├─ SECURITY-AND-PERMISSIONS.md
│  │  └─ TESTING-AND-QUALITY.md
│  ├─ 03-功能模块/
│  │  ├─ Chat/
│  │  │  └─ CHAT-AND-SESSION.md
│  │  ├─ Cost/
│  │  │  └─ COST-CENTER.md
│  │  ├─ JKG/
│  │  │  ├─ JKG-CORE-01-Core-Design-and-Migration-Plan.md
│  │  │  ├─ JKG-INT-00-Integration-Design.md
│  │  │  ├─ JKG-INT-01-Decision-Record.md
│  │  │  ├─ JKG-INT-01-Installer-Runbook.md
│  │  │  ├─ JKG-INT-01-Stage-Ledger.md
│  │  │  ├─ JKG-INT-01-Test-Report.md
│  │  │  ├─ JKG-INT-03-API.md
│  │  │  └─ JKG-INT-04-Lifecycle.md
│  │  ├─ JKG-JPA/
│  │  │  └─ JKG-AND-JPA.md
│  │  ├─ JMR/
│  │  │  ├─ JMR-00-08-Final-Completion-and-Audit-Report.md
│  │  │  ├─ JMR-05-Scheduler-Development-Report.md
│  │  │  ├─ JMR-06-Cost-Governance-Development-Report.md
│  │  │  ├─ JMR-07-Security-Privacy-Development-Report.md
│  │  │  ├─ JMR-07-Security-Privacy-Interim-Report.md
│  │  │  ├─ JMR-08-Overall-Acceptance-Report.md
│  │  │  ├─ JMR.md
│  │  │  └─ JarvisAI-2.0-P2-JMR-Architecture-Design-审查增补版.md
│  │  ├─ Memory/
│  │  │  └─ MEMORY-SYSTEM.md
│  │  ├─ Provider/
│  │  │  └─ AI-MODEL-ARCHITECTURE.md
│  │  ├─ Voice/
│  │  │  └─ VOICE.md
│  │  └─ iOS界面/
│  │     └─ IOS-UI-AND-INTERACTION.md
│  ├─ 04-开发记录/
│  │  ├─ COST-UI-01/
│  │  │  └─ COST-UI-01-REPORT.md
│  │  ├─ JARVIS-CORE-FINISH-01/
│  │  │  ├─ JARVIS-CORE-FINISH-01-INTEGRATION-REPORT.md
│  │  │  ├─ JARVIS-CORE-FINISH-01-SUMMARY.md
│  │  │  └─ device-acceptance.md
│  │  ├─ JARVIS-GIT-SYNC-01/
│  │  │  └─ JARVIS-GIT-SYNC-01-REPORT.md
│  │  ├─ JARVIS-HANDOFF-CLEANUP-01/
│  │  │  └─ JARVIS-HANDOFF-CLEANUP-01-REPORT.md
│  │  ├─ JARVIS-NEXT-01/
│  │  │  ├─ JARVIS-NEXT-01-DEVICE-ACCEPTANCE.md
│  │  │  ├─ JARVIS-NEXT-01-GIT-STATUS.md
│  │  │  ├─ JARVIS-NEXT-01-REPORT.md
│  │  │  └─ JARVIS-NEXT-01-TEST-REPORT.md
│  │  ├─ JEA-01/
│  │  │  └─ JEA-01-AUTO-MEMORY-REPORT.md
│  │  ├─ JKG/
│  │  │  ├─ JKG-CORE-01-Report.md
│  │  │  ├─ JKG-INT-01-Report.md
│  │  │  ├─ JKG-INT-02-03-04-Final-Report.md
│  │  │  ├─ JKG-INT-02-Read-Service-Integration-Report.md
│  │  │  ├─ JKG-INT-02-Report.md
│  │  │  ├─ JKG-INT-03-Report.md
│  │  │  └─ JKG-INT-04-Report.md
│  │  ├─ JME/
│  │  │  ├─ JarvisAI-P1-JME-1-Memory-Engine-Report.md
│  │  │  ├─ JarvisAI-P1-JME-2-Memory-Search-Report.md
│  │  │  ├─ JarvisAI-P1-JME-3-Auto-Extraction-Report.md
│  │  │  ├─ JarvisAI-P1-JME-3-Token-Header-Fix-Report.md
│  │  │  ├─ JarvisAI-P1-JME-4-Hybrid-Retrieval-Report.md
│  │  │  ├─ JarvisAI-P1-JME-4-Vector-Verification-Report.md
│  │  │  ├─ JarvisAI-P1-JME-5-Memory-Lifecycle-Report.md
│  │  │  ├─ JarvisAI-P1-JME-6-LAN-RemoteAddress-Fix-Report.md
│  │  │  ├─ JarvisAI-P1-JME-6-Memory-Integration-Report.md
│  │  │  ├─ JarvisAI-P1-JME-6-RealDevice-Acceptance-GitCheckpoint-Report.md
│  │  │  └─ JarvisAI-P1-JME-6-Security-Remediation-Report.md
│  │  ├─ JME-AUTO-GOVERNANCE-01/
│  │  │  ├─ JME-AUTO-GOVERNANCE-01-DEVICE-ACCEPTANCE.md
│  │  │  ├─ JME-AUTO-GOVERNANCE-01-REPORT.md
│  │  │  └─ JME-AUTO-GOVERNANCE-01-TEST-REPORT.md
│  │  ├─ JME-MEMORY-CONTEXT-01/
│  │  │  └─ JME-MEMORY-CONTEXT-01-REPORT.md
│  │  ├─ JME-MEMORY-OVERVIEW-01/
│  │  │  ├─ JME-MEMORY-OVERVIEW-01-DEVICE-ACCEPTANCE.md
│  │  │  ├─ JME-MEMORY-OVERVIEW-01-R2-REPORT.md
│  │  │  ├─ JME-MEMORY-OVERVIEW-01-REPORT.md
│  │  │  ├─ JME-MEMORY-OVERVIEW-01-TEST-REPORT.md
│  │  │  └─ JME-MEMORY-OVERVIEW-01-执行报告.md
│  │  ├─ JMR/
│  │  │  ├─ JMR-JKG-AUDIT-FIX-01-Re-Review-Brief.md
│  │  │  ├─ JMR-JKG-AUDIT-FIX-01-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-00-Baseline-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-01-UNBLOCK-01-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-01-Unblock-Preparation-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-02-CONFLICT-WRITE-01-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-02-CONFLICT-WRITE-02-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-02-CORE-DEV-01-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-02-CORE-REMEDIATION-01-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-02-P0-REMEDIATION-01-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-04-DEV-01-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-05-DEV-01-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-06-DEV-01-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-07-DEV-01-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-Architecture-Design.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-Architecture-Planning-Report.md
│  │  │  └─ JarvisAI-2.0-P2-JMR-Consolidated-Report.md
│  │  ├─ JMR-AUTO-EXECUTE-R3/
│  │  │  └─ JMR-AUTO-EXECUTE-R3.md
│  │  ├─ JMR-FINISH-01/
│  │  │  ├─ JMR-FINISH-01-FINAL-REPORT.md
│  │  │  └─ JMR-FINISH-01-SPRINT-LEDGER.md
│  │  ├─ JMR-HISTORICAL-CLEANUP/
│  │  │  ├─ JMR-HISTORICAL-62-ANALYSIS.md
│  │  │  ├─ JMR-HISTORICAL-62-DECISION-PLAN.md
│  │  │  ├─ JMR-HISTORICAL-CLEANUP-01-AUDIT.md
│  │  │  ├─ JMR-HISTORICAL-CLEANUP-01-DATA-INTEGRITY.md
│  │  │  └─ JMR-HISTORICAL-CLEANUP-01-REPORT.md
│  │  ├─ JMR-UI-01/
│  │  │  └─ JMR-UI-01-REPORT.md
│  │  ├─ JW/
│  │  │  ├─ JW-00-REPORT.md
│  │  │  ├─ JW-01-REPORT.md
│  │  │  ├─ JW-02-REPORT.md
│  │  │  └─ JW-03-REPORT.md
│  │  ├─ P1-前端/
│  │  │  ├─ JarvisAI-2.0-P1-01-Development-Report.md
│  │  │  ├─ JarvisAI-P1-OpenCode-Go-Session-Header-Fix-Report.md
│  │  │  ├─ JarvisAI-P1-T1.1-Report.md
│  │  │  ├─ JarvisAI-P1-T1.2-Report.md
│  │  │  ├─ JarvisAI-P1-T1.2.2-Report.md
│  │  │  ├─ JarvisAI-P1-T1.2.2.1-Report.md
│  │  │  ├─ JarvisAI-P1-T1.2.2.1-Security-Remediation-Report.md
│  │  │  ├─ JarvisAI-P1-T1.3-Report.md
│  │  │  ├─ JarvisAI-P1-T1.4-Closure-Git-Commit-Report.md
│  │  │  ├─ JarvisAI-P1-T1.4-SQLite-Persistence-Report.md
│  │  │  ├─ JarvisAI-P1-T1.5-Provider-Management-Report.md
│  │  │  ├─ JarvisAI-P1-T1.6-Real-Conversation-Report.md
│  │  │  ├─ JarvisAI-P1-T1.6.1-Provider-Crash-Fix-Report.md
│  │  │  ├─ JarvisAI-P1-T1.6.2-Provider-UX-Report.md
│  │  │  ├─ JarvisAI-P1-T1.7-Chat-UX-Report.md
│  │  │  ├─ JarvisAI-P1-T1.8-B-Persona-System-Report.md
│  │  │  └─ JarvisAI-P1-T1.8-Model-Metadata-Report.md
│  │  ├─ iOS-REMEDIATION-01/
│  │  │  └─ iOS-REMEDIATION-01-REPORT.md
│  │  ├─ 变更日志/
│  │  │  └─ CHANGELOG.md
│  │  ├─ 安全整改/
│  │  │  ├─ JarvisAI-Memory-2-P0-03-Implementation-Report.md
│  │  │  ├─ JarvisAI-Memory-2-P0-03A-Batch-A-B-Implementation-Report.md
│  │  │  ├─ JarvisAI-Memory-2-P0-03B-BatchB-Delivery-Report.md
│  │  │  ├─ P0-03A-Remediation-Consolidated-Report.md
│  │  │  ├─ P0-03A-Remediation-Execution-Report.md
│  │  │  └─ P0-03A-Remediation-Risk-Register.md
│  │  ├─ 记忆治理/
│  │  │  ├─ JarvisAI-P1-Task003A-Memory-Approval-Security-Revision-Report.md
│  │  │  ├─ JarvisAI-P1-Task003A2-Final-Architecture-Closure.md
│  │  │  ├─ JarvisAI-P1-Task003A3-Final-Architecture-Closure.md
│  │  │  ├─ JarvisAI-P1-Task003A4-Final-Architecture-Closure.md
│  │  │  ├─ JarvisAI-P1-Task003B-JME-Security-Gate-Implementation.md
│  │  │  └─ JarvisAI-P1-Task003B1-Security-Fix-Report.md
│  │  ├─ 运维记录/
│  │  │  └─ JarvisAI-USB-Full-Backup-Report.md
│  │  ├─ 问题台账/
│  │  │  └─ KNOWN-ISSUES.md
│  │  └─ JARVIS-DOCS-CLASSIFICATION-01-REPORT.md
│  ├─ 05-任务书/
│  │  └─ 已完成/
│  │     ├─ JarvisAI-2.0-P2-JMR-Task-Breakdown.md
│  │     ├─ JarvisAI-Memory-2-P0-02A-Final-Safety-Remediation-Plan.md
│  │     └─ JarvisAI-P1-Task003-Memory-Decision-Approval-Plan.md
│  ├─ 06-审核报告/
│  │  ├─ 回归审核/
│  │  │  ├─ JMR-DEVICE-TEST-01/
│  │  │  │  ├─ JMR-DEVICE-TEST-01-REPORT.md
│  │  │  │  └─ api-evidence-summary.md
│  │  │  ├─ JMR-FINISH-01/
│  │  │  │  └─ README.md
│  │  │  ├─ JarvisAI-2.0-iOS-TEST-01-Report.md
│  │  │  ├─ JarvisAI-2.0-iOS-TEST-02-Report.md
│  │  │  └─ P0-03A-Remediation-Test-Evidence.md
│  │  ├─ 安全审计/
│  │  │  ├─ JME-DIRECT-WRITE-AUDIT-01-REPORT.md
│  │  │  ├─ JarvisAI-2.0-P1-Security-Closure-Report.md
│  │  │  ├─ JarvisAI-Database-v6-Migration-Audit.md
│  │  │  ├─ JarvisAI-Memory-2-P0-01-Startup-Migration-Safety-Audit.md
│  │  │  ├─ JarvisAI-Memory-2-P0-02-Safety-Remediation-Review.md
│  │  │  ├─ JarvisAI-Memory-2-P0-03A-Safety-Gap-Review.md
│  │  │  ├─ JarvisAI-P1-Task003A1-Final-Security-Review.md
│  │  │  └─ P0-03A-Remediation-Independent-Review.md
│  │  ├─ 开发审核/
│  │  │  ├─ JME-CHAT-INTEGRATION-01_ARCHITECTURE_REVIEW.md
│  │  │  ├─ JME-Current-State.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-02-CORE-REVIEW-01-Report.md
│  │  │  ├─ JarvisAI-2.0-P2-JMR-02-CORE-REVIEW-02-Report.md
│  │  │  └─ JarvisAI-2.0-P2-JMR-Current-State-Review.md
│  │  └─ 独立审计/
│  │     ├─ JARVIS-CACHE-AUDIT-01.md
│  │     ├─ JARVIS-MEMORY-ROADMAP-AUDIT-01-REPORT.md
│  │     ├─ JME-MEMORY-CONTEXT-01-INDEPENDENT-AUDIT.md
│  │     ├─ JME-MEMORY-OVERVIEW-01-INDEPENDENT-AUDIT.md
│  │     ├─ JME-MEMORY-OVERVIEW-01-R2-INDEPENDENT-REREVIEW.md
│  │     ├─ JMR-FINISH-00-AUDIT.md
│  │     ├─ JMR-FINISH-01-JMR01-INDEPENDENT-REVIEW.md
│  │     ├─ JarvisAI-2.0-Full-Project-Audit-Consolidated-2026-11-17.md
│  │     ├─ JarvisAI-2.0-P1-Third-Round-Independent-Review.md
│  │     ├─ JarvisAI-2.0-P2-JMR-01-Independent-Acceptance-Report.md
│  │     ├─ JarvisAI-Memory-2-Architecture-Audit.md
│  │     ├─ JarvisAI-Memory-2-Phase-0A-Engineering-Baseline-Audit.md
│  │     ├─ JarvisAI-P1-JME-6-Independent-Review-Report.md
│  │     ├─ JarvisAI-Workspace-Recovery-Audit.md
│  │     ├─ License-Audit.md
│  │     └─ Review-E-Independent-Architecture.md
│  ├─ 07-决策记录/
│  │  ├─ DEVELOPMENT-STANDARDS.md
│  │  └─ JW-01-INTERACTION-REVISION.md
│  ├─ 08-路线图/
│  │  ├─ 研究资料/
│  │  │  ├─ JarvisAI-2.0-OpenSource-Research.md
│  │  │  ├─ JarvisAI-2.0-Research-Executive-Summary.md
│  │  │  ├─ JarvisAI-2.0-Technology-Selection.md
│  │  │  ├─ Master-Architecture-Decisions.md
│  │  │  ├─ Research-A-Knowledge-Graph.md
│  │  │  ├─ Research-B-Reflection.md
│  │  │  └─ Research-C-Proactive.md
│  │  ├─ DEVELOPMENT-ROADMAP.md
│  │  ├─ JarvisAI-2.0-Implementation-Roadmap.md
│  │  └─ JarvisAI-Long-Term-Strategy-and-RD-Plan-V1.0.md
│  ├─ 09-历史归档/
│  │  ├─ 历史任务/
│  │  │  └─ JME-Memory-Import-2026-11-16-Report.md
│  │  ├─ 历史文档索引/
│  │  │  ├─ DEVELOPMENT-HANDOFF-2026-11-17.md
│  │  │  └─ README.md
│  │  └─ 旧版本设计/
│  │     ├─ V1.0技术规格/
│  │     │  ├─ 01-项目总体架构设计.md
│  │     │  ├─ 02-工程目录结构.md
│  │     │  ├─ 03-数据库设计.md
│  │     │  ├─ 04-API接口设计.md
│  │     │  ├─ 05-长期记忆引擎设计.md
│  │     │  ├─ 06-成本控制系统设计.md
│  │     │  ├─ 07-UI页面与交互规范.md
│  │     │  ├─ 08-安全设计.md
│  │     │  ├─ 09-测试方案.md
│  │     │  ├─ 10-分阶段开发任务清单.md
│  │     │  ├─ 11-第一阶段实施指令.md
│  │     │  ├─ 12-技术风险与待确认事项.md
│  │     │  └─ README.md
│  │     ├─ V1.0规格交付包/
│  │     │  ├─ DELIVERY-V1.0.1.md
│  │     │  ├─ DELIVERY.md
│  │     │  ├─ JarvisAI-V1.0-Spec-Core.md
│  │     │  ├─ JarvisAI-V1.0-Spec-Full.md
│  │     │  ├─ JarvisAI-V1.0.1-Spec-Core.md
│  │     │  └─ JarvisAI-V1.0.1-Spec-Full.md
│  │     ├─ jme/
│  │     │  └─ README.md
│  │     └─ 早期初稿/
│  │        ├─ API.md
│  │        ├─ ARCHITECTURE.md
│  │        ├─ BUDGET.md
│  │        ├─ DATABASE.md
│  │        ├─ DEVELOPMENT.md
│  │        └─ PROJECT.md
│  ├─ 10-Agent交接/
│  │  └─ 历史交接/
│  │     └─ JarvisAI-Handover.md
│  ├─ spec/
│  │  ├─ contracts/
│  │  │  └─ jarvis-contracts.d.ts
│  │  └─ schema/
│  │     ├─ v1_init.sql
│  │     └─ verify_v1_schema.mjs
│  └─ DOCUMENT_INDEX.md
├─ jme/
│  ├─ app/
│  │  ├─ api/
│  │  │  ├─ routes/
│  │  │  │  ├─ __init__.py
│  │  │  │  ├─ context.py
│  │  │  │  ├─ embedding.py
│  │  │  │  ├─ extraction.py
│  │  │  │  ├─ forget.py
│  │  │  │  ├─ governance.py
│  │  │  │  ├─ health.py
│  │  │  │  ├─ hybrid.py
│  │  │  │  ├─ jkg.py
│  │  │  │  ├─ jmr.py
│  │  │  │  ├─ jmr_auto_execute.py
│  │  │  │  ├─ lan_test.py
│  │  │  │  ├─ lifecycle.py
│  │  │  │  ├─ memories.py
│  │  │  │  ├─ modification.py
│  │  │  │  ├─ overview.py
│  │  │  │  ├─ sources.py
│  │  │  │  └─ system.py
│  │  │  ├─ __init__.py
│  │  │  ├─ deps.py
│  │  │  └─ errors.py
│  │  ├─ core/
│  │  │  ├─ __init__.py
│  │  │  ├─ approved_protection.py
│  │  │  ├─ auto_governance.py
│  │  │  ├─ dedup.py
│  │  │  ├─ errors.py
│  │  │  ├─ fingerprint.py
│  │  │  ├─ lifecycle_policy.py
│  │  │  ├─ logging.py
│  │  │  ├─ personal_sensitivity.py
│  │  │  ├─ production_guard.py
│  │  │  ├─ search.py
│  │  │  ├─ security.py
│  │  │  ├─ security_gate.py
│  │  │  ├─ sensitive.py
│  │  │  └─ timeutils.py
│  │  ├─ data/
│  │  │  └─ initial_memories.json
│  │  ├─ database/
│  │  │  ├─ __init__.py
│  │  │  ├─ backup.py
│  │  │  ├─ connection.py
│  │  │  ├─ forget_schema.py
│  │  │  ├─ migrations.py
│  │  │  ├─ models.py
│  │  │  ├─ modification_schema.py
│  │  │  └─ search_index.py
│  │  ├─ governance/
│  │  │  ├─ __init__.py
│  │  │  ├─ audit_bus.py
│  │  │  ├─ config.py
│  │  │  ├─ context.py
│  │  │  ├─ cost_governor.py
│  │  │  ├─ errors.py
│  │  │  ├─ identity.py
│  │  │  ├─ integration.py
│  │  │  ├─ key_material.py
│  │  │  ├─ projection.py
│  │  │  ├─ schema.py
│  │  │  ├─ task_registry.py
│  │  │  └─ write_governor.py
│  │  ├─ jkg/
│  │  │  ├─ __init__.py
│  │  │  ├─ adapter.py
│  │  │  ├─ config.py
│  │  │  ├─ errors.py
│  │  │  ├─ extraction.py
│  │  │  ├─ governance.py
│  │  │  ├─ ingestor.py
│  │  │  ├─ initializer.py
│  │  │  ├─ lifecycle.py
│  │  │  ├─ matching.py
│  │  │  ├─ models.py
│  │  │  ├─ normalization.py
│  │  │  ├─ query.py
│  │  │  ├─ repository.py
│  │  │  ├─ schema.py
│  │  │  ├─ serialization.py
│  │  │  └─ service.py
│  │  ├─ jmr/
│  │  │  ├─ __init__.py
│  │  │  ├─ auto_execute.py
│  │  │  ├─ auto_execute_runner.py
│  │  │  ├─ bridge.py
│  │  │  ├─ config.py
│  │  │  ├─ cost_governance.py
│  │  │  ├─ cost_policy.py
│  │  │  ├─ detectors.py
│  │  │  ├─ errors.py
│  │  │  ├─ provenance.py
│  │  │  ├─ query.py
│  │  │  ├─ records.py
│  │  │  ├─ scheduler.py
│  │  │  ├─ scheduler_engine.py
│  │  │  ├─ scheduler_store.py
│  │  │  ├─ sensitive.py
│  │  │  ├─ service.py
│  │  │  └─ store.py
│  │  ├─ repositories/
│  │  │  ├─ __init__.py
│  │  │  ├─ candidate_repository.py
│  │  │  ├─ forget_request_repository.py
│  │  │  ├─ lifecycle_repository.py
│  │  │  ├─ memory_repository.py
│  │  │  ├─ modification_request_repository.py
│  │  │  ├─ security_event_repository.py
│  │  │  ├─ source_repository.py
│  │  │  └─ system_repository.py
│  │  ├─ schemas/
│  │  │  ├─ __init__.py
│  │  │  ├─ common.py
│  │  │  ├─ context.py
│  │  │  ├─ extraction.py
│  │  │  ├─ forget.py
│  │  │  ├─ hybrid.py
│  │  │  ├─ jkg.py
│  │  │  ├─ jmr.py
│  │  │  ├─ lifecycle.py
│  │  │  ├─ memory.py
│  │  │  ├─ modification.py
│  │  │  ├─ overview.py
│  │  │  ├─ source.py
│  │  │  └─ system.py
│  │  ├─ services/
│  │  │  ├─ extraction/
│  │  │  │  ├─ __init__.py
│  │  │  │  ├─ engine.py
│  │  │  │  ├─ local.py
│  │  │  │  └─ prompt.py
│  │  │  ├─ llm/
│  │  │  │  ├─ __init__.py
│  │  │  │  ├─ base.py
│  │  │  │  ├─ budget.py
│  │  │  │  ├─ factory.py
│  │  │  │  └─ openai_compatible.py
│  │  │  ├─ reflection/
│  │  │  │  ├─ __init__.py
│  │  │  │  ├─ engine.py
│  │  │  │  ├─ local.py
│  │  │  │  └─ prompt.py
│  │  │  ├─ __init__.py
│  │  │  ├─ approval_service.py
│  │  │  ├─ auto_memory.py
│  │  │  ├─ embedding.py
│  │  │  ├─ forget_service.py
│  │  │  ├─ hybrid_search_service.py
│  │  │  ├─ initial_import.py
│  │  │  ├─ lifecycle_service.py
│  │  │  ├─ memory_context_service.py
│  │  │  ├─ memory_overview.py
│  │  │  ├─ memory_overview_cache.py
│  │  │  ├─ memory_overview_enricher.py
│  │  │  ├─ memory_service.py
│  │  │  ├─ migration_service.py
│  │  │  ├─ modification_service.py
│  │  │  ├─ source_service.py
│  │  │  ├─ summary_fact_check.py
│  │  │  ├─ system_service.py
│  │  │  └─ vector_store.py
│  │  ├─ __init__.py
│  │  ├─ __main__.py
│  │  ├─ config.py
│  │  ├─ container.py
│  │  ├─ init_db.py
│  │  ├─ main.py
│  │  └─ p1_gate.py
│  ├─ p0_gate_dist/
│  │  ├─ jme_p0_gate/
│  │  │  ├─ __init__.py
│  │  │  └─ plugin.py
│  │  └─ pyproject.toml
│  ├─ scripts/
│  │  ├─ backup.ps1
│  │  ├─ backup_db.py
│  │  ├─ backup_macos.sh
│  │  ├─ export.ps1
│  │  ├─ export_macos.sh
│  │  ├─ export_memories.py
│  │  ├─ import_initial_memories.py
│  │  ├─ restore.ps1
│  │  ├─ restore_db.py
│  │  ├─ restore_macos.sh
│  │  ├─ run_tests.py
│  │  ├─ start.ps1
│  │  ├─ start_lan_test.ps1
│  │  ├─ start_macos.sh
│  │  ├─ stop.ps1
│  │  ├─ stop_lan_test.ps1
│  │  ├─ stop_macos.sh
│  │  ├─ test_lan_ip_detection.ps1
│  │  ├─ test_lan_script_safety.ps1
│  │  ├─ test_lan_subnet_comparison.ps1
│  │  ├─ upgrade_to_jkg.py
│  │  └─ upgrade_to_v6.py
│  ├─ tests/
│  │  ├─ _fixtures/
│  │  │  ├─ jkg_schema_factory.py
│  │  │  └─ schema_factory.py
│  │  ├─ fixtures/
│  │  │  └─ debug_probes/
│  │  │     ├─ scratch_check.py
│  │  │     └─ scratch_probe.py
│  │  ├─ conftest.py
│  │  ├─ test_approved_memory_protection.py
│  │  ├─ test_archive.py
│  │  ├─ test_audit_logs.py
│  │  ├─ test_auth.py
│  │  ├─ test_auto_governance.py
│  │  ├─ test_auto_memory.py
│  │  ├─ test_backup_restore.py
│  │  ├─ test_db.py
│  │  ├─ test_direct_write_gate.py
│  │  ├─ test_embedding.py
│  │  ├─ test_export.py
│  │  ├─ test_extraction.py
│  │  ├─ test_extraction_api.py
│  │  ├─ test_forget_approval.py
│  │  ├─ test_health.py
│  │  ├─ test_hybrid_api.py
│  │  ├─ test_hybrid_search.py
│  │  ├─ test_index_lifecycle.py
│  │  ├─ test_initial_import.py
│  │  ├─ test_jkg_api.py
│  │  ├─ test_jkg_audit_feed.py
│  │  ├─ test_jkg_core.py
│  │  ├─ test_jkg_extraction.py
│  │  ├─ test_jkg_extraction_governance.py
│  │  ├─ test_jkg_ingestor.py
│  │  ├─ test_jkg_init_api.py
│  │  ├─ test_jkg_init_lifecycle.py
│  │  ├─ test_jkg_initializer.py
│  │  ├─ test_jkg_integration.py
│  │  ├─ test_jkg_lifecycle.py
│  │  ├─ test_jkg_lifecycle_ingest.py
│  │  ├─ test_jkg_matching.py
│  │  ├─ test_jkg_projection_scan.py
│  │  ├─ test_jkg_read_service.py
│  │  ├─ test_jkg_sync_api.py
│  │  ├─ test_jkg_task_registry.py
│  │  ├─ test_jmr08_acceptance.py
│  │  ├─ test_jmr08_audit_fixes.py
│  │  ├─ test_jmr_api.py
│  │  ├─ test_jmr_auto_execute.py
│  │  ├─ test_jmr_cost_governance.py
│  │  ├─ test_jmr_cost_policy.py
│  │  ├─ test_jmr_detectors.py
│  │  ├─ test_jmr_privacy.py
│  │  ├─ test_jmr_privacy_gate.py
│  │  ├─ test_jmr_provenance_expiry.py
│  │  ├─ test_jmr_provenance_f1.py
│  │  ├─ test_jmr_review_bridge.py
│  │  ├─ test_jmr_scheduler.py
│  │  ├─ test_jmr_scheduler_engine.py
│  │  ├─ test_jmr_security.py
│  │  ├─ test_jmr_service.py
│  │  ├─ test_lan_test_page.py
│  │  ├─ test_lifecycle.py
│  │  ├─ test_lifecycle_governance.py
│  │  ├─ test_llm_provider_content.py
│  │  ├─ test_memories_crud.py
│  │  ├─ test_memories_query.py
│  │  ├─ test_memory_context.py
│  │  ├─ test_memory_context_e2e.py
│  │  ├─ test_memory_overview.py
│  │  ├─ test_memory_overview_cache.py
│  │  ├─ test_memory_overview_enricher.py
│  │  ├─ test_memory_overview_forget_r2.py
│  │  ├─ test_memory_overview_r2_leak.py
│  │  ├─ test_migration.py
│  │  ├─ test_p0_defense_selfcheck.py
│  │  ├─ test_p0_remediation_gate.py
│  │  ├─ test_p0_remediation_r2.py
│  │  ├─ test_p0_remediation_r3.py
│  │  ├─ test_p0_remediation_r4.py
│  │  ├─ test_p1_closure_v2.py
│  │  ├─ test_p1_governance.py
│  │  ├─ test_p1_governance_api.py
│  │  ├─ test_p1_security_closure.py
│  │  ├─ test_projection_readonly_uri.py
│  │  ├─ test_search.py
│  │  ├─ test_security_fix_b1.py
│  │  ├─ test_security_gate.py
│  │  ├─ test_sensitive_bypass_r2.py
│  │  ├─ test_sources.py
│  │  ├─ test_startup_safety.py
│  │  ├─ test_summary_fact_check_r2.py
│  │  ├─ test_system_info.py
│  │  ├─ test_upgrade_to_jkg.py
│  │  ├─ test_validation.py
│  │  └─ test_vector_store.py
│  ├─ .env.example
│  ├─ .gitignore
│  ├─ p0_gate_core.py
│  ├─ p0_gate_plugin.py
│  ├─ pytest.ini
│  └─ requirements.txt
├─ scripts/
│  └─ check-secrets.mjs
├─ src/
│  ├─ components/
│  │  ├─ chat/
│  │  │  ├─ ChatComposer.tsx
│  │  │  ├─ ChatHeader.tsx
│  │  │  ├─ ChatList.tsx
│  │  │  ├─ MarkdownText.tsx
│  │  │  ├─ MemoryUsageSheet.tsx
│  │  │  ├─ MessageBubble.tsx
│  │  │  └─ WelcomeState.tsx
│  │  ├─ memory/
│  │  │  ├─ JmeMemoryEditModal.tsx
│  │  │  ├─ MemoryCard.tsx
│  │  │  ├─ MemoryEditorModal.tsx
│  │  │  └─ MemoryOverviewPanel.tsx
│  │  └─ ui/
│  │     ├─ Banner.tsx
│  │     ├─ Button.tsx
│  │     ├─ Card.tsx
│  │     ├─ EmptyState.tsx
│  │     ├─ GroupedSection.tsx
│  │     ├─ LoadingState.tsx
│  │     ├─ ProgressBar.tsx
│  │     ├─ Row.tsx
│  │     ├─ Screen.tsx
│  │     ├─ SegmentedControl.tsx
│  │     └─ index.ts
│  ├─ constants/
│  │  ├─ demo.ts
│  │  ├─ memory.ts
│  │  ├─ theme.ts
│  │  └─ thirdPartyLicenses.ts
│  ├─ features/
│  │  ├─ about/
│  │  │  ├─ AboutScreen.tsx
│  │  │  └─ LicensesScreen.tsx
│  │  ├─ chat/
│  │  │  ├─ ChatScreen.tsx
│  │  │  └─ ModelPickerScreen.tsx
│  │  ├─ jkg/
│  │  │  ├─ JkgInitializerSection.tsx
│  │  │  └─ JkgWorkspace.tsx
│  │  ├─ jme/
│  │  │  └─ JmeSettingsSection.tsx
│  │  ├─ jmr/
│  │  │  ├─ JmrAutoExecuteSection.tsx
│  │  │  ├─ JmrWorkspace.tsx
│  │  │  ├─ index.ts
│  │  │  └─ memoryCareModel.ts
│  │  ├─ personas/
│  │  │  ├─ PersonaEditScreen.tsx
│  │  │  ├─ PersonaListScreen.tsx
│  │  │  └─ components.tsx
│  │  └─ providers/
│  │     ├─ ProviderCatalogScreen.tsx
│  │     ├─ ProviderEditScreen.tsx
│  │     ├─ ProviderListScreen.tsx
│  │     ├─ VendorPickerModal.tsx
│  │     └─ components.tsx
│  ├─ hooks/
│  │  └─ useColorTheme.ts
│  ├─ services/
│  │  ├─ ai/
│  │  │  ├─ chatEngine.ts
│  │  │  ├─ chatEngineProvider.ts
│  │  │  ├─ contextBuilder.ts
│  │  │  ├─ localOverviewCache.ts
│  │  │  ├─ memoryOrganizer.ts
│  │  │  ├─ mockAssistant.ts
│  │  │  ├─ modelSelection.ts
│  │  │  ├─ personaPromptBuilder.ts
│  │  │  └─ summaryFactCheck.ts
│  │  ├─ budget/
│  │  │  ├─ budgetGuard.ts
│  │  │  ├─ budgetProvider.ts
│  │  │  ├─ costMath.ts
│  │  │  └─ sqliteBudgetLedger.ts
│  │  ├─ cost/
│  │  │  ├─ costCenterMath.ts
│  │  │  ├─ costCenterProvider.ts
│  │  │  ├─ costCenterRepository.ts
│  │  │  └─ jmrCostStatus.ts
│  │  ├─ database/
│  │  │  ├─ migrations/
│  │  │  │  ├─ v001Init.ts
│  │  │  │  ├─ v002AddMockFlag.ts
│  │  │  │  ├─ v003ProviderRuntime.ts
│  │  │  │  ├─ v004ProviderServiceType.ts
│  │  │  │  ├─ v005ModelMetadata.ts
│  │  │  │  └─ v006Persona.ts
│  │  │  ├─ connection.ts
│  │  │  ├─ expoSqlDb.ts
│  │  │  ├─ migrate.ts
│  │  │  └─ sqlDb.ts
│  │  ├─ jkg/
│  │  │  └─ jkgClient.ts
│  │  ├─ jme/
│  │  │  ├─ jmeClient.ts
│  │  │  ├─ jmeProvider.ts
│  │  │  ├─ memoryContextBuilder.ts
│  │  │  ├─ memoryContextPolicy.ts
│  │  │  ├─ memoryExtractionService.ts
│  │  │  └─ memoryRetrievalService.ts
│  │  ├─ jmr/
│  │  │  ├─ jmrAutoExecute.ts
│  │  │  └─ jmrClient.ts
│  │  ├─ personas/
│  │  │  └─ builtinPersonas.ts
│  │  ├─ providers/
│  │  │  ├─ modelMetadataService.ts
│  │  │  ├─ modelsDevSource.ts
│  │  │  ├─ openAICompatibleAdapter.ts
│  │  │  ├─ presets.ts
│  │  │  ├─ providerCatalog.ts
│  │  │  ├─ providerConnectionTester.ts
│  │  │  ├─ providerModelFetcher.ts
│  │  │  ├─ providerValidator.ts
│  │  │  ├─ sseParser.ts
│  │  │  ├─ streamFetch.ts
│  │  │  └─ urlRecognizer.ts
│  │  ├─ repositories/
│  │  │  ├─ chatRepositoryProvider.ts
│  │  │  ├─ contracts.ts
│  │  │  ├─ personaRepositoryProvider.ts
│  │  │  ├─ providerRepositoryProvider.ts
│  │  │  ├─ sqliteChatRepository.ts
│  │  │  ├─ sqlitePersonaRepository.ts
│  │  │  └─ sqliteProviderRepository.ts
│  │  ├─ security/
│  │  │  └─ apiKeyStore.ts
│  │  └─ appInfo.ts
│  ├─ stores/
│  │  ├─ chatStore.ts
│  │  ├─ costStore.ts
│  │  ├─ jkgStore.ts
│  │  ├─ jmeManagementStore.ts
│  │  ├─ jmeMemoryReadStore.ts
│  │  ├─ jmeStore.ts
│  │  ├─ jmrStore.ts
│  │  ├─ memoryStore.ts
│  │  ├─ personaStore.ts
│  │  ├─ providerStore.ts
│  │  └─ settingsStore.ts
│  ├─ types/
│  │  ├─ chat.ts
│  │  ├─ cost.ts
│  │  ├─ jarvis-contracts.d.ts
│  │  ├─ jkg.ts
│  │  ├─ jme.ts
│  │  ├─ jmeOverview.ts
│  │  ├─ jmr.ts
│  │  ├─ memory.ts
│  │  ├─ persona.ts
│  │  ├─ provider.ts
│  │  └─ settings.ts
│  └─ utils/
│     ├─ clipboard.ts
│     ├─ format.ts
│     ├─ fuzzySearch.ts
│     ├─ id.ts
│     ├─ logger.ts
│     ├─ markdown.ts
│     ├─ modelMetadataFormat.ts
│     └─ redact.ts
├─ tests/
│  ├─ db/
│  │  ├─ budgetGuard.test.js
│  │  ├─ chatLogging.test.js
│  │  ├─ chatPersistence.test.js
│  │  ├─ chatRealFlow.test.js
│  │  ├─ database.test.js
│  │  ├─ jmeSettings.test.js
│  │  ├─ listStructure.test.js
│  │  ├─ modelMetadataSync.test.js
│  │  ├─ nodeSqlDb.js
│  │  ├─ personaRepository.test.js
│  │  ├─ personaStore.test.ts
│  │  ├─ providerCatalogImport.test.js
│  │  ├─ providerModelFetch.test.js
│  │  ├─ providerPersistence.test.js
│  │  ├─ providerRepository.test.js
│  │  └─ themePreference.test.js
│  ├─ integration/
│  │  └─ jmeHttp.test.js
│  └─ unit/
│     ├─ helpers/
│     │  └─ fakeChatEngine.ts
│     ├─ aboutScreen.test.tsx
│     ├─ adapterStreaming.test.ts
│     ├─ apiKeyStore.test.ts
│     ├─ appInfo.test.ts
│     ├─ chatComponents.test.tsx
│     ├─ chatEngineMemory.test.ts
│     ├─ chatQuickSwitch.test.tsx
│     ├─ chatScreen.test.tsx
│     ├─ chatStore.test.ts
│     ├─ chatStoreMemoryExtraction.test.ts
│     ├─ check-secrets.test.js
│     ├─ components.test.tsx
│     ├─ contextBuilder.test.ts
│     ├─ costCenter.test.ts
│     ├─ costCenterScreen.test.tsx
│     ├─ costMath.test.ts
│     ├─ costScreen.test.tsx
│     ├─ fuzzySearch.test.ts
│     ├─ jkgClient.test.ts
│     ├─ jkgStore.test.ts
│     ├─ jkgWorkspace.test.tsx
│     ├─ jmeClient.test.ts
│     ├─ jmeFlow.test.ts
│     ├─ jmeMemoryReadStore.test.ts
│     ├─ jmeRuntime.test.ts
│     ├─ jmeScreen.test.tsx
│     ├─ jmeSettingsSection.test.tsx
│     ├─ jmrAutoExecute.test.ts
│     ├─ jmrClient.test.ts
│     ├─ jmrStore.test.ts
│     ├─ jmrWorkspace.test.tsx
│     ├─ licensesScreen.test.tsx
│     ├─ localOverviewCache.test.ts
│     ├─ logger.test.ts
│     ├─ markdown.test.ts
│     ├─ memoryCareModel.test.ts
│     ├─ memoryContextBuilder.test.ts
│     ├─ memoryContextPolicy.test.ts
│     ├─ memoryExtractionService.test.ts
│     ├─ memoryOrganizer.test.ts
│     ├─ memoryOverviewPanel.test.tsx
│     ├─ memoryRetrievalService.test.ts
│     ├─ memoryScreen.test.tsx
│     ├─ memoryStore.test.ts
│     ├─ memoryUsageSheet.test.tsx
│     ├─ messageBubbleRetry.test.tsx
│     ├─ modelMetadataFormat.test.ts
│     ├─ modelPicker.test.tsx
│     ├─ modelsDevSource.test.ts
│     ├─ networkFailure.test.ts
│     ├─ openAICompatibleAdapter.test.ts
│     ├─ openCodeGoSessionHeader.test.ts
│     ├─ personaChatEngine.test.ts
│     ├─ personaEditExisting.test.tsx
│     ├─ personaEditNew.test.tsx
│     ├─ personaListScreen.test.tsx
│     ├─ personaPromptBuilder.test.ts
│     ├─ providerCatalog.test.ts
│     ├─ providerCatalogScreen.test.tsx
│     ├─ providerConnectionTester.test.ts
│     ├─ providerEditScreen.test.tsx
│     ├─ providerModelFetcher.test.ts
│     ├─ providerScreens.test.tsx
│     ├─ providerValidator.test.ts
│     ├─ realChatEngine.test.ts
│     ├─ redact.test.ts
│     ├─ rowOverflow.test.tsx
│     ├─ settingsScreen.test.tsx
│     ├─ smoke.test.ts
│     ├─ summaryFactCheck.test.ts
│     ├─ theme.test.ts
│     ├─ themePersistence.test.ts
│     └─ urlRecognizer.test.ts
├─ .gitignore
├─ DEVELOPMENT-HANDOFF.md
├─ JARVISAI_MASTER_STATUS.md
├─ JMR-HISTORICAL-62-DETAILS.csv
├─ JMR-HISTORICAL-CLEANUP-01-DETAILS.csv
├─ README.md
├─ SMALL-ISSUES-BACKLOG.md
├─ app.json
├─ jest.config.js
├─ package-lock.json
├─ package.json
└─ tsconfig.json
```

## 附录 B：不入 Git 的本地与运行时目录

> 由本地目录扫描得到，均不出现在附录 A 的 Git 跟踪树中。`node_modules/`、`.git/`、`dist/` 内部条目数量庞大，只列到一级；带 `…` 表示还有更多同级项。
> **这些目录/文件不是源码，不要提交，也不要当作项目结构的一部分统计。**

```text
D:/JarvisAI/  (未纳入 Git 的部分)
├─ .expo/
│  ├─ README.md
│  ├─ cache
│  ├─ devices.json
│  └─ types
├─ .git/
│  ├─ COMMIT_EDITMSG
│  ├─ FETCH_HEAD
│  ├─ HEAD
│  ├─ ORIG_HEAD
│  ├─ config
│  ├─ description
│  ├─ hooks
│  ├─ index
│  ├─ info
│  ├─ logs
│  ├─ objects
│  └─ refs
├─ .opencode/
│  └─ skills
├─ .workbuddy/
│  ├─ dev-unblock-baseline
│  ├─ iOS-REMEDIATION-01-backup
│  ├─ memory
│  └─ p0-03a-remediation-backup
├─ .zcode/
│  └─ agents
├─ data/  空目录
├─ dist/
│  ├─ _expo
│  ├─ assets
│  └─ metadata.json
├─ jme/  （仅列出未跟踪的子项）
│  ├─ .pytest_cache/
│  ├─ .venv/
│  ├─ __pycache__/
│  ├─ backups/
│  ├─ data/  21 项：数据库/密钥/日志，禁止入库
│  ├─ exports/
│  └─ logs/
├─ jme-backups/  9 个子目录 + 4 个探针脚本（JME-1~5 快照 + 3 个 2026-11-21 JKG 备份）
│  ├─ JME-1-pre-JME-2-20261110-184224
│  ├─ JME-1-pre-JME-2-20261110-184231
│  ├─ JME-2-pre-JME-3-20261110-190835
│  ├─ JME-3-pre-token-fix-20261110-200325
│  ├─ JME-4-pre-dev-20261111-093257
│  ├─ JME-5-pre-dev-20261111-112845
│  ├─ _http_verify.py
│  ├─ _jme5_backup.py
│  ├─ _smoke_lifecycle.py
│  ├─ _smoke_migration.py
│  ├─ jkg-device-test-20261121
│  ├─ jkg-prod-install-20261121
│  └─ jkg-prod-int05-20261121
└─ node_modules/
   ├─ .bin
   ├─ .package-lock.json
   ├─ 2g
   ├─ @asamuzakjp
   ├─ @babel
   ├─ @bcoe
   ├─ @csstools
   ├─ @eslint
   ├─ @eslint-community
   ├─ @expo
   ├─ @expo-google-fonts
   ├─ @humanfs
   ├─ @humanwhocodes
   └─ @isaacs
   … 其余 464 项未展开

根目录被忽略的文件：
├─ JarvisAI.zip
├─ _device_backend.log
├─ _device_backend_empty.log
├─ _device_backend_nop1.log
├─ _device_backend_restart.log
├─ _device_backend_stale.log
├─ _f1_prefix_full.log
├─ _gov_device_backend9.log
├─ _jkg_device_backend.err.log
├─ _jkg_device_backend.log
├─ _jmr06_after.log
├─ _jmr06_baseline.log
├─ _jmr06_collect.log
├─ _jmr06_full.log
├─ _jmr06_full2.log
├─ _jmr06_full3.log
├─ _jmr06_full4.log
├─ _jmr_finish_baseline.log
├─ _jmr_finish_run1.log
├─ _jmr_finish_run2.log
├─ _jmr_finish_run3.log
├─ _jw01_after1.log
├─ _jw01_after2.log
├─ _jw01_baseline.log
├─ _jw01_final.log
├─ _jw01_final2.log
└─ expo-env.d.ts
共 27 个（其中 `_*.log` / `_*.logX` 调试日志 25 个）。
```

补充：`jme/data/` 一级内容共 21 项，含 `.jme_token`、`.p1_grant_key`、`.jme_lan_test_rule.json`、`jme.db` / `jme.db-wal` / `jme.db-shm`、`backups/`、`models/`、`qdrant/` 与 11 个运行日志/PID 文件。`jme/.venv/` 若存在同样不入 Git。

---

## 附录 C：可复现命令清单

以下命令在 `D:/JarvisAI` 执行。所有统计均为只读，不需要安装任何依赖。

```bash
# 1) 基线与同步状态
git log -1 --date=iso --pretty=format:'%h | %ad | %s'
git rev-list --left-right --count origin/main...HEAD
git -c http.sslBackend=openssl ls-remote origin refs/heads/main

# 2) 全量清单与总数（873）
git -c core.quotepath=false ls-files | wc -l
git -c core.quotepath=false ls-files | awk -F'/' '{if(NF==1) print "ROOT-FILE"; else print $1}' | sort | uniq -c | sort -rn
git -c core.quotepath=false ls-files | sed 's/.*\.//' | sort | uniq -c | sort -rn | head -20

# 3) 各层文件数
printf 'app tsx: '; git -c core.quotepath=false ls-files 'app/*.tsx' 'app/**/*.tsx' | wc -l
printf 'src ts/tsx: '; git -c core.quotepath=false ls-files 'src/*.ts' 'src/*.tsx' 'src/**/*.ts' 'src/**/*.tsx' | wc -l
printf 'jme py: '; git -c core.quotepath=false ls-files 'jme/*.py' 'jme/**/*.py' | wc -l
printf 'jme tests: '; git -c core.quotepath=false ls-files 'jme/tests/test_*.py' 'jme/tests/**/test_*.py' | wc -l
printf 'docs md: '; git -c core.quotepath=false ls-files 'docs/*.md' 'docs/**/*.md' | wc -l
printf 'deliverables: '; git -c core.quotepath=false ls-files 'deliverables/*' | wc -l

# 4) 目录分组
git -c core.quotepath=false ls-files 'docs/*' | awk -F'/' '{print $2}' | sort | uniq -c | sort -rn
git -c core.quotepath=false ls-files 'jme/app/*' | awk -F'/' 'NF>=4{print $3}' | sort | uniq -c | sort -rn
git -c core.quotepath=false ls-files 'deliverables/*' | awk -F'/' '{print $2}' | sort | uniq -c | sort -rn
git -c core.quotepath=false ls-files | awk -F'/' 'NF>=2{NF--; print}' OFS='/' | sort -u | wc -l

# 5) 测试定义静态计数（1774，非收集数）
grep -rh '^[[:space:]]*def test_' jme/tests --include='*.py' | wc -l

# 6) JKG 接口（23 个）
python - <<'PY'
import re, pathlib
s = pathlib.Path('jme/app/api/routes/jkg.py').read_text(encoding='utf-8')
for m in re.finditer(r'@router\.(get|post|patch|delete|put)\(\s*"([^"]+)"', s):
    print(m.group(1).upper(), m.group(2))
PY

# 7) 关键入口核实
grep -n 'jkg' jme/app/main.py
grep -n 'router.push' 'app/(tabs)/settings.tsx'
grep -n 'JkgWorkspace' app/jkg.tsx

# 8) 本地/忽略项
ls -1 _*.log _*.logX 2>/dev/null | wc -l
find jme/data -maxdepth 1 -mindepth 1 -printf '%f\n' | sort
find jme-backups -maxdepth 1 -mindepth 1 -type d -printf '%f\n' | sort
```

---

**本报告为只读盘点的产物。除更新本文件外，未修改、删除或移动项目中的任何源码、配置或数据；未运行任何测试；未打开或查询生产数据库。**

**唯一交付 / 唯一口径**：`deliverables/reports/JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md`（v2.0，基线 `044e4f3`）是本轮结构盘点的唯一有效版本。
