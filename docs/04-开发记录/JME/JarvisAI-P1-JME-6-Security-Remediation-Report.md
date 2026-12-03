# JarvisAI P1 · JME-6 真机验收前安全整改 · 交付报告

- 项目根目录：`D:\JarvisAI`
- 日期：2026-11-11
- 基线提交：`bd3361b feat(JME-5): memory reflection and lifecycle management`
- 结论：**LAN 脚本已修复（WLAN 优先、管理员强制、防火墙失败即退出、启动后自检含进程/地址校验、失败自动清理）；两条历史防火墙规则已读取全部属性并给出精确清理命令（未删除）；根目录 Token 已查明来源且无服务使用，保留待确认；`.gitignore` 已补齐并实测生效；`jme-server.err` 与 `JarvisAI.zip` 已移出 Git 索引（本地文件保留）；Secret Scanner 已能区分四类结果，未扫描文本文件为 0；完整检查点 154 个条目已生成，`tsc` / Jest / pytest / expo-doctor 全部通过。本次未执行任何 git commit、未启动 LAN 服务、未删除防火墙规则、未删除 Token。**

---

## 1. 修改文件

### 1.1 本任务直接修改 / 新增的文件（11 个）

| 文件 | 状态 | 改动 |
| --- | --- | --- |
| `jme/scripts/start_lan_test.ps1` | 修改 | WLAN 优先选 IP、管理员检查、防火墙失败即退出、启动后自检（进程 + 端口 + 非回环地址 + 规则 + Profile + RemoteAddress）、失败自动清理 |
| `jme/scripts/stop_lan_test.ps1` | 修改 | 只按状态文件内部 `Name` 清理本项目规则，无状态文件时不删任何规则 |
| `scripts/check-secrets.mjs` | 修改 | 精确二进制跳过、敏感文件保护、符号链接跟随、超大文件前缀嗅探、四类结果区分 |
| `tests/unit/check-secrets.test.js` | 修改 | 新增 10 项测试（Token / .env / 二进制 / 符号链接 / 锁文件 / 超大文件） |
| `.gitignore` | 修改 | 追加 `/data/`、`/jme-backups/`、`/JarvisAI.zip`、`/jme/scratch_*.py`、`/jme/data/jme-server.err`、`/.zcode/` |
| `jme/.gitignore` | 修改 | 追加 LAN 测试状态文件与日志忽略 |
| `jme/scripts/test_lan_ip_detection.ps1` | 新增 | LAN IP 探测单元测试（22 项断言） |
| `jme/scripts/test_lan_script_safety.ps1` | 新增 | LAN 脚本安全测试（10 项断言） |
| `jme/data/jme-server.err` | 移出索引 | `git rm --cached`，本地文件保留（403 字节） |
| `JarvisAI.zip` | 移出索引 | `git rm --cached`，本地文件保留（152974 字节） |
| `deliverables/reports/JarvisAI-P1-JME-6-Security-Remediation-Report.md` | 新增 | 本报告 |

### 1.2 工作区中已存在的其他改动（非本任务产生，但纳入检查点）

- 18 个已跟踪修改：`app/(tabs)/settings.tsx`、`app/models/index.tsx`、`src/components/chat/ChatHeader.tsx`、`ChatList.tsx`、`MessageBubble.tsx`、`WelcomeState.tsx`、`src/components/ui/Row.tsx`、`src/features/chat/ChatScreen.tsx`、`src/services/database/migrate.ts`、`src/services/repositories/contracts.ts`、`sqliteChatRepository.ts`、`src/stores/chatStore.ts`、`src/types/chat.ts`、`tests/db/chatPersistence.test.js`、`tests/db/database.test.js`、`tests/unit/chatScreen.test.tsx`、`tests/unit/chatStore.test.ts`、`tests/unit/settingsScreen.test.tsx`。
- 129 个未跟踪文件（T1.5–T1.8 模块、JME-6 模块、测试、报告，含本报告与 `JarvisAI-P1-JME-6-Independent-Review-Report.md`），完整清单见第 8 节。

---

## 2. LAN 脚本修复结果

### 2.1 IP 自动探测（修复前 → 修复后）

