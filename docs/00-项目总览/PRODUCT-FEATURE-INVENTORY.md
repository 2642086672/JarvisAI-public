# 产品功能清单（现状盘点）

> 基线：2026-11-17，HEAD `71311ed`。
> 本文回答“到底做了什么、做到什么程度、用户能不能用”，不把“有表 / 有 API / 测试通过”直接等同于“iOS 可用”。
>
> 状态代码：
>
> - **F1** 已完整实现，可以实际使用
> - **F2** 前后端均已实现，但尚未完整验收
> - **F3** 仅后端接口或基础能力已实现
> - **F4** 仅前端界面已实现
> - **F5** 部分实现
> - **F6** 仅完成设计，尚未开发
> - **F7** 尚未实现
>
> 证据标签：`[事实]` 代码/结构；`[实测]` 本次或历史可复现输出；`[报告]` 历史报告；`[推断]` 代码推导；`[计划]` 未授权设计。

---

## 0. 总览

共盘点 **73 项**能力/功能：

| 状态 | 数量 | 含义 |
|---|---:|---|
| F1 已完整实现、可实际使用 | 3 | 仅四 Tab 导航、Stack 路由、404 兜底 |
| F2 前后端已实现、未完整验收 | 31 | 聊天、Provider、JME 读取/审批/遗忘、主题等 |
| F3 仅后端/基础能力 | 20 | JME 生命周期、修改申请、审计、JMR 核心库、P1 治理等 |
| F4 仅前端界面 | 0 | 无“纯前端可用”的独立功能 |
| F5 部分实现 | 4 | 已审批记忆归档、按会话关记忆、汇率、003-C 接入 |
| F6 仅设计 | 3 | 自动模型路由、JKG、JPA |
| F7 尚未实现 | 12 | 成本中心、备份/恢复、新环境初始化、JMR API/UI、语音、工具、CI 等 |

**一句话结论：**

- 真正“打开 iPhone 就能用”的核心是：聊天、Provider 配置、JME 记忆读取/候选审批/遗忘、主题。
- 大量 JME 能力是“后端可用、App 未接”：总结、纠正、合并、过期复核、修改申请、审计、导出/导入、索引维护。
- JMR 是“Python 库存在、无 HTTP/UI、未验收”；JKG/JPA/语音/工具调用为零实现。
- 成本中心、备份/恢复、自动路由、按会话关闭记忆是明确未完成。

---

## 1. iOS 外壳与导航

| 模块 | 功能 | 状态 | 实现位置 | 入口 / API | 数据关联 | 完成度与测试 | 已知限制 |
|---|---|---|---|---|---|---|---|
| iOS 外壳 | 四 Tab：对话 / 记忆 / 成本 / 设置 | F1 | `app/(tabs)/_layout.tsx` | App 底部 Tab | 无 | `[实测]` iOS-TEST-01 A-1~A-4 PASS；当前 HEAD 未重测 | 成本 Tab 内容是“未接入”状态页 |
| iOS 外壳 | Stack 页面路由（会话、JME、模型、Persona、Provider、占位页） | F1 | `app/_layout.tsx`、`app/**` | Expo Router | 无 | `[事实]` 路由存在；`tsc` 0 错误 | 备份/流水/恢复页有路由但 UI 无入口 |
| iOS 外壳 | 404 兜底 | F1 | `app/+not-found.tsx` | 任意无效路由 | 无 | `[事实]` | — |
| iOS 外壳 | 主题：跟随系统 / 浅色 / 深色 + 重启保留 | F2 | `src/stores/settingsStore.ts`、`src/hooks/useColorTheme.ts`、`sqliteProviderRepository.ts` | 设置 → 外观 | `app_settings.ui.theme_preference` | `[实测]` `themePersistence` / `themePreference` 测试通过；未真机重测 | 设置页仍有“只保存在内存”的过时文案（B 类） |

---

## 2. 对话与聊天

