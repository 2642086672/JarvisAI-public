# 聊天与会话系统

> 基线：2026-11-17，HEAD `71311ed`。
> 本文是聊天/会话的专项说明；模型/provider 细节见 [`AI-MODEL-ARCHITECTURE.md`](../Provider/AI-MODEL-ARCHITECTURE.md)，UI 细节见 [`IOS-UI-AND-INTERACTION.md`](../iOS界面/IOS-UI-AND-INTERACTION.md)。

---

## 1. 设计目标

1. 多轮、多会话、多模型聊天；会话和消息本地持久化。
2. 真实模型流式输出；停止/重生成/复制/删除可用。
3. 请求前预算门禁；失败/取消也结算，不伪装 0 成本。
4. 记忆是增强能力：检索失败不阻断聊天；抽取只产生候选。
5. 不自动重试、不自动升价、不隐藏失败。

---

## 2. 当前实际实现

| 能力 | 状态 | 说明 |
|---|---|---|
| 真实模型流式聊天 | ✅ | `RealChatEngine` + OpenAI-compatible adapter |
| 多会话 | ✅ | `conversations` 表；会话列表 modal |
| 消息持久化 | ✅ | `messages` 表；启动 hydrate |
| 首条消息自动标题 | ✅ | `deriveConversationTitle` |
| 停止生成 | ✅ | AbortController；消息 `stopped` |
| 重新生成 | ✅ | 截断后续消息，新建 assistant 消息 |
| 删除消息/会话 | ✅ | 本地 SQLite 删除；会话级联 |
| 复制 | ✅ | expo-clipboard |
| 模型切换 | ✅ | 会话 model_id + 默认模型 |
| Persona | ✅ | 5 内置 + 自定义；提示词 |
| JME 记忆注入 | ✅（默认 JME 关） | 检索失败降级；客户端再过滤凭据/PII |
| 聊天后自动提取 | ✅（默认关） | 异步、去重、并发 2、只产生候选 |
| 预算门禁 | ✅ | 20 元测试预算 |
| 按会话关闭记忆 | ✅ | `conversations.memory_mode`（已有列）；聊天页顶部切换 |
| 工具调用 | ❌ | 无 tools/tool_calls |
| 自动路由 | ❌ | 手动/默认模型 |
| 分支对话树 | ❌ | 无 |
| 云同步 | ❌ | 无 |

---

## 3. 核心代码位置

| 主题 | 位置 |
|---|---|
| 页面 | `app/(tabs)/index.tsx`、`src/features/chat/ChatScreen.tsx` |
| 会话列表 | `app/conversations.tsx` |
| 独立聊天 | `app/chat/[id].tsx` |
| 状态 | `src/stores/chatStore.ts` |
| 持久化 | `src/services/repositories/sqliteChatRepository.ts` |
| 引擎 | `src/services/ai/chatEngine.ts`、`chatEngineProvider.ts` |
| 上下文 | `src/services/ai/contextBuilder.ts` |
| 模型选择 | `src/services/ai/modelSelection.ts` |
| Persona prompt | `src/services/ai/personaPromptBuilder.ts` |
| 记忆检索/提取 | `src/services/jme/memoryRetrievalService.ts`、`memoryExtractionService.ts` |
| 预算 | `src/services/budget/budgetGuard.ts` |
| 消息组件 | `src/components/chat/*` |

---

## 4. 数据结构

### 4.1 `conversations`

| 字段 | 说明 |
|---|---|
| `id` | UUID |
| `title` | 默认“新对话”；首条用户消息生成 |
| `model_id` | 会话指定模型；null 走默认 |
| `ledger` | `runtime` / `dev`；当前真实请求实际用 dev 20 元预算 |
| `memory_mode` | `normal` / `off`；聊天页记忆开关 |
| `is_archived` | 0/1；当前无归档 UI |
| `last_message_at` | 最后消息时间 |
| `created_at` / `updated_at` | Unix ms |

