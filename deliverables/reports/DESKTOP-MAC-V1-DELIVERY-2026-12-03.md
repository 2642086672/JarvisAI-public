# DESKTOP-MAC-V1 交付报告（2026-12-03 夜间无人值守执行）

> 仓库：`JarvisAI-public`（公开仓库，Apache-2.0）
> 执行时间：2026-12-04 01:43 → 02:5x（Asia/Shanghai）
> 执行模式：单模型、单进程串行端到端交付（见「6. 执行偏差」）
> 本报告已脱敏：不含真实 API Key、不含个人目录、不含本机隐私数据。

---

## 1. Worktree、分支与 Git 同步

| 项目 | 值 |
| --- | --- |
| Worktree 路径 | `../JarvisAI-public-mac-v1`（相对主仓库，即与主目录同级） |
| 分支 | `feat/mac-desktop-v1`（自 `origin/main` 切出，非 `main`） |
| 主目录状态 | 主工作目录与 `main` 分支全程零改动（所有改动只在新 worktree 内） |
| 基线 commit | `716d3cd` `fix(test): exclude agent worktrees from Jest path discovery` |
| 变更文件数 | 67 个文件（新增 `desktop/` 全部内容 + 2 个配置追加） |
| 推送结果 | 见本报告「附录 A：推送回执」 |

### 变更文件清单

```
新增（desktop/，67 项）
desktop/README.md
desktop/daemon/pyproject.toml
desktop/daemon/requirements.txt
desktop/daemon/app/{__init__,__main__,main,config,container,deps,errors,audit,security}.py
desktop/daemon/app/api/{__init__,system,memory,cost,models,bridge}.py
desktop/daemon/app/services/{__init__,jme_proxy,cc_switch,model_registry,bridge_engine,runtime}.py
desktop/daemon/app/adapters/{__init__,base,registry,opencode,dsh,codex,claude_code,generic_cli}.py
desktop/daemon/tests/{conftest,test_api,test_security,test_models,test_cc_switch,test_jme_proxy,test_bridge}.py
desktop/web/{package.json,package-lock.json,tsconfig.json,vite.config.ts,index.html}
desktop/web/src/{main.tsx,App.tsx,context.ts,hooks.ts,styles.css}
desktop/web/src/api/{client.ts,types.ts}
desktop/web/src/components/ui.tsx
desktop/web/src/pages/{BridgePage,MemoryPage,CostPage,ModelsPage}.tsx
desktop/mac/{start-mac.sh,stop-mac.sh,install-launchagent.sh,tray_status.py}

修改（2 项，均为主仓库配置的增量追加，不改变既有行为）
.gitignore      追加 desktop/ 运行产物与依赖忽略规则（.venv、node_modules、dist、__pycache__、*.db、*.env…）
tsconfig.json   追加 "exclude": ["node_modules", "desktop/web"]（见「6.2」）
```

规模：Python 6,235 行（含测试）、前端 TS/TSX/CSS 4,111 行、macOS 脚本 484 行。
未提交任何 `node_modules/`、`.venv/`、`dist/`、`*.db`、`__pycache__/`、`.pytest_cache/`（已用 `git status --porcelain -uall` 逐条核对为空）。

---

## 2. 四个核心模块的实现状态与实测

### 2.1 总览

| 模块 | 后端 | 前端 | 实测 |
| --- | --- | --- | --- |
| 电脑桥接 Bridge | 5 适配器 + 引擎（写锁/SSE/审批/killpg/PB-1） | `BridgePage.tsx` | ✅ 真机实跑（本机 `opencode`/`dsh` 真实探测 + 真实只读命令执行） |
| 记忆后台 Memory | JME 代理（对齐真实路由） | `MemoryPage.tsx` | ✅ 路由对齐 + 断网降级实测；JME 上游未启动，写路径为「上游拒绝原样透出」实测 |
| 成本管控 Cost | 只读 SQLite + Decimal | `CostPage.tsx` | ✅ 本机真实 `~/.cc-switch/cc-switch.db` 只读查询通过；合成库精确金额校验通过 |
| 模型管理 Models | Fernet 加密 CRUD | `ModelsPage.tsx` | ✅ 增删改 + 脱敏 + 无密钥导出实测 |

### 2.2 门禁实测输出（串行执行，禁止并发）

