# AGENT-TOOLS-02 交付报告

> 任务：零额外 Key 智能自动联网 + 修复收口截断与过渡语拼接 Bug
> 仓库：`D:\JarvisAI`（分支 `main`）
> 状态：已提交并推送 `origin/main`
> 提交：`1f24388` `feat(agent): add zero-key auto web search routing and fix tool-loop wrap-up`
> 基线：`fa61cd3`（AGENT-TOOLS-01B）
> 远端核验：`git ls-remote origin refs/heads/main` 与本地 HEAD 均为 `1f243886700126815f89deab7469c01067461fc4`

## 1. 撤销方式

```powershell
git revert --no-edit 1f24388
```

## 2. 改动内容

### 2.1 默认模式 `auto`（零额外 Key）

- 搜索源新增 `auto`，并设为默认值。已保存的旧设置保持不变。
- 自动路由规则：
  - 服务商 `baseUrl` 命中 DashScope 域名（`dashscope.aliyuncs.com`、`*.dashscope.aliyuncs.com`、`dashscope*.aliyuncs.com`），且模型不在例外名单时，自动透传 `enable_search: true`，不下发客户端 `tools`。
  - 例外名单按前缀匹配：`kimi-k3*`、`glm-5.2*`、`qwen-long*`。
- 原生请求返回 HTTP 400 时，静默降级一次到客户端免 Key 搜索。重试不计入工具轮次，不中断对话。
- 其他通道使用免 Key 链路：必应（`cn.bing.com`，单步超时 4.5 s）；无结果或失败时回退 DuckDuckGo Lite（单步超时 4.5 s）。
- 必应的 `/ck/a?u=a1…` 跳转链接会解码为真实地址。非 http(s) 或无法解码的站内链接被丢弃。
- `web_fetch` 的 SSRF 拦截与 `<web-tool-result trust="untrusted-data">` 包裹保持不变。

### 2.2 引擎修复（`src/services/ai/chatEngine.ts`）

- **Bug 1（收口轮仍发 tools）**：第 5 次收口调用不再下发 `tools` 与 `tool_choice`，并在请求中追加一条 `user` 角色的收口指令，要求基于已获取资料直接给出完整回答。该指令只存在于本次请求，不写入会话。
- **Bug 2（过渡语进入最终气泡）**：最终回复只取最后一轮的正文。工具轮中的过渡语仍会在流式输出时短暂可见，最终完成后被替换。
- 工具单次超时可按工具配置：`web_search` 为 10 s（`WEB_SEARCH_TOOL_TIMEOUT_MS`），其他工具仍为 8 s。原因：必应 4.5 s + DDG 4.5 s 超过 8 s。

### 2.3 设置页（`WebSearchSettingsModal.tsx`）

- 搜索源改为纵向单选列表，解决窄屏截断问题。
- 选项顺序：自动（推荐）→ 阿里云原生（Beta）→ 必应 + DuckDuckGo（免 Key）→ Tavily → Brave Search。
- 仅 Tavily 与 Brave 显示 Key 输入框。
- 条数选择仍为分段控件（3 / 5 / 8）。

### 2.4 轨迹展示（`ToolCallTraceBar.tsx`）

- 原生轨迹的完成文案使用 `summary`：自动模式显示「已自动启用阿里云原生联网」，手动模式显示「已启用阿里云原生联网（Beta）」。
- 原生降级后，该轨迹以错误状态显示，文案为「已切换为免 Key 搜索」，并附带错误说明。

## 3. 修改的文件（10 个）

| 文件 | 说明 |
| --- | --- |
| `src/types/tools.ts` | `AgentTool.timeoutMs`；`WEB_SEARCH_TOOL_TIMEOUT_MS` |
| `src/services/tools/webSearchSettings.ts` | `auto` 模式与默认值；DashScope 域名与例外名单判断 |
| `src/services/tools/htmlText.ts` | `parseBingResults`；Bing 跳转链接解码 |
| `src/services/tools/webSearchTool.ts` | 免 Key 链路（必应 → DDG Lite）；单步超时；工具超时 10 s |
| `src/services/ai/chatEngine.ts` | 自动路由；原生 400 一次性降级；收口轮；最终回复取末轮 |
| `src/components/chat/ToolCallTraceBar.tsx` | 原生轨迹文案 |
| `src/features/settings/WebSearchSettingsModal.tsx` | 纵向单选列表 |
| `tests/unit/webTools.test.ts` | 默认链路改为必应；新增回退、限流、解码用例 |
| `tests/unit/chatEngineTools.test.ts` | 新增自动路由、例外模型、400 降级、过渡语、收口轮用例 |
| `tests/unit/webSearchSettingsModal.test.tsx` | 标签更新 |

文件行尾与 HEAD 一致：`chatEngine.ts` 为 CRLF，其余为 LF。

## 4. 验证结果

| 检查 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 无错误 |
| `npx jest --runInBand` | 105 套件通过、1 跳过；**1086 passed / 4 skipped / 0 failed** |
| 新增测试 | 11 条（webTools 6、chatEngineTools 5） |
| `git diff --name-only -- jme src/services/database/migrations` | 空 |
| 新增行高置信度凭据扫描 | 0 命中 |

## 5. 未完成与风险

1. **真机未测**：必应在手机网络下能否解析，只通过 fixture 覆盖。
2. **真实百炼通道未测**：`enable_search` 的实际返回内容与各模型兼容性未验证。
3. **`expo export` 未重跑**：不在本任务验证清单中。上次成功导出在 AGENT-TOOLS-01。
4. **未做独立只读复核**（规则 #38）。下述安全结论均为实现者自查。
5. **过渡语流式可见**：工具轮的过渡语在生成期间仍会显示在气泡中，完成后被替换。若要彻底隐藏，需改为缓冲整轮输出，代价是最终回答也无法流式显示。
6. **DNS rebinding** 仍无法在 RN 层彻底闭环（同 AGENT-TOOLS-01）。

## 6. 后续建议

- iPhone 真机验证三件事：自动模式的回答与来源、必应链路的结果数量、收口轮的最终回复是否完整。
- 用真实百炼 Key 验证 `enable_search` 与 400 降级。
- 派发独立只读复核，覆盖 SSRF、预算循环、`enable_search` 条件写入与收口逻辑。
- 视需要单独安排行尾修复（`contracts.ts`、`sqliteProviderRepository.ts` 的混合行尾为历史遗留）。