### 4.2 `messages`

| 字段 | 说明 |
|---|---|
| `id` | UUID |
| `conversation_id` | FK，级联删除 |
| `seq` | 会话内序号，唯一 |
| `role` | user / assistant |
| `content` | 文本 |
| `status` | streaming / done / stopped / error |
| `model_id` / `model_name_snapshot` |  assistant 模型 |
| `route_reason` | 保留字段；当前无自动路由 |
| `error_code` | 失败码 |
| `created_at` / `updated_at` | Unix ms |

### 4.3 内存状态

`chatStore`：

- `conversations`
- `messagesByConversation`
- `currentConversationId`
- `isGenerating`
- `isHydrated`
- `selection`（当前模型/Provider/价格）
- `lastChatError`
- `isHydrating` / `persistenceError`

---

## 5. 一次发送的流程

```mermaid
sequenceDiagram
  participant UI
  participant Store
  participant Engine
  participant Repo
  participant Budget
  participant Provider
  participant JME

  UI->>Store: sendMessage(text)
  Store->>Store: 校验非空/非生成中
  Store->>Engine: preflight
  Engine->>Repo: 解析 Provider/Model/Price/FX
  Engine->>Budget: status
  alt 失败
    Engine-->>Store: reason
    Store-->>UI: Alert/提示
  else 成功
    Store->>Repo: 创建/获取会话
    Store->>Store: 插入 user 消息
    Store->>Engine: run(history, signal)
    Engine->>JME: 可选检索
    Engine->>Budget: reserve
    Engine->>Provider: stream chat
    Provider-->>Engine: SSE
    Engine-->>Store: onDelta
    Store-->>UI: 更新 assistant
    Engine->>Budget: settle
    Store->>Repo: 持久化 assistant + 会话
    Store->>JME: 可选异步 extract
  end
```

---

## 6. 已完成

- 真实流式聊天、上下文裁剪、Persona、预算、错误分类、停止/重生成/删除/复制。
- 本地持久化、启动恢复、会话标题、模型切换、最近模型。
- 记忆注入与自动提取的客户端装配。
- JME-MEMORY-CONTEXT-01：聊天前上下文检索、按会话记忆开关、记忆来源展示。
- 聊天日志（只记元数据）、网络异常自动化测试。

---

## 7. 未完成

- 按会话关闭记忆（JME-MEMORY-CONTEXT-01 已实现）。
- 自动模型路由 / 按任务类型选模型。
- 工具调用 / 图像输入 / 语音。
- 分支对话、会话归档、全局消息搜索。
- 成本页真实展示。
- 真机在当前 HEAD 的回归。
- 多设备同步（明确不做）。

---

## 8. 已知风险

| 风险 | 级别 | 说明 |
|---|---|---|
| 长列表卡顿 | B | iOS-TEST-02 `VirtualizedList` 告警 |
| 生成中状态/持久化竞态 | 中 | `stopGeneration` 与 `persistMessageUpdate` 有复杂顺序；测试覆盖但仍需真机 |
| 记忆注入影响缓存 | B | system prompt 末尾变化可能降低上游缓存命中 |
| 自动提取产生大量候选 | B | 默认关、短消息跳过、并发 2；开启后需人工审批 |
| 预算/价格依赖用户配置 | 中 | 价格缺失阻止请求；汇率无 UI |
| 旧 HEAD 真机证据 | B | 当前 HEAD 未重测 |

---

## 9. 后续方向（未授权）

1. 修 UI B 类（文案、分页、性能）。
2. 按会话记忆开关（schema 已有，补 UI/逻辑）。
3. 若要做自动路由，先定义“只降级不升价”的可验证规则。
4. 成本中心接入后，在聊天页显示本次请求成本/剩余预算。
5. 真机回归：发送、停止、重生成、断网、重进。

---

*聊天事实以 `chatStore.ts`、`chatEngine.ts`、`sqliteChatRepository.ts` 为准。*
