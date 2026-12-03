# JarvisAI P1 · JME-6 真机验收准备与 Git 检查点 · 交付报告

- 项目根目录：`D:\JarvisAI`
- JME 服务目录：`D:\JarvisAI\jme`
- 日期：2026-11-11
- 基线提交：`bd3361b feat(JME-5): memory reflection and lifecycle management`
- 结论：**JME 默认仍只监听 127.0.0.1；iPhone 必须走 LAN 测试模式才能访问。LAN 脚本可复用，但存在两个必须处理的缺陷（IP 自动探测错误、管理员权限提示不足）。Git 方案 A 的 28 个文件已全部核对存在，但不是可编译检查点，且工作区存在 5 处未忽略的敏感/垃圾项。本次未执行任何 git add / commit、未启动 LAN 服务。**

---

## 1. 网络监听现状

### 1.1 当前监听地址

```
TCP    127.0.0.1:8777         0.0.0.0:0              LISTENING       2492
```

- 服务进程 PID 2492，监听 `127.0.0.1:8777`（loopback only）。
- 默认配置来源：`jme/app/config.py:61` `host: str = "127.0.0.1"`；`jme/.env.example` 中 `JME_HOST=127.0.0.1`。
- `jme/app/config.py:169-176` 有保护：`JME_HOST` 为 `0.0.0.0`/`::`/`*` 时，若 `JME_ALLOW_REMOTE` 与 `JME_LAN_TEST` 均未开启，直接 `raise ValueError` 拒绝启动。

### 1.2 服务健康与鉴权实测

| 请求 | 结果 |
| --- | --- |
| `GET /health` | `{"status":"ok","version":"1.0.0","database_connected":true,"schema_version":5}` |
| `GET /api/v1/memories`（无 Token） | `HTTP 401` |
| `GET /api/v1/memories`（带 `jme/data/.jme_token`） | `HTTP 200` |
| `GET /api-test`（loopback 模式） | `HTTP 404`（LAN 页面未注册，符合预期） |

- `/health` 是设计上的免鉴权端点（`jme/app/api/routes/health.py:1` 注释「unauthenticated by design」）。
- `/api/v1/*` 全部走 `TokenAuth`（`jme/app/api/deps.py:28`）。
- `/api-test` 仅在 `JME_LAN_TEST=1` 时注册（`jme/app/main.py:86-97`）。

### 1.3 Windows 主机网络

| IP | 网卡 | 来源 | 防火墙配置文件 |
| --- | --- | --- | --- |
| `192.168.1.123` | WLAN | Dhcp | **Private**（Internet） |
| `192.168.137.1` | 以太网 8 | Manual | — |
| `172.23.16.1` | vEthernet (Default Switch) | Manual | — |
| `10.0.0.1` | cfw-tap | Manual | — |
| `198.18.0.1` | Meta | Manual | Public |
| `169.254.x.x` | 多个 | WellKnown | — |

- iPhone 真机应使用 **WLAN 的 `192.168.1.123`**（与 iPhone 同一 Wi-Fi 子网）。
- `172.23.16.1` 是 Hyper-V 虚拟交换机地址，iPhone 无法访问。
- `198.18.0.1`（Meta）防火墙配置文件为 **Public**，LAN 测试规则不会作用于它。

---

## 2. iPhone 访问条件

### 2.1 默认状态下 iPhone 无法访问

**明确结论：JME 默认只监听 `127.0.0.1`，iPhone 不能通过 Windows 局域网 IP 直接访问。**

- `127.0.0.1` 是 Windows 本机回环，iPhone 的 `localhost` 指向 iPhone 自己。
- 必须显式开启 LAN 测试模式（`JME_LAN_TEST=1`），服务才会 bind `0.0.0.0` 并注册 `/api-test` 页面。
- 本次未永久修改默认监听地址，默认值保持 `127.0.0.1`。

### 2.2 iPhone 端配置项

- 默认 Base URL：`src/types/jme.ts:47` `baseUrl: 'http://127.0.0.1:8777'`。
- 设置页 `src/features/jme/JmeSettingsSection.tsx` 提供：服务地址、API Token（SecureStore）、启用 JME、聊天前检索记忆、聊天后自动提取、候选审批 / 记忆管理入口。
- 健康检查 `checkJmeHealth()`（`src/services/jme/jmeProvider.ts:137`）逻辑：
  1. `settings.enabled` 为假 → `disabled`；
  2. SecureStore 无 Token → `missing_token`；
  3. 调 `/health` 成功 → `ok`；
  4. 异常 → `unreachable` / `unauthorized`。
