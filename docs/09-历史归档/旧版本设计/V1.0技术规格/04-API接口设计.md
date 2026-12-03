# 04 API 接口设计

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。类型权威定义：`contracts/jarvis-contracts.d.ts`。
> 官方信息核实日期：2026-11-09，来源：DeepSeek API 文档（`api-docs.deepseek.com/zh-cn/`）与 OpenCode 模型目录。
> 标记说明：**【已核实】** 来自官方文档原文；**【待验证】** 尚未核实，禁止在代码中当作事实使用。

---

## 1. 范围

| 类别 | 内容 |
|---|---|
| 外部接口 | 仅模型服务商的 HTTPS 接口。App 没有服务端，不提供任何对外接口 |
| 内部接口 | 应用内服务的 TypeScript 契约（第 8 节），权威定义在 `contracts/jarvis-contracts.d.ts` |
| V1 实现的协议 | `openai_chat`：`POST {baseUrl}{chat_completions_path}` 与 `GET {baseUrl}{models_path}`；路径逐服务商配置 |
| V1 不实现 | Anthropic Messages、OpenAI Responses API、FIM 补全、Files、余额查询（V2 再评估） |

---

## 2. 厂商差异

| 项目 | deepseek（`vendor_preset = deepseek`） | openai（`vendor_preset = openai`） | custom（`vendor_preset = custom`） |
|---|---|---|---|
| 默认 Base URL | `https://api.deepseek.com`【已核实】 | `https://api.openai.com/v1`【待验证】 | 用户输入（必须 `https://`；开发期可用局域网 `http://`，见 08 第 7 节） |
| 对话接口 | `POST {base}` + `chat_completions_path`，默认 `/chat/completions`【已核实】 | 默认 `/chat/completions`【待验证】 | **由用户配置** `chat_completions_path`，例如 `/chat/completions` 或 `/v1/chat/completions` |
| 模型列表 | `GET {base}` + `models_path`，默认 `/models`【已核实】，返回 `data[].id`、`context_window`、`max_output_tokens`、`effort.supported_levels` | 默认 `/models`【待验证】 | **由用户配置** `models_path`；可能不支持，由 `supports_models_endpoint` 控制 |
| 鉴权 | `Authorization: Bearer <key>`【已核实】 | 同左【待验证】 | 通常同左，但必须实际验证；`extra_headers` 不得覆盖 Authorization |
| 模型 ID | `deepseek-flash`、`deepseek-v4-pro`【已核实】。旧名 `deepseek-v4-flash` 虽仍可调用但已下线，本规格不使用。`deepseek-chat`、`deepseek-reasoner` 未出现在当前文档中，**不使用** | 以模型列表接口探测为准【待验证】。用户提到的“GPT-6 Luna”“GPT-6.1 Sol”未在 OpenCode 模型目录或官方文档中核实到，**不得写入代码** | 用户录入 |
| 输出上限字段 | `max_tokens`，取值 1 到 384K；思考模式未传时默认 64K（`reasoning_effort = max` 时为 128K）【已核实】 | 推理模型用 `max_completion_tokens`【待验证】 | 按 `models.max_tokens_field` |
| 思考模式 | 请求体 `thinking: {type: enabled \| disabled}`，**默认开启**；`reasoning_effort` 取值 none / low / high / max，默认 high【已核实】 | 不适用【待验证】 | 不发送 |
| temperature | 思考模式下被忽略，不报错【已核实】 | 推理模型可能拒绝【待验证】 | 由 `supports_temperature` 决定 |
| 流式 | 支持【已核实】 | 支持【待验证】 | 由 `supports_stream` 控制；不支持时走非流式回退 |
| usage | 支持【已核实】 | 支持【待验证】 | 由 `supports_usage` 控制；不返回时按本地估算记账 |
| 流式用量 | `stream_options.include_usage`；流的最后一个内容块始终附带整次请求的 usage，且 `choices` 只有一个元素、增量为空、`finish_reason` 非空【已核实】 | `stream_options.include_usage` 返回最后一个 chunk 的 usage【待验证】 | 默认不假设支持，`supports_stream_usage = 0` |
| usage 字段 | `prompt_tokens`（= 命中 + 未命中）、`completion_tokens`、`prompt_cache_hit_tokens`、`prompt_cache_miss_tokens`、`prompt_tokens_details.cached_tokens`、`completion_tokens_details.reasoning_tokens`【已核实】 | `prompt_tokens`、`completion_tokens`、`prompt_tokens_details.cached_tokens`【待验证】 | 同 OpenAI 结构，缺失则视为无 usage |
| finish_reason | stop、length、content_filter、tool_calls、insufficient_system_resource、aborted【已核实】 | 同左【待验证】 | 按第 4.3 节映射 |
| 推理内容 | 增量与最终消息中有 `reasoning_content`【已核实】。V1 **不展示、不保存、不回传**（请求未携带 tools 时无需回传） | 不适用 | 忽略 |
| 峰谷价格 | 有：北京时间周一至周五（不含法定节假日）9:00–12:00、14:00–18:00 为高峰，其余为空闲，空闲价是高峰价的一半【已核实】 | 待验证 | 无 |
| 推理 token 是否计入 completion_tokens 与计费 | **待验证**：文档未明确说明，需要用一次小额真实请求核对（需用户批准） | 待验证 | — |

