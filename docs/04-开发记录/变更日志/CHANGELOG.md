# CHANGELOG

格式：`## [版本] - 日期` + 分类（新增 / 变更 / 修复 / 移除 / 安全）。阶段提交同步记录在本文件。

## [Unreleased]

### 新增
- 开发文档：PROJECT / ARCHITECTURE / DATABASE / API / BUDGET / DEVELOPMENT / CHANGELOG
- `docs/` 目录与工程骨架路径规划

### 待办
- P1 基础工程插件与页面骨架
- P2 SQLite 与 SecureStore
- P3 Provider 与流式
- P4 成本中心
- P5 长期记忆
- P6 体验优化
- P7 iOS 独立安装

---

## 阶段验收记录模板

每个阶段完成后在下方追加，写明实测输出，不写「已完成」三个字了事。

```markdown
## [P<n>] - YYYY-MM-DD

### 变更
- 文件：<路径> —— <做了什么>

### 实测
- `npx tsc --noEmit` → <输出摘要，错误数>
- `npx expo-doctor` → <通过项/警告项>
- 真机预览 → <页面、操作、现象>

### 遗留
- <问题 + 影响 + 计划处理阶段>
```

---

## [P0] - 2026-11-09

### 新增
- `JarvisAI/docs/PROJECT.md` 项目定位、范围边界、阶段验收硬指标、工程红线
- `JarvisAI/docs/ARCHITECTURE.md` 分层、目录、数据流、状态边界、主题、性能约束
- `JarvisAI/docs/DATABASE.md` 9 张表 DDL、索引、FTS5、`user_version` 迁移机制、备份格式
- `JarvisAI/docs/API.md` `AIProvider` 接口、OpenAI-compatible 实现、SSE 解析、错误规范化、路由规则
- `JarvisAI/docs/BUDGET.md` 双账本、费用公式、原子预留、预警阈值、统计口径
- `JarvisAI/docs/DEVELOPMENT.md` 环境实测、建工程命令、依赖清单、tsconfig、EAS 构建、Git 规范

### 实测
- `node -v` → v22.22.2
- `npm -v` → 10.9.7
- `git --version` → 2.55.0.windows.3
- `npx expo --version` → 58.1.19
- `where opencode` → 未安装
- `JarvisAI/` → 创建前不存在

### 遗留
- OpenCode 未安装，需 `npm i -g opencode-ai`
- iOS 真机预览依赖 Expo Go 与同一局域网，尚未验证
- Windows 无 iOS 模拟器，P1 验收必须走真机

---

## [SPEC v1.0] - 2026-11-09

### 新增
- `docs/spec/01-项目总体架构设计.md`：目标与边界、Expo SDK 58 选型、10 项技术调整、Mermaid 架构图与调用链、模块划分、状态机、账本边界、扩展位、非功能目标
- `docs/spec/02-工程目录结构.md`：完整目录树、职责、路由表、依赖规则、命名约定、禁止入库文件
- `docs/spec/03-数据库设计.md`：12 张业务表、字段、索引、外键与删除策略、设置键、派生查询、写入并发规则、迁移策略、备份视角、数据生命周期
- `docs/spec/04-API接口设计.md`：DeepSeek 已核实参数、请求/响应、SSE、首包/空闲/总超时、中止、重试、模型探测、路由算法、内部服务契约、上下文拼装、错误映射
- `docs/spec/05-长期记忆引擎设计.md`：6 类记忆、槽位、R01–R12 提取规则、归一化、去重、冲突、评分、检索注入、生命周期、验收
- `docs/spec/06-成本控制系统设计.md`：dev/runtime 双账本、峰谷价格、micro-CNY 公式、周期、门禁、预留、结算矩阵、启动恢复、并发、手动登记与作废、统计口径、已知偏差
- `docs/spec/07-UI页面与交互规范.md`：Apple 风格 token、四个 Tab、逐页规范、文案、状态、动效、可访问性、性能约定
- `docs/spec/08-安全设计.md`：威胁模型、Key 生命周期、日志脱敏、数据库保护、备份加密格式、网络规则、仓库检查、安全验收
- `docs/spec/09-测试方案.md`：测试分层、Mock 场景、数据库与预算并发测试、真机清单、性能指标、阶段门禁、报告模板
- `docs/spec/10-分阶段开发任务清单.md`：P1–P7 共 44 个任务，每项含目标、依赖、文件、步骤、测试、验收、复杂度
- `docs/spec/11-第一阶段实施指令.md`：P1 的可执行步骤、PowerShell 命令、文件要求、验收、失败处理、汇报模板
- `docs/spec/12-技术风险与待确认事项.md`：22 项风险、16 项决策、22 处旧文档冲突、18 项已核实事实、16 项待验证
- `docs/spec/schema/v1_init.sql`：可执行 DDL、索引、FTS5 trigram、触发器、初始设置与开发账本
- `docs/spec/schema/verify_v1_schema.mjs`：33 项数据库结构自检
- `docs/spec/contracts/jarvis-contracts.d.ts`：Provider、预算、路由、记忆、备份的类型契约
- `docs/spec/README.md`：文档索引、优先级、阅读顺序、术语、决策速览
- `deliverables/JarvisAI-V1.0-Spec.zip`、`JarvisAI-V1.0-Spec-Full.md`、`JarvisAI-V1.0-Spec-Core.md`：技术规格交付包（含 SQL、接口契约、Mermaid 图、44 项任务）