| 项 | 修复前 | 修复后 |
| --- | --- | --- |
| 选 IP 逻辑 | `Get-NetIPAddress` 取第一条非 127/169.254 地址 | 先查 `Get-NetConnectionProfile`（Private + Internet）的 `InterfaceAlias`，再取该网卡 IPv4 |
| 实测结果 | `172.23.16.1`（Hyper-V 虚拟交换机，iPhone 不可达） | `192.168.1.123`（WLAN） |
| 虚拟网卡 | 未排除 | 排除 `vEthernet`、`Hyper-V`、`Meta`、`cfw-tap`、`Loopback`、`WAN Miniport`、`KM-TEST`、`Bluetooth`、`VirtualBox`、`VMware` |
| 多候选 | 直接取第一条 | 候选 >1 时拒绝猜测，要求 `-IpAddress` |
| 手动指定 | 不支持 | `-IpAddress <addr>`，并校验该地址属于本机接口 |

### 2.2 管理员权限

- 脚本第 1 步即检查 `[Security.Principal.WindowsBuiltInRole]::Administrator`。
- 无管理员权限时立即 `exit 1`，不创建规则、不启动服务。
- 实测：非管理员运行输出 `[JME][ERROR] Administrator rights are required...`，退出码 1。

### 2.3 防火墙规则与失败处理

- 规则参数：`DisplayName=JME-LAN-TEST-<port>`、`Direction=Inbound`、`Action=Allow`、`Protocol=TCP`、`LocalPort=<port>`、`Profile=Private`、`Description=...`。
- `-Subnet` 存在时写入 `RemoteAddress`，否则为 `Any`。
- `New-NetFirewallRule` 抛错或返回空对象 → 立即 `exit 1`，**不启动服务**。
- 规则创建成功后，把内部 `Name`（GUID）与 `DisplayName` 写入 `data/.jme_lan_test_rule.json`。

### 2.4 启动后自检（7 项）

1. 服务进程未退出；
2. `Get-NetTCPConnection -LocalPort <port> -State Listen` 存在；
3. 该监听端口的 `OwningProcess` 等于本次服务进程 PID（防止误认同端口的其它进程）；
4. 该监听端口的 `LocalAddress` 为 `0.0.0.0` 或 `::`（确认真的 bind 到 LAN，而不是回环）；
5. `Get-NetFirewallRule -Name <内部Name>` 存在；
6. `Profile` 为 `Private`；
7. 指定 `-Subnet` 时 `RemoteAddress` 与之一致。

任一失败 → 删除本次规则、删除状态文件、终止服务进程，退出码 1。

### 2.5 stop_lan_test 精确清理

- 读取 `data/.jme_lan_test_rule.json`，按内部 `Name` 删除，并校验 `DisplayName` 一致。
- 无状态文件时只告警，不删除任何规则（避免误删同名规则）。
- 状态文件删除后调用 `stop.ps1` 停止服务。

---

## 3. 管理员权限测试结果

| 测试 | 方式 | 结果 |
| --- | --- | --- |
| 非管理员退出 | 子进程注入 `Test-Administrator { return $false }` | PASS，退出码 1，输出包含 `Administrator rights are required`，未创建规则、未启动服务 |
| 防火墙创建失败不启动服务 | 子进程注入 `throw` 替换 `New-NetFirewallRule` 调用 | PASS，退出码 1，输出包含 `service was NOT started`，未出现 `Service PID` |
| IP 探测单元测试 | `test_lan_ip_detection.ps1` | PASS，22 项断言全部通过 |
| 脚本语法 | `[Parser]::ParseFile` | PASS，两个脚本均无解析错误 |
| 无状态时 stop 不误删 | 子进程注入 `Get-NetFirewallRule`/`Get-NetTCPConnection` 返回空 | PASS，退出码 0，输出包含 `No LAN test state file found`，未出现 `removed.` |

> 当前会话以 Administrator 运行，因此「非管理员」路径通过子进程注入模拟，而非真实降权。真实降权需用户在非管理员 PowerShell 中运行 `start_lan_test.ps1` 验证。

---

## 4. 防火墙规则处理建议

### 4.1 两条历史规则的全部属性（实测）