| 模块 | 功能 | 状态 | 实现位置 | 入口 / API | 数据关联 | 完成度与测试 | 已知限制 |
|---|---|---|---|---|---|---|---|
| 对话 | 真实 OpenAI-compatible 流式聊天 | F2 | `src/services/ai/chatEngine.ts`、`openAICompatibleAdapter.ts`、`sseParser.ts` | 对话 Tab → 输入发送；手机直连 Provider | `conversations` / `messages` / `api_usage_logs` | `[实测]` iOS-TEST-02 T01 PASS（真实 iPhone、36 次请求全 200/201）；`realChatEngine` 等 Jest 覆盖 | 当前 HEAD 未重做真机；只支持 `openai_chat`，不支持 Responses API |
| 对话 | 多会话创建 / 切换 / 删除 | F2 | `src/stores/chatStore.ts`、`app/conversations.tsx`、`sqliteChatRepository.ts` | 对话页会话按钮 / `/conversations` | `conversations`、`messages` | `[实测]` Jest `chatPersistence` / `chatStore`；真机 T06 间接 | 删除不可恢复；无归档会话 UI |
| 对话 | 消息 SQLite 持久化、重启恢复 | F2 | `sqliteChatRepository.ts`、`chatStore.hydrate()` | 启动自动 hydrate | `messages`、`conversations` | `[实测]` `chatPersistence`；iOS-TEST-02 T06 PASS | 设置页文案仍写 T1.3 内存态（过时） |
| 对话 | 流式增量渲染 / Markdown | F2 | `ChatList.tsx`、`MessageBubble.tsx`、`MarkdownText.tsx` | 对话页 | 无 | `[实测]` `markdown` / 组件测试 | 长列表有卡顿告警（B 类） |
| 对话 | 停止生成 | F2 | `chatStore.stopGeneration()`、`AbortController` | 生成中停止按钮 | `messages.status='stopped'` | `[实测]` `chatStore` / `networkFailure` | 停止后保留已生成内容并追加提示 |
| 对话 | 重新生成 | F2 | `chatStore.regenerateMessage()` | 消息操作 | 截断后续消息并新建 assistant 消息 | `[实测]` `messageBubbleRetry` / `chatStore` | 无分支树；重生成会删除后续消息（按实现） |
| 对话 | 删除单条消息 | F2 | `chatStore.deleteMessage()` | 消息操作 | `messages` DELETE | `[实测]` Jest | 无软删除；与 JME 记忆无关 |
| 对话 | 复制消息 | F2 | `copyToClipboard` | 消息操作 | 无 | `[实测]` 组件测试 | 仅文本 |
| 对话 | 会话标题自动生成 | F2 | `deriveConversationTitle`、`chatStore` | 首条用户消息 | `conversations.title` | `[实测]` `chatPersistence` | 仅首条消息；不调用模型 |
| 对话 | 手动选择模型 / 默认模型 | F2 | `modelSelection.ts`、`ModelPickerScreen.tsx` | 对话页顶部 / `/model-picker` | `conversations.model_id`、`app_settings.route.default_model_id` | `[实测]` `modelPicker` / `realChatEngine` | **没有按任务类型自动路由**；只选已启用且有价格的模型 |
| 对话 | 最近使用模型 | F2 | `providerStore.recentModelIds` | 模型选择面板 | `app_settings` / 本地状态 | `[实测]` `providerStore` | 仅本地 |
| 对话 | Persona 人格 | F2 | `src/features/personas/*`、`personaPromptBuilder.ts`、`personas` 表 | 设置 → 人格管理 | `personas` | `[实测]` `persona*` 测试；内置 5 个 | 只影响提示词，不授予工具/权限；主动程度只是提示词 |
| 对话 | JME 记忆注入（聊天前检索） | F2 | `memoryRetrievalService.ts`、`memoryContextBuilder.ts`、`chatEngine.ts` | 设置 → JME → 聊天前检索 | JME `/hybrid-search`；不落本地表 | `[实测]` iOS-TEST-02 T02 READ PASS；`chatEngineMemory` / `memoryRetrievalService` | 默认 JME 关闭；失败静默降级；最多 6–8 条；真机需局域网 IP |
| 对话 | 聊天后自动提取候选 | F2 | `memoryExtractionService.ts`、`chatStore.scheduleMemoryExtraction()` | 设置 → JME → 聊天后自动提取（默认关） | JME `/extract` → `memory_candidates` | `[实测]` iOS-TEST-02 T03 产生候选并审批；Jest `memoryExtractionService` | 只产生候选，不自动写正式记忆；短消息跳过；并发 2；当前 HEAD 未重测 |
| 对话 | 错误分类与中文提示 | F2 | `chatStore` 13 种 phase、`ChatScreen` | 对话页 | 无 | `[实测]` `networkFailure` 7 场景（模拟） | 真实断网未重测；日志生产构建静默 |
| 对话 | 超时 / 中止 | F2 | `openAICompatibleAdapter` AbortController | 自动 | 无 | `[实测]` `adapterStreaming` / `networkFailure` | 默认总超时 120s；模型级 first/idle 超时字段存在但聊天实际使用总超时（`[推断]` 需核实） |
| 对话 | 全局预算预检 / 预留 / 结算 | F2 | `budgetGuard.ts`、`sqliteBudgetLedger.ts`、`chatEngine.ts` | 每次真实请求 | `budget_periods` / `budget_reservations` / `api_usage_logs` | `[实测]` `budgetGuard` / `costMath`；iOS-TEST-02 真实请求成功 | 20 元 dev 预算；成本页不展示；usage 缺失按估算 |
| 对话 | 按会话关闭记忆（`memory_mode=off`） | F5 | 列存在于 `conversations`；无 UI/逻辑读取 | 无 | `conversations.memory_mode` | `[事实]` 只有 schema 与 seed | 实际只有全局 JME 开关；单会话关闭未实现 |
| 对话 | 自动模型路由（按任务类型） | F6 | V1.0 规格 `04` / `06` 有设计 | 无 | 无 | `[计划]` 未实现 | 当前 manual/default only；不自动升价 |

