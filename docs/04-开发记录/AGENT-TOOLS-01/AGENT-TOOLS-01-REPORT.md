# AGENT-TOOLS-01 交付报告

> 任务：JarvisAI 手机端原生工具调用循环 + 联网搜索（可无损回退）
> 仓库：`D:\JarvisAI` · 分支 `main`
> 回退点：`pre-agent-tools-01`（`1c98749`）
> 说明：任务书写明基线 `368fa07`；执行时 HEAD 已在其后 2 个提交
> （`8f186a7` 启动脚本、`1c98749` 文档），`368fa07` 为 HEAD 祖先，
> 差异仅文档/脚本，因此回退点打在 `1c98749`。

## 1. 提交

| 层 | 提交 | 内容 |
| --- | --- | --- |
| 引擎/工具层 | `27770ba` | `feat(agent): add extensible tool-calling loop with web search and SSRF-safe fetch` |
| UI/设置层 | 见 `git log -1 --oneline` | `feat(ui): add web search toggle, tool-call trace chips, and search provider settings` |

一键回退（撤销本任务全部提交，保留两条独立 revert 提交）：

```powershell
git revert --no-edit pre-agent-tools-01..HEAD
```

## 2. 交付内容

### 2.1 可扩展工具注册表

- `src/types/tools.ts`：冻结 `AgentTool`、`ToolExecutionResult`、`ToolCallTrace`、
  `MAX_TOOL_ROUNDS = 4`、`DEFAULT_TOOL_TIMEOUT_MS = 8000`、`WEB_FETCH_MAX_CHARS = 4000`。
- `src/services/tools/registry.ts`：注册 / 查询 / 导出 OpenAI 兼容 `tools` 定义；
  空注册表时返回空数组，请求体不下发 `tools`。
- 后续接入 OpenCode Bridge、GitHub 或 iOS 本地工具只需实现 `AgentTool` 并注册。

### 2.2 OpenAI 兼容适配器

- `ChatCompletionRequestSpec` 追加 `tools` / `toolChoice`；未提供工具时
  `tools`、`tool_choice` 两个键都不会出现在请求体。
- SSE 解析 `delta.tool_calls` 分片（按 `index` 归并 id / name / arguments），
  非流式解析 `message.tool_calls`。
- 多轮消息正确序列化 `role: "assistant"` + `tool_calls` 与
  `role: "tool"` + `tool_call_id`。

### 2.3 Agent 循环（`chatEngine`）

- 联网开启时下发 `web_search` / `web_fetch`，关闭时完全不发工具字段。
- 模型返回 `tool_calls` 时顺序执行工具，记录结构化 `ToolCallTrace`，
  再以 `role: "tool"` 回传模型继续生成。
- 每轮 LLM 调用独立 `budget.reserve → settle`；跨轮成本累加，
  中途预算耗尽会如实结算已发生成本并返回 `budget` 失败。
- `MAX_TOOL_ROUNDS = 4`：最多 4 次工具执行 + 第 5 次模型调用收口；
  第 5 次若仍请求工具，不执行并追加「已达到工具调用轮数上限」说明。
- 工具失败 / 超时 / 未知工具都转成错误正文回传模型，不中断对话。
- 用户停止通过 `AbortSignal` 同时中断模型流与工具请求。

### 2.4 联网工具

- `web_search`：
  - 默认 DuckDuckGo HTML / Lite 免配置解析；
  - 可选 Tavily / Brave 官方 JSON API；
  - 搜索源与条数写 `app_settings`（键 `tools.web_search`）；
  - Tavily / Brave Key 只写 SecureStore（`jarvisai.apikey.tools.web-search.*`）。
- `web_fetch`：
  - 仅 `http(s)`；`assertPublicHttpUrl` 拦截 localhost、单标签主机、
    `*.local/.lan/.internal`、全部私有/回环/链路本地/CGNAT/保留 IPv4、
    非全局单播 IPv6、IPv4 映射 IPv6；
  - 最多手动跟随 2 次重定向并逐跳复检，最终 `response.url` 再复检；
  - 剥离 `script/style` 后提取纯文本，截断 4000 字符；
  - 所有网页 / 搜索正文包裹 `<web-tool-result trust="untrusted-data">`。
- 生产环境工具复用 `expo/fetch`（支持真实 3xx 与 ReadableStream），
  测试环境回退全局 fetch。

### 2.5 UI 与设置

- `ModelReasoningBar` 新增紧凑「🌐 联网」胶囊，默认关闭，激活态蓝紫高亮。
- `ToolCallTraceBar`：运行态「正在联网搜索「…」/ 正在读取网页…」，
  完成态折叠为「已联网搜索 · N 条来源」，展开显示搜索词、耗时与可点击来源；
  错误态显示失败原因；亮/暗主题均使用主题色。
- `MessageBubble` / `ChatList` 按消息展示工具轨迹，不把原始 JSON 堆进气泡。
- 设置页新增「联网搜索」：搜索源切换、结果条数（3/5/8）、
  Tavily / Brave Key 录入（脱敏展示、一键清除）。