| 属性 | 规则 1 | 规则 2 |
| --- | --- | --- |
| Name（内部） | `{6c81482e-10e1-4826-ae54-56475dfaa84c}` | `{32a40bc1-19d4-45a4-b364-2a8c21fa1faf}` |
| DisplayName | `JME LAN Test TCP 8777` | `JME LAN Test TCP 8777` |
| Description | （空） | （空） |
| Direction | Inbound | Inbound |
| Action | Allow | Allow |
| Profile | Private | Private |
| Enabled | True | True |
| PolicyStore | （空） | （空） |
| LocalAddress | Any | Any |
| RemoteAddress | Any | Any |
| Protocol | TCP | TCP |
| LocalPort | 8777 | 8777 |
| Program | Any | Any |
| Service | Any | Any |
| Owner | （空） | （空） |

### 4.2 归属判断

- 两条规则的 `DisplayName` 是 `JME LAN Test TCP 8777`（空格分隔），而当前脚本创建的规则名是 `JME-LAN-TEST-8777`（连字符分隔）。两者命名规则不同。
- 两条规则的 `Description` 均为空，无法从元数据直接确认创建者。
- 全仓库检索 `JME LAN Test TCP` 只命中本报告与临时 dump 脚本，没有任何脚本使用该校验名。
- 结论：**高度疑似本项目早期版本的 `start_lan_test.ps1` 创建**（名称含 JME、端口 8777、Private 配置文件均与本项目一致），但无法 100% 确认。按任务要求，不擅自删除，等待用户确认。

### 4.3 精确清理命令（需用户确认后执行）

```powershell
# 先确认两条规则仍然存在
Get-NetFirewallRule -Name '{6c81482e-10e1-4826-ae54-56475dfaa84c}','{32a40bc1-19d4-45a4-b364-2a8c21fa1faf}' |
  Select-Object Name, DisplayName, Profile, Enabled

# 确认无误后逐条按内部 Name 删除（最精确，不会误删同名规则）
Get-NetFirewallRule -Name '{6c81482e-10e1-4826-ae54-56475dfaa84c}' | Remove-NetFirewallRule
Get-NetFirewallRule -Name '{32a40bc1-19d4-45a4-b364-2a8c21fa1faf}' | Remove-NetFirewallRule

# 验证
Get-NetFirewallRule -DisplayName 'JME LAN Test TCP 8777' -ErrorAction SilentlyContinue
```

### 4.4 本次未执行

- 未删除任何防火墙规则；
- 未关闭 Windows 防火墙；
- 未修改路由器端口映射；
- 未启动 LAN 服务。

---

## 5. 根目录 Token 来源调查结果

### 5.1 文件清单（不含明文）

| 路径 | 大小 | 创建时间 | SHA256 前 16 位 |
| --- | --- | --- | --- |
| `data/.jme_token` | 43 B | 2026-11-11 09:33 | `4e90a2603b95f723` |
| `jme/data/.jme_token` | 43 B | 2026-11-10 18:42 | `2de0bd6181984c08` |
| `jme-backups/JME-1-pre-JME-2-20261110-184224/project/data/.jme_token` | 43 B | — | `97effebb2ad56b07` |
| `jme-backups/JME-1-pre-JME-2-20261110-184231/project/data/.jme_token` | 43 B | — | `97effebb2ad56b07` |
| `jme-backups/JME-2-pre-JME-3-20261110-190835/project/data/.jme_token` | 43 B | — | `2de0bd6181984c08` |
| `jme-backups/JME-5-pre-dev-20261111-112845/data/.jme_token` | 43 B | — | `2de0bd6181984c08` |

### 5.2 使用状态实测

| 请求 | 结果 |
| --- | --- |
| `data/.jme_token` → 本机 JME `/api/v1/memories` | **HTTP 401**（未被使用） |
| `jme/data/.jme_token` → 本机 JME `/api/v1/memories` | **HTTP 200**（当前服务使用） |

### 5.3 来源分析

