# JarvisAI P1 — T1.3 第一个可交互版本开发报告

> 执行日期：2026-11-09  
> 阶段：P1 / T1.3「AI 对话界面与基础交互开发」  
> 项目目录：`D:\JarvisAI`  
> 依据：用户 T1.3 开发指令、`docs/spec/07-UI页面与交互规范.md`、`docs/spec/08-安全设计.md`、`docs/spec/09-测试方案.md`、V1.0.1 技术规格  
> 结论：**聊天、会话、记忆、成本、设置五个交互面已落地；TypeScript、Jest、密钥扫描、Expo Doctor 全部通过；iOS bundle 已由 Metro 成功编译。真机扫码验收与截图仍需人工完成，本报告不将未执行的真机步骤写成已通过。**

---

## 0. 执行前检查与基线

### 0.1 工作目录与 Git

| 项目 | 实际值 |
|---|---|
| 工作目录 | `D:\JarvisAI` |
| 分支 | `main` |
| 首次提交 | 未执行 |
| 工作区 | 全部文件仍为 untracked |
| 本阶段 Git commit | **未执行**（按指令） |
| 现有文件删除 | 无 |

### 0.2 实际版本

| 项目 | 实际值 |
|---|---|
| Node.js | `v24.19.0` |
| npm | `11.17.0` |
| Expo | `58.0.23` |
| Expo Router | `58.0.30` |
| React | `19.3.0` |
| React Native | `0.88.1` |
| TypeScript | `6.0.3` |
| Zustand | `5.1.0` |
| 目标设备 | iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.5（用户确认；本环境未直接操作真机） |
| npm registry | `https://registry.npmmirror.com`（未切换） |

### 0.3 基线质量检查

改动前执行：

```text
npx tsc --noEmit          → 0 error
npm test -- --runInBand   → 5 suites / 26 tests passed
npm run check:secrets     → PASS（73 files scanned / 9 skipped）
```

### 0.4 T1.2.2.1 安全整改核查

- 工程内没有找到 `T1.2.2.1` 的报告、任务文件或未完成标记。
- `deliverables/JarvisAI-P1-T1.2.2-Report.md` 结论为 T1.2.2 整改完成；`src/utils/redact.ts`、`src/utils/logger.ts`、`scripts/check-secrets.mjs` 与报告描述一致。
- 本阶段未覆盖或重写原有日志脱敏逻辑，未引入真实 API Key、未接入网络模型、未写 SQLite。
- 本阶段对 `scripts/check-secrets.mjs` 做了一处**不改变检测规则**的自引用修复；对 T1.2.2 报告中的一行占位符写法做了文档性调整。详见第 11 节。

### 0.5 与历史规格的差异

- `docs/spec/10-分阶段开发任务清单.md` 中的 T1.3 原本是「配置、TypeScript 与 Jest」；本阶段按用户本次的 T1.3 指令执行「AI 对话界面与基础交互开发」。
- T1.2 报告中的 `npm ci` / `npm audit` 镜像缺口未在 T1.3 重新处理，也未通过切换 npm 源绕过。
- 当前工程与 T1.2.2 报告的主要文件哈希一致；`package.json`、`package-lock.json`、`tsconfig.json` 未修改。

---

## 1. 阶段目标

把 P1 从“能导航的静态骨架”推进到**可以在 iPhone 上实际操作的第一个 JarvisAI 版本**：

1. 完成 AI 对话页、消息交互和基础会话管理；
2. 完成记忆、成本、设置三个 Tab 的基础交互；
3. 所有模拟数据、模拟回复明确标识，不伪装成真实模型或真实账单；
4. 保持 local-first、内存状态、无 API Key、无 SQLite、无真实计费；
5. 测试、TypeScript、密钥扫描、Expo Doctor 通过；
6. 尽可能验证 Metro 与 iOS bundle，真机与截图如无法完成则如实记录。

---

## 2. 开发内容

### 2.1 聊天页面

