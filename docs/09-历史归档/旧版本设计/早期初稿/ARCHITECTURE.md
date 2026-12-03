# JarvisAI — 架构说明

## 1. 分层

```
┌──────────────────────────────────────────┐
│ app/            Expo Router 页面（只渲染）│
├──────────────────────────────────────────┤
│ src/features/   业务编排（用例层）        │
│  chat / providers / memory / budget      │
├──────────────────────────────────────────┤
│ src/services/   基础设施（可替换）        │
│  ai / database / storage / backup        │
├──────────────────────────────────────────┤
│ src/stores/     Zustand 会话态            │
├──────────────────────────────────────────┤
│ expo-sqlite / expo-secure-store / 文件系统│
└──────────────────────────────────────────┘
```

依赖方向严格单向向下：页面不直接 `fetch`，不直接拼 SQL；`services` 不知道 React 的存在。

## 2. 目录

```
JarvisAI/
├── app/
│   ├── _layout.tsx              # 根布局：主题 Provider、DB 初始化、迁移
│   ├── index.tsx                # 首页
│   ├── chat/
│   │   ├── index.tsx            # 会话列表
│   │   └── [id].tsx             # 单个会话
│   ├── models/
│   │   ├── index.tsx            # 模型列表
│   │   └── [id].tsx             # 模型/服务商编辑
│   ├── memory/index.tsx
│   ├── budget/index.tsx
│   └── settings/index.tsx
│
├── src/
│   ├── components/              # 通用组件：气泡、输入框、空态、提示条、图表
│   ├── features/
│   │   ├── chat/                # useChatSession、useStreamingReply
│   │   ├── providers/           # Provider 工厂、能力探测
│   │   ├── memory/              # 候选提取、去重、检索
│   │   ├── budget/              # 成本计算、预留、结算、统计
│   │   └── settings/
│   ├── services/
│   │   ├── ai/
│   │   │   ├── types.ts
│   │   │   ├── openaiCompatible.ts
│   │   │   ├── errors.ts
│   │   │   └── router.ts
│   │   ├── database/
│   │   │   ├── db.ts            # open / pragma / 单例
│   │   │   ├── migrate.ts
│   │   │   └── migrations/v1.ts
│   │   ├── storage/
│   │   │   ├── secure.ts        # SecureStore 封装
│   │   │   └── settings.ts      # app_settings KV
│   │   └── backup/
│   │       ├── export.ts
│   │       ├── import.ts
│   │       └── crypto.ts        # AES-256-GCM（expo-crypto + 纯 JS 兜底）
│   ├── hooks/
│   ├── stores/
│   ├── types/
│   ├── utils/
│   └── constants/
│
├── assets/
├── docs/
├── tests/
├── app.json
├── eas.json
├── tsconfig.json
├── package.json
└── README.md
```

## 3. 关键数据流

### 3.1 一次流式对话

```
ChatScreen 用户点击发送
  → useChatSession.send(text)
  → features/chat/prepareContext
       读 conversation 历史 + 检索记忆 + 拼 system prompt
  → features/budget/precheck(model)      // 取价、估算、预留
       ├─ 拒绝 → 展示拦截原因，结束
       └─ 通过 → reservationId
  → services/ai/router.pickProvider()
  → provider.streamChat(req, onChunk)
       onChunk → store.appendDelta() → 气泡增量更新（节流 16ms 合并）
  → finally features/budget/settle(reservationId, usage)
  → features/chat/persistMessage()       // 写 messages + conversations.updated_at
  → features/memory/extractCandidates()  // 异步，不阻塞 UI，失败降级为静默
```

流式渲染性能：`onChunk` 不直接 setState 每字。写入一个 ref 缓冲，`requestAnimationFrame` 批次刷新，实测 60fps。长回答（>3000 字）时气泡内部按段落拆分 memo，避免整块重排。

### 3.2 消息持久化时机

- 用户消息：发送前立即写库（`status='done'`）。
- 助手消息：先插入 `status='streaming'` 的空行，流式过程中每 500ms 或每 200 字 upsert 一次 content，结束改为 `done`。
- 中止：改 `status='stopped'`，保留已产出内容。
- 崩溃恢复：App 启动扫 `status='streaming'` 的行，标记为 `stopped` 并附 `error_code='INTERRUPTED'`。