- 即：**「已连接」必须同时满足 Base URL 可达 + Token 正确**。

### 2.3 真机访问的三个前提

1. iPhone 与 Windows 处于同一 Wi-Fi（`192.168.1.0/24`），Windows 侧网卡为 WLAN。
2. JME 以 LAN 测试模式启动（bind `0.0.0.0:8777`）。
3. Windows 防火墙对 Private 配置文件的 TCP 8777 入站放行。

---

## 3. LAN 测试启动与关闭命令

### 3.1 启动（必须以管理员身份运行）

```powershell
# 以「管理员身份」运行 PowerShell（否则 New-NetFirewallRule 会失败）
cd D:\JarvisAI\jme
$env:JME_LAN_TEST = "1"
powershell -ExecutionPolicy Bypass -File .\scripts\start_lan_test.ps1 -Subnet 192.168.1.0/24
```

- `-Subnet 192.168.1.0/24` 会把防火墙规则的 `RemoteAddress` 限制为该子网（`jme/scripts/start_lan_test.ps1:44-46`）。**建议带上**；不带则 Private 配置下任何远端 IP 都可访问。
- 脚本会设置 `JME_HOST=0.0.0.0`、`JME_PORT=8777`，然后启动 `python -m app`。
- 脚本会打印一行 `[JME] LAN URL (no token in the address): http://<自动探测IP>:8777/api-test`，**该 IP 不可信，见 3.3**。

### 3.2 启动后自检

```powershell
# 1) 监听地址应为 0.0.0.0:8777
netstat -ano | findstr :8777

# 2) 防火墙规则应存在且仅 Private
Get-NetFirewallRule -DisplayName 'JME-LAN-TEST-8777' |
  Select-Object DisplayName, Direction, Action, Profile, Enabled, RemoteAddress |
  Format-Table -AutoSize

# 3) LAN 页面应可访问（Windows 本机用局域网 IP）
curl.exe -s -o NUL -w "HTTP %%{http_code}\n" http://192.168.1.123:8777/api-test
```

### 3.3 启动脚本的两个缺陷（必须处理）

**缺陷 1：自动探测的 LAN IP 是错误的。**

`jme/scripts/start_lan_test.ps1:37-40` 的选 IP 逻辑：

```powershell
$ip = (Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
  Select-Object -First 1).IPAddress
```

实测该逻辑返回 `172.23.16.1`（vEthernet Default Switch，Hyper-V 虚拟交换机），**不是** iPhone 可访问的 WLAN 地址。原因：`Get-NetIPAddress` 的返回顺序不保证按网卡优先级，虚拟交换机排在 WLAN 之前。

处理：**忽略脚本打印的 URL，手动使用 `http://192.168.1.123:8777`**。可用 `ipconfig` 或以下命令确认 WLAN IP：

```powershell
Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias WLAN |
  Select-Object IPAddress, InterfaceAlias
```

**缺陷 2：管理员权限不足时脚本不退出，会继续启动服务。**

`New-NetFirewallRule` 需要管理员权限。脚本用 `try/catch` 包裹（`start_lan_test.ps1:48-56`），失败时只 `Write-Warning` 然后继续执行 `python -m app`。结果：服务 bind `0.0.0.0`，但防火墙没放行，iPhone 依然连不上，而屏幕上没有任何「失败」字样。

处理：
- 始终以管理员身份运行 PowerShell；
- 启动后必须执行 3.2 的自检，确认规则真的存在；
- 若看到 `Could not create the firewall rule automatically`，立即停止测试，不要把「服务已启动」当成「已开放」。

### 3.4 关闭与恢复

```powershell
cd D:\JarvisAI\jme
powershell -ExecutionPolicy Bypass -File .\scripts\stop_lan_test.ps1
```

`stop_lan_test.ps1` 的行为：
1. 按 `DisplayName = "JME-LAN-TEST-8777"` 删除防火墙规则（`Get-NetFirewallRule` 会匹配全部同名规则，因此当前两条重复规则会被一并删除）；
2. 调用 `stop.ps1`，按端口 8777 找到监听进程并 `Stop-Process`；
3. 提示用 `start.ps1` 重新启动（恢复 loopback only）。

