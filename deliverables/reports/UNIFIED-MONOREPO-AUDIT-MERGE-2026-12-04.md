# JarvisAI V2 手机端 + 电脑端联合代码审核与单仓合并报告

- **日期**：2026-12-04
- **目标单仓**：`JarvisAI-public-v2-unified`（分支 `feat/v2-unified-desktop-jme`，未触碰 `main`，未执行 `git push`）
- **参考桌面仓**：`jarvis-desktop`（分支 `feat/v2-unified-desktop`，仅只读对比与合入，原目录保留）

---

## 一、双仓文件差异盘点（阶段 1）

以 `diff -rq` 排除 `.git` / `.venv` / `node_modules` / `dist` / `target` / `__pycache__` / `.pytest_cache` / `.DS_Store` 后，共发现 **13 个内容差异文件** 与 **3 个独立仓专属文件**（`.gitignore`、`LICENSE`、`NOTICE`，单仓已有对应文件，不重复合入）：

| 类别 | 文件 | 处理结论 |
|---|---|---|
| 已审核功能修复（合入单仓） | `desktop/daemon/app/adapters/opencode.py` | 合入：macOS 优先选用 OpenCode Desktop 内置 CLI（版本与 `opencode.db` 对齐） |
| 已审核功能修复（合入单仓） | `desktop/daemon/app/container.py`、`services/bridge_engine.py`、`services/model_registry.py` | 合入：将 Web 控制台配置的 Provider API Key 注入 Bridge 子进程环境（不覆盖显式环境变量） |
| 已审核功能修复（合入单仓） | `desktop/daemon/app/services/discovery.py` | 合入：重连 `announce` 时清空旧事件并过期残留 `pending` challenge，避免弹窗回放；允许 `decision="reject"` 无核对码拒绝 |
| 配套单测（合入单仓） | `desktop/daemon/tests/test_bridge.py`、`tests/test_discovery.py` | 合入：新增 4 项回归用例 |
| 平台提示与启动脚本（路径统一为单仓） | `desktop/mac/start-mac.sh`、`desktop/web/src/components/PairingPanel.tsx`、`desktop/web/src/pages/DevicesPage.tsx`、`desktop/README.md` | 合入并统一为 `./desktop/mac/start-mac.sh --lan` 单仓相对路径，同时修复 P0 问题 |
| 独立仓路径字面量差异（保留单仓写法） | `desktop/src-tauri/icons/generate_icons.py`、`desktop/src-tauri/src/supervisor.rs` | 保留单仓 `desktop/...` 路径提示，不回退 |

---

## 二、手机端 ↔ 电脑端接口契约联合审核

### 1. 局域网发现与配对（`/api/v1/discovery/*`、`/api/v1/pairing/*`）
- **契约对齐**：手机端 `src/services/pairing/lanDiscovery.ts`、`pairingClient.ts` 与桌面端 `desktop/daemon/app/api/discovery.py`、`pairing.py` 完全对齐（`/discovery/beacon`、`/discovery/announce`、`/discovery/events`、`/discovery/leave`、`/pairing/respond`、`/pairing/claim`）。
- **核心参数与鉴权分层**：
  - 6 位核对码（`new_code_digits` + `format_code`），`CHALLENGE_TTL_SECONDS = 120`，最多 5 次尝试，单次消费。
  - 严格三层鉴权（`desktop/daemon/app/api/__init__.py` + `deps.py`）：Tier 1 公开、Tier 2 控制台/设备令牌均可达、Tier 3 仅控制台令牌可达（设备令牌访问 Tier 3 返回 `403 console_only`，不误返回 `401` 触发手机重配对）。

### 2. 双模 JME 记忆接口（`/api/v1/jme/*`）
- **契约对齐**：手机端 `src/services/memory/remoteDesktopJmeProvider.ts` 与桌面端 `desktop/daemon/app/api/jme.py` 严格 1:1 对齐，覆盖 `/status`、`/memories`（`q` / `since_seq`）、`/memories/{id}`（CRUD）、`/sync`（幂等批量 upsert 离线队列）。
- **只读导入与鉴权**：`/api/v1/jme/import` 与 `/api/v1/jme/import/candidates` 挂载在 `console_router`（Tier 3，设备令牌 403 拒绝），源库严格 `?mode=ro` 打开。

### 3. 远程项目与 Agent 会话（`/api/v1/bridge/projects*`、`/api/v1/bridge/sessions*`）
- **契约对齐**：手机端 `src/services/bridge/remoteAgentClient.ts` 与桌面端 `desktop/daemon/app/api/projects.py`、`bridge.py` 完全对齐；消息追加（`POST /projects/{id}/messages`）与执行（`POST /sessions/{id}/runs`）分离，流式事件通过 `GET /bridge/runs/{id}`（含 `events`）与 SSE `/bridge/runs/{id}/events` 双通道支持。