### 变更
- 金额统一为 micro-CNY 整数，避免浮点误差
- 账本拆分为 `ledger`（dev/runtime）与 `entry_source`（app/manual）
- 价格增加峰谷时段（DeepSeek 官方价格分高峰/空闲）
- 中文检索改为 FTS5 trigram，少于 3 字用 LIKE
- 备份改为逻辑 JSON + 可选 AES-256-GCM；PBKDF2 由 `@noble/hashes` 提供
- 流式超时改为首包/空闲/总超时；仅网络错误自动重试 1 次
- 自动路由增加默认模型价格上限，禁止自动升价
- 新增 `usage_source = none`，表示服务商明确拒绝且不计费
- 旧文档中“9 张表”的表述与 spec 冲突；以 spec 的 12 张业务表为准

### 实测
- `node docs/spec/schema/verify_v1_schema.mjs` → 33 项全部通过（Node v24.19.0，SQLite 3.53.3）
- `npx -y -p typescript@5.9.3 tsc --noEmit --strict ... docs/spec/contracts/jarvis-contracts.d.ts` → 0 error
- `node -v` → v24.19.0
- `npm -v` → 11.17.0
- `git --version` → 2.55.0.windows.5
- Node 内置 SQLite → 3.53.3，FTS5 trigram 可用

### 遗留
- 未创建任何业务代码；P1 尚未开始
- 未调用真实付费 API
- Expo Go 对 SDK 58 的支持、iOS 上 FTS5 trigram、`VACUUM INTO`、`withExclusiveTransactionAsync` 真机行为均未验证
- OpenAI 模型 ID/价格、“GPT-6 Luna”“GPT-6.1 Sol”名称未核实
- EAS 免费账号能否做 iOS 真机安装未核实
- 旧文档 `ARCHITECTURE.md` / `DATABASE.md` / `API.md` / `BUDGET.md` 与 spec 存在冲突，保留原文，待用户决定是否归档

---

## [SPEC v1.0.1] - 2026-11-09

### 修复
- 预算周期 `period_key` 增加月份校验：接受 `2026-01` / `2026-06` / `2026-12`，拒绝 `2026-00` / `2026-13` / `2026-19`
- V1 取消所有自动重试：`fetch` 异常无法可靠区分请求是否已发出；网络错误按预留额保守计入，用户手动重试视为新请求
- 明确“一次用户请求 = 一条流水”：`attempt_no` 在 V1 恒为 1；未来协议级重试每次尝试单独一行
- SQL 注释与 API 文档的重试/流水口径同步
- `PROJECT.md` 隐私表述改为：本地持久化，但模型请求会把必要上下文发送给所选服务商
- 所有文档统一为四个 Tab：对话、记忆、成本、设置

### 变更
- 备份默认加密；明文导出必须主动选择并勾选风险确认
- Expo SDK 先确认 Expo Go 兼容性，再锁定；禁止无条件使用 `create-expo-app@latest`
- Provider 新增可配置的 `chat_completions_path`、`models_path`、`supports_usage`
- LongCat、OpenCode Go 等统一走 Custom Provider，不内置模型 ID、价格、路径与能力
- 明确 V1 不支持 Responses API
- 类型契约同步新增 Provider 路径与 `supportsUsage`

