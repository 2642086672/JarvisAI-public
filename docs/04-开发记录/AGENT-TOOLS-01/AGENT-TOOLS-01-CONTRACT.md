# AGENT-TOOLS-01 类型与事件契约（冻结）

> 基线：`368fa07`（实际 HEAD `1c98749`，基线为其祖先，差异仅文档与脚本）
> 回退点：`git tag -f pre-agent-tools-01 HEAD`
> 本文件在实现前冻结；后续实现不得改变下列字段语义，只能追加可选字段。

## 1. AgentTool（可扩展工具接口）

```ts
export interface ToolParameterSchema {
  type: 'object';
  properties: Record<string, unknown>;
  required?: readonly string[];
  additionalProperties?: boolean;
}

export interface ToolExecutionContext {
  /** 用户停止 / 超时 / 上游取消统一经此信号。 */
  signal: AbortSignal;
  /** 单次工具执行超时，默认 8000ms。 */
  timeoutMs: number;
}

export interface ToolSourceLink {
  title: string;
  url: string;
}

export interface ToolExecutionResult {
  /** 回传给模型的正文，必须已包裹 untrusted-data 且已截断。 */
  content: string;
  /** UI 展示用来源；不进入气泡原始 JSON。 */
  sources?: readonly ToolSourceLink[];
  /** 折叠态一句话摘要，如「5 条来源」。 */
  summary?: string;
}

export interface AgentTool<Args = Record<string, unknown>> {
  name: string;
  description: string;
  parameters: ToolParameterSchema;
  execute(
    args: Args,
    context: ToolExecutionContext,
  ): Promise<ToolExecutionResult>;
}
```

- 工具名固定小写 snake_case；首批 `web_search`、`web_fetch`。
- 工具失败必须抛出 `ToolExecutionError`（`code` + 用户可读 `message`），
  由 Agent 循环转成 `role: "tool"` 错误正文，不得中断对话。

## 2. ToolCallTrace（消息展示结构）

```ts
export type ToolCallStatus =
  | 'running'
  | 'success'
  | 'error'
  | 'timeout'
  | 'aborted';

export interface ToolCallTrace {
  /** 供应商 tool_call_id；同一条助手消息内唯一。 */
  id: string;
  name: string;
  /** 固定中文标签：联网搜索 / 读取网页 / 未知工具。 */
  label: string;
  /** 参数摘要：搜索词或域名，最多 80 字，绝不包含 Key。 */
  argsSummary: string;
  status: ToolCallStatus;
  startedAt: number;
  durationMs: number | null;
  sources: readonly ToolSourceLink[];
  errorMessage: string | null;
}
```

`ChatEngineRunInput.onToolEvent(trace)` 在工具开始与结束时各回调一次
（同一 `id`，后一次覆盖前一次）。UI 以 `messageId -> ToolCallTrace[]` 存储。

## 3. 流式事件契约（SSE）

`StreamEvent` 追加：

```ts
| {
    kind: 'tool_call_delta';
    index: number;
    id?: string;
    name?: string;
    argumentsDelta?: string;
  }
```

- 解析 `choices[0].delta.tool_calls` 数组；`index` 为分片归并键。
- `id` / `function.name` 只在首个分片出现；`function.arguments` 按分片拼接。
- `finish_reason: "tool_calls"` 仍走既有 `finish` 事件。
- 非流式：解析 `choices[0].message.tool_calls`，形状与 OpenAI 一致。

```ts
export interface AdapterToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
```

`ChatCompletionResult.toolCalls: readonly AdapterToolCall[]`（无工具时为空数组）。

## 4. 多轮消息序列化

```ts
export type ChatMessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface AdapterMessage {
  role: ChatMessageRole;
  content: string;
  tool_calls?: readonly AdapterToolCall[]; // assistant
  tool_call_id?: string;                   // tool
  name?: string;                           // tool（可选）
}
```

## 5. 请求体契约

`ChatCompletionRequestSpec` 追加：

```ts
tools?: readonly OpenAIToolDefinition[];
toolChoice?: 'auto';
```

`OpenAIToolDefinition = { type: 'function'; function: { name; description; parameters } }`。

硬性：`tools` 为空 / 未提供 / 联网开关关闭时，请求体 **不得出现 `tools` 与
`tool_choice` 键**（用 `undefined` 让 `JSON.stringify` 丢弃）。

## 6. 安全与预算不变量

1. `MAX_TOOL_ROUNDS = 4`：最多 4 轮工具执行；第 5 次模型调用不再携带工具请求（或直接收口）。
2. 每一轮 LLM 调用独立 `budget.reserve` → 请求 → `budget.settle`；失败/取消同样结算。
3. 单次工具超时 8s；`AbortSignal` 必须同时中断模型流与工具 fetch。
4. `web_fetch` 只允许 `http(s)`，且必须通过 `assertPublicHttpUrl`：拒绝
   `localhost`、单标签主机、`*.local`、全部私有/保留 IPv4、非全局单播 IPv6、
   IPv4 映射 IPv6；手动跟随最多 2 次重定向并逐跳复检。
5. 工具正文包裹 `<web-tool-result trust="untrusted-data">…</web-tool-result>`；
   `web_fetch` 纯文本最多 4000 字符，`web_search` 最多 5 条（可配置 1–8）。
6. 搜索偏好写 `app_settings`（键 `tools.web_search`）；Tavily / Brave API Key
   只写 `SecureStore`，SQLite、日志、错误信息、快照中不得出现明文。

## 7. SearchProviderConfig

```ts
export type SearchProviderId = 'duckduckgo' | 'tavily' | 'brave';

export interface WebSearchSettings {
  provider: SearchProviderId;
  maxResults: number; // 1..8，默认 5
}
```

默认 `{ provider: 'duckduckgo', maxResults: 5 }`。Key 存储 id：
`tools.web-search.tavily`、`tools.web-search.brave`（经 `SecureKeyStore`）。