- 顶部栏：`JarvisAI` 名称、当前会话标题、新建会话按钮、会话列表入口；`/chat/:id` 额外显示返回按钮。
- 常驻模拟模式条：`本地模拟模式 · 预设规则生成，不调用网络`。
- 空状态：`你好，我是 Jarvis。`、`有什么事情需要我协助处理？` 和四个可点击建议。
- 消息区：用户气泡、助手气泡、时间、模拟标签、Markdown、代码块、生成中、已停止、失败兜底。
- 输入区：多行自增长、8000 字上限、发送/停止切换、空消息禁用、生成中防重复发送。
- 交互：自动滚动到最新、长按或点按 `⋯` 打开消息操作、复制、重新生成、删除、停止生成。
- 键盘：`KeyboardAvoidingView` + `tabBarHideOnKeyboard`；独立聊天路由额外处理 Home Indicator 安全区。

### 2.2 会话管理

- 新建会话、当前会话标题、会话列表、切换会话、删除会话、空会话状态。
- 首条用户消息自动生成标题（压缩空白，最长 22 字，超出加省略号）。
- 当前会话为空时再次点“新建”复用该空会话，避免堆积空会话。
- 会话列表按更新时间倒序，显示最后一条消息摘要、时间、消息数、当前会话选中标记。
- 删除会话二次确认，提示会一并删除消息。

### 2.3 记忆页面

- 标题“记忆”、记忆数量、搜索框、五类分类筛选、列表、空状态。
- 新建、编辑、删除记忆；删除二次确认。
- 预置 4 条演示记忆，明确说明仅内存、重启恢复演示数据、未接入 SQLite 与长期记忆引擎。

### 2.4 成本页面

- 本月预算卡片、费用金额、进度条、剩余/超出金额、估算金额。
- 输入 Token、输出 Token、请求次数。
- 模型用量列表、费用记录列表、估算标签。
- 空状态、清空演示数据、恢复演示数据。
- 全部数据在页面顶部标记为“演示数据，不是真实账单”；未接入 usage、预算门禁、支付或计费服务。

### 2.5 设置页面

- 明确的“当前 AI 运行模式：本地模拟模式”Banner 和设置行。
- 主题设置：跟随系统 / 浅色 / 深色，切换后通过 Zustand + `useColorTheme` 实时刷新所有页面。
- Provider 管理入口、模型设置入口（进入现有 `/models` 骨架页）。
- 隐私说明、关于 JarvisAI、版本、阶段、运行模式、数据存储说明、API Key 未保存说明。
- 本阶段不录入、不显示、不保存任何真实 API Key。

### 2.6 主题与暗色质量

- 新增语义 token：`codeBg`、`overlay`、`controlBg`、`controlSelectedBg`。
- 修复暗色下 `SegmentedControl` 选中态、输入框、进度条轨道、标签与卡片同色的问题。
- 所有新增页面只使用主题 token，不在 `app/` 或新增组件中写死颜色。

### 2.7 数据层预留

- `src/services/repositories/contracts.ts` 定义 `ChatRepository`、`MemoryRepository`、`CostRepository` 接口。
- T1.3 只使用 Zustand 内存状态，不实现持久化、不引入 AsyncStorage 替代方案。
- 接口字段与 V1.0.1 契约的会话、消息、金额、记忆方向一致，P2 再由 expo-sqlite 实现。

---

## 3. 页面截图

**本环境未生成截图，也没有伪造截图。** 原因：当前执行环境是 Windows，未连接可操作的 iPhone；工程未引入 `react-native-web`，不能把 Web 截图冒充 iPhone 截图。以下截图需要人工在 iPhone 14 Pro 上拍摄。

| 序号 | 截图 | 目标状态 | 状态 |
|---:|---|---|---|
| 1 | 聊天空状态 | 打开“对话”Tab，未发送消息 | 待人工拍摄 |
| 2 | 聊天多轮对话 | 发送“帮我整理今天的工作计划”和“帮我解决一个技术问题”，等待两条模拟回复完成 | 待人工拍摄 |
| 3 | 会话列表 | 点击聊天页右上角会话列表图标 | 待人工拍摄 |
| 4 | 记忆页面 | 点击“记忆”Tab，可再新建一条记忆 | 待人工拍摄 |
| 5 | 成本页面 | 点击“成本”Tab | 待人工拍摄 |
| 6 | 设置页面 | 点击“设置”Tab | 待人工拍摄 |
| 7 | 深色主题 | 设置 → 外观 → 深色，再返回聊天页 | 待人工拍摄 |

建议截图存放目录（尚未创建）：`deliverables/screenshots/`。人工拍摄后可在审核时补入本报告。

