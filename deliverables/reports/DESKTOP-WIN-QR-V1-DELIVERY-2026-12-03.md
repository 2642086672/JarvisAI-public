# DESKTOP-WIN-QR-V1 交付报告

- 任务书：`desktop_win_qr_v1_2026_12_03.md`（DESKTOP-WIN-QR-V1）
- 分支：`feat/win-desktop-qr-v1`
- 起点：`origin/feat/mac-desktop-v1` @ `6ed3334`
- Worktree：独立工作副本，未触碰主工作区
- 交付日期：2026-12-03

---

## 0. 三步开测指引

### 第 1 步：启动 Windows 守护进程

在仓库根目录执行（PowerShell，无需管理员）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\win\start-win.ps1
```

脚本会创建 `%USERPROFILE%\.jarvis-desktop\`、生成 Bearer Token（首次运行）、
以 UTF-8 子进程环境启动 uvicorn，并等待 `/api/v1/health` 返回 `platform=win32`。

预期输出末尾：

```
[ok] daemon listening on http://127.0.0.1:7890
[ok] token file: <用户目录>\.jarvis-desktop\token
```

失败时先看 `<用户目录>\.jarvis-desktop\daemon.log`。端口被占用时加
`-Port 17890` 换端口。

### 第 2 步：在电脑上生成配对二维码

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\win\tray-status.py --json
```

或打开控制台 Web 界面，点顶栏「配对手机」：

```
desktop\web> npm run dev
```

弹窗里确认：JME / JKG / 电脑工作台三行勾选项、地址为**局域网 IP**（不是
`127.0.0.1`）、倒计时 180 秒。二维码是本地用 `segno` 生成的 SVG，不请求任何
外部二维码服务。

### 第 3 步：手机扫码

1. 手机与电脑同一 Wi-Fi。
2. 系统相机对准二维码 → 点击弹出的 `jarvisai://` 链接（或复制二维码下方
   的配对链接，在 App「设置 → 扫码配对」里粘贴）。
3. 界面显示「已同步 jme / jkg / bridge（设备名）」，地址与令牌自动写入，
   **令牌只进 SecureStore，不显示、不入日志**。

验证：回到「设置 → 电脑工作台」看连接状态变为在线；「记忆 / 成本」页数据
开始加载。

---

## 1. 交付物清单

### 1.1 Windows 启动与运维（新增）

| 文件 | 作用 |
|---|---|
| `desktop/win/start-win.ps1` | 生成/复用 Token、启动守护进程、等待 health、输出日志路径 |
| `desktop/win/stop-win.ps1` | 按 PID 终止整棵进程树（`taskkill /T /F`），确认端口释放 |
| `desktop/win/tray-status.py` | 托盘/CLI 状态读取，支持 `--json` |
| `desktop/win/e2e-check.ps1` | 8 步真机 E2E 自检脚本 |

### 1.2 守护进程（新增 / 修改）

| 文件 | 状态 | 作用 |
|---|---|---|
| `app/sysinfo.py` | 新增 | 平台标识唯一来源：`platform_name()` / `platform_label()` / `refuses_permission_bits()` / `runtime_info()` |
| `app/adapters/process.py` | 新增 | `popen_kwargs()` / `terminate_tree()` / `pid_alive()` |
| `app/services/netinfo.py` | 新增 | 局域网候选 IP 探测 + `BENCHMARK_NET` 过滤 |
| `app/services/pairing.py` | 新增 | 配对会话：TTL、单次核销、失败锁定、脱敏审计、`segno` SVG |
| `app/api/pairing.py` | 新增 | 5 个配对路由 |
| `app/adapters/base.py` | 修改 | `resolve_executable()`、`windows_candidates()`、`child_env()` |
| `app/config.py` | 修改 | `BIND_HOST_ENV`、LAN opt-in、`sanitized()` |
| `app/services/cc_switch.py` | 修改 | 只读 SQLite URI（含 Windows 盘符转义） |
| `api/system.py`、`api/bridge.py`、`container.py`、`services/runtime.py` 等 | 修改 | 平台标识收口、工作区路径校验 |

### 1.3 Web 控制台