### 测试
- `node docs/spec/schema/verify_v1_schema.mjs` → **42 项全部通过**（原 33 项，新增 9 项）
- 非法数据拒绝用例从 14 个增加到 19 个
- TypeScript 契约严格模式编译 → 0 error
- 文档结构：44 个任务、0 问题；相对链接 9 个、0 断链
- 未调用真实付费 API

### 交付
- 新增 `deliverables/JarvisAI-V1.0.1-Spec.zip`
- 新增 `JarvisAI-V1.0.1-Spec-Full.md`、`JarvisAI-V1.0.1-Spec-Core.md`、`DELIVERY-V1.0.1.md`
- 原 V1.0 ZIP、合并版与交付说明保留，不覆盖

### 遗留
- Expo Go 对候选 SDK 58 的支持未在 iPhone 上验证
- iOS 上 FTS5 trigram、`VACUUM INTO`、独占事务并发行为未验证
- LongCat / OpenCode Go 的路径、鉴权、SSE、usage、`max_tokens` 未验证
- OpenAI 模型与价格、GPT-6.1 Sol 名称未核实
- EAS 免费账号真机安装、PBKDF2 性能未验证

**结论**：建议冻结 V1.0.1 作为 P1 开发基线；真机与供应商验证按 P1–P3 执行。

---

## [2.0-DOC-AUDIT] - 2026-11-17

> 只读全项目盘点与文档建设。**未修改业务代码、数据库、运行环境、迁移、测试；未 commit / push / deploy。**

### 新增

- `JarvisAI-2.0-Full-Project-Audit-Consolidated-2026-11-17.md`：单一整合汇总报告（仓库根目录）。
- `docs/README.md`：文档中心、优先级、历史文档地图、维护规则。
- `docs/PROJECT-OVERVIEW.md`：项目定位、真实范围、当前阶段、术语、红线。
- `docs/DEVELOPMENT-HANDOFF.md`：最新交接（取代根目录 2026-11-17 10:40 版；根文件因未提交修改保留未覆盖）。
- `docs/PRODUCT-FEATURE-INVENTORY.md`：73 项功能状态清单（F1–F7）。
- `docs/SYSTEM-ARCHITECTURE.md`：运行时拓扑、分层、数据流、依赖规则。
- `docs/DATABASE-DESIGN.md`：JME SQLite / App SQLite / Qdrant、表、版本、迁移、当前快照。
- `docs/API-REFERENCE.md`：JME HTTP API 全表、错误码、门禁、未暴露 API。
- `docs/AI-MODEL-ARCHITECTURE.md`：Provider 协议、模型选择、上下文、流式、超时、预算、成本。
- `docs/MEMORY-SYSTEM.md`：JME 记忆系统专项（抽取、审批、去重、生命周期、遗忘、修改、保护、治理）。
- `docs/IOS-UI-AND-INTERACTION.md`：四 Tab + Stack 页面、交互、真机证据、UI 问题。
- `docs/SECURITY-AND-PERMISSIONS.md`：认证、授权、密钥、P1、数据保护、暴露面、非宣称清单。
- `docs/DEVELOPMENT-STANDARDS.md`：已确认决策/规范，区分已确认、有条件、建议、历史。
- `docs/TESTING-AND-QUALITY.md`：测试框架、命令、本次结果、历史基线、盲区。
- `docs/DEVELOPMENT-ROADMAP.md`：阶段状态、历史任务、已批准 vs 未批准、下一阶段建议。
- `docs/KNOWN-ISSUES.md`：A/B 问题、历史 18 项台账、功能缺口、风险登记。
- `docs/CHAT-AND-SESSION.md`：聊天/会话专项。
- `docs/JMR.md`：JMR 专项（设计目标、现状、接口、完成/未完成、风险）。
- `docs/JKG-AND-JPA.md`：JKG/JPA 专项（仅设计，零实现）。
- `docs/COST-CENTER.md`：成本中心专项（三套账、预算、未接入项）。
- `docs/VOICE.md`：语音专项（明确未实现，3.0）。

### 本次实测