**LongCat、OpenCode Go 等供应商**：

- 一律使用 `vendor_preset = custom` 接入，**不内置**模型 ID、价格、Base URL、路径或能力。
- 必须逐项验证：对话路径、`/models` 是否存在、SSE 是否可用、usage 是否返回、输出上限字段是 `max_tokens` 还是 `max_completion_tokens`。
- 任何一项无法确认时，按“不支持”处理：不流式、不探测、按本地估算计费、手动填写模型参数。
- V1 默认使用 `Authorization: Bearer <key>`。若供应商需要其它鉴权方式，只能通过 `extra_headers` 补充，**不能移除或覆盖 Authorization**；接入前必须验证，验证失败则不支持。
- Responses API 不属于 `openai_chat` 协议，V1 **不实现**。

---

## 3. 请求规范

### 3.1 端点与头部

| 项 | 规定 |
|---|---|
| 方法与路径 | `POST {baseUrl}{chat_completions_path}`，路径来自 `providers.chat_completions_path`，默认 `/chat/completions` |
| 头部 | `Authorization: Bearer <apiKey>`；`Content-Type: application/json`；流式时加 `Accept: text/event-stream` |
| 额外头部 | 来自 `providers.extra_headers_json`。**禁止覆盖 Authorization、Content-Type、Accept**，运行时校验，违规则拒绝保存 |
| 超时 | 由第 5 节的首包、空闲、总超时控制，不使用 `fetch` 默认超时 |
| 客户端 | `import { fetch } from 'expo/fetch'`，始终显式导入，不依赖全局 fetch |

### 3.2 请求体字段

| 字段 | 来源 | 规则 |
|---|---|---|
| `model` | `models.api_model_id` | 原样发送。**禁止发送 display_name** |
| `messages` | 第 9 节的上下文拼装结果 | 数组，角色为 system / user / assistant，content 为字符串 |
| `stream` | 能力与调用方式 | 流式为 `true`；`supports_stream = 0` 时为 `false` 并模拟单次增量 |
| `stream_options` | 能力 | 仅当 `stream = true` 且 `supports_stream_usage = 1` 时发送 `{"include_usage": true}` |
| `max_tokens` 或 `max_completion_tokens` | `maxOutputTokens`（由门禁决定） | **必须显式发送**。字段名由 `max_tokens_field` 决定。`omit` 时不发送，仅用于服务商文档确认其默认值可接受的情况 |
| `temperature` | `chat.temperature` | 仅当 `supports_temperature = 1` 且 `thinking_mode ≠ enabled` 时发送 |
| `thinking` | `models.thinking_mode` | `omit` 不发送；`enabled` 发送 `{"type":"enabled"}`；`disabled` 发送 `{"type":"disabled"}`。**仅 `vendor_preset = deepseek` 时发送** |
| `reasoning_effort` | — | V1 不发送，使用服务商默认值（high） |
| `tools`、`response_format` | — | V1 不发送 |

