# JARVISAI-V2-UNIFIED-REFACTOR 交付报告

- 任务书：JARVISAI-V2-UNIFIED-REFACTOR（本地存档，不入库）
- 任务日期：2026-12-03；本报告记录日期：2026-12-04
- 分支：`feat/v2-unified-desktop-jme`，本地 HEAD `641d268`，另有 65 项未提交改动
- 基线：`main` @ `6f3df81`；已合并 `feat/win-desktop-qr-v1` @ `2c16cbf`
- 执行方式：AI 执行记录；**本报告为执行者自审，不是独立审计**
- **当前状态：未推送。** 代码与自动化测试已完成；Tauri 外壳未编译；真机测试未完成（服务已启动，待人工在手机上验证）。

---

## 1. 结论

| 项 | 状态 |
|---|---|
| 统一记忆（JME 双模、迁移、同步队列） | 代码完成，相关单测通过 |
| 桌面端发现 / 配对服务端 | 代码完成，单测通过（discovery 39、projects 34） |
| 手机端单开关、配对弹窗、远程项目聊天 | 代码完成，全量 Jest 通过，**未真机验证** |
| Windows / macOS 原生外壳（Tauri 2） | 代码完成，**未编译**（本机无 Rust） |
| 安装包内置核心（PyInstaller sidecar） | **未实现**（仓库无构建规格） |
| 公开仓库红线（本机路径、账户名） | 本分支自身引入的命中已修复；`main` 既有 178 个候选文件未清理，**阻塞推送**，见第 5 节与交接报告 |

---

## 2. 交付范围

### 2.1 桌面 daemon（`desktop/daemon`）
- 内嵌 JME：`app/services/embedded_jme.py`、`app/api/jme.py`（控制台路由，含只读导入）、容器注入。
- 发现与配对：`app/services/discovery.py`（6 位核对码、120 秒 TTL、5 次尝试、单次使用、重放宽限）、`app/services/devices.py`（设备令牌只存 SHA-256 摘要，明文只在配对应答中出现一次）、`app/api/discovery.py`。
- 项目与会话：`app/services/sessions.py`（转录存 `sessions.json`，原子写、0600，不进 JME）、`app/api/projects.py`（`/bridge/projects*`、`/bridge/sessions*`）。
- 鉴权分层：`app/deps.py`（控制台主体与设备主体两类）；`app/api/__init__.py` 三层路由（公开 / 设备可达 / 仅控制台）。
- 适配器声明 `supports_resume`（`app/adapters/base.py`、`generic_cli.py`）。
- CC Switch 只读：`app/services/cc_switch.py`，`mode=ro` URI，`Decimal` 计算，禁止 SQL 含 `settings_config`。

### 2.2 桌面 Web 控制台（`desktop/web`）
- 新增 `DevicesPage.tsx`、`ProjectsPage.tsx`；默认页改为项目页。

### 2.3 Tauri 外壳（`desktop/src-tauri`）
- 文件：`Cargo.toml`、`build.rs`、`tauri.conf.json`、`capabilities/default.json`、`ui/index.html`（引导页，经 IPC 轮询核心状态后跳转）、`src/main.rs`、`src/lib.rs`、`src/supervisor.rs`、`src/logs.rs`、`src/commands.rs`、`src/tray.rs`、`icons/`（由 `generate_icons.py` 生成）。
- 进程监督：Windows 用 `taskkill /T /F`；Unix 用 `kill -TERM` 后 1.5 秒 `kill -KILL` 进程组；退出码只认 `wait()`；子进程管道立即后台读取。
- 核心意外退出由 `watch_core` 每秒轮询发现，托盘文案同步。
- **状态：未编译。** `Cargo.lock` 未生成。

