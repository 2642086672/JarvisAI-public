# JKG iOS 真机测试准备报告（JKG-IOS-DEVICE-PREP-01）

> **日期**：2026-11-21（GMT+8）
> **项目**：`D:\JarvisAI`
> **HEAD**：`99b4143`（工作区另有既有 JKG/文档未提交变更，本任务未提交）
> **结论**：Expo 工程、TypeScript、客户端测试与 iOS JS Bundle 全部通过；真机采用 **Expo Go + LAN**，无需 Apple 开发者账号或 Xcode。生产库 JKG 仍未安装/未启用；为完成 JKG 数据面测试，已在本机 **数据库副本** 上准备独立沙箱（`8778`），生产库未修改。
>
> **2026-11-21 补充**：负责人已授权“只安装并开启生产 JKG”。生产库现已安装 JKG Schema 并设置 `jkg.enabled=1`，详见 `JKG-PROD-ENABLE-01-REPORT.md`。本报告第 4 / 6 / 10 节中“生产 JKG 未安装、未启用”的描述已被该操作取代；其余工程检查与构建结论不变。

---

## 1. 结论摘要

| 项目 | 结果 |
|---|---|
| Expo Go 是否可用 | **可以**。当前依赖全部为 Expo Go 支持的模块，无自定义 Native Module、无 `expo-dev-client` |
| 是否需要 EAS Build | **本阶段不需要**。真机用 Expo Go 加载 Metro 即可 |
| iOS 原生构建 | **未执行**。Windows 无 Xcode；当前无 `ios/`、无 `eas.json`、无 EAS 项目关联 |
| TypeScript | **通过**（`tsc --noEmit`，exit 0） |
| 客户端 Jest | **通过**：88 个套件通过、1 个跳过；807 个用例通过、4 个跳过 |
| iOS JS Bundle | **通过**：`expo export --platform ios` 成功生成 3.6 MB Hermes bundle；Metro 开发 bundle HTTP 200（6,896,508 bytes） |
| 生产 JKG | **未启用**：`/api/v1/jkg/status` 返回 `state=disabled`，三张表不存在 |
| JKG 数据测试 | **已准备沙箱**：`8778` 上 JKG `ready`，5 个节点、4 条关系、5 条来源 |
| JMR 待审 | 沙箱内有 **9 条 PENDING** 提案，可在真机执行审核；生产库 PENDING=0 |
| 生产数据库修改 | **无**。183 条记忆、schema v6、JKG 表/开关均未变 |

---

## 2. Expo 工程信息

| 项 | 实际值 | 来源 |
|---|---|---|
| Expo SDK | `58.0.0`（runtime）；`expo` 包 `58.0.23` | `app.json` / `package.json` / 实际安装 |
| React Native | `0.88.1` | `package.json` |
| React | `19.3.0` | `package.json` |
| Expo Router | `58.0.30` | 实际安装 |
| Expo CLI | `58.1.19` | `npx expo --version` |
| Node / npm | `v24.19.0` / `11.17.0` | 命令行 |
| 入口 | `expo-router/entry`，`app/` 目录路由 | `package.json` |
| 路由配置 | `expo-router` 插件；`typedRoutes: true` | `app.json` |
| `app.json` | 名称 `JarvisAI`、slug `jarvisai`、scheme `jarvisai`、`userInterfaceStyle: automatic` | `app.json` |
| SQLite 插件 | `expo-sqlite`，`enableFTS: true` | `app.json` |
| iOS Bundle Identifier | `com.example.jarvisai`（占位值，见 P2） | `app.json` |
| 版本 / Build | `1.0.0` / `1` | `app.json` |
| `ios/` 原生目录 | **不存在**（CNG / Expo Go 模式） | 文件系统 |
| `android/` 原生目录 | **不存在** | 文件系统 |
| `eas.json` | **不存在** | 文件系统 |
| EAS 项目关联 | **未关联**（无 `extra.eas.projectId`） | `app.json` |
| Development Build | **未配置**（无 `expo-dev-client`） | `package.json` / `node_modules` |
| 自定义 Native Module | **无** | 依赖清单 |
| Expo Doctor | 19/20 通过；12 个包存在 **patch 级**版本差异 | `npx expo-doctor` |

### 依赖与 Expo Go 兼容性