### 3.3 请求示例（不含密钥）

```json
{
  "model": "deepseek-flash",
  "messages": [
    { "role": "system", "content": "你是 JarvisAI，一个安静、可靠、简洁的个人助手。" },
    { "role": "user", "content": "你好" }
  ],
  "stream": true,
  "stream_options": { "include_usage": true },
  "max_tokens": 2048,
  "temperature": 0.7,
  "thinking": { "type": "disabled" }
}
```

注意：示例中的 `temperature` 只有在 `thinking` 为 `disabled` 时才会生效，与官方文档一致【已核实】。

---

## 4. 响应解析规范

### 4.1 非流式（`stream = false`）

| 字段 | 解析规则 |
|---|---|
| 内容 | `choices[0].message.content`，为 null 时视为空串 |
| 结束原因 | `choices[0].finish_reason`，按第 4.3 节映射 |
| 用量 | `usage.prompt_tokens`、`usage.completion_tokens`；`cachedInputTokens` 取 `prompt_cache_hit_tokens`，缺失时取 `prompt_tokens_details.cached_tokens`，再缺失为 0 |
| 无 usage | `usage.source = 'estimated'`，按第 9.1 节估算 |

### 4.2 流式（SSE，`stream = true`）

**读取方式**：`const reader = response.body.getReader()`；使用 `TextDecoder`（`stream: true`）解码；按 `\n` 切行，兼容 `\r\n`；半行保留在缓冲区。

**行规则**：

| 行内容 | 处理 |
|---|---|
| 空行 | 忽略（SSE 事件分隔） |
| 以 `:` 开头 | 忽略（注释或心跳） |
| `data: [DONE]` | 流结束标记。若尚未收到 finish_reason，则状态为 success，finishReason 为 unknown |
| `data: {json}` | 解析 JSON。解析失败时计入 `parseErrors`，连续 3 次失败则返回 `MALFORMED_RESPONSE`；单次失败忽略 |
| 其它前缀 | 忽略 |

**JSON 块规则**：

| 字段 | 处理 |
|---|---|
| `choices[0].delta.content` | 非空字符串时追加到结果并调用 `onDelta` |
| `choices[0].delta.reasoning_content` | 忽略 |
| `choices[0].finish_reason` | 非空时记录，映射见第 4.3 节 |
| `usage` | 出现在任意块（通常是最后一个）时记录为 provider 用量。DeepSeek 的 usage 在最后一个内容块中【已核实】 |

**流异常结束**：流在未收到 `[DONE]` 与 finish_reason 的情况下关闭，视为 `NETWORK_ERROR`（连接中断），保留已收到的内容，状态为 failed，`chargePolicy = reserved`。

### 4.3 finish_reason 映射

| 服务商值 | FinishReason | 请求状态 | 界面提示 |
|---|---|---|---|
| stop | stop | success | 无 |
| length | length | success | “已达到输出上限，回答可能不完整” |
| content_filter | content_filter | success | “内容被服务商过滤” |
| tool_calls | unknown | failed，`MALFORMED_RESPONSE` | V1 不发送 tools，出现即视为异常 |
| insufficient_system_resource | unknown | failed，`SERVER_ERROR` | “服务商资源不足，请稍后重试” |
| aborted | aborted | aborted | 无 |
| 缺失或其它 | unknown | 有内容则 success，无内容则 failed | 无 |

---

## 5. 超时、中止与重试

### 5.1 超时

| 超时 | 来源 | 默认值 | 触发后的错误码 | 说明 |
|---|---|---|---|---|
| 首包超时 | `models.first_token_timeout_ms` | 60 秒 | `TIMEOUT_FIRST_TOKEN` | 从发送请求到收到第一个非空增量 |
| 空闲超时 | `models.idle_timeout_ms` | 45 秒 | `TIMEOUT_IDLE` | 每收到一个字节重置计时器 |
| 总超时 | 常量 `TOTAL_TIMEOUT_MS = 600000` | 10 分钟 | `TIMEOUT_TOTAL` | 硬上限，防止无限等待 |

