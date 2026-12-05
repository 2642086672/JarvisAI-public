# Jarvis Desktop V1 — macOS / Windows 一体化后台与控制台

一台电脑上开箱即用的 Jarvis 桌面端：**Python 守护进程（FastAPI）+ 构建后的 React 控制台同源托管 + 启动脚本**。
V1 不依赖 Rust / Xcode 重型编译，单命令即启，后续可无缝套壳 Tauri 2；协议层已经为 Windows 端与 Linux 远程中枢预留。

```
desktop/
├── daemon/     FastAPI 后台（桥接引擎 / JME 代理 / CC Switch 成本 / 模型注册表 / 扫码配对）
├── web/        Vite + React + TS 控制台（Bridge / Memory / Cost / Models / Pairing）
├── src-tauri/  Tauri 2 桌面壳
├── mac/        一键启动、停止、LaunchAgent、托盘状态
└── win/        一键启动、停止、状态查看、Windows 端到端自检
```

平台差异（Windows 与 macOS）只在三层出现，其余代码完全共用：

| 关注点 | macOS / POSIX | Windows |
| --- | --- | --- |
| 平台标识 | `app/sysinfo.py: platform_name()` → `darwin` | → `win32`（`platform_label()` 给人类可读的 `Windows`） |
| 进程组 | `start_new_session=True` + `os.killpg` | `CREATE_NEW_PROCESS_GROUP \| CREATE_NO_WINDOW` + `taskkill /PID <pid> /T /F`（后台无黑框） |
| CLI 探测 | `PATH` + 可执行位 + shebang | `PATH` + `PATHEXT`（`.exe/.cmd/.bat/.ps1`）+ 每用户安装目录 |
| 子进程编码 | 继承 UTF-8 locale | 强制 `PYTHONIOENCODING=utf-8`、`PYTHONUTF8=1`、`PYTHONLEGACYWINDOWSSTDIO=0` |
| CC Switch 只读 URI | `file:///home/...?mode=ro` | `file:///C:/...?mode=ro`（盘符不能落进 scheme） |
| 监听地址 | 默认回环，跨设备走 SSH 隧道；`--lan` 才监听 `0.0.0.0` | 默认回环 `127.0.0.1`；`-Lan`（等价 `-BindHost 0.0.0.0`）才开放给手机扫码，显式 `-BindHost` 优先 |

---

## 1. 一键启动（macOS）

```bash
# 第一次（自动建 venv、装依赖、构建前端、后台启动并打开浏览器）
./desktop/mac/start-mac.sh

# 允许同 Wi-Fi 手机局域网发现与配对（监听 0.0.0.0）
./desktop/mac/start-mac.sh --lan

# 指定端口（默认 7890）
./desktop/mac/start-mac.sh --port 17890

# 前台运行（调试 / LaunchAgent 使用）
./desktop/mac/start-mac.sh --foreground

# 停止
./desktop/mac/stop-mac.sh
```

脚本只做三件事：检查 `python3 ≥ 3.9` 与 `npm` → 准备好 `desktop/daemon/.venv` 与 `desktop/web/dist` → 在 `127.0.0.1` 上后台启动守护进程。

### 控制台地址与令牌

* 控制台：<http://127.0.0.1:7890>
* 令牌：`cat ~/.jarvis-desktop/token`（首次启动自动生成，文件权限 `0600`）
* 健康检查（唯一免鉴权接口）：`curl -s http://127.0.0.1:7890/api/v1/health`

令牌只保存在浏览器 `localStorage`，**永远不会出现在 URL、访问日志或 Referer 里**（SSE 也用 `fetch` 带 header，而不是 `EventSource`）。

### 开机自启

```bash
# 仅生成 ~/Library/LaunchAgents/com.jarvisai.desktop.plist（默认不加载，不动系统状态）
./desktop/mac/install-launchagent.sh

# 需要真正随登录启动时
./desktop/mac/install-launchagent.sh --load

# 卸载
./desktop/mac/install-launchagent.sh --unload
```

### 状态查看 / 菜单栏托盘

```bash
python3 desktop/mac/tray_status.py            # 一次性状态
python3 desktop/mac/tray_status.py --watch 3  # 每 3 秒刷新
python3 desktop/mac/tray_status.py --tray     # 装了 rumps 则显示菜单栏图标
python3 desktop/mac/tray_status.py --json     # 给脚本消费
```

未安装 `rumps` 时会**优雅退化**为命令行状态输出，不会报错退出。

---

## 2. 本地数据与隐私边界

所有本机状态都在 `~/.jarvis-desktop/`（目录 `0700`，文件 `0600`），**不进入仓库、不上传 Git**：