---

## 3. Provider / 模型 / 成本

| 模块 | 功能 | 状态 | 实现位置 | 入口 / API | 数据关联 | 完成度与测试 | 已知限制 |
|---|---|---|---|---|---|---|---|
| Provider | Provider CRUD（名称、Base URL、路径、开关、计费类型） | F2 | `providerStore.ts`、`sqliteProviderRepository.ts`、`ProviderEditScreen.tsx` | 设置 → Provider 管理 | `providers` | `[实测]` `providerRepository` / `providerEditScreen` / `providerScreens` | 只支持 OpenAI-compatible；Base URL 默认 HTTPS，HTTP 需显式允许 |
| Provider | 厂商预设 / 自定义 | F2 | `providerCatalog.ts`、`presets.ts`、`VendorPickerModal.tsx` | 添加服务商 | `providers.vendor_preset/preset_key` | `[实测]` `providerCatalog` | 预设只是填表，不代表已验证；未核实厂商可能留空 |
| Provider | API Key 存 iOS Keychain | F2 | `src/services/security/apiKeyStore.ts` | Provider 编辑页 | SecureStore `jarvisai.apikey.<id>` | `[实测]` `apiKeyStore`；iOS-TEST-02 preflight 证明 Key 存在 | 不写 SQLite；换机/卸载丢失；无导出 |
| Provider | 连接测试（真实 API + 预算） | F2 | `providerConnectionTester.ts` | Provider 编辑页 | `providers.health_*`、`api_usage_logs` | `[实测]` `providerConnectionTester` | 消耗真实预算；需要已保存配置与 Key |
| Provider | 模型列表探测 `/models` | F2 | `providerModelFetcher.ts` | Provider 编辑页 | `models` | `[实测]` `providerModelFetch` | 服务商不兼容时失败；不假定所有厂商支持 |
| Provider | models.dev 元数据同步 | F2 | `modelsDevSource.ts`、`modelMetadataService.ts` | Provider 编辑页 | `models.metadata_*`、`model_prices` | `[实测]` `modelsDevSource` / `modelMetadataSync` | 第三方数据；价格标 `third_party`；缺失保持 null，不按 0 |
| Provider | 价格管理（按模型、币种、版本） | F2 | `sqliteProviderRepository.ts`、`ProviderEditScreen.tsx` | Provider 编辑页 | `model_prices` | `[实测]` `providerRepository` | 只追加新价格行；无独立价格历史 UI；USD 需汇率 |
| Provider | USD→CNY 汇率 | F5 | `app_settings.fx.usd_cny` seed 7.2；`getUsdCnyRate()` | 无 UI | `app_settings` | `[事实]` 只在仓储读取 | 无设置页；汇率变化需手工改库/后续任务 |
| 成本 | 20 元全局测试预算与预警 | F2 | `budgetGuard.ts` | 每次请求 / Provider 页 Banner | `budget_periods`、`api_usage_logs`、`budget_reservations` | `[实测]` `budgetGuard`；Provider 页真实显示 | 仅 dev 账本；runtime 月度账本未启用；成本 Tab 不展示 |
| 成本 | 成本中心真实数据页 | F7 | `app/(tabs)/budget.tsx` 是“未接入”状态页 | 成本 Tab | 无 | `[事实]` 不渲染任何金额 | 没有已批准的真实成本读取接口；JMR-06 未接入 |
| 成本 | 流水明细页 | F7 | `app/ledger.tsx` 占位 | 无 UI 入口 | 无 | `[事实]` 占位 | 未实现 |
| 成本 | JMR-06 离线成本策略 | F3 | `jme/app/jmr/cost_policy.py` | 无 HTTP | 无 | `[实测]` 112 用例；`[报告]` CONDITIONAL | 纯计算、零副作用；未接入 `service.py` / CostGovernor / HTTP；AP-08 未批 |

