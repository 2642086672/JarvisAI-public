# AI 模型接入与模型路由

> 基线：2026-11-17，HEAD `71311ed`。
> 本文描述 App 侧真实模型调用链路；JME 后端的 LLM 抽取/反思是另一条链路（默认本地、可关闭）。
> 相关：[`SYSTEM-ARCHITECTURE.md`](../../01-架构设计/SYSTEM-ARCHITECTURE.md)、[`MEMORY-SYSTEM.md`](../Memory/MEMORY-SYSTEM.md)、[`API-REFERENCE.md`](../../02-技术规范/API-REFERENCE.md)

---

## 1. 结论速览

| 问题 | 当前答案 |
|---|---|
| 支持什么协议 | 只支持 OpenAI-compatible **Chat Completions**（`POST {base_url}{chat_completions_path}`） |
| 支持 Responses API 吗 | **不支持** |
| 支持哪些厂商 | DeepSeek / OpenAI / 智谱（Zhipu）预设 + 任意 Custom；LongCat、OpenCode Go 等走 Custom |
| 自动路由吗 | **不自动**；只有“会话指定模型 → 默认模型 → 默认 Provider 首个启用模型” |
| 会按任务类型选模型吗 | **不会**；`role_tag` 存在但未参与自动选择 |
| 会向低价降级吗 | 目前没有自动降级；预算不足直接拒绝 |
| 会调用工具吗 | **不会**；请求不声明 tools，不解析 tool_calls |
| 流式吗 | 是；SSE，优先 `expo/fetch`，不可用时退回全局 fetch |
| 重试吗 | **不自动重试**；用户手动重试 = 新请求、新预留、新流水 |
| 价格从哪来 | App 本地 `model_prices` 表；预设/同步价格必须标来源；未知不按 0 |
| Key 在哪 | iOS Keychain（SecureStore）；不进入 SQLite/日志 |

---

## 2. 调用拓扑

```mermaid
flowchart LR
  UI["ChatScreen"] --> CS["chatStore"]
  CS --> CE["RealChatEngine"]
  CE --> MS["modelSelection.ts\n解析 Provider/Model/Price/FX"]
  CE --> KS["SecureKeyStore\nKeychain"]
  CE --> BG["BudgetGuard\n20 元预算"]
  CE --> CB["contextBuilder\nsystem + 历史裁剪"]
  CE --> PB["personaPromptBuilder\n安全规则 + Persona + 记忆"]
  CE --> AD["OpenAICompatibleAdapter"]
  AD -->|"HTTPS SSE"| P["模型服务商"]
  AD --> SSE["sseParser"]
  SSE --> CE
```

**App 不经过 JME 发聊天请求。** JME 只参与可选的记忆检索/提取。

---

## 3. Provider 协议与配置

### 3.1 Provider 字段（App `providers` 表）

| 字段 | 说明 |
|---|---|
| `id` / `name` | 本地 ID / 显示名 |
| `vendor_preset` | `deepseek` / `openai` / `zhipu` / `custom` |
| `protocol` | 只有 `openai_chat` |
| `base_url` | 必须 `http://` 或 `https://`；HTTP 需 `allow_insecure_http` |
| `chat_completions_path` | 默认 `/chat/completions`；必须以 `/` 开头 |
| `models_path` | 默认 `/models`；可关闭 |
| `enabled` | 是否参与选择 |
| `service_type` | `subscription` / `pay_as_you_go` / `custom`（产品计费分类，不是协议） |
| `preset_key` | 目录预设 key；Custom 为空 |
| `supports_stream` / `supports_usage` / `supports_stream_usage` / `supports_models_endpoint` | 能力开关，逐项配置，不假定兼容 |
| `health_*` | 最近连接测试状态/延迟/错误码 |

### 3.2 模型字段（App `models` 表）