| 文件 | 作用 |
|---|---|
| `src/components/PairingPanel.tsx` | 配对弹窗：勾选服务、倒计时、二维码、状态轮询、取消 |
| `src/api/types.ts`、`src/api/client.ts` | 配对相关类型与请求 |
| `src/App.tsx`、`src/styles.css` | 侧边栏 / 顶栏入口与样式 |

### 1.4 手机端

| 文件 | 作用 |
|---|---|
| `src/services/pairing/pairingClient.ts` | `parsePairingUri` / `normalizeBaseUrl` / `claimPairingBundle` / `applyPairingBundle` / `verifyPairedServices` |
| `src/features/pairing/PairingScanPanel.tsx` | 剪贴板、粘贴、深链三路入口 |
| `app/pair.tsx` | `jarvisai://pair` 深链落点页 |
| `app/(tabs)/settings.tsx`、`app/_layout.tsx` | 设置页接入与路由注册 |
| `src/features/bridge/PcBridgeWorkbench.tsx` | 未配置时提供「扫码同步电脑设置」入口 |

### 1.5 文档

`desktop/README.md` 已改写为 macOS / Windows 双平台，新增平台差异对照表、
`win/` 目录说明与脚本用法。

---

## 2. 接口契约

前缀 `/api/v1`。除 `claim` 外全部需要 `Authorization: Bearer <token>`。

| 方法 | 路径 | 鉴权 | 说明 |
|---|---|---|---|
| GET | `/pairing/network-candidates` | Bearer | 返回手机可达的 IPv4 候选与提示 |
| POST | `/pairing/qr` | Bearer | 创建配对会话，返回 URI + SVG + 过期时间 |
| GET | `/pairing/status/{pair_id}` | Bearer | 轮询：`pending` / `claimed` / `cancelled` / `expired` |
| DELETE | `/pairing/session/{pair_id}` | Bearer | 电脑端取消 |
| POST | `/pairing/claim` | 无 | 手机端核销一次性码，只返回勾选启用的服务 |

二维码载荷**只有**这一种形态：

```
jarvisai://pair?v=1&url=<encodeURIComponent(base)>&code=<32 位一次性码>
```

不含任何长期 Token。`code` 为 32 字符 URL-safe 随机串。

### 2.1 安全性参数（实际取值）

| 参数 | 值 | 位置 |
|---|---|---|
| `DEFAULT_TTL_SECONDS` | 180 | `services/pairing.py` |
| `MIN_TTL_SECONDS` / `MAX_TTL_SECONDS` | 30 / 900 | 同上 |
| `MAX_FAILED_ATTEMPTS` | 5 | 同上 |
| `LOCK_SECONDS` | 300 | 同上 |
| `CODE_LENGTH` | 32 | 同上 |
| `MAX_ACTIVE_SESSIONS` | 32 | 同上 |

行为保证：

- **单次核销**：核销后进入 `_consumed`，重放返回 **410**；未知码返回 **401**，且错误消息不回显提交的 code。
- **失败锁定**：连续错 5 次锁住会话 300 秒；重放已核销的码不计入失败预算。
- **脱敏审计**：`audit.jsonl` 只写 `code_fingerprint`（`sha256:` + 8 位十六进制）与 `code_length`，从不写 code 或 token 明文。
- **只放行勾选服务**：`claim` 响应里只出现创建时勾选且启用的服务。

### 2.2 二维码本地生成

`services/pairing.py` 用 `segno`（纯 Python、离线）渲染 SVG，内联进响应。
`test_qr_svg_is_local_and_self_contained` 断言产物不含 `http://`、`<image>`、
`xlink:href`、`<script>`、`data:image`，因此 Web 侧可以安全地
`dangerouslySetInnerHTML`。

编码失败时先 `cancel` 会话再返回 500 `qr_render_failed`，不留悬挂的可用码。

---

## 3. Windows 适配要点

### 3.1 平台标识收口

原先 `container.health_snapshot()`、`api/bridge.py`、`bridge_engine.list_apps()`
各自硬编码 `"darwin"`。现在统一走 `app/sysinfo.py`，Windows 返回 `win32`。

### 3.2 进程控制

`app/adapters/process.py`：

- `popen_kwargs()`：Windows 用 `CREATE_NEW_PROCESS_GROUP`，POSIX 用 `start_new_session=True`；
- `terminate_tree()`：Windows 先 `taskkill /PID <pid> /T /F`，再退化为 `terminate()` → `kill()`；
- `pid_alive()`：Windows 用 `tasklist /FI "PID eq N" /NH /FO CSV` 精确比对第二个字段，并在入口拒绝 `<= 0` 的 PID。