### 2.4 手机端（仓库根目录）
- 统一记忆：`types.ts`、`localAppJmeProvider.ts`、`remoteDesktopJmeProvider.ts`、`unifiedJmeService.ts`、`memoryRuntime.ts`、`unifiedChatMemoryProvider.ts`、`v008UnifiedMemory.ts`、`migrate.ts`（schema v8）、`unifiedMemoryStore.ts`、`chatEngineProvider.ts`（改接）。
- 配对与发现：`lanDiscovery.ts`、`apiKeyStore.ts`（`DesktopLink` 单条原子记录）、`discoveryRuntime.ts`、`PairingConfirmModal.tsx`（根布局挂载）、`desktopLinkStore.ts`、`DesktopLinkSection.tsx`。
- 设置页：单开关「是否接受服务端连接」，三个旧入口收进「高级连接」折叠区（`settings.tsx`），`_layout.tsx` 挂载配对弹窗。
- 远程 Agent 聊天：`remoteAgentClient.ts`（新增 `getRunDetail`、`mapRunEvents`）、`remoteSessionStore.ts`、`RemoteProjectSheet.tsx`、`RemoteRunBanner.tsx`、`RemoteTranscript.tsx`、`ProjectScopeBar.tsx`（双模式）、`ChatScreen.tsx`（远程分流，远程时隐藏模型选择器）。
- 依赖：仅新增 `expo-network ~58.0.6`（Expo SDK 58 内置模块）。

---

## 3. 已执行的验证（实际结果）

| 门禁 | 命令（工作目录） | 结果 | 退出码 |
|---|---|---|---|
| daemon 全量测试 | `.venv` 中 `python -m pytest --tb=short`（`desktop/daemon`） | 228 passed, 1 warning | 0 |
| pc-bridge 零回归 | `python -m pytest pc-bridge\tests --tb=short`（仓库根） | 69 passed, 1 skipped | 0 |
| 桌面 Web 类型检查 | `npx tsc --noEmit`（`desktop/web`） | 通过 | 0 |
| 桌面 Web 构建 | `npm run build`（`desktop/web`） | vite 5.4.21，42 modules，入口 JS 217.55 kB（gzip 69.29 kB） | 0 |
| 手机端类型检查 | `npx tsc --noEmit`（仓库根） | 通过 | 0 |
| 手机端全量 Jest | `npx jest --maxWorkers=2`（仓库根） | Suites：134 passed、1 skipped；Tests：1439 passed、4 skipped、**0 failed**；49.1 s | 无 FAIL |

补充说明：
- 首次全量 Jest 出现 1 个 5000 ms 超时（`tests/unit/chatQuickSwitch.test.tsx`），当时与安全扫描并行运行。单独运行 3/3 通过（该用例本身约 52 ms），无并发负载下重跑全量通过。判定为负载导致的假失败。
- Expo Go 兼容：相对 `main`，`package.json` 只新增 `expo-network`；未引入 `react-native-zeroconf`、`react-native-udp` 等原生模块。`expo-network` 在 SDK 58 的内置模块清单中。
- PB-1（进程退出码只认 `wait()`）：相关用例存在且通过，包括 `test_bridge.py::test_pb1_forged_exit_cannot_release_lock_or_end_run`、`test_successful_run_records_exit_code_and_output`、`test_failure_run_captures_nonzero_exit`，`test_projects.py::test_agent_turn_waits_until_the_run_is_terminal`，`test_win_compat.py::test_terminate_tree_is_a_no_op_on_an_already_exited_process`。
- 时序说明：最后一次 Python 改动（仅注释与 docstring）之后，已重跑 daemon 全量测试（228 passed）；TypeScript 文件自最后一次 Jest 运行（1439 passed）后未改动。

---

## 4. 未执行（NOT RUN）

| 项 | 原因 | 下一步 |
|---|---|---|
| Rust 编译 `cargo check` | 本机没有 Rust 工具链 | 安装 rustup，在 `desktop/src-tauri` 执行 `cargo check` |
| Rust 单测（23 个） | 同上。仅静态计数：commands 3、lib 6、logs 2、supervisor 9、tray 3，**未执行** | `cargo test` |
| `cargo tauri build --debug` | 同上 | 安装 tauri-cli 2.x 后执行 |
| 手机真机测试 | 需要人工操作手机 | 见第 6 节清单 |
| macOS 运行验证 | 无 Mac 环境 | 在 Mac 上验证 `killpg` 路径与 POSIX CLI 探测 |
| 安装包内置核心 | 仓库无 PyInstaller 规格；打包版 `jarvis-daemon` 路径不存在 | 单独任务：补构建脚本与打包验证 |
| `jme/` 旧版后端测试 | 本轮未纳入门禁，环境未配置 | 交接报告第 5 节列出了相关文件 |
| PowerShell 安全测试 `jme/scripts/test_lan_script_safety.ps1` | 本轮未运行 | 交接报告 5.4 节 |
| 独立审计 | 本报告为执行者自审 | 另派独立审阅者 |

