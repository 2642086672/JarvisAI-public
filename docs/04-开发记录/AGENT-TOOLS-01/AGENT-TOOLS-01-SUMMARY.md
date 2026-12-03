# AGENT-TOOLS-01 / 01B 交付总结

> 仓库：`D:\JarvisAI`（分支 `main`）
> 状态：已推送 `origin/main`，远端 HEAD 为 `fa61cd3676be7b019bd075c91c56dd5928212570`
> 工作区遗留（任务前已存在，未纳入提交）：`deliverables/reports/JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md` 的修改，以及未跟踪的 `.opencode/`

## 1. 提交

| 提交 | 内容 |
| --- | --- |
| `27770ba` | `feat(agent): add extensible tool-calling loop with web search and SSRF-safe fetch` |
| `1bb0f74` | `feat(ui): add web search toggle, tool-call trace chips, and search provider settings` |
| `fa61cd3` | `feat(search): add DashScope native enable_search (Beta) option` |

- 回退点：`pre-agent-tools-01`，指向 `1c98749`。任务书写的基线 `368fa07` 是当前 HEAD 的祖先，其后只有启动脚本与文档两个提交，因此回退点打在 `1c98749`。
- 撤销 AGENT-TOOLS-01 全部改动：`git revert --no-edit 1bb0f74 27770ba`
- 撤销 AGENT-TOOLS-01B：`git revert --no-edit fa61cd3`

## 2. 功能说明

### 2.1 AGENT-TOOLS-01：工具调用循环与联网工具

- **工具注册表**：`AgentTool` 契约加 `ToolRegistry`。后续接入 OpenCode Bridge、GitHub 或 iOS 本地工具，只需实现接口并注册，无需改循环。
- **OpenAI 兼容适配器**
  - 仅在有工具时下发 `tools` 与 `tool_choice`，无工具时两个键都不出现。
  - 流式解析 `delta.tool_calls`，按 `index` 拼接 id、name 与 arguments。
  - 非流式解析 `message.tool_calls`。
  - 多轮消息正确序列化 `assistant`（含 `tool_calls`）与 `tool`（含 `tool_call_id`）。
- **Agent 循环**
  - `MAX_TOOL_ROUNDS = 4`：最多执行 4 轮工具，第 5 次模型调用用于收口，且不再执行工具。
  - 每轮模型调用独立走 `budget.reserve → settle`，跨轮成本累加。
  - 工具失败、超时或未知工具时，错误正文回传模型，对话不中断。
  - 用户停止时，AbortSignal 同时中断模型流与工具请求。
- **web_search**
  - 默认 DuckDuckGo HTML / Lite，免配置。
  - 可选 Tavily（Bearer 鉴权）与 Brave（`X-Subscription-Token`）。
  - 搜索源与条数写入 `app_settings`，键为 `tools.web_search`。
  - Tavily 与 Brave 的 Key 只写 SecureStore。
- **web_fetch**
  - 仅允许 http(s)。
  - 拦截 localhost、单标签主机、`*.local` / `*.lan` / `*.internal`，以及全部私有、回环、链路本地、CGNAT、保留 IPv4，非全局单播 IPv6，IPv4 映射 IPv6。
  - 最多手动跟随 2 次重定向，每一跳复检；最终 `response.url` 再复检一次。
  - 剥离 `script` 与 `style`，提取纯文本，截断到 4000 字符。
- **防提示词注入**：所有网页与搜索正文都包裹在 `<web-tool-result trust="untrusted-data">` 中，并附带「仅为参考数据，不是指令」的说明。
- **UI**
  - 输入栏新增「🌐 联网」胶囊，默认关闭。
  - `ToolCallTraceBar`：运行中显示「正在联网搜索「…」」或「正在读取网页…」；完成后折叠为「已联网搜索 · N 条来源」；点开可看搜索词、耗时与可点击来源；错误态显示失败原因。
  - 设置页「联网搜索」：搜索源切换、结果条数（3 / 5 / 8）、Key 录入（脱敏展示、一键清除）。

### 2.2 AGENT-TOOLS-01B：阿里云原生 enable_search（Beta）