---

## 4. JME 记忆（后端与 App）

| 模块 | 功能 | 状态 | 实现位置 | 入口 / API | 数据关联 | 完成度与测试 | 已知限制 |
|---|---|---|---|---|---|---|---|
| JME | 健康检查 / 系统信息 | F2 | `health.py`、`system.py` | `/health`、`/api/v1/system/info` | 无 | `[实测]` `test_health` / `test_system_info`；真机 `/health` | `/health` 免 Token；其余需 Token |
| JME | JME 连接设置（地址 / Token / 开关 / 检索 / 提取） | F2 | `JmeSettingsSection.tsx`、`jmeStore.ts` | 设置 → 长期记忆 · JME | `app_settings` + SecureStore | `[实测]` `jmeSettings` / `jmeSettingsSection`；iOS C-3 | 默认关闭；真机不能填 127.0.0.1 |
| JME | 记忆 Tab 只读列表 / 类型筛选 / 本地搜索 | F2 | `app/(tabs)/memory.tsx`、`jmeMemoryReadStore.ts` | 记忆 Tab | JME `GET /memories?status=ACTIVE` | `[实测]` `memoryScreen` / `jmeMemoryReadStore`；真机 T02 | 只读；只取前 100 条，无分页；无新建/编辑/删除 |
| JME | 候选列表 / 批准 / 拒绝 | F2 | `app/jme.tsx`、`jmeManagementStore.ts`、`jmeClient.ts` | JME 管理页 → 候选审批 | `memory_candidates`、`approval_events`、`memory_records` | `[实测]` iOS-TEST-02 T03 真实审批写入；`jmeFlow` / `jmeScreen` | 共享 Token → `NOT_VERIFIED`；PII 候选 fail-closed，当前无放行路径 |
| JME | 记忆列表 / 归档 / 恢复 | F5 | `app/jme.tsx`、`jmeManagementStore.ts` | JME 管理页 → 记忆列表 | `memory_records`、`memory_archive_records` | `[实测]` `archive` / `jmeFlow`；未审批记忆可用 | **已审批记忆**归档/恢复需 modification request，App 未接 → 403（JW03-B01） |
| JME | 遗忘（两步：申请 → 确认） | F2 | `app/jme.tsx`、`jmeManagementStore.ts`、`forget_service.py` | JME 管理页 → 遗忘 | `memory_forget_requests`、`memory_records.status=DELETED` | `[实测]` `test_forget_approval`（39 项）；Jest `jmeFlow` | 共享 Token；向量移除是提交后 best-effort；当前 App 只支持单条 |
| JME | 记忆抽取（规则 / LLM / auto） | F3 | `jme/app/services/extraction/*`、`/extract` | 后端 + 聊天自动提取 | `memory_candidates`、`extraction_events`、`block_events` | `[实测]` `test_extraction*`；真机 `/extract 201` | 抽取永不直接写正式记忆；默认 auto_save 关闭；LLM 需后端配置与预算 |
| JME | 去重 / 冲突检测 | F3 | `jme/app/core/dedup.py` | 抽取内部 | 候选 `duplicate_of` / `conflicts_with` | `[实测]` `test_extraction` / `test_security_gate` | 阈值 0.82 / 0.65；冲突只保留双原件；JMR 有自己的检测器（不同阈值） |
| JME | 中文 FTS5 检索 | F3 | `search.py`、`memory_repository.search`、`/search` | 后端 | `memory_records_fts_zh` | `[实测]` `test_search` | 单字 + 二字组 + ASCII；当前无单独 `<3 字符 LIKE` 分支 |
| JME | 混合检索（FTS + 向量 + RRF） | F3 | `hybrid_search_service.py`、`embedding.py`、`vector_store.py` | `/hybrid-search` | Qdrant 本地文件 + `vector_index_meta` | `[实测]` `test_hybrid_search` / `test_hybrid_api` | 向量不可用时降级 FTS；Qdrant 可重建；不是权威 |
| JME | 向量索引维护（status/rebuild/consistency/reconcile） | F3 | `hybrid.py`、`hybrid_search_service.py` | `/index/*` | `vector_index_meta`、Qdrant | `[实测]` `test_index_lifecycle` | 仅后端；App 无入口 |
| JME | 记忆总结（summary） | F3 | `lifecycle_service.create_summary/review_summary`、`/summaries` | 后端 | `memory_summaries` | `[实测]` `test_lifecycle` | 审核通过会创建 REFLECTION 正式记忆；有开关 |
| JME | 冲突纠正（correction） | F3 | `lifecycle_service.detect/resolve/reject`、`/corrections` | 后端 | `memory_corrections` | `[实测]` `test_lifecycle` | 可改写权威记忆；单事务；JW-03 保护 |
| JME | 合并（merge） | F3 | `lifecycle_service.preview/confirm/reject`、`/merges` | 后端 | `memory_merges`、`memory_records.status=MERGED` | `[实测]` `test_lifecycle` | 单事务、一次性 `merge_id`；App 无入口 |
| JME | 过期复核（expiry review） | F3 | `lifecycle_service.review_expiry`、`/expiry-review` | 后端 | `memory_lifecycle_reviews`、`memory_records.expires_at` | `[实测]` `test_lifecycle` / `test_approved_memory_protection` | 已审批记忆的 EXTENDED/ARCHIVED 需申请单；REVIEWED 不受限 |
| JME | 已审批记忆保护（modification request） | F3 | `approved_protection.py`、`modification_service.py`、`/modification-requests` | 后端 | `memory_modification_requests`、`memory_records` | `[实测]` `test_approved_memory_protection`（46 项） | 前端未接；PATCH 桥接已删除；共享 Token 可自建自批 |
| JME | 审计日志查询 | F3 | `memory_service.audit_logs`、`/memories/{id}/audit-logs` | 后端 | `memory_audit_logs` | `[实测]` `test_audit_logs` | 字段齐备不等于不可伪造（P1 风险） |
| JME | 导入 / 导出 / 初始导入 | F3 | `migration_service.py`、`initial_import.py`、`/import`、`/export` | 后端 + 脚本 | `memory_records`、`memory_sources`、`memory_audit_logs` | `[实测]` `test_export` / `test_initial_import` | `/import` 默认关闭；导入可伪造 id/status 的风险已由 JW-02 收口；无 App UI |
| JME | JME 备份 / 恢复脚本 | F3 | `jme/scripts/backup_db.py`、`restore_db.py` | 命令行 | SQLite 文件 | `[实测]` `test_backup_restore` | 不是 App 功能；需人工执行 |
| JME | P1 统一治理 API | F3 | `governance.py`、`governance/*`、`p1_gate.py` | `/api/v1/p1/*` | `p1_tasks`、`p1_task_events`、`memory_audit_logs` | `[实测]` `test_p1_governance_api`；默认 409 | 默认关闭；启用有已知 500 风险；进程内隔离边界 |
| JME | 人员级身份 / 003-C 签名授权接入审批 | F5 | `identity.py`、`key_material.py`、`grants` 表 | P1 层已实现，审批未接 | `grants`、`device_registry`、`secret_key_versions` | `[实测]` P1 签名测试；`[报告]` U-02 未完成 | 共享 Token；审批 `NOT_VERIFIED`；密钥泄露未轮换 |