---

## 5. 公开仓库红线（安全扫描）

| 检查项 | 结果 |
|---|---|
| 密钥形态字符串（分支范围） | 0 处 |
| `settings_config` 的真实 SELECT | 0 处。唯一命中是负面测试，断言守卫会拒绝该 SQL |
| CC Switch 只读与金额计算 | 使用 `mode=ro`，金额用 `Decimal`，不读取 `providers.settings_config` |
| 功能分支自身引入的本机路径 / 账户名命中（由 win 分支合并带入） | 4 处：3 处已修复（1 份交付报告表格与 2 处代码注释中的 8.3 短名示例改为占位符），1 处为误报（文件名中的一个探针目录名）。另外 `cc_switch.py` docstring 中的示例路径也已占位化 |
| `main` 既有的本机路径 / 账户名候选 | **178 个文件，未处理。** 其中包含通用英文 `Administrator` 的误报，实际需改的文件数以严格规则为准 |

关键事实：
- 远程 `origin/main` 与本地 `main` 都是 `6f3df81`，因此 `main` 既有内容已经公开。
- 清理功能分支无法移除这些公开内容。
- 历史没有改写。公开仓库页面显示 2 个 fork；改写历史也无法清除已 fork 副本中的内容。
- **结论：本分支暂不推送。** 必须先由负责人决定 `main` 既有内容的处理方式，见交接报告。

---

## 6. 真机测试：当前状态与清单

### 6.1 已在本机启动
- **守护进程**：仓库的 Windows 启动器 `desktop/win/start-win.ps1 -NoOpen`，LAN 模式，监听 `0.0.0.0:7890`。
  - 回环健康检查 `GET /api/v1/health` 返回 200。
  - 局域网地址的 `GET /api/v1/discovery/beacon` 返回 200，说明同一 Wi-Fi 下的手机可以发现电脑端。
  - `daemon.pid` 记录的是 venv 启动桩，真正监听端口的是其子进程。停止时要终止整棵进程树。
- **Expo 开发服务器**：`npx expo start --lan --port 8081`，后台运行，超时 8 小时。
  - 状态端点 `GET /status` 返回 200，内容 `packager-status:running`。
  - 连接地址与二维码在该后台任务的终端输出中，格式为 `exp://<LAN-IP>:8081`。

### 6.2 需要人工完成（管理员权限 / 手机）
1. **防火墙放行（必须，需管理员 PowerShell）**：
   `New-NetFirewallRule -DisplayName 'Jarvis Desktop 7890' -Direction Inbound -Protocol TCP -LocalPort 7890 -Action Allow`
   Expo 的 8081 端口启动器没有提示，手机若无法加载 bundle，同样放行 TCP 8081。
2. 手机与电脑连接同一 Wi-Fi。在 Expo Go（SDK 58）中扫描终端二维码，或手动输入 `exp://<LAN-IP>:8081`。
3. 手机 App → 设置 → 「是否接受服务端连接」开关打开。
   - 期望：自动发现电脑端。
4. 电脑端控制台 → 设备页 → 「配对连接」。
   - 期望：手机弹出确认框，显示 6 位核对码和电脑名。
   - 两端数字一致后，手机点「同意」。期望：电脑端设备列表出现该手机，配对完成。
   - 手机点「拒绝」。期望：电脑端立即显示「被拒绝」，而不是等待 120 秒。
5. 手机首页左上「远程项目」→ 选择项目。
   - 期望：列出电脑端项目及可用 Agent。
6. 发送一条消息。
   - 期望：顶部出现远程状态条；运行输出以等宽块实时显示；结束后折叠为正式回复。
7. 点击状态条「退出」。
   - 期望：回到本地聊天，恢复本地模型选择器。
8. 关闭「是否接受服务端连接」开关。
   - 期望：记忆继续走本地；配对关系不会被解除。
9. 「断开连接」。
   - 期望：配对记录被删除，记忆回到本地。

### 6.3 失败排查
- 手机搜不到电脑：防火墙未放行，或手机与电脑不在同一网段。
- 配对失败：核对码不一致，或超过 120 秒。在电脑端重新发起。
- 403 `console_only`：设备令牌访问了仅控制台路由。这是设计行为，手机端正常流程不应出现。
- Expo 无法加载：8081 未放行，或 Expo Go 版本与 SDK 不匹配。