`PID 0` 是 System Idle Process，普通的子串匹配会把它误判为存活，所以入口直接拒绝。
真实进程树终止已由 `test_win_compat.py` 验证：grandchild 进程也被杀掉。

### 3.3 CLI 探测

`base.resolve_executable()` 先 `shutil.which`，再按 `PATHEXT` +
`windows_candidates()` 尝试，`.exe/.cmd/.bat/.ps1` 都接受。

`WINDOWS_INSTALL_ROOTS` 只放通用模板，产品专属路径放
`WINDOWS_BINARY_ROOTS`（例如 opencode 的
`ai.opencode.desktop\resources\opencode-cli.exe`）。否则 `claude` / `codex`
会被误判为已安装，并报出 `opencode v2.4.3`。

子进程环境统一走 `base.child_env()`：`PYTHONIOENCODING=utf-8`、`PYTHONUTF8=1`、
`PYTHONLEGACYWINDOWSSTDIO=0`、`NO_COLOR=1`（仅 Windows）。

### 3.4 只读 `cc-switch.db`

`cc_switch.read_only_uri()` 在 Windows 上生成 `file:///C:/...?mode=ro` 形式，
盘符与反斜杠转义正确；缺失文件不会被意外创建。已用真实库验证。

全程**不读** `providers.settings_config`。

### 3.5 局域网监听是显式 opt-in

`config.sanitized()` 与 `api/system._validate_patch` 只在
`JARVIS_DESKTOP_ALLOW_LAN=1` 时接受 `0.0.0.0`。新增
`BIND_HOST_ENV=JARVIS_DESKTOP_BIND_HOST`，`config.load()` 用它覆盖 `listen_host`。

### 3.6 候选 IP 过滤

`netinfo.py` 增加 `BENCHMARK_NET = 198.18.0.0/15` 过滤。Clash / TUN 网卡会把默认
路由探测成 RFC 2544 基准地址 `198.18.0.1`，手机无法路由，绝不能写进二维码。
本机实测就是这种情况：`network-candidates` 返回空候选 + 手动填写提示。

---

## 4. 手机端

- **Token 只进 SecureStore**：复用 `src/services/security/apiKeyStore.ts` 的
  `getJmeTokenStore()` / `getPcBridgeTokenStore()`，不落 AsyncStorage、不进日志。
- **地址校验更严**：`normalizeBaseUrl()` 不复用 `normalizePcBridgeBaseUrl`——后者
  用 `[^\s/?#]+` 会放行 `http://user:pass@host`。配对地址会落盘并显示在界面上，
  所以凭据一律拒绝（`@` 不匹配、显式校验 scheme / host / port 范围）。
- **写顺序**：先地址后令牌。
- **可测试性**：`applyPairingBundle(bundle, deps = {})` 提供注入点
  （`repository` / `jmeTokenStore` / `pcBridgeTokenStore`），生产省略走单例，
  测试注入替身，避免真开 SQLite / Keychain。
- **深链只兑现一次**：`PairingScanPanel` 用 `useRef` 记录已处理的 URI。
  一次性码被重放会显示「已使用」，那是假故障。
- **无 `expo-camera`**：走系统相机 + `jarvisai://` scheme 深链，界面兜底为
  剪贴板读取与手动粘贴。

---

## 5. 验证结果

### 5.1 守护进程 pytest

```
120 tests, 0 failures, 0 errors, 0 skipped
```

其中新增契约测试：

| 文件 | 项数 | 覆盖 |
|---|---|---|
| `tests/test_pairing.py` | 30 | URI 冻结契约、TTL 钳制、32 位码、QR 自包含、单次核销、过期 410、5 次锁定、401 不回显、只放行启用服务、状态轮询、取消、Bearer 强制 |
| `tests/test_win_compat.py` | 21 | 平台标识、进程树终止、PID 0 拒绝、可执行后缀、allowlist 真实路径、只读 URI、子进程环境 |

### 5.2 手机端 Jest

```
Test Suites: 1 skipped, 120 passed, 120 of 121 total
Tests:       4 skipped, 1275 passed, 1279 total
```