推理模型首包可能较慢。建议在 `thinking_mode = enabled` 时把首包超时设为 120 秒，具体值由用户调整，**待真机验证**。

### 5.2 中止（用户停止）

| 步骤 | 动作 |
|---|---|
| 1 | 用户点击停止，调用 `AbortController.abort()` |
| 2 | 读取循环退出，调用 `reader.cancel()` |
| 3 | 返回 `status = aborted`，`error.code = ABORTED`，`content` 为已收到的全部文本 |
| 4 | 助手消息更新为 `stopped`，保留内容 |
| 5 | 结算：有 usage 按 usage；无 usage 按 `chargePolicy = reserved` 计入预留额（保守，见 06 第 8 节） |

**性能目标**：从点击停止到 `reader.cancel()` 完成不超过 200 毫秒（PROJECT 验收项）。该指标在 P3 真机测试中打点验证。

### 5.3 重试与流水规则

**V1 决策：不自动重试任何请求。**

原因：JavaScript 的 `fetch` 异常无法可靠区分“请求尚未发出”和“请求已发出但响应丢失”。后者可能已被服务商处理并计费；如果自动重发，而本地只记一次，会出现“本地费用少于可能实际费用”的情况。V1 无法可靠区分，因此统一不自动重试。

| 规则 | 说明 |
|---|---|
| 自动重试 | **禁止**。网络错误、超时、5xx、429、解析错误、流中断都不自动重发 |
| 网络错误处理 | `NETWORK_ERROR`，`retryable = false`，`chargePolicy = reserved`，界面提供“手动重试”按钮 |
| 用户手动重试 | 视为**新请求**：重新路由、重新门禁、新预留、新流水。`attempt_no = 1` |
| 流水记录 | **一次用户请求 = 一条流水**（成功、失败、中止、中断各一条）；不得把多次尝试合并成一条 |
| `attempt_no` | V1 恒为 1。未来若实现协议级重试，每次尝试必须单独一行、单独计费，且预留必须覆盖全部尝试 |
| 禁止 | 无限重试；因失败把 `fast` 换成 `pro` 或 `reasoning`；静默降级到其它模型重试；复用旧预留做第二次请求 |

**与 PROJECT 的关系**：PROJECT 已明确“网络错误不自动重试，用户手动重试视为新请求”，本规格与其一致。未来若要引入自动重试，必须先解决“请求是否已发送”的可靠判定或使用服务商幂等键（**待验证**），并重新审查本表。

**SQL 注释同步**：`api_usage_logs` 的注释明确“每次尝试一行；V1 一次请求 = 一次尝试 = 一行流水”。

---

## 6. 模型列表探测（`GET {baseUrl}{models_path}`）

| 项 | 规定 |
|---|---|
| 触发 | 用户在“服务商”页点击“获取模型列表” |
| 解析 | `data[]`：`id` → `apiModelId`；`name` → `name`；`context_window` → `contextWindowTokens`；`max_output_tokens` → `maxOutputTokens`；`effort.supported_levels` → `supportedEffortLevels`。字段缺失时为 null |
| 入库 | 用户勾选后创建 `models` 行：`id_source = probed`；`context_window_tokens`、`max_output_tokens` 有值时 `params_source = probed`，否则 `manual` |
| 默认值 | 新建模型 `enabled = 0`、`role_tag = NULL`、`thinking_mode = disabled`（DeepSeek 默认开启思考模式，显式关闭以避免意外输出费用）。**启用前必须录入价格**，并由用户选择角色 |
| 输出上限 | `max_output_tokens` 是**硬上限**，不是每次请求的实际值。实际值取 `chat.default_max_output_tokens`，再受模型硬上限与上下文余量截断（见 06 第 6.1 节） |
| 失败 | `supports_models_endpoint = 0` 或返回 404 时，提示用户手动录入 `api_model_id` |
| 费用 | **待验证**：官方文档未说明模型列表接口是否计费。预期不消耗 token |

---

## 7. 模型路由

### 7.1 模式