### 4. CC Switch 成本接口（`/api/v1/cost/*` 与兼容别名）
- **发现的 P1 问题与修复**：
  - 桌面端原仅暴露 `/api/v1/cost/summary` 与 `/api/v1/cost/logs`，而手机端 `PcBridgeClient` 与 `ccSwitchSyncService.ts` 默认请求 `/api/v1/bridge/usage/cc-switch/summary` 与 `/logs`，且未在 legacy `pc_bridge` 缺失时回退读取 V2 `DesktopLinkStore` 设备令牌。
  - **已修复**：
    1. 在 `desktop/daemon/app/api/cost.py`（Tier 2，设备令牌可达）新增只读兼容别名 `/api/v1/bridge/usage/cc-switch/summary` 与 `/api/v1/bridge/usage/cc-switch/logs`，完整复用 `cc_switch.py` 的 `?mode=ro` 与 `Decimal` 汇总逻辑。
    2. 在 `src/services/cost/ccSwitchSyncService.ts` 中增加 `DesktopLinkStore` 回退解析，使 V2 局域网配对后的手机无需手工配置 legacy `pc-bridge` 即可同步电脑端 CC Switch 成本；并配合 `src/services/bridge/bridgeClient.ts` 兼容双路径。
    3. 新增 `desktop/daemon/tests/test_cc_switch.py::test_bridge_cc_switch_compat_routes` 单测验证设备令牌访问与零密钥泄露。

---

## 三、安全与兼容性红线核对

| 红线项 | 审核结论 | 关键证据 |
|---|---|---|
| `cc_switch.py` 严格只读 `?mode=ro` + `Decimal` + 零 `settings_config` | **PASS** | `connect_read_only` 强制 `?mode=ro`（含 `&immutable=1` 回退）；金额全链路 `Decimal`；`assert_sql_safe` 硬拦截 `settings_config` |
| `PB-1`（退出码只认 `wait()`，防 stdout 伪造） | **PASS** | `desktop/daemon/app/services/bridge_engine.py` 仅在 `finally` 块经 `process.wait()` 唯一签发 `exit` 事件 |
| 手机端 100% Expo Go 兼容 & Token 仅存 `expo-secure-store` | **PASS** | 根目录 `package.json` 零破坏性原生依赖；所有令牌集中封装于 `src/services/security/apiKeyStore.ts` 走 `expo-secure-store` |
| JME v6 Schema 零 DDL | **PASS** | 手机端 `v008UnifiedMemory.ts` 仅建自身 `jme_memories` 表；桌面端 `embedded_jme.py` 对外部旧 JME 库仅 `?mode=ro` 只读导入 |
| Mac/Win 启动脚本局域网监听与令牌安全（P0） | **已修复** | `desktop/mac/start-mac.sh` 新增 `--lan` 与 `JARVIS_DESKTOP_ALLOW_LAN=1` 识别，显式导出 `JARVIS_DESKTOP_ALLOW_LAN=1` 与 `JARVIS_DESKTOP_BIND_HOST="0.0.0.0"`；移除 `start-mac.sh` 与 `start-win.ps1` 的控制台令牌明文打印，改为仅提示令牌文件路径 |

---

## 四、串行验证结果（阶段 3）

| 验证项 | 命令 | 结果 | 详情 |
|---|---|---|---|
| `desktop/daemon` 单元测试 | `.venv/bin/python -m pytest -q` | **PASS** | 233 passed（含修复 macOS 跨平台测试断言 7 项 + 新增成本兼容路由 1 项） |
| `desktop/web` 类型检查与构建 | `npx tsc --noEmit && npm run build` | **PASS** | 0 errors，Vite 产物构建成功（`desktop/web/dist` 已 gitignore） |
| 根目录 TypeScript 检查 | `npx tsc --noEmit` | **PASS** | 0 errors |
| 根目录 Jest 全量测试 | `npx jest --maxWorkers=2` | **PASS** | 134 passed / 1 skipped（1439 passed / 4 skipped，0 failed） |
| 手机端变更专项复检 | `npx tsc --noEmit && npx jest ...` | **PASS** | 3 suites / 53 tests passed |
| `pc-bridge` 单元测试 | `python3 -m unittest discover -s tests -q` | **PASS** | Ran 70 tests — OK |
| `desktop/src-tauri` Rust 检查 | `cargo check` | **NOT RUN** | 本机未安装 Rust / `cargo`（`CARGO_NOT_INSTALLED`） |
| 本分支 diff 敏感信息与产物扫描 | `git diff` 密钥 / 本机路径 / `git status` 扫描 | **PASS** | 零真实密钥、零本机真实用户名路径、零 `node_modules`/`.venv`/`dist` 垃圾产物入库 |

---

## 五、遗留轻微项

1. `desktop/src-tauri` 因本机未安装 Rust 工具链，当前标注为 `NOT RUN`，需在配备 `cargo` 的构建机上补跑 `cargo check` / `cargo test`。
2. 历史归档目录 `deliverables/` 中存在早期证据 JSON 与单测假令牌样例，仓库自带全量脚本 `npm run check:secrets` 会对其进行宽松正则提示；本次已专项核验本分支全部工作区 `git diff` 与 `main...HEAD` 源码 diff，确认零真实密钥与本机路径泄露。
3. `desktop/mac/start-mac.sh` 在已有守护进程运行时会直接复用现有 PID；若需从 `127.0.0.1` 切换至 `--lan`（`0.0.0.0`），需先执行 `./desktop/mac/stop-mac.sh` 再以 `--lan` 启动。