新增 `tests/unit/pairingClient.test.ts`（20 项）与
`tests/unit/pairingScanPanel.test.tsx`（4 项）。

> 注：全量跑用 `--maxWorkers=2`。默认并行度下本机会有 4 个纯渲染测试套件因
> 5 秒超时抖动失败；单独运行这 4 个套件是 37 项全绿，属 CPU 争用，与改动无关。

### 5.3 类型检查与构建

| 项目 | 命令 | 结果 |
|---|---|---|
| 手机端 | `.\node_modules\.bin\tsc.cmd --noEmit` | exit 0 |
| Web 控制台 | `npm run build`（`tsc --noEmit && vite build`） | exit 0，40 modules，gzip 64.38 kB |
| 手机端 lint（本次新增/修改文件） | `eslint <files>` | exit 0 |

`expo lint` 全仓库有 14 个 error（`setState synchronously within an effect`），
分布在 12 个**本次未改动**的文件里。用基线 worktree 对照，基线同样是
14 errors / 37 problems，数量完全一致——既有问题，不在本次范围。

### 5.4 Windows 真实 E2E

`desktop/win/e2e-check.ps1` 在端口 `17890` 跑通 8 步，stderr 为空：

```
1. health              platform = win32 / Windows / runtime=win32
2. network-candidates  ips = (空)，lan_enabled=False，提示手动填写
3. POST pairing/qr     ttl=180，code 长度 32，qr_svg 内联，jme_url=192.168.1.10（非 127.0.0.1）
4. POST pairing/claim  (无 Bearer) 返回 jme/jkg/bridge 三项
5. replay claim        status = 410
6. audit.jsonl         contains code? False   contains token? False
7. 真实命令执行        apps available=3，generic_cli:ready，exit_code=0，lines=2
8. 取消路径            settled=cancelled exit=1，进程树被杀
```

第 7 步的 `generic_cli:ready` 是 allowlist 修复生效的直接证据：修复之前同一
步骤报的是 `generic_cli:disabled`，而白名单环境变量其实一直是配好的。

跑完确认：残留守护进程 0、`17890` 已释放、无游离 `cmd/ping` 进程。
脚本从 `$PSScriptRoot` 自行推导仓库根目录（可用 `-RepoRoot` 覆盖），
文件内不含任何本机绝对路径。

---

## 6. 安全与隐私扫描

### 6.1 隐私

- 新增/修改文件不含真实用户名、本机用户目录绝对路径、下载目录名或个人昵称。
- `git diff` 里唯一命中用户目录模式的是文档中的通用示例，作者名写的是 `me`，
  不是真实用户名。
- 审计日志不含 code / token 明文；`fingerprint()` 输出 `sha256:` + 8 位十六进制，不可逆。

### 6.2 `check-secrets`

- 基线 `6ed3334`：1115 项（该扫描器在本仓库本来就一直失败）。
- 本次改动后：1155 项，**净增 40 项**，已逐条人工核对，**全部**是变量名、类型
  注解、测试替身或运行时读取（例如 `token = str(body.get(...))`、
  `saveJmeToken: async () => undefined`），没有一例硬编码的真实密钥。
- 修复了扫描器的一个真实缺口：虚拟环境目录原先不在排除列表里，导致
  `desktop/daemon/.venv` 里的第三方库带来 900+ 条噪声。现排除 `.venv` / `venv`，
  但**保留** `__pycache__` 在扫描范围内（`.pyc` 仍需按二进制扩展名上报，
  否则会掩盖真实问题）。

### 6.3 仓库卫生

- `desktop/daemon/.venv` 被 `.gitignore` 覆盖，`git ls-files` 确认未被跟踪。
- `expo lint` 曾自动把 `eslint` / `eslint-config-expo` 写入 `package.json`，
  已 `git checkout` 还原，不在本次交付范围内。

---

## 7. 回归保护

| 约束 | 落实方式 |
|---|---|
| 不破坏 Mac 端 | `desktop/mac/` 未改动；POSIX 分支保留，平台差异走条件分支 |
| POSIX-only 断言 | 改为平台条件；权限位断言走 `assert_private_mode()` |
| `jme/` schema 零 DDL | 未新增任何迁移或 DDL |
| 不写生产库 | 测试用临时目录 / 内存库；`cc-switch.db` 只读打开 |
| 原有测试 | daemon 120 项、手机端 1275 项全绿 |