运行依赖：`expo`、`expo-clipboard`、`expo-constants`、`expo-crypto`、`expo-file-system`、`expo-font`、`expo-linking`、`expo-router`、`expo-secure-store`、`expo-sqlite`、`expo-status-bar`、`expo-symbols`、`react-native-safe-area-context`、`react-native-screens`、`@noble/hashes`、`zustand`。

- 全部 Expo 模块均在 Expo Go 支持范围内；`@noble/hashes`、`zustand` 为纯 JS。
- 没有 `expo-dev-client`，也没有仓库内自定义原生模块，因此 **不需要 Development Build**。
- `expo-sqlite` 的 FTS5 在历史真机测试（同 SDK 58）中已实际跑通聊天持久化迁移；本次 iOS bundle 也正常构建。

---

## 3. 真机测试方式

### 采用：Expo Go + 局域网（LAN）

理由：

1. 当前项目没有 Expo Go 不支持的 Native Module；
2. 无需 Apple Developer 账号、Mac、Xcode、EAS 账号；
3. 可直接加载本机 Metro 上的最新 JS，适合 JKG UI 联调；
4. 已有同 SDK 58 的真机测试先例（Expo Go 58.0.8，iPhone 14 Pro / iOS 27.0.1）。

### Expo Go 的局限

- 不能验证自定义原生模块（本项目当前没有）；
- 不能生成可分发 IPA；
- 不支持 SQLCipher（本项目未使用）；
- App Store 的 Expo Go 只支持最新 SDK；升级 Expo Go 前需确认仍支持 SDK 58；
- Metro 与后端必须与手机在同一局域网，无法只靠蜂窝网络完成本次测试。

### 如果后续要独立 IPA

需要另行准备，**不属于本任务**：

- Apple Developer Program 账号（真机安装/签名）；
- macOS + Xcode，或 EAS Build 云构建；
- `eas.json`、EAS 项目关联、真实 Bundle Identifier；
- 开发/Ad Hoc 证书与设备 UDID；
- 独立构建访问 LAN HTTP 时，还需要在 `app.json` 配置 ATS 例外（如 `NSAllowsLocalNetworking`）。

当前 **没有** 做这些改动，避免未经批准的构建配置迁移。

---

## 4. 后端连接方案

### 4.1 网络事实

| 项 | 值 |
|---|---|
| Windows WLAN IP | `192.168.1.4`（`/24`，网络配置文件为 **Private**） |
| 手机历史 IP | `192.168.1.243`（同一 `/24`；本次以实际为准） |
| Metro | `http://192.168.1.4:8081`，Expo URL：`exp://192.168.1.4:8081` |
| 生产 JME/JMR | `http://192.168.1.4:8777` |
| JKG 测试沙箱 | `http://192.168.1.4:8778` |
| 鉴权 | 所有 `/api/v1/*` 使用请求头 `X-API-Token` |
| Token 文件 | `D:\JarvisAI\jme\data\.jme_token`（两个实例共用） |

已确认的防火墙入站规则（Private）：

- `JME LAN 8777 (Private)`（既有）
- `JME LAN 8778 (Private)`（本次新增）
- `Expo Metro 8081 (Private)`（本次新增）

两个 JME 实例均以 `JME_ALLOW_REMOTE=1`、`JME_HOST=0.0.0.0` 启动；**没有**启用 `JME_LAN_TEST`，因此不会暴露 `/api-test` 调试页（实测 404）。API 仍然强制 Token，未关闭鉴权。

### 4.2 客户端配置位置

App 内：**设置 → 长期记忆 · JME**

| 字段 | 生产 | 沙箱（推荐本次测试） |
|---|---|---|
| 服务地址 | `http://192.168.1.4:8777` | `http://192.168.1.4:8778` |
| API Token | 从 `jme\data\.jme_token` 复制 | 同一个 Token |
| 启用 JME | 打开 | 打开 |