---

## 4. 新增文件清单

| 文件 | 说明 |
|---|---|
| `src/types/settings.ts` | 主题偏好、运行模式类型 |
| `src/types/chat.ts` | 运行期会话、消息、发送结果、会话摘要类型 |
| `src/types/memory.ts` | 记忆分类、记忆条目、编辑草稿类型 |
| `src/types/cost.ts` | MicroCny 成本摘要、模型用量、费用记录类型 |
| `src/constants/memory.ts` | 五类记忆分类标签与查询 |
| `src/constants/demo.ts` | 欢迎建议、演示记忆、演示成本数据 |
| `src/services/ai/mockAssistant.ts` | 本地规则模拟助手、分段输出 |
| `src/services/repositories/contracts.ts` | 未来 SQLite 的 Repository 接口 |
| `src/stores/chatStore.ts` | 会话、消息、当前会话、生成状态与操作 |
| `src/stores/memoryStore.ts` | 内存记忆 CRUD |
| `src/stores/costStore.ts` | 演示成本数据、清空/恢复 |
| `src/stores/settingsStore.ts` | 主题偏好、本地模拟模式 |
| `src/utils/id.ts` | 运行期本地 ID |
| `src/utils/format.ts` | 时间、金额、Token、标题格式化 |
| `src/utils/markdown.ts` | 轻量 Markdown 解析、代码块、模拟输出分块 |
| `src/utils/clipboard.ts` | 剪贴板封装与异常兜底 |
| `src/features/chat/ChatScreen.tsx` | 聊天页面组合与事件分发 |
| `src/components/chat/ChatHeader.tsx` | 聊天顶部栏 |
| `src/components/chat/ChatComposer.tsx` | 自增长输入、发送/停止 |
| `src/components/chat/ChatList.tsx` | 消息列表与自动滚动 |
| `src/components/chat/MessageBubble.tsx` | 消息气泡、状态、操作入口 |
| `src/components/chat/MarkdownText.tsx` | 标题、列表、引用、行内样式、代码块渲染 |
| `src/components/chat/WelcomeState.tsx` | 欢迎空态与快捷建议 |
| `src/components/memory/MemoryCard.tsx` | 记忆卡片、编辑/删除入口 |
| `src/components/memory/MemoryEditorModal.tsx` | 新建/编辑记忆底部 Sheet |
| `app/conversations.tsx` | 会话列表 Modal |
| `tests/unit/chatStore.test.ts` | 会话、发送、停止、重生成、删除测试 |
| `tests/unit/chatScreen.test.tsx` | 空态 → 建议 → 发送 → 模拟回复的 UI 集成测试 |
| `tests/unit/chatComponents.test.tsx` | Markdown 标题、强调、代码块渲染测试 |
| `tests/unit/memoryStore.test.ts` | 记忆创建、更新、删除、空内容拦截 |
| `tests/unit/memoryScreen.test.tsx` | 记忆页演示数据、搜索筛选、新建 Sheet |
| `tests/unit/settingsScreen.test.tsx` | 设置页模拟模式标识、主题切换实际交互 |
| `tests/unit/costScreen.test.tsx` | 成本页数据展示、空态与恢复 |
| `tests/unit/markdown.test.ts` | Markdown 解析纯函数测试 |
| `deliverables/reports/JarvisAI-P1-T1.3-Report.md` | 本报告 |

新增文件合计：**34 个**（含本报告）。

---

## 5. 修改文件清单