恢复 loopback：

```powershell
cd D:\JarvisAI\jme
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
# 自检：netstat -ano | findstr :8777  →  127.0.0.1:8777
```

### 3.5 当前防火墙残留（测试前必须处理）

实测当前存在 **两条重复规则**：

```
DisplayName           Direction Action Profile Enabled
JME LAN Test TCP 8777 Inbound  Allow Private   True
JME LAN Test TCP 8777 Inbound  Allow Private   True
```

- 这是上次 LAN 测试的残留（`stop_lan_test.ps1` 未执行或执行后又被重建）。
- 当前服务 bind `127.0.0.1`，所以该规则暂不可被外部利用；但它意味着「端口已对 Private 网络开放」这一事实与「服务仅 loopback」不一致。
- 处理建议：测试前先清理，再走完整启动流程，保证状态可审计：

```powershell
Get-NetFirewallRule -DisplayName 'JME-LAN-TEST-8777' -ErrorAction SilentlyContinue |
  Remove-NetFirewallRule
```

- 本次未擅自删除该规则（任务要求不关闭防火墙、不启动长期 LAN 服务）。

---

## 4. 防火墙安全范围

| 项目 | 状态 |
| --- | --- |
| 网络配置文件 | 仅 Private（WLAN 实测为 Private） |
| 端口 | 仅 TCP 8777 |
| 方向 | Inbound |
| 动作 | Allow |
| 远端限制 | 可选 `-Subnet`；建议 `192.168.1.0/24` |
| 公网 | 不开放（WLAN 为 Private；Meta 为 Public，规则不适用） |
| 路由器端口映射 | 不修改 |
| Windows 防火墙 | 不关闭 |
| JME Token 认证 | 不修改（`/api/v1/*` 全程强制 Token） |
| 默认监听 | 保持 `127.0.0.1`，不永久修改 |
| LAN 测试页面 | 仅 `JME_LAN_TEST=1` 时注册；Token 只存页面内存，不进 URL / localStorage / Cookie / 日志 |

---

## 5. iPhone 14 Pro 真机验收步骤

### 5.0 前置

- Windows 侧：完成 3.1 启动 + 3.2 自检，确认 `0.0.0.0:8777` 且规则存在。
- 记录 Token：`Get-Content D:\JarvisAI\jme\data\.jme_token -Raw`（对应运行中的服务）。
- iPhone 与 Windows 连同一 Wi-Fi。

### 5.1 设置 JME Base URL

设置 → 长期记忆 · JME → 服务地址，填入：

```
http://192.168.1.123:8777
```

（不要用脚本打印的 `172.23.16.1`。）

### 5.2 保存 Token

- 在 API Token 输入框粘贴 `jme/data/.jme_token` 内容 → 点「保存 Token」。
- Token 只写入 iOS Keychain（SecureStore），不入库、不进日志。

### 5.3 测试连接

- 点「连接状态」行刷新。
- 预期：`已连接`。
- 若为 `鉴权失败` → Token 错；`缺少 Token` → 未保存；`无法连接` → Base URL / 防火墙 / 服务未开。

### 5.4 开启记忆检索

- 打开「启用 JME」。
- 打开「聊天前检索记忆」。

### 5.5 开启自动提取

- 打开「聊天后自动提取」。
- 默认提取模式为 `local`（`src/types/jme.ts:49`），不产生外部模型费用；消息长度低于 `minExtractLength=20` 会跳过。

### 5.6 完成跨会话记忆测试

1. 新会话发送一条包含明确事实的消息，例如「我从事物流快运行业，负责省区客服质管和理赔工作」。
2. 等待回复完成（提取是异步的，不阻塞聊天）。
3. 再开一个新会话，问一个需要该事实才能回答的问题，例如「我负责什么工作？」。
4. 预期：回复引用了上一条事实，说明检索注入生效。

### 5.7 查看记忆候选

- 设置 →「候选审批」→ 进入 `app/jme.tsx`。
- 或访问 Windows 本机 `http://192.168.1.123:8777/api-test`（LAN 页面）查看候选。
- 预期：步骤 5.6 的消息生成 PENDING 候选。

### 5.8 批准与拒绝候选