| 字段 | 说明 |
|---|---|
| `api_model_id` | 真正发给服务商的模型 ID |
| `display_name` | 仅 UI |
| `role_tag` | `fast` / `pro` / `reasoning` / `review`；当前不参与自动路由 |
| `enabled` | 是否可选 |
| `context_window_tokens` / `max_output_tokens` | 上下文裁剪与请求 |
| `max_tokens_field` | `max_tokens` / `max_completion_tokens` / `omit` |
| `thinking_mode` / `reasoning_options` | 思考模式能力提示 |
| `supports_temperature` | 是否发送 temperature |
| `supports_images` / `supports_tools` | 能力元数据；**不代表已实现图像/工具调用** |
| `is_user_modified` | 用户改过的字段不被元数据同步覆盖 |
| `metadata_*` / `context_status` / `reasoning_status` | 元数据来源与可信状态 |
| `first_reply_delay_ms` / `idle_timeout_ms` | 模型级超时字段；当前聊天主要使用总超时（见 §6） |

### 3.3 预设与目录

- `src/services/providers/providerCatalog.ts`：DeepSeek、OpenAI、智谱、自定义等预设；模型别名、上下文、最大输出、能力、参考价格。
- `verification: 'official_compatible'` 只表示官方文档提供 OpenAI 兼容接口，**不代表本机已验证**。
- `lastVerifiedAt` 初始为 null；UI 必须提示“以官方文档为准”。
- 未核实厂商标 `unverified`，不预填端点/模型。
- 预设只是填表；保存后就是用户配置，可改可删。

### 3.4 模型列表探测

- `providerModelFetcher.ts`：调用 `{base_url}{models_path}`，解析模型列表。
- 只对支持 `/models` 的 Provider 使用；失败不阻断手填。
- 不把探测结果当成价格来源；价格仍要单独录入/同步。

### 3.5 models.dev 元数据同步

- `modelsDevSource.ts` / `modelMetadataService.ts`。
- 数据源没有声明货币，数值按“每百万 token / USD”解释，价格标 `third_party`，必须存在有效汇率。
- 不做 display_name 匹配；只用 Provider 映射 + API Model ID（含 canonical 后缀回退）。
- 缺失价格保持 null，绝不按 0。
- 用户手工修改过的模型（`is_user_modified=1`）不会被同步覆盖。

---

## 4. 模型选择与“路由”

### 4.1 当前算法

`resolveChatSelection()` 的优先级：

1. 会话指定 `preferredModelId`（且模型 enabled、Provider enabled）。
2. `app_settings.route.default_model_id`。
3. `app_settings.provider.default_id` 对应 Provider 的首个启用模型。
4. 任意启用 Provider 的首个启用模型。
5. 都没有 → `no_provider` / `no_model`。

价格单独读取 `getActivePrice(model.id)`；USD 还读 `getUsdCnyRate()`。

### 4.2 没有的东西

- 没有按任务类型（代码/写作/总结）自动选模型。
- 没有“默认模型价格上限、只降级不升价”的自动路由实现；该规则只存在于 V1.0 规格。
- 没有失败后自动换模型。
- 没有 `role_tag` 路由。
- `route.mode` / `route.suggest_upgrade` 是 v1 种子设置，但当前没有 UI/逻辑消费。

> 因此，准确说法是“**手动/默认模型选择**”，不是“模型路由系统”。`[事实]`

### 4.3 预检四项硬门槛

`RealChatEngine.preflight()`：

1. 解析到 Provider + Model。
2. `SecureStore` 有 API Key。
3. 模型有价格（`price !== null`；全 0 价格在 `reserve` 也会被拒）。
4. USD 价格有有效汇率。
5. 预算未耗尽。

任一失败 → 不创建请求、不写流水。错误会带 `no_provider` / `no_model` / `no_api_key` / `price_missing` / `fx_missing` / `budget`。

---

## 5. 请求构造

### 5.1 消息

- 只发送 `user` / `assistant`，跳过 `streaming` 与空内容。
- 系统提示在最前。
- 从最新历史往回取，直到输入预算耗尽；输出预留 `maxOutputTokens`（至少 256，最多上下文一半）。
- 估算：CJK 1 字≈1 token；其他 3.2 字符≈1 token；取较大值 ×1.1。

### 5.2 System prompt 顺序

`buildPersonaSystemPrompt()`：