---

## 8. 执行偏差

### 8.1 模型路由

任务书要求优先 `cc-switch-open-code-go/deepseek-v4.1-flash`、
`claude-haiku-5-5`、`muse-ember-1.0`，禁用 `qianwen/*`、`claude-sonnet-5-5`、
`gemini-4-hydrogen`、`gpt-6.1-terra`、`mimo-v2.6-flash`、`gpt-6.2-sol`。

**偏差登记**：本次执行环境未暴露上述路由的模型选择接口，无法在会话内指定
provider/model，因此实际由当前会话默认模型完成，未使用任何被禁用的模型。
所有代码、测试、报告均为本会话产出，不涉及外部模型调用。

### 8.2 相对任务书的实现选择

| 项 | 任务书 | 实际 | 原因 |
|---|---|---|---|
| 失败计数维度 | 未明确 | 单一全局计数，成功后清零 | 按 IP 计数可被换 IP 绕过；配对是单机单次场景 |
| 已核销码重放 | 401/410 | 410，且不计入失败预算 | 与"未知码 401"区分，避免正常重放触发锁定 |
| 局域网默认 | — | 默认关闭，需 `JARVIS_DESKTOP_ALLOW_LAN=1` | 避免无意暴露到局域网 |
| 扫码方式 | — | 系统相机 + 深链，无 `expo-camera` | 仓库未安装该依赖，深链方案零新增依赖 |
| E2E 脚本 | 任务书未要求 | 新增 `desktop/win/e2e-check.ps1` | 需要在真机验证 8 步链路，脚本可复跑 |

### 8.3 发现并修复的真实缺陷

| 缺陷 | 影响 | 修复 |
|---|---|---|
| `generic_cli` 白名单用 POSIX 形状正则 | Windows 上 8.3 短名（`<USER>~1`）、含空格或中文的目录全部被拒，适配器静默 `disabled` | 改为只拒控制字符 + 长度上限，由文件系统判定可执行性；补 3 项回归测试 |
| `pid_alive()` 子串匹配 | `PID 0`（System Idle）被误判为存活 | 入口拒绝 `<= 0`，Windows 走 `tasklist` CSV 精确比对 |
| 托盘脚本同样的子串匹配 | 同上 | 同步修正 |
| 默认路由探测到 `198.18.0.1` | Clash/TUN 网卡导致二维码写入手机不可达地址 | 过滤 `BENCHMARK_NET`，返回空候选 + 手动填写提示 |
| `PairingScanPanel` 依赖 `[props]` | 每次渲染都重建回调，深链 `useEffect` 反复触发，一次性码第二次必得 410 | 改为 `useRef` 记录已处理 URI，依赖收敛到 `onPaired` |
| `check-secrets` 未排除虚拟环境 | 900+ 条第三方库噪声淹没真实结果 | 排除 `.venv` / `venv`，保留 `__pycache__` |

---

## 9. 回滚

所有改动都在分支 `feat/win-desktop-qr-v1` 上，未推送 `main`，未使用 `--force`。

```powershell
# 放弃全部改动
git checkout feat/win-desktop-qr-v1
git reset --hard 6ed3334

# 或仅撤销工作区（保留分支）
git restore --source=6ed3334 --worktree --staged .

# 删除分支
git branch -D feat/win-desktop-qr-v1
git push origin --delete feat/win-desktop-qr-v1
```

运行时状态（可随时删除，会自动重建）：

```powershell
Remove-Item -Recurse -Force "$env:USERPROFILE\.jarvis-desktop"
```

---

## 10. 提交信息

```
feat(desktop): Windows support + desktop QR pairing center

- platform identity via app/sysinfo.py (win32/darwin/linux)
- process control: CREATE_NEW_PROCESS_GROUP, terminate_tree, tasklist pid_alive
- CLI discovery: PATHEXT windows_candidates, WINDOWS_BINARY_ROOTS
- pairing: 180s single-use codes, segno SVG, audit without secrets
- read-only cc-switch.db URI with correct Windows drive escaping
- LAN listen is opt-in (JARVIS_DESKTOP_ALLOW_LAN=1)
- phone: SecureStore-only tokens, deep-link + paste fallback
- desktop/win: start/stop/tray-status + 8-step real E2E script
```