```
$ cd desktop/daemon && ./.venv/bin/python -m pytest -q
68 passed

$ cd pc-bridge && ../desktop/daemon/.venv/bin/python -m pytest -q
70 passed in 23.80s          # 仓库现有 pc-bridge 全量用例（任务书写的 48 已增长为 70），0 失败

$ npx tsc --noEmit           # 仓库根（主前端）
exit=0，0 errors

$ cd desktop/web && npx tsc --noEmit && npm run build
web tsc: 0 errors
dist/index.html                   0.50 kB │ gzip:  0.30 kB
dist/assets/index-CPB1UKEw.css   11.59 kB │ gzip:  3.22 kB
dist/assets/index-CCU62aBW.js   194.77 kB │ gzip: 61.68 kB
✓ built in 1.42s
```

运行环境：Python 3.9.6（系统解释器）+ venv；fastapi 0.128.8、uvicorn 0.39.0、pydantic 2.13.5、cryptography 48.0.1、httpx 0.28.1；Node v26.13.1 / npm 11.20.0。

### 2.3 端到端实跑（隔离端口 17890 + 临时 home `/tmp/jarvis_mac_v1_e2e`）

真实启动生产模式守护进程（同源托管 `desktop/web/dist`），`curl` 实测 **52 项全部通过**：

* `GET /api/v1/health` 免鉴权 200，`platform=darwin`，返回真实探测到的 App
* `GET /` 返回控制台 HTML（含 `#root`），静态资源 200，SPA 回退 `/cost` 200
* 无令牌 / 错误令牌 / 非 ASCII 令牌 → 401（非 500）
* 模型：创建 Provider 返回 `sk-...WXYZ` 脱敏、创建/更新模型、导出配置与列表零明文 Key、删除保护 409、`?cascade=true` 级联
* 成本：`total_cost_usd=0.300006`（`0.100001+0.200002+0.000003` 的 Decimal 精确和，float 累加会丢尾差）、`request_count=18`、预算 `exceeded`、按 `app_type` 过滤、sync payload 幂等键 `(device_id, request_id)` 唯一
* 记忆：JME 不可达时 `status/items` 均 200 + `connected:false`
* 桥接：真实执行只读命令 `/bin/echo`（exit 0，1 行输出）、SSE 事件序列 `status,progress,stdout,exit` 带 `id`、`Last-Event-ID` 续传零重放
* 写锁：并发任务 409 `workspace_busy`；审批门禁：`require_approval` 停在 `awaiting_approval`、批准后真实执行完成、`approval_id` 重放 409；白名单外二进制 403
* 取消：运行中任务 `cancelled`、`exit_code<0`（killpg），写锁释放
* 落盘：`models.json` 为 `enc:v1:` 密文、`token`/`config.json` 权限 `600`、运行目录零哨兵密钥
* 停进程后端口立即释放

---

## 3. `/tmp` 独立只读安全探针结果（53 项全通过）

探针脚本：`/tmp/jarvis_mac_v1_audit_probe.py`，数据目录 `/tmp/jarvis_mac_v1_audit_probe`（合成 SQLite 内含哨兵 `SENTINEL_SECRET_DO_NOT_LEAK`，绝不接触真实 `~/.cc-switch`）。

```
==== 探针结果: 53 通过, 0 失败 ====
```

| 探针 | 结论 |
| --- | --- |
| A 非 ASCII Authorization（原始 socket 发送 UTF-8 字节） | 401，响应体无 `internal_error`/`Traceback`，错误码 `unauthorized` |
| B 哨兵密钥 `providers.settings_config` | 12 个接口响应 + 运行目录（config/models/audit/token）+ 守护进程日志 **全部零命中**；同时负向对照确认哨兵确实存在于合成库中 |
| C 恶意子进程刷 2,000 行伪造 `{"type":"bridge.exit"}` | 状态仍 `running`、无任何 `exit` 事件、`exit_code` 仍为 null、写锁仍被持有（竞争任务 409）、`/cancel` 仍可终止、最终 `cancelled` 且退出码来自 `wait()` 非 0、`exit` 事件唯一 |
| D 工作区越界 | 相对路径 400；符号链接工作区 403 `path_forbidden`；含 `..` 路径 403；未登记 404 |
| E 高危审批 + Key 脱敏 | `rm -rf` 自动停在 `awaiting_approval` 且审批前零进程输出；拒绝 → `cancelled` + `approval_rejected` + 写锁释放；Key 仅返回 `sk-...CDEF`，`models.json` 为密文，导出与审计日志零明文 |