- 在「候选审批」页对 PENDING 候选点「批准」→ 写入正式记忆（ACTIVE）。
- 对另一条候选点「拒绝」→ 状态变 REJECTED，记录保留。
- 切换到「记忆列表」页，按状态筛选 ACTIVE / ARCHIVED / DELETED，确认批准项出现在 ACTIVE。

### 5.9 关闭 JME 服务，验证聊天降级

```powershell
cd D:\JarvisAI\jme
powershell -ExecutionPolicy Bypass -File .\scripts\stop.ps1
```

- 回到 iPhone，刷新「连接状态」→ 预期 `无法连接`。
- 发送一条消息 → 预期：**聊天正常完成**，不报错、不阻塞（检索失败降级为 null，提取失败仅记日志）。
- 重新打开 JME 后恢复。

### 5.10 停止 LAN 测试，恢复 loopback

```powershell
cd D:\JarvisAI\jme
powershell -ExecutionPolicy Bypass -File .\scripts\stop_lan_test.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

- 自检：`netstat -ano | findstr :8777` → `127.0.0.1:8777`；
- `Get-NetFirewallRule -DisplayName 'JME-LAN-TEST-8777'` → 无结果。

---

## 6. Git 方案 A 的准确文件范围

### 6.1 当前仓库状态

- 分支：`main`
- 最近提交：`bd3361b feat(JME-5): memory reflection and lifecycle management`
- `jme/`：已跟踪部分干净，仅 2 个未跟踪 scratch 文件（见 7.2）。
- 主应用：**19 个已跟踪修改 + 127 个未跟踪文件**（其中 `jme-backups/` 占 586 个，见 7.1）。

### 6.2 方案 A 原列表核对

报告 `JarvisAI-P1-JME-6-Memory-Integration-Report.md` 第 13.3 节的方案 A 共 **28 个文件**，本次逐一核对，**全部存在**：

| 类别 | 文件 |
| --- | --- |
| JME-6 新模块（10） | `src/types/jme.ts`、`src/services/jme/jmeClient.ts`、`jmeProvider.ts`、`memoryContextBuilder.ts`、`memoryRetrievalService.ts`、`memoryExtractionService.ts`、`src/stores/jmeStore.ts`、`jmeManagementStore.ts`、`src/features/jme/JmeSettingsSection.tsx`、`app/jme.tsx` |
| 接线文件（7） | `src/services/security/apiKeyStore.ts`、`src/services/repositories/contracts.ts`、`sqliteProviderRepository.ts`、`src/services/ai/chatEngine.ts`、`chatEngineProvider.ts`、`src/stores/chatStore.ts`、`app/(tabs)/settings.tsx` |
| 测试（9） | `tests/unit/jmeClient.test.ts`、`memoryContextBuilder.test.ts`、`memoryRetrievalService.test.ts`、`memoryExtractionService.test.ts`、`chatEngineMemory.test.ts`、`chatStoreMemoryExtraction.test.ts`、`jmeSettingsSection.test.tsx`、`tests/db/jmeSettings.test.js`、`tests/integration/jmeHttp.test.js` |
| 报告（1） | `deliverables/reports/JarvisAI-P1-JME-6-Memory-Integration-Report.md` |

### 6.3 方案 A 的编译缺口（重要）

**方案 A 原列表不能独立编译。** 7 个接线文件依赖多个未跟踪的 T1.5–T1.8 模块：

| 接线文件 | 依赖的未跟踪模块 |
| --- | --- |
| `src/services/ai/chatEngine.ts` | `@/services/budget/budgetGuard`、`@/services/budget/costMath`、`@/services/providers/openAICompatibleAdapter`、`@/services/providers/providerCatalog`、`@/types/persona`、`@/types/jarvis-contracts` |
| `src/services/ai/chatEngineProvider.ts` | （由 chatEngine 间接依赖） |
| `src/services/repositories/sqliteProviderRepository.ts` | `@/types/provider`、`@/types/jarvis-contracts` |
| `src/stores/chatStore.ts` | `@/services/repositories/providerRepositoryProvider`、`@/types/jarvis-contracts` |
| `src/services/repositories/contracts.ts` | `@/types/persona`、`@/types/provider`、`@/types/jarvis-contracts` |
| `src/services/jme/memoryContextBuilder.ts` | `@/types/persona` |

这些依赖会继续 cascade（provider / persona 模块自身又依赖 store、repository 等）。因此：

- 只提交方案 A 的 28 个文件 → checkout 后 `tsc` 报大量模块缺失；
- 要得到**可编译检查点**，必须纳入整个非敏感工作区。

### 6.4 推荐：方案 A′（完整可编译检查点）

范围 = 全部非敏感变更，即 **19 个已跟踪修改 + 124 个非敏感未跟踪文件**，排除 7.1 / 7.2 的敏感与垃圾项。

执行方式（显式排除，不用 `git add .`）：

```bash
cd D:\JarvisAI
git add -A -- \
  ':(exclude)data' \
  ':(exclude)jme-backups' \
  ':(exclude)JarvisAI.zip' \
  ':(exclude)jme/scratch_check.py' \
  ':(exclude)jme/scratch_probe.py'