- 默认值仍是 `http://127.0.0.1:8777`，但 **可在设置中修改**；iPhone 的 localhost 指向手机自身，真机必须改成电脑局域网 IP。
- 地址来源是 **SQLite 持久化设置**（`app_settings`），不是编译期环境变量；除默认常量外，代码中没有第二处硬编码 JME/JKG 地址。
- 修改服务地址后，`jmeStore` 会调用 `refreshJmeRuntime()` 重建客户端；JKG / JMR 都读取同一份 `baseUrl` 与 Token。
- Token 只存 iOS Keychain（SecureStore），不写入 SQLite / 日志 / 导出；客户端没有内置密钥，也没有把 Token 拼进 URL。
- JKG 请求路径：`/api/v1/jkg/status`、`/overview`、`/nodes`、`/nodes/{id}`、`/edges`；全部是 `GET`，客户端没有写方法。
- 开发/生产环境目前只有一个 `baseUrl` 字段，没有 profile 切换（见 P2）。

### 4.3 请求失败处理与 JKG Store

| 层 | 行为 |
|---|---|
| JME 健康检查 | `checkJmeHealth()` 把失败归为 `disabled` / `missing_token` / `unreachable` / `unauthorized` 等稳定状态，设置页显示对应中文状态 |
| JMR 客户端 | 401/403/404/409/422/5xx/超时/网络异常统一映射为 `JmrClientError`；store 只展示脱敏后的中文错误 |
| JKG 客户端 | 同样映射为 `JkgClientError`；503 额外区分 `jkg_disabled` 与 `jkg_schema_not_ready`，并保留缺失表名 |
| JKG Store | Zustand 状态机：`idle / disabled / schema_not_ready / ready / error`；`refreshStatus()` 非 ready 时不发数据请求并清空旧数据；每个请求有递增序号，过期响应整份丢弃；`total` 为 `null` 时保留“未知”，不用 `items.length` 冒充 |
| 页面失败 | `JkgWorkspace` 在 `phase=error` 时显示“读取失败”Banner + “重试”；`disabled` / `schema_not_ready` 分别显示不同的空状态与补救说明 |

### 4.4 后端状态（实测）

```text
GET http://192.168.1.4:8777/health                -> 200 {"status":"ok","schema_version":6}
GET http://192.168.1.4:8777/api/v1/jmr/status     -> 200 governance_active=false, p1_schema_installed=true
GET http://192.168.1.4:8777/api/v1/jkg/status     -> 200 enabled=false, state=disabled, missing=[jkg_nodes,jkg_edges,jkg_edge_sources]
GET http://192.168.1.4:8778/api/v1/jkg/status     -> 200 enabled=true, state=ready, schema_ready=true
GET http://192.168.1.4:8778/api/v1/jkg/overview   -> 200 counts={nodes:5,edges:4,sources:5,invalidated_sources:0}
GET http://192.168.1.4:8778/api/v1/jmr/proposals?status=PENDING -> 200 total=9
```

无 Token 请求 `/api/v1/jkg/*` 返回 **401**；生产 JKG 数据端点返回 **503 `jkg_disabled`**。JKG 客户端会分别映射为 `unauthorized` / `disabled`。

---

## 5. 构建与自动化验证结果

### 5.1 已执行命令

| 命令 | 结果 |
|---|---|
| `npx expo --version` | `58.1.19` |
| `npx expo config --type public` | 配置解析成功，SDK `58.0.0`，Bundle ID `com.example.jarvisai` |
| `npx expo-doctor` | 19/20 通过；仅 patch 级版本差异（P2） |
| `npm run typecheck` | **通过**，exit 0 |
| `npm test -- --ci` | **通过**：88 套件通过 / 1 跳过；807 用例通过 / 4 跳过；耗时 80.4s |
| `npx expo export --platform ios --clear` | **通过**，生成 `_expo/static/js/ios/entry-*.hbc`（3.6 MB） |
| Metro iOS bundle（HTTP） | **200**，`6,896,508 bytes`，`application/javascript`（冷启动约 173s） |

### 5.2 说明

- 本轮 **没有** 生成原生 `.ipa`，也没有执行 `expo prebuild`；Expo Go 直接使用其内置原生运行时。
- 启动 Metro 的推荐命令：`npx expo start --lan`（当前已有一个 Metro 在 `8081` 端口运行）。
- 旧的 JME 进程（今日 09:14 启动）加载的是旧代码，JKG 路由返回 404；已重启为当前工作区代码，`/api/v1/jkg/status` 现已 200。这是环境进程问题，不是代码缺陷。

---

## 6. JKG 测试环境准备（数据库副本沙箱）

### 6.1 为什么需要沙箱