| 模式 | 行为 | 失败时 |
|---|---|---|
| manual | 使用会话当前选择的模型 | 返回 `failed`，**不替换** |
| auto | 按任务类型选择角色，并受价格上限约束 | 返回 `failed`，附原因 |

### 7.2 任务分类（纯函数 `classifyTask`，按顺序匹配，首个命中即返回）

| 顺序 | 规则（正则，不区分大小写） | 结果 |
|---|---|---|
| 1 | 包含三个反引号（代码围栏），或匹配 `报错|堆栈|异常|traceback|stack ?trace|exception`，或匹配 `function\s|class\s|import\s.+\sfrom` | `code_review` |
| 2 | 匹配 `评估|权衡|利弊|选型|架构|方案对比|优缺点` | `evaluation` |
| 3 | 匹配 `证明|推导|为什么|原理|推理|逻辑` | `reasoning` |
| 4 | 长度 > 3000 字符 | `long_text` |
| 5 | 长度 > 200 字符 | `qa` |
| 6 | 其它 | `chat` |

分类规则是 V1 的起点，**需要用 50 条以上真实样本测试（P3 验收，待验证）**。

### 7.3 角色候选顺序（常量 `TASK_ROLE_ORDER`）

| taskKind | 候选角色（依次尝试） |
|---|---|
| chat | fast → pro |
| qa | fast → pro |
| long_text | pro → fast |
| reasoning | reasoning → pro |
| code_review | review → reasoning → pro |
| evaluation | reasoning → review → pro |

### 7.4 自动模式的决策流程（`resolveRoute`，纯函数）

```
输入：RouteInput

1. mode = manual
     取 manualModelId 对应的候选
     若 enabled、providerEnabled、hasCredentials、basePriceCny != null 全部满足 → selected（reason = manual）
     否则 → failed（code 依次为 MODEL_DISABLED / PROVIDER_DISABLED / KEY_MISSING / PRICE_NOT_FOUND）
     结束

2. mode = auto
   2.1 defaultModelId 为空 → failed（NO_DEFAULT_MODEL）
   2.2 默认模型必须 enabled、providerEnabled、hasCredentials 且 basePriceCny 非空；
       否则 → failed（MODEL_DISABLED / PROVIDER_DISABLED / KEY_MISSING / PRICE_NOT_FOUND）
   2.3 ceiling = 默认模型的 basePriceCny
       说明：basePriceCny 取该模型所有时段（peak / off_peak / all_day）的最高基准价，
       保证任何时段都不会自动选择比默认模型更贵的模型
   2.4 roles = TASK_ROLE_ORDER[taskKind]
   2.5 对每个 role 依次：
         pool = candidates 中同时满足：
                 roleTag == role
                 enabled、providerEnabled、hasCredentials
                 basePriceCny != null 且 basePriceCny ≤ ceiling
                 若 budgetLevel ≥ restrict，且 role ∈ {reasoning, review}，则排除（记为 excluded: BUDGET_RESTRICTED）
         若 pool 非空 → 取 basePriceCny 最小者，进入 2.6
   2.6 selected（reason = auto，taskKind）
         suggestedUpgradeModelId：
           若 suggestUpgrade 为真，且 taskKind ∈ {code_review, evaluation, reasoning}，
           且选中模型的 role 不属于 {reasoning, review}，
           则在不受 ceiling 限制的候选中找 role ∈ {reasoning, review} 且可用的最便宜模型
   2.7 所有角色都没有候选：
         若 excluded 中存在因预算限制被排除的记录，且没有其它候选 → failed（ROUTE_RESTRICTED）
         否则 → failed（ROUTE_NO_CANDIDATE），excluded 列出原因
```

**禁止**：自动选择比默认模型更贵的模型；失败后自动换模型；把 `fast` 升级为 `reasoning` 作为失败回退。

### 7.5 结果处理

| 结果 | 界面行为 |
|---|---|
| selected | 助手消息记录 `model_id` 与 `route_reason`。若有 `suggestedUpgradeModelId`，在回复上方显示可点击的提示条：“此任务建议改用 X（基准价约为当前的 N 倍），点击切换”。**不自动切换** |
| failed | 对话页显示原因与“手动选择模型”按钮，不发送请求 |

