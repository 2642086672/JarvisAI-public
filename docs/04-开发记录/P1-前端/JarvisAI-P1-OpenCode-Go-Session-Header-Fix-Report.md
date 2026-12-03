# JarvisAI — OpenCode Go Session Header 定向修复报告

- **日期**：2026-11-10
- **类型**：Bug Fix
- **范围**：仅修复 OpenCode Go 聊天请求缺少 `x-opencode-session` 的问题
- **真实 OpenCode Go API**：**未调用**（本任务禁止真实请求，未声称真实接口已通过）

---

## 1. 根因

OpenCode Go 以会话为单位路由请求，要求聊天请求携带：

```http
x-opencode-session: <stable-session-id>
```

修复前的实际链路：

1. `chatStore` 已经把持久化的 `Conversation.id` 作为 `conversationId` 传入 `RealChatEngine.run()`；
2. `RealChatEngine` 只把该 ID 用于预算预留，没有传给 HTTP 层；
3. `OpenAICompatibleAdapter` 构造请求头时只有 `Content-Type`、`Accept`、`extraHeaders` 和 `Authorization`；
4. `ChatEngine` 调用 Adapter 时传入的 `extraHeaders` 为 `{}`。

因此请求中完全没有 `x-opencode-session`，OpenCode Go 返回：

`missing_session_id` / `Request is missing x-opencode-session and cannot be routed efficiently.`

---

## 2. 修改文件

| 文件 | 修改 |
|---|---|
| `src/services/providers/openAICompatibleAdapter.ts` | 增加可选的 `sessionId`、统一的 `buildHeaders()`；仅在 `sessionId` 非空时写入 `x-opencode-session`；增加产品 `User-Agent` |
| `src/services/providers/providerCatalog.ts` | 新增 `isOpenCodeGoPreset()`，严格按持久化的 `presetKey === 'opencode_go'` 判断 |
| `src/services/ai/chatEngine.ts` | 确认 Provider 为 OpenCode Go 时，把当前 `input.conversationId` 作为 `sessionId` 传给 Adapter；其他 Provider 传 `null` |
| `tests/unit/openCodeGoSessionHeader.test.ts` | 新增 8 项定向测试（全部 mock fetch，不发真实请求） |

未修改 SQLite Migration、Provider 数据结构、预算逻辑、Chat Service 主流程，也未清理工作区中其他未提交修改。

---

## 3. Header 实际生成位置

`src/services/providers/openAICompatibleAdapter.ts` 的 `buildHeaders()`（约第 86 行）。

两个请求入口共用该函数：

- `chatCompletion()`（连接测试/非流式）
- `streamChatCompletion()`（真实聊天流式请求）

规则：

```ts
const sessionId = endpoints.sessionId?.trim() ?? '';
if (sessionId.length > 0) {
  headers[OPENCODE_SESSION_HEADER] = sessionId;
}
```

会话头在 `extraHeaders` 之后写入，避免配置覆盖导致路由 ID 变化。

---

## 4. 会话 ID 来源

`x-opencode-session` 的值来自：

`ChatEngineRunInput.conversationId`
→ `chatStore` 中当前会话的 `Conversation.id`
→ SQLite `conversations.id`（持久化）

不是消息 ID、模型 ID、API Key、Provider ID，也不是每次请求生成的 UUID。

因此：

- 同一会话连续发送：ID 不变；
- 切换模型：会话 ID 不变；
- 切换会话：使用新会话 ID；
- 应用重启：从持久化会话继续使用原 ID；
- 新建会话：使用新建的会话 ID；
- 重试/重新生成：仍传原会话 ID。

---

## 5. 条件限制

仅当持久化 `Provider.presetKey === 'opencode_go'` 时注入该头。

其他 Provider（DeepSeek、OpenAI、自定义等）不会添加 `x-opencode-session`。

---

## 6. User-Agent

在 Adapter 统一设置：

```http
User-Agent: JarvisAI/0.1
```

- 不伪装成 OpenCode 官方客户端；
- 未引入任何原生依赖；
- React Native / `expo/fetch` 的原生网络栈可能覆盖或忽略该头，这是运行时限制；本次只通过代码与 mock 验证了请求头构造，真机是否透传需实际验证。

---

## 7. 测试结果

### 7.1 定向测试

命令：

```powershell
npx jest tests/unit/openCodeGoSessionHeader.test.ts --runInBand
```

结果：**8/8 passed**

覆盖：

1. OpenCode Go 请求包含 `x-opencode-session`；
2. 同一会话连续请求 Header 一致；
3. 不同会话 Header 不同；
4. 重建引擎（模拟重启）后原会话 ID 不变；
5. 同一会话切换模型后 ID 不变；
6. 其他 Provider 不添加该 Header；
7. 重试同一请求保持相同 ID；
8. Header 不包含 API Key、模型 ID、消息 ID 或 Bearer 信息。

### 7.2 全量测试

命令：

```powershell
npx jest --runInBand
```

结果：**45 suites / 300 tests 全部通过**

说明：第一次全量与 Metro Bundle 并行执行时，既有 `openAICompatibleAdapter` 超时用例出现一次资源竞争型超时；该用例单独复跑 14/14 通过，Metro 结束后单独重跑全量 300/300 通过。失败与本次 Header 改动无关。

### 7.3 TypeScript

```powershell
npx tsc --noEmit
```

结果：**0 error**

### 7.4 Expo Doctor

```powershell
npx expo-doctor
```

结果：**20/20 checks passed**

### 7.5 Metro iOS Bundle

```powershell
npx expo export --platform ios --output-dir .expo-bundle-check --clear
```

结果：**成功**

- 1290 modules
- iOS Hermes bundle：3.1MB
- 临时输出目录已删除

---

## 8. 已知限制

- **连接测试请求**：`providerConnectionTester` 没有真实会话上下文，本次未给它伪造 Conversation ID。若使用 OpenCode Go 的“测试连接”功能，仍可能因缺少会话头而失败；这属于独立场景，后续可按产品定义增加“诊断会话 ID”策略。
- **真实 API 与真机**：未执行，不能声称 OpenCode Go 真实接口已通过。

---

## 9. 是否需要 iPhone 真机验证

**需要。**

建议真机验证项：

1. 使用真实 OpenCode Go 订阅与 Key，发送一条聊天消息，确认不再返回 `missing_session_id`；
2. 同一会话连续发送多条消息，确认服务端路由稳定；
3. 同一会话切换模型后继续发送；
4. 杀掉 App 重启后打开原会话继续发送；
5. 切换/新建会话，确认使用不同会话 ID；
6. 观察实际请求头是否成功透传 `User-Agent: JarvisAI/0.1`（若被 RN 网络栈覆盖，记录为运行时限制）。

---

## 10. 结论

- 根因已定位并修复：OpenCode Go 的聊天请求现在会携带持久化会话 ID；
- 会话 ID 的来源、稳定性与隔离规则符合要求；
- 未扩大到 Provider 架构重构，未修改数据库 Migration、预算逻辑及既有已完成功能；
- 自动化测试、TypeScript、Expo Doctor、Metro iOS Bundle 均通过；
- 真实 OpenCode Go API 与 iPhone 真机验证仍待用户执行。
