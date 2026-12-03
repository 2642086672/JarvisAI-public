# iOS 界面与交互

> 基线：2026-11-17，HEAD `71311ed`。
> 相关：[`PRODUCT-FEATURE-INVENTORY.md`](../../00-项目总览/PRODUCT-FEATURE-INVENTORY.md)、[`MEMORY-SYSTEM.md`](../Memory/MEMORY-SYSTEM.md)、[`AI-MODEL-ARCHITECTURE.md`](../Provider/AI-MODEL-ARCHITECTURE.md)
>
> 实机证据来自 `JarvisAI-2.0-iOS-TEST-01/02`（HEAD `2d05c68`）与 `iOS-REMEDIATION-01`。当前 HEAD 未重新做真机回归；本文标注“已实机”的地方不自动适用于后续改动。

---

## 1. 导航结构

```mermaid
flowchart TB
  Root["Root Stack\napp/_layout.tsx"] --> Tabs["Tabs\napp/(tabs)/_layout.tsx"]
  Root --> Conv["/conversations\n会话列表（modal）"]
  Root --> Chat["/chat/[id]\n独立聊天窗口"]
  Root --> JME["/jme\nJME 候选审批 / 记忆管理"]
  Root --> Models["/models\n模型与服务商概览"]
  Root --> Picker["/model-picker\n选择对话模型"]
  Root --> Personas["/personas\n人格列表"]
  Root --> PersonaEdit["/personas/edit\n人格编辑"]
  Root --> Providers["/providers\nProvider 列表"]
  Root --> ProviderNew["/providers/new\n新建 Provider"]
  Root --> ProviderEdit["/providers/[id]\n编辑 Provider"]
  Root --> Backup["/backup\n占位"]
  Root --> Ledger["/ledger\n占位"]
  Root --> Recovery["/recovery\n占位"]
  Root --> About["/about\n关于 JarvisAI"]
  Root --> Licenses["/licenses\n开源许可"]
  Root --> NotFound["+not-found"]

  Tabs --> T1["对话\n(tabs)/index"]
  Tabs --> T2["记忆\n(tabs)/memory"]
  Tabs --> T3["成本\n(tabs)/budget"]
  Tabs --> T4["设置\n(tabs)/settings"]
```

- 四 Tab 是主入口：对话 / 记忆 / 成本 / 设置。
- Stack 页面通过“设置”或聊天页进入；`/conversations` 是 modal。
- `backup` / `ledger` / `recovery` 有路由，但当前没有 UI 入口链接。
- `+not-found` 兜底。

---

## 2. 四 Tab 详细

### 2.1 对话（`app/(tabs)/index.tsx` → `ChatScreen.tsx`）

**用途**：真实模型聊天的主界面。

**已实现：**

- 消息列表（FlatList）、用户/助手气泡、Markdown 渲染、流式增量。
- 输入框、发送、停止生成、重新生成、复制、删除消息。
- 顶部：当前模型 / Provider、模型切换、会话切换、新建会话。
- 空状态欢迎页（WelcomeState）。
- 错误 Banner、加载态、预算提示。
- 会话标题由首条用户消息自动生成。
- 记忆注入：聊天前检索 JME，失败不阻断。
- 自动提取：聊天后异步产生候选（默认关）。

**数据：**

- 本地 SQLite：`conversations`、`messages`、`app_settings`、`api_usage_logs`。
- SecureStore：Provider API Key、JME Token。
- 外部：Provider `/chat/completions`；JME `/hybrid-search`、`/extract`。

**交互状态：**

- `isGenerating` 防并发；停止后保留已生成内容并标 `stopped`。
- 13 种失败 phase 中文提示。
- 没有 Provider / Key / 价格 / 预算时的引导。
- 长列表卡顿告警（iOS-TEST-02 I-05，B 类）。

**限制：**

- 没有工具调用、图像输入、语音。
- 没有分支对话树。
- 没有自动模型路由。
- 没有按会话关闭记忆。
- 当前 HEAD 未重做真机聊天回归。

### 2.2 记忆（`app/(tabs)/memory.tsx`）

**用途**：浏览 JME 记忆，并进入「整理」Tab 查看智能记忆整理中心。

**已实现：**