---

## 8. 内部服务接口

以下为应用内服务的函数签名。参数与返回值的完整类型见 `contracts/jarvis-contracts.d.ts`。

| 服务 | 函数签名 | 职责 | 所在目录 |
|---|---|---|---|
| ChatService | `sendMessage(input: SendMessageInput): Promise<SendMessageResult>` | 写入用户消息 → 路由 → 门禁 → 流式调用 → 结算 → 更新消息状态 → 触发记忆候选 | `features/chat/sendMessage.ts` |
| ChatService | `regenerate(messageId: Id, signal: AbortSignal): Promise<SendMessageResult>` | 删除指定助手消息后重新请求（重新门禁） | `features/chat/regenerate.ts` |
| ChatService | `stopGeneration(requestKey: string): void` | 调用对应请求的 `AbortController.abort()` | `features/chat/stopGeneration.ts` |
| Router | `resolveRoute(input: RouteInput): RouteDecision` | 纯函数，见第 7 节 | `features/routing/resolveRoute.ts` |
| Router | `classifyTask(text: string): TaskKind` | 纯函数，见第 7.2 节 | `features/routing/classifyTask.ts` |
| PriceService | `resolvePriceSnapshot(modelId: Id, provider: ProviderConfig, nowMs: EpochMs): Promise<PriceSnapshot \| null>` | 按峰谷规则取价，无价返回 null | `features/models/priceService.ts` |
| PriceService | `maxBandBasePriceCny(modelId: Id, nowMs: EpochMs): Promise<number \| null>` | 取所有时段中最高的基准价，用于路由比较 | `features/models/priceService.ts` |
| PriceService | `maxBandRates(modelId: Id, nowMs: EpochMs): Promise<ReservationRates \| null>` | 取所有时段中最高的输入与输出单价，用于预留金额 | `features/models/priceService.ts` |
| BudgetGate | `authorize(input: AuthorizeInput): Promise<AuthorizeDecision>` | 预算门禁，见 06 第 6 节 | `features/budget/gate.ts` |
| BudgetGate | `settle(input: SettleInput): Promise<void>` | 结算，见 06 第 8 节 | `features/budget/settle.ts` |
| BudgetGate | `recoverExpired(nowMs: EpochMs): Promise<number>` | 启动时结算过期预留，返回处理数量 | `features/budget/recovery.ts` |
| BudgetGate | `addManualUsage(input: ManualUsageInput): Promise<Id>` | 手动登记（开发账本或运行账本） | `features/budget/manualLedger.ts` |
| BudgetGate | `voidManualUsage(usageId: Id, nowMs: EpochMs): Promise<void>` | 作废手动登记 | `features/budget/manualLedger.ts` |
| ModelService | `probeModels(providerId: Id, signal: AbortSignal): Promise<ModelListResult>` | 调用 `{baseUrl}{models_path}` | `features/models/probeModels.ts` |
| ModelService | `testConnection(providerId: Id, signal: AbortSignal): Promise<ProviderError \| null>` | 连通性测试，null 表示成功 | `features/models/providerService.ts` |
| SecretStore | `saveApiKey(providerId: Id, apiKey: string): Promise<void>` | 校验格式后写入 SecureStore | `services/secure/apiKeyStore.ts` |
| SecretStore | `readApiKey(providerId: Id): Promise<string \| null>` | 只在请求前读取，结果不得存入状态或日志 | `services/secure/apiKeyStore.ts` |
| SecretStore | `hasApiKey(providerId: Id): Promise<boolean>` | 只返回是否存在 | `services/secure/apiKeyStore.ts` |
| SecretStore | `deleteApiKey(providerId: Id): Promise<void>` | 删除 | `services/secure/apiKeyStore.ts` |
| MemoryService | `extractCandidates(input: { conversationId: Id; messageId: Id; text: string; nowMs: EpochMs }): Promise<number>` | 规则提取并写入候选，返回新增数量 | `features/memory/extract.ts` |
| MemoryService | `retrieveForPrompt(input: { query: string; nowMs: EpochMs }): Promise<RetrievedMemory[]>` | 检索并更新访问计数 | `features/memory/retrieve.ts` |
| BackupService | `exportBackup(options: { encrypt: boolean; passphrase: string \| null }): Promise<string>` | 返回临时文件 URI | `features/backup/exportBackup.ts` |
| BackupService | `importBackup(fileUri: string, passphrase: string \| null): Promise<BackupManifest>` | 校验并恢复 | `features/backup/importBackup.ts` |