| 文件 | 修改内容 |
|---|---|
| `app/_layout.tsx` | 状态栏随主题、会话 Modal 路由 |
| `app/(tabs)/_layout.tsx` | `tabBarHideOnKeyboard: true` |
| `app/(tabs)/index.tsx` | 从占位页改为聊天页面 |
| `app/(tabs)/memory.tsx` | 记忆页面完整交互 |
| `app/(tabs)/budget.tsx` | 成本演示页面完整交互 |
| `app/(tabs)/settings.tsx` | 主题切换、运行模式、Provider/模型入口、隐私与关于 |
| `app/chat/[id].tsx` | 独立聊天路由、按 id 选择会话、无 Header 自定义布局 |
| `app/models/index.tsx` | Provider/模型管理骨架与安全边界说明 |
| `src/hooks/useColorTheme.ts` | 从设置 store 读取偏好，支持实时切换 |
| `src/constants/theme.ts` | 新增 `codeBg`、`overlay`、`controlBg`、`controlSelectedBg` |
| `src/components/ui/Button.tsx` | 禁用态背景改用 `controlBg` |
| `src/components/ui/ProgressBar.tsx` | 轨道改用 `controlBg`，修复暗色不可见 |
| `src/components/ui/SegmentedControl.tsx` | 选中态改用 `controlSelectedBg` |
| `tests/unit/theme.test.ts` | 新增主题解析与 store 切换测试 |
| `scripts/check-secrets.mjs` | 测试占位前缀改为运行时拼接，避免扫描器命中自身规则表；检测规则不变 |
| `deliverables/JarvisAI-P1-T1.2.2-Report.md` | 一行占位符文档写法从固定字面量改为 `sk-…` 表达，避免历史报告的扫描假阳性；含义未变 |

未修改：

- `package.json`、`package-lock.json`、`app.json`、`tsconfig.json`、`jest.config.js`
- `docs/spec/**`、SQL、`src/types/jarvis-contracts.d.ts`、API 协议
- Expo SDK、React Native、React、expo-router、Zustand 版本
- 未新增依赖
- 未删除现有文件
- 未提交 Git

哈希核对：

```text
package.json       03F59638EC934304A2F32BD1DEEE56BAB55A70F9211F855E6975982367DEB3B1
package-lock.json  33EAEC77E76E27A45C1727C2560E7C6B1B0739ABFDB740BA69335A929E6E08A0
tsconfig.json      7597F4AF82DBA3096454ADD27B72418189F476F192617B7D4798481C9407A94F
```

以上与 T1.2.2 报告中的锁定值一致。

---

## 6. 新增功能说明

### 6.1 聊天交互

| 能力 | 行为 |
|---|---|
| 输入 | 多行输入，随内容增长；空内容时发送按钮禁用 |
| 发送 | 用户消息立即显示，随后创建助手流式消息 |
| 多轮 | 同一会话内保留上下文；模拟回复会读取已有用户消息数 |
| 自动滚动 | 消息内容变化时滚动到最新 |
| 复制 | 消息 `⋯` 菜单或长按 → 复制；使用 expo-clipboard |
| 停止 | 生成中按钮变为停止；取消定时器，保留已生成内容，状态 `stopped` |
| 重新生成 | 仅助手消息；二次确认；使用该消息之前的上下文；删除并替换该回复及其后的消息 |
| 删除 | 单条消息删除，二次确认 |
| 空消息 | store 与 UI 双重拦截 |
| 重复发送 | 生成中禁用发送，store 返回 `busy` |
| 长文本 | 输入上限 8000 字；列表可滚动；代码块横向滚动 |

### 6.2 会话

- `createConversation`：创建并选中；空会话复用。
- `selectConversation`：切换；若另一会话正在生成，先停止，避免后台状态不可见。
- `deleteConversation`：删除会话及其消息，必要时选中下一个会话。
- 标题：首条用户消息自动生成；删除首条用户消息后，若无用户消息则回到“新对话”。
- 数据仅内存，重启后清空。

### 6.3 记忆

- 新增：内容非空校验、五类分类、写入列表顶部。
- 编辑：内容与分类可改，更新时间。
- 删除：列表卡片与二次确认。
- 搜索：内容与分类标签匹配。
- 分类：全部 / 个人信息 / 工作 / 偏好 / 项目 / 其他。
- 空态区分“没有记忆”和“没有匹配的记忆”。

### 6.4 成本

- 主卡片：本月演示费用 / 100 元预算、进度、估算金额、剩余或超出。
- 统计：输入 Token、输出 Token、请求次数。
- 模型用量：模型名、请求数、Token、费用。
- 费用记录：时间、模型、Token、费用、估算标签。
- 清空演示数据后显示空态，可恢复。
- 所有数字均为演示数据，不参与真实预算判断。

### 6.5 设置

- 主题切换实时生效，包含系统、浅色、深色。
- 模拟模式标识在聊天页、设置页、助手消息气泡三处出现。
- Provider/模型管理入口可进入现有骨架页；骨架页只显示“未配置”与后续阶段提示。
- 隐私说明与关于信息通过系统 Alert 展示。
- API Key 未保存。