```

- 该命令只暂存，不提交；
- 排除项与 7.1 / 7.2 一一对应；
- 提交前用 `git status --short` 复核，确认 `data/`、`jme-backups/`、`JarvisAI.zip`、`jme/scratch_*.py` 不在暂存区。

若坚持只做「JME-6 模块快照」（方案 B），可只提交第 6.2 节中 JME-6 新模块 + 测试 + 报告，但必须在提交信息中注明「该检查点不包含接线依赖，单独 checkout 无法编译」。

---

## 7. 敏感文件排除检查结果

### 7.1 必须排除项（当前未被 .gitignore 覆盖）

| 项 | 状态 | 内容 | 处理 |
| --- | --- | --- | --- |
| `data/.jme_token` | **NOT IGNORED** | 43 字节 Token 文件（根目录，非运行中服务的 Token，实测对该服务返回 401） | 排除；建议删除或加忽略 |
| `jme-backups/` | **NOT IGNORED** | **586 个文件**，含 `data/.jme_token`、`data/jme.db`、`qdrant/collection/memories/storage.sqlite`、`jme-source.tar.gz`、`__pycache__` | 整目录排除 |
| `JarvisAI.zip` | **NOT IGNORED** | 152 KB 构建产物 | 排除 |
| `jme/scratch_check.py` | **NOT IGNORED** | 临时 DB 检查脚本（硬编码 `D:\JarvisAI\jme\data\jme.db`） | 排除 |
| `jme/scratch_probe.py` | **NOT IGNORED** | 临时 HTTP 探针（读取 `data/.jme_token`） | 排除 |

`jme-backups/` 内含的敏感文件（实测）：

```
jme-backups/JME-1-pre-JME-2-20261110-184224/project/data/.jme_token
jme-backups/JME-1-pre-JME-2-20261110-184224/project/data/jme.db
jme-backups/JME-1-pre-JME-2-20261110-184231/project/data/.jme_token
jme-backups/JME-2-pre-JME-3-20261110-190835/project/data/.jme_token
jme-backups/JME-5-pre-dev-20261111-112845/data/.jme_token
jme-backups/JME-5-pre-dev-20261111-112845/data/jme.db
jme-backups/JME-5-pre-dev-20261111-112845/data/qdrant/collection/memories/storage.sqlite
jme-backups/JME-5-pre-dev-20261111-112845/jme-source.tar.gz
```

### 7.2 已正确忽略项（实测 `git check-ignore` 通过）

| 项 | 忽略规则来源 |
| --- | --- |
| `jme/data/jme.db` / `jme.db-shm` / `jme.db-wal` | `jme/.gitignore` `data/*.db` / `data/*.db-*` |
| `jme/data/.jme_token` | `jme/.gitignore` `data/.jme_token` |
| `jme/.env` | `jme/.gitignore` `.env`（当前不存在 `.env` 文件） |
| `jme/data/qdrant/` | `jme/.gitignore` `data/qdrant/` |
| `jme/data/models/` | `jme/.gitignore` `data/models/` |
| `jme/backups/` | `jme/.gitignore` `backups/` |
| `jme/exports/` | `jme/.gitignore` `exports/` |
| `jme/.venv/` | `jme/.gitignore` `.venv/` |
| `jme/data/jme-server.log` | 根 `.gitignore` `*.log` |
| 根 `.env` / `node_modules/` / `.expo/` | 根 `.gitignore` |

### 7.3 已跟踪但不该跟踪的文件

| 文件 | 状态 | 说明 |
| --- | --- | --- |
| `jme/data/jme-server.err` | **已跟踪**（提交于 `e549b3a`） | 403 字节 uvicorn 启动日志，无秘密，但属运行期产物；建议后续 `git rm --cached jme/data/jme-server.err` 并补忽略规则。本次未处理。 |

### 7.4 建议的 .gitignore 增补

在根 `.gitignore` 末尾追加：

```gitignore
# Root-level JME runtime artifacts and local backups — never commit
/data/
/jme-backups/
/JarvisAI.zip
/jme/scratch_*.py
```

- 本次未修改 `.gitignore`（任务范围限定为「检查」，不提交 commit）。
- 增补后应重新执行 7.1 / 7.2 的 `git check-ignore` 复核。

### 7.5 check-secrets 扫描结果

执行 `node scripts/check-secrets.mjs`：

```
[check-secrets] scanned 5085 files; skipped 37; incomplete 3756
[check-secrets] INCOMPLETE: 3756 item(s) were not fully scanned; PASS is not permitted.
```

- **无真实密钥命中**：未发现 `sk-` 形式的 OpenAI key、私钥、签名密钥等高危项。
- 大量 `[Token assignment]` / `[Secret field assignment]` / `[Authorization / auth assignment]` 为**标识符误报**（如 `getToken`、`jmeTokenStoreInstance`、`readJmeToken`）。
- `INCOMPLETE` 的 3756 项主要来自 `jme-backups/**/*.pyc`（`binary-content-without-allowlisted-extension`）与 `jme/data/models/**`（embedding 模型 blob）。
- 扫描器 `EXCLUDED_DIRS` 未包含 `jme-backups`、`jme/.venv`、`jme/data`，导致每次扫描都产生大量噪音。建议后续把这三个目录加入 `EXCLUDED_DIRS`。
- **扫描器不读取 `.gitignore`**，因此「被忽略的敏感文件」仍会被扫描，但不代表会被提交 —— 提交范围仍由 7.1 / 7.2 决定。

---

## 8. 当前仍未解决的问题

| # | 问题 | 影响 | 建议 |
| --- | --- | --- | --- |
| 1 | LAN 脚本自动探测 IP 返回 `172.23.16.1` | 真机按脚本提示配置会连不上 | 手动使用 `192.168.1.123`；后续可修脚本（按 `InterfaceAlias` 或 `Get-NetConnectionProfile` 选 WLAN） |
| 2 | LAN 脚本在缺管理员权限时不退出 | 服务启动但防火墙未放行，误判为「已开放」 | 以管理员运行；启动后强制自检规则 |
| 3 | 两条重复防火墙规则残留 | 端口开放状态与 loopback 绑定不一致 | 测试前清理；`stop_lan_test.ps1` 可一次删净 |
| 4 | 方案 A 的 28 文件不可独立编译 | 检查点 checkout 后 `tsc` 失败 | 采用方案 A′，纳入全部非敏感变更 |
| 5 | `data/`、`jme-backups/`、`JarvisAI.zip`、`jme/scratch_*.py` 未被忽略 | 若误用 `git add .` 会提交 Token / DB / 备份 | 按 7.4 补 .gitignore；按 6.4 的排除 pathspec 暂存 |
| 6 | `jme/data/jme-server.err` 被跟踪 | 运行期日志进入版本库 | 后续 `git rm --cached` 并忽略 |
| 7 | check-secrets 扫描器未排除 `jme-backups` / `jme/.venv` / `jme/data` | 每次扫描 3756 项 INCOMPLETE，无法得到 PASS | 扩充 `EXCLUDED_DIRS` |
| 8 | 根 `data/.jme_token` 来源不明 | 疑为从仓库根目录启动 JME 时生成（与 `jme/data/.jme_token` 内容不同） | 确认后删除；统一从 `jme/` 目录启动服务 |
| 9 | Git commit 未执行 | 工作区变更未固化 | 等待真机验收通过后，按 6.4 执行 `git add` + `commit` |

---

## 9. 本次未执行的动作（边界声明）

- 未执行 `git add` / `git commit`；
- 未执行 `git reset --hard` / `git clean`；
- 未使用 `git add .`；
- 未启动 LAN 测试服务；
- 未删除或修改防火墙规则；
- 未修改 `.gitignore` / `jme` 配置 / 默认监听地址；
- 未覆盖任何现有未提交修改。2845/data/.jme_token
jme-backups/JME-5-pre-dev-20261111-112845/data/jme.db
jme-backups/JME-5-pre-dev-20261111-11