**实现约定**：
- 所有服务函数不得抛出未捕获的异常。失败以返回值表达，异常在 `features` 层转换为 `AppErrorCode`。
- 所有需要时间的函数接收 `nowMs` 参数，或从 `services/system/clock.ts` 读取，便于测试注入。
- `readApiKey` 的返回值只允许传给 `CallContext.credentials`，不得赋值给 React 状态。

---

## 9. 上下文拼装与 token 估算

### 9.1 估算函数（`estimateTokens.ts`）

| 名称 | 公式 | 依据 |
|---|---|---|
| 文本估算 | `ceil(cjk × 0.6 + other × 0.3)`，`cjk` 为中日韩字符数，`other` 为其它字符数 | DeepSeek 官方文档：1 个英文字符约 0.3 token，1 个中文字符约 0.6 token【已核实】 |
| 消息估算 | `Σ (文本估算(content) + 4) + 2` | 每条消息的角色与分隔开销 **待校准**（P4 用真实 usage 校准） |
| 预留输入量 | `ceil(消息估算 × 1.2)` | 预留时增加 20% 安全余量 |

**校准**：P4 阶段记录“估算输入”与“服务商返回的输入”的比值，样本不少于 30 条。若系统性偏差超过 ±20%，调整系数（待验证）。

### 9.2 上下文拼装

| 步骤 | 规则 |
|---|---|
| 1 | system 内容 = `chat.system_prompt` + 记忆块（第 9.3 节，受 `memory.inject_max_tokens` 限制） |
| 2 | `inputBudget = min(chat.max_history_tokens, model.context_window_tokens − maxOutputTokens − 512)` |
| 3 | 当前用户消息必须包含。若 `estimate(system + 当前消息)` 超过 `inputBudget`，返回 `CONTEXT_TOO_LONG` |
| 4 | 从最新历史消息往前逐条加入，直到加入下一条会超出 `inputBudget` 为止。**不跳过中间的消息** |
| 5 | 最终顺序：system → 历史（从旧到新）→ 当前用户消息 |
| 6 | 若有消息被截断，界面显示“已省略较早的 N 条消息”。截断不写入数据库 |

### 9.3 记忆注入格式

放在 system 消息中、`chat.system_prompt` 之后：

```
【用户长期记忆（仅供参考，可能过时；与当前问题无关时忽略）】
- [偏好] 回答尽量简洁
- [个人] 住在北京
```

每次注入的条数上限为 `memory.inject_limit`，token 上限为 `memory.inject_max_tokens`。详见 05 第 9 节。

---

## 10. 错误规范化

### 10.1 HTTP 与异常映射