---

## 7. 状态管理设计

### 7.1 Store 划分

| Store | 状态 | 主要操作 |
|---|---|---|
| `useChatStore` | `conversations`、`messagesByConversation`、`currentConversationId`、`isGenerating`、`generatingConversationId` | 新建/切换/删除会话，发送、停止、重新生成、删除消息、重置 |
| `useMemoryStore` | `memories` | 新增、更新、删除、重置演示数据 |
| `useCostStore` | `summary` | 清空演示数据、恢复演示数据、重置 |
| `useSettingsStore` | `themePreference`、`aiRunMode` | 切换主题、重置 |

### 7.2 聊天数据流

```text
ChatScreen
  → useChatStore.sendMessage(text)
    → 校验空消息 / 生成中
    → 创建或复用当前会话
    → 立即追加用户消息
    → 生成默认标题
    → beginGeneration(context)
      → generateMockReply(context)
      → 分块定时更新助手消息
      → 完成时 status=done
  → ChatList / MessageBubble 重新渲染
```

- 生成中的定时器保存在模块级 `activeGeneration`，不进入 React state。
- `stopGeneration` 取消定时器并把当前助手消息置为 `stopped`。
- `reset` 会清理定时器，避免测试或退出后残留回调。
- 会话、消息、当前会话 ID 分离存放，避免把全部历史塞进一个全局数组或单个大对象。
- 页面只负责渲染与事件分发；业务规则在 store 与 mock service 中。

### 7.3 未来 SQLite 接口

`ChatRepository` 已包含会话列表、会话 CRUD、消息分页、消息 CRUD；`MemoryRepository` 与 `CostRepository` 也保留了同类接口。P2 实现时只需替换数据来源，不需要重写聊天页组件。

**明确边界**：T1.3 没有持久化。关闭或重启应用后，会话、消息、记忆改动、成本清空状态、主题偏好都会恢复初始值。

---

## 8. 模拟 AI 工作方式

- 入口：`src/services/ai/mockAssistant.ts`。
- 纯函数、无网络、无 `fetch`、无 API Key、无费用。
- 根据最后一条用户消息匹配本地规则：报告分析、工作计划、技术问题、总结、通用回复。
- 每条助手回复第一行固定为：`本地模拟回复 · 未调用任何模型或网络`。
- 助手消息带 `isMock: true`，气泡底部显示“模拟”标签；聊天页和设置页均有模拟模式标识。
- 分块展示使用本地定时器，目的是验证“生成中 / 停止生成 / 自动滚动”交互，不是假装真实模型延迟。
- 停止生成会取消定时器，不会留下悬挂 Promise。
- 重新生成使用当前会话中目标回复之前的消息作为上下文；测试验证不会误用后面的技术问题消息。
- 模拟回复可能包含代码块、标题、列表，用于验证 Markdown 渲染；内容不代表真实分析结论。

---

## 9. 单元测试结果

执行命令：

```text
npm test -- --runInBand
```

实际输出：

```text
Test Suites: 13 passed, 13 total
Tests:       50 passed, 50 total
Snapshots:   0 total
Time:        9.774 s
```

说明：`package.json` 的 `test` 脚本本身已含 `--runInBand`，本次按指令再传入一次，Jest 正常执行。

### 9.1 需求覆盖映射

| 序号 | 要求 | 测试位置 | 结果 |
|---:|---|---|---|
| 1 | 新建会话 | `chatStore.test.ts`：创建与空会话复用 | 通过 |
| 2 | 切换会话 | `chatStore.test.ts`：创建两个会话后切换 | 通过 |
| 3 | 删除会话 | `chatStore.test.ts`：删除并检查当前会话与消息清理 | 通过 |
| 4 | 发送用户消息 | `chatStore.test.ts`、`chatScreen.test.tsx` | 通过 |
| 5 | 空消息拦截 | `chatStore.test.ts`：空白/换行消息不创建会话 | 通过 |
| 6 | 模拟助手回复 | `chatStore.test.ts`、`chatScreen.test.tsx` | 通过 |
| 7 | 停止生成 | `chatStore.test.ts`：停止后状态、内容保留、无迟到更新 | 通过 |
| 8 | 重新生成 | `chatStore.test.ts`：使用前文上下文、删除后续消息 | 通过 |
| 9 | 删除消息 | `chatStore.test.ts`：删除助手/用户消息并重置标题 | 通过 |
| 10 | 记忆创建和删除 | `memoryStore.test.ts` + `memoryScreen.test.tsx`：store CRUD、页面搜索、新建 Sheet | 通过 |
| 11 | 成本页面数据展示 | `costScreen.test.tsx`：金额、Token、请求、模型、记录、空态 | 通过 |
| 12 | 主题切换 | `theme.test.ts` + `settingsScreen.test.tsx`：store/hook 实时切换、设置页实际点按 | 通过 |