- 「记忆」Tab：从 JME `GET /api/v1/memories?status=ACTIVE` 读取，支持类型筛选与本地搜索。
- 顶部真实概览：记忆总数、自动保存数量、待确认数量；敏感信息保护提示。
- 每条记忆可修改（JME modification request）或两步遗忘（申请 → 确认）。
- 「整理」Tab：`src/features/jmr/JmrWorkspace.tsx` 的智能记忆整理中心。
  - 真实概览：长期记忆、自动保存、自动合并、待确认、最近治理时间、最近 10 条治理记录计数。
  - 记忆维护状态：自动保存、重复识别、明确更新、敏感保护、JMR 反思。
  - 需要你留意：JMR 待确认差异、敏感保护数量、JME 冲突候选。
  - 整理历史：自动保存/更新/合并/归档，以及已确认、已忽略、已失效的提案；与待确认分开。
  - 全部整理建议：状态筛选、分页、详情。
  - 详情：双方原文、发现时间、系统当前处理、可选择操作及影响。
  - 高级诊断：JMR 服务状态、审核身份、维护工具、运行记录。
- 所有数据来自真实 JME/JMR API；空数据、未连接、鉴权失败、超时分别显示。

**数据：** JME/JMR HTTP；不读本地 `memories` 表。

**限制：**

- 记忆列表仍只取前 100 条（`PAGE_SIZE=100`），无分页。
- JMR 列表项不返回来源原文，列表只显示类型/来源数量/创建时间，原文在详情读取。
- 敏感信息仍无 App 内授权入口。
- 已处理提案的历史时间使用“创建于”，因为公开契约不返回 `resolved_at`。
- 当前 HEAD 未重新做真机回归。

**历史整改：**

- iOS-TEST-02 曾发现此页用 `createDemoMemories()` 假数据；iOS-REMEDIATION-01 T01 已改为真实只读 JME。
- JARVIS-NEXT-01-A 将「待处理」重构为「整理」智能记忆整理中心，保留 JME/JMR 权限边界。

### 2.3 成本（`app/(tabs)/budget.tsx`）

**用途**：成本概览占位。

**当前实际：**

- 明确显示“功能未接入”。
- 不显示金额、预算、Token、请求次数、趋势或记录。
- 解释原因：JMR-06 未接客户端；AP-08 未批准；P1 status 的 cost 不是普通 API 统计。

**真实成本在哪里：**

- Provider 管理页顶部显示 20 元预算状态（真实）。
- `api_usage_logs` 有真实流水，但成本 Tab 不读。
- `ledger.tsx` 是占位且无入口。

> 这是 2026-11-16 整改后的**诚实状态**；不要把“没有数字”当成 bug，也不要把 Provider 页预算 banner 当成完整成本中心。

### 2.4 设置（`app/(tabs)/settings.tsx`）

**用途**：偏好、Provider、Persona、JME、隐私/关于。

**已实现：**

- AI 运行模式说明。
- 人格管理入口。
- Provider 管理入口。
- 选择对话模型入口。
- 长期记忆 · JME 区块（地址、Token、启用、聊天前检索、聊天后提取、健康检查、候选审批/记忆管理入口）。
- 外观：跟随系统 / 浅色 / 深色；持久化到 `app_settings.ui.theme_preference`。
- 隐私说明、数据存储、API Key 位置。
- 关于：入口跳转 `/about`，版本与 Build 动态读取（不再硬编码）。

### 2.4.1 关于页（`/about`）

- 应用图标、产品介绍、版权。
- 应用版本、Build、运行平台、运行方式、构建类型：来自 `expo-constants` 与 `app.json`。
- 产品能力说明（JME/JMR/本地 SQLite/Keychain/预算门禁）。
- 第三方开源许可入口（`/licenses`）：19 个直接依赖的真实版本、许可证与随包全文。
- 技术信息：Expo SDK、package.json 版本、原生 Build、Expo Go 版本（仅 Expo Go）。
- 读取不到的值显示“未提供”，不虚构版本。

---

## 3. Stack 页面详细

### 3.1 `/conversations` 会话列表

