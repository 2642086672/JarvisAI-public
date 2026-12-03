# PC-BRIDGE-01 交付报告

> 任务：手机监控 + 远程接力控制电脑 OpenCode（统一适配器可扩展，可无损回退）
> 仓库：`D:\JarvisAI`（分支 `main`）
> 状态：已推送 `origin/main`，远端 HEAD 与本地一致：`e64dcc4fea3f9b2ff4e3ad8f3ba4bde7e40d3ad6`（以 `git ls-remote` 为准）

## 1. 提交与回退

| 提交 | 内容 |
| --- | --- |
| `8aa4c3c` | `feat(pc-bridge): add isolated PC agent bridge server with extensible OpenCode adapter` |
| `e64dcc4` | `feat(ui): add iOS PC Workbench screen for live OpenCode monitoring, approval, and control` |

- 回退点 tag：`pre-pc-bridge-01`，指向 `1f24388`（AGENT-TOOLS-02）。
- 一键回退：`git revert --no-edit e64dcc4 8aa4c3c`

## 2. Phase 0：本机 OpenCode 实测

- `opencode` 不在 PATH 中。找到随桌面应用附带的 CLI：`resources\opencode-cli.exe`，版本 2.4.1。
- `run --format json` 输出为 JSON Lines，已观察到的事件类型：`step_start`、`retry`、`error`。未观察到的类型（如 `text`、`tool_use`、`permission`）不做结构假设。
- 实测阻塞：模型供应商返回 HTTP 402（余额不足），端到端运行会失败。
- `run` 没有已验证的权限回复通道，因此远程审批接口返回 501，不伪造成功。

## 3. 实现内容

**后端（`pc-bridge/`，标准库实现）**
- 默认绑定 `127.0.0.1:8788`；`--allow-lan` 才监听局域网。
- 令牌：`~/.jarvis-bridge/token`，首次自动生成，与 JME 的 `.jme_token` 完全隔离。
- 白名单：`~/.jarvis-bridge/config.json` 登记的项目目录；路径做逐段符号链接检查与前缀校验，`..` 与链接逃逸返回 403。
- 适配器：`PcAgentAdapter` 协议；`OpenCodeAdapter` 已实现；`codex`、`workbuddy` 返回 `not_implemented_yet`。
- 子进程一律 `shell=False`，参数数组传参。
- 同项目写锁冲突返回 409。
- 审计日志 `audit.jsonl` 只记录 ts、action、workspace_id、run_id、status，不记录令牌。
- 取消返回 202，状态在进程真正退出后才变为 `cancelled`。

**移动端（iOS）**
- 「电脑工作台」页面：连接与项目卡片、实时任务卡片与日志窗口、停止执行（二次确认）、待审批卡片、续跑输入（发送前二次确认）。
- 设置页新增配置区：地址、令牌（secureTextEntry）、连接测试、清除令牌。
- 令牌只存 SecureStore，键 `jarvisai.pc-bridge.token`；地址存 `app_settings` 键 `pc_bridge.config`。
- `pc_bridge_status`：只读工具，只调用 GET `/workspaces` 与 GET `/runs`。仅在地址与令牌都配置时注册，修改配置后需重启。

## 4. 验证结果（串行）

| 检查 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 无错误 |
| `npx jest --runInBand` | 109 套件通过、1 跳过；1116 passed / 4 skipped / 0 failed |
| `python -m unittest discover -s tests -t .`（pc-bridge） | 48 项，OK |
| `git diff --name-only -- jme src/services/database/migrations` | 空 |
| 提交文件凭据形态扫描 | 0 命中 |

## 5. 偏离与问题

- 后端用标准库 `http.server` 代替 FastAPI，因为 PyPI 当时不可达。
- 子节点使用默认模型，没有用任务书指定的模型（无法确认这些模型 ID 在本环境可用）。
- 第一次后端提交误带 `__pycache__/*.pyc`，推送前已用 `--amend` 去掉，并新增 `pc-bridge/.gitignore`。
- 字段名：后端返回 snake_case，移动端 `bridgeClient.ts` 同时兼容 snake_case 与 camelCase。运行详情的日志字段为 `log_tail`，已修正。

## 6. 未完成与风险

- **独立只读安全审查未执行**（任务书子节点 2）。本报告没有 P0/P1/P2 结论。按规则 #38 需单独派发。
- `expo export --platform ios` 本次未重跑。
- OpenCode 端到端未跑通：余额不足（402）；远程审批通道不可用（501）。
- 未测：进程树终止的真实效果（只验证了参数构造）、1800 秒超时、`start_bridge.ps1` 执行、`--allow-lan` 模式、真机渲染与布局。
- 工具注册在引擎初始化时完成，修改桥接配置后需重启应用。

## 7. 未纳入提交的文件

- `deliverables/reports/JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md`（任务前已修改）
- `.opencode/`（未跟踪）
- `docs/04-开发记录/AGENT-TOOLS-01/AGENT-TOOLS-01-SUMMARY.md`
- `docs/04-开发记录/AGENT-TOOLS-02/`
- 本报告文件 `docs/04-开发记录/PC-BRIDGE-01/PC-BRIDGE-01-REPORT.md`

## 8. 后续建议

1. 派发独立只读安全审查，覆盖路径穿越、符号链接、鉴权、进程清理与 `shell=False` 使用。
2. 充值后做 OpenCode 端到端联调，确认 `run --format json` 的未知事件结构。
3. iPhone 真机测试工作台的页面、轮询与二次确认。
4. 视需要提交本报告与两份 AGENT-TOOLS 文档。