### 6.4 停止与恢复
- 停止 Expo：结束其后台任务。
- 停止守护进程：读取 `%USERPROFILE%\.jarvis-desktop\daemon.pid`，执行 `taskkill /PID <pid> /T /F`。
- 恢复回环模式：`desktop\win\start-win.ps1 -BindHost 127.0.0.1`。启动器会把绑定写入 `config.json`，之后手动启动也会沿用这个设置，所以测试结束后必须执行这一步。

### 6.5 令牌
- 启动器会把**控制台令牌明文打印到终端输出**。本次测试的终端输出中已经出现过该令牌。
- 测试结束后应轮换控制台令牌。轮换方法**未验证**，需要负责人确认后执行。
- 令牌不得写入任何仓库文件、报告或提交信息。

---

## 7. 已知风险

1. Tauri 外壳未编译，可能存在编译错误。Rust 侧 API 已按 docs.rs（tauri 2.13.0）逐项核对，但没有经过编译器检查。
2. 打包版核心不存在（sidecar 未实现），安装包无法独立运行。
3. 手机端真机体验未知，局域网发现依赖防火墙放行。
4. `main` 既有的本机路径与账户名已经公开。清理只能影响未来的文件树，不能消除历史与 fork 中的内容。
5. 种子记忆 `jme/app/data/initial_memories.json` 的一条内容需要修改。若该条已导入过，重新导入会因文本变化新增一条，需要人工处理旧条目。
6. `deliverables/analysis/*.json` 是 JME 记忆导出快照，可能包含个人记忆内容。本轮只做了路径层面的检查，未做内容审查，保留与否需要负责人决定。
7. 启动器明文打印控制台令牌，这是设计缺陷，建议后续改为不打印。
8. 本报告为自审，不能代表独立审计结论。

---

## 8. 修改清单（四件套，按组）

### 组 A：分支自身引入的文案与注释（已修复）
- **MODIFIED**：`desktop/daemon/app/adapters/generic_cli.py`（注释）、`desktop/daemon/tests/test_win_compat.py`（注释）、`deliverables/reports/DESKTOP-WIN-QR-V1-DELIVERY-2026-12-03.md`（表格一格）、`desktop/daemon/app/services/cc_switch.py`（docstring）。
- **DIFF**：8.3 短名示例中的账户名段替换为 `<USER>~1`；`file:///…` 示例中的盘符与用户目录替换为占位符 `<DRIVE>`、`<HOME>`。
- **VERIFICATION**：daemon pytest 228 passed（最终复跑，退出码 0）。
- **ROLLBACK**：功能分支本地提交后，`git checkout <commit> -- <文件>`。

### 组 B：功能代码（本分支新增）
- **MODIFIED**：第 2 节列出的全部文件。`desktop/` 目录由 `feat/win-desktop-qr-v1` 合并引入，`main` 不包含该目录；手机端 `app/(tabs)/settings.tsx`、`app/_layout.tsx`、`ChatScreen.tsx` 等为改动。
- **DIFF**：以新增为主。手机端设置页与聊天页的旧入口保留在「高级连接」折叠区，没有删除既有能力。
- **VERIFICATION**：第 3 节全部门禁。
- **ROLLBACK**：推送前 `git reset --soft 6f3df81`（保留改动）；推送后 `git revert`，不改写历史。

---

## 9. 复现命令

```text
# daemon（在 desktop/daemon 下）
.venv\Scripts\python.exe -m pytest --tb=short
# pc-bridge（在仓库根）
python -m pytest pc-bridge\tests --tb=short
# 桌面 Web（在 desktop/web 下）
npx tsc --noEmit
npm run build
# 手机端（在仓库根）
npx tsc --noEmit
npx jest --maxWorkers=2
# Rust（待执行）
cd desktop/src-tauri
cargo check
cargo test
```

---

## 10. 交接与后续

- 交接报告：`deliverables/reports/CHORE-SCRUB-LOCAL-PATHS-HANDOVER-2026-12-04.md`，分支 `chore/scrub-local-paths`，基于 `main`。
- **推送条件**：先由负责人在 GitHub 上审核并合并清理分支；然后把 `main` 合并进 `feat/v2-unified-desktop-jme`；再次扫描为 0；才能推送功能分支。在此之前功能分支保持本地。