### 3.3 记忆写入

不在对话主链路上同步调模型做提取（会翻倍花钱）。V1.0 策略：

1. 用户手动「记住这条」→ 直接进候选确认。
2. 对话结束且消息数达阈值 → 本地规则提取候选（含「我叫…」「我的…是」「以后都…」「项目…」等模式），列表推给用户在记忆中心确认。
3. 用户开 `memory.auto_save` → 高置信候选直接入库，`importance` 默认 3，可回溯撤销。

这样 V1.0 不会因为「隐私顾虑」而阉割功能，也不会让记忆模块变成隐性 API 消耗。

## 4. 状态管理边界

| 放哪 | 什么 |
|---|---|
| Zustand `chatStore` | 当前会话消息数组、流式缓冲、发送状态 |
| Zustand `settingsStore` | 主题、路由模式、默认模型（内存镜像，真源在 SQLite） |
| 组件本地 state | 输入框、展开/收起、临时选择 |
| 不进 store | 历史会话列表、成本统计、记忆列表 —— 这些走数据库查询 + `useFocusEffect` 刷新，避免大数组常驻内存 |

## 5. 主题

`src/constants/theme.ts` 定义语义色，不定义具体色值散落各处。

```ts
export const lightTheme = {
  bg: '#FFFFFF', bgElevated: '#F2F2F7', bgGrouped: '#F2F2F7',
  text: '#000000', textSecondary: '#8E8E93', textTertiary: '#C7C7CC',
  accent: '#0A84FF', separator: '#C6C6C8',
  userBubble: '#0A84FF', userBubbleText: '#FFFFFF',
  aiBubble: '#F2F2F7', aiBubbleText: '#000000',
  danger: '#FF3B30', warning: '#FF9500', success: '#34C759',
};
export const darkTheme: typeof lightTheme = {
  bg: '#000000', bgElevated: '#1C1C1E', bgGrouped: '#1C1C1E',
  text: '#FFFFFF', textSecondary: '#8E8E93', textTertiary: '#48484A',
  accent: '#0A84FF', separator: '#38383A',
  userBubble: '#0A84FF', userBubbleText: '#FFFFFF',
  aiBubble: '#1C1C1E', aiBubbleText: '#FFFFFF',
  danger: '#FF453A', warning: '#FF9F0A', success: '#30D158',
};
```

跟随系统 `useColorScheme()`，设置页可强制浅色/深色。圆角统一 10/16/22 三档，间距 4 的倍数，字号 13/15/17/22/28 五档（对应 iOS 的 footnote/subheadline/body/title2/title1）。

## 6. 错误处理分层

| 层 | 职责 |
|---|---|
| provider | 把 HTTP / 网络异常转成 `AIError`，不弹窗、不打日志到控制台明文 |
| features | 决定重试、降级、是否继续；写 usage 记录 |
| page | 只负责展示。`AUTH` → 引导去模型页；`BUDGET` → 引导去成本中心；`NETWORK` → 可点重试 |

日志：`__DEV__` 下用 `console.log`，生产环境不落盘。日志中出现 Key 的字段一律 `***` 替换（`src/utils/redact.ts`）。

## 7. 性能约束

| 场景 | 目标 | 手段 |
|---|---|---|
| 流式渲染 | 60fps | rAF 批量刷新、段落级 memo |
| 会话列表 1000 条 | 首屏 <100ms | 索引 `is_archived, updated_at DESC` + `LIMIT 50` 分页 |
| 消息加载 | 只加载当前会话 | `conversation_id` 索引 + 游标分页，不一次取全库 |
| 成本统计 | <50ms | 按天预聚合查询，索引 `created_at` |
| 记忆检索 | <30ms | FTS5 + `importance DESC LIMIT n` |

## 8. 扩展位

- 语音：`src/services/ai/` 下留 `speech.ts` 空接口，V1 不实现。
- 工具调用：`ChatRequest.extra` 透传，`ChatResponse.raw` 保留原始响应，V2 加 tool 解析。
- 向量检索：`memories` 表预留 `embedding BLOB` 列位，V1 不写。

以上都不在 V1.0 实现，文档记录是为了避免后续改动推翻表结构。