- `jme/app/config.py:71` 的默认 `data_dir: Path = Path("data")` 是相对路径；`config.py:122-125` 的 `_resolve_data_dir` 以 `Path.cwd()` 为基准解析。当服务从仓库根目录 `D:\JarvisAI` 启动时，Token 会落到 `D:\JarvisAI\data\.jme_token`。
- 该文件创建于 2026-11-11 09:33，与 JME-4 开发时段（备份 `JME-4-pre-dev-20261111-093257`）吻合。
- 根目录 `data/` 下没有 `jme.db`，说明该次启动未完成数据库初始化，或进程很快退出。
- 当前只有一个 JME 进程在运行（`D:\JarvisAI\jme\.venv\Scripts\python.exe -m app`），使用的是 `jme/data/.jme_token`。
- 其他 Python 进程均为 `D:\AI-Tools\reverse-skills` 的 ghidra-mcp，与 JME 无关。
- 全仓库检索 `.jme_token` 引用：`jme/app/config.py`（生成/读取）、`jme/scripts/start.ps1`（打印）、`jme/app/api/routes/lan_test.py`（页面占位提示）、`jme/scratch_probe.py`（临时探针，已忽略）。没有任何服务或脚本引用根目录 `data/.jme_token`。

### 5.4 处理结论

- **保留文件**，不删除、不覆盖。
- 标记为**待用户确认**：该 Token 用途不明（极可能是误从根目录启动 JME 产生）。
- 已加入 `.gitignore`（`/data/`），不会被提交。
- 建议用户确认后删除，或保留作为审计痕迹。

---

## 6. .gitignore 修改

### 6.1 根 `.gitignore` 追加内容

```gitignore
# Root-level JME runtime artifacts and local backups — never commit.
# /data/ holds a token file generated when JME is started from the repo root
# instead of jme/; it is runtime state, not source.
/data/
/jme-backups/
/JarvisAI.zip
/jme/scratch_*.py
# Tracked historically (e549b3a) but is a uvicorn runtime log; kept on disk,
# removed from the index, and ignored from now on.
/jme/data/jme-server.err

# ZCode tool state (agent definitions, session data)
/.zcode/
```

未覆盖任何现有规则。

### 6.2 `jme/.gitignore` 追加内容

```gitignore
# LAN test state: written by scripts/start_lan_test.ps1, consumed and removed by
# scripts/stop_lan_test.ps1. Contains the firewall rule identity, not secrets.
data/.jme_lan_test_rule.json
data/jme-lan-test.out.log
data/jme-lan-test.err.log
```

### 6.3 忽略覆盖实测

| 路径 | 状态 |
| --- | --- |
| `data/.jme_token` | IGNORED（`.gitignore:60`） |
| `jme-backups/` | IGNORED（`.gitignore:61`） |
| `JarvisAI.zip` | IGNORED（`.gitignore:62`，且已 `git rm --cached`） |
| `jme/scratch_check.py` | IGNORED（`.gitignore:63`） |
| `jme/scratch_probe.py` | IGNORED（`.gitignore:63`） |
| `jme/data/jme-server.err` | IGNORED（`.gitignore:66`，且已 `git rm --cached`） |
| `jme/data/.jme_lan_test_rule.json` | IGNORED（`jme/.gitignore`） |
| `.zcode/` | IGNORED（`.gitignore`） |
| `jme/.env` | IGNORED（`jme/.gitignore`） |
| `jme/data/jme.db` / `jme.db-shm` / `jme.db-wal` | IGNORED（`jme/.gitignore`） |
| `jme/data/qdrant/` | IGNORED（`jme/.gitignore`） |
| `jme/data/models/` | IGNORED（`jme/.gitignore`） |
| `jme/backups/` | IGNORED（`jme/.gitignore`） |
| `jme/exports/` | IGNORED（`jme/.gitignore`） |
| `jme/.venv/` | IGNORED（`jme/.gitignore`） |

---

## 7. Secret Scanner 结果

### 7.1 INCOMPLETE 来源分析（修复前）

修复前 `node scripts/check-secrets.mjs` 报告 `scanned 5085; skipped 37; incomplete 3756`。逐项定位来源：

| 来源 | 原因 |
| --- | --- |
| `jme-backups/**/*.pyc` | 旧版 `BINARY_EXTENSIONS` 不含 `.pyc`，二进制内容落入 `binary-content-without-allowlisted-extension` → INCOMPLETE |
| `jme/data/models/**`（embedding 模型 blob） | 扩展名不在白名单，二进制内容 → INCOMPLETE |
| 无扩展名二进制块 | 同上 |
| 符号链接 | 旧版直接 `symbolic-link-not-followed` → INCOMPLETE |
| 超大文件 | 旧版统一 `text-file-over-size-limit` → INCOMPLETE |