生产库为 schema v6，`jkg_*` 三张表 **不存在**，`system_settings['jkg.enabled']` **不存在**。按项目约束，未获单独授权不得向生产库安装 JKG Schema 或写入开关。因此本次没有动生产库，而是：

1. 用 SQLite backup API 复制生产库到 `D:\JarvisAI\jme-backups\jkg-device-test-20261121\jme.db`；
2. 在副本上用官方安装器 `jme/scripts/upgrade_to_jkg.py --mode install` 安装 JKG Schema；
3. 在副本中写入 `jkg.enabled=1`（通过 `SystemRepository`，非直接 SQL）；
4. 在 `8778` 启动第二个 JME 实例，JME/JMR/JKG 共用同一 Token；
5. 通过 JKG 官方写服务插入 **合成测试数据**（非真实记忆内容）：
   - 节点：张三、李四、JarvisAI、知识图谱、年度规划会；
   - 关系：WORKS_ON ×2、KNOWS、ATTENDS；
6. 在副本上执行一次 JMR run，生成 **9 条 PENDING** 提案供真机审核。

副本目录被 `.gitignore` 的 `/jme-backups/` 忽略，不会进入 Git。

### 6.2 沙箱数据（实测）

| 项 | 值 |
|---|---|
| JKG 状态 | `enabled=true`、`enabled_source=setting`、`state=ready`、`usable=true` |
| 节点 / 关系 / 来源 | `5 / 4 / 5` |
| 有效 / 无效关系 | `4 / 0` |
| 孤立关系 | `0` |
| JMR PENDING | `9` |
| JME 记忆 | 183（副本） |
| JKG 生命周期同步 | `sync/status -> ready`；`tick?dry_run=true` 读取 20 条审计、16 个记忆、`wrote=false`；`reconcile` 检查 2 个来源、0 错误 |
| 安装前备份 | `pre-install-backup\jme-pre-jkg-20261121T022928739058Z.db`（含 SHA-256 manifest） |

> 合成节点只用于 UI 展示与交互测试，不代表真实记忆抽取结果；生产 JKG 仍为关闭状态。
>
> 安全边界：沙箱只监听本机 WLAN 的私有网段，API 仍要求 `X-API-Token`；**不要**把 8778 映射到公网、不要关闭防火墙规则、不要把 Token 写入客户端代码。测试结束后建议删除副本目录。

### 6.3 已知 JKG 生命周期开关差异（P2）

实测发现：当**只设置** `JME_JKG_ENABLED=1`、库中没有 `jkg.enabled` 行时：

- `GET /api/v1/jkg/status` → `enabled=true`、`state=ready`（读接口正常）；
- `GET /api/v1/jkg/sync/status` → `enabled=false`、`state=disabled`（生命周期同步认为关闭）。

原因：`JkgLifecycleSync._state()` 直接调用 `resolve_enabled(setting_value=..., env_value=None)`，没有像 `JkgConfig.from_values()` 那样回退读取 `os.environ`。沙箱已通过写入 `jkg.enabled=1` 规避；生产部署应使用数据库开关行，而不是只依赖环境变量。该问题不影响只读 JKG UI，但会影响“只靠环境变量启用”的部署方式。

---

## 7. 真机安装与启动步骤

### 7.1 前置条件

- iPhone 与 Windows 电脑连接 **同一 Wi-Fi**（同一 `/24` 网段）；
- iPhone 已安装 **Expo Go（SDK 58 对应版本）**；
- 电脑上 Metro（8081）、生产 JME（8777）、沙箱 JME（8778）均在运行；
- Windows 网络配置文件为 **专用/Private**，防火墙已允许上述端口。

### 7.2 打开 App

1. 在 iPhone 上打开 Expo Go；
2. 选择“Enter URL manually / 手动输入 URL”；
3. 输入：`exp://192.168.1.4:8081`；
4. 首次连接时 iOS 会询问“本地网络”权限，选择 **允许**；
5. 等待 bundle 加载，进入四 Tab：对话 / 记忆 / 成本 / 设置。

如果 Metro 未运行，在 `D:\JarvisAI` 执行：

```powershell
npx expo start --lan
```

> 当前 8081 已有 Metro 在运行，可直接使用上述 URL；不要重复启动导致端口冲突。

### 7.3 配置后端

