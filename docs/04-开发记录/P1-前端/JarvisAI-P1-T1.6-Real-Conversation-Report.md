# JarvisAI P1 — T1.6 真实 AI 对话系统报告

> 执行时间：2026-11-10 +08:00
> 项目目录：`D:\JarvisAI`
> 开发基线：`bb6c72a`（T1.4 提交）＋未提交的 T1.5 工作区（全部保留）
> 最终状态：**代码与自动化测试完成；真实 API 联调与 iPhone 真机验收待用户执行**
>
> 本轮真实 API 调用：**0 次**（全部走 mock adapter / mock fetch）。全局预算消耗：**¥0.0000 / ¥20.0000**。

---

## 1. 交付范围与结果

### T1.6.1 Provider 与聊天接通 — 完成

- 聊天发送前解析模型：会话 `model_id` → 默认模型（`route.default_model_id`）→ 默认 Provider 的首个启用模型 → 任意启用 Provider 的首个启用模型。
- 顶部常驻模型条：`Provider · 模型 · 点击切换`；未配置时显示“未配置模型 · 点击配置 Provider”。
- 模型选择页 `/model-picker`：列出所有启用 Provider 的启用模型、API Model ID、价格、默认标记；选择后写入会话 `model_id` 并同步默认模型。
- 失败前置分类返回：`no_provider / no_model / no_api_key / price_missing / budget`，UI 弹窗附“去配置”直达 `/providers`。
- 发送前预检不通过时**不会**创建会话、不会写入用户消息。

### T1.6.2 真实流式对话 — 完成

- `OpenAICompatibleAdapter.streamChatCompletion`：`stream: true` 的 Chat Completions，SSE 逐块解析（delta / finish_reason / usage / [DONE]）。
- 运行时优先 `expo/fetch`（ReadableStream 可增量读）；环境不支持时整体读取后解析（实时性下降，功能不中断）。
- delta 实时写入消息气泡；`停止生成`= AbortController 取消，已输出内容保留，状态 `stopped`。
- 超时（默认 120s）与网络中断映射为 `timeout` / `network` 并在聊天页 Banner 显示，不自动重试。

### T1.6.3 对话上下文 — 完成

- `buildChatContext`：system prompt 在最前；按 `created_at, seq` 顺序发送 user/assistant；跳过空内容与 streaming 占位，本轮未完成的 assistant 不会被发送。
- 依据 `context_window_tokens` 与 `max_output_tokens` 从最旧的开始截断，至少保留最后一条消息。
- 多轮对话验证：第二次请求的 messages 包含第一轮的 user 与 assistant 内容。

### T1.6.4 真实 Token 与费用结算 — 完成

- 复用 T1.5 BudgetGuard：先预留（上限估算），完成后按官方 usage 结算；usage 缺失按内容/上下文估算并标记 `estimated`。
- 流水写入：provider / model / api_model_id / conversation_id / message_id / 请求 ID / 输入 / 输出 / 缓存 / Reasoning Token / 价格快照 / 币种 / 成本 / 状态 / usage 来源。
- 预算耗尽在发送前即拒绝；换 Provider 无法绕过（同一账本）。停止/失败/超时同样结算，不产生零成本记录。

### T1.6.5 聊天交互 — 完成

发送、流式展示、停止、重新生成（新请求+新预留）、删除会话、新建会话、切换历史会话、重启恢复均由既有 Store/Repository 承载；`hydrate` 后自动刷新模型标签。UI 保持既有风格，仅替换顶部“本地模拟”状态条与相关文案。

### T1.6.6 错误处理 — 完成

| 场景 | 处理 |
|---|---|
| Provider 未配置 | 发送拒绝 + 弹窗“去配置” |
| API Key 缺失 | 同上（指向 Provider 编辑页） |
| 401 | 消息 `error`，Banner 提示鉴权失败，流水 failed |
| 402 | Banner 提示供应商余额不足 |
| 429 | Banner 提示限流，可手动重试（新预留） |
| 500 | Banner 提示供应商服务异常 |
| 网络断开 | phase=network |
| 请求超时 | phase=timeout |
| 用户停止 | status=stopped，流水 aborted 且估算结算 |
| SSE 格式异常 | phase=stream_parse（解析器丢弃坏行不中断） |
| usage 缺失 | usage_source=estimated，输出 token 由内容估算 |
| 预算不足 | 发送前拒绝，不创建消息 |