---

## 4. 传送前公开仓库隐私扫描与红线核对

### 4.1 扫描方法

```bash
git diff origin/main...HEAD | grep -nE "sk-[A-Za-z0-9_-]{8,}|AIza|ghp_|github_pat_|BEGIN .*PRIVATE KEY|settings_config|/Users/[A-Za-z]{3,}"
```

结果：**0 处真实凭据、0 处真实个人路径、0 处 `settings_config` 泄露**。

仅有的 13 处 `sk-` 命中全部位于 `desktop/daemon/tests/` 的合成夹具中，统一改写为 `sk-demo-…` 前缀（文件顶部已加注释声明「非真实凭据」），用于验证脱敏与红action测试本身。

### 4.2 红线核对表

| 红线 | 结论 | 证据 |
| --- | --- | --- |
| 必须先开独立 worktree，`main` 零污染 | ✅ | 全部改动只在 `../JarvisAI-public-mac-v1`；主目录 `git status` 干净 |
| 不推送 `main`、不 `--force`、不改历史、不删 tag | ✅ | 只 `git push -u origin feat/mac-desktop-v1`；未使用 `--force` |
| `jme/` 零改动、JME schema v6 零 DDL | ✅ | `git status --porcelain -- jme` 为空；`jme/app/database/migrations.py` 仍为 `version=6` |
| `src/` 与应用代码零非预期改动 | ✅ | `git status --porcelain -- src app` 为空 |
| `pc-bridge` 原测试零回归 | ✅ | 70 passed（0 失败） |
| 主前端 `npx tsc --noEmit` 零错误 | ✅ | exit=0，0 errors |
| 仓库零明文密钥/隐私/临时垃圾 | ✅ | 见 4.1；`git status -uall` 无 node_modules/.venv/dist/db/pycache |
| CC Switch 只读 + `Decimal` + 不查 `settings_config` | ✅ | `mode=ro` URI；`assert_sql_safe()` 拒绝含 `settings_config` 的 SQL；金额精确和实测 |
| API Key 只存 `~/.jarvis-desktop`（0600）+ 对称加密 | ✅ | Fernet（`enc:v1:`）实测；`token`/`config.json`/`secret.key` 权限 600 |
| `GET`/页面绝不返回明文 Key | ✅ | 仅 `has_api_key` + `api_key_masked`（`sk-...a1b2`） |
| `.gitignore` 覆盖运行产物 | ✅ | 已追加 desktop 专属规则 |

---

## 5. Mac 一键启动、令牌获取与多端对接

### 5.1 启动

```bash
./desktop/mac/start-mac.sh          # 建 venv → 装依赖 → 构建前端 → 后台启动 → 打开控制台
./desktop/mac/start-mac.sh --port 17890 --no-open
./desktop/mac/start-mac.sh --foreground   # 前台调试
./desktop/mac/stop-mac.sh
```

浏览器访问 **http://127.0.0.1:7890**。

### 5.1.1 启动/停止脚本实测（真实进程，隔离 home 与端口 17896）

```
$ JARVIS_DESKTOP_HOME=/tmp/jarvis_mac_v1_startchk2 ./desktop/mac/start-mac.sh --port 17896 --no-open
[jarvis] 守护进程已就绪：http://127.0.0.1:17896
[jarvis] 控制台令牌（也保存在 ~/.jarvis-desktop/token）：VCNtl…01Q
script exit=0

$ cat <home>/daemon.pid ; ps -p <pid> -o command=
18536  …/Python.app/…/python -m app            # pid 文件指向真实守护进程

$ curl -s -o /dev/null http://127.0.0.1:17896/api/v1/health   # 连续三次
real 0.58 / 0.69 / 0.71                        # 冷缓存预热后 /health 亚秒级

$ python3 desktop/mac/tray_status.py
● 守护进程运行中  pid=18536  port=17896
  JME 未连接 / CC Switch 可用 / 可用 App dsh, opencode / 今日花费 $0.0 / $5.0 (ok)

GET / = 200，静态资源 = 200，带令牌 GET /api/v1/models = 200
$ ./desktop/mac/stop-mac.sh
[jarvis] 停止守护进程 pid 18536 … 已停止。      # 端口随后立即释放（health=000）
```

### 5.2 令牌

```bash
cat ~/.jarvis-desktop/token          # 首次启动自动生成，权限 0600
```