---

## 5. JMR / JKG / JPA / 语音 / 工具

| 模块 | 功能 | 状态 | 实现位置 | 入口 / API | 数据关联 | 完成度与测试 | 已知限制 |
|---|---|---|---|---|---|---|---|
| JMR | 核心检测与建议（merge / correction / summary / status） | F3 | `jme/app/jmr/detectors.py`、`service.py`、`store.py` | 无 HTTP；仅 Python | `memory_merges` / `memory_corrections` / `memory_summaries` | `[实测]` `test_jmr_*`；3 个失败 | 未验收；3 个失败对应对称/元数据/幂等问题；JMR 不写权威记忆 |
| JMR | 只读查询门面 / 响应契约 | F3 | `jmr/query.py`、`schemas/jmr.py` | 无 HTTP | 三张派生表 | `[实测]` `test_jmr_service` | 仅 Python；未接 Container |
| JMR | 调度策略（超时/重试/熔断/批量/优先级/触发） | F3 | `jmr/scheduler.py` | 无 HTTP | `p1_tasks` / 内存策略 | `[实测]` `test_jmr_scheduler`；`[报告]` CONDITIONAL | 定时/条件触发未批准；只手动；无守护进程 |
| JMR | 安全隐私（分级、脱敏、注入隔离） | F3 | `jmr/sensitive.py` | 无 HTTP | 无 | `[实测]` `test_jmr_privacy`（68 项） | 未接入 `service.py`；PERSONAL 级不发出；PII 双授权未完成 |
| JMR | HTTP API `/api/v1/jmr/*` | F7 | 无 | 无 | 无 | 无 | AP-01 未批准；JMR-03 未完成 |
| JMR | iOS JMR 页面 | F7 | 无 | 无 | 无 | 无 | JMR-F1 后续阶段；依赖 API |
| JMR | 独立验收 | F7 | 无 | 无 | 无 | `[报告]` JMR-01 BLOCKED | 未通过前禁止进 JKG |
| JKG | 知识图谱 Minimal（3 实体 / 4 关系 / 3 表） | F6 | 仅 `JarvisAI-2.0-Authority-Spec.md` §6 | 无 | 无 | `[计划]` 零代码、零表 | 依赖 JMR 独立验收；禁止 Neo4j/闭包/多跳 |
| JPA | 主动服务 L0–L2 | F6 | 仅 Authority Spec §7 | 无 | 无 | `[计划]` 零代码、零路由 | L3–L5 永久禁止；无建议卡片/事件表 |
| 语音 | 语音输入/输出 | F7 | 无 | 无 | 无 | `[计划]` 明确 JarvisAI 3.0 | 不进入 2.0 |
| 工具 | 工具调用 / 自主执行 | F7 | 无 | 无 | 无 | `[计划]` 聊天不声明 tools、不解析 tool_calls | 只保留提示词授权规则；无执行器 |