1. 系统安全规则（不得虚构、不得伪造工具结果、不得泄露密钥等）。
2. 工具与外部操作授权规则（当前没有工具，但提示词先立规则）。
3. `app_settings.chat.system_prompt` 基础指令。
4. 当前 Persona（名称、简介、性格、风格、主动程度、称呼、自定义指令）。
5. JME 长期记忆上下文（若有）。

Persona 自定义指令明确不能覆盖安全规则/工具授权/基础指令。

### 5.3 请求字段

- `model`: `api_model_id`
- `messages`: system + 历史
- `stream: true`
- `max_tokens` 或 `max_completion_tokens`（按模型配置）
- `temperature`：仅 `supports_temperature` 时发送
- 不发送 `tools` / `tool_choice`

### 5.4 特殊头

- `Authorization: Bearer <key>`：请求前本地拼装，不进日志/错误。
- `User-Agent: JarvisAI/0.1`：产品标识，不冒充 OpenCode 官方客户端。
- `x-opencode-session: <conversationId>`：仅 OpenCode Go 预设使用，值来自持久化 Conversation ID；其他 Provider 不发。
- CORS 与自定义头：Provider 配置的 `extra_headers_json` 可注入，但会话头在 extraHeaders 之后写入，避免被覆盖。

---

## 6. 流式、超时、错误

### 6.1 流式

- SSE 解析 `data:` 行，拼接 delta。
- 优先 `expo/fetch`（Expo SDK 52+，ReadableStream），否则全局 fetch 整体读取后解析（实时性下降）。
- 每收到 delta 更新 UI；`onDelta` 累积内容。
- 停止生成：`AbortController`，保留已生成内容，消息标 `stopped`。

### 6.2 超时

- `RealChatEngine` 默认 `DEFAULT_STREAM_TIMEOUT_MS = 120_000`（总超时）。
- Adapter 用 `setTimeout` + `AbortController` 实现总超时；超时归 `timeout`。
- 模型表有 `first_reply_delay_ms`（默认 60000）与 `idle_timeout_ms`（默认 45000）字段，但**当前聊天引擎主要使用总超时**；首包/空闲超时是否真正接入需在代码层继续核实，标 `[待核实]`。
- 不自动重试；用户手动重试 = 新请求。

### 6.3 错误分类

`ProviderRequestError.phase`：`invalid` / `network` / `timeout` / `aborted` / `http` / `parse`。

ChatEngine 映射为：`http` / `network` / `timeout` / `aborted` / `stream_parse` / `internal`，并保留 `httpStatus` / `providerCode`。

UI 有 13 种 phase 中文标签；错误消息不包含 Key、Authorization、原始响应体。

### 6.4 重试策略

- **V1 不自动重试**。
- 网络错误无法可靠判断请求是否已发出，因此按预留额保守结算。
- 手动重试是新请求：新预留、新流水、`attempt_no` 仍为 1。

---

## 7. usage、结算与成本

### 7.1 usage 归一化

- `prompt_tokens` → `inputTokens`
- `completion_tokens` → `outputTokens`
- `prompt_tokens_details.cached_tokens` → `cachedInputTokens`
- `completion_tokens_details.reasoning_tokens` → `reasoningTokens`

缺失时：`usage=null`，按本地估算（输入用上下文估算、输出用生成字符估算），`usageSource='estimated'`。

### 7.2 预算流程

1. 请求前 `reserve`：按“零缓存命中 + 最大输出”估算上限，写 `budget_reservations`。
2. 请求后 `settle`：删除预留，写 `api_usage_logs`；成功/失败/取消都结算。
3. 预留 TTL 过期：启动/回前台 `recoverExpiredReservations`，按预留上限入账 `usage_source='reserved'`，不静默归零。

### 7.3 金额公式

- 单价单位：原币种 / 百万 token。
- 金额：micro-CNY 整数（1 元 = 1,000,000）。
- 输入：`(input - cached) * inputPrice + cached * cacheHitPrice`；缓存价缺失时按输入价，宁高估不低估。
- 输出：`output * outputPrice`。
- USD：`ceil(originalMicro * fxRate)`；汇率缺失抛错，不按 0。
- 预留：输入估算 + 最大输出全额。