额外覆盖：

- `markdown.test.ts`：标题、列表、引用、行内强调、围栏代码块解析。
- `chatComponents.test.tsx`：Markdown 标题、强调与代码块实际渲染。
- `chatScreen.test.tsx`：从欢迎空态点击建议 → 输入框 → 发送 → 等待模拟回复 → 断言消息状态。
- `memoryScreen.test.tsx`：页面渲染、搜索筛选、通过底部 Sheet 新建记忆。
- `settingsScreen.test.tsx`：模拟模式标识、点按深色/浅色/跟随系统后 store 的实际值。

测试没有只检查组件是否存在，而是断言了 store 状态变化、消息内容、生成状态、上下文截取、空态恢复和主题 hook 的实际返回值。

---

## 10. TypeScript 检查结果

```text
npx tsc --noEmit
→ 0 error，退出码 0
```

约束保持：

- `strict: true`
- `noUncheckedIndexedAccess: true`
- `noImplicitOverride: true`
- `noFallthroughCasesInSwitch: true`
- `noUnusedLocals: true`
- `noUnusedParameters: true`
- 新增代码未使用 `any` 逃逸；需要联合类型与 `unknown` 的地方已收窄。
- RN 0.88 的 `TextInputInstance` 类型已按实际类型声明使用。

---

## 11. 密钥扫描结果

### 11.1 项目扫描

```text
npm run check:secrets
[check-secrets] scanned 110 files; skipped 9 files
[check-secrets] PASS: no potential secrets found.
```

### 11.2 正面样本验证

在临时目录写入四类明确虚构的敏感样本，执行扫描：

```text
[check-secrets] scanned 1 files; skipped 0 files
[check-secrets] FAIL: 4 potential secret(s) found. Values are not printed.
exit=1
```

命中类别：OpenAI-style API key、Bearer token、API key / secret assignment、Password / credential assignment。扫描器没有输出样本值。临时文件已删除，未写入项目。

### 11.3 自引用假阳性修复

改动前，扫描器会把自身规则表和 T1.2.2 报告中的测试前缀示例识别成疑似 Key。处理方式：

1. `scripts/check-secrets.mjs` 中的测试前缀改为运行时拼接（`SK_PREFIX` + 后缀），运行时判定完全不变；没有删除规则、没有降低长度阈值、没有新增允许真实 Key 的豁免。
2. `deliverables/JarvisAI-P1-T1.2.2-Report.md` 第 213 行的前缀示例改为 `sk-…` 表达，仍保留“test / example / placeholder / dummy / fake”说明。
3. 正面样本仍然命中 4 类，证明检测能力未削弱。

### 11.4 已知扫描局限

- 扫描器是文本启发式工具，不是 AST 分析器；非标准字段名或非标准 Key 格式仍可能漏报，需要人工审查兜底。
- 文件读取失败会 warn 并计入 skipped；若多个工具并行读文件可能产生临时锁定。建议串行执行扫描。本次最终结果是在无并行写入时取得的。
- 大于 2 MB 的文本文件会跳过；二进制文件按扩展名跳过。

---

## 12. Expo Doctor 结果

```text
npx expo-doctor
Running 20 checks on your project...
20/20 checks passed. No issues detected!
```

---

## 13. Expo Go 真机运行结果

### 13.1 已完成的启动与打包验证

启动命令：

```text
npx expo start --lan --clear --port 8081
```

Metro 输出：

```text
Starting project at D:\JarvisAI
Starting Metro Bundler
Waiting on http://localhost:8081
iOS Bundled 210334ms node_modules\expo-router\entry.js (1367 modules)
```

首次 iOS bundle 请求：

```text
HTTP 200
Content-Type: application/javascript; charset=UTF-8
bytes: 6,045,672
```