| 文件 | 内容 |
| --- | --- |
| `config.json` | 设备名、监听端口、JME 地址、预算/汇率、工作区白名单；JME 令牌为密文 |
| `token` | 控制台/API 的 Bearer 令牌 |
| `secret.key` | Fernet 对称密钥（32 字节随机） |
| `models.json` | Provider / 模型目录；`api_key` 为 Fernet 密文 |
| `audit.jsonl` | 记忆增删改的审计流水（只记 ID、长度与不可逆指纹，不记正文） |
| `daemon.log` / `daemon.pid` | 运行日志与进程号 |

硬性约束：

* **API Key 绝不回明文**。`GET /api/v1/models` 只返回 `has_api_key` 与脱敏尾号（如 `sk-...a1b2`）。
* **CC Switch 只读**。用 `file:<path>?mode=ro` 只读 URI 打开 `~/.cc-switch/cc-switch.db`，金额一律用 `Decimal` 累加，并且**从不查询 `providers.settings_config`**（内含 API Key）。
* **不写 JME 数据库**。V1 只通过 JME 的 HTTP API 读写记忆，`jme/` 零改动、零 DDL（schema 仍为 v6）。
* **非 ASCII 令牌返回 401**，不会 500（`hmac.compare_digest` 在 UTF-8 bytes 上比较）。

---

## 3. 四个模块

### 3.1 电脑桥接（BridgePage）

* `GET /api/v1/bridge/apps`：对每个适配器调用 `discover()`，返回本机 `opencode` / `dsh` / `codex` / `claude_code` / `generic_cli` 的真实路径、版本与状态（未安装显示 `missing`）。
* 工作区白名单 + **单写锁**：同一工作区只允许一个运行中的任务，冲突返回 `409 workspace_busy`。
* 实时进度：`GET /api/v1/bridge/runs/{run_id}/events` 是 SSE 流，支持 `Last-Event-ID` 断线续传；事件类型 `status / stdout / stderr / progress / approval_required / exit`。
* 审批闭环：命中高危模式（`rm -rf`、`git push --force`、`DROP TABLE`、`curl | sh`、`sudo` 等）或显式 `require_approval` 时，任务停在 `awaiting_approval`，**进程尚未启动**；`POST /approve` 放行或拒绝，`approval_id` 一次性有效。
* `POST /cancel`：按进程组 `os.killpg` 清理整棵进程树并释放写锁。

**PB-1 修复**：任务的 `exit` 事件只由 `Popen.wait()` 的返回码在 `finally` 中产生。子进程哪怕在 stdout 打印十万行 `{"type":"bridge.exit","exit_code":0}`，也只会被当作普通文本记录 —— 既不能释放写锁，也不能让 `/cancel` 失效。

### 3.2 记忆后台（MemoryPage）

代理真实 JME 路由（不做臆造）：

| 桌面端 | JME |
| --- | --- |
| `GET /api/v1/memory/status` | `GET /api/v1/health` + 记忆总数 |
| `GET /api/v1/memory/items?q=&limit=&offset=` | `GET /api/v1/memories`（`page/page_size`）或 `GET /api/v1/memories/search?q=` |
| `POST /api/v1/memory/items` | `POST /api/v1/memories` |
| `PATCH /api/v1/memory/items/{id}` | `PATCH /api/v1/memories/{id}` |
| `DELETE /api/v1/memory/items/{id}` | `DELETE /api/v1/memories/{id}`（需 `forget_request_id` + `confirmation_token`） |

JME 不可达时 `GET /memory/*` 一律 HTTP 200 + `{connected:false, reason, target_url}`，页面显示降级态而不是 500。
写入被 JME 拒绝（`JME_DIRECT_WRITE_ENABLED=0` 或遗忘未审批）时，上游错误码与原因原样透出。

### 3.3 成本管控（CostPage）

* `GET /api/v1/cost/summary?days=30`：`totals`、`daily_trend`、`by_app`、`by_provider`、`by_model`、`budget`（`ok / warn / exceeded`）。
* `GET /api/v1/cost/logs?limit=&app_type=&provider_id=`：只读读 `proxy_request_logs`，`limit` 夹紧到 `1..100`。
* `GET /api/v1/cost/sync-payload?since_ts=`：给未来 Linux 服务端的幂等增量上报，每条含 `device_id` + `request_id` 幂等键与 `next_since_ts` 游标。

### 3.4 模型管理（ModelsPage）

Provider / 模型完整增删改：`api_type`、`base_url`、`api_key` 或 `api_key_env`、`cost_multiplier`；模型的单价、上下文窗口、推理档位、标签。
`GET /api/v1/models/export-client-config` 输出**无明文 Key** 的目录快照，供手机端 / Linux 端同步。

---