---

## 2. 主要新增 / 修改文件

### 新增

| 文件 | 职责 |
|---|---|
| `src/services/ai/chatEngine.ts` | RealChatEngine：选择→校验→预留→流式→结算→错误映射 |
| `src/services/ai/chatEngineProvider.ts` | 引擎单例（expo/fetch + SecureStore + 预算 + Provider 仓储） |
| `src/services/ai/contextBuilder.ts` | 上下文构建 / token 估算 / 历史截断 |
| `src/services/ai/modelSelection.ts` | 会话模型/默认模型/回退解析 |
| `src/services/providers/streamFetch.ts` | expo/fetch 流式实现选择与测试注入 |
| `src/features/chat/ModelPickerScreen.tsx` | 模型选择页 |
| `app/model-picker.tsx` | 路由 |
| `tests/unit/helpers/fakeChatEngine.ts` | 测试用流式引擎 |
| `tests/unit/contextBuilder.test.ts` | 上下文与截断 |
| `tests/unit/adapterStreaming.test.ts` | SSE 流式适配（ReadableStream/整读/429/取消/密钥不泄漏） |
| `tests/unit/realChatEngine.test.ts` | 引擎全链路（结算/失败/取消/预算/预留观察） |
| `tests/db/chatRealFlow.test.js` | Store→引擎→SQLite（流式落库/重试/预算拒绝/模型持久化/多轮/停止） |
| `tests/unit/modelPicker.test.tsx` | 选择页渲染与选择动作 |

### 修改

| 文件 | 内容 |
|---|---|
| `src/services/providers/openAICompatibleAdapter.ts` | 新增 `streamChatCompletion`；可注入 fetch；Authorization 头构造保持防泄漏 |
| `src/services/budget/budgetGuard.ts` | 预留/结算支持 `conversationId` / `messageId` |
| `src/services/budget/sqliteBudgetLedger.ts` | 预留与流水的会话/消息列改为真实绑定（此前 NULL） |
| `src/types/chat.ts` | `Conversation.modelId`、`ChatMessage.errorCode`、失败原因枚举 |
| `src/services/repositories/sqliteChatRepository.ts` | 读写 `model_id` / `error_code` |
| `src/services/repositories/contracts.ts` | Provider 仓储新增默认模型 / system prompt / temperature |
| `src/services/repositories/sqliteProviderRepository.ts` | 上述实现（app_settings 读写） |
| `src/stores/chatStore.ts` | 真实引擎接入：async send、流式 delta、停止、重试、错误状态、模型选择、selection 刷新 |
| `src/stores/providerStore.ts` | `defaultModelId` 状态与 `setDefaultModel` |
| `src/features/chat/ChatScreen.tsx` | 模型条、发送预检弹窗、失败 Banner、文案 |
| `src/components/chat/ChatHeader.tsx` / `WelcomeState.tsx` | 运行态标签改为真实模型 |
| `app/(tabs)/settings.tsx` | 运行模式/存储说明/阶段号更新；模型入口指向选择页 |
| `app/models/index.tsx` | 占位骨架替换为真实服务商/模型入口 |
| 既有测试 | `chatStore` / `chatScreen` / `chatPersistence` 适配真实引擎与 async 发送；`database.test` 会话补 `modelId` |

未改动 T1.4 SQLite 结构语义（v3 已是最终 schema），未新增依赖，未提交 Git。

---

## 3. 数据库与账本

- 无新迁移；`conversations.model_id`（v1 已有）首次投入使用；`messages.error_code`（v1 已有）用于失败阶段码。
- `api_usage_logs` / `budget_reservations` 的 `conversation_id`、`message_id` 现在写入真实值，便于按会话对账。
- 价格快照、usage 来源、请求 ID 均随流水保存；预留结算后删除，过期回收机制沿用 T1.5。

---

## 4. 真实 API 联调与预算