---

## 6. 备份 / 恢复 / 运维

| 模块 | 功能 | 状态 | 实现位置 | 入口 / API | 数据关联 | 完成度与测试 | 已知限制 |
|---|---|---|---|---|---|---|---|
| App | 备份 / 恢复 | F7 | `app/backup.tsx` 占位 | 无 UI 入口 | 无 | `[事实]` 显示“P6 阶段开放” | 未实现；默认加密备份设计仍未落地 |
| App | 数据库迁移失败恢复 | F7 | `app/recovery.tsx` 占位 | 无 UI 入口 | 无 | `[事实]` 占位 | 未实现 |
| JME | 新环境数据库初始化 | F7 | `init_db.py` 直接 exit 2；迁移入口冻结 | 无 | 无 | `[实测]` 本次确认 | **A-01：新克隆无法从零启动 JME** |
| JME | LAN 真机测试页 | F3 | `lan_test.py`、`start_lan_test.ps1` | `/api-test`（仅 `JME_LAN_TEST=1`） | 无 | `[实测]` `test_lan_test_page`；iOS-TEST-01 用过 | 需管理员防火墙；测试后要 stop；不是产品功能 |
| 运维 | CI | F7 | 无 `.github/workflows` | 无 | 无 | `[事实]` | 质量门禁只靠本地脚本 |
| 运维 | 部署 / 安装包 | F7 | 无 `eas.json`、无 `ios/` 工程 | 无 | 无 | `[计划]` Expo Go 托管 | 未做 EAS/TestFlight/ipa |