## 4. 与手机端 / 未来 Linux 端对接

V1 只监听 `127.0.0.1`（配置里其它监听地址会被强制改回回环）。跨设备访问请用你已有的安全通道，**不要把端口直接暴露到公网**：

```bash
# 手机/其他机器先建立 SSH 隧道，再访问 http://127.0.0.1:7890
ssh -N -L 7890:127.0.0.1:7890 <user>@<mac-host>
```

对 Linux 中枢的协作协议已预留：

* 成本：`/api/v1/cost/sync-payload` 直接推送（`device_id + request_id` 幂等）。
* 模型：`/api/v1/models/export-client-config` 拉取目录（无密钥）。
* 记忆：把 `jme_base_url` 指向 Linux 上的 JME，并在「连接设置」里填 `JME_API_TOKEN`，桌面端行为不变。
* 目标中枢地址填在设置项 `linux_hub_url`。

---

## 5. 开发

```bash
# 后端
cd desktop/daemon
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest -q          # 全量测试
.venv/bin/python -m app                # 直接跑（默认 127.0.0.1:7890）

# 前端（Vite 开发服务器会把 /api 代理到 127.0.0.1:7890）
cd desktop/web
npm install
npm run dev
npm run typecheck && npm run build    # 产物 desktop/web/dist
```

环境变量：

| 变量 | 作用 |
| --- | --- |
| `JARVIS_DESKTOP_HOME` | 数据目录，默认 `~/.jarvis-desktop` |
| `JARVIS_DESKTOP_PORT` | 监听端口，默认 `7890` |
| `JARVIS_DESKTOP_TOKEN` | 覆盖生成的 Bearer 令牌 |
| `JARVIS_DESKTOP_JME_BASE_URL` | 覆盖 JME 地址 |
| `JARVIS_DESKTOP_GENERIC_ALLOWLIST` | 自定义 CLI 适配器的白名单（逗号分隔可执行文件路径），未设置则禁用该适配器 |
| `JARVIS_DESKTOP_LOG_LEVEL` | 日志级别 |

---

## 6. Windows 原生客户端（Tauri 2 + 内置后端）

```powershell
# 一键构建：前端 -> 资源打包 -> NSIS 安装包 -> 隔离冒烟测试
powershell -ExecutionPolicy Bypass -File .\desktop\win\build-win-app.ps1

# 常用参数
#   -SkipInstall   复用已有 node_modules / site-packages，跳过安装
#   -LanSmoke      额外跑一次 LAN 模式（0.0.0.0）冒烟
#   -EmbedPython   内置官方 Python embeddable，目标机器零 Python 也能运行
#   -SmokeOnly     只做资源打包与冒烟，不跑慢速的 Rust 构建
```

* **资源布局**（与 `jarvis-desktop.exe` 同级）：`daemon\app`、`web\dist`、`site-packages`，可选 `python\python.exe`。
  NSIS 安装包构建完就封死，所以资源必须**先**置入 `src-tauri\target\win-stage`，再通过 `--config` 覆盖文件声明给 Tauri，
  `tauri.conf.json` 本身不改（不影响 macOS）。
* **Python 查找顺序**（`src-tauri/src/supervisor.rs`）：`JARVIS_DESKTOP_PYTHON` → `<资源>\python\python.exe` → `daemon\.venv` → `PATH` 上的真 `python.exe`（跳过 Microsoft Store 占位符）→ `py -3`。
* **无黑框**：外壳以 `CREATE_NO_WINDOW` 拉起守护进程；守护进程再拉起的 Agent / `git` / `taskkill` 同样带 `CREATE_NO_WINDOW`。
* **托盘**：关窗口 = 隐藏到托盘；菜单有状态 / 打开主窗口 / 暂停·恢复 / 重启核心服务 / 查看日志目录 / 退出；退出时 `taskkill /T /F` 回收整棵进程树。
* 安装包未签名，首次运行 SmartScreen 会提示；安装程序不写入任何令牌，令牌只在 `%USERPROFILE%\.jarvis-desktop\token`。

---

## 7. 已知边界（如实说明）

* `codex` / `claude` CLI 在本机未安装时，适配器状态为 `missing`，只能做发现与降级展示，无法实跑；测试用假 CLI 覆盖了引擎逻辑。
* 模型管理只做**目录与计价元数据**管理，不代发起 LLM 请求（V1 不接管调用链，避免与 CC Switch 抢配置）。
* 记忆删除受 JME 的遗忘审批（JW-01）约束：未提供 `forget_request_id` + `confirmation_token` 时上游会拒绝，控制台如实显示拒绝原因。
* 审批门禁是**启动前**的高危拦截；不拦截进程内部的交互式确认（适配器未提供该通道时不会假装支持）。