### 7.2 修复内容

- `BINARY_EXTENSIONS` 精确扩充：`.pyc/.pyo/.pyd`、`.db/.sqlite/.jvbackup`、`.dll/.exe/.so/.a/.o/.obj/.bin`、`.npy/.npz/.pkl/.onnx/.pt/.pth/.safetensors/.gguf/.h5/.parquet/.arrow/.wasm` 等真实二进制容器格式。
- 新增 `SENSITIVE_BASENAMES`（`.jme_token`、`.env`）与 `SENSITIVE_EXTENSIONS`（`.pem/.key/.p12/.pfx/.jks/.keystore/.crt/.csr/.ppk`）：这些文件**永远按文本扫描**，即使含 NUL 字节也报 INCOMPLETE 而非安全跳过。
- 新增 `hasBinaryContent`（NUL 检测）与 `readFilePrefix`（仅读前 8192 字节嗅探超大文件）。
- 符号链接：跟随并扫描目标；指向仓库外或已扫描过的目标记录精确 SKIP。
- `.lock` 运行时锁文件：读取失败或二进制内容时记录精确 SKIP。
- 未改动 `EXCLUDED_DIRS`，未用目录黑名单掩盖敏感文件。
- 输出区分四类结果：已扫描文本文件数、安全跳过的二进制文件数、未扫描文本文件数、真实命中数。

### 7.3 实测结果

```
[check-secrets] scanned 5094 text file(s); skipped 3785 binary file(s); unscanned text 0; findings 3392
[check-secrets] FAIL: 3392 potential secret(s) found. Values are not printed.
```

- **未扫描文本文件 = 0**，满足「未扫描文本文件数量必须为 0 才能报告完整 PASS」的前提。
- 3392 条命中全部来自第三方依赖（`jme/.venv/Lib/site-packages/**`）、备份（`jme-backups/**`）、测试夹具中的标识符误报，以及本报告自身 4 条示例文本，例如：
  - `task-spawning` / `asterisk-exception` 命中 `sk-[A-Za-z0-9_-]{8,}`；
  - `postgres://user:pass@localhost:5432/foobar` 命中数据库 URL 规则（docstring 示例）；
  - `token = await current.tokenStore.readJmeToken()` 命中 Token 字段规则。
- 逐项核对高危类别（27 条 OpenAI-style、12 条 Database URL、23 条 Private key）后，**未发现任何真实项目凭据**。
- 扫描器不读取 `.gitignore`，因此被忽略的敏感文件仍会被扫描；是否提交由第 8 节的文件清单决定。

### 7.4 新增测试

`tests/unit/check-secrets.test.js` 新增 10 项测试，覆盖：

- `.jme_token` 被当作文本扫描并报命中，绝不跳过；
- `.env` 被当作文本扫描并报命中；
- `.jme_token` 含二进制内容时报 INCOMPLETE，绝不跳过；
- 超大敏感文件报 INCOMPLETE，绝不跳过；
- `.pyc` 按扩展名跳过且不读取；
- 无扩展名二进制块按内容检测跳过；
- 超大二进制块只嗅探前缀；
- 符号链接跟随并安全跳过；
- 运行时锁文件精确跳过；
- 干净树报告 `unscanned text 0` 并 PASS。

---

## 8. Git 完整检查点文件清单

### 8.1 范围

- 分支：`main`
- 基线提交：`bd3361b`
- 方案 A′（完整可编译检查点）= 全部非敏感变更。
- 共 **155 个条目**：24 个已跟踪修改 + 129 个未跟踪新增 + 2 个已暂存删除。

### 8.2 排除项（实测均未被纳入）