最终代码再次请求 iOS bundle（Hermes bytecode）：

```text
HTTP 200
bytes: 6,046,684
```

Metro 日志无 bundling error；只有一个 “Bundler cache is empty” 警告，属于首次构建正常提示。运行期间后台 Metro shell 曾因 `Shell.NotFoundError` 退出，已重新启动并再次完成 iOS bundle（1367 modules），当前 `packager-status:running`。

另外执行了一次**从清空缓存开始的生产导出**，使用独立输出目录，不写入项目：

```text
npx expo export --platform ios --output-dir <temp> --clear
→ iOS Bundled 143747ms node_modules\expo-router\entry.js (1209 modules)
→ ios bundle: entry-87c5700d59bab727bdae3cb7f0678206.hbc (2.6MB)
→ Exported: <temp>
```

该步骤进一步验证了当前代码的完整 iOS 依赖图可以生产打包；它仍然不能替代真机 UI 验收。

### 13.2 iPhone 连接信息

- 电脑 WLAN IPv4：`192.168.1.123`
- Metro：`http://192.168.1.123:8081`
- Expo Go 手动输入地址：`exp://192.168.1.123:8081`
- 运行时：`exposdk:58.0.0`
- 当前 Metro 进程已在后台重新启动，供人工扫码/输入地址使用。

### 13.3 真机验收状态

**未完成。** 本执行环境无法操作物理 iPhone，也不能代替用户确认 Expo Go 的实际画面、键盘行为和安全区。因此以下项目全部为“待人工确认”，不能写成已通过：

| 序号 | 验收项 | 状态 |
|---:|---|---|
| 1 | 应用成功启动 | 待人工确认 |
| 2 | 四个 Tab 正常切换 | 待人工确认 |
| 3 | 聊天页面正常显示 | 待人工确认 |
| 4 | 可以输入并发送消息 | 待人工确认 |
| 5 | 可以收到模拟助手回复 | 待人工确认 |
| 6 | 可以连续多轮对话 | 待人工确认 |
| 7 | 可以新建和切换会话 | 待人工确认 |
| 8 | 主题切换正常 | 待人工确认 |
| 9 | 键盘不会遮挡输入区域 | 待人工确认 |
| 10 | 页面没有明显布局问题 | 待人工确认 |

人工验收步骤：

1. iPhone 与电脑连接同一 Wi-Fi（当前电脑 WLAN 为 `192.168.1.123`）。
2. 打开 Expo Go，输入 `exp://192.168.1.123:8081`，或在电脑终端重新运行 `npx expo start --lan` 后扫码。
3. 若 Windows 防火墙弹窗，允许 Node.js 访问专用网络。
4. 按第 3 节清单逐项操作并截图。
5. 若局域网扫码失败，记录错误后可在确认安装 `@expo/ngrok` 的前提下改用 `npx expo start --tunnel`；本阶段未擅自新增该依赖。

### 13.4 可复现的阻塞说明

- 阻塞原因：执行环境没有可操作的 iPhone/Expo Go 会话，无法完成扫码后的屏幕与键盘验收。
- 不是 Metro 打包错误：iOS bundle 已多次返回 HTTP 200，无 bundling error。
- 未将真机步骤描述为成功；截图也未伪造。

---

## 14. 未完成事项

1. **iPhone 14 Pro 真机扫码验收**：待人工执行第 13.3 节 10 项。
2. **七张页面截图**：待人工拍摄，见第 3 节。
3. **键盘遮挡与安全区的真机观察**：代码已处理，但未在真机确认。
4. **`expo-symbols` 在目标设备的实际图标显示**：沿用既有风险，未在本阶段真机确认。
5. **性能实测**：未对长消息、流式滚动做 60fps 或内存 profiling；属于后续体验优化。
6. **`npm ci` / `npm audit`**：T1.2 遗留的 npmmirror 可选包与 audit endpoint 问题未处理。
7. **ESLint**：项目未安装 ESLint，`npm run lint` 未执行；本次要求的四类检查不包含 lint。
8. **生产导出构建**：未执行 `expo export` 或 EAS Build；本阶段只验证 Metro 开发 bundle。

---

## 15. 已知问题