1. 进入 **设置 → 长期记忆 · JME**；
2. 服务地址填 `http://192.168.1.4:8778`（沙箱，推荐本次测试）；
3. API Token 粘贴 `D:\JarvisAI\jme\data\.jme_token` 的内容；
4. 打开“启用 JME”；
5. 点“连接状态”，应显示 **已连接**。

测试完成后可把服务地址改回 `http://192.168.1.4:8777`（生产 JKG 未启用）。

---

## 8. 真机测试清单

### A. 启动与基础

| # | 操作 | 预期 |
|---|---|---|
| A1 | Expo Go 打开 `exp://192.168.1.4:8081` | 正常加载，无白屏/崩溃 |
| A2 | 切换四个 Tab | 对话 / 记忆 / 成本 / 设置 均可打开 |
| A3 | 浅色 / 深色主题切换 | 立即生效，重启后保持 |
| A4 | 设置页“关于” | 显示版本 1.0.0、Build 1、运行方式“Expo Go 开发预览” |

### B. JME 连接与记忆

| # | 操作 | 预期 |
|---|---|---|
| B1 | 设置 → JME → 连接状态 | 已连接 |
| B2 | 记忆 Tab | 加载副本中的 183 条记忆（以页面实际为准） |
| B3 | 搜索 / 类型筛选 | 列表即时过滤，无崩溃 |
| B4 | 打开一条记忆 | 内容、类型、状态正常显示 |
| B5 | 候选审批入口 | 可打开候选列表；不执行真实写入 |

### C. JKG 只读页面

入口：**设置 → 隐私与数据 → 知识图谱**

| # | 操作 | 预期 |
|---|---|---|
| C1 | 打开知识图谱 | 出现“只读视图”说明；无错误 Banner |
| C2 | Overview | 节点 5、关系 4、来源 5、失效来源 0、有效关系 4、无效关系 0 |
| C3 | 节点列表 | 张三、李四、JarvisAI、知识图谱、年度规划会 |
| C4 | 搜索“张” | 仅张三；清空后恢复 5 条 |
| C5 | 搜索不存在的词 | 显示“没有符合当前条件的节点” |
| C6 | 类型筛选“人物” | 2 条（张三、李四） |
| C7 | 类型筛选“项目” | 2 条（JarvisAI、知识图谱） |
| C8 | 类型筛选“事件” | 1 条（年度规划会） |
| C9 | 点“张三” | 详情：人物、公开、来源有效、出关系 3、入关系 0；显示 WORKS_ON / KNOWS / ATTENDS |
| C10 | 点“李四” | 详情：出关系 1（WORKS_ON）、入关系 1（KNOWS） |
| C11 | 关系列表 | 4 条；来源计数与有效标记正常 |
| C12 | 翻页 | 仅 1 页；上一页/下一页禁用 |
| C13 | 返回后重新进入 | 数据重新加载，无旧数据残留 |

### D. JKG 错误与状态

| # | 操作 | 预期 |
|---|---|---|
| D1 | 把 JME 地址改为 `http://192.168.1.4:8777` 后打开 JKG | 显示“知识图谱未启用”空状态（生产 JKG 关闭） |
| D2 | 改回 `8778`，清空 Token 后打开 JKG | 提示缺少 JME API Token / 鉴权失败；不显示伪造数据 |
| D3 | 停掉沙箱 8778 后打开 JKG | “读取失败”Banner，含“重试”按钮；恢复服务后点重试可恢复 |
| D4 | 地址填错端口（如 `:9999`） | 网络错误提示，App 不崩溃 |
| D5 | 真机断网 | Expo Go 自身会先提示连接丢失；记录为已知限制 |

### E. JME 生命周期同步（可选，需操作后端）

| # | 操作 | 预期 |
|---|---|---|
| E1 | 让沙箱中某条来源记忆失效（通过 JME 遗忘/生命周期接口，不要直接 SQL） | 该记忆状态变更 |
| E2 | 执行 `POST http://192.168.1.4:8778/api/v1/jkg/sync/tick?limit=200` | `state=ready`、`wrote=true`、`errors=[]` |
| E3 | 刷新 JKG 页面 | 对应节点/关系显示“来源已失效”；Overview 失效来源/无效关系增加 |

触发命令（只对沙箱）：见附录 B。

### F. JMR 权限治理

入口：**记忆 Tab → 整理**