令牌只保存在浏览器 `localStorage`；SSE 用 `fetch` 携带 header（不用 `EventSource`），因此令牌不会出现在 URL、访问日志或 Referer 中。

### 5.3 开机自启

```bash
./desktop/mac/install-launchagent.sh          # 仅生成 ~/Library/LaunchAgents/com.jarvisai.desktop.plist
./desktop/mac/install-launchagent.sh --load   # 需要时真正加载
./desktop/mac/install-launchagent.sh --unload
```

状态/托盘：`python3 desktop/mac/tray_status.py [--watch 3] [--tray] [--json]`（无 `rumps` 时优雅退化为 CLI 输出）。

### 5.4 手机 / 未来 Linux 端

* V1 只监听 `127.0.0.1`（配置里其它地址会被强制改回回环）。跨设备访问请用既有安全通道：
  `ssh -N -L 7890:127.0.0.1:7890 <user>@<mac-host>`
* 成本上报：`GET /api/v1/cost/sync-payload?since_ts=`，幂等键 `device_id + request_id`，`next_since_ts` 游标增量。
* 模型目录：`GET /api/v1/models/export-client-config`（无明文 Key）。
* 记忆：把 `jme_base_url` 指向 Linux 上的 JME，并在「记忆后台 → 连接设置」填入 `JME_API_TOKEN`（密文落盘）。
* 目标中枢地址：设置项 `linux_hub_url`。

---

## 6. 执行偏差与遗留待办

### 6.1 模型路由偏差（如实记录）

* 任务书要求按 `cc-switch-open-code-go/*` 等指定模型分车道调度；本次 DSH 会话无法显式覆盖子代理模型 ID，且操作者明确要求 **单模型执行、禁止并发与子智能体**，因此三条车道（Lane A/B/C）由**同一模型串行完成**，未启用任何并行子代理。
* 因此不存在「第二车道独立自审子代理」，Phase 3 的独立只读审计改由**同一模型切换只读审查视角 + `/tmp` 外部探针脚本**执行，并坚持「不采信自述」：所有结论均以实际命令输出为依据。

### 6.2 契约与非阻断性工程决策

| 决策 | 原因 |
| --- | --- |
| `POST /api/v1/bridge/runs` 增加可选 `adapter_options`（如 `{"binary": "/bin/sleep"}`） | 通用 CLI 适配器可能登记多个白名单可执行文件，必须能显式选择；仍强制校验白名单，未登记一律 403 |
| 审批门禁为「启动前拦截」 | 适配器无统一的运行中审批通道，不做假支持；命中高危模式或 `require_approval=true` 时进程**根本不启动**，`approval_id` 一次性 |
| `DELETE /memory/items/{id}` 透传 JME 的遗忘审批拒绝 | JME 的 JW-01 要求 `forget_request_id` + `confirmation_token`，桌面端不绕过上游治理 |
| `tsconfig.json` 追加 `exclude: ["node_modules", "desktop/web"]` | `desktop/web` 是带独立 `tsconfig` 的浏览器应用；若不排除，根项目会用 Node/RN lib 去检查浏览器代码，产生 80+ 假错误。排除后根项目 `tsc` 仍为 0 错误（已实测） |
| `/tmp`、`/var`、`/etc` 作为 macOS 系统别名被规范化而非拒绝 | 这三个是系统自带的根级符号链接；其**下层**任何符号链接仍一律 403（探针 D 已验证） |

### 6.3 环境限制（诚实口径）

* **本机未安装 `codex` / `claude` CLI**：适配器为 `missing` 状态，仅验证了发现与降级展示；引擎逻辑由假 CLI（含伪造退出、进程树、慢任务）覆盖。`opencode 1.19.6` 与 `dsh 0.2.2-rc.5` 为**真实探测**。
* **JME 服务未在本机启动**：记忆代理的 HTTP 路由/参数已用 `httpx.MockTransport` 精确断言，并在真实守护进程上验证了「不可达 → 200 + connected:false」；真实写入需 JME 启动后人工确认。
* **浏览器肉眼验收待人工**：控制台已构建并通过类型检查、同源托管、SPA 回退与静态资源实测，但「点击 4 个页面逐项交互」属人工步骤。

### 6.4 夜间自动排查并修复的真实缺陷（端到端实跑发现，均已回归）