---

## 7. 功能统计（按上表）

统计口径：以本文件表格中的状态代码为准，一行一个可盘点的功能/能力；同一能力的前后端拆行时分别计入。占位页按“未实现”计，不按“仅前端”计。

| 状态 | 行数 | 占比 |
|---|---:|---:|
| F1 | 3 | 4.1% |
| F2 | 31 | 42.5% |
| F3 | 20 | 27.4% |
| F4 | 0 | 0% |
| F5 | 4 | 5.5% |
| F6 | 3 | 4.1% |
| F7 | 12 | 16.4% |
| **合计** | **73** | **100%** |

> 占比仅用于横向比较，不代表工作量或完成度百分比。F2 数量大，是因为“前后端代码都在”并不等于“已验收”；不要把它读成 42.5% 的产品完成度。

---

## 8. 关键结论

1. **“有 API”不等于“用户能用”**：JME 总结/纠正/合并/过期复核/修改申请/审计/导入导出/索引维护全是 F3，App 没有入口。
2. **“有测试”不等于“已验收”**：JMR 有大量测试，但 JMR-01 `BLOCKED`，3 个测试仍失败，且无 HTTP/UI。
3. **“有页面”不等于“有功能”**：备份/流水/恢复是占位页，成本 Tab 是“未接入”状态页。
4. **“有设计”不等于“已开发”**：JKG / JPA 只有权威规格；语音/工具调用明确不做。
5. **当前真正的产品闭环**：Provider 配置 → 聊天 → 本地持久化 → 预算门禁 → JME 记忆检索/候选审批/遗忘。其余为半成品或未开始。

---

*本文与 `DEVELOPMENT-HANDOFF.md`、`SYSTEM-ARCHITECTURE.md`、`KNOWN-ISSUES.md` 交叉引用。*