### 7.4 20 元测试预算

- `TEST_BUDGET_TOTAL_MICRO_CNY = 20_000_000`（20 CNY）。
- 阈值：50% / 80% / 90% / 100%。
- 100% 硬停，不可解除。
- 所有 Provider 共用；切换 Provider 不能绕过。
- 内部串行队列，账本写入并发为 1。

> 注意：V1.0 规格原设计是 dev 200 元 + runtime 100 元/月；当前实际真实请求使用 20 元 dev 一次性预算。runtime 月度账本表存在但未启用。成本页不展示。`[事实]`

---

## 8. 缓存与 Prompt 结构（已知审计结论）

`JARVIS-CACHE-AUDIT-01`（2026-11-16）对上游网关的缓存命中率做了审计，关键结论：

- 当前架构中，**App 直连 Provider**；没有自有网关参与 Prompt 构造（该审计对象是另一个网关/客户端链路，需区分）。
- 缓存命中依赖上游实现；客户端 Prompt 结构会影响命中（system 首行动态内容、动态时间/UUID、tools 排序等）。
- 可优化项包括：把模型名/动态时间移出 system 前缀、稳定 tools 定义、透传 `prompt_cache_key`、长会话分段/Responses API 等。
- 这些是**审计建议，未在本仓库实施**。

> 不要把缓存审计里的“网关”当成 JarvisAI 的 JME；两者不是同一组件。`[报告]`

---

## 9. JME 后端的 LLM 调用（另一条链路）

JME 的抽取/反思可配置 LLM：

| 项 | 事实 |
|---|---|
| 默认 | 未配置 `JME_LLM_BASE_URL` / `JME_LLM_MODEL` → 本地确定性引擎 |
| Provider | `app/services/llm/openai_compatible.py`（httpx） |
| 预算 | `app/services/llm/budget.py`，`system_settings.llm.spent_cny`，30 天滚动；`JME_LLM_BUDGET_CNY` 默认 0（无限） |
| 反思 | `ReflectionEngine`，无 Provider 时本地；有 Provider 时调用，失败回退本地 |
| 数据外发 | 只有配置了 Provider 才会把选中的记忆文本发给模型；默认不出本机 |
| 当前生产 | 后端未配置 LLM Key，`llm_budget_cny=0.0`；实际抽取为 local |

> JME 的 LLM 预算是**另一套账**，不等同 App 的 20 元预算；两套口径尚未统一（见 `KNOWN-ISSUES.md`）。

---

## 10. 端点与能力矩阵

| 能力 | 状态 | 说明 |
|---|---|---|
| Chat Completions 非流式 | ✅ | 连接测试使用 |
| Chat Completions 流式 | ✅ | 聊天使用 |
| `/models` 探测 | ✅ | 可选 |
| usage 解析 | ✅ | 缺失则估算 |
| 图像输入 | ❌ | 有 `supports_images` 元数据，但消息只发文本 |
| 工具调用 | ❌ | 无 tools / tool_calls |
| Responses API | ❌ | 明确不支持 |
| 自动路由 | ❌ | 只有手动/默认 |
| 自动重试 | ❌ | 明确不做 |
| 多模型并发 | ❌ | 预算串行；聊天 `isGenerating` 防并发 |
| 跨 Provider 故障转移 | ❌ | 不自动切换 |

---

## 11. 已知风险

1. **价格依赖用户录入/第三方同步**：价格缺失会阻止请求；错误价格会导致预算不准。
2. **USD 汇率无 UI**：seed 7.2，变化需改库；这是实际可用性缺口。
3. **没有自动路由/降级**：用户需自己选便宜模型；预算不足直接拒绝。
4. **缓存不可控**：命中率取决于上游；本仓库没有网关层优化。
5. **真实断网/超时未在真机重测**：自动化只模拟 phase。
6. **两套成本账未统一**：App 20 元 vs JME LLM 预算 vs JMR-06 日/月策略。
7. **模型元数据可能过时**：预设/第三方来源不代表本机验证。

---

*模型接入事实以 `src/services/ai/*`、`src/services/providers/*`、`src/services/budget/*` 为准。*