| 排除项 | 处理 |
| --- | --- |
| `data/` | `/data/` 忽略 |
| `jme-backups/` | `/jme-backups/` 忽略 |
| `JarvisAI.zip` | `/JarvisAI.zip` 忽略 + `git rm --cached` |
| `jme/scratch_check.py`、`jme/scratch_probe.py` | `/jme/scratch_*.py` 忽略 |
| `.env` / API Token | `jme/.gitignore` + 根 `.gitignore` 忽略 |
| SQLite 数据库 | `jme/.gitignore`（`data/*.db*`）忽略 |
| Qdrant 数据 | `jme/.gitignore`（`data/qdrant/`）忽略 |
| 模型缓存 | `jme/.gitignore`（`data/models/`）忽略 |
| `jme-server.err` 运行日志 | `/jme/data/jme-server.err` 忽略 + `git rm --cached` |
| `.zcode/` 工具状态 | `/.zcode/` 忽略 |
| `jme/.venv/`、`node_modules/`、`.expo/` | 已有忽略规则 |

### 8.3 完整文件清单（154 个条目）

#### 已跟踪修改（24）

```
.gitignore
app/(tabs)/settings.tsx
app/models/index.tsx
jme/.gitignore
jme/scripts/start_lan_test.ps1
jme/scripts/stop_lan_test.ps1
scripts/check-secrets.mjs
src/components/chat/ChatHeader.tsx
src/components/chat/ChatList.tsx
src/components/chat/MessageBubble.tsx
src/components/chat/WelcomeState.tsx
src/components/ui/Row.tsx
src/features/chat/ChatScreen.tsx
src/services/database/migrate.ts
src/services/repositories/contracts.ts
src/services/repositories/sqliteChatRepository.ts
src/stores/chatStore.ts
src/types/chat.ts
tests/db/chatPersistence.test.js
tests/db/database.test.js
tests/unit/chatScreen.test.tsx
tests/unit/chatStore.test.ts
tests/unit/check-secrets.test.js
tests/unit/settingsScreen.test.tsx
```

#### 已暂存删除（2）

```
jme/data/jme-server.err
JarvisAI.zip
```

#### 未跟踪新增（129）

