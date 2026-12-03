# PC-BRIDGE-01 后端

把手机端的请求转发到本机 OpenCode CLI 的轻量 HTTP 服务。接口与状态机以契约为准：
`docs/04-开发记录/PC-BRIDGE-01/PC-BRIDGE-01-CONTRACT.md`。

仅使用 Python 3.13 标准库，无第三方依赖。

## 启动

在 `pc-bridge` 目录内执行：

```powershell
# 默认：仅本机回环 127.0.0.1:8788
python __main__.py

# 或通过脚本（参数：-Port、-AllowLan、-BridgeHome）
.\start_bridge.ps1

# 局域网可达（0.0.0.0），必须显式开启
python __main__.py --allow-lan
.\start_bridge.ps1 -AllowLan
```

环境变量：

- `OPENCODE_CLI`：覆盖 OpenCode CLI 路径（默认 `C:\Users\Administrator\AppData\Local\Programs\ai.opencode.desktop\resources\opencode-cli.exe`）。
- `JARVIS_BRIDGE_HOME`：覆盖配置目录（默认 `~/.jarvis-bridge`）。

## 配置与文件

配置目录 `~/.jarvis-bridge`（可用 `--home` 或 `JARVIS_BRIDGE_HOME` 改写）：

| 文件 | 说明 |
| --- | --- |
| `config.json` | 白名单工作区：`{"workspaces":[{"id","name","path","default_agent"}]}`。不存在时视为空列表。`path` 必须为绝对路径。 |
| `token` | 首次启动自动生成（32 字节随机，`secrets.token_urlsafe`）。与 JME 令牌完全隔离。启动日志不输出其内容。 |
| `audit.jsonl` | 审计日志，仅记录 `ts, action, workspace_id, run_id, status`，不记录令牌。 |

`config.json` 示例：

```json
{
  "workspaces": [
    {"id": "jarvis", "name": "JarvisAI", "path": "D:\\JarvisAI", "default_agent": "opencode"}
  ]
}
```

可选键 `cc_switch_db_path` 覆盖 CC Switch 只读库位置（默认 `~/.cc-switch/cc-switch.db`）。该键缺失或非法时按默认路径处理，`workspaces` 的既有校验不变。

## 接口速览

除 `/health` 外均需 `Authorization: Bearer <token>`。

- `GET /health`：仅返回 `{"status":"ok","version":"..."}`。
- `GET /api/v1/bridge/workspaces`：白名单项目、分支、脏文件数。
- `GET /api/v1/bridge/workspaces/{id}/diff`：`git diff --stat`，截断 8000 字符。
- `GET /api/v1/bridge/runs`、`GET /api/v1/bridge/runs/{run_id}`：运行列表与状态，详情含最多 200 条事件的日志尾部。
- `POST /api/v1/bridge/runs`：body `{workspace_id, prompt, session_id?, agent?}`。同一项目并发运行返回 409。
- `POST /api/v1/bridge/runs/{run_id}/approve`：当前无已验证的审批通道，固定返回 501 `approval_channel_unsupported`。
- `POST /api/v1/bridge/runs/{run_id}/cancel`：中止整个进程树。
- `GET /api/v1/bridge/usage/cc-switch/summary?days=30`：只读汇总 CC Switch 用量（`days` 钳制 1..90，默认 30）。库缺失或不可读时仍返回 200，`available:false` 并附 `reason`。
- `GET /api/v1/bridge/usage/cc-switch/logs?limit=50&app_type=`：最近请求明细（`limit` 钳制 1..100，`app_type` 仅字母数字 `_` `-`，最长 32）。

错误体统一为 `{"error":{"code":"...","message":"..."}}`。

## 安全说明

- 默认只监听 `127.0.0.1`。`--allow-lan` 才监听 `0.0.0.0`。
- **严禁把 8788 端口暴露到公网**（路由器端口映射、云服务器安全组、frp/ngrok 等均不可用）。
- 局域网使用：仅在可信 Wi-Fi/有线网络中开启 `--allow-lan`，并在 Windows 防火墙中只允许需要的内网地址访问。
- Tailscale 使用：推荐保持回环监听，再使用 `tailscale serve` 或在 Tailscale 网络内访问本机地址。Tailscale 网络是私有的，但仍不应把服务绑定到 Tailscale 出口或公网接口，且令牌必须妥善保管。
- 令牌仅通过 `Authorization` 头传递，比较使用 `hmac.compare_digest`。令牌泄露后请删除 `token` 文件并重启服务（旧令牌随即失效）。
- 工作区路径在每次请求时校验：拒绝 `..` 段、路径中任一层为符号链接或连接点（403），目录不存在返回 404。
- 子进程一律以参数列表启动，`shell=False`，不做字符串拼接。

## 测试

```powershell
cd pc-bridge
python -m unittest discover -s tests -t .
```

测试使用临时目录作为配置目录，不会写入真实的 `~/.jarvis-bridge`。测试中的 agent 为 fake 适配器，不调用真实 OpenCode。

## 已知限制

- OpenCode 端到端运行依赖模型供应商额度；契约记录的实测环境返回 HTTP 402，运行会失败，属账户问题而非桥接问题。
- `opencode run` 的 `--` 分隔符与 JSON 事件结构尚未用真实 CLI 验证；未知事件按原样保留，解析失败的行以 `raw` 事件保存。
- `awaiting_approval` 状态保留在状态机中，但当前不会被触发。
- Windows 下令牌文件权限通过 `icacls` 尽力收紧（移除继承、仅授予当前用户），失败时静默跳过。