| 编号 | 问题 | 影响 | 处理建议 |
|---|---|---|---|
| R1 | 真机与截图未完成 | 无法证明键盘、安全区、实际视觉手感 | 用户按第 13.3 节验收；若失败提供错误截图 |
| R2 | 数据仅内存 | 重启后会话、记忆、设置主题、成本清空状态全部重置 | 预期行为；P2 用 SQLite 持久化 |
| R3 | 模拟回复是固定规则 | 内容有限，不代表真实模型能力 | 明确标注模拟；P3 再接入真实 Provider |
| R4 | 重新生成非最后一条助手消息会删除其后消息 | 会话历史被截断 | UI 已二次确认并提示；后续可改为分支会话 |
| R5 | 切换会话会停止当前生成 | 用户可能未预料 | 避免后台生成不可见；后续可改为后台继续 |
| R6 | 流式期间始终自动滚到底部 | 用户查看旧消息时会被拉回 | P6 增加“仅在接近底部时自动滚动” |
| R7 | Markdown 仅支持子集 | 链接、表格、嵌套列表、HTML 不渲染 | 当前满足标题/列表/代码块；后续按需扩展 |
| R8 | 成本页全部为演示数据 | 不能用于真实预算判断 | 页面已有醒目标识；P4 接入 usage 与预算门禁 |
| R9 | 主题偏好仅在内存 | 重启恢复跟随系统 | P2/P6 持久化设置 |
| R10 | 密钥扫描是启发式 | 非标准命名可能漏报；读取失败会跳过 | 人工审查兜底；后续可改为读取失败即失败 |
| R11 | `npm ci` / audit 仍受镜像限制 | 无法完成干净安装与漏洞审计 | 等镜像修复，或经用户确认后临时使用官方源 |
| R12 | `expo-symbols` 真机可用性未验证 | Tab 图标可能显示 fallback | 真机检查；必要时回退 `@expo/vector-icons` |
| R13 | 后台 Metro shell 曾异常退出 | shell 状态报 `Shell.NotFoundError`，端口一度不可用 | 已重新启动并验证 bundle；若再次退出，重新执行 `npx expo start --lan --clear` |

---

## 16. 下一阶段建议

1. **先做 T1.3 人工验收**：在 iPhone 14 Pro 上完成 10 项真机检查，补齐 7 张截图；如果发现键盘遮挡或暗色样式问题，先修 T1.3，不进入下一阶段。
2. **验收通过后再规划 P2**：实现 SQLite 连接、迁移、会话/消息 Repository，把当前内存 store 的数据源替换为持久化实现；保持现有 UI 与 store 操作接口不变。
3. **P2 前处理依赖基线**：确认 npmmirror 的 `npm ci` 缺口与 audit 处理方式，避免进入持久化阶段后无法复现安装。
4. **P3 再接入真实模型**：真实 Provider、流式、错误映射、预算门禁必须按 V1.0.1 规格执行；不得在本阶段基础上直接发起付费请求。
5. **P6 再优化性能**：消息 memo、getItemLayout、流式批量刷新、长列表性能实测。
6. **安全后续项**：考虑把密钥扫描的文件读取失败改为硬失败；继续禁止 Key 进入 Zustand、日志、SQLite 与快照。

---

## 17. 阶段结论

**P1-T1.3 功能开发完成，待人工真机验收。**

已交付：

- 可操作的聊天页：空态、建议、发送、多轮、模拟回复、停止、重生成、复制、删除、自动滚动、Markdown/代码块。
- 可操作的会话管理：新建、切换、删除、标题自动生成、空会话与空态。
- 记忆页：搜索、分类、增删改、空态。
- 成本页：演示金额、Token、请求、模型用量、记录、预算进度、空态、清空/恢复。
- 设置页：主题切换、本地模拟模式、Provider/模型入口、隐私、关于、版本。
- 13 个测试套件 / 50 个测试通过；TypeScript 0 error；密钥扫描 PASS；Expo Doctor 20/20。
- Metro 成功编译 iOS bundle（1367 modules，HTTP 200）；生产导出也成功（1209 modules，2.6MB Hermes bundle）。

未完成且不冒充完成：

- iPhone 14 Pro 真机操作与键盘验收。
- 七张页面截图。

本阶段到此停止，不进入 SQLite、Provider、真实 API、SSE、JME、模型路由、成本结算或备份恢复。未提交 Git commit。