| 来源 | 条件 | ProviderErrorCode | retryable | chargePolicy | 界面动作 |
|---|---|---|---|---|---|
| HTTP 400 | 请求格式错误 | BAD_REQUEST | false | none | 显示服务商消息（脱敏）；提示检查参数 |
| HTTP 401 / 403 | 认证失败 | AUTH_FAILED | false | none | 跳转服务商页，提示更新 Key |
| HTTP 402 | 余额不足 | PAYMENT_REQUIRED | false | none | 提示服务商余额不足，需到服务商平台充值 |
| HTTP 404 | 模型或地址不存在 | NOT_FOUND | false | none | 提示检查 Base URL 与模型 ID |
| HTTP 408 | 请求超时（服务商侧） | SERVER_ERROR | false | reserved | 手动重试 |
| HTTP 422 | 参数错误 | BAD_REQUEST | false | none | 同 400 |
| HTTP 429 | 请求速率或并发超限 | RATE_LIMITED | false | none | 提示稍后手动重试 |
| HTTP 500、502、503、504 | 服务器错误 | SERVER_ERROR | false | reserved | 手动重试 |
| fetch 抛出异常 | 网络错误、DNS、TLS；无法确认请求是否已发送 | NETWORK_ERROR | **false** | reserved | 不自动重试；提示检查网络，提供“手动重试”（新请求） |
| 首包超时 | 第 5.1 节 | TIMEOUT_FIRST_TOKEN | false | reserved | 手动重试 |
| 空闲超时 | 第 5.1 节 | TIMEOUT_IDLE | false | reserved | 保留已收到内容，标记为 error |
| 总超时 | 第 5.1 节 | TIMEOUT_TOTAL | false | reserved | 同上 |
| 用户停止 | 第 5.2 节 | ABORTED | false | reserved（无 usage 时） | 消息标记为 stopped |
| 流中途断开 | 第 4.2 节 | NETWORK_ERROR | false（已有内容，不重试） | reserved | 保留已收到内容，标记为 error |
| JSON 或 SSE 解析失败 | 第 4.2 节 | MALFORMED_RESPONSE | false | reserved | 手动重试 |
| 其它 | — | UNKNOWN | false | reserved | 显示通用错误与错误码 |

**结算策略说明**：`chargePolicy = none` 只用于服务商明确拒绝、确定没有生成内容的情况（400、401、402、403、404、422、429）。其它无 usage 的失败按预留额保守计入，这是有意的选择，代价是可能高估。

### 10.2 错误消息脱敏

| 规则 | 说明 |
|---|---|
| 长度 | 最长 300 字符 |
| 替换 | `sk-[A-Za-z0-9]{8,}` → `sk-***`；`Bearer\s+\S+` → `Bearer ***`；长度 ≥ 32 的十六进制串 → `***` |
| 内容 | 只保留服务商返回的错误摘要，不保留完整响应体、请求头、请求体 |
| 日志 | 只允许记录错误码、HTTP 状态码、耗时、模型显示名，不记录消息正文 |

### 10.3 应用层错误码

| AppErrorCode | 触发 | 用户看到 | 计费 |
|---|---|---|---|
| KEY_MISSING | 调用前未保存 Key | 去设置 Key | 否 |
| PROVIDER_DISABLED / MODEL_DISABLED | 服务商或模型被禁用 | 去启用 | 否 |
| PRICE_NOT_FOUND | 当前时段没有有效价格 | 指明模型，去补价格 | 否 |
| CONTEXT_TOO_LONG | 当前消息超过上下文预算 | 请缩短内容 | 否 |
| NO_DEFAULT_MODEL | 自动模式下未设置默认模型 | 去设置默认模型 | 否 |
| ROUTE_NO_CANDIDATE | 自动模式没有可用候选 | 显示排除原因，提供手动选择 | 否 |
| ROUTE_RESTRICTED | 预算达到 80%，推理与审查模型被限制 | 提供手动选择或临时解除 | 否 |
| BUDGET_CONFIRM_REQUIRED | 预算达到 80% 或 90%，需确认 | 确认弹窗（账本、已用、本次预估最大值） | 否（确认后才预留） |
| BUDGET_EXHAUSTED | 预算达到 100% | 拒绝，显示账本与超出金额 | 否 |
| BUDGET_INSUFFICIENT | 预估超过剩余额度，降低输出上限后仍不足 | 同上，显示差额 | 否 |
| DB_ERROR / MIGRATION_FAILED | 数据库错误 | 进入恢复页 | — |
| BACKUP_INVALID / BACKUP_DECRYPT_FAILED / RESTORE_FAILED | 备份相关 | 显示具体原因（不含路径细节） | — |

---

## 11. 测试用的 Mock 接口

- `MockProvider` 实现 `AIProvider`，按场景脚本返回增量、usage 与错误，不发起网络请求。
- `tools/mock-openai/server.mjs` 提供与 DeepSeek 响应格式一致的本地 HTTP 服务，用于真机和集成测试。场景清单见 09 第 5 节。
- 默认所有自动化测试只使用 Mock。调用真实服务商必须经用户明确批准，并限制 `max_tokens ≤ 32`、预算上限 ≤ 1 元。