- FlatList：标题、最后一条消息、消息数、时间、当前选中标记。
- 新建、选择、删除（Alert 确认）。
- 删除会级联删除消息（`ON DELETE CASCADE`），不可恢复。
- 没有归档会话 UI（`is_archived` 列存在但未用）。

### 3.2 `/chat/[id]` 独立聊天

- 复用 `ChatScreen`（`standalone` 模式），处理 Home Indicator 安全区。
- 用于从会话列表进入独立窗口。

### 3.3 `/jme` JME 管理页

两个 Tab：

1. **候选审批**
   - 筛选：all / PENDING / APPROVED / REJECTED。
   - 每条显示类型、内容、置信度、冲突/重复信息。
   - 批准 → JME 正式记忆；拒绝 → 记录原因。
2. **记忆列表**
   - 筛选：ACTIVE / ARCHIVED / DELETED / all。
   - 操作：归档、恢复、遗忘。
   - 遗忘：Alert 两步确认（申请 → 确认），并显示“申请成功 ≠ 已删除”。
   - 状态提示：submitting / pending / approving / forgotten / failed / unknown。
   - 网络中断时 `unknown` 可手动对账（`reconcileForget`）。

**数据：** JME HTTP；Token 每次从 SecureStore 读。

**限制：**

- 只取前 100 条，无分页。
- 已审批记忆的归档/恢复会 403（未接 modification request）。
- 共享 Token → 审计 `NOT_VERIFIED`。
- 嵌套 FlatList（`scrollEnabled={false}`）在 ScrollView 内，性能优化只做了窗口参数，未根本重构（iOS-REMEDIATION-01 T04 部分完成）。

### 3.4 `/models` 模型与服务商概览

- Provider 列表 + 启用状态 + 添加服务商。
- 可用模型数、默认模型、模型选择入口。
- 真实配置入口，不是演示。

### 3.5 `/model-picker` 选择对话模型

- 分组：最近使用 / 订阅服务 / 按量付费 / 全部模型。
- 搜索（模糊匹配 Provider/模型/别名）。
- 显示价格、能力标签（图像/工具/推理）——这些是元数据，不代表已实现图像/工具调用。
- 选择后写当前会话 `model_id` + 默认模型；历史消息/流水不变。

### 3.6 `/personas` 人格列表

- 内置 5 个：JARVIS / Technical / Business / Companion / Minimal。
- 自定义人格列表。
- 切换当前人格；重置默认；新建/编辑。
- 当前人格标记；下一条消息生效。

### 3.7 `/personas/edit` 人格编辑

- 名称、简介、头像（emoji）、性格、说话风格、主动程度（低/中/高）、默认称呼、自定义指令。
- 自定义指令只影响表达，不覆盖安全规则/工具授权。
- 内置人格可编辑？代码允许编辑；是否允许删除需看 store（`[待核实]`）。

### 3.8 `/providers` Provider 列表

- Provider 卡片：名称、厂商、启用开关、模型数、健康状态、默认标记。
- 顶部真实预算 Banner（20 元）。
- 添加 Provider、编辑、删除。
- 连接测试结果/错误。

### 3.9 `/providers/new` / `/providers/[id]` Provider 编辑

- 基本信息：名称、厂商预设、计费类型（按量/订阅/自定义）。
- 高级：Base URL、chat path、models path、HTTP 允许、能力开关。
- API Key：输入、保存到 SecureStore、脱敏显示。
- 连接测试（真实 API + 预算）。
- 模型列表：手动增删、价格、上下文、最大输出、max_tokens 字段、思考模式、能力元数据。
- 模型探测 / models.dev 同步 / 价格同步。
- 保存配置。
- 这是当前最复杂的页面（约 40KB 源码），测试覆盖较多。

### 3.10 占位页

| 页面 | 文案 | 实际 |
|---|---|---|
| `/backup` | “备份、加密与恢复将在 P6 实现” | 无功能、无入口 |
| `/ledger` | “账本与流水将在 P4 实现” | 无功能、无入口 |
| `/recovery` | “数据库迁移失败恢复将在 P2 实现” | 无功能、无入口 |

---

## 4. 交互规范（已确认 / 观察）

### 4.1 视觉