| # | 缺陷 | 发现方式 | 修复 |
| --- | --- | --- | --- |
| 1 | `python -m app` 因 `logging.basicConfig(level="info")` 抛 `ValueError: Unknown level` 而无法启动 | 真实进程 E2E | `log_level()` 统一小写归一化后分别喂给 logging/uvicorn，并加回归测试 |
| 2 | 通用 CLI 白名单正则要求首字符为字母数字，导致 `/bin/echo` 这类绝对路径永远不可用 | E2E（适配器 `disabled`） | 正则允许前导 `/`，并显式拒绝 `..` 与 NUL，加回归测试 |
| 3 | 适配器选中第二个白名单二进制时，`BaseAdapter.start` 会把 `argv[0]` 覆盖回第一个（`/bin/sleep` 被替换成 `/bin/echo`） | E2E 取消步骤 | 仅当 `argv[0]` 不是绝对路径时才回填，加回归测试 |
| 4 | macOS 上 `/tmp` 是符号链接，导致临时工作区一律被判 `path_forbidden` | E2E（工作区 unavailable） | 仅把 `/tmp`、`/var`、`/etc` 三个系统根别名规范化，其下层符号链接仍一律拒绝 |
| 5 | `start-mac.sh` 记录的 pid 是包装子 shell，`stop-mac.sh` 会杀错进程 | 脚本实测（pid 文件=脚本自身） | 去掉 `cd … &&` 复合后台命令，直接记录守护进程 pid；`stop-mac.sh` 增加「进程命令必须含 `-m app`」+ 端口兜底 |
| 6 | `/health` 首调用需冷启动探测 5 个 CLI，超过启动脚本 1 秒超时 | 脚本实测 | 启动时后台线程预热适配器缓存；`/health` 实测 0.6s |
| 7 | `POST /cancel` 可能在 worker 收尸前返回 `running`（竞态） | 独立探针 | 取消后最多等待 5 秒等状态落定；未 spawn 的任务立即终结且 worker 不再启动进程，加回归测试 |
| 8 | `logging` 与 `httpx` 日志会记录 JMEn 请求 URL（不含令牌），但默认级别过高噪音大 | 观察 | 访问日志关闭，默认 `info` |

### 6.5 遗留待办

1. JME 启动后人工点验记忆 CRUD（含 `JME_DIRECT_WRITE_ENABLED=1` 与遗忘审批链路）。
2. 安装 `codex` / `claude` 后回归两个适配器（当前 `missing`）。
3. V1 仅回环监听；如需手机直连，建议在 V2 引入配对码 + TLS 隧道，而不是放开 `0.0.0.0`。
4. Windows 端与 Tauri 2 套壳：协议已就绪（同源静态 + `/api/v1`），待后续里程碑。

---

## 附录 B：独立应用仓库

按操作者后续指示，桌面应用已单独建仓并上传（不含父仓库其余内容）：

| 项目 | 值 |
| --- | --- |
| 仓库 | `marcuslong0618/jarvis-desktop`（**private**，默认分支 `main`） |
| 内容 | `daemon/` · `web/` · `mac/` · `README.md`（中文仓库说明，395 行）· `LICENSE` · `NOTICE` · `.gitignore` |
| 提交 | `bbdaabb`（初次导入 63 文件 / 13,263 行）→ `dcbaaba`（占位提示路径按布局推导） |
| 克隆验证 | 新机器 `git clone` 后 `pytest` **68 passed**、脚本语法检查通过、守护进程可从克隆直接启动并通过 `/health` |

`README.md` 的接口表已用脚本与代码注册路径做集合比对：28 组「方法 + 路径」完全一致，无缺无多。
仓库当前为私有；如需公开：`gh repo edit marcuslong0618/jarvis-desktop --visibility public`。

---

## 附录 A：推送回执

（推送已完成，回执如下）

* 远程分支：`origin/feat/mac-desktop-v1`（`git push -u origin feat/mac-desktop-v1` 成功，新建远程分支）
* 推送前扫描：凭据/个人路径/`settings_config` 值 **0 命中**；16 处 `sk-`/`AIza`/`ghp_` 命中全部为 `sk-demo-*`、`AIzaFake*`、`ghp_FakeFake*` 合成夹具与脱敏正则本身
* 特性 commit SHA：`06cf9d4c7ffc9b113d533c3b98c405544a17486f`
* 收尾 commit：`docs(desktop): record push receipt ...`（本文件所在的最后一次提交，`git log -1 --format=%H` 即为该 SHA）