- 本轮**没有发起任何真实请求**：所有"发送/流式/停止/重试"验证均使用 mock adapter（`tests/*`）。
- 全局预算未变动：已用 ¥0.0000，剩余 ¥20.0000。
- 真实联调触发方式（需要你执行）：iPhone 上 `设置 → Provider 管理` 配好官方 Key → 聊天页顶部选择模型 → 发一条消息或点“测试连接”。每次真实请求都会先预留预算。

---

## 5. 验收标准对照

| # | 标准 | 状态 |
|---|---|---|
| 1 | 配置并选择 Provider | ✅ 代码/测试完成 |
| 2 | 真实发送一条消息 | ⏳ 需真机 + 你的 Key |
| 3 | 实时流式输出 | ✅ mock 流验证；真机待验 |
| 4 | 连续多轮对话 | ✅ 测试验证（上下文携带） |
| 5 | 停止生成 | ✅ 测试验证（stopped + aborted 结算） |
| 6 | 记录 Token Usage | ✅ 测试验证（含 cached/reasoning） |
| 7 | 真实费用结算 | ✅ 测试验证（含估算路径） |
| 8 | 预算不足拒绝发送 | ✅ 测试验证（不建会话） |
| 9 | 重启恢复会话 | ✅ 测试验证（含 modelId） |
| 10 | 重试不重复结算 | ✅ 两次独立预留 + 两条流水 |
| 11 | 自动化测试通过 | ✅ 30 suites / 205 tests |
| 12 | iPhone 真机验证 | ⏳ 待执行 |

---

## 6. 质量数据（实测）

```text
Jest:        30 suites / 205 tests passed (--runInBand)
TypeScript:  0 error
Secrets:     PASS（159 scanned / 12 skipped / 0 incomplete）
Expo Doctor: 20/20 passed
Metro iOS:   HTTP 200，约 7,016,262 bytes，含 RealChatEngine / ModelPicker
```

---

## 7. 已知问题与风险

| 编号 | 问题 | 影响 | 建议 |
|---|---|---|---|
| R1 | 真实 API 与真机未验收 | T1.6 不能 PASS | 按第 8 节执行 |
| R2 | `expo/fetch` 流式在个别代理/网关下可能退回整读 | 输出一次性出现，不中断 | 真机观察；必要时改为 RN 原生网络层 |
| R3 | 部分供应商流式不返回 usage | 费用为估算值 | 已标记 estimated；账单以厂商后台为准 |
| R4 | 上下文截断是字符/token 粗估 | 极端长文可能浪费少量 token 或被多截 | 已保守上浮 10%；后续可接 tokenizer |
| R5 | 思考型模型（reasoning）延迟较长 | 首 token 等待可能超过体感阈值 | 超时 120s；后续可接 first-token 超时分级 |
| R6 | messages 表未写 `model_id/model_name_snapshot` | 单条消息不记录当时模型 | 流水已有完整模型信息；后续可补 |
| R7 | 默认 system prompt 来自 v1 seed | 内容较简单 | 设置页后续开放编辑 |

---

## 8. 真机验收清单（iPhone 14 Pro + Expo Go）

1. `设置 → Provider 管理` 新建至少一个 Provider，填官方 Base URL、API Key、模型 ID 与价格。
2. 打开聊天页顶部，确认显示“Provider · 模型”；未配置时应显示“未配置模型 · 点击配置 Provider”。
3. 发一条短消息：观察逐字/逐段流式输出。
4. 发送中点击“停止生成”：内容保留、状态停止。
5. 再发一条消息：确认多轮上下文（助手能引用上一轮内容）。
6. 进入 `设置` 或查看预算水位：确认已用金额增加、流水状态 success。
7. 长按失败消息 → 重新生成：确认产生新请求（预算再次占用）。
8. 断开 Wi-Fi 后发送：确认出现网络失败提示，消息为 error。
9. 杀进程重启：确认会话、模型选择、历史消息仍在。
10. 人为把 dev 预算消耗到 20 元（可先配低价模型叠加测试）：确认发送被拒绝且不产生新消息。

---

## 9. 结论

- T1.6 六项功能（接通、流式、上下文、Token/费用、交互、错误处理）全部落地并通过 205 项自动化测试；真实网络与真机验收尚未执行（属于用户侧动作）。
- 状态：**代码完成，待真机联调验收**。按指令未提交 Git；验收后统一提交。