- Apple 原生风格：分组列表、Row、Card、Banner、SegmentedControl、SF Symbols。
- 深浅色主题 token：`src/constants/theme.ts`、`useColorTheme`。
- 安全区：`Screen` / `SafeAreaView`；独立聊天处理底部 Home Indicator。
- 键盘：`KeyboardAvoidingView`、`tabBarHideOnKeyboard`、`keyboardShouldPersistTaps`。
- 可访问性：大量 `accessibilityLabel` / `accessibilityRole` / `accessibilityState`；测试用 label 查询。

### 4.2 状态

- 加载 / 空 / 错误 / 未配置 / 鉴权失败 分开，不把失败显示成空。
- 危险操作（删除会话、遗忘记忆）用 Alert 二次确认。
- 遗忘流程明确“申请 ≠ 删除”，只有确认执行后才显示“已遗忘”。
- 生成中禁止重复发送；停止后保留内容。

### 4.3 数据真实性

- 记忆 Tab 已从假数据改为真实 JME 只读。
- 成本 Tab 已从假金额改为“未接入”。
- Provider / Persona / 会话 / 消息是真实本地数据。
- 不要把 `createDemoMemories()` / `createDemoCostSummary()` 死代码当成页面数据源。

---

## 5. 性能与已知 UI 问题

| 问题 | 级别 | 证据 | 状态 |
|---|---|---|---|
| JME 管理页嵌套 FlatList，虚拟化失效 | B | iOS-REMEDIATION-01 T04 | 部分优化（窗口参数），结构未改 |
| 长消息列表卡顿告警 | B | iOS-TEST-02 I-05 `VirtualizedList ... dt: 98022ms` | 未修 |
| 记忆 / 候选只取前 100 条 | B | `PAGE_SIZE=100`、无分页 | 未修 |
| 设置页过时文案 | B | `settings.tsx` footer/subtitle/About | 未修 |
| 设置页“当前阶段 P1/T1.6”与实际不符 | B | 同上 | 未修 |
| 备份/流水/恢复无入口 | B | 路由存在但无链接 | 未修 |
| 已审批记忆归档/恢复 403 | B/中 | JW03-B01 | 未修 |
| 主题持久化未真机重测 | 质量缺口 | 只有自动化 | 未验证 |

---

## 6. 真机测试历史（必须区分 HEAD）

| 报告 | HEAD | 结论 |
|---|---|---|
| iOS-TEST-01 | `2d05c68` | 启动/扫码/局域网连接 PASS；实机项当时 NOT_TESTED；JKG/JPA NOT_IMPLEMENTED |
| iOS-TEST-02 | `2d05c68` | T01 聊天真实 API PASS；T02 JME 读取 PASS；T03 JME 审批写入 PASS；T04 设置持久化 FAIL（主题未持久化）；T05 网络异常 NOT_TESTED；T06 重进 PASS |
| iOS-REMEDIATION-01 | `2d05c68` 起 | 记忆页真实只读、成本页未接入、主题持久化、聊天日志、网络异常自动化；T04 性能部分完成；Lint BLOCKED |
| 当前 HEAD | `71311ed` | **未重新做真机测试**；前端有 JW-01/02/03 与整改后的改动 |

> 因此：不能把 iOS-TEST-02 的 PASS 直接当成当前 HEAD 的 PASS；也不能因为自动化通过就宣称真机通过。

---

## 7. 未实现 / 明确不做

- JKG 页面、JPA 页面、语音界面、工具调用界面。
- 成本中心真实图表/流水。
- 备份/恢复 UI。
- 账号/登录/云同步。
- 多用户/权限管理界面。
- 会话归档、分支、搜索历史（会话列表有模糊搜索，但没有全局消息搜索）。

---

## 8. 后续 UI 建议（未授权）

1. 先修文案与入口（低成本，B 类，需授权）。
2. 记忆/候选分页或“加载更多”。
3. JME 管理页布局重构（去嵌套滚动），并做真机 FPS。
4. 接 modification request，修复已审批记忆归档/恢复。
5. 成本中心：等真实读取接口获批后再做，不要先画假图。
6. 备份/恢复：安全设计先行（加密、密钥、恢复失败路径）。

---

*UI 事实以 `app/**`、`src/features/**`、`src/components/**` 为准；历史截图/报告不能替代当前 HEAD 的真机证据。*