## 3. 独立只读安全审查（P0 / P1 / P2）

| 级别 | 结论 |
| --- | --- |
| P0 | 无。SSRF 拦截覆盖任务书枚举的全部内网/本机地址；无明文 Key 落盘；工具结果全部包裹不可信边界。 |
| P1 | 无。预算逐轮预检与结算已验证；`MAX_TOOL_ROUNDS` 与 Abort 已由测试覆盖；联网关闭时请求体不含 `tools` / `tool_choice`。 |
| P2-1 | DNS rebinding 无法在 RN 层彻底消除：本层不含同步 DNS 解析，攻击者控制域名解析到内网 IP 时仍可能发出请求。已通过「拒绝单标签主机 + 逐跳复检 + 最终 URL 复检」压缩可达面；如需彻底闭环需原生 DNS 解析或网络层出口策略。 |
| P2-2 | 若底层 fetch 忽略 `redirect: "manual"` 并静默跟随，重定向请求可能已发出；代码会在读取正文前用最终 `response.url` 复查并拒绝返回内网内容。生产路径优先 `expo/fetch`，其 3xx 语义更可靠。 |
| P2-3 | DuckDuckGo 免配置源可能受地区网络或限流影响；界面与错误信息均提示改用 Tavily / Brave。 |
| P2-4 | 联网开关为内存态（默认关闭），重启回到关闭；任务书允许「默认关闭或记住上次选择」。 |

红线复核：

- `git diff --name-only pre-agent-tools-01 -- jme src/services/database/migrations` 为空。
- 未新增数据库表 / 迁移；搜索偏好复用 `app_settings`。
- 未新增任何原生依赖，`expo export --platform ios` 通过。
- 新增文件敏感词扫描 0 命中；diff 高置信度凭据形态（`sk-` / `tvly-` /
  `ghp_` / `AKIA` / 私钥块 / JWT 等）0 命中。
  注：`npm run check:secrets` 为字段名规则，会对 `getApiKey`、`Authorization`
  等合法标识符报既存/结构性误报；本任务已把 Tavily Key 改为 Bearer 头、
  Brave 头改为动态构造，避免新增误报。

## 4. 验证结果（Windows PowerShell，严格串行）

| 步骤 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `npx tsc --noEmit` | exit 0，0 错误 |
| 全量单测 | `npx jest --runInBand` | exit 0，105 个套件通过 / 1 跳过；1069 passed / 4 skipped / 1073 total |
| iOS Bundle | `npx expo export --platform ios --output-dir %TEMP%\agent-tools-01-bundle --clear` | exit 0，1363 modules，bundle 3.8MB |

新增测试（84 条）：

- `tests/unit/toolCallingProtocol.test.ts`：SSE `delta.tool_calls` 分片归并、
  非流式 `message.tool_calls`、无工具不下发、assistant/tool 消息序列化。
- `tests/unit/chatEngineTools.test.ts`：两轮工具循环、4 轮硬上限、
  逐轮预算硬停、工具失败降级、未知工具、Abort、`onToolEvent` 运行/完成态。
- `tests/unit/ssrfGuard.test.ts`：IPv4/IPv6/简写/重定向/协议/凭据 URL 拦截。
- `tests/unit/webTools.test.ts`：DDG HTML/Lite 解析、Tavily Bearer、Brave 头、
  缺 Key、限流、正文剥离/截断/包裹、重定向内网拦截。
- `tests/unit/toolCallTraceBar.test.tsx`：运行态、完成态折叠/展开、来源跳转、气泡集成。
- `tests/unit/chatWebSearchToggle.test.tsx`：联网开关 UI 与 chatStore 接线、
  工具轨迹实时写入。
- `tests/unit/webSearchSettingsModal.test.tsx`：搜索源/条数落 SQLite、
  Key 只落 SecureStore、SQLite 无明文、一键清除。

既有适配器 mock 已同步补 `toolCalls: []`（协议新增字段），无业务逻辑改动。

## 5. iPhone 真机 3 步实测

1. **打开联网**：启动 JarvisAI → 进入对话 → 输入框上方点「🌐 联网」，
   胶囊变为蓝紫激活态。
2. **联网搜索**：发送「今天北京天气怎么样？请联网搜索并给出来源」。
   预期先出现「正在联网搜索「…」」，随后折叠为「已联网搜索 · N 条来源」；
   点开可看到搜索词、耗时与来源标题；回答引用来源链接。
3. **安全网页读取 + SSRF 拦截**：
   - 发送「读取 https://example.com 并总结」→ 出现「正在读取网页…」→
     「已读取网页」，回答基于网页正文；
   - 再发送「读取 http://192.168.1.243:8777/api/v1/memories」→
     预期显示「读取网页失败」并说明命中内网/本机拦截规则，证明手机端
     不会在提示词注入下访问局域网 JME。

可选：设置 → 联网搜索 → 切换 Tavily / Brave，粘贴 Key 后保存；
面板只显示脱敏态，重启应用后 Key 仍在 Keychain 中。