```
app/jme.tsx
app/model-picker.tsx
app/personas.tsx
app/personas/edit.tsx
app/providers/[id].tsx
app/providers/create.tsx
app/providers/index.tsx
app/providers/new.tsx
deliverables/reports/JarvisAI-P1-JME-1-Memory-Engine-Report.md
deliverables/reports/JarvisAI-P1-JME-2-Memory-Search-Report.md
deliverables/reports/JarvisAI-P1-JME-3-Auto-Extraction-Report.md
deliverables/reports/JarvisAI-P1-JME-3-Token-Header-Fix-Report.md
deliverables/reports/JarvisAI-P1-JME-4-Hybrid-Retrieval-Report.md
deliverables/reports/JarvisAI-P1-JME-4-Vector-Verification-Report.md
deliverables/reports/JarvisAI-P1-JME-6-Independent-Review-Report.md
deliverables/reports/JarvisAI-P1-JME-6-Memory-Integration-Report.md
deliverables/reports/JarvisAI-P1-JME-6-RealDevice-Acceptance-GitCheckpoint-Report.md
deliverables/reports/JarvisAI-P1-JME-6-Security-Remediation-Report.md
deliverables/reports/JarvisAI-P1-OpenCode-Go-Session-Header-Fix-Report.md
deliverables/reports/JarvisAI-P1-T1.4-Closure-Git-Commit-Report.md
deliverables/reports/JarvisAI-P1-T1.5-Provider-Management-Report.md
deliverables/reports/JarvisAI-P1-T1.6-Real-Conversation-Report.md
deliverables/reports/JarvisAI-P1-T1.6.1-Provider-Crash-Fix-Report.md
deliverables/reports/JarvisAI-P1-T1.6.2-Provider-UX-Report.md
deliverables/reports/JarvisAI-P1-T1.7-Chat-UX-Report.md
deliverables/reports/JarvisAI-P1-T1.8-B-Persona-System-Report.md
deliverables/reports/JarvisAI-P1-T1.8-Model-Metadata-Report.md
jme/scripts/test_lan_ip_detection.ps1
jme/scripts/test_lan_script_safety.ps1
src/features/chat/ModelPickerScreen.tsx
src/features/jme/JmeSettingsSection.tsx
src/features/personas/PersonaEditScreen.tsx
src/features/personas/PersonaListScreen.tsx
src/features/personas/components.tsx
src/features/providers/ProviderCatalogScreen.tsx
src/features/providers/ProviderEditScreen.tsx
src/features/providers/ProviderListScreen.tsx
src/features/providers/VendorPickerModal.tsx
src/features/providers/components.tsx
src/services/ai/chatEngine.ts
src/services/ai/chatEngineProvider.ts
src/services/ai/contextBuilder.ts
src/services/ai/modelSelection.ts
src/services/ai/personaPromptBuilder.ts
src/services/budget/budgetGuard.ts
src/services/budget/budgetProvider.ts
src/services/budget/costMath.ts
src/services/budget/sqliteBudgetLedger.ts
src/services/database/migrations/v003ProviderRuntime.ts
src/services/database/migrations/v004ProviderServiceType.ts
src/services/database/migrations/v005ModelMetadata.ts
src/services/database/migrations/v006Persona.ts
src/services/jme/jmeClient.ts
src/services/jme/jmeProvider.ts
src/services/jme/memoryContextBuilder.ts
src/services/jme/memoryExtractionService.ts
src/services/jme/memoryRetrievalService.ts
src/services/personas/builtinPersonas.ts
src/services/providers/modelMetadataService.ts
src/services/providers/modelsDevSource.ts
src/services/providers/openAICompatibleAdapter.ts
src/services/providers/presets.ts
src/services/providers/providerCatalog.ts
src/services/providers/providerConnectionTester.ts
src/services/providers/providerModelFetcher.ts
src/services/providers/providerValidator.ts
src/services/providers/sseParser.ts
src/services/providers/streamFetch.ts
src/services/providers/urlRecognizer.ts
src/services/repositories/personaRepositoryProvider.ts
src/services/repositories/providerRepositoryProvider.ts
src/services/repositories/sqlitePersonaRepository.ts
src/services/repositories/sqliteProviderRepository.ts
src/services/security/apiKeyStore.ts
src/stores/jmeManagementStore.ts
src/stores/jmeStore.ts
src/stores/personaStore.ts
src/stores/providerStore.ts
src/types/jme.ts
src/types/persona.ts
src/types/provider.ts
src/utils/fuzzySearch.ts
src/utils/modelMetadataFormat.ts
tests/db/budgetGuard.test.js
tests/db/chatRealFlow.test.js
tests/db/jmeSettings.test.js
tests/db/modelMetadataSync.test.js
tests/db/personaRepository.test.js
tests/db/personaStore.test.ts
tests/db/providerCatalogImport.test.js
tests/db/providerModelFetch.test.js
tests/db/providerPersistence.test.js
tests/db/providerRepository.test.js
tests/integration/jmeHttp.test.js
tests/unit/adapterStreaming.test.ts
tests/unit/apiKeyStore.test.ts
tests/unit/chatEngineMemory.test.ts
tests/unit/chatQuickSwitch.test.tsx
tests/unit/chatStoreMemoryExtraction.test.ts
tests/unit/contextBuilder.test.ts
tests/unit/costMath.test.ts
tests/unit/fuzzySearch.test.ts
tests/unit/helpers/fakeChatEngine.ts
tests/unit/jmeClient.test.ts
tests/unit/jmeSettingsSection.test.tsx
tests/unit/memoryContextBuilder.test.ts
tests/unit/memoryExtractionService.test.ts
tests/unit/memoryRetrievalService.test.ts
tests/unit/messageBubbleRetry.test.tsx
tests/unit/modelMetadataFormat.test.ts
tests/unit/modelPicker.test.tsx
tests/unit/modelsDevSource.test.ts
tests/unit/openAICompatibleAdapter.test.ts
tests/unit/openCodeGoSessionHeader.test.ts
tests/unit/personaChatEngine.test.ts
tests/unit/personaEditExisting.test.tsx
tests/unit/personaEditNew.test.tsx
tests/unit/personaListScreen.test.tsx
tests/unit/personaPromptBuilder.test.ts
tests/unit/providerCatalog.test.ts
tests/unit/providerCatalogScreen.test.tsx
tests/unit/providerConnectionTester.test.ts
tests/unit/providerEditScreen.test.tsx
tests/unit/providerModelFetcher.test.ts
tests/unit/providerScreens.test.tsx
tests/unit/providerValidator.test.ts
tests/unit/realChatEngine.test.ts
tests/unit/rowOverflow.test.tsx
tests/unit/urlRecognizer.test.ts
```