| # | 操作 | 预期 |
|---|---|---|
| F1 | 打开“整理” | 显示 9 条 PENDING 提案（沙箱） |
| F2 | 打开一条 CONFLICT 提案 | 详情展示规则、来源、证据、审核入口 |
| F3 | 选择“拒绝”并确认 | 状态变为 REJECTED；列表刷新；不修改权威记忆 |
| F4 | 审核身份 | 使用 `X-API-Token`；actor 为 `JarvisAI-iOS`；非人类 actor 仍被 403 拒绝 |
| F5 | 成本 Tab → JMR 成本治理 | governance=未启用、预算 0、自动执行关闭（预期） |

> 沙箱上的审核只写入副本；生产库提案不会被修改。

### G. App 网络与恢复

| # | 操作 | 预期 |
|---|---|---|
| G1 | 切后台再回前台 | JKG/JME 页面不崩溃，数据可恢复 |
| G2 | 关闭再打开 Expo Go | 重新加载项目后可继续使用 |
| G3 | 修改 JME 地址后立即打开 JKG | 使用新地址，无需杀 App（运行时刷新） |

---

## 9. 问题清单

### P0（阻塞）

**无。** Expo Go 路径、JS Bundle、后端 API 均已跑通。

### P1（影响测试范围，已有缓解）

| 编号 | 问题 | 影响 / 处理 |
|---|---|---|
| P1-01 | 生产库未安装 JKG Schema，`jkg.enabled` 未设置 | 生产 `8777` 上 JKG 只能看到“未启用”。本次用副本沙箱 `8778` 完成数据面测试；如要在生产启用，需 owner 单独批准安装器 |
| P1-02 | 没有 EAS / IPA 配置，Bundle ID 为占位值 | 本次用 Expo Go 不受影响；若要独立安装包，需 Apple 账号、EAS、真实 Bundle ID |

### P2（应在测试前知晓）

| 编号 | 问题 | 影响 / 处理 |
|---|---|---|
| P2-01 | 仅用 `JME_JKG_ENABLED=1` 时，`jkg/sync/status` 报 disabled（与环境变量读取不一致） | 只影响生命周期同步；沙箱已用 `jkg.enabled=1` 规避。生产应使用数据库开关行 |
| P2-02 | 客户端只有一个 `baseUrl`，无 dev/prod profile | 手工在 `8777` / `8778` 间切换，存在误连风险；测试时注意页面右上/设置中的地址 |
| P2-03 | Expo Doctor 报 12 个 patch 级版本差异 | 不阻塞 Expo Go；本任务不升级 SDK/RN，避免引入未经批准的变更 |
| P2-04 | 独立构建访问 LAN HTTP 需要 ATS 例外 | 仅影响未来 EAS/IPA；Expo Go 已在历史真机测试中访问 HTTP 成功 |
| P2-05 | JKG 页面无下拉刷新、无应用内同步按钮 | 刷新需退出重进或错误后“重试”；生命周期同步必须由后端 tick 触发（设计如此） |

### P3（体验/维护）

| 编号 | 问题 | 说明 |
|---|---|---|
| P3-01 | `app/jkg.tsx` 未声明 `Stack.Screen` 标题 | 按 Expo Router 默认可能显示路由名 `jkg`；待真机确认，属外观问题 |
| P3-02 | 版本号/Build 固定为 `1.0.0` / `1` | 正式分发前需制定版本策略 |
| P3-03 | Expo Go 只支持最新 SDK | App Store 升级 Expo Go 后需确认 SDK 58 仍可用 |
| P3-04 | 沙箱副本包含真实记忆数据 | 仅本机、已 gitignore；测试结束后建议删除 |

---

## 10. 生产数据库与 Git 状态

| 项 | 实测 |
|---|---|
| `schema_migrations` | `[1,2,3,4,5,6]` |
| `memory_records` | 183 |
| `jkg_*` 表 | **不存在** |
| `system_settings['jkg.%']` | **无记录** |
| 生产 JMR PENDING | 0 |
| 生产 JKG `/status` | `disabled`，`enabled_source=default` |
| 生产库写入 | **无**（仅只读查询/健康检查） |
| 沙箱库 | 副本，已安装 JKG Schema 并写入测试开关/合成数据 |
| Git | 无 commit / push / reset / clean；HEAD `99b4143`；沙箱在 `/jme-backups/` 下被忽略 |