- 后端：`./.venv/Scripts/python.exe -m pytest -q` → **998 collected / 995 passed / 3 failed / 0 skipped**；门禁 `27/27 + 40/40`，插件对账 998/998。
- 前端：`npx tsc --noEmit` → 退出码 0。
- 前端：`npx jest --runInBand` → **465 passed / 2 failed / 4 skipped / 471 total**；失败文件隔离重跑 7/7 通过（时序波动）。
- 3 个后端失败：`test_std1_duplicate_threshold_is_effectively_applied`、`test_build_metadata_fixed_keys_and_extra`、`test_std9_pause_then_resume_succeeds`（均为 JMR 历史失败）。
- 本次新增证据：`deliverables/evidence/docs-audit-backend.xml`（未提交）；`docs-audit-backend.log` / `docs-audit-jest.log` 被 `.gitignore` 忽略。

### 重要发现

- **A-01**：新环境 JME 无受支持初始化路径（`jme.db` 不在 Git；四个迁移入口冻结；`upgrade_to_v6.py` 只支持 v5→v6）。
- **A-02**：`jme/.p1_grant_key` 泄露在 `2d05c68`，已推送，未轮换。
- **A-03**：无人员级身份；共享 Token + `NOT_VERIFIED`。
- **A-04**：P1 治理默认关闭；进程内隔离边界为已接受 CONDITIONAL 限制。
- **A-05**：JMR 未验收；3 个失败对应真实功能问题；无 HTTP/UI。
- 根 `README.md` 的「代码尚未开始」与 `jme/README.md` 的「无向量库」均已过时；本次更新根 README 指向当前文档，不改历史规格。

### 变更

- 根 `README.md`：更新文档表与当前状态，明确当前不是 V1.0 规格形态。
- `docs/CHANGELOG.md`：追加本节；历史 P0 / SPEC 记录保留。

### 未做

- 未修改业务代码、测试、数据库、迁移、运行环境、`package.json`。
- 未执行 commit / push / deploy / 数据库迁移 / 生产开关。
- 未覆盖根 `DEVELOPMENT-HANDOFF.md` 的未提交修改。
- 未修复任何 A/B 类问题。

### 遗留

- 本次未启动 JME 服务、未在 iPhone 重做真机测试、未调用真实付费模型。
- 当前 HEAD（`71311ed`）与 iOS-TEST-02 的 HEAD（`2d05c68`）不同；旧真机 PASS 不自动适用。
- 新环境初始化、密钥轮换、JMR 验收、身份、成本、备份等仍需单独授权。

---

## [JME-MEMORY-CONTEXT-01] - 2026-11-19

> 跨会话记忆上下文注入。**未改 JME Schema / 未迁移 / 未改 JMR / 未 commit / 未 push / 未部署。**

### 新增

- `POST /api/v1/memories/context`：只读聊天上下文检索；ACTIVE、未过期、非敏感、达到相关性门槛；返回 `relevance_score`、`source`、`excluded` 计数与 `retrieval_version=context-v1`。
- `jme/app/services/memory_context_service.py`：复用 FTS5+向量候选，新增确定性词法相关性、过期/敏感过滤、排序与限长。
- `src/services/jme/memoryContextPolicy.ts`：客户端凭据/PII 兜底、按模型窗口推导的 token/字符预算、带「非指令」标记的上下文组装。
- `src/components/chat/MemoryUsageDisclosure.tsx`：「使用了 X 条记忆」折叠区与原始记忆入口。
- 设置项 `showMemorySources`；会话级开关复用既有 `conversations.memory_mode`。

### 变更

- `memoryRetrievalService`：首选上下文端点，旧服务端 404 时回退混合检索。
- `chatEngine`：`memoryContextEnabled` 入参、`memoryUsage` 出参；记忆 token 计入既有预算。
- `personaPromptBuilder`：识别已标记记忆块，避免重复包装。
- `docs/API-REFERENCE.md`、`docs/MEMORY-SYSTEM.md`、`docs/CHAT-AND-SESSION.md`：同步端点与会话开关事实。

### 实测

- 后端：`pytest -q` → **1310 passed / 0 failed / 0 skipped**（安全 67/67）。
- 前端：`tsc --noEmit` 0 错误；`jest --runInBand` → **716 passed / 4 skipped（既有）/ 720 total**。
- iOS：`npx expo export --platform ios` 成功（3.5MB hbc）；未做 Xcode 原生构建与真机。

### 未做

- 未执行 commit / push / deploy；工作区仍含前序任务未提交修改。
- 未改 Schema、未迁移、未新增依赖、未新增模型调用。