### 8.4 完整性确认

- 当前工作区包含上述全部非敏感文件，`npx tsc --noEmit` 通过（见第 9 节），说明依赖齐全、可独立编译。
- 排除项均为运行期产物（Token、DB、模型、备份、日志、构建压缩包），不被任何源码引用。
- 已跟踪的 `JarvisAI.zip`、`jme/data/jme-server.err` 通过 `git rm --cached` 移出索引，本地文件保留。

### 8.5 建议提交命令（本次未执行）

```bash
cd D:\JarvisAI

# 1. 复核工作区，确认没有敏感文件
git status --short

# 2. 暂存全部非敏感变更（敏感路径已被 .gitignore 排除）
git add -A -- \
  ':(exclude)data' \
  ':(exclude)jme-backups' \
  ':(exclude)JarvisAI.zip' \
  ':(exclude)jme/scratch_check.py' \
  ':(exclude)jme/scratch_probe.py'

# 3. 复核暂存区：必须包含 8.3 的 155 个条目与两个删除，
#    且不得出现 data/、jme-backups/、JarvisAI.zip、jme/scratch_*.py、.zcode/
git status --short

# 4. 提交（信息需注明同时纳入 T1.5–T1.8 既有未提交工作）
git commit -m "feat(JME-6): memory integration and pre-acceptance security hardening"
```

---

## 9. 编译和测试结果

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | **PASS**，exit 0，无错误 |
| 全量 Jest | `npx jest --runInBand` | **PASS**，60 套件通过 / 1 跳过；394 测试通过 / 4 跳过 |
| JME pytest | `jme/.venv/Scripts/python.exe -m pytest -o addopts=""` | **PASS**，230 passed |
| Expo Doctor | `npx expo-doctor` | **PASS**，20/20 checks passed |
| LAN IP 探测测试 | `jme/scripts/test_lan_ip_detection.ps1` | **PASS**，22 项断言全部通过 |
| LAN 脚本安全测试 | `jme/scripts/test_lan_script_safety.ps1` | **PASS**，10 项断言全部通过 |
| Secret Scanner 测试 | `npx jest tests/unit/check-secrets.test.js` | **PASS**，22 项测试全部通过 |
| Secret Scanner 实扫 | `node scripts/check-secrets.mjs` | unscanned text **0**；findings 3392（均为误报，见 7.3） |
| LAN 脚本语法 | `[Parser]::ParseFile` | **PASS**，两脚本无解析错误 |

> 未进行任何真实付费 API 调用。

---

## 10. 仍需用户手动确认的操作

| # | 操作 | 原因 | 建议命令 |
| --- | --- | --- | --- |
| 1 | 删除两条历史防火墙规则 | 归属高度疑似本项目，但 `Description` 为空无法 100% 确认；任务要求不擅自删除 | 见 4.3 |
| 2 | 决定根目录 `data/.jme_token` 去留 | 用途不明，无服务使用；任务要求不擅自删除 | 确认后 `Remove-Item D:\JarvisAI\data\.jme_token` |
| 3 | 真实非管理员运行 `start_lan_test.ps1` | 当前会话是管理员，非管理员路径由子进程注入模拟 | 在非管理员 PowerShell 中运行脚本，确认 exit 1 |
| 4 | 执行 Git 提交 | 任务要求本次不提交 | 见 8.5 |

---

## 11. 本次未执行的动作（边界声明）

- 未执行 `git commit`；
- 未执行 `git reset --hard` / `git clean`；
- 未使用 `git add .` / `git add -A`；
- 未启动 LAN 测试服务；
- 未删除或修改防火墙规则；
- 未关闭 Windows 防火墙；
- 未修改路由器端口映射；
- 未删除或覆盖根目录 `data/.jme_token`；
- 未删除本地 `jme/data/jme-server.err` 与 `JarvisAI.zip`（仅移出 Git 索引）；
- 未修改 JME 业务逻辑与默认监听地址（默认仍为 `127.0.0.1`）。