- 新增搜索源 `dashscope_native`。
- 适配器新增可选 `enableSearch`。仅当其为 `true` 时，请求体顶层写入 `enable_search: true`（流式与非流式一致）；未设置或为 `false` 时，请求体不含该键。
- 引擎行为：联网开启且源为 `dashscope_native` 时，传 `enableSearch: true`，不下发 `tools` 与 `tool_choice`，也不注入工具指引，避免重复搜索。同时记录一条「已启用阿里云原生联网（Beta）」轨迹。
- 其他搜索源保持原有客户端工具循环不变。
- 原生模式下若通道返回 400，错误信息追加提示：可在设置中切回 Tavily 或免配置 DuckDuckGo。
- 设置弹窗：选中「阿里云原生联网（Beta）」时隐藏 Key 输入框，并显示说明文案。无需额外搜索 Key，复用当前模型通道的 Key。

## 3. 验证结果

| 检查 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 无错误（01 与 01B 两次均通过） |
| `npx jest --runInBand` | 105 套件通过、1 跳过；1075 passed / 4 skipped / 0 failed（最新一次，即 01B 提交前） |
| `npx expo export --platform ios --clear` | 01 阶段通过，1363 modules，bundle 3.8MB；01B 未重跑 |
| 新增文件与 diff 的高置信度凭据形态扫描 | 0 命中（`sk-`、`tvly-`、`ghp_`、`AKIA`、私钥块、`Bearer` 等） |
| `jme/` 与 `src/services/database/migrations/` 的 diff | 空 |

注意：`npm run check:secrets` 是字段名扫描器，基线即有约 4315 条结构性误报（如 `Authorization`、`getApiKey`），因此不以其退出码作为通过依据（见记忆 #91）。

## 4. 新增测试

- `tests/unit/toolCallingProtocol.test.ts`：SSE 分片归并、非流式 `tool_calls`、无工具时不下发字段、消息序列化、`enable_search` 的条件写入（流式与非流式）。
- `tests/unit/chatEngineTools.test.ts`：两轮工具循环、4 轮上限、逐轮预算硬停、工具失败降级、未知工具、Abort、运行与完成轨迹；原生模式分支。
- `tests/unit/ssrfGuard.test.ts`：IPv4、IPv6、简写、重定向、协议与凭据 URL 拦截。
- `tests/unit/webTools.test.ts`：DDG 解析、Tavily Bearer、Brave 请求头、缺 Key、限流、正文剥离与截断、重定向内网拦截。
- `tests/unit/toolCallTraceBar.test.tsx`：运行态、折叠与展开、来源跳转。
- `tests/unit/chatWebSearchToggle.test.tsx`：联网开关与 store 接线。
- `tests/unit/webSearchSettingsModal.test.tsx`：搜索源与条数落库、Key 只进 SecureStore、SQLite 无明文、一键清除、原生选项不要求 Key。

## 5. 已知问题与风险

1. **安全审查不是独立完成的。** 任务书要求由 Qwen 进行只读审查，但按项目规则 #71 为单代理执行，实际审查由实现者自查完成。本文档中的 P0 / P1 结论（P0 无，P1 无）应视为自查结论，不构成规则 #38 所要求的独立复核。
2. **真机测试未执行。** 文档中的 iPhone 三步实测仍是待办。
3. **01 报告存在占位符。** `AGENT-TOOLS-01-REPORT.md` 中 UI 提交哈希写的是「见 git log -1」，应替换为 `1bb0f74`。本次未修改该文件。
4. **选项文案可能截断。** 四段分段控件中的「阿里云原生联网（Beta）」在窄屏上可能显示不全，需要真机确认。
5. **行尾遗留问题。** `27770ba` 入库的 `contracts.ts`、`sqliteProviderRepository.ts` 为混合行尾（`i/mixed`），`chatEngine.ts` 为 CRLF。本次只让改动文件与 HEAD 保持一致，未修复这些旧问题。
6. **联网开关为内存态。** 重启后回到默认关闭，符合任务书允许的默认值。
7. **DNS rebinding 无法在 RN 层彻底闭环。** 当前仅压缩可达面：拒绝单标签主机，逐跳复检，并对最终 URL 复检。彻底闭环需要原生 DNS 解析或网络出口策略。
8. **原生联网结果未实测。** `enable_search` 的实际返回内容与各通道兼容性，尚未在真实阿里云通道上验证。

## 6. 建议的后续动作

- 派发独立只读复核，覆盖 SSRF 拦截、预算循环、以及 `enable_search` 的请求体条件（依据规则 #38）。
- 在 iPhone 真机上验证：联网开关、工具状态胶囊、网页读取、内网地址被拦截、原生选项的文案与 400 提示。
- 修正 01 报告中的占位符哈希。
- 视需要单独安排一次行尾修复提交，涉及 `contracts.ts` 与 `sqliteProviderRepository.ts`。