---

## 11. 下一步（按顺序）

1. **保持电脑与手机同一 Wi-Fi**；
2. 确认三个进程在运行：Metro `8081`、生产 JME `8777`、沙箱 JME `8778`；
3. 在 iPhone Expo Go 输入 `exp://192.168.1.4:8081`；
4. 设置 → JME：地址 `http://192.168.1.4:8778`，粘贴 Token，启用 JME，确认“已连接”；
5. 按第 8 节 C / F 两组执行 JKG 与 JMR 主链路测试；
6. 需要验证“未启用”状态时，把地址切到 `8777` 再打开知识图谱；
7. 测试结束后把地址改回 `8777`；如不再需要沙箱，删除 `D:\JarvisAI\jme-backups\jkg-device-test-20261121`；
8. 若要在生产启用 JKG，先单独批准 Schema 安装与开关写入，再执行附录 C（本任务未执行）。

---

## 附录 A：环境下已运行的服务

| 服务 | 地址 | 说明 |
|---|---|---|
| Metro | `http://192.168.1.4:8081` | Expo CLI 进程，监听所有接口 |
| 生产 JME | `http://192.168.1.4:8777` | 当前代码；JKG disabled；schema v6；183 记忆 |
| JKG 沙箱 | `http://192.168.1.4:8778` | 副本；JKG ready；5 节点/4 关系；JMR 9 PENDING |

日志：

- 生产：`D:\JarvisAI\_jkg_device_backend.log` / `.err.log`
- 沙箱：`D:\JarvisAI\jme-backups\jkg-device-test-20261121\server2.out.log` / `.err.log`

## 附录 B：常用命令

读取 Token（不要粘贴到公开位置）：

```powershell
Get-Content D:\JarvisAI\jme\data\.jme_token
```

重启生产 JME（前台）：

```powershell
$env:JME_ALLOW_REMOTE='1'
$env:JME_HOST='0.0.0.0'
$env:JME_PORT='8777'
$env:JME_DATA_DIR='D:\JarvisAI\jme\data'
D:\JarvisAI\jme\.venv\Scripts\python.exe -m app
```

重启沙箱 JME（前台）：

```powershell
$env:JME_ALLOW_REMOTE='1'
$env:JME_HOST='0.0.0.0'
$env:JME_PORT='8778'
$env:JME_DATA_DIR='D:\JarvisAI\jme-backups\jkg-device-test-20261121'
$env:JME_JKG_ENABLED='1'
$env:JME_API_TOKEN=(Get-Content D:\JarvisAI\jme\data\.jme_token -Raw).Trim()
D:\JarvisAI\jme\.venv\Scripts\python.exe -m app
```

触发 JKG 生命周期同步（只对沙箱）：

```powershell
$t = (Get-Content D:\JarvisAI\jme\data\.jme_token -Raw).Trim()
Invoke-RestMethod -Method Post `
  -Uri 'http://192.168.1.4:8778/api/v1/jkg/sync/tick?limit=200' `
  -Headers @{ 'X-API-Token' = $t }
```

## 附录 C：生产 JKG 启用（未执行，需 owner 单独授权）

> 本任务明确不修改生产数据库。以下仅作为后续获批后的操作参考，**不要**在未批准时执行。

```powershell
D:\JarvisAI\jme\.venv\Scripts\python.exe `
  D:\JarvisAI\jme\scripts\upgrade_to_jkg.py `
  --db D:\JarvisAI\jme\data\jme.db `
  --mode install `
  --backup-dir D:\JarvisAI\jme-backups\jkg-prod-install `
  --allow-real-database `
  --approval-ref "<owner-approved-ref>"
```

安装后，还需按批准的运维流程把 `system_settings['jkg.enabled']` 设为 `1`，再重启 JME。此步骤会改变生产库结构，必须先获得明确授权。

---

## 停止声明

本任务只完成工程检查、环境准备、JS bundle 构建验证与沙箱数据准备：

- 未新增 JKG 功能；
- 未修改 JKG/JME/JMR 核心逻辑；
- 未修改生产数据库、未安装生产 JKG Schema；
- 未关闭 JMR 安全机制、未关闭 API 鉴权；
- 未升级 Expo SDK / React Native；
- 未 commit / push / deploy；
- 真机人工点击测试等待用户在 iPhone 上执